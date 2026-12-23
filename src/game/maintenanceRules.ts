import type { SaveDataV1 } from './types';

/** Calculate the spin-point cost for restoring both mechanical condition values. */
export function getMaintenanceCost(save: Pick<SaveDataV1, 'bearingCondition' | 'mechanicalCondition' | 'prestigeTier'>): number {
  const wearTotal = (100 - save.bearingCondition) + (100 - save.mechanicalCondition) * 0.6;
  return Math.max(0, Math.round(wearTotal * 0.8 * Math.pow(1.25, save.prestigeTier)));
}

export interface MaintenanceResult {
  purchased: boolean;
  cost: number;
}

/** Apply the save-side portion of maintenance; audio, physics sync and persistence stay in the host. */
export function purchaseMaintenance(save: SaveDataV1): MaintenanceResult {
  const cost = getMaintenanceCost(save);
  if (save.currencies.spinPoints < cost) return { purchased: false, cost };
  save.currencies.spinPoints -= cost;
  save.bearingCondition = 100;
  save.mechanicalCondition = 100;
  save.stats.totalMaintenanceCount += 1;
  return { purchased: true, cost };
}
