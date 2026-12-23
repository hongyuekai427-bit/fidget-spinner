import { spawnSync } from 'node:child_process';
import { applyFixedRevolutionReward } from '../src/game/economyRules';
import { createDefaultSave } from '../src/game/physics';

const scenarios = [
  { fractionalRevolutions: 0, totalRevolutions: 0, revolutions: 0, delta: 0 },
  { fractionalRevolutions: 0.4, totalRevolutions: 12, revolutions: 5, delta: 0.5 },
  { fractionalRevolutions: 0.9, totalRevolutions: 12, revolutions: 5, delta: 0.3 },
  { fractionalRevolutions: 0.2, totalRevolutions: 12, revolutions: 5, delta: -0.4 },
  { fractionalRevolutions: -0.2, totalRevolutions: 12, revolutions: 5, delta: -0.8 },
  { fractionalRevolutions: 1.2, totalRevolutions: 99, revolutions: 31, delta: -2.5 },
  { fractionalRevolutions: 0.9999999995, totalRevolutions: 0, revolutions: 0, delta: 1e-10 },
  { fractionalRevolutions: -0.9999999995, totalRevolutions: 0, revolutions: 0, delta: -1e-10 },
  { fractionalRevolutions: 0.75, totalRevolutions: 4, revolutions: 2, delta: 0.25 },
  { fractionalRevolutions: -0.75, totalRevolutions: 4, revolutions: 2, delta: -0.25 },
];

const requests = scenarios.map((scenario) => {
  const save = createDefaultSave();
  save.stats.fractionalRevolutions = scenario.fractionalRevolutions;
  save.stats.totalRevolutions = scenario.totalRevolutions;
  save.currencies.revolutions = scenario.revolutions;
  save.currencies.spinPoints = 123.5;
  return { save, signedRevolutionsDelta: scenario.delta };
});

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'revolution_reward_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust revolution reward runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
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
  const save = structuredClone(requests[index].save);
  const earned = applyFixedRevolutionReward(save, requests[index].signedRevolutionsDelta);
  compare(`case[${index}]`, { earned, save }, JSON.parse(lines[index]));
}

for (const invalidDelta of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
  const save = createDefaultSave();
  save.stats.fractionalRevolutions = 0.45;
  const before = structuredClone(save);
  if (applyFixedRevolutionReward(save, invalidDelta) !== 0) throw new Error('Invalid delta unexpectedly earned REV');
  compare('invalid-delta-no-op', before, save);
}
console.log(`Rust/TypeScript revolution reward parity passed: ${requests.length} save/delta cases plus invalid-delta no-op checks.`);
