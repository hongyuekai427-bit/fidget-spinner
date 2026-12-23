use serde_json::{json, Value};
use spinner_core::maintenance_rules::{maintenance_cost, purchase_maintenance};
use std::io::{self, BufRead};

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.expect("read request");
        if line.trim().is_empty() { continue; }
        let response = std::panic::catch_unwind(|| {
            let request: Value = serde_json::from_str(&line).expect("decode request");
            let mut save = request.get("save").expect("save").clone();
            let cost = maintenance_cost(&save);
            let (purchased, applied_cost) = purchase_maintenance(&mut save);
            json!({"cost":cost,"purchased":purchased,"appliedCost":applied_cost,"save":save})
        }).unwrap_or_else(|_| json!({"error":"maintenance parity runner panicked"}));
        println!("{}", response);
    }
}
