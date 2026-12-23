import { spawnSync } from 'node:child_process';
import { PRESTIGE_TIERS } from '../src/game/data/researchAndPrestige';
import { performPrestigeReset } from '../src/game/prestigeRules';
import { createDefaultSave } from '../src/game/physics';

const nowMs = 1_798_000_123_456;
const maxTier = PRESTIGE_TIERS[PRESTIGE_TIERS.length - 1]?.tier ?? 0;
const scenarios: Array<{ prestigeTier: number; lifetimeSpinPoints: number; currencies?: Partial<ReturnType<typeof createDefaultSave>['currencies']> }> = [
  { prestigeTier: 0, lifetimeSpinPoints: 0 },
  { prestigeTier: 0, lifetimeSpinPoints: 9_999 },
  { prestigeTier: 0, lifetimeSpinPoints: 10_000 },
  { prestigeTier: 1, lifetimeSpinPoints: 1_000_000 },
  { prestigeTier: maxTier, lifetimeSpinPoints: 1_000_000_000 },
  { prestigeTier: maxTier + 8, lifetimeSpinPoints: 100_000_000_000 },
  { prestigeTier: 2, lifetimeSpinPoints: 25_000, currencies: { researchData: 123.99, materials: 234.99, revolutions: 567.25, prestigeTokens: 11.75, spinPoints: 999 } },
  { prestigeTier: 3, lifetimeSpinPoints: 8_000_000, currencies: { researchData: 0, materials: 1, revolutions: 0, prestigeTokens: 0, spinPoints: 0 } },
];

const requests = scenarios.map((scenario, index) => {
  const save = createDefaultSave();
  save.prestigeTier = scenario.prestigeTier;
  save.stats.lifetimeSpinPoints = scenario.lifetimeSpinPoints;
  save.currencies = {
    spinPoints: 9_876.5,
    researchData: 1_234.99,
    materials: 987.99,
    revolutions: 321.25,
    prestigeTokens: 17.5,
    ...scenario.currencies,
  };
  save.bearingUpgrades = { br_raceway_1: 4, br_cage_2: 2 };
  save.bodyUpgrades = { bw_mass_1: 3 };
  save.unlockedTierIds = ['br_raceway_3', 'bw_mass_2'];
  save.unlockedMaterials = ['plastic_abs', 'titanium'];
  save.selectedMaterialId = 'titanium';
  save.equipmentLevels = { eq_br_rusted: 8 };
  save.evolutions = { evo_spin_core: 3, evo_harmonic: 1 };
  save.research = ['res_met_1', 'res_met_2'];
  save.prestigeCount = index + 4;
  save.prestigeUpgrades = { pr_friction: 2, pr_spin_points: 1 };
  save.savedAt = 1_700_000_000_000 + index;
  return { save, tiers: PRESTIGE_TIERS, nowMs };
});

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'prestige_reset_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\\n') + '\\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust prestige reset runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\\r?\\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);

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

for (let index = 0; index < requests.length; index += 1) {
  const expected = performPrestigeReset(requests[index].save, nowMs);
  compare(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript prestige reset parity passed: ${requests.length} complete-save scenarios across ${PRESTIGE_TIERS.length} canonical prestige tiers.`);
