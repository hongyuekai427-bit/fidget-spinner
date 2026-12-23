import { PRESTIGE_TIERS } from './data/researchAndPrestige';
import type { SaveDataV1 } from './types';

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


export function getNextPrestigeTier(save: Pick<SaveDataV1, 'prestigeTier'>) {
  return PRESTIGE_TIERS.find((tier) => tier.tier === save.prestigeTier + 1) ?? null;
}

export function computePrestigeReward(save: SaveDataV1): number {
  const next = getNextPrestigeTier(save);
  const base = next ? next.tokenRewardBase : Math.max(5, Math.floor(save.prestigeTier * 12));
  const lifetimeBonus = Math.floor(Math.log10(Math.max(1000, save.stats.lifetimeSpinPoints)) - 3);
  return Math.max(1, base + Math.max(0, lifetimeBonus));
}

/** Pure prestige reset transaction. The host supplies time for deterministic parity. */
export function performPrestigeReset(save: SaveDataV1, nowMs: number): SaveDataV1 {
  const nextTier = getNextPrestigeTier(save);
  const reward = computePrestigeReward(save);
  return {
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
    // Evolutions and research intentionally persist through prestige.
    prestigeCount: save.prestigeCount + 1,
    prestigeTier: nextTier ? nextTier.tier : save.prestigeTier,
    bearingCondition: 95,
    mechanicalCondition: 98,
    savedAt: nowMs,
  };
}
