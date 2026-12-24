// Optional bridge to the Rust core. Without the generated bindings (`bun run build:wasm`),
// or if a call fails, every function here uses the TypeScript implementation.
import { computeSwipeStrength as computeSwipeStrengthTs } from './physics';

export type RustCore = { process_json(request: string): string };
type RustModule = RustCore & { default(): Promise<unknown>; core_abi_version(): number };

let core: RustCore | null = null;

export const setRustCore = (next: RustCore | null) => { core = next; };

export async function loadRustCore(): Promise<boolean> {
  // The glob matches nothing when the bindings have not been generated.
  const load = Object.values(import.meta.glob<RustModule>('./wasm-pkg/spinner_core.js'))[0];
  if (!load) return false;
  try {
    const module = await load();
    await module.default();
    if (module.core_abi_version() !== 1) return false;
    core = module;
    document.documentElement.dataset.rustCore = 'loaded';
    return true;
  } catch (error) {
    console.warn('Rust core unavailable, using TypeScript.', error);
    return false;
  }
}

export function computeSwipeStrength(absAngVelRadSec: number): number {
  if (core) {
    try {
      const { strength } = JSON.parse(core.process_json(
        JSON.stringify({ operation: 'computeSwipeStrength', absAngVelRadSec }),
      ));
      if (Number.isFinite(strength)) return strength;
    } catch (error) {
      // A trapped module cannot be trusted again.
      core = null;
      console.warn('Rust core failed, using TypeScript.', error);
    }
  }
  return computeSwipeStrengthTs(absAngVelRadSec);
}
