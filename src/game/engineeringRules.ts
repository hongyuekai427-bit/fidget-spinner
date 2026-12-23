import type { SaveDataV1 } from './types';

export interface CalibrationPurchaseResult { purchased: boolean; cost: number; level: number }
export interface TuningPurchaseResult { purchased: boolean; cost: number }

export function getCalibrationCostRev(baseCostRev: number, costGrowth: number, currentLevel: number): number {
  return Math.round(baseCostRev * Math.pow(costGrowth, currentLevel));
}

export function purchaseCalibration(
  save: SaveDataV1,
  id: string,
  baseCostRev: number,
  costGrowth: number,
  maxLevel: number,
): CalibrationPurchaseResult {
  const levels = save.calibrationLevels ?? (save.calibrationLevels = {});
  const level = levels[id] ?? 0;
  const cost = getCalibrationCostRev(baseCostRev, costGrowth, level);
  if (level >= maxLevel || save.currencies.revolutions < cost) return { purchased: false, cost, level };
  save.currencies.revolutions -= cost;
  levels[id] = level + 1;
  return { purchased: true, cost, level: level + 1 };
}

export function unlockExperimentalTuning(
  save: SaveDataV1,
  id: string,
  unlockCostRev: number,
  requiresResearchId?: string,
): TuningPurchaseResult {
  if (!save.unlockedTunings) save.unlockedTunings = ['tune_balanced'];
  if (save.unlockedTunings.includes(id)) return { purchased: false, cost: unlockCostRev };
  if (requiresResearchId && !save.research.includes(requiresResearchId)) return { purchased: false, cost: unlockCostRev };
  if (save.currencies.revolutions < unlockCostRev) return { purchased: false, cost: unlockCostRev };
  save.currencies.revolutions -= unlockCostRev;
  save.unlockedTunings.push(id);
  save.activeTuningId = id;
  return { purchased: true, cost: unlockCostRev };
}

export function selectExperimentalTuning(save: SaveDataV1, id: string): boolean {
  if (id !== 'tune_balanced' && !save.unlockedTunings?.includes(id)) return false;
  save.activeTuningId = id;
  return true;
}
