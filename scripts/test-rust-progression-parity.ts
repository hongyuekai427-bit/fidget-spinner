import { spawnSync } from 'node:child_process';
import {
  createDefaultSave,
  unlockCategoryContent,
  unlockAllContent,
  equipBestLoadout,
} from '../src/game/physics';
import type { SaveDataV1 } from '../src/game/types';

type Operation =
  | { operation: 'unlockCategoryContent'; category: 'bearings' | 'body' | 'equipment' | 'evolution' | 'engineering'; save: SaveDataV1; nowMs: number }
  | { operation: 'unlockAllContent'; save: SaveDataV1; nowMs: number }
  | { operation: 'equipBestLoadout'; save: SaveDataV1 };

const scenarios: Array<{ name: string; request: Operation }> = [];
const fixedNow = 1_735_689_600_123;

for (const category of ['bearings', 'body', 'equipment', 'evolution', 'engineering'] as const) {
  const save = createDefaultSave();
  if (category === 'bearings') {
    save.unlockedTierIds = ['bearing_basic'];
    save.bearingUpgrades[Object.keys(save.bearingUpgrades)[0] ?? ''] = 2;
  }
  if (category === 'body') save.unlockedMaterials = [save.unlockedMaterials[0]];
  scenarios.push({
    name: `unlock category: ${category}`,
    request: { operation: 'unlockCategoryContent', category, save, nowMs: fixedNow },
  });
}

{
  const save = createDefaultSave();
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    unlockCategoryContent(save, 'evolution');
  } finally {
    Date.now = originalNow;
  }
  scenarios.push({
    name: 'repeat evolution unlock is idempotent',
    request: { operation: 'unlockCategoryContent', category: 'evolution', save, nowMs: fixedNow },
  });
}

{
  const save = createDefaultSave();
  scenarios.push({ name: 'unlock all content', request: { operation: 'unlockAllContent', save, nowMs: fixedNow } });
}

{
  const save = createDefaultSave();
  save.unlockedEquipment = save.unlockedEquipment.concat(
    ['eq_br_rusted', 'eq_br_chrome', 'eq_br_hybrid', 'eq_br_full_ceramic', 'eq_br_maglev', 'eq_br_chronos'],
  );
  save.unlockedMaterials = save.unlockedMaterials.concat(
    ['plastic_abs', 'zinc_alloy', 'aluminum_6061', 'brass_c360', 'stainless_316l', 'copper_c110', 'titanium_grade5', 'tungsten_alloy', 'zirconia_ceramic', 'carbon_titanium', 'metaglass_amorphous', 'chronos_lattice'],
  );
  save.equipmentLevels['eq_br_hybrid'] = 4;
  save.equipmentLevels['eq_br_chronos'] = 2;
  scenarios.push({ name: 'equip best across unlocked slots and materials', request: { operation: 'equipBestLoadout', save } });
}

{
  const save = createDefaultSave();
  save.unlockedEquipment = ['eq_br_rusted', 'eq_br_chrome'];
  save.unlockedMaterials = [save.selectedMaterialId];
  scenarios.push({ name: 'equip best respects partial unlocks', request: { operation: 'equipBestLoadout', save } });
}

const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'progression_helpers_parity_runner'],
  { input: scenarios.map(({ request }) => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust progression runner failed: ' + rust.stderr);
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

const originalNow = Date.now;
try {
  for (let index = 0; index < scenarios.length; index++) {
    const { name, request } = scenarios[index];
    const expectedSave = structuredClone(request.save);
    let expected: unknown;
    if (request.operation === 'unlockCategoryContent') {
      Date.now = () => request.nowMs;
      const result = unlockCategoryContent(expectedSave, request.category);
      expected = { save: expectedSave, unlockedCount: result.unlockedCount, label: result.label };
    } else if (request.operation === 'unlockAllContent') {
      Date.now = () => request.nowMs;
      unlockAllContent(expectedSave);
      expected = { save: expectedSave };
    } else {
      const result = equipBestLoadout(expectedSave);
      expected = { save: expectedSave, result };
    }

    const actual = JSON.parse(lines[index]) as unknown;
    if (actual && typeof actual === 'object' && 'error' in actual) {
      throw new Error(`${name}: ${String((actual as { error: unknown }).error)}`);
    }
    try {
      compare(name, expected, actual);
    } catch (error) {
      throw new Error(`Progression parity failed for ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
} finally {
  Date.now = originalNow;
}
console.log(`Rust/TypeScript progression helper parity passed: ${scenarios.length} scenarios.`);
