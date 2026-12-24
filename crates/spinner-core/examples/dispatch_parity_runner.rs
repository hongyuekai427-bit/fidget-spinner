use serde_json::json;
use std::io::{self, BufRead};

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.expect("stdin");
        match spinner_core::api::process_json(&line) {
            Ok(value) => println!("{value}"),
            Err(error) => println!("{}", json!({ "error": error })),
        }
    }
}
