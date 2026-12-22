import type { PrestigeUpgradeDef } from './types';

export interface PrestigeUpgradeRuleSave {
  prestigeTier: number;
  prestigeTokens: number;
  prestigeUpgrades: Record<string, number>;
}

export interface PrestigeUpgradeEligibility {
  unlocked: boolean;
  maxed: boolean;
  affordable: boolean;
  cost: number;
  reason?: string;
}

export interface PrestigeUpgradePurchase {
  purchased: boolean;
  prestigeTokens: number;
  prestigeUpgrades: Record<string, number>;
  eligibility: PrestigeUpgradeEligibility;
}

/** Shared TypeScript reference rules used by the UI and Rust differential tests. */
export function getPrestigeUpgradeCost(node: PrestigeUpgradeDef, currentLevel: number): number {
  return Math.round(node.baseCost * Math.pow(node.costGrowth, currentLevel));
}

/** Validation order matches the original App.tsx purchase handler. */
export function canPurchasePrestigeUpgrade(
  node: PrestigeUpgradeDef,
  save: PrestigeUpgradeRuleSave,
): PrestigeUpgradeEligibility {
  const level = save.prestigeUpgrades[node.id] ?? 0;
  const cost = getPrestigeUpgradeCost(node, level);
  if (save.prestigeTier < node.minPrestigeTier) {
    return { unlocked: false, maxed: false, affordable: false, cost, reason: `Requires Prestige Tier ${node.minPrestigeTier}` };
  }
  if (level >= node.maxLevel) {
    return { unlocked: true, maxed: true, affordable: false, cost, reason: 'Maxed' };
  }
  if (save.prestigeTokens < cost) {
    return { unlocked: true, maxed: false, affordable: false, cost, reason: 'Insufficient Prestige Tokens' };
  }
  return { unlocked: true, maxed: false, affordable: true, cost };
}

export function purchasePrestigeUpgrade(
  node: PrestigeUpgradeDef,
  save: PrestigeUpgradeRuleSave,
): PrestigeUpgradePurchase {
  const eligibility = canPurchasePrestigeUpgrade(node, save);
  if (!eligibility.unlocked || eligibility.maxed || !eligibility.affordable) {
    return { purchased: false, prestigeTokens: save.prestigeTokens, prestigeUpgrades: { ...save.prestigeUpgrades }, eligibility };
  }
  const level = save.prestigeUpgrades[node.id] ?? 0;
  const prestigeTokens = save.prestigeTokens - eligibility.cost;
  const prestigeUpgrades = { ...save.prestigeUpgrades, [node.id]: level + 1 };
  return {
    purchased: true,
    prestigeTokens,
    prestigeUpgrades,
    eligibility: canPurchasePrestigeUpgrade(node, { ...save, prestigeTokens, prestigeUpgrades }),
  };
}
