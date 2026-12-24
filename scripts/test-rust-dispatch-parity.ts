// Compares TypeScript with Rust through the shared JSON dispatcher that hosts call.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVOLUTIONS } from '../src/game/data/evolutions';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { MATERIALS } from '../src/game/data/materials';
import { BEARING_UPGRADES } from '../src/game/data/bearings';
import { BODY_UPGRADES } from '../src/game/data/bodyWeights';
import { RESEARCH_NODES } from '../src/game/data/researchAndPrestige';
import { CHALLENGES, MILESTONES, PRESTIGE_TIERS } from '../src/game/data/researchAndPrestige';
import { createDefaultSave, computePrestigeReward, performPrestigeReset,
  createInitialPhysics, evaluateMilestonesAndChallenges,
  computeSwipeStrength, getSpinQualityGrade, computeBearingKinematics,
  getEvolutionCost, canUnlockEvolution, previewEquipBestCount,
  previewBulkCounts, buyAllEquipmentHighestTierFirst } from '../src/game/physics';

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

const catalog = JSON.parse(readFileSync('crates/spinner-core/data/effective_stats_catalog.json', 'utf8'));
const locked = createDefaultSave();
const rich = createDefaultSave();
rich.prestigeTier = 99;
rich.bearingUpgrades = { a: 1e6 };
rich.bodyUpgrades = { b: 1e6 };
rich.evolutions = Object.fromEntries(EVOLUTIONS.map((e) => [e.id, 1]));
rich.unlockedEquipment = EQUIPMENT_ITEMS.map((e) => e.id);
rich.unlockedMaterials = MATERIALS.map((m) => m.id);
for (const node of EVOLUTIONS) {
  for (let stage = 0; stage <= node.stages; stage++) {
    add(`cost ${node.id} ${stage}`, { operation: 'evolutionCost', node, stage }, getEvolutionCost(node, stage));
  }
  for (const save of [locked, rich]) {
    add(`unlock ${node.id}`, { operation: 'canUnlockEvolution', node, nodes: EVOLUTIONS, save },
      canUnlockEvolution(node, save));
  }
}
for (const save of [locked, rich]) {
  add('preview equip best', { operation: 'previewEquipBestCount', save, catalog },
    { count: previewEquipBestCount(save) });
}

// handleEquipItem and handleSelectMaterial live inside App.tsx, so expectations mirror them here.
for (const item of EQUIPMENT_ITEMS) {
  for (const save of [locked, rich]) {
    const owned = save.unlockedEquipment.includes(item.id);
    add(`equip ${item.id}`, { operation: 'equipItem', save, id: item.id, slot: item.slot },
      { equipped: owned, save: owned ? { ...save, equipped: { ...save.equipped, [item.slot]: item.id } } : save });
  }
}
for (const { id } of MATERIALS) {
  for (const save of [locked, rich]) {
    const owned = save.unlockedMaterials.includes(id);
    add(`select ${id}`, { operation: 'selectMaterial', save, id },
      { selected: owned, save: owned ? { ...save, selectedMaterialId: id } : save });
  }
}

// Seeded so failures are reproducible.
let seed = 12345;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const amount = () => Math.floor(10 ** (random() * 10) - 1);
const some = <T,>(list: T[], chance: number) => list.filter(() => random() < chance);
for (let i = 0; i < 60; i++) {
  const save = createDefaultSave();
  for (const key of Object.keys(save.currencies) as (keyof typeof save.currencies)[]) save.currencies[key] = amount();
  const chance = random();
  save.prestigeTier = Math.floor(random() * 6);
  save.research = some(RESEARCH_NODES.map((n) => n.id), chance);
  save.unlockedTierIds = some([...BEARING_UPGRADES, ...BODY_UPGRADES].map((n) => n.id), chance);
  save.bearingUpgrades = Object.fromEntries(some(BEARING_UPGRADES, chance / 4).map((n) => [n.id, 1]));
  save.bodyUpgrades = Object.fromEntries(some(BODY_UPGRADES, chance / 4).map((n) => [n.id, 1]));
  save.evolutions = Object.fromEntries(some(EVOLUTIONS, chance).map((e) => [e.id, 1]));
  save.unlockedMaterials = ['plastic_abs', ...some(MATERIALS.map((m) => m.id), chance)];
  save.unlockedEquipment = [...new Set([...save.unlockedEquipment, ...some(EQUIPMENT_ITEMS.map((e) => e.id), chance)])];
  const catalogs = {
    bearings: { nodes: BEARING_UPGRADES }, body: { nodes: BODY_UPGRADES, materials: MATERIALS },
    equipment: { equipment: EQUIPMENT_ITEMS }, evolution: { nodes: EVOLUTIONS },
  };
  for (const tab of ['bearings', 'body', 'equipment', 'evolution'] as const) {
    add(`bulk preview ${tab} #${i}`, { operation: 'previewBulkCounts', tab, save, catalog: catalogs[tab] },
      previewBulkCounts(save, tab));
  }
  const upgraded = structuredClone(save);
  const { purchases, highestTier, topName } = buyAllEquipmentHighestTierFirst(upgraded, 'upgrade');
  add(`equipment upgrade-all #${i}`, { operation: 'upgradeAllEquipmentHighestTierFirst', nodes: EQUIPMENT_ITEMS, save },
    { save: upgraded, result: { purchases, highestTier, topName } });
}

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'dispatch_parity_runner'], {
  input: cases.map((c) => JSON.stringify(c.request)).join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 27,
});
if (rust.error) throw rust.error;
assert.equal(rust.status, 0, rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
assert.equal(lines.length, cases.length);
cases.forEach((c, i) => assert.deepEqual(JSON.parse(lines[i]), JSON.parse(JSON.stringify(c.expected)), c.name));
const nonZero = cases.filter((c) => c.name.startsWith('bulk preview')
  && Object.values(c.expected as Record<string, number>).some((n) => n > 0)).length;
assert.ok(nonZero > 100, `bulk preview cases are too trivial: ${nonZero}`);
console.log(`Rust/TypeScript dispatcher parity passed: ${cases.length} cases.`);
console.log(`non-zero bulk previews: ${nonZero}`);
