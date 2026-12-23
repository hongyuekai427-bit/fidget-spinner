import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { applyFixedRevolutionReward, createDefaultSave } from '../src/game/physics';
import { computeChecksum, deserializeSave, serializeSave, validateSavePayload } from '../src/game/save';
import type { SaveDataV1 } from '../src/game/types';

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


// Verify JSON.stringify canonicalization and the UTF-16 FNV-1a checksum
// independently of the save schema.
const canonicalInputs = [
  '{"z":1,"a":2}',
  '{"10":"ten","2":"two","x":1,"1":"one","01":"leading"}',
  '{"n":1.0,"small":1e-6,"tiny":1e-7,"large":1e20,"huge":1e21}',
  '{"n":1e400,"negativeZero":-0}',
  '{"nested":{"9":"nine","3":"three","b":1,"a":2}}',
  '{"unicode":"雪🌌 café","control":"\\n\\t\\b"}',
  '{"lone":"\\ud800","low":"\\udfff","pair":"\\ud83d\\ude00"}',
  '{"marker":"__SPINNER_UTF16_UNIT_D800__"}',
];
// Deterministic raw IEEE-754 samples exercise shortest-roundtrip formatting.
const numberBuffer = new ArrayBuffer(8);
const numberView = new DataView(numberBuffer);
let numberSeed = 0x6a09e667f3bcc909n;
for (let index = 0; index < 256; index += 1) {
  numberSeed = BigInt.asUintN(64, numberSeed * 6364136223846793005n + 1442695040888963407n);
  numberView.setBigUint64(0, numberSeed, false);
  const value = numberView.getFloat64(0, false);
  if (Number.isFinite(value)) canonicalInputs.push(JSON.stringify({ value }));
}
const canonicalRun = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'save_parity_runner'],
  { input: canonicalInputs.map((raw) => '__SPINNER_CANONICAL_JSON__' + raw).join('\n') + '\n', encoding: 'utf8' },
);
if (canonicalRun.error) throw canonicalRun.error;
if (canonicalRun.status !== 0) throw new Error('Rust canonical JSON runner failed: ' + canonicalRun.stderr);
const canonicalLines = canonicalRun.stdout.trim().split(/\r?\n/);
assert.equal(canonicalLines.length, canonicalInputs.length);
for (let index = 0; index < canonicalInputs.length; index += 1) {
  const expectedCanonical = JSON.stringify(JSON.parse(canonicalInputs[index]));
  const actual = JSON.parse(canonicalLines[index]) as { ok: boolean; canonical?: string; checksum?: string; error?: string };
  assert.equal(actual.ok, true, `canonical JSON case[${index}] failed: ${actual.error ?? ''}`);
  assert.equal(actual.canonical, expectedCanonical, `JSON.stringify mismatch in canonical case[${index}]`);
  assert.equal(actual.checksum, computeChecksum(expectedCanonical), `FNV-1a UTF-16 mismatch in canonical case[${index}]`);
}

// Verify actual envelope handling, including checksum rejection and legacy fallback.
const envelopePayload = { ...base, savedAt: 4567 };
const envelopePayloadJson = JSON.stringify(envelopePayload);
const validEnvelope = JSON.stringify({
  magic: 'INFINITE_SPIN_SAVE',
  version: 1,
  checksum: computeChecksum(envelopePayloadJson),
  payload: envelopePayload,
});
const envelopeInputs = [
  validEnvelope,
  JSON.stringify({ magic: 'INFINITE_SPIN_SAVE', version: 1, checksum: '00000000', payload: envelopePayload }),
  JSON.stringify({ magic: 'INFINITE_SPIN_SAVE', version: 1, checksum: computeChecksum(envelopePayloadJson), payload: { ...envelopePayload, savedAt: 4568 } }),
  JSON.stringify(envelopePayload),
  JSON.stringify({ magic: 'INFINITE_SPIN_SAVE', version: 1, currencies: {} }),
  JSON.stringify({ magic: 'INFINITE_SPIN_SAVE', version: 1, checksum: '00000000', payload: null, currencies: {} }),
];
const envelopeRun = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'save_parity_runner'],
  { input: envelopeInputs.join('\n') + '\n', encoding: 'utf8' },
);
if (envelopeRun.error) throw envelopeRun.error;
if (envelopeRun.status !== 0) throw new Error('Rust envelope parity runner failed: ' + envelopeRun.stderr);
const envelopeLines = envelopeRun.stdout.trim().split(/\r?\n/);
assert.equal(envelopeLines.length, envelopeInputs.length);
const envelopeOriginalNow = Date.now;
Date.now = () => 1700000000000;
try {
  for (let index = 0; index < envelopeInputs.length; index += 1) {
    const expected = deserializeSave(envelopeInputs[index]);
    const actual = JSON.parse(envelopeLines[index]) as { ok: boolean; data?: unknown; error?: string };
    assert.equal(actual.ok, expected.ok, `envelope case[${index}] acceptance mismatch: TS=${expected.ok}, Rust=${actual.ok}; ${actual.error ?? ''}`);
    if (expected.ok && actual.data) {
      assert.deepEqual(normalize(actual.data), normalize(expected.data), `envelope case[${index}] payload mismatch`);
    }
  }
} finally {
  Date.now = envelopeOriginalNow;
}

