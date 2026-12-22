import { mkdir, writeFile } from 'node:fs/promises';
import { MATERIALS } from '../src/game/data/materials';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { EVOLUTIONS } from '../src/game/data/evolutions';
import { RESEARCH_NODES, PRESTIGE_TIERS, PRESTIGE_UPGRADES } from '../src/game/data/researchAndPrestige';
import { CALIBRATION_ITEMS, EXPERIMENTAL_TUNINGS } from '../src/game/data/engineering';
import { BEARING_UPGRADES } from '../src/game/data/bearings';
import { BODY_UPGRADES } from '../src/game/data/bodyWeights';

const effectMap = (items: Array<{ id: string; effectPerLevel: object }>) =>
  Object.fromEntries(items.map((item) => [item.id, item.effectPerLevel]));

const catalog = {
  materials: MATERIALS.map(({ id, accentHex, emissiveHex, stats }) => ({
    id, accentHex, emissiveHex: emissiveHex ?? null, stats,
  })),
  bearingUpgrades: effectMap(BEARING_UPGRADES),
  bodyUpgrades: effectMap(BODY_UPGRADES),
  equipment: EQUIPMENT_ITEMS.map(({ id, slot, baseEffect, effectPerLevel, visualStyle }) => ({
    id, slot, baseEffect, effectPerLevel, visualStyle,
  })),
  evolutions: EVOLUTIONS.map(({ id, effectPerStage, visualTrait, visualColor }) => ({
    id, effectPerStage, visualTrait, visualColor,
  })),
  research: RESEARCH_NODES.map(({ id, effect }) => ({ id, effect })),
  prestigeTiers: PRESTIGE_TIERS.map(({ tier, permanentBonus }) => ({ tier, permanentBonus })),
  prestigeUpgrades: PRESTIGE_UPGRADES.map(({ id, effectPerLevel }) => ({ id, effectPerLevel })),
  calibrations: CALIBRATION_ITEMS.map(({ id, effectPerLevel }) => ({ id, effectPerLevel })),
  tunings: EXPERIMENTAL_TUNINGS.map(({ id, effect }) => ({ id, effect })),
};

const output = new URL('../crates/spinner-core/data/effective_stats_catalog.json', import.meta.url);\nawait mkdir(new URL('../crates/spinner-core/data/', import.meta.url), { recursive: true });\nawait writeFile(output,
  JSON.stringify(catalog, null, 2) + '\n');
console.log('Exported canonical effective-stat catalog from TypeScript definitions.');
