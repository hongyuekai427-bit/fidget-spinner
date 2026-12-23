use serde::Deserialize;
use serde_json::json;
use spinner_core::material_manufacturing_rules::{can_manufacture_material, get_material_manufacturing_requirements, manufacture_material, MaterialManufacturingNode, MaterialManufacturingSave};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request { node: MaterialManufacturingNode, save: MaterialManufacturingSave, requirement_tiers: Vec<u32> }

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error":e.to_string()})); continue; }
        };
        println!("{}", json!({
            "requirements": request.requirement_tiers.iter().map(|tier| get_material_manufacturing_requirements(*tier)).collect::<Vec<_>>(),
            "eligibility": can_manufacture_material(&request.node, &request.save),
            "purchase": manufacture_material(&request.node, &request.save),
        }));
    }
}
