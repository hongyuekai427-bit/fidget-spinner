import { BEARING_UPGRADES, BEARING_UPGRADE_MAP } from './data/bearings';
import { BODY_UPGRADES, BODY_UPGRADE_MAP } from './data/bodyWeights';
import {
  CALIBRATION_ITEMS,
  CALIBRATION_MAP,
  EXPERIMENTAL_TUNING_MAP,
  EXPERIMENTAL_TUNINGS,
  getEquipmentManufacturingReqs,
  getEvolutionRevCost,
  getMaterialManufacturingReqs,
  getTierUnlockRevCost,
} from './data/engineering';
import { EQUIPMENT_ITEMS, EQUIPMENT_MAP, EQUIPMENT_SLOTS } from './data/equipment';
import { EVOLUTIONS, EVOLUTION_MAP } from './data/evolutions';
import { getMaterialById, MATERIALS } from './data/materials';
import {
  CHALLENGES,
  MILESTONES,
  PRESTIGE_TIERS,
  PRESTIGE_UPGRADES,
  RESEARCH_NODES,
  SPIN_TECHNIQUES,
} from './data/researchAndPrestige';
import {
  CurrencyKey,
  EffectiveStats,
  EvolutionPathDef,
  PhysicsState,
  SaveDataV1,
  SpinTechniqueId,
  StatEffect,
  UpgradeNodeDef,
} from './types';

export const AMBIENT_TEMP_C = 24.0;
export const THERMAL_EXPANSION_ONSET_C = 50.0;
export const STOP_OMEGA_THRESHOLD = 0.22; // ~2.1 RPM

export const AIR_JET_OVERDRIVE_MULT = 1.85; // Ramps past normal hand-flick maxRpm
export const AIR_JET_HEAT_PER_SEC = 21.0; // Rapid thermal climb under compressed air
export const AIR_JET_BEARING_WEAR_PER_SEC = 1.45;
export const AIR_JET_MECH_WEAR_PER_SEC = 0.62;

export const BEARING_PITCH_R = 0.386;
export const BEARING_BALL_R = 0.088;

export interface BearingKinematics {
  /** Cage / ball-center orbital angle ratio relative to outer race (FTF, stationary inner race). */
  cageRatio: number;
  /** Individual ball self-spin ratio relative to the cage frame per radian of outer race rotation. */
  ballSpinPerOuterRatio: number;
  /** Individual ball self-spin ratio relative to the cage frame per radian of cage orbit (BSF factor). */
  ballSpinPerCageRatio: number;
  /** Individual ball self-spin ratio in world frame per radian of outer race rotation. */
  ballWorldSpinRatio: number;
}

/**
 * Computes exact no-slip epicyclic rolling ratios for a radial deep-groove ball bearing
 * with a stationary inner race (held by hub/fingers) and rotating outer race (mounted to body).
 */
export function computeBearingKinematics(
  pitchR: number = BEARING_PITCH_R,
  ballR: number = BEARING_BALL_R,
): BearingKinematics {
  const safePitch = Math.max(1e-5, pitchR);
  const safeBall = Math.max(1e-5, Math.min(ballR, safePitch * 0.99));
  const cageRatio = (safePitch + safeBall) / (2 * safePitch);
  const ballSpinPerCageRatio = (safePitch - safeBall) / safeBall;
  const ballSpinPerOuterRatio = cageRatio * ballSpinPerCageRatio;
  return {
    cageRatio,
    ballSpinPerOuterRatio,
    ballSpinPerCageRatio,
    ballWorldSpinRatio: cageRatio + ballSpinPerOuterRatio,
  };
}

export function createDefaultSave(): SaveDataV1 {
  return {
    version: 1,
    savedAt: Date.now(),
    currencies: {
      spinPoints: 0,
      researchData: 0,
      materials: 0,
      revolutions: 0,
      prestigeTokens: 0,
    },
    bearingUpgrades: {},
    bodyUpgrades: {},
    unlockedTierIds: [],
    calibrationLevels: {},
    unlockedTunings: ['tune_balanced'],
    activeTuningId: 'tune_balanced',
    unlockedMaterials: ['plastic_abs'],
    selectedMaterialId: 'plastic_abs',
    unlockedEquipment: [
      'eq_br_rusted',
      'eq_body_tri_cheap',
      'eq_aw_none',
      'eq_hub_plastic',
      'eq_ow_none',
      'eq_lube_grease',
      'eq_coat_raw',
      'eq_bal_none',
      'eq_stab_none',
      'eq_acc_none',
    ],
    equipmentLevels: {},
    equipped: {
      bearing: 'eq_br_rusted',
      body: 'eq_body_tri_cheap',
      armWeights: 'eq_aw_none',
      centerHub: 'eq_hub_plastic',
      outerWeights: 'eq_ow_none',
      lubricant: 'eq_lube_grease',
      coating: 'eq_coat_raw',
      balanceSystem: 'eq_bal_none',
      stabilizer: 'eq_stab_none',
      accessory: 'eq_acc_none',
    },
    evolutions: {},
    evolutionHistory: [],
    research: [],
    prestigeCount: 0,
    prestigeTier: 0,
    prestigeUpgrades: {},
    completedChallenges: [],
    claimedMilestones: [],
    bearingCondition: 82, // starts slightly corroded/rough!
    mechanicalCondition: 88,
    stats: {
      totalSpins: 0,
      totalRevolutions: 0,
      fractionalRevolutions: 0,
      totalSpinTimeSec: 0,
      longestSpinSec: 0,
      peakRpmEver: 0,
      lifetimeSpinPoints: 0,
      lifetimeResearchData: 0,
      lifetimeMaterials: 0,
      bestStabilityAtHighRpm: 0,
      totalMaintenanceCount: 0,
      spinHistory: [],
    },
    audio: {
      muted: false,
      masterVolume: 0.72,
      bearingVolume: 0.78,
      ambienceVolume: 0.35,
      quality: 'high',
    },
    graphics: {
      preset: 'HIGH',
      modelQuality: 'realistic',
      powerSavingMode: false,
      resolutionScale: 1.0,
      shadowsEnabled: true,
      postProcessingEnabled: true,
      bloomEnabled: true,
      motionBlurEnabled: false,
      installCutsceneEnabled: true,
      adaptiveQuality: false,
      cameraPreset: 'studio',
    },
    activeTechnique: 'precision',
    language: 'en',
    tutorialCompleted: false,
  };
}

export function createInitialPhysics(save: SaveDataV1): PhysicsState {
  return {
    angularVelocity: 0,
    angularAcceleration: 0,
    angle: 0,
    rpm: 0,
    direction: 0,
    angularMomentum: 0,
    temperatureC: AMBIENT_TEMP_C,
    vibration: 0,
    stability: 45,
    spinQuality: 'D',
    isSpinning: false,
    currentSpinTime: 0,
    lastSpinTime: 0,
    currentSpinPeakRpm: 0,
    lastSpinPeakRpm: 0,
    bearingCondition: save.bearingCondition,
    mechanicalCondition: save.mechanicalCondition,
    lastTorqueFriction: 0,
    lastTorqueAero: 0,
    estimatedRemainingSec: 0,
  };
}

function applyEffect(acc: Required<StatEffect> & { inertiaMul: number }, eff: StatEffect | undefined, scale = 1): void {
  if (!eff || scale === 0) return;
  if (eff.frictionMul !== undefined) acc.frictionMul *= Math.pow(eff.frictionMul, scale);
  if (eff.viscousDragMul !== undefined) acc.viscousDragMul *= Math.pow(eff.viscousDragMul, scale);
  if (eff.aeroDragMul !== undefined) acc.aeroDragMul *= Math.pow(eff.aeroDragMul, scale);
  if (eff.inertiaAdd !== undefined) acc.inertiaAdd += eff.inertiaAdd * scale;
  if (eff.inertiaMul !== undefined) acc.inertiaMul *= Math.pow(eff.inertiaMul, scale);
  if (eff.massAdd !== undefined) acc.massAdd += eff.massAdd * scale;
  if (eff.stabilityAdd !== undefined) acc.stabilityAdd += eff.stabilityAdd * scale;
  if (eff.imbalanceMul !== undefined) acc.imbalanceMul *= Math.pow(eff.imbalanceMul, scale);
  if (eff.vibrationMul !== undefined) acc.vibrationMul *= Math.pow(eff.vibrationMul, scale);
  if (eff.thermalDissipationMul !== undefined) acc.thermalDissipationMul *= Math.pow(eff.thermalDissipationMul, scale);
  if (eff.heatGenMul !== undefined) acc.heatGenMul *= Math.pow(eff.heatGenMul, scale);
  if (eff.durabilityMul !== undefined) acc.durabilityMul *= Math.pow(eff.durabilityMul, scale);
  if (eff.spinTorqueMul !== undefined) acc.spinTorqueMul *= Math.pow(eff.spinTorqueMul, scale);
  // Economy bonuses (spinPointMul/researchMul/materialMul) are pooled additively in computeEffectiveStats
  if (eff.autoRepairPerSec !== undefined) acc.autoRepairPerSec += eff.autoRepairPerSec * scale;
  if (eff.maxRpmBonus !== undefined) acc.maxRpmBonus += eff.maxRpmBonus * scale;
  if (eff.acousticClarity !== undefined) acc.acousticClarity += eff.acousticClarity * scale;
  if (eff.efficiencyBonus !== undefined) acc.efficiencyBonus += eff.efficiencyBonus * scale;
  if (eff.clearanceStability !== undefined) acc.clearanceStability += eff.clearanceStability * scale;
  if (eff.bearingGradeBonus !== undefined) acc.bearingGradeBonus += eff.bearingGradeBonus * scale;
}

interface EconomyPool {
  sp: number;
  rd: number;
  mat: number;
  spPenalty: number;
  rdPenalty: number;
  matPenalty: number;
}

