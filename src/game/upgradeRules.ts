import { BEARING_UPGRADE_MAP } from './data/bearings';
import { BODY_UPGRADE_MAP } from './data/bodyWeights';
import { getTierUnlockRevCost } from './data/engineering';
import { UpgradeNodeDef, SaveDataV1 } from './types';

function formatUpgradeRuleNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${(value / 1e3).toFixed(1)}K`;
  if (abs >= 100) return Math.round(value).toLocaleString('en-US');
  if (abs >= 10) return value.toFixed(1);
  return value.toFixed(abs === 0 ? 0 : 1);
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
        reason: `Unlock Tier ${node.tier} (${formatUpgradeRuleNumber(revUnlockCost)} REV)`,
      };
    }
  }
  return { unlocked: true };
}

export interface UpgradeTierUnlockResult {
  purchased: boolean;
  cost: number;
  revolutions: number;
  unlockedTierIds: string[];
  reason?: string;
}

/** Pure transaction for the explicit REV tier-unlock action. */
export function purchaseUpgradeTierUnlock(
  node: UpgradeNodeDef,
  levelsMap: Record<string, number>,
  save: SaveDataV1,
): UpgradeTierUnlockResult {
  const unlockedTierIds = [...(save.unlockedTierIds ?? [])];
  const revolutions = save.currencies.revolutions;
  const eligibility = canUnlockUpgrade(node, levelsMap, save);
  const cost = eligibility.revUnlockCost ?? getTierUnlockRevCost(node.tier);
  if (eligibility.unlocked) {
    return { purchased: false, cost, revolutions, unlockedTierIds, reason: 'Already unlocked' };
  }
  if (eligibility.requiresTierUnlock !== true) {
    return { purchased: false, cost, revolutions, unlockedTierIds, reason: eligibility.reason };
  }
  if (revolutions < cost) {
    return { purchased: false, cost, revolutions, unlockedTierIds, reason: 'Insufficient Revolutions' };
  }
  if (!unlockedTierIds.includes(node.id)) unlockedTierIds.push(node.id);
  return {
    purchased: true,
    cost,
    revolutions: revolutions - cost,
    unlockedTierIds,
  };
}

export interface UpgradeLevelPurchaseResult {
  purchased: boolean;
  cost: number;
  level: number;
  balance: number;
  levelsMap: Record<string, number>;
  reason?: string;
}

/** Pure single-level purchase transaction shared by bearing and body upgrades. */
export function purchaseUpgradeLevel(
  node: UpgradeNodeDef,
  levelsMap: Record<string, number>,
  save: SaveDataV1,
): UpgradeLevelPurchaseResult {
  const currentLevel = levelsMap[node.id] ?? 0;
  const balance = save.currencies[node.costCurrency];
  const cost = getUpgradeCost(node, currentLevel);
  const nextLevels = { ...levelsMap };
  if (node.maxLevel > 0 && currentLevel >= node.maxLevel) {
    return { purchased: false, cost, level: currentLevel, balance, levelsMap: nextLevels, reason: 'Maxed' };
  }
  const eligibility = canUnlockUpgrade(node, levelsMap, save);
  if (!eligibility.unlocked) {
    return { purchased: false, cost, level: currentLevel, balance, levelsMap: nextLevels, reason: eligibility.reason };
  }
  if (balance < cost) {
    return { purchased: false, cost, level: currentLevel, balance, levelsMap: nextLevels, reason: 'Insufficient Funds' };
  }
  const level = currentLevel + 1;
  nextLevels[node.id] = level;
  return { purchased: true, cost, level, balance: balance - cost, levelsMap: nextLevels };
}
