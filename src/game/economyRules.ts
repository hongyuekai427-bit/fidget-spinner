import type { SaveDataV1 } from './types';

/** Awards one REV per completed full signed revolution, preserving fractional direction. */
export function applyFixedRevolutionReward(save: SaveDataV1, signedRevolutionsDelta: number): number {
  if (!Number.isFinite(signedRevolutionsDelta) || signedRevolutionsDelta === 0) return 0;
  const prevFrac = Number.isFinite(save.stats.fractionalRevolutions) ? save.stats.fractionalRevolutions : 0;
  const nextFrac = prevFrac + signedRevolutionsDelta;
  const earned = Math.floor(Math.abs(nextFrac) + 1e-9);
  if (earned > 0) {
    const fracSign = nextFrac >= 0 ? 1 : -1;
    const remainder = nextFrac - fracSign * earned;
    save.stats.fractionalRevolutions = Math.abs(remainder) < 1e-9 ? 0 : remainder;
    save.stats.totalRevolutions += earned;
    save.currencies.revolutions += earned;
    return earned;
  }
  save.stats.fractionalRevolutions = nextFrac;
  return 0;
}
