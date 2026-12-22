import * as THREE from 'three';
import { PbrTextureLibrary, ProceduralMaterialKind } from './pbrTextures';
import { BEARING_BALL_R, BEARING_PITCH_R } from './physics';
import { EffectiveStats, ResolvedGraphicsConfig } from './types';

const _dummy = new THREE.Object3D();
const _bearingFaceTexCache = new Map<string, THREE.CanvasTexture>();

function getBearingFaceMarkingTexture(label: string, darkMode: boolean): THREE.CanvasTexture {
  const key = `${label}|${darkMode ? 'd' : 'l'}`;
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
  drawArcText('R188-ISO', Math.PI / 2, true);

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

function getBodyPbrKind(materialId: string): ProceduralMaterialKind {
  switch (materialId) {
    case 'plastic_abs': return 'plastic_molded';
    case 'zinc_alloy': return 'cast_zinc';
    case 'brass_c360':
    case 'copper_c110': return 'brass_copper';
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
  if (bodyId === 'eq_body_bar') return 1.56;
  if (bodyId === 'eq_body_tri_cnc') return 1.46;
  if (bodyId === 'eq_body_quad') return 1.38;
  if (bodyId === 'eq_body_hex') return 1.36;
  if (arms === 2) return 1.56;
  if (arms === 4) return 1.38;
  if (arms === 6) return 1.36;
  return 1.40;
}

function getWeightHoleRadius(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 0.25;
  if (bodyId === 'eq_body_quad') return 0.26;
  if (bodyId === 'eq_body_hex' || arms === 6) return 0.20;
  return 0.28;
}

function getBodyBossRadius(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 0.52;
  if (bodyId === 'eq_body_quad') return 0.52;
  if (bodyId === 'eq_body_hex' || arms === 6) return 0.44;
  return 0.56;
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
    const Rh = 0.78;
    const rf = 0.38;
    const R1 = Rh + rf;
    const R2 = Rb + rf;
    const xw = (R1 * R1 - R2 * R2 + D * D) / (2 * D);
    const yw = Math.sqrt(Math.max(0, R1 * R1 - xw * xw));
    const arcSteps = Math.max(24, Math.floor(samples / 10));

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
    // Exact C1-tangent multi-lobe CAD silhouette (Kestrel-3, Apex-3, Anvil-4, Vortex-6)
    const Rv =
      bodyId === 'eq_body_tri_cnc' ? 0.80
        : bodyId === 'eq_body_quad' ? 0.86
          : bodyId === 'eq_body_hex' ? 1.00
            : 0.82;
    const phi = Math.PI / arms;
    const cosPhi = Math.cos(phi);
    const num = D * D + Rv * Rv - 2 * D * Rv * cosPhi - Rb * Rb;
    const den = 2 * (Rb - Rv + D * cosPhi);
    const rw = Math.max(0.18, num / den);
    const dw = Rv + rw;
    const arcSteps = Math.max(18, Math.floor(samples / (arms * 4)));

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
  const segs = cfg.geometrySegments;
  const radialSegs = Math.max(48, segs * 2);
  const tubeSegs = Math.max(16, Math.min(28, Math.floor(segs * 0.65)));
  const bevelSegs = Math.max(6, Math.min(12, Math.floor(segs / 3)));
  const outlineSamples = Math.max(224, segs * 8);
  const usePhysical = cfg.materialTier === 'physical';
  const useStandard = cfg.materialTier === 'standard';
  const envI = cfg.envMapIntensity;

  const makeMat = (opts: MakeMatOpts): THREE.Material => {
    const texSet = opts.pbr ? pbrLib.get(opts.pbr) : null;
    if (!usePhysical && !useStandard) {
      return new THREE.MeshLambertMaterial({
        color: opts.color,
        map: texSet && opts.useAlbedoMap ? texSet.map : null,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        side: opts.side ?? THREE.FrontSide,
      });
    }

    const baseProps = {
      color: opts.color,
      map: texSet && opts.useAlbedoMap ? texSet.map : null,
      roughness: texSet ? 1.0 : opts.roughness,
      roughnessMap: texSet ? texSet.roughnessMap : null,
      metalness: texSet?.metalnessMap ? 1.0 : opts.metalness,
      metalnessMap: texSet?.metalnessMap ?? null,
      bumpMap: texSet ? texSet.bumpMap : null,
      bumpScale: opts.bumpScale ?? (texSet ? 0.014 : 0),
      envMapIntensity: envI,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
    };

    const isDirectRoughnessPbr =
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
          ? 1.0
          : isRelativeRoughnessPbr
            ? Math.min(1.0, Math.max(0.03, opts.roughness * 1.18))
            : Math.min(1.0, Math.max(0.35, opts.roughness * 1.45));
      }
      return new THREE.MeshStandardMaterial(baseProps);
    }

    if (texSet) {
      // Preserve authored direct maps (rusty/rubber/slate) & high-precision relative maps (mirror/ceramic/anodized/oil)
      baseProps.roughness = isDirectRoughnessPbr
        ? 1.0
        : isRelativeRoughnessPbr
          ? Math.min(1.0, Math.max(0.03, opts.roughness * 1.22))
          : Math.min(1.0, Math.max(0.35, opts.roughness * 1.55));
    }
    return new THREE.MeshPhysicalMaterial({
      ...baseProps,
      clearcoat: opts.clearcoat ?? 0,
      clearcoatRoughness: opts.clearcoatRoughness ?? 0.12,
      anisotropy: opts.anisotropy ?? 0,
      iridescence: opts.iridescence ?? 0,
      iridescenceIOR: opts.iridescenceIOR ?? 1.5,
    });
  };

  // Resolve body PBR + coating tier overrides
  const matDef = stats.bodyMaterial;
  let bodyColor = matDef.colorHex;
  let bodyRough = matDef.roughness;
  let bodyMetal = matDef.metalness;
  let bodyClearcoat = matDef.clearcoat ?? 0;
  let bodyIridescence = 0;
  let bodyPbr = getBodyPbrKind(matDef.id);
  let bodyUseAlbedo =
    bodyPbr === 'carbon_weave' || bodyPbr === 'chronos_lattice' || bodyPbr === 'metaglass' || bodyPbr === 'cast_zinc';

  if (stats.equippedCoatingId === 'eq_coat_anodize') {
    bodyRough = Math.min(0.65, bodyRough * 1.12);
    bodyClearcoat = Math.max(bodyClearcoat, 0.28);
  } else if (stats.equippedCoatingId === 'eq_coat_dlc') {
    const tmp = new THREE.Color(bodyColor).lerp(new THREE.Color(0x1b1f26), 0.62);
    bodyColor = tmp.getHex();
    bodyRough = 0.14;
    bodyMetal = 0.88;
    bodyClearcoat = 1.0;
    bodyUseAlbedo = false;
  } else if (stats.equippedCoatingId === 'eq_coat_vacuum') {
    bodyRough = 0.06;
    bodyClearcoat = 1.0;
    bodyIridescence = 1.0;
  }

  // Independent per-sub-component upgrade tiers (0 = fall back to equipped preset)
  const sc = stats.subComponents;

  // Body surface finishing & alloy treatment affect the spinner body ONLY
  if (sc.bodyFinishTier > 0) {
    const f = sc.bodyFinishTier / 10;
    bodyRough = Math.max(0.06, bodyRough * (1 - f * 0.58));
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
    pbr: bodyPbr,
    bumpScale: bodyPbr === 'chronos_lattice' ? 0.022 : bodyPbr === 'carbon_weave' ? 0.016 : bodyPbr === 'cast_zinc' ? 0.015 : 0.008,
    useAlbedoMap: bodyUseAlbedo,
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
  const depth = bodyId === 'eq_body_bar' ? 0.22 : bodyId === 'eq_body_hex' ? 0.28 : 0.25;
  const bevelT = bodyId === 'eq_body_tri_cheap' ? 0.060 : bodyId === 'eq_body_tri_cnc' ? 0.068 : 0.064;
  const bevelS = bodyId === 'eq_body_tri_cheap' ? 0.056 : bodyId === 'eq_body_tri_cnc' ? 0.062 : 0.058;
  const bodyHalfY = depth * 0.5 + bevelT;
  const boreTopR = 0.564 + bevelS;
  // Three.js ExtrudeGeometry shrinks holes inward by bevelS at the vertical mid-wall;
  // offsetting both bearing bore and weight pockets keeps vertical press-fit walls exact
  // while opening crisp CNC chamfers on both top and bottom faces.
  const bodyShape = createBodySilhouette(bodyId, arms, outlineSamples, boreTopR, bevelS);

  const bodyUvScale = getMaterialUvScale(bodyPbr);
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

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMaterial);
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
      const fMesh = new THREE.Mesh(frameGeo, accentMaterial);
      fMesh.position.set(Math.cos(angle) * radiusCenter, sign * (yTop - 0.002), Math.sin(angle) * radiusCenter);
      fMesh.rotation.y = -angle;
      const pMesh = new THREE.Mesh(floorGeo, floorMat);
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
    const stepGeo = new THREE.RingGeometry(boreTopR + 0.008, boreTopR + 0.056, radialSegs);
    const stepMat = makeMat({ color: 0x262b33, roughness: 0.58, metalness: 0.12, pbr: 'plastic_molded', bumpScale: 0.006, side: THREE.DoubleSide });
    for (const sign of [1, -1]) {
      const seatRing = new THREE.Mesh(stepGeo, stepMat);
      seatRing.rotation.x = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
      seatRing.position.y = sign * (bodyHalfY + 0.0012);
      groups.rotorGroup.add(seatRing);
    }
  } else if (bodyId === 'eq_body_bar') {
    // Stiletto-2: longitudinal milled fuller channels on both arms + crisp chamfered hub crown ring
    for (let i = 0; i < 2; i++) {
      const ang = i * Math.PI;
      addMilledFullerInlay(0.95, 0.44, 0.135, ang, bodyHalfY);
      // Side waist chamfer accent dot on both shoulders
      for (const side of [-1, 1]) {
        const sAng = ang + side * 0.28;
        for (const sign of [1, -1]) {
          const pin = new THREE.Mesh(pinHeadGeo, pinMat);
          pin.position.set(Math.cos(sAng) * 0.70, sign * (bodyHalfY + 0.002), Math.sin(sAng) * 0.70);
          groups.rotorGroup.add(pin);
        }
      }
    }
    const crownProfile: THREE.Vector2[] = [];
    pushHardSeg(crownProfile, boreTopR + 0.045, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY - 0.002);
    pushHardSeg(crownProfile, boreTopR + 0.004, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY + 0.012);
    pushHardSeg(crownProfile, boreTopR + 0.004, bodyHalfY + 0.012, boreTopR + 0.035, bodyHalfY + 0.012);
    pushHardSeg(crownProfile, boreTopR + 0.035, bodyHalfY + 0.012, boreTopR + 0.045, bodyHalfY - 0.002);
    const crownGeo = buildMachinedLathe(crownProfile, radialSegs, accentUvScale, true);
    const crownTop = new THREE.Mesh(crownGeo, accentMaterial);
    const crownBot = new THREE.Mesh(crownGeo, accentMaterial);
    crownBot.rotation.x = Math.PI;
    groups.rotorGroup.add(crownTop, crownBot);
  } else if (bodyId === 'eq_body_tri_cnc') {
    // Apex-3: pocketed milled fullers along each arm + flush chamfered crown & 6 shoulder Torx index pins
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      addMilledFullerInlay(0.89, 0.34, 0.145, ang, bodyHalfY);
      for (const s of [-1, 1]) {
        const sAng = ang + Math.PI / 3 + s * 0.16;
        for (const sign of [1, -1]) {
          const pin = new THREE.Mesh(pinHeadGeo, pinMat);
          pin.position.set(Math.cos(sAng) * 0.72, sign * (bodyHalfY + 0.002), Math.sin(sAng) * 0.72);
          groups.rotorGroup.add(pin);
        }
      }
    }
    const crownProf: THREE.Vector2[] = [];
    pushHardSeg(crownProf, boreTopR + 0.052, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY - 0.002);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY + 0.014);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY + 0.014, boreTopR + 0.040, bodyHalfY + 0.014);
    pushHardSeg(crownProf, boreTopR + 0.040, bodyHalfY + 0.014, boreTopR + 0.052, bodyHalfY - 0.002);
    const crownGeo = buildMachinedLathe(crownProf, radialSegs, accentUvScale, true);
    const cTop = new THREE.Mesh(crownGeo, accentMaterial);
    const cBot = new THREE.Mesh(crownGeo, accentMaterial);
    cBot.rotation.x = Math.PI;
    groups.rotorGroup.add(cTop, cBot);
  } else if (bodyId === 'eq_body_quad') {
    // Anvil-4: heavy cross-milled balance channels + chamfered shoulder gusset plates
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      addMilledFullerInlay(0.86, 0.28, 0.14, ang, bodyHalfY);
      const qAng = ang + Math.PI / 4;
      for (const sign of [1, -1]) {
        const pin = new THREE.Mesh(pinHeadGeo, pinMat);
        pin.position.set(Math.cos(qAng) * 0.76, sign * (bodyHalfY + 0.002), Math.sin(qAng) * 0.76);
        groups.rotorGroup.add(pin);
      }
    }
    const crownProf: THREE.Vector2[] = [];
    pushHardSeg(crownProf, boreTopR + 0.056, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY - 0.002);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY - 0.002, boreTopR + 0.004, bodyHalfY + 0.015);
    pushHardSeg(crownProf, boreTopR + 0.004, bodyHalfY + 0.015, boreTopR + 0.042, bodyHalfY + 0.015);
    pushHardSeg(crownProf, boreTopR + 0.042, bodyHalfY + 0.015, boreTopR + 0.056, bodyHalfY - 0.002);
    const crownGeo = buildMachinedLathe(crownProf, radialSegs, accentUvScale, true);
    const cTop = new THREE.Mesh(crownGeo, accentMaterial);
    const cBot = new THREE.Mesh(crownGeo, accentMaterial);
    cBot.rotation.x = Math.PI;
    groups.rotorGroup.add(cTop, cBot);
  } else if (bodyId === 'eq_body_hex') {
    // Vortex-6: integrated stepped LatheGeometry turbine shroud connected directly to every arm boss via sculpted spokes
    const shroudInR = tipDist + bossR - 0.03;
    const shroudOutR = shroudInR + 0.16;
    const sHalfY = depth * 0.48;
    const shroudProf: THREE.Vector2[] = [];
    pushHardSeg(shroudProf, shroudOutR - 0.025, -sHalfY, shroudInR + 0.020, -sHalfY);
    pushHardSeg(shroudProf, shroudInR + 0.020, -sHalfY, shroudInR, -sHalfY + 0.020);
    pushHardSeg(shroudProf, shroudInR, -sHalfY + 0.020, shroudInR, sHalfY - 0.020);
    pushHardSeg(shroudProf, shroudInR, sHalfY - 0.020, shroudInR + 0.020, sHalfY);
    pushHardSeg(shroudProf, shroudInR + 0.020, sHalfY, shroudOutR - 0.025, sHalfY);
    pushHardSeg(shroudProf, shroudOutR - 0.025, sHalfY, shroudOutR, sHalfY - 0.032);
    pushHardSeg(shroudProf, shroudOutR, sHalfY - 0.032, shroudOutR, -sHalfY + 0.032);
    pushHardSeg(shroudProf, shroudOutR, -sHalfY + 0.032, shroudOutR - 0.025, -sHalfY);
    const shroud = new THREE.Mesh(
      buildMachinedLathe(shroudProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
      accentMaterial,
    );
    shroud.castShadow = true;
    shroud.receiveShadow = true;
    groups.rotorGroup.add(shroud);

    // 6 luminous recessed harmonic pockets + solid radial airfoil bridges joining every lobe into the outer shroud
    const bridgeShape = createCapsuleShape(0.32, 0.16);
    const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
      depth: depth * 0.62,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 10,
    });
    bridgeGeo.rotateX(Math.PI / 2);
    bridgeGeo.translate(0, depth * 0.31, 0);
    applyMetricExtrudeUvs(bridgeGeo, bridgeShape, depth * 0.62, 0.018, 0.012, accentUvScale);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const bridge = new THREE.Mesh(bridgeGeo, accentMaterial);
      bridge.position.set(Math.cos(ang) * (tipDist + bossR * 0.85), 0, Math.sin(ang) * (tipDist + bossR * 0.85));
      bridge.rotation.y = -ang;
      groups.rotorGroup.add(bridge);

      addMilledFullerInlay(0.86, 0.28, 0.105, ang + Math.PI / 6, bodyHalfY, true);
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

  // Pocket bezels are controlled strictly by housing upgrade (collarTier) / arm weight slot — never bearing rust!
  const collarMat = awId === 'eq_aw_brass'
    ? makeMat({ color: 0xd9a852, roughness: 0.22, metalness: 0.95, pbr: 'knurled', bumpScale: 0.018 })
    : awId === 'eq_aw_tungsten'
      ? makeMat({ color: 0x525861, roughness: 0.28, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.01 })
      : awId === 'eq_aw_orbital'
        ? makeMat({ color: 0x62a8d1, roughness: 0.2, metalness: 0.92, pbr: 'carbon_weave', useAlbedoMap: true, bumpScale: 0.016 })
        : sc.collarTier >= 10
          ? makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 0.99, pbr: 'radial_lathe', clearcoat: 0.85, bumpScale: 0.005 })
          : sc.collarTier >= 8
            ? makeMat({ color: 0x6fa6c7, roughness: 0.16, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.006 })
            : sc.collarTier >= 6
              ? makeMat({ color: 0xd4a454, roughness: 0.22, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.008 })
              : sc.collarTier >= 3
                ? makeMat({ color: 0xd4dce6, roughness: 0.18, metalness: 0.96, pbr: 'brushed_metal', bumpScale: 0.006 })
                : sc.collarTier >= 1
                  ? makeMat({ color: 0x9aa4b0, roughness: 0.28, metalness: 0.92, pbr: 'brushed_metal', bumpScale: 0.009 })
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
    const topBz = new THREE.Mesh(bzGeo, collarMat);
    topBz.position.set(wx, 0, wz);
    const botBz = new THREE.Mesh(bzGeo, collarMat);
    botBz.position.set(wx, 0, wz);
    botBz.rotation.x = Math.PI;
    groups.rotorGroup.add(topBz, botBz);

    if (awId === 'eq_aw_none' && pocketSleeveGeo && pocketSleeveMat) {
      const sleeve = new THREE.Mesh(pocketSleeveGeo, pocketSleeveMat);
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
      const slug = new THREE.Mesh(
        buildMachinedLathe(slugProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
        makeMat({ color: 0xbac4cf, roughness: 0.18, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.007 }),
      );
      slug.position.set(wx, 0, wz);
      slug.castShadow = true;
      groups.rotorGroup.add(slug);

      const boltH = sY * 2 + 0.014;
      const bolt = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(sR * 0.30, sR * 0.30, boltH, 6), sR * 0.30, boltH, accentUvScale),
        makeMat({ color: 0x3b424c, roughness: 0.3, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.006 }),
      );
      bolt.position.set(wx, 0, wz);
      groups.rotorGroup.add(bolt);
    } else if (awId === 'eq_aw_brass') {
      // C360 Knurled Brass Cores: stepped turned brass crown with exposed diamond-knurled waist collar
      const bR = holeR - 0.007;
      const bY = bodyHalfY + 0.026;
      const brassProf: THREE.Vector2[] = [];
      pushHardSeg(brassProf, 0.0, -bY, bR * 0.64, -bY);
      pushHardSeg(brassProf, bR * 0.64, -bY, bR * 0.74, -bY + 0.018);
      pushHardSeg(brassProf, bR * 0.74, -bY + 0.018, bR * 0.88, -bY + 0.018);
      pushHardSeg(brassProf, bR * 0.88, -bY + 0.018, bR, -bY + 0.042);
      pushHardSeg(brassProf, bR, -bY + 0.042, bR, bY - 0.042);
      pushHardSeg(brassProf, bR, bY - 0.042, bR * 0.88, bY - 0.018);
      pushHardSeg(brassProf, bR * 0.88, bY - 0.018, bR * 0.74, bY - 0.018);
      pushHardSeg(brassProf, bR * 0.74, bY - 0.018, bR * 0.64, bY);
      pushHardSeg(brassProf, bR * 0.64, bY, 0.0, bY);
      const core = new THREE.Mesh(
        buildMachinedLathe(brassProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
        makeMat({ color: 0xdca952, roughness: 0.17, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.007 }),
      );
      core.position.set(wx, 0, wz);
      core.castShadow = true;
      const knurlRing = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(bR + 0.003, bR + 0.003, depth + bevelT * 1.45, radialSegs, 1, true), bR, depth + bevelT * 1.45, getMaterialUvScale('knurled'), false),
        makeMat({ color: 0xc99642, roughness: 0.28, metalness: 0.95, pbr: 'knurled', bumpScale: 0.026, side: THREE.DoubleSide }),
      );
      knurlRing.position.set(wx, 0, wz);
      groups.rotorGroup.add(core, knurlRing);
    } else if (awId === 'eq_aw_tungsten') {
      // W-95 Fluted Tungsten Drums: gunmetal dense core, 10 precision radial flutes, stainless snap-ring & center boss
      const tR = holeR - 0.008;
      const tY = bodyHalfY + 0.020;
      const coreProf: THREE.Vector2[] = [];
      pushHardSeg(coreProf, 0.0, -tY, tR * 0.56, -tY);
      pushHardSeg(coreProf, tR * 0.56, -tY, tR * 0.66, -tY + 0.018);
      pushHardSeg(coreProf, tR * 0.66, -tY + 0.018, tR * 0.90, -tY + 0.018);
      pushHardSeg(coreProf, tR * 0.90, -tY + 0.018, tR, -tY + 0.036);
      pushHardSeg(coreProf, tR, -tY + 0.036, tR, tY - 0.036);
      pushHardSeg(coreProf, tR, tY - 0.036, tR * 0.90, tY - 0.018);
      pushHardSeg(coreProf, tR * 0.90, tY - 0.018, tR * 0.66, tY - 0.018);
      pushHardSeg(coreProf, tR * 0.66, tY - 0.018, tR * 0.56, tY);
      pushHardSeg(coreProf, tR * 0.56, tY, 0.0, tY);
      const core = new THREE.Mesh(
        buildMachinedLathe(coreProf, radialSegs, accentUvScale, true),
        makeMat({ color: 0x414750, roughness: 0.28, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.009 }),
      );
      core.position.set(wx, 0, wz);
      core.castShadow = true;
      groups.rotorGroup.add(core);

      const fluteMat = makeMat({ color: 0x67717e, roughness: 0.22, metalness: 0.96, pbr: 'brushed_metal', bumpScale: 0.005 });
      const fluteGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.042, tY * 1.9, 0.032), accentUvScale);
      for (let f = 0; f < 10; f++) {
        const fa = (f / 10) * Math.PI * 2;
        const flute = new THREE.Mesh(fluteGeo, fluteMat);
        flute.position.set(wx + Math.cos(fa) * (tR * 0.80), 0, wz + Math.sin(fa) * (tR * 0.80));
        flute.rotation.y = -fa;
        groups.rotorGroup.add(flute);
      }
      const clipMat = makeMat({ color: 0xc8d2de, roughness: 0.16, metalness: 0.98, pbr: 'lapped_mirror', bumpScale: 0.003 });
      for (const sign of [1, -1]) {
        const snap = new THREE.Mesh(
          applyMetricTorusUvs(new THREE.TorusGeometry(tR * 0.62, 0.012, 10, radialSegs, Math.PI * 1.92), tR * 0.62, 0.012, accentUvScale),
          clipMat,
        );
        snap.rotation.x = Math.PI / 2;
        snap.position.set(wx, sign * (tY - 0.012), wz);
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
      const sleeve = new THREE.Mesh(
        buildMachinedLathe(sleeveProf, radialSegs, getMaterialUvScale('carbon_weave'), false),
        makeMat({ color: 0xffffff, roughness: 0.28, metalness: 0.52, pbr: 'carbon_weave', useAlbedoMap: true, bumpScale: 0.016 }),
      );
      sleeve.position.set(wx, 0, wz);
      const gRing = new THREE.Mesh(
        applyMetricTorusUvs(new THREE.TorusGeometry(oR * 0.58, 0.022, tubeSegs, radialSegs), oR * 0.58, 0.022, getMaterialUvScale('anodized_metal')),
        makeMat({ color: 0x62a8d1, roughness: 0.16, metalness: 0.95, pbr: 'anodized_metal', bumpScale: 0.005, emissive: 0x164a66, emissiveIntensity: 0.45 }),
      );
      gRing.rotation.x = Math.PI / 2;
      gRing.position.set(wx, 0, wz);
      const orb = new THREE.Mesh(
        applyMetricSphereUvs(new THREE.SphereGeometry(oR * 0.44, 28, 20), oR * 0.44, getMaterialUvScale('lapped_mirror')),
        makeMat({ color: 0xd9e8f5, roughness: 0.05, metalness: 0.99, pbr: 'lapped_mirror', bumpScale: 0.002, clearcoat: 1.0 }),
      );
      orb.position.set(wx, 0, wz);
      groups.rotorGroup.add(sleeve, gRing, orb);
    }
  }

  // ── 3. UNIQUE OUTER WEIGHTS (4 TIERS, CONFORMAL & MECHANICALLY JOINED) ─────
  const owId = stats.equippedOuterWeightId;
  if (owId === 'eq_ow_copper_bands') {
    // C110 Heat-Sink Tip Caps: conformal copper crescent bumper caps wrapping snugly around each arm boss
    const cuMat = makeMat({ color: 0xc8744a, roughness: 0.22, metalness: 0.97, pbr: 'brass_copper', bumpScale: 0.008 });
    const capShape = createCrescentArcShape(bossR - 0.032, bossR + 0.056, Math.PI * 0.44);
    const capDepth = depth * 0.72;
    const capGeo = new THREE.ExtrudeGeometry(capShape, {
      depth: capDepth,
      bevelEnabled: true,
      bevelThickness: bevelT * 0.95,
      bevelSize: 0.022,
      bevelSegments: 3,
      curveSegments: 24,
    });
    capGeo.rotateX(Math.PI / 2);
    capGeo.translate(0, capDepth * 0.5, 0);
    applyMetricExtrudeUvs(capGeo, capShape, capDepth, bevelT * 0.95, 0.022, getMaterialUvScale('brass_copper'));

    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;
      const cap = new THREE.Mesh(capGeo, cuMat);
      cap.position.set(wx, 0, wz);
      cap.rotation.y = -ang;
      cap.castShadow = true;
      groups.rotorGroup.add(cap);

      for (const aOff of [-0.46, 0.46]) {
        const pa = ang + aOff;
        for (const sign of [1, -1]) {
          const pin = new THREE.Mesh(pinHeadGeo, pinMat);
          pin.position.set(wx + Math.cos(pa) * (bossR + 0.012), sign * (capDepth * 0.5 + bevelT * 0.95 + 0.002), wz + Math.sin(pa) * (bossR + 0.012));
          groups.rotorGroup.add(pin);
        }
      }
    }
  } else if (owId === 'eq_ow_tung_collars') {
    // W-95 Perimeter Shrouds: heavy dark tungsten stepped crescent blocks bolted flush onto each arm tip
    const tMat = makeMat({ color: 0x454b54, roughness: 0.26, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.01 });
    const shShape = createCrescentArcShape(bossR - 0.028, bossR + 0.088, Math.PI * 0.49);
    const shDepth = depth * 0.88;
    const shGeo = new THREE.ExtrudeGeometry(shShape, {
      depth: shDepth,
      bevelEnabled: true,
      bevelThickness: bevelT * 1.05,
      bevelSize: 0.026,
      bevelSegments: 3,
      curveSegments: 26,
    });
    shGeo.rotateX(Math.PI / 2);
    shGeo.translate(0, shDepth * 0.5, 0);
    applyMetricExtrudeUvs(shGeo, shShape, shDepth, bevelT * 1.05, 0.026, accentUvScale);

    const boltMat = makeMat({ color: 0xc8d2de, roughness: 0.2, metalness: 0.96, pbr: 'lapped_mirror', bumpScale: 0.004 });
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;
      const shroud = new THREE.Mesh(shGeo, tMat);
      shroud.position.set(wx, 0, wz);
      shroud.rotation.y = -ang;
      shroud.castShadow = true;
      groups.rotorGroup.add(shroud);

      for (const aOff of [-0.62, 0, 0.62]) {
        const pa = ang + aOff;
        for (const sign of [1, -1]) {
          const bolt = new THREE.Mesh(pinHeadGeo, boltMat);
          bolt.position.set(wx + Math.cos(pa) * (bossR + 0.030), sign * (shDepth * 0.5 + bevelT * 1.05 + 0.003), wz + Math.sin(pa) * (bossR + 0.030));
          groups.rotorGroup.add(bolt);
        }
      }
    }
  } else if (owId === 'eq_ow_gyro_rim') {
    // Aurelia Gyro Flywheel Rim: solid stepped machined brass flywheel ring joined rigidly via radial spokes to every arm boss
    const rimMat = makeMat({ color: 0xf2b55c, roughness: 0.14, metalness: 0.98, pbr: 'radial_lathe', clearcoat: 0.8 });
    const rimInR = tipDist + bossR - 0.015;
    const rimOutR = rimInR + 0.18;
    const rHalfY = depth * 0.5 + bevelT * 0.72;
    const rimProf: THREE.Vector2[] = [];
    pushHardSeg(rimProf, rimOutR - 0.030, -rHalfY, rimInR + 0.025, -rHalfY);
    pushHardSeg(rimProf, rimInR + 0.025, -rHalfY, rimInR, -rHalfY + 0.025);
    pushHardSeg(rimProf, rimInR, -rHalfY + 0.025, rimInR, rHalfY - 0.025);
    pushHardSeg(rimProf, rimInR, rHalfY - 0.025, rimInR + 0.025, rHalfY);
    pushHardSeg(rimProf, rimInR + 0.025, rHalfY, rimOutR - 0.030, rHalfY);
    pushHardSeg(rimProf, rimOutR - 0.030, rHalfY, rimOutR, rHalfY - 0.038);
    pushHardSeg(rimProf, rimOutR, rHalfY - 0.038, rimOutR, -rHalfY + 0.038);
    pushHardSeg(rimProf, rimOutR, -rHalfY + 0.038, rimOutR - 0.030, -rHalfY);
    const rim = new THREE.Mesh(
      buildMachinedLathe(rimProf, radialSegs, getMaterialUvScale('radial_lathe'), true),
      rimMat,
    );
    rim.castShadow = true;
    rim.receiveShadow = true;
    groups.rotorGroup.add(rim);

    // Structural beveled bridge spokes bolting every arm boss directly into the flywheel rim
    const spokeShape = createCapsuleShape(0.28, 0.22);
    const spokeGeo = new THREE.ExtrudeGeometry(spokeShape, {
      depth: depth * 0.72,
      bevelEnabled: true,
      bevelThickness: bevelT * 0.65,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 10,
    });
    spokeGeo.rotateX(Math.PI / 2);
    spokeGeo.translate(0, depth * 0.36, 0);
    applyMetricExtrudeUvs(spokeGeo, spokeShape, depth * 0.72, bevelT * 0.65, 0.015, accentUvScale);
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, accentMaterial);
      spoke.position.set(Math.cos(ang) * (tipDist + bossR - 0.02), 0, Math.sin(ang) * (tipDist + bossR - 0.02));
      spoke.rotation.y = -ang;
      spoke.castShadow = true;
      groups.rotorGroup.add(spoke);
    }

    const innerGlow = new THREE.Mesh(
      new THREE.TorusGeometry(rimInR + 0.008, 0.014, 10, radialSegs),
      new THREE.MeshBasicMaterial({ color: 0xf2b55c, transparent: true, opacity: 0.68 }),
    );
    innerGlow.rotation.x = Math.PI / 2;
    innerGlow.position.y = rHalfY - 0.012;
    groups.rotorGroup.add(innerGlow);
  } else if (owId === 'eq_ow_none' && sc.outerWeightTier >= 3) {
    // Independent outer weight upgrade crescent trim when no outer weight item is equipped
    const owColor = sc.outerWeightTier >= 9 ? 0xf2b55c : sc.outerWeightTier >= 7 ? 0x4b5159 : sc.outerWeightTier >= 5 ? 0xc8744a : 0x9aa4b0;
    const owPbr: ProceduralMaterialKind = sc.outerWeightTier >= 5 ? 'brass_copper' : 'brushed_metal';
    const owTrimMat = makeMat({ color: owColor, roughness: Math.max(0.14, 0.34 - sc.outerWeightTier * 0.02), metalness: 0.95, pbr: owPbr, bumpScale: 0.008 });
    const trimShape = createCrescentArcShape(bossR - 0.02, bossR + 0.028, Math.PI * 0.36);
    const trimGeo = new THREE.ExtrudeGeometry(trimShape, {
      depth: depth * 0.48,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 20,
    });
    trimGeo.rotateX(Math.PI / 2);
    trimGeo.translate(0, depth * 0.24, 0);
    applyMetricExtrudeUvs(trimGeo, trimShape, depth * 0.48, 0.016, 0.012, getMaterialUvScale(owPbr));
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const trim = new THREE.Mesh(trimGeo, owTrimMat);
      trim.position.set(Math.cos(ang) * tipDist, 0, Math.sin(ang) * tipDist);
      trim.rotation.y = -ang;
      groups.rotorGroup.add(trim);
    }
  }

  // ── 4. INDEPENDENT BEARING SUB-COMPONENTS (RACE, BALLS, CAGE, LUBE, SEALS) ──
  // Each sub-component resolves strictly from its own upgrade tier first, then equipped bearing preset.
  const raceUseRust = sc.raceTier === 0 && isRustedBearing;
  const raceMat = sc.raceTier > 0
    ? (() => {
        switch (sc.raceTier) {
          case 1: return makeMat({ color: 0x5c6470, roughness: 0.42, metalness: 0.88, pbr: 'brushed_metal', bumpScale: 0.012, side: THREE.DoubleSide });
          case 2: return makeMat({ color: 0x9aa4b0, roughness: 0.28, metalness: 0.94, pbr: 'radial_lathe', bumpScale: 0.008, side: THREE.DoubleSide });
          case 3: return makeMat({ color: 0xcfd8e3, roughness: 0.18, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.006, side: THREE.DoubleSide });
          case 4: return makeMat({ color: 0xdde5ee, roughness: 0.13, metalness: 0.98, pbr: 'radial_lathe', bumpScale: 0.005, side: THREE.DoubleSide });
          case 5: return makeMat({ color: 0xb6c6d8, roughness: 0.11, metalness: 0.98, pbr: 'radial_lathe', bumpScale: 0.004, side: THREE.DoubleSide });
          case 6: return makeMat({ color: 0xeaf0f7, roughness: 0.08, metalness: 0.99, pbr: 'radial_lathe', clearcoat: 0.55, bumpScale: 0.003, side: THREE.DoubleSide });
          case 7: return makeMat({ color: 0x95b8d1, roughness: 0.1, metalness: 0.98, pbr: 'radial_lathe', clearcoat: 0.65, bumpScale: 0.003, side: THREE.DoubleSide });
          case 8: return makeMat({ color: 0xeef1f5, roughness: 0.08, metalness: 0.14, pbr: 'ceramic_glass', clearcoat: 1.0, bumpScale: 0.003, side: THREE.DoubleSide });
          case 9: return makeMat({ color: 0xd9b36c, roughness: 0.12, metalness: 0.98, pbr: 'radial_lathe', clearcoat: 0.8, bumpScale: 0.004, side: THREE.DoubleSide });
          default: return makeMat({ color: 0xf2b55c, roughness: 0.08, metalness: 1.0, pbr: 'chronos_lattice', bumpScale: 0.006, clearcoat: 0.95, emissive: 0x5c3c0e, emissiveIntensity: 0.4, side: THREE.DoubleSide });
        }
      })()
    : isRustedBearing
      ? makeMat({
          color: 0xffffff,
          roughness: 1.0,
          metalness: 0.8,
          pbr: 'rusty',
          useAlbedoMap: true,
          bumpScale: 0.032,
          side: THREE.DoubleSide,
        })
      : isChromeBearing
        ? makeMat({ color: 0xd8dfe8, roughness: 0.1, metalness: 0.99, pbr: 'radial_lathe', bumpScale: 0.005, side: THREE.DoubleSide })
        : isHybridBearing
          ? makeMat({ color: 0x7a8594, roughness: 0.18, metalness: 0.95, pbr: 'radial_lathe', bumpScale: 0.005, side: THREE.DoubleSide })
          : isFullCeramicBearing
            ? makeMat({ color: 0xeef1f5, roughness: 0.09, metalness: 0.12, clearcoat: 1.0, pbr: 'ceramic_glass', bumpScale: 0.004, side: THREE.DoubleSide })
            : isMaglevBearing
              ? makeMat({ color: 0x4b93b8, roughness: 0.16, metalness: 0.94, pbr: 'anodized_metal', bumpScale: 0.005, emissive: 0x164a66, emissiveIntensity: 0.55, side: THREE.DoubleSide })
              : makeMat({ color: 0xf2b55c, roughness: 0.1, metalness: 1.0, pbr: 'chronos_lattice', bumpScale: 0.006, clearcoat: 0.9, emissive: 0x5c3c0e, emissiveIntensity: 0.45, side: THREE.DoubleSide });

  const ballUseRust = sc.ballTier === 0 && isRustedBearing;
  const polishFactor = sc.ballFinishTier > 0 ? Math.max(0.38, 1 - sc.ballFinishTier * 0.062) : 1.0;
  const ballClearcoat = sc.ballFinishTier > 0 ? Math.min(1.0, 0.25 + sc.ballFinishTier * 0.075) : 0;
  const ballMat = sc.ballTier > 0
    ? (() => {
        switch (sc.ballTier) {
          case 1: return makeMat({ color: 0x6f7782, roughness: 0.38 * polishFactor, metalness: 0.92, clearcoat: ballClearcoat, pbr: 'brushed_metal', bumpScale: 0.008 });
          case 2: return makeMat({ color: 0xeaf0f7, roughness: 0.08 * polishFactor, metalness: 1.0, clearcoat: Math.max(0.8, ballClearcoat), pbr: 'lapped_mirror', bumpScale: 0.002 });
          case 3: return makeMat({ color: 0xdce1e6, roughness: 0.11 * polishFactor, metalness: 0.98, clearcoat: Math.max(0.75, ballClearcoat), pbr: 'lapped_mirror', bumpScale: 0.002 });
          case 4: return makeMat({ color: 0xb0c2d4, roughness: 0.09 * polishFactor, metalness: 0.98, clearcoat: Math.max(0.8, ballClearcoat), pbr: 'lapped_mirror', bumpScale: 0.002 });
          case 5: return makeMat({ color: 0x454b54, roughness: 0.08 * polishFactor, metalness: 0.97, clearcoat: Math.max(0.85, ballClearcoat), pbr: 'lapped_mirror', bumpScale: 0.002 });
          case 6: return makeMat({ color: 0x181b20, roughness: 0.06 * polishFactor, metalness: 0.25, clearcoat: 1.0, pbr: 'ceramic_glass', bumpScale: 0.002 });
          case 7: return makeMat({ color: 0xf4f6f9, roughness: 0.05 * polishFactor, metalness: 0.08, clearcoat: 1.0, pbr: 'ceramic_glass', bumpScale: 0.002 });
          case 8: return makeMat({ color: 0x82c4ed, roughness: 0.04, metalness: 0.18, clearcoat: 1.0, iridescence: 0.75, pbr: 'ceramic_glass', bumpScale: 0.0018 });
          case 9: return makeMat({ color: 0xe4f5ff, roughness: 0.03, metalness: 0.32, clearcoat: 1.0, iridescence: 1.0, pbr: 'lapped_mirror', bumpScale: 0.0015 });
          default: return makeMat({ color: 0xffe09c, roughness: 0.05, metalness: 1.0, pbr: 'chronos_lattice', bumpScale: 0.005, emissive: 0xd99b43, emissiveIntensity: 0.75 });
        }
      })()
    : isRustedBearing
      ? makeMat({ color: 0xffffff, roughness: 0.9 * polishFactor, metalness: 0.6, clearcoat: ballClearcoat, pbr: 'rusty', useAlbedoMap: true, bumpScale: 0.025 })
      : isChromeBearing
        ? makeMat({ color: 0xeaf0f7, roughness: 0.05 * polishFactor, metalness: 1.0, clearcoat: Math.max(0.8, ballClearcoat), pbr: 'lapped_mirror', bumpScale: 0.002 })
        : isHybridBearing
          ? makeMat({ color: 0x181b20, roughness: 0.06 * polishFactor, metalness: 0.25, clearcoat: 1.0, pbr: 'ceramic_glass', bumpScale: 0.002 })
          : isFullCeramicBearing
            ? makeMat({ color: 0xf5f6f8, roughness: 0.05 * polishFactor, metalness: 0.08, clearcoat: 1.0, pbr: 'ceramic_glass', bumpScale: 0.002 })
            : isMaglevBearing
              ? makeMat({ color: 0x89d3f2, roughness: 0.08, metalness: 0.88, pbr: 'anodized_metal', bumpScale: 0.002, emissive: 0x2279a3, emissiveIntensity: 0.65 })
              : makeMat({ color: 0xffe09c, roughness: 0.05, metalness: 1.0, pbr: 'chronos_lattice', bumpScale: 0.005, emissive: 0xd99b43, emissiveIntensity: 0.85 });

  const raceUvScale = raceUseRust ? getMaterialUvScale('rusty') : getMaterialUvScale('radial_lathe');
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

  const outerRaceMesh = new THREE.Mesh(
    buildMachinedLathe(outerProfile, radialSegs, raceUvScale, !raceUseRust),
    raceFaceMat,
  );
  outerRaceMesh.castShadow = true;
  outerRaceMesh.receiveShadow = true;
  groups.rotorGroup.add(outerRaceMesh);

  // Subtle laser-etched designation ring on the flat ground top face of the outer race
  if (!raceUseRust) {
    const faceLabel =
      sc.raceTier >= 10 || isChronosBearing ? 'CHRONOS'
        : isMaglevBearing ? 'MAGLEV'
          : sc.raceTier >= 8 || isFullCeramicBearing ? 'ZRO2'
            : sc.raceTier >= 6 || isHybridBearing ? 'SI3N4'
              : 'ABEC-7';
    const isDarkRace =
      isMaglevBearing ||
      (sc.raceTier === 0 && isHybridBearing) ||
      sc.raceTier === 1;
    const faceDecal = new THREE.Mesh(
      new THREE.RingGeometry(bOuterLandR + 0.012, bOuterR - bChamfer - 0.002, radialSegs),
      new THREE.MeshBasicMaterial({
        map: getBearingFaceMarkingTexture(faceLabel, isDarkRace),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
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

  const innerRace = new THREE.Mesh(
    buildMachinedLathe(innerProfile, radialSegs, raceUvScale, !raceUseRust),
    raceFaceMat,
  );
  innerRace.castShadow = true;
  innerRace.receiveShadow = true;
  groups.hubCapGroup.add(innerRace);

  // 3) Precision rolling balls seated squarely on the mid-plane pitch circle (y = 0)
  const ballCount = isChronosBearing ? Math.max(10, cfg.ballCount) : cfg.ballCount;
  const ballGeo = applyMetricSphereUvs(
    new THREE.SphereGeometry(bBallR, Math.max(24, Math.floor(segs * 0.85)), Math.max(18, Math.floor(segs * 0.65))),
    bBallR,
    ballUseRust ? getMaterialUvScale('rusty') * 2.2 : 1.0,
  );
  const bearingBallsMesh = new THREE.InstancedMesh(ballGeo, ballMat, ballCount);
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
  const cageUseRust = sc.cageTier === 0 && isRustedBearing;
  const cageUvScale = cageUseRust ? getMaterialUvScale('rusty') : getMaterialUvScale('brushed_metal');
  const retainerMat = sc.cageTier > 0
    ? (() => {
        switch (sc.cageTier) {
          case 1: return makeMat({ color: 0x5c636e, roughness: 0.44, metalness: 0.86, pbr: 'brushed_metal', bumpScale: 0.01 });
          case 2: return makeMat({ color: 0xa8b2be, roughness: 0.28, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.008 });
          case 3: return makeMat({ color: 0xc99c52, roughness: 0.24, metalness: 0.94, pbr: 'brass_copper', bumpScale: 0.007 });
          case 4: return makeMat({ color: 0x3b424c, roughness: 0.5, metalness: 0.08, pbr: 'plastic_molded', bumpScale: 0.006 });
          case 5: return makeMat({ color: 0xdce4ec, roughness: 0.34, metalness: 0.05, pbr: 'polymer_matte', bumpScale: 0.005 });
          case 6: return makeMat({ color: 0xe6d6bf, roughness: 0.32, metalness: 0.08, pbr: 'polymer_matte', bumpScale: 0.005 });
          case 7: return makeMat({ color: 0x8ea0b2, roughness: 0.2, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.005 });
          case 8: return makeMat({ color: 0x4e89ae, roughness: 0.22, metalness: 0.94, clearcoat: 0.4, pbr: 'anodized_metal', bumpScale: 0.006 });
          case 9: return makeMat({ color: 0xd99b43, roughness: 0.2, metalness: 0.96, clearcoat: 0.45, pbr: 'brass_copper', bumpScale: 0.006 });
          default: return makeMat({ color: 0x72d8ff, roughness: 0.16, metalness: 0.92, pbr: 'radial_lathe', bumpScale: 0.005, emissive: 0x1a5f80, emissiveIntensity: 0.55 });
        }
      })()
    : isRustedBearing
      ? makeMat({ color: 0xffffff, roughness: 0.92, metalness: 0.4, pbr: 'rusty', useAlbedoMap: true, bumpScale: 0.028 })
      : isChromeBearing
        ? makeMat({ color: 0xc99c52, roughness: 0.25, metalness: 0.94, pbr: 'brass_copper', bumpScale: 0.006 })
        : isHybridBearing
          ? makeMat({ color: 0x3b424c, roughness: 0.32, metalness: 0.9, pbr: 'brushed_metal', bumpScale: 0.006 })
          : isFullCeramicBearing
            ? makeMat({ color: 0xe6d6bf, roughness: 0.36, metalness: 0.1, pbr: 'polymer_matte', bumpScale: 0.005 })
            : isMaglevBearing
              ? makeMat({ color: 0x62a8d1, roughness: 0.18, metalness: 0.95, pbr: 'anodized_metal', bumpScale: 0.005, emissive: 0x1a5f80, emissiveIntensity: 0.5 })
              : makeMat({ color: 0xf2b55c, roughness: 0.14, metalness: 1.0, pbr: 'radial_lathe', bumpScale: 0.005, emissive: 0x805110, emissiveIntensity: 0.65 });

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
  const spineRing = new THREE.Mesh(
    buildMachinedLathe(spineProfile, radialSegs, cageUvScale, !cageUseRust),
    retainerMat,
  );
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
    bevelSegments: 2,
    curveSegments: 8,
  });
  bridgeGeo.rotateX(Math.PI / 2);
  bridgeGeo.translate(0, spineTopY + bridgeH, 0);
  applyMetricExtrudeUvs(bridgeGeo, bridgeShape, bridgeH, 0.006, 0.004, cageUvScale);

  const bridgesInst = new THREE.InstancedMesh(bridgeGeo, retainerMat, ballCount);
  const showRivets =
    sc.cageTier === 1 || sc.cageTier === 2 || sc.cageTier === 3 || sc.cageTier >= 7 ||
    (sc.cageTier === 0 && (isRustedBearing || isChromeBearing || isHybridBearing));
  const rivetMat = showRivets
    ? makeMat({
        color: isRustedBearing && sc.cageTier === 0 ? 0x6e472c : (sc.cageTier === 3 || (sc.cageTier === 0 && isChromeBearing) ? 0xe0b25c : 0xd2dae4),
        roughness: isRustedBearing && sc.cageTier === 0 ? 0.85 : 0.22,
        metalness: isRustedBearing && sc.cageTier === 0 ? 0.45 : 0.96,
        pbr: isRustedBearing && sc.cageTier === 0 ? 'rusty' : 'lapped_mirror',
        bumpScale: 0.004,
      })
    : null;
  const rivetGeo = rivetMat ? new THREE.SphereGeometry(0.015, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55) : null;
  const rivetsInst = rivetMat && rivetGeo ? new THREE.InstancedMesh(rivetGeo, rivetMat, ballCount) : null;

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

    const topSeal = new THREE.Mesh(sealGeo, sealMat);
    const botSeal = new THREE.Mesh(sealGeo, sealMat);
    botSeal.rotation.x = Math.PI;
    groups.rotorGroup.add(topSeal, botSeal);

    // Thin stainless C-clip retaining ring snapped into the outer edge of the seal shelf (ZZ & Labyrinth tiers)
    if (sc.sealTier >= 4) {
      const clipMat = makeMat({ color: 0xc8d2de, roughness: 0.18, metalness: 0.98, pbr: 'lapped_mirror', bumpScale: 0.003 });
      const clipGeo = applyMetricTorusUvs(new THREE.TorusGeometry(sOutR - 0.003, 0.0055, 8, radialSegs, Math.PI * 1.92), sOutR, 0.0055, getMaterialUvScale('lapped_mirror'));
      const topClip = new THREE.Mesh(clipGeo, clipMat);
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
      const pole = new THREE.Mesh(poleGeo, p % 2 === 0 ? poleMat : raceMat);
      pole.position.set(Math.cos(pa) * (bOuterR - 0.01), bHalfW + 0.006, Math.sin(pa) * (bOuterR - 0.01));
      pole.rotation.y = -pa;
      groups.rotorGroup.add(pole);
    }
  }

  // 6) Independent lubricant film pooled realistically at the lower raceway groove floor
  const lubeId = stats.equippedLubricantId;
  const lubeGeo = new THREE.RingGeometry(bInnerLandR + 0.004, bOuterLandR - 0.004, radialSegs);
  const addLubeFilm = (mat: THREE.Material, yPos: number) => {
    const mesh = new THREE.Mesh(lubeGeo, mat);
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
  const capTopR = bInnerLandR - 0.012; // 0.312 — frames inner race cleanly without overhanging balls!
  const capSeatY = bHalfW; // sits flush directly on top/bottom ground inner race face
  if (hubId === 'eq_hub_plastic') {
    const capProfile = [
      new THREE.Vector2(0.0, capSeatY + 0.044),
      new THREE.Vector2(capTopR * 0.76, capSeatY + 0.048),
      new THREE.Vector2(capTopR * 0.94, capSeatY + 0.064),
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
    const capTop = new THREE.Mesh(capGeo, capMat);
    const capBot = new THREE.Mesh(capGeo, capMat);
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
    const capTrim = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(capTopR * 0.95, 0.013, 12, radialSegs), capTopR * 0.95, 0.013, getMaterialUvScale(rimPbr)),
      rimMat,
    );
    capTrim.rotation.x = Math.PI / 2;
    capTrim.position.y = capSeatY + 0.060;
    groups.hubCapGroup.add(capTrim);
  } else if (hubId === 'eq_hub_brass') {
    const capProfile = [
      new THREE.Vector2(0.0, capSeatY + 0.032),
      new THREE.Vector2(capTopR * 0.50, capSeatY + 0.042),
      new THREE.Vector2(capTopR * 0.80, capSeatY + 0.072),
      new THREE.Vector2(capTopR * 0.96, capSeatY + 0.092),
      new THREE.Vector2(capTopR + 0.008, capSeatY + 0.080),
      new THREE.Vector2(capTopR + 0.008, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, 0.0),
      new THREE.Vector2(0.0, 0.0),
    ];
    const dishGeo = buildMachinedLathe(capProfile, radialSegs, getMaterialUvScale('radial_lathe'), true);
    const dishMat = makeMat({ color: 0xd9a852, roughness: 0.2, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.01 });
    const dish = new THREE.Mesh(dishGeo, dishMat);
    const dishBot = new THREE.Mesh(dishGeo, dishMat);
    dishBot.rotation.x = Math.PI;
    dish.castShadow = true;
    groups.hubCapGroup.add(dish, dishBot);
    const knurlBand = new THREE.Mesh(
      applyMetricCylinderUvs(new THREE.CylinderGeometry(capTopR + 0.011, capTopR + 0.011, 0.066, radialSegs, 1, true), capTopR + 0.011, 0.066, getMaterialUvScale('knurled'), false),
      makeMat({ color: 0xc99642, roughness: 0.28, metalness: 0.96, pbr: 'knurled', bumpScale: 0.028, side: THREE.DoubleSide }),
    );
    knurlBand.position.y = capSeatY + 0.044;
    groups.hubCapGroup.add(knurlBand);
  } else if (hubId === 'eq_hub_ti') {
    const tiMat = makeMat({ color: 0x9aa9b8, roughness: 0.2, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.008 });
    const capProfile = [
      new THREE.Vector2(0.0, capSeatY + 0.042),
      new THREE.Vector2(capTopR * 0.42, capSeatY + 0.048),
      new THREE.Vector2(capTopR * 0.56, capSeatY + 0.074),
      new THREE.Vector2(capTopR * 0.78, capSeatY + 0.074),
      new THREE.Vector2(capTopR * 0.92, capSeatY + 0.098),
      new THREE.Vector2(capTopR + 0.008, capSeatY + 0.082),
      new THREE.Vector2(capTopR + 0.008, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, capSeatY),
      new THREE.Vector2(bInnerBoreR - 0.004, 0.0),
      new THREE.Vector2(0.0, 0.0),
    ];
    const capGeo = buildMachinedLathe(capProfile, radialSegs, getMaterialUvScale('radial_lathe'), true);
    const cap = new THREE.Mesh(capGeo, tiMat);
    const capBot = new THREE.Mesh(capGeo, tiMat);
    capBot.rotation.x = Math.PI;
    cap.castShadow = true;
    groups.hubCapGroup.add(cap, capBot);
    const pinGeo = applyMetricCylinderUvs(new THREE.CylinderGeometry(0.019, 0.019, 0.036, 6), 0.019, 0.036, accentUvScale);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pin = new THREE.Mesh(pinGeo, accentMaterial);
      pin.position.set(Math.cos(a) * (capTopR * 0.67), capSeatY + 0.076, Math.sin(a) * (capTopR * 0.67));
      groups.hubCapGroup.add(pin);
    }
  } else {
    // Sapphire-Window Resonance Hub: crystal dome framed cleanly on outer race exposing the real deep-groove bearing!
    if (isChronosBearing) {
      const coreBase = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(bInnerBoreR - 0.006, bInnerBoreR - 0.006, bHalfW * 2.15, radialSegs), bInnerBoreR, bHalfW * 2.15, getMaterialUvScale('anodized_metal')),
        makeMat({ color: 0x1a2029, roughness: 0.18, metalness: 0.92, clearcoat: 0.8, pbr: 'anodized_metal', bumpScale: 0.006 }),
      );
      const coreRing = new THREE.Mesh(
        applyMetricTorusUvs(new THREE.TorusGeometry(bInnerBoreR * 0.78, 0.020, tubeSegs, radialSegs), bInnerBoreR * 0.78, 0.020, getMaterialUvScale('brass_copper')),
        makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 1.0, pbr: 'brass_copper', bumpScale: 0.005, emissive: 0x734b12, emissiveIntensity: 0.6 }),
      );
      coreRing.rotation.x = Math.PI / 2;
      coreRing.position.y = bHalfW + 0.015;
      const aperture = new THREE.Mesh(
        new THREE.CylinderGeometry(0.088, 0.11, 0.026, radialSegs),
        new THREE.MeshBasicMaterial({ color: 0x72d8ff }),
      );
      aperture.position.y = bHalfW + 0.012;
      groups.hubCapGroup.add(coreBase, coreRing, aperture);
    }
    const domeGeo = new THREE.SphereGeometry(0.57, radialSegs, Math.max(20, Math.floor(segs * 0.65)), 0, Math.PI * 2, 0, Math.PI * 0.36);
    const domeMat = usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: 0xaadfff,
          roughness: 0.04,
          metalness: 0.05,
          transparent: true,
          opacity: 0.20,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 1.0,
          ior: 1.77,
          depthWrite: false,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xaadfff,
          roughness: 0.08,
          metalness: 0.1,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = bHalfW - 0.23;
    dome.renderOrder = 3;
    groups.hubCapGroup.add(dome);
    const bezel = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.562, 0.013, tubeSegs, radialSegs), 0.562, 0.013, getMaterialUvScale('radial_lathe')),
      makeMat({ color: 0x7ac7e8, roughness: 0.14, metalness: 0.96, clearcoat: 0.9, pbr: 'radial_lathe', bumpScale: 0.005 }),
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = bHalfW + 0.008;
    groups.hubCapGroup.add(bezel);
  }

  // ── 6. BALANCE, STABILIZER & ACCESSORY VISUAL DETAILS ──────────────────────
  const balId = stats.equippedBalanceId;
  if (balId === 'eq_bal_grub' || balId === 'eq_bal_strobe' || balId === 'eq_bal_active') {
    const screwH = depth + bevelT * 1.45;
    const screwGeo = applyMetricCylinderUvs(new THREE.CylinderGeometry(0.038, 0.038, screwH, 6), 0.038, screwH, accentUvScale);
    const screws = new THREE.InstancedMesh(screwGeo, makeMat({ color: 0x7d8691, roughness: 0.28, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.007 }), arms * 2);
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      for (let s = 0; s < 2; s++) {
        const sAng = ang + (s === 0 ? 0.34 : -0.34);
        _dummy.position.set(Math.cos(sAng) * 0.76, 0.01, Math.sin(sAng) * 0.76);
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
    const strobe = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.76, 0.016, 10, radialSegs), 0.76, 0.016, getMaterialUvScale('radial_lathe')),
      makeMat({ color: 0xd99b43, roughness: 0.16, metalness: 0.98, pbr: 'radial_lathe', bumpScale: 0.005 }),
    );
    strobe.rotation.x = Math.PI / 2;
    strobe.position.y = depth * 0.5 + bevelT;
    groups.rotorGroup.add(strobe);
  }

  let counterRing: THREE.Object3D | null = null;
  if (balId === 'eq_bal_active' || isChronosBearing) {
    const cRing = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.68, 0.022, 12, radialSegs), 0.68, 0.022, getMaterialUvScale('brass_copper')),
      makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 1.0, pbr: 'brass_copper', bumpScale: 0.005, emissive: 0x6e470c, emissiveIntensity: 0.5 }),
    );
    cRing.rotation.x = Math.PI / 2;
    cRing.position.y = 0.23;
    groups.evolutionGroup.add(cRing);
    counterRing = cRing;
  }

  const stabId = stats.equippedStabilizerId;
  if (stabId === 'eq_stab_orings') {
    const oRing = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.64, 0.026, 12, radialSegs), 0.64, 0.026, getMaterialUvScale('elastomer_rubber')),
      makeMat({ color: 0x1a1e24, roughness: 0.88, metalness: 0.04, pbr: 'elastomer_rubber', bumpScale: 0.014 }),
    );
    oRing.rotation.x = Math.PI / 2;
    oRing.position.y = depth * 0.5 + 0.04;
    groups.hubCapGroup.add(oRing);
  } else if (stabId === 'eq_stab_piezo') {
    const pMat = makeMat({ color: 0xd98f54, roughness: 0.22, metalness: 0.95, pbr: 'brass_copper', bumpScale: 0.007 });
    const padGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.18, 0.05, 0.08), getMaterialUvScale('brass_copper'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pad = new THREE.Mesh(padGeo, pMat);
      pad.position.set(Math.cos(a) * 0.65, depth * 0.5 + 0.04, Math.sin(a) * 0.65);
      pad.rotation.y = -a + Math.PI / 2;
      groups.hubCapGroup.add(pad);
    }
  } else if (stabId === 'eq_stab_flux') {
    const flux = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.022, 12, radialSegs),
      new THREE.MeshBasicMaterial({ color: 0x62a8d1, transparent: true, opacity: 0.78 }),
    );
    flux.rotation.x = Math.PI / 2;
    flux.position.y = -0.22;
    groups.evolutionGroup.add(flux);
  }

  const accId = stats.equippedAccessoryId;
  if (accId === 'eq_acc_tach') {
    const pod = new THREE.Mesh(
      applyMetricBoxUvs(new THREE.BoxGeometry(0.16, 0.08, 0.14), getMaterialUvScale('anodized_metal')),
      makeMat({ color: 0x2f3742, roughness: 0.32, metalness: 0.82, pbr: 'anodized_metal', bumpScale: 0.008 }),
    );
    pod.position.set(0.84, depth * 0.5 + bevelT + 0.02, 0);
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff4c4c }),
    );
    led.position.set(0.84, depth * 0.5 + bevelT + 0.068, 0);
    groups.rotorGroup.add(pod, led);
  } else if (accId === 'eq_acc_tritium') {
    const vialMat = new THREE.MeshBasicMaterial({ color: 0xffc45e });
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const vial = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.16, 6, 12), vialMat);
      vial.rotation.z = Math.PI / 2;
      vial.rotation.y = -ang;
      vial.position.set(Math.cos(ang) * 0.85, depth * 0.5 + bevelT + 0.016, Math.sin(ang) * 0.85);
      groups.rotorGroup.add(vial);
    }
  } else if (accId === 'eq_acc_resonator') {
    const goldMat = makeMat({ color: 0xf2b55c, roughness: 0.12, metalness: 1.0, pbr: 'brass_copper', bumpScale: 0.006, emissive: 0x734b12, emissiveIntensity: 0.55 });
    const clampGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.14, 0.06, 0.09), getMaterialUvScale('brass_copper'));
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const clamp = new THREE.Mesh(clampGeo, goldMat);
      clamp.position.set(Math.cos(ang) * 0.61, 0.215, Math.sin(ang) * 0.61);
      clamp.rotation.y = -ang + Math.PI / 2;
      const node = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0x72d8ff }),
      );
      node.position.set(Math.cos(ang) * 0.61, 0.258, Math.sin(ang) * 0.61);
      groups.evolutionGroup.add(clamp, node);
    }
  }

  // ── 7. EVOLUTION VISUAL TRANSFORMATIONS ────────────────────────────────────
  let haloMesh: THREE.Mesh | null = null;
  let coreGlowRing: THREE.Mesh | null = null;
  const glowColor = stats.visualGlowHex || stats.accentHex || 0xd99b43;

  if (stats.visualTraits.has('fins')) {
    const finGeo = applyMetricBoxUvs(new THREE.BoxGeometry(0.56, 0.08, 0.12), accentUvScale);
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2 + Math.PI / arms;
      const fin = new THREE.Mesh(finGeo, accentMaterial);
      fin.position.set(Math.cos(ang) * 1.18, 0.04, Math.sin(ang) * 1.18);
      fin.rotation.y = -ang + 0.45;
      groups.rotorGroup.add(fin);
    }
  }

  if (stats.visualTraits.has('dualRing')) {
    const bridgeR = tipDist + 0.28;
    const bridgeRing = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(bridgeR, 0.055, tubeSegs, radialSegs), bridgeR, 0.055, accentUvScale),
      accentMaterial,
    );
    bridgeRing.rotation.x = Math.PI / 2;
    groups.rotorGroup.add(bridgeRing);
  }

  if (stats.visualTraits.has('halo')) {
    haloMesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.38, 0.025, 12, radialSegs),
      new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.72 }),
    );
    haloMesh.rotation.x = Math.PI / 2;
    haloMesh.position.y = 0.04;
    groups.evolutionGroup.add(haloMesh);
  }

  if (stats.visualTraits.has('coreGlow') || stats.bearingClass === 'experimental') {
    coreGlowRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.59, 0.022, 10, radialSegs),
      new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.85 }),
    );
    coreGlowRing.rotation.x = Math.PI / 2;
    coreGlowRing.position.y = 0.19;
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
    owId === 'eq_ow_gyro_rim' ? tipDist + bossR + 0.18 : 0,
    bodyId === 'eq_body_hex' ? tipDist + bossR + 0.14 : 0,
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
