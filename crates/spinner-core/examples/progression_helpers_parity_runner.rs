use serde_json::{json, Value};
use spinner_core::api::process_json;
use std::io::{self, BufRead};

const CATALOG: &str = include_str!("../data/effective_stats_catalog.json");

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.expect("read request");
        if line.trim().is_empty() { continue; }
        let response = std::panic::catch_unwind(|| {
            let mut request: Value = serde_json::from_str(&line).expect("decode request");
            request["catalog"] = serde_json::from_str(CATALOG).expect("decode canonical catalog");
            process_json(&request.to_string())
                .unwrap_or_else(|error| json!({"error": error}))
        }).unwrap_or_else(|_| json!({"error":"progression parity runner panicked"}));
        println!("{}", response);
    }
}
