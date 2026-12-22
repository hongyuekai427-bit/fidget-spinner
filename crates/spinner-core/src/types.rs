use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Insertion-ordered, like a JavaScript object. Order decides which visual override wins.
pub type Levels = IndexMap<String, f64>;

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
pub struct Currencies {
    pub spin_points: f64,
    pub research_data: f64,
    pub materials: f64,
    pub revolutions: f64,
    pub prestige_tokens: f64,
}

impl Currencies {
    pub fn get(&self, key: CurrencyKey) -> f64 {
        match key {
            CurrencyKey::SpinPoints => self.spin_points,
            CurrencyKey::ResearchData => self.research_data,
            CurrencyKey::Materials => self.materials,
            CurrencyKey::Revolutions => self.revolutions,
            CurrencyKey::PrestigeTokens => self.prestige_tokens,
        }
    }
    pub fn get_mut(&mut self, key: CurrencyKey) -> &mut f64 {
        match key {
            CurrencyKey::SpinPoints => &mut self.spin_points,
            CurrencyKey::ResearchData => &mut self.research_data,
            CurrencyKey::Materials => &mut self.materials,
            CurrencyKey::Revolutions => &mut self.revolutions,
            CurrencyKey::PrestigeTokens => &mut self.prestige_tokens,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StatEffect {
    pub friction_mul: Option<f64>,
    pub viscous_drag_mul: Option<f64>,
    pub aero_drag_mul: Option<f64>,
    pub inertia_add: Option<f64>,
    pub inertia_mul: Option<f64>,
    pub mass_add: Option<f64>,
    pub stability_add: Option<f64>,
    pub imbalance_mul: Option<f64>,
    pub vibration_mul: Option<f64>,
    pub thermal_dissipation_mul: Option<f64>,
    pub heat_gen_mul: Option<f64>,
    pub durability_mul: Option<f64>,
    pub spin_torque_mul: Option<f64>,
    pub spin_point_mul: Option<f64>,
    pub research_mul: Option<f64>,
    pub material_mul: Option<f64>,
    pub auto_repair_per_sec: Option<f64>,
    pub max_rpm_bonus: Option<f64>,
    pub acoustic_clarity: Option<f64>,
    pub efficiency_bonus: Option<f64>,
    pub clearance_stability: Option<f64>,
    pub bearing_grade_bonus: Option<f64>,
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicsState {
    pub angular_velocity: f64,
    pub angular_acceleration: f64,
    pub angle: f64,
    pub rpm: f64,
    pub direction: i8,
    pub angular_momentum: f64,
    #[serde(rename = "temperatureC")]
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStats {
    pub total_spins: f64,
    pub total_revolutions: f64,
    pub fractional_revolutions: f64,
    pub total_spin_time_sec: f64,
    pub longest_spin_sec: f64,
    pub peak_rpm_ever: f64,
    pub lifetime_spin_points: f64,
    pub lifetime_research_data: f64,
    pub lifetime_materials: f64,
    pub best_stability_at_high_rpm: f64,
    pub total_maintenance_count: f64,
    pub spin_history: Vec<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveData {
    pub version: u8,
    pub saved_at: f64,
    pub currencies: Currencies,
    pub bearing_upgrades: Levels,
    pub body_upgrades: Levels,
    pub unlocked_tier_ids: Vec<String>,
    pub calibration_levels: Levels,
    pub unlocked_tunings: Vec<String>,
    pub active_tuning_id: String,
    pub unlocked_materials: Vec<String>,
    pub selected_material_id: String,
    pub unlocked_equipment: Vec<String>,
    pub equipment_levels: Levels,
    /// Slot id -> equipment id.
    pub equipped: IndexMap<String, String>,
    pub evolutions: Levels,
    pub evolution_history: Vec<Value>,
    pub research: Vec<String>,
    pub prestige_count: f64,
    pub prestige_tier: f64,
    pub prestige_upgrades: Levels,
    pub completed_challenges: Vec<String>,
    pub claimed_milestones: Vec<String>,
    pub bearing_condition: f64,
    pub mechanical_condition: f64,
    pub stats: GameStats,
    /// Host-side settings: carried through unchanged.
    pub audio: Value,
    pub graphics: Value,
    pub active_technique: String,
}
