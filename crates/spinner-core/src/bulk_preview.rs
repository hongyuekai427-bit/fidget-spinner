//! Bulk equipment upgrading and the Buy All / Upgrade All preview counts,
//! mirroring buyAllEquipmentHighestTierFirst('upgrade') and previewBulkCounts in physics.ts.

use crate::equipment_manufacturing_rules::{
    buy_all_equipment_highest_tier_first, EquipmentManufacturingNode, EquipmentManufacturingSave,
};
use crate::equipment_rules::get_equipment_upgrade_cost;
use crate::evolution_manufacturing_rules::{
    buy_all_evolutions_highest_tier_first, EvolutionManufacturingNode, EvolutionManufacturingSave,
};
use crate::material_manufacturing_rules::{
    buy_all_materials_highest_tier_first, MaterialManufacturingNode, MaterialManufacturingSave,
};
use crate::upgrade_rules::{purchase_bulk_upgrade_nodes, UpgradeNode, UpgradeRuleSave};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentLevelNode {
    pub id: String,
    pub slot: String,
    pub name: String,
    pub quality: f64,
    pub upgrade_base_cost: f64,
    pub max_upgrade_level: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkEquipmentUpgradeResult {
    pub purchases: u32,
    pub highest_tier: f64,
    pub top_name: Option<String>,
}

/// Repeatedly upgrades the best affordable owned item, changing `save` in place.
pub fn upgrade_all_equipment_highest_tier_first(
    nodes: &[EquipmentLevelNode],
    save: &mut Value,
) -> BulkEquipmentUpgradeResult {
    let mut result = BulkEquipmentUpgradeResult { purchases: 0, highest_tier: 0.0, top_name: None };
    for _ in 0..5000 {
        let points = save["currencies"]["spinPoints"].as_f64().unwrap_or(0.0);
        let mut best: Option<(&EquipmentLevelNode, f64, f64, bool)> = None;
        for item in nodes {
            let owned = save["unlockedEquipment"].as_array()
                .is_some_and(|ids| ids.iter().any(|v| v == item.id.as_str()));
            if !owned { continue; }
            let level = save["equipmentLevels"][&item.id].as_f64().unwrap_or(0.0);
            if level >= item.max_upgrade_level { continue; }
            let cost = get_equipment_upgrade_cost(item.upgrade_base_cost, level);
            if points < cost { continue; }
            let equipped = save["equipped"][&item.slot] == item.id.as_str();
            let better = best.map_or(true, |(current, _, _, current_equipped)| {
                item.quality > current.quality
                    || (item.quality == current.quality && equipped && !current_equipped)
                    || (item.quality == current.quality && equipped == current_equipped
                        && item.upgrade_base_cost > current.upgrade_base_cost)
            });
            if better { best = Some((item, level, cost, equipped)); }
        }
        let Some((item, level, cost, _)) = best else { break };
        save["currencies"]["spinPoints"] = json!(points - cost);
        save["equipmentLevels"][&item.id] = json!(level + 1.0);
        result.purchases += 1;
        if item.quality >= result.highest_tier {
            result.highest_tier = item.quality;
            result.top_name = Some(item.name.clone());
        }
    }
    result
}

fn decode<T: DeserializeOwned>(value: &Value, what: &str) -> Result<T, String> {
    T::deserialize(value).map_err(|error| format!("Invalid {what}: {error}"))
}

fn bulk_nodes(
    nodes: &[UpgradeNode],
    levels: &Value,
    rules: &UpgradeRuleSave,
    balances: &BTreeMap<String, f64>,
    action: &str,
) -> Result<usize, String> {
    let levels: BTreeMap<String, f64> = decode(levels, "upgrade levels")?;
    let result = purchase_bulk_upgrade_nodes(nodes, &levels, rules, &BTreeMap::new(), balances, action);
    Ok(result.purchases as usize)
}

/// Returns (buy count, upgrade count) for a tab without changing the save.
/// `catalog` holds `nodes` (bearings, body, evolution), `materials` (body) or `equipment`.
pub fn preview_bulk_counts(tab: &str, save: &Value, catalog: &Value) -> Result<(usize, usize), String> {
    if !save.is_object() {
        return Err("Save must be a JSON object".into());
    }
    match tab {
        "bearings" | "body" => {
            let nodes: Vec<UpgradeNode> = decode(&catalog["nodes"], "nodes")?;
            let key = if tab == "bearings" { "bearingUpgrades" } else { "bodyUpgrades" };
            let mut rules: UpgradeRuleSave = decode(save, "save")?;
            let mut balances: BTreeMap<String, f64> = decode(&save["currencies"], "currencies")?;
            rules.revolutions = balances.get("revolutions").copied().unwrap_or(0.0);
            let upgrade = bulk_nodes(&nodes, &save[key], &rules, &balances, "upgrade")?;
            let mut materials = 0;
            if tab == "body" {
                // Materials are bought first and share the same balances.
                let list: Vec<MaterialManufacturingNode> = decode(&catalog["materials"], "materials")?;
                let material_save: MaterialManufacturingSave = decode(save, "save")?;
                let bought = buy_all_materials_highest_tier_first(&list, &material_save);
                materials = bought.purchases;
                balances = decode(&json!(bought.currencies), "currencies")?;
                rules.revolutions = balances.get("revolutions").copied().unwrap_or(0.0);
            }
            let buy = materials + bulk_nodes(&nodes, &save[key], &rules, &balances, "buy")?;
            Ok((buy, upgrade))
        }
        "equipment" => {
            let buy_nodes: Vec<EquipmentManufacturingNode> = decode(&catalog["equipment"], "equipment")?;
            let buy_save: EquipmentManufacturingSave = decode(save, "save")?;
            let buy = buy_all_equipment_highest_tier_first(&buy_nodes, &buy_save).purchases;
            let level_nodes: Vec<EquipmentLevelNode> = decode(&catalog["equipment"], "equipment")?;
            let upgrade = upgrade_all_equipment_highest_tier_first(&level_nodes, &mut save.clone());
            Ok((buy, upgrade.purchases as usize))
        }
        "evolution" => {
            let nodes: Vec<EvolutionManufacturingNode> = decode(&catalog["nodes"], "nodes")?;
            let evolution_save: EvolutionManufacturingSave = decode(save, "save")?;
            let count = |action| {
                buy_all_evolutions_highest_tier_first(&nodes, &evolution_save, action, 0.0).purchases
            };
            Ok((count("buy"), count("upgrade")))
        }
        other => Err(format!("Unknown tab: {other}")),
    }
}
