use serde_json::{json, Value};
use std::io::{self, BufRead};

fn main() {
    let catalog: Value = serde_json::from_str(
        include_str!("../data/effective_stats_catalog.json"),
    ).expect("load canonical TypeScript catalog");

    for line in io::stdin().lock().lines() {
        let line = line.expect("read request");
        if line.trim().is_empty() { continue; }
        let response = std::panic::catch_unwind(|| {
            let request: Value = serde_json::from_str(&line).expect("decode request");
            let save = request.get("save").expect("request must contain save");
            let dispatch = json!({
                "operation": "computeEffectiveStats",
                "catalog": catalog,
                "save": save,
            });
            match spinner_core::api::process_json(&dispatch.to_string()) {
                Ok(output) => output,
                Err(error) => json!({ "error": error }),
            }
        }).unwrap_or_else(|_| json!({ "error": "effective-stats dispatcher runner panicked" }));
        println!("{}", response);
    }
}
