import type { EquipmentDef } from './types';

export interface EquipmentUpgradeRuleSave {
  spinPoints: number;
  unlockedEquipment: string[];
  equipmentLevels: Record<string, number>;
}

export interface EquipmentUpgradeEligibility {
  unlocked: boolean;
  maxed: boolean;
  affordable: boolean;
  cost: number;
  reason?: string;
}

export interface EquipmentUpgradePurchase {
  purchased: boolean;
  spinPoints: number;
  equipmentLevels: Record<string, number>;
  eligibility: EquipmentUpgradeEligibility;
}

type EquipmentUpgradeNode = Pick<EquipmentDef, 'id' | 'maxUpgradeLevel' | 'upgradeBaseCost'>;

export function getEquipmentUpgradeCost(baseCost: number, currentLevel: number): number {
  return Math.round(baseCost * Math.pow(1.85, currentLevel));
}

export function canUpgradeEquipment(
  node: EquipmentUpgradeNode,
  save: EquipmentUpgradeRuleSave,
): EquipmentUpgradeEligibility {
  const level = save.equipmentLevels[node.id] ?? 0;
  const cost = getEquipmentUpgradeCost(node.upgradeBaseCost, level);
  const unlocked = save.unlockedEquipment.includes(node.id);
  const maxed = level >= node.maxUpgradeLevel;
  const affordable = save.spinPoints >= cost;
  const reason = !unlocked
    ? 'Equipment not manufactured'
    : maxed
      ? 'Maxed'
      : !affordable
        ? 'Insufficient Spin Points'
        : undefined;
  return { unlocked, maxed, affordable, cost, ...(reason ? { reason } : {}) };
}

export function purchaseEquipmentUpgrade(
  node: EquipmentUpgradeNode,
  save: EquipmentUpgradeRuleSave,
): EquipmentUpgradePurchase {
  const eligibility = canUpgradeEquipment(node, save);
  if (!eligibility.unlocked || eligibility.maxed || !eligibility.affordable) {
    return { purchased: false, spinPoints: save.spinPoints, equipmentLevels: { ...save.equipmentLevels }, eligibility };
  }
  const level = save.equipmentLevels[node.id] ?? 0;
  const spinPoints = save.spinPoints - eligibility.cost;
  const equipmentLevels = { ...save.equipmentLevels, [node.id]: level + 1 };
  return {
    purchased: true,
    spinPoints,
    equipmentLevels,
    eligibility: canUpgradeEquipment(node, { ...save, spinPoints, equipmentLevels }),
  };
}
