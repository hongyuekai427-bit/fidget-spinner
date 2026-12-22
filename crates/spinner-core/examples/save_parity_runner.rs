use spinner_core::save_data::decode_save_payload_at;
use std::io::{self, BufRead};
fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(line) if !line.trim().is_empty() => line, Ok(_) => continue,
            Err(error) => { println!("{}", serde_json::json!({"ok":false,"error":error.to_string()})); continue; } };
        match decode_save_payload_at(&line, 1700000000000.0) {
            Ok(data) => println!("{}", serde_json::json!({"ok":true,"data":data})),
            Err(error) => println!("{}", serde_json::json!({"ok":false,"error":error.to_string()})),
        }
    }
}
