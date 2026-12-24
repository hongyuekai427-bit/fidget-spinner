import test from 'node:test';
import assert from 'node:assert/strict';
import { BEARING_FAMILIES, BEARING_UPGRADES } from './data/bearings';
import { BODY_UPGRADES } from './data/bodyWeights';
import {
  CALIBRATION_MAP,
  EXPERIMENTAL_TUNINGS,
  getCalibrationCostRev,
  getEquipmentManufacturingReqs,
  getMaterialManufacturingReqs,
  getTierUnlockRevCost,
} from './data/engineering';
import { EQUIPMENT_ITEMS } from './data/equipment';
import { EVOLUTIONS } from './data/evolutions';
import { MATERIALS } from './data/materials';
import { RESEARCH_NODES } from './data/researchAndPrestige';
import {
  computeCutsceneCameraRig,
  resolveCutscenePartFromBearingFamily,
  resolveCutscenePartFromBodyFamily,
  resolveCutscenePartFromEquipmentSlot,
  sampleCutscenePose,
} from './cutscene';
import { resolveGraphicsConfig } from './graphicsConfig';
import { getTutorialSteps, LANGUAGE_OPTIONS, TRANSLATIONS } from './i18n';
import { BEARING_TEXTURE_RECIPES, MATERIAL_TEXTURE_RECIPES } from './metalTextures';
import {
  applyBrakeStop,
  applyFixedRevolutionReward,
  applyManualSpin,
  BEARING_BALL_R,
  BEARING_PITCH_R,
  buyAllEquipmentHighestTierFirst,
  buyAllEvolutionsHighestTierFirst,
  buyAllMaterialsHighestTierFirst,
  buyAllNodesHighestTierFirst,
  canUnlockEvolution,
  canUnlockUpgrade,
  computeBearingKinematics,
  computeEffectiveStats,
  computeSwipeStrength,
  computeThermalFrictionStats,
  createDefaultSave,
  createInitialPhysics,
  equipBestLoadout,
  getContentCounts,
  getEvolutionCost,
  getUpgradeCost,
  isTierNodeUnlocked,
  performPrestigeReset,
  previewBulkCounts,
  previewEquipBestCount,
  stepPhysics,
  SWIPE_SOFT_CAP_STRENGTH,
  unlockAllContent,
  unlockCategoryContent,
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

  const tier1Node = BEARING_UPGRADES.find((u) => u.id === 'br_raceway_1')!;
  assert.equal(canUnlockUpgrade(tier1Node, save.bearingUpgrades, save).unlocked, true);

  const tier2Node = BEARING_UPGRADES.find((u) => u.id === 'br_raceway_2')!;
  const lockedCheck = canUnlockUpgrade(tier2Node, save.bearingUpgrades, save);
  assert.equal(lockedCheck.unlocked, false);
  save.bearingUpgrades['br_raceway_1'] = 1;
  // Prerequisite met, but Tier 2 still requires REV tier unlock
  const revGateCheck = canUnlockUpgrade(tier2Node, save.bearingUpgrades, save);
  assert.equal(revGateCheck.unlocked, false);
  assert.equal(revGateCheck.requiresTierUnlock, true);
  assert.equal(revGateCheck.revUnlockCost, getTierUnlockRevCost(2));

  save.unlockedTierIds.push(tier2Node.id);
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
  assert.equal(cin.bloomEnabled, true);
  assert.ok(cin.bloomStrength > 0);
  assert.equal(bal.postProcessingEnabled, false);
  assert.equal(bal.bloomEnabled, false);
  assert.equal(bal.bloomStrength, 0);
  assert.equal(low.shadowsEnabled, false);
  assert.equal(low.materialTier, 'lambert');

  // Disabling bloom turns off bloom strength & flag while preserving post-processing
  const cinNoBloom = resolveGraphicsConfig({ ...base, preset: 'CINEMATIC', powerSavingMode: false, bloomEnabled: false }, 2, false);
  assert.equal(cinNoBloom.postProcessingEnabled, true);
  assert.equal(cinNoBloom.bloomEnabled, false);
  assert.equal(cinNoBloom.bloomStrength, 0);

  const highNoBloom = resolveGraphicsConfig({ ...base, preset: 'HIGH', powerSavingMode: false, bloomEnabled: false }, 2, false);
  assert.equal(highNoBloom.postProcessingEnabled, true);
  assert.equal(highNoBloom.bloomEnabled, false);
  assert.equal(highNoBloom.bloomStrength, 0);

  // Power Saving Mode overrides even CINEMATIC
  const ps = resolveGraphicsConfig({ ...base, preset: 'CINEMATIC', powerSavingMode: true }, 2, false);
  assert.equal(ps.fpsCap, 30);
  assert.equal(ps.postProcessingEnabled, false);
  assert.equal(ps.bloomEnabled, false);
  assert.equal(ps.bloomStrength, 0);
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

test('sub-component upgrades isolate their own 3D texture tiers without changing unrelated parts', () => {
  const ballOnlySave = createDefaultSave();
  ballOnlySave.bearingUpgrades['br_ball_mat_2'] = 1;
  const ballStats = computeEffectiveStats(ballOnlySave);
  assert.equal(ballStats.subComponents.ballTier, 2);
  assert.equal(ballStats.subComponents.raceTier, 0);
  assert.equal(ballStats.subComponents.cageTier, 0);
  assert.equal(ballStats.subComponents.lubeTier, 0);
  assert.equal(ballStats.subComponents.sealTier, 0);
  assert.equal(ballStats.subComponents.collarTier, 0);
  assert.equal(ballStats.subComponents.capTier, 0);

  const raceOnlySave = createDefaultSave();
  raceOnlySave.bearingUpgrades['br_raceway_3'] = 1;
  const raceStats = computeEffectiveStats(raceOnlySave);
  assert.equal(raceStats.subComponents.raceTier, 3);
  assert.equal(raceStats.subComponents.ballTier, 0);
  assert.equal(raceStats.subComponents.cageTier, 0);
  assert.equal(raceStats.subComponents.collarTier, 0);
  assert.equal(raceStats.subComponents.capTier, 0);

  const capOnlySave = createDefaultSave();
  capOnlySave.bodyUpgrades['bd_center_hub_4'] = 1;
  const capStats = computeEffectiveStats(capOnlySave);
  assert.equal(capStats.subComponents.capTier, 4);
  assert.equal(capStats.subComponents.ballTier, 0);
  assert.equal(capStats.subComponents.raceTier, 0);
  assert.equal(capStats.subComponents.collarTier, 0);
});

test('Buy All and Upgrade All prioritize highest tier first across upgrades, materials, and equipment', () => {
  // 1. Buy All prioritizes an unlocked higher tier over a cheaper lower tier
  //    and never drains REV on locked Tier 2+ nodes automatically
  const buySave = createDefaultSave();
  buySave.bearingUpgrades['br_raceway_1'] = 1;
  const t2Node = BEARING_UPGRADES.find((n) => n.id === 'br_raceway_2')!;
  const t2Cost = getUpgradeCost(t2Node, 0);
  buySave.unlockedTierIds.push(t2Node.id);
  buySave.currencies.spinPoints = t2Cost + 1;
  buySave.currencies.researchData = 0;
  buySave.currencies.materials = 0;
  buySave.currencies.prestigeTokens = 0;

  const previewBuy = previewBulkCounts(buySave, 'bearings');
  assert.ok(previewBuy.buyCount >= 1);
  const buyRes = buyAllNodesHighestTierFirst(buySave, 'bearings', 'buy');
  assert.equal(buyRes.purchases, 1);
  assert.equal(buyRes.highestTier, 2);
  assert.equal(buySave.bearingUpgrades['br_raceway_2'], 1);

  // 2. Upgrade All prioritizes owned highest tier over owned tier 1
  const upgSave = createDefaultSave();
  upgSave.bearingUpgrades['br_raceway_1'] = 1;
  upgSave.bearingUpgrades['br_raceway_2'] = 1;
  const t2UpgCost = getUpgradeCost(t2Node, 1);
  upgSave.currencies.spinPoints = t2UpgCost + 1;
  const upgRes = buyAllNodesHighestTierFirst(upgSave, 'bearings', 'upgrade');
  assert.equal(upgRes.purchases, 1);
  assert.equal(upgRes.highestTier, 2);
  assert.equal(upgSave.bearingUpgrades['br_raceway_2'], 2);
  assert.equal(upgSave.bearingUpgrades['br_raceway_1'], 1);

  // 3. Materials Buy All unlocks highest affordable tier first and equips it
  const matSave = createDefaultSave();
  matSave.currencies.spinPoints = 600;
  const matRes = buyAllMaterialsHighestTierFirst(matSave);
  assert.ok(matRes.purchases >= 1);
  assert.equal(matRes.highestTier, 3);
  assert.equal(matSave.selectedMaterialId, 'aluminum_6061');

  // 4. Equipment Buy All manufactures highest quality affordable item and equips it
  const eqSave = createDefaultSave();
  eqSave.currencies.spinPoints = 500;
  const eqRes = buyAllEquipmentHighestTierFirst(eqSave, 'buy');
  assert.ok(eqRes.purchases >= 1);
  assert.ok(eqRes.highestTier >= 40);
});

test('install cutscene resolves exact sub-component target and zooms smoothly in/out', () => {
  assert.equal(resolveCutscenePartFromBearingFamily('ball_mat'), 'balls');
  assert.equal(resolveCutscenePartFromBearingFamily('raceway'), 'raceway');
  assert.equal(resolveCutscenePartFromBearingFamily('cage'), 'cage');
  assert.equal(resolveCutscenePartFromBearingFamily('lubrication'), 'lubricant');
  assert.equal(resolveCutscenePartFromBodyFamily('center_hub'), 'centerHub');
  assert.equal(resolveCutscenePartFromBodyFamily('housing'), 'armPocket');
  assert.equal(resolveCutscenePartFromEquipmentSlot('outerWeights'), 'outerWeight');

  const startCam: [number, number, number] = [0, 3.8, 5.2];
  const startTarget: [number, number, number] = [0, 0.35, 0];
  const rig = computeCutsceneCameraRig('armPocket', { arms: 3, equippedBodyId: 'eq_body_tri_cheap' }, 0);
  assert.ok(Math.abs(rig.targetPos[0] - 1.36) < 0.01, 'Arm pocket target should match balanced tipDist');

  const p0 = sampleCutscenePose(rig, startCam, startTarget, 0);
  const pMid = sampleCutscenePose(rig, startCam, startTarget, 0.54);
  const pEnd = sampleCutscenePose(rig, startCam, startTarget, 1);

  assert.deepEqual(p0.camPos, startCam);
  assert.deepEqual(pEnd.camPos, startCam);
  assert.deepEqual(pEnd.target, startTarget);
  // Midpoint zooms much closer to the installed part than startCam
  const dStart = Math.hypot(startCam[0] - rig.targetPos[0], startCam[1] - rig.targetPos[1], startCam[2] - rig.targetPos[2]);
  const dMid = Math.hypot(pMid.camPos[0] - rig.targetPos[0], pMid.camPos[1] - rig.targetPos[1], pMid.camPos[2] - rig.targetPos[2]);
  assert.ok(dMid < dStart * 0.65, `Expected macro zoom (${dMid.toFixed(2)}) < 65% of start (${dStart.toFixed(2)})`);
  assert.ok(pMid.highlightIntensity > 0.7, 'Hold window should illuminate installed part');
});

test('Refinement 06: signed CW/CCW revolutions cancel oscillation, persist fraction, and match across frame steps', () => {
  const save = createDefaultSave();

  // Tiny back-and-forth oscillations earn 0 REV
  for (let i = 0; i < 20; i++) {
    assert.equal(applyFixedRevolutionReward(save, 0.25), 0);
    assert.equal(applyFixedRevolutionReward(save, -0.25), 0);
  }
  assert.equal(save.currencies.revolutions, 0);
  assert.equal(save.stats.totalRevolutions, 0);
  assert.ok(Math.abs(save.stats.fractionalRevolutions) < 1e-9);

  // Full rotation in negative (CW) direction earns 1 REV and keeps signed remainder
  assert.equal(applyFixedRevolutionReward(save, -1.35), 1);
  assert.equal(save.currencies.revolutions, 1);
  assert.equal(save.stats.totalRevolutions, 1);
  assert.ok(Math.abs(save.stats.fractionalRevolutions - (-0.35)) < 1e-6);

  // Fractional remainder survives save/load round-trip
  const reloaded = deserializeSave(serializeSave(save));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok) return;
  assert.ok(Math.abs(reloaded.data.stats.fractionalRevolutions - (-0.35)) < 1e-6);
  // Continuing -0.65 completes the next full CW revolution
  assert.equal(applyFixedRevolutionReward(reloaded.data, -0.65), 1);
  assert.equal(reloaded.data.currencies.revolutions, 2);
  assert.equal(reloaded.data.stats.totalRevolutions, 2);

  // Frame-step invariance: 20x0.05s vs 100x0.01s passive deceleration earn matching REV
  const stats = computeEffectiveStats(createDefaultSave());
  const pCoarse = createInitialPhysics(createDefaultSave());
  const pFine = createInitialPhysics(createDefaultSave());
  applyManualSpin(pCoarse, stats, 'precision', 1.0, -1);
  applyManualSpin(pFine, stats, 'precision', 1.0, -1);

  let coarseRevs = 0;
  let fineRevs = 0;
  for (let i = 0; i < 20; i++) coarseRevs += stepPhysics(pCoarse, stats, 0.05, 'precision').signedRevolutionsDelta;
  for (let i = 0; i < 100; i++) fineRevs += stepPhysics(pFine, stats, 0.01, 'precision').signedRevolutionsDelta;
  assert.ok(coarseRevs < 0 && fineRevs < 0, 'CW spin should emit negative signedRevolutionsDelta');
  assert.ok(Math.abs(coarseRevs - fineRevs) < 0.15, `Step-invariant REV delta: ${coarseRevs} vs ${fineRevs}`);
});

