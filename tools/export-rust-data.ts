// Regenerates crates/spinner-core/data/game.json from the TypeScript tables.
import { writeFileSync } from 'node:fs';
import { BEARING_FAMILIES, BEARING_UPGRADES } from '../src/game/data/bearings';
import { BODY_FAMILIES, BODY_UPGRADES } from '../src/game/data/bodyWeights';
import { CALIBRATION_ITEMS, EXPERIMENTAL_TUNINGS } from '../src/game/data/engineering';
import { EQUIPMENT_ITEMS, EQUIPMENT_SLOTS } from '../src/game/data/equipment';
import { EVOLUTIONS } from '../src/game/data/evolutions';
import { MATERIALS } from '../src/game/data/materials';
import * as R from '../src/game/data/researchAndPrestige';
writeFileSync('crates/spinner-core/data/game.json', JSON.stringify({
  bearingFamilies: BEARING_FAMILIES, bearingUpgrades: BEARING_UPGRADES,
  bodyFamilies: BODY_FAMILIES, bodyUpgrades: BODY_UPGRADES,
  calibrations: CALIBRATION_ITEMS, tunings: EXPERIMENTAL_TUNINGS,
  equipmentSlots: EQUIPMENT_SLOTS, equipment: EQUIPMENT_ITEMS,
  evolutions: EVOLUTIONS, materials: MATERIALS,
  techniques: R.SPIN_TECHNIQUES, research: R.RESEARCH_NODES,
  prestigeTiers: R.PRESTIGE_TIERS, prestigeUpgrades: R.PRESTIGE_UPGRADES,
  challenges: R.CHALLENGES, milestones: R.MILESTONES,
}, null, 1));

import { createDefaultSave } from '../src/game/physics';
const { audio, graphics, activeTechnique } = createDefaultSave();
writeFileSync('crates/spinner-core/data/defaults.json', JSON.stringify({ audio, graphics, activeTechnique }, null, 1));
