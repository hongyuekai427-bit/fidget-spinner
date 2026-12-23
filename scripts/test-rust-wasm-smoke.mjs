import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const wasm = await import('../target/wasm-pkg/spinner_core.js');
const wasmBytes = await readFile(new URL('../target/wasm-pkg/spinner_core_bg.wasm', import.meta.url));
await wasm.default(wasmBytes);

assert.equal(wasm.core_abi_version(), 1, 'unexpected WASM ABI version');
assert.equal(typeof wasm.step_physics_json, 'function');
assert.equal(typeof wasm.apply_manual_spin_json, 'function');
assert.equal(typeof wasm.apply_brake_stop_json, 'function');
assert.equal(typeof wasm.normalize_save_json, 'function');
assert.equal(typeof wasm.encode_save_envelope_json, 'function');
assert.equal(typeof wasm.compute_save_checksum_json, 'function');
assert.equal(typeof wasm.process_json, 'function');

const idleState = {
  angularVelocity: 0,
  angularAcceleration: 0,
  angle: 0,
  rpm: 0,
  direction: 0,
  angularMomentum: 0,
  temperatureC: 24,
  vibration: 0,
  stability: 45,
  spinQuality: 'D',
  isSpinning: false,
  currentSpinTime: 0,
  lastSpinTime: 0,
  currentSpinPeakRpm: 0,
  lastSpinPeakRpm: 0,
  bearingCondition: 82,
  mechanicalCondition: 88,
  lastTorqueFriction: 0,
  lastTorqueAero: 0,
  estimatedRemainingSec: 0,
};

const brake = JSON.parse(wasm.apply_brake_stop_json(JSON.stringify({ state: idleState })));
assert.equal(brake.previousRpm, 0);
assert.equal(brake.state.angularVelocity, 0);
assert.equal(brake.state.isSpinning, false);
assert.equal(brake.state.temperatureC, 24);

const dispatchedSave = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'normalizeSave',
  saveJson: '{"version":1,"currencies":{}}',
  nowMs: 1700000000000,
})));
assert.equal(dispatchedSave.save.savedAt, 1700000000000);
assert.equal(dispatchedSave.save.currencies.spinPoints, 0);

const dispatchedEnvelope = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'encodeSave',
  saveJson: '{"version":1,"currencies":{"spinPoints":0}}',
  nowMs: 1700000000001,
})));
assert.equal(typeof dispatchedEnvelope.json, 'string');
const dispatchedEnvelopePayload = JSON.parse(dispatchedEnvelope.json);
assert.equal(dispatchedEnvelopePayload.magic, 'INFINITE_SPIN_SAVE');

const dispatchedChecksum = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'checksum',
  json: '{}',
})));
assert.equal(typeof dispatchedChecksum.checksum, 'string');
assert.ok(dispatchedChecksum.checksum.length > 0);

const effectiveStatsCatalog = JSON.stringify({
  materials: [{
    id: 'test_material', name: 'Test material', tier: 1,
    density: 1, stiffness: 1, roughness: 0.5, metalness: 0,
    colorHex: 16777215, accentHex: 16777215, acousticPitch: 1,
    acousticDamping: 1, unlockCost: 0, costCurrency: 'spinPoints',
    description: '', tradeoff: '', stats: {},
  }],
  bearingUpgrades: {}, bodyUpgrades: {}, equipment: [], evolutions: [],
  research: [], prestigeTiers: [], prestigeUpgrades: [], calibrations: [], tunings: [],
});
const dispatchedEffectiveStats = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'computeEffectiveStats',
  catalogJson: effectiveStatsCatalog,
  saveJson: JSON.stringify({ selectedMaterialId: 'test_material' }),
})));
assert.equal(dispatchedEffectiveStats.bodyMaterial.id, 'test_material');
assert.equal(dispatchedEffectiveStats.massGrams, 22);

const missingEffectiveStatsCatalog = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'computeEffectiveStats',
})));
assert.equal(missingEffectiveStatsCatalog.error, 'Missing catalogJson for computeEffectiveStats operation');

const unknownOperation = JSON.parse(wasm.process_json(JSON.stringify({ operation: 'notAnOperation' })));
assert.match(unknownOperation.error, /Unknown operation/);
const malformedDispatch = JSON.parse(wasm.process_json('{invalid-json'));
assert.equal(typeof malformedDispatch.error, 'string');

const missingOperation = JSON.parse(wasm.process_json('{}'));
assert.equal(missingOperation.error, 'Missing operation');
const unknownWithMalformedUnusedField = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'notAnOperation',
  state: 17,
})));
assert.equal(unknownWithMalformedUnusedField.error, 'Unknown operation: notAnOperation');
const missingSavePayload = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'normalizeSave',
})));
assert.equal(missingSavePayload.error, 'Missing saveJson for normalizeSave operation');
const missingStepState = JSON.parse(wasm.process_json(JSON.stringify({
  operation: 'step',
})));
assert.match(missingStepState.error, /Invalid step request/);

const normalizedSave = JSON.parse(wasm.normalize_save_json('{"version":1,"currencies":{}}', 1700000000000));
assert.equal(normalizedSave.savedAt, 1700000000000);
assert.equal(normalizedSave.currencies.spinPoints, 0);

const encodedSave = wasm.encode_save_envelope_json(JSON.stringify(normalizedSave), 1700000000001);
const envelope = JSON.parse(encodedSave);
assert.equal(envelope.magic, 'INFINITE_SPIN_SAVE');
assert.equal(envelope.payload.savedAt, 1700000000001);
assert.equal(envelope.checksum, wasm.compute_save_checksum_json(JSON.stringify(envelope.payload)));
const roundTrippedSave = JSON.parse(wasm.normalize_save_json(encodedSave, 1700000000002));
assert.equal(roundTrippedSave.savedAt, 1700000000001);
assert.equal(roundTrippedSave.version, normalizedSave.version);
assert.deepEqual(roundTrippedSave.currencies, normalizedSave.currencies);

assert.throws(
  () => wasm.step_physics_json('{invalid-json'),
  'malformed JSON should be rejected at the WASM boundary',
);

console.log('Rust WASM JavaScript smoke test passed: physics, save, effective-stats dispatch, envelope round-trip, checksum, and JSON error handling.');
