import type { ResearchNodeDef } from './types';

export interface ResearchRuleSave {
  research: string[];
  prestigeTier: number;
  currencies: { researchData: number };
}

export interface ResearchEligibility {
  unlocked: boolean;
  researched: boolean;
  affordable: boolean;
  reason?: string;
}

export interface ResearchPurchaseResult {
  purchased: boolean;
  research: string[];
  researchData: number;
  eligibility: ResearchEligibility;
}

/** Shared TypeScript reference for research eligibility and purchase rules. */
export function canUnlockResearch(node: ResearchNodeDef, save: ResearchRuleSave): ResearchEligibility {
  if (save.research.includes(node.id)) {
    return { unlocked: false, researched: true, affordable: false, reason: 'Already researched' };
  }
  if (node.minPrestige && save.prestigeTier < node.minPrestige) {
    return { unlocked: false, researched: false, affordable: false, reason: `Requires Prestige Tier ${node.minPrestige}` };
  }
  if (!node.prerequisites.every((id) => save.research.includes(id))) {
    return { unlocked: false, researched: false, affordable: false, reason: 'Requires prior branch research' };
  }
  const affordable = save.currencies.researchData >= node.cost;
  return {
    unlocked: true,
    researched: false,
    affordable,
    ...(affordable ? {} : { reason: 'Insufficient Research Data' }),
  };
}

/** Pure transaction; callers apply the returned save fields to their live save. */
export function purchaseResearch(node: ResearchNodeDef, save: ResearchRuleSave): ResearchPurchaseResult {
  const eligibility = canUnlockResearch(node, save);
  if (!eligibility.unlocked || !eligibility.affordable) {
    return {
      purchased: false,
      research: [...save.research],
      researchData: save.currencies.researchData,
      eligibility,
    };
  }
  const research = [...save.research, node.id];
  const researchData = save.currencies.researchData - node.cost;
  return {
    purchased: true,
    research,
    researchData,
    eligibility: { unlocked: false, researched: true, affordable: false, reason: 'Already researched' },
  };
}
