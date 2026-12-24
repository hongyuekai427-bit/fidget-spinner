export interface GrimeSpot {
  id: number;
  angleRad: number;
  radiusNorm: number; // 0.68..0.88 of raceway ring
  opacity: number; // 1 = thick grime, 0 = clean
  size: number;
}

export interface DropletSpot {
  id: number;
  angleRad: number;
  radiusNorm: number;
  scale: number; // 1 = wet droplet, 0 = dry
}

/**
 * Generates deterministic grime deposits spaced evenly around the bearing raceway
 * so the Scrub step has clear tactile spots to clean off.
 */
export function createBearingGrimeSpots(count = 10, bearingCondition = 50): GrimeSpot[] {
  const dirtSeverity = Math.max(0.55, Math.min(1, (100 - bearingCondition) / 55 + 0.4));
  const spots: GrimeSpot[] = [];
  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2;
    const jitter = Math.sin(i * 2.37) * 0.14;
    const radJitter = Math.cos(i * 1.91) * 0.07;
    spots.push({
      id: i,
      angleRad: baseAngle + jitter,
      radiusNorm: 0.72 + radJitter,
      opacity: Math.max(0.65, Math.min(1, dirtSeverity * (0.85 + (i % 3) * 0.07))),
      size: 10 + (i % 3) * 2.8,
    });
  }
  return spots;
}

/**
 * Generates deterministic water/solvent droplets across the bearing for the Dry step.
 */
export function createBearingDroplets(count = 12): DropletSpot[] {
  const drops: DropletSpot[] = [];
  for (let i = 0; i < count; i++) {
    drops.push({
      id: i,
      angleRad: (i / count) * Math.PI * 2 + Math.cos(i * 3.1) * 0.12,
      radiusNorm: 0.56 + ((i % 4) * 0.095),
      scale: 0.8 + (i % 3) * 0.15,
    });
  }
  return drops;
}

/**
 * Pure helper: applies a brush stroke at normalized bearing coordinates ([-1, 1] space)
 * and removes grime from nearby spots. Returns updated spots, overall scrub progress (0..100),
 * and whether any grime was removed this stroke.
 */
export function scrubGrimeAtPoint(
  spots: GrimeSpot[],
  normX: number,
  normY: number,
  brushRadiusNorm = 0.34,
  cleanPower = 0.34,
): { spots: GrimeSpot[]; progress: number; removed: number } {
  let removed = 0;
  let remaining = 0;
  const maxOpacity = spots.length;

  const nextSpots = spots.map((s) => {
    const sx = Math.cos(s.angleRad) * s.radiusNorm;
    const sy = Math.sin(s.angleRad) * s.radiusNorm;
    const dist = Math.hypot(normX - sx, normY - sy);
    let nextOp = s.opacity;
    if (dist < brushRadiusNorm && nextOp > 0) {
      const falloff = 1 - dist / brushRadiusNorm;
      const delta = cleanPower * (0.45 + falloff * 0.85);
      nextOp = Math.max(0, s.opacity - delta);
      if (nextOp < 0.08) nextOp = 0;
      removed += s.opacity - nextOp;
    }
    remaining += nextOp;
    return nextOp === s.opacity ? s : { ...s, opacity: nextOp };
  });

  const progress = maxOpacity > 0 ? Math.min(100, Math.max(0, (1 - remaining / maxOpacity) * 100)) : 100;
  return { spots: nextSpots, progress, removed };
}

/**
 * Pure helper: advances a hold-based step (Soak or Dry) toward 100%.
 */
export function advanceHoldStepProgress(currentPct: number, dtSec: number, ratePerSec = 52): number {
  const safeDt = Math.max(0, Math.min(dtSec, 0.15));
  return Math.min(100, currentPct + ratePerSec * safeDt);
}
