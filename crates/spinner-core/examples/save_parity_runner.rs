use spinner_core::save_data::{decode_save_payload_at, encode_save_data_json};
use std::io::{self, BufRead};
fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(line) if !line.trim().is_empty() => line, Ok(_) => continue,
            Err(error) => { println!("{{\"ok\":false,\"error\":{}}}", serde_json::to_string(&error.to_string()).unwrap()); continue; } };
        match decode_save_payload_at(&line, 1700000000000.0) {
            Ok(data) => println!("{{\"ok\":true,\"data\":{}}}", encode_save_data_json(&data)),
            Err(error) => println!("{{\"ok\":false,\"error\":{}}}", serde_json::to_string(&error.to_string()).unwrap()),
        }
    }
}
