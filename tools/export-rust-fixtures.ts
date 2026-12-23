// Records what the TypeScript engine does, so the Rust tests can compare against it.
import { writeFileSync } from 'node:fs';
import * as P from '../src/game/physics';
import { serializeSave } from '../src/game/save';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { EVOLUTIONS } from '../src/game/data/evolutions';
Date.now = () => 1000;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const rich = P.createDefaultSave();
for (const k of Object.keys(rich.currencies)) (rich.currencies as any)[k] = 5e7;
rich.research = ['res_tri_1','res_tri_2','res_tri_3','res_met_1','res_met_2','res_met_3'];
rich.prestigeTier = 2;
const mid = clone(rich);
for (const m of ['bearings','body'] as const) { P.buyAllNodesHighestTierFirst(mid, m, 'buy'); }
EQUIPMENT_ITEMS.filter((_, i) => i % 7 === 3).forEach(e => { mid.equipped[e.slot] = e.id; mid.equipmentLevels[e.id] = 2; });
EVOLUTIONS.slice(0, 5).forEach(e => { mid.evolutions[e.id] = 2; });
const scenarios = [P.createDefaultSave(), rich, mid].map((save) => {
  const stats = P.computeEffectiveStats(save);
  const sims = (['gentle','precision','power','reverse','burst'] as const).map((tech) => {
    const state = P.createInitialPhysics(save);
    P.applyManualSpin(state, stats, tech, 0.9);
    const earned = [0,0,0,0]; const samples: unknown[] = [];
    for (let i = 0; i < 1200; i++) {
      const r = P.stepPhysics(state, stats, 1/60, tech);
      earned[0]+=r.earnedSpinPoints; earned[1]+=r.earnedResearch; earned[2]+=r.earnedMaterials; earned[3]+=r.signedRevolutionsDelta;
      if (i % 120 === 0) samples.push(clone(state));
    }
    const braked = clone(state); P.applyBrakeStop(braked);
    return { tech, samples, earned, braked };
  });
  const bulk: Record<string, unknown> = {};
  const run = (name: string, f: (s: any) => any) => { const s = clone(save); const r = f(s); bulk[name] = { purchases: r.purchases, save: s }; };
  for (const a of ['buy','upgrade'] as const) {
    run(`bearings_${a}`, s => P.buyAllNodesHighestTierFirst(s, 'bearings', a));
    run(`body_${a}`, s => P.buyAllNodesHighestTierFirst(s, 'body', a));
    run(`equipment_${a}`, s => P.buyAllEquipmentHighestTierFirst(s, a));
    run(`evolutions_${a}`, s => P.buyAllEvolutionsHighestTierFirst(s, a));
  }
  run('materials', s => P.buyAllMaterialsHighestTierFirst(s));
  const s2 = clone(save); s2.stats.totalSpins = 500; s2.stats.peakRpmEver = 3000; s2.stats.longestSpinSec = 200;
  P.evaluateMilestonesAndChallenges(s2, P.createInitialPhysics(s2));
  return {
    save, stats: { ...stats, visualTraits: [...stats.visualTraits], bodyMaterial: stats.bodyMaterial.id },
    sims, bulk, milestones: s2, prestige: P.performPrestigeReset(clone(save)),
    maintenance: P.getMaintenanceCost(save), serialized: serializeSave(save),
  };
});
const nums = [0, 3.25, 42.5, 512, 12345, 2500000, 7e9];
writeFileSync('crates/spinner-game/tests/fixtures/ts.json', JSON.stringify({
  scenarios, formatNum: nums.map(n => [n, P.formatNum(n)]), formatDuration: nums.map(n => [n, P.formatDuration(n)]),
}));
