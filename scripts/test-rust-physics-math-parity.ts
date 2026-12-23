import { spawnSync } from 'node:child_process';
import {
  BEARING_BALL_R,
  BEARING_PITCH_R,
  computeBearingKinematics,
  computeSwipeStrength,
  getSpinQualityGrade,
} from '../src/game/physicsMathRules';

const requests: Array<{ pitchR: number; ballR: number; swipeSpeed: number; stability: number; rpm: number }> = [];
const pitches = [0, 1e-8, 0.1, 0.386, 0.5, 2];
const balls = [0, 1e-8, 0.088, 0.1, 0.99, 1.5];
const speeds = [0, 0.05, 0.0500001, 1, 10, 100, 1_000, -1];
const gradeCases = [
  [0, 0], [100, 29.999], [0, 30], [38, 180], [54, 180], [68, 180],
  [79, 180], [88, 180], [95, 180], [100, 5_040], [50, 1_000], [75, 720],
];

for (let p = 0; p < pitches.length; p += 1) {
  for (let b = 0; b < balls.length; b += 1) {
    const index = p * balls.length + b;
    const grade = gradeCases[index % gradeCases.length];
    requests.push({
      pitchR: pitches[p],
      ballR: balls[b],
      swipeSpeed: speeds[index % speeds.length],
      stability: grade[0],
      rpm: grade[1],
    });
  }
}
for (const swipeSpeed of speeds) {
  requests.push({ pitchR: BEARING_PITCH_R, ballR: BEARING_BALL_R, swipeSpeed, stability: 72, rpm: 600 });
}
for (const [stability, rpm] of gradeCases) {
  requests.push({ pitchR: BEARING_PITCH_R, ballR: BEARING_BALL_R, swipeSpeed: 12, stability, rpm });
}

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'physics_math_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust physics-math runner failed: ' + rust.stderr);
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
  const request = requests[index];
  const expected = {
    bearingKinematics: computeBearingKinematics(request.pitchR, request.ballR),
    swipeStrength: computeSwipeStrength(request.swipeSpeed),
    spinQualityGrade: getSpinQualityGrade(request.stability, request.rpm),
  };
  compare(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript scalar physics parity passed: ${requests.length} cases for bearing kinematics, swipe strength, and spin quality.`);
