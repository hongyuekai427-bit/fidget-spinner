import { spawnSync } from 'node:child_process';
import { RESEARCH_NODES } from '../src/game/data/researchAndPrestige';
import { canUnlockResearch, purchaseResearch } from '../src/game/researchRules';
import type { ResearchNodeDef } from '../src/game/types';

type Save = { research: string[]; prestigeTier: number; researchData: number };
const requests: Array<{ node: ResearchNodeDef; save: Save }> = [];
for (const node of RESEARCH_NODES) {
  const prerequisiteComplete = node.prerequisites;
  const scenarios: Save[] = [
    { research: [], prestigeTier: 0, researchData: 100000 },
    { research: prerequisiteComplete, prestigeTier: Math.max(0, (node.minPrestige ?? 0) - 1), researchData: 100000 },
    { research: prerequisiteComplete, prestigeTier: node.minPrestige ?? 0, researchData: Math.max(0, node.cost - 1) },
    { research: prerequisiteComplete, prestigeTier: Math.max(5, node.minPrestige ?? 0), researchData: node.cost },
    { research: [...prerequisiteComplete, node.id], prestigeTier: Math.max(5, node.minPrestige ?? 0), researchData: 100000 },
  ];
  for (const save of scenarios) requests.push({ node, save });
}
const cross = RESEARCH_NODES.find(n => n.prerequisites.length > 1)!;
requests.push({ node: { ...cross, prerequisites: ['missing_research', ...cross.prerequisites] }, save: { research: [], prestigeTier: 5, researchData: 100000 } });

const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'research_rules_parity_runner'], {
  input: requests.map(x => JSON.stringify(x)).join('\n') + '\n', encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust research runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} responses, got ${lines.length}: ${rust.stderr}`);

function same(path: string, a: unknown, b: unknown): void {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a-b) > 1e-10 * Math.max(1,Math.abs(a),Math.abs(b))) throw new Error(`${path}: TS=${a}, Rust=${b}`);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aa=a as Record<string,unknown>, bb=b as Record<string,unknown>;
    for (const key of new Set([...Object.keys(aa),...Object.keys(bb)])) same(`${path}.${key}`,aa[key],bb[key]);
    return;
  }
  if (a !== b) throw new Error(`${path}: TS=${String(a)}, Rust=${String(b)}`);
}
for(let i=0;i<requests.length;i++){
 const {node,save}=requests[i], rustResult=JSON.parse(lines[i]);
 const tsSave={research:save.research,currencies:{researchData:save.researchData},prestigeTier:save.prestigeTier};
 const eligibility=canUnlockResearch(node,tsSave);
 const purchase=purchaseResearch(node,tsSave);
 const expectedPurchase={purchased:purchase.purchased,save:{research:purchase.research,prestigeTier:save.prestigeTier,researchData:purchase.researchData},eligibility:purchase.eligibility};
 same(`case[${i}].eligibility`,eligibility,rustResult.eligibility);
 same(`case[${i}].purchase`,expectedPurchase,rustResult.purchase);
}
console.log(`Rust/TypeScript research rules parity passed: ${requests.length} cases across ${RESEARCH_NODES.length} canonical research nodes using the production TypeScript helpers.`);
