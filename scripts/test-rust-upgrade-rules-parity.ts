import { spawnSync } from 'node:child_process';
import { BEARING_UPGRADES } from '../src/game/data/bearings';
import { BODY_UPGRADES } from '../src/game/data/bodyWeights';
import { canUnlockUpgrade, getUpgradeCost, isTierNodeUnlocked, purchaseBulkUpgradeNodes, purchaseUpgradeLevel, purchaseUpgradeTierUnlock } from '../src/game/upgradeRules';
import { createDefaultSave } from '../src/game/physics';
import type { UpgradeNodeDef } from '../src/game/types';

const nodes = [...BEARING_UPGRADES, ...BODY_UPGRADES];
const allNodes = new Map(nodes.map((node) => [node.id, node]));
const knownNames = Object.fromEntries(nodes.map((node) => [node.id, node.name]));
const costLevels = [0, 1, 2, 5, 12];
const requests: Array<{
  node: UpgradeNodeDef;
  levelsMap: Record<string, number>;
  save: { prestigeTier: number; unlockedTierIds: string[]; revolutions: number };
  knownNames: Record<string, string>;
  costLevels: number[];
  purchaseBalance: number;
  bulkNodes?: UpgradeNodeDef[];
  bulkBalances?: typeof bulkDefaults.currencies;
  bulkAction?: 'buy' | 'upgrade';
}> = [];

for (const node of nodes) {
  const prerequisiteLevels = Object.fromEntries(node.prerequisites.map((id) => [id, 1]));
  const scenarios: Array<{ prestigeTier: number; unlockedTierIds: string[]; revolutions: number; purchaseBalance: number; levelsMap: Record<string, number> }> = [
    { prestigeTier: 0, unlockedTierIds: [] as string[], revolutions: 100000, purchaseBalance: 1_000_000_000, levelsMap: {} as Record<string, number> },
    { prestigeTier: node.minPrestige ?? 0, unlockedTierIds: [], revolutions: 100000, purchaseBalance: 1_000_000_000, levelsMap: prerequisiteLevels },
    { prestigeTier: Math.max(5, node.minPrestige ?? 0), unlockedTierIds: [node.id], revolutions: 100000, purchaseBalance: 1_000_000_000, levelsMap: prerequisiteLevels },
    { prestigeTier: Math.max(5, node.minPrestige ?? 0), unlockedTierIds: [], revolutions: 100000, purchaseBalance: 1_000_000_000, levelsMap: { ...prerequisiteLevels, [node.id]: 1 } },
    { prestigeTier: Math.max(5, node.minPrestige ?? 0), unlockedTierIds: [], revolutions: 0, purchaseBalance: 0, levelsMap: prerequisiteLevels },
  ];
  for (const scenario of scenarios) {
    requests.push({
      node,
      levelsMap: scenario.levelsMap,
      save: { prestigeTier: scenario.prestigeTier, unlockedTierIds: scenario.unlockedTierIds, revolutions: scenario.revolutions },
      knownNames,
      costLevels,
      purchaseBalance: scenario.purchaseBalance,
    });
  }
}

// Bulk purchasing: exercise both action modes against each canonical family.
const bulkDefaults = createDefaultSave();
const bulkBalances = { ...bulkDefaults.currencies };
for (const currency of Object.keys(bulkBalances) as Array<keyof typeof bulkBalances>) {
  bulkBalances[currency] = 1_000_000_000_000;
}
for (const familyNodes of [BEARING_UPGRADES, BODY_UPGRADES]) {
  for (const action of ['buy', 'upgrade'] as const) {
    const levelsMap = action === 'buy'
      ? {}
      : Object.fromEntries(familyNodes.map((node) => [node.id, 1]));
    requests.push({
      node: familyNodes[0],
      levelsMap,
      save: {
        prestigeTier: 99,
        unlockedTierIds: familyNodes.map((node) => node.id),
        revolutions: 1_000_000_000_000,
      },
      knownNames,
      costLevels,
      purchaseBalance: 0,
      bulkNodes: familyNodes,
      bulkBalances,
      bulkAction: action,
    });
  }
}

// Explicit cross-family prerequisite and precedence cases.
const crossFamily = nodes.find((node) => node.prerequisites.length > 0)!;
requests.push({
  node: { ...crossFamily, prerequisites: ['missing_prerequisite', ...crossFamily.prerequisites] },
  levelsMap: {},
  save: { prestigeTier: 0, unlockedTierIds: [], revolutions: 100000 },
  knownNames,
  costLevels,
  purchaseBalance: 0,
});

const rust = spawnSync(
  'cargo',
  ['run', '--quiet', '-p', 'spinner-core', '--example', 'upgrade_rules_parity_runner'],
  { input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8' },
);
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust upgrade-rules runner failed: ' + rust.stderr);
const rustLines = rust.stdout.trim().split(/\r?\n/);
if (rustLines.length !== requests.length) {
  throw new Error(`Expected ${requests.length} Rust responses, received ${rustLines.length}. stderr: ${rust.stderr}`);
}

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
  const save = createDefaultSave();
  save.prestigeTier = request.save.prestigeTier;
  save.unlockedTierIds = request.save.unlockedTierIds;
  save.currencies.revolutions = request.save.revolutions;
  save.currencies[request.node.costCurrency] = request.purchaseBalance;
  const tsEligibility = canUnlockUpgrade(request.node, request.levelsMap, save);
  const tsTierUnlocked = isTierNodeUnlocked(request.node, request.levelsMap, save);
  const expected = {
    costs: costLevels.map((level) => getUpgradeCost(request.node, level)),
    tierNodeUnlocked: tsTierUnlocked,
    eligibility: tsEligibility,
    tierUnlockPurchase: purchaseUpgradeTierUnlock(request.node, request.levelsMap, save),
    upgradePurchase: purchaseUpgradeLevel(request.node, request.levelsMap, save),
    ...(request.bulkNodes ? { bulkPurchase: purchaseBulkUpgradeNodes(request.bulkNodes, request.levelsMap, { ...save, currencies: { ...request.bulkBalances! } }, request.bulkAction!) } : {}),
    tierUnlockCost: request.node.tier <= 1 ? 0 : (
      request.node.tier <= 10
        ? [0, 0, 15, 45, 120, 280, 650, 1500, 3500, 8000, 18000][request.node.tier]
        : Math.round(18000 * Math.pow(2.2, request.node.tier - 10))
    ),
  };
  compare(`case[${index}]`, expected, JSON.parse(rustLines[index]));
}

console.log(`Rust/TypeScript upgrade rules parity passed: ${requests.length} cases across ${nodes.length} canonical upgrade nodes, including 4 bulk-purchase scenarios.`);
