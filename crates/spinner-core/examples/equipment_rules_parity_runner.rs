use serde::Deserialize;
use serde_json::json;
use spinner_core::equipment_rules::{can_upgrade_equipment, get_equipment_upgrade_cost, purchase_equipment_upgrade, EquipmentUpgradeNode, EquipmentUpgradeSave};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request { node: EquipmentUpgradeNode, save: EquipmentUpgradeSave, cost_levels: Vec<f64> }

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error":e.to_string()})); continue; }
        };
        println!("{}", json!({
            "costs": request.cost_levels.iter().map(|level| get_equipment_upgrade_cost(request.node.upgrade_base_cost, *level)).collect::<Vec<_>>(),
            "eligibility": can_upgrade_equipment(&request.node, &request.save),
            "purchase": purchase_equipment_upgrade(&request.node, &request.save),
        }));
    }
}
