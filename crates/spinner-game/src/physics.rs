use crate::data::DATA;
use crate::stats::EffectiveStats;
use crate::{PhysicsState, SaveData, SpinQuality};
use std::f64::consts::PI;

pub const AMBIENT_TEMP_C: f64 = 24.0;
pub const STOP_OMEGA_THRESHOLD: f64 = 0.22;
pub const BEARING_PITCH_R: f64 = 0.386;
pub const BEARING_BALL_R: f64 = 0.088;
pub const SWIPE_SOFT_CAP_STRENGTH: f64 = 1.05;
pub const SWIPE_MIN_STRENGTH: f64 = 0.03;
const SWIPE_SENSITIVITY: f64 = 0.038;

#[derive(Debug, Clone, Copy)]
pub struct BearingKinematics {
    pub cage_ratio: f64,
    pub ball_spin_per_outer_ratio: f64,
    pub ball_spin_per_cage_ratio: f64,
    pub ball_world_spin_ratio: f64,
}

pub fn compute_bearing_kinematics(pitch_r: f64, ball_r: f64) -> BearingKinematics {
    let pitch = pitch_r.max(1e-5);
    let ball = ball_r.min(pitch * 0.99).max(1e-5);
    let cage_ratio = (pitch + ball) / (2.0 * pitch);
    let per_cage = (pitch - ball) / ball;
    let per_outer = cage_ratio * per_cage;
    BearingKinematics {
        cage_ratio,
        ball_spin_per_outer_ratio: per_outer,
        ball_spin_per_cage_ratio: per_cage,
        ball_world_spin_ratio: cage_ratio + per_outer,
    }
}

pub fn create_initial_physics(save: &SaveData) -> PhysicsState {
    PhysicsState {
        angular_velocity: 0.0,
        angular_acceleration: 0.0,
        angle: 0.0,
        rpm: 0.0,
        direction: 0,
        angular_momentum: 0.0,
        temperature_c: AMBIENT_TEMP_C,
        vibration: 0.0,
        stability: 45.0,
        spin_quality: SpinQuality::D,
        is_spinning: false,
        current_spin_time: 0.0,
        last_spin_time: 0.0,
        current_spin_peak_rpm: 0.0,
        last_spin_peak_rpm: 0.0,
        bearing_condition: save.bearing_condition,
        mechanical_condition: save.mechanical_condition,
        last_torque_friction: 0.0,
        last_torque_aero: 0.0,
        estimated_remaining_sec: 0.0,
    }
}

pub fn spin_quality_grade(stability: f64, rpm: f64) -> SpinQuality {
    if rpm < 30.0 {
        return SpinQuality::D;
    }
    let score = stability * 0.72 + (rpm / 180.0).min(28.0);
    match score {
        s if s >= 95.0 => SpinQuality::SPlusPlus,
        s if s >= 88.0 => SpinQuality::SPlus,
        s if s >= 79.0 => SpinQuality::S,
        s if s >= 68.0 => SpinQuality::A,
        s if s >= 54.0 => SpinQuality::B,
        s if s >= 38.0 => SpinQuality::C,
        _ => SpinQuality::D,
    }
}

#[derive(Debug, Clone, Copy)]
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

