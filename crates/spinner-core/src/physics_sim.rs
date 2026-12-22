//! Time-based rotational simulation mirrored from src/game/physics.ts.
//!
//! This module is deliberately a pure simulation layer: it does not render,
//! access browser APIs, or mutate save/economy state outside its StepResult.

use crate::effective_stats::EffectiveStats;
use crate::{PhysicsState, SpinQuality, SpinTechniqueId};
use serde::{Deserialize, Serialize};

pub const AMBIENT_TEMP_C: f64 = 24.0;
pub const STOP_OMEGA_THRESHOLD: f64 = 0.22;
const MAX_STEP_SEC: f64 = 0.1;
const MAX_ANGLE: f64 = std::f64::consts::PI * 2000.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepResult {
    pub earned_spin_points: f64,
    pub earned_research: f64,
    pub earned_materials: f64,
    pub revolutions_delta: f64,
    pub signed_revolutions_delta: f64,
    pub just_stopped: bool,
    pub completed_spin_duration: f64,
    pub completed_spin_peak_rpm: f64,
    pub completed_spin_quality: SpinQuality,
}

impl StepResult {
    fn idle(quality: SpinQuality) -> Self {
        Self {
            earned_spin_points: 0.0,
            earned_research: 0.0,
            earned_materials: 0.0,
            revolutions_delta: 0.0,
            signed_revolutions_delta: 0.0,
            just_stopped: false,
            completed_spin_duration: 0.0,
            completed_spin_peak_rpm: 0.0,
            completed_spin_quality: quality,
        }
    }
}

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    value.max(min).min(max)
}

pub fn spin_quality_grade(stability: f64, rpm: f64) -> SpinQuality {
    if rpm < 30.0 {
        return SpinQuality::D;
    }
    let score = stability * 0.72 + (rpm / 180.0).min(28.0);
    if score >= 95.0 {
        SpinQuality::SPlusPlus
    } else if score >= 88.0 {
        SpinQuality::SPlus
    } else if score >= 79.0 {
        SpinQuality::S
    } else if score >= 68.0 {
        SpinQuality::A
    } else if score >= 54.0 {
        SpinQuality::B
    } else if score >= 38.0 {
        SpinQuality::C
    } else {
        SpinQuality::D
    }
}

#[derive(Debug, Clone, Copy)]
struct TechniqueParameters {
    torque_mult: f64,
    heat_mult: f64,
    wear_mult: f64,
    reverse: bool,
}

fn technique_parameters(id: SpinTechniqueId) -> TechniqueParameters {
    match id {
        SpinTechniqueId::Gentle => TechniqueParameters { torque_mult: 0.72, heat_mult: 0.55, wear_mult: 0.5, reverse: false },
        SpinTechniqueId::Precision => TechniqueParameters { torque_mult: 1.0, heat_mult: 0.85, wear_mult: 0.78, reverse: false },
        SpinTechniqueId::Power => TechniqueParameters { torque_mult: 1.48, heat_mult: 1.45, wear_mult: 1.38, reverse: false },
        SpinTechniqueId::Reverse => TechniqueParameters { torque_mult: 1.05, heat_mult: 0.9, wear_mult: 0.85, reverse: true },
        SpinTechniqueId::Burst => TechniqueParameters { torque_mult: 1.82, heat_mult: 1.9, wear_mult: 1.75, reverse: false },
    }
}

fn technique_wear_multiplier(id: SpinTechniqueId) -> f64 {
    technique_parameters(id).wear_mult
}

