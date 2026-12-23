//! Costs, unlock rules, bulk buying, prestige and milestones.

use crate::data::{Equipment, Evolution, PrestigeTier, UpgradeNode, DATA};
use crate::{js_round, Currencies, CurrencyKey, Levels, PhysicsState, SaveData};
use serde_json::json;

const STARTER_EQUIPMENT: [(&str, &str); 10] = [
    ("bearing", "eq_br_rusted"),
    ("body", "eq_body_tri_cheap"),
    ("armWeights", "eq_aw_none"),
    ("centerHub", "eq_hub_plastic"),
    ("outerWeights", "eq_ow_none"),
    ("lubricant", "eq_lube_grease"),
    ("coating", "eq_coat_raw"),
    ("balanceSystem", "eq_bal_none"),
    ("stabilizer", "eq_stab_none"),
    ("accessory", "eq_acc_none"),
];

fn reset_inventory(save: &mut SaveData) {
    save.unlocked_materials = vec!["plastic_abs".into()];
    save.selected_material_id = "plastic_abs".into();
    save.unlocked_equipment = STARTER_EQUIPMENT
        .iter()
        .map(|(_, id)| id.to_string())
        .collect();
    save.equipment_levels.clear();
    save.equipped = STARTER_EQUIPMENT
        .iter()
        .map(|(s, id)| (s.to_string(), id.to_string()))
        .collect();
}

pub fn create_default_save(now_ms: f64) -> SaveData {
    let mut save: SaveData = serde_json::from_value(json!({
        "version": 1, "savedAt": now_ms,
        "currencies": Currencies::default(),
        "bearingUpgrades": {}, "bodyUpgrades": {}, "unlockedTierIds": [],
        "calibrationLevels": {}, "unlockedTunings": ["tune_balanced"],
        "activeTuningId": "tune_balanced", "unlockedMaterials": [], "selectedMaterialId": "",
        "unlockedEquipment": [], "equipmentLevels": {}, "equipped": {},
        "evolutions": {}, "evolutionHistory": [], "research": [],
        "prestigeCount": 0, "prestigeTier": 0, "prestigeUpgrades": {},
        "completedChallenges": [], "claimedMilestones": [],
        "bearingCondition": 82, "mechanicalCondition": 88,
        "stats": {
            "totalSpins": 0, "totalRevolutions": 0, "fractionalRevolutions": 0,
            "totalSpinTimeSec": 0, "longestSpinSec": 0, "peakRpmEver": 0,
            "lifetimeSpinPoints": 0, "lifetimeResearchData": 0, "lifetimeMaterials": 0,
            "bestStabilityAtHighRpm": 0, "totalMaintenanceCount": 0, "spinHistory": [],
        },
        "audio": null, "graphics": null, "activeTechnique": "precision",
    }))
    .expect("default save is well formed");
    reset_inventory(&mut save);
    // Audio and graphics defaults live in data/defaults.json.
    let settings: serde_json::Value =
        serde_json::from_str(include_str!("../data/defaults.json")).expect("valid defaults");
    save.audio = settings["audio"].clone();
    save.graphics = settings["graphics"].clone();
    save.active_technique = settings["activeTechnique"]
        .as_str()
        .unwrap_or("precision")
        .into();
    save
}

pub fn upgrade_cost(node: &UpgradeNode, level: f64) -> f64 {
    js_round(node.base_cost * node.cost_growth.powf(level))
}

pub fn calibration_cost_rev(base_cost: f64, growth: f64, level: f64) -> f64 {
    js_round(base_cost * growth.powf(level))
}

pub fn equipment_upgrade_cost(base_cost: f64, level: f64) -> f64 {
    js_round(base_cost * 1.85_f64.powf(level))
}

pub fn tier_unlock_rev_cost(tier: u32) -> f64 {
    const TABLE: [f64; 9] = [
        15.0, 45.0, 120.0, 280.0, 650.0, 1500.0, 3500.0, 8000.0, 18000.0,
    ];
    match tier {
        0 | 1 => 0.0,
        2..=10 => TABLE[tier as usize - 2],
        _ => js_round(18000.0 * 2.2_f64.powf(f64::from(tier) - 10.0)),
    }
}

