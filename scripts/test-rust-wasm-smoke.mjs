import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const wasm = await import('../target/wasm-pkg/spinner_core.js');
const wasmBytes = await readFile(new URL('../target/wasm-pkg/spinner_core_bg.wasm', import.meta.url));
await wasm.default(wasmBytes);

assert.equal(wasm.core_abi_version(), 1, 'unexpected WASM ABI version');
assert.equal(typeof wasm.step_physics_json, 'function');
assert.equal(typeof wasm.apply_manual_spin_json, 'function');
assert.equal(typeof wasm.apply_brake_stop_json, 'function');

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

assert.throws(
  () => wasm.step_physics_json('{invalid-json'),
  'malformed JSON should be rejected at the WASM boundary',
);

console.log('Rust WASM JavaScript smoke test passed: ABI, exports, brake call, and invalid-input handling.');
