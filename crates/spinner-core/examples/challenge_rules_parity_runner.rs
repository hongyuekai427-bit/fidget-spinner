use serde::Deserialize;
use serde_json::json;
use spinner_core::challenge_rules::{evaluate_challenges_and_milestones, ChallengeMilestoneState, ChallengeNode, MilestoneNode};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    state: ChallengeMilestoneState,
    milestones: Vec<MilestoneNode>,
    challenges: Vec<ChallengeNode>,
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = match line { Ok(v) => v, Err(e) => { eprintln!("{e}"); std::process::exit(1); } };
        if line.trim().is_empty() { continue; }
        let request: Request = match serde_json::from_str(&line) {
            Ok(v) => v, Err(e) => { println!("{}", json!({"error":e.to_string()})); continue; }
        };
        println!("{}", serde_json::to_string(&evaluate_challenges_and_milestones(
            &request.state, &request.milestones, &request.challenges
        )).expect("serialize challenge/milestone result"));
    }
}
