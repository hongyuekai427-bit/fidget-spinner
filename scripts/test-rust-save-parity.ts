import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createDefaultSave } from '../src/game/physics';
import { validateSavePayload } from '../src/game/save';

const base = createDefaultSave();
const cases: unknown[] = [
  { ...base, savedAt: 1234 },
  {
    version: 1,
    savedAt: 5678,
    currencies: { spinPoints: 12, researchData: 3, materials: 4, prestigeTokens: 2 },
    bearingUpgrades: { bearing_tier_2: 1 },
    bodyUpgrades: { body_tier_3: 2 },
    unlockedTierIds: ['existing_tier'],
    unlockedTunings: ['tune_precision', 'tune_precision'],
    activeTuningId: '',
    unlockedMaterials: [],
    unlockedEquipment: [],
    equipped: { bearing: 'eq_br_precision' },
    stats: { totalRevolutions: 9.8, totalSpins: -4, fractionalRevolutions: 2.5 },
    bearingCondition: 120,
    mechanicalCondition: -5,
    prestigeCount: -1,
    prestigeTier: 3,
    audio: { muted: true },
    graphics: { preset: 'LOW' },
    activeTechnique: 'reverse',
  },
  {
    version: 1,
    savedAt: 99,
    currencies: { spinPoints: -5, researchData: 2, materials: 1, revolutions: -3, prestigeTokens: 0 },
    stats: {
      totalSpins: 8,
      totalRevolutions: 12,
      fractionalRevolutions: -3.2,
      totalSpinTimeSec: -10,
      longestSpinSec: 4,
      peakRpmEver: -1,
      lifetimeSpinPoints: 50,
      lifetimeResearchData: 2,
      lifetimeMaterials: 1,
      bestStabilityAtHighRpm: -2,
      totalMaintenanceCount: 6,
      spinHistory: [],
    },
    unlockedTunings: ['tune_balanced', 'tune_balanced', 'tune_reverse'],
    unlockedMaterials: ['plastic_abs'],
    unlockedEquipment: ['eq_br_rusted'],
  },
  { version: 1, savedAt: 7, currencies: {} },
  { version: 2, savedAt: 7, currencies: {} },
  { savedAt: 7, currencies: {} },
  { version: '1', savedAt: 7, currencies: {} },
];

const requests = cases.map((payload) => JSON.stringify(payload));
const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'save_parity_runner'],
  { input: requests.join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust save parity runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
assert.equal(lines.length, cases.length, `Expected ${cases.length} Rust responses, received ${lines.length}. ${rust.stderr}`);

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, child]) => [key, normalize(child)]),
    );
  }
  return value;
}

for (let index = 0; index < cases.length; index += 1) {
  const expected = validateSavePayload(cases[index]);
  const actual = JSON.parse(lines[index]) as { ok: boolean; data?: unknown; error?: string };
  assert.equal(actual.ok, expected !== null, `case[${index}] acceptance mismatch: TS=${expected !== null}, Rust=${actual.ok}; ${actual.error ?? ''}`);
  if (expected !== null) {
    assert.deepEqual(normalize(actual.data), normalize(expected), `case[${index}] normalized save mismatch`);
  }
}

console.log(`Rust/TypeScript save normalization parity passed: ${cases.length} cases.`);
