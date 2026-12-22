use spinner_core::save_data::decode_save_payload;
use std::io::{self, BufRead};

fn main() {
    let stdin = io::stdin();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(line) if !line.trim().is_empty() => line,
            Ok(_) => continue,
            Err(error) => {
                println!("{}", serde_json::json!({"ok": false, "error": error.to_string()}));
                continue;
            }
        };
        match decode_save_payload(&line) {
            Ok(data) => println!("{}", serde_json::json!({"ok": true, "data": data})),
            Err(error) => println!("{}", serde_json::json!({"ok": false, "error": error.to_string()})),
        }
    }
}