function addEconomyBonus(pool: EconomyPool, eff: StatEffect | undefined, scale = 1): void {
  if (!eff || scale === 0) return;
  if (eff.spinPointMul !== undefined && eff.spinPointMul !== 1) {
    if (eff.spinPointMul > 1) pool.sp += (eff.spinPointMul - 1) * scale;
    else pool.spPenalty *= Math.pow(eff.spinPointMul, scale);
  }
  if (eff.researchMul !== undefined && eff.researchMul !== 1) {
    if (eff.researchMul > 1) pool.rd += (eff.researchMul - 1) * scale;
    else pool.rdPenalty *= Math.pow(eff.researchMul, scale);
  }
  if (eff.materialMul !== undefined && eff.materialMul !== 1) {
    if (eff.materialMul > 1) pool.mat += (eff.materialMul - 1) * scale;
    else pool.matPenalty *= Math.pow(eff.materialMul, scale);
  }
}

function softTaperBonus(bonus: number, knee: number, spread: number): number {
  if (bonus <= knee) return bonus;
  return knee + Math.sqrt((bonus - knee) * spread);
}

function maxFamilyTier(
  upgrades: Record<string, number>,
  prefix: 'br' | 'bd',
  ...familyIds: string[]
): number {
  let max = 0;
  for (const [id, level] of Object.entries(upgrades)) {
    if (!level || level <= 0) continue;
    for (const fam of familyIds) {
      const p = `${prefix}_${fam}_`;
      if (id.startsWith(p)) {
        const tier = Number(id.slice(p.length));
        if (Number.isFinite(tier) && tier > max) max = tier;
      }
    }
  }
  return max;
}

export function computeEffectiveStats(save: SaveDataV1): EffectiveStats {
  const acc: Required<StatEffect> = {
    frictionMul: 1,
    viscousDragMul: 1,
    aeroDragMul: 1,
    inertiaAdd: 0,
    inertiaMul: 1,
    massAdd: 0,
    stabilityAdd: 0,
    imbalanceMul: 1,
    vibrationMul: 1,
    thermalDissipationMul: 1,
    heatGenMul: 1,
    durabilityMul: 1,
    spinTorqueMul: 1,
    spinPointMul: 1,
    researchMul: 1,
    materialMul: 1,
    autoRepairPerSec: 0,
    maxRpmBonus: 0,
    acousticClarity: 0,
    efficiencyBonus: 0,
    clearanceStability: 0,
    bearingGradeBonus: 0,
  };

  const buildEcon: EconomyPool = { sp: 0, rd: 0, mat: 0, spPenalty: 1, rdPenalty: 1, matPenalty: 1 };
  const prestigeEcon: EconomyPool = { sp: 0, rd: 0, mat: 0, spPenalty: 1, rdPenalty: 1, matPenalty: 1 };

  // Selected material
  const mat = getMaterialById(save.selectedMaterialId);
  applyEffect(acc, mat.stats, 1);
  addEconomyBonus(buildEcon, mat.stats, 1);

  // Bearing upgrades
  for (const [id, level] of Object.entries(save.bearingUpgrades)) {
    if (level > 0 && BEARING_UPGRADE_MAP[id]) {
      applyEffect(acc, BEARING_UPGRADE_MAP[id].effectPerLevel, level);
      addEconomyBonus(buildEcon, BEARING_UPGRADE_MAP[id].effectPerLevel, level);
    }
  }

  // Body & weight upgrades
  for (const [id, level] of Object.entries(save.bodyUpgrades)) {
    if (level > 0 && BODY_UPGRADE_MAP[id]) {
      applyEffect(acc, BODY_UPGRADE_MAP[id].effectPerLevel, level);
      addEconomyBonus(buildEcon, BODY_UPGRADE_MAP[id].effectPerLevel, level);
    }
  }

  // Equipped items
  let bearingClass: EffectiveStats['bearingClass'] = 'crude';
  let arms: EffectiveStats['arms'] = 3;
  let weightShape: EffectiveStats['weightShape'] = 'none';
  let accentHex = mat.accentHex;
  let bearingColorHex = 0x6b5848;
  let visualGlowHex = mat.emissiveHex ?? 0x000000;

  for (const eqId of Object.values(save.equipped)) {
    if (!eqId) continue;
    const item = EQUIPMENT_MAP[eqId];
    if (!item) continue;
    applyEffect(acc, item.baseEffect, 1);
    addEconomyBonus(buildEcon, item.baseEffect, 1);
    const lvl = save.equipmentLevels[eqId] ?? 0;
    if (lvl > 0) {
      applyEffect(acc, item.effectPerLevel, lvl);
      addEconomyBonus(buildEcon, item.effectPerLevel, lvl);
    }

    if (item.visualStyle.bearingClass) bearingClass = item.visualStyle.bearingClass;
    if (item.visualStyle.arms) arms = item.visualStyle.arms;
    if (item.visualStyle.weightShape !== undefined) weightShape = item.visualStyle.weightShape;
    if (item.visualStyle.accentHex) accentHex = item.visualStyle.accentHex;
    if (item.slot === 'bearing' && item.visualStyle.colorHex) bearingColorHex = item.visualStyle.colorHex;
    if (item.visualStyle.glowHex) visualGlowHex = item.visualStyle.glowHex;
  }

  // Evolutions
  const visualTraits = new Set<EvolutionPathDef['visualTrait']>();
  for (const [id, stage] of Object.entries(save.evolutions)) {
    if (stage > 0 && EVOLUTION_MAP[id]) {
      const evo = EVOLUTION_MAP[id];
      applyEffect(acc, evo.effectPerStage, stage);
      addEconomyBonus(buildEcon, evo.effectPerStage, stage);
      if (evo.visualTrait !== 'none') visualTraits.add(evo.visualTrait);
      if (evo.visualColor && evo.visualTrait !== 'none') visualGlowHex = evo.visualColor;
    }
  }

  // Research
  for (const resId of save.research) {
    const node = RESEARCH_NODES.find((r) => r.id === resId);
    if (node) {
      applyEffect(acc, node.effect, 1);
      addEconomyBonus(buildEcon, node.effect, 1);
    }
  }

  // Prestige tiers & upgrades
  for (const tier of PRESTIGE_TIERS) {
    if (save.prestigeTier >= tier.tier) {
      applyEffect(acc, tier.permanentBonus, 1);
      addEconomyBonus(prestigeEcon, tier.permanentBonus, 1);
    }
  }
  for (const [id, level] of Object.entries(save.prestigeUpgrades)) {
    const pu = PRESTIGE_UPGRADES.find((p) => p.id === id);
    if (pu && level > 0) {
      applyEffect(acc, pu.effectPerLevel, level);
      addEconomyBonus(prestigeEcon, pu.effectPerLevel, level);
    }
  }

  // Precision calibration (REV upgrades — persist across prestige)
  for (const [id, level] of Object.entries(save.calibrationLevels ?? {})) {
    const cal = CALIBRATION_MAP[id];
    if (cal && level > 0) {
      applyEffect(acc, cal.effectPerLevel, level);
      addEconomyBonus(buildEcon, cal.effectPerLevel, level);
    }
  }

  // Active experimental tuning profile
  const tuning = EXPERIMENTAL_TUNING_MAP[save.activeTuningId];
  let tuningSp = 1;
  let tuningRd = 1;
  let tuningMat = 1;
  if (tuning) {
    applyEffect(acc, tuning.effect, 1);
    if (tuning.effect.spinPointMul !== undefined) tuningSp = tuning.effect.spinPointMul;
    if (tuning.effect.researchMul !== undefined) tuningRd = tuning.effect.researchMul;
    if (tuning.effect.materialMul !== undefined) tuningMat = tuning.effect.materialMul;
  }

  // Balanced currency multipliers: additive within Build & Prestige pools with smooth taper
  const spinPointMult = Math.max(
    1,
    (1 + softTaperBonus(buildEcon.sp, 18, 12)) *
      (1 + Math.log1p(prestigeEcon.sp) * 1.15) *
      tuningSp *
      buildEcon.spPenalty *
      prestigeEcon.spPenalty,
  );
  const researchMult = Math.max(
    1,
    (1 + softTaperBonus(buildEcon.rd, 18, 12)) *
      (1 + Math.log1p(prestigeEcon.rd) * 1.1) *
      tuningRd *
      buildEcon.rdPenalty *
      prestigeEcon.rdPenalty,
  );
  const materialMult = Math.max(
    1,
    (1 + softTaperBonus(buildEcon.mat, 18, 12)) *
      (1 + Math.log1p(prestigeEcon.mat) * 1.1) *
      tuningMat *
      buildEcon.matPenalty *
      prestigeEcon.matPenalty,
  );

  // Derive realistic base physical values (starts intentionally poor!)
  const massGrams = Math.max(18, 22 + acc.massAdd);
  const inertia = Math.max(0.8, (1.1 + acc.inertiaAdd) * acc.inertiaMul);
  // Base Coulomb friction gives starter spinner ~5-7s spin time; upgraded reaches 10+ minutes
  const coulombFriction = Math.max(0.004, 18.5 * Math.max(0.00025, acc.frictionMul));
  const viscousFriction = Math.max(0.0002, 0.24 * Math.max(0.0004, acc.viscousDragMul));
  const aeroDrag = Math.max(0.00001, 0.00048 * Math.max(0.015, acc.aeroDragMul));

  const rawEfficiency = 1 - Math.min(0.95, coulombFriction / 21.0) + acc.efficiencyBonus;
  const bearingEfficiency = clamp(rawEfficiency, 0.08, 0.9999);
  const imbalance = clamp(0.72 * acc.imbalanceMul, 0.005, 1.0);
  const stabilityBase = clamp(32 + acc.stabilityAdd, 10, 99.8);
  const vibrationFactor = clamp(1.25 * acc.vibrationMul, 0.04, 2.0);
  const maxRpm = Math.round(760 + acc.maxRpmBonus + Math.max(0, (bearingEfficiency - 0.1) * 3200));

  return {
    massGrams,
    inertia,
    coulombFriction,
    viscousFriction,
    aeroDrag,
    bearingEfficiency,
    imbalance,
    stabilityBase,
    vibrationFactor,
    thermalDissipation: Math.max(0.4, 1.0 * acc.thermalDissipationMul),
    heatGeneration: Math.max(0.05, 1.0 * acc.heatGenMul),
    durability: Math.max(0.4, 1.0 * acc.durabilityMul),
    spinTorque: Math.max(0.5, 1.0 * acc.spinTorqueMul),
    maxRpm,
    spinPointMult,
    researchMult,
    materialMult,
    autoRepairPerSec: acc.autoRepairPerSec,
    acousticClarity: clamp(acc.acousticClarity, 0.05, 4.0),
    clearanceStability: clamp(acc.clearanceStability, 0, 0.92),
    bearingClass,
    arms,
    weightShape,
    bodyMaterial: mat,
    accentHex,
    bearingColorHex,
    visualTraits,
    visualGlowHex,
    equippedBearingId: save.equipped.bearing ?? 'eq_br_rusted',
    equippedBodyId: save.equipped.body ?? 'eq_body_tri_cheap',
    equippedArmWeightId: save.equipped.armWeights ?? 'eq_aw_none',
    equippedHubId: save.equipped.centerHub ?? 'eq_hub_plastic',
    equippedOuterWeightId: save.equipped.outerWeights ?? 'eq_ow_none',
    equippedLubricantId: save.equipped.lubricant ?? 'eq_lube_grease',
    equippedCoatingId: save.equipped.coating ?? 'eq_coat_raw',
    equippedBalanceId: save.equipped.balanceSystem ?? 'eq_bal_none',
    equippedStabilizerId: save.equipped.stabilizer ?? 'eq_stab_none',
    equippedAccessoryId: save.equipped.accessory ?? 'eq_acc_none',
    subComponents: {
      ballTier: maxFamilyTier(save.bearingUpgrades, 'br', 'ball_mat'),
      ballFinishTier: maxFamilyTier(save.bearingUpgrades, 'br', 'ball_mfg', 'surface', 'roundness'),
      raceTier: maxFamilyTier(save.bearingUpgrades, 'br', 'raceway', 'tolerances', 'geometry'),
      cageTier: maxFamilyTier(save.bearingUpgrades, 'br', 'cage'),
      lubeTier: maxFamilyTier(save.bearingUpgrades, 'br', 'lubrication'),
      sealTier: maxFamilyTier(save.bearingUpgrades, 'br', 'seals'),
      collarTier: maxFamilyTier(save.bodyUpgrades, 'bd', 'housing'),
      capTier: maxFamilyTier(save.bodyUpgrades, 'bd', 'center_hub'),
      bodyFinishTier: maxFamilyTier(save.bodyUpgrades, 'bd', 'finishing'),
      outerWeightTier: maxFamilyTier(save.bodyUpgrades, 'bd', 'outer_wt'),
      alloyTier: maxFamilyTier(save.bodyUpgrades, 'bd', 'alloy_treat'),
    },
  };
}

