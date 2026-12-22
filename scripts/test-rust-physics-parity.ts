import { spawnSync } from 'node:child_process';
import {
  applyBrakeStop,
  applyManualSpin,
  computeEffectiveStats,
  createDefaultSave,
  createInitialPhysics,
  stepPhysics,
} from '../src/game/physics';
import type { EffectiveStats, PhysicsState, SpinTechniqueId } from '../src/game/types';

const tolerance = 1e-9;
const save = createDefaultSave();
const baseStats = computeEffectiveStats(save);

function statsWith(overrides: Partial<EffectiveStats> = {}): EffectiveStats {
  return { ...baseStats, ...overrides };
}

function statsToJson(stats: EffectiveStats) {
  return { ...stats, visualTraits: Array.from(stats.visualTraits) };
}

function stateWith(overrides: Partial<PhysicsState>): PhysicsState {
  return { ...createInitialPhysics(save), ...overrides };
}

type Case = {
  operation: 'step' | 'manualSpin' | 'brake';
  state: PhysicsState;
  stats?: Partial<EffectiveStats>;
  dt?: number;
  technique?: SpinTechniqueId;
  strength?: number;
  overrideDirection?: -1 | 1;
};

const cases: Case[] = [
  // Time-step integration: both directions, stop transition, thermal/wear extremes,
  // timestep clamps, idle/zero-dt behavior, and custom effective-stat profiles.
  { operation: 'step', state: stateWith({ angularVelocity: 120, isSpinning: true, currentSpinTime: 2.4, currentSpinPeakRpm: 1200 }), dt: 1 / 60, technique: 'precision' },
  { operation: 'step', state: stateWith({ angularVelocity: -85, isSpinning: true, temperatureC: 67, bearingCondition: 64, mechanicalCondition: 72 }), dt: 0.033, technique: 'power' },
  { operation: 'step', state: stateWith({ angularVelocity: 0.15, isSpinning: true, currentSpinTime: 9.2, currentSpinPeakRpm: 880, stability: 91 }), dt: 0.016, technique: 'gentle' },
  { operation: 'step', state: stateWith({ angularVelocity: 42, isSpinning: true, temperatureC: 92, bearingCondition: 20, mechanicalCondition: 25 }), dt: 0.1, technique: 'burst' },
  { operation: 'step', state: stateWith({ angularVelocity: -260, isSpinning: true, currentSpinTime: 15, currentSpinPeakRpm: 2400 }), dt: 0.25, technique: 'reverse' },
  { operation: 'step', state: stateWith({ temperatureC: 80, bearingCondition: 99, mechanicalCondition: 99 }), dt: 0, technique: 'precision' },
  { operation: 'step', state: stateWith({ angularVelocity: 0.22, isSpinning: true, currentSpinTime: 5, currentSpinPeakRpm: 29.99, temperatureC: 24.01 }), dt: 0.05, technique: 'precision' },
  { operation: 'step', state: stateWith({ angularVelocity: 900, isSpinning: true, angle: Math.PI * 1999.9, temperatureC: 94.5, bearingCondition: 12, mechanicalCondition: 20 }), dt: 0.08, technique: 'burst',
    stats: { inertia: 2.8, coulombFriction: 0.025, viscousFriction: 0.0012, aeroDrag: 0.00008, heatGeneration: 1.7, durability: 0.55, vibrationFactor: 1.8, imbalance: 0.8, stabilityBase: 42, clearanceStability: 0.05, spinPointMult: 2.4, researchMult: 1.8, materialMult: 1.6 } },
  { operation: 'step', state: stateWith({ angularVelocity: -4.5, isSpinning: true, temperatureC: 55, bearingCondition: 40, mechanicalCondition: 35 }), dt: -1, technique: 'gentle',
    stats: { autoRepairPerSec: 8, thermalDissipation: 2.4, stabilityBase: 96, heatGeneration: 0.2, durability: 3.5 } },
  { operation: 'step', state: stateWith({ angularVelocity: 35, isSpinning: true, temperatureC: 24, bearingCondition: 100, mechanicalCondition: 100 }), dt: 0.1, technique: 'reverse',
    stats: { inertia: 0.8, coulombFriction: 0.004, viscousFriction: 0.0002, aeroDrag: 0.00001, clearanceStability: 0.92, autoRepairPerSec: 0 } },

  // Manual impulse: technique defaults, override directions, strength clamps,
  // reversal blending, continuity, max-RPM caps, and custom material/equipment stats.
  { operation: 'manualSpin', state: stateWith({}), technique: 'gentle', strength: 0.25 },
  { operation: 'manualSpin', state: stateWith({ angularVelocity: -45, isSpinning: true, currentSpinTime: 3, currentSpinPeakRpm: 500 }), technique: 'power', strength: 0.9 },
  { operation: 'manualSpin', state: stateWith({}), technique: 'reverse', strength: 1.05, overrideDirection: 1 },
  { operation: 'manualSpin', state: stateWith({}), technique: 'burst', strength: 100 },
  { operation: 'manualSpin', state: stateWith({ angularVelocity: 25, isSpinning: true, currentSpinTime: 7, currentSpinPeakRpm: 900 }), technique: 'reverse', strength: 0.8, overrideDirection: -1,
    stats: { inertia: 3.6, spinTorque: 2.2, maxRpm: 1250, heatGeneration: 1.4, durability: 0.65 } },
  { operation: 'manualSpin', state: stateWith({ angularVelocity: -200, isSpinning: true, currentSpinTime: 2, currentSpinPeakRpm: 1500 }), technique: 'precision', strength: 0,
    stats: { inertia: 0.8, spinTorque: 0.5, maxRpm: 760, heatGeneration: 0.05, durability: 4 } },

  // Brake: normal deceleration, near-stop threshold, and temperature ceiling.
  { operation: 'brake', state: stateWith({ angularVelocity: -120, rpm: 120 * 60 / (Math.PI * 2), temperatureC: 43 }) },
  { operation: 'brake', state: stateWith({ angularVelocity: 1, rpm: 1, temperatureC: 91 }) },
  { operation: 'brake', state: stateWith({ angularVelocity: 500, rpm: 500 * 60 / (Math.PI * 2), temperatureC: 91.9 }) },
];

