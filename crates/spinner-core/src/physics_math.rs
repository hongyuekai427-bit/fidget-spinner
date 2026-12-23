//! Small deterministic physics helpers ported from `src/game/physics.ts`.
//! Keep these formulas aligned with the TypeScript reference until the full
//! simulation migration is complete.

use crate::SpinQuality;

pub const AMBIENT_TEMP_C: f64 = 24.0;
pub const STOP_OMEGA_THRESHOLD: f64 = 0.22;
pub const BEARING_PITCH_R: f64 = 0.386;
pub const BEARING_BALL_R: f64 = 0.088;
pub const SWIPE_SOFT_CAP_STRENGTH: f64 = 1.05;
pub const SWIPE_MIN_STRENGTH: f64 = 0.03;
const SWIPE_SENSITIVITY: f64 = 0.038;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BearingKinematics {
    pub cage_ratio: f64,
    pub ball_spin_per_outer_ratio: f64,
    pub ball_spin_per_cage_ratio: f64,
    pub ball_world_spin_ratio: f64,
}

/// Exact no-slip rolling ratios for a stationary inner race and rotating outer race.
pub fn compute_bearing_kinematics(pitch_r: f64, ball_r: f64) -> BearingKinematics {
    let safe_pitch = pitch_r.max(1e-5);
    let safe_ball = ball_r.min(safe_pitch * 0.99).max(1e-5);
    let cage_ratio = (safe_pitch + safe_ball) / (2.0 * safe_pitch);
    let ball_spin_per_cage_ratio = (safe_pitch - safe_ball) / safe_ball;
    let ball_spin_per_outer_ratio = cage_ratio * ball_spin_per_cage_ratio;
    BearingKinematics {
        cage_ratio,
        ball_spin_per_outer_ratio,
        ball_spin_per_cage_ratio,
        ball_world_spin_ratio: cage_ratio + ball_spin_per_outer_ratio,
    }
}

pub fn default_bearing_kinematics() -> BearingKinematics {
    compute_bearing_kinematics(BEARING_PITCH_R, BEARING_BALL_R)
}

pub fn clamp(value: f64, low: f64, high: f64) -> f64 {
    value.max(low).min(high)
}

pub fn spin_quality_grade(stability: f64, rpm: f64) -> SpinQuality {
    if rpm < 30.0 {
        return SpinQuality::D;
    }
    let score = stability * 0.72 + (rpm / 180.0).min(28.0);
    if score >= 95.0 { SpinQuality::SPlusPlus }
    else if score >= 88.0 { SpinQuality::SPlus }
    else if score >= 79.0 { SpinQuality::S }
    else if score >= 68.0 { SpinQuality::A }
    else if score >= 54.0 { SpinQuality::B }
    else if score >= 38.0 { SpinQuality::C }
    else { SpinQuality::D }
}

/// Converts measured tangential swipe angular velocity (rad/s) into a capped impulse strength.
pub fn compute_swipe_strength(abs_ang_vel_rad_sec: f64) -> f64 {
    let safe_speed = abs_ang_vel_rad_sec.max(0.0);
    if safe_speed <= 0.05 {
        return 0.0;
    }
    let linear = safe_speed * SWIPE_SENSITIVITY;
    let soft_capped = SWIPE_SOFT_CAP_STRENGTH * (linear / SWIPE_SOFT_CAP_STRENGTH).tanh();
    clamp(soft_capped, SWIPE_MIN_STRENGTH, SWIPE_SOFT_CAP_STRENGTH)
}

/// Persistent signed fractional revolution accounting. Clockwise and
/// counter-clockwise motion cancel before a whole REV is awarded.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct RevolutionLedger {
    pub fractional_revolutions: f64,
    pub total_revolutions: u64,
    pub currency_revolutions: u64,
}

