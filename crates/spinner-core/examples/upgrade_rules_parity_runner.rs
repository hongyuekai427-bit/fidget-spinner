use serde::Deserialize;
use serde_json::{json, Value};
use spinner_core::upgrade_rules::{
    can_unlock_upgrade, get_tier_unlock_rev_cost, get_upgrade_cost,
    is_tier_node_unlocked, purchase_upgrade_tier_unlock, purchase_upgrade_level,
    purchase_bulk_upgrade_nodes, UpgradeNode, UpgradeRuleSave,
};
use std::collections::BTreeMap;
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    node: UpgradeNode,
    levels_map: BTreeMap<String, f64>,
    save: UpgradeRuleSave,
    known_names: BTreeMap<String, String>,
    cost_levels: Vec<f64>,
    purchase_balance: f64,
    #[serde(default)]
    bulk_nodes: Vec<UpgradeNode>,
    #[serde(default)]
    bulk_balances: BTreeMap<String, f64>,
    #[serde(default)]
    bulk_action: String,
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(line) => line, Err(error) => { eprintln!("{error}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(request) => request,
            Err(error) => { println!("{}", json!({"error": error.to_string()})); continue; }
        };
        let costs: Vec<f64> = request.cost_levels.iter()
            .map(|level| get_upgrade_cost(&request.node, *level)).collect();
        let eligibility = can_unlock_upgrade(&request.node, &request.levels_map, &request.save, &request.known_names);
        let tier_unlocked = is_tier_node_unlocked(&request.node, &request.levels_map, &request.save);
        let mut output = json!({
            "costs": costs,
            "tierNodeUnlocked": tier_unlocked,
            "eligibility": eligibility,
            "tierUnlockCost": get_tier_unlock_rev_cost(request.node.tier),
            "tierUnlockPurchase": purchase_upgrade_tier_unlock(&request.node, &request.levels_map, &request.save, &request.known_names),
            "upgradePurchase": purchase_upgrade_level(&request.node, &request.levels_map, &request.save, &request.known_names, request.purchase_balance),
        });
        if !request.bulk_nodes.is_empty() {
            output["bulkPurchase"] = json!(purchase_bulk_upgrade_nodes(
                &request.bulk_nodes, &request.levels_map, &request.save, &request.known_names,
                &request.bulk_balances, &request.bulk_action,
            ));
        }
        println!("{}", output);
    }
}