test('Refinement 06: calibration & tuning persist across prestige while tier unlocks stay gated', () => {
  const save = createDefaultSave();
  save.currencies.revolutions = 500;
  save.stats.totalRevolutions = 500;

  // Spend REV on calibration & experimental tuning
  const cal = CALIBRATION_MAP['cal_race_concentricity'];
  const calCost = getCalibrationCostRev(cal, 0);
  save.currencies.revolutions -= calCost;
  save.calibrationLevels['cal_race_concentricity'] = 3;
  save.unlockedTunings.push('tune_endurance');
  save.activeTuningId = 'tune_endurance';

  const baseStats = computeEffectiveStats(createDefaultSave());
  const tunedStats = computeEffectiveStats(save);
  assert.ok(tunedStats.coulombFriction < baseStats.coulombFriction * 0.72, 'Calibration + endurance tuning should lower friction');
  assert.ok(tunedStats.spinTorque < baseStats.spinTorque, 'Endurance tuning keeps its torque tradeoff');

  // Lifetime stays >= spendable after spending REV
  assert.ok(save.stats.totalRevolutions > save.currencies.revolutions);

  // Unlock Tier 2 node once with REV; Prestige resets unlockedTierIds but keeps calibration/tuning/REV
  const t2Node = BEARING_UPGRADES.find((n) => n.id === 'br_raceway_2')!;
  assert.equal(isTierNodeUnlocked(t2Node, save.bearingUpgrades, save), false);
  save.unlockedTierIds.push(t2Node.id);
  assert.equal(isTierNodeUnlocked(t2Node, save.bearingUpgrades, save), true);

  save.stats.lifetimeSpinPoints = 50000;
  const afterPrestige = performPrestigeReset(save);
  assert.equal(afterPrestige.unlockedTierIds.length, 0);
  assert.equal(afterPrestige.calibrationLevels['cal_race_concentricity'], 3);
  assert.ok(afterPrestige.unlockedTunings.includes('tune_endurance'));
  assert.equal(afterPrestige.activeTuningId, 'tune_endurance');
  assert.equal(afterPrestige.currencies.revolutions, save.currencies.revolutions);
  assert.equal(afterPrestige.stats.totalRevolutions, 500);
});

