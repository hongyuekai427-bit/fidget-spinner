//! Upgrade cost and eligibility rules mirrored from src/game/physics.ts.
//!
//! Definitions are supplied by the canonical TypeScript catalog exporter. This
//! module ports only individual upgrade pricing and unlock decisions; bulk
//! purchasing and mutation remain outside this phase.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeNode {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub family_id: String,
    #[serde(default)]
    pub cost_currency: String,
    pub tier: u32,
    pub base_cost: f64,
    pub cost_growth: f64,
    #[serde(default)]
    pub max_level: u32,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub min_prestige: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeRuleSave {
    #[serde(default)]
    pub prestige_tier: u32,
    #[serde(default)]
    pub revolutions: f64,
    #[serde(default)]
    pub unlocked_tier_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeUnlockResult {
    pub unlocked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires_tier_unlock: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rev_unlock_cost: Option<f64>,
}

/// Mirrors JavaScript Math.round for the non-negative upgrade costs in game data.
fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

/// Mirrors getUpgradeCost(node, currentLevel).
pub fn get_upgrade_cost(node: &UpgradeNode, current_level: f64) -> f64 {
    js_round(node.base_cost * node.cost_growth.powf(current_level))
}

/// REV price for independently unlocking an upgrade tier.
pub fn get_tier_unlock_rev_cost(tier: u32) -> f64 {
    match tier {
        0 | 1 => 0.0,
        2 => 15.0,
        3 => 45.0,
        4 => 120.0,
        5 => 280.0,
        6 => 650.0,
        7 => 1500.0,
        8 => 3500.0,
        9 => 8000.0,
        10 => 18000.0,
        _ => js_round(18000.0 * 2.2_f64.powi((tier as i32) - 10)),
    }
}

/// Mirrors isTierNodeUnlocked(node, levelsMap, save).
pub fn is_tier_node_unlocked(
    node: &UpgradeNode,
    levels_map: &BTreeMap<String, f64>,
    save: &UpgradeRuleSave,
) -> bool {
    if node.tier <= 1 {
        return true;
    }
    if levels_map.get(&node.id).copied().unwrap_or(0.0) > 0.0 {
        return true;
    }
    save.unlocked_tier_ids.iter().any(|id| id == &node.id)
}

/// Mirrors canUnlockUpgrade, including its validation order:
/// prestige gate, prerequisites, then the explicit REV tier unlock.
pub fn can_unlock_upgrade(
    node: &UpgradeNode,
    levels_map: &BTreeMap<String, f64>,
    save: &UpgradeRuleSave,
    known_names: &BTreeMap<String, String>,
) -> UpgradeUnlockResult {
    if let Some(min_prestige) = node.min_prestige {
        if min_prestige > 0 && save.prestige_tier < min_prestige {
            return UpgradeUnlockResult {
                unlocked: false,
                reason: Some(format!("Requires Prestige Tier {min_prestige}")),
                requires_tier_unlock: None,
                rev_unlock_cost: None,
            };
        }
    }

    for prerequisite_id in &node.prerequisites {
        let prerequisite_level = levels_map.get(prerequisite_id).copied().unwrap_or(0.0);
        if prerequisite_level <= 0.0 {
            let name = known_names.get(prerequisite_id).map(String::as_str).unwrap_or(prerequisite_id);
            return UpgradeUnlockResult {
                unlocked: false,
                reason: Some(format!("Requires {name}")),
                requires_tier_unlock: None,
                rev_unlock_cost: None,
            };
        }
    }

    if !is_tier_node_unlocked(node, levels_map, save) {
        let rev_unlock_cost = get_tier_unlock_rev_cost(node.tier);
        if rev_unlock_cost > 0.0 {
            return UpgradeUnlockResult {
                unlocked: false,
                reason: Some(format!(
                    "Unlock Tier {} ({} REV)",
                    node.tier,
                    format_game_number(rev_unlock_cost)
                )),
                requires_tier_unlock: Some(true),
                rev_unlock_cost: Some(rev_unlock_cost),
            };
        }
    }

    UpgradeUnlockResult {
        unlocked: true,
        reason: None,
        requires_tier_unlock: None,
        rev_unlock_cost: None,
    }
}

fn format_game_number(value: f64) -> String {
    let abs = value.abs();
    if abs >= 1e9 {
        return format!("{:.2}B", value / 1e9);
    }
    if abs >= 1e6 {
        return format!("{:.2}M", value / 1e6);
    }
    if abs >= 1e4 {
        return format!("{:.1}K", value / 1e3);
    }
    if abs >= 100.0 {
        let rounded = js_round(value) as i64;
        let raw = rounded.abs().to_string();
        let mut grouped = String::new();
        for (index, ch) in raw.chars().rev().enumerate() {
            if index > 0 && index % 3 == 0 { grouped.push(','); }
            grouped.push(ch);
        }
        let formatted: String = grouped.chars().rev().collect();
        return if rounded < 0 { format!("-{formatted}") } else { formatted };
    }
    if abs >= 10.0 || abs > 0.0 {
        return format!("{value:.1}");
    }
    "0".to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node() -> UpgradeNode {
        UpgradeNode {
            id: "br_raceway_2".into(),
            name: "Inner Race".into(),
            family_id: "raceway".into(),
            cost_currency: "spinPoints".into(),
            tier: 2,
            base_cost: 72.0,
            cost_growth: 1.52,
            max_level: 0,
            prerequisites: vec!["br_raceway_1".into()],
            min_prestige: None,
        }
    }

    #[test]
    fn upgrade_cost_uses_exponential_growth_and_javascript_rounding() {
        let n = node();
        assert_eq!(get_upgrade_cost(&n, 0.0), 72.0);
        assert_eq!(get_upgrade_cost(&n, 1.0), 109.0);
        assert_eq!(get_upgrade_cost(&n, 2.0), 166.0);
    }

    #[test]
    fn tier_unlock_cost_table_and_extrapolation_match_reference() {
        let expected = [0.0, 0.0, 15.0, 45.0, 120.0, 280.0, 650.0, 1500.0, 3500.0, 8000.0, 18000.0];
        for (tier, cost) in expected.iter().enumerate() {
            assert_eq!(get_tier_unlock_rev_cost(tier as u32), *cost);
        }
        assert_eq!(get_tier_unlock_rev_cost(11), 39600.0);
    }

    #[test]
    fn prerequisite_precedes_rev_tier_unlock_and_prestige_precedes_both() {
        let n = node();
        let save = UpgradeRuleSave::default();
        let result = can_unlock_upgrade(&n, &BTreeMap::new(), &save, &BTreeMap::new());
        assert_eq!(result.reason.as_deref(), Some("Requires br_raceway_1"));

        let levels = BTreeMap::from([("br_raceway_1".to_owned(), 1.0)]);
        let result = can_unlock_upgrade(&n, &levels, &save, &BTreeMap::new());
        assert_eq!(result.requires_tier_unlock, Some(true));
        assert_eq!(result.rev_unlock_cost, Some(15.0));

        let mut prestige_node = n.clone();
        prestige_node.min_prestige = Some(2);
        let result = can_unlock_upgrade(&prestige_node, &BTreeMap::new(), &save, &BTreeMap::new());
        assert_eq!(result.reason.as_deref(), Some("Requires Prestige Tier 2"));
    }

    #[test]
    fn existing_level_and_explicit_unlock_bypass_rev_gate() {
        let n = node();
        let mut save = UpgradeRuleSave::default();
        let levels = BTreeMap::from([("br_raceway_1".to_owned(), 1.0)]);
        assert!(is_tier_node_unlocked(&n, &BTreeMap::from([(n.id.clone(), 1.0)]), &save));
        save.unlocked_tier_ids.push(n.id.clone());
        assert!(is_tier_node_unlocked(&n, &levels, &save));
        assert!(can_unlock_upgrade(&n, &levels, &save, &BTreeMap::new()).unlocked);
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeTierUnlockResult {
    pub purchased: bool,
    pub cost: f64,
    pub revolutions: f64,
    pub unlocked_tier_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Pure transaction for the explicit REV tier-unlock action.
pub fn purchase_upgrade_tier_unlock(
    node: &UpgradeNode,
    levels_map: &BTreeMap<String, f64>,
    save: &UpgradeRuleSave,
    known_names: &BTreeMap<String, String>,
) -> UpgradeTierUnlockResult {
    let mut unlocked_tier_ids = save.unlocked_tier_ids.clone();
    let eligibility = can_unlock_upgrade(node, levels_map, save, known_names);
    let cost = eligibility.rev_unlock_cost.unwrap_or_else(|| get_tier_unlock_rev_cost(node.tier));
    if eligibility.unlocked {
        return UpgradeTierUnlockResult { purchased: false, cost, revolutions: save.revolutions, unlocked_tier_ids, reason: Some("Already unlocked".to_owned()) };
    }
    if eligibility.requires_tier_unlock != Some(true) {
        return UpgradeTierUnlockResult { purchased: false, cost, revolutions: save.revolutions, unlocked_tier_ids, reason: eligibility.reason };
    }
    if save.revolutions < cost {
        return UpgradeTierUnlockResult { purchased: false, cost, revolutions: save.revolutions, unlocked_tier_ids, reason: Some("Insufficient Revolutions".to_owned()) };
    }
    if !unlocked_tier_ids.iter().any(|id| id == &node.id) {
        unlocked_tier_ids.push(node.id.clone());
    }
    UpgradeTierUnlockResult { purchased: true, cost, revolutions: save.revolutions - cost, unlocked_tier_ids, reason: None }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeLevelPurchaseResult {
    pub purchased: bool,
    pub cost: f64,
    pub level: f64,
    pub balance: f64,
    pub levels_map: BTreeMap<String, f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Pure single-level purchase transaction shared by bearing and body upgrades.
pub fn purchase_upgrade_level(
    node: &UpgradeNode,
    levels_map: &BTreeMap<String, f64>,
    save: &UpgradeRuleSave,
    known_names: &BTreeMap<String, String>,
    balance: f64,
) -> UpgradeLevelPurchaseResult {
    let current_level = levels_map.get(&node.id).copied().unwrap_or(0.0);
    let cost = get_upgrade_cost(node, current_level);
    let mut next_levels = levels_map.clone();
    if node.max_level > 0 && current_level >= node.max_level as f64 {
        return UpgradeLevelPurchaseResult { purchased: false, cost, level: current_level, balance, levels_map: next_levels, reason: Some("Maxed".to_owned()) };
    }
    let eligibility = can_unlock_upgrade(node, levels_map, save, known_names);
    if !eligibility.unlocked {
        return UpgradeLevelPurchaseResult { purchased: false, cost, level: current_level, balance, levels_map: next_levels, reason: eligibility.reason };
    }
    if balance < cost {
        return UpgradeLevelPurchaseResult { purchased: false, cost, level: current_level, balance, levels_map: next_levels, reason: Some("Insufficient Funds".to_owned()) };
    }
    let level = current_level + 1.0;
    next_levels.insert(node.id.clone(), level);
    UpgradeLevelPurchaseResult { purchased: true, cost, level, balance: balance - cost, levels_map: next_levels, reason: None }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkUpgradePurchaseResult {
    pub purchases: u32,
    pub highest_tier: u32,
    pub top_name: Option<String>,
    pub top_id: Option<String>,
    pub top_family_id: Option<String>,
    pub levels_map: BTreeMap<String, f64>,
    pub currencies: BTreeMap<String, f64>,
}

/// Repeatedly purchases the best currently eligible node, preserving legacy ordering.
pub fn purchase_bulk_upgrade_nodes(
    nodes: &[UpgradeNode],
    levels_map: &BTreeMap<String, f64>,
    save: &UpgradeRuleSave,
    known_names: &BTreeMap<String, String>,
    balances: &BTreeMap<String, f64>,
    action: &str,
) -> BulkUpgradePurchaseResult {
    let mut next_levels = levels_map.clone();
    let mut currencies = balances.clone();
    let mut purchases = 0_u32;
    let mut highest_tier = 0_u32;
    let mut top_name: Option<String> = None;
    let mut top_id: Option<String> = None;
    let mut top_family_id: Option<String> = None;

    for _ in 0..5000 {
        let mut best: Option<(&UpgradeNode, f64, f64)> = None;
        for node in nodes {
            let level = next_levels.get(&node.id).copied().unwrap_or(0.0);
            if action == "buy" && level != 0.0 { continue; }
            if action == "upgrade" && level == 0.0 { continue; }
            if node.max_level > 0 && level >= node.max_level as f64 { continue; }
            if !can_unlock_upgrade(node, &next_levels, save, known_names).unlocked { continue; }
            let cost = get_upgrade_cost(node, level);
            let balance = currencies.get(&node.cost_currency).copied().unwrap_or(0.0);
            if balance < cost { continue; }
            let replace = match best {
                None => true,
                Some((best_node, _, best_cost)) => {
                    node.tier > best_node.tier
                        || (node.tier == best_node.tier && cost > best_cost)
                        || (node.tier == best_node.tier && cost == best_cost && node.id < best_node.id)
                }
            };
            if replace { best = Some((node, level, cost)); }
        }
        let Some((node, level, cost)) = best else { break; };
        let balance = currencies.entry(node.cost_currency.clone()).or_insert(0.0);
        *balance -= cost;
        next_levels.insert(node.id.clone(), level + 1.0);
        purchases += 1;
        if node.tier >= highest_tier {
            highest_tier = node.tier;
            top_name = Some(node.name.clone());
            top_id = Some(node.id.clone());
            top_family_id = Some(node.family_id.clone());
        }
    }
    BulkUpgradePurchaseResult {
        purchases, highest_tier, top_name, top_id, top_family_id,
        levels_map: next_levels, currencies,
    }
}
