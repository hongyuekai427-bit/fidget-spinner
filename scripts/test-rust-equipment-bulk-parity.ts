import { spawnSync } from 'node:child_process';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { buyAllEquipmentHighestTierFirst } from '../src/game/equipmentManufacturingRules';
import { createDefaultSave } from '../src/game/physics';

const nodes = EQUIPMENT_ITEMS.map(({ id, name, slot, rarity, quality, unlockCost, costCurrency, minPrestige }) => ({
  id, name, slot, rarity, quality, unlockCost, costCurrency, minPrestige,
}));
const allResearch = [
  'res_tri_2', 'res_met_2', 'res_aer_2', 'res_tri_3', 'res_met_3', 'res_qnt_1',
  'res_tri_5', 'res_met_5', 'res_qnt_3',
];
const scenarios = [
  { label: 'default empty balances', prestige: 0, budgets: [0, 0, 0, 0, 0], rev: 0, research: [], unlocked: [] },
  { label: 'spin points only', prestige: 5, budgets: [80000, 0, 0, 0, 0], rev: 0, research: allResearch, unlocked: [] },
  { label: 'research data constrained', prestige: 5, budgets: [0, 5000, 0, 0, 0], rev: 900, research: allResearch, unlocked: [] },
  { label: 'materials constrained', prestige: 5, budgets: [0, 0, 10000, 0, 0], rev: 1200, research: allResearch, unlocked: [] },
  { label: 'mixed currencies and missing research', prestige: 2, budgets: [25000, 500, 1500, 0, 0], rev: 1400, research: ['res_tri_2', 'res_met_2'], unlocked: [] },
  { label: 'pre-unlocked mixed slots', prestige: 5, budgets: [50000, 5000, 5000, 5000, 500], rev: 6000, research: allResearch, unlocked: ['eq_br_rusted', 'eq_body_tri_cheap', 'eq_acc_none'] },
  { label: 'complete budget and research', prestige: 5, budgets: [2_000_000, 100_000, 100_000, 100_000, 100_000], rev: 100_000, research: allResearch, unlocked: [] },
  { label: 'high-quality equipped protection', prestige: 5, budgets: [100000, 100000, 100000, 100000, 100000], rev: 100000, research: allResearch, unlocked: [], keepDefaultEquipped: true },
];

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

const requests = scenarios.map((scenario) => {
  const save = createDefaultSave();
  save.prestigeTier = scenario.prestige;
  save.research = [...scenario.research];
  save.unlockedEquipment = [...scenario.unlocked];
  save.currencies.spinPoints = scenario.budgets[0];
  save.currencies.researchData = scenario.budgets[1];
  save.currencies.materials = scenario.budgets[2];
  save.currencies.revolutions = scenario.rev;
  save.currencies.prestigeTokens = scenario.budgets[4];
  if (scenario.keepDefaultEquipped) {
    // Preserve the canonical starter loadout to verify bulk buys never downgrade a slot.
  } else {
    save.equipped = {};
  }
  const reference = {
    currencies: { ...save.currencies },
    prestigeTier: save.prestigeTier,
    research: [...save.research],
    unlockedEquipment: [...save.unlockedEquipment],
    equipped: { ...save.equipped },
  };
  const result = buyAllEquipmentHighestTierFirst(reference);
  return {
    label: scenario.label,
    request: { nodes, save: {
      currencies: save.currencies,
      prestigeTier: save.prestigeTier,
      research: save.research,
      unlockedEquipment: save.unlockedEquipment,
      equipped: save.equipped,
    }},
    expected: { ...result, currencies: reference.currencies, unlockedEquipment: reference.unlockedEquipment, equipped: reference.equipped },
  };
});

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'equipment_bulk_manufacturing_parity_runner'], {
  input: requests.map(({ request }) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust bulk equipment-manufacturing runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);
for (let index = 0; index < requests.length; index += 1) {
  compare(`scenario[${requests[index].label}]`, requests[index].expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript bulk equipment purchasing parity passed: ${requests.length} scenarios across ${EQUIPMENT_ITEMS.length} canonical equipment items.`);
