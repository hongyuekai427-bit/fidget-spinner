import test from 'node:test';
import assert from 'node:assert/strict';
import { BEARING_FAMILIES, BEARING_UPGRADES } from './data/bearings';
import { BODY_UPGRADES } from './data/bodyWeights';
import { EQUIPMENT_ITEMS } from './data/equipment';
import { EVOLUTIONS } from './data/evolutions';
import { MATERIALS } from './data/materials';
import { resolveGraphicsConfig } from './graphicsConfig';
import {
  applyBrakeStop,
  applyFixedRevolutionReward,
  applyManualSpin,
  canUnlockEvolution,
  canUnlockUpgrade,
  computeEffectiveStats,
  computeSwipeStrength,
  createDefaultSave,
  createInitialPhysics,
  getContentCounts,
  getUpgradeCost,
  performPrestigeReset,
  stepPhysics,
  SWIPE_SOFT_CAP_STRENGTH,
} from './physics';
import {
  computeChecksum,
  deserializeSave,
  exportSaveBase64,
  serializeSave,
} from './save';

test('content targets exceed prompt minimums with unique IDs', () => {
  const counts = getContentCounts();
  assert.ok(BEARING_FAMILIES.length >= 15, `Expected >=15 bearing families, got ${BEARING_FAMILIES.length}`);
  assert.ok(counts.bearingUpgrades >= 150, `Expected >=150 bearing upgrades, got ${counts.bearingUpgrades}`);
  assert.ok(counts.bodyUpgrades >= 100, `Expected >=100 body/weight upgrades, got ${counts.bodyUpgrades}`);
  assert.ok(counts.evolutions >= 40, `Expected >=40 evolutions, got ${counts.evolutions}`);
  assert.ok(MATERIALS.length >= 10, `Expected >=10 materials, got ${MATERIALS.length}`);
  assert.ok(EQUIPMENT_ITEMS.length >= 40, `Expected >=40 equipment items, got ${EQUIPMENT_ITEMS.length}`);

  const allIds = [
    ...BEARING_UPGRADES.map((x) => x.id),
    ...BODY_UPGRADES.map((x) => x.id),
    ...EQUIPMENT_ITEMS.map((x) => x.id),
    ...EVOLUTIONS.map((x) => x.id),
  ];
  assert.equal(new Set(allIds).size, allIds.length, 'Duplicate IDs detected in data definitions');
});

test('starter spinner accelerates on manual spin, earns currency, and decelerates naturally to stop', () => {
  const save = createDefaultSave();
  const stats = computeEffectiveStats(save);
  const phys = createInitialPhysics(save);

  applyManualSpin(phys, stats, 'precision', 1.0);
  assert.ok(phys.rpm > 100, `Expected RPM > 100 after flick, got ${phys.rpm}`);
  assert.equal(phys.isSpinning, true);

  const initialRpm = phys.rpm;
  let totalPoints = 0;
  let stopped = false;
  for (let i = 0; i < 600; i++) {
    const res = stepPhysics(phys, stats, 0.05, 'precision');
    totalPoints += res.earnedSpinPoints;
    if (res.justStopped) {
      stopped = true;
      break;
    }
  }

  assert.ok(totalPoints > 0, 'Spinning should earn spin points');
  assert.ok(stopped, 'Starter low-quality bearing should decelerate to a stop within 30s');
  assert.equal(phys.rpm, 0);
  assert.ok(phys.lastSpinPeakRpm >= initialRpm * 0.99);
});