/// One time-based simulation step, independent of frame rate.
pub fn step_physics(
    state: &mut PhysicsState,
    stats: &EffectiveStats,
    dt: f64,
    technique_id: &str,
) -> StepResult {
    let dt = dt.min(0.1).max(0.0);
    let mut result = StepResult {
        earned_spin_points: 0.0,
        earned_research: 0.0,
        earned_materials: 0.0,
        revolutions_delta: 0.0,
        signed_revolutions_delta: 0.0,
        just_stopped: false,
        completed_spin_duration: 0.0,
        completed_spin_peak_rpm: 0.0,
        completed_spin_quality: state.spin_quality,
    };

    if stats.auto_repair_per_sec > 0.0 {
        state.bearing_condition =
            (state.bearing_condition + stats.auto_repair_per_sec * dt).min(100.0);
        state.mechanical_condition =
            (state.mechanical_condition + stats.auto_repair_per_sec * 0.7 * dt).min(100.0);
    }

    let temp_diff = state.temperature_c - AMBIENT_TEMP_C;
    let cooling = 0.22 * stats.thermal_dissipation;
    state.temperature_c = (state.temperature_c - temp_diff * cooling * dt).max(AMBIENT_TEMP_C);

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
    let sign: f64 = if state.angular_velocity >= 0.0 {
        1.0
    } else {
        -1.0
    };
    state.direction = sign as i8;

    let bearing_factor = 1.0 + (100.0 - state.bearing_condition) * 0.011;
    let mech_factor = 1.0 + (100.0 - state.mechanical_condition) * 0.005;
    let temp_rise = (state.temperature_c - AMBIENT_TEMP_C).max(0.0);
    let thermal_penalty = 1.0 + temp_rise * 0.008 * (1.0 - stats.clearance_stability);
    let stribeck = 1.0 + 0.32 * (-abs_omega / 9.0).exp();

    let coulomb = stats.coulomb_friction * bearing_factor * thermal_penalty * stribeck;
    let viscous = stats.viscous_friction * abs_omega * bearing_factor;
    let aero = stats.aero_drag * abs_omega * abs_omega * mech_factor;
    let decel = (coulomb + viscous + aero) / stats.inertia;

    let new_omega = (abs_omega - decel * dt).max(0.0);
    let avg_omega = (abs_omega + new_omega) * 0.5;
    state.angular_velocity = sign * new_omega;
    state.angular_acceleration = -sign * decel;
    state.angle = (state.angle + sign * avg_omega * dt) % (PI * 2000.0);
    state.rpm = (new_omega * 60.0) / (PI * 2.0);
    state.angular_momentum = stats.inertia * new_omega;
    state.last_torque_friction = coulomb + viscous;
    state.last_torque_aero = aero;

    state.current_spin_time += dt;
    state.current_spin_peak_rpm = state.current_spin_peak_rpm.max(state.rpm);

    if decel > 1e-5 {
        state.estimated_remaining_sec = (new_omega / (decel * 0.62)).min(36000.0);
    }

    let friction_power = (coulomb + viscous) * new_omega * 0.00018;
    state.temperature_c =
        (state.temperature_c + friction_power * stats.heat_generation * dt).min(95.0);

    let tech = DATA.technique(technique_id);
    let wear_scale = 0.2 + (new_omega / 140.0) * 0.9;
    let bearing_wear = (0.042 * wear_scale * tech.wear_mult) / stats.durability;
    let mech_wear = (0.016 * wear_scale * tech.wear_mult) / stats.durability;
    state.bearing_condition = (state.bearing_condition - bearing_wear * dt).max(12.0);
    state.mechanical_condition = (state.mechanical_condition - mech_wear * dt).max(20.0);

    let wobble = stats.imbalance * (0.28 + (state.rpm / 2200.0).min(1.4));
    let jitter = (100.0 - state.bearing_condition) * 0.24;
    state.vibration = ((wobble * 42.0 + jitter) * stats.vibration_factor).clamp(0.0, 100.0);

    let gyro = (state.rpm.max(1.0).log10() * 3.1).min(14.0);
    state.stability =
        (stats.stability_base + gyro - state.vibration * 0.42 - temp_rise * 0.14).clamp(5.0, 99.9);
    state.spin_quality = spin_quality_grade(state.stability, state.rpm);

    let revs = (avg_omega * dt) / (PI * 2.0);
    result.revolutions_delta = revs;
    result.signed_revolutions_delta = sign * revs;

    let quality = match state.spin_quality {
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

    result.earned_spin_points =
        revs * 0.18 * momentum_factor * stability_factor * quality * stats.spin_point_mult;
    let research_rate = (state.rpm / 650.0) * (0.12 + stats.acoustic_clarity * 0.12) * quality;
    result.earned_research = research_rate * stats.research_mult * dt;
    let material_rate = (revs * 0.012) * (0.6 + state.stability / 140.0) * momentum_factor;
    result.earned_materials = material_rate * stats.material_mult;
    result
}

/// Awards one REV per completed rotation; opposite directions cancel. Returns the REV earned.
pub fn apply_fixed_revolution_reward(save: &mut SaveData, signed_delta: f64) -> f64 {
    if !signed_delta.is_finite() || signed_delta == 0.0 {
        return 0.0;
    }
    let previous = save.stats.fractional_revolutions;
    let next = if previous.is_finite() { previous } else { 0.0 } + signed_delta;
    let earned = (next.abs() + 1e-9).floor();
    if earned > 0.0 {
        let remainder = next - next.signum() * earned;
        save.stats.fractional_revolutions = if remainder.abs() < 1e-9 {
            0.0
        } else {
            remainder
        };
        save.stats.total_revolutions += earned;
        save.currencies.revolutions += earned;
        return earned;
    }
    save.stats.fractional_revolutions = next;
    0.0
}

pub fn compute_swipe_strength(abs_angular_velocity: f64) -> f64 {
    let speed = abs_angular_velocity.max(0.0);
    if speed <= 0.05 {
        return 0.0;
    }
    let soft =
        SWIPE_SOFT_CAP_STRENGTH * ((speed * SWIPE_SENSITIVITY) / SWIPE_SOFT_CAP_STRENGTH).tanh();
    soft.clamp(SWIPE_MIN_STRENGTH, SWIPE_SOFT_CAP_STRENGTH)
}

/// A manual flick. `override_dir` is 1.0 (CW) or -1.0 (CCW).
pub fn apply_manual_spin(
    state: &mut PhysicsState,
    stats: &EffectiveStats,
    technique_id: &str,
    strength: f64,
    override_dir: Option<f64>,
) {
    let tech = DATA.technique(technique_id);
    let strength = strength.clamp(0.02, SWIPE_SOFT_CAP_STRENGTH);
    let dir = override_dir.unwrap_or(if tech.reverse { -1.0 } else { 1.0 });

    let impulse = 56.0 * tech.torque_mult * strength * stats.spin_torque;
    let delta = impulse / (stats.inertia / 1.5).powf(0.34).max(0.85);
    let max_omega = (stats.max_rpm * PI * 2.0) / 60.0;

    if !state.is_spinning {
        state.current_spin_time = 0.0;
        state.current_spin_peak_rpm = 0.0;
    }

    let mut next = state.angular_velocity + dir * delta;
    if (next == 0.0 || next.signum() != dir) && state.angular_velocity.abs() < delta * 1.4 {
        next = dir * delta * 0.72;
    }
    state.angular_velocity = next.clamp(-max_omega, max_omega);
    state.rpm = (state.angular_velocity.abs() * 60.0) / (PI * 2.0);
    state.direction = if state.angular_velocity >= 0.0 { 1 } else { -1 };
    state.is_spinning = state.angular_velocity.abs() > STOP_OMEGA_THRESHOLD;
    state.current_spin_peak_rpm = state.current_spin_peak_rpm.max(state.rpm);

    let intensity = (0.25 + strength * 0.75).min(1.8);
    state.temperature_c =
        (state.temperature_c + 1.15 * intensity * tech.heat_mult * stats.heat_generation).min(92.0);
    let wear = (0.35 * intensity * tech.wear_mult) / stats.durability;
    state.bearing_condition = (state.bearing_condition - wear).max(12.0);
    state.mechanical_condition = (state.mechanical_condition - wear * 0.45).max(20.0);
}

/// Returns the RPM before braking.
pub fn apply_brake_stop(state: &mut PhysicsState) -> f64 {
    let previous = state.rpm;
    state.angular_velocity *= 0.08;
    if state.angular_velocity.abs() < STOP_OMEGA_THRESHOLD * 2.0 {
        state.angular_velocity = 0.0;
    }
    state.rpm = (state.angular_velocity.abs() * 60.0) / (PI * 2.0);
    state.temperature_c = (state.temperature_c + previous * 0.0005).min(92.0);
    previous
}
