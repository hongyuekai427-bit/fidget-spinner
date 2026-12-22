import { spawnSync } from 'node:child_process';
import {
  applyBrakeStop,
  applyManualSpin,
  computeEffectiveStats,
  createDefaultSave,
  createInitialPhysics,
  stepPhysics,
} from '../src/game/physics';
import type { PhysicsState, SpinTechniqueId } from '../src/game/types';

const tolerance = 1e-9;
const save = createDefaultSave();
const stats = computeEffectiveStats(save);
const statsJson = {
  ...stats,
  visualTraits: Array.from(stats.visualTraits),
};

function stateWith(overrides: Partial<PhysicsState>): PhysicsState {
  return { ...createInitialPhysics(save), ...overrides };
}

type Case = {
  operation: 'step' | 'manualSpin' | 'brake';
  state: PhysicsState;
  dt?: number;
  technique?: SpinTechniqueId;
  strength?: number;
  overrideDirection?: -1 | 1;
};

const cases: Case[] = [
  { operation: 'step', state: stateWith({ angularVelocity: 120, isSpinning: true, currentSpinTime: 2.4, currentSpinPeakRpm: 1200 }), dt: 1 / 60, technique: 'precision' },
  { operation: 'step', state: stateWith({ angularVelocity: -85, isSpinning: true, temperatureC: 67, bearingCondition: 64, mechanicalCondition: 72 }), dt: 0.033, technique: 'power' },
  { operation: 'step', state: stateWith({ angularVelocity: 0.15, isSpinning: true, currentSpinTime: 9.2, currentSpinPeakRpm: 880, stability: 91 }), dt: 0.016, technique: 'gentle' },
  { operation: 'step', state: stateWith({ angularVelocity: 42, isSpinning: true, temperatureC: 92, bearingCondition: 20, mechanicalCondition: 25 }), dt: 0.1, technique: 'burst' },
  { operation: 'step', state: stateWith({ angularVelocity: -260, isSpinning: true, currentSpinTime: 15, currentSpinPeakRpm: 2400 }), dt: 0.25, technique: 'reverse' },
  { operation: 'manualSpin', state: stateWith({}), technique: 'gentle', strength: 0.25 },
  { operation: 'manualSpin', state: stateWith({ angularVelocity: -45, isSpinning: true, currentSpinTime: 3, currentSpinPeakRpm: 500 }), technique: 'power', strength: 0.9 },
  { operation: 'manualSpin', state: stateWith({}), technique: 'reverse', strength: 1.05, overrideDirection: 1 },
  { operation: 'manualSpin', state: stateWith({}), technique: 'burst', strength: 100 },
  { operation: 'brake', state: stateWith({ angularVelocity: -120, rpm: 120 * 60 / (Math.PI * 2), temperatureC: 43 }) },
  { operation: 'brake', state: stateWith({ angularVelocity: 1, rpm: 1, temperatureC: 91 }) },
];

const requests = cases.map((testCase) => ({
  ...testCase,
  stats: statsJson,
}));
const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'physics_parity_runner'],
  { input: requests.map((request) => JSON.stringify(request)).join('\\n') + '\\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) {
  throw new Error('Rust parity runner failed: ' + rust.stderr);
}
const rustLines = rust.stdout.trim().split(/\\r?\\n/);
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
  const tsState = structuredClone(testCase.state);
  let tsResult: unknown = null;
  if (testCase.operation === 'step') {
    tsResult = stepPhysics(tsState, stats, testCase.dt!, testCase.technique!);
  } else if (testCase.operation === 'manualSpin') {
    applyManualSpin(tsState, stats, testCase.technique!, testCase.strength, testCase.overrideDirection);
  } else {
    tsResult = applyBrakeStop(tsState);
  }

  const rustResponse = JSON.parse(rustLines[index]) as { state: PhysicsState; result: unknown; error?: string };
  if (rustResponse.error) throw new Error(`Case ${index + 1}: ${rustResponse.error}`);
  compare(`case[${index}].state`, tsState, rustResponse.state);
  compare(`case[${index}].result`, tsResult, rustResponse.result);
}

console.log(`Rust/TypeScript physics parity passed: ${cases.length} cases (relative tolerance ${tolerance}).`);
