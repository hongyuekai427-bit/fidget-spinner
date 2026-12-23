import { EffectiveStats, EquipmentSlotId, EvolutionPathDef } from './types';

export type CutsceneTargetPart =
  | 'balls'
  | 'raceway'
  | 'cage'
  | 'lubricant'
  | 'seals'
  | 'centerHub'
  | 'armPocket'
  | 'outerWeight'
  | 'body'
  | 'accessory'
  | 'bearingCore';

export type Vec3Tuple = [number, number, number];

export interface CutsceneCameraRig {
  part: CutsceneTargetPart;
  targetPos: Vec3Tuple;
  focusRadius: number;
  focusHeight: number;
  startAngle: number;
  orbitSpan: number;
  durationSec: number;
  creepingCage: boolean;
}

export interface CutscenePose {
  camPos: Vec3Tuple;
  target: Vec3Tuple;
  highlightIntensity: number; // 0..1 gentle specular sweep during close-up hold
}

export function resolveCutscenePartFromBearingFamily(familyId: string): CutsceneTargetPart {
  switch (familyId) {
    case 'ball_mat':
    case 'ball_mfg':
    case 'diameter':
    case 'roundness':
    case 'surface':
      return 'balls';
    case 'raceway':
    case 'tolerances':
    case 'geometry':
    case 'clearance':
      return 'raceway';
    case 'cage':
      return 'cage';
    case 'lubrication':
      return 'lubricant';
    case 'seals':
      return 'seals';
    default:
      return 'bearingCore';
  }
}

export function resolveCutscenePartFromBodyFamily(familyId: string): CutsceneTargetPart {
  switch (familyId) {
    case 'center_hub':
      return 'centerHub';
    case 'housing':
      return 'armPocket';
    case 'outer_wt':
    case 'weight_dist':
      return 'outerWeight';
    default:
      return 'body';
  }
}

export function resolveCutscenePartFromEquipmentSlot(slot: EquipmentSlotId): CutsceneTargetPart {
  switch (slot) {
    case 'bearing':
      return 'bearingCore';
    case 'body':
    case 'coating':
      return 'body';
    case 'armWeights':
      return 'armPocket';
    case 'centerHub':
      return 'centerHub';
    case 'outerWeights':
      return 'outerWeight';
    case 'lubricant':
      return 'lubricant';
    case 'balanceSystem':
    case 'stabilizer':
    case 'accessory':
      return 'accessory';
  }
}

export function resolveCutscenePartFromEvolutionCategory(
  category: EvolutionPathDef['category'],
): CutsceneTargetPart {
  switch (category) {
    case 'bearing':
      return 'bearingCore';
    case 'weight':
      return 'outerWeight';
    case 'lubrication':
      return 'lubricant';
    case 'body':
    case 'material':
      return 'body';
    default:
      return 'bearingCore';
  }
}

export function computeArmTipDistForCutscene(arms: 2 | 3 | 4 | 6, bodyId: string): number {
  if (bodyId === 'eq_body_bar') return 1.52;
  if (bodyId === 'eq_body_tri_cnc') return 1.42;
  if (bodyId === 'eq_body_quad') return 1.34;
  if (bodyId === 'eq_body_hex') return 1.30;
  if (arms === 2) return 1.52;
  if (arms === 4) return 1.34;
  if (arms === 6) return 1.30;
  return 1.36;
}

/**
 * Computes exact world-space target coordinates & macro framing for the installed sub-component.
 * Spinner root sits at (0, 0.42, 0).
 */
