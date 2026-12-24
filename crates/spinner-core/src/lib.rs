//! Shared game core for the Fidget Spinner Rust port.
//!
//! This first foundation commit intentionally defines the cross-platform data
//! contract only. Simulation equations are migrated in a later, separately
//! verified step against the existing TypeScript implementation and tests.

use serde::{Deserialize, Serialize};

#[cfg(target_arch = "wasm32")]
pub mod wasm_api;

#[cfg(not(target_arch = "wasm32"))]
pub mod native_api;

pub mod api;
pub mod bulk_preview;

pub mod physics_math;
pub mod effective_stats;
pub mod catalog_runtime;
pub mod physics_sim;
pub mod save_data;
pub mod economy;
pub mod upgrade_rules;
pub mod research_rules;
pub mod selection_rules;
pub mod prestige_rules;
pub mod challenge_rules;
pub mod equipment_rules;
pub mod equipment_manufacturing_rules;
pub mod material_manufacturing_rules;
pub mod evolution_manufacturing_rules;
pub mod maintenance_rules;
pub mod engineering_rules;
pub mod progression_helpers;

/// Currency identifiers mirrored from the existing TypeScript game.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CurrencyKey {
    SpinPoints,
    ResearchData,
    Materials,
    Revolutions,
    PrestigeTokens,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct Currencies {
    pub spin_points: f64,
    pub research_data: f64,
    pub materials: f64,
    pub revolutions: f64,
    pub prestige_tokens: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SpinTechniqueId {
    #[serde(rename = "gentle")]
    Gentle,
    #[serde(rename = "precision")]
    Precision,
    #[serde(rename = "power")]
    Power,
    #[serde(rename = "reverse")]
    Reverse,
    #[serde(rename = "burst")]
    Burst,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SpinQuality {
    D,
    C,
    B,
    A,
    S,
    #[serde(rename = "S+")]
    SPlus,
    #[serde(rename = "S++")]
    SPlusPlus,
}

/// Runtime spinner state. Units and signed rotation semantics match the
/// TypeScript PhysicsState contract.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicsState {
    /// Signed angular velocity in radians per second; positive is CW.
    pub angular_velocity: f64,
    pub angular_acceleration: f64,
    pub angle: f64,
    /// Absolute revolutions per minute.
    pub rpm: f64,
    /// -1 = CCW, 0 = stopped, 1 = CW.
    pub direction: i8,
    pub angular_momentum: f64,
    pub temperature_c: f64,
    pub vibration: f64,
    pub stability: f64,
    pub spin_quality: SpinQuality,
    pub is_spinning: bool,
    pub current_spin_time: f64,
    pub last_spin_time: f64,
    pub current_spin_peak_rpm: f64,
    pub last_spin_peak_rpm: f64,
    pub bearing_condition: f64,
    pub mechanical_condition: f64,
    pub last_torque_friction: f64,
    pub last_torque_aero: f64,
    pub estimated_remaining_sec: f64,
}

impl Default for PhysicsState {
    fn default() -> Self {
        Self {
            angular_velocity: 0.0,
            angular_acceleration: 0.0,
            angle: 0.0,
            rpm: 0.0,
            direction: 0,
            angular_momentum: 0.0,
            temperature_c: 24.0,
            vibration: 0.0,
            stability: 45.0,
            spin_quality: SpinQuality::D,
            is_spinning: false,
            current_spin_time: 0.0,
            last_spin_time: 0.0,
            current_spin_peak_rpm: 0.0,
            last_spin_peak_rpm: 0.0,
            bearing_condition: 82.0,
            mechanical_condition: 88.0,
            last_torque_friction: 0.0,
            last_torque_aero: 0.0,
            estimated_remaining_sec: 0.0,
        }
    }
}

/// Small shared state boundary used by both native and WebAssembly hosts.
/// The complete versioned save schema will be ported in the save-system step.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineState {
    pub currencies: Currencies,
    pub physics: PhysicsState,
    pub active_technique: Option<SpinTechniqueId>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn physics_defaults_match_reference_units_and_idle_state() {
        let state = PhysicsState::default();
        assert_eq!(state.temperature_c, 24.0);
        assert_eq!(state.angular_velocity, 0.0);
        assert_eq!(state.direction, 0);
        assert!(!state.is_spinning);
        assert_eq!(state.stability, 45.0);
        assert_eq!(state.bearing_condition, 82.0);
        assert_eq!(state.mechanical_condition, 88.0);
    }

    #[test]
    fn core_state_round_trips_through_json() {
        let state = EngineState::default();
        let json = serde_json::to_string(&state).expect("serialize engine state");
        let decoded: EngineState =
            serde_json::from_str(&json).expect("deserialize engine state");
        assert_eq!(decoded, state);
    }

    #[test]
    fn currency_keys_keep_existing_save_names() {
        assert_eq!(
            serde_json::to_string(&CurrencyKey::SpinPoints).unwrap(),
            "\"spinPoints\""
        );
        assert_eq!(
            serde_json::to_string(&CurrencyKey::PrestigeTokens).unwrap(),
            "\"prestigeTokens\""
        );
    }
}
