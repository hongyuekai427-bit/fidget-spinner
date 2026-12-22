import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createDefaultSave } from '../src/game/physics';
import { validateSavePayload } from '../src/game/save';

const base = createDefaultSave();
const cases: unknown[] = [
  { ...base, savedAt: 1234 },
  {
    version: 1, savedAt: 5678,
    currencies: { spinPoints: 12, researchData: 3, materials: 4, prestigeTokens: 2 },
    bearingUpgrades: { bearing_tier_2: 1 }, bodyUpgrades: { body_tier_3: 2 },
    unlockedTierIds: ['existing_tier'], unlockedTunings: ['tune_precision', 'tune_precision'],
    activeTuningId: '', unlockedMaterials: [], unlockedEquipment: [],
    equipped: { bearing: 'eq_br_precision' },
    stats: { totalRevolutions: 9.8, totalSpins: -4, fractionalRevolutions: 2.5 },
    bearingCondition: 120, mechanicalCondition: -5, prestigeCount: -1, prestigeTier: 3,
    audio: { muted: true }, graphics: { preset: 'LOW' }, activeTechnique: 'reverse',
  },
  {
    version: 1, savedAt: 99,
    currencies: { spinPoints: -5, researchData: 2, materials: 1, revolutions: -3, prestigeTokens: 0 },
    stats: { totalSpins: 8, totalRevolutions: 12, fractionalRevolutions: -3.2,
      totalSpinTimeSec: -10, longestSpinSec: 4, peakRpmEver: -1, lifetimeSpinPoints: 50,
      lifetimeResearchData: 2, lifetimeMaterials: 1, bestStabilityAtHighRpm: -2,
      totalMaintenanceCount: 6, spinHistory: [] },
    unlockedTunings: ['tune_balanced', 'tune_balanced', 'tune_reverse'],
    unlockedMaterials: ['plastic_abs'], unlockedEquipment: ['eq_br_rusted'],
  },
  // Mixed-type lists are filtered instead of rejecting the whole save.
  { version: 1, savedAt: 5, currencies: {}, research: ['a', 1, null],
    unlockedTierIds: ['a', 'a', 7], unlockedTunings: ['tune_x', 4, 'tune_x'],
    unlockedMaterials: [1], unlockedEquipment: ['eq_br_rusted', null],
    completedChallenges: ['c', false], claimedMilestones: ['m', {}] },
  { version: 1, savedAt: 5, currencies: {}, research: null,
    unlockedTierIds: null, unlockedTunings: null, unlockedMaterials: null,
    unlockedEquipment: null, completedChallenges: null, claimedMilestones: null },
  // Maps are accepted only as plain objects; their values are preserved verbatim.
  { version: 1, savedAt: 5, currencies: {}, bearingUpgrades: null, bodyUpgrades: [],
    calibrationLevels: 'bad', equipmentLevels: { a: '2' }, evolutions: { b: null },
    prestigeUpgrades: { c: { level: 2 } } },
  { version: 1, savedAt: 5, currencies: {}, equipped: null },
  { version: 1, savedAt: 5, currencies: {}, equipped: { bearing: 5, customSlot: null } },
  { version: 1, savedAt: 5, currencies: {}, evolutionHistory: [{ id: 'a' }, null, 3] },
  { version: 1, savedAt: 5, currencies: {}, stats: null },
  { version: 1, savedAt: 5, currencies: {}, stats: { totalSpins: '3', spinHistory: [{ timestamp: 1 }] } },
  { version: 1, savedAt: 5, currencies: {}, stats: { spinHistory: Array.from({ length: 41 }, (_, i) => ({ timestamp: i })) } },
  { version: 1, savedAt: 5, currencies: {}, prestigeCount: null, prestigeTier: '3',
    bearingCondition: '90', mechanicalCondition: null, activeTechnique: null,
    activeTuningId: null, selectedMaterialId: null },
  { version: 1, savedAt: 5, currencies: {}, audio: null, graphics: null },
  { version: 1, savedAt: 5, currencies: {}, audio: { customAudioFlag: true, masterVolume: 'loud' },
    graphics: { bloomEnabled: 'no', customGraphicsFlag: 'x' } },
  { version: 1, savedAt: 5, currencies: {}, evolutionHistory: [{ id: 'a', custom: 3 }],
    stats: { spinHistory: [{ timestamp: 1, custom: 4 }] } },
  { version: 1, savedAt: 5, currencies: [], stats: { totalRevolutions: 9.8 } },
  { version: 1, savedAt: 5, currencies: {}, unlockedTierIds: ['a', 'a'],
    bearingUpgrades: { z: 1, a: 1 } },
  { magic: 'INFINITE_SPIN_SAVE', version: 1, savedAt: 5, currencies: {} },
  { version: 1, currencies: {} },
  { version: 2, savedAt: 7, currencies: {} },
  { savedAt: 7, currencies: {} },
  { version: '1', savedAt: 7, currencies: {} },
  // Missing/invalid savedAt must use the exact host-provided clock in both runtimes.
  { version: 1, currencies: {} },
  { version: 1, savedAt: -1, currencies: {} },
  { version: 1, savedAt: '5', currencies: {} },
];


