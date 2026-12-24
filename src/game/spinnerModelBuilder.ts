import * as THREE from 'three';
import { CutsceneTargetPart } from './cutscene';
import { BEARING_TEXTURE_RECIPES, MATERIAL_TEXTURE_RECIPES } from './metalTextures';
import { PbrTextureLibrary, PbrTextureSet, ProceduralMaterialKind } from './pbrTextures';
import { BEARING_BALL_R, BEARING_PITCH_R } from './physics';
import { EffectiveStats, ResolvedGraphicsConfig } from './types';

function tagPart<T extends THREE.Object3D>(obj: T, partTag: CutsceneTargetPart): T {
  obj.userData.partTag = partTag;
  return obj;
}

const _dummy = new THREE.Object3D();
const _bearingFaceTexCache = new Map<string, THREE.CanvasTexture>();

function getBearingFaceMarkingTexture(label: string, darkMode: boolean, specText = 'R188-ISO'): THREE.CanvasTexture {
  const key = `${label}|${specText}|${darkMode ? 'd' : 'l'}`;
  const cached = _bearingFaceTexCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  const ringR = size * 0.456;

  // Fine radial alignment ticks along etched face ring
  ctx.strokeStyle = darkMode ? 'rgba(225, 232, 240, 0.22)' : 'rgba(24, 30, 38, 0.36)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r0 = ringR - (i % 9 === 0 ? 8 : 5);
    const r1 = ringR + (i % 9 === 0 ? 8 : 5);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Subtle laser-etched concentric hairline grooves centered inside flat steel face
  ctx.strokeStyle = darkMode ? 'rgba(225, 232, 240, 0.16)' : 'rgba(20, 26, 34, 0.26)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.425, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.487, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp etched designation text on opposite sides of the flat steel race face
  const drawArcText = (text: string, centerAngle: number, flip: boolean) => {
    ctx.save();
    ctx.fillStyle = darkMode ? 'rgba(232, 238, 246, 0.58)' : 'rgba(18, 24, 32, 0.68)';
    ctx.font = '600 15px Bahnschrift, DIN Alternate, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = 0.088;
    const start = centerAngle - ((text.length - 1) * step) / 2;
    for (let i = 0; i < text.length; i++) {
      const ch = flip ? text[text.length - 1 - i] : text[i];
      const ang = start + i * step;
      ctx.save();
      ctx.translate(cx + Math.cos(ang) * ringR, cy + Math.sin(ang) * ringR);
      ctx.rotate(ang + (flip ? -Math.PI / 2 : Math.PI / 2));
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  drawArcText(label, -Math.PI / 2, false);
  drawArcText(specText, Math.PI / 2, true);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  _bearingFaceTexCache.set(key, tex);
  return tex;
}

function ensureCcwProfile(profile: THREE.Vector2[]): THREE.Vector2[] {
  let area2 = 0;
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i];
    const b = profile[(i + 1) % profile.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  // Three.js LatheGeometry produces true outward normals for CCW profiles (area2 > 0)
  return area2 < 0 ? profile.slice().reverse() : profile;
}

/**
 * Smooths vertex normals along the phi = 0 / 2π LatheGeometry seam so machined rings have zero vertical crease line.
 */
function weldLatheSeamNormals(geo: THREE.BufferGeometry, radialSegs: number, profileLen: number): void {
  const nAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
  if (!nAttr || radialSegs < 3 || profileLen < 2) return;
  const cols = radialSegs + 1;
  if (nAttr.count !== cols * profileLen) return;

  for (let row = 0; row < profileLen; row++) {
    const i0 = row;
    const i1 = radialSegs * profileLen + row;
    const nx = nAttr.getX(i0) + nAttr.getX(i1);
    const ny = nAttr.getY(i0) + nAttr.getY(i1);
    const nz = nAttr.getZ(i0) + nAttr.getZ(i1);
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      const ux = nx / len;
      const uy = ny / len;
      const uz = nz / len;
      nAttr.setXYZ(i0, ux, uy, uz);
      nAttr.setXYZ(i1, ux, uy, uz);
    }
  }
  nAttr.needsUpdate = true;
}

/**
 * Averages co-located vertex normals within a crease threshold so rounded ExtrudeGeometry bevels
 * and curved contour side walls reflect light seamlessly while flat horizontal caps remain razor-flat.
 */
function smoothExtrudeCornerNormals(geo: THREE.BufferGeometry, creaseAngleDeg = 52): void {
  const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
  if (!pos || pos.count < 3) return;
  geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute | undefined;
  if (!norm) return;

  const cosThreshold = Math.cos((creaseAngleDeg * Math.PI) / 180);
  const count = pos.count;
  const orig = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    orig[i * 3] = norm.getX(i);
    orig[i * 3 + 1] = norm.getY(i);
    orig[i * 3 + 2] = norm.getZ(i);
  }

  const buckets = new Map<string, number[]>();
  const q = 2500;
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos.getX(i) * q)},${Math.round(pos.getY(i) * q)},${Math.round(pos.getZ(i) * q)}`;
    const list = buckets.get(key);
    if (list) {
      list.push(i);
    } else {
      buckets.set(key, [i]);
    }
  }

  buckets.forEach((indices) => {
    if (indices.length < 2) return;
    for (let a = 0; a < indices.length; a++) {
      const ia = indices[a];
      const nax = orig[ia * 3];
      const nay = orig[ia * 3 + 1];
      const naz = orig[ia * 3 + 2];
      // Keep top/bottom flat machined faces razor-flat with zero bevel bleed
      if (Math.abs(nay) > 0.996) continue;

      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let b = 0; b < indices.length; b++) {
        const ib = indices[b];
        const nbx = orig[ib * 3];
        const nby = orig[ib * 3 + 1];
        const nbz = orig[ib * 3 + 2];
        if (Math.abs(nby) > 0.996) continue;
        const dot = nax * nbx + nay * nby + naz * nbz;
        if (dot >= cosThreshold) {
          sx += nbx;
          sy += nby;
          sz += nbz;
        }
      }
      const len = Math.hypot(sx, sy, sz);
      if (len > 1e-6) {
        norm.setXYZ(ia, sx / len, sy / len, sz / len);
      }
    }
  });
  norm.needsUpdate = true;
}

/**
 * Builds a LatheGeometry with guaranteed outward (CCW) normals and sharp flat-face splits.
 */
function buildMachinedLathe(
  profile: THREE.Vector2[],
  radialSegs: number,
  uvScale: number,
  radialGrain: boolean,
): THREE.BufferGeometry {
  const ccw = ensureCcwProfile(profile);
  const geo = new THREE.LatheGeometry(ccw, radialSegs);
  applyMetricLatheUvs(geo, ccw, uvScale, radialGrain);
  geo.computeVertexNormals();
  weldLatheSeamNormals(geo, radialSegs, ccw.length);
  return geo;
}

function pushHardSeg(pts: THREE.Vector2[], x0: number, y0: number, x1: number, y1: number): void {
  // Duplicate segment endpoints so LatheGeometry keeps flat faces razor-flat without Gouraud bleed
  pts.push(new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y1));
}

export interface MotionBlurHandles {
  ghostMeshes: THREE.Mesh[];
  shutterUniforms: {
    uOpacity: { value: number };
    uTrailSpan: { value: number };
    uDir: { value: number };
    uPhase: { value: number };
  };
  shutterMeshes: THREE.Mesh[];
  arms: number;
}

export interface BuiltSpinnerHandles {
  bearingBallsMesh: THREE.InstancedMesh | null;
  bearingBallCount: number;
  bearingPitchR: number;
  bearingBallR: number;
  haloMesh: THREE.Mesh | null;
  coreGlowRing: THREE.Mesh | null;
  counterRing: THREE.Object3D | null;
  motionBlur: MotionBlurHandles | null;
}

export interface SpinnerBuildGroups {
  rotorGroup: THREE.Group;
  cageGroup: THREE.Group;
  hubCapGroup: THREE.Group;
  evolutionGroup: THREE.Group;
  motionBlurGroup: THREE.Group;
}

interface MetalBearingVisualProfile {
  raceColor: number;
  raceRough: number;
  raceMetal: number;
  racePbr: ProceduralMaterialKind;
  ballColor: number;
  ballRough: number;
  ballMetal: number;
  ballPbr: ProceduralMaterialKind;
  cageColor: number;
  cageRough: number;
  cageMetal: number;
  cagePbr: ProceduralMaterialKind;
  label: string;
  specText: '608-ISO' | 'R188-ISO';
  isDark: boolean;
}

const METAL_BEARING_VISUALS: Record<string, MetalBearingVisualProfile> = {
  eq_br_cast_iron: { raceColor: 0x52565c, raceRough: 0.48, raceMetal: 0.78, racePbr: 'cast_zinc', ballColor: 0x828991, ballRough: 0.28, ballMetal: 0.9, ballPbr: 'brushed_metal', cageColor: 0x3f434a, cageRough: 0.45, cageMetal: 0.82, cagePbr: 'brushed_metal', label: 'FE-CAST', specText: '608-ISO', isDark: true },
  eq_br_brass: { raceColor: 0xc89d54, raceRough: 0.2, raceMetal: 0.96, racePbr: 'brass_copper', ballColor: 0xe6c889, ballRough: 0.12, ballMetal: 0.98, ballPbr: 'brass_copper', cageColor: 0xa67c37, cageRough: 0.26, cageMetal: 0.92, cagePbr: 'brass_copper', label: 'C360-BR', specText: 'R188-ISO', isDark: false },
  eq_br_bronze: { raceColor: 0xa87648, raceRough: 0.22, raceMetal: 0.95, racePbr: 'brass_copper', ballColor: 0xd4a168, ballRough: 0.14, ballMetal: 0.96, ballPbr: 'brass_copper', cageColor: 0x825732, cageRough: 0.28, cageMetal: 0.92, cagePbr: 'brass_copper', label: 'C510-BZ', specText: 'R188-ISO', isDark: false },
  eq_br_copper: { raceColor: 0xc2704a, raceRough: 0.2, raceMetal: 0.97, racePbr: 'brass_copper', ballColor: 0xe39e74, ballRough: 0.12, ballMetal: 0.98, ballPbr: 'brass_copper', cageColor: 0x994f2f, cageRough: 0.25, cageMetal: 0.94, cagePbr: 'brass_copper', label: 'C110-CU', specText: 'R188-ISO', isDark: false },
  eq_br_stainless_440c: { raceColor: 0xcfd6de, raceRough: 0.12, raceMetal: 0.98, racePbr: 'radial_lathe', ballColor: 0xeaf0f7, ballRough: 0.06, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0xb0bac4, cageRough: 0.24, cageMetal: 0.94, cagePbr: 'brushed_metal', label: '440C-SS', specText: 'R188-ISO', isDark: false },
  eq_br_aluminum: { raceColor: 0xbac4cf, raceRough: 0.18, raceMetal: 0.92, racePbr: 'radial_lathe', ballColor: 0xdce4ed, ballRough: 0.1, ballMetal: 0.96, ballPbr: 'lapped_mirror', cageColor: 0x5c8ab5, cageRough: 0.24, cageMetal: 0.9, cagePbr: 'anodized_metal', label: '7075-AL', specText: 'R188-ISO', isDark: false },
  eq_br_stainless_316l: { raceColor: 0xd6dde5, raceRough: 0.13, raceMetal: 0.98, racePbr: 'radial_lathe', ballColor: 0xeef3f8, ballRough: 0.06, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0x8ea0b2, cageRough: 0.22, cageMetal: 0.95, cagePbr: 'brushed_metal', label: '316L-SS', specText: 'R188-ISO', isDark: false },
  eq_br_m50_tool: { raceColor: 0x7f8894, raceRough: 0.14, raceMetal: 0.97, racePbr: 'radial_lathe', ballColor: 0xbec8d4, ballRough: 0.07, ballMetal: 0.99, ballPbr: 'lapped_mirror', cageColor: 0xc99c52, cageRough: 0.24, cageMetal: 0.94, cagePbr: 'brass_copper', label: 'M50-STL', specText: 'R188-ISO', isDark: true },
  eq_br_nickel_monel: { raceColor: 0xc4bfb2, raceRough: 0.16, raceMetal: 0.96, racePbr: 'radial_lathe', ballColor: 0xe0dbd0, ballRough: 0.08, ballMetal: 0.98, ballPbr: 'lapped_mirror', cageColor: 0x999284, cageRough: 0.24, cageMetal: 0.93, cagePbr: 'brushed_metal', label: 'MONEL400', specText: 'R188-ISO', isDark: false },
  eq_br_titanium: { raceColor: 0x8d959e, raceRough: 0.18, raceMetal: 0.94, racePbr: 'radial_lathe', ballColor: 0xb8c6d4, ballRough: 0.08, ballMetal: 0.96, ballPbr: 'lapped_mirror', cageColor: 0x5c8ab5, cageRough: 0.22, cageMetal: 0.92, cagePbr: 'anodized_metal', label: 'TI-GR5', specText: 'R188-ISO', isDark: true },
  eq_br_cobalt_chrome: { raceColor: 0xbac4cf, raceRough: 0.1, raceMetal: 0.99, racePbr: 'radial_lathe', ballColor: 0xe6eef5, ballRough: 0.05, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0x7a8a9c, cageRough: 0.2, cageMetal: 0.96, cagePbr: 'brushed_metal', label: 'COCRMO', specText: 'R188-ISO', isDark: false },
  eq_br_silver: { raceColor: 0xebeef2, raceRough: 0.08, raceMetal: 1.0, racePbr: 'lapped_mirror', ballColor: 0xf7f9fc, ballRough: 0.04, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0xc9ced6, cageRough: 0.18, cageMetal: 0.98, cagePbr: 'lapped_mirror', label: 'AG-925', specText: 'R188-ISO', isDark: false },
  eq_br_inconel: { raceColor: 0x7c838a, raceRough: 0.16, raceMetal: 0.96, racePbr: 'radial_lathe', ballColor: 0xb0b8c2, ballRough: 0.08, ballMetal: 0.98, ballPbr: 'lapped_mirror', cageColor: 0xc99c52, cageRough: 0.22, cageMetal: 0.94, cagePbr: 'brass_copper', label: 'INC-718', specText: 'R188-ISO', isDark: true },
  eq_br_invar: { raceColor: 0x9aa0a6, raceRough: 0.14, raceMetal: 0.96, racePbr: 'radial_lathe', ballColor: 0xcfd6de, ballRough: 0.06, ballMetal: 0.98, ballPbr: 'lapped_mirror', cageColor: 0x628099, cageRough: 0.22, cageMetal: 0.94, cagePbr: 'anodized_metal', label: 'INVAR36', specText: 'R188-ISO', isDark: false },
  eq_br_gold: { raceColor: 0xe6be5a, raceRough: 0.09, raceMetal: 1.0, racePbr: 'brass_copper', ballColor: 0xfae199, ballRough: 0.05, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0xc99b38, cageRough: 0.18, cageMetal: 0.98, cagePbr: 'brass_copper', label: 'AU-18K', specText: 'R188-ISO', isDark: false },
  eq_br_tungsten_carbide: { raceColor: 0x4b5159, raceRough: 0.09, raceMetal: 0.97, racePbr: 'radial_lathe', ballColor: 0x2d3238, ballRough: 0.04, ballMetal: 0.95, ballPbr: 'lapped_mirror', cageColor: 0xd9a852, cageRough: 0.2, cageMetal: 0.96, cagePbr: 'brass_copper', label: 'WC-CO', specText: 'R188-ISO', isDark: true },
  eq_br_platinum: { raceColor: 0xdce0e5, raceRough: 0.08, raceMetal: 1.0, racePbr: 'lapped_mirror', ballColor: 0xf4f6f9, ballRough: 0.04, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0xaab2ba, cageRough: 0.18, cageMetal: 0.98, cagePbr: 'lapped_mirror', label: 'PT-IR', specText: 'R188-ISO', isDark: false },
  eq_br_osmium: { raceColor: 0x6f8fa8, raceRough: 0.08, raceMetal: 1.0, racePbr: 'lapped_mirror', ballColor: 0xaad4f5, ballRough: 0.04, ballMetal: 1.0, ballPbr: 'lapped_mirror', cageColor: 0x4b6982, cageRough: 0.16, cageMetal: 0.97, cagePbr: 'anodized_metal', label: 'OS-IR', specText: 'R188-ISO', isDark: true },
};

function getBodyPbrKind(materialId: string): ProceduralMaterialKind {
  switch (materialId) {
    case 'plastic_abs': return 'plastic_molded';
    case 'zinc_alloy':
    case 'cast_iron':
    case 'pewter_alloy':
    case 'lead_antimony': return 'cast_zinc';
    case 'brass_c360':
    case 'phosphor_bronze':
    case 'beryllium_copper':
    case 'copper_c110':
    case 'gold_18k': return 'brass_copper';
    case 'chromium_pure':
    case 'silver_925':
    case 'platinum_950':
    case 'osmium_pure':
    case 'iridium_pure': return 'lapped_mirror';
    case 'zirconia_ceramic': return 'ceramic_glass';
    case 'carbon_titanium': return 'carbon_weave';
    case 'metaglass_amorphous': return 'metaglass';
    case 'chronos_lattice': return 'chronos_lattice';
    default: return 'brushed_metal';
  }
}

function getMaterialUvScale(kind: ProceduralMaterialKind): number {
  switch (kind) {
    case 'carbon_weave': return 0.92;
    case 'chronos_lattice': return 0.56;
    case 'rusty': return 0.72;
    case 'knurled': return 1.55;
    case 'plastic_molded': return 1.05;
    case 'cast_zinc': return 0.88;
    case 'metaglass': return 0.45;
    case 'brushed_metal':
    case 'brass_copper': return 0.82;
    case 'lapped_mirror': return 1.1;
    case 'elastomer_rubber': return 1.4;
    case 'anodized_metal': return 1.15;
    case 'polymer_matte': return 1.05;
    case 'oil_film': return 1.0;
    case 'lab_slate': return 0.28;
    case 'ceramic_glass':
    case 'radial_lathe':
    case 'grease':
    default: return 0.85;
  }
}

interface PolyContour {
  pts: THREE.Vector2[];
  cumLen: number[];
  totalLen: number;
  isHole: boolean;
  center: THREE.Vector2;
}

function buildPolyContour(points: THREE.Vector2[], isHole: boolean): PolyContour {
  const pts = points.slice();
  // Ensure closed polyline without duplicate last vertex
  if (pts.length > 2 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-5) {
    pts.pop();
  }
  const cumLen = new Array<number>(pts.length + 1);
  cumLen[0] = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    cumLen[i + 1] = cumLen[i] + a.distanceTo(b);
    cx += a.x;
    cy += a.y;
  }
  return {
    pts,
    cumLen,
    totalLen: cumLen[pts.length] || 1,
    isHole,
    center: new THREE.Vector2(cx / Math.max(1, pts.length), cy / Math.max(1, pts.length)),
  };
}

function projectToContour(contour: PolyContour, px: number, pz: number): { s: number; dist: number; sideSign: number } {
  let bestDistSq = Infinity;
  let bestS = 0;
  let bestSide = 1;
  const pts = contour.pts;
  const n = pts.length;

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 1e-10 ? Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.y) * aby) / lenSq)) : 0;
    const qx = a.x + abx * t;
    const qy = a.y + aby * t;
    const dx = px - qx;
    const dy = pz - qy;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestS = contour.cumLen[i] + t * (contour.cumLen[i + 1] - contour.cumLen[i]);
      const dQ = Math.hypot(qx - contour.center.x, qy - contour.center.y);
      const dP = Math.hypot(px - contour.center.x, pz - contour.center.y);
      bestSide = contour.isHole ? (dP <= dQ ? 1 : -1) : (dP >= dQ ? 1 : -1);
    }
  }
  return { s: bestS, dist: Math.sqrt(bestDistSq), sideSign: bestSide };
}

/**
 * True metric 1:1 UV parameterization for ExtrudeGeometry rotated into XZ plane:
 * - Flat top/bottom caps: exact isotropic (x * uvScale, z * uvScale)
 * - Rounded bevels & vertical walls: exact contour-perimeter arc-length × profile arc-length
 *   wrapped cleanly onto an integer tile count so there is zero stretching and zero seam.
 */
function applyMetricExtrudeUvs(
  geo: THREE.BufferGeometry,
  shape: THREE.Shape,
  depth: number,
  bevelT: number,
  bevelS: number,
  uvScale: number,
): void {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return;

  const contours: PolyContour[] = [];
  contours.push(buildPolyContour(shape.getPoints(320), false));
  for (const hole of shape.holes) {
    contours.push(buildPolyContour(hole.getPoints(96), true));
  }

  const hw = depth * 0.5;
  const topCapY = hw + bevelT - 1.5e-3;
  const botCapY = -hw - bevelT + 1.5e-3;
  const bevelRadiusAvg = Math.max(1e-4, (bevelT + bevelS) * 0.5);

  const count = pos.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const y0 = pos.getY(i);
    const y1 = pos.getY(i + 1);
    const y2 = pos.getY(i + 2);

    // Flat top or bottom cap face -> exact 1:1 world-space planar mapping
    if ((y0 >= topCapY && y1 >= topCapY && y2 >= topCapY) || (y0 <= botCapY && y1 <= botCapY && y2 <= botCapY)) {
      for (let k = 0; k < 3; k++) {
        const vi = i + k;
        uv.setXY(vi, pos.getX(vi) * uvScale + 0.5, pos.getZ(vi) * uvScale + 0.5);
      }
      continue;
    }

    // Side wall / rounded bevel face -> pick closest contour using triangle centroid
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    let bestContour = contours[0];
    let bestCDist = Infinity;
    for (let c = 0; c < contours.length; c++) {
      const p = projectToContour(contours[c], cx, cz);
      if (p.dist < bestCDist) {
        bestCDist = p.dist;
        bestContour = contours[c];
      }
    }

    const totalLen = bestContour.totalLen;
    const tilesAround = Math.max(1, Math.round(totalLen * uvScale));
    const uPerUnit = tilesAround / totalLen;

    const sArr = [0, 0, 0];
    const vArr = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      const vx = pos.getX(vi);
      const vy = pos.getY(vi);
      const vz = pos.getZ(vi);
      const proj = projectToContour(bestContour, vx, vz);
      sArr[k] = proj.s;

      if (Math.abs(vy) <= hw) {
        vArr[k] = vy;
      } else if (vy > hw) {
        const dy = vy - hw;
        const dr = Math.max(0, proj.dist * proj.sideSign);
        const theta = Math.atan2(dy / Math.max(1e-4, bevelT), dr / Math.max(1e-4, bevelS));
        vArr[k] = hw + theta * bevelRadiusAvg;
      } else {
        const dy = -hw - vy;
        const dr = Math.max(0, proj.dist * proj.sideSign);
        const theta = Math.atan2(dy / Math.max(1e-4, bevelT), dr / Math.max(1e-4, bevelS));
        vArr[k] = -hw - theta * bevelRadiusAvg;
      }
    }

    // Eliminate seam discontinuity when a triangle bridges the contour end/start
    const sMin = Math.min(sArr[0], sArr[1], sArr[2]);
    const sMax = Math.max(sArr[0], sArr[1], sArr[2]);
    if (sMax - sMin > totalLen * 0.5) {
      for (let k = 0; k < 3; k++) {
        if (sArr[k] < totalLen * 0.5) sArr[k] += totalLen;
      }
    }

    for (let k = 0; k < 3; k++) {
      uv.setXY(i + k, sArr[k] * uPerUnit, vArr[k] * uvScale + 0.5);
    }
  }

  uv.needsUpdate = true;
}

/**
 * Exact 1:1 metric UVs for CylinderGeometry (prevents horizontal squashing on thin bands/races).
 */
function applyMetricCylinderUvs(
  geo: THREE.BufferGeometry,
  radius: number,
  height: number,
  uvScale: number,
  radialCenteredCaps = false,
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return geo;

  const circum = 2 * Math.PI * radius;
  const uTiles = Math.max(1, Math.round(circum * uvScale));
  const vScale = height * uvScale;

  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.7) {
      if (radialCenteredCaps) {
        const invD = 0.5 / Math.max(1e-4, radius);
        uv.setXY(i, pos.getX(i) * invD + 0.5, pos.getZ(i) * invD + 0.5);
      } else {
        uv.setXY(i, pos.getX(i) * uvScale + 0.5, pos.getZ(i) * uvScale + 0.5);
      }
    } else {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, u * uTiles, (v - 0.5) * vScale + 0.5);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Exact 1:1 metric UVs for TorusGeometry (prevents 10-20x lengthwise stretching around rings).
 */
function applyMetricTorusUvs(
  geo: THREE.BufferGeometry,
  majorR: number,
  minorR: number,
  uvScale: number,
  arc = Math.PI * 2,
): THREE.BufferGeometry {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  const majorLen = arc * majorR;
  const minorLen = 2 * Math.PI * minorR;
  const uTiles = arc >= Math.PI * 1.99
    ? Math.max(1, Math.round(majorLen * uvScale))
    : Math.max(0.25, majorLen * uvScale);
  const vTiles = Math.max(1, Math.round(minorLen * uvScale));
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uTiles, uv.getY(i) * vTiles);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Exact 1:1 metric UVs for BoxGeometry (every face scaled equally in world units).
 */
function applyMetricBoxUvs(geo: THREE.BufferGeometry, uvScale: number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uv.setXY(i, pos.getX(i) * uvScale + 0.5, pos.getZ(i) * uvScale + 0.5);
    } else if (ax >= az) {
      uv.setXY(i, pos.getZ(i) * uvScale + 0.5, pos.getY(i) * uvScale + 0.5);
    } else {
      uv.setXY(i, pos.getX(i) * uvScale + 0.5, pos.getY(i) * uvScale + 0.5);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Exact cumulative profile arc-length UVs for LatheGeometry caps (preserves concentric lathe alignment).
 */
function applyMetricLatheUvs(
  geo: THREE.BufferGeometry,
  profile: THREE.Vector2[],
  uvScale: number,
  radialTop = true,
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return geo;
  let maxR = 0;
  let arcLen = 0;
  for (let i = 0; i < profile.length; i++) {
    maxR = Math.max(maxR, profile[i].x);
    if (i > 0) arcLen += profile[i].distanceTo(profile[i - 1]);
  }
  if (radialTop) {
    const invD = 0.5 / Math.max(1e-4, maxR);
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) * invD + 0.5, pos.getZ(i) * invD + 0.5);
    }
  } else {
    const uTiles = Math.max(1, Math.round(2 * Math.PI * maxR * uvScale));
    const vTiles = Math.max(0.25, arcLen * uvScale);
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * uTiles, uv.getY(i) * vTiles);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Balanced equatorial SphereGeometry UVs (2:1 circumference:meridian ratio, rotated pole off top face).
 */
function applyMetricSphereUvs(geo: THREE.BufferGeometry, radius: number, uvScale: number): THREE.BufferGeometry {
  geo.rotateZ(Math.PI / 2); // Hide poles inside raceway/equator rather than facing camera top
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  const meridian = Math.PI * radius;
  const vTiles = Math.max(1, Math.round(meridian * uvScale));
  const uTiles = vTiles * 2;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uTiles, uv.getY(i) * vTiles);
  }
  uv.needsUpdate = true;
  return geo;
}

function getArmTipDistance(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 1.52;
  if (bodyId === 'eq_body_tri_cnc') return 1.42;
  if (bodyId === 'eq_body_quad') return 1.34;
  if (bodyId === 'eq_body_hex') return 1.30;
  if (arms === 2) return 1.52;
  if (arms === 4) return 1.34;
  if (arms === 6) return 1.30;
  return 1.36;
}

function getWeightHoleRadius(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 0.22;
  if (bodyId === 'eq_body_quad') return 0.23;
  if (bodyId === 'eq_body_hex' || arms === 6) return 0.175;
  return 0.24;
}

function getBodyBossRadius(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 0.48;
  if (bodyId === 'eq_body_quad') return 0.48;
  if (bodyId === 'eq_body_hex' || arms === 6) return 0.40;
  return 0.50;
}

function pushArcPts(
  pts: THREE.Vector2[],
  cx: number,
  cy: number,
  r: number,
  aStart: number,
  aEnd: number,
  ccw: boolean,
  steps: number,
): void {
  let delta = aEnd - aStart;
  if (ccw && delta <= 0) delta += Math.PI * 2;
  if (!ccw && delta >= 0) delta -= Math.PI * 2;
  for (let i = 0; i <= steps; i++) {
    // Avoid duplicating exact join vertices between consecutive tangent arcs
    if (i === 0 && pts.length > 0) continue;
    const a = aStart + (delta * i) / steps;
    pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
}

function createBodySilhouette(
  bodyId: string,
  arms: 2 | 3 | 4 | 6,
  samples: number,
  boreRadius: number,
  pocketBevel: number,
): THREE.Shape {
  const D = getArmTipDistance(arms, bodyId);
  const Rb = getBodyBossRadius(arms, bodyId);
  const pts: THREE.Vector2[] = [];

  if (bodyId === 'eq_body_bar' || arms === 2) {
    // Torq-profile two-arm CNC bar: circular end bosses joined by exact C1-tangent waist fillets to a round hub barrel
    const Rh = 0.72;
    const rf = 0.36;
    const R1 = Rh + rf;
    const R2 = Rb + rf;
    const xw = (R1 * R1 - R2 * R2 + D * D) / (2 * D);
    const yw = Math.sqrt(Math.max(0, R1 * R1 - xw * xw));
    const arcSteps = Math.max(4, Math.floor(samples / 10));

    // Right boss (+D, 0)
    const rightA0 = Math.atan2(-yw, xw - D);
    const rightA1 = Math.atan2(yw, xw - D);
    pushArcPts(pts, D, 0, Rb, rightA0, rightA1, true, arcSteps * 2);

    // Top-right concave fillet (xw, yw)
    pushArcPts(pts, xw, yw, rf, Math.atan2(-yw, D - xw), Math.atan2(-yw, -xw), false, arcSteps);

    // Top center hub barrel (0, 0)
    pushArcPts(pts, 0, 0, Rh, Math.atan2(yw, xw), Math.atan2(yw, -xw), true, arcSteps);

    // Top-left concave fillet (-xw, yw)
    pushArcPts(pts, -xw, yw, rf, Math.atan2(-yw, xw), Math.atan2(-yw, -D + xw), false, arcSteps);

    // Left boss (-D, 0)
    pushArcPts(pts, -D, 0, Rb, Math.atan2(yw, D - xw), Math.atan2(-yw, D - xw), true, arcSteps * 2);

    // Bottom-left concave fillet (-xw, -yw)
    pushArcPts(pts, -xw, -yw, rf, Math.atan2(yw, -D + xw), Math.atan2(yw, xw), false, arcSteps);

    // Bottom center hub barrel (0, 0)
    pushArcPts(pts, 0, 0, Rh, Math.atan2(-yw, -xw), Math.atan2(-yw, xw), true, arcSteps);

    // Bottom-right concave fillet (xw, -yw)
    pushArcPts(pts, xw, -yw, rf, Math.atan2(yw, -xw), Math.atan2(yw, D - xw), false, arcSteps);
  } else {
    // Exact C1-tangent multi-lobe CAD silhouette (balanced Rotablade Tri-Stubby / Apex / Anvil / Vortex ratios)
    const Rv =
      bodyId === 'eq_body_tri_cnc' ? 0.72
        : bodyId === 'eq_body_quad' ? 0.78
          : bodyId === 'eq_body_hex' ? 0.90
            : 0.75;
    const phi = Math.PI / arms;
    const cosPhi = Math.cos(phi);
    const num = D * D + Rv * Rv - 2 * D * Rv * cosPhi - Rb * Rb;
    const den = 2 * (Rb - Rv + D * cosPhi);
    const rw = Math.max(0.18, num / den);
    const dw = Rv + rw;
    const arcSteps = Math.max(3, Math.floor(samples / (arms * 4)));

    for (let k = 0; k < arms; k++) {
      const angK = (k / arms) * Math.PI * 2;
      const cx = Math.cos(angK) * D;
      const cy = Math.sin(angK) * D;

      const prevMid = angK - phi;
      const nextMid = angK + phi;
      const pwX = Math.cos(prevMid) * dw;
      const pwY = Math.sin(prevMid) * dw;
      const nwX = Math.cos(nextMid) * dw;
      const nwY = Math.sin(nextMid) * dw;

      // Convex arm boss arc (CCW) from tangency with previous waist circle to next waist circle
      const bStart = Math.atan2(pwY - cy, pwX - cx);
      const bEnd = Math.atan2(nwY - cy, nwX - cx);
      pushArcPts(pts, cx, cy, Rb, bStart, bEnd, true, arcSteps * 2);

      // Concave waist fillet arc (CW) bridging boss k to boss k+1
      const nextAng = ((k + 1) / arms) * Math.PI * 2;
      const ncx = Math.cos(nextAng) * D;
      const ncy = Math.sin(nextAng) * D;
      const wStart = Math.atan2(cy - nwY, cx - nwX);
      const wEnd = Math.atan2(ncy - nwY, ncx - nwX);
      pushArcPts(pts, nwX, nwY, rw, wStart, wEnd, false, arcSteps * 2);
    }
  }

  const shape = new THREE.Shape(pts);
  shape.closePath();

  // Central bearing bore hole (sized so mid-plane press-fits OD and bevel opens cleanly above top race face)
  const bore = new THREE.Path();
  bore.absarc(0, 0, boreRadius, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  // Arm weight pockets offset by pocketBevel so vertical inner bore wall matches exact holeR
  const holeR = getWeightHoleRadius(arms, bodyId);
  for (let a = 0; a < arms; a++) {
    const ang = (a / arms) * Math.PI * 2;
    const wh = new THREE.Path();
    wh.absarc(Math.cos(ang) * D, Math.sin(ang) * D, holeR + pocketBevel, 0, Math.PI * 2, true);
    shape.holes.push(wh);
  }

  return shape;
}

/** Creates a rounded capsule 2D shape centered at (0,0) oriented along +X. */
function createCapsuleShape(length: number, width: number): THREE.Shape {
  const hw = width * 0.5;
  const hl = Math.max(0.001, length * 0.5 - hw);
  const s = new THREE.Shape();
  s.absarc(hl, 0, hw, -Math.PI / 2, Math.PI / 2, false);
  s.absarc(-hl, 0, hw, Math.PI / 2, (Math.PI * 3) / 2, false);
  s.closePath();
  return s;
}

/** Creates a conformal crescent arc shape wrapping tightly around an arm boss outer perimeter. */
function createCrescentArcShape(innerR: number, outerR: number, halfSpan: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(0, 0, outerR, -halfSpan, halfSpan, false);
  s.absarc(0, 0, innerR, halfSpan, -halfSpan, true);
  s.closePath();
  return s;
}

interface MakeMatOpts {
  color: number;
  roughness: number;
  metalness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  anisotropy?: number;
  iridescence?: number;
  iridescenceIOR?: number;
  emissive?: number;
  emissiveIntensity?: number;
  pbr?: ProceduralMaterialKind;
  texSet?: PbrTextureSet;
  directRoughness?: boolean;
  bumpScale?: number;
  useAlbedoMap?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
}

export function buildUniqueSpinnerModel(
  groups: SpinnerBuildGroups,
  stats: EffectiveStats,
  cfg: ResolvedGraphicsConfig,
  pbrLib: PbrTextureLibrary,
): BuiltSpinnerHandles {
  const isLowPoly = cfg.modelQuality === 'lowpoly';
  const isMicro = cfg.microDetailsEnabled;
  const segs = cfg.geometrySegments;
  const radialSegs = isLowPoly ? 14 : cfg.modelQuality === 'standard' ? 44 : Math.max(72, segs * 2);
  const tubeSegs = isLowPoly ? 6 : cfg.modelQuality === 'standard' ? 14 : Math.max(20, Math.min(30, Math.floor(segs * 0.72)));
  const bevelSegs = isLowPoly ? 1 : cfg.modelQuality === 'standard' ? 4 : Math.max(8, Math.min(12, Math.floor(segs / 3)));
  const outlineSamples = isLowPoly ? 48 : cfg.modelQuality === 'standard' ? 160 : Math.max(360, segs * 12);
  const usePhysical = cfg.materialTier === 'physical';
  const useStandard = cfg.materialTier === 'standard';
  const envI = cfg.envMapIntensity;

  const makeMat = (opts: MakeMatOpts): THREE.Material => {
    const texSet = opts.texSet ?? (opts.pbr ? pbrLib.get(opts.pbr) : null);
    if (!usePhysical && !useStandard) {
      return new THREE.MeshLambertMaterial({
        color: opts.color,
        map: texSet && opts.useAlbedoMap ? texSet.map : null,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        side: opts.side ?? THREE.FrontSide,
        flatShading: cfg.flatShading,
      });
    }

    const baseProps = {
      color: opts.color,
      map: texSet && opts.useAlbedoMap ? texSet.map : null,
      roughness: texSet ? 1.0 : opts.roughness,
      roughnessMap: texSet ? texSet.roughnessMap : null,
      metalness: texSet?.metalnessMap ? 1.0 : opts.metalness,
      metalnessMap: texSet?.metalnessMap ?? null,
      bumpMap: !isLowPoly && texSet ? texSet.bumpMap : null,
      bumpScale: opts.bumpScale ?? (texSet ? 0.014 : 0),
      envMapIntensity: envI,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
      flatShading: cfg.flatShading,
    };

    const isDirectRoughnessPbr =
      Boolean(opts.directRoughness) ||
      opts.pbr === 'rusty' || opts.pbr === 'elastomer_rubber' || opts.pbr === 'lab_slate';
    const isRelativeRoughnessPbr =
      opts.pbr === 'lapped_mirror' ||
      opts.pbr === 'ceramic_glass' ||
      opts.pbr === 'anodized_metal' ||
      opts.pbr === 'polymer_matte' ||
      opts.pbr === 'brass_copper' ||
      opts.pbr === 'oil_film';

    if (useStandard) {
      if (texSet) {
        baseProps.roughness = isDirectRoughnessPbr
          ? Math.min(1.0, Math.max(0.04, opts.roughness))
          : isRelativeRoughnessPbr
            ? Math.min(1.0, Math.max(0.03, opts.roughness * 1.18))
            : Math.min(1.0, Math.max(0.35, opts.roughness * 1.45));
      }
      return new THREE.MeshStandardMaterial(baseProps);
    }

    if (texSet) {
      // Preserve authored direct maps (per-material/per-bearing/rusty/rubber/slate) & high-precision relative maps
      baseProps.roughness = isDirectRoughnessPbr
        ? Math.min(1.0, Math.max(0.04, opts.roughness))
        : isRelativeRoughnessPbr
          ? Math.min(1.0, Math.max(0.03, opts.roughness * 1.22))
          : Math.min(1.0, Math.max(0.35, opts.roughness * 1.55));
    }
    return new THREE.MeshPhysicalMaterial({
      ...baseProps,
      clearcoat: opts.clearcoat ?? 0,
      clearcoatRoughness: opts.clearcoatRoughness ?? 0.12,
      anisotropy: isLowPoly ? 0 : (opts.anisotropy ?? 0),
      iridescence: opts.iridescence ?? 0,
      iridescenceIOR: opts.iridescenceIOR ?? 1.5,
    });
  };

  // Resolve dedicated per-material PBR texture set + coating tier overrides
  const matDef = stats.bodyMaterial;
  const bodyRecipe = MATERIAL_TEXTURE_RECIPES[matDef.id];
  const bodyTexSet = pbrLib.getMaterialTexture(matDef.id);
  let bodyColor = 0xffffff;
  let bodyRough = 1.0;
  let bodyMetal = matDef.metalness;
  let bodyClearcoat = matDef.clearcoat ?? 0;
  let bodyIridescence = 0;
  const bodyPbr = getBodyPbrKind(matDef.id);

  if (stats.equippedCoatingId === 'eq_coat_anodize') {
    bodyRough = 1.0;
    bodyClearcoat = Math.max(bodyClearcoat, 0.28);
  } else if (stats.equippedCoatingId === 'eq_coat_dlc') {
    // Dark DLC tint preserves underlying unique material texture grain on all tiers
    bodyColor = 0x525a66;
    bodyRough = 0.58;
    bodyMetal = 0.92;
    bodyClearcoat = 1.0;
  } else if (stats.equippedCoatingId === 'eq_coat_vacuum') {
    // Refined PVD vapor-deposited optical coating (subtle realistic sheen, preserves unique texture)
    bodyRough = 0.45;
    bodyClearcoat = 1.0;
    bodyIridescence = 0.44;
  }

  // Independent per-sub-component upgrade tiers (0 = fall back to equipped preset)
  const sc = stats.subComponents;

  // Body surface finishing & alloy treatment affect the spinner body ONLY
  if (sc.bodyFinishTier > 0) {
    const f = sc.bodyFinishTier / 10;
    bodyRough = Math.max(0.32, bodyRough * (1 - f * 0.45));
    bodyClearcoat = Math.min(1.0, Math.max(bodyClearcoat, f * 0.65));
  }
  if (sc.alloyTier > 0 && bodyMetal > 0.25) {
    const a = sc.alloyTier / 10;
    bodyMetal = Math.min(1.0, bodyMetal + a * 0.14);
  }

  const isRustedBearing = stats.equippedBearingId === 'eq_br_rusted';
  const isChromeBearing = stats.equippedBearingId === 'eq_br_chrome';
  const isHybridBearing = stats.equippedBearingId === 'eq_br_hybrid';
  const isFullCeramicBearing = stats.equippedBearingId === 'eq_br_full_ceramic';
  const isMaglevBearing = stats.equippedBearingId === 'eq_br_maglev';
  const isChronosBearing = stats.equippedBearingId === 'eq_br_chronos';

  const bodyMaterial = makeMat({
    color: bodyColor,
    roughness: bodyRough,
    metalness: bodyMetal,
    clearcoat: bodyClearcoat,
    anisotropy: matDef.anisotropy ?? 0,
    iridescence: bodyIridescence,
    iridescenceIOR: 1.72,
    emissive: matDef.emissiveHex,
    emissiveIntensity: matDef.emissiveIntensity,
    texSet: bodyTexSet,
    directRoughness: true,
    pbr: bodyPbr,
    bumpScale:
      bodyRecipe?.pattern === 'chronos_lattice'
        ? 0.022
        : bodyRecipe?.pattern === 'carbon_weave'
          ? 0.016
          : bodyRecipe && bodyRecipe.bumpContrast >= 0.65
            ? 0.016
            : 0.01,
    useAlbedoMap: true,
  });

  const accentMaterial = makeMat({
    color: stats.accentHex,
    roughness: Math.max(0.14, matDef.roughness - 0.14),
    metalness: 0.94,
    anisotropy: 0.72,
    pbr: 'brushed_metal',
    bumpScale: 0.006,
  });

  // ── 1. UNIQUE SPINNER BODY SILHOUETTE & MACHINED DETAILS ───────────────────
  const bodyId = stats.equippedBodyId;
  const arms = stats.arms;
  const tipDist = getArmTipDistance(arms, bodyId);
  const holeR = getWeightHoleRadius(arms, bodyId);
  const bossR = getBodyBossRadius(arms, bodyId);
  const depth = bodyId === 'eq_body_bar' ? 0.18 : bodyId === 'eq_body_hex' ? 0.22 : 0.20;
  const bevelT = bodyId === 'eq_body_tri_cheap' ? 0.044 : bodyId === 'eq_body_tri_cnc' ? 0.050 : 0.046;
  const bevelS = bodyId === 'eq_body_tri_cheap' ? 0.042 : bodyId === 'eq_body_tri_cnc' ? 0.048 : 0.044;
  const bodyHalfY = depth * 0.5 + bevelT;
  const boreTopR = 0.564 + bevelS;
  // Three.js ExtrudeGeometry shrinks holes inward by bevelS at the vertical mid-wall;
  // offsetting both bearing bore and weight pockets keeps vertical press-fit walls exact
  // while opening crisp CNC chamfers on both top and bottom faces.
  const bodyShape = createBodySilhouette(bodyId, arms, outlineSamples, boreTopR, bevelS);

  const bodyUvScale = bodyRecipe?.uvScale ?? getMaterialUvScale(bodyPbr);
  const accentUvScale = getMaterialUvScale('brushed_metal');

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: bevelSegs,
    curveSegments: radialSegs,
  });
  bodyGeo.rotateX(Math.PI / 2);
  bodyGeo.translate(0, depth * 0.5, 0);
  applyMetricExtrudeUvs(bodyGeo, bodyShape, depth, bevelT, bevelS, bodyUvScale);

  const bodyMesh = tagPart(new THREE.Mesh(bodyGeo, bodyMaterial), 'body');
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  groups.rotorGroup.add(bodyMesh);

  // Subtle recessed dark-anodized pocket floor helper (symmetric top & bottom, zero sticker blocks)
  const pocketFloorMat = makeMat({
    color: 0x1d2229,
    roughness: 0.42,
    metalness: 0.85,
    pbr: 'anodized_metal',
    bumpScale: 0.006,
  });
  const addMilledFullerInlay = (
    radiusCenter: number,
    length: number,
    width: number,
    angle: number,
    yTop: number,
    glowFill = false,
  ) => {
    const outerShape = createCapsuleShape(length, width);
    const innerShape = createCapsuleShape(Math.max(0.05, length - 0.044), Math.max(0.032, width - 0.044));
    const frameGeo = new THREE.ExtrudeGeometry(outerShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 12,
    });
    frameGeo.rotateX(Math.PI / 2);
    frameGeo.translate(0, 0.008, 0);
    applyMetricExtrudeUvs(frameGeo, outerShape, 0.016, 0.005, 0.004, accentUvScale);

    const floorGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: 0.008,
      bevelEnabled: false,
      curveSegments: 12,
    });
    floorGeo.rotateX(Math.PI / 2);
    floorGeo.translate(0, 0.004, 0);
    const floorMat = glowFill
      ? makeMat({ color: 0x62a8d1, roughness: 0.25, metalness: 0.4, emissive: 0x1f6d96, emissiveIntensity: 0.72 })
      : pocketFloorMat;

    for (const sign of [1, -1]) {
      const fMesh = tagPart(new THREE.Mesh(frameGeo, accentMaterial), 'body');
      fMesh.position.set(Math.cos(angle) * radiusCenter, sign * (yTop - 0.002), Math.sin(angle) * radiusCenter);
      fMesh.rotation.y = -angle;
      const pMesh = tagPart(new THREE.Mesh(floorGeo, floorMat), 'body');
      pMesh.position.set(Math.cos(angle) * radiusCenter, sign * (yTop + 0.009), Math.sin(angle) * radiusCenter);
      pMesh.rotation.y = -angle;
      groups.rotorGroup.add(fMesh, pMesh);
    }
  };

  // Shared tiny recessed Torx/hex fastener pin helper
  const pinHeadGeo = applyMetricCylinderUvs(new THREE.CylinderGeometry(0.021, 0.021, 0.016, 6), 0.021, 0.016, accentUvScale);
  const pinMat = makeMat({ color: 0x3b424c, roughness: 0.3, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.005 });

  // Body-tier signature machined geometry
  if (bodyId === 'eq_body_tri_cheap') {
    // Kestrel-3: clean chamfered molded tri-shell with subtle recessed bearing seat collar ring
    const stepGeo = new THREE.RingGeometry(boreTopR + 0.006, boreTopR + 0.048, radialSegs);
    const stepMat = makeMat({ color: 0x262b33, roughness: 0.58, metalness: 0.12, pbr: 'plastic_molded', bumpScale: 0.006, side: THREE.DoubleSide });
    for (const sign of [1, -1]) {
      const seatRing = tagPart(new THREE.Mesh(stepGeo, stepMat), 'body');
      seatRing.rotation.x = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
      seatRing.position.y = sign * (bodyHalfY + 0.0012);
      groups.rotorGroup.add(seatRing);
    }
  } else if (bodyId === 'eq_body_bar') {
    // Stiletto-2: longitudinal milled fuller channels on both arms + crisp chamfered hub crown ring
    for (let i = 0; i < 2; i++) {
      const ang = i * Math.PI;
      addMilledFullerInlay(0.92, 0.42, 0.125, ang, bodyHalfY);
      if (isMicro) {
        for (const side of [-1, 1]) {
          const sAng = ang + side * 0.28;
          for (const sign of [1, -1]) {
            const pin = tagPart(new THREE.Mesh(pinHeadGeo, pinMat), 'body');
            pin.position.set(Math.cos(sAng) * 0.68, sign * (bodyHalfY + 0.002), Math.sin(sAng) * 0.68);
            groups.rotorGroup.add(pin);
          }
        }
      }
    }
    const crownProfile: THREE.Vector2[] = [];
    pushHardSeg(crownProfile, boreTopR + 0.045, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY - 0.002);
    pushHardSeg(crownProfile, boreTopR + 0.004, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY + 0.012);
    pushHardSeg(crownProfile, boreTopR + 0.004, bodyHalfY + 0.012, boreTopR + 0.035, bodyHalfY + 0.012);
    pushHardSeg(crownProfile, boreTopR + 0.035, bodyHalfY + 0.012, boreTopR + 0.045, bodyHalfY - 0.002);
    const crownGeo = buildMachinedLathe(crownProfile, radialSegs, accentUvScale, true);
    const crownTop = tagPart(new THREE.Mesh(crownGeo, accentMaterial), 'body');
    const crownBot = tagPart(new THREE.Mesh(crownGeo, accentMaterial), 'body');
    crownBot.rotation.x = Math.PI;
    groups.rotorGroup.add(crownTop, crownBot);
  } else if (bodyId === 'eq_body_tri_cnc') {
    // Apex-3: pocketed milled fullers along each arm + flush chamfered crown & shoulder Torx index pins
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      addMilledFullerInlay(0.86, 0.32, 0.135, ang, bodyHalfY);
      if (isMicro) {
        for (const s of [-1, 1]) {
          const sAng = ang + Math.PI / 3 + s * 0.16;
          for (const sign of [1, -1]) {
            const pin = tagPart(new THREE.Mesh(pinHeadGeo, pinMat), 'body');
            pin.position.set(Math.cos(sAng) * 0.70, sign * (bodyHalfY + 0.002), Math.sin(sAng) * 0.70);
            groups.rotorGroup.add(pin);
          }
        }
      }
    }
    const crownProf: THREE.Vector2[] = [];
    pushHardSeg(crownProf, boreTopR + 0.052, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY - 0.002);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY + 0.014);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY + 0.014, boreTopR + 0.040, bodyHalfY + 0.014);
    pushHardSeg(crownProf, boreTopR + 0.040, bodyHalfY + 0.014, boreTopR + 0.052, bodyHalfY - 0.002);
    const crownGeo = buildMachinedLathe(crownProf, radialSegs, accentUvScale, true);
    const cTop = tagPart(new THREE.Mesh(crownGeo, accentMaterial), 'body');
    const cBot = tagPart(new THREE.Mesh(crownGeo, accentMaterial), 'body');
    cBot.rotation.x = Math.PI;
    groups.rotorGroup.add(cTop, cBot);
  } else if (bodyId === 'eq_body_quad') {
    // Anvil-4: heavy cross-milled balance channels + chamfered shoulder gusset plates
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      addMilledFullerInlay(0.82, 0.26, 0.13, ang, bodyHalfY);
      if (isMicro) {
        const qAng = ang + Math.PI / 4;
        for (const sign of [1, -1]) {
          const pin = tagPart(new THREE.Mesh(pinHeadGeo, pinMat), 'body');
          pin.position.set(Math.cos(qAng) * 0.72, sign * (bodyHalfY + 0.002), Math.sin(qAng) * 0.72);
          groups.rotorGroup.add(pin);
        }
      }
    }
    const crownProf: THREE.Vector2[] = [];
    pushHardSeg(crownProf, boreTopR + 0.054, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY - 0.002);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY + 0.014);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY + 0.014, boreTopR + 0.042, bodyHalfY + 0.014);
    pushHardSeg(crownProf, boreTopR + 0.042, bodyHalfY + 0.014, boreTopR + 0.054, bodyHalfY - 0.002);
    const crownGeo = buildMachinedLathe(crownProf, radialSegs, accentUvScale, true);
    const cTop = tagPart(new THREE.Mesh(crownGeo, accentMaterial), 'body');
    const cBot = tagPart(new THREE.Mesh(crownGeo, accentMaterial), 'body');
    cBot.rotation.x = Math.PI;
    groups.rotorGroup.add(cTop, cBot);
  } else if (bodyId === 'eq_body_hex') {
    // Vortex-6: sleek integrated stepped turbine shroud joined tightly to every arm boss via sculpted spokes
    const shroudInR = tipDist + bossR - 0.025;
    const shroudOutR = shroudInR + 0.10;
    const sHalfY = depth * 0.44;
    const shroudProf: THREE.Vector2[] = [];
    pushHardSeg(shroudProf, shroudOutR - 0.020, -sHalfY, shroudInR + 0.016, -sHalfY);
    pushHardSeg(shroudProf, shroudInR + 0.016, -sHalfY, shroudInR, -sHalfY + 0.016);
    pushHardSeg(shroudProf, shroudInR, -sHalfY + 0.016, shroudInR, sHalfY - 0.016);
    pushHardSeg(shroudProf, shroudInR, sHalfY - 0.016, shroudInR + 0.016, sHalfY);
    pushHardSeg(shroudProf, shroudInR + 0.016, sHalfY, shroudOutR - 0.020, sHalfY);
    pushHardSeg(shroudProf, shroudOutR - 0.020, sHalfY, shroudOutR, sHalfY - 0.024);
    pushHardSeg(shroudProf, shroudOutR, sHalfY - 0.024, shroudOutR, -sHalfY + 0.024);
    pushHardSeg(shroudProf, shroudOutR, -sHalfY + 0.024, shroudOutR - 0.020, -sHalfY);
    const shroud = tagPart(new THREE.Mesh(
      buildMachinedLathe(shroudProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
      accentMaterial,
    ), 'body');
    shroud.castShadow = true;
    shroud.receiveShadow = true;
    groups.rotorGroup.add(shroud);

    // 6 luminous recessed harmonic pockets + solid radial airfoil bridges joining every lobe into the outer shroud
    const bridgeShape = createCapsuleShape(0.24, 0.14);
    const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
      depth: depth * 0.56,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.010,
      bevelSegments: Math.min(2, bevelSegs),
      curveSegments: Math.max(6, Math.min(10, Math.floor(radialSegs / 4))),
    });
    bridgeGeo.rotateX(Math.PI / 2);
    bridgeGeo.translate(0, depth * 0.28, 0);
    applyMetricExtrudeUvs(bridgeGeo, bridgeShape, depth * 0.56, 0.014, 0.010, accentUvScale);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const bridge = tagPart(new THREE.Mesh(bridgeGeo, accentMaterial), 'body');
      bridge.position.set(Math.cos(ang) * (tipDist + bossR * 0.86), 0, Math.sin(ang) * (tipDist + bossR * 0.86));
      bridge.rotation.y = -ang;
      groups.rotorGroup.add(bridge);

      addMilledFullerInlay(0.82, 0.24, 0.095, ang + Math.PI / 6, bodyHalfY, true);
    }
  }

  // ── 2. UNIQUE ARM WEIGHT INSERTS (5 TIERS, FLUSH CNC COUNTERBORE BEZELS) ───
  const awId = stats.equippedArmWeightId;
  const collarUvScale = awId === 'eq_aw_brass'
    ? getMaterialUvScale('knurled')
    : awId === 'eq_aw_orbital'
      ? getMaterialUvScale('carbon_weave')
      : sc.collarTier >= 6
        ? getMaterialUvScale('radial_lathe')
        : accentUvScale;

  // Pocket bezels are controlled by arm weight slot / housing upgrade / outer-weight brass tier (matching body finish when stock)
  const collarMat = awId === 'eq_aw_brass'
    ? makeMat({ color: 0xe6b44d, roughness: 0.18, metalness: 0.96, pbr: 'brass_copper', bumpScale: 0.012 })
    : awId === 'eq_aw_tungsten'
      ? makeMat({ color: 0x525861, roughness: 0.28, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.01 })
      : awId === 'eq_aw_orbital'
        ? makeMat({ color: 0x62a8d1, roughness: 0.2, metalness: 0.92, pbr: 'carbon_weave', useAlbedoMap: true, bumpScale: 0.016 })
        : sc.collarTier >= 10
          ? makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 0.99, pbr: 'brass_copper', clearcoat: 0.85, bumpScale: 0.006 })
          : sc.collarTier >= 8
            ? makeMat({ color: 0x6fa6c7, roughness: 0.16, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.006 })
            : sc.collarTier >= 6 || sc.outerWeightTier === 2
              ? makeMat({ color: 0xe0aa43, roughness: 0.19, metalness: 0.96, pbr: 'brass_copper', bumpScale: 0.009 })
              : sc.collarTier >= 3
                ? makeMat({ color: 0xd4dce6, roughness: 0.18, metalness: 0.96, pbr: 'brushed_metal', bumpScale: 0.006 })
                : sc.collarTier >= 1
                  ? makeMat({ color: 0x9aa4b0, roughness: 0.28, metalness: 0.92, pbr: 'brushed_metal', bumpScale: 0.009 })
                  : matDef.id === 'brass_c360' || matDef.id === 'gold_18k'
                    ? makeMat({ color: matDef.id === 'gold_18k' ? 0xf2cd6a : 0xdca84a, roughness: 0.18, metalness: 0.98, pbr: 'brass_copper', bumpScale: 0.008 })
                    : matDef.id === 'copper_c110' || matDef.id === 'phosphor_bronze' || matDef.id === 'beryllium_copper'
                      ? makeMat({ color: matDef.id === 'copper_c110' ? 0xc8744a : matDef.id === 'phosphor_bronze' ? 0xb5804d : 0xd69a5e, roughness: 0.2, metalness: 0.96, pbr: 'brass_copper', bumpScale: 0.008 })
                      : matDef.id === 'plastic_abs'
                        ? makeMat({ color: 0x343a44, roughness: 0.56, metalness: 0.14, pbr: 'plastic_molded', bumpScale: 0.008 })
                        : makeMat({ color: 0x6d7580, roughness: 0.36, metalness: 0.84, pbr: 'brushed_metal', bumpScale: 0.009 });

  // Shared flush machined counterbore bezel lining every arm pocket cleanly (zero puffy torus donuts!)
  const bzInR = holeR - 0.006;
  const bzOutR = Math.min(bossR - 0.06, holeR + bevelS + 0.032);
  const bzTopY = bodyHalfY + 0.011;
  const bzProfile: THREE.Vector2[] = [];
  pushHardSeg(bzProfile, bzInR, depth * 0.5 - 0.02, bzInR, bzTopY - 0.008);
  pushHardSeg(bzProfile, bzInR, bzTopY - 0.008, bzInR + 0.009, bzTopY);
  pushHardSeg(bzProfile, bzInR + 0.009, bzTopY, bzOutR - 0.016, bzTopY);
  pushHardSeg(bzProfile, bzOutR - 0.016, bzTopY, bzOutR, bodyHalfY - 0.002);
  pushHardSeg(bzProfile, bzOutR, bodyHalfY - 0.002, holeR + bevelS, bodyHalfY - 0.002);
  pushHardSeg(bzProfile, holeR + bevelS, bodyHalfY - 0.002, holeR + 0.001, depth * 0.5 - 0.02);
  pushHardSeg(bzProfile, holeR + 0.001, depth * 0.5 - 0.02, bzInR, depth * 0.5 - 0.02);
  const bzGeo = buildMachinedLathe(bzProfile, radialSegs, collarUvScale, true);

  // Prebuild reusable arm weight geometries once per build
  const pocketSleeveGeo = awId === 'eq_aw_none'
    ? applyMetricCylinderUvs(new THREE.CylinderGeometry(holeR - 0.004, holeR - 0.004, depth * 0.98, radialSegs, 1, true), holeR, depth, accentUvScale, false)
    : null;
  const pocketSleeveMat = awId === 'eq_aw_none'
    ? makeMat({ color: 0x3b424c, roughness: 0.48, metalness: 0.65, pbr: 'brushed_metal', bumpScale: 0.008, side: THREE.BackSide })
    : null;

  for (let i = 0; i < arms; i++) {
    const ang = (i / arms) * Math.PI * 2;
    const wx = Math.cos(ang) * tipDist;
    const wz = Math.sin(ang) * tipDist;

    // Dual-sided flush CNC counterbore bezel ring
    const topBz = tagPart(new THREE.Mesh(bzGeo, collarMat), 'armPocket');
    topBz.position.set(wx, 0, wz);
    const botBz = tagPart(new THREE.Mesh(bzGeo, collarMat), 'armPocket');
    botBz.position.set(wx, 0, wz);
    botBz.rotation.x = Math.PI;
    groups.rotorGroup.add(topBz, botBz);

    if (awId === 'eq_aw_none' && pocketSleeveGeo && pocketSleeveMat) {
      const sleeve = tagPart(new THREE.Mesh(pocketSleeveGeo, pocketSleeveMat), 'armPocket');
      sleeve.position.set(wx, 0, wz);
      groups.rotorGroup.add(sleeve);
    } else if (awId === 'eq_aw_steel') {
      // 304SS Press-Fit Slugs: turned stainless drum with chamfered crown & dual-sided dark hex-socket cap screw
      const sR = holeR - 0.007;
      const sY = bodyHalfY + 0.008;
      const slugProf: THREE.Vector2[] = [];
      pushHardSeg(slugProf, 0.0, -sY, sR - 0.018, -sY);
      pushHardSeg(slugProf, sR - 0.018, -sY, sR, -sY + 0.018);
      pushHardSeg(slugProf, sR, -sY + 0.018, sR, sY - 0.018);
      pushHardSeg(slugProf, sR, sY - 0.018, sR - 0.018, sY);
      pushHardSeg(slugProf, sR - 0.018, sY, sR * 0.62, sY);
      pushHardSeg(slugProf, sR * 0.62, sY, sR * 0.56, sY - 0.010);
      pushHardSeg(slugProf, sR * 0.56, sY - 0.010, sR * 0.48, sY);
      pushHardSeg(slugProf, sR * 0.48, sY, 0.0, sY);
      const slug = tagPart(new THREE.Mesh(
        buildMachinedLathe(slugProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
        makeMat({ color: 0xbac4cf, roughness: 0.18, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.007 }),
      ), 'armPocket');
      slug.position.set(wx, 0, wz);
      slug.castShadow = true;
      groups.rotorGroup.add(slug);

      const boltH = sY * 2 + 0.014;
      const bolt = tagPart(new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(sR * 0.30, sR * 0.30, boltH, 6), sR * 0.30, boltH, accentUvScale),
        makeMat({ color: 0x3b424c, roughness: 0.3, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.006 }),
      ), 'armPocket');
      bolt.position.set(wx, 0, wz);
      groups.rotorGroup.add(bolt);
    } else if (awId === 'eq_aw_brass') {
      // C360 Knurled Brass Cores: stepped turned brass crown with proud exposed diamond-knurled shoulder collar
      const bR = holeR - 0.006;
      const bY = bodyHalfY + 0.028;
      const brassProf: THREE.Vector2[] = [];
      pushHardSeg(brassProf, 0.0, -bY, bR * 0.62, -bY);
      pushHardSeg(brassProf, bR * 0.62, -bY, bR * 0.72, -bY + 0.016);
      pushHardSeg(brassProf, bR * 0.72, -bY + 0.016, bR * 0.90, -bY + 0.016);
      pushHardSeg(brassProf, bR * 0.90, -bY + 0.016, bR, -bY + 0.032);
      pushHardSeg(brassProf, bR, -bY + 0.032, bR, bY - 0.032);
      pushHardSeg(brassProf, bR, bY - 0.032, bR * 0.90, bY - 0.016);
      pushHardSeg(brassProf, bR * 0.90, bY - 0.016, bR * 0.72, bY - 0.016);
      pushHardSeg(brassProf, bR * 0.72, bY - 0.016, bR * 0.62, bY);
      pushHardSeg(brassProf, bR * 0.62, bY, 0.0, bY);
      const core = tagPart(new THREE.Mesh(
        buildMachinedLathe(brassProf, radialSegs, getMaterialUvScale('brass_copper'), true),
        makeMat({ color: 0xe8b54c, roughness: 0.18, metalness: 0.96, pbr: 'brass_copper', clearcoat: 0.35, bumpScale: 0.009 }),
      ), 'armPocket');
      core.position.set(wx, 0, wz);
      core.castShadow = true;

      // Exposed knurled brass collar band framing the stepped crown on both top and bottom faces
      const knurlMat = makeMat({ color: 0xdca43c, roughness: 0.24, metalness: 0.95, pbr: 'knurled', bumpScale: 0.028, side: THREE.DoubleSide });
      const knurlH = bY * 2 - 0.028;
      const knurlBand = tagPart(new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(bR + 0.004, bR + 0.004, knurlH, radialSegs, 1, true), bR, knurlH, getMaterialUvScale('knurled'), false),
        knurlMat,
      ), 'armPocket');
      knurlBand.position.set(wx, 0, wz);
      const knurlCapRingGeo = new THREE.RingGeometry(bR * 0.72, bR * 0.94, radialSegs);
      const kUv = knurlCapRingGeo.attributes.uv;
      const kPos = knurlCapRingGeo.attributes.position;
      const kScale = getMaterialUvScale('knurled') * 2.1;
      if (kUv && kPos) {
        for (let vi = 0; vi < kPos.count; vi++) {
          kUv.setXY(vi, kPos.getX(vi) * kScale + 0.5, kPos.getY(vi) * kScale + 0.5);
        }
        kUv.needsUpdate = true;
      }
      const kTop = tagPart(new THREE.Mesh(knurlCapRingGeo, knurlMat), 'armPocket');
      kTop.rotation.x = -Math.PI / 2;
      kTop.position.set(wx, bY - 0.014, wz);
      const kBot = tagPart(new THREE.Mesh(knurlCapRingGeo, knurlMat), 'armPocket');
      kBot.rotation.x = Math.PI / 2;
      kBot.position.set(wx, -(bY - 0.014), wz);
      groups.rotorGroup.add(core, knurlBand, kTop, kBot);
    } else if (awId === 'eq_aw_tungsten') {
      // W-95 Fluted Tungsten Drums: gunmetal dense core, 10 precision radial flutes, stainless snap-ring & center boss
      const tR = holeR - 0.008;
      const tY = bodyHalfY + 0.018;
      const coreProf: THREE.Vector2[] = [];
      pushHardSeg(coreProf, 0.0, -tY, tR * 0.56, -tY);
      pushHardSeg(coreProf, tR * 0.56, -tY, tR * 0.66, -tY + 0.016);
      pushHardSeg(coreProf, tR * 0.66, -tY + 0.016, tR * 0.90, -tY + 0.016);
      pushHardSeg(coreProf, tR * 0.90, -tY + 0.016, tR, -tY + 0.032);
      pushHardSeg(coreProf, tR, -tY + 0.032, tR, tY - 0.032);
      pushHardSeg(coreProf, tR, tY - 0.032, tR * 0.90, tY - 0.016);
      pushHardSeg(coreProf, tR * 0.90, tY - 0.016, tR * 0.66, tY - 0.016);
      pushHardSeg(coreProf, tR * 0.66, tY - 0.016, tR * 0.56, tY);
      pushHardSeg(coreProf, tR * 0.56, tY, 0.0, tY);
      const core = tagPart(new THREE.Mesh(
        buildMachinedLathe(coreProf, radialSegs, accentUvScale, true),
        makeMat({ color: 0x414750, roughness: 0.28, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.009 }),
      ), 'armPocket');
      core.position.set(wx, 0, wz);
      core.castShadow = true;
      groups.rotorGroup.add(core);

      const fluteMat = makeMat({ color: 0x67717e, roughness: 0.22, metalness: 0.96, pbr: 'brushed_metal', bumpScale: 0.005 });
      const fluteCount = isLowPoly ? 6 : 10;
      const fluteGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.038, tY * 1.9, 0.028), accentUvScale);
      for (let f = 0; f < fluteCount; f++) {
        const fa = (f / fluteCount) * Math.PI * 2;
        const flute = tagPart(new THREE.Mesh(fluteGeo, fluteMat), 'armPocket');
        flute.position.set(wx + Math.cos(fa) * (tR * 0.80), 0, wz + Math.sin(fa) * (tR * 0.80));
        flute.rotation.y = -fa;
        groups.rotorGroup.add(flute);
      }
      const clipMat = makeMat({ color: 0xc8d2de, roughness: 0.16, metalness: 0.98, pbr: 'lapped_mirror', bumpScale: 0.003 });
      for (const sign of [1, -1]) {
        const snap = tagPart(new THREE.Mesh(
          applyMetricTorusUvs(new THREE.TorusGeometry(tR * 0.62, 0.011, Math.max(6, Math.floor(tubeSegs * 0.5)), radialSegs, Math.PI * 1.92), tR * 0.62, 0.011, accentUvScale),
          clipMat,
        ), 'armPocket');
        snap.rotation.x = Math.PI / 2;
        snap.position.set(wx, sign * (tY - 0.010), wz);
        groups.rotorGroup.add(snap);
      }
    } else if (awId === 'eq_aw_orbital') {
      // CF-W Dual-Ring Ballast: carbon-weave outer sleeve cradling anodized gimbal ring & polished tungsten sphere
      const oR = holeR - 0.008;
      const sleeveProf: THREE.Vector2[] = [];
      pushHardSeg(sleeveProf, oR, -bodyHalfY, oR * 0.72, -bodyHalfY);
      pushHardSeg(sleeveProf, oR * 0.72, -bodyHalfY, oR * 0.68, -bodyHalfY + 0.016);
      pushHardSeg(sleeveProf, oR * 0.68, -bodyHalfY + 0.016, oR * 0.68, bodyHalfY - 0.016);
      pushHardSeg(sleeveProf, oR * 0.68, bodyHalfY - 0.016, oR * 0.72, bodyHalfY);
      pushHardSeg(sleeveProf, oR * 0.72, bodyHalfY, oR, bodyHalfY);
      pushHardSeg(sleeveProf, oR, bodyHalfY, oR, -bodyHalfY);
      const sleeve = tagPart(new THREE.Mesh(
        buildMachinedLathe(sleeveProf, radialSegs, getMaterialUvScale('carbon_weave'), false),
        makeMat({ color: 0xffffff, roughness: 0.28, metalness: 0.52, pbr: 'carbon_weave', useAlbedoMap: true, bumpScale: 0.016 }),
      ), 'armPocket');
      sleeve.position.set(wx, 0, wz);
      const gRing = tagPart(new THREE.Mesh(
        applyMetricTorusUvs(new THREE.TorusGeometry(oR * 0.58, 0.020, tubeSegs, radialSegs), oR * 0.58, 0.020, getMaterialUvScale('anodized_metal')),
        makeMat({ color: 0x62a8d1, roughness: 0.16, metalness: 0.95, pbr: 'anodized_metal', bumpScale: 0.005, emissive: 0x164a66, emissiveIntensity: 0.45 }),
      ), 'armPocket');
      gRing.rotation.x = Math.PI / 2;
      gRing.position.set(wx, 0, wz);
      const orbSegsW = isLowPoly ? 8 : Math.max(18, Math.floor(segs * 0.65));
      const orbSegsH = isLowPoly ? 6 : Math.max(14, Math.floor(segs * 0.45));
      const orb = tagPart(new THREE.Mesh(
        applyMetricSphereUvs(new THREE.SphereGeometry(oR * 0.42, orbSegsW, orbSegsH), oR * 0.42, getMaterialUvScale('lapped_mirror')),
        makeMat({ color: 0xd9e8f5, roughness: 0.05, metalness: 0.99, pbr: 'lapped_mirror', bumpScale: 0.002, clearcoat: 1.0 }),
      ), 'armPocket');
      orb.position.set(wx, 0, wz);
      groups.rotorGroup.add(sleeve, gRing, orb);
    }
  }

  // ── 3. UNIQUE OUTER WEIGHTS (4 TIERS, CONFORMAL & MECHANICALLY JOINED) ─────
  const owId = stats.equippedOuterWeightId;
  if (owId === 'eq_ow_copper_bands') {
    // C110 Heat-Sink Tip Caps: conformal copper crescent bumper caps wrapping snugly around each arm boss
    const cuMat = makeMat({ color: 0xc8744a, roughness: 0.22, metalness: 0.97, pbr: 'brass_copper', bumpScale: 0.008 });
    const capShape = createCrescentArcShape(bossR - 0.032, bossR + 0.052, Math.PI * 0.44);
    const capDepth = depth * 0.72;
    const capGeo = new THREE.ExtrudeGeometry(capShape, {
      depth: capDepth,
      bevelEnabled: true,
      bevelThickness: bevelT * 0.92,
      bevelSize: 0.020,
      bevelSegments: Math.min(3, bevelSegs),
      curveSegments: Math.max(8, Math.min(24, radialSegs)),
    });
    capGeo.rotateX(Math.PI / 2);
    capGeo.translate(0, capDepth * 0.5, 0);
    applyMetricExtrudeUvs(capGeo, capShape, capDepth, bevelT * 0.92, 0.020, getMaterialUvScale('brass_copper'));

    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;
      const cap = tagPart(new THREE.Mesh(capGeo, cuMat), 'outerWeight');
      cap.position.set(wx, 0, wz);
      cap.rotation.y = -ang;
      cap.castShadow = true;
      groups.rotorGroup.add(cap);

      if (isMicro) {
        for (const aOff of [-0.46, 0.46]) {
          const pa = ang + aOff;
          for (const sign of [1, -1]) {
            const pin = tagPart(new THREE.Mesh(pinHeadGeo, pinMat), 'outerWeight');
            pin.position.set(wx + Math.cos(pa) * (bossR + 0.010), sign * (capDepth * 0.5 + bevelT * 0.92 + 0.002), wz + Math.sin(pa) * (bossR + 0.010));
            groups.rotorGroup.add(pin);
          }
        }
      }
    }
  } else if (owId === 'eq_ow_tung_collars') {
    // W-95 Perimeter Shrouds: heavy dark tungsten stepped crescent blocks bolted flush onto each arm tip
    const tMat = makeMat({ color: 0x454b54, roughness: 0.26, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.01 });
    const shShape = createCrescentArcShape(bossR - 0.026, bossR + 0.078, Math.PI * 0.48);
    const shDepth = depth * 0.86;
    const shGeo = new THREE.ExtrudeGeometry(shShape, {
      depth: shDepth,
      bevelEnabled: true,
      bevelThickness: bevelT * 1.0,
      bevelSize: 0.022,
      bevelSegments: Math.min(3, bevelSegs),
      curveSegments: Math.max(8, Math.min(26, radialSegs)),
    });
    shGeo.rotateX(Math.PI / 2);
    shGeo.translate(0, shDepth * 0.5, 0);
    applyMetricExtrudeUvs(shGeo, shShape, shDepth, bevelT * 1.0, 0.022, accentUvScale);

    const boltMat = makeMat({ color: 0xc8d2de, roughness: 0.2, metalness: 0.96, pbr: 'lapped_mirror', bumpScale: 0.004 });
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;
      const shroud = tagPart(new THREE.Mesh(shGeo, tMat), 'outerWeight');
      shroud.position.set(wx, 0, wz);
      shroud.rotation.y = -ang;
      shroud.castShadow = true;
      groups.rotorGroup.add(shroud);

      if (isMicro) {
        for (const aOff of [-0.62, 0, 0.62]) {
          const pa = ang + aOff;
          for (const sign of [1, -1]) {
            const bolt = tagPart(new THREE.Mesh(pinHeadGeo, boltMat), 'outerWeight');
            bolt.position.set(wx + Math.cos(pa) * (bossR + 0.026), sign * (shDepth * 0.5 + bevelT * 1.0 + 0.003), wz + Math.sin(pa) * (bossR + 0.026));
            groups.rotorGroup.add(bolt);
          }
        }
      }
    }
  } else if (owId === 'eq_ow_gyro_rim') {
    // Aurelia Gyro Flywheel Rim: sleek stepped machined brass flywheel ring joined flush to every arm boss via radial bridge tabs
    const rimMat = makeMat({ color: 0xe6af52, roughness: 0.16, metalness: 0.97, pbr: 'radial_lathe', clearcoat: 0.65 });
    const hasHexShroud = bodyId === 'eq_body_hex';
    const rimInR = tipDist + bossR + (hasHexShroud ? 0.048 : 0.025);
    const rimOutR = rimInR + (hasHexShroud ? 0.095 : 0.115);
    const rHalfY = hasHexShroud ? (bodyHalfY * 0.86) : (bodyHalfY * 0.92);
    const rimProf: THREE.Vector2[] = [];
    pushHardSeg(rimProf, rimOutR - 0.024, -rHalfY, rimInR + 0.018, -rHalfY);
    pushHardSeg(rimProf, rimInR + 0.018, -rHalfY, rimInR, -rHalfY + 0.018);
    pushHardSeg(rimProf, rimInR, -rHalfY + 0.018, rimInR, rHalfY - 0.018);
    pushHardSeg(rimProf, rimInR, rHalfY - 0.018, rimInR + 0.018, rHalfY);
    pushHardSeg(rimProf, rimInR + 0.018, rHalfY, rimOutR - 0.024, rHalfY);
    pushHardSeg(rimProf, rimOutR - 0.024, rHalfY, rimOutR, rHalfY - 0.034);
    pushHardSeg(rimProf, rimOutR, rHalfY - 0.034, rimOutR, -rHalfY + 0.034);
    pushHardSeg(rimProf, rimOutR, -rHalfY + 0.034, rimOutR - 0.024, -rHalfY);
    const rim = tagPart(new THREE.Mesh(
      buildMachinedLathe(rimProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
      rimMat,
    ), 'outerWeight');
    rim.castShadow = true;
    rim.receiveShadow = true;
    groups.rotorGroup.add(rim);

    // Structural beveled bridge lugs anchoring every arm boss directly into the flywheel rim
    const spokeStart = tipDist + bossR - 0.055;
    const spokeEnd = rimInR + 0.032;
    const spokeLen = Math.max(0.14, spokeEnd - spokeStart);
    const spokeMidR = (spokeStart + spokeEnd) * 0.5;
    const spokeWidth = hasHexShroud ? 0.19 : 0.22;
    const spokeShape = createCapsuleShape(spokeLen, spokeWidth);
    const spokeDepth = depth * 0.68;
    const spokeGeo = new THREE.ExtrudeGeometry(spokeShape, {
      depth: spokeDepth,
      bevelEnabled: true,
      bevelThickness: bevelT * 0.5,
      bevelSize: 0.012,
      bevelSegments: Math.min(2, bevelSegs),
      curveSegments: Math.max(6, Math.min(10, Math.floor(radialSegs / 4))),
    });
    spokeGeo.rotateX(Math.PI / 2);
    spokeGeo.translate(0, spokeDepth * 0.5, 0);
    applyMetricExtrudeUvs(spokeGeo, spokeShape, spokeDepth, bevelT * 0.5, 0.012, getMaterialUvScale('radial_lathe'));
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const spoke = tagPart(new THREE.Mesh(spokeGeo, rimMat), 'outerWeight');
      spoke.position.set(Math.cos(ang) * spokeMidR, 0, Math.sin(ang) * spokeMidR);
      spoke.rotation.y = -ang;
      spoke.castShadow = true;
      groups.rotorGroup.add(spoke);
    }

    const innerGlow = tagPart(new THREE.Mesh(
      new THREE.TorusGeometry(rimInR + 0.008, 0.010, Math.max(6, Math.floor(tubeSegs * 0.5)), radialSegs),
      new THREE.MeshBasicMaterial({ color: 0xf2b55c, transparent: true, opacity: 0.55 }),
    ), 'outerWeight');
    innerGlow.rotation.x = Math.PI / 2;
    innerGlow.position.y = rHalfY - 0.008;
    groups.rotorGroup.add(innerGlow);
  } else if (owId === 'eq_ow_none' && sc.outerWeightTier >= 2) {
    // Independent outer weight upgrade crescent trim when no outer weight item is equipped
    const owColor =
      sc.outerWeightTier >= 9 ? 0xf2b55c
        : sc.outerWeightTier >= 7 ? 0x8c9aa8
          : sc.outerWeightTier >= 5 ? 0x525862
            : sc.outerWeightTier >= 3 ? 0xc8744a
              : 0xe0aa43;
    const owPbr: ProceduralMaterialKind =
      sc.outerWeightTier >= 9 || sc.outerWeightTier <= 4 ? 'brass_copper' : 'brushed_metal';
    const owTrimMat = makeMat({ color: owColor, roughness: Math.max(0.14, 0.30 - sc.outerWeightTier * 0.015), metalness: 0.96, pbr: owPbr, bumpScale: 0.008 });
    const trimShape = createCrescentArcShape(bossR - 0.02, bossR + 0.028, Math.PI * 0.36);
    const trimGeo = new THREE.ExtrudeGeometry(trimShape, {
      depth: depth * 0.48,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.010,
      bevelSegments: Math.min(2, bevelSegs),
      curveSegments: Math.max(8, Math.min(20, radialSegs)),
    });
    trimGeo.rotateX(Math.PI / 2);
    trimGeo.translate(0, depth * 0.24, 0);
    applyMetricExtrudeUvs(trimGeo, trimShape, depth * 0.48, 0.014, 0.010, getMaterialUvScale(owPbr));
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const trim = tagPart(new THREE.Mesh(trimGeo, owTrimMat), 'outerWeight');
      trim.position.set(Math.cos(ang) * tipDist, 0, Math.sin(ang) * tipDist);
      trim.rotation.y = -ang;
      groups.rotorGroup.add(trim);
    }
  }

  // ── 4. INDEPENDENT BEARING SUB-COMPONENTS (RACE, BALLS, CAGE, LUBE, SEALS) ──
  // Every bearing core renders its own dedicated procedural texture set on ALL material tiers.
  // Rusty 608 Hardware Bearing ALWAYS remains visibly rusty regardless of sub-component upgrades.
  const bearingRecipe = BEARING_TEXTURE_RECIPES[stats.equippedBearingId];
  const bearingTexSet = pbrLib.getBearingTexture(stats.equippedBearingId);
  const metalBearingVisual = METAL_BEARING_VISUALS[stats.equippedBearingId] ?? null;
  const raceUseRust = isRustedBearing;
  const bearingBump = isRustedBearing
    ? 0.032
    : bearingRecipe?.pattern === 'chronos_lattice'
      ? 0.018
      : bearingRecipe && bearingRecipe.bumpContrast >= 0.6
        ? 0.014
        : 0.008;

  const raceMat = isRustedBearing
    ? makeMat({
        color: 0xffffff,
        roughness: 1.0,
        metalness: 0.55,
        clearcoat: 0,
        texSet: bearingTexSet,
        directRoughness: true,
        pbr: 'rusty',
        useAlbedoMap: true,
        bumpScale: bearingBump,
        side: THREE.DoubleSide,
      })
    : metalBearingVisual
      ? makeMat({
          color: 0xffffff,
          roughness: 1.0,
          metalness: metalBearingVisual.raceMetal,
          texSet: bearingTexSet,
          directRoughness: true,
          useAlbedoMap: true,
          bumpScale: bearingBump,
          clearcoat: metalBearingVisual.raceRough <= 0.12 ? 0.55 : 0.12,
          side: THREE.DoubleSide,
        })
      : isChromeBearing
        ? makeMat({
            color: 0xffffff,
            roughness: sc.raceTier >= 9 ? 0.72 : sc.raceTier >= 6 ? 0.82 : 1.0,
            metalness: 0.99,
            texSet: bearingTexSet,
            directRoughness: true,
            useAlbedoMap: true,
            clearcoat: sc.raceTier >= 6 ? 0.55 : 0.18,
            bumpScale: bearingBump,
            side: THREE.DoubleSide,
          })
        : isHybridBearing
          ? makeMat({
              color: 0xffffff,
              roughness: sc.raceTier >= 6 ? 0.78 : 1.0,
              metalness: 0.95,
              texSet: bearingTexSet,
              directRoughness: true,
              useAlbedoMap: true,
              clearcoat: sc.raceTier >= 6 ? 0.48 : 0.18,
              bumpScale: bearingBump,
              side: THREE.DoubleSide,
            })
          : isFullCeramicBearing
            ? makeMat({
                color: 0xffffff,
                roughness: 0.9,
                metalness: 0.12,
                clearcoat: 1.0,
                texSet: bearingTexSet,
                directRoughness: true,
                useAlbedoMap: true,
                bumpScale: bearingBump,
                side: THREE.DoubleSide,
              })
            : isMaglevBearing
              ? makeMat({
                  color: 0xffffff,
                  roughness: 0.92,
                  metalness: 0.94,
                  texSet: bearingTexSet,
                  directRoughness: true,
                  useAlbedoMap: true,
                  bumpScale: bearingBump,
                  emissive: 0x164a66,
                  emissiveIntensity: 0.55,
                  side: THREE.DoubleSide,
                })
              : makeMat({
                  color: 0xffffff,
                  roughness: 0.9,
                  metalness: 1.0,
                  texSet: bearingTexSet,
                  directRoughness: true,
                  useAlbedoMap: true,
                  bumpScale: bearingBump,
                  clearcoat: 0.9,
                  emissive: 0x5c3c0e,
                  emissiveIntensity: 0.45,
                  side: THREE.DoubleSide,
                });

  const ballUseRust = isRustedBearing;
  const polishFactor = sc.ballFinishTier > 0 ? Math.max(0.45, 1 - sc.ballFinishTier * 0.055) : 1.0;
  const ballClearcoat = sc.ballFinishTier > 0 ? Math.min(1.0, 0.25 + sc.ballFinishTier * 0.075) : 0;
  const ballMat = isRustedBearing
    ? makeMat({
        color: 0xffffff,
        roughness: 1.0,
        metalness: 0.5,
        clearcoat: 0,
        texSet: bearingTexSet,
        directRoughness: true,
        pbr: 'rusty',
        useAlbedoMap: true,
        bumpScale: 0.028,
      })
    : metalBearingVisual
      ? makeMat({
          color: stats.equippedBearingId === 'eq_br_tungsten_carbide' ? 0x8f98a6 : 0xffffff,
          roughness: Math.max(0.32, polishFactor * 0.8),
          metalness: metalBearingVisual.ballMetal,
          clearcoat: Math.max(metalBearingVisual.ballRough <= 0.1 ? 0.75 : 0.24, ballClearcoat * 0.8),
          texSet: bearingTexSet,
          directRoughness: true,
          useAlbedoMap: true,
          bumpScale: Math.max(0.004, bearingBump * 0.7),
        })
      : isChromeBearing
        ? makeMat({
            color: sc.ballTier >= 6 ? 0x3b424c : 0xffffff,
            roughness: Math.max(0.3, polishFactor * 0.75),
            metalness: sc.ballTier >= 6 ? 0.28 : 1.0,
            clearcoat: Math.max(0.8, ballClearcoat),
            iridescence: sc.ballTier >= 8 ? 0.7 : 0,
            texSet: bearingTexSet,
            directRoughness: true,
            useAlbedoMap: true,
            bumpScale: 0.005,
          })
        : isHybridBearing
          ? makeMat({
              // Keep dark Si3N4 ceramic ball contrast while retaining the bearing's unique texture
              color: 0x454c57,
              roughness: Math.max(0.28, polishFactor * 0.72),
              metalness: 0.25,
              clearcoat: 1.0,
              texSet: bearingTexSet,
              directRoughness: true,
              useAlbedoMap: true,
              bumpScale: 0.005,
            })
          : isFullCeramicBearing
            ? makeMat({
                color: 0xffffff,
                roughness: Math.max(0.28, polishFactor * 0.7),
                metalness: 0.08,
                clearcoat: 1.0,
                texSet: bearingTexSet,
                directRoughness: true,
                useAlbedoMap: true,
                bumpScale: 0.004,
              })
            : isMaglevBearing
              ? makeMat({
                  color: 0xcceeff,
                  roughness: 0.62,
                  metalness: 0.88,
                  clearcoat: 0.85,
                  texSet: bearingTexSet,
                  directRoughness: true,
                  useAlbedoMap: true,
                  bumpScale: 0.006,
                  emissive: 0x2279a3,
                  emissiveIntensity: 0.65,
                })
              : makeMat({
                  color: 0xffe8b0,
                  roughness: 0.52,
                  metalness: 1.0,
                  clearcoat: 0.9,
                  texSet: bearingTexSet,
                  directRoughness: true,
                  useAlbedoMap: true,
                  bumpScale: 0.008,
                  emissive: 0xd99b43,
                  emissiveIntensity: 0.85,
                });

  const raceUvScale =
    bearingRecipe?.uvScale ??
    (raceUseRust ? getMaterialUvScale('rusty') : getMaterialUvScale(metalBearingVisual?.racePbr ?? 'radial_lathe'));
  if ('side' in raceMat) raceMat.side = THREE.FrontSide;
  const raceFaceMat = raceMat;

  // ── REAL-WORLD DEEP-GROOVE BALL BEARING GEOMETRY (ISO 608 / R188 CAD ratios) ──
  const bOuterR = 0.568; // flush press-fit OD against body bore (0.560 + overlap)
  const bInnerBoreR = 0.205; // authentic hollow through-bore ID (~36% of OD)
  const bHalfW = 0.162; // low-profile R188 width (inset cleanly into chamfered body bore)
  const bChamfer = 0.013; // crisp 45° machined corner chamfer
  const bPitchR = BEARING_PITCH_R; // exact midpoint pitch circle radius
  const bBallR = BEARING_BALL_R; // ball radius (dia 0.176, ~1.84x width ratio)
  const bGrooveR = bBallR * 1.045; // 52% ISO osculation deep-groove conformity
  const bOuterLandR = 0.448; // symmetric outer race shoulder land
  const bInnerLandR = 0.324; // symmetric inner race shoulder land
  const bGrooveDy = Math.sqrt(Math.max(0.0001, bGrooveR * bGrooveR - (bOuterLandR - bPitchR) * (bOuterLandR - bPitchR)));
  const bArcHalfAng = Math.asin(Math.min(0.99, bGrooveDy / bGrooveR));
  const grooveSteps = Math.max(12, Math.floor(tubeSegs * 0.75));
  const sealShelfR = bOuterLandR + 0.022;
  const sealShelfBotY = bHalfW - 0.042;
  const sealShelfTopY = bHalfW - 0.022;

  // 1) Solid thick-walled outer race with flat ground faces, 45° chamfers, seal counterbores & concave groove
  // Clockwise winding in (r, y) produces true outward normals on every face
  const outerProfile: THREE.Vector2[] = [];
  // Bottom ground face (going left: -R, normal -Y)
  pushHardSeg(outerProfile, bOuterR - bChamfer, -bHalfW, bOuterLandR + 0.010, -bHalfW);
  // Bottom inner chamfer & lower seal counterbore notch
  pushHardSeg(outerProfile, bOuterLandR + 0.010, -bHalfW, bOuterLandR, -bHalfW + 0.010);
  pushHardSeg(outerProfile, bOuterLandR, -bHalfW + 0.010, bOuterLandR, -sealShelfTopY);
  pushHardSeg(outerProfile, bOuterLandR, -sealShelfTopY, sealShelfR, -sealShelfTopY);
  pushHardSeg(outerProfile, sealShelfR, -sealShelfTopY, sealShelfR, -sealShelfBotY);
  pushHardSeg(outerProfile, sealShelfR, -sealShelfBotY, bOuterLandR, -sealShelfBotY);
  // Lower inner land up to groove lip
  pushHardSeg(outerProfile, bOuterLandR, -sealShelfBotY, bOuterLandR, -bGrooveDy);
  // Smooth concave deep-groove circular arc (welded normals for realistic rolling reflection!)
  for (let i = 0; i <= grooveSteps; i++) {
    const t = i / grooveSteps;
    const th = -bArcHalfAng + t * bArcHalfAng * 2;
    outerProfile.push(new THREE.Vector2(bPitchR + bGrooveR * Math.cos(th), bGrooveR * Math.sin(th)));
  }
  // Upper inner land & upper seal counterbore notch
  pushHardSeg(outerProfile, bOuterLandR, bGrooveDy, bOuterLandR, sealShelfBotY);
  pushHardSeg(outerProfile, bOuterLandR, sealShelfBotY, sealShelfR, sealShelfBotY);
  pushHardSeg(outerProfile, sealShelfR, sealShelfBotY, sealShelfR, sealShelfTopY);
  pushHardSeg(outerProfile, sealShelfR, sealShelfTopY, bOuterLandR, sealShelfTopY);
  pushHardSeg(outerProfile, bOuterLandR, sealShelfTopY, bOuterLandR, bHalfW - 0.010);
  pushHardSeg(outerProfile, bOuterLandR, bHalfW - 0.010, bOuterLandR + 0.010, bHalfW);
  // Top ground face (going right: +R, normal +Y)
  pushHardSeg(outerProfile, bOuterLandR + 0.010, bHalfW, bOuterR - bChamfer, bHalfW);
  // Top OD chamfer & straight outer cylindrical wall (normal +R)
  pushHardSeg(outerProfile, bOuterR - bChamfer, bHalfW, bOuterR, bHalfW - bChamfer);
  pushHardSeg(outerProfile, bOuterR, bHalfW - bChamfer, bOuterR, -bHalfW + bChamfer);
  pushHardSeg(outerProfile, bOuterR, -bHalfW + bChamfer, bOuterR - bChamfer, -bHalfW);

  const outerRaceMesh = tagPart(new THREE.Mesh(
    buildMachinedLathe(outerProfile, radialSegs, raceUvScale, !raceUseRust),
    raceFaceMat,
  ), 'raceway');
  outerRaceMesh.castShadow = true;
  outerRaceMesh.receiveShadow = true;
  groups.rotorGroup.add(outerRaceMesh);

  // Subtle laser-etched designation ring on the flat ground top face of the outer race
  if (!raceUseRust && !isLowPoly) {
    const faceLabel = metalBearingVisual
      ? metalBearingVisual.label
      : sc.raceTier >= 10 || isChronosBearing ? 'CHRONOS'
        : isMaglevBearing ? 'MAGLEV'
          : sc.raceTier >= 8 || isFullCeramicBearing ? 'ZRO2'
            : sc.raceTier >= 6 || isHybridBearing ? 'SI3N4'
              : 'ABEC-7';
    const faceSpec = metalBearingVisual?.specText ?? 'R188-ISO';
    const isDarkRace = metalBearingVisual
      ? metalBearingVisual.isDark
      : isMaglevBearing ||
        (sc.raceTier === 0 && isHybridBearing) ||
        sc.raceTier === 1;
    const faceDecal = tagPart(new THREE.Mesh(
      new THREE.RingGeometry(bOuterLandR + 0.012, bOuterR - bChamfer - 0.002, radialSegs),
      new THREE.MeshBasicMaterial({
        map: getBearingFaceMarkingTexture(faceLabel, isDarkRace, faceSpec),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ), 'raceway');
    faceDecal.rotation.x = -Math.PI / 2;
    faceDecal.position.y = bHalfW + 0.0012;
    groups.rotorGroup.add(faceDecal);
  }

  // 2) Solid hollow thick-walled inner race with through-bore, chamfers & matching concave raceway groove
  const innerProfile: THREE.Vector2[] = [];
  // Bottom ground face (going left: -R, normal -Y)
  pushHardSeg(innerProfile, bInnerLandR - 0.010, -bHalfW, bInnerBoreR + bChamfer, -bHalfW);
  // Bottom ID chamfer & straight hollow bore wall going up (normal -R)
  pushHardSeg(innerProfile, bInnerBoreR + bChamfer, -bHalfW, bInnerBoreR, -bHalfW + bChamfer);
  pushHardSeg(innerProfile, bInnerBoreR, -bHalfW + bChamfer, bInnerBoreR, bHalfW - bChamfer);
  pushHardSeg(innerProfile, bInnerBoreR, bHalfW - bChamfer, bInnerBoreR + bChamfer, bHalfW);
  // Top ground face (going right: +R, normal +Y)
  pushHardSeg(innerProfile, bInnerBoreR + bChamfer, bHalfW, bInnerLandR - 0.010, bHalfW);
  // Top outer chamfer & shoulder land down to groove lip
  pushHardSeg(innerProfile, bInnerLandR - 0.010, bHalfW, bInnerLandR, bHalfW - 0.010);
  pushHardSeg(innerProfile, bInnerLandR, bHalfW - 0.010, bInnerLandR, bGrooveDy);
  // Smooth concave outer groove matching balls
  for (let i = 0; i <= grooveSteps; i++) {
    const t = i / grooveSteps;
    const th = bArcHalfAng - t * bArcHalfAng * 2;
    innerProfile.push(new THREE.Vector2(bPitchR - bGrooveR * Math.cos(th), bGrooveR * Math.sin(th)));
  }
  // Bottom outer shoulder land & chamfer closing back to start
  pushHardSeg(innerProfile, bInnerLandR, -bGrooveDy, bInnerLandR, -bHalfW + 0.010);
  pushHardSeg(innerProfile, bInnerLandR, -bHalfW + 0.010, bInnerLandR - 0.010, -bHalfW);

  const innerRace = tagPart(new THREE.Mesh(
    buildMachinedLathe(innerProfile, radialSegs, raceUvScale, !raceUseRust),
    raceFaceMat,
  ), 'raceway');
  innerRace.castShadow = true;
  innerRace.receiveShadow = true;
  groups.hubCapGroup.add(innerRace);

  // 3) Precision rolling balls seated squarely on the mid-plane pitch circle (y = 0)
  const ballCount = isChronosBearing && !isLowPoly ? Math.max(10, cfg.ballCount) : cfg.ballCount;
  const ballGeo = applyMetricSphereUvs(
    new THREE.SphereGeometry(
      bBallR,
      isLowPoly ? 8 : Math.max(20, Math.floor(segs * 0.85)),
      isLowPoly ? 6 : Math.max(16, Math.floor(segs * 0.65)),
    ),
    bBallR,
    ballUseRust ? getMaterialUvScale('rusty') * 2.2 : raceUvScale * 1.4,
  );
  const bearingBallsMesh = tagPart(new THREE.InstancedMesh(ballGeo, ballMat, ballCount), 'balls');
  const orbitR = bPitchR;
  for (let i = 0; i < ballCount; i++) {
    const a = (i / ballCount) * Math.PI * 2;
    _dummy.position.set(Math.cos(a) * orbitR, 0, Math.sin(a) * orbitR);
    _dummy.rotation.set(0, i * 1.13, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    bearingBallsMesh.setMatrixAt(i, _dummy.matrix);
  }
  bearingBallsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bearingBallsMesh.computeBoundingSphere();
  groups.cageGroup.add(bearingBallsMesh);

  // 4) Realistic scalloped snap-in crown / riveted ribbon cage (zero wire-through-balls!)
  const cageUseRust = isRustedBearing;
  const cageUvScale = raceUvScale;
  const cageTintHex = (() => {
    if (isRustedBearing) return 0xffffff;
    if (stats.equippedBearingId === 'eq_br_tungsten_carbide') return 0xf2d08a;
    if (stats.equippedBearingId === 'eq_br_m50_tool' || stats.equippedBearingId === 'eq_br_inconel') return 0xe8c896;
    if (
      stats.equippedBearingId === 'eq_br_aluminum' ||
      stats.equippedBearingId === 'eq_br_titanium' ||
      stats.equippedBearingId === 'eq_br_invar' ||
      stats.equippedBearingId === 'eq_br_osmium'
    ) {
      return 0xaec8e0;
    }
    if (isChromeBearing) return 0xe8d0a0;
    if (isFullCeramicBearing) return 0xebe0ce;
    return 0xd6dce4;
  })();
  const retainerMat = isRustedBearing
    ? makeMat({
        color: 0xffffff,
        roughness: 1.0,
        metalness: 0.4,
        clearcoat: 0,
        texSet: bearingTexSet,
        directRoughness: true,
        pbr: 'rusty',
        useAlbedoMap: true,
        bumpScale: 0.028,
      })
    : makeMat({
        color: cageTintHex,
        roughness: 1.0,
        metalness: metalBearingVisual ? metalBearingVisual.cageMetal : isFullCeramicBearing ? 0.1 : 0.92,
        texSet: bearingTexSet,
        directRoughness: true,
        useAlbedoMap: true,
        bumpScale: Math.max(0.006, bearingBump * 0.85),
        emissive: isMaglevBearing ? 0x1a5f80 : isChronosBearing ? 0x805110 : 0x000000,
        emissiveIntensity: isMaglevBearing ? 0.5 : isChronosBearing ? 0.65 : 0,
      });

  // Continuous precision backing spine ring cleanly BELOW balls (y = -0.118..-0.095, zero ball clipping)
  const cageInR = bInnerLandR + 0.015; // 0.339
  const cageOutR = bOuterLandR - 0.015; // 0.433
  const spineBotY = -0.120;
  const spineTopY = -0.096;
  const spineProfile: THREE.Vector2[] = [];
  pushHardSeg(spineProfile, cageOutR, spineBotY, cageInR, spineBotY);
  pushHardSeg(spineProfile, cageInR, spineBotY, cageInR, spineTopY);
  pushHardSeg(spineProfile, cageInR, spineTopY, cageOutR, spineTopY);
  pushHardSeg(spineProfile, cageOutR, spineTopY, cageOutR, spineBotY);
  const spineRing = tagPart(new THREE.Mesh(
    buildMachinedLathe(spineProfile, radialSegs, cageUvScale, !cageUseRust),
    retainerMat,
  ), 'cage');
  groups.cageGroup.add(spineRing);

  // Scalloped concave separator bridges situated strictly BETWEEN neighboring balls with real pocket clearance
  const sectorStep = (Math.PI * 2) / ballCount;
  const ballClearR = bBallR + 0.008;
  const maxHalfArc = sectorStep * 0.5 - Math.asin(Math.min(0.95, ballClearR / bPitchR));
  const halfSpan = Math.max(0.032, maxHalfArc * 0.94);

  const bridgeShape = new THREE.Shape();
  bridgeShape.absarc(0, 0, cageOutR, -halfSpan, halfSpan, false);
  bridgeShape.absarc(0, 0, cageInR, halfSpan, -halfSpan, true);
  const bridgeH = 0.146; // spans from spine top (-0.096) up to +0.050 (cradling ball mid-height!)
  const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
    depth: bridgeH,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.004,
    bevelSegments: Math.min(2, bevelSegs),
    curveSegments: isLowPoly ? 4 : 8,
  });
  bridgeGeo.rotateX(Math.PI / 2);
  bridgeGeo.translate(0, spineTopY + bridgeH, 0);
  applyMetricExtrudeUvs(bridgeGeo, bridgeShape, bridgeH, 0.006, 0.004, cageUvScale);

  const bridgesInst = tagPart(new THREE.InstancedMesh(bridgeGeo, retainerMat, ballCount), 'cage');
  const showRivets =
    isMicro && (
      isRustedBearing || Boolean(metalBearingVisual) || sc.cageTier === 1 || sc.cageTier === 2 || sc.cageTier === 3 || sc.cageTier >= 7 ||
      (sc.cageTier === 0 && (isChromeBearing || isHybridBearing))
    );
  const rivetMat = showRivets
    ? makeMat({
        color: isRustedBearing ? 0xffffff : cageTintHex,
        roughness: isRustedBearing ? 1.0 : 0.85,
        metalness: isRustedBearing ? 0.45 : 0.96,
        texSet: bearingTexSet,
        directRoughness: true,
        pbr: isRustedBearing ? 'rusty' : undefined,
        useAlbedoMap: true,
        bumpScale: isRustedBearing ? 0.018 : 0.006,
      })
    : null;
  const rivetGeo = rivetMat ? new THREE.SphereGeometry(0.015, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55) : null;
  const rivetsInst = rivetMat && rivetGeo ? tagPart(new THREE.InstancedMesh(rivetGeo, rivetMat, ballCount), 'cage') : null;

  for (let i = 0; i < ballCount; i++) {
    const midAng = (i + 0.5) * sectorStep;
    _dummy.position.set(0, 0, 0);
    _dummy.rotation.set(0, -midAng, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    bridgesInst.setMatrixAt(i, _dummy.matrix);

    if (rivetsInst) {
      _dummy.position.set(Math.cos(midAng) * bPitchR, spineTopY + bridgeH + 0.004, Math.sin(midAng) * bPitchR);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 0.72, 1);
      _dummy.updateMatrix();
      rivetsInst.setMatrixAt(i, _dummy.matrix);
    }
  }
  bridgesInst.computeBoundingSphere();
  groups.cageGroup.add(bridgesInst);
  if (rivetsInst) {
    rivetsInst.computeBoundingSphere();
    groups.cageGroup.add(rivetsInst);
  }

  // 5) Real recessed outer-shoulder seal/shield carrier rings seated in the machined counterbore groove
  if (sc.sealTier >= 1) {
    const sealPbr: ProceduralMaterialKind = sc.sealTier >= 7 ? 'radial_lathe' : sc.sealTier >= 4 ? 'brushed_metal' : 'elastomer_rubber';
    const sealMat = sc.sealTier >= 7
      ? makeMat({ color: 0xd9a852, roughness: 0.18, metalness: 0.96, pbr: sealPbr, bumpScale: 0.005 })
      : sc.sealTier >= 4
        ? makeMat({ color: 0x9aa6b4, roughness: 0.24, metalness: 0.94, pbr: sealPbr, bumpScale: 0.006 })
        : makeMat({ color: 0x222730, roughness: 0.88, metalness: 0.04, pbr: sealPbr, bumpScale: 0.012 });

    const sInR = bOuterLandR - 0.020; // partial carrier lip leaving balls & cage proud and inspectable
    const sOutR = sealShelfR - 0.001;
    const sTop = sealShelfTopY - 0.002;
    const sBot = sealShelfBotY + 0.002;
    const sealProf: THREE.Vector2[] = [];
    pushHardSeg(sealProf, sOutR, sBot, sInR, sBot);
    pushHardSeg(sealProf, sInR, sBot, sInR, sTop);
    pushHardSeg(sealProf, sInR, sTop, sOutR, sTop);
    pushHardSeg(sealProf, sOutR, sTop, sOutR, sBot);
    const sealGeo = buildMachinedLathe(sealProf, radialSegs, getMaterialUvScale(sealPbr), sealPbr === 'radial_lathe');

    const topSeal = tagPart(new THREE.Mesh(sealGeo, sealMat), 'seals');
    const botSeal = tagPart(new THREE.Mesh(sealGeo, sealMat), 'seals');
    botSeal.rotation.x = Math.PI;
    groups.rotorGroup.add(topSeal, botSeal);

    // Thin stainless C-clip retaining ring snapped into the outer edge of the seal shelf (ZZ & Labyrinth tiers)
    if (sc.sealTier >= 4) {
      const clipMat = makeMat({ color: 0xc8d2de, roughness: 0.18, metalness: 0.98, pbr: 'lapped_mirror', bumpScale: 0.003 });
      const clipGeo = applyMetricTorusUvs(new THREE.TorusGeometry(sOutR - 0.003, 0.0055, Math.max(6, Math.floor(tubeSegs * 0.5)), radialSegs, Math.PI * 1.92), sOutR, 0.0055, getMaterialUvScale('lapped_mirror'));
      const topClip = tagPart(new THREE.Mesh(clipGeo, clipMat), 'seals');
      topClip.rotation.x = Math.PI / 2;
      topClip.position.y = sTop + 0.001;
      groups.rotorGroup.add(topClip);
    }
  }

  // Halbach maglev stator coil poles recessed flush around outer race OD edge
  if (isMaglevBearing) {
    const poleMat = makeMat({ color: 0xd99b43, roughness: 0.2, metalness: 0.95, pbr: 'brass_copper', bumpScale: 0.008 });
    const poleGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.048, 0.068, 0.048), getMaterialUvScale('brass_copper'));
    for (let p = 0; p < 12; p++) {
      const pa = (p / 12) * Math.PI * 2;
      const pole = tagPart(new THREE.Mesh(poleGeo, p % 2 === 0 ? poleMat : raceMat), 'raceway');
      pole.position.set(Math.cos(pa) * (bOuterR - 0.01), bHalfW + 0.006, Math.sin(pa) * (bOuterR - 0.01));
      pole.rotation.y = -pa;
      groups.rotorGroup.add(pole);
    }
  }

  // 6) Independent lubricant film pooled realistically at the lower raceway groove floor
  const lubeId = stats.equippedLubricantId;
  const lubeGeo = new THREE.RingGeometry(bInnerLandR + 0.004, bOuterLandR - 0.004, radialSegs);
  const addLubeFilm = (mat: THREE.Material, yPos: number) => {
    const mesh = tagPart(new THREE.Mesh(lubeGeo, mat), 'lubricant');
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yPos;
    groups.cageGroup.add(mesh);
  };
  if (sc.lubeTier > 0) {
    if (sc.lubeTier >= 10) {
      addLubeFilm(makeMat({ color: 0x72d8ff, roughness: 0.08, metalness: 0.25, clearcoat: 1.0, iridescence: 0.9, pbr: 'oil_film', useAlbedoMap: true, bumpScale: 0.004, emissive: 0x1a5f80, emissiveIntensity: 0.35, transparent: true, opacity: 0.52, side: THREE.DoubleSide }), -0.072);
    } else if (sc.lubeTier >= 8) {
      addLubeFilm(makeMat({ color: 0x262c36, roughness: 0.22, metalness: 0.72, clearcoat: 0.45, iridescence: 0.45, pbr: 'oil_film', useAlbedoMap: true, bumpScale: 0.005, transparent: true, opacity: 0.64, side: THREE.DoubleSide }), -0.076);
    } else if (sc.lubeTier >= 6) {
      addLubeFilm(makeMat({ color: 0x454d5a, roughness: 0.26, metalness: 0.68, pbr: 'oil_film', useAlbedoMap: true, bumpScale: 0.005, transparent: true, opacity: 0.48, side: THREE.DoubleSide }), -0.076);
    } else if (sc.lubeTier >= 4) {
      addLubeFilm(makeMat({ color: 0xdde5ee, roughness: 0.38, metalness: 0.06, pbr: 'polymer_matte', useAlbedoMap: true, bumpScale: 0.004, transparent: true, opacity: 0.34, side: THREE.DoubleSide }), -0.076);
    } else if (sc.lubeTier >= 2) {
      addLubeFilm(makeMat({ color: 0xc9a86a, roughness: 0.1, metalness: 0.12, clearcoat: 0.9, pbr: 'oil_film', useAlbedoMap: true, bumpScale: 0.006, transparent: true, opacity: 0.38, side: THREE.DoubleSide }), -0.078);
    }
    // sc.lubeTier === 1 flushes away starter thick shipping grease -> completely clean dry raceway!
  } else if (lubeId === 'eq_lube_grease') {
    addLubeFilm(makeMat({ color: 0xffffff, roughness: 0.55, metalness: 0.05, pbr: 'grease', useAlbedoMap: true, bumpScale: 0.02, transparent: true, opacity: 0.84, side: THREE.DoubleSide }), -0.072);
  } else if (lubeId === 'eq_lube_ptfe') {
    addLubeFilm(makeMat({ color: 0xdde5ee, roughness: 0.38, metalness: 0.06, pbr: 'polymer_matte', useAlbedoMap: true, bumpScale: 0.004, transparent: true, opacity: 0.32, side: THREE.DoubleSide }), -0.076);
  } else if (lubeId === 'eq_lube_graphene') {
    addLubeFilm(makeMat({ color: 0x262c36, roughness: 0.22, metalness: 0.72, clearcoat: 0.45, iridescence: 0.45, pbr: 'oil_film', useAlbedoMap: true, bumpScale: 0.005, transparent: true, opacity: 0.66, side: THREE.DoubleSide }), -0.076);
  } else if (lubeId === 'eq_lube_superfluid') {
    addLubeFilm(makeMat({ color: 0x72d8ff, roughness: 0.08, metalness: 0.25, clearcoat: 1.0, iridescence: 0.9, pbr: 'oil_film', useAlbedoMap: true, bumpScale: 0.004, emissive: 0x1a5f80, emissiveIntensity: 0.35, transparent: true, opacity: 0.54, side: THREE.DoubleSide }), -0.072);
  }

  // ── 5. UNIQUE PRESS-FIT CENTER HUB CAP (SEATED FLUSH ON HOLLOW INNER RACE) ──
  const hubId = stats.equippedHubId;
  const capTopR = bInnerLandR - 0.002; // 0.322 — balanced broader thumb dish while keeping balls clearly visible
  const capSeatY = bHalfW; // sits flush directly on top/bottom ground inner race face
  if (hubId === 'eq_hub_plastic') {
    const capProfile = [
      new THREE.Vector2(0.0, capSeatY + 0.036),
      new THREE.Vector2(capTopR * 0.68, capSeatY + 0.042),
      new THREE.Vector2(capTopR * 0.90, capSeatY + 0.062),
      new THREE.Vector2(capTopR, capSeatY + 0.050),
      new THREE.Vector2(capTopR, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, 0.0),
      new THREE.Vector2(0.0, 0.0),
    ];
    const capPbr: ProceduralMaterialKind = sc.capTier >= 4 ? 'radial_lathe' : 'plastic_molded';
    const capColor = sc.capTier >= 8 ? 0x8ea0b2 : sc.capTier >= 6 ? 0xc99f54 : sc.capTier >= 4 ? 0x788290 : 0x3b414b;
    const capMetal = sc.capTier >= 4 ? 0.92 : 0.06;
    const capRough = sc.capTier >= 4 ? Math.max(0.16, 0.32 - sc.capTier * 0.02) : 0.62 - sc.capTier * 0.06;
    const capGeo = buildMachinedLathe(capProfile, radialSegs, getMaterialUvScale(capPbr), capPbr === 'radial_lathe');
    const capMat = makeMat({ color: capColor, roughness: capRough, metalness: capMetal, pbr: capPbr, bumpScale: sc.capTier >= 4 ? 0.008 : 0.01 });
    const capTop = tagPart(new THREE.Mesh(capGeo, capMat), 'centerHub');
    const capBot = tagPart(new THREE.Mesh(capGeo, capMat), 'centerHub');
    capBot.rotation.x = Math.PI;
    capTop.castShadow = true;
    groups.hubCapGroup.add(capTop, capBot);

    const rimPbr: ProceduralMaterialKind = sc.capTier >= 3 ? 'radial_lathe' : 'brushed_metal';
    const rimMat = sc.capTier >= 10
      ? makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 0.99, clearcoat: 0.85, pbr: rimPbr, bumpScale: 0.005 })
      : sc.capTier >= 8
        ? makeMat({ color: 0x8ab8d4, roughness: 0.16, metalness: 0.96, pbr: rimPbr, bumpScale: 0.005 })
        : sc.capTier >= 6
          ? makeMat({ color: 0xd4a454, roughness: 0.2, metalness: 0.96, pbr: rimPbr, bumpScale: 0.006 })
          : sc.capTier >= 3
            ? makeMat({ color: 0xd2dae4, roughness: 0.2, metalness: 0.96, pbr: rimPbr, bumpScale: 0.006 })
            : sc.capTier >= 1
              ? makeMat({ color: 0x9ea8b4, roughness: 0.3, metalness: 0.9, pbr: rimPbr, bumpScale: 0.008 })
              : makeMat({ color: 0x5c6470, roughness: 0.45, metalness: 0.35, pbr: rimPbr, bumpScale: 0.009 });
    const capTrim = tagPart(new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(capTopR * 0.94, 0.012, Math.max(6, Math.floor(tubeSegs * 0.6)), radialSegs), capTopR * 0.94, 0.012, getMaterialUvScale(rimPbr)),
      rimMat,
    ), 'centerHub');
    capTrim.rotation.x = Math.PI / 2;
    capTrim.position.y = capSeatY + 0.058;
    groups.hubCapGroup.add(capTrim);
  } else if (hubId === 'eq_hub_brass') {
    const capProfile = [
      new THREE.Vector2(0.0, capSeatY + 0.028),
      new THREE.Vector2(capTopR * 0.50, capSeatY + 0.038),
      new THREE.Vector2(capTopR * 0.80, capSeatY + 0.068),
      new THREE.Vector2(capTopR * 0.96, capSeatY + 0.088),
      new THREE.Vector2(capTopR + 0.008, capSeatY + 0.076),
      new THREE.Vector2(capTopR + 0.008, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, 0.0),
      new THREE.Vector2(0.0, 0.0),
    ];
    const dishGeo = buildMachinedLathe(capProfile, radialSegs, getMaterialUvScale('radial_lathe'), true);
    const dishMat = makeMat({ color: 0xd9a852, roughness: 0.2, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.01 });
    const dish = tagPart(new THREE.Mesh(dishGeo, dishMat), 'centerHub');
    const dishBot = tagPart(new THREE.Mesh(dishGeo, dishMat), 'centerHub');
    dishBot.rotation.x = Math.PI;
    dish.castShadow = true;
    groups.hubCapGroup.add(dish, dishBot);
    const knurlBand = tagPart(new THREE.Mesh(
      applyMetricCylinderUvs(new THREE.CylinderGeometry(capTopR + 0.010, capTopR + 0.010, 0.064, radialSegs, 1, true), capTopR + 0.010, 0.064, getMaterialUvScale('knurled'), false),
      makeMat({ color: 0xc99642, roughness: 0.28, metalness: 0.96, pbr: 'knurled', bumpScale: 0.028, side: THREE.DoubleSide }),
    ), 'centerHub');
    knurlBand.position.y = capSeatY + 0.042;
    groups.hubCapGroup.add(knurlBand);
  } else if (hubId === 'eq_hub_ti') {
    const tiMat = makeMat({ color: 0x9aa9b8, roughness: 0.2, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.008 });
    const capProfile = [
      new THREE.Vector2(0.0, capSeatY + 0.038),
      new THREE.Vector2(capTopR * 0.42, capSeatY + 0.044),
      new THREE.Vector2(capTopR * 0.56, capSeatY + 0.070),
      new THREE.Vector2(capTopR * 0.78, capSeatY + 0.070),
      new THREE.Vector2(capTopR * 0.92, capSeatY + 0.092),
      new THREE.Vector2(capTopR + 0.008, capSeatY + 0.078),
      new THREE.Vector2(capTopR + 0.008, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, 0.0),
      new THREE.Vector2(0.0, 0.0),
    ];
    const capGeo = buildMachinedLathe(capProfile, radialSegs, getMaterialUvScale('radial_lathe'), true);
    const cap = tagPart(new THREE.Mesh(capGeo, tiMat), 'centerHub');
    const capBot = tagPart(new THREE.Mesh(capGeo, tiMat), 'centerHub');
    capBot.rotation.x = Math.PI;
    cap.castShadow = true;
    groups.hubCapGroup.add(cap, capBot);
    if (isMicro) {
      const pinGeo = applyMetricCylinderUvs(new THREE.CylinderGeometry(0.018, 0.018, 0.034, 6), 0.018, 0.034, accentUvScale);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const pin = tagPart(new THREE.Mesh(pinGeo, accentMaterial), 'centerHub');
        pin.position.set(Math.cos(a) * (capTopR * 0.67), capSeatY + 0.072, Math.sin(a) * (capTopR * 0.67));
        groups.hubCapGroup.add(pin);
      }
    }
  } else {
    // Sapphire-Window Resonance Hub: crystal dome framed cleanly on outer race exposing the real deep-groove bearing!
    if (isChronosBearing) {
      const coreBase = tagPart(new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(bInnerBoreR - 0.006, bInnerBoreR - 0.006, bHalfW * 2.12, radialSegs), bInnerBoreR, bHalfW * 2.12, getMaterialUvScale('anodized_metal')),
        makeMat({ color: 0x1a2029, roughness: 0.18, metalness: 0.92, clearcoat: 0.8, pbr: 'anodized_metal', bumpScale: 0.006 }),
      ), 'centerHub');
      const coreRing = tagPart(new THREE.Mesh(
        applyMetricTorusUvs(new THREE.TorusGeometry(bInnerBoreR * 0.78, 0.018, tubeSegs, radialSegs), bInnerBoreR * 0.78, 0.018, getMaterialUvScale('brass_copper')),
        makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 1.0, pbr: 'brass_copper', bumpScale: 0.005, emissive: 0x734b12, emissiveIntensity: 0.6 }),
      ), 'centerHub');
      coreRing.rotation.x = Math.PI / 2;
      coreRing.position.y = bHalfW + 0.014;
      const aperture = tagPart(new THREE.Mesh(
        new THREE.CylinderGeometry(0.086, 0.106, 0.024, radialSegs),
        new THREE.MeshBasicMaterial({ color: 0x72d8ff }),
      ), 'centerHub');
      aperture.position.y = bHalfW + 0.011;
      groups.hubCapGroup.add(coreBase, coreRing, aperture);
    }
    const domeGeo = new THREE.SphereGeometry(0.568, radialSegs, isLowPoly ? 6 : Math.max(16, Math.floor(segs * 0.65)), 0, Math.PI * 2, 0, Math.PI * 0.34);
    const domeMat = usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: 0xaadfff,
          roughness: 0.04,
          metalness: 0.05,
          transparent: true,
          opacity: 0.18,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 1.0,
          ior: 1.77,
          depthWrite: false,
          flatShading: cfg.flatShading,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xaadfff,
          roughness: 0.08,
          metalness: 0.1,
          transparent: true,
          opacity: 0.20,
          depthWrite: false,
          flatShading: cfg.flatShading,
        });
    const dome = tagPart(new THREE.Mesh(domeGeo, domeMat), 'centerHub');
    dome.position.y = bHalfW - 0.245;
    dome.renderOrder = 3;
    groups.hubCapGroup.add(dome);
    const bezel = tagPart(new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.562, 0.013, tubeSegs, radialSegs), 0.562, 0.013, getMaterialUvScale('radial_lathe')),
      makeMat({ color: 0x7ac7e8, roughness: 0.14, metalness: 0.96, clearcoat: 0.9, pbr: 'radial_lathe', bumpScale: 0.005 }),
    ), 'centerHub');
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = bHalfW + 0.006;
    groups.hubCapGroup.add(bezel);
  }

  // ── 6. BALANCE, STABILIZER & ACCESSORY VISUAL DETAILS ──────────────────────
  const balId = stats.equippedBalanceId;
  if (isMicro && (balId === 'eq_bal_grub' || balId === 'eq_bal_strobe' || balId === 'eq_bal_active')) {
    const screwH = depth + bevelT * 1.45;
    const screwGeo = applyMetricCylinderUvs(new THREE.CylinderGeometry(0.034, 0.034, screwH, 6), 0.034, screwH, accentUvScale);
    const screws = tagPart(new THREE.InstancedMesh(screwGeo, makeMat({ color: 0x7d8691, roughness: 0.28, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.007 }), arms * 2), 'accessory');
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      for (let s = 0; s < 2; s++) {
        const sAng = ang + (s === 0 ? 0.32 : -0.32);
        _dummy.position.set(Math.cos(sAng) * 0.72, 0.006, Math.sin(sAng) * 0.72);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        screws.setMatrixAt(i * 2 + s, _dummy.matrix);
      }
    }
    screws.computeBoundingSphere();
    groups.rotorGroup.add(screws);
  }
  if (balId === 'eq_bal_strobe') {
    const strobe = tagPart(new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.72, 0.014, Math.max(6, Math.floor(tubeSegs * 0.5)), radialSegs), 0.72, 0.014, getMaterialUvScale('radial_lathe')),
      makeMat({ color: 0xd99b43, roughness: 0.16, metalness: 0.98, pbr: 'radial_lathe', bumpScale: 0.005 }),
    ), 'accessory');
    strobe.rotation.x = Math.PI / 2;
    strobe.position.y = bodyHalfY;
    groups.rotorGroup.add(strobe);
  }

  let counterRing: THREE.Object3D | null = null;
  if (balId === 'eq_bal_active' || isChronosBearing) {
    const cRing = tagPart(new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.64, 0.016, Math.max(6, Math.floor(tubeSegs * 0.6)), radialSegs), 0.64, 0.016, getMaterialUvScale('brass_copper')),
      makeMat({ color: 0xf2b55c, roughness: 0.14, metalness: 0.98, pbr: 'brass_copper', bumpScale: 0.005, emissive: 0x6e470c, emissiveIntensity: 0.42 }),
    ), 'accessory');
    cRing.rotation.x = Math.PI / 2;
    cRing.position.y = bodyHalfY + 0.020;
    groups.evolutionGroup.add(cRing);
    counterRing = cRing;
  }

  const stabId = stats.equippedStabilizerId;
  if (stabId === 'eq_stab_orings') {
    const oRing = tagPart(new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.64, 0.022, Math.max(6, Math.floor(tubeSegs * 0.6)), radialSegs), 0.64, 0.022, getMaterialUvScale('elastomer_rubber')),
      makeMat({ color: 0x1a1e24, roughness: 0.88, metalness: 0.04, pbr: 'elastomer_rubber', bumpScale: 0.014 }),
    ), 'accessory');
    oRing.rotation.x = Math.PI / 2;
    oRing.position.y = bodyHalfY + 0.008;
    groups.hubCapGroup.add(oRing);
  } else if (stabId === 'eq_stab_piezo') {
    const pMat = makeMat({ color: 0xd98f54, roughness: 0.22, metalness: 0.95, pbr: 'brass_copper', bumpScale: 0.007 });
    const padGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.16, 0.036, 0.07), getMaterialUvScale('brass_copper'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pad = tagPart(new THREE.Mesh(padGeo, pMat), 'accessory');
      pad.position.set(Math.cos(a) * 0.64, bodyHalfY + 0.014, Math.sin(a) * 0.64);
      pad.rotation.y = -a + Math.PI / 2;
      groups.hubCapGroup.add(pad);
    }
  } else if (stabId === 'eq_stab_flux') {
    // Segmented inductive emitter arcs tucked directly beneath each arm bore (zero floating full hoop)
    const fluxArcMat = new THREE.MeshBasicMaterial({ color: 0x62a8d1, transparent: true, opacity: 0.78 });
    const arcShape = createCrescentArcShape(tipDist - 0.14, tipDist - 0.09, 0.24);
    const arcGeo = new THREE.ExtrudeGeometry(arcShape, { depth: 0.018, bevelEnabled: false, curveSegments: isLowPoly ? 6 : 16 });
    arcGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < arms; i++) {
      const a = (i / arms) * Math.PI * 2;
      const seg = tagPart(new THREE.Mesh(arcGeo, fluxArcMat), 'accessory');
      seg.position.y = -(bodyHalfY + 0.036);
      seg.rotation.y = -a;
      groups.evolutionGroup.add(seg);
    }
  }

  const accId = stats.equippedAccessoryId;
  if (accId === 'eq_acc_tach') {
    const pod = tagPart(new THREE.Mesh(
      applyMetricBoxUvs(new THREE.BoxGeometry(0.14, 0.06, 0.12), getMaterialUvScale('anodized_metal')),
      makeMat({ color: 0x2f3742, roughness: 0.32, metalness: 0.82, pbr: 'anodized_metal', bumpScale: 0.008 }),
    ), 'accessory');
    pod.position.set(0.80, bodyHalfY + 0.018, 0);
    const led = tagPart(new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff4c4c }),
    ), 'accessory');
    led.position.set(0.80, bodyHalfY + 0.056, 0);
    groups.rotorGroup.add(pod, led);
  } else if (accId === 'eq_acc_tritium') {
    const vialMat = new THREE.MeshBasicMaterial({ color: 0xffc45e });
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const vial = tagPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.14, 4, isLowPoly ? 6 : 12), vialMat), 'accessory');
      vial.rotation.z = Math.PI / 2;
      vial.rotation.y = -ang;
      vial.position.set(Math.cos(ang) * 0.82, bodyHalfY + 0.012, Math.sin(ang) * 0.82);
      groups.rotorGroup.add(vial);
    }
  } else if (accId === 'eq_acc_resonator') {
    const goldMat = makeMat({ color: 0xf2b55c, roughness: 0.14, metalness: 0.98, pbr: 'brass_copper', bumpScale: 0.006, emissive: 0x734b12, emissiveIntensity: 0.45 });
    const clampGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.11, 0.044, 0.07), getMaterialUvScale('brass_copper'));
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const clamp = tagPart(new THREE.Mesh(clampGeo, goldMat), 'accessory');
      clamp.position.set(Math.cos(ang) * 0.65, bodyHalfY + 0.016, Math.sin(ang) * 0.65);
      clamp.rotation.y = -ang + Math.PI / 2;
      const node = tagPart(new THREE.Mesh(
        new THREE.SphereGeometry(0.022, isLowPoly ? 6 : 14, isLowPoly ? 5 : 10),
        new THREE.MeshBasicMaterial({ color: 0x72d8ff }),
      ), 'accessory');
      node.position.set(Math.cos(ang) * 0.65, bodyHalfY + 0.048, Math.sin(ang) * 0.65);
      groups.evolutionGroup.add(clamp, node);
    }
  }

  // ── 7. EVOLUTION VISUAL TRANSFORMATIONS (SCULPTED HARDWARE, NO EXTRA RINGS) ─
  let haloMesh: THREE.Mesh | null = null;
  let coreGlowRing: THREE.Mesh | null = null;
  const glowColor = stats.visualGlowHex || stats.accentHex || 0xd99b43;

  // Compute outer radial anchor so sculpted arm-tip hardware seats cleanly flush against body or outer weights
  const tipAttachR =
    bossR +
    Math.max(
      owId === 'eq_ow_tung_collars' ? 0.068 : 0,
      owId === 'eq_ow_copper_bands' ? 0.044 : 0,
    );

  if (stats.visualTraits.has('fins')) {
    // Tapered CNC swept waist chevrons sculpted cleanly onto each inter-arm valley (no protruding bars or submerged nubs)
    const finRadius = bodyId === 'eq_body_bar' ? 0.72 : bodyId === 'eq_body_hex' ? 0.90 : 0.75;
    const finShape = new THREE.Shape();
    finShape.moveTo(-0.22, -0.042);
    finShape.quadraticCurveTo(-0.04, 0.078, 0.22, 0.012);
    finShape.lineTo(0.18, -0.045);
    finShape.quadraticCurveTo(0.0, 0.010, -0.22, -0.042);
    finShape.closePath();
    const finDepth = depth * 0.48;
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: finDepth,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.010,
      bevelSegments: Math.min(2, bevelSegs),
      curveSegments: isLowPoly ? 6 : 14,
    });
    finGeo.rotateX(Math.PI / 2);
    finGeo.translate(0, finDepth * 0.5, 0);
    applyMetricExtrudeUvs(finGeo, finShape, finDepth, 0.016, 0.010, accentUvScale);
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2 + Math.PI / arms;
      const fin = tagPart(new THREE.Mesh(finGeo, accentMaterial), 'outerWeight');
      fin.position.set(Math.cos(ang) * finRadius, 0, Math.sin(ang) * finRadius);
      fin.rotation.y = -ang + Math.PI / 2;
      fin.castShadow = true;
      groups.rotorGroup.add(fin);
    }
  }

  if (stats.visualTraits.has('dualRing')) {
    // Sculpted dual-layer cantilevered aero tip fairings + chamfered split-blades hugging each arm tip
    const wingBaseShape = createCrescentArcShape(tipAttachR - 0.032, tipAttachR + 0.088, 0.44);
    const wingBaseDepth = depth * 0.34;
    const wingBaseGeo = new THREE.ExtrudeGeometry(wingBaseShape, {
      depth: wingBaseDepth,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.010,
      bevelSegments: Math.min(2, bevelSegs),
      curveSegments: isLowPoly ? 6 : 20,
    });
    wingBaseGeo.rotateX(Math.PI / 2);
    wingBaseGeo.translate(0, wingBaseDepth * 0.5, 0);
    applyMetricExtrudeUvs(wingBaseGeo, wingBaseShape, wingBaseDepth, 0.014, 0.010, accentUvScale);

    const wingCrownShape = createCrescentArcShape(tipAttachR - 0.012, tipAttachR + 0.048, 0.30);
    const wingCrownGeo = new THREE.ExtrudeGeometry(wingCrownShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.005,
      bevelSegments: Math.min(2, bevelSegs),
      curveSegments: isLowPoly ? 6 : 16,
    });
    wingCrownGeo.rotateX(Math.PI / 2);
    wingCrownGeo.translate(0, 0.014, 0);
    applyMetricExtrudeUvs(wingCrownGeo, wingCrownShape, 0.028, 0.008, 0.005, accentUvScale);

    const slotShape = createCrescentArcShape(tipAttachR + 0.016, tipAttachR + 0.062, 0.24);
    const slotGeo = new THREE.ExtrudeGeometry(slotShape, { depth: 0.010, bevelEnabled: false, curveSegments: isLowPoly ? 6 : 14 });
    slotGeo.rotateX(Math.PI / 2);
    slotGeo.translate(0, 0.005, 0);

    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;

      const base = tagPart(new THREE.Mesh(wingBaseGeo, accentMaterial), 'outerWeight');
      base.position.set(wx, 0, wz);
      base.rotation.y = -ang;
      base.castShadow = true;
      groups.rotorGroup.add(base);

      for (const sign of [1, -1]) {
        const crown = tagPart(new THREE.Mesh(wingCrownGeo, accentMaterial), 'outerWeight');
        crown.position.set(wx, sign * (wingBaseDepth * 0.5 + 0.020), wz);
        crown.rotation.y = -ang;
        const slot = tagPart(new THREE.Mesh(slotGeo, pocketFloorMat), 'outerWeight');
        slot.position.set(wx, sign * (wingBaseDepth * 0.5 + 0.004), wz);
        slot.rotation.y = -ang;
        groups.rotorGroup.add(crown, slot);

        if (isMicro) {
          for (const pOff of [-0.32, 0.32]) {
            const pa = ang + pOff;
            const pin = tagPart(new THREE.Mesh(pinHeadGeo, pinMat), 'outerWeight');
            pin.position.set(
              wx + Math.cos(pa) * (tipAttachR + 0.022),
              sign * (wingBaseDepth * 0.5 + 0.016),
              wz + Math.sin(pa) * (tipAttachR + 0.022),
            );
            groups.rotorGroup.add(pin);
          }
        }
      }
    }
  }

  if (stats.visualTraits.has('halo')) {
    // Integrated luminous edge-blade inlays carved along each arm flank (zero giant floating hula hoop)
    const slitMat = new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.88 });
    const slitShape = createCrescentArcShape(bossR - 0.018, bossR + 0.008, 0.34);
    const slitGeo = new THREE.ExtrudeGeometry(slitShape, { depth: 0.018, bevelEnabled: false, curveSegments: isLowPoly ? 6 : 16 });
    slitGeo.rotateX(Math.PI / 2);
    slitGeo.translate(0, 0.009, 0);

    const railShape = createCapsuleShape(0.24, 0.026);
    const railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.010, bevelEnabled: false, curveSegments: isLowPoly ? 4 : 8 });
    railGeo.rotateX(Math.PI / 2);
    railGeo.translate(0, 0.005, 0);

    const railR = bodyId === 'eq_body_bar' ? 0.90 : bodyId === 'eq_body_hex' ? 0.84 : 0.88;
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;
      for (const sign of [1, -1]) {
        const tipSlit = tagPart(new THREE.Mesh(slitGeo, slitMat), 'outerWeight');
        tipSlit.position.set(wx, sign * (bodyHalfY - 0.016), wz);
        tipSlit.rotation.y = -ang;
        groups.rotorGroup.add(tipSlit);

        // Twin swept optical accent dashes framing each arm spine
        for (const side of [-1, 1]) {
          const sAng = ang + side * (bodyId === 'eq_body_hex' ? 0.14 : 0.22);
          const rail = tagPart(new THREE.Mesh(railGeo, slitMat), 'outerWeight');
          rail.position.set(Math.cos(sAng) * railR, sign * (bodyHalfY + 0.002), Math.sin(sAng) * railR);
          rail.rotation.y = -ang;
          groups.rotorGroup.add(rail);
        }
      }
    }
  }

  if (stats.visualTraits.has('coreGlow') || stats.bearingClass === 'experimental') {
    coreGlowRing = tagPart(new THREE.Mesh(
      new THREE.TorusGeometry(0.585, 0.016, Math.max(6, Math.floor(tubeSegs * 0.5)), radialSegs),
      new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.72 }),
    ), 'accessory');
    coreGlowRing.rotation.x = Math.PI / 2;
    coreGlowRing.position.y = bodyHalfY + 0.008;
    groups.evolutionGroup.add(coreGlowRing);
  }

  // ── 8. ROTATIONAL MOTION BLUR RIG (SUBTLE SHUTTER DISC + SOFT GHOSTS) ─────
  // Measure exact max XZ radius from bodyGeo vertices so blur never overshoots arm tips
  let maxVertR = tipDist + holeR * 0.9;
  const bPos = bodyGeo.attributes.position;
  if (bPos) {
    for (let vi = 0; vi < bPos.count; vi++) {
      const vr = Math.hypot(bPos.getX(vi), bPos.getZ(vi));
      if (vr > maxVertR) maxVertR = vr;
    }
  }
  const bodyOuterR = Math.max(
    maxVertR,
    owId === 'eq_ow_gyro_rim' ? tipDist + bossR + (bodyId === 'eq_body_hex' ? 0.156 : 0.10) : 0,
    bodyId === 'eq_body_hex' ? tipDist + bossR + 0.075 : 0,
  );
  const ghostTint = new THREE.Color(bodyColor).multiplyScalar(0.82);
  const ghostBaseMat = new THREE.MeshStandardMaterial({
    color: ghostTint,
    roughness: Math.min(0.75, Math.max(0.45, bodyRough + 0.25)),
    metalness: Math.min(0.55, bodyMetal * 0.7),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    envMapIntensity: envI * 0.42,
  });
  const ghostMeshes: THREE.Mesh[] = [];
  for (let g = 0; g < 4; g++) {
    const gm = new THREE.Mesh(bodyGeo, g === 0 ? ghostBaseMat : ghostBaseMat.clone());
    gm.visible = false;
    gm.renderOrder = -2;
    groups.motionBlurGroup.add(gm);
    ghostMeshes.push(gm);
  }

  const shutterUniforms = {
    uOpacity: { value: 0 },
    uTrailSpan: { value: 0.4 },
    uDir: { value: 1 },
    uPhase: { value: 0 },
    uArms: { value: arms },
    uInnerR: { value: 0.64 },
    uOuterR: { value: bodyOuterR },
    uWeightR: { value: tipDist },
    uWeightW: { value: Math.max(0.16, holeR * 1.1) },
    // Keep colors strictly <= 1.0 (non-HDR) so Cinematic bloom never washes the disc into fog
    uBodyColor: { value: new THREE.Color(bodyColor).multiplyScalar(0.82) },
    uAccentColor: { value: new THREE.Color(awId === 'eq_aw_brass' ? 0xc8963e : awId === 'eq_aw_tungsten' ? 0x5c6673 : owId === 'eq_ow_copper_bands' ? 0xa8603a : stats.accentHex).multiplyScalar(0.88) },
    uRimColor: { value: new THREE.Color(owId === 'eq_ow_gyro_rim' ? 0xd9a048 : isChronosBearing ? 0xd9ad58 : stats.accentHex).multiplyScalar(0.85) },
  };

  const shutterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: shutterUniforms,
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vLocalPos;
      uniform float uOpacity;
      uniform float uTrailSpan;
      uniform float uDir;
      uniform float uPhase;
      uniform float uArms;
      uniform float uInnerR;
      uniform float uOuterR;
      uniform float uWeightR;
      uniform float uWeightW;
      uniform vec3 uBodyColor;
      uniform vec3 uAccentColor;
      uniform vec3 uRimColor;

      void main() {
        float r = length(vLocalPos.xz);
        if (r < uInnerR || r > uOuterR) discard;

        float TWO_PI = 6.2831853;
        float theta = atan(vLocalPos.z, vLocalPos.x);
        // Trailing phase behind each rotor arm (matches +rotation.y = CCW on screen)
        float trail = mod((theta + uPhase) * uDir * uArms, TWO_PI);

        // Smooth shutter persistence curve
        float decay = exp(-trail / max(0.22, uTrailSpan));
        float continuity = smoothstep(2.6, 5.6, uTrailSpan) * 0.42;
        float angularAlpha = clamp(max(decay, continuity), 0.0, 1.0);

        // Very subtle radial streak shimmer
        float microStreak = 0.92 + 0.08 * sin(theta * uArms * 3.0 + r * 7.0);

        // Generous inner & outer feathering so dial plate and arm tips stay crisp
        float innerMask = smoothstep(uInnerR, uInnerR + 0.22, r);
        float outerMask = 1.0 - smoothstep(uOuterR - 0.36, uOuterR, r);
        float bodyEnvelope = innerMask * outerMask;

        // Subtle concentric track hints matching actual arm weights and tip rim
        float weightTrack = exp(-pow((r - uWeightR) / uWeightW, 2.0));
        float rimTrack = exp(-pow((r - (uOuterR - 0.22)) / 0.14, 2.0));

        vec3 col = mix(uBodyColor, uAccentColor, weightTrack * 0.48);
        col = mix(col, uRimColor, rimTrack * 0.35);
        col *= microStreak;

        float bandBoost = 1.0 + weightTrack * 0.22 + rimTrack * 0.14;
        float alpha = uOpacity * bodyEnvelope * angularAlpha * bandBoost;
        if (alpha < 0.004) discard;

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.30));
      }
    `,
  });

  const discGeo = new THREE.RingGeometry(0.64, bodyOuterR, Math.max(96, radialSegs), 1);
  discGeo.rotateX(-Math.PI / 2);
  const midShutter = new THREE.Mesh(discGeo, shutterMat);
  midShutter.position.y = 0.0;
  midShutter.visible = false;
  midShutter.renderOrder = -1;

  const upperShutter = new THREE.Mesh(discGeo, shutterMat);
  upperShutter.position.y = depth * 0.5 - 0.015;
  upperShutter.visible = false;
  upperShutter.renderOrder = -1;

  groups.motionBlurGroup.add(midShutter, upperShutter);

  // Smooth rounded bevel & curved contour side-wall normals on all non-indexed Extrude geometries
  if (!cfg.flatShading) {
    const smoothGroups = [groups.rotorGroup, groups.cageGroup, groups.hubCapGroup, groups.evolutionGroup];
    for (const grp of smoothGroups) {
      grp.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const geo = (child as THREE.Mesh).geometry;
          if (geo && !geo.index) {
            smoothExtrudeCornerNormals(geo, 52);
          }
        }
      });
    }
  }

  return {
    bearingBallsMesh,
    bearingBallCount: ballCount,
    bearingPitchR: bPitchR,
    bearingBallR: bBallR,
    haloMesh,
    coreGlowRing,
    counterRing,
    motionBlur: {
      ghostMeshes,
      shutterUniforms,
      shutterMeshes: [midShutter, upperShutter],
      arms,
    },
  };
}