test('Refinement 06: ordinary items stay SP-only while advanced manufacturing and evolution enforce REV & research', () => {
  const stdMat = MATERIALS.find((m) => m.tier === 3)!;
  const advMat = MATERIALS.find((m) => m.tier === 7)!;
  assert.equal(getMaterialManufacturingReqs(stdMat).revCost, 0);
  assert.ok(getMaterialManufacturingReqs(advMat).revCost > 0);
  assert.ok(getMaterialManufacturingReqs(advMat).researchId);

  const stdEq = EQUIPMENT_ITEMS.find((e) => e.rarity === 'standard')!;
  const precEq = EQUIPMENT_ITEMS.find((e) => e.rarity === 'precision')!;
  const mwEq = EQUIPMENT_ITEMS.find((e) => e.rarity === 'masterwork' && e.slot === 'bearing')!;
  assert.equal(getEquipmentManufacturingReqs(stdEq).revCost, 0);
  assert.ok(getEquipmentManufacturingReqs(precEq).revCost > 0);
  assert.ok(getEquipmentManufacturingReqs(mwEq).revCost > 0 && getEquipmentManufacturingReqs(mwEq).researchId);

  // Without REV, bulk material/equipment unlock cannot craft Tier 4+ or precision+
  const poorRevSave = createDefaultSave();
  poorRevSave.currencies.spinPoints = 1e9;
  poorRevSave.currencies.revolutions = 0;
  buyAllMaterialsHighestTierFirst(poorRevSave);
  assert.ok(
    poorRevSave.unlockedMaterials.every((id) => {
      const m = MATERIALS.find((x) => x.id === id)!;
      return getMaterialManufacturingReqs(m).revCost === 0;
    }),
    'Materials with REV cost must not be unlocked at 0 REV',
  );

  // Evolution enforces REV cost
  const evo = EVOLUTIONS[0];
  const evoCost = getEvolutionCost(evo, 0);
  assert.ok(evoCost.revolutions > 0, 'Evolution must require REV');

  const evoSave = createDefaultSave();
  evoSave.prestigeTier = 10;
  evoSave.bearingUpgrades['br_raceway_1'] = 50;
  evoSave.bearingUpgrades['br_ball_mat_1'] = 50;
  evoSave.bodyUpgrades['bd_housing_1'] = 50;
  evoSave.currencies.spinPoints = 1e12;
  evoSave.currencies.researchData = 1e9;
  evoSave.currencies.materials = 1e9;
  evoSave.currencies.prestigeTokens = 1e6;
  evoSave.currencies.revolutions = 0;
  const blocked = buyAllEvolutionsHighestTierFirst(evoSave, 'buy');
  assert.equal(blocked.purchases, 0, 'Evolution must not proceed with 0 REV');
});

