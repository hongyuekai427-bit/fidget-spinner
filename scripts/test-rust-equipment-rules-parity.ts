import { spawnSync } from 'node:child_process';
import { EQUIPMENT_ITEMS } from '../src/game/data/equipment';
import { canUpgradeEquipment, getEquipmentUpgradeCost, purchaseEquipmentUpgrade } from '../src/game/equipmentRules';

const requests: Array<{
  node: (typeof EQUIPMENT_ITEMS)[number];
  save: { spinPoints: number; unlockedEquipment: string[]; equipmentLevels: Record<string, number> };
  costLevels: number[];
}> = [];
const costLevels = [0, 1, 2, 3, 5, 8, 12];
for (const node of EQUIPMENT_ITEMS) {
  for (const level of [0, Math.max(0, node.maxUpgradeLevel - 1), node.maxUpgradeLevel]) {
    const cost = getEquipmentUpgradeCost(node.upgradeBaseCost, level);
    for (const unlocked of [false, true]) {
      for (const spinPoints of [0, Math.max(0, cost - 1), cost, cost + 1, 1_000_000]) {
        requests.push({
          node,
          save: {
            spinPoints,
            unlockedEquipment: unlocked ? [node.id] : [],
            equipmentLevels: level === 0 ? {} : { [node.id]: level },
          },
          costLevels,
        });
      }
    }
  }
}
const rust = spawnSync('cargo', ['run', '--quiet', '-p', 'spinner-core', '--example', 'equipment_rules_parity_runner'], {
  input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
  encoding: 'utf8',
});
if (rust.error) throw rust.error;
if (rust.status !== 0) throw new Error('Rust equipment-rules runner failed: ' + rust.stderr);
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
    costs: costLevels.map((level) => getEquipmentUpgradeCost(node.upgradeBaseCost, level)),
    eligibility: canUpgradeEquipment(node, save),
    purchase: purchaseEquipmentUpgrade(node, save),
  };
  compare(`case[${index}]`, expected, JSON.parse(lines[index]));
}
console.log(`Rust/TypeScript equipment upgrade parity passed: ${requests.length} cases across ${EQUIPMENT_ITEMS.length} canonical equipment items.`);