pub fn evolution_rev_cost(evo: &Evolution, stage: f64) -> f64 {
    if let Some(rev) = evo.cost_revolutions {
        return js_round(rev * 1.85_f64.powf(stage));
    }
    let base = js_round(evo.cost_spin_points.max(100.0).powf(0.52) * 1.4).clamp(25.0, 4500.0);
    js_round(base * 1.75_f64.powf(stage))
}

pub fn evolution_cost(evo: &Evolution, stage: f64) -> Currencies {
    let mul = 1.9_f64.powf(stage);
    Currencies {
        spin_points: js_round(evo.cost_spin_points * mul),
        research_data: js_round(evo.cost_research * mul),
        materials: js_round(evo.cost_materials * mul),
        revolutions: evolution_rev_cost(evo, stage),
        prestige_tokens: evo.cost_prestige.map_or(0.0, |p| p * (stage + 1.0)),
    }
}

/// (REV cost, required research id)
pub type Requirements = (f64, Option<&'static str>);

pub fn equipment_requirements(item: &Equipment) -> Requirements {
    let slot = item.slot.as_str();
    match item.rarity.as_str() {
        "salvage" | "standard" => (0.0, None),
        "precision" => (60.0, None),
        "masterwork" => (
            240.0,
            match slot {
                "bearing" | "lubricant" => Some("res_tri_2"),
                "body" | "coating" => Some("res_met_2"),
                "outerWeights" | "armWeights" => Some("res_aer_2"),
                _ => None,
            },
        ),
        "experimental" => (
            900.0,
            Some(match slot {
                "bearing" | "lubricant" => "res_tri_3",
                "body" | "coating" => "res_met_3",
                _ => "res_qnt_1",
            }),
        ),
        _ => (
            3200.0,
            Some(match slot {
                "bearing" => "res_tri_5",
                "body" => "res_met_5",
                _ => "res_qnt_3",
            }),
        ),
    }
}

pub fn material_requirements(tier: u32) -> Requirements {
    match tier {
        1..=3 => (0.0, None),
        4 => (40.0, None),
        5 => (90.0, None),
        6 => (180.0, None),
        7 => (360.0, Some("res_met_2")),
        8 => (700.0, Some("res_met_3")),
        9 => (1300.0, Some("res_met_3")),
        10 => (2200.0, Some("res_met_4")),
        11 => (3800.0, Some("res_met_5")),
        _ => (6500.0, Some("res_met_5")),
    }
}

pub fn total_levels(levels: &Levels) -> f64 {
    levels.values().sum()
}

fn level(levels: &Levels, id: &str) -> f64 {
    levels.get(id).copied().unwrap_or(0.0)
}

#[derive(Debug, Clone, PartialEq)]
pub enum Locked {
    Prestige(f64),
    Requires(String),
    BearingLevels(f64),
    BodyLevels(f64),
    Tier { tier: u32, rev_cost: f64 },
}

pub fn can_unlock_upgrade(
    node: &UpgradeNode,
    levels: &Levels,
    save: &SaveData,
) -> Result<(), Locked> {
    if let Some(p) = node.min_prestige {
        if save.prestige_tier < p {
            return Err(Locked::Prestige(p));
        }
    }
    for pre in &node.prerequisites {
        if level(levels, pre) <= 0.0 {
            let other = DATA.bearing_node(pre).or_else(|| DATA.body_node(pre));
            return Err(Locked::Requires(
                other.map_or(pre.clone(), |n| n.name.clone()),
            ));
        }
    }
    let tier_open = node.tier <= 1
        || level(levels, &node.id) > 0.0
        || save.unlocked_tier_ids.contains(&node.id);
    let rev_cost = tier_unlock_rev_cost(node.tier);
    if !tier_open && rev_cost > 0.0 {
        return Err(Locked::Tier {
            tier: node.tier,
            rev_cost,
        });
    }
    Ok(())
}

pub fn can_unlock_evolution(evo: &Evolution, save: &SaveData) -> Result<(), Locked> {
    if let Some(p) = evo.min_prestige {
        if save.prestige_tier < p {
            return Err(Locked::Prestige(p));
        }
    }
    if let Some(n) = evo.min_bearing_nodes {
        if total_levels(&save.bearing_upgrades) < n {
            return Err(Locked::BearingLevels(n));
        }
    }
    if let Some(n) = evo.min_body_nodes {
        if total_levels(&save.body_upgrades) < n {
            return Err(Locked::BodyLevels(n));
        }
    }
    for pre in &evo.prerequisites {
        if level(&save.evolutions, pre) <= 0.0 {
            let name = DATA.evolution(pre).map_or(pre.clone(), |e| e.name.clone());
            return Err(Locked::Requires(name));
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Default)]
pub struct BulkResult {
    pub purchases: u32,
    pub highest_tier: f64,
    pub top_name: Option<String>,
    pub top_id: Option<String>,
    pub top_family_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Action {
    Buy,
    Upgrade,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum NodeGroup {
    Bearings,
    Body,
}

/// Matches `localeCompare` for these ids, where "_" sorts before digits and letters.
fn collation_key(id: &str) -> Vec<u8> {
    id.bytes().map(|b| if b == b'_' { 0 } else { b }).collect()
}

pub fn buy_all_nodes(save: &mut SaveData, group: NodeGroup, action: Action) -> BulkResult {
    let nodes = match group {
        NodeGroup::Bearings => &DATA.bearing_upgrades,
        NodeGroup::Body => &DATA.body_upgrades,
    };
    let mut out = BulkResult::default();
    for _ in 0..5000 {
        let levels = match group {
            NodeGroup::Bearings => &save.bearing_upgrades,
            NodeGroup::Body => &save.body_upgrades,
        };
        let mut best: Option<(&UpgradeNode, f64, f64)> = None;
        for node in nodes {
            let lvl = level(levels, &node.id);
            if (action == Action::Buy) != (lvl == 0.0)
                || (node.max_level > 0.0 && lvl >= node.max_level)
                || can_unlock_upgrade(node, levels, save).is_err()
            {
                continue;
            }
            let cost = upgrade_cost(node, lvl);
            if save.currencies.get(node.cost_currency) < cost {
                continue;
            }
            let better = best.map_or(true, |(b, _, bc)| {
                node.tier > b.tier
                    || (node.tier == b.tier && cost > bc)
                    || (node.tier == b.tier
                        && cost == bc
                        && collation_key(&node.id) < collation_key(&b.id))
            });
            if better {
                best = Some((node, lvl, cost));
            }
        }
        let Some((node, lvl, cost)) = best else { break };
        *save.currencies.get_mut(node.cost_currency) -= cost;
        let levels = match group {
            NodeGroup::Bearings => &mut save.bearing_upgrades,
            NodeGroup::Body => &mut save.body_upgrades,
        };
        levels.insert(node.id.clone(), lvl + 1.0);
        out.purchases += 1;
        if f64::from(node.tier) >= out.highest_tier {
            out.highest_tier = f64::from(node.tier);
            out.top_name = Some(node.name.clone());
            out.top_id = Some(node.id.clone());
            out.top_family_id = Some(node.family_id.clone());
        }
    }
    out
}

/// Pays a main price plus a REV surcharge if both are affordable.
fn pay(save: &mut SaveData, key: CurrencyKey, price: f64, req: Requirements) -> bool {
    let (rev, research) = req;
    if research.is_some_and(|r| !save.research.iter().any(|x| x == r))
        || save.currencies.get(key) < price
        || save.currencies.revolutions < rev
    {
        return false;
    }
    *save.currencies.get_mut(key) -= price;
    if rev > 0.0 {
        save.currencies.revolutions -= rev;
    }
    true
}

pub fn buy_all_materials(save: &mut SaveData) -> BulkResult {
    let mut out = BulkResult::default();
    let mut sorted: Vec<_> = DATA.materials.iter().collect();
    sorted.sort_by(|a, b| {
        b.tier
            .cmp(&a.tier)
            .then(b.unlock_cost.total_cmp(&a.unlock_cost))
    });
    for mat in sorted {
        if save.unlocked_materials.contains(&mat.id)
            || !pay(
                save,
                mat.cost_currency,
                mat.unlock_cost,
                material_requirements(mat.tier),
            )
        {
            continue;
        }
        save.unlocked_materials.push(mat.id.clone());
        out.purchases += 1;
        if f64::from(mat.tier) > out.highest_tier {
            out.highest_tier = f64::from(mat.tier);
            out.top_name = Some(mat.name.clone());
            out.top_id = Some(mat.id.clone());
            save.selected_material_id = mat.id.clone();
        }
    }
    out
}

pub fn buy_all_equipment(save: &mut SaveData, action: Action) -> BulkResult {
    let mut out = BulkResult::default();
    if action == Action::Buy {
        let mut sorted: Vec<_> = DATA.equipment.iter().collect();
        sorted.sort_by(|a, b| {
            b.quality
                .total_cmp(&a.quality)
                .then(b.unlock_cost.total_cmp(&a.unlock_cost))
        });
        for item in sorted {
            if save.unlocked_equipment.contains(&item.id)
                || item.min_prestige.is_some_and(|p| save.prestige_tier < p)
                || !pay(
                    save,
                    item.cost_currency,
                    item.unlock_cost,
                    equipment_requirements(item),
                )
            {
                continue;
            }
            save.unlocked_equipment.push(item.id.clone());
            let current = save
                .equipped
                .get(&item.slot)
                .and_then(|id| DATA.equipment_item(id));
            if item.quality >= current.map_or(0.0, |c| c.quality) {
                save.equipped.insert(item.slot.clone(), item.id.clone());
            }
            out.purchases += 1;
            if item.quality >= out.highest_tier {
                out.highest_tier = item.quality;
                out.top_name = Some(item.name.clone());
                out.top_id = Some(item.id.clone());
                out.top_family_id = Some(item.slot.clone());
            }
        }
        return out;
    }
    for _ in 0..5000 {
        let mut best: Option<(&Equipment, f64, f64, bool)> = None;
        for item in &DATA.equipment {
            let lvl = level(&save.equipment_levels, &item.id);
            if !save.unlocked_equipment.contains(&item.id) || lvl >= item.max_upgrade_level {
                continue;
            }
            let cost = equipment_upgrade_cost(item.upgrade_base_cost, lvl);
            if save.currencies.spin_points < cost {
                continue;
            }
            let worn = save.equipped.get(&item.slot) == Some(&item.id);
            let better = best.map_or(true, |(b, _, _, b_worn)| {
                item.quality > b.quality
                    || (item.quality == b.quality && worn && !b_worn)
                    || (item.quality == b.quality
                        && worn == b_worn
                        && item.upgrade_base_cost > b.upgrade_base_cost)
            });
            if better {
                best = Some((item, lvl, cost, worn));
            }
        }
        let Some((item, lvl, cost, _)) = best else {
            break;
        };
        save.currencies.spin_points -= cost;
        save.equipment_levels.insert(item.id.clone(), lvl + 1.0);
        out.purchases += 1;
        if item.quality >= out.highest_tier {
            out.highest_tier = item.quality;
            out.top_name = Some(item.name.clone());
        }
    }
    out
}

pub fn buy_all_evolutions(save: &mut SaveData, action: Action, now_ms: f64) -> BulkResult {
    let mut out = BulkResult::default();
    for _ in 0..1000 {
        let mut best: Option<(&Evolution, f64, f64, Currencies)> = None;
        for evo in &DATA.evolutions {
            let stage = level(&save.evolutions, &evo.id);
            if (action == Action::Buy) != (stage == 0.0)
                || stage >= evo.stages
                || can_unlock_evolution(evo, save).is_err()
            {
                continue;
            }
            let c = evolution_cost(evo, stage);
            let have = &save.currencies;
            if have.spin_points < c.spin_points
                || have.research_data < c.research_data
                || have.materials < c.materials
                || have.revolutions < c.revolutions
                || have.prestige_tokens < c.prestige_tokens
            {
                continue;
            }
            let score = evo.cost_spin_points
                + evo.cost_research * 10.0
                + evo.cost_materials * 25.0
                + evo.cost_prestige.unwrap_or(0.0) * 50000.0;
            if best.as_ref().map_or(true, |b| score > b.2) {
                best = Some((evo, stage, score, c));
            }
        }
        let Some((evo, stage, score, c)) = best else {
            break;
        };
        save.currencies.spin_points -= c.spin_points;
        save.currencies.research_data -= c.research_data;
        save.currencies.materials -= c.materials;
        save.currencies.revolutions -= c.revolutions;
        save.currencies.prestige_tokens -= c.prestige_tokens;
        save.evolutions.insert(evo.id.clone(), stage + 1.0);
        save.evolution_history.insert(
            0,
            json!({ "id": evo.id, "stage": stage + 1.0, "timestamp": now_ms }),
        );
        out.purchases += 1;
        if score >= out.highest_tier {
            out.highest_tier = score;
            out.top_name = Some(evo.name.clone());
            out.top_id = Some(evo.id.clone());
            out.top_family_id = Some(evo.category.clone());
        }
    }
    out
}

pub fn next_prestige_tier(save: &SaveData) -> Option<&'static PrestigeTier> {
    DATA.prestige_tiers
        .iter()
        .find(|t| t.tier == save.prestige_tier + 1.0)
}

pub fn prestige_reward(save: &SaveData) -> f64 {
    let base = next_prestige_tier(save).map_or_else(
        || (save.prestige_tier * 12.0).floor().max(5.0),
        |t| t.token_reward_base,
    );
    let bonus = (save.stats.lifetime_spin_points.max(1000.0).log10() - 3.0).floor();
    (base + bonus.max(0.0)).max(1.0)
}

pub fn prestige_reset(save: &SaveData, now_ms: f64) -> SaveData {
    let mut next = save.clone();
    let c = &save.currencies;
    next.currencies = Currencies {
        spin_points: 0.0,
        research_data: (c.research_data * 0.25).floor(),
        materials: (c.materials * 0.3).floor(),
        revolutions: c.revolutions,
        prestige_tokens: c.prestige_tokens + prestige_reward(save),
    };
    next.bearing_upgrades.clear();
    next.body_upgrades.clear();
    next.unlocked_tier_ids.clear();
    reset_inventory(&mut next);
    next.prestige_count += 1.0;
    next.prestige_tier = next_prestige_tier(save).map_or(save.prestige_tier, |t| t.tier);
    next.bearing_condition = 95.0;
    next.mechanical_condition = 98.0;
    next.saved_at = now_ms;
    next
}

pub fn maintenance_cost(save: &SaveData) -> f64 {
    let wear = (100.0 - save.bearing_condition) + (100.0 - save.mechanical_condition) * 0.6;
    js_round(wear * 0.8 * 1.25_f64.powf(save.prestige_tier)).max(0.0)
}

/// Returns the names of newly claimed milestones and newly completed challenges.
pub fn evaluate_milestones_and_challenges(
    save: &mut SaveData,
    physics: &PhysicsState,
) -> (Vec<String>, Vec<String>) {
    let bearing = total_levels(&save.bearing_upgrades);
    let body = total_levels(&save.body_upgrades);
    let evo = total_levels(&save.evolutions);
    let mut milestones = Vec::new();
    let mut challenges = Vec::new();

    for m in &DATA.milestones {
        if save.claimed_milestones.contains(&m.id) {
            continue;
        }
        let value = match m.check_key.as_str() {
            "totalSpins" => save.stats.total_spins,
            "peakRpm" => save.stats.peak_rpm_ever.max(physics.rpm),
            "longestSpin" => save.stats.longest_spin_sec.max(physics.current_spin_time),
            "bearingLevels" => bearing,
            "bodyLevels" => body,
            "evolutions" => evo,
            "prestigeCount" => save.prestige_count,
            _ => 0.0,
        };
        if value >= m.threshold {
            save.claimed_milestones.push(m.id.clone());
            *save.currencies.get_mut(m.reward_currency) += m.reward_amount;
            milestones.push(m.name.clone());
        }
    }

    for c in &DATA.challenges {
        if save.completed_challenges.contains(&c.id) {
            continue;
        }
        let t = c.target_value;
        let met = match c.target_type.as_str() {
            "duration" => save.stats.longest_spin_sec.max(physics.current_spin_time) >= t,
            "rpm" => save.stats.peak_rpm_ever.max(physics.rpm) >= t,
            "stability" => physics.rpm >= 1000.0 && physics.stability >= t,
            "spins" => save.stats.total_spins >= t,
            _ => false,
        };
        if met {
            save.completed_challenges.push(c.id.clone());
            save.currencies.prestige_tokens += c.reward_tokens;
            save.currencies.materials += c.reward_materials;
            challenges.push(c.name.clone());
        }
    }
    (milestones, challenges)
}
