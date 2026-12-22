import { getEquipmentManufacturingReqs } from './data/engineering';
import type { EquipmentDef, SaveDataV1 } from './types';

export type EquipmentManufacturingSave = Pick<SaveDataV1,
  'currencies' | 'prestigeTier' | 'research' | 'unlockedEquipment' | 'equipped'
>;

export interface EquipmentManufacturingEligibility {
  alreadyUnlocked: boolean;
  prestigeAllowed: boolean;
  researchAllowed: boolean;
  affordableCurrency: boolean;
  affordableRevolutions: boolean;
  canManufacture: boolean;
  requirements: { revCost: number; researchId?: string };
}

export interface EquipmentManufacturingPurchase {
  purchased: boolean;
  currencies: SaveDataV1['currencies'];
  unlockedEquipment: string[];
  equipped: SaveDataV1['equipped'];
  eligibility: EquipmentManufacturingEligibility;
}

export function canManufactureEquipment(
  item: EquipmentDef,
  save: EquipmentManufacturingSave,
): EquipmentManufacturingEligibility {
  const requirements = getEquipmentManufacturingReqs(item);
  const alreadyUnlocked = save.unlockedEquipment.includes(item.id);
  const prestigeAllowed = !item.minPrestige || save.prestigeTier >= item.minPrestige;
  const researchAllowed = !requirements.researchId || save.research.includes(requirements.researchId);
  const affordableCurrency = save.currencies[item.costCurrency] >= item.unlockCost;
  const affordableRevolutions = save.currencies.revolutions >= requirements.revCost;
  return {
    alreadyUnlocked,
    prestigeAllowed,
    researchAllowed,
    affordableCurrency,
    affordableRevolutions,
    canManufacture: !alreadyUnlocked && prestigeAllowed && researchAllowed && affordableCurrency && affordableRevolutions,
    requirements,
  };
}

/** Mirrors handleUnlockEquipment's state mutation; the UI retains its existing side effects. */
export function manufactureEquipment(
  item: EquipmentDef,
  save: EquipmentManufacturingSave,
): EquipmentManufacturingPurchase {
  const eligibility = canManufactureEquipment(item, save);
  if (!eligibility.canManufacture) {
    return {
      purchased: false,
      currencies: { ...save.currencies },
      unlockedEquipment: [...save.unlockedEquipment],
      equipped: { ...save.equipped },
      eligibility,
    };
  }
  const currencies = { ...save.currencies };
  currencies[item.costCurrency] -= item.unlockCost;
  currencies.revolutions -= eligibility.requirements.revCost;
  const unlockedEquipment = [...save.unlockedEquipment, item.id];
  const equipped = { ...save.equipped, [item.slot]: item.id };
  return { purchased: true, currencies, unlockedEquipment, equipped, eligibility };
}
