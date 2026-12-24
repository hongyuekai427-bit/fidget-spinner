// Compares TypeScript with Rust through the shared JSON dispatcher that hosts call.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { CHALLENGES, MILESTONES, PRESTIGE_TIERS } from '../src/game/data/researchAndPrestige';
import { createDefaultSave, computePrestigeReward, performPrestigeReset,
  createInitialPhysics, evaluateMilestonesAndChallenges,
  computeSwipeStrength, getSpinQualityGrade, computeBearingKinematics } from '../src/game/physics';

type Case = { name: string; request: object; expected: unknown };
const cases: Case[] = [];
const add = (name: string, request: object, expected: unknown) => cases.push({ name, request, expected });

const nowMs = 1700000000000;
Date.now = () => nowMs;

const lastTier = Math.max(...PRESTIGE_TIERS.map((t) => t.tier));
for (let tier = 0; tier <= lastTier + 1; tier++) {
  for (const points of [0, 999, 1000, 10000, 1e15]) {
    const save = createDefaultSave();
    Object.assign(save.currencies, { spinPoints: 9, researchData: 11, materials: 7, revolutions: 42, prestigeTokens: 3 });
    save.bearingUpgrades = { a: 2 };
    save.research = ['r'];
    save.prestigeTier = tier;
    save.prestigeCount = tier;
    save.stats.lifetimeSpinPoints = points;
    add(`reward t${tier} p${points}`, { operation: 'computePrestigeReward', save, tiers: PRESTIGE_TIERS },
      { reward: computePrestigeReward(save) });
    add(`reset t${tier} p${points}`, { operation: 'performPrestigeReset', save, tiers: PRESTIGE_TIERS, nowMs },
      { save: performPrestigeReset(save) });
  }
}

for (const [spins, rpm, seconds, stability, level, prestige] of [
  [0, 0, 0, 0, 0, 0], [100, 999, 30, 99, 1, 0], [1000, 1000, 60, 90, 10, 1],
  [1e6, 1e5, 1e5, 100, 1000, 20], [50, 3000, 5, 50, 3, 2],
]) {
  const save = createDefaultSave();
  Object.assign(save.stats, { totalSpins: spins, peakRpmEver: rpm / 2, longestSpinSec: seconds / 2 });
  save.bearingUpgrades = { a: level };
  save.bodyUpgrades = { b: level };
  save.evolutions = { e: level };
  save.prestigeCount = prestige;
  const physics = { ...createInitialPhysics(save), rpm, currentSpinTime: seconds, stability };
  const state = {
    totalSpins: spins, peakRpmEver: rpm / 2, longestSpinSec: seconds / 2,
    bearingUpgradeLevels: [level], bodyUpgradeLevels: [level], evolutionStages: [level],
    prestigeCount: prestige, rpm, currentSpinTime: seconds, stability,
    currencies: { ...save.currencies },
    completedChallenges: [...save.completedChallenges], claimedMilestones: [...save.claimedMilestones],
  };
  const names = evaluateMilestonesAndChallenges(save, physics);
  add(`evaluate ${spins}/${rpm}`,
    { operation: 'evaluateMilestonesAndChallenges', state, milestones: MILESTONES, challenges: CHALLENGES },
    { ...names, claimedMilestones: save.claimedMilestones, completedChallenges: save.completedChallenges, currencies: save.currencies });
}

for (const absAngVelRadSec of [-5, 0, 0.05, 0.0501, 1, 10, 27.6, 100, 1e9]) {
  add(`swipe ${absAngVelRadSec}`, { operation: 'computeSwipeStrength', absAngVelRadSec },
    { strength: computeSwipeStrength(absAngVelRadSec) });
}
for (const stability of [0, 37.5, 50, 75, 90, 99, 100]) {
  for (const rpm of [0, 29.999, 30, 180, 1000, 5040, 1e6]) {
    add(`grade ${stability}/${rpm}`, { operation: 'spinQualityGrade', stability, rpm },
      { quality: getSpinQualityGrade(stability, rpm) });
  }
}
for (const [pitchR, ballR] of [[0.386, 0.088], [1, 0.5], [0, 0], [1, 2], [0.5, -1]]) {
  add(`kinematics ${pitchR}/${ballR}`, { operation: 'computeBearingKinematics', pitchR, ballR },
    computeBearingKinematics(pitchR, ballR));
}

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'dispatch_parity_runner'], {
  input: cases.map((c) => JSON.stringify(c.request)).join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 27,
});
if (rust.error) throw rust.error;
assert.equal(rust.status, 0, rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
assert.equal(lines.length, cases.length);
cases.forEach((c, i) => assert.deepEqual(JSON.parse(lines[i]), JSON.parse(JSON.stringify(c.expected)), c.name));
console.log(`Rust/TypeScript dispatcher parity passed: ${cases.length} cases.`);
