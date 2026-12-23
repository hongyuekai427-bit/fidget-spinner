import { getEquipmentManufacturingReqs } from './data/engineering';
import { EQUIPMENT_ITEMS, EQUIPMENT_MAP } from './data/equipment';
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


export interface BulkEquipmentManufacturingResult {
  purchases: number;
  highestTier: number;
  topName: string | null;
  topId: string | null;
  topFamilyId: string | null;
}

/** Mirrors the existing Buy All equipment branch, including per-slot quality protection. */
export function buyAllEquipmentHighestTierFirst(
  save: EquipmentManufacturingSave,
): BulkEquipmentManufacturingResult {
  let purchases = 0;
  let highestTier = 0;
  let topName: string | null = null;
  let topId: string | null = null;
  let topFamilyId: string | null = null;

  const sorted = [...EQUIPMENT_ITEMS].sort(
    (a, b) => b.quality - a.quality || b.unlockCost - a.unlockCost,
  );
  for (const item of sorted) {
    const eligibility = canManufactureEquipment(item, save);
    if (!eligibility.canManufacture) continue;

    save.currencies[item.costCurrency] -= item.unlockCost;
    save.currencies.revolutions -= eligibility.requirements.revCost;
    save.unlockedEquipment.push(item.id);

    const currentId = save.equipped[item.slot];
    const currentQuality = currentId ? (EQUIPMENT_MAP[currentId]?.quality ?? 0) : 0;
    if (item.quality >= currentQuality) save.equipped[item.slot] = item.id;

    purchases += 1;
    if (item.quality >= highestTier) {
      highestTier = item.quality;
      topName = item.name;
      topId = item.id;
      topFamilyId = item.slot;
    }
  }

  return { purchases, highestTier, topName, topId, topFamilyId };
}