export function getSpinTechnique(id: SpinTechniqueId) {
  return SPIN_TECHNIQUES.find((t) => t.id === id) ?? SPIN_TECHNIQUES[1];
}

export function getSpinQualityGrade(stability: number, rpm: number): PhysicsState['spinQuality'] {
  if (rpm < 30) return 'D';
  const score = stability * 0.72 + Math.min(28, rpm / 180);
  if (score >= 95) return 'S++';
  if (score >= 88) return 'S+';
  if (score >= 79) return 'S';
  if (score >= 68) return 'A';
  if (score >= 54) return 'B';
  if (score >= 38) return 'C';
  return 'D';
}

export interface StepResult {
  earnedSpinPoints: number;
  earnedResearch: number;
  earnedMaterials: number;
  revolutionsDelta: number;
  signedRevolutionsDelta: number;
  justStopped: boolean;
  completedSpinDuration: number;
  completedSpinPeakRpm: number;
  completedSpinQuality: PhysicsState['spinQuality'];
}

/**
 * Pure time-based rotational physics simulation step.
 * Completely independent of rendering FPS or Power Saving Mode.
 */
export function stepPhysics(
  state: PhysicsState,
  stats: EffectiveStats,
  dt: number,
  activeTechniqueId: SpinTechniqueId,
): StepResult {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  const result: StepResult = {
    earnedSpinPoints: 0,
    earnedResearch: 0,
    earnedMaterials: 0,
    revolutionsDelta: 0,
    signedRevolutionsDelta: 0,
    justStopped: false,
    completedSpinDuration: 0,
    completedSpinPeakRpm: 0,
    completedSpinQuality: state.spinQuality,
  };

  // Passive auto-repair
  if (stats.autoRepairPerSec > 0) {
    state.bearingCondition = Math.min(100, state.bearingCondition + stats.autoRepairPerSec * safeDt);
    state.mechanicalCondition = Math.min(100, state.mechanicalCondition + stats.autoRepairPerSec * 0.7 * safeDt);
  }

  // Uncapped realistic cooling: Newton convection + Stefan-Boltzmann T⁴ radiation
  const tempDiff = state.temperatureC - AMBIENT_TEMP_C;
  const tK = state.temperatureC + 273.15;
  const tAmbK = AMBIENT_TEMP_C + 273.15;
  const convCool = tempDiff * 0.14 * stats.thermalDissipation;
  const radCool = (Math.pow(tK, 4) - Math.pow(tAmbK, 4)) * 2.2e-10 * (0.65 + stats.thermalDissipation * 0.35);
  state.temperatureC = Math.max(AMBIENT_TEMP_C, state.temperatureC - (convCool + radCool) * safeDt);

  const absOmega = Math.abs(state.angularVelocity);

  if (absOmega <= STOP_OMEGA_THRESHOLD) {
    if (state.isSpinning) {
      result.justStopped = true;
      result.completedSpinDuration = state.currentSpinTime;
      result.completedSpinPeakRpm = state.currentSpinPeakRpm;
      result.completedSpinQuality = getSpinQualityGrade(state.stability, Math.max(state.currentSpinPeakRpm, 100));
      state.lastSpinTime = state.currentSpinTime;
      state.lastSpinPeakRpm = state.currentSpinPeakRpm;
    }
    state.angularVelocity = 0;
    state.angularAcceleration = 0;
    state.rpm = 0;
    state.direction = 0;
    state.angularMomentum = 0;
    state.vibration = 0;
    state.isSpinning = false;
    state.lastTorqueFriction = 0;
    state.lastTorqueAero = 0;
    state.estimatedRemainingSec = 0;
    state.stability = stats.stabilityBase;
    return result;
  }

  state.isSpinning = true;
  const sign = state.angularVelocity >= 0 ? 1 : -1;
  state.direction = sign as 1 | -1;

  // Condition and material-specific linear thermal expansion influence friction realistically
  const bearingCondFactor = 1 + (100 - state.bearingCondition) * 0.011;
  const mechCondFactor = 1 + (100 - state.mechanicalCondition) * 0.005;
  const thermalStats = computeThermalFrictionStats(state, stats);
  const tempRise = thermalStats.deltaTempC;
  const thermalExpansionPenalty = thermalStats.thermalExpansionPenalty;

  // Stribeck low-speed static-to-kinetic rise
  const stribeck = 1 + 0.32 * Math.exp(-absOmega / 9.0);

  const coulombTorque = stats.coulombFriction * bearingCondFactor * thermalExpansionPenalty * stribeck;
  const viscousTorque = stats.viscousFriction * absOmega * bearingCondFactor;
  const aeroTorque = stats.aeroDrag * absOmega * absOmega * mechCondFactor;

  const totalDragTorque = coulombTorque + viscousTorque + aeroTorque;
  const angularDecel = totalDragTorque / stats.inertia;

  // Integrate velocity cleanly (never overshoot past 0) using trapezoidal average omega
  const newAbsOmega = Math.max(0, absOmega - angularDecel * safeDt);
  const avgAbsOmega = (absOmega + newAbsOmega) * 0.5;
  state.angularVelocity = sign * newAbsOmega;
  state.angularAcceleration = -sign * angularDecel;
  state.angle = (state.angle + sign * avgAbsOmega * safeDt) % (Math.PI * 2000);
  state.rpm = (newAbsOmega * 60) / (Math.PI * 2);
  state.angularMomentum = stats.inertia * newAbsOmega;
  state.lastTorqueFriction = coulombTorque + viscousTorque;
  state.lastTorqueAero = aeroTorque;

  state.currentSpinTime += safeDt;
  if (state.rpm > state.currentSpinPeakRpm) {
    state.currentSpinPeakRpm = state.rpm;
  }

  // Remaining spin estimate based on current deceleration (exponential blend with Coulomb)
  if (angularDecel > 1e-5) {
    state.estimatedRemainingSec = Math.min(36000, newAbsOmega / (angularDecel * 0.62));
  }

  // Uncapped thermal generation from bearing friction (bounded naturally by radiative + convective cooling)
  const frictionPower = (coulombTorque + viscousTorque) * newAbsOmega * 0.00022;
  state.temperatureC = Math.max(
    AMBIENT_TEMP_C,
    state.temperatureC + frictionPower * stats.heatGeneration * safeDt,
  );

  // Bearing and mechanical wear (scaled down strongly by durability)
  const tech = getSpinTechnique(activeTechniqueId);
  const speedWearScale = 0.2 + (newAbsOmega / 140) * 0.9;
  const bearingWear = (0.042 * speedWearScale * tech.wearMult) / stats.durability;
  const mechWear = (0.016 * speedWearScale * tech.wearMult) / stats.durability;
  state.bearingCondition = Math.max(12, state.bearingCondition - bearingWear * safeDt);
  state.mechanicalCondition = Math.max(20, state.mechanicalCondition - mechWear * safeDt);

  // Vibration & dynamic stability
  const wobbleFactor = stats.imbalance * (0.28 + Math.min(1.4, state.rpm / 2200));
  const conditionJitter = (100 - state.bearingCondition) * 0.24;
  const rawVib = (wobbleFactor * 42 + conditionJitter) * stats.vibrationFactor;
  state.vibration = clamp(rawVib, 0, 100);

  const gyroBonus = Math.min(14, Math.log10(Math.max(1, state.rpm)) * 3.1);
  const stabilityVal = stats.stabilityBase + gyroBonus - state.vibration * 0.42 - tempRise * 0.14;
  state.stability = clamp(stabilityVal, 5, 99.9);
  state.spinQuality = getSpinQualityGrade(state.stability, state.rpm);

  // Economy earnings coupled directly to physical rotation, inertia, stability & quality
  const revsDelta = (avgAbsOmega * safeDt) / (Math.PI * 2);
  result.revolutionsDelta = revsDelta;
  result.signedRevolutionsDelta = sign * revsDelta;

  const qualityMult =
    state.spinQuality === 'S++' ? 3.0
    : state.spinQuality === 'S+' ? 2.2
    : state.spinQuality === 'S' ? 1.75
    : state.spinQuality === 'A' ? 1.35
    : state.spinQuality === 'B' ? 1.15
    : state.spinQuality === 'C' ? 1.0
    : 0.85;

  const stabilityFactor = 0.55 + state.stability / 110;
  const momentumFactor = 0.7 + Math.min(6, Math.log1p(state.angularMomentum) * 0.55);

  result.earnedSpinPoints = revsDelta * 0.18 * momentumFactor * stabilityFactor * qualityMult * stats.spinPointMult;

  // Research Data accrues smoothly from high-speed sustained analytical spinning
  const researchRate = (state.rpm / 650) * (0.12 + stats.acousticClarity * 0.12) * qualityMult;
  result.earnedResearch = researchRate * stats.researchMult * safeDt;

  // Engineering Materials accrue from mechanical endurance & torque energy
  const materialRate = (revsDelta * 0.012) * (0.6 + state.stability / 140) * momentumFactor;
  result.earnedMaterials = materialRate * stats.materialMult;

  return result;
}

