// Requires `bun run build:wasm` first.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computeSwipeStrength as reference } from '../src/game/physics';
import { computeSwipeStrength, setRustCore } from '../src/game/rustCore';

const bindings = '../src/game/wasm-pkg/spinner_core';
const wasm = await import(`${bindings}.js`);
await wasm.default({ module_or_path: await readFile(new URL(`${bindings}_bg.wasm`, import.meta.url)) });

let calls = 0;
setRustCore({ process_json: (request) => { calls++; return wasm.process_json(request); } });
const speeds = [0, 0.05, 0.0501, 1, 12, 35, 150, 1e4];
for (const speed of speeds) assert.ok(Math.abs(computeSwipeStrength(speed) - reference(speed)) < 1e-12, `${speed}`);
assert.equal(calls, speeds.length, 'calls must go through Rust');

// Non-finite input, an error reply and a crash all fall back to TypeScript.
assert.equal(computeSwipeStrength(Infinity), reference(Infinity));
setRustCore({ process_json: () => '{"error":"no"}' });
assert.equal(computeSwipeStrength(12), reference(12));
const warn = console.warn;
console.warn = () => {};
setRustCore({ process_json: () => { throw new Error('trap'); } });
assert.equal(computeSwipeStrength(12), reference(12));
console.warn = warn;
setRustCore(null);
assert.equal(computeSwipeStrength(12), reference(12));
console.log('Web bridge test passed.');