impl RevolutionLedger {
    /// Returns the number of whole REV earned by this delta.
    pub fn apply_delta(&mut self, signed_delta: f64) -> u64 {
        if !signed_delta.is_finite() || signed_delta == 0.0 {
            return 0;
        }
        let previous = if self.fractional_revolutions.is_finite() {
            self.fractional_revolutions
        } else {
            0.0
        };
        let next = previous + signed_delta;
        let earned = ((next.abs() + 1e-9).floor() as u64);
        if earned > 0 {
            let sign = if next >= 0.0 { 1.0 } else { -1.0 };
            let remainder = next - sign * earned as f64;
            self.fractional_revolutions = if remainder.abs() < 1e-9 { 0.0 } else { remainder };
            self.total_revolutions = self.total_revolutions.saturating_add(earned);
            self.currency_revolutions = self.currency_revolutions.saturating_add(earned);
            earned
        } else {
            self.fractional_revolutions = next;
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearing_kinematics_match_no_slip_reference() {
        for (pitch, ball) in [(BEARING_PITCH_R, BEARING_BALL_R), (0.5, 0.1), (0.42, 0.12)] {
            let k = compute_bearing_kinematics(pitch, ball);
            assert!(k.cage_ratio > 0.5 && k.cage_ratio < 1.0);
            assert!(k.ball_spin_per_cage_ratio > 0.0);
            let inner_contact_velocity = k.cage_ratio * pitch - k.ball_world_spin_ratio * ball;
            let outer_contact_velocity = k.cage_ratio * pitch + k.ball_world_spin_ratio * ball;
            assert!(inner_contact_velocity.abs() < 1e-12);
            assert!((outer_contact_velocity - (pitch + ball)).abs() < 1e-12);
            assert!((k.cage_ratio * k.ball_spin_per_cage_ratio - k.ball_spin_per_outer_ratio).abs() < 1e-12);
        }
    }

    #[test]
    fn quality_thresholds_and_low_rpm_gate_match_typescript() {
        assert_eq!(spin_quality_grade(100.0, 29.99), SpinQuality::D);
        assert_eq!(spin_quality_grade(99.9, 100_000.0), SpinQuality::SPlusPlus);
        assert_eq!(spin_quality_grade(60.0, 180.0), SpinQuality::C);
        assert_eq!(spin_quality_grade(75.0, 180.0), SpinQuality::B);
    }

    #[test]
    fn swipe_strength_is_monotonic_and_soft_capped() {
        let values = [0.0, 2.0, 12.0, 35.0, 150.0, 10_000.0]
            .map(compute_swipe_strength);
        assert_eq!(values[0], 0.0);
        assert!(values.windows(2).all(|pair| pair[0] <= pair[1]));
        assert!(values[4] - values[3] < values[3] - values[2]);
        assert!(values[5] <= SWIPE_SOFT_CAP_STRENGTH);
        assert!(values[5] > SWIPE_SOFT_CAP_STRENGTH * 0.99);
    }

    #[test]
    fn signed_revolutions_cancel_and_preserve_fractional_remainder() {
        let mut ledger = RevolutionLedger::default();
        for _ in 0..20 {
            assert_eq!(ledger.apply_delta(0.25), 0);
            assert_eq!(ledger.apply_delta(-0.25), 0);
        }
        assert_eq!(ledger.currency_revolutions, 0);
        assert!(ledger.fractional_revolutions.abs() < 1e-9);
        assert_eq!(ledger.apply_delta(-1.35), 1);
        assert_eq!(ledger.currency_revolutions, 1);
        assert!((ledger.fractional_revolutions - (-0.35)).abs() < 1e-6);
        assert_eq!(ledger.apply_delta(-0.65), 1);
        assert_eq!(ledger.currency_revolutions, 2);
    }

    #[test]
    fn invalid_revolution_deltas_are_ignored() {
        let mut ledger = RevolutionLedger::default();
        assert_eq!(ledger.apply_delta(f64::NAN), 0);
        assert_eq!(ledger.apply_delta(f64::INFINITY), 0);
        assert_eq!(ledger.apply_delta(0.0), 0);
        assert_eq!(ledger, RevolutionLedger::default());
    }
}
