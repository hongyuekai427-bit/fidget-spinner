import { spawnSync } from 'node:child_process';
import { createDefaultSave } from '../src/game/physics';
import { CALIBRATION_ITEMS, EXPERIMENTAL_TUNINGS } from '../src/game/data/engineering';
import { purchaseCalibration, selectExperimentalTuning, unlockExperimentalTuning } from '../src/game/engineeringRules';
import type { SaveDataV1 } from '../src/game/types';

type Case = {
  name: string;
  action: 'calibration' | 'unlockTuning' | 'selectTuning';
  save: SaveDataV1;
  id: string;
  baseCostRev?: number;
  costGrowth?: number;
  maxLevel?: number;
  cost?: number;
  requiresResearchId?: string;
};
const cases: Case[] = [];
const addCalibration = (name: string, id: string, mutate: (save: SaveDataV1) => void) => {
  const def = CALIBRATION_ITEMS.find(item => item.id === id)!;
  const save = createDefaultSave(); mutate(save);
  cases.push({ name, action: 'calibration', save, id, baseCostRev: def.baseCostRev, costGrowth: def.costGrowth, maxLevel: def.maxLevel });
};
for (const def of CALIBRATION_ITEMS) {
  addCalibration(`calibration initial purchase ${def.id}`, def.id, save => { save.currencies.revolutions = 100000; });
  addCalibration(`calibration insufficient funds ${def.id}`, def.id, save => { save.currencies.revolutions = 0; });
  addCalibration(`calibration max level ${def.id}`, def.id, save => {
    save.calibrationLevels[def.id] = def.maxLevel;
    save.currencies.revolutions = 100000;
  });
  addCalibration(`calibration higher level cost ${def.id}`, def.id, save => {
    save.calibrationLevels[def.id] = 4;
    save.currencies.revolutions = 100000;
  });
}

for (const def of EXPERIMENTAL_TUNINGS.filter(item => item.id !== 'tune_balanced')) {
  const addTuning = (name: string, mutate: (save: SaveDataV1) => void) => {
    const save = createDefaultSave(); mutate(save);
    cases.push({ name, action: 'unlockTuning', save, id: def.id, cost: def.unlockCostRev, requiresResearchId: def.requiresResearchId });
  };
  addTuning(`tuning funded ${def.id}`, save => {
    save.currencies.revolutions = 100000;
    if (def.requiresResearchId) save.research.push(def.requiresResearchId);
  });
  addTuning(`tuning insufficient funds ${def.id}`, save => {
    save.currencies.revolutions = 0;
    if (def.requiresResearchId) save.research.push(def.requiresResearchId);
  });
  addTuning(`tuning missing research ${def.id}`, save => { save.currencies.revolutions = 100000; });
  addTuning(`tuning already unlocked ${def.id}`, save => {
    save.currencies.revolutions = 100000;
    save.unlockedTunings.push(def.id);
    if (def.requiresResearchId) save.research.push(def.requiresResearchId);
  });
}

for (const def of EXPERIMENTAL_TUNINGS) {
  for (const unlocked of [false, true]) {
    const save = createDefaultSave();
    if (unlocked && !save.unlockedTunings.includes(def.id)) save.unlockedTunings.push(def.id);
    cases.push({ name: `select tuning ${def.id} unlocked=${unlocked}`, action: 'selectTuning', save, id: def.id });
  }
}

const requests = cases.map(test => ({
  action: test.action, save: test.save, id: test.id,
  baseCostRev: test.baseCostRev, costGrowth: test.costGrowth, maxLevel: test.maxLevel,
  cost: test.cost, requiresResearchId: test.requiresResearchId,
}));
const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'engineering_parity_runner'], {
  input: requests.map(request => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust engineering runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== cases.length) throw new Error(`Expected ${cases.length} Rust responses, received ${lines.length}. ${rust.stderr}`);

function compare(path: string, expected: unknown, actual: unknown): void {
  if (expected === actual) return;
  if (typeof expected === 'number' && typeof actual === 'number' && Math.abs(expected - actual) < 1e-9) return;
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    if (Array.isArray(expected) && Array.isArray(actual)) {
      if (expected.length !== actual.length) throw new Error(`${path}: lengths differ`);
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

for (let i = 0; i < cases.length; i++) {
  const test = cases[i];
  const expectedSave = structuredClone(test.save);
  let expectedResult: Record<string, unknown>;
  if (test.action === 'calibration') {
    const result = purchaseCalibration(expectedSave, test.id, test.baseCostRev!, test.costGrowth!, test.maxLevel!);
    expectedResult = { purchased: result.purchased, cost: result.cost, level: result.level };
  } else if (test.action === 'unlockTuning') {
    const result = unlockExperimentalTuning(expectedSave, test.id, test.cost!, test.requiresResearchId);
    expectedResult = { purchased: result.purchased, cost: result.cost };
  } else {
    expectedResult = { selected: selectExperimentalTuning(expectedSave, test.id) };
  }
  const actual = JSON.parse(lines[i]) as { result: Record<string, unknown>; save: SaveDataV1; error?: string };
  if (actual.error) throw new Error(`${test.name}: ${actual.error}`);
  try {
    compare(`${test.name}.result`, expectedResult, actual.result);
    compare(`${test.name}.save`, expectedSave, actual.save);
  } catch (error) {
    throw new Error(`Engineering parity failed for ${test.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`Rust/TypeScript engineering parity passed: ${cases.length} scenarios.`);
