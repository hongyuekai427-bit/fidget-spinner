use serde::Deserialize;
use serde_json::json;
use spinner_core::physics_math::{compute_bearing_kinematics, compute_swipe_strength, spin_quality_grade};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    pitch_r: f64,
    ball_r: f64,
    swipe_speed: f64,
    stability: f64,
    rpm: f64,
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line {
            Ok(value) => value,
            Err(error) => { eprintln!("{error}"); std::process::exit(1); }
        };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(error) => { println!("{}", json!({"error": error.to_string()})); continue; }
        };
        let bearing = compute_bearing_kinematics(request.pitch_r, request.ball_r);
        println!("{}", json!({
            "bearingKinematics": {
                "cageRatio": bearing.cage_ratio,
                "ballSpinPerOuterRatio": bearing.ball_spin_per_outer_ratio,
                "ballSpinPerCageRatio": bearing.ball_spin_per_cage_ratio,
                "ballWorldSpinRatio": bearing.ball_world_spin_ratio,
            },
            "swipeStrength": compute_swipe_strength(request.swipe_speed),
            "spinQualityGrade": spin_quality_grade(request.stability, request.rpm),
        }));
    }
}
