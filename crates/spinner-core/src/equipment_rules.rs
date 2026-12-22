//! Individual equipment upgrade pricing, eligibility, and purchase rules.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentUpgradeNode {
    pub id: String,
    pub max_upgrade_level: f64,
    pub upgrade_base_cost: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentUpgradeSave {
    pub spin_points: f64,
    #[serde(default)]
    pub unlocked_equipment: Vec<String>,
    #[serde(default)]
    pub equipment_levels: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentUpgradeEligibility {
    pub unlocked: bool,
    pub maxed: bool,
    pub affordable: bool,
    pub cost: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentUpgradePurchase {
    pub purchased: bool,
    pub spin_points: f64,
    pub equipment_levels: BTreeMap<String, f64>,
    pub eligibility: EquipmentUpgradeEligibility,
}

fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

/// Mirrors getEquipmentUpgradeCost(baseCost, currentLevel).
pub fn get_equipment_upgrade_cost(base_cost: f64, current_level: f64) -> f64 {
    js_round(base_cost * 1.85_f64.powf(current_level))
}

/// Mirrors the EquipmentPanel's individual upgrade eligibility conditions.
pub fn can_upgrade_equipment(
    node: &EquipmentUpgradeNode,
    save: &EquipmentUpgradeSave,
) -> EquipmentUpgradeEligibility {
    let level = save.equipment_levels.get(&node.id).copied().unwrap_or(0.0);
    let cost = get_equipment_upgrade_cost(node.upgrade_base_cost, level);
    let unlocked = save.unlocked_equipment.iter().any(|id| id == &node.id);
    let maxed = level >= node.max_upgrade_level;
    let affordable = save.spin_points >= cost;
    let reason = if !unlocked {
        Some("Equipment not manufactured".to_owned())
    } else if maxed {
        Some("Maxed".to_owned())
    } else if !affordable {
        Some("Insufficient Spin Points".to_owned())
    } else {
        None
    };
    EquipmentUpgradeEligibility { unlocked, maxed, affordable, cost, reason }
}

/// Individual purchase only. A failed purchase leaves all supplied save data unchanged.
pub fn purchase_equipment_upgrade(
    node: &EquipmentUpgradeNode,
    save: &EquipmentUpgradeSave,
) -> EquipmentUpgradePurchase {
    let eligibility = can_upgrade_equipment(node, save);
    if !eligibility.unlocked || eligibility.maxed || !eligibility.affordable {
        return EquipmentUpgradePurchase {
            purchased: false,
            spin_points: save.spin_points,
            equipment_levels: save.equipment_levels.clone(),
            eligibility,
        };
    }
    let level = save.equipment_levels.get(&node.id).copied().unwrap_or(0.0);
    let mut equipment_levels = save.equipment_levels.clone();
    equipment_levels.insert(node.id.clone(), level + 1.0);
    EquipmentUpgradePurchase {
        purchased: true,
        spin_points: save.spin_points - eligibility.cost,
        equipment_levels,
        eligibility: EquipmentUpgradeEligibility {
            unlocked: true,
            maxed: level + 1.0 >= node.max_upgrade_level,
            affordable: save.spin_points - eligibility.cost
                >= get_equipment_upgrade_cost(node.upgrade_base_cost, level + 1.0),
            cost: get_equipment_upgrade_cost(node.upgrade_base_cost, level + 1.0),
            reason: if level + 1.0 >= node.max_upgrade_level {
                Some("Maxed".to_owned())
            } else if save.spin_points - eligibility.cost
                < get_equipment_upgrade_cost(node.upgrade_base_cost, level + 1.0) {
                Some("Insufficient Spin Points".to_owned())
            } else {
                None
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node() -> EquipmentUpgradeNode {
        EquipmentUpgradeNode { id: "eq_br_precision".into(), max_upgrade_level: 5.0, upgrade_base_cost: 120.0 }
    }

    #[test]
    fn cost_uses_exponential_growth_and_javascript_rounding() {
        assert_eq!(get_equipment_upgrade_cost(120.0, 0.0), 120.0);
        assert_eq!(get_equipment_upgrade_cost(120.0, 1.0), 222.0);
        assert_eq!(get_equipment_upgrade_cost(120.0, 2.0), 411.0);
    }

    #[test]
    fn unowned_equipment_cannot_be_upgraded_even_if_affordable() {
        let result = can_upgrade_equipment(&node(), &EquipmentUpgradeSave {
            spin_points: 10000.0, ..Default::default()
        });
        assert!(!result.unlocked);
        assert_eq!(result.reason.as_deref(), Some("Equipment not manufactured"));
    }

    #[test]
    fn max_level_is_not_upgradeable() {
        let n = node();
        let save = EquipmentUpgradeSave {
            spin_points: 10000.0,
            unlocked_equipment: vec![n.id.clone()],
            equipment_levels: BTreeMap::from([(n.id.clone(), n.max_upgrade_level)]),
        };
        let result = can_upgrade_equipment(&n, &save);
        assert!(result.maxed);
        assert_eq!(result.reason.as_deref(), Some("Maxed"));
    }

    #[test]
    fn individual_purchase_deducts_spin_points_and_increments_one_level() {
        let n = node();
        let save = EquipmentUpgradeSave {
            spin_points: 120.0,
            unlocked_equipment: vec![n.id.clone()],
            equipment_levels: BTreeMap::new(),
        };
        let result = purchase_equipment_upgrade(&n, &save);
        assert!(result.purchased);
        assert_eq!(result.spin_points, 0.0);
        assert_eq!(result.equipment_levels.get(&n.id), Some(&1.0));
        assert_eq!(save.spin_points, 120.0);
        assert!(result.eligibility.affordable == false);
    }

    #[test]
    fn unaffordable_purchase_is_a_no_op() {
        let n = node();
        let save = EquipmentUpgradeSave {
            spin_points: 119.0,
            unlocked_equipment: vec![n.id.clone()],
            equipment_levels: BTreeMap::new(),
        };
        let result = purchase_equipment_upgrade(&n, &save);
        assert!(!result.purchased);
        assert_eq!(result.spin_points, 119.0);
        assert!(result.equipment_levels.is_empty());
    }
}
