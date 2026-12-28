use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use crate::Currencies;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionManufacturingNode {
    pub id: String,
    pub category: String,
    pub name: String,
    pub stages: u32,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    pub min_prestige: Option<u32>,
    pub min_bearing_nodes: Option<f64>,
    pub min_body_nodes: Option<f64>,
    pub cost_spin_points: f64,
    pub cost_research: f64,
    pub cost_materials: f64,
    pub cost_revolutions: Option<f64>,
    pub cost_prestige: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionManufacturingSave {
    pub currencies: Currencies,
    pub evolutions: BTreeMap<String, u32>,
    #[serde(default)]
    pub evolution_history: Vec<EvolutionRecord>,
    pub prestige_tier: u32,
    #[serde(default)]
    pub bearing_upgrades: BTreeMap<String, f64>,
    #[serde(default)]
    pub body_upgrades: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionRecord {
    pub id: String,
    pub stage: u32,
    pub timestamp: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkEvolutionManufacturingResult {
    pub purchases: usize,
    pub highest_tier: f64,
    pub top_name: Option<String>,
    pub top_id: Option<String>,
    pub top_family_id: Option<String>,
    pub currencies: Currencies,
    pub evolutions: BTreeMap<String, u32>,
    pub evolution_history: Vec<EvolutionRecord>,
}

#[derive(Debug, Clone, Copy)]
struct EvolutionCost {
    spin_points: f64,
    research_data: f64,
    materials: f64,
    revolutions: f64,
    prestige_tokens: f64,
}

fn js_round(value: f64) -> f64 { (value + 0.5).floor() }

/// Returns the same staged evolution cost used by single and bulk purchases.
pub fn get_evolution_cost(node: &EvolutionManufacturingNode, stage: u32) -> EvolutionPurchaseCost {
    let value = cost(node, stage);
    EvolutionPurchaseCost {
        spin_points: value.spin_points,
        research_data: value.research_data,
        materials: value.materials,
        revolutions: value.revolutions,
        prestige_tokens: value.prestige_tokens,
    }
}

fn cost(node: &EvolutionManufacturingNode, stage: u32) -> EvolutionCost {
    let multiplier = 1.9_f64.powf(stage as f64);
    let base_rev = node.cost_revolutions.unwrap_or_else(|| {
        (node.cost_spin_points.max(100.0).powf(0.52) * 1.4).round().clamp(25.0, 4500.0)
    });
    EvolutionCost {
        spin_points: js_round(node.cost_spin_points * multiplier),
        research_data: js_round(node.cost_research * multiplier),
        materials: js_round(node.cost_materials * multiplier),
        revolutions: js_round(base_rev * if node.cost_revolutions.is_some() { 1.85_f64.powf(stage as f64) } else { 1.75_f64.powf(stage as f64) }),
        prestige_tokens: node.cost_prestige.unwrap_or(0.0) * (stage as f64 + 1.0),
    }
}

#[derive(Debug, Clone, Copy)]
struct EvolutionPurchaseEvaluation { cost: EvolutionCost, eligible: bool, affordable: bool }

fn can_afford(currencies: &Currencies, cost: EvolutionCost) -> bool {
    currencies.spin_points >= cost.spin_points
        && currencies.research_data >= cost.research_data
        && currencies.materials >= cost.materials
        && currencies.revolutions >= cost.revolutions
        && currencies.prestige_tokens >= cost.prestige_tokens
}

fn evaluate_purchase(node: &EvolutionManufacturingNode, save: &EvolutionManufacturingSave, stage: u32) -> EvolutionPurchaseEvaluation {
    let purchase_cost = cost(node, stage);
    EvolutionPurchaseEvaluation { cost: purchase_cost, eligible: stage < node.stages && eligible(node, save), affordable: can_afford(&save.currencies, purchase_cost) }
}

fn apply_purchase(state: &mut EvolutionManufacturingSave, node: &EvolutionManufacturingNode, stage: u32, purchase_cost: EvolutionCost, now_ms: f64) {
    state.currencies.spin_points -= purchase_cost.spin_points;
    state.currencies.research_data -= purchase_cost.research_data;
    state.currencies.materials -= purchase_cost.materials;
    state.currencies.revolutions -= purchase_cost.revolutions;
    state.currencies.prestige_tokens -= purchase_cost.prestige_tokens;
    state.evolutions.insert(node.id.clone(), stage + 1);
    state.evolution_history.insert(0, EvolutionRecord { id: node.id.clone(), stage: stage + 1, timestamp: now_ms });
}

fn total_levels(levels: &BTreeMap<String, f64>) -> f64 { levels.values().sum() }

/// Sums the owned evolution stages, matching Object.values(save.evolutions).
pub fn get_evolution_total_stages(save: &EvolutionManufacturingSave) -> u32 {
    save.evolutions.values().copied().sum()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionEligibilityResult {
    pub unlocked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Evaluates evolution prerequisites and preserves the TypeScript explanation order.
pub fn can_unlock_evolution(
    node: &EvolutionManufacturingNode,
    save: &EvolutionManufacturingSave,
    known_names: &BTreeMap<String, String>,
) -> EvolutionEligibilityResult {
    let reason = if node.min_prestige.map(|v| v > 0 && save.prestige_tier < v).unwrap_or(false) {
        node.min_prestige.map(|v| format!("Requires Prestige Tier {v}"))
    } else if node.min_bearing_nodes.map(|v| v > 0.0 && total_levels(&save.bearing_upgrades) < v).unwrap_or(false) {
        node.min_bearing_nodes.map(|v| format!("Requires {v} bearing levels"))
    } else if node.min_body_nodes.map(|v| v > 0.0 && total_levels(&save.body_upgrades) < v).unwrap_or(false) {
        node.min_body_nodes.map(|v| format!("Requires {v} body/weight levels"))
    } else {
        node.prerequisites.iter().find(|id| save.evolutions.get(*id).copied().unwrap_or(0) == 0)
            .map(|id| format!("Requires {}", known_names.get(id).cloned().unwrap_or_else(|| id.clone())))
    };
    EvolutionEligibilityResult { unlocked: reason.is_none(), reason }
}

fn eligible(node: &EvolutionManufacturingNode, save: &EvolutionManufacturingSave) -> bool {
    if node.min_prestige.map(|v| v > 0 && save.prestige_tier < v).unwrap_or(false) { return false; }
    if node.min_bearing_nodes.map(|v| total_levels(&save.bearing_upgrades) < v).unwrap_or(false) { return false; }
    if node.min_body_nodes.map(|v| total_levels(&save.body_upgrades) < v).unwrap_or(false) { return false; }
    node.prerequisites.iter().all(|id| save.evolutions.get(id).copied().unwrap_or(0) > 0)
}

fn score(node: &EvolutionManufacturingNode) -> f64 {
    node.cost_spin_points + node.cost_research * 10.0 + node.cost_materials * 25.0 + node.cost_prestige.unwrap_or(0.0) * 50000.0
}

pub fn buy_all_evolutions_highest_tier_first(
    nodes: &[EvolutionManufacturingNode],
    save: &EvolutionManufacturingSave,
    action: &str,
    now_ms: f64,
) -> BulkEvolutionManufacturingResult {
    let mut state = save.clone();
    let mut purchases = 0usize;
    let mut highest_tier = 0.0_f64;
    let mut top_name = None;
    let mut top_id = None;
    let mut top_family_id = None;

    for _ in 0..1000 {
        let mut best: Option<(&EvolutionManufacturingNode, u32, f64, EvolutionCost)> = None;
        for node in nodes {
            let stage = state.evolutions.get(&node.id).copied().unwrap_or(0);
            if (action == "buy" && stage != 0) || (action == "upgrade" && stage == 0) { continue; }
            let evaluation = evaluate_purchase(node, &state, stage);
            if !evaluation.eligible || !evaluation.affordable { continue; }
            let c = evaluation.cost;
            let candidate_score = score(node);
            if best.as_ref().map(|(_, _, current, _)| candidate_score > *current).unwrap_or(true) {
                best = Some((node, stage, candidate_score, c));
            }
        }
        let Some((node, stage, candidate_score, c)) = best else { break; };
        apply_purchase(&mut state, node, stage, c, now_ms);
        purchases += 1;
        if candidate_score >= highest_tier {
            highest_tier = candidate_score;
            top_name = Some(node.name.clone());
            top_id = Some(node.id.clone());
            top_family_id = Some(node.category.clone());
        }
    }
    BulkEvolutionManufacturingResult { purchases, highest_tier, top_name, top_id, top_family_id,
        currencies: state.currencies, evolutions: state.evolutions, evolution_history: state.evolution_history }
}


#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionPurchaseResult {
    pub purchased: bool,
    pub stage: u32,
    pub cost: Option<EvolutionPurchaseCost>,
    pub currencies: Currencies,
    pub evolutions: BTreeMap<String, u32>,
    pub evolution_history: Vec<EvolutionRecord>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvolutionPurchaseCost {
    pub spin_points: f64,
    pub research_data: f64,
    pub materials: f64,
    pub revolutions: f64,
    pub prestige_tokens: f64,
}

pub fn purchase_evolution(
    nodes: &[EvolutionManufacturingNode],
    save: &EvolutionManufacturingSave,
    evo_id: &str,
    now_ms: f64,
) -> EvolutionPurchaseResult {
    let mut state = save.clone();
    let Some(node) = nodes.iter().find(|node| node.id == evo_id) else {
        return EvolutionPurchaseResult { purchased:false, stage:0, cost:None, currencies:state.currencies, evolutions:state.evolutions, evolution_history:state.evolution_history };
    };
    let stage = state.evolutions.get(evo_id).copied().unwrap_or(0);
    let evaluation = evaluate_purchase(node, &state, stage);
    if !evaluation.eligible {
        return EvolutionPurchaseResult { purchased:false, stage, cost:None, currencies:state.currencies, evolutions:state.evolutions, evolution_history:state.evolution_history };
    }
    let c = evaluation.cost;
    let reported_cost = EvolutionPurchaseCost { spin_points:c.spin_points, research_data:c.research_data, materials:c.materials, revolutions:c.revolutions, prestige_tokens:c.prestige_tokens };
    if !evaluation.affordable {
        return EvolutionPurchaseResult { purchased:false, stage, cost:Some(reported_cost), currencies:state.currencies, evolutions:state.evolutions, evolution_history:state.evolution_history };
    }
    apply_purchase(&mut state, node, stage, c, now_ms);
    EvolutionPurchaseResult { purchased:true, stage:stage+1, cost:Some(reported_cost), currencies:state.currencies, evolutions:state.evolutions, evolution_history:state.evolution_history }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn evolution_total_stages_sums_all_owned_stages() {
        let save = EvolutionManufacturingSave {
            evolutions: BTreeMap::from([("a".into(), 2), ("b".into(), 3), ("c".into(), 0)]),
            ..Default::default()
        };
        assert_eq!(get_evolution_total_stages(&save), 5);
    }

    #[test]
    fn evolution_eligibility_reports_first_missing_requirement() {
        let node = EvolutionManufacturingNode {
            id: "target".into(), category: "hybrid".into(), name: "Target".into(),
            stages: 2, prerequisites: vec!["pre".into()], min_prestige: Some(2),
            min_bearing_nodes: Some(3.0), min_body_nodes: Some(4.0),
            cost_spin_points: 0.0, cost_research: 0.0, cost_materials: 0.0,
            cost_revolutions: None, cost_prestige: None,
        };
        let names = BTreeMap::from([("pre".into(), "Prerequisite".into())]);
        let mut save = EvolutionManufacturingSave::default();
        let first = can_unlock_evolution(&node, &save, &names);
        assert_eq!(first.reason.as_deref(), Some("Requires Prestige Tier 2"));
        save.prestige_tier = 2;
        let second = can_unlock_evolution(&node, &save, &names);
        assert_eq!(second.reason.as_deref(), Some("Requires 3 bearing levels"));
        save.bearing_upgrades.insert("bearing".into(), 3.0);
        let third = can_unlock_evolution(&node, &save, &names);
        assert_eq!(third.reason.as_deref(), Some("Requires 4 body/weight levels"));
        save.body_upgrades.insert("body".into(), 4.0);
        let fourth = can_unlock_evolution(&node, &save, &names);
        assert_eq!(fourth.reason.as_deref(), Some("Requires Prerequisite"));
        save.evolutions.insert("pre".into(), 1);
        let unlocked = can_unlock_evolution(&node, &save, &names);
        assert!(unlocked.unlocked);
        assert_eq!(unlocked.reason, None);
    }

    #[test]
    fn bulk_buy_observes_prerequisites_and_shared_balances() {
        let nodes = vec![
            EvolutionManufacturingNode { id:"a".into(), category:"bearing".into(), name:"A".into(), stages:2, prerequisites:vec![], min_prestige:None, min_bearing_nodes:Some(1.0), min_body_nodes:None, cost_spin_points:100.0, cost_research:1.0, cost_materials:1.0, cost_revolutions:Some(0.0), cost_prestige:None },
            EvolutionManufacturingNode { id:"b".into(), category:"hybrid".into(), name:"B".into(), stages:1, prerequisites:vec!["a".into()], min_prestige:None, min_bearing_nodes:None, min_body_nodes:None, cost_spin_points:150.0, cost_research:0.0, cost_materials:0.0, cost_revolutions:Some(0.0), cost_prestige:None },
        ];
        let mut currencies = Currencies::default(); currencies.spin_points=1000.0; currencies.research_data=100.0; currencies.materials=100.0;
        let save=EvolutionManufacturingSave { currencies, bearing_upgrades:BTreeMap::from([("x".into(),1.0)]), ..Default::default() };
        let result=buy_all_evolutions_highest_tier_first(&nodes,&save,"buy",123.0);
        assert_eq!(result.purchases,2);
        assert_eq!(result.evolutions.get("a"),Some(&1));
        assert_eq!(result.evolutions.get("b"),Some(&1));
        assert_eq!(result.evolution_history.len(),2);
        assert_eq!(save.evolutions.len(),0);
        assert_eq!(save.currencies.spin_points,1000.0);
    }
}
