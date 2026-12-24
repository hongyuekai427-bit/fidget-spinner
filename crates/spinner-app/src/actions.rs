//! Single purchases and choices. Each one asks spinner-core and applies the result.
//! `false` means nothing changed, so the UI can try an action on a copy to enable its button.

use crate::session::{from, number, Session, CONTENT};
use serde_json::{json, Value};
use spinner_core::engineering_rules::{purchase_calibration, select_tuning, unlock_tuning};
use spinner_core::equipment_manufacturing_rules::manufacture_equipment;
use spinner_core::equipment_rules::purchase_equipment_upgrade;
use spinner_core::evolution_manufacturing_rules::purchase_evolution;
use spinner_core::maintenance_rules::purchase_maintenance;
use spinner_core::material_manufacturing_rules::manufacture_material;
use spinner_core::prestige_rules::{perform_prestige_reset, purchase_prestige_upgrade, PrestigeTier};
use spinner_core::research_rules::purchase_research;
use spinner_core::selection_rules::{equip_item, select_material};
use spinner_core::upgrade_rules::{
    can_unlock_upgrade, purchase_upgrade_level, purchase_upgrade_tier_unlock, UpgradeNode, UpgradeRuleSave,
};
use std::collections::BTreeMap;

fn upgrade_context(save: &Value, key: &str) -> (UpgradeRuleSave, BTreeMap<String, f64>) {
    let mut rules: UpgradeRuleSave = from(save);
    rules.revolutions = number(&save["currencies"]["revolutions"]);
    (rules, from(&save[key]))
}

/// Why a part cannot be bought yet, in the core's own words.
pub fn lock_reason(save: &Value, key: &str, node: &Value) -> Option<String> {
    let (rules, levels) = upgrade_context(save, key);
    let table = if key == "bearingUpgrades" { "bearingUpgrades" } else { "bodyUpgrades" };
    let names: BTreeMap<String, String> = CONTENT.raw[table].as_array().into_iter().flatten()
        .filter_map(|n| Some((n["id"].as_str()?.to_owned(), n["name"].as_str()?.to_owned())))
        .collect();
    let result = can_unlock_upgrade(&from(node), &levels, &rules, &names);
    let cost = result.rev_unlock_cost.map_or_else(String::new, |c| format!(" ({c} REV)"));
    result.reason.map(|reason| format!("{reason}{cost}"))
}

pub fn unlock_tier(save: &mut Value, key: &str, node: &Value) -> bool {
    let (rules, levels) = upgrade_context(save, key);
    let node: UpgradeNode = from(node);
    let r = purchase_upgrade_tier_unlock(&node, &levels, &rules, &BTreeMap::new());
    if r.purchased {
        save["currencies"]["revolutions"] = json!(r.revolutions);
        save["unlockedTierIds"] = json!(r.unlocked_tier_ids);
    }
    r.purchased
}

pub fn buy_level(save: &mut Value, key: &str, node: &Value) -> bool {
    let (rules, levels) = upgrade_context(save, key);
    let currency = node["costCurrency"].as_str().unwrap_or("spinPoints").to_owned();
    let node: UpgradeNode = from(node);
    let balance = number(&save["currencies"][&currency]);
    let r = purchase_upgrade_level(&node, &levels, &rules, &BTreeMap::new(), balance);
    if r.purchased {
        save["currencies"][&currency] = json!(r.balance);
        save[key] = json!(r.levels_map);
    }
    r.purchased
}

pub fn make_equipment(save: &mut Value, node: &Value) -> bool {
    let r = manufacture_equipment(&from(node), &from(save));
    if r.purchased {
        save["currencies"] = json!(r.currencies);
        save["unlockedEquipment"] = json!(r.unlocked_equipment);
        for (slot, id) in &r.equipped {
            save["equipped"][slot] = json!(id);
        }
    }
    r.purchased
}

pub fn upgrade_equipment(save: &mut Value, node: &Value) -> bool {
    let mut context = save.clone();
    context["spinPoints"] = save["currencies"]["spinPoints"].clone();
    let r = purchase_equipment_upgrade(&from(node), &from(&context));
    if r.purchased {
        save["currencies"]["spinPoints"] = json!(r.spin_points);
        save["equipmentLevels"] = json!(r.equipment_levels);
    }
    r.purchased
}

pub fn equip(save: &mut Value, node: &Value) -> bool {
    let (id, slot) = (node["id"].as_str().unwrap_or(""), node["slot"].as_str().unwrap_or(""));
    save["equipped"][slot] != node["id"] && equip_item(save, id, slot)
}

pub fn make_material(save: &mut Value, node: &Value) -> bool {
    let r = manufacture_material(&from(node), &from(save));
    if r.purchased {
        save["currencies"] = json!(r.currencies);
        save["unlockedMaterials"] = json!(r.unlocked_materials);
        save["selectedMaterialId"] = json!(r.selected_material_id);
    }
    r.purchased
}

pub fn use_material(save: &mut Value, node: &Value) -> bool {
    save["selectedMaterialId"] != node["id"] && select_material(save, node["id"].as_str().unwrap_or(""))
}