/// Applies the same manual flick impulse as the TypeScript reference.
/// override_direction is -1 or 1 when supplied; otherwise the technique default is used.
pub fn apply_manual_spin(
    state: &mut PhysicsState,
    stats: &EffectiveStats,
    technique_id: SpinTechniqueId,
    strength: f64,
    override_direction: Option<i8>,
) {
    let technique = technique_parameters(technique_id);
    let clamped_strength = clamp(strength, 0.02, 1.05);
    let direction = override_direction
        .map(|value| if value < 0 { -1.0 } else { 1.0 })
        .unwrap_or(if technique.reverse { -1.0 } else { 1.0 });

    let base_impulse = 56.0 * technique.torque_mult * clamped_strength * stats.spin_torque;
    let inertia_damp = (stats.inertia / 1.5).powf(0.34);
    let delta_omega = base_impulse / inertia_damp.max(0.85);
    let max_omega = (stats.max_rpm as f64 * std::f64::consts::PI * 2.0) / 60.0;

    if !state.is_spinning {
        state.current_spin_time = 0.0;
        state.current_spin_peak_rpm = 0.0;
    }

    let mut next_omega = state.angular_velocity + direction * delta_omega;
    if next_omega.signum() != direction && state.angular_velocity.abs() < delta_omega * 1.4 {
        next_omega = direction * delta_omega * 0.72;
    }
    state.angular_velocity = clamp(next_omega, -max_omega, max_omega);
    state.rpm = (state.angular_velocity.abs() * 60.0) / (std::f64::consts::PI * 2.0);
    state.direction = if state.angular_velocity >= 0.0 { 1 } else { -1 };
    state.is_spinning = state.angular_velocity.abs() > STOP_OMEGA_THRESHOLD;
    state.current_spin_peak_rpm = state.current_spin_peak_rpm.max(state.rpm);

    let intensity_scale = (0.25 + clamped_strength * 0.75).min(1.8);
    state.temperature_c = (state.temperature_c
        + 1.15 * intensity_scale * technique.heat_mult * stats.heat_generation)
        .min(92.0);
    let launch_wear = (0.35 * intensity_scale * technique.wear_mult) / stats.durability;
    state.bearing_condition = (state.bearing_condition - launch_wear).max(12.0);
    state.mechanical_condition = (state.mechanical_condition - launch_wear * 0.45).max(20.0);
}

/// Applies the same emergency brake impulse as the TypeScript reference.
/// Returns the pre-brake RPM for the caller's feedback/effects layer.
pub fn apply_brake_stop(state: &mut PhysicsState) -> f64 {
    let previous_rpm = state.rpm;
    state.angular_velocity *= 0.08;
    if state.angular_velocity.abs() < STOP_OMEGA_THRESHOLD * 2.0 {
        state.angular_velocity = 0.0;
    }
    state.rpm = state.angular_velocity.abs() * 60.0 / (std::f64::consts::PI * 2.0);
    state.temperature_c = (state.temperature_c + previous_rpm * 0.0005).min(92.0);
    previous_rpm
}

