import { spawnSync } from 'node:child_process';
import { MATERIALS } from '../src/game/data/materials';
import { buyAllMaterialsHighestTierFirst } from '../src/game/materialManufacturingRules';
import { createDefaultSave } from '../src/game/physics';

const nodes = MATERIALS.map(({ id, name, tier, unlockCost, costCurrency }) => ({
  id, name, tier, unlockCost, costCurrency,
}));
const scenarios = [
  { label: 'default balances', spinPoints: 0, materials: 0, revolutions: 0, research: [], unlocked: [] },
  { label: 'starter materials', spinPoints: 700, materials: 0, revolutions: 0, research: [], unlocked: ['plastic_abs'] },
  { label: 'shared spin-point budget', spinPoints: 6000, materials: 0, revolutions: 400, research: [], unlocked: ['plastic_abs', 'zinc_alloy'] },
  { label: 'shared material budget', spinPoints: 0, materials: 7000, revolutions: 10000, research: ['res_met_2', 'res_met_3', 'res_met_4', 'res_met_5'], unlocked: [] },
  { label: 'mixed currencies and research', spinPoints: 30000, materials: 3000, revolutions: 1500, research: ['res_met_2', 'res_met_3'], unlocked: ['plastic_abs', 'aluminum_6061', 'tungsten_alloy'] },
  { label: 'large complete budget', spinPoints: 2_000_000, materials: 50_000, revolutions: 20_000, research: ['res_met_2', 'res_met_3', 'res_met_4', 'res_met_5'], unlocked: [] },
  { label: 'pre-unlocked high tiers', spinPoints: 900_000, materials: 15_000, revolutions: 10_000, research: ['res_met_2', 'res_met_3', 'res_met_4', 'res_met_5'], unlocked: ['carbon_titanium', 'metaglass_amorphous'] },
];

function compare(path: string, expected: unknown, actual: unknown): void {
  if (typeof expected === 'number' && typeof actual === 'number') {
    const delta = Math.abs(expected - actual);
    if (delta > 1e-10 * Math.max(1, Math.abs(expected), Math.abs(actual))) {
      throw new Error(`${path}: TypeScript=${expected}, Rust=${actual}, delta=${delta}`);
    }
    return;
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const a = expected as Record<string, unknown>;
    const b = actual as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) compare(`${path}.${key}`, a[key], b[key]);
    return;
  }
  if (expected !== actual) throw new Error(`${path}: TypeScript=${String(expected)}, Rust=${String(actual)}`);
}

const requests = scenarios.map((scenario) => {
  const save = createDefaultSave();
  save.currencies.spinPoints = scenario.spinPoints;
  save.currencies.materials = scenario.materials;
  save.currencies.revolutions = scenario.revolutions;
  save.research = [...scenario.research];
  save.unlockedMaterials = [...scenario.unlocked];
  save.selectedMaterialId = 'plastic_abs';
  const reference = {
    currencies: { ...save.currencies },
    research: [...save.research],
    unlockedMaterials: [...save.unlockedMaterials],
    selectedMaterialId: save.selectedMaterialId,
  };
  const result = buyAllMaterialsHighestTierFirst(reference);
  return {
    label: scenario.label,
    request: { nodes, save: {
      currencies: save.currencies,
      research: save.research,
      unlockedMaterials: save.unlockedMaterials,
      selectedMaterialId: save.selectedMaterialId,
    } },
    expected: { ...result, currencies: reference.currencies, unlockedMaterials: reference.unlockedMaterials, selectedMaterialId: reference.selectedMaterialId },
  };
});

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'material_bulk_manufacturing_parity_runner'], {
  input: requests.map(({ request }) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust bulk material-manufacturing runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);
for (let index = 0; index < requests.length; index += 1) {
  compare(`scenario[${requests[index].label}]`, requests[index].expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript bulk material purchasing parity passed: ${requests.length} scenarios across ${MATERIALS.length} canonical materials.`);