test('bearing epicyclic kinematics enforce exact zero-slip rolling on inner and outer races', () => {
  const configs = [
    [BEARING_PITCH_R, BEARING_BALL_R],
    [0.5, 0.1],
    [0.42, 0.12],
  ] as const;

  for (const [pitchR, ballR] of configs) {
    const k = computeBearingKinematics(pitchR, ballR);
    // Outer race rotates at omega_o = 1 rad/s; inner race is stationary (0 rad/s)
    assert.ok(k.cageRatio > 0.5 && k.cageRatio < 1.0, 'Outer-race-driven cage must orbit faster than 0.5x');
    assert.ok(k.ballSpinPerCageRatio > 0, 'Balls must spin in positive rolling direction');

    const innerContactVel = k.cageRatio * pitchR - k.ballWorldSpinRatio * ballR;
    const outerContactVel = k.cageRatio * pitchR + k.ballWorldSpinRatio * ballR;
    assert.ok(Math.abs(innerContactVel) < 1e-12, `Expected zero slip at inner race, got ${innerContactVel}`);
    assert.ok(
      Math.abs(outerContactVel - (pitchR + ballR)) < 1e-12,
      `Expected exact outer race velocity ${pitchR + ballR}, got ${outerContactVel}`,
    );

    // Consistency between cage-frame and outer-frame spin ratios
    assert.ok(
      Math.abs(k.cageRatio * k.ballSpinPerCageRatio - k.ballSpinPerOuterRatio) < 1e-12,
      'ballSpinPerOuterRatio must equal cageRatio * ballSpinPerCageRatio',
    );
  }
});