const generatedCases: unknown[] = [];
const fixture = (overrides: Record<string, unknown>) => ({ ...base, savedAt: 5, ...overrides });
const listFields = [
  'unlockedTierIds','unlockedTunings','unlockedMaterials','unlockedEquipment',
  'research','completedChallenges','claimedMilestones',
];
for (const field of listFields) {
  for (const value of [null, 7, 'not-an-array', [], [1, null, 'kept'], ['dup', 'dup']]) {
    generatedCases.push(fixture({ [field]: value }));
  }
}
const mapFields = [
  'bearingUpgrades','bodyUpgrades','calibrationLevels',
  'equipmentLevels','evolutions','prestigeUpgrades',
];
for (const field of mapFields) {
  for (const value of [null, [], 'not-an-object', { z: 1, a: 1 }, { key: '2' }]) {
    generatedCases.push(fixture({ [field]: value }));
  }
}
for (const field of ['prestigeCount','prestigeTier','bearingCondition','mechanicalCondition','savedAt']) {
  for (const value of [null, '7', -1, 3]) generatedCases.push(fixture({ [field]: value }));
}
for (const field of ['spinPoints','researchData','materials','revolutions','prestigeTokens']) {
  for (const value of [null, '7', -1, 3]) generatedCases.push(fixture({ currencies: { [field]: value } }));
}
const statNumberFields = [
  'totalSpins','totalRevolutions','fractionalRevolutions','totalSpinTimeSec','longestSpinSec',
  'peakRpmEver','lifetimeSpinPoints','lifetimeResearchData','lifetimeMaterials',
  'bestStabilityAtHighRpm','totalMaintenanceCount',
];
for (const field of statNumberFields) {
  for (const value of [null, '7', -1, 3]) generatedCases.push(fixture({ stats: { [field]: value } }));
}
for (const field of ['activeTuningId','selectedMaterialId','activeTechnique']) {
  for (const value of [null, 5, '', 'custom']) generatedCases.push(fixture({ [field]: value }));
}
for (const value of [null, [], 'bad', { bearing: 5, customSlot: null }]) {
  generatedCases.push(fixture({ equipped: value }));
}
for (const value of [null, [], 'bad', { customAudioFlag: true, masterVolume: 'loud' }]) {
  generatedCases.push(fixture({ audio: value }));
}
for (const value of [null, [], 'bad', { customGraphicsFlag: 'x', bloomEnabled: 'no' }]) {
  generatedCases.push(fixture({ graphics: value }));
}
for (const value of [null, [], 'bad', [{ id: 'partial' }], Array.from({ length: 121 }, (_, i) => ({ id: String(i) }))]) {
  generatedCases.push(fixture({ evolutionHistory: value }));
}
for (const value of [null, [], 'bad', [{ timestamp: 1 }], Array.from({ length: 41 }, (_, i) => ({ timestamp: i }))]) {
  generatedCases.push(fixture({ stats: { spinHistory: value } }));
}
cases.push(...generatedCases);

const rawJsonCases = [
  '{"version":1,"savedAt":1e400,"currencies":{}}',
  '{"version":1,"savedAt":5,"currencies":{},"activeTechnique":"\\ud800"}',
  '{"version":1,"savedAt":5,"currencies":{},"activeTechnique":"\\udfff"}',
  '{"version":1,"savedAt":5,"currencies":{},"activeTechnique":"\\ud83d\\ude00"}',
  '{"version":1,"savedAt":5,"currencies":{},"activeTechnique":"__SPINNER_UTF16_UNIT_D800__"}',
  '{"version":1,"savedAt":5,"currencies":{},"bearingUpgrades":{"overflow":1e400}}',
];
const allCases = [...cases, ...rawJsonCases.map((raw) => JSON.parse(raw))];
const requests = [...cases.map((payload) => JSON.stringify(payload)), ...rawJsonCases];
const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'save_parity_runner'],
  { input: requests.join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust save parity runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
assert.equal(lines.length, allCases.length, `Expected ${cases.length} Rust responses, received ${lines.length}. ${rust.stderr}`);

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

const originalNow = Date.now;
Date.now = () => 1700000000000;
try {
  for (let index = 0; index < allCases.length; index += 1) {
    const expected = validateSavePayload(allCases[index]);
    const actual = JSON.parse(lines[index]) as { ok: boolean; data?: unknown; error?: string };
    assert.equal(actual.ok, expected !== null,
      `case[${index}] acceptance mismatch: TS=${expected !== null}, Rust=${actual.ok}; ${actual.error ?? ''}`);
    if (expected !== null) {
      assert.deepEqual(normalize(actual.data), normalize(expected), `case[${index}] normalized save mismatch`);
    }
  }
} finally {
  Date.now = originalNow;
}
console.log(`Rust/TypeScript save normalization parity passed: ${allCases.length} cases.`);