test('bearing upgrades and tungsten material materially improve inertia and spin duration', () => {
  const baseSave = createDefaultSave();
  const baseStats = computeEffectiveStats(baseSave);

  const tunedSave = createDefaultSave();
  tunedSave.selectedMaterialId = 'tungsten_alloy';
  tunedSave.bearingUpgrades['br_raceway_1'] = 5;
  tunedSave.bearingUpgrades['br_lubrication_1'] = 5;
  tunedSave.bearingUpgrades['br_seals_1'] = 5;
  tunedSave.equipped.bearing = 'eq_br_hybrid';
  const tunedStats = computeEffectiveStats(tunedSave);

  assert.ok(tunedStats.inertia > baseStats.inertia * 3, 'Tungsten should drastically increase moment of inertia');
  assert.ok(tunedStats.coulombFriction < baseStats.coulombFriction * 0.25, 'Bearing upgrades should slash friction');

  // Verify fixed-timestep invariance: 100x0.01s vs 20x0.05s yield nearly identical deceleration
  const pFine = createInitialPhysics(tunedSave);
  const pCoarse = createInitialPhysics(tunedSave);
  applyManualSpin(pFine, tunedStats, 'precision', 1.0);
  applyManualSpin(pCoarse, tunedStats, 'precision', 1.0);
  for (let i = 0; i < 100; i++) stepPhysics(pFine, tunedStats, 0.01, 'precision');
  for (let i = 0; i < 20; i++) stepPhysics(pCoarse, tunedStats, 0.05, 'precision');
  assert.ok(Math.abs(pFine.rpm - pCoarse.rpm) < 12, `Physics should be time-based: ${pFine.rpm} vs ${pCoarse.rpm}`);
});

test('brake stop drops angular velocity and prerequisites gate upgrades properly', () => {
  const save = createDefaultSave();
  const stats = computeEffectiveStats(save);
  const phys = createInitialPhysics(save);
  applyManualSpin(phys, stats, 'power', 1.2);
  assert.ok(phys.rpm > 150);
  applyBrakeStop(phys);
  assert.ok(phys.rpm < 100);

  const tier2Node = BEARING_UPGRADES.find((u) => u.id === 'br_raceway_2')!;
  const lockedCheck = canUnlockUpgrade(tier2Node, save.bearingUpgrades, save);
  assert.equal(lockedCheck.unlocked, false);
  save.bearingUpgrades['br_raceway_1'] = 1;
  assert.equal(canUnlockUpgrade(tier2Node, save.bearingUpgrades, save).unlocked, true);
  assert.ok(getUpgradeCost(tier2Node, 1) > getUpgradeCost(tier2Node, 0));

  const evoLocked = canUnlockEvolution(EVOLUTIONS[0], save);
  assert.equal(evoLocked.unlocked, false);
});

test('prestige reset grants tokens, advances tier, and retains evolution progress', () => {
  const save = createDefaultSave();
  save.stats.lifetimeSpinPoints = 40000;
  save.bearingUpgrades['br_raceway_1'] = 3;
  save.evolutions['evo_br_endurance'] = 2;
  save.research.push('res_tri_1');
  save.currencies.spinPoints = 15000;

  const after = performPrestigeReset(save);
  assert.equal(after.prestigeCount, 1);
  assert.equal(after.prestigeTier, 1);
  assert.ok(after.currencies.prestigeTokens > 0);
  assert.equal(after.currencies.spinPoints, 0);
  assert.equal(Object.keys(after.bearingUpgrades).length, 0);
  assert.equal(after.evolutions['evo_br_endurance'], 2);
  assert.ok(after.research.includes('res_tri_1'));
});

test('save serialization round-trips cleanly and rejects corrupted checksums', () => {
  const save = createDefaultSave();
  save.currencies.spinPoints = 1234.5;
  save.bearingUpgrades['br_raceway_1'] = 2;

  const json = serializeSave(save);
  const parsed = deserializeSave(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.currencies.spinPoints, 1234.5);
    assert.equal(parsed.data.bearingUpgrades['br_raceway_1'], 2);
  }

  const b64 = exportSaveBase64(save);
  const parsedB64 = deserializeSave(b64);
  assert.equal(parsedB64.ok, true);

  // Tamper checksum
  const env = JSON.parse(json);
  env.payload.currencies.spinPoints = 999999;
  assert.notEqual(computeChecksum(JSON.stringify(env.payload)), env.checksum);
  const rejected = deserializeSave(JSON.stringify(env));
  assert.equal(rejected.ok, false);
});

