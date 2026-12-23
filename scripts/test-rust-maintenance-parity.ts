import { spawnSync } from 'node:child_process';
import { createDefaultSave } from '../src/game/physics';
import { getMaintenanceCost, purchaseMaintenance } from '../src/game/maintenanceRules';
import type { SaveDataV1 } from '../src/game/types';

type Scenario = { name: string; save: SaveDataV1 };
const scenarios: Scenario[] = [];
const add = (name: string, mutate: (save: SaveDataV1) => void) => {
  const save = createDefaultSave();
  mutate(save);
  scenarios.push({ name, save });
};

add('default conditions / free service', save => {});
add('full condition / zero balance', save => { save.currencies.spinPoints = 0; });
add('bearing wear only', save => { save.bearingCondition = 50; });
add('mechanical wear only', save => { save.mechanicalCondition = 50; });
add('combined wear', save => { save.bearingCondition = 50; save.mechanicalCondition = 60; });
add('exact affordability', save => {
  save.bearingCondition = 50;
  save.mechanicalCondition = 60;
  save.currencies.spinPoints = getMaintenanceCost(save);
});
add('one below affordability', save => {
  save.bearingCondition = 50;
  save.mechanicalCondition = 60;
  save.currencies.spinPoints = Math.max(0, getMaintenanceCost(save) - 1);
});
add('insufficient funds', save => {
  save.bearingCondition = 1;
  save.mechanicalCondition = 1;
  save.currencies.spinPoints = 0;
});
for (const [bearing, mechanical] of [[99, 99], [98, 97], [87.5, 92.25], [0, 0]] as const) {
  add(`rounding boundary ${bearing}/${mechanical}`, save => {
    save.bearingCondition = bearing;
    save.mechanicalCondition = mechanical;
    save.currencies.spinPoints = 1000000;
  });
}
for (const prestigeTier of [0, 1, 2, 5, 10]) {
  add(`prestige scaling tier ${prestigeTier}`, save => {
    save.bearingCondition = 40;
    save.mechanicalCondition = 55;
    save.prestigeTier = prestigeTier;
    save.currencies.spinPoints = 1000000;
  });
}

const requests = scenarios.map(({ save }) => ({ save }));
const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'maintenance_parity_runner'],
  { input: requests.map(request => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust maintenance runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== scenarios.length) {
  throw new Error(`Expected ${scenarios.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);
}

function compare(path: string, expected: unknown, actual: unknown): void {
  if (expected === actual) return;
  if (typeof expected === 'number' && typeof actual === 'number' && Math.abs(expected - actual) < 1e-9) return;
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    if (Array.isArray(expected) && Array.isArray(actual)) {
      if (expected.length !== actual.length) throw new Error(`${path}: array lengths ${expected.length} != ${actual.length}`);
      expected.forEach((value, index) => compare(`${path}[${index}]`, value, actual[index]));
      return;
    }
    const left = expected as Record<string, unknown>;
    const right = actual as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) compare(`${path}.${key}`, left[key], right[key]);
    return;
  }
  throw new Error(`${path}: TypeScript=${String(expected)}, Rust=${String(actual)}`);
}

for (let index = 0; index < scenarios.length; index++) {
  const { name, save } = scenarios[index];
  const expectedSave = structuredClone(save);
  const expectedResult = purchaseMaintenance(expectedSave);
  const actual = JSON.parse(lines[index]) as {
    cost: number; purchased: boolean; appliedCost: number; save: SaveDataV1; error?: string;
  };
  if (actual.error) throw new Error(`${name}: ${actual.error}`);
  try {
    compare(`${name}.cost`, getMaintenanceCost(save), actual.cost);
    compare(`${name}.purchased`, expectedResult.purchased, actual.purchased);
    compare(`${name}.appliedCost`, expectedResult.cost, actual.appliedCost);
    compare(`${name}.save`, expectedSave, actual.save);
  } catch (error) {
    throw new Error(`Maintenance parity failed for ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`Rust/TypeScript maintenance parity passed: ${scenarios.length} scenarios.`);
