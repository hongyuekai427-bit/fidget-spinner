//! Individual material manufacturing rules mirrored from engineering.ts.

use crate::{Currencies, CurrencyKey};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialManufacturingNode {
    pub id: String,
    pub name: String,
    pub tier: u32,
    pub unlock_cost: f64,
    pub cost_currency: CurrencyKey,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialManufacturingSave {
    pub currencies: Currencies,
    #[serde(default)]
    pub research: Vec<String>,
    #[serde(default)]
    pub unlocked_materials: Vec<String>,
    #[serde(default)]
    pub selected_material_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialManufacturingRequirements {
    pub rev_cost: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub research_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialManufacturingEligibility {
    pub already_unlocked: bool,
    pub research_allowed: bool,
    pub affordable_currency: bool,
    pub affordable_revolutions: bool,
    pub can_manufacture: bool,
    pub requirements: MaterialManufacturingRequirements,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialManufacturingPurchase {
    pub purchased: bool,
    pub currencies: Currencies,
    pub unlocked_materials: Vec<String>,
    pub selected_material_id: String,
    pub eligibility: MaterialManufacturingEligibility,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkMaterialManufacturingResult {
    pub purchases: usize,
    pub highest_tier: u32,
    pub top_name: Option<String>,
    pub top_id: Option<String>,
    pub currencies: Currencies,
    pub unlocked_materials: Vec<String>,
    pub selected_material_id: String,
}

pub fn get_material_manufacturing_requirements(tier: u32) -> MaterialManufacturingRequirements {
    let (rev_cost, research_id) = match tier {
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
    };
    MaterialManufacturingRequirements { rev_cost, research_id: research_id.map(str::to_owned) }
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

pub fn can_manufacture_material(
    node: &MaterialManufacturingNode,
    save: &MaterialManufacturingSave,
) -> MaterialManufacturingEligibility {
    let requirements = get_material_manufacturing_requirements(node.tier);
    let already_unlocked = save.unlocked_materials.iter().any(|id| id == &node.id);
    let research_allowed = requirements.research_id.as_ref()
        .map(|id| save.research.iter().any(|owned| owned == id))
        .unwrap_or(true);
    let affordable_currency = currency_value(&save.currencies, node.cost_currency) >= node.unlock_cost;
    let affordable_revolutions = save.currencies.revolutions >= requirements.rev_cost;
    let can_manufacture = !already_unlocked && research_allowed
        && affordable_currency && affordable_revolutions;
    MaterialManufacturingEligibility {
        already_unlocked, research_allowed, affordable_currency, affordable_revolutions,
        can_manufacture, requirements,
    }
}

/// Mirrors handleUnlockMaterial: charge both currencies, unlock and select the material.
pub fn manufacture_material(
    node: &MaterialManufacturingNode,
    save: &MaterialManufacturingSave,
) -> MaterialManufacturingPurchase {
    let eligibility = can_manufacture_material(node, save);
    if !eligibility.can_manufacture {
        return MaterialManufacturingPurchase {
            purchased: false,
            currencies: save.currencies.clone(),
            unlocked_materials: save.unlocked_materials.clone(),
            selected_material_id: save.selected_material_id.clone(),
            eligibility,
        };
    }
    let mut currencies = save.currencies.clone();
    deduct_currency(&mut currencies, node.cost_currency, node.unlock_cost);
    deduct_currency(&mut currencies, CurrencyKey::Revolutions, eligibility.requirements.rev_cost);
    let mut unlocked_materials = save.unlocked_materials.clone();
    unlocked_materials.push(node.id.clone());
    MaterialManufacturingPurchase {
        purchased: true,
        currencies,
        unlocked_materials,
        selected_material_id: node.id.clone(),
        eligibility,
    }
}


/// Buys every eligible material in descending tier, then descending unlock-cost order.
/// Each successful purchase consumes the shared balances before the next candidate is checked.
pub fn buy_all_materials_highest_tier_first(
    nodes: &[MaterialManufacturingNode],
    save: &MaterialManufacturingSave,
) -> BulkMaterialManufacturingResult {
    let mut ordered = nodes.to_vec();
    ordered.sort_by(|a, b| b.tier.cmp(&a.tier).then_with(|| b.unlock_cost.total_cmp(&a.unlock_cost)));

    let mut state = save.clone();
    let mut purchases = 0usize;
    let mut highest_tier = 0u32;
    let mut top_name = None;
    let mut top_id = None;

    for node in ordered {
        let purchase = manufacture_material(&node, &state);
        if !purchase.purchased {
            continue;
        }
        state.currencies = purchase.currencies;
        state.unlocked_materials = purchase.unlocked_materials;
        purchases += 1;
        if node.tier > highest_tier {
            highest_tier = node.tier;
            top_name = Some(node.name.clone());
            top_id = Some(node.id.clone());
            state.selected_material_id = node.id;
        }
    }

    BulkMaterialManufacturingResult {
        purchases,
        highest_tier,
        top_name,
        top_id,
        currencies: state.currencies,
        unlocked_materials: state.unlocked_materials,
        selected_material_id: state.selected_material_id,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(tier: u32) -> MaterialManufacturingNode {
        MaterialManufacturingNode {
            id: format!("mat_t{tier}"), name: format!("Material Tier {tier}"), tier, unlock_cost: 100.0,
            cost_currency: CurrencyKey::SpinPoints,
        }
    }

    #[test]
    fn tier_requirements_match_all_canonical_tiers_and_fallback() {
        let expected = [
            (1, 0.0, None), (2, 0.0, None), (3, 0.0, None), (4, 40.0, None),
            (5, 90.0, None), (6, 180.0, None), (7, 360.0, Some("res_met_2")),
            (8, 700.0, Some("res_met_3")), (9, 1300.0, Some("res_met_3")),
            (10, 2200.0, Some("res_met_4")), (11, 3800.0, Some("res_met_5")),
            (12, 6500.0, Some("res_met_5")), (99, 6500.0, Some("res_met_5")),
        ];
        for (tier, rev, research) in expected {
            let actual = get_material_manufacturing_requirements(tier);
            assert_eq!(actual.rev_cost, rev);
            assert_eq!(actual.research_id.as_deref(), research);
        }
    }

    #[test]
    fn purchase_charges_material_currency_and_revolutions_then_selects() {
        let n = node(4);
        let mut currencies = Currencies::default();
        currencies.spin_points = 100.0;
        currencies.revolutions = 40.0;
        let save = MaterialManufacturingSave { currencies, ..Default::default() };
        let result = manufacture_material(&n, &save);
        assert!(result.purchased);
        assert_eq!(result.currencies.spin_points, 0.0);
        assert_eq!(result.currencies.revolutions, 0.0);
        assert_eq!(result.unlocked_materials, vec![n.id.clone()]);
        assert_eq!(result.selected_material_id, n.id);
        assert_eq!(save.currencies.spin_points, 100.0);
    }

    #[test]
    fn research_and_revolution_gates_are_independent() {
        let n = node(7);
        let mut currencies = Currencies::default();
        currencies.spin_points = 1000.0;
        currencies.revolutions = 1000.0;
        let save = MaterialManufacturingSave { currencies, ..Default::default() };
        let result = can_manufacture_material(&n, &save);
        assert!(!result.research_allowed);
        assert!(result.affordable_revolutions);
        assert!(!result.can_manufacture);
    }

    #[test]
    fn insufficient_currency_or_revolutions_blocks_purchase() {
        let n = node(4);
        let mut currencies = Currencies::default();
        currencies.spin_points = 99.0;
        currencies.revolutions = 39.0;
        let save = MaterialManufacturingSave { currencies, ..Default::default() };
        let result = can_manufacture_material(&n, &save);
        assert!(!result.affordable_currency);
        assert!(!result.affordable_revolutions);
        assert!(!manufacture_material(&n, &save).purchased);
    }


    #[test]
    fn bulk_purchase_spends_shared_balances_and_selects_highest_tier() {
        let nodes = vec![
            MaterialManufacturingNode { id: "low".into(), name: "Low".into(), tier: 4, unlock_cost: 40.0, cost_currency: CurrencyKey::SpinPoints },
            MaterialManufacturingNode { id: "high".into(), name: "High".into(), tier: 5, unlock_cost: 70.0, cost_currency: CurrencyKey::SpinPoints },
            MaterialManufacturingNode { id: "blocked".into(), name: "Blocked".into(), tier: 6, unlock_cost: 20.0, cost_currency: CurrencyKey::SpinPoints },
        ];
        let mut currencies = Currencies::default();
        currencies.spin_points = 100.0;
        currencies.revolutions = 130.0;
        let save = MaterialManufacturingSave { currencies, ..Default::default() };
        let result = buy_all_materials_highest_tier_first(&nodes, &save);
        assert_eq!(result.purchases, 2);
        assert_eq!(result.unlocked_materials, vec!["high", "low"]);
        assert_eq!(result.selected_material_id, "high");
        assert_eq!(result.top_name.as_deref(), Some("High"));
        assert_eq!(result.currencies.spin_points, 0.0);
        assert_eq!(result.currencies.revolutions, 0.0);
        assert_eq!(save.unlocked_materials.len(), 0);
    }

    #[test]
    fn already_unlocked_material_cannot_be_manufactured_twice() {
        let n = node(1);
        let mut currencies = Currencies::default();
        currencies.spin_points = 1000.0;
        let save = MaterialManufacturingSave {
            currencies, unlocked_materials: vec![n.id.clone()],
            selected_material_id: "existing".into(), ..Default::default()
        };
        let result = manufacture_material(&n, &save);
        assert!(!result.purchased);
        assert_eq!(result.selected_material_id, "existing");
        assert_eq!(result.unlocked_materials.len(), 1);
    }
}
