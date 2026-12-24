//! The running game, built on spinner-core: what `App.tsx` does around the rules.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use spinner_core::challenge_rules::{
    evaluate_challenges_and_milestones, ChallengeMilestoneState, ChallengeNode, MilestoneNode,
};
use spinner_core::economy::apply_fixed_revolution_reward;
use spinner_core::effective_stats::{
    compute_effective_stats, EffectiveStats, EffectiveStatsCatalog, EffectiveStatsSave,
};
use spinner_core::equipment_manufacturing_rules::{
    buy_all_equipment_highest_tier_first, EquipmentManufacturingNode,
};
use spinner_core::evolution_manufacturing_rules::{
    buy_all_evolutions_highest_tier_first, EvolutionManufacturingNode,
};
use spinner_core::material_manufacturing_rules::{
    buy_all_materials_highest_tier_first, MaterialManufacturingNode,
};
use spinner_core::bulk_preview::{upgrade_all_equipment_highest_tier_first, EquipmentLevelNode};
use spinner_core::physics_sim::{apply_manual_spin, step_physics};
use spinner_core::save_data::{decode_save_payload, encode_save_envelope};
use spinner_core::upgrade_rules::{purchase_bulk_upgrade_nodes, UpgradeNode, UpgradeRuleSave};
use spinner_core::{PhysicsState, SpinTechniqueId};
use std::collections::BTreeMap;
use std::sync::LazyLock;

#[derive(Deserialize)]
pub struct Technique {
    pub id: String,
    pub name: String,
}

pub struct Content {
    stats: EffectiveStatsCatalog,
    bearings: Vec<UpgradeNode>,
    body: Vec<UpgradeNode>,
    equipment: Vec<EquipmentManufacturingNode>,
    equipment_levels: Vec<EquipmentLevelNode>,
    evolutions: Vec<EvolutionManufacturingNode>,
    materials: Vec<MaterialManufacturingNode>,
    pub techniques: Vec<Technique>,
    /// The exported tables as written, for names and descriptions in the UI.
    pub raw: Value,
    challenges: Vec<ChallengeNode>,
    milestones: Vec<MilestoneNode>,
}

/// Writes whole numbers as integers, as JavaScript does. The core's save decoder can
/// produce `0.0`, which whole-number fields such as `prestigeTier` reject.
fn whole_numbers(value: &mut Value) {
    match value {
        Value::Number(n) => {
            if let Some(x) = n.as_f64().filter(|x| x.fract() == 0.0 && x.abs() < 9e15) {
                *value = json!(x as i64);
            }
        }
        Value::Array(items) => items.iter_mut().for_each(whole_numbers),
        Value::Object(map) => map.values_mut().for_each(whole_numbers),
        _ => {}
    }
}

pub fn from<T: DeserializeOwned>(value: &Value) -> T {
    let mut value = value.clone();
    whole_numbers(&mut value);
    serde_json::from_value(value).expect("embedded content and normalized saves match the core types")
}

pub static CONTENT: LazyLock<Content> = LazyLock::new(|| {
    let c: Value = serde_json::from_str(include_str!("../data/content.json")).expect("content.json");
    Content {
        stats: serde_json::from_str(include_str!("../data/stats.json")).expect("stats.json"),
        bearings: from(&c["bearingUpgrades"]),
        body: from(&c["bodyUpgrades"]),
        equipment: from(&c["equipment"]),
        equipment_levels: from(&c["equipment"]),
        evolutions: from(&c["evolutions"]),
        materials: from(&c["materials"]),
        techniques: from(&c["techniques"]),
        challenges: from(&c["challenges"]),
        milestones: from(&c["milestones"]),
        raw: c,
    }
});

pub fn number(value: &Value) -> f64 {
    value.as_f64().unwrap_or(0.0)
}

fn add(value: &mut Value, amount: f64) {
    *value = json!(number(value) + amount);
}