test('all four graphics presets differ meaningfully and Power Saving Mode enforces 30 FPS override', () => {
  const base = createDefaultSave().graphics;
  const cin = resolveGraphicsConfig({ ...base, preset: 'CINEMATIC', powerSavingMode: false }, 2, false);
  const high = resolveGraphicsConfig({ ...base, preset: 'HIGH', powerSavingMode: false }, 2, false);
  const bal = resolveGraphicsConfig({ ...base, preset: 'BALANCED', powerSavingMode: false }, 2, false);
  const low = resolveGraphicsConfig({ ...base, preset: 'LOW', powerSavingMode: false }, 2, false);

  assert.ok(cin.geometrySegments > high.geometrySegments);
  assert.ok(high.geometrySegments > bal.geometrySegments);
  assert.ok(bal.geometrySegments > low.geometrySegments);
  assert.equal(cin.postProcessingEnabled, true);
  assert.equal(bal.postProcessingEnabled, false);
  assert.equal(low.shadowsEnabled, false);
  assert.equal(low.materialTier, 'lambert');

  // Power Saving Mode overrides even CINEMATIC
  const ps = resolveGraphicsConfig({ ...base, preset: 'CINEMATIC', powerSavingMode: true }, 2, false);
  assert.equal(ps.fpsCap, 30);
  assert.equal(ps.postProcessingEnabled, false);
  assert.equal(ps.shadowsEnabled, false);
  assert.equal(ps.particlesEnabled, false);
  assert.equal(ps.softboxesEnabled, false);
  assert.equal(ps.decorativeAnimations, false);
  assert.ok(ps.pixelRatio <= 0.8);
});

test('swipe strength scales smoothly with swipe speed and applies a soft-knee hard cap', () => {
  const zero = computeSwipeStrength(0);
  const slow = computeSwipeStrength(2);
  const medium = computeSwipeStrength(12);
  const fast = computeSwipeStrength(35);
  const extreme = computeSwipeStrength(150);
  const absurd = computeSwipeStrength(10000);

  assert.equal(zero, 0);
  assert.ok(slow < medium && medium < fast && fast < extreme);
  // Soft-knee saturation: gain flattens strongly as speed rises
  assert.ok((extreme - fast) < (fast - medium));
  assert.ok(absurd <= SWIPE_SOFT_CAP_STRENGTH);
  assert.ok(absurd > SWIPE_SOFT_CAP_STRENGTH * 0.99);

  // Verify slow swipe actually produces far lower RPM than a fast whip on the starter spinner
  const save = createDefaultSave();
  const stats = computeEffectiveStats(save);
  const pSlow = createInitialPhysics(save);
  const pFast = createInitialPhysics(save);
  applyManualSpin(pSlow, stats, 'precision', slow, 1);
  applyManualSpin(pFast, stats, 'precision', fast, 1);
  assert.ok(pSlow.rpm > 10 && pSlow.rpm < 150, `Expected gentle slow swipe RPM, got ${pSlow.rpm}`);
  assert.ok(pFast.rpm > pSlow.rpm * 6, `Expected fast swipe RPM (${pFast.rpm}) >> slow (${pSlow.rpm})`);
});

test('revolutions currency earns strictly 1 per completed revolution with no multipliers and survives prestige', () => {
  const save = createDefaultSave();
  assert.equal(applyFixedRevolutionReward(save, 0.4), 0);
  assert.equal(applyFixedRevolutionReward(save, 0.5), 0);
  assert.equal(save.currencies.revolutions, 0);

  assert.equal(applyFixedRevolutionReward(save, 0.3), 1);
  assert.equal(save.currencies.revolutions, 1);

  assert.equal(applyFixedRevolutionReward(save, 10.9), 11);
  assert.equal(save.currencies.revolutions, 12);

  // Even with high prestige / spinPoints, prestige preserves fixed REV balance untouched
  save.stats.lifetimeSpinPoints = 50000;
  const after = performPrestigeReset(save);
  assert.equal(after.currencies.revolutions, 12);

  // Save/load preserves exact REV balance
  const loaded = deserializeSave(serializeSave(after));
  assert.equal(loaded.ok, true);
  if (loaded.ok) {
    assert.equal(loaded.data.currencies.revolutions, 12);
  }
});

