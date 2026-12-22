import { EquipmentDef, EvolutionPathDef, MaterialDef, StatEffect } from '../types';

export interface CalibrationDef {
  id: string;
  name: string;
  subsystem: 'Balance' | 'Tolerances' | 'Alignment' | 'Clearance' | 'Acoustics';
  description: string;
  baseCostRev: number;
  costGrowth: number;
  maxLevel: number;
  effectPerLevel: StatEffect;
}

export interface ExperimentalTuningDef {
  id: string;
  name: string;
  focus: 'Balanced' | 'Duration' | 'Acceleration' | 'Stability';
  description: string;
  tradeoff?: string;
  unlockCostRev: number;
  requiresResearchId?: string;
  effect: StatEffect;
}

export const CALIBRATION_ITEMS: CalibrationDef[] = [
  {
    id: 'cal_dynamic_balance',
    name: 'Dynamic Balance Trim',
    subsystem: 'Balance',
    description: 'Micro-balances opposing arm mass centers using laser runout telemetry.',
    baseCostRev: 20,
    costGrowth: 1.65,
    maxLevel: 10,
    effectPerLevel: { imbalanceMul: 0.9, vibrationMul: 0.92, stabilityAdd: 1.8 },
  },
  {
    id: 'cal_race_concentricity',
    name: 'Raceway Concentricity',
    subsystem: 'Tolerances',
    description: 'Trues inner and outer bearing groove centers to sub-micron circularity.',
    baseCostRev: 25,
    costGrowth: 1.7,
    maxLevel: 10,
    effectPerLevel: { frictionMul: 0.94, viscousDragMul: 0.95, efficiencyBonus: 0.008 },
  },
  {
    id: 'cal_axial_preload',
    name: 'Axial Preload Alignment',
    subsystem: 'Alignment',
    description: 'Equalizes axial bearing pressure to eliminate chatter during high-speed coasts.',
    baseCostRev: 22,
    costGrowth: 1.65,
    maxLevel: 10,
    effectPerLevel: { stabilityAdd: 2.0, durabilityMul: 1.09, vibrationMul: 0.94 },
  },
  {
    id: 'cal_thermal_clearance',
    name: 'Thermal Clearance Shims',
    subsystem: 'Clearance',
    description: 'Shims C3/C4 radial play to hold consistent drag across rising temperatures.',
    baseCostRev: 30,
    costGrowth: 1.72,
    maxLevel: 10,
    effectPerLevel: { clearanceStability: 0.045, thermalDissipationMul: 1.08, heatGenMul: 0.95 },
  },
  {
    id: 'cal_acoustic_blueprinting',
    name: 'Harmonic Blueprinting',
    subsystem: 'Acoustics',
    description: 'Matches ball spacing and race finish for purer resonant tone and higher safe RPM.',
    baseCostRev: 28,
    costGrowth: 1.68,
    maxLevel: 10,
    effectPerLevel: { acousticClarity: 0.08, maxRpmBonus: 180, researchMul: 1.06 },
  },
];

export const CALIBRATION_MAP: Record<string, CalibrationDef> = Object.fromEntries(
  CALIBRATION_ITEMS.map((c) => [c.id, c]),
);

export const EXPERIMENTAL_TUNINGS: ExperimentalTuningDef[] = [
  {
    id: 'tune_balanced',
    name: 'Standard Lab Spec',
    focus: 'Balanced',
    description: 'Neutral factory calibration with no artificial tradeoffs.',
    unlockCostRev: 0,
    effect: {},
  },
  {
    id: 'tune_endurance',
    name: 'Marathon Coast Spec',
    focus: 'Duration',
    description: 'Minimal preload and ultra-light contact film tuned for maximum spin duration.',
    tradeoff: '-10% flick torque.',
    unlockCostRev: 120,
    effect: { frictionMul: 0.78, viscousDragMul: 0.8, heatGenMul: 0.74, spinTorqueMul: 0.9 },
  },
  {
    id: 'tune_acceleration',
    name: 'High-Torque Impulse Spec',
    focus: 'Acceleration',
    description: 'Stiffened launch geometry maximizing initial angular velocity and RPM ceiling.',
    tradeoff: '+25% heat generation, -14% durability.',
    unlockCostRev: 140,
    effect: { spinTorqueMul: 1.45, maxRpmBonus: 1800, heatGenMul: 1.25, durabilityMul: 0.86 },
  },
  {
    id: 'tune_stability',
    name: 'Zero-Wobble Reference Spec',
    focus: 'Stability',
    description: 'Heavy axial damping and symmetric balancing for razor-quiet S+ quality spins.',
    tradeoff: '-6% inertia.',
    unlockCostRev: 130,
    effect: { stabilityAdd: 16, imbalanceMul: 0.62, vibrationMul: 0.6, inertiaMul: 0.94 },
  },
  {
    id: 'tune_cryo_coast',
    name: 'Cryo-Damped Endurance',
    focus: 'Duration',
    description: 'Experimental ultra-low hysteresis configuration for marathon multi-minute runs.',
    tradeoff: '-16% flick torque.',
    unlockCostRev: 950,
    requiresResearchId: 'res_tri_3',
    effect: { frictionMul: 0.62, viscousDragMul: 0.64, aeroDragMul: 0.84, thermalDissipationMul: 1.6, spinTorqueMul: 0.84 },
  },
  {
    id: 'tune_overdrive',
    name: 'Overdrive REV Burst',
    focus: 'Acceleration',
    description: 'Aggressive RPM ceiling override built to rack up revolutions rapidly.',
    tradeoff: '+45% heat generation, -24% durability.',
    unlockCostRev: 1200,
    requiresResearchId: 'res_aer_3',
    effect: { spinTorqueMul: 1.85, maxRpmBonus: 3600, spinPointMul: 1.25, heatGenMul: 1.45, durabilityMul: 0.76 },
  },
];

