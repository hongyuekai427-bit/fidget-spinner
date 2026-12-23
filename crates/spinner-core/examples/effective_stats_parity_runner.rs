use serde_json::{json, Value};
use spinner_core::catalog_runtime::EffectiveStatsRuntime;
use std::io::{self, BufRead};

fn main() {
    let runtime = EffectiveStatsRuntime::from_catalog_json(
        include_str!("../data/effective_stats_catalog.json"),
    ).expect("load canonical TypeScript catalog");
    for line in io::stdin().lock().lines() {
        let line = line.expect("read request");
        if line.trim().is_empty() { continue; }
        let response = std::panic::catch_unwind(|| {
            let request: Value = serde_json::from_str(&line).expect("decode request");
            let save = request.get("save").expect("request must contain save").to_string();
            match runtime.compute_json(&save) {
                Ok(output) => serde_json::from_str::<Value>(&output).expect("decode stats output"),
                Err(error) => json!({ "error": error.to_string() }),
            }
        }).unwrap_or_else(|_| json!({ "error": "effective-stats runner panicked" }));
        println!("{}", response);
    }
}