test('unlockCategoryContent unlocks tier gates strictly within its category while consuming REV', () => {
  // With 0 REV, nothing unlocks and no free upgrade levels are granted
  const zeroSave = createDefaultSave();
  zeroSave.currencies.revolutions = 0;
  const zeroRes = unlockCategoryContent(zeroSave, 'bearings');
  assert.equal(zeroRes.unlockedCount, 0);
  assert.equal(zeroRes.revSpent, 0);
  assert.ok(zeroRes.remainingLocked > 0);
  assert.equal(zeroSave.unlockedTierIds.length, 0);
  assert.equal(Object.keys(zeroSave.bearingUpgrades).length, 0);

  // Partial REV unlocks only affordable lowest-tier gates and consumes exact REV
  const partialSave = createDefaultSave();
  partialSave.currencies.revolutions = 60;
  const partialRes = unlockCategoryContent(partialSave, 'bearings');
  assert.ok(partialRes.unlockedCount > 0);
  assert.ok(partialRes.revSpent > 0 && partialRes.revSpent <= 60);
  assert.equal(partialSave.currencies.revolutions, 60 - partialRes.revSpent);
  assert.equal(partialSave.unlockedTierIds.length, partialRes.unlockedCount);
  assert.equal(Object.keys(partialSave.bearingUpgrades).length, 0);
  assert.equal(Object.keys(partialSave.bodyUpgrades).length, 0);

  // Abundant REV unlocks all eligible bearing tier gates (respecting minPrestige) with exact REV deducted
  const bSave = createDefaultSave();
  bSave.prestigeTier = 5;
  bSave.currencies.revolutions = 5_000_000;
  const eligibleBearings = BEARING_UPGRADES.filter((n) => n.tier > 1);
  const expectedBearingRev = eligibleBearings.reduce((acc, n) => acc + getTierUnlockRevCost(n.tier), 0);
  const bRes = unlockCategoryContent(bSave, 'bearings');
  assert.equal(bRes.unlockedCount, eligibleBearings.length);
  assert.equal(bRes.revSpent, expectedBearingRev);
  assert.equal(bSave.currencies.revolutions, 5_000_000 - expectedBearingRev);
  assert.equal(Object.keys(bSave.bearingUpgrades).length, 0);
  assert.equal(Object.keys(bSave.bodyUpgrades).length, 0);

  // Body & Weights category unlocks only body tier gates with REV (materials stay untouched)
  const wSave = createDefaultSave();
  wSave.prestigeTier = 5;
  wSave.currencies.revolutions = 5_000_000;
  const eligibleBody = BODY_UPGRADES.filter((n) => n.tier > 1);
  const expectedBodyRev = eligibleBody.reduce((acc, n) => acc + getTierUnlockRevCost(n.tier), 0);
  const wRes = unlockCategoryContent(wSave, 'body');
  assert.equal(wRes.unlockedCount, eligibleBody.length);
  assert.equal(wRes.revSpent, expectedBodyRev);
  assert.equal(wSave.unlockedMaterials.length, 1);
  assert.equal(Object.keys(wSave.bodyUpgrades).length, 0);
  assert.equal(Object.keys(wSave.bearingUpgrades).length, 0);

  // Non-tier tabs perform no free unlocks
  const eqSave = createDefaultSave();
  eqSave.currencies.revolutions = 50000;
  assert.equal(unlockCategoryContent(eqSave, 'equipment').unlockedCount, 0);
  assert.equal(unlockCategoryContent(eqSave, 'evolution').unlockedCount, 0);
  assert.equal(unlockCategoryContent(eqSave, 'engineering').unlockedCount, 0);
  assert.equal(eqSave.currencies.revolutions, 50000);

  // Sandbox helper remains separate for test fixtures
  const allSave = createDefaultSave();
  unlockAllContent(allSave);
  assert.equal(allSave.unlockedTierIds.length, BEARING_UPGRADES.length + BODY_UPGRADES.length);
  assert.equal(allSave.unlockedMaterials.length, MATERIALS.length);
  assert.equal(allSave.unlockedEquipment.length, EQUIPMENT_ITEMS.length);
  assert.equal(allSave.research.length, RESEARCH_NODES.length);
  assert.equal(allSave.unlockedTunings.length, EXPERIMENTAL_TUNINGS.length);
  const stats = computeEffectiveStats(allSave);
  assert.ok(Number.isFinite(stats.inertia) && stats.inertia > 0);
});

test('equipBestLoadout equips highest unlocked equipment and material while preserving active tuning', () => {
  const save = createDefaultSave();
  save.activeTuningId = 'tune_endurance';
  // On a fresh starter save, starter gear is already best unlocked
  assert.equal(previewEquipBestCount(save), 0);
  const noop = equipBestLoadout(save);
  assert.equal(noop.changedCount, 0);

  // Unlock all equipment & body materials explicitly without auto-equipping
  save.unlockedMaterials = MATERIALS.map((m) => m.id);
  save.unlockedEquipment = EQUIPMENT_ITEMS.map((e) => e.id);
  const expectedCount = previewEquipBestCount(save);
  assert.ok(expectedCount > 1);

  const res = equipBestLoadout(save);
  assert.equal(res.changedCount, expectedCount);
  assert.equal(res.materialChanged, true);
  assert.equal(save.selectedMaterialId, 'chronos_lattice');
  assert.equal(save.equipped.bearing, 'eq_br_chronos');
  assert.equal(save.equipped.body, 'eq_body_hex');
  assert.equal(save.equipped.outerWeights, 'eq_ow_gyro_rim');
  // Never overwrites player's chosen tuning
  assert.equal(save.activeTuningId, 'tune_endurance');

  // Second call is a clean no-op
  assert.equal(previewEquipBestCount(save), 0);
  assert.equal(equipBestLoadout(save).changedCount, 0);
});

test('modelQuality resolves distinct geometry/shading tiers and migrates legacy saves safely', () => {
  const base = createDefaultSave().graphics;
  const realistic = resolveGraphicsConfig({ ...base, preset: 'HIGH', modelQuality: 'realistic', powerSavingMode: false }, 2, false);
  const standard = resolveGraphicsConfig({ ...base, preset: 'HIGH', modelQuality: 'standard', powerSavingMode: false }, 2, false);
  const lowpoly = resolveGraphicsConfig({ ...base, preset: 'HIGH', modelQuality: 'lowpoly', powerSavingMode: false }, 2, false);

  assert.equal(realistic.modelQuality, 'realistic');
  assert.equal(realistic.flatShading, false);
  assert.equal(realistic.microDetailsEnabled, true);

  assert.equal(standard.modelQuality, 'standard');
  assert.ok(standard.geometrySegments < realistic.geometrySegments);
  assert.equal(standard.flatShading, false);
  assert.equal(standard.microDetailsEnabled, true);

  assert.equal(lowpoly.modelQuality, 'lowpoly');
  assert.ok(lowpoly.geometrySegments < standard.geometrySegments);
  assert.equal(lowpoly.ballCount, 6);
  assert.equal(lowpoly.flatShading, true);
  assert.equal(lowpoly.microDetailsEnabled, false);

  // Power Saving preserves user's chosen modelQuality while capping resolution & FPS
  const psLow = resolveGraphicsConfig({ ...base, preset: 'CINEMATIC', modelQuality: 'lowpoly', powerSavingMode: true }, 2, false);
  assert.equal(psLow.modelQuality, 'lowpoly');
  assert.equal(psLow.flatShading, true);
  assert.equal(psLow.microDetailsEnabled, false);
  assert.equal(psLow.fpsCap, 30);

  // Round-trip save/load preserves modelQuality
  const save = createDefaultSave();
  save.graphics.modelQuality = 'lowpoly';
  const loaded = deserializeSave(serializeSave(save));
  assert.equal(loaded.ok, true);
  if (loaded.ok) {
    assert.equal(loaded.data.graphics.modelQuality, 'lowpoly');
  }

  // Legacy save missing modelQuality migrates safely to valid default
  const legacy = createDefaultSave();
  const env = JSON.parse(serializeSave(legacy));
  delete env.payload.graphics.modelQuality;
  env.checksum = computeChecksum(JSON.stringify(env.payload));
  const migrated = deserializeSave(JSON.stringify(env));
  assert.equal(migrated.ok, true);
  if (migrated.ok) {
    assert.ok(['realistic', 'standard', 'lowpoly'].includes(migrated.data.graphics.modelQuality));
  }
});