export function computeCutsceneCameraRig(
  part: CutsceneTargetPart,
  stats: Pick<EffectiveStats, 'arms' | 'equippedBodyId'>,
  rotorAngle = 0,
): CutsceneCameraRig {
  const baseY = 0.42;
  const tipDist = computeArmTipDistForCutscene(stats.arms, stats.equippedBodyId);
  // Arm #0 sits along local +X; rotating by +rotorAngle around Y yields (cos(-a)*r, z=sin(-a)*r)
  const armX = Math.cos(-rotorAngle) * tipDist;
  const armZ = Math.sin(-rotorAngle) * tipDist;

  switch (part) {
    case 'balls':
      return {
        part,
        targetPos: [0.386, baseY + 0.015, 0.0],
        focusRadius: 1.48,
        focusHeight: 1.12,
        startAngle: 0.35,
        orbitSpan: 0.72,
        durationSec: 3.1,
        creepingCage: true,
      };
    case 'raceway':
      return {
        part,
        targetPos: [0.0, baseY + 0.08, 0.0],
        focusRadius: 1.78,
        focusHeight: 1.24,
        startAngle: 0.85,
        orbitSpan: 0.85,
        durationSec: 3.1,
        creepingCage: false,
      };
    case 'cage':
      return {
        part,
        targetPos: [0.0, baseY + 0.04, 0.0],
        focusRadius: 1.65,
        focusHeight: 1.32,
        startAngle: 0.25,
        orbitSpan: 0.78,
        durationSec: 3.1,
        creepingCage: true,
      };
    case 'lubricant':
      return {
        part,
        targetPos: [0.16, baseY - 0.04, 0.16],
        focusRadius: 1.55,
        focusHeight: 1.16,
        startAngle: 0.65,
        orbitSpan: 0.9,
        durationSec: 3.0,
        creepingCage: true,
      };
    case 'seals':
      return {
        part,
        targetPos: [0.0, baseY + 0.135, 0.0],
        focusRadius: 1.72,
        focusHeight: 1.20,
        startAngle: 1.1,
        orbitSpan: 0.82,
        durationSec: 3.0,
        creepingCage: false,
      };
    case 'centerHub':
      return {
        part,
        targetPos: [0.0, baseY + 0.19, 0.0],
        focusRadius: 1.58,
        focusHeight: 1.20,
        startAngle: 0.4,
        orbitSpan: 0.9,
        durationSec: 3.0,
        creepingCage: false,
      };
    case 'armPocket':
      return {
        part,
        targetPos: [armX, baseY + 0.11, armZ],
        focusRadius: 1.72,
        focusHeight: 1.18,
        startAngle: -rotorAngle + 0.45,
        orbitSpan: 0.72,
        durationSec: 3.1,
        creepingCage: false,
      };
    case 'outerWeight':
      return {
        part,
        targetPos: [armX * 1.05, baseY + 0.08, armZ * 1.05],
        focusRadius: 1.98,
        focusHeight: 1.15,
        startAngle: -rotorAngle + 0.3,
        orbitSpan: 0.88,
        durationSec: 3.1,
        creepingCage: false,
      };
    case 'accessory':
      return {
        part,
        targetPos: [armX * 0.56, baseY + 0.16, armZ * 0.56],
        focusRadius: 1.88,
        focusHeight: 1.28,
        startAngle: -rotorAngle + 0.55,
        orbitSpan: 0.78,
        durationSec: 3.0,
        creepingCage: false,
      };
    case 'bearingCore':
      return {
        part,
        targetPos: [0.0, baseY + 0.15, 0.0],
        focusRadius: 2.05,
        focusHeight: 1.48,
        startAngle: 0.5,
        orbitSpan: 1.0,
        durationSec: 3.2,
        creepingCage: true,
      };
    case 'body':
    default:
      return {
        part: 'body',
        targetPos: [0.0, baseY + 0.08, 0.0],
        focusRadius: 3.85,
        focusHeight: 1.95,
        startAngle: 0.4,
        orbitSpan: 1.35,
        durationSec: 3.3,
        creepingCage: false,
      };
  }
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Samples smooth 3-phase install cutscene choreography for normalized progress [0..1]:
 *   - 0.00..0.30: Cinematic zoom-in from pre-cutscene camera to the installed part
 *   - 0.30..0.78: Slow macro showcase orbit across the part with subtle highlight sweep
 *   - 0.78..1.00: Smooth ease-out pull-back to the pre-cutscene studio camera
 */
export function sampleCutscenePose(
  rig: CutsceneCameraRig,
  startCamPos: Vec3Tuple,
  startTarget: Vec3Tuple,
  progress01: number,
): CutscenePose {
  const p = Math.max(0, Math.min(1, progress01));
  const holdStart = 0.30;
  const holdEnd = 0.78;

  const focusPoint = (orbitT: number): Vec3Tuple => {
    const ang = rig.startAngle + rig.orbitSpan * orbitT;
    return [
      rig.targetPos[0] + Math.sin(ang) * rig.focusRadius,
      rig.targetPos[1] + rig.focusHeight,
      rig.targetPos[2] + Math.cos(ang) * rig.focusRadius,
    ];
  };

  if (p < holdStart) {
    const t = easeInOutCubic(p / holdStart);
    return {
      camPos: lerpVec3(startCamPos, focusPoint(0), t),
      target: lerpVec3(startTarget, rig.targetPos, t),
      highlightIntensity: t * 0.45,
    };
  }

  if (p <= holdEnd) {
    const orbitT = (p - holdStart) / (holdEnd - holdStart);
    const smoothOrbit = easeInOutCubic(orbitT) * 0.35 + orbitT * 0.65;
    const bell = Math.sin(orbitT * Math.PI);
    return {
      camPos: focusPoint(smoothOrbit),
      target: rig.targetPos,
      highlightIntensity: 0.45 + bell * 0.55,
    };
  }

  const t = easeOutCubic((p - holdEnd) / (1 - holdEnd));
  return {
    camPos: lerpVec3(focusPoint(1), startCamPos, t),
    target: lerpVec3(rig.targetPos, startTarget, t),
    highlightIntensity: (1 - t) * 0.45,
  };
}

export interface PrestigeCutsceneInfo {
  prestigeCount: number;
  prestigeTier: number;
  tierName: string;
  rewardTokens: number;
}

export interface PrestigeCutscenePose {
  camPos: Vec3Tuple;
  target: Vec3Tuple;
  spinnerLiftY: number;
  spinnerTiltX: number;
  spinnerTiltZ: number;
  spinSpeedRadPerSec: number;
  ringIntensity: number;
  ringScale: number;
  beamOpacity: number;
  shockwaveProgress: number;
  flashOpacity: number;
  cosmicDim: number;
  particlePhase: number; // -1..0 converging inward, 0..1 blasting outward
  titleCardOpacity: number;
  shouldCommitSwap: boolean;
}

export const PRESTIGE_CUTSCENE_DURATION_SEC = 6.2;

/**
 * Samples the 4-act Godlike Prestige Ascension cutscene for normalized progress [0..1]:
 *   - 0.00..0.28: Convergence (dramatic low heroic sweep, spinner levitates & accelerates)
 *   - 0.28..0.64: Celestial Alignment (astrolabe rings lock in, energy beam & spiral particles surge)
 *   - 0.64..0.78: Singularity Ascent (climax shockwave, eye-safe gold-ivory burst, spinner rebirth swap)
 *   - 0.78..1.00: Rebirth & Crown Reveal (ascended spinner glides home, studio lights return)
 */
export function samplePrestigeCutscenePose(
  startCamPos: Vec3Tuple,
  startTarget: Vec3Tuple,
  progress01: number,
): PrestigeCutscenePose {
  const p = Math.max(0, Math.min(1, progress01));
  const climax = 0.64;

  // Lift height curve: levitates smoothly up to +1.42, hovers through climax, settles gently back to 0
  let spinnerLiftY = 0;
  if (p < 0.30) {
    spinnerLiftY = easeInOutCubic(p / 0.30) * 1.18;
  } else if (p < 0.68) {
    const t = (p - 0.30) / 0.38;
    spinnerLiftY = 1.18 + Math.sin(t * Math.PI * 0.85) * 0.24;
  } else {
    spinnerLiftY = (1 - easeInOutCubic((p - 0.68) / 0.32)) * 1.29;
  }

  // Dynamic heroic 3D gyroscopic tilt during levitation
  const tiltEnv = p < 0.75 ? Math.sin(Math.min(1, p / 0.75) * Math.PI) : 0;
  const spinnerTiltX = Math.sin(p * Math.PI * 3.0) * 0.28 * tiltEnv;
  const spinnerTiltZ = Math.cos(p * Math.PI * 2.2) * 0.22 * tiltEnv;

  // Dramatic hyper-spin ramp with tiny anticipatory breath right before climax
  let spinSpeedRadPerSec = 0;
  if (p < 0.56) {
    spinSpeedRadPerSec = 4 + easeInOutCubic(p / 0.56) * 38;
  } else if (p < climax) {
    const b = (p - 0.56) / (climax - 0.56);
    spinSpeedRadPerSec = lerp(42, 16, easeInOutCubic(b));
  } else if (p < 0.82) {
    const b = (p - climax) / (0.82 - climax);
    spinSpeedRadPerSec = lerp(52, 10, easeOutCubic(b));
  } else {
    const b = (p - 0.82) / 0.18;
    spinSpeedRadPerSec = lerp(10, 0, easeOutCubic(b));
  }

  // Wide heroic camera choreography keeping astrolabe rings, turntable sigil & spinner framed cleanly
  let camPos: Vec3Tuple;
  let target: Vec3Tuple;
  const heroTarget: Vec3Tuple = [0, 0.42 + spinnerLiftY, 0];

  if (p < 0.28) {
    const t = easeInOutCubic(p / 0.28);
    const ang = t * 1.45;
    const rad = lerp(6.35, 6.15, t);
    const h = lerp(3.45, 2.25, t);
    const orbitCam: Vec3Tuple = [Math.sin(ang) * rad, h, Math.cos(ang) * rad];
    camPos = lerpVec3(startCamPos, orbitCam, t);
    target = lerpVec3(startTarget, heroTarget, t);
  } else if (p < climax) {
    const t = (p - 0.28) / (climax - 0.28);
    const ang = 1.45 + easeInOutCubic(t) * 3.1;
    const rad = lerp(6.15, 5.45, t * 0.85);
    const h = lerp(2.25, 3.05, Math.sin(t * Math.PI * 0.72));
    const shake = t > 0.7 ? ((t - 0.7) / 0.3) * 0.045 : 0;
    const sx = Math.sin(p * 185) * shake;
    const sy = Math.cos(p * 230) * shake * 0.6;
    camPos = [Math.sin(ang) * rad + sx, h + sy, Math.cos(ang) * rad];
    target = heroTarget;
  } else if (p < 0.84) {
    const t = easeOutCubic((p - climax) / (0.84 - climax));
    const ang = 4.55 + t * 1.73;
    const rad = lerp(4.55, 6.25, t);
    const h = lerp(2.75, 3.4, t);
    camPos = [Math.sin(ang) * rad, h, Math.cos(ang) * rad];
    target = lerpVec3(heroTarget, [0, 0.55, 0], t);
  } else {
    const t = easeInOutCubic((p - 0.84) / 0.16);
    const fromCam: Vec3Tuple = [Math.sin(6.28) * 6.25, 3.4, Math.cos(6.28) * 6.25];
    camPos = lerpVec3(fromCam, startCamPos, t);
    target = lerpVec3([0, 0.55, 0], startTarget, t);
  }

  // Astrolabe gyro rings fade in early during lift-off, lock tightly, expand explosively past climax
  let ringIntensity = 0;
  let ringScale = 0.72;
  if (p < 0.05) {
    ringIntensity = 0;
  } else if (p < 0.26) {
    const t = easeInOutCubic((p - 0.05) / 0.21);
    ringIntensity = t;
    ringScale = lerp(0.58, 1.0, t);
  } else if (p < climax) {
    const t = (p - 0.26) / (climax - 0.26);
    ringIntensity = 1.0;
    ringScale = lerp(1.0, 0.88, easeInOutCubic(t));
  } else {
    const t = (p - climax) / (1 - climax);
    ringIntensity = Math.max(0, 1 - easeOutCubic(t * 1.15));
    ringScale = lerp(0.88, 2.35, easeOutCubic(t));
  }

  // Vertical soft energy pillar beam rises right as the spinner breaks contact
  let beamOpacity = 0;
  if (p > 0.07 && p < 0.90) {
    const inT = Math.min(1, (p - 0.07) / 0.18);
    const outT = Math.min(1, (0.90 - p) / 0.22);
    beamOpacity = Math.sin(inT * Math.PI * 0.5) * outT * (p >= climax && p < 0.74 ? 1.0 : 0.86);
  }

  // Shockwave blast expanding radially across the turntable at climax
  const shockwaveProgress = p >= climax ? Math.min(1, (p - climax) / 0.26) : 0;

  // Eye-safe radial gold-ivory climax flash (never blinding white)
  let flashOpacity = 0;
  if (p > climax - 0.03 && p < climax + 0.14) {
    if (p < climax) {
      flashOpacity = ((p - (climax - 0.03)) / 0.03) * 0.56;
    } else {
      flashOpacity = (1 - easeOutCubic((p - climax) / 0.14)) * 0.56;
    }
  }

  // Cosmic environment dim arrives briskly so golden-cyan ascension effects pop cleanly
  let cosmicDim = 0;
  if (p < 0.16) {
    cosmicDim = easeInOutCubic(p / 0.16);
  } else if (p < 0.82) {
    cosmicDim = 1.0;
  } else {
    cosmicDim = 1 - easeInOutCubic((p - 0.82) / 0.18);
  }

  // Particles converge inward during alignment, burst outward after climax
  const particlePhase = p < climax ? -(p / climax) : Math.min(1, (p - climax) / (1 - climax));

  // Ascension emblem title card reveals dramatically right through Rebirth
  let titleCardOpacity = 0;
  if (p > 0.65 && p < 0.96) {
    const fadeIn = Math.min(1, (p - 0.65) / 0.08);
    const fadeOut = Math.min(1, (0.96 - p) / 0.10);
    titleCardOpacity = easeOutCubic(fadeIn) * easeInOutCubic(fadeOut);
  }

  return {
    camPos,
    target,
    spinnerLiftY,
    spinnerTiltX,
    spinnerTiltZ,
    spinSpeedRadPerSec,
    ringIntensity,
    ringScale,
    beamOpacity,
    shockwaveProgress,
    flashOpacity,
    cosmicDim,
    particlePhase,
    titleCardOpacity,
    shouldCommitSwap: p >= climax,
  };
}

