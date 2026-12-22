use serde::Deserialize;
use serde_json::{json, Value};
use spinner_core::effective_stats::EffectiveStats;
use spinner_core::physics_sim::{apply_brake_stop, apply_manual_spin, step_physics};
use spinner_core::{PhysicsState, SpinTechniqueId};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    operation: String,
    state: PhysicsState,
    stats: EffectiveStats,
    #[serde(default)]
    dt: f64,
    #[serde(default)]
    technique: Option<SpinTechniqueId>,
    #[serde(default)]
    strength: f64,
    #[serde(default)]
    override_direction: Option<i8>,
}

fn run(request: Request) -> Value {
    let mut state = request.state;
    match request.operation.as_str() {
        "step" => {
            let technique = request.technique.unwrap_or(SpinTechniqueId::Precision);
            let result = step_physics(&mut state, &request.stats, request.dt, technique);
            json!({ "state": state, "result": result })
        }
        "manualSpin" => {
            let technique = request.technique.unwrap_or(SpinTechniqueId::Precision);
            apply_manual_spin(
                &mut state,
                &request.stats,
                technique,
                request.strength,
                request.override_direction,
            );
            json!({ "state": state, "result": Value::Null })
        }
        "brake" => {
            let previous_rpm = apply_brake_stop(&mut state);
            json!({ "state": state, "result": previous_rpm })
        }
        other => json!({ "error": format!("unknown operation: {other}") }),
    }
}

fn main() {
    let stdin = io::stdin();
    for line in stdin.lock().lines() {
        let line = line.expect("read request line");
        if line.trim().is_empty() { continue; }
        let response = std::panic::catch_unwind(|| {
            let request: Request = serde_json::from_str(&line).expect("decode request");
            run(request)
        }).unwrap_or_else(|_| json!({ "error": "Rust parity runner panicked" }));
        println!("{}", response);
    }
}
