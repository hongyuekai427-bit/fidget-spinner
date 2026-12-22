//! Versioned save-data contract shared by browser and native hosts.
//!
//! Persistence backends remain host-owned. This module defines the canonical
//! V1 payload shape and safe decoding boundary without assuming browser storage.

use crate::Currencies;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

fn default_version() -> u32 { 1 }
fn default_active_tuning() -> String { "tune_balanced".into() }
fn default_material() -> String { "plastic_abs".into() }
fn default_active_technique() -> String { "precision".into() }
fn default_bearing_condition() -> f64 { 82.0 }
fn default_mechanical_condition() -> f64 { 88.0 }
fn default_audio() -> AudioSettings {
    AudioSettings { muted: false, master_volume: 0.72, bearing_volume: 0.78,
        ambience_volume: 0.35, quality: "high".into() }
}
fn default_graphics() -> GraphicsSettings {
    GraphicsSettings { preset: "HIGH".into(), power_saving_mode: false, resolution_scale: 1.0,
        shadows_enabled: true, post_processing_enabled: true, bloom_enabled: true,
        motion_blur_enabled: false, install_cutscene_enabled: true, adaptive_quality: false,
        camera_preset: "studio".into() }
}
fn default_unlocked_materials() -> Vec<String> { vec!["plastic_abs".into()] }
fn default_unlocked_tunings() -> Vec<String> { vec!["tune_balanced".into()] }
fn default_unlocked_equipment() -> Vec<String> {
    ["eq_br_rusted", "eq_body_tri_cheap", "eq_aw_none", "eq_hub_plastic",
     "eq_ow_none", "eq_lube_grease", "eq_coat_raw", "eq_bal_none",
     "eq_stab_none", "eq_acc_none"].into_iter().map(str::to_owned).collect()
}
fn default_equipped() -> BTreeMap<String, String> {
    [
        ("bearing", "eq_br_rusted"), ("body", "eq_body_tri_cheap"),
        ("armWeights", "eq_aw_none"), ("centerHub", "eq_hub_plastic"),
        ("outerWeights", "eq_ow_none"), ("lubricant", "eq_lube_grease"),
        ("coating", "eq_coat_raw"), ("balanceSystem", "eq_bal_none"),
        ("stabilizer", "eq_stab_none"), ("accessory", "eq_acc_none"),
    ].into_iter().map(|(slot, id)| (slot.into(), id.into())).collect()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpinHistoryEntry {
    pub timestamp: f64,
    pub duration_sec: f64,
    pub peak_rpm: f64,
    pub avg_stability: f64,
    pub quality: String,
    pub earned_points: f64,
    pub technique: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStats {
    #[serde(default)] pub total_spins: f64,
    #[serde(default)] pub total_revolutions: f64,
    #[serde(default)] pub fractional_revolutions: f64,
    #[serde(default)] pub total_spin_time_sec: f64,
    #[serde(default)] pub longest_spin_sec: f64,
    #[serde(default)] pub peak_rpm_ever: f64,
    #[serde(default)] pub lifetime_spin_points: f64,
    #[serde(default)] pub lifetime_research_data: f64,
    #[serde(default)] pub lifetime_materials: f64,
    #[serde(default)] pub best_stability_at_high_rpm: f64,
    #[serde(default)] pub total_maintenance_count: f64,
    #[serde(default)] pub spin_history: Vec<SpinHistoryEntry>,
}
impl Default for GameStats {
    fn default() -> Self {
        Self { total_spins: 0.0, total_revolutions: 0.0, fractional_revolutions: 0.0,
            total_spin_time_sec: 0.0, longest_spin_sec: 0.0, peak_rpm_ever: 0.0,
            lifetime_spin_points: 0.0, lifetime_research_data: 0.0, lifetime_materials: 0.0,
            best_stability_at_high_rpm: 0.0, total_maintenance_count: 0.0, spin_history: vec![] }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSettings {
    #[serde(default)] pub muted: bool,
    #[serde(default = "default_master_volume")] pub master_volume: f64,
    #[serde(default = "default_bearing_volume")] pub bearing_volume: f64,
    #[serde(default = "default_ambience_volume")] pub ambience_volume: f64,
    #[serde(default = "default_audio_quality")] pub quality: String,
}
fn default_master_volume() -> f64 { 0.72 }
fn default_bearing_volume() -> f64 { 0.78 }
fn default_ambience_volume() -> f64 { 0.35 }
fn default_audio_quality() -> String { "high".into() }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphicsSettings {
    #[serde(default = "default_graphics_preset")] pub preset: String,
    #[serde(default)] pub power_saving_mode: bool,
    #[serde(default = "default_resolution_scale")] pub resolution_scale: f64,
    #[serde(default = "default_true")] pub shadows_enabled: bool,
    #[serde(default = "default_true")] pub post_processing_enabled: bool,
    #[serde(default = "default_true")] pub bloom_enabled: bool,
    #[serde(default)] pub motion_blur_enabled: bool,
    #[serde(default = "default_true")] pub install_cutscene_enabled: bool,
    #[serde(default)] pub adaptive_quality: bool,
    #[serde(default = "default_camera_preset")] pub camera_preset: String,
}
fn default_graphics_preset() -> String { "HIGH".into() }
fn default_resolution_scale() -> f64 { 1.0 }
fn default_true() -> bool { true }
fn default_camera_preset() -> String { "studio".into() }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionRecord {
    pub id: String,
    pub stage: u32,
    pub timestamp: f64,
}

/// Exact V1 payload field contract mirrored from TypeScript SaveDataV1.
/// Maps use BTreeMap for deterministic host-side traversal; order-sensitive
/// visual evolution history is retained explicitly in evolution_history.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDataV1 {
    #[serde(default = "default_version")] pub version: u32,
    #[serde(default)] pub saved_at: f64,
    #[serde(default)] pub currencies: Currencies,
    #[serde(default)] pub bearing_upgrades: BTreeMap<String, f64>,
    #[serde(default)] pub body_upgrades: BTreeMap<String, f64>,
    #[serde(default)] pub unlocked_tier_ids: Vec<String>,
    #[serde(default)] pub calibration_levels: BTreeMap<String, f64>,
    #[serde(default = "default_unlocked_tunings")] pub unlocked_tunings: Vec<String>,
    #[serde(default = "default_active_tuning")] pub active_tuning_id: String,
    #[serde(default = "default_unlocked_materials")] pub unlocked_materials: Vec<String>,
    #[serde(default = "default_material")] pub selected_material_id: String,
    #[serde(default = "default_unlocked_equipment")] pub unlocked_equipment: Vec<String>,
    #[serde(default)] pub equipment_levels: BTreeMap<String, f64>,
    #[serde(default = "default_equipped")] pub equipped: BTreeMap<String, String>,
    #[serde(default)] pub evolutions: BTreeMap<String, f64>,
    #[serde(default)] pub evolution_history: Vec<EvolutionRecord>,
    #[serde(default)] pub research: Vec<String>,
    #[serde(default)] pub prestige_count: f64,
    #[serde(default)] pub prestige_tier: f64,
    #[serde(default)] pub prestige_upgrades: BTreeMap<String, f64>,
    #[serde(default)] pub completed_challenges: Vec<String>,
    #[serde(default)] pub claimed_milestones: Vec<String>,
    #[serde(default = "default_bearing_condition")] pub bearing_condition: f64,
    #[serde(default = "default_mechanical_condition")] pub mechanical_condition: f64,
    #[serde(default)] pub stats: GameStats,
    #[serde(default = "default_audio")] pub audio: AudioSettings,
    #[serde(default = "default_graphics")] pub graphics: GraphicsSettings,
    #[serde(default = "default_active_technique")] pub active_technique: String,
}
impl Default for SaveDataV1 {
    fn default() -> Self {
        Self { version: 1, saved_at: 0.0, currencies: Currencies::default(),
            bearing_upgrades: BTreeMap::new(), body_upgrades: BTreeMap::new(),
            unlocked_tier_ids: vec![], calibration_levels: BTreeMap::new(),
            unlocked_tunings: default_unlocked_tunings(), active_tuning_id: default_active_tuning(),
            unlocked_materials: default_unlocked_materials(), selected_material_id: default_material(),
            unlocked_equipment: default_unlocked_equipment(), equipment_levels: BTreeMap::new(),
            equipped: default_equipped(), evolutions: BTreeMap::new(), evolution_history: vec![],
            research: vec![], prestige_count: 0.0, prestige_tier: 0.0, prestige_upgrades: BTreeMap::new(),
            completed_challenges: vec![], claimed_milestones: vec![], bearing_condition: 82.0,
            mechanical_condition: 88.0, stats: GameStats::default(), audio: default_audio(),
            graphics: default_graphics(), active_technique: default_active_technique() }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedEnvelope {
    pub magic: String,
    pub version: u32,
    pub checksum: String,
    pub payload: SaveDataV1,
}

#[derive(Debug, Clone, PartialEq)]
pub enum SaveDecodeError {
    InvalidJson(String),
    UnsupportedVersion(u64),
    MissingCurrencies,
    InvalidPayload(String),
}
impl std::fmt::Display for SaveDecodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidJson(e) => write!(f, "Could not parse save JSON: {e}"),
            Self::UnsupportedVersion(v) => write!(f, "Unsupported save version: {v}"),
            Self::MissingCurrencies => write!(f, "Save payload is missing currencies."),
            Self::InvalidPayload(e) => write!(f, "Invalid save payload: {e}"),
        }
    }
}
impl std::error::Error for SaveDecodeError {}

/// Decode a V1 payload or the payload section of a verified envelope.
/// Checksum verification belongs to the host's byte-compatible persistence
/// adapter; this function deliberately does not claim an envelope is verified.
pub fn decode_save_payload(json: &str) -> Result<SaveDataV1, SaveDecodeError> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|e| SaveDecodeError::InvalidJson(e.to_string()))?;
    let payload = if value.get("magic").and_then(|v| v.as_str()) == Some("INFINITE_SPIN_SAVE") {
        value.get("payload").ok_or(SaveDecodeError::MissingCurrencies)?
    } else { &value };

    let version = payload.get("version").and_then(|v| v.as_u64());
    if version != Some(1) {
        return Err(SaveDecodeError::UnsupportedVersion(version.unwrap_or(0)));
    }
    if !payload.get("currencies").map(|v| v.is_object()).unwrap_or(false) {
        return Err(SaveDecodeError::MissingCurrencies);
    }
    let mut normalized_payload = payload.clone();
    let stats_value = normalized_payload.get("stats").filter(|v| v.is_object()).cloned().unwrap_or_else(|| serde_json::json!({}));
    let total_revolutions = stats_value.get("totalRevolutions").and_then(|v| v.as_f64()).unwrap_or(0.0);
    if let Some(currencies) = normalized_payload.get_mut("currencies").and_then(|v| v.as_object_mut()) {
        for key in ["spinPoints", "researchData", "materials", "revolutions", "prestigeTokens"] {
            let fallback = if key == "revolutions" { total_revolutions.floor().max(0.0) } else { 0.0 };
            let safe = currencies.get(key).and_then(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v >= 0.0).unwrap_or(fallback);
            currencies.insert(key.to_owned(), serde_json::json!(safe));
        }
    }
    let mut save: SaveDataV1 = serde_json::from_value(normalized_payload)
        .map_err(|e| SaveDecodeError::InvalidPayload(e.to_string()))?;
    save.version = 1;
    // Match the TypeScript validator's recovery defaults for empty unlock lists.
    if save.unlocked_materials.is_empty() { save.unlocked_materials = default_unlocked_materials(); }
    if save.unlocked_equipment.is_empty() { save.unlocked_equipment = default_unlocked_equipment(); }
    if save.unlocked_tunings.is_empty() { save.unlocked_tunings = default_unlocked_tunings(); }
    if save.active_tuning_id.is_empty() { save.active_tuning_id = default_active_tuning(); }
    if !save.unlocked_tunings.iter().any(|id| id == "tune_balanced") {
        save.unlocked_tunings.insert(0, "tune_balanced".into());
    }
    let mut seen_tunings = BTreeSet::new();
    save.unlocked_tunings.retain(|id| seen_tunings.insert(id.clone()));
    let defaults = default_equipped();
    for (slot, id) in defaults { save.equipped.entry(slot).or_insert(id); }
    for (id, level) in &save.bearing_upgrades {
        if *level > 0.0 && !save.unlocked_tier_ids.contains(id) { save.unlocked_tier_ids.push(id.clone()); }
    }
    for (id, level) in &save.body_upgrades {
        if *level > 0.0 && !save.unlocked_tier_ids.contains(id) { save.unlocked_tier_ids.push(id.clone()); }
    }
    let nonnegative = |value: f64| if value.is_finite() && value >= 0.0 { value } else { 0.0 };
    save.currencies.spin_points = nonnegative(save.currencies.spin_points);
    save.currencies.research_data = nonnegative(save.currencies.research_data);
    save.currencies.materials = nonnegative(save.currencies.materials);
    save.currencies.revolutions = nonnegative(save.currencies.revolutions);
    save.currencies.prestige_tokens = nonnegative(save.currencies.prestige_tokens);
    // TypeScript safeNum uses the field default for negative/non-finite
    // values before applying the physical bounds; do not clamp negatives up.
    if !save.bearing_condition.is_finite() || save.bearing_condition < 0.0 {
        save.bearing_condition = default_bearing_condition();
    }
    if !save.mechanical_condition.is_finite() || save.mechanical_condition < 0.0 {
        save.mechanical_condition = default_mechanical_condition();
    }
    save.bearing_condition = save.bearing_condition.clamp(12.0, 100.0);
    save.mechanical_condition = save.mechanical_condition.clamp(20.0, 100.0);
    save.prestige_count = nonnegative(save.prestige_count);
    save.prestige_tier = nonnegative(save.prestige_tier);
    save.stats.total_spins = nonnegative(save.stats.total_spins);
    save.stats.total_revolutions = nonnegative(save.stats.total_revolutions);
    save.stats.total_spin_time_sec = nonnegative(save.stats.total_spin_time_sec);
    save.stats.longest_spin_sec = nonnegative(save.stats.longest_spin_sec);
    save.stats.peak_rpm_ever = nonnegative(save.stats.peak_rpm_ever);
    save.stats.lifetime_spin_points = nonnegative(save.stats.lifetime_spin_points);
    save.stats.lifetime_research_data = nonnegative(save.stats.lifetime_research_data);
    save.stats.lifetime_materials = nonnegative(save.stats.lifetime_materials);
    save.stats.best_stability_at_high_rpm = nonnegative(save.stats.best_stability_at_high_rpm);
    save.stats.total_maintenance_count = nonnegative(save.stats.total_maintenance_count);
    save.stats.fractional_revolutions = save.stats.fractional_revolutions.clamp(-0.999999, 0.999999);
    save.stats.spin_history.truncate(40);
    save.evolution_history.truncate(120);
    Ok(save)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_save_matches_v1_game_defaults() {
        let save = SaveDataV1::default();
        assert_eq!(save.version, 1);
        assert_eq!(save.selected_material_id, "plastic_abs");
        assert_eq!(save.active_technique, "precision");
        assert_eq!(save.bearing_condition, 82.0);
        assert_eq!(save.mechanical_condition, 88.0);
        assert_eq!(save.audio.master_volume, 0.72);
        assert_eq!(save.graphics.preset, "HIGH");
        assert_eq!(save.equipped["bearing"], "eq_br_rusted");
    }

    #[test]
    fn decodes_existing_typescript_payload_and_applies_safe_bounds() {
        let json = r#"{
          "version":1,"savedAt":1234,
          "currencies":{"spinPoints":10,"researchData":2,"materials":3,"revolutions":4,"prestigeTokens":1},
          "bearingCondition":120,"mechanicalCondition":-5,
          "stats":{"fractionalRevolutions":4.5,"spinHistory":[]},
          "audio":{"muted":true},"graphics":{"preset":"LOW"}
        }"#;
        let save = decode_save_payload(json).unwrap();
        assert_eq!(save.currencies.spin_points, 10.0);
        assert_eq!(save.bearing_condition, 100.0);
        assert_eq!(save.mechanical_condition, 20.0);
        assert_eq!(save.stats.fractional_revolutions, 0.999999);
        assert!(save.audio.muted);
        assert_eq!(save.audio.master_volume, 0.72);
        assert_eq!(save.graphics.preset, "LOW");
        assert_eq!(save.graphics.resolution_scale, 1.0);
    }

    #[test]
    fn accepts_envelope_payload_but_does_not_claim_checksum_validation() {
        let json = r#"{"magic":"INFINITE_SPIN_SAVE","version":1,"checksum":"unverified","payload":{
          "version":1,"currencies":{"spinPoints":0,"researchData":0,"materials":0,"revolutions":0,"prestigeTokens":0}
        }}"#;
        assert!(decode_save_payload(json).is_ok());
    }

    #[test]
    fn rejects_missing_currencies_and_unknown_versions() {
        assert_eq!(decode_save_payload(r#"{"version":1}"#).unwrap_err(), SaveDecodeError::MissingCurrencies);
        assert_eq!(decode_save_payload(r#"{"version":2,"currencies":{}}"#).unwrap_err(), SaveDecodeError::UnsupportedVersion(2));
    }

    #[test]
    fn json_round_trip_preserves_save_contract() {
        let save = SaveDataV1::default();
        let json = serde_json::to_string(&save).unwrap();
        let decoded = decode_save_payload(&json).unwrap();
        assert_eq!(decoded, save);
    }
}