const requests = cases.map((testCase) => ({
  ...testCase,
  stats: statsToJson(statsWith(testCase.stats)),
}));
const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'physics_parity_runner'],
  { input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) {
  throw new Error('Rust parity runner failed: ' + rust.stderr);
}
const rustLines = rust.stdout.trim().split(/\r?\n/);
if (rustLines.length !== cases.length) {
  throw new Error(`Expected ${cases.length} Rust responses, received ${rustLines.length}. stderr: ${rust.stderr}`);
}

function compare(path: string, expected: unknown, actual: unknown): void {
  if (typeof expected === 'number' && typeof actual === 'number') {
    const delta = Math.abs(expected - actual);
    if (delta > tolerance * Math.max(1, Math.abs(expected), Math.abs(actual))) {
      throw new Error(`${path}: TypeScript=${expected}, Rust=${actual}, delta=${delta}`);
    }
    return;
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const expectedRecord = expected as Record<string, unknown>;
    const actualRecord = actual as Record<string, unknown>;
    const keys = new Set([...Object.keys(expectedRecord), ...Object.keys(actualRecord)]);
    for (const key of keys) compare(`${path}.${key}`, expectedRecord[key], actualRecord[key]);
    return;
  }
  if (expected !== actual) {
    throw new Error(`${path}: TypeScript=${String(expected)}, Rust=${String(actual)}`);
  }
}

for (let index = 0; index < cases.length; index += 1) {
  const testCase = cases[index];
  const effectiveStats = statsWith(testCase.stats);
  const tsState = structuredClone(testCase.state);
  let tsResult: unknown = null;
  if (testCase.operation === 'step') {
    tsResult = stepPhysics(tsState, effectiveStats, testCase.dt!, testCase.technique!);
  } else if (testCase.operation === 'manualSpin') {
    applyManualSpin(tsState, effectiveStats, testCase.technique!, testCase.strength, testCase.overrideDirection);
  } else {
    tsResult = applyBrakeStop(tsState);
  }

  const rustResponse = JSON.parse(rustLines[index]) as { state: PhysicsState; result: unknown; error?: string };
  if (rustResponse.error) throw new Error(`Case ${index + 1}: ${rustResponse.error}`);
  compare(`case[${index}].state`, tsState, rustResponse.state);
  compare(`case[${index}].result`, tsResult, rustResponse.result);
}

console.log(`Rust/TypeScript physics parity passed: ${cases.length} cases (relative tolerance ${tolerance}).`);
