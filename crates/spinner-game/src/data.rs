//! Game tables, generated from the TypeScript sources by `tools/export-rust-data.ts`.

use crate::{CurrencyKey, StatEffect};
use serde::Deserialize;
use std::sync::LazyLock;

macro_rules! table {
    ($name:ident { $($field:ident : $ty:ty),* $(,)? }) => {
        #[derive(Debug, Clone, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub struct $name { $(pub $field: $ty),* }
    };
}

table!(Family {
    id: String,
    index: u32,
    name: String,
    subtitle: String,
    accent: String
});
table!(UpgradeNode {
    id: String, family_id: String, tier: u32, generation: String, name: String,
    description: String, tradeoff: Option<String>, base_cost: f64, cost_currency: CurrencyKey,
    cost_growth: f64, max_level: f64, prerequisites: Vec<String>, min_prestige: Option<f64>,
    effect_per_level: StatEffect,
});
table!(Calibration {
    id: String,
    name: String,
    subsystem: String,
    description: String,
    base_cost_rev: f64,
    cost_growth: f64,
    max_level: f64,
    effect_per_level: StatEffect,
});
table!(Tuning {
    id: String, name: String, focus: String, description: String, tradeoff: Option<String>,
    unlock_cost_rev: f64, requires_research_id: Option<String>, effect: StatEffect,
});
table!(Slot {
    id: String,
    label: String,
    short: String
});
table!(VisualStyle {
    arms: Option<u8>, bearing_class: Option<String>, weight_shape: Option<String>,
    color_hex: Option<u32>, accent_hex: Option<u32>, glow_hex: Option<u32>,
});
table!(Equipment {
    id: String, slot: String, name: String, rarity: String, quality: f64, specialization: String,
    description: String, tradeoff: Option<String>, unlock_cost: f64, cost_currency: CurrencyKey,
    min_prestige: Option<f64>, max_upgrade_level: f64, upgrade_base_cost: f64,
    visual_style: VisualStyle, base_effect: StatEffect, effect_per_level: StatEffect,
});
table!(Evolution {
    id: String, category: String, name: String, branch: String, stages: f64, description: String,
    tradeoff: String, prerequisites: Vec<String>, min_prestige: Option<f64>,
    min_bearing_nodes: Option<f64>, min_body_nodes: Option<f64>, cost_spin_points: f64,
    cost_research: f64, cost_materials: f64, cost_revolutions: Option<f64>,
    cost_prestige: Option<f64>, visual_trait: String, visual_color: u32,
    effect_per_stage: StatEffect,
});
table!(Material {
    id: String, name: String, tier: u32, density: f64, stiffness: f64, roughness: f64,
    metalness: f64, color_hex: u32, accent_hex: u32, emissive_hex: Option<u32>,
    emissive_intensity: Option<f64>, clearcoat: Option<f64>, anisotropy: Option<f64>,
    acoustic_pitch: f64, acoustic_damping: f64, unlock_cost: f64, cost_currency: CurrencyKey,
    description: String, tradeoff: String, stats: StatEffect,
});
table!(Technique {
    id: String,
    name: String,
    key_hint: String,
    torque_mult: f64,
    stability_bonus: f64,
    heat_mult: f64,
    wear_mult: f64,
    reverse: bool,
    description: String,
});
table!(Research {
    id: String, branch: String, name: String, description: String, cost: f64,
    prerequisites: Vec<String>, min_prestige: Option<f64>, effect: StatEffect,
});
table!(PrestigeTier {
    tier: f64,
    name: String,
    min_lifetime_spin_points: f64,
    token_reward_base: f64,
    description: String,
    unlocks: String,
    permanent_bonus: StatEffect,
});
table!(PrestigeUpgrade {
    id: String,
    name: String,
    description: String,
    base_cost: f64,
    cost_growth: f64,
    max_level: f64,
    min_prestige_tier: f64,
    effect_per_level: StatEffect,
});
table!(Challenge {
    id: String,
    name: String,
    description: String,
    target_type: String,
    target_value: f64,
    reward_tokens: f64,
    reward_materials: f64,
});
table!(Milestone {
    id: String,
    name: String,
    description: String,
    check_key: String,
    threshold: f64,
    reward_currency: CurrencyKey,
    reward_amount: f64,
});

table!(GameData {
    bearing_families: Vec<Family>, bearing_upgrades: Vec<UpgradeNode>,
    body_families: Vec<Family>, body_upgrades: Vec<UpgradeNode>,
    calibrations: Vec<Calibration>, tunings: Vec<Tuning>, equipment_slots: Vec<Slot>,
    equipment: Vec<Equipment>, evolutions: Vec<Evolution>, materials: Vec<Material>,
    techniques: Vec<Technique>, research: Vec<Research>, prestige_tiers: Vec<PrestigeTier>,
    prestige_upgrades: Vec<PrestigeUpgrade>, challenges: Vec<Challenge>,
    milestones: Vec<Milestone>,
});

pub static DATA: LazyLock<GameData> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../data/game.json")).expect("embedded game data is valid")
});

impl GameData {
    pub fn bearing_node(&self, id: &str) -> Option<&UpgradeNode> {
        self.bearing_upgrades.iter().find(|n| n.id == id)
    }
    pub fn body_node(&self, id: &str) -> Option<&UpgradeNode> {
        self.body_upgrades.iter().find(|n| n.id == id)
    }
    pub fn equipment_item(&self, id: &str) -> Option<&Equipment> {
        self.equipment.iter().find(|e| e.id == id)
    }
    pub fn evolution(&self, id: &str) -> Option<&Evolution> {
        self.evolutions.iter().find(|e| e.id == id)
    }
    /// Falls back to the first material, as the TypeScript does.
    pub fn material(&self, id: &str) -> &Material {
        self.materials
            .iter()
            .find(|m| m.id == id)
            .unwrap_or(&self.materials[0])
    }
    /// Falls back to "precision".
    pub fn technique(&self, id: &str) -> &Technique {
        self.techniques
            .iter()
            .find(|t| t.id == id)
            .unwrap_or(&self.techniques[1])
    }
}
