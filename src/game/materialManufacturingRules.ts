import { getMaterialManufacturingReqs } from './data/engineering';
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
