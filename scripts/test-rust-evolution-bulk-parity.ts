import { spawnSync } from 'node:child_process';
import { EVOLUTIONS } from '../src/game/data/evolutions';
import { buyAllEvolutionsHighestTierFirst } from '../src/game/evolutionManufacturingRules';
import { createDefaultSave } from '../src/game/physics';

const nodes = EVOLUTIONS.map(({ id, category, name, stages, prerequisites, minPrestige, minBearingNodes, minBodyNodes, costSpinPoints, costResearch, costMaterials, costRevolutions, costPrestige }) =>
  ({ id, category, name, stages, prerequisites, minPrestige, minBearingNodes, minBodyNodes, costSpinPoints, costResearch, costMaterials, costRevolutions, costPrestige }));
const scenarios: Array<{ label: string; action: 'buy' | 'upgrade'; funds: number[]; prestige: number; bearing: number; body: number; evolutions: Record<string, number> }> = [
  { label: 'no resources', action: 'buy', funds: [0, 0, 0, 0, 0], prestige: 0, bearing: 0, body: 0, evolutions: {} },
  { label: 'starter purchase eligibility', action: 'buy', funds: [10000, 100, 100, 1000, 0], prestige: 0, bearing: 12, body: 12, evolutions: {} },
  { label: 'shared resource constraints', action: 'buy', funds: [50000, 500, 500, 3000, 0], prestige: 0, bearing: 30, body: 30, evolutions: { evo_br_endurance: 1 } },
  { label: 'upgrade existing paths', action: 'upgrade', funds: [500000, 2000, 2000, 10000, 10], prestige: 2, bearing: 60, body: 60, evolutions: { evo_br_endurance: 2, evo_wt_rim_bias: 1, evo_bd_aero: 1, evo_hy_enduro_gyro: 1 } },
  { label: 'full endgame funds', action: 'buy', funds: [5000000, 10000, 10000, 50000, 100], prestige: 3, bearing: 100, body: 100, evolutions: { evo_br_endurance: 1, evo_wt_rim_bias: 1, evo_bd_aero: 1, evo_mt_grain: 1, evo_lb_dry_path: 1, evo_st_balance: 1 } },
  { label: 'blocked mixed prerequisites', action: 'upgrade', funds: [1000000, 5000, 5000, 20000, 50], prestige: 1, bearing: 45, body: 45, evolutions: { evo_br_endurance: 4, evo_br_ceramic_asc: 2, evo_wt_rim_bias: 3, evo_bd_aero: 2, evo_mt_grain: 2 } },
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

const nowMs = 1_765_000_000_123;
const requests = scenarios.map((scenario) => {
  const save = createDefaultSave();
  save.currencies = { spinPoints: scenario.funds[0], researchData: scenario.funds[1], materials: scenario.funds[2], revolutions: scenario.funds[3], prestigeTokens: scenario.funds[4] };
  save.prestigeTier = scenario.prestige;
  save.bearingUpgrades = scenario.bearing ? { fixture: scenario.bearing } : {};
  save.bodyUpgrades = scenario.body ? { fixture: scenario.body } : {};
  save.evolutions = { ...scenario.evolutions };
  const reference = { currencies: { ...save.currencies }, evolutions: { ...save.evolutions }, evolutionHistory: [...save.evolutionHistory], prestigeTier: save.prestigeTier, bearingUpgrades: { ...save.bearingUpgrades }, bodyUpgrades: { ...save.bodyUpgrades } };
  const result = buyAllEvolutionsHighestTierFirst(reference, scenario.action as 'buy' | 'upgrade', nowMs);
  return { label: scenario.label, request: { nodes, save: { currencies: save.currencies, evolutions: save.evolutions, evolutionHistory: save.evolutionHistory, prestigeTier: save.prestigeTier, bearingUpgrades: save.bearingUpgrades, bodyUpgrades: save.bodyUpgrades }, action: scenario.action, nowMs },
    expected: { ...result, currencies: reference.currencies, evolutions: reference.evolutions, evolutionHistory: reference.evolutionHistory } };
});
const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'evolution_bulk_manufacturing_parity_runner'], { input: requests.map(({ request }) => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' });
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust bulk evolution runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);
for (let i = 0; i < requests.length; i++) compare(`scenario[${requests[i].label}]`, requests[i].expected, JSON.parse(lines[i]));
console.log(`Rust/TypeScript bulk evolution purchasing parity passed: ${requests.length} scenarios across ${EVOLUTIONS.length} canonical evolutions.`);
