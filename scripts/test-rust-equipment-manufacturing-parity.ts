import { spawnSync } from 'node:child_process';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { getEquipmentManufacturingReqs } from '../src/game/data/engineering';
import { canManufactureEquipment, manufactureEquipment } from '../src/game/equipmentManufacturingRules';
import { createDefaultSave } from '../src/game/physics';

const requests: Array<{
  node: (typeof EQUIPMENT_ITEMS)[number];
  save: {
    currencies: ReturnType<typeof createDefaultSave>['currencies'];
    prestigeTier: number;
    research: string[];
    unlockedEquipment: string[];
    equipped: ReturnType<typeof createDefaultSave>['equipped'];
  };
}> = [];
for (const item of EQUIPMENT_ITEMS) {
  const reqs = getEquipmentManufacturingReqs(item);
  const requiredResearch = reqs.researchId ? [reqs.researchId] : [];
  const scenarios = [
    { prestigeTier: 0, research: [] as string[], unlockedEquipment: [] as string[], unlockCurrency: 0, revolutions: 0 },
    { prestigeTier: item.minPrestige ?? 0, research: [], unlockedEquipment: [], unlockCurrency: item.unlockCost, revolutions: reqs.revCost },
    { prestigeTier: item.minPrestige ?? 0, research: requiredResearch, unlockedEquipment: [], unlockCurrency: Math.max(0, item.unlockCost - 1), revolutions: reqs.revCost },
    { prestigeTier: item.minPrestige ?? 0, research: requiredResearch, unlockedEquipment: [], unlockCurrency: item.unlockCost, revolutions: Math.max(0, reqs.revCost - 1) },
    { prestigeTier: Math.max(5, item.minPrestige ?? 0), research: requiredResearch, unlockedEquipment: [], unlockCurrency: item.unlockCost, revolutions: reqs.revCost },
    { prestigeTier: Math.max(5, item.minPrestige ?? 0), research: requiredResearch, unlockedEquipment: [item.id], unlockCurrency: 1_000_000, revolutions: 1_000_000 },
  ];
  for (const scenario of scenarios) {
    const save = createDefaultSave();
    save.prestigeTier = scenario.prestigeTier;
    save.research = [...scenario.research];
    save.unlockedEquipment = [...scenario.unlockedEquipment];
    save.currencies[item.costCurrency] = scenario.unlockCurrency;
    save.currencies.revolutions = scenario.revolutions;
    requests.push({ node: item, save: {
      currencies: save.currencies,
      prestigeTier: save.prestigeTier,
      research: save.research,
      unlockedEquipment: save.unlockedEquipment,
      equipped: save.equipped,
    }});
  }
}
const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'equipment_manufacturing_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust equipment-manufacturing runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);

function compare(path: string, expected: unknown, actual: unknown): void {
  if (typeof expected === 'number' && typeof actual === 'number') {
    const delta = Math.abs(expected - actual);
    if (delta > 1e-10 * Math.max(1, Math.abs(expected), Math.abs(actual))) throw new Error(`${path}: TypeScript=${expected}, Rust=${actual}, delta=${delta}`);
    return;
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const a = expected as Record<string, unknown>, b = actual as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) compare(`${path}.${key}`, a[key], b[key]);
    return;
  }
  if (expected !== actual) throw new Error(`${path}: TypeScript=${String(expected)}, Rust=${String(actual)}`);
}
for (let index = 0; index < requests.length; index += 1) {
  const { node, save } = requests[index];
  const expected = {
    requirements: getEquipmentManufacturingReqs(node),
    eligibility: canManufactureEquipment(node, save),
    purchase: manufactureEquipment(node, save),
  };
  compare(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript equipment manufacturing parity passed: ${requests.length} cases across ${EQUIPMENT_ITEMS.length} canonical equipment items.`);
