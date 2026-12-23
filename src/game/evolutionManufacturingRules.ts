import { getEvolutionRevCost } from './data/engineering';
import { EVOLUTIONS } from './data/evolutions';
import type { EvolutionPathDef, SaveDataV1 } from './types';

export type EvolutionManufacturingSave = Pick<SaveDataV1,
  'currencies' | 'evolutions' | 'evolutionHistory' | 'prestigeTier' | 'bearingUpgrades' | 'bodyUpgrades'
>;

export interface BulkEvolutionManufacturingResult {
  purchases: number;
  highestTier: number;
  topName: string | null;
  topId: string | null;
  topFamilyId: string | null;
}

function totalLevels(levels: Record<string, number>): number {
  let sum = 0;
  for (const value of Object.values(levels)) sum += value;
  return sum;
}

function canUnlockEvolution(evo: EvolutionPathDef, save: EvolutionManufacturingSave): boolean {
  if (evo.minPrestige && save.prestigeTier < evo.minPrestige) return false;
  if (evo.minBearingNodes && totalLevels(save.bearingUpgrades) < evo.minBearingNodes) return false;
  if (evo.minBodyNodes && totalLevels(save.bodyUpgrades) < evo.minBodyNodes) return false;
  return evo.prerequisites.every((id) => (save.evolutions[id] ?? 0) > 0);
}

function getCost(evo: EvolutionPathDef, stage: number) {
  const multiplier = Math.pow(1.9, stage);
  return {
    spinPoints: Math.round(evo.costSpinPoints * multiplier),
    researchData: Math.round(evo.costResearch * multiplier),
    materials: Math.round(evo.costMaterials * multiplier),
    revolutions: getEvolutionRevCost(evo, stage),
    prestigeTokens: evo.costPrestige ? evo.costPrestige * (stage + 1) : 0,
  };
}

type EvolutionCost = ReturnType<typeof getCost>;
interface EvolutionPurchaseEvaluation { cost: EvolutionCost; eligible: boolean; affordable: boolean }

function evaluateEvolutionPurchase(evo: EvolutionPathDef, save: EvolutionManufacturingSave, stage: number): EvolutionPurchaseEvaluation {
  const cost = getCost(evo, stage);
  return {
    cost,
    eligible: stage < evo.stages && canUnlockEvolution(evo, save),
    affordable: save.currencies.spinPoints >= cost.spinPoints
      && save.currencies.researchData >= cost.researchData
      && save.currencies.materials >= cost.materials
      && save.currencies.revolutions >= cost.revolutions
      && save.currencies.prestigeTokens >= cost.prestigeTokens,
  };
}

function applyEvolutionPurchase(save: EvolutionManufacturingSave, evo: EvolutionPathDef, stage: number, cost: EvolutionCost, nowMs: number): void {
  save.currencies.spinPoints -= cost.spinPoints;
  save.currencies.researchData -= cost.researchData;
  save.currencies.materials -= cost.materials;
  save.currencies.revolutions -= cost.revolutions;
  save.currencies.prestigeTokens -= cost.prestigeTokens;
  save.evolutions[evo.id] = stage + 1;
  save.evolutionHistory.unshift({ id: evo.id, stage: stage + 1, timestamp: nowMs });
}

function tierScore(evo: EvolutionPathDef): number {
  return evo.costSpinPoints + evo.costResearch * 10 + evo.costMaterials * 25 + (evo.costPrestige ?? 0) * 50000;
}

/** Mirrors the existing highest-score-first bulk evolution action. Host effects stay in App. */
export function buyAllEvolutionsHighestTierFirst(
  save: EvolutionManufacturingSave,
  action: 'buy' | 'upgrade',
  nowMs = Date.now(),
): BulkEvolutionManufacturingResult {
  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;
  let topFamilyId: string | null = null;

  for (let iter = 0; iter < 1000; iter++) {
    let best: { evo: EvolutionPathDef; stage: number; score: number; cost: ReturnType<typeof getCost> } | null = null;
    for (const evo of EVOLUTIONS) {
      const stage = save.evolutions[evo.id] ?? 0;
      if (action === 'buy' && stage !== 0) continue;
      if (action === 'upgrade' && stage === 0) continue;
      const evaluation = evaluateEvolutionPurchase(evo, save, stage);
      if (!evaluation.eligible || !evaluation.affordable) continue;
      const cost = evaluation.cost;
      const score = tierScore(evo);
      if (!best || score > best.score) best = { evo, stage, score, cost };
    }
    if (!best) break;

    applyEvolutionPurchase(save, best.evo, best.stage, best.cost, nowMs);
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

export interface EvolutionPurchaseResult {
  purchased: boolean;
  stage: number;
  cost: ReturnType<typeof getCost> | null;
}

/** Performs one evolution purchase; presentation and persistence remain host responsibilities. */
export function purchaseEvolution(
  save: EvolutionManufacturingSave,
  evoId: string,
  nowMs = Date.now(),
): EvolutionPurchaseResult {
  const evo = EVOLUTIONS.find((item) => item.id === evoId);
  if (!evo) return { purchased: false, stage: 0, cost: null };
  const stage = save.evolutions[evoId] ?? 0;
  const evaluation = evaluateEvolutionPurchase(evo, save, stage);
  if (!evaluation.eligible) return { purchased: false, stage, cost: null };
  const cost = evaluation.cost;
  if (!evaluation.affordable) return { purchased: false, stage, cost };
  applyEvolutionPurchase(save, evo, stage, cost, nowMs);
  return { purchased: true, stage: stage + 1, cost };
}