// Verify Rust emits the exact same timestamped envelope bytes as serializeSave.
const serializationInputs: SaveDataV1[] = [
  base,
  { ...base, savedAt: 1234 },
  { ...base, bearingUpgrades: { '10': 2, '2': 1, custom: 3 }, audio: { masterVolume: 0.1, custom: true } } as unknown as SaveDataV1,
];
const serializationOriginalNow = Date.now;
Date.now = () => 1700000000000;
let expectedSerialized: string[];
try {
  expectedSerialized = serializationInputs.map((save) => serializeSave(save));
} finally {
  Date.now = serializationOriginalNow;
}
const serializationRun = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'save_parity_runner'],
  { input: serializationInputs.map((save) => '__SPINNER_ENCODE_ENVELOPE__' + JSON.stringify(save)).join('\n') + '\n', encoding: 'utf8' },
);
if (serializationRun.error) throw serializationRun.error;
if (serializationRun.status !== 0) throw new Error('Rust envelope serialization runner failed: ' + serializationRun.stderr);
const serializationLines = serializationRun.stdout.trim().split(/\r?\n/);
assert.equal(serializationLines.length, serializationInputs.length);
for (let index = 0; index < serializationInputs.length; index += 1) {
  const actual = JSON.parse(serializationLines[index]) as { ok: boolean; serialized?: string };
  assert.equal(actual.ok, true, `envelope serialization case[${index}] failed`);
  assert.equal(actual.serialized, expectedSerialized[index], `serialized envelope mismatch in case[${index}]`);
}

const revolutionSequences = [
  [0.4, 0.5, 0.3, 10.9],
  Array.from({ length: 20 }, () => [0.25, -0.25]).flat(),
  [-1.35, -0.65],
  [0.6, -1.4, 0.8, 0.2],
  [0.9999999995, 0.0000000005],
  [2.75, -0.5, -1.25, 0.125],
];
const revolutionRequests: Array<{ save: unknown; signedRevolutionsDelta: number }> = [];
const revolutionExpected: Array<{ earned: number; save: unknown }> = [];
for (const sequence of revolutionSequences) {
  const working = structuredClone(base);
  for (const delta of sequence) {
    const before = structuredClone(working);
    const earned = applyFixedRevolutionReward(working, delta);
    revolutionRequests.push({ save: before, signedRevolutionsDelta: delta });
    revolutionExpected.push({ earned, save: structuredClone(working) });
  }
}
const revolutionRun = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'save_parity_runner'],
  { input: revolutionRequests.map((request) => '__SPINNER_REV_REWARD__' + JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' },
);
if (revolutionRun.error) throw revolutionRun.error;
if (revolutionRun.status !== 0) throw new Error('Rust REV reward parity runner failed: ' + revolutionRun.stderr);
const revolutionLines = revolutionRun.stdout.trim().split(/\r?\n/);
assert.equal(revolutionLines.length, revolutionRequests.length);
for (let index = 0; index < revolutionRequests.length; index += 1) {
  const actual = JSON.parse(revolutionLines[index]) as { earned: number; save: unknown };
  assert.equal(actual.earned, revolutionExpected[index].earned, `REV reward mismatch in case[${index}]`);
  assert.deepEqual(normalize(actual.save), normalize(revolutionExpected[index].save), `REV save mutation mismatch in case[${index}]`);
}
console.log(`Rust/TypeScript fixed REV reward parity passed: ${revolutionRequests.length} sequential mutation cases.`);

console.log(`Rust/TypeScript checksum and envelope parity passed: ${canonicalInputs.length} canonicalization cases, ${envelopeInputs.length} decode cases, ${serializationInputs.length} serialization cases.`);
