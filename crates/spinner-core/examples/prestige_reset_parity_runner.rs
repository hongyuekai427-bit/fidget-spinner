use serde::Deserialize;
use serde_json::{json, Value};
use spinner_core::prestige_rules::{perform_prestige_reset, PrestigeTier};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    save: Value,
    tiers: Vec<PrestigeTier>,
    now_ms: u64,
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line {
            Ok(value) => value,
            Err(error) => { eprintln!("{error}"); std::process::exit(1); }
        };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(error) => { println!("{}", json!({"error": error.to_string()})); continue; }
        };
        println!("{}", perform_prestige_reset(&request.save, &request.tiers, request.now_ms));
    }
}