/**
 * Awards strictly 1 REV currency per completed full rotation in either direction (fixed, unmodifiable).
 * Uses a signed fractional accumulator persisted across spins and saves so tiny back-and-forth
 * oscillations cancel out instead of falsely earning full revolutions.
 */
export function applyFixedRevolutionReward(save: SaveDataV1, signedRevolutionsDelta: number): number {
  if (!Number.isFinite(signedRevolutionsDelta) || signedRevolutionsDelta === 0) return 0;
  const prevFrac = Number.isFinite(save.stats.fractionalRevolutions) ? save.stats.fractionalRevolutions : 0;
  const nextFrac = prevFrac + signedRevolutionsDelta;
  const earned = Math.floor(Math.abs(nextFrac) + 1e-9);
  if (earned > 0) {
    const fracSign = nextFrac >= 0 ? 1 : -1;
    const remainder = nextFrac - fracSign * earned;
    save.stats.fractionalRevolutions = Math.abs(remainder) < 1e-9 ? 0 : remainder;
    save.stats.totalRevolutions += earned;
    save.currencies.revolutions += earned;
    return earned;
  }
  save.stats.fractionalRevolutions = nextFrac;
  return 0;
}

export const SWIPE_SOFT_CAP_STRENGTH = 1.05;
export const SWIPE_MIN_STRENGTH = 0.03;
const SWIPE_SENSITIVITY = 0.038;

/**
 * Converts measured tangential swipe angular velocity (rad/s) into spin
 * impulse strength using a smooth tanh soft-knee approaching a hard cap.
 */
export function computeSwipeStrength(absAngVelRadSec: number): number {
  const safeSpeed = Math.max(0, absAngVelRadSec);
  if (safeSpeed <= 0.05) return 0;
  const linear = safeSpeed * SWIPE_SENSITIVITY;
  const softCapped = SWIPE_SOFT_CAP_STRENGTH * Math.tanh(linear / SWIPE_SOFT_CAP_STRENGTH);
  return clamp(softCapped, SWIPE_MIN_STRENGTH, SWIPE_SOFT_CAP_STRENGTH);
}

/**
 * Applies a manual flick/impulse using the selected technique and strength.
 */
export function applyManualSpin(
  state: PhysicsState,
  stats: EffectiveStats,
  techniqueId: SpinTechniqueId,
  strength = 1.0,
  overrideDir?: 1 | -1,
): void {
  const tech = getSpinTechnique(techniqueId);
  const clampedStrength = clamp(strength, 0.02, SWIPE_SOFT_CAP_STRENGTH);
  const dir = overrideDir ?? (tech.reverse ? -1 : 1);

  // Impulse scales physically with torque / sqrt(inertia) so heavy weights feel heftier
  // but still launch convincingly and carry far greater angular momentum
  const baseImpulse = 56 * tech.torqueMult * clampedStrength * stats.spinTorque;
  const inertiaDamp = Math.pow(stats.inertia / 1.5, 0.34);
  const deltaOmega = baseImpulse / Math.max(0.85, inertiaDamp);

  const maxOmega = (stats.maxRpm * Math.PI * 2) / 60;

  if (!state.isSpinning) {
    state.currentSpinTime = 0;
    state.currentSpinPeakRpm = 0;
  }

  let nextOmega = state.angularVelocity + dir * deltaOmega;
  // If user reversed direction sharply while spinning, blend nicely
  if (Math.sign(nextOmega) !== dir && Math.abs(state.angularVelocity) < deltaOmega * 1.4) {
    nextOmega = dir * deltaOmega * 0.72;
  }
  state.angularVelocity = clamp(nextOmega, -maxOmega, maxOmega);
  state.rpm = (Math.abs(state.angularVelocity) * 60) / (Math.PI * 2);
  state.direction = state.angularVelocity >= 0 ? 1 : -1;
  state.isSpinning = Math.abs(state.angularVelocity) > STOP_OMEGA_THRESHOLD;
  state.currentSpinPeakRpm = Math.max(state.currentSpinPeakRpm, state.rpm);

  const intensityScale = Math.min(1.8, 0.25 + clampedStrength * 0.75);
  // Brief launch heat spike scaled to swipe intensity (uncapped)
  state.temperatureC = Math.max(
    AMBIENT_TEMP_C,
    state.temperatureC + 1.15 * intensityScale * tech.heatMult * stats.heatGeneration,
  );
  // Small launch wear scaled to swipe intensity
  const launchWear = (0.35 * intensityScale * tech.wearMult) / stats.durability;
  state.bearingCondition = Math.max(12, state.bearingCondition - launchWear);
  state.mechanicalCondition = Math.max(20, state.mechanicalCondition - launchWear * 0.45);
}

export function applyBrakeStop(state: PhysicsState): number {
  const prevRpm = state.rpm;
  state.angularVelocity *= 0.08;
  if (Math.abs(state.angularVelocity) < STOP_OMEGA_THRESHOLD * 2) {
    state.angularVelocity = 0;
  }
  state.rpm = (Math.abs(state.angularVelocity) * 60) / (Math.PI * 2);
  state.temperatureC = Math.max(AMBIENT_TEMP_C, state.temperatureC + prevRpm * 0.0005);
  return prevRpm;
}

export type ThermalStatus = 'cool' | 'warm' | 'hot' | 'critical';

export function getThermalStatus(tempC: number): ThermalStatus {
  if (tempC >= 160) return 'critical';
  if (tempC >= 90) return 'hot';
  if (tempC >= THERMAL_EXPANSION_ONSET_C) return 'warm';
  return 'cool';
}

export interface ThermalFrictionStats {
  bearingSpec: '608' | 'R188';
  bearingDiameterMm: number;
  alphaPerC: number; // Coefficient of linear thermal expansion (1/°C)
  deltaTempC: number;
  expansionMicrons: number; // ΔD = D₀ · α · ΔT in µm
  thermalExpansionPenalty: number; // Coulomb friction multiplier (>= 1.0)
  thermalFrictionPct: number; // Extra rolling friction in %
}

const BEARING_CTE_MAP: Record<string, number> = {
  eq_br_rusted: 11.5e-6, // 52100 / carbon bearing steel
  eq_br_cast_iron: 10.5e-6, // Ductile cast iron
  eq_br_brass: 19.0e-6, // C360 brass
  eq_br_bronze: 17.8e-6, // Phosphor bronze C510
  eq_br_chrome: 11.5e-6, // 52100 chrome steel
  eq_br_copper: 16.5e-6, // Tellurium copper
  eq_br_stainless_440c: 10.3e-6, // 440C martensitic stainless
  eq_br_aluminum: 23.0e-6, // 7075-T6 aluminum
  eq_br_stainless_316l: 16.0e-6, // 316L austenitic stainless
  eq_br_m50_tool: 11.1e-6, // M50 tool steel
  eq_br_nickel_monel: 13.9e-6, // Monel 400 nickel-copper
  eq_br_hybrid: 5.4e-6, // Si3N4 hybrid effective
  eq_br_titanium: 8.6e-6, // Ti-6Al-4V Grade 5
  eq_br_cobalt_chrome: 12.1e-6, // CoCrMo surgical alloy
  eq_br_silver: 18.9e-6, // Silver-plated 52100
  eq_br_inconel: 13.0e-6, // Inconel 718
  eq_br_full_ceramic: 10.0e-6, // Full ZrO2 ceramic
  eq_br_invar: 1.2e-6, // Invar 36 (Fe-36Ni)
  eq_br_gold: 14.2e-6, // 18K gold alloy
  eq_br_tungsten_carbide: 4.5e-6, // WC-Co carbide
  eq_br_platinum: 8.8e-6, // Platinum-Iridium
  eq_br_maglev: 1.2e-6, // Low-CTE maglev core
  eq_br_osmium: 5.1e-6, // Osmium-Iridium
  eq_br_chronos: 1.2e-6, // Experimental vacuum lattice
};

