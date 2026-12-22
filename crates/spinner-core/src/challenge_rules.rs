//! Challenge completion and automatic milestone reward rules.
//! Catalog definitions are supplied by the canonical TypeScript data.

use crate::{Currencies, CurrencyKey};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChallengeNode {
    pub id: String,
    pub name: String,
    pub target_type: String,
    pub target_value: f64,
    pub reward_tokens: f64,
    pub reward_materials: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneNode {
    pub id: String,
    pub name: String,
    pub check_key: String,
    pub threshold: f64,
    pub reward_currency: CurrencyKey,
    pub reward_amount: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChallengeMilestoneState {
    pub total_spins: f64,
    pub peak_rpm_ever: f64,
    pub longest_spin_sec: f64,
    pub bearing_upgrade_levels: Vec<f64>,
    pub body_upgrade_levels: Vec<f64>,
    pub evolution_stages: Vec<f64>,
    pub prestige_count: f64,
    pub rpm: f64,
    pub current_spin_time: f64,
    pub stability: f64,
    pub currencies: Currencies,
    pub completed_challenges: Vec<String>,
    pub claimed_milestones: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChallengeMilestoneResult {
    pub newly_claimed_milestones: Vec<String>,
    pub newly_completed_challenges: Vec<String>,
    pub claimed_milestones: Vec<String>,
    pub completed_challenges: Vec<String>,
    pub currencies: Currencies,
}

/// Mirrors evaluateMilestonesAndChallenges in src/game/physics.ts.
/// Milestones are automatically claimed when their threshold is reached.
pub fn evaluate_challenges_and_milestones(
    state: &ChallengeMilestoneState,
    milestones: &[MilestoneNode],
    challenges: &[ChallengeNode],
) -> ChallengeMilestoneResult {
    let mut next = state.clone();
    let mut newly_claimed_milestones = Vec::new();
    let mut newly_completed_challenges = Vec::new();

    let bearing_total: f64 = next.bearing_upgrade_levels.iter().copied().sum();
    let body_total: f64 = next.body_upgrade_levels.iter().copied().sum();
    let evolution_total: f64 = next.evolution_stages.iter().copied().sum();

    for milestone in milestones {
        if next.claimed_milestones.iter().any(|id| id == &milestone.id) {
            continue;
        }
        let value = match milestone.check_key.as_str() {
            "totalSpins" => next.total_spins,
            "peakRpm" => next.peak_rpm_ever.max(next.rpm),
            "longestSpin" => next.longest_spin_sec.max(next.current_spin_time),
            "bearingLevels" => bearing_total,
            "bodyLevels" => body_total,
            "evolutions" => evolution_total,
            "prestigeCount" => next.prestige_count,
            _ => 0.0,
        };
        if value >= milestone.threshold {
            next.claimed_milestones.push(milestone.id.clone());
            add_currency(&mut next.currencies, milestone.reward_currency, milestone.reward_amount);
            newly_claimed_milestones.push(milestone.name.clone());
        }
    }

    for challenge in challenges {
        if next.completed_challenges.iter().any(|id| id == &challenge.id) {
            continue;
        }
        let met = match challenge.target_type.as_str() {
            "duration" => next.longest_spin_sec.max(next.current_spin_time) >= challenge.target_value,
            "rpm" => next.peak_rpm_ever.max(next.rpm) >= challenge.target_value,
            "stability" => next.rpm >= 1000.0 && next.stability >= challenge.target_value,
            "spins" => next.total_spins >= challenge.target_value,
            // The TypeScript handler currently has no condition branch.
            "condition" => false,
            _ => false,
        };
        if met {
            next.completed_challenges.push(challenge.id.clone());
            next.currencies.prestige_tokens += challenge.reward_tokens;
            next.currencies.materials += challenge.reward_materials;
            newly_completed_challenges.push(challenge.name.clone());
        }
    }

    ChallengeMilestoneResult {
        newly_claimed_milestones,
        newly_completed_challenges,
        claimed_milestones: next.claimed_milestones,
        completed_challenges: next.completed_challenges,
        currencies: next.currencies,
    }
}

fn add_currency(currencies: &mut Currencies, key: CurrencyKey, amount: f64) {
    match key {
        CurrencyKey::SpinPoints => currencies.spin_points += amount,
        CurrencyKey::ResearchData => currencies.research_data += amount,
        CurrencyKey::Materials => currencies.materials += amount,
        CurrencyKey::Revolutions => currencies.revolutions += amount,
        CurrencyKey::PrestigeTokens => currencies.prestige_tokens += amount,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn milestone(key: &str, currency: CurrencyKey) -> MilestoneNode {
        MilestoneNode { id: "m1".into(), name: "First".into(), check_key: key.into(),
            threshold: 10.0, reward_currency: currency, reward_amount: 5.0 }
    }

    #[test]
    fn milestone_threshold_is_inclusive_and_auto_claims_once() {
        let mut state = ChallengeMilestoneState::default();
        state.total_spins = 10.0;
        let node = milestone("totalSpins", CurrencyKey::SpinPoints);
        let first = evaluate_challenges_and_milestones(&state, &[node.clone()], &[]);
        assert_eq!(first.newly_claimed_milestones, vec!["First"]);
        assert_eq!(first.currencies.spin_points, 5.0);
        let second = evaluate_challenges_and_milestones(
            &ChallengeMilestoneState { claimed_milestones: first.claimed_milestones, ..state },
            &[node], &[],
        );
        assert!(second.newly_claimed_milestones.is_empty());
        assert_eq!(second.currencies.spin_points, 0.0);
    }

    #[test]
    fn rpm_and_duration_use_max_of_saved_and_live_values() {
        let mut state = ChallengeMilestoneState::default();
        state.peak_rpm_ever = 900.0;
        state.rpm = 1000.0;
        state.longest_spin_sec = 8.0;
        state.current_spin_time = 10.0;
        let milestones = [
            MilestoneNode { id:"rpm".into(), name:"RPM".into(), check_key:"peakRpm".into(), threshold:1000.0, reward_currency:CurrencyKey::Materials, reward_amount:2.0 },
            MilestoneNode { id:"duration".into(), name:"Duration".into(), check_key:"longestSpin".into(), threshold:10.0, reward_currency:CurrencyKey::ResearchData, reward_amount:3.0 },
        ];
        let result = evaluate_challenges_and_milestones(&state, &milestones, &[]);
        assert_eq!(result.newly_claimed_milestones, vec!["RPM", "Duration"]);
        assert_eq!(result.currencies.materials, 2.0);
        assert_eq!(result.currencies.research_data, 3.0);
    }

    #[test]
    fn stability_challenge_requires_at_least_one_thousand_rpm() {
        let challenge = ChallengeNode { id:"c".into(), name:"Stable".into(), target_type:"stability".into(), target_value:96.0, reward_tokens:2.0, reward_materials:4.0 };
        let mut state = ChallengeMilestoneState::default();
        state.rpm = 999.99;
        state.stability = 100.0;
        let below = evaluate_challenges_and_milestones(&state, &[], &[challenge.clone()]);
        assert!(below.newly_completed_challenges.is_empty());
        state.rpm = 1000.0;
        let at = evaluate_challenges_and_milestones(&state, &[], &[challenge]);
        assert_eq!(at.newly_completed_challenges, vec!["Stable"]);
        assert_eq!(at.currencies.prestige_tokens, 2.0);
        assert_eq!(at.currencies.materials, 4.0);
    }

    #[test]
    fn unknown_condition_challenge_type_remains_unmet_like_typescript() {
        let challenge = ChallengeNode { id:"c".into(), name:"Condition".into(), target_type:"condition".into(), target_value:1.0, reward_tokens:1.0, reward_materials:1.0 };
        let result = evaluate_challenges_and_milestones(&ChallengeMilestoneState::default(), &[], &[challenge]);
        assert!(result.newly_completed_challenges.is_empty());
    }

    #[test]
    fn existing_claims_and_completions_are_preserved() {
        let state = ChallengeMilestoneState {
            claimed_milestones: vec!["m1".into()],
            completed_challenges: vec!["c1".into()],
            total_spins: 100.0,
            ..Default::default()
        };
        let result = evaluate_challenges_and_milestones(
            &state,
            &[milestone("totalSpins", CurrencyKey::SpinPoints)],
            &[ChallengeNode { id:"c1".into(), name:"Done".into(), target_type:"spins".into(), target_value:1.0, reward_tokens:9.0, reward_materials:9.0 }],
        );
        assert!(result.newly_claimed_milestones.is_empty());
        assert!(result.newly_completed_challenges.is_empty());
        assert_eq!(result.currencies.spin_points, 0.0);
        assert_eq!(result.currencies.prestige_tokens, 0.0);
    }
}
