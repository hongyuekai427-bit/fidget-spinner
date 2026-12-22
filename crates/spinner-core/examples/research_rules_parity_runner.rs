use serde::Deserialize;
use serde_json::json;
use spinner_core::research_rules::{can_unlock_research, purchase_research, ResearchNode, ResearchSave};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request { node: ResearchNode, save: ResearchSave }

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error": e.to_string()})); continue; }
        };
        println!("{}", json!({
            "eligibility": can_unlock_research(&request.node, &request.save),
            "purchase": purchase_research(&request.node, &request.save),
        }));
    }
}
