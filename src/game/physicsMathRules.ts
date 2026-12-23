import type { PhysicsState } from './types';

export const BEARING_PITCH_R = 0.386;
export const BEARING_BALL_R = 0.088;
export const SWIPE_SOFT_CAP_STRENGTH = 1.05;
export const SWIPE_MIN_STRENGTH = 0.03;
const SWIPE_SENSITIVITY = 0.038;

export interface BearingKinematics {
  cageRatio: number;
  ballSpinPerOuterRatio: number;
  ballSpinPerCageRatio: number;
  ballWorldSpinRatio: number;
}

export function computeBearingKinematics(
  pitchR: number = BEARING_PITCH_R,
  ballR: number = BEARING_BALL_R,
): BearingKinematics {
  const safePitch = Math.max(1e-5, pitchR);
  const safeBall = Math.max(1e-5, Math.min(ballR, safePitch * 0.99));
  const cageRatio = (safePitch + safeBall) / (2 * safePitch);
  const ballSpinPerCageRatio = (safePitch - safeBall) / safeBall;
  const ballSpinPerOuterRatio = cageRatio * ballSpinPerCageRatio;
  return {
    cageRatio,
    ballSpinPerOuterRatio,
    ballSpinPerCageRatio,
    ballWorldSpinRatio: cageRatio + ballSpinPerOuterRatio,
  };
}

export function computeSwipeStrength(absAngVelRadSec: number): number {
  const safeSpeed = Math.max(0, absAngVelRadSec);
  if (safeSpeed <= 0.05) return 0;
  const linear = safeSpeed * SWIPE_SENSITIVITY;
  const softCapped = SWIPE_SOFT_CAP_STRENGTH * Math.tanh(linear / SWIPE_SOFT_CAP_STRENGTH);
  return Math.max(SWIPE_MIN_STRENGTH, Math.min(SWIPE_SOFT_CAP_STRENGTH, softCapped));
}

export function getSpinQualityGrade(stability: number, rpm: number): PhysicsState['spinQuality'] {
  if (rpm < 30) return 'D';
  const score = stability * 0.72 + Math.min(28, rpm / 180);
  if (score >= 95) return 'S++';
  if (score >= 88) return 'S+';
  if (score >= 79) return 'S';
  if (score >= 68) return 'A';
  if (score >= 54) return 'B';
  if (score >= 38) return 'C';
  return 'D';
}
