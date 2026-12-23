use serde_json::{json, Value};
use spinner_core::engineering_rules::{purchase_calibration, unlock_tuning, select_tuning};
use std::io::{self, BufRead};

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.expect("read request");
        if line.trim().is_empty() { continue; }
        let response = std::panic::catch_unwind(|| {
            let request: Value = serde_json::from_str(&line).expect("decode request");
            let action = request["action"].as_str().unwrap_or("");
            let mut save = request["save"].clone();
            let result = match action {
                "calibration" => {
                    let (purchased, cost, level) = purchase_calibration(
                        &mut save,
                        request["id"].as_str().unwrap_or(""),
                        request["baseCostRev"].as_f64().unwrap_or(0.0),
                        request["costGrowth"].as_f64().unwrap_or(1.0),
                        request["maxLevel"].as_f64().unwrap_or(0.0),
                    );
                    json!({"purchased":purchased,"cost":cost,"level":level})
                }
                "unlockTuning" => {
                    let research = request["requiresResearchId"].as_str();
                    let (purchased, cost) = unlock_tuning(&mut save, request["id"].as_str().unwrap_or(""), request["cost"].as_f64().unwrap_or(0.0), research);
                    json!({"purchased":purchased,"cost":cost})
                }
                "selectTuning" => json!({"selected":select_tuning(&mut save, request["id"].as_str().unwrap_or(""))}),
                _ => json!({"error":"unknown engineering action"}),
            };
            json!({"result":result,"save":save})
        }).unwrap_or_else(|_| json!({"error":"engineering parity runner panicked"}));
        println!("{}", response);
    }
}
