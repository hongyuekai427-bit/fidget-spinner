// Writes the game content the desktop app embeds. Run after changing src/game/data.
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { CALIBRATION_ITEMS, EXPERIMENTAL_TUNINGS } from '../src/game/data/engineering';
import { BEARING_FAMILIES, BEARING_UPGRADES } from '../src/game/data/bearings';
import { BODY_FAMILIES, BODY_UPGRADES } from '../src/game/data/bodyWeights';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { EVOLUTIONS } from '../src/game/data/evolutions';
import { MATERIALS } from '../src/game/data/materials';
import { CHALLENGES, MILESTONES, SPIN_TECHNIQUES,
  RESEARCH_NODES, PRESTIGE_TIERS, PRESTIGE_UPGRADES } from '../src/game/data/researchAndPrestige';
import '../scripts/export-rust-catalog';

const out = new URL('../crates/spinner-app/data/', import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL('content.json', out), JSON.stringify({
  bearingUpgrades: BEARING_UPGRADES, bodyUpgrades: BODY_UPGRADES, equipment: EQUIPMENT_ITEMS,
  evolutions: EVOLUTIONS, materials: MATERIALS, techniques: SPIN_TECHNIQUES,
  bearingFamilies: BEARING_FAMILIES, bodyFamilies: BODY_FAMILIES,
  research: RESEARCH_NODES, prestigeTiers: PRESTIGE_TIERS, prestigeUpgrades: PRESTIGE_UPGRADES,
  calibrations: CALIBRATION_ITEMS, tunings: EXPERIMENTAL_TUNINGS,
  challenges: CHALLENGES, milestones: MILESTONES,
}) + '\n');
// The catalog export above finishes on import, because it uses top-level await.
await copyFile(new URL('../crates/spinner-core/data/effective_stats_catalog.json', import.meta.url), new URL('stats.json', out));
