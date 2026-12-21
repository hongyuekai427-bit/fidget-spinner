import * as THREE from 'three';
import { PbrTextureLibrary, ProceduralMaterialKind } from './pbrTextures';
import { EffectiveStats, ResolvedGraphicsConfig } from './types';

const _dummy = new THREE.Object3D();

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
  if (bodyId === 'eq_body_bar') return 1.62;
  if (bodyId === 'eq_body_quad') return 1.38;
  if (bodyId === 'eq_body_hex') return 1.34;
  if (arms === 2) return 1.54;
  if (arms === 4) return 1.38;
  if (arms === 6) return 1.34;
  return 1.44;
}

function getWeightHoleRadius(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 0.25;
  if (bodyId === 'eq_body_hex' || arms === 6) return 0.20;
  return 0.28;
}

function createBodySilhouette(bodyId: string, arms: 2 | 3 | 4 | 6, samples: number): THREE.Shape {
  const shape = new THREE.Shape();

  for (let i = 0; i < samples; i++) {
    const t = (i / samples) * Math.PI * 2;
    let r: number;

    if (bodyId === 'eq_body_bar') {
      // Pinched wasp-waist aerodynamic two-arm blade
      const c2 = Math.pow(0.5 + 0.5 * Math.cos(2 * t), 2.8);
      const flare = Math.pow(0.5 + 0.5 * Math.cos(2 * t), 10) * 0.22;
      r = 0.72 + 1.52 * c2 + flare;
    } else if (bodyId === 'eq_body_tri_cnc') {
      // Sculpted concave-flank tri-arc precision billet
      const lobe = Math.pow(0.5 + 0.5 * Math.cos(3 * t), 2.2);
      const waistPinch = Math.pow(0.5 - 0.5 * Math.cos(3 * t), 3.0) * 0.14;
      r = 0.90 + 1.36 * lobe - waistPinch;
    } else if (bodyId === 'eq_body_quad') {
      // Compact muscular hammer-head quad cross
      const lobe = Math.pow(0.5 + 0.5 * Math.cos(4 * t), 1.9);
      const shoulder = Math.pow(0.5 + 0.5 * Math.cos(4 * t), 6.0) * 0.16;
      r = 0.92 + 1.12 * lobe + shoulder;
    } else if (bodyId === 'eq_body_hex') {
      // Swept six-lobe turbine harmonic rotor
      const skewT = t - 0.16 * Math.sin(6 * t);
      const lobe = Math.pow(0.5 + 0.5 * Math.cos(6 * skewT), 1.75);
      r = 1.06 + 1.04 * lobe;
    } else {
      // Default starter stamped shell (blunt rounded lobes)
      const hubR = arms === 2 ? 0.82 : arms === 3 ? 0.92 : arms === 4 ? 0.94 : 1.05;
      const armReach = arms === 2 ? 1.5 : arms === 3 ? 1.32 : arms === 4 ? 1.24 : 1.1;
      const lobeSharp = arms === 2 ? 4 : arms === 3 ? 3 : arms === 4 ? 2.6 : 2.2;
      const lobe = Math.pow(0.5 + 0.5 * Math.cos(arms * t), lobeSharp);
      r = hubR + armReach * lobe;
    }

    const x = Math.cos(t) * r;
    const y = Math.sin(t) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  // Central bearing bore hole
  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.56, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  // Arm weight pockets
  const tipDist = getArmTipDistance(arms, bodyId);
  const holeR = getWeightHoleRadius(arms, bodyId);
  for (let a = 0; a < arms; a++) {
    const ang = (a / arms) * Math.PI * 2;
    const wh = new THREE.Path();
    wh.absarc(Math.cos(ang) * tipDist, Math.sin(ang) * tipDist, holeR, 0, Math.PI * 2, true);
    shape.holes.push(wh);
  }

  return shape;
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

    if (useStandard) {
      // Scale roughness appropriately when using roughnessMap on standard tier
      if (texSet) baseProps.roughness = Math.min(1.0, Math.max(0.35, opts.roughness * 1.45));
      return new THREE.MeshStandardMaterial(baseProps);
    }

    if (texSet) {
      // Multiply roughnessMap so metallic maps stay gleaming & rusty maps stay chalky matte
      baseProps.roughness = opts.pbr === 'rusty' ? 1.0 : Math.min(1.0, Math.max(0.35, opts.roughness * 1.55));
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

  // When using starter rusty hardware bearing + raw coating + plastic starter, hint subtle oxidation around hardware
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
  const bodyShape = createBodySilhouette(bodyId, arms, outlineSamples);

  const depth = bodyId === 'eq_body_bar' ? 0.22 : bodyId === 'eq_body_hex' ? 0.28 : 0.25;
  const bevelT = bodyId === 'eq_body_tri_cheap' ? 0.062 : bodyId === 'eq_body_tri_cnc' ? 0.072 : 0.068;
  const bevelS = bodyId === 'eq_body_tri_cheap' ? 0.056 : bodyId === 'eq_body_tri_cnc' ? 0.066 : 0.062;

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

  // Body-tier signature sculpted geometry
  if (bodyId === 'eq_body_tri_cheap') {
    // Subtle injection-mold parting seam line along the outer profile waist
    const seamPts = bodyShape.getPoints(160);
    const seamShape = new THREE.Shape(seamPts);
    const seamGeo = new THREE.BufferGeometry().setFromPoints(
      seamShape.getPoints(160).map((p) => new THREE.Vector3(p.x * 1.028, 0, -p.y * 1.028)),
    );
    const seamLine = new THREE.LineLoop(
      seamGeo,
      new THREE.LineBasicMaterial({ color: 0x22262c, transparent: true, opacity: 0.65 }),
    );
    groups.rotorGroup.add(seamLine);
  } else if (bodyId === 'eq_body_bar') {
    // Longitudinal milled chamfer rails stopping flush at the weight pocket collars
    for (let i = 0; i < 2; i++) {
      const ang = i * Math.PI;
      const rail = new THREE.Mesh(
        applyMetricBoxUvs(new THREE.BoxGeometry(0.64, 0.04, 0.14), accentUvScale),
        accentMaterial,
      );
      rail.position.set(Math.cos(ang) * 0.96, depth * 0.5 + bevelT - 0.008, Math.sin(ang) * 0.96);
      rail.rotation.y = -ang;
      groups.rotorGroup.add(rail);
    }
  } else if (bodyId === 'eq_body_tri_cnc') {
    // Stepped top pocket bezel ribs stopping cleanly before each arm collar
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const rib = new THREE.Mesh(
        applyMetricBoxUvs(new THREE.BoxGeometry(0.44, 0.042, 0.11), accentUvScale),
        accentMaterial,
      );
      rib.position.set(Math.cos(ang) * 0.87, depth * 0.5 + bevelT - 0.01, Math.sin(ang) * 0.87);
      rib.rotation.y = -ang;
      groups.rotorGroup.add(rib);
    }
  } else if (bodyId === 'eq_body_quad') {
    // Structural X-cross machined reinforcement ribs terminating flush at the brass collars
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      const rib = new THREE.Mesh(
        applyMetricBoxUvs(new THREE.BoxGeometry(0.38, 0.052, 0.15), accentUvScale),
        accentMaterial,
      );
      rib.position.set(Math.cos(ang) * 0.84, depth * 0.5 + bevelT - 0.012, Math.sin(ang) * 0.84);
      rib.rotation.y = -ang;
      groups.rotorGroup.add(rib);
    }
  } else if (bodyId === 'eq_body_hex') {
    // Swept turbine vanes & sleek outer harmonic shroud ring
    const shroud = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(2.14, 0.068, tubeSegs, radialSegs), 2.14, 0.068, accentUvScale),
      accentMaterial,
    );
    shroud.rotation.x = Math.PI / 2;
    shroud.position.y = 0;
    groups.rotorGroup.add(shroud);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.14;
      const vane = new THREE.Mesh(
        applyMetricBoxUvs(new THREE.BoxGeometry(0.64, 0.06, 0.09), accentUvScale),
        accentMaterial,
      );
      vane.position.set(Math.cos(ang) * 1.72, depth * 0.5 + 0.02, Math.sin(ang) * 1.72);
      vane.rotation.y = -ang + 0.42;
      groups.rotorGroup.add(vane);
    }
  }

  // ── 2. UNIQUE ARM WEIGHT INSERTS (5 TIERS) ─────────────────────────────────
  const awId = stats.equippedArmWeightId;
  const collarUvScale = isRustedBearing && awId === 'eq_aw_none'
    ? getMaterialUvScale('rusty')
    : awId === 'eq_aw_brass'
      ? getMaterialUvScale('knurled')
      : awId === 'eq_aw_orbital'
        ? getMaterialUvScale('carbon_weave')
        : accentUvScale;
  const collarMat = isRustedBearing && awId === 'eq_aw_none'
    ? makeMat({ color: 0xffffff, roughness: 0.9, metalness: 0.25, pbr: 'rusty', useAlbedoMap: true, bumpScale: 0.022 })
    : awId === 'eq_aw_brass'
      ? makeMat({ color: 0xd9a852, roughness: 0.22, metalness: 0.95, pbr: 'knurled', bumpScale: 0.022 })
      : awId === 'eq_aw_tungsten'
        ? makeMat({ color: 0x525861, roughness: 0.28, metalness: 0.94, pbr: 'brushed_metal', bumpScale: 0.01 })
        : awId === 'eq_aw_orbital'
          ? makeMat({ color: 0x62a8d1, roughness: 0.2, metalness: 0.92, pbr: 'carbon_weave', useAlbedoMap: true, bumpScale: 0.018 })
          : accentMaterial;

  const weightR = awId === 'eq_aw_none' ? holeR + 0.046 : holeR + 0.062;
  const collarTubeR = awId === 'eq_aw_none' ? 0.038 : 0.046;
  for (let i = 0; i < arms; i++) {
    const ang = (i / arms) * Math.PI * 2;
    const wx = Math.cos(ang) * tipDist;
    const wz = Math.sin(ang) * tipDist;

    // Machined bezel ring around each arm pocket
    const collar = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(weightR, collarTubeR, tubeSegs, radialSegs), weightR, collarTubeR, collarUvScale),
      collarMat,
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.set(wx, depth * 0.5 + bevelT - 0.008, wz);
    groups.rotorGroup.add(collar);

    if (awId === 'eq_aw_steel') {
      const slugH = depth + bevelT * 1.4;
      const slug = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(holeR - 0.006, holeR - 0.006, slugH, radialSegs), holeR - 0.006, slugH, getMaterialUvScale('radial_lathe'), true),
        makeMat({ color: 0xaab4bf, roughness: 0.2, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.01 }),
      );
      slug.position.set(wx, 0, wz);
      slug.castShadow = true;
      groups.rotorGroup.add(slug);
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(holeR * 0.34, holeR * 0.34, depth + bevelT * 1.65, 6),
        makeMat({ color: 0x5c646e, roughness: 0.34, metalness: 0.9 }),
      );
      bolt.position.set(wx, 0, wz);
      groups.rotorGroup.add(bolt);
    } else if (awId === 'eq_aw_brass') {
      const baseH = depth + bevelT * 1.2;
      const base = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(holeR, holeR, baseH, radialSegs), holeR, baseH, getMaterialUvScale('knurled'), false),
        makeMat({ color: 0xd9a852, roughness: 0.24, metalness: 0.96, pbr: 'knurled', bumpScale: 0.025 }),
      );
      base.position.set(wx, 0, wz);
      const stepH = depth + bevelT * 2.15;
      const step = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(holeR * 0.72, holeR * 0.78, stepH, radialSegs), holeR * 0.75, stepH, getMaterialUvScale('radial_lathe'), true),
        makeMat({ color: 0xe6c37b, roughness: 0.16, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.008 }),
      );
      step.position.set(wx, 0, wz);
      groups.rotorGroup.add(base, step);
    } else if (awId === 'eq_aw_tungsten') {
      const coreH = depth + bevelT * 1.85;
      const core = new THREE.Mesh(
        applyMetricCylinderUvs(new THREE.CylinderGeometry(holeR * 0.92, holeR * 0.92, coreH, radialSegs), holeR * 0.92, coreH, accentUvScale, false),
        makeMat({ color: 0x454b54, roughness: 0.28, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.01 }),
      );
      core.position.set(wx, 0, wz);
      groups.rotorGroup.add(core);
      for (let f = 0; f < 8; f++) {
        const fa = (f / 8) * Math.PI * 2;
        const flute = new THREE.Mesh(
          new THREE.BoxGeometry(0.055, depth + bevelT * 2.0, 0.045),
          makeMat({ color: 0x67707c, roughness: 0.22, metalness: 0.96 }),
        );
        flute.position.set(wx + Math.cos(fa) * (holeR * 0.88), 0, wz + Math.sin(fa) * (holeR * 0.88));
        flute.rotation.y = -fa;
        groups.rotorGroup.add(flute);
      }
      const snap = new THREE.Mesh(
        new THREE.TorusGeometry(holeR * 0.65, 0.025, 12, radialSegs),
        makeMat({ color: 0xc8d2de, roughness: 0.18, metalness: 0.96 }),
      );
      snap.rotation.x = Math.PI / 2;
      snap.position.set(wx, depth * 0.5 + bevelT + 0.032, wz);
      groups.rotorGroup.add(snap);
    } else if (awId === 'eq_aw_orbital') {
      // Dual-plane carbon-wrapped toroid ballast cradling a floating polished core sphere
      const hTorR = holeR * 0.86;
      const hTor = new THREE.Mesh(
        applyMetricTorusUvs(new THREE.TorusGeometry(hTorR, 0.072, tubeSegs, radialSegs), hTorR, 0.072, getMaterialUvScale('carbon_weave')),
        makeMat({ color: 0xffffff, roughness: 0.28, metalness: 0.5, pbr: 'carbon_weave', useAlbedoMap: true, bumpScale: 0.016 }),
      );
      hTor.rotation.x = Math.PI / 2;
      hTor.position.set(wx, 0, wz);
      const vTor = new THREE.Mesh(
        new THREE.TorusGeometry(holeR * 0.62, 0.032, tubeSegs, radialSegs),
        makeMat({ color: 0x62a8d1, roughness: 0.12, metalness: 0.95, emissive: 0x164a66, emissiveIntensity: 0.45 }),
      );
      vTor.rotation.y = ang;
      vTor.position.set(wx, 0.05, wz);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(holeR * 0.38, 28, 20),
        makeMat({ color: 0xd9e8f5, roughness: 0.06, metalness: 0.98, clearcoat: 1.0 }),
      );
      orb.position.set(wx, 0.04, wz);
      groups.rotorGroup.add(hTor, vTor, orb);
    }
  }

  // ── 3. UNIQUE OUTER WEIGHTS (4 TIERS) ──────────────────────────────────────
  const owId = stats.equippedOuterWeightId;
  if (owId === 'eq_ow_copper_bands') {
    const cuMat = makeMat({ color: 0xc8744a, roughness: 0.24, metalness: 0.97, pbr: 'brass_copper', bumpScale: 0.008 });
    const bandR = holeR + 0.16;
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const wx = Math.cos(ang) * tipDist;
      const wz = Math.sin(ang) * tipDist;
      for (const yOff of [-0.08, 0.08]) {
        const band = new THREE.Mesh(
          applyMetricTorusUvs(new THREE.TorusGeometry(bandR, 0.038, tubeSegs, radialSegs), bandR, 0.038, accentUvScale),
          cuMat,
        );
        band.rotation.x = Math.PI / 2;
        band.position.set(wx, yOff, wz);
        groups.rotorGroup.add(band);
      }
    }
  } else if (owId === 'eq_ow_tung_collars') {
    const tMat = makeMat({ color: 0x4b5159, roughness: 0.26, metalness: 0.95, pbr: 'brushed_metal', bumpScale: 0.01 });
    const sleeveR = holeR + 0.22;
    const sleeveArc = Math.PI * 1.15;
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2;
      const sleeve = new THREE.Mesh(
        applyMetricTorusUvs(new THREE.TorusGeometry(sleeveR, 0.062, tubeSegs, radialSegs, sleeveArc), sleeveR, 0.062, accentUvScale, sleeveArc),
        tMat,
      );
      sleeve.rotation.x = Math.PI / 2;
      sleeve.rotation.z = -ang - Math.PI * 0.575;
      sleeve.position.set(Math.cos(ang) * tipDist, 0, Math.sin(ang) * tipDist);
      groups.rotorGroup.add(sleeve);
    }
  } else if (owId === 'eq_ow_gyro_rim') {
    const rimMat = makeMat({ color: 0xf2b55c, roughness: 0.14, metalness: 0.98, pbr: 'radial_lathe', clearcoat: 0.8 });
    const rimR = tipDist + 0.42;
    const rim = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(rimR, 0.095, tubeSegs, radialSegs), rimR, 0.095, accentUvScale),
      rimMat,
    );
    rim.rotation.x = Math.PI / 2;
    groups.rotorGroup.add(rim);
    const innerRim = new THREE.Mesh(
      new THREE.TorusGeometry(tipDist + 0.30, 0.025, 12, radialSegs),
      new THREE.MeshBasicMaterial({ color: 0xf2b55c, transparent: true, opacity: 0.72 }),
    );
    innerRim.rotation.x = Math.PI / 2;
    innerRim.position.y = 0.08;
    groups.rotorGroup.add(innerRim);
  }

  // ── 4. UNIQUE BEARING CORE (6 TIERS — RUSTY PBR THROUGH SINGULARITY!) ──────
  const raceMat = isRustedBearing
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
            ? makeMat({ color: 0x4b93b8, roughness: 0.16, metalness: 0.94, emissive: 0x164a66, emissiveIntensity: 0.55, side: THREE.DoubleSide })
            : makeMat({ color: 0xf2b55c, roughness: 0.1, metalness: 1.0, clearcoat: 0.9, emissive: 0x5c3c0e, emissiveIntensity: 0.45, side: THREE.DoubleSide });

  const ballMat = isRustedBearing
    ? makeMat({ color: 0xffffff, roughness: 0.9, metalness: 0.6, pbr: 'rusty', useAlbedoMap: true, bumpScale: 0.025 })
    : isChromeBearing
      ? makeMat({ color: 0xeaf0f7, roughness: 0.05, metalness: 1.0, clearcoat: 0.8 })
      : isHybridBearing
        ? makeMat({ color: 0x181b20, roughness: 0.06, metalness: 0.25, clearcoat: 1.0 })
        : isFullCeramicBearing
          ? makeMat({ color: 0xf5f6f8, roughness: 0.05, metalness: 0.08, clearcoat: 1.0 })
          : isMaglevBearing
            ? makeMat({ color: 0x89d3f2, roughness: 0.08, metalness: 0.88, emissive: 0x2279a3, emissiveIntensity: 0.65 })
            : makeMat({ color: 0xffe09c, roughness: 0.04, metalness: 1.0, emissive: 0xd99b43, emissiveIntensity: 0.85 });

  const raceUvScale = isRustedBearing ? getMaterialUvScale('rusty') : getMaterialUvScale('radial_lathe');

  const outerRace = new THREE.Mesh(
    applyMetricCylinderUvs(new THREE.CylinderGeometry(0.61, 0.61, 0.36, radialSegs, 1, true), 0.61, 0.36, raceUvScale),
    raceMat,
  );
  groups.rotorGroup.add(outerRace);

  const outerBevelTop = new THREE.Mesh(
    applyMetricTorusUvs(new THREE.TorusGeometry(0.56, 0.052, tubeSegs, radialSegs), 0.56, 0.052, raceUvScale),
    raceMat,
  );
  outerBevelTop.rotation.x = Math.PI / 2;
  outerBevelTop.position.y = 0.172;
  groups.rotorGroup.add(outerBevelTop);

  const outerBevelBot = new THREE.Mesh(
    applyMetricTorusUvs(new THREE.TorusGeometry(0.56, 0.052, tubeSegs, radialSegs), 0.56, 0.052, raceUvScale),
    raceMat,
  );
  outerBevelBot.rotation.x = Math.PI / 2;
  outerBevelBot.position.y = -0.172;
  groups.rotorGroup.add(outerBevelBot);

  const innerRace = new THREE.Mesh(
    applyMetricCylinderUvs(new THREE.CylinderGeometry(0.32, 0.32, 0.39, radialSegs), 0.32, 0.39, raceUvScale, !isRustedBearing),
    raceMat,
  );
  groups.hubCapGroup.add(innerRace);

  // Rolling balls in epicyclic cageGroup (2:1 balanced UV & rotated polar axis off top face)
  const ballCount = isChronosBearing ? Math.max(10, cfg.ballCount) : cfg.ballCount;
  const ballGeo = applyMetricSphereUvs(
    new THREE.SphereGeometry(0.088, Math.max(20, Math.floor(segs * 0.75)), Math.max(16, Math.floor(segs * 0.55))),
    0.088,
    isRustedBearing ? getMaterialUvScale('rusty') * 2.2 : 1.0,
  );
  const bearingBallsMesh = new THREE.InstancedMesh(ballGeo, ballMat, ballCount);
  const orbitR = 0.445;
  for (let i = 0; i < ballCount; i++) {
    const a = (i / ballCount) * Math.PI * 2;
    _dummy.position.set(Math.cos(a) * orbitR, 0.145, Math.sin(a) * orbitR);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    bearingBallsMesh.setMatrixAt(i, _dummy.matrix);
  }
  bearingBallsMesh.computeBoundingSphere();
  groups.cageGroup.add(bearingBallsMesh);

  // Unique cage retainer ring per bearing tier
  const retainerMat = isRustedBearing
    ? makeMat({ color: 0xffffff, roughness: 0.92, metalness: 0.4, pbr: 'rusty', useAlbedoMap: true, bumpScale: 0.028 })
    : isChromeBearing
      ? makeMat({ color: 0xc99c52, roughness: 0.25, metalness: 0.94 })
      : isHybridBearing
        ? makeMat({ color: 0x3b424c, roughness: 0.32, metalness: 0.9 })
        : isFullCeramicBearing
          ? makeMat({ color: 0xe6d6bf, roughness: 0.38, metalness: 0.1 })
          : isMaglevBearing
            ? makeMat({ color: 0x62a8d1, roughness: 0.15, metalness: 0.95, emissive: 0x1a5f80, emissiveIntensity: 0.5 })
            : makeMat({ color: 0xf2b55c, roughness: 0.1, metalness: 1.0, emissive: 0x805110, emissiveIntensity: 0.65 });

  const retTube = isRustedBearing ? 0.024 : 0.018;
  const retainerRing = new THREE.Mesh(
    applyMetricTorusUvs(new THREE.TorusGeometry(orbitR, retTube, Math.max(12, Math.floor(tubeSegs * 0.75)), radialSegs), orbitR, retTube, raceUvScale),
    retainerMat,
  );
  retainerRing.rotation.x = Math.PI / 2;
  retainerRing.position.y = 0.145;
  groups.cageGroup.add(retainerRing);

  // Halbach maglev stator coil poles around outer race
  if (isMaglevBearing) {
    const poleMat = makeMat({ color: 0xd99b43, roughness: 0.2, metalness: 0.95 });
    for (let p = 0; p < 12; p++) {
      const pa = (p / 12) * Math.PI * 2;
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.06), p % 2 === 0 ? poleMat : raceMat);
      pole.position.set(Math.cos(pa) * 0.64, 0.175, Math.sin(pa) * 0.64);
      pole.rotation.y = -pa;
      groups.rotorGroup.add(pole);
    }
  }

  // Lubricant film hint inside raceway
  const lubeId = stats.equippedLubricantId;
  if (lubeId === 'eq_lube_grease') {
    const greaseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.54, radialSegs),
      makeMat({ color: 0xffffff, roughness: 0.55, metalness: 0.05, pbr: 'grease', useAlbedoMap: true, bumpScale: 0.02, transparent: true, opacity: 0.88, side: THREE.DoubleSide }),
    );
    greaseRing.rotation.x = -Math.PI / 2;
    greaseRing.position.y = 0.085;
    groups.cageGroup.add(greaseRing);
  } else if (lubeId === 'eq_lube_ptfe') {
    const ptfe = new THREE.Mesh(
      new THREE.RingGeometry(0.37, 0.52, radialSegs),
      new THREE.MeshBasicMaterial({ color: 0xdde5ee, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
    );
    ptfe.rotation.x = -Math.PI / 2;
    ptfe.position.y = 0.095;
    groups.cageGroup.add(ptfe);
  } else if (lubeId === 'eq_lube_graphene') {
    const graph = new THREE.Mesh(
      new THREE.RingGeometry(0.37, 0.52, radialSegs),
      new THREE.MeshBasicMaterial({ color: 0x262c36, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    );
    graph.rotation.x = -Math.PI / 2;
    graph.position.y = 0.095;
    groups.cageGroup.add(graph);
  } else if (lubeId === 'eq_lube_superfluid') {
    const cryo = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.53, radialSegs),
      new THREE.MeshBasicMaterial({ color: 0x72d8ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    cryo.rotation.x = -Math.PI / 2;
    cryo.position.y = 0.1;
    groups.cageGroup.add(cryo);
  }

  // ── 5. UNIQUE CENTER HUB CAP (4 TIERS) ─────────────────────────────────────
  const hubId = stats.equippedHubId;
  if (hubId === 'eq_hub_plastic') {
    const capProfile = [
      new THREE.Vector2(0.0, 0.245),
      new THREE.Vector2(0.28, 0.248),
      new THREE.Vector2(0.34, 0.268),
      new THREE.Vector2(0.355, 0.252),
      new THREE.Vector2(0.355, 0.21),
      new THREE.Vector2(0.0, 0.21),
    ];
    const capMesh = new THREE.Mesh(
      applyMetricLatheUvs(new THREE.LatheGeometry(capProfile, radialSegs), capProfile, getMaterialUvScale('plastic_molded'), false),
      makeMat({ color: 0x3b414b, roughness: 0.62, metalness: 0.06, pbr: 'plastic_molded', bumpScale: 0.01 }),
    );
    capMesh.castShadow = true;
    groups.hubCapGroup.add(capMesh);

    const rimMat = isRustedBearing
      ? makeMat({ color: 0xffffff, roughness: 0.9, metalness: 0.5, pbr: 'rusty', useAlbedoMap: true, bumpScale: 0.02 })
      : makeMat({ color: 0x5c6470, roughness: 0.45, metalness: 0.35 });
    const capTrim = new THREE.Mesh(
      applyMetricTorusUvs(new THREE.TorusGeometry(0.34, 0.016, 12, radialSegs), 0.34, 0.016, getMaterialUvScale('rusty')),
      rimMat,
    );
    capTrim.rotation.x = Math.PI / 2;
    capTrim.position.y = 0.262;
    groups.hubCapGroup.add(capTrim);
  } else if (hubId === 'eq_hub_brass') {
    const capProfile = [
      new THREE.Vector2(0.0, 0.235),
      new THREE.Vector2(0.16, 0.242),
      new THREE.Vector2(0.26, 0.278),
      new THREE.Vector2(0.34, 0.305),
      new THREE.Vector2(0.365, 0.292),
      new THREE.Vector2(0.365, 0.215),
      new THREE.Vector2(0.0, 0.215),
    ];
    const dish = new THREE.Mesh(
      applyMetricLatheUvs(new THREE.LatheGeometry(capProfile, radialSegs), capProfile, getMaterialUvScale('radial_lathe'), true),
      makeMat({ color: 0xd9a852, roughness: 0.2, metalness: 0.97, pbr: 'radial_lathe', bumpScale: 0.01 }),
    );
    dish.castShadow = true;
    groups.hubCapGroup.add(dish);
    const knurlBand = new THREE.Mesh(
      applyMetricCylinderUvs(new THREE.CylinderGeometry(0.368, 0.368, 0.075, radialSegs, 1, true), 0.368, 0.075, getMaterialUvScale('knurled'), false),
      makeMat({ color: 0xc99642, roughness: 0.28, metalness: 0.96, pbr: 'knurled', bumpScale: 0.028, side: THREE.DoubleSide }),
    );
    knurlBand.position.y = 0.258;
    groups.hubCapGroup.add(knurlBand);
  } else if (hubId === 'eq_hub_ti') {
    const tiMat = makeMat({ color: 0x9aa9b8, roughness: 0.2, metalness: 0.96, pbr: 'radial_lathe', bumpScale: 0.008 });
    const capProfile = [
      new THREE.Vector2(0.0, 0.245),
      new THREE.Vector2(0.14, 0.252),
      new THREE.Vector2(0.18, 0.282),
      new THREE.Vector2(0.26, 0.282),
      new THREE.Vector2(0.31, 0.312),
      new THREE.Vector2(0.365, 0.295),
      new THREE.Vector2(0.365, 0.215),
      new THREE.Vector2(0.0, 0.215),
    ];
    const cap = new THREE.Mesh(
      applyMetricLatheUvs(new THREE.LatheGeometry(capProfile, radialSegs), capProfile, getMaterialUvScale('radial_lathe'), true),
      tiMat,
    );
    cap.castShadow = true;
    groups.hubCapGroup.add(cap);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 6), accentMaterial);
      pin.position.set(Math.cos(a) * 0.22, 0.285, Math.sin(a) * 0.22);
      groups.hubCapGroup.add(pin);
    }
  } else {
    // Sapphire-Window Resonance Hub: clear optical crystal dome exposing spinning bearing balls!
    if (isChronosBearing) {
      // Sculpted obsidian-gold singularity core seated inside the dome
      const coreBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.31, 0.33, 0.42, radialSegs),
        makeMat({ color: 0x161b22, roughness: 0.16, metalness: 0.92, clearcoat: 0.8 }),
      );
      coreBase.position.y = 0.005;
      const coreRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.024, tubeSegs, radialSegs),
        makeMat({ color: 0xf2b55c, roughness: 0.1, metalness: 1.0, emissive: 0x734b12, emissiveIntensity: 0.6 }),
      );
      coreRing.rotation.x = Math.PI / 2;
      coreRing.position.y = 0.215;
      const aperture = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 0.03, radialSegs),
        new THREE.MeshBasicMaterial({ color: 0x72d8ff }),
      );
      aperture.position.y = 0.212;
      groups.hubCapGroup.add(coreBase, coreRing, aperture);
    }
    const domeGeo = new THREE.SphereGeometry(0.56, radialSegs, Math.max(20, Math.floor(segs * 0.65)), 0, Math.PI * 2, 0, Math.PI * 0.42);
    const domeMat = usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: 0xaadfff,
          roughness: 0.04,
          metalness: 0.05,
          transparent: true,
          opacity: 0.30,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 1.0,
          ior: 1.77,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xaadfff,
          roughness: 0.08,
          metalness: 0.1,
          transparent: true,
          opacity: 0.32,
        });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = -0.18;
    groups.hubCapGroup.add(dome);
    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.034, tubeSegs, radialSegs),
      makeMat({ color: 0x7ac7e8, roughness: 0.12, metalness: 0.96, clearcoat: 0.9 }),
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = 0.205;
    groups.hubCapGroup.add(bezel);
  }

  // ── 6. BALANCE, STABILIZER & ACCESSORY VISUAL DETAILS ──────────────────────
  const balId = stats.equippedBalanceId;
  if (balId === 'eq_bal_grub' || balId === 'eq_bal_strobe' || balId === 'eq_bal_active') {
    const screwGeo = new THREE.CylinderGeometry(0.038, 0.038, depth + bevelT * 1.45, 6);
    const screws = new THREE.InstancedMesh(screwGeo, makeMat({ color: 0x7d8691, roughness: 0.28, metalness: 0.95 }), arms * 2);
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
      new THREE.TorusGeometry(0.76, 0.016, 10, radialSegs),
      makeMat({ color: 0xd99b43, roughness: 0.16, metalness: 0.98 }),
    );
    strobe.rotation.x = Math.PI / 2;
    strobe.position.y = depth * 0.5 + bevelT;
    groups.rotorGroup.add(strobe);
  }

  let counterRing: THREE.Object3D | null = null;
  if (balId === 'eq_bal_active' || isChronosBearing) {
    const cRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.022, 12, radialSegs),
      makeMat({ color: 0xf2b55c, roughness: 0.1, metalness: 1.0, emissive: 0x6e470c, emissiveIntensity: 0.5 }),
    );
    cRing.rotation.x = Math.PI / 2;
    cRing.position.y = 0.23;
    groups.evolutionGroup.add(cRing);
    counterRing = cRing;
  }

  const stabId = stats.equippedStabilizerId;
  if (stabId === 'eq_stab_orings') {
    const oRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.64, 0.026, 12, radialSegs),
      new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.85, metalness: 0.05 }),
    );
    oRing.rotation.x = Math.PI / 2;
    oRing.position.y = depth * 0.5 + 0.04;
    groups.hubCapGroup.add(oRing);
  } else if (stabId === 'eq_stab_piezo') {
    const pMat = makeMat({ color: 0xd98f54, roughness: 0.22, metalness: 0.95 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.08), pMat);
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
      new THREE.BoxGeometry(0.16, 0.08, 0.14),
      makeMat({ color: 0x2a303a, roughness: 0.35, metalness: 0.8 }),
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
    const goldMat = makeMat({ color: 0xf2b55c, roughness: 0.1, metalness: 1.0, emissive: 0x734b12, emissiveIntensity: 0.55 });
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.09), goldMat);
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
    for (let i = 0; i < arms; i++) {
      const ang = (i / arms) * Math.PI * 2 + Math.PI / arms;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.12), accentMaterial);
      fin.position.set(Math.cos(ang) * 1.18, 0.04, Math.sin(ang) * 1.18);
      fin.rotation.y = -ang + 0.45;
      groups.rotorGroup.add(fin);
    }
  }

  if (stats.visualTraits.has('dualRing')) {
    const bridgeRing = new THREE.Mesh(
      new THREE.TorusGeometry(tipDist + 0.28, 0.055, tubeSegs, radialSegs),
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
    owId === 'eq_ow_gyro_rim' ? tipDist + 0.50 : 0,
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
