import { spawnSync } from 'node:child_process';
import { CHALLENGES, MILESTONES } from '../src/game/data/researchAndPrestige';
import { createDefaultSave, evaluateMilestonesAndChallenges } from '../src/game/physics';
import type { PhysicsState } from '../src/game/types';

type Scenario = {
  totalSpins: number;
  peakRpmEver: number;
  longestSpinSec: number;
  bearingUpgrades: Record<string, number>;
  bodyUpgrades: Record<string, number>;
  evolutions: Record<string, number>;
  prestigeCount: number;
  rpm: number;
  currentSpinTime: number;
  stability: number;
  completedChallenges: string[];
  claimedMilestones: string[];
  currencies: { spinPoints: number; researchData: number; materials: number; revolutions: number; prestigeTokens: number };
};

const base = (): Scenario => ({
  totalSpins: 0, peakRpmEver: 0, longestSpinSec: 0,
  bearingUpgrades: {}, bodyUpgrades: {}, evolutions: {}, prestigeCount: 0,
  rpm: 0, currentSpinTime: 0, stability: 0,
  completedChallenges: [], claimedMilestones: [],
  currencies: { spinPoints: 0, researchData: 0, materials: 0, revolutions: 0, prestigeTokens: 0 },
});
const scenarios: Scenario[] = [base()];
const allHigh = base();
Object.assign(allHigh, {
  totalSpins: 1_000_000, peakRpmEver: 1_000_000, longestSpinSec: 1_000_000,
  bearingUpgrades: { b: 1000, a: 2000 }, bodyUpgrades: { b: 1000, a: 2000 },
  evolutions: { e: 1000, f: 2000 }, prestigeCount: 100,
  rpm: 1_000_000, currentSpinTime: 1_000_000, stability: 100,
});
scenarios.push(allHigh);
const partial = base();
partial.totalSpins = 100;
partial.peakRpmEver = 6000;
partial.longestSpinSec = 60;
partial.bearingUpgrades = { b: 5, a: 5 };
partial.bodyUpgrades = { b: 7, a: 8 };
partial.evolutions = { e: 3 };
partial.prestigeCount = 1;
partial.completedChallenges = [CHALLENGES[0].id, CHALLENGES[2].id];
partial.claimedMilestones = [MILESTONES[0].id, MILESTONES[3].id];
partial.currencies = { spinPoints: 12.5, researchData: 3.25, materials: 7.75, revolutions: 9, prestigeTokens: 2.5 };
scenarios.push(partial);

for (const milestone of MILESTONES) {
  const at = base();
  const below = base();
  const setMetric = (s: Scenario, value: number) => {
    switch (milestone.checkKey) {
      case 'totalSpins': s.totalSpins = value; break;
      case 'peakRpm': s.peakRpmEver = value; break;
      case 'longestSpin': s.longestSpinSec = value; break;
      case 'bearingLevels': s.bearingUpgrades = { first: value }; break;
      case 'bodyLevels': s.bodyUpgrades = { first: value }; break;
      case 'evolutions': s.evolutions = { first: value }; break;
      case 'prestigeCount': s.prestigeCount = value; break;
    }
  };
  setMetric(at, milestone.threshold);
  setMetric(below, milestone.threshold - Math.max(1e-9, Math.abs(milestone.threshold) * 1e-9));
  scenarios.push(at, below);
}
for (const challenge of CHALLENGES) {
  const at = base();
  switch (challenge.targetType) {
    case 'duration': at.longestSpinSec = challenge.targetValue; break;
    case 'rpm': at.peakRpmEver = challenge.targetValue; break;
    case 'stability': at.rpm = 1000; at.stability = challenge.targetValue; break;
    case 'spins': at.totalSpins = challenge.targetValue; break;
    case 'condition': break; // The current TS evaluator has no condition branch.
  }
  scenarios.push(at);
}

const requests = scenarios.map((scenario) => ({
  state: {
    totalSpins: scenario.totalSpins,
    peakRpmEver: scenario.peakRpmEver,
    longestSpinSec: scenario.longestSpinSec,
    bearingUpgradeLevels: Object.values(scenario.bearingUpgrades),
    bodyUpgradeLevels: Object.values(scenario.bodyUpgrades),
    evolutionStages: Object.values(scenario.evolutions),
    prestigeCount: scenario.prestigeCount,
    rpm: scenario.rpm,
    currentSpinTime: scenario.currentSpinTime,
    stability: scenario.stability,
    currencies: scenario.currencies,
    completedChallenges: scenario.completedChallenges,
    claimedMilestones: scenario.claimedMilestones,
  },
  milestones: MILESTONES,
  challenges: CHALLENGES,
}));

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'challenge_rules_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust challenge/milestone runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust results, got ${lines.length}. stderr: ${rust.stderr}`);

function same(path: string, a: unknown, b: unknown): void {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a - b) > 1e-10 * Math.max(1, Math.abs(a), Math.abs(b))) throw new Error(`${path}: TS=${a}, Rust=${b}`);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aa = a as Record<string, unknown>, bb = b as Record<string, unknown>;
    for (const key of new Set([...Object.keys(aa), ...Object.keys(bb)])) same(`${path}.${key}`, aa[key], bb[key]);
    return;
  }
  if (a !== b) throw new Error(`${path}: TS=${String(a)}, Rust=${String(b)}`);
}

for (let index = 0; index < scenarios.length; index += 1) {
  const scenario = scenarios[index];
  const save = createDefaultSave();
  save.stats.totalSpins = scenario.totalSpins;
  save.stats.peakRpmEver = scenario.peakRpmEver;
  save.stats.longestSpinSec = scenario.longestSpinSec;
  save.bearingUpgrades = { ...scenario.bearingUpgrades };
  save.bodyUpgrades = { ...scenario.bodyUpgrades };
  save.evolutions = { ...scenario.evolutions };
  save.prestigeCount = scenario.prestigeCount;
  save.completedChallenges = [...scenario.completedChallenges];
  save.claimedMilestones = [...scenario.claimedMilestones];
  save.currencies = { ...scenario.currencies };
  const physics = { rpm: scenario.rpm, currentSpinTime: scenario.currentSpinTime, stability: scenario.stability } as unknown as PhysicsState;
  const result = evaluateMilestonesAndChallenges(save, physics);
  const expected = {
    newlyClaimedMilestones: result.newlyClaimedMilestones,
    newlyCompletedChallenges: result.newlyCompletedChallenges,
    claimedMilestones: save.claimedMilestones,
    completedChallenges: save.completedChallenges,
    currencies: save.currencies,
  };
  same(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript challenge and milestone parity passed: ${requests.length} scenarios across ${MILESTONES.length} milestones and ${CHALLENGES.length} challenges.`);
