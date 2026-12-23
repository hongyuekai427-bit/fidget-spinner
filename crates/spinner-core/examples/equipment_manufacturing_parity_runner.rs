use serde::Deserialize;
use serde_json::json;
use spinner_core::equipment_manufacturing_rules::{can_manufacture_equipment, get_equipment_manufacturing_requirements, manufacture_equipment, EquipmentManufacturingNode, EquipmentManufacturingSave};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request { node: EquipmentManufacturingNode, save: EquipmentManufacturingSave }

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error":e.to_string()})); continue; }
        };
        println!("{}", json!({
            "requirements": get_equipment_manufacturing_requirements(&request.node.rarity, &request.node.slot),
            "eligibility": can_manufacture_equipment(&request.node, &request.save),
            "purchase": manufacture_equipment(&request.node, &request.save),
        }));
    }
}
