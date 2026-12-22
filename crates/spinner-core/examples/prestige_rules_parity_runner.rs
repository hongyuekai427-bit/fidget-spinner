use serde::Deserialize;
use serde_json::json;
use spinner_core::prestige_rules::{can_purchase_prestige_upgrade, get_prestige_upgrade_cost, purchase_prestige_upgrade, PrestigeUpgradeNode, PrestigeUpgradeSave};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request { node: PrestigeUpgradeNode, save: PrestigeUpgradeSave, cost_levels: Vec<f64> }

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error": e.to_string()})); continue; }
        };
        println!("{}", json!({
            "costs": request.cost_levels.iter().map(|level| get_prestige_upgrade_cost(&request.node, *level)).collect::<Vec<_>>(),
            "eligibility": can_purchase_prestige_upgrade(&request.node, &request.save),
            "purchase": purchase_prestige_upgrade(&request.node, &request.save),
        }));
    }
}
