//! Effective-stat aggregation mirrored from src/game/physics.ts.
//!
//! Catalog definitions are supplied by the host so the same Rust algorithm can
//! consume the existing game's data without duplicating or silently drifting
//! from its large TypeScript content catalogs.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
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

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialStats {
    pub id: String,
    pub name: String,
    pub tier: u32,
    pub density: f64,
    pub stiffness: f64,
    pub roughness: f64,
    pub metalness: f64,
    pub color_hex: u32,
    pub accent_hex: u32,
    #[serde(default)]
    pub emissive_hex: Option<u32>,
    #[serde(default)]
    pub emissive_intensity: Option<f64>,
    #[serde(default)]
    pub clearcoat: Option<f64>,
    #[serde(default)]
    pub anisotropy: Option<f64>,
    pub acoustic_pitch: f64,
    pub acoustic_damping: f64,
    pub unlock_cost: f64,
    pub cost_currency: String,
    pub description: String,
    pub tradeoff: String,
    #[serde(default)]
    pub stats: StatEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentVisualStyle {
    pub arms: Option<u8>,
    pub bearing_class: Option<String>,
    pub weight_shape: Option<String>,
    pub color_hex: Option<u32>,
    pub accent_hex: Option<u32>,
    pub glow_hex: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentCatalogItem {
    pub id: String,
    pub slot: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub quality: f64,
    #[serde(default)]
    pub unlock_cost: f64,
    #[serde(default)]
    pub base_effect: StatEffect,
    #[serde(default)]
    pub effect_per_level: StatEffect,
    #[serde(default)]
    pub visual_style: EquipmentVisualStyle,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionCatalogItem {
    pub id: String,
    #[serde(default)]
    pub effect_per_stage: StatEffect,
    #[serde(default)]
    pub visual_trait: String,
    #[serde(default)]
    pub visual_color: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectPerLevel {
    pub effect_per_level: StatEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchCatalogItem {
    pub id: String,
    #[serde(default)]
    pub effect: StatEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeTierCatalogItem {
    pub tier: u32,
    #[serde(default)]
    pub permanent_bonus: StatEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeUpgradeCatalogItem {
    pub id: String,
    #[serde(default)]
    pub effect_per_level: StatEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibrationCatalogItem {
    pub id: String,
    #[serde(default)]
    pub effect_per_level: StatEffect,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TuningCatalogItem {
    pub id: String,
    #[serde(default)]
    pub effect: StatEffect,
}

/// One entry from SaveDataV1.evolutionHistory. The TypeScript save stores
/// newest records first; reversing this list reconstructs first-acquisition
/// order, which is also the insertion order of SaveDataV1.evolutions.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionHistoryRecord {
    pub id: String,
    pub stage: u32,
    pub timestamp: f64,
}

/// A data-only snapshot of the portions of SaveDataV1 used by the function.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveStatsSave {
    pub selected_material_id: String,
    #[serde(default)]
    pub bearing_upgrades: BTreeMap<String, f64>,
    #[serde(default)]
    pub body_upgrades: BTreeMap<String, f64>,
    #[serde(default)]
    pub equipped: BTreeMap<String, Option<String>>,
    #[serde(default)]
    pub equipment_levels: BTreeMap<String, f64>,
    #[serde(default)]
    pub evolutions: BTreeMap<String, f64>,
    #[serde(default)]
    pub evolution_history: Vec<EvolutionHistoryRecord>,
    #[serde(default)]
    pub research: Vec<String>,
    #[serde(default)]
    pub prestige_tier: u32,
    #[serde(default)]
    pub prestige_upgrades: BTreeMap<String, f64>,
    #[serde(default)]
    pub calibration_levels: BTreeMap<String, f64>,
    #[serde(default)]
    pub active_tuning_id: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveStatsCatalog {
    pub materials: Vec<MaterialStats>,
    /// Ordered IDs preserve the canonical TypeScript catalog insertion order.
    #[serde(default)]
    pub bearing_upgrade_ids: Vec<String>,
    #[serde(default)]
    pub body_upgrade_ids: Vec<String>,
    /// Bearing and body upgrade IDs share one catalog; prefix and family
    /// metadata are retained in the key and the effect-per-level payload.
    pub bearing_upgrades: BTreeMap<String, StatEffect>,
    pub body_upgrades: BTreeMap<String, StatEffect>,
    pub equipment: Vec<EquipmentCatalogItem>,
    pub evolutions: Vec<EvolutionCatalogItem>,
    pub research: Vec<ResearchCatalogItem>,
    pub prestige_tiers: Vec<PrestigeTierCatalogItem>,
    pub prestige_upgrades: Vec<PrestigeUpgradeCatalogItem>,
    pub calibrations: Vec<CalibrationCatalogItem>,
    pub tunings: Vec<TuningCatalogItem>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubComponentTiers {
    pub ball_tier: u32,
    pub ball_finish_tier: u32,
    pub race_tier: u32,
    pub cage_tier: u32,
    pub lube_tier: u32,
    pub seal_tier: u32,
    pub collar_tier: u32,
    pub cap_tier: u32,
    pub body_finish_tier: u32,
    pub outer_weight_tier: u32,
    pub alloy_tier: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveStats {
    pub mass_grams: f64,
    pub inertia: f64,
    pub coulomb_friction: f64,
    pub viscous_friction: f64,
    pub aero_drag: f64,
    pub bearing_efficiency: f64,
    pub imbalance: f64,
    pub stability_base: f64,
    pub vibration_factor: f64,
    pub thermal_dissipation: f64,
    pub heat_generation: f64,
    pub durability: f64,
    pub spin_torque: f64,
    pub max_rpm: i64,
    pub spin_point_mult: f64,
    pub research_mult: f64,
    pub material_mult: f64,
    pub auto_repair_per_sec: f64,
    pub acoustic_clarity: f64,
    pub clearance_stability: f64,
    pub bearing_class: String,
    pub arms: u8,
    pub weight_shape: String,
    pub body_material: MaterialStats,
    pub accent_hex: u32,
    pub bearing_color_hex: u32,
    pub visual_traits: BTreeSet<String>,
    pub visual_glow_hex: u32,
    pub equipped_bearing_id: String,
    pub equipped_body_id: String,
    pub equipped_arm_weight_id: String,
    pub equipped_hub_id: String,
    pub equipped_outer_weight_id: String,
    pub equipped_lubricant_id: String,
    pub equipped_coating_id: String,
    pub equipped_balance_id: String,
    pub equipped_stabilizer_id: String,
    pub equipped_accessory_id: String,
    pub sub_components: SubComponentTiers,
}

#[derive(Debug, Clone)]
struct Accumulator {
    friction_mul: f64, viscous_drag_mul: f64, aero_drag_mul: f64,
    inertia_add: f64, inertia_mul: f64, mass_add: f64, stability_add: f64,
    imbalance_mul: f64, vibration_mul: f64, thermal_dissipation_mul: f64,
    heat_gen_mul: f64, durability_mul: f64, spin_torque_mul: f64,
    spin_point_mul: f64, research_mul: f64, material_mul: f64,
    auto_repair_per_sec: f64, max_rpm_bonus: f64, acoustic_clarity: f64,
    efficiency_bonus: f64, clearance_stability: f64, bearing_grade_bonus: f64,
}

impl Default for Accumulator {
    fn default() -> Self {
        Self {
            friction_mul: 1.0, viscous_drag_mul: 1.0, aero_drag_mul: 1.0,
            inertia_add: 0.0, inertia_mul: 1.0, mass_add: 0.0, stability_add: 0.0,
            imbalance_mul: 1.0, vibration_mul: 1.0, thermal_dissipation_mul: 1.0,
            heat_gen_mul: 1.0, durability_mul: 1.0, spin_torque_mul: 1.0,
            spin_point_mul: 1.0, research_mul: 1.0, material_mul: 1.0,
            auto_repair_per_sec: 0.0, max_rpm_bonus: 0.0, acoustic_clarity: 0.0,
            efficiency_bonus: 0.0, clearance_stability: 0.0, bearing_grade_bonus: 0.0,
        }
    }
}

impl Accumulator {
    fn apply(&mut self, e: &StatEffect, scale: f64) {
        macro_rules! mul { ($field:ident) => { if let Some(v) = e.$field { self.$field *= v.powf(scale); } }; }
        macro_rules! add { ($field:ident) => { if let Some(v) = e.$field { self.$field += v * scale; } }; }
        mul!(friction_mul); mul!(viscous_drag_mul); mul!(aero_drag_mul);
        add!(inertia_add); mul!(inertia_mul); add!(mass_add); add!(stability_add);
        mul!(imbalance_mul); mul!(vibration_mul); mul!(thermal_dissipation_mul);
        mul!(heat_gen_mul); mul!(durability_mul); mul!(spin_torque_mul);
        mul!(spin_point_mul); mul!(research_mul); mul!(material_mul);
        add!(auto_repair_per_sec); add!(max_rpm_bonus); add!(acoustic_clarity);
        add!(efficiency_bonus); add!(clearance_stability); add!(bearing_grade_bonus);
    }
}

fn clamp(v: f64, min: f64, max: f64) -> f64 { v.max(min).min(max) }

fn max_family_tier(upgrades: &BTreeMap<String, f64>, prefix: &str, families: &[&str]) -> u32 {
    let mut max_tier = 0;
    for (id, level) in upgrades {
        if *level <= 0.0 { continue; }
        for family in families {
            let stem = format!("{prefix}_{family}_");
            if let Some(suffix) = id.strip_prefix(&stem) {
                if let Ok(tier) = suffix.parse::<u32>() { max_tier = max_tier.max(tier); }
            }
        }
    }
    max_tier
}

fn equipped_id(save: &EffectiveStatsSave, slot: &str, fallback: &str) -> String {
    save.equipped.get(slot).and_then(|v| v.as_deref()).unwrap_or(fallback).to_owned()
}

/// Parse the canonical catalog JSON exported from the TypeScript data files.
pub fn parse_effective_stats_catalog(
    json: &str,
) -> Result<EffectiveStatsCatalog, serde_json::Error> {
    serde_json::from_str(json)
}

/// Reproduces the TypeScript computeEffectiveStats aggregation and physical
/// derivation. The catalog is intentionally passed in rather than re-created:
/// callers must provide the game's canonical data definitions.
pub fn compute_effective_stats(
    save: &EffectiveStatsSave,
    catalog: &EffectiveStatsCatalog,
) -> Option<EffectiveStats> {
    // Match getMaterialById(): an unknown ID falls back to MATERIALS[0].
    let material = catalog.materials.iter()
        .find(|m| m.id == save.selected_material_id)
        .or_else(|| catalog.materials.first())?
        .clone();
    let mut acc = Accumulator::default();
    acc.apply(&material.stats, 1.0);

    for (id, level) in &save.bearing_upgrades {
        if *level > 0.0 { if let Some(effect) = catalog.bearing_upgrades.get(id) { acc.apply(effect, *level); } }
    }
    for (id, level) in &save.body_upgrades {
        if *level > 0.0 { if let Some(effect) = catalog.body_upgrades.get(id) { acc.apply(effect, *level); } }
    }

    let mut bearing_class = "crude".to_owned();
    let mut arms = 3_u8;
    let mut weight_shape = "none".to_owned();
    let mut accent_hex = material.accent_hex;
    let mut bearing_color_hex = 0x6b5848;
    let mut visual_glow_hex = material.emissive_hex.unwrap_or(0);
    // Match the canonical slot traversal used by the TypeScript save object.
    // Do not iterate the BTreeMap directly: lexical key order would change
    // which equipped item's visual overrides win.
    'const_slots: {
        let slots = ["bearing", "body", "armWeights", "centerHub", "outerWeights",
            "lubricant", "coating", "balanceSystem", "stabilizer", "accessory"];
        for slot in slots {
            let Some(selected) = save.equipped.get(slot).and_then(|v| v.as_deref()) else { continue; };
            if let Some(item) = catalog.equipment.iter().find(|item| item.id == selected) {
            acc.apply(&item.base_effect, 1.0);
            let level = save.equipment_levels.get(selected).copied().unwrap_or(0.0);
            if level > 0.0 { acc.apply(&item.effect_per_level, level); }
            if let Some(v) = &item.visual_style.bearing_class { bearing_class = v.clone(); }
            if let Some(v) = item.visual_style.arms { arms = v; }
            if let Some(v) = &item.visual_style.weight_shape { weight_shape = v.clone(); }
            if let Some(v) = item.visual_style.accent_hex { if v != 0 { accent_hex = v; } }
            if item.slot == "bearing" { if let Some(v) = item.visual_style.color_hex { if v != 0 { bearing_color_hex = v; } } }
            if let Some(v) = item.visual_style.glow_hex { if v != 0 { visual_glow_hex = v; } }
            }
        }
    }

    let mut visual_traits = BTreeSet::new();
    // JavaScript Object.entries(save.evolutions) follows property insertion
    // order. Rust's BTreeMap sorts keys, so reconstruct insertion order from
    // evolutionHistory (which is newest-first), then append legacy/untracked
    // IDs in deterministic key order.
    let mut evolution_order = Vec::new();
    let mut seen_evolutions = BTreeSet::new();
    for record in save.evolution_history.iter().rev() {
        if save.evolutions.get(&record.id).copied().unwrap_or(0.0) > 0.0
            && seen_evolutions.insert(record.id.clone())
        {
            evolution_order.push(record.id.clone());
        }
    }
    for id in save.evolutions.keys() {
        if seen_evolutions.insert(id.clone()) {
            evolution_order.push(id.clone());
        }
    }
    for id in evolution_order {
        let stage = save.evolutions.get(&id).copied().unwrap_or(0.0);
        if stage <= 0.0 { continue; }
        if let Some(evo) = catalog.evolutions.iter().find(|e| e.id == id) {
            acc.apply(&evo.effect_per_stage, stage);
            if evo.visual_trait != "none" && !evo.visual_trait.is_empty() {
                visual_traits.insert(evo.visual_trait.clone());
                if let Some(color) = evo.visual_color { visual_glow_hex = color; }
            }
        }
    }
    for id in &save.research {
        if let Some(node) = catalog.research.iter().find(|node| node.id == *id) { acc.apply(&node.effect, 1.0); }
    }
    for tier in &catalog.prestige_tiers {
        if save.prestige_tier >= tier.tier { acc.apply(&tier.permanent_bonus, 1.0); }
    }
    for (id, level) in &save.prestige_upgrades {
        if *level > 0.0 {
            if let Some(item) = catalog.prestige_upgrades.iter().find(|item| item.id == *id) {
                acc.apply(&item.effect_per_level, *level);
            }
        }
    }
    for (id, level) in &save.calibration_levels {
        if *level > 0.0 {
            if let Some(item) = catalog.calibrations.iter().find(|item| item.id == *id) {
                acc.apply(&item.effect_per_level, *level);
            }
        }
    }
    if let Some(tuning) = catalog.tunings.iter().find(|t| t.id == save.active_tuning_id) {
        acc.apply(&tuning.effect, 1.0);
    }

    let mass_grams = (22.0 + acc.mass_add).max(18.0);
    let inertia = ((1.1 + acc.inertia_add) * acc.inertia_mul).max(0.8);
    let coulomb_friction = (18.5 * acc.friction_mul.max(0.00025)).max(0.004);
    let viscous_friction = (0.24 * acc.viscous_drag_mul.max(0.0004)).max(0.0002);
    let aero_drag = (0.00048 * acc.aero_drag_mul.max(0.015)).max(0.00001);
    let raw_efficiency = 1.0 - (coulomb_friction / 21.0).min(0.95) + acc.efficiency_bonus;
    let bearing_efficiency = clamp(raw_efficiency, 0.08, 0.9999);
    let imbalance = clamp(0.72 * acc.imbalance_mul, 0.005, 1.0);
    let stability_base = clamp(32.0 + acc.stability_add, 10.0, 99.8);
    let vibration_factor = clamp(1.25 * acc.vibration_mul, 0.04, 2.0);
    let max_rpm = (760.0 + acc.max_rpm_bonus + ((bearing_efficiency - 0.1) * 3200.0).max(0.0)).round() as i64;

    Some(EffectiveStats {
        mass_grams, inertia, coulomb_friction, viscous_friction, aero_drag,
        bearing_efficiency, imbalance, stability_base, vibration_factor,
        thermal_dissipation: acc.thermal_dissipation_mul.max(0.4),
        heat_generation: acc.heat_gen_mul.max(0.05),
        durability: acc.durability_mul.max(0.4),
        spin_torque: acc.spin_torque_mul.max(0.5),
        max_rpm,
        spin_point_mult: acc.spin_point_mul.max(1.0),
        research_mult: acc.research_mul.max(1.0),
        material_mult: acc.material_mul.max(1.0),
        auto_repair_per_sec: acc.auto_repair_per_sec,
        acoustic_clarity: clamp(acc.acoustic_clarity, 0.05, 4.0),
        clearance_stability: clamp(acc.clearance_stability, 0.0, 0.92),
        bearing_class, arms, weight_shape, body_material: material,
        accent_hex, bearing_color_hex, visual_traits, visual_glow_hex,
        equipped_bearing_id: equipped_id(save, "bearing", "eq_br_rusted"),
        equipped_body_id: equipped_id(save, "body", "eq_body_tri_cheap"),
        equipped_arm_weight_id: equipped_id(save, "armWeights", "eq_aw_none"),
        equipped_hub_id: equipped_id(save, "centerHub", "eq_hub_plastic"),
        equipped_outer_weight_id: equipped_id(save, "outerWeights", "eq_ow_none"),
        equipped_lubricant_id: equipped_id(save, "lubricant", "eq_lube_grease"),
        equipped_coating_id: equipped_id(save, "coating", "eq_coat_raw"),
        equipped_balance_id: equipped_id(save, "balanceSystem", "eq_bal_none"),
        equipped_stabilizer_id: equipped_id(save, "stabilizer", "eq_stab_none"),
        equipped_accessory_id: equipped_id(save, "accessory", "eq_acc_none"),
        sub_components: SubComponentTiers {
            ball_tier: max_family_tier(&save.bearing_upgrades, "br", &["ball_mat"]),
            ball_finish_tier: max_family_tier(&save.bearing_upgrades, "br", &["ball_mfg", "surface", "roundness"]),
            race_tier: max_family_tier(&save.bearing_upgrades, "br", &["raceway", "tolerances", "geometry"]),
            cage_tier: max_family_tier(&save.bearing_upgrades, "br", &["cage"]),
            lube_tier: max_family_tier(&save.bearing_upgrades, "br", &["lubrication"]),
            seal_tier: max_family_tier(&save.bearing_upgrades, "br", &["seals"]),
            collar_tier: max_family_tier(&save.body_upgrades, "bd", &["housing"]),
            cap_tier: max_family_tier(&save.body_upgrades, "bd", &["center_hub"]),
            body_finish_tier: max_family_tier(&save.body_upgrades, "bd", &["finishing"]),
            outer_weight_tier: max_family_tier(&save.body_upgrades, "bd", &["outer_wt"]),
            alloy_tier: max_family_tier(&save.body_upgrades, "bd", &["alloy_treat"]),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog() -> EffectiveStatsCatalog {
        EffectiveStatsCatalog {
            materials: vec![MaterialStats { id: "plastic_abs".into(), name: "ABS".into(), tier: 1,
                density: 1.04, stiffness: 0.25, roughness: 0.56, metalness: 0.06,
                color_hex: 0x3b414b, accent_hex: 0x123456, emissive_hex: None,
                emissive_intensity: None, clearcoat: None, anisotropy: None,
                acoustic_pitch: 0.62, acoustic_damping: 0.78, unlock_cost: 0.0,
                cost_currency: "spinPoints".into(), description: "test".into(), tradeoff: "test".into(),
                stats: StatEffect { friction_mul: Some(0.9), ..Default::default() } }],
            bearing_upgrades: BTreeMap::from([("br_ball_mat_3".into(), StatEffect {
                friction_mul: Some(0.8), mass_add: Some(2.0), ..Default::default()
            })]),
            equipment: vec![EquipmentCatalogItem {
                id: "bearing_test".into(), slot: "bearing".into(), name: "Bearing Test".into(),
                quality: 50.0, unlock_cost: 100.0,
                base_effect: StatEffect { friction_mul: Some(0.5), ..Default::default() },
                effect_per_level: StatEffect { stability_add: Some(2.0), ..Default::default() },
                visual_style: EquipmentVisualStyle { bearing_class: Some("steel".into()), color_hex: Some(0xabcdef), ..Default::default() },
            }],
            evolutions: vec![EvolutionCatalogItem { id: "evo_test".into(),
                effect_per_stage: StatEffect { inertia_add: Some(0.5), ..Default::default() },
                visual_trait: "halo".into(), visual_color: Some(0xfedcba) }],
            research: vec![ResearchCatalogItem { id: "res_test".into(),
                effect: StatEffect { spin_point_mul: Some(1.5), ..Default::default() } }],
            ..Default::default()
        }
    }

    #[test]
    fn parses_exported_catalog_json_shape() {
        let json = r#"{
            "materials": [],
            "bearingUpgrades": {},
            "bodyUpgrades": {},
            "equipment": [],
            "evolutions": [],
            "research": [],
            "prestigeTiers": [],
            "prestigeUpgrades": [],
            "calibrations": [],
            "tunings": []
        }"#;
        let parsed = parse_effective_stats_catalog(json).expect("parse catalog");
        assert!(parsed.materials.is_empty());
        assert!(parsed.bearing_upgrades.is_empty());
        assert!(parsed.equipment.is_empty());
    }

    #[test]
    fn aggregates_all_supported_sources_and_derives_stats() {
        let save = EffectiveStatsSave {
            selected_material_id: "plastic_abs".into(),
            bearing_upgrades: BTreeMap::from([("br_ball_mat_3".into(), 2.0)]),
            equipped: BTreeMap::from([("bearing".into(), Some("bearing_test".into()))]),
            equipment_levels: BTreeMap::from([("bearing_test".into(), 2.0)]),
            evolutions: BTreeMap::from([("evo_test".into(), 2.0)]),
            research: vec!["res_test".into()],
            ..Default::default()
        };
        let stats = compute_effective_stats(&save, &catalog()).unwrap();
        assert!((stats.coulomb_friction - 18.5 * 0.9 * 0.8_f64.powf(2.0) * 0.5).abs() < 1e-10);
        assert_eq!(stats.mass_grams, 26.0);
        assert_eq!(stats.inertia, 2.1);
        assert_eq!(stats.stability_base, 36.0);
        assert_eq!(stats.spin_point_mult, 1.5);
        assert_eq!(stats.bearing_class, "steel");
        assert_eq!(stats.bearing_color_hex, 0xabcdef);
        assert!(stats.visual_traits.contains("halo"));
        assert_eq!(stats.visual_glow_hex, 0xfedcba);
        assert_eq!(stats.sub_components.ball_tier, 3);
        assert_eq!(stats.equipped_body_id, "eq_body_tri_cheap");
    }

    #[test]
    fn unknown_material_falls_back_to_first_catalog_material() {
        let save = EffectiveStatsSave { selected_material_id: "missing".into(), ..Default::default() };
        let stats = compute_effective_stats(&save, &catalog()).expect("first material fallback");
        assert_eq!(stats.body_material.id, "plastic_abs");
        assert_eq!(stats.mass_grams, 22.0);
    }

    #[test]
    fn evolution_visual_overrides_follow_saved_acquisition_order() {
        let mut c = catalog();
        c.evolutions = vec![
            EvolutionCatalogItem { id: "alpha".into(), effect_per_stage: StatEffect::default(),
                visual_trait: "alpha_trait".into(), visual_color: Some(0x111111) },
            EvolutionCatalogItem { id: "beta".into(), effect_per_stage: StatEffect::default(),
                visual_trait: "beta_trait".into(), visual_color: Some(0x222222) },
        ];
        let save = EffectiveStatsSave {
            selected_material_id: "plastic_abs".into(),
            evolutions: BTreeMap::from([("alpha".into(), 1.0), ("beta".into(), 1.0)]),
            // The history is newest-first; alpha was acquired before beta.
            evolution_history: vec![
                EvolutionHistoryRecord { id: "beta".into(), stage: 1, timestamp: 2.0 },
                EvolutionHistoryRecord { id: "alpha".into(), stage: 1, timestamp: 1.0 },
            ],
            ..Default::default()
        };
        let stats = compute_effective_stats(&save, &c).unwrap();
        assert_eq!(stats.visual_glow_hex, 0x222222);
        assert!(stats.visual_traits.contains("alpha_trait"));
        assert!(stats.visual_traits.contains("beta_trait"));
    }

    #[test]
    fn multiplicative_effects_use_exponential_level_scaling() {
        let mut acc = Accumulator::default();
        acc.apply(&StatEffect { friction_mul: Some(0.8), ..Default::default() }, 3.0);
        assert!((acc.friction_mul - 0.512).abs() < 1e-12);
    }
}
