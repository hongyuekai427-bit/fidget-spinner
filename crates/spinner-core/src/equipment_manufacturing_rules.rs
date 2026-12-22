//! Equipment manufacturing eligibility and individual purchase rules.
//! Rarity/slot manufacturing requirements mirror src/game/data/engineering.ts.

use crate::{Currencies, CurrencyKey};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentManufacturingNode {
    pub id: String,
    pub name: String,
    pub slot: String,
    pub rarity: String,
    pub unlock_cost: f64,
    pub cost_currency: CurrencyKey,
    pub min_prestige: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentManufacturingSave {
    pub currencies: Currencies,
    pub prestige_tier: u32,
    #[serde(default)]
    pub research: Vec<String>,
    #[serde(default)]
    pub unlocked_equipment: Vec<String>,
    #[serde(default)]
    pub equipped: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentManufacturingRequirements {
    pub rev_cost: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub research_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentManufacturingEligibility {
    pub already_unlocked: bool,
    pub prestige_allowed: bool,
    pub research_allowed: bool,
    pub affordable_currency: bool,
    pub affordable_revolutions: bool,
    pub can_manufacture: bool,
    pub requirements: EquipmentManufacturingRequirements,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentManufacturingPurchase {
    pub purchased: bool,
    pub currencies: Currencies,
    pub unlocked_equipment: Vec<String>,
    pub equipped: BTreeMap<String, String>,
    pub eligibility: EquipmentManufacturingEligibility,
}

pub fn get_equipment_manufacturing_requirements(
    rarity: &str,
    slot: &str,
) -> EquipmentManufacturingRequirements {
    let (rev_cost, research_id) = match rarity {
        "salvage" | "standard" => (0.0, None),
        "precision" => (60.0, None),
        "masterwork" => (240.0, match slot {
            "bearing" | "lubricant" => Some("res_tri_2"),
            "body" | "coating" => Some("res_met_2"),
            "outerWeights" | "armWeights" => Some("res_aer_2"),
            _ => None,
        }),
        "experimental" => (900.0, Some(match slot {
            "bearing" | "lubricant" => "res_tri_3",
            "body" | "coating" => "res_met_3",
            _ => "res_qnt_1",
        })),
        "singular" => (3200.0, Some(match slot {
            "bearing" => "res_tri_5",
            "body" => "res_met_5",
            _ => "res_qnt_3",
        })),
        _ => (0.0, None),
    };
    EquipmentManufacturingRequirements {
        rev_cost,
        research_id: research_id.map(str::to_owned),
    }
}

fn currency_value(currencies: &Currencies, key: CurrencyKey) -> f64 {
    match key {
        CurrencyKey::SpinPoints => currencies.spin_points,
        CurrencyKey::ResearchData => currencies.research_data,
        CurrencyKey::Materials => currencies.materials,
        CurrencyKey::Revolutions => currencies.revolutions,
        CurrencyKey::PrestigeTokens => currencies.prestige_tokens,
    }
}

fn deduct_currency(currencies: &mut Currencies, key: CurrencyKey, amount: f64) {
    match key {
        CurrencyKey::SpinPoints => currencies.spin_points -= amount,
        CurrencyKey::ResearchData => currencies.research_data -= amount,
        CurrencyKey::Materials => currencies.materials -= amount,
        CurrencyKey::Revolutions => currencies.revolutions -= amount,
        CurrencyKey::PrestigeTokens => currencies.prestige_tokens -= amount,
    }
}

pub fn can_manufacture_equipment(
    node: &EquipmentManufacturingNode,
    save: &EquipmentManufacturingSave,
) -> EquipmentManufacturingEligibility {
    let requirements = get_equipment_manufacturing_requirements(&node.rarity, &node.slot);
    let already_unlocked = save.unlocked_equipment.iter().any(|id| id == &node.id);
    let prestige_allowed = node.min_prestige.map(|tier| tier == 0 || save.prestige_tier >= tier).unwrap_or(true);
    let research_allowed = requirements.research_id.as_ref()
        .map(|id| save.research.iter().any(|owned| owned == id))
        .unwrap_or(true);
    let affordable_currency = currency_value(&save.currencies, node.cost_currency) >= node.unlock_cost;
    let affordable_revolutions = save.currencies.revolutions >= requirements.rev_cost;
    let can_manufacture = !already_unlocked && prestige_allowed && research_allowed
        && affordable_currency && affordable_revolutions;
    EquipmentManufacturingEligibility {
        already_unlocked,
        prestige_allowed,
        research_allowed,
        affordable_currency,
        affordable_revolutions,
        can_manufacture,
        requirements,
    }
}

/// Mirrors handleUnlockEquipment: deduct costs, unlock, then equip in the item's slot.
pub fn manufacture_equipment(
    node: &EquipmentManufacturingNode,
    save: &EquipmentManufacturingSave,
) -> EquipmentManufacturingPurchase {
    let eligibility = can_manufacture_equipment(node, save);
    if !eligibility.can_manufacture {
        return EquipmentManufacturingPurchase {
            purchased: false,
            currencies: save.currencies.clone(),
            unlocked_equipment: save.unlocked_equipment.clone(),
            equipped: save.equipped.clone(),
            eligibility,
        };
    }
    let mut currencies = save.currencies.clone();
    deduct_currency(&mut currencies, node.cost_currency, node.unlock_cost);
    deduct_currency(&mut currencies, CurrencyKey::Revolutions, eligibility.requirements.rev_cost);
    let mut unlocked_equipment = save.unlocked_equipment.clone();
    unlocked_equipment.push(node.id.clone());
    let mut equipped = save.equipped.clone();
    equipped.insert(node.slot.clone(), node.id.clone());
    EquipmentManufacturingPurchase {
        purchased: true,
        currencies,
        unlocked_equipment,
        equipped,
        eligibility,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(rarity: &str, slot: &str) -> EquipmentManufacturingNode {
        EquipmentManufacturingNode {
            id: "eq_test".into(), name: "Test".into(), slot: slot.into(),
            rarity: rarity.into(), unlock_cost: 100.0, cost_currency: CurrencyKey::Materials,
            min_prestige: None,
        }
    }

    #[test]
    fn manufacturing_requirements_match_each_rarity_family() {
        assert_eq!(get_equipment_manufacturing_requirements("salvage", "bearing").rev_cost, 0.0);
        assert_eq!(get_equipment_manufacturing_requirements("standard", "bearing").rev_cost, 0.0);
        assert_eq!(get_equipment_manufacturing_requirements("precision", "bearing").rev_cost, 60.0);
        assert_eq!(get_equipment_manufacturing_requirements("masterwork", "bearing").research_id.as_deref(), Some("res_tri_2"));
        assert_eq!(get_equipment_manufacturing_requirements("experimental", "body").research_id.as_deref(), Some("res_met_3"));
        assert_eq!(get_equipment_manufacturing_requirements("singular", "body").research_id.as_deref(), Some("res_met_5"));
        assert_eq!(get_equipment_manufacturing_requirements("masterwork", "accessory").research_id, None);
    }

    #[test]
    fn purchase_deducts_both_currencies_unlocks_and_equips() {
        let n = node("precision", "bearing");
        let mut currencies = Currencies::default();
        currencies.materials = 100.0;
        currencies.revolutions = 60.0;
        let save = EquipmentManufacturingSave { currencies, ..Default::default() };
        let result = manufacture_equipment(&n, &save);
        assert!(result.purchased);
        assert_eq!(result.currencies.materials, 0.0);
        assert_eq!(result.currencies.revolutions, 0.0);
        assert_eq!(result.unlocked_equipment, vec!["eq_test"]);
        assert_eq!(result.equipped.get("bearing").map(String::as_str), Some("eq_test"));
        assert_eq!(save.currencies.materials, 100.0);
    }

    #[test]
    fn research_gate_and_prestige_gate_block_manufacturing() {
        let mut n = node("masterwork", "bearing");
        n.min_prestige = Some(2);
        let mut currencies = Currencies::default();
        currencies.materials = 10000.0;
        currencies.revolutions = 10000.0;
        let save = EquipmentManufacturingSave { currencies, ..Default::default() };
        let result = can_manufacture_equipment(&n, &save);
        assert!(!result.prestige_allowed);
        assert!(!result.research_allowed);
        assert!(!result.can_manufacture);
    }

    #[test]
    fn already_unlocked_item_is_not_manufactured_twice() {
        let n = node("standard", "body");
        let mut currencies = Currencies::default();
        currencies.materials = 100.0;
        let save = EquipmentManufacturingSave {
            currencies, unlocked_equipment: vec![n.id.clone()], ..Default::default()
        };
        let result = manufacture_equipment(&n, &save);
        assert!(!result.purchased);
        assert_eq!(result.unlocked_equipment.len(), 1);
        assert_eq!(result.currencies.materials, 100.0);
    }
}
