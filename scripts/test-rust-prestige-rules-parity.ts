import { spawnSync } from 'node:child_process';
import { PRESTIGE_UPGRADES } from '../src/game/data/researchAndPrestige';
import { canPurchasePrestigeUpgrade, getPrestigeUpgradeCost, purchasePrestigeUpgrade } from '../src/game/prestigeRules';

const costLevels = [0, 1, 2, 3, 5, 8, 12, 20];
const requests: Array<{ node: (typeof PRESTIGE_UPGRADES)[number]; save: { prestigeTier: number; prestigeTokens: number; prestigeUpgrades: Record<string, number> }; costLevels: number[] }> = [];
for (const node of PRESTIGE_UPGRADES) {
  const levels = [0, Math.max(0, node.maxLevel - 1), node.maxLevel];
  const scenarios = [
    { prestigeTier: Math.max(0, node.minPrestigeTier - 1), prestigeTokens: 1_000_000, prestigeUpgrades: {} },
    { prestigeTier: node.minPrestigeTier, prestigeTokens: 0, prestigeUpgrades: {} },
    { prestigeTier: node.minPrestigeTier, prestigeTokens: 1_000_000, prestigeUpgrades: { [node.id]: node.maxLevel } },
    { prestigeTier: Math.max(5, node.minPrestigeTier), prestigeTokens: 1_000_000, prestigeUpgrades: { [node.id]: Math.max(0, node.maxLevel - 1) } },
    { prestigeTier: Math.max(5, node.minPrestigeTier), prestigeTokens: getPrestigeUpgradeCost(node, 0), prestigeUpgrades: {} },
  ];
  for (const level of levels) for (const scenario of scenarios) {
    requests.push({ node, save: { ...scenario, prestigeUpgrades: level === 0 ? scenario.prestigeUpgrades : { ...scenario.prestigeUpgrades, [node.id]: level } }, costLevels });
  }
}
const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'prestige_rules_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n', encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust prestige-rules runner failed: ' + rust.stderr);
const lines = rust.stdout.trim().split(/\r?\n/);
if (lines.length !== requests.length) throw new Error(`Expected ${requests.length} Rust responses, received ${lines.length}. stderr: ${rust.stderr}`);

function compare(path: string, expected: unknown, actual: unknown): void {
  if (typeof expected === 'number' && typeof actual === 'number') {
    const delta = Math.abs(expected - actual);
    if (delta > 1e-10 * Math.max(1, Math.abs(expected), Math.abs(actual))) throw new Error(`${path}: TypeScript=${expected}, Rust=${actual}, delta=${delta}`);
    return;
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const a = expected as Record<string, unknown>, b = actual as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) compare(`${path}.${key}`, a[key], b[key]);
    return;
  }
  if (expected !== actual) throw new Error(`${path}: TypeScript=${String(expected)}, Rust=${String(actual)}`);
}
for (let index = 0; index < requests.length; index += 1) {
  const { node, save } = requests[index];
  const expected = {
    costs: costLevels.map((level) => getPrestigeUpgradeCost(node, level)),
    eligibility: canPurchasePrestigeUpgrade(node, save),
    purchase: purchasePrestigeUpgrade(node, save),
  };
  compare(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript prestige upgrade parity passed: ${requests.length} cases across ${PRESTIGE_UPGRADES.length} canonical prestige upgrades.`);