/// Advances the physical simulation by one bounded time step.
/// The caller owns the state and receives economy deltas without applying them.
pub fn step_physics(
    state: &mut PhysicsState,
    stats: &EffectiveStats,
    dt: f64,
    active_technique_id: SpinTechniqueId,
) -> StepResult {
    let safe_dt = clamp(dt, 0.0, MAX_STEP_SEC);
    let mut result = StepResult::idle(state.spin_quality);

    // Passive auto-repair.
    if stats.auto_repair_per_sec > 0.0 {
        state.bearing_condition =
            (state.bearing_condition + stats.auto_repair_per_sec * safe_dt).min(100.0);
        state.mechanical_condition =
            (state.mechanical_condition + stats.auto_repair_per_sec * 0.7 * safe_dt).min(100.0);
    }

    // Ambient cooling.
    let temp_diff = state.temperature_c - AMBIENT_TEMP_C;
    let cooling_rate = 0.22 * stats.thermal_dissipation;
    state.temperature_c =
        (state.temperature_c - temp_diff * cooling_rate * safe_dt).max(AMBIENT_TEMP_C);

    let abs_omega = state.angular_velocity.abs();
    if abs_omega <= STOP_OMEGA_THRESHOLD {
        if state.is_spinning {
            result.just_stopped = true;
            result.completed_spin_duration = state.current_spin_time;
            result.completed_spin_peak_rpm = state.current_spin_peak_rpm;
            result.completed_spin_quality =
                spin_quality_grade(state.stability, state.current_spin_peak_rpm.max(100.0));
            state.last_spin_time = state.current_spin_time;
            state.last_spin_peak_rpm = state.current_spin_peak_rpm;
        }
        state.angular_velocity = 0.0;
        state.angular_acceleration = 0.0;
        state.rpm = 0.0;
        state.direction = 0;
        state.angular_momentum = 0.0;
        state.vibration = 0.0;
        state.is_spinning = false;
        state.last_torque_friction = 0.0;
        state.last_torque_aero = 0.0;
        state.estimated_remaining_sec = 0.0;
        state.stability = stats.stability_base;
        return result;
    }

    state.is_spinning = true;
    let sign = if state.angular_velocity >= 0.0 { 1.0 } else { -1.0 };
    state.direction = sign as i8;

    // Condition and temperature influence friction.
    let bearing_condition_factor = 1.0 + (100.0 - state.bearing_condition) * 0.011;
    let mechanical_condition_factor = 1.0 + (100.0 - state.mechanical_condition) * 0.005;
    let temp_rise = (state.temperature_c - AMBIENT_TEMP_C).max(0.0);
    let thermal_expansion_penalty =
        1.0 + temp_rise * 0.008 * (1.0 - stats.clearance_stability);
    let stribeck = 1.0 + 0.32 * (-abs_omega / 9.0).exp();

    let coulomb_torque = stats.coulomb_friction
        * bearing_condition_factor
        * thermal_expansion_penalty
        * stribeck;
    let viscous_torque = stats.viscous_friction * abs_omega * bearing_condition_factor;
    let aero_torque =
        stats.aero_drag * abs_omega * abs_omega * mechanical_condition_factor;
    let total_drag_torque = coulomb_torque + viscous_torque + aero_torque;
    let angular_decel = total_drag_torque / stats.inertia;

    // Trapezoidal integration, clamped to avoid reversing due to numerical overshoot.
    let new_abs_omega = (abs_omega - angular_decel * safe_dt).max(0.0);
    let avg_abs_omega = (abs_omega + new_abs_omega) * 0.5;
    state.angular_velocity = sign * new_abs_omega;
    state.angular_acceleration = -sign * angular_decel;
    state.angle = (state.angle + sign * avg_abs_omega * safe_dt) % MAX_ANGLE;
    state.rpm = new_abs_omega * 60.0 / (std::f64::consts::PI * 2.0);
    state.angular_momentum = stats.inertia * new_abs_omega;
    state.last_torque_friction = coulomb_torque + viscous_torque;
    state.last_torque_aero = aero_torque;

    state.current_spin_time += safe_dt;
    if state.rpm > state.current_spin_peak_rpm {
        state.current_spin_peak_rpm = state.rpm;
    }

    if angular_decel > 1e-5 {
        state.estimated_remaining_sec =
            (new_abs_omega / (angular_decel * 0.62)).min(36_000.0);
    }

    // Friction heat generation.
    let friction_power = (coulomb_torque + viscous_torque) * new_abs_omega * 0.00018;
    state.temperature_c = (state.temperature_c
        + friction_power * stats.heat_generation * safe_dt)
        .min(95.0);

    // Bearing and mechanical wear.
    let wear_mult = technique_wear_multiplier(active_technique_id);
    let speed_wear_scale = 0.2 + (new_abs_omega / 140.0) * 0.9;
    let bearing_wear = (0.042 * speed_wear_scale * wear_mult) / stats.durability;
    let mechanical_wear = (0.016 * speed_wear_scale * wear_mult) / stats.durability;
    state.bearing_condition = (state.bearing_condition - bearing_wear * safe_dt).max(12.0);
    state.mechanical_condition =
        (state.mechanical_condition - mechanical_wear * safe_dt).max(20.0);

    // Vibration and dynamic stability.
    let wobble_factor = stats.imbalance * (0.28 + (state.rpm / 2200.0).min(1.4));
    let condition_jitter = (100.0 - state.bearing_condition) * 0.24;
    let raw_vibration =
        (wobble_factor * 42.0 + condition_jitter) * stats.vibration_factor;
    state.vibration = clamp(raw_vibration, 0.0, 100.0);

    let gyro_bonus = (state.rpm.max(1.0).log10() * 3.1).min(14.0);
    let stability_value =
        stats.stability_base + gyro_bonus - state.vibration * 0.42 - temp_rise * 0.14;
    state.stability = clamp(stability_value, 5.0, 99.9);
    state.spin_quality = spin_quality_grade(state.stability, state.rpm);

    // Economy deltas remain outputs; the host applies them to its save.
    let revolutions_delta = avg_abs_omega * safe_dt / (std::f64::consts::PI * 2.0);
    result.revolutions_delta = revolutions_delta;
    result.signed_revolutions_delta = sign * revolutions_delta;

    let quality_multiplier = match state.spin_quality {
        SpinQuality::SPlusPlus => 3.0,
        SpinQuality::SPlus => 2.2,
        SpinQuality::S => 1.75,
        SpinQuality::A => 1.35,
        SpinQuality::B => 1.15,
        SpinQuality::C => 1.0,
        SpinQuality::D => 0.85,
    };
    let stability_factor = 0.55 + state.stability / 110.0;
    let momentum_factor = 0.7 + (state.angular_momentum.ln_1p() * 0.55).min(6.0);

    result.earned_spin_points = revolutions_delta
        * 0.18
        * momentum_factor
        * stability_factor
        * quality_multiplier
        * stats.spin_point_mult;

    let research_rate =
        (state.rpm / 650.0) * (0.12 + stats.acoustic_clarity * 0.12) * quality_multiplier;
    result.earned_research = research_rate * stats.research_mult * safe_dt;

    let material_rate =
        (revolutions_delta * 0.012) * (0.6 + state.stability / 140.0) * momentum_factor;
    result.earned_materials = material_rate * stats.material_mult;

    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::effective_stats::{MaterialStats, SubComponentTiers};

    fn stats() -> EffectiveStats {
        EffectiveStats {
            mass_grams: 22.0,
            inertia: 1.1,
            coulomb_friction: 0.01,
            viscous_friction: 0.0002,
            aero_drag: 0.00001,
            bearing_efficiency: 0.99,
            imbalance: 0.1,
            stability_base: 80.0,
            vibration_factor: 0.5,
            thermal_dissipation: 1.0,
            heat_generation: 1.0,
            durability: 1.0,
            spin_torque: 1.0,
            max_rpm: 2000,
            spin_point_mult: 1.0,
            research_mult: 1.0,
            material_mult: 1.0,
            auto_repair_per_sec: 0.0,
            acoustic_clarity: 1.0,
            clearance_stability: 0.5,
            bearing_class: "test".into(),
            arms: 3,
            weight_shape: "none".into(),
            body_material: MaterialStats { id: "test".into(), ..Default::default() },
            accent_hex: 0,
            bearing_color_hex: 0,
            visual_traits: Default::default(),
            visual_glow_hex: 0,
            equipped_bearing_id: "bearing".into(),
            equipped_body_id: "body".into(),
            equipped_arm_weight_id: "arms".into(),
            equipped_hub_id: "hub".into(),
            equipped_outer_weight_id: "outer".into(),
            equipped_lubricant_id: "lube".into(),
            equipped_coating_id: "coat".into(),
            equipped_balance_id: "balance".into(),
            equipped_stabilizer_id: "stabilizer".into(),
            equipped_accessory_id: "accessory".into(),
            sub_components: SubComponentTiers::default(),
        }
    }

    #[test]
    fn manual_spin_launch_matches_technique_direction_impulse_heat_and_wear() {
        let cases = [
            (SpinTechniqueId::Gentle, 0.72, 0.55, 0.5, 1_i8),
            (SpinTechniqueId::Precision, 1.0, 0.85, 0.78, 1_i8),
            (SpinTechniqueId::Power, 1.48, 1.45, 1.38, 1_i8),
            (SpinTechniqueId::Reverse, 1.05, 0.9, 0.85, -1_i8),
            (SpinTechniqueId::Burst, 1.82, 1.9, 1.75, 1_i8),
        ];
        for (technique, torque, heat, wear, expected_direction) in cases {
            let mut state = PhysicsState::default();
            let effective = stats();
            apply_manual_spin(&mut state, &effective, technique, 1.0, None);
            let expected_omega = 56.0 * torque / (effective.inertia / 1.5).powf(0.34).max(0.85);
            assert!((state.angular_velocity - expected_direction as f64 * expected_omega).abs() < 1e-10);
            assert_eq!(state.direction, expected_direction);
            assert!(state.is_spinning);
            assert!((state.temperature_c - (24.0 + 1.15 * heat)).abs() < 1e-10);
            let expected_wear = 0.35 * wear;
            assert!((state.bearing_condition - (82.0 - expected_wear)).abs() < 1e-10);
            assert!((state.mechanical_condition - (88.0 - expected_wear * 0.45)).abs() < 1e-10);
        }
    }

    #[test]
    fn manual_spin_respects_direction_override_caps_and_spin_continuity() {
        let effective = stats();
        let mut state = PhysicsState::default();
        apply_manual_spin(&mut state, &effective, SpinTechniqueId::Reverse, 1.0, Some(1));
        assert!(state.angular_velocity > 0.0);

        state.current_spin_time = 3.0;
        state.current_spin_peak_rpm = 500.0;
        let prior_omega = state.angular_velocity;
        apply_manual_spin(&mut state, &effective, SpinTechniqueId::Gentle, 0.5, None);
        assert!(state.current_spin_time == 3.0);
        assert!(state.current_spin_peak_rpm >= 500.0);
        assert!(state.angular_velocity > prior_omega);

        apply_manual_spin(&mut state, &effective, SpinTechniqueId::Burst, 100.0, None);
        let max_omega = effective.max_rpm as f64 * std::f64::consts::PI * 2.0 / 60.0;
        assert!(state.angular_velocity.abs() <= max_omega);
    }

    #[test]
    fn brake_stop_matches_reference_damping_threshold_and_heat() {
        let mut state = PhysicsState {
            angular_velocity: -100.0,
            rpm: 100.0 * 60.0 / (std::f64::consts::PI * 2.0),
            temperature_c: 40.0,
            ..Default::default()
        };
        let previous_rpm = apply_brake_stop(&mut state);
        assert!((previous_rpm - 100.0 * 60.0 / (std::f64::consts::PI * 2.0)).abs() < 1e-12);
        assert!((state.angular_velocity + 8.0).abs() < 1e-12);
        assert!((state.rpm - 8.0 * 60.0 / (std::f64::consts::PI * 2.0)).abs() < 1e-12);
        assert!((state.temperature_c - (40.0 + previous_rpm * 0.0005)).abs() < 1e-12);

        state.angular_velocity = 1.0;
        state.rpm = 1.0;
        apply_brake_stop(&mut state);
        assert_eq!(state.angular_velocity, 0.0);
        assert_eq!(state.rpm, 0.0);
    }

    #[test]
    fn idle_step_cools_repairs_and_preserves_stop_contract() {
        let mut state = PhysicsState {
            temperature_c: 40.0,
            bearing_condition: 90.0,
            mechanical_condition: 90.0,
            ..Default::default()
        };
        let mut effective = stats();
        effective.auto_repair_per_sec = 2.0;
        let result = step_physics(&mut state, &effective, 0.05, SpinTechniqueId::Precision);
        assert!(!result.just_stopped);
        assert_eq!(state.angular_velocity, 0.0);
        assert!(state.temperature_c < 40.0);
        assert!(state.bearing_condition > 90.0);
        assert_eq!(state.stability, effective.stability_base);
    }

    #[test]
    fn active_spin_integrates_both_directions_and_reports_economy_deltas() {
        let mut clockwise = PhysicsState {
            angular_velocity: 80.0,
            is_spinning: true,
            current_spin_time: 1.0,
            bearing_condition: 82.0,
            mechanical_condition: 88.0,
            ..Default::default()
        };
        let mut counterclockwise = clockwise.clone();
        counterclockwise.angular_velocity = -80.0;

        let cw_result =
            step_physics(&mut clockwise, &stats(), 0.05, SpinTechniqueId::Precision);
        let ccw_result =
            step_physics(&mut counterclockwise, &stats(), 0.05, SpinTechniqueId::Precision);

        assert!(clockwise.angular_velocity > 0.0);
        assert!(counterclockwise.angular_velocity < 0.0);
        assert!(cw_result.revolutions_delta > 0.0);
        assert!(ccw_result.revolutions_delta > 0.0);
        assert!(cw_result.signed_revolutions_delta > 0.0);
        assert!(ccw_result.signed_revolutions_delta < 0.0);
        assert!((cw_result.revolutions_delta - ccw_result.revolutions_delta).abs() < 1e-12);
        assert!(cw_result.earned_spin_points > 0.0);
        assert!(cw_result.earned_research > 0.0);
        assert!(cw_result.earned_materials > 0.0);
    }

    #[test]
    fn stopping_transition_captures_completed_spin_and_resets_runtime_fields() {
        let mut state = PhysicsState {
            angular_velocity: 0.1,
            is_spinning: true,
            current_spin_time: 4.5,
            current_spin_peak_rpm: 320.0,
            stability: 91.0,
            ..Default::default()
        };
        let result = step_physics(&mut state, &stats(), 0.016, SpinTechniqueId::Gentle);
        assert!(result.just_stopped);
        assert_eq!(result.completed_spin_duration, 4.5);
        assert_eq!(result.completed_spin_peak_rpm, 320.0);
        assert_eq!(state.last_spin_time, 4.5);
        assert_eq!(state.last_spin_peak_rpm, 320.0);
        assert_eq!(state.angular_velocity, 0.0);
        assert!(!state.is_spinning);
    }

    #[test]
    fn timestep_is_clamped_to_one_tenth_second() {
        let mut a = PhysicsState { angular_velocity: 90.0, ..Default::default() };
        let mut b = a.clone();
        step_physics(&mut a, &stats(), 0.1, SpinTechniqueId::Precision);
        step_physics(&mut b, &stats(), 2.0, SpinTechniqueId::Precision);
        assert_eq!(a, b);
    }
}