test('prestige cutscene choreography levitates, triggers rings/shockwave, swaps atomically at climax, and stays eye-safe', async () => {
  const { samplePrestigeCutscenePose } = await import('./cutscene');
  const startCam: [number, number, number] = [0, 3.4, 6.2];
  const startTarget: [number, number, number] = [0, 0.36, 0];

  const p0 = samplePrestigeCutscenePose(startCam, startTarget, 0);
  const pMid = samplePrestigeCutscenePose(startCam, startTarget, 0.45);
  const pClimax = samplePrestigeCutscenePose(startCam, startTarget, 0.65);
  const pEnd = samplePrestigeCutscenePose(startCam, startTarget, 1);

  assert.equal(p0.shouldCommitSwap, false);
  assert.equal(p0.spinnerLiftY, 0);
  assert.ok(pMid.spinnerLiftY > 1.0);
  assert.ok(pMid.ringIntensity > 0.9);
  assert.ok(pMid.beamOpacity > 0.5);
  assert.equal(pMid.shouldCommitSwap, false);

  assert.equal(pClimax.shouldCommitSwap, true);
  assert.ok(pClimax.shockwaveProgress > 0);
  assert.ok(pClimax.flashOpacity > 0 && pClimax.flashOpacity <= 0.6);

  assert.equal(pEnd.shouldCommitSwap, true);
  assert.ok(Math.abs(pEnd.spinnerLiftY) < 1e-4);
  assert.equal(pEnd.flashOpacity, 0);
});

test('economy multipliers pool additively without runaway exponential SP inflation at endgame', async () => {
  const { computePrestigeReward } = await import('./physics');
  const { PRESTIGE_UPGRADES } = await import('./data/researchAndPrestige');
  const starterSave = createDefaultSave();
  const starterStats = computeEffectiveStats(starterSave);
  assert.equal(starterStats.spinPointMult, 1);
  assert.equal(starterStats.researchMult, 1);
  assert.equal(starterStats.materialMult, 1);

  // Max out every single category, level, stage, research node, and prestige tier
  const maxed = createDefaultSave();
  unlockAllContent(maxed);
  for (const n of BEARING_UPGRADES) maxed.bearingUpgrades[n.id] = n.maxLevel;
  for (const n of BODY_UPGRADES) maxed.bodyUpgrades[n.id] = n.maxLevel;
  for (const eq of EQUIPMENT_ITEMS) maxed.equipmentLevels[eq.id] = eq.maxUpgradeLevel;
  for (const ev of EVOLUTIONS) maxed.evolutions[ev.id] = ev.stages;
  maxed.prestigeTier = 5;
  for (const pu of PRESTIGE_UPGRADES) maxed.prestigeUpgrades[pu.id] = pu.maxLevel;
  equipBestLoadout(maxed);

  const maxedStats = computeEffectiveStats(maxed);
  // Previously SP exploded to >1e30x; now it stays firmly in realistic progression range
  assert.ok(maxedStats.spinPointMult > 50 && maxedStats.spinPointMult < 500, `Expected balanced SP mult, got ${maxedStats.spinPointMult}`);
  assert.ok(maxedStats.researchMult > 10 && maxedStats.researchMult < 150, `Expected balanced RD mult, got ${maxedStats.researchMult}`);
  assert.ok(maxedStats.materialMult > 8 && maxedStats.materialMult < 120, `Expected balanced MAT mult, got ${maxedStats.materialMult}`);
  // Keep SP within a healthy ratio relative to RD and MAT
  assert.ok(maxedStats.spinPointMult / maxedStats.researchMult < 12, 'SP mult must not dwarf RD mult');
  assert.ok(maxedStats.spinPointMult / maxedStats.materialMult < 18, 'SP mult must not dwarf MAT mult');

  // Even a legacy save with astronomical lifetime SP gets a bounded prestige bonus
  maxed.stats.lifetimeSpinPoints = 1e24;
  const ptReward = computePrestigeReward(maxed);
  assert.ok(ptReward <= 80, `Expected bounded PT reward, got ${ptReward}`);
});

