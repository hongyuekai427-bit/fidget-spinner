//! Prestige upgrade pricing, eligibility, and individual purchase rules.
//! Definitions are supplied by the canonical TypeScript prestige-upgrade catalog.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeUpgradeNode {
    pub id: String,
    pub base_cost: f64,
    pub cost_growth: f64,
    pub max_level: f64,
    pub min_prestige_tier: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeUpgradeSave {
    #[serde(default)]
    pub prestige_tier: f64,
    #[serde(default)]
    pub prestige_tokens: f64,
    #[serde(default)]
    pub prestige_upgrades: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeUpgradeEligibility {
    pub unlocked: bool,
    pub maxed: bool,
    pub affordable: bool,
    pub cost: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeUpgradePurchase {
    pub purchased: bool,
    pub prestige_tokens: f64,
    pub prestige_upgrades: BTreeMap<String, f64>,
    pub eligibility: PrestigeUpgradeEligibility,
}

fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

/// Mirrors Math.round(baseCost * Math.pow(costGrowth, currentLevel)).
pub fn get_prestige_upgrade_cost(node: &PrestigeUpgradeNode, current_level: f64) -> f64 {
    js_round(node.base_cost * node.cost_growth.powf(current_level))
}

/// Mirrors the validation order in App.tsx's handleBuyPrestigeUpgrade.
pub fn can_purchase_prestige_upgrade(
    node: &PrestigeUpgradeNode,
    save: &PrestigeUpgradeSave,
) -> PrestigeUpgradeEligibility {
    let level = save.prestige_upgrades.get(&node.id).copied().unwrap_or(0.0);
    let cost = get_prestige_upgrade_cost(node, level);
    if save.prestige_tier < node.min_prestige_tier {
        return PrestigeUpgradeEligibility {
            unlocked: false, maxed: false, affordable: false, cost,
            reason: Some(format!("Requires Prestige Tier {}", node.min_prestige_tier)),
        };
    }
    if level >= node.max_level {
        return PrestigeUpgradeEligibility {
            unlocked: true, maxed: true, affordable: false, cost, reason: Some("Maxed".to_owned()),
        };
    }
    if save.prestige_tokens < cost {
        return PrestigeUpgradeEligibility {
            unlocked: true, maxed: false, affordable: false, cost,
            reason: Some("Insufficient Prestige Tokens".to_owned()),
        };
    }
    PrestigeUpgradeEligibility { unlocked: true, maxed: false, affordable: true, cost, reason: None }
}

/// Individual purchase only. Failed purchases are exact no-ops.
pub fn purchase_prestige_upgrade(
    node: &PrestigeUpgradeNode,
    save: &PrestigeUpgradeSave,
) -> PrestigeUpgradePurchase {
    let eligibility = can_purchase_prestige_upgrade(node, save);
    if !eligibility.unlocked || eligibility.maxed || !eligibility.affordable {
        return PrestigeUpgradePurchase {
            purchased: false,
            prestige_tokens: save.prestige_tokens,
            prestige_upgrades: save.prestige_upgrades.clone(),
            eligibility,
        };
    }
    let level = save.prestige_upgrades.get(&node.id).copied().unwrap_or(0.0);
    let mut prestige_upgrades = save.prestige_upgrades.clone();
    prestige_upgrades.insert(node.id.clone(), level + 1.0);
    PrestigeUpgradePurchase {
        purchased: true,
        prestige_tokens: save.prestige_tokens - eligibility.cost,
        prestige_upgrades,
        eligibility: can_purchase_prestige_upgrade(
            node,
            &PrestigeUpgradeSave {
                prestige_tier: save.prestige_tier,
                prestige_tokens: save.prestige_tokens - eligibility.cost,
                prestige_upgrades: {
                    let mut levels = save.prestige_upgrades.clone();
                    levels.insert(node.id.clone(), level + 1.0);
                    levels
                },
            },
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node() -> PrestigeUpgradeNode {
        PrestigeUpgradeNode {
            id: "pr_friction".into(), base_cost: 1.0, cost_growth: 1.8,
            max_level: 10.0, min_prestige_tier: 1.0,
        }
    }

    #[test]
    fn exponential_cost_uses_javascript_rounding() {
        let n = node();
        assert_eq!(get_prestige_upgrade_cost(&n, 0.0), 1.0);
        assert_eq!(get_prestige_upgrade_cost(&n, 1.0), 2.0);
        assert_eq!(get_prestige_upgrade_cost(&n, 2.0), 3.0);
        assert_eq!(get_prestige_upgrade_cost(&n, 3.0), 6.0);
    }

    #[test]
    fn tier_gate_precedes_max_level_and_affordability() {
        let n = node();
        let save = PrestigeUpgradeSave { prestige_tier: 0.0, prestige_tokens: 0.0,
            prestige_upgrades: BTreeMap::from([(n.id.clone(), 10.0)]) };
        let result = can_purchase_prestige_upgrade(&n, &save);
        assert_eq!(result.reason.as_deref(), Some("Requires Prestige Tier 1"));
    }

    #[test]
    fn max_level_precedes_affordability() {
        let n = node();
        let save = PrestigeUpgradeSave { prestige_tier: 1.0, prestige_tokens: 0.0,
            prestige_upgrades: BTreeMap::from([(n.id.clone(), 10.0)]) };
        let result = can_purchase_prestige_upgrade(&n, &save);
        assert!(result.maxed);
        assert_eq!(result.reason.as_deref(), Some("Maxed"));
    }

    #[test]
    fn individual_purchase_deducts_tokens_and_increments_one_level() {
        let n = node();
        let save = PrestigeUpgradeSave { prestige_tier: 1.0, prestige_tokens: 5.0,
            prestige_upgrades: BTreeMap::new() };
        let result = purchase_prestige_upgrade(&n, &save);
        assert!(result.purchased);
        assert_eq!(result.prestige_tokens, 4.0);
        assert_eq!(result.prestige_upgrades.get(&n.id), Some(&1.0));
        assert_eq!(save.prestige_tokens, 5.0);
    }

    #[test]
    fn unaffordable_purchase_is_a_no_op() {
        let n = node();
        let save = PrestigeUpgradeSave { prestige_tier: 1.0, prestige_tokens: 0.0,
            prestige_upgrades: BTreeMap::new() };
        let result = purchase_prestige_upgrade(&n, &save);
        assert!(!result.purchased);
        assert_eq!(result.prestige_tokens, 0.0);
        assert!(result.prestige_upgrades.is_empty());
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrestigeTier {
    pub tier: f64,
    pub token_reward_base: f64,
}

fn save_number(save: &Value, path: &[&str]) -> f64 {
    let mut current = save;
    for key in path {
        let Some(next) = current.get(*key) else { return 0.0; };
        current = next;
    }
    current.as_f64().unwrap_or(0.0)
}

/// Mirrors TypeScript computePrestigeReward using the canonical tier table.
pub fn compute_prestige_reward(save: &Value, tiers: &[PrestigeTier]) -> f64 {
    let current_tier = save_number(save, &["prestigeTier"]);
    let next_tier = tiers.iter().find(|tier| tier.tier == current_tier + 1.0);
    let base_reward = next_tier
        .map(|tier| tier.token_reward_base)
        .unwrap_or_else(|| 5.0_f64.max((current_tier * 12.0).floor()));
    let lifetime_spin_points = save_number(save, &["stats", "lifetimeSpinPoints"]);
    let lifetime_bonus = (1000.0_f64.max(lifetime_spin_points).log10() - 3.0).floor().max(0.0);
    (base_reward + lifetime_bonus).max(1.0)
}

/// Mirrors the TypeScript prestige reset. The timestamp is supplied by the host.
pub fn perform_prestige_reset(
    save: &Value,
    tiers: &[PrestigeTier],
    now_ms: u64,
) -> Value {
    let current_tier = save_number(save, &["prestigeTier"]);
    let next_tier = tiers.iter().find(|tier| tier.tier == current_tier + 1.0);
    let reward = compute_prestige_reward(save, tiers);

    let research_data = (save_number(save, &["currencies", "researchData"]) * 0.25).floor();
    let materials = (save_number(save, &["currencies", "materials"]) * 0.3).floor();
    let revolutions = save_number(save, &["currencies", "revolutions"]);
    let prestige_tokens = save_number(save, &["currencies", "prestigeTokens"]) + reward;
    let prestige_count = save_number(save, &["prestigeCount"]) + 1.0;
    let next_prestige_tier = next_tier.map(|tier| tier.tier).unwrap_or(current_tier);

    let mut next = save.clone();
    let Some(object) = next.as_object_mut() else { return next; };
    object.insert("currencies".to_owned(), json!({
        "spinPoints": 0,
        "researchData": research_data,
        "materials": materials,
        "revolutions": revolutions,
        "prestigeTokens": prestige_tokens,
    }));
    object.insert("bearingUpgrades".to_owned(), json!({}));
    object.insert("bodyUpgrades".to_owned(), json!({}));
    object.insert("unlockedTierIds".to_owned(), json!([]));
    object.insert("unlockedMaterials".to_owned(), json!(["plastic_abs"]));
    object.insert("selectedMaterialId".to_owned(), json!("plastic_abs"));
    object.insert("unlockedEquipment".to_owned(), json!([
        "eq_br_rusted", "eq_body_tri_cheap", "eq_aw_none", "eq_hub_plastic", "eq_ow_none",
        "eq_lube_grease", "eq_coat_raw", "eq_bal_none", "eq_stab_none", "eq_acc_none"
    ]));
    object.insert("equipmentLevels".to_owned(), json!({}));
    object.insert("equipped".to_owned(), json!({
        "bearing": "eq_br_rusted",
        "body": "eq_body_tri_cheap",
        "armWeights": "eq_aw_none",
        "centerHub": "eq_hub_plastic",
        "outerWeights": "eq_ow_none",
        "lubricant": "eq_lube_grease",
        "coating": "eq_coat_raw",
        "balanceSystem": "eq_bal_none",
        "stabilizer": "eq_stab_none",
        "accessory": "eq_acc_none"
    }));
    object.insert("prestigeCount".to_owned(), json!(prestige_count));
    object.insert("prestigeTier".to_owned(), json!(next_prestige_tier));
    object.insert("bearingCondition".to_owned(), json!(95));
    object.insert("mechanicalCondition".to_owned(), json!(98));
    object.insert("savedAt".to_owned(), json!(now_ms));
    next
}
