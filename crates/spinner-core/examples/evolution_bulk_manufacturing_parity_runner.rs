use serde::Deserialize;
use serde_json::json;
use spinner_core::evolution_manufacturing_rules::{buy_all_evolutions_highest_tier_first, EvolutionManufacturingNode, EvolutionManufacturingSave};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request { nodes: Vec<EvolutionManufacturingNode>, save: EvolutionManufacturingSave, action: String, now_ms: f64 }

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error":e.to_string()})); continue; }
        };
        println!("{}", json!(buy_all_evolutions_highest_tier_first(&request.nodes, &request.save, &request.action, request.now_ms)));
    }
}