test('Air-Jet overdrive exceeds hand-flick RPM cap, heats uncapped to radiative equilibrium, and accelerates wear', async () => {
  const {
    AMBIENT_TEMP_C,
    applyAirJetBoost,
    applyBearingCleanCompletion,
    computeThermalFrictionStats,
  } = await import('./physics');

  const save = createDefaultSave();
  const stats = computeEffectiveStats(save);

  const jetPhys = createInitialPhysics(save);
  const coastPhys = createInitialPhysics(save);
  applyManualSpin(coastPhys, stats, 'power', 1.05);
  const startCond = jetPhys.bearingCondition;

  // Hold air-jet for 20 seconds in 0.05s steps to check uncapped rise + realistic radiative equilibrium
  let tempAt10 = 0;
  for (let i = 0; i < 400; i++) {
    applyAirJetBoost(jetPhys, stats, 0.05, 1);
    stepPhysics(jetPhys, stats, 0.05, 'power');
    stepPhysics(coastPhys, stats, 0.05, 'power');
    if (i === 199) tempAt10 = jetPhys.temperatureC;
  }

  assert.ok(
    jetPhys.rpm > stats.maxRpm * 1.15,
    `Expected Air-Jet RPM (${jetPhys.rpm.toFixed(0)}) to exceed hand-flick maxRpm (${stats.maxRpm.toFixed(0)})`,
  );
  // Temperature is uncapped and climbs naturally past 95°C under sustained air overdrive
  assert.ok(jetPhys.temperatureC > 110, `Expected uncapped temp > 110°C, got ${jetPhys.temperatureC}`);
  assert.ok(Number.isFinite(jetPhys.temperatureC) && jetPhys.temperatureC < 600, `Expected physical radiative equilibrium, got ${jetPhys.temperatureC}`);
  // Convection + T⁴ radiation naturally flattens climb rate as temp approaches steady state
  assert.ok(jetPhys.temperatureC - tempAt10 < tempAt10 - AMBIENT_TEMP_C, 'Radiative cooling should flatten temperature climb toward equilibrium');

  assert.ok(
    startCond - jetPhys.bearingCondition > (startCond - coastPhys.bearingCondition) * 3,
    'Air-jet should wear bearings significantly faster than normal coasting',
  );

  // Verify material-specific linear thermal expansion ΔD = D₀ · α · ΔT (608 = 22mm steel vs R188 = 12.7mm ceramic)
  const steel608 = computeThermalFrictionStats({ temperatureC: 124 }, stats);
  assert.equal(steel608.bearingSpec, '608');
  assert.equal(steel608.bearingDiameterMm, 22);
  assert.ok(Math.abs(steel608.expansionMicrons - 25.3) < 0.2, `Expected 608 ΔD ≈ 25.3µm for ΔT=100°C, got ${steel608.expansionMicrons}`);

  const cerSave = createDefaultSave();
  cerSave.equipped.bearing = 'eq_br_hybrid';
  const cerStats = computeEffectiveStats(cerSave);
  const ceramicR188 = computeThermalFrictionStats({ temperatureC: 124 }, cerStats);
  assert.equal(ceramicR188.bearingSpec, 'R188');
  assert.equal(ceramicR188.bearingDiameterMm, 12.7);
  assert.ok(ceramicR188.expansionMicrons < steel608.expansionMicrons * 0.4, 'Ceramic R188 should expand far less than steel 608');
  assert.ok(ceramicR188.thermalFrictionPct < steel608.thermalFrictionPct, 'Lower CTE ceramic should incur less thermal friction');

  // Completing Clean Bearing mini-game restores 100% condition and cools to ambient
  applyBearingCleanCompletion(jetPhys, save);
  assert.equal(jetPhys.bearingCondition, 100);
  assert.equal(jetPhys.mechanicalCondition, 100);
  assert.equal(jetPhys.temperatureC, AMBIENT_TEMP_C);
  assert.equal(save.bearingCondition, 100);
  assert.equal(save.stats.totalMaintenanceCount, 1);
});

test('Clean Bearing mini-game helpers advance Soak/Dry holds and scrub grime spots cleanly', async () => {
  const {
    advanceHoldStepProgress,
    createBearingGrimeSpots,
    scrubGrimeAtPoint,
  } = await import('./maintenance');

  assert.equal(advanceHoldStepProgress(0, 0.5, 50), 7.5); // Clamps single dt spike at 0.15s
  let pct = 0;
  for (let i = 0; i < 5; i++) pct = advanceHoldStepProgress(pct, 0.1, 50);
  assert.equal(pct, 25);
  assert.equal(advanceHoldStepProgress(98, 0.1, 50), 100);

  let spots = createBearingGrimeSpots(8, 40);
  assert.equal(spots.length, 8);
  let lastProgress = 0;
  for (let i = 0; i < 8; i++) {
    const s = spots[i];
    const x = Math.cos(s.angleRad) * s.radiusNorm;
    const y = Math.sin(s.angleRad) * s.radiusNorm;
    for (let pass = 0; pass < 4; pass++) {
      const res = scrubGrimeAtPoint(spots, x, y, 0.42, 0.45);
      spots = res.spots;
      lastProgress = res.progress;
    }
  }
  assert.equal(Math.round(lastProgress), 100, `Expected all grime scrubbed clean, got ${lastProgress}`);
});

