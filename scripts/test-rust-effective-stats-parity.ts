import { spawnSync } from 'node:child_process';
import { createDefaultSave, computeEffectiveStats } from '../src/game/physics';
import { MATERIALS } from '../src/game/data/materials';
import { BEARING_UPGRADES } from '../src/game/data/bearings';
import { BODY_UPGRADES } from '../src/game/data/bodyWeights';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { EVOLUTIONS } from '../src/game/data/evolutions';
import { RESEARCH_NODES, PRESTIGE_TIERS, PRESTIGE_UPGRADES } from '../src/game/data/researchAndPrestige';
import { CALIBRATION_ITEMS, EXPERIMENTAL_TUNINGS } from '../src/game/data/engineering';
import type { SaveDataV1 } from '../src/game/types';

type TestCase = { name: string; save: SaveDataV1 };
const cases: TestCase[] = [];
const add = (name: string, mutate: (save: SaveDataV1) => void) => {
  const save = createDefaultSave();
  mutate(save);
  cases.push({ name, save });
};

add('default save', () => {});
for (const material of MATERIALS) {
  add(`material:${material.id}`, save => { save.selectedMaterialId = material.id; });
}
for (const node of BEARING_UPGRADES) {
  add(`bearing upgrade:${node.id}`, save => { save.bearingUpgrades[node.id] = 3; });
}
for (const node of BODY_UPGRADES) {
  add(`body upgrade:${node.id}`, save => { save.bodyUpgrades[node.id] = 2; });
}
for (const item of EQUIPMENT_ITEMS) {
  add(`equipment:${item.id}`, save => {
    save.equipped[item.slot] = item.id;
    save.equipmentLevels[item.id] = 3;
  });
}
for (const evo of EVOLUTIONS) {
  add(`evolution:${evo.id}`, save => {
    save.evolutions[evo.id] = 3;
    save.evolutionHistory = [{ id: evo.id, stage: 3, timestamp: 1000 }];
  });
}
for (const node of RESEARCH_NODES) {
  add(`research:${node.id}`, save => { save.research = [node.id]; });
}
for (const tier of PRESTIGE_TIERS) {
  add(`prestige tier:${tier.tier}`, save => { save.prestigeTier = tier.tier; });
}
for (const upgrade of PRESTIGE_UPGRADES) {
  add(`prestige upgrade:${upgrade.id}`, save => {
    save.prestigeUpgrades[upgrade.id] = 3;
    save.prestigeTier = Math.max(upgrade.minPrestigeTier, 1);
  });
}
for (const calibration of CALIBRATION_ITEMS) {
  add(`calibration:${calibration.id}`, save => { save.calibrationLevels[calibration.id] = 3; });
}
for (const tuning of EXPERIMENTAL_TUNINGS) {
  add(`tuning:${tuning.id}`, save => { save.activeTuningId = tuning.id; });
}
add('combined maximum progression', save => {
  save.selectedMaterialId = MATERIALS[MATERIALS.length - 1].id;
  for (const node of BEARING_UPGRADES) save.bearingUpgrades[node.id] = 2;
  for (const node of BODY_UPGRADES) save.bodyUpgrades[node.id] = 2;
  for (const item of EQUIPMENT_ITEMS) {
    save.equipped[item.slot] = item.id;
    save.equipmentLevels[item.id] = 2;
  }
  for (const evo of EVOLUTIONS) save.evolutions[evo.id] = 2;
  save.evolutionHistory = [...EVOLUTIONS].reverse().map((evo, index) => ({
    id: evo.id, stage: 2, timestamp: index + 1,
  }));
  save.research = RESEARCH_NODES.map(node => node.id);
  save.prestigeTier = Math.max(...PRESTIGE_TIERS.map(tier => tier.tier), 0);
  for (const upgrade of PRESTIGE_UPGRADES) save.prestigeUpgrades[upgrade.id] = 2;
  for (const calibration of CALIBRATION_ITEMS) save.calibrationLevels[calibration.id] = 2;
  save.activeTuningId = EXPERIMENTAL_TUNINGS[EXPERIMENTAL_TUNINGS.length - 1]?.id ?? 'tune_balanced';
});

const requests = cases.map(testCase => ({
  save: {
    selectedMaterialId: testCase.save.selectedMaterialId,
    bearingUpgrades: testCase.save.bearingUpgrades,
    bodyUpgrades: testCase.save.bodyUpgrades,
    equipped: testCase.save.equipped,
    equipmentLevels: testCase.save.equipmentLevels,
    evolutions: testCase.save.evolutions,
    evolutionHistory: testCase.save.evolutionHistory,
    research: testCase.save.research,
    prestigeTier: testCase.save.prestigeTier,
    prestigeUpgrades: testCase.save.prestigeUpgrades,
    calibrationLevels: testCase.save.calibrationLevels,
    activeTuningId: testCase.save.activeTuningId,
  },
}));
const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'effective_stats_parity_runner'],
  { input: requests.map(request => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust effective-stats runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== cases.length) {
  throw new Error(`Expected ${cases.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);
}

const tolerance = 1e-9;
function compare(path: string, expected: unknown, actual: unknown): void {
  if (expected == null && actual == null) return;
  if (typeof expected === 'number' && typeof actual === 'number') {
    const delta = Math.abs(expected - actual);
    if (delta > tolerance * Math.max(1, Math.abs(expected), Math.abs(actual))) {
      throw new Error(`${path}: TypeScript=${expected}, Rust=${actual}, delta=${delta}`);
    }
    return;
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) throw new Error(`${path}: array lengths differ (${expected.length} vs ${actual.length})`);
    for (let i = 0; i < expected.length; i++) compare(`${path}[${i}]`, expected[i], actual[i]);
    return;
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const left = expected as Record<string, unknown>;
    const right = actual as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) compare(`${path}.${key}`, left[key], right[key]);
    return;
  }
  if (expected !== actual) throw new Error(`${path}: TypeScript=${String(expected)}, Rust=${String(actual)}`);
}

for (let index = 0; index < cases.length; index++) {
  const expected = computeEffectiveStats(cases[index].save);
  const expectedJson = JSON.parse(JSON.stringify({
    ...expected,
    visualTraits: [...expected.visualTraits].sort(),
  })) as unknown;
  const actual = JSON.parse(lines[index]) as Record<string, unknown>;
  if (actual && typeof actual === 'object' && 'error' in actual) {
    throw new Error(`${cases[index].name}: ${String(actual.error)}`);
  }
  if (actual && typeof actual === 'object' && 'visualTraits' in actual && Array.isArray(actual.visualTraits)) {
    actual.visualTraits.sort();
  }
  try {
    compare(cases[index].name, expectedJson, actual);
  } catch (error) {
    throw new Error(`Effective-stats parity failed for ${cases[index].name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`Rust dispatcher/TypeScript effective-stats parity passed: ${cases.length} scenarios (relative tolerance ${tolerance}).`);
