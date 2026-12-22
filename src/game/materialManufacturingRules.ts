import { getMaterialManufacturingReqs } from './data/engineering';
import { MATERIALS } from './data/materials';
import type { MaterialDef, SaveDataV1 } from './types';

export type MaterialManufacturingSave = Pick<SaveDataV1,
  'currencies' | 'research' | 'unlockedMaterials' | 'selectedMaterialId'
>;

export interface MaterialManufacturingEligibility {
  alreadyUnlocked: boolean;
  researchAllowed: boolean;
  affordableCurrency: boolean;
  affordableRevolutions: boolean;
  canManufacture: boolean;
  requirements: { revCost: number; researchId?: string };
}

export interface MaterialManufacturingPurchase {
  purchased: boolean;
  currencies: SaveDataV1['currencies'];
  unlockedMaterials: string[];
  selectedMaterialId: string;
  eligibility: MaterialManufacturingEligibility;
}

export function canManufactureMaterial(
  material: MaterialDef,
  save: MaterialManufacturingSave,
): MaterialManufacturingEligibility {
  const requirements = getMaterialManufacturingReqs(material);
  const alreadyUnlocked = save.unlockedMaterials.includes(material.id);
  const researchAllowed = !requirements.researchId || save.research.includes(requirements.researchId);
  const affordableCurrency = save.currencies[material.costCurrency] >= material.unlockCost;
  const affordableRevolutions = save.currencies.revolutions >= requirements.revCost;
  return {
    alreadyUnlocked,
    researchAllowed,
    affordableCurrency,
    affordableRevolutions,
    canManufacture: !alreadyUnlocked && researchAllowed && affordableCurrency && affordableRevolutions,
    requirements,
  };
}

/** Mirrors handleUnlockMaterial; UI feedback, recalculation and cutscenes remain in App. */
export function manufactureMaterial(
  material: MaterialDef,
  save: MaterialManufacturingSave,
): MaterialManufacturingPurchase {
  const eligibility = canManufactureMaterial(material, save);
  if (!eligibility.canManufacture) {
    return {
      purchased: false,
      currencies: { ...save.currencies },
      unlockedMaterials: [...save.unlockedMaterials],
      selectedMaterialId: save.selectedMaterialId,
      eligibility,
    };
  }
  const currencies = { ...save.currencies };
  currencies[material.costCurrency] -= material.unlockCost;
  currencies.revolutions -= eligibility.requirements.revCost;
  return {
    purchased: true,
    currencies,
    unlockedMaterials: [...save.unlockedMaterials, material.id],
    selectedMaterialId: material.id,
    eligibility,
  };
}


export interface BulkMaterialManufacturingResult {
  purchases: number;
  highestTier: number;
  topName: string | null;
  topId: string | null;
}

/** Purchases all currently eligible materials in descending tier/cost order. */
export function buyAllMaterialsHighestTierFirst(
  save: Pick<SaveDataV1, 'currencies' | 'research' | 'unlockedMaterials' | 'selectedMaterialId'>,
): BulkMaterialManufacturingResult {
  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;

  const sorted = [...MATERIALS].sort((a, b) => b.tier - a.tier || b.unlockCost - a.unlockCost);
  for (const material of sorted) {
    const purchase = manufactureMaterial(material, save);
    if (!purchase.purchased) continue;
    save.currencies = purchase.currencies;
    save.unlockedMaterials = purchase.unlockedMaterials;
    purchases += 1;
    if (material.tier > highestTier) {
      highestTier = material.tier;
      topName = material.name;
      topId = material.id;
      save.selectedMaterialId = material.id;
    }
  }

  return { purchases, highestTier, topName, topId };
}
