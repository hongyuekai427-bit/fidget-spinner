use spinner_core::economy::apply_fixed_revolution_reward;\nuse spinner_core::save_data::{canonicalize_save_json, compute_save_checksum, decode_save_payload, encode_save_data_json, encode_save_envelope};
use std::io::{self, BufRead};
fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line {
            Ok(line) if !line.trim().is_empty() => line,
            Ok(_) => continue,
            Err(error) => {
                println!(r#"{{"ok":false,"error":{}}}"#, serde_json::to_string(&error.to_string()).unwrap());
                continue;
            }
        };
        if let Some(json) = line.strip_prefix("__SPINNER_CANONICAL_JSON__") {
            match canonicalize_save_json(json) {
                Ok(canonical) => println!(r#"{{"ok":true,"canonical":{},"checksum":{}}}"#,
                    serde_json::to_string(&canonical).unwrap(),
                    serde_json::to_string(&compute_save_checksum(&canonical)).unwrap()),
                Err(error) => println!(r#"{{"ok":false,"error":{}}}"#, serde_json::to_string(&error.to_string()).unwrap()),
            }
            continue;
        }
        if let Some(json) = line.strip_prefix("__SPINNER_ENCODE_ENVELOPE__") {
            let result = serde_json::from_str::<serde_json::Value>(json)
                .ok()
                .and_then(|save| encode_save_envelope(&save, 1700000000000.0));
            match result {
                Some(serialized) => println!(r#"{{"ok":true,"serialized":{}}}"#, serde_json::to_string(&serialized).unwrap()),
                None => println!(r#"{{"ok":false}}"#),
            }
            continue;
        }
        if let Some(json) = line.strip_prefix("__SPINNER_REV_REWARD__") {
            match serde_json::from_str::<serde_json::Value>(json) {
                Ok(mut request) => {
                    let delta = request.get("signedRevolutionsDelta").and_then(serde_json::Value::as_f64).unwrap_or(0.0);
                    let earned = apply_fixed_revolution_reward(&mut request["save"], delta);
                    println!(r#"{{"earned":{},"save":{}}}"#, earned, encode_save_data_json(&request["save"]));
                }
                Err(error) => println!(r#"{{"error":{}}}"#, serde_json::to_string(&error.to_string()).unwrap()),
            }
            continue;
        }
        match decode_save_payload(&line, 1700000000000.0) {
            Ok(data) => println!(r#"{{"ok":true,"data":{}}}"#, encode_save_data_json(&data)),
            Err(error) => println!(r#"{{"ok":false,"error":{}}}"#, serde_json::to_string(&error.to_string()).unwrap()),
        }
    }
}