/**
 * Computes material-aware linear thermal expansion (ΔD = D₀ · α · ΔT)
 * and resulting rolling-friction penalty for 608 (22 mm) vs R188 (12.7 mm) bearings.
 */
export function computeThermalFrictionStats(
  state: Pick<PhysicsState, 'temperatureC'>,
  stats: Pick<EffectiveStats, 'equippedBearingId' | 'bearingClass' | 'clearanceStability'>,
): ThermalFrictionStats {
  const is608 =
    stats.equippedBearingId === 'eq_br_rusted' || stats.equippedBearingId === 'eq_br_cast_iron';
  const bearingDiameterMm = is608 ? 22.0 : 12.7;

  // Real-world CTE values (1/°C) keyed by bearing material, falling back to bearingClass
  const alphaPerC =
    BEARING_CTE_MAP[stats.equippedBearingId] ??
    (stats.bearingClass === 'experimental' ? 1.2e-6
      : stats.bearingClass === 'ceramic' ? 5.4e-6
        : stats.bearingClass === 'precision' ? 10.3e-6
          : 11.5e-6);

  const deltaTempC = Math.max(0, state.temperatureC - AMBIENT_TEMP_C);
  const expansionMicrons = bearingDiameterMm * 1000 * alphaPerC * deltaTempC;
  const alphaScale = alphaPerC / 11.5e-6;
  const thermalExpansionPenalty =
    1 + deltaTempC * 0.008 * alphaScale * Math.max(0.08, 1 - stats.clearanceStability);

  return {
    bearingSpec: is608 ? '608' : 'R188',
    bearingDiameterMm,
    alphaPerC,
    deltaTempC,
    expansionMicrons,
    thermalExpansionPenalty,
    thermalFrictionPct: (thermalExpansionPenalty - 1) * 100,
  };
}

/**
 * Applies continuous compressed-air blower torque while held.
 * Ramps RPM past normal hand-flick limits (up to AIR_JET_OVERDRIVE_MULT × maxRpm)
 * at the cost of uncapped bearing heat (balanced by convection + T⁴ radiation) and faster wear.
 */
export function applyAirJetBoost(
  state: PhysicsState,
  stats: EffectiveStats,
  dt: number,
  preferredDir?: 1 | -1,
): { rpmOverdriveRatio: number; isOverheating: boolean } {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  const targetDir: 1 | -1 =
    preferredDir ?? (Math.abs(state.angularVelocity) > 0.5 ? (state.angularVelocity >= 0 ? 1 : -1) : 1);

  const normalMaxOmega = (stats.maxRpm * Math.PI * 2) / 60;
  const overdriveMaxOmega = normalMaxOmega * AIR_JET_OVERDRIVE_MULT;

  if (!state.isSpinning && safeDt > 0) {
    state.currentSpinTime = 0;
    state.currentSpinPeakRpm = 0;
  }

  // Tangential nozzle jet torque ramps briskly at low speed and tapers smoothly into overdrive
  const inertiaScale = Math.max(0.85, Math.pow(stats.inertia / 1.5, 0.28));
  const signedOmega = state.angularVelocity * targetDir;
  const headroom = Math.max(0.28, 1 - Math.max(0, signedOmega) / Math.max(1, overdriveMaxOmega * 1.1));
  const airAccel = (195 * (0.85 + stats.spinTorque * 0.24) * headroom) / inertiaScale;

  let nextOmega = state.angularVelocity + targetDir * airAccel * safeDt;
  nextOmega = clamp(nextOmega, -overdriveMaxOmega, overdriveMaxOmega);

  state.angularVelocity = nextOmega;
  state.rpm = (Math.abs(state.angularVelocity) * 60) / (Math.PI * 2);
  state.direction = state.angularVelocity >= 0 ? 1 : -1;
  state.isSpinning = Math.abs(state.angularVelocity) > STOP_OMEGA_THRESHOLD;
  state.currentSpinPeakRpm = Math.max(state.currentSpinPeakRpm, state.rpm);

  const speedNorm = Math.min(1.85, Math.abs(state.angularVelocity) / Math.max(1, normalMaxOmega));

  // Uncapped rapid heat generation (equilibrates naturally against convective + T⁴ radiative cooling)
  const heatRate = AIR_JET_HEAT_PER_SEC * (0.55 + speedNorm * 0.72) * Math.max(0.35, stats.heatGeneration);
  state.temperatureC = Math.max(AMBIENT_TEMP_C, state.temperatureC + heatRate * safeDt);

  // Significantly faster mechanical & bearing wear under overdrive air blast
  const wearScale = 0.75 + speedNorm * 0.95;
  const bWear = (AIR_JET_BEARING_WEAR_PER_SEC * wearScale) / Math.max(0.4, stats.durability);
  const mWear = (AIR_JET_MECH_WEAR_PER_SEC * wearScale) / Math.max(0.4, stats.durability);
  state.bearingCondition = Math.max(12, state.bearingCondition - bWear * safeDt);
  state.mechanicalCondition = Math.max(20, state.mechanicalCondition - mWear * safeDt);

  return {
    rpmOverdriveRatio: speedNorm,
    isOverheating: state.temperatureC >= 90,
  };
}

/**
 * Completes the active 3-step Soak / Scrub / Dry bearing cleaning cycle:
 * restores 100% bearing & mechanical condition, flushes heat to ambient, and increments service count.
 */
export function applyBearingCleanCompletion(state: PhysicsState, save: SaveDataV1): void {
  state.bearingCondition = 100;
  state.mechanicalCondition = 100;
  state.temperatureC = AMBIENT_TEMP_C;
  save.bearingCondition = 100;
  save.mechanicalCondition = 100;
  save.stats.totalMaintenanceCount += 1;
}

export function getUpgradeCost(node: UpgradeNodeDef, currentLevel: number): number {
  return Math.round(node.baseCost * Math.pow(node.costGrowth, currentLevel));
}

export function isTierNodeUnlocked(
  node: UpgradeNodeDef,
  levelsMap: Record<string, number>,
  save: SaveDataV1,
): boolean {
  if (node.tier <= 1) return true;
  if ((levelsMap[node.id] ?? 0) > 0) return true;
  return save.unlockedTierIds?.includes(node.id) ?? false;
}

export function canUnlockUpgrade(
  node: UpgradeNodeDef,
  levelsMap: Record<string, number>,
  save: SaveDataV1,
): { unlocked: boolean; reason?: string; requiresTierUnlock?: boolean; revUnlockCost?: number } {
  if (node.minPrestige && save.prestigeTier < node.minPrestige) {
    return { unlocked: false, reason: `Requires Prestige Tier ${node.minPrestige}` };
  }
  for (const preId of node.prerequisites) {
    const preLvl = levelsMap[preId] ?? 0;
    if (preLvl <= 0) {
      const preNode = BEARING_UPGRADE_MAP[preId] ?? BODY_UPGRADE_MAP[preId];
      return { unlocked: false, reason: `Requires ${preNode?.name ?? preId}` };
    }
  }
  if (!isTierNodeUnlocked(node, levelsMap, save)) {
    const revUnlockCost = getTierUnlockRevCost(node.tier);
    if (revUnlockCost > 0) {
      return {
        unlocked: false,
        requiresTierUnlock: true,
        revUnlockCost,
        reason: `Unlock Tier ${node.tier} (${formatNum(revUnlockCost)} REV)`,
      };
    }
  }
  return { unlocked: true };
}

export function getBearingUpgradeTotalLevels(save: SaveDataV1): number {
  let sum = 0;
  for (const v of Object.values(save.bearingUpgrades)) sum += v;
  return sum;
}

export function getBodyUpgradeTotalLevels(save: SaveDataV1): number {
  let sum = 0;
  for (const v of Object.values(save.bodyUpgrades)) sum += v;
  return sum;
}

export function getEvolutionTotalStages(save: SaveDataV1): number {
  let sum = 0;
  for (const v of Object.values(save.evolutions)) sum += v;
  return sum;
}

export function getEvolutionCost(evo: EvolutionPathDef, stage: number) {
  const mul = Math.pow(1.9, stage);
  return {
    spinPoints: Math.round(evo.costSpinPoints * mul),
    researchData: Math.round(evo.costResearch * mul),
    materials: Math.round(evo.costMaterials * mul),
    revolutions: getEvolutionRevCost(evo, stage),
    prestigeTokens: evo.costPrestige ? evo.costPrestige * (stage + 1) : 0,
  };
}

export function canUnlockEvolution(evo: EvolutionPathDef, save: SaveDataV1): { unlocked: boolean; reason?: string } {
  if (evo.minPrestige && save.prestigeTier < evo.minPrestige) {
    return { unlocked: false, reason: `Requires Prestige Tier ${evo.minPrestige}` };
  }
  if (evo.minBearingNodes && getBearingUpgradeTotalLevels(save) < evo.minBearingNodes) {
    return { unlocked: false, reason: `Requires ${evo.minBearingNodes} bearing levels` };
  }
  if (evo.minBodyNodes && getBodyUpgradeTotalLevels(save) < evo.minBodyNodes) {
    return { unlocked: false, reason: `Requires ${evo.minBodyNodes} body/weight levels` };
  }
  for (const pre of evo.prerequisites) {
    if ((save.evolutions[pre] ?? 0) <= 0) {
      return { unlocked: false, reason: `Requires ${EVOLUTION_MAP[pre]?.name ?? pre}` };
    }
  }
  return { unlocked: true };
}

export function getEquipmentUpgradeCost(baseCost: number, currentLevel: number): number {
  return Math.round(baseCost * Math.pow(1.85, currentLevel));
}

export function getNextPrestigeTier(save: SaveDataV1) {
  return PRESTIGE_TIERS.find((t) => t.tier === save.prestigeTier + 1) ?? null;
}

