import { spawnSync } from 'node:child_process';
import { MATERIALS } from '../src/game/data/materials';
import { getMaterialManufacturingReqs } from '../src/game/data/engineering';
import { canManufactureMaterial, manufactureMaterial } from '../src/game/materialManufacturingRules';
import { createDefaultSave } from '../src/game/physics';

const requirementTiers = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 99];
const requests: Array<{
  node: (typeof MATERIALS)[number];
  save: {
    currencies: ReturnType<typeof createDefaultSave>['currencies'];
    research: string[];
    unlockedMaterials: string[];
    selectedMaterialId: string;
  };
  requirementTiers: number[];
}> = [];
for (const material of MATERIALS) {
  const requirements = getMaterialManufacturingReqs(material);
  const requiredResearch = requirements.researchId ? [requirements.researchId] : [];
  const scenarios = [
    { research: [] as string[], unlocked: [] as string[], currency: 0, revolutions: 0 },
    { research: requiredResearch, unlocked: [], currency: material.unlockCost, revolutions: requirements.revCost },
    { research: requiredResearch, unlocked: [], currency: Math.max(0, material.unlockCost - 1), revolutions: requirements.revCost },
    { research: requiredResearch, unlocked: [], currency: material.unlockCost, revolutions: Math.max(0, requirements.revCost - 1) },
    { research: requiredResearch, unlocked: [material.id], currency: 1_000_000, revolutions: 1_000_000 },
    { research: [...requiredResearch, 'unrelated_research'], unlocked: [], currency: 1_000_000, revolutions: 1_000_000 },
  ];
  for (const scenario of scenarios) {
    const save = createDefaultSave();
    save.research = [...scenario.research];
    save.unlockedMaterials = [...scenario.unlocked];
    save.selectedMaterialId = 'plastic_abs';
    save.currencies[material.costCurrency] = scenario.currency;
    save.currencies.revolutions = scenario.revolutions;
    requests.push({ node: material, save: {
      currencies: save.currencies,
      research: save.research,
      unlockedMaterials: save.unlockedMaterials,
      selectedMaterialId: save.selectedMaterialId,
    }, requirementTiers });
  }
}
const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'material_manufacturing_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust material-manufacturing runner failed: ' + rust.stderr);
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
    requirements: requirementTiers.map((tier) => getMaterialManufacturingReqs({ ...node, tier })),
    eligibility: canManufactureMaterial(node, save),
    purchase: manufactureMaterial(node, save),
  };
  compare(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript material manufacturing parity passed: ${requests.length} cases across ${MATERIALS.length} canonical materials.`);