pub fn evolve(save: &mut Value, node: &Value, now_ms: f64) -> bool {
    let id = node["id"].as_str().unwrap_or("");
    let nodes: Vec<_> = from(&CONTENT.raw["evolutions"]);
    let r = purchase_evolution(&nodes, &from(save), id, now_ms);
    if r.purchased {
        save["currencies"] = json!(r.currencies);
        save["evolutions"] = json!(r.evolutions);
        save["evolutionHistory"] = json!(r.evolution_history);
    }
    r.purchased
}

pub fn research(save: &mut Value, node: &Value) -> bool {
    let mut context = save.clone();
    context["researchData"] = save["currencies"]["researchData"].clone();
    let r = purchase_research(&from(node), &from(&context));
    if r.purchased {
        save["currencies"]["researchData"] = json!(r.save.research_data);
        save["research"] = json!(r.save.research);
    }
    r.purchased
}

pub fn prestige_upgrade(save: &mut Value, node: &Value) -> bool {
    let mut context = save.clone();
    context["prestigeTokens"] = save["currencies"]["prestigeTokens"].clone();
    let r = purchase_prestige_upgrade(&from(node), &from(&context));
    if r.purchased {
        save["currencies"]["prestigeTokens"] = json!(r.prestige_tokens);
        save["prestigeUpgrades"] = json!(r.prestige_upgrades);
    }
    r.purchased
}

pub fn calibrate(save: &mut Value, node: &Value) -> bool {
    let id = node["id"].as_str().unwrap_or("");
    let (base, growth, max) = (&node["baseCostRev"], &node["costGrowth"], &node["maxLevel"]);
    purchase_calibration(save, id, number(base), number(growth), number(max)).0
}

pub fn tuning(save: &mut Value, node: &Value) -> bool {
    let id = node["id"].as_str().unwrap_or("");
    if unlock_tuning(save, id, number(&node["unlockCostRev"]), node["requiresResearchId"].as_str()).0 {
        return true;
    }
    save["activeTuningId"] != node["id"] && select_tuning(save, id)
}

pub fn maintain(save: &mut Value) -> bool {
    purchase_maintenance(save).0
}

/// The tier a reset would reach, if the lifetime points requirement is met.
pub fn next_prestige(save: &Value) -> Option<&'static Value> {
    let wanted = number(&save["prestigeTier"]) + 1.0;
    CONTENT.raw["prestigeTiers"].as_array()?.iter().find(|t| number(&t["tier"]) == wanted)
}

pub fn ascend(game: &mut Session, now_ms: f64) -> bool {
    let Some(tier) = next_prestige(&game.save) else { return false };
    if number(&game.save["stats"]["lifetimeSpinPoints"]) < number(&tier["minLifetimeSpinPoints"]) {
        return false;
    }
    let tiers: Vec<PrestigeTier> = from(&CONTENT.raw["prestigeTiers"]);
    *game = Session::new(perform_prestige_reset(&game.save, &tiers, now_ms as u64));
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::new_save;

    #[test]
    fn a_first_part_is_buyable_and_locks_use_names() {
        let mut save = new_save(1.0);
        let parts = CONTENT.raw["bearingUpgrades"].as_array().expect("list");
        let reason = lock_reason(&save, "bearingUpgrades", &parts[1]).expect("second part is locked");
        assert!(reason.contains(parts[0]["name"].as_str().expect("name")), "{reason}");
        save["currencies"]["spinPoints"] = json!(26.8);
        assert!(buy_level(&mut save, "bearingUpgrades", &parts[0]));
    }

    #[test]
    fn every_action_kind_can_succeed_and_never_overdraws() {
        let mut save = new_save(1.0);
        for key in ["spinPoints", "researchData", "materials", "revolutions", "prestigeTokens"] {
            save["currencies"][key] = json!(1e9);
        }
        save["bearingCondition"] = json!(50);
        let first = |key: &str, save: &mut Value, act: &dyn Fn(&mut Value, &Value) -> bool| {
            let list = CONTENT.raw[key].as_array().expect("list");
            assert!(list.iter().any(|node| act(save, node)), "{key}");
        };
        first("bearingUpgrades", &mut save, &|s, n| buy_level(s, "bearingUpgrades", n));
        first("materials", &mut save, &make_material);
        first("equipment", &mut save, &make_equipment);
        first("equipment", &mut save, &upgrade_equipment);
        first("research", &mut save, &research);
        first("calibrations", &mut save, &calibrate);
        first("tunings", &mut save, &tuning);
        save["bearingUpgrades"] = json!({"x": 500});
        save["bodyUpgrades"] = json!({"y": 500});
        first("evolutions", &mut save, &|s, n| evolve(s, n, 2.0));
        assert!(maintain(&mut save));
        let currencies = save["currencies"].as_object().expect("currencies");
        assert!(currencies.values().all(|v| number(v) >= 0.0));

        let mut game = Session::new(save);
        assert!(!ascend(&mut game, 3.0), "points requirement not met yet");
        game.save["stats"]["lifetimeSpinPoints"] = json!(1e15);
        assert!(ascend(&mut game, 3.0));
        assert_eq!(number(&game.save["prestigeTier"]), 1.0);
    }
}