export function computePrestigeReward(save: SaveDataV1): number {
  const next = getNextPrestigeTier(save);
  const base = next ? next.tokenRewardBase : Math.max(5, Math.floor(save.prestigeTier * 12));
  const lifetimeBonus = Math.min(12, Math.floor(Math.log10(Math.max(1000, save.stats.lifetimeSpinPoints)) - 3));
  return Math.max(1, base + Math.max(0, lifetimeBonus));
}

export function performPrestigeReset(save: SaveDataV1): SaveDataV1 {
  const nextTier = getNextPrestigeTier(save);
  const reward = computePrestigeReward(save);
  const next: SaveDataV1 = {
    ...save,
    currencies: {
      spinPoints: 0,
      researchData: Math.floor(save.currencies.researchData * 0.25),
      materials: Math.floor(save.currencies.materials * 0.3),
      revolutions: save.currencies.revolutions,
      prestigeTokens: save.currencies.prestigeTokens + reward,
    },
    bearingUpgrades: {},
    bodyUpgrades: {},
    unlockedTierIds: [],
    unlockedMaterials: ['plastic_abs'],
    selectedMaterialId: 'plastic_abs',
    unlockedEquipment: [
      'eq_br_rusted',
      'eq_body_tri_cheap',
      'eq_aw_none',
      'eq_hub_plastic',
      'eq_ow_none',
      'eq_lube_grease',
      'eq_coat_raw',
      'eq_bal_none',
      'eq_stab_none',
      'eq_acc_none',
    ],
    equipmentLevels: {},
    equipped: {
      bearing: 'eq_br_rusted',
      body: 'eq_body_tri_cheap',
      armWeights: 'eq_aw_none',
      centerHub: 'eq_hub_plastic',
      outerWeights: 'eq_ow_none',
      lubricant: 'eq_lube_grease',
      coating: 'eq_coat_raw',
      balanceSystem: 'eq_bal_none',
      stabilizer: 'eq_stab_none',
      accessory: 'eq_acc_none',
    },
    // Evolutions & Research persist partially — endgame prestige keeps momentum meaningful!
    prestigeCount: save.prestigeCount + 1,
    prestigeTier: nextTier ? nextTier.tier : save.prestigeTier,
    bearingCondition: 95,
    mechanicalCondition: 98,
    savedAt: Date.now(),
  };
  return next;
}

export function getMaintenanceCost(save: SaveDataV1): number {
  const wearTotal = (100 - save.bearingCondition) + (100 - save.mechanicalCondition) * 0.6;
  return Math.max(0, Math.round(wearTotal * 0.8 * Math.pow(1.25, save.prestigeTier)));
}

export function evaluateMilestonesAndChallenges(save: SaveDataV1, physics: PhysicsState): {
  newlyClaimedMilestones: string[];
  newlyCompletedChallenges: string[];
} {
  const newlyClaimedMilestones: string[] = [];
  const newlyCompletedChallenges: string[] = [];
  const bearingTotal = getBearingUpgradeTotalLevels(save);
  const bodyTotal = getBodyUpgradeTotalLevels(save);
  const evoTotal = getEvolutionTotalStages(save);

  for (const ms of MILESTONES) {
    if (save.claimedMilestones.includes(ms.id)) continue;
    let value = 0;
    if (ms.checkKey === 'totalSpins') value = save.stats.totalSpins;
    if (ms.checkKey === 'peakRpm') value = Math.max(save.stats.peakRpmEver, physics.rpm);
    if (ms.checkKey === 'longestSpin') value = Math.max(save.stats.longestSpinSec, physics.currentSpinTime);
    if (ms.checkKey === 'bearingLevels') value = bearingTotal;
    if (ms.checkKey === 'bodyLevels') value = bodyTotal;
    if (ms.checkKey === 'evolutions') value = evoTotal;
    if (ms.checkKey === 'prestigeCount') value = save.prestigeCount;
    if (value >= ms.threshold) {
      save.claimedMilestones.push(ms.id);
      save.currencies[ms.rewardCurrency] += ms.rewardAmount;
      newlyClaimedMilestones.push(ms.name);
    }
  }

  for (const ch of CHALLENGES) {
    if (save.completedChallenges.includes(ch.id)) continue;
    let met = false;
    if (ch.targetType === 'duration') met = Math.max(save.stats.longestSpinSec, physics.currentSpinTime) >= ch.targetValue;
    if (ch.targetType === 'rpm') met = Math.max(save.stats.peakRpmEver, physics.rpm) >= ch.targetValue;
    if (ch.targetType === 'stability') met = physics.rpm >= 1000 && physics.stability >= ch.targetValue;
    if (ch.targetType === 'spins') met = save.stats.totalSpins >= ch.targetValue;
    if (met) {
      save.completedChallenges.push(ch.id);
      save.currencies.prestigeTokens += ch.rewardTokens;
      save.currencies.materials += ch.rewardMaterials;
      newlyCompletedChallenges.push(ch.name);
    }
  }

  return { newlyClaimedMilestones, newlyCompletedChallenges };
}

export function getContentCounts() {
  return {
    bearingUpgrades: BEARING_UPGRADES.length,
    bodyUpgrades: BODY_UPGRADES.length,
    equipmentItems: EQUIPMENT_ITEMS.length,
    evolutions: EVOLUTIONS.length,
    researchNodes: RESEARCH_NODES.length,
    prestigeTiers: PRESTIGE_TIERS.length,
    prestigeUpgrades: PRESTIGE_UPGRADES.length,
  };
}