test('real-world metal roster covers popular metals with accurate CTE thermal expansion', () => {
  assert.ok(MATERIALS.length >= 30, `Expected >=30 materials, got ${MATERIALS.length}`);
  const matIds = new Set(MATERIALS.map((m) => m.id));
  assert.equal(matIds.size, MATERIALS.length, 'Material IDs must be unique');

  for (const requiredMat of [
    'magnesium_az31', 'cast_iron', 'pewter_alloy', 'aluminum_6061', 'aluminum_7075',
    'carbon_steel_1018', 'tool_steel_d2', 'stainless_316l', 'brass_c360', 'phosphor_bronze',
    'beryllium_copper', 'copper_c110', 'lead_antimony', 'nickel_200', 'chromium_pure',
    'cobalt_chrome', 'silver_925', 'titanium_grade5', 'invar_36', 'tantalum_pure',
    'molybdenum_pure', 'tungsten_alloy', 'inconel_718', 'gold_18k', 'platinum_950',
    'rhenium_pure', 'iridium_pure', 'osmium_pure',
  ]) {
    assert.ok(matIds.has(requiredMat), `Missing popular metal material: ${requiredMat}`);
  }

  const bearings = EQUIPMENT_ITEMS.filter((e) => e.slot === 'bearing');
  assert.ok(bearings.length >= 22, `Expected >=22 bearing cores, got ${bearings.length}`);
  const brIds = new Set(bearings.map((b) => b.id));
  assert.equal(brIds.size, bearings.length, 'Bearing IDs must be unique');

  const checkBearing = (id: string, expectedSpec: '608' | 'R188', expectedAlpha: number) => {
    const s = createDefaultSave();
    s.equipped.bearing = id;
    const eff = computeEffectiveStats(s);
    const t = computeThermalFrictionStats({ temperatureC: 124 }, eff);
    assert.equal(t.bearingSpec, expectedSpec, `${id} spec`);
    assert.ok(Math.abs(t.alphaPerC - expectedAlpha) < 1e-8, `${id} alpha expected ${expectedAlpha}, got ${t.alphaPerC}`);
    return t;
  };

  const castIron608 = checkBearing('eq_br_cast_iron', '608', 10.5e-6);
  const invar = checkBearing('eq_br_invar', 'R188', 1.2e-6);
  const alum = checkBearing('eq_br_aluminum', 'R188', 23.0e-6);
  const brass = checkBearing('eq_br_brass', 'R188', 19.0e-6);
  const copper = checkBearing('eq_br_copper', 'R188', 16.5e-6);
  const carbide = checkBearing('eq_br_tungsten_carbide', 'R188', 4.5e-6);

  assert.equal(castIron608.bearingDiameterMm, 22.0);
  assert.ok(invar.expansionMicrons < carbide.expansionMicrons);
  assert.ok(carbide.expansionMicrons < copper.expansionMicrons);
  assert.ok(copper.expansionMicrons < brass.expansionMicrons);
  assert.ok(brass.expansionMicrons < alum.expansionMicrons);
});

test('every body material and bearing core has a dedicated uniquely seeded texture recipe', () => {
  const seenSeeds = new Set<number>();
  const validateRecipe = (id: string, recipe: (typeof MATERIAL_TEXTURE_RECIPES)[string] | undefined) => {
    assert.ok(recipe, `Missing dedicated texture recipe for ${id}`);
    assert.equal(recipe.id, id, `Recipe ID mismatch for ${id}`);
    assert.ok(!seenSeeds.has(recipe.seed), `Duplicate texture seed ${recipe.seed} for ${id}`);
    seenSeeds.add(recipe.seed);
    assert.ok(recipe.roughMin >= 0 && recipe.roughMin <= recipe.roughMax && recipe.roughMax <= 1, `${id} roughness range`);
    assert.ok(recipe.metalMin >= 0 && recipe.metalMin <= recipe.metalMax && recipe.metalMax <= 1, `${id} metalness range`);
    assert.ok(recipe.uvScale > 0 && recipe.grainStrength > 0, `${id} uvScale/grainStrength`);
  };

  for (const mat of MATERIALS) {
    validateRecipe(mat.id, MATERIAL_TEXTURE_RECIPES[mat.id]);
  }
  const bearings = EQUIPMENT_ITEMS.filter((e) => e.slot === 'bearing');
  for (const br of bearings) {
    validateRecipe(br.id, BEARING_TEXTURE_RECIPES[br.id]);
  }
  assert.equal(seenSeeds.size, MATERIALS.length + bearings.length);
});

test('i18n dictionaries cover all 3 languages, tutorial has 6 steps each, and save migrates safely', () => {
  const langs = LANGUAGE_OPTIONS.map((o) => o.code);
  assert.deepEqual(langs, ['en', 'zh-CN', 'zh-TW']);

  const enKeys = Object.keys(TRANSLATIONS.en) as Array<keyof typeof TRANSLATIONS.en>;
  assert.ok(enKeys.length >= 150, `Expected comprehensive i18n dictionary, got ${enKeys.length}`);

  for (const lang of langs) {
    const dict = TRANSLATIONS[lang];
    for (const key of enKeys) {
      assert.equal(typeof dict[key], 'string', `Missing key "${key}" for ${lang}`);
      assert.ok(dict[key].trim().length > 0, `Empty translation for "${key}" in ${lang}`);
    }
    const steps = getTutorialSteps(lang);
    assert.equal(steps.length, 6, `Expected 6 tutorial steps for ${lang}`);
    for (const step of steps) {
      assert.ok(step.title.trim().length > 0 && step.body.trim().length > 0 && step.hint.trim().length > 0);
    }
  }

  // Round-trip save persistence
  const save = createDefaultSave();
  assert.equal(save.language, 'en');
  assert.equal(save.tutorialCompleted, false);
  save.language = 'zh-TW';
  save.tutorialCompleted = true;
  const loaded = deserializeSave(serializeSave(save));
  assert.equal(loaded.ok, true);
  if (loaded.ok) {
    assert.equal(loaded.data.language, 'zh-TW');
    assert.equal(loaded.data.tutorialCompleted, true);
  }

  // Legacy save migration omitting language and tutorialCompleted
  const legacyEnv = JSON.parse(serializeSave(createDefaultSave()));
  delete legacyEnv.payload.language;
  delete legacyEnv.payload.tutorialCompleted;
  legacyEnv.checksum = computeChecksum(JSON.stringify(legacyEnv.payload));
  const migrated = deserializeSave(JSON.stringify(legacyEnv));
  assert.equal(migrated.ok, true);
  if (migrated.ok) {
    assert.equal(migrated.data.language, 'en');
    assert.equal(migrated.data.tutorialCompleted, false);
  }
});