export const EXPERIMENTAL_TUNING_MAP: Record<string, ExperimentalTuningDef> = Object.fromEntries(
  EXPERIMENTAL_TUNINGS.map((t) => [t.id, t]),
);

export function getCalibrationCostRev(def: CalibrationDef, currentLevel: number): number {
  return Math.round(def.baseCostRev * Math.pow(def.costGrowth, currentLevel));
}

/**
 * REV cost to unlock a sub-component upgrade tier node independently.
 * Tier 1 nodes are always unlocked (Spin Points only) so ordinary upgrades stay accessible.
 */
export function getTierUnlockRevCost(tier: number): number {
  if (tier <= 1) return 0;
  const table: Record<number, number> = {
    2: 15,
    3: 45,
    4: 120,
    5: 280,
    6: 650,
    7: 1500,
    8: 3500,
    9: 8000,
    10: 18000,
  };
  return table[tier] ?? Math.round(18000 * Math.pow(2.2, tier - 10));
}

/**
 * REV cost required to evolve a component into its next evolutionary stage.
 */
export function getEvolutionRevCost(evo: EvolutionPathDef, stage: number): number {
  if (evo.costRevolutions !== undefined) {
    return Math.round(evo.costRevolutions * Math.pow(1.85, stage));
  }
  const base = Math.max(25, Math.min(4500, Math.round(Math.pow(Math.max(100, evo.costSpinPoints), 0.52) * 1.4)));
  return Math.round(base * Math.pow(1.75, stage));
}

export interface ManufacturingReqs {
  revCost: number;
  researchId?: string;
}

/**
 * Manufacturing requirements for crafting advanced Equipment items.
 * Ordinary salvage & standard items remain Spin-Points-only with no REV or research gate.
 */
export function getEquipmentManufacturingReqs(item: EquipmentDef): ManufacturingReqs {
  if (item.rarity === 'salvage' || item.rarity === 'standard') {
    return { revCost: 0 };
  }
  if (item.rarity === 'precision') {
    return { revCost: 60 };
  }
  if (item.rarity === 'masterwork') {
    const researchId =
      item.slot === 'bearing' || item.slot === 'lubricant' ? 'res_tri_2'
      : item.slot === 'body' || item.slot === 'coating' ? 'res_met_2'
      : item.slot === 'outerWeights' || item.slot === 'armWeights' ? 'res_aer_2'
      : undefined;
    return { revCost: 240, researchId };
  }
  if (item.rarity === 'experimental') {
    const researchId =
      item.slot === 'bearing' || item.slot === 'lubricant' ? 'res_tri_3'
      : item.slot === 'body' || item.slot === 'coating' ? 'res_met_3'
      : 'res_qnt_1';
    return { revCost: 900, researchId };
  }
  // singular
  const researchId =
    item.slot === 'bearing' ? 'res_tri_5'
    : item.slot === 'body' ? 'res_met_5'
    : 'res_qnt_3';
  return { revCost: 3200, researchId };
}

/**
 * Manufacturing requirements for advanced body materials.
 * Tiers 1-3 remain SP-only with no REV gate.
 */
export function getMaterialManufacturingReqs(mat: MaterialDef): ManufacturingReqs {
  switch (mat.tier) {
    case 1:
    case 2:
    case 3:
      return { revCost: 0 };
    case 4:
      return { revCost: 40 };
    case 5:
      return { revCost: 90 };
    case 6:
      return { revCost: 180 };
    case 7:
      return { revCost: 360, researchId: 'res_met_2' };
    case 8:
      return { revCost: 700, researchId: 'res_met_3' };
    case 9:
      return { revCost: 1300, researchId: 'res_met_3' };
    case 10:
      return { revCost: 2200, researchId: 'res_met_4' };
    case 11:
      return { revCost: 3800, researchId: 'res_met_5' };
    default:
      return { revCost: 6500, researchId: 'res_met_5' };
  }
}