export function formatNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (abs >= 1e4) return (n / 1e3).toFixed(1) + 'K';
  if (abs >= 100) return Math.round(n).toLocaleString();
  if (abs >= 10) return n.toFixed(1);
  return n.toFixed(abs === 0 ? 0 : 1);
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0.0s';
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  if (m < 60) return `${m}m ${String(s).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}

export function getCurrencyLabel(key: CurrencyKey): string {
  switch (key) {
    case 'spinPoints': return 'SP';
    case 'researchData': return 'RD';
    case 'materials': return 'MAT';
    case 'revolutions': return 'REV';
    case 'prestigeTokens': return 'PT';
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function formatEffectSummary(eff: StatEffect): string[] {
  const parts: string[] = [];
  if (eff.frictionMul !== undefined && eff.frictionMul !== 1) {
    const pct = Math.round((eff.frictionMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% friction`);
  }
  if (eff.viscousDragMul !== undefined && eff.viscousDragMul !== 1) {
    const pct = Math.round((eff.viscousDragMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% viscous drag`);
  }
  if (eff.aeroDragMul !== undefined && eff.aeroDragMul !== 1) {
    const pct = Math.round((eff.aeroDragMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% air drag`);
  }
  if (eff.inertiaAdd) parts.push(`${eff.inertiaAdd > 0 ? '+' : ''}${eff.inertiaAdd.toFixed(2)} inertia`);
  if (eff.inertiaMul !== undefined && eff.inertiaMul !== 1) {
    const pct = Math.round((eff.inertiaMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% inertia`);
  }
  if (eff.massAdd) parts.push(`${eff.massAdd > 0 ? '+' : ''}${eff.massAdd}g mass`);
  if (eff.stabilityAdd) parts.push(`${eff.stabilityAdd > 0 ? '+' : ''}${eff.stabilityAdd.toFixed(1)} stability`);
  if (eff.imbalanceMul !== undefined && eff.imbalanceMul !== 1) {
    const pct = Math.round((eff.imbalanceMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% imbalance`);
  }
  if (eff.vibrationMul !== undefined && eff.vibrationMul !== 1) {
    const pct = Math.round((eff.vibrationMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% vibration`);
  }
  if (eff.thermalDissipationMul !== undefined && eff.thermalDissipationMul !== 1) {
    const pct = Math.round((eff.thermalDissipationMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% cooling`);
  }
  if (eff.heatGenMul !== undefined && eff.heatGenMul !== 1) {
    const pct = Math.round((eff.heatGenMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% heat`);
  }
  if (eff.durabilityMul !== undefined && eff.durabilityMul !== 1) {
    const pct = Math.round((eff.durabilityMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% durability`);
  }
  if (eff.spinTorqueMul !== undefined && eff.spinTorqueMul !== 1) {
    const pct = Math.round((eff.spinTorqueMul - 1) * 100);
    parts.push(`${pct > 0 ? '+' : ''}${pct}% flick torque`);
  }
  if (eff.maxRpmBonus) parts.push(`+${eff.maxRpmBonus} max RPM`);
  if (eff.spinPointMul !== undefined && eff.spinPointMul !== 1) {
    const pct = Math.round((eff.spinPointMul - 1) * 100);
    parts.push(`+${pct}% SP`);
  }
  if (eff.researchMul !== undefined && eff.researchMul !== 1) {
    const pct = Math.round((eff.researchMul - 1) * 100);
    parts.push(`+${pct}% RD`);
  }
  if (eff.materialMul !== undefined && eff.materialMul !== 1) {
    const pct = Math.round((eff.materialMul - 1) * 100);
    parts.push(`+${pct}% MAT`);
  }
  if (eff.autoRepairPerSec) parts.push(`+${eff.autoRepairPerSec.toFixed(2)}%/s repair`);
  if (eff.acousticClarity) parts.push(`${eff.acousticClarity > 0 ? '+' : ''}${Math.round(eff.acousticClarity * 100)}% tone`);
  if (eff.clearanceStability) parts.push(`+${Math.round(eff.clearanceStability * 100)}% thermal lock`);
  return parts;
}

export interface BulkActionResult {
  purchases: number;
  highestTier: number;
  topName: string | null;
  topId?: string | null;
  topFamilyId?: string | null;
}

export function buyAllNodesHighestTierFirst(
  save: SaveDataV1,
  mode: 'bearings' | 'body',
  action: 'buy' | 'upgrade',
): BulkActionResult {
  const nodes = mode === 'bearings' ? BEARING_UPGRADES : BODY_UPGRADES;
  const levelsMap = mode === 'bearings' ? save.bearingUpgrades : save.bodyUpgrades;

  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;
  let topFamilyId: string | null = null;

  for (let iter = 0; iter < 5000; iter++) {
    let best: { node: UpgradeNodeDef; lvl: number; cost: number } | null = null;
    for (const node of nodes) {
      const lvl = levelsMap[node.id] ?? 0;
      if (action === 'buy' && lvl !== 0) continue;
      if (action === 'upgrade' && lvl === 0) continue;
      if (node.maxLevel > 0 && lvl >= node.maxLevel) continue;
      if (!canUnlockUpgrade(node, levelsMap, save).unlocked) continue;
      const cost = getUpgradeCost(node, lvl);
      if (save.currencies[node.costCurrency] < cost) continue;

      if (
        !best ||
        node.tier > best.node.tier ||
        (node.tier === best.node.tier && cost > best.cost) ||
        (node.tier === best.node.tier && cost === best.cost && node.id.localeCompare(best.node.id) < 0)
      ) {
        best = { node, lvl, cost };
      }
    }

    if (!best) break;
    save.currencies[best.node.costCurrency] -= best.cost;
    levelsMap[best.node.id] = best.lvl + 1;
    purchases += 1;
    if (best.node.tier >= highestTier) {
      highestTier = best.node.tier;
      topName = best.node.name;
      topId = best.node.id;
      topFamilyId = best.node.familyId;
    }
  }

  return { purchases, highestTier, topName, topId, topFamilyId };
}

export function buyAllMaterialsHighestTierFirst(save: SaveDataV1): BulkActionResult {
  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;

  const sorted = [...MATERIALS].sort((a, b) => b.tier - a.tier || b.unlockCost - a.unlockCost);
  for (const mat of sorted) {
    if (save.unlockedMaterials.includes(mat.id)) continue;
    const reqs = getMaterialManufacturingReqs(mat);
    if (reqs.researchId && !save.research.includes(reqs.researchId)) continue;
    if (save.currencies[mat.costCurrency] < mat.unlockCost) continue;
    if (save.currencies.revolutions < reqs.revCost) continue;
    save.currencies[mat.costCurrency] -= mat.unlockCost;
    if (reqs.revCost > 0) save.currencies.revolutions -= reqs.revCost;
    save.unlockedMaterials.push(mat.id);
    purchases += 1;
    if (mat.tier > highestTier) {
      highestTier = mat.tier;
      topName = mat.name;
      topId = mat.id;
      save.selectedMaterialId = mat.id;
    }
  }

  return { purchases, highestTier, topName, topId };
}

export function buyAllEquipmentHighestTierFirst(
  save: SaveDataV1,
  action: 'buy' | 'upgrade',
): BulkActionResult {
  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;
  let topFamilyId: string | null = null;

  if (action === 'buy') {
    const sorted = [...EQUIPMENT_ITEMS].sort((a, b) => b.quality - a.quality || b.unlockCost - a.unlockCost);
    for (const item of sorted) {
      if (save.unlockedEquipment.includes(item.id)) continue;
      if (item.minPrestige && save.prestigeTier < item.minPrestige) continue;
      const reqs = getEquipmentManufacturingReqs(item);
      if (reqs.researchId && !save.research.includes(reqs.researchId)) continue;
      if (save.currencies[item.costCurrency] < item.unlockCost) continue;
      if (save.currencies.revolutions < reqs.revCost) continue;
      save.currencies[item.costCurrency] -= item.unlockCost;
      if (reqs.revCost > 0) save.currencies.revolutions -= reqs.revCost;
      save.unlockedEquipment.push(item.id);
      const currentId = save.equipped[item.slot];
      const currentQuality = currentId ? (EQUIPMENT_MAP[currentId]?.quality ?? 0) : 0;
      if (item.quality >= currentQuality) {
        save.equipped[item.slot] = item.id;
      }
      purchases += 1;
      if (item.quality >= highestTier) {
        highestTier = item.quality;
        topName = item.name;
        topId = item.id;
        topFamilyId = item.slot;
      }
    }
    return { purchases, highestTier, topName, topId, topFamilyId };
  }

  for (let iter = 0; iter < 5000; iter++) {
    let best: { item: (typeof EQUIPMENT_ITEMS)[number]; lvl: number; cost: number; equipped: boolean } | null = null;
    for (const item of EQUIPMENT_ITEMS) {
      if (!save.unlockedEquipment.includes(item.id)) continue;
      const lvl = save.equipmentLevels[item.id] ?? 0;
      if (lvl >= item.maxUpgradeLevel) continue;
      const cost = getEquipmentUpgradeCost(item.upgradeBaseCost, lvl);
      if (save.currencies.spinPoints < cost) continue;
      const equipped = save.equipped[item.slot] === item.id;

      if (
        !best ||
        item.quality > best.item.quality ||
        (item.quality === best.item.quality && equipped && !best.equipped) ||
        (item.quality === best.item.quality && equipped === best.equipped && item.upgradeBaseCost > best.item.upgradeBaseCost)
      ) {
        best = { item, lvl, cost, equipped };
      }
    }

    if (!best) break;
    save.currencies.spinPoints -= best.cost;
    save.equipmentLevels[best.item.id] = best.lvl + 1;
    purchases += 1;
    if (best.item.quality >= highestTier) {
      highestTier = best.item.quality;
      topName = best.item.name;
    }
  }

  return { purchases, highestTier, topName };
}

function evolutionTierScore(evo: EvolutionPathDef): number {
  return evo.costSpinPoints + evo.costResearch * 10 + evo.costMaterials * 25 + (evo.costPrestige ?? 0) * 50000;
}

export function buyAllEvolutionsHighestTierFirst(
  save: SaveDataV1,
  action: 'buy' | 'upgrade',
): BulkActionResult {
  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;
  let topFamilyId: string | null = null;

  for (let iter = 0; iter < 1000; iter++) {
    let best: { evo: EvolutionPathDef; stage: number; score: number; cost: ReturnType<typeof getEvolutionCost> } | null = null;
    for (const evo of EVOLUTIONS) {
      const stage = save.evolutions[evo.id] ?? 0;
      if (action === 'buy' && stage !== 0) continue;
      if (action === 'upgrade' && stage === 0) continue;
      if (stage >= evo.stages) continue;
      if (!canUnlockEvolution(evo, save).unlocked) continue;
      const cost = getEvolutionCost(evo, stage);
      if (
        save.currencies.spinPoints < cost.spinPoints ||
        save.currencies.researchData < cost.researchData ||
        save.currencies.materials < cost.materials ||
        save.currencies.revolutions < cost.revolutions ||
        save.currencies.prestigeTokens < cost.prestigeTokens
      ) {
        continue;
      }
      const score = evolutionTierScore(evo);
      if (!best || score > best.score) {
        best = { evo, stage, score, cost };
      }
    }

    if (!best) break;
    save.currencies.spinPoints -= best.cost.spinPoints;
    save.currencies.researchData -= best.cost.researchData;
    save.currencies.materials -= best.cost.materials;
    save.currencies.revolutions -= best.cost.revolutions;
    save.currencies.prestigeTokens -= best.cost.prestigeTokens;
    save.evolutions[best.evo.id] = best.stage + 1;
    save.evolutionHistory.unshift({ id: best.evo.id, stage: best.stage + 1, timestamp: Date.now() });
    purchases += 1;
    if (best.score >= highestTier) {
      highestTier = best.score;
      topName = best.evo.name;
      topId = best.evo.id;
      topFamilyId = best.evo.category;
    }
  }

  return { purchases, highestTier, topName, topId, topFamilyId };
}

function cloneSaveForPreview(save: SaveDataV1): SaveDataV1 {
  return {
    ...save,
    currencies: { ...save.currencies },
    bearingUpgrades: { ...save.bearingUpgrades },
    bodyUpgrades: { ...save.bodyUpgrades },
    unlockedTierIds: [...(save.unlockedTierIds ?? [])],
    calibrationLevels: { ...(save.calibrationLevels ?? {}) },
    unlockedTunings: [...(save.unlockedTunings ?? ['tune_balanced'])],
    unlockedMaterials: [...save.unlockedMaterials],
    unlockedEquipment: [...save.unlockedEquipment],
    equipmentLevels: { ...save.equipmentLevels },
    equipped: { ...save.equipped },
    evolutions: { ...save.evolutions },
    research: [...save.research],
    evolutionHistory: [],
  };
}

export function previewBulkCounts(
  save: SaveDataV1,
  tab: 'bearings' | 'body' | 'equipment' | 'evolution',
): { buyCount: number; upgradeCount: number } {
  const buySim = cloneSaveForPreview(save);
  const upgSim = cloneSaveForPreview(save);

  if (tab === 'bearings') {
    return {
      buyCount: buyAllNodesHighestTierFirst(buySim, 'bearings', 'buy').purchases,
      upgradeCount: buyAllNodesHighestTierFirst(upgSim, 'bearings', 'upgrade').purchases,
    };
  }
  if (tab === 'body') {
    const matBought = buyAllMaterialsHighestTierFirst(buySim).purchases;
    const nodeBought = buyAllNodesHighestTierFirst(buySim, 'body', 'buy').purchases;
    return {
      buyCount: matBought + nodeBought,
      upgradeCount: buyAllNodesHighestTierFirst(upgSim, 'body', 'upgrade').purchases,
    };
  }
  if (tab === 'equipment') {
    return {
      buyCount: buyAllEquipmentHighestTierFirst(buySim, 'buy').purchases,
      upgradeCount: buyAllEquipmentHighestTierFirst(upgSim, 'upgrade').purchases,
    };
  }
  return {
    buyCount: buyAllEvolutionsHighestTierFirst(buySim, 'buy').purchases,
    upgradeCount: buyAllEvolutionsHighestTierFirst(upgSim, 'upgrade').purchases,
  };
}

export type UnlockAllCategory = 'bearings' | 'body' | 'equipment' | 'evolution' | 'engineering';

export interface UnlockCategoryPreview {
  hasTierGates: boolean;
  lockedCount: number;
  totalRevCost: number;
  affordableCount: number;
  affordableRevCost: number;
  label: string;
}

function getTierGateNodesForCategory(category: UnlockAllCategory): { nodes: UpgradeNodeDef[]; label: string } | null {
  if (category === 'bearings') return { nodes: BEARING_UPGRADES, label: 'Bearings' };
  if (category === 'body') return { nodes: BODY_UPGRADES, label: 'Body & Weights' };
  return null;
}

/**
 * Previews how many locked tier gates (tier > 1) exist in the active Upgrades category
 * and how many the player's current REV balance can unlock (lowest tier first).
 */
export function previewUnlockCategoryTiers(
  save: SaveDataV1,
  category: UnlockAllCategory,
): UnlockCategoryPreview {
  const info = getTierGateNodesForCategory(category);
  if (!info) {
    const label =
      category === 'equipment' ? 'Equipment'
      : category === 'evolution' ? 'Evolution'
      : 'Engineering';
    return { hasTierGates: false, lockedCount: 0, totalRevCost: 0, affordableCount: 0, affordableRevCost: 0, label };
  }

  const levelsMap = category === 'bearings' ? save.bearingUpgrades : save.bodyUpgrades;
  const locked = info.nodes
    .filter((node) => {
      if (node.tier <= 1) return false;
      if (node.minPrestige && save.prestigeTier < node.minPrestige) return false;
      return !isTierNodeUnlocked(node, levelsMap, save);
    })
    .sort((a, b) => a.tier - b.tier);

  let totalRevCost = 0;
  let remainingRev = Math.max(0, save.currencies.revolutions);
  let affordableCount = 0;
  let affordableRevCost = 0;

  for (const node of locked) {
    const cost = getTierUnlockRevCost(node.tier);
    totalRevCost += cost;
    if (remainingRev >= cost) {
      remainingRev -= cost;
      affordableRevCost += cost;
      affordableCount += 1;
    }
  }

  return {
    hasTierGates: true,
    lockedCount: locked.length,
    totalRevCost,
    affordableCount,
    affordableRevCost,
    label: info.label,
  };
}

/**
 * Unlocks tier gates strictly within the requested Upgrades category (lowest tier first),
 * consuming the exact REV cost required for each tier. Never grants free upgrade levels
 * or unlocks items/materials from other categories.
 */
export function unlockCategoryContent(
  save: SaveDataV1,
  category: UnlockAllCategory,
): { unlockedCount: number; revSpent: number; remainingLocked: number; label: string } {
  const info = getTierGateNodesForCategory(category);
  if (!info) {
    const label =
      category === 'equipment' ? 'Equipment'
      : category === 'evolution' ? 'Evolution'
      : 'Engineering';
    return { unlockedCount: 0, revSpent: 0, remainingLocked: 0, label };
  }

  const levelsMap = category === 'bearings' ? save.bearingUpgrades : save.bodyUpgrades;
  const locked = info.nodes
    .filter((node) => {
      if (node.tier <= 1) return false;
      if (node.minPrestige && save.prestigeTier < node.minPrestige) return false;
      return !isTierNodeUnlocked(node, levelsMap, save);
    })
    .sort((a, b) => a.tier - b.tier);

  const tierSet = new Set<string>(save.unlockedTierIds ?? []);
  let unlockedCount = 0;
  let revSpent = 0;

  for (const node of locked) {
    const cost = getTierUnlockRevCost(node.tier);
    if (save.currencies.revolutions < cost) continue;
    save.currencies.revolutions -= cost;
    revSpent += cost;
    tierSet.add(node.id);
    unlockedCount += 1;
  }

  save.unlockedTierIds = Array.from(tierSet);
  return {
    unlockedCount,
    revSpent,
    remainingLocked: Math.max(0, locked.length - unlockedCount),
    label: info.label,
  };
}

/**
 * Sandbox/test helper that unlocks every category directly without currency consumption.
 * Never wired to player-facing buttons.
 */
export function unlockAllContent(save: SaveDataV1): void {
  const tierSet = new Set<string>(save.unlockedTierIds ?? []);
  for (const node of BEARING_UPGRADES) {
    tierSet.add(node.id);
    if ((save.bearingUpgrades[node.id] ?? 0) < 1) save.bearingUpgrades[node.id] = 1;
  }
  for (const node of BODY_UPGRADES) {
    tierSet.add(node.id);
    if ((save.bodyUpgrades[node.id] ?? 0) < 1) save.bodyUpgrades[node.id] = 1;
  }
  save.unlockedTierIds = Array.from(tierSet);

  const matSet = new Set<string>(save.unlockedMaterials);
  for (const mat of MATERIALS) matSet.add(mat.id);
  save.unlockedMaterials = Array.from(matSet);

  const eqSet = new Set<string>(save.unlockedEquipment);
  for (const item of EQUIPMENT_ITEMS) eqSet.add(item.id);
  save.unlockedEquipment = Array.from(eqSet);

  const now = Date.now();
  for (const evo of EVOLUTIONS) {
    if ((save.evolutions[evo.id] ?? 0) < 1) {
      save.evolutions[evo.id] = 1;
      save.evolutionHistory.unshift({ id: evo.id, stage: 1, timestamp: now });
    }
  }

  const tuneSet = new Set<string>(save.unlockedTunings ?? ['tune_balanced']);
  for (const tune of EXPERIMENTAL_TUNINGS) tuneSet.add(tune.id);
  save.unlockedTunings = Array.from(tuneSet);

  if (!save.calibrationLevels) save.calibrationLevels = {};
  for (const cal of CALIBRATION_ITEMS) {
    if ((save.calibrationLevels[cal.id] ?? 0) < 1) save.calibrationLevels[cal.id] = 1;
  }

  const allResearch = new Set<string>(save.research);
  for (const r of RESEARCH_NODES) allResearch.add(r.id);
  save.research = Array.from(allResearch);
  save.prestigeTier = Math.max(save.prestigeTier, 2);
}

export interface EquipBestResult {
  changedCount: number;
  equipmentChanged: number;
  materialChanged: boolean;
  topName: string | null;
  topEquipmentSlot: (typeof EQUIPMENT_SLOTS)[number]['id'] | null;
}

function getBestUnlockedEquipmentForSlot(
  save: SaveDataV1,
  slot: (typeof EQUIPMENT_SLOTS)[number]['id'],
) {
  const unlockedSet = new Set(save.unlockedEquipment);
  const currentId = save.equipped[slot];
  let best = currentId && unlockedSet.has(currentId) ? EQUIPMENT_MAP[currentId] ?? null : null;
  let bestLevel = best ? (save.equipmentLevels[best.id] ?? 0) : -1;

  for (const item of EQUIPMENT_ITEMS) {
    if (item.slot !== slot || !unlockedSet.has(item.id)) continue;
    const lvl = save.equipmentLevels[item.id] ?? 0;
    if (
      !best ||
      item.quality > best.quality ||
      (item.quality === best.quality && lvl > bestLevel) ||
      (item.quality === best.quality && lvl === bestLevel && item.unlockCost > best.unlockCost)
    ) {
      best = item;
      bestLevel = lvl;
    }
  }
  return best;
}

function getBestUnlockedMaterial(save: SaveDataV1) {
  const unlockedSet = new Set(save.unlockedMaterials);
  let best = unlockedSet.has(save.selectedMaterialId)
    ? getMaterialById(save.selectedMaterialId)
    : null;

  for (const mat of MATERIALS) {
    if (!unlockedSet.has(mat.id)) continue;
    if (
      !best ||
      mat.tier > best.tier ||
      (mat.tier === best.tier && mat.unlockCost > best.unlockCost)
    ) {
      best = mat;
    }
  }
  return best;
}

/**
 * Equips the highest-quality unlocked equipment item in every slot and the highest-tier unlocked
 * body material. Never touches locked items or the player's chosen experimental tuning spec.
 */
export function equipBestLoadout(save: SaveDataV1): EquipBestResult {
  let equipmentChanged = 0;
  let topQuality = -1;
  let topName: string | null = null;
  let topEquipmentSlot: EquipBestResult['topEquipmentSlot'] = null;

  for (const slotDef of EQUIPMENT_SLOTS) {
    const best = getBestUnlockedEquipmentForSlot(save, slotDef.id);
    if (!best) continue;
    if (save.equipped[slotDef.id] !== best.id) {
      save.equipped[slotDef.id] = best.id;
      equipmentChanged += 1;
      if (best.quality > topQuality) {
        topQuality = best.quality;
        topName = best.name;
        topEquipmentSlot = slotDef.id;
      }
    }
  }

  let materialChanged = false;
  const bestMat = getBestUnlockedMaterial(save);
  if (bestMat && save.selectedMaterialId !== bestMat.id) {
    save.selectedMaterialId = bestMat.id;
    materialChanged = true;
    if (!topName) {
      topName = bestMat.name;
    }
  }

  const changedCount = equipmentChanged + (materialChanged ? 1 : 0);
  return {
    changedCount,
    equipmentChanged,
    materialChanged,
    topName,
    topEquipmentSlot,
  };
}

/**
 * Counts how many equipment slots / body material would improve if equipBestLoadout ran now.
 */
export function previewEquipBestCount(save: SaveDataV1): number {
  let count = 0;
  for (const slotDef of EQUIPMENT_SLOTS) {
    const best = getBestUnlockedEquipmentForSlot(save, slotDef.id);
    if (best && save.equipped[slotDef.id] !== best.id) {
      count += 1;
    }
  }
  const bestMat = getBestUnlockedMaterial(save);
  if (bestMat && save.selectedMaterialId !== bestMat.id) {
    count += 1;
  }
  return count;
}


