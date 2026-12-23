//! Research eligibility and single-node purchase rules mirrored from App.tsx.
//! Bulk research purchasing is intentionally not implemented.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchNode {
    pub id: String,
    pub name: String,
    pub cost: f64,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    #[serde(default)]
    pub min_prestige: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchSave {
    pub research: Vec<String>,
    pub prestige_tier: u32,
    pub research_data: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchEligibility {
    pub unlocked: bool,
    pub researched: bool,
    pub affordable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchPurchaseResult {
    pub purchased: bool,
    pub save: ResearchSave,
    pub eligibility: ResearchEligibility,
}

/// Mirrors the ResearchPanel's prerequisite/affordability display and the
/// authoritative guards in App.tsx's handleUnlockResearch.
pub fn can_unlock_research(node: &ResearchNode, save: &ResearchSave) -> ResearchEligibility {
    if save.research.iter().any(|id| id == &node.id) {
        return ResearchEligibility { unlocked: false, researched: true, affordable: false, reason: Some("Already researched".into()) };
    }
    if let Some(minimum) = node.min_prestige {
        if minimum > 0 && save.prestige_tier < minimum {
            return ResearchEligibility { unlocked: false, researched: false, affordable: false, reason: Some(format!("Requires Prestige Tier {minimum}")) };
        }
    }
    let researched: BTreeSet<&str> = save.research.iter().map(String::as_str).collect();
    if node.prerequisites.iter().any(|id| !researched.contains(id.as_str())) {
        return ResearchEligibility { unlocked: false, researched: false, affordable: false, reason: Some("Requires prior branch research".into()) };
    }
    let affordable = save.research_data >= node.cost;
    ResearchEligibility {
        unlocked: true,
        researched: false,
        affordable,
        reason: if affordable { None } else { Some("Insufficient Research Data".into()) },
    }
}

/// Mirrors handleUnlockResearch: invalid, already-owned, locked, or
/// unaffordable purchases are no-ops; success deducts RD and appends the ID.
pub fn purchase_research(node: &ResearchNode, save: &ResearchSave) -> ResearchPurchaseResult {
    let eligibility = can_unlock_research(node, save);
    if !eligibility.unlocked || !eligibility.affordable {
        return ResearchPurchaseResult { purchased: false, save: save.clone(), eligibility };
    }
    let mut next = save.clone();
    next.research_data -= node.cost;
    next.research.push(node.id.clone());
    ResearchPurchaseResult {
        purchased: true,
        save: next,
        eligibility: ResearchEligibility { unlocked: false, researched: true, affordable: false, reason: Some("Already researched".into()) },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node() -> ResearchNode {
        ResearchNode { id: "res_tri_2".into(), name: "Surface Asperity Modeling".into(), cost: 32.0, prerequisites: vec!["res_tri_1".into()], min_prestige: None }
    }

    #[test]
    fn checks_prerequisites_before_affordability() {
        let n = node();
        let save = ResearchSave { research: vec![], prestige_tier: 0, research_data: 100.0 };
        let result = can_unlock_research(&n, &save);
        assert!(!result.unlocked);
        assert_eq!(result.reason.as_deref(), Some("Requires prior branch research"));
    }

    #[test]
    fn checks_prestige_gate() {
        let mut n = node();
        n.min_prestige = Some(2);
        let save = ResearchSave { research: vec!["res_tri_1".into()], prestige_tier: 1, research_data: 100.0 };
        assert_eq!(can_unlock_research(&n, &save).reason.as_deref(), Some("Requires Prestige Tier 2"));
    }

    #[test]
    fn reports_affordability_without_unlocking() {
        let n = node();
        let save = ResearchSave { research: vec!["res_tri_1".into()], prestige_tier: 0, research_data: 31.0 };
        let result = can_unlock_research(&n, &save);
        assert!(result.unlocked);
        assert!(!result.affordable);
    }

    #[test]
    fn purchase_deducts_exact_cost_and_appends_once() {
        let n = node();
        let save = ResearchSave { research: vec!["res_tri_1".into()], prestige_tier: 0, research_data: 40.0 };
        let result = purchase_research(&n, &save);
        assert!(result.purchased);
        assert_eq!(result.save.research_data, 8.0);
        assert_eq!(result.save.research, vec!["res_tri_1", "res_tri_2"]);
        assert_eq!(save.research_data, 40.0);
    }

    #[test]
    fn invalid_purchase_is_a_no_op() {
        let n = node();
        let save = ResearchSave { research: vec![], prestige_tier: 0, research_data: 100.0 };
        let result = purchase_research(&n, &save);
        assert!(!result.purchased);
        assert_eq!(result.save, save);
    }
}
