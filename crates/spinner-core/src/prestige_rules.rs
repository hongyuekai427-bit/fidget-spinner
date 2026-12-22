//! Prestige upgrade pricing, eligibility, and individual purchase rules.
//! Definitions are supplied by the canonical TypeScript prestige-upgrade catalog.

use serde::{Deserialize, Serialize};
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