pub fn new_save(now_ms: f64) -> Value {
    decode_save_payload(r#"{"version":1,"currencies":{}}"#, now_ms).expect("empty save is valid")
}

pub fn load_save(text: &str, now_ms: f64) -> Result<Value, String> {
    decode_save_payload(text, now_ms).map_err(|error| format!("{error:?}."))
}

pub fn stored_form(save: &Value, now_ms: f64) -> String {
    encode_save_envelope(save, now_ms).expect("save is an object")
}

/// The same Base64 text the web game exports. Its `btoa` holds Latin-1 only, so a save
/// with other characters is exported as plain JSON, which the web game also imports.
pub fn export_text(save: &Value, now_ms: f64) -> String {
    let json = stored_form(save, now_ms);
    match json.chars().map(|c| u8::try_from(u32::from(c))).collect::<Result<Vec<u8>, _>>() {
        Ok(bytes) => STANDARD.encode(bytes),
        Err(_) => json,
    }
}

/// Accepts a web or desktop export, as Base64 or JSON.
pub fn import_text(text: &str, now_ms: f64) -> Result<Value, String> {
    let text = text.trim();
    if text.starts_with('{') {
        return load_save(text, now_ms);
    }
    let bytes = STANDARD.decode(text).map_err(|_| "Not a save export.".to_owned())?;
    load_save(&bytes.into_iter().map(char::from).collect::<String>(), now_ms)
}

fn stats_for(save: &Value) -> EffectiveStats {
    let snapshot: EffectiveStatsSave = from(save);
    compute_effective_stats(&snapshot, &CONTENT.stats).expect("catalog has materials")
}

pub struct Session {
    pub save: Value,
    pub physics: PhysicsState,
    pub stats: EffectiveStats,
    run_points: f64,
}

impl Session {
    pub fn new(save: Value) -> Self {
        let physics = PhysicsState {
            stability: 45.0,
            bearing_condition: number(&save["bearingCondition"]),
            mechanical_condition: number(&save["mechanicalCondition"]),
            ..PhysicsState::default()
        };
        let stats = stats_for(&save);
        Session { save, physics, stats, run_points: 0.0 }
    }

    fn technique(&self) -> SpinTechniqueId {
        SpinTechniqueId::deserialize(&self.save["activeTechnique"]).unwrap_or(SpinTechniqueId::Precision)
    }

    pub fn set_technique(&mut self, id: &str) {
        self.save["activeTechnique"] = json!(id);
    }

    pub fn flick(&mut self, strength: f64, direction: Option<i8>) {
        if !self.physics.is_spinning {
            self.run_points = 0.0;
        }
        let technique = self.technique();
        apply_manual_spin(&mut self.physics, &self.stats, technique, strength, direction);
        let stats = &mut self.save["stats"];
        add(&mut stats["totalSpins"], 1.0);
        stats["peakRpmEver"] = json!(number(&stats["peakRpmEver"]).max(self.physics.rpm));
    }

    /// Advances the game. Returns the name of a challenge or milestone just earned.
    pub fn tick(&mut self, dt: f64, now_ms: f64) -> Option<String> {
        let dt = dt.clamp(0.0, 0.1);
        let technique = self.technique();
        let result = step_physics(&mut self.physics, &self.stats, dt, technique);
        add(&mut self.save["currencies"]["spinPoints"], result.earned_spin_points);
        add(&mut self.save["stats"]["lifetimeSpinPoints"], result.earned_spin_points);
        self.run_points += result.earned_spin_points;
        add(&mut self.save["currencies"]["researchData"], result.earned_research);
        add(&mut self.save["stats"]["lifetimeResearchData"], result.earned_research);
        add(&mut self.save["currencies"]["materials"], result.earned_materials);
        add(&mut self.save["stats"]["lifetimeMaterials"], result.earned_materials);
        if result.signed_revolutions_delta != 0.0 {
            apply_fixed_revolution_reward(&mut self.save, result.signed_revolutions_delta);
            add(&mut self.save["stats"]["totalSpinTimeSec"], dt);
        }
        let p = &self.physics;
        let stats = &mut self.save["stats"];
        if p.is_spinning {
            stats["longestSpinSec"] = json!(number(&stats["longestSpinSec"]).max(p.current_spin_time));
            stats["peakRpmEver"] = json!(number(&stats["peakRpmEver"]).max(p.rpm));
            if p.rpm >= 1000.0 {
                let best = number(&stats["bestStabilityAtHighRpm"]).max(p.stability);
                stats["bestStabilityAtHighRpm"] = json!(best);
            }
        }
        if result.just_stopped && result.completed_spin_duration > 1.0 {
            if let Some(history) = stats["spinHistory"].as_array_mut() {
                history.insert(0, json!({
                    "timestamp": now_ms,
                    "durationSec": result.completed_spin_duration,
                    "peakRpm": result.completed_spin_peak_rpm,
                    "avgStability": p.stability,
                    "quality": result.completed_spin_quality,
                    "earnedPoints": self.run_points,
                    "technique": technique,
                }));
                history.truncate(40);
            }
            self.run_points = 0.0;
        }
        self.save["bearingCondition"] = json!(p.bearing_condition);
        self.save["mechanicalCondition"] = json!(p.mechanical_condition);
        self.claim_rewards()
    }

    fn claim_rewards(&mut self) -> Option<String> {
        let (save, p) = (&self.save, &self.physics);
        let values = |key: &str| -> Vec<f64> {
            save[key].as_object().map_or_else(Vec::new, |m| m.values().map(number).collect())
        };
        let state = ChallengeMilestoneState {
            total_spins: number(&save["stats"]["totalSpins"]),
            peak_rpm_ever: number(&save["stats"]["peakRpmEver"]),
            longest_spin_sec: number(&save["stats"]["longestSpinSec"]),
            bearing_upgrade_levels: values("bearingUpgrades"),
            body_upgrade_levels: values("bodyUpgrades"),
            evolution_stages: values("evolutions"),
            prestige_count: number(&save["prestigeCount"]),
            rpm: p.rpm,
            current_spin_time: p.current_spin_time,
            stability: p.stability,
            currencies: from(&save["currencies"]),
            completed_challenges: from(&save["completedChallenges"]),
            claimed_milestones: from(&save["claimedMilestones"]),
        };
        let result = evaluate_challenges_and_milestones(&state, &CONTENT.milestones, &CONTENT.challenges);
        let name = result.newly_completed_challenges.iter()
            .chain(&result.newly_claimed_milestones).next().cloned();
        if name.is_some() {
            self.save["currencies"] = json!(result.currencies);
            self.save["completedChallenges"] = json!(result.completed_challenges);
            self.save["claimedMilestones"] = json!(result.claimed_milestones);
        }
        name
    }

    /// Buys new bearing and body parts, then upgrades them. Returns the purchase count.
    pub fn buy_parts(&mut self) -> usize {
        let mut count = 0;
        for (key, nodes) in [("bearingUpgrades", &CONTENT.bearings), ("bodyUpgrades", &CONTENT.body)] {
            for action in ["buy", "upgrade"] {
                let mut rules: UpgradeRuleSave = from(&self.save);
                rules.revolutions = number(&self.save["currencies"]["revolutions"]);
                let levels: BTreeMap<String, f64> = from(&self.save[key]);
                let balances: BTreeMap<String, f64> = from(&self.save["currencies"]);
                let result = purchase_bulk_upgrade_nodes(nodes, &levels, &rules, &BTreeMap::new(), &balances, action);
                count += result.purchases as usize;
                self.save[key] = json!(result.levels_map);
                self.save["currencies"] = json!(result.currencies);
            }
        }
        self.refresh_stats();
        count
    }

    pub fn buy_materials(&mut self) -> usize {
        let result = buy_all_materials_highest_tier_first(&CONTENT.materials, &from(&self.save));
        self.save["currencies"] = json!(result.currencies);
        self.save["unlockedMaterials"] = json!(result.unlocked_materials);
        self.save["selectedMaterialId"] = json!(result.selected_material_id);
        self.refresh_stats();
        result.purchases
    }

    pub fn buy_equipment(&mut self) -> usize {
        let bought = buy_all_equipment_highest_tier_first(&CONTENT.equipment, &from(&self.save));
        self.save["currencies"] = json!(bought.currencies);
        self.save["unlockedEquipment"] = json!(bought.unlocked_equipment);
        for (slot, id) in &bought.equipped {
            self.save["equipped"][slot] = json!(id);
        }
        let upgraded = upgrade_all_equipment_highest_tier_first(&CONTENT.equipment_levels, &mut self.save);
        self.refresh_stats();
        bought.purchases + upgraded.purchases as usize
    }

    pub fn buy_evolutions(&mut self, now_ms: f64) -> usize {
        let mut count = 0;
        for action in ["buy", "upgrade"] {
            let result = buy_all_evolutions_highest_tier_first(&CONTENT.evolutions, &from(&self.save), action, now_ms);
            count += result.purchases;
            self.save["currencies"] = json!(result.currencies);
            self.save["evolutions"] = json!(result.evolutions);
            self.save["evolutionHistory"] = json!(result.evolution_history);
        }
        self.refresh_stats();
        count
    }

    pub fn refresh_stats(&mut self) {
        self.stats = stats_for(&self.save);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spinning_earns_points_and_survives_a_save_round_trip() {
        let mut game = Session::new(new_save(1.0));
        game.flick(0.9, None);
        for _ in 0..600 {
            game.tick(1.0 / 60.0, 2.0);
        }
        assert!(number(&game.save["currencies"]["spinPoints"]) > 0.0);
        assert_eq!(number(&game.save["stats"]["totalSpins"]), 1.0);
        let loaded = load_save(&stored_form(&game.save, 3.0), 4.0).expect("own save loads");
        assert_eq!(loaded["currencies"], game.save["currencies"]);
        assert!(load_save("not json", 4.0).is_err());
    }

    #[test]
    fn imports_a_web_export_and_round_trips() {
        let web = import_text(include_str!("../fixtures/web-export.txt"), 5.0).expect("web export loads");
        assert_eq!(number(&web["currencies"]["spinPoints"]), 1234.5);
        assert_eq!(web["research"][0], "café");
        let again = import_text(&export_text(&web, 6.0), 7.0).expect("own export loads");
        assert_eq!(again["currencies"], web["currencies"]);
        assert!(import_text("%%%", 1.0).is_err());
    }

    #[test]
    fn buying_spends_currency_and_never_overdraws() {
        let mut save = new_save(1.0);
        for key in ["spinPoints", "researchData", "materials", "revolutions", "prestigeTokens"] {
            save["currencies"][key] = json!(1e7);
        }
        let mut game = Session::new(save);
        for count in [game.buy_materials(), game.buy_equipment(), game.buy_parts(), game.buy_evolutions(2.0)] {
            assert!(count > 0);
        }
        let currencies = game.save["currencies"].as_object().expect("currencies");
        assert!(currencies.values().all(|v| number(v) >= 0.0));
    }
}
