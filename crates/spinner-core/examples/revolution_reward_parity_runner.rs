use serde::Deserialize;
use serde_json::{json, Value};
use spinner_core::economy::apply_fixed_revolution_reward;
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    save: Value,
    signed_revolutions_delta: f64,
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line {
            Ok(value) => value,
            Err(error) => { eprintln!("{error}"); std::process::exit(1); }
        };
        if line.trim().is_empty() { continue; }
        let mut request: Request = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(error) => { println!("{}", json!({"error": error.to_string()})); continue; }
        };
        let earned = apply_fixed_revolution_reward(&mut request.save, request.signed_revolutions_delta);
        println!("{}", json!({"earned": earned, "save": request.save}));
    }
}
