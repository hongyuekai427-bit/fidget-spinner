//! Shared JSON operation dispatcher used by native and WebAssembly hosts.
//!
//! Keeping request decoding and operation routing here prevents the two host
//! adapters from drifting in accepted inputs, defaults, and error responses.

use crate::catalog_runtime::EffectiveStatsRuntime;
use crate::effective_stats::{EffectiveStats, EffectiveStatsCatalog, EffectiveStatsSave};
use crate::equipment_rules::{
    can_upgrade_equipment, get_equipment_upgrade_cost, purchase_equipment_upgrade,
    EquipmentUpgradeNode, EquipmentUpgradeSave,
};
use crate::equipment_manufacturing_rules::{
    buy_all_equipment_highest_tier_first, can_manufacture_equipment,
    get_equipment_manufacturing_requirements, manufacture_equipment,
    EquipmentManufacturingNode, EquipmentManufacturingSave,
};
use crate::material_manufacturing_rules::{
    buy_all_materials_highest_tier_first, can_manufacture_material,
    get_material_manufacturing_requirements, manufacture_material,
    MaterialManufacturingNode, MaterialManufacturingSave,
};
use crate::evolution_manufacturing_rules::{
    buy_all_evolutions_highest_tier_first, can_unlock_evolution, get_evolution_cost,
    get_evolution_total_stages, purchase_evolution, EvolutionManufacturingNode,
    EvolutionManufacturingSave,
};
use crate::upgrade_rules::{
    get_upgrade_cost, get_tier_unlock_rev_cost, purchase_upgrade_tier_unlock,
    purchase_upgrade_level, purchase_bulk_upgrade_nodes, UpgradeNode, UpgradeRuleSave,
};
use crate::prestige_rules::{
    can_purchase_prestige_upgrade, compute_prestige_reward, get_prestige_upgrade_cost,
    perform_prestige_reset, purchase_prestige_upgrade, PrestigeTier, PrestigeUpgradeNode,
    PrestigeUpgradeSave,
};
use crate::research_rules::{
    can_unlock_research, purchase_research, ResearchNode, ResearchSave,
};
use crate::engineering_rules::{
    calibration_cost, purchase_calibration, select_tuning, unlock_tuning,
};
use crate::maintenance_rules::{maintenance_cost, purchase_maintenance};
use crate::economy::apply_fixed_revolution_reward;
use crate::physics_sim::{apply_brake_stop, apply_manual_spin, spin_quality_grade, step_physics};
use crate::physics_math::{compute_bearing_kinematics, BEARING_BALL_R, BEARING_PITCH_R};
use crate::progression_helpers::{equip_best_loadout, unlock_all_content, unlock_category_content};
use crate::save_data::{compute_save_checksum, decode_save_payload, encode_save_envelope};
use crate::{PhysicsState, SpinTechniqueId};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StepRequest {
    state: PhysicsState,
    stats: EffectiveStats,
    #[serde(default)]
    dt: f64,
    #[serde(default)]
    active_technique_id: Option<SpinTechniqueId>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManualSpinRequest {
    state: PhysicsState,
    stats: EffectiveStats,
    #[serde(default)]
    technique_id: Option<SpinTechniqueId>,
    #[serde(default)]
    strength: Option<f64>,
    #[serde(default)]
    override_direction: Option<i8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BrakeRequest {
    state: PhysicsState,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveRequest {
    #[serde(default)]
    save_json: Option<String>,
    #[serde(default)]
    now_ms: Option<f64>,
}

#[derive(Deserialize)]
struct ChecksumRequest {
    #[serde(default)]
    json: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EffectiveStatsRequest {
    #[serde(default)]
    catalog: Option<Value>,
    #[serde(default)]
    save: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProgressionRequest {
    #[serde(default)]
    catalog: Option<Value>,
    #[serde(default)]
    save: Option<Value>,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    now_ms: Option<f64>,
}

fn decode_request<T: DeserializeOwned>(request: &Value, operation: &str) -> Result<T, String> {
    serde_json::from_value(request.clone())
        .map_err(|error| format!("Invalid {operation} request: {error}"))
}

fn decode_field<T: DeserializeOwned>(
    request: &Value,
    field: &str,
    operation: &str,
) -> Result<T, String> {
    let value = request.get(field).cloned()
        .ok_or_else(|| format!("Missing {field} for {operation} operation"))?;
    serde_json::from_value(value)
        .map_err(|error| format!("Invalid {field} for {operation} operation: {error}"))
}

/// Process one JSON request and return either its result object or a stable error.
pub fn process_json(request_json: &str) -> Result<Value, String> {
    let request: Value = serde_json::from_str(request_json)
        .map_err(|error| format!("Invalid request JSON: {error}"))?;
    let operation = request.get("operation").and_then(Value::as_str)
        .ok_or_else(|| "Missing operation".to_owned())?;

    match operation {
        "computeBearingKinematics" => {
            let pitch_r = request.get("pitchR").and_then(Value::as_f64).unwrap_or(BEARING_PITCH_R);
            let ball_r = request.get("ballR").and_then(Value::as_f64).unwrap_or(BEARING_BALL_R);
            let k = compute_bearing_kinematics(pitch_r, ball_r);
            Ok(json!({
                "cageRatio": k.cage_ratio,
                "ballSpinPerOuterRatio": k.ball_spin_per_outer_ratio,
                "ballSpinPerCageRatio": k.ball_spin_per_cage_ratio,
                "ballWorldSpinRatio": k.ball_world_spin_ratio
            }))
        }
        "getBearingUpgradeTotalLevels" | "getBodyUpgradeTotalLevels" => {
            let field = if operation == "getBearingUpgradeTotalLevels" {
                "bearingUpgrades"
            } else {
                "bodyUpgrades"
            };
            let total: f64 = request
                .get("save")
                .and_then(|save| save.get(field))
                .and_then(Value::as_object)
                .map(|levels| levels.values().filter_map(Value::as_f64).sum())
                .unwrap_or(0.0);
            Ok(json!({ "totalLevels": total }))
        }
        "getSpinQualityGrade" => {
            let stability: f64 = decode_field(&request, "stability", operation)?;
            let rpm: f64 = decode_field(&request, "rpm", operation)?;
            Ok(json!({ "grade": spin_quality_grade(stability, rpm) }))
        }
        "step" => {
            let request: StepRequest = decode_request(&request, operation)?;
            let mut state = request.state;
            let result = step_physics(
                &mut state,
                &request.stats,
                request.dt,
                request.active_technique_id.unwrap_or(SpinTechniqueId::Precision),
            );
            Ok(json!({ "state": state, "result": result }))
        }
        "manualSpin" => {
            let request: ManualSpinRequest = decode_request(&request, operation)?;
            let mut state = request.state;
            apply_manual_spin(
                &mut state,
                &request.stats,
                request.technique_id.unwrap_or(SpinTechniqueId::Precision),
                request.strength.unwrap_or(1.0),
                request.override_direction,
            );
            Ok(json!({ "state": state }))
        }
        "brake" => {
            let request: BrakeRequest = decode_request(&request, operation)?;
            let mut state = request.state;
            let previous_rpm = apply_brake_stop(&mut state);
            Ok(json!({ "state": state, "previousRpm": previous_rpm }))
        }
        "normalizeSave" => {
            let request: SaveRequest = decode_request(&request, operation)?;
            let save_json = request.save_json.ok_or_else(||
                "Missing saveJson for normalizeSave operation".to_owned())?;
            let save = decode_save_payload(&save_json, request.now_ms.unwrap_or(0.0))
                .map_err(|error| format!("Could not normalize save: {error}"))?;
            Ok(json!({ "save": save }))
        }
        "encodeSave" => {
            let request: SaveRequest = decode_request(&request, operation)?;
            let save_json = request.save_json.ok_or_else(||
                "Missing saveJson for encodeSave operation".to_owned())?;
            let save: Value = serde_json::from_str(&save_json)
                .map_err(|error| format!("Invalid save payload JSON: {error}"))?;
            let envelope = encode_save_envelope(&save, request.now_ms.unwrap_or(0.0))
                .ok_or_else(|| "Save payload must be a JSON object".to_owned())?;
            Ok(json!({ "json": envelope }))
        }
        "computeEffectiveStats" => {
            let request: EffectiveStatsRequest = decode_request(&request, operation)?;
            let catalog: EffectiveStatsCatalog = serde_json::from_value(
                request.catalog.ok_or_else(||
                    "Missing catalog for computeEffectiveStats operation".to_owned())?
            ).map_err(|error| format!("Could not load effective-stats catalog: {error}"))?;
            let save: EffectiveStatsSave = serde_json::from_value(
                request.save.ok_or_else(||
                    "Missing save for computeEffectiveStats operation".to_owned())?
            ).map_err(|error| format!("Invalid effective-stats save snapshot: {error}"))?;
            let runtime = EffectiveStatsRuntime::from_catalog(catalog);
            let result = runtime.compute(&save);
            serde_json::to_value(result)
                .map_err(|error| format!("Could not encode effective stats: {error}"))
        }
        "unlockCategoryContent" => {
            let request: ProgressionRequest = decode_request(&request, operation)?;
            let catalog: EffectiveStatsCatalog = serde_json::from_value(
                request.catalog.ok_or_else(|| "Missing catalog for unlockCategoryContent operation".to_owned())?
            ).map_err(|error| format!("Could not load progression catalog: {error}"))?;
            let mut save = request.save.ok_or_else(|| "Missing save for unlockCategoryContent operation".to_owned())?;
            let category = request.category.ok_or_else(|| "Missing category for unlockCategoryContent operation".to_owned())?;
            let result = unlock_category_content(&mut save, &catalog, &category, request.now_ms.unwrap_or(0.0))?;
            Ok(json!({ "save": save, "unlockedCount": result.unlocked_count, "label": result.label }))
        }
        "unlockAllContent" => {
            let request: ProgressionRequest = decode_request(&request, operation)?;
            let catalog: EffectiveStatsCatalog = serde_json::from_value(
                request.catalog.ok_or_else(|| "Missing catalog for unlockAllContent operation".to_owned())?
            ).map_err(|error| format!("Could not load progression catalog: {error}"))?;
            let mut save = request.save.ok_or_else(|| "Missing save for unlockAllContent operation".to_owned())?;
            unlock_all_content(&mut save, &catalog, request.now_ms.unwrap_or(0.0))?;
            Ok(json!({ "save": save }))
        }
        "equipBestLoadout" => {
            let request: ProgressionRequest = decode_request(&request, operation)?;
            let catalog: EffectiveStatsCatalog = serde_json::from_value(
                request.catalog.ok_or_else(|| "Missing catalog for equipBestLoadout operation".to_owned())?
            ).map_err(|error| format!("Could not load progression catalog: {error}"))?;
            let mut save = request.save.ok_or_else(|| "Missing save for equipBestLoadout operation".to_owned())?;
            let result = equip_best_loadout(&mut save, &catalog)?;
            Ok(json!({ "save": save, "result": {
                "changedCount": result.changed_count,
                "equipmentChanged": result.equipment_changed,
                "materialChanged": result.material_changed,
                "topName": result.top_name,
                "topEquipmentSlot": result.top_equipment_slot
            }}))
        }
        "equipmentUpgradeCost" => {
            let base_cost: f64 = decode_field(&request, "baseCost", operation)?;
            let current_level: f64 = decode_field(&request, "currentLevel", operation)?;
            Ok(json!({ "cost": get_equipment_upgrade_cost(base_cost, current_level) }))
        }
        "canUpgradeEquipment" => {
            let node: EquipmentUpgradeNode = decode_field(&request, "node", operation)?;
            let save: EquipmentUpgradeSave = decode_field(&request, "save", operation)?;
            let result = can_upgrade_equipment(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode equipment eligibility: {error}"))
        }
        "purchaseEquipmentUpgrade" => {
            let node: EquipmentUpgradeNode = decode_field(&request, "node", operation)?;
            let save: EquipmentUpgradeSave = decode_field(&request, "save", operation)?;
            let result = purchase_equipment_upgrade(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode equipment purchase: {error}"))
        }
        "equipmentManufacturingRequirements" => {
            let rarity: String = decode_field(&request, "rarity", operation)?;
            let slot: String = decode_field(&request, "slot", operation)?;
            let result = get_equipment_manufacturing_requirements(&rarity, &slot);
            serde_json::to_value(result).map_err(|error| format!("Could not encode equipment manufacturing requirements: {error}"))
        }
        "canManufactureEquipment" => {
            let node: EquipmentManufacturingNode = decode_field(&request, "node", operation)?;
            let save: EquipmentManufacturingSave = decode_field(&request, "save", operation)?;
            let result = can_manufacture_equipment(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode equipment manufacturing eligibility: {error}"))
        }
        "manufactureEquipment" => {
            let node: EquipmentManufacturingNode = decode_field(&request, "node", operation)?;
            let save: EquipmentManufacturingSave = decode_field(&request, "save", operation)?;
            let result = manufacture_equipment(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode equipment manufacturing purchase: {error}"))
        }
        "buyAllEquipmentHighestTierFirst" => {
            let nodes: Vec<EquipmentManufacturingNode> = decode_field(&request, "nodes", operation)?;
            let save: EquipmentManufacturingSave = decode_field(&request, "save", operation)?;
            let result = buy_all_equipment_highest_tier_first(&nodes, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode bulk equipment manufacturing result: {error}"))
        }
        "materialManufacturingRequirements" => {
            let tier: u32 = decode_field(&request, "tier", operation)?;
            let result = get_material_manufacturing_requirements(tier);
            serde_json::to_value(result).map_err(|error| format!("Could not encode material manufacturing requirements: {error}"))
        }
        "canManufactureMaterial" => {
            let node: MaterialManufacturingNode = decode_field(&request, "node", operation)?;
            let save: MaterialManufacturingSave = decode_field(&request, "save", operation)?;
            let result = can_manufacture_material(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode material manufacturing eligibility: {error}"))
        }
        "manufactureMaterial" => {
            let node: MaterialManufacturingNode = decode_field(&request, "node", operation)?;
            let save: MaterialManufacturingSave = decode_field(&request, "save", operation)?;
            let result = manufacture_material(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode material manufacturing purchase: {error}"))
        }
        "buyAllMaterialsHighestTierFirst" => {
            let nodes: Vec<MaterialManufacturingNode> = decode_field(&request, "nodes", operation)?;
            let save: MaterialManufacturingSave = decode_field(&request, "save", operation)?;
            let result = buy_all_materials_highest_tier_first(&nodes, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode bulk material manufacturing result: {error}"))
        }
        "getEvolutionTotalStages" => {
            let save: EvolutionManufacturingSave = decode_field(&request, "save", operation)?;
            Ok(json!({ "totalStages": get_evolution_total_stages(&save) }))
        }
        "canUnlockEvolution" => {
            let node: EvolutionManufacturingNode = decode_field(&request, "node", operation)?;
            let save: EvolutionManufacturingSave = decode_field(&request, "save", operation)?;
            let known_names: std::collections::BTreeMap<String, String> = request.get("knownNames")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid knownNames for {operation} operation: {error}"))?
                .unwrap_or_default();
            let result = can_unlock_evolution(&node, &save, &known_names);
            serde_json::to_value(result).map_err(|error| format!("Could not encode evolution eligibility: {error}"))
        }
        "getEvolutionCost" => {
            let node: EvolutionManufacturingNode = decode_field(&request, "node", operation)?;
            let stage: u32 = decode_field(&request, "stage", operation)?;
            let result = get_evolution_cost(&node, stage);
            serde_json::to_value(result).map_err(|error| format!("Could not encode evolution cost: {error}"))
        }
        "purchaseEvolution" => {
            let nodes: Vec<EvolutionManufacturingNode> = decode_field(&request, "nodes", operation)?;
            let save: EvolutionManufacturingSave = decode_field(&request, "save", operation)?;
            let evo_id: String = decode_field(&request, "evoId", operation)?;
            let now_ms: f64 = request.get("nowMs").and_then(Value::as_f64).unwrap_or(0.0);
            let result = purchase_evolution(&nodes, &save, &evo_id, now_ms);
            serde_json::to_value(result).map_err(|error| format!("Could not encode evolution purchase: {error}"))
        }
        "buyAllEvolutionsHighestTierFirst" => {
            let nodes: Vec<EvolutionManufacturingNode> = decode_field(&request, "nodes", operation)?;
            let save: EvolutionManufacturingSave = decode_field(&request, "save", operation)?;
            let action: String = decode_field(&request, "action", operation)?;
            let now_ms: f64 = request.get("nowMs").and_then(Value::as_f64).unwrap_or(0.0);
            let result = buy_all_evolutions_highest_tier_first(&nodes, &save, &action, now_ms);
            serde_json::to_value(result).map_err(|error| format!("Could not encode bulk evolution manufacturing result: {error}"))
        }
        "getTierUnlockRevCost" => {
            let tier: u32 = decode_field(&request, "tier", operation)?;
            Ok(json!({ "cost": get_tier_unlock_rev_cost(tier) }))
        }
        "canUnlockUpgrade" => {
            let node: UpgradeNode = decode_field(&request, "node", operation)?;
            let levels_map: std::collections::BTreeMap<String, f64> = request.get("levelsMap")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid levelsMap for {operation} operation: {error}"))?
                .unwrap_or_default();
            let save: UpgradeRuleSave = decode_field(&request, "save", operation)?;
            let known_names: std::collections::BTreeMap<String, String> = request.get("knownNames")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid knownNames for {operation} operation: {error}"))?
                .unwrap_or_default();
            let result = crate::upgrade_rules::can_unlock_upgrade(&node, &levels_map, &save, &known_names);
            serde_json::to_value(result).map_err(|error| format!("Could not encode upgrade eligibility: {error}"))
        }
        "getUpgradeCost" => {
            let node: UpgradeNode = decode_field(&request, "node", operation)?;
            let current_level: f64 = decode_field(&request, "currentLevel", operation)?;
            Ok(json!({ "cost": get_upgrade_cost(&node, current_level) }))
        }
        "purchaseUpgradeTierUnlock" => {
            let node: UpgradeNode = decode_field(&request, "node", operation)?;
            let levels_map: std::collections::BTreeMap<String, f64> = request.get("levelsMap")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid levelsMap for {operation} operation: {error}"))?
                .unwrap_or_default();
            let save: UpgradeRuleSave = decode_field(&request, "save", operation)?;
            let known_names: std::collections::BTreeMap<String, String> = request.get("knownNames")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid knownNames for {operation} operation: {error}"))?
                .unwrap_or_default();
            let result = purchase_upgrade_tier_unlock(&node, &levels_map, &save, &known_names);
            serde_json::to_value(result).map_err(|error| format!("Could not encode upgrade tier unlock: {error}"))
        }
        "purchaseUpgradeLevel" => {
            let node: UpgradeNode = decode_field(&request, "node", operation)?;
            let levels_map: std::collections::BTreeMap<String, f64> = request.get("levelsMap")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid levelsMap for {operation} operation: {error}"))?
                .unwrap_or_default();
            let save: UpgradeRuleSave = decode_field(&request, "save", operation)?;
            let known_names: std::collections::BTreeMap<String, String> = request.get("knownNames")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid knownNames for {operation} operation: {error}"))?
                .unwrap_or_default();
            let balance: f64 = decode_field(&request, "balance", operation)?;
            let result = purchase_upgrade_level(&node, &levels_map, &save, &known_names, balance);
            serde_json::to_value(result).map_err(|error| format!("Could not encode upgrade level purchase: {error}"))
        }
        "purchaseBulkUpgradeNodes" => {
            let nodes: Vec<UpgradeNode> = decode_field(&request, "nodes", operation)?;
            let levels_map: std::collections::BTreeMap<String, f64> = request.get("levelsMap")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid levelsMap for {operation} operation: {error}"))?
                .unwrap_or_default();
            let save: UpgradeRuleSave = decode_field(&request, "save", operation)?;
            let known_names: std::collections::BTreeMap<String, String> = request.get("knownNames")
                .cloned().map(serde_json::from_value).transpose()
                .map_err(|error| format!("Invalid knownNames for {operation} operation: {error}"))?
                .unwrap_or_default();
            let balances: std::collections::BTreeMap<String, f64> = decode_field(&request, "balances", operation)?;
            let action: String = decode_field(&request, "action", operation)?;
            let result = purchase_bulk_upgrade_nodes(&nodes, &levels_map, &save, &known_names, &balances, &action);
            serde_json::to_value(result).map_err(|error| format!("Could not encode bulk upgrade purchase: {error}"))
        }
        "canUnlockResearch" => {
            let node: ResearchNode = decode_field(&request, "node", operation)?;
            let save: ResearchSave = decode_field(&request, "save", operation)?;
            let result = can_unlock_research(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode research eligibility: {error}"))
        }
        "purchaseResearch" => {
            let node: ResearchNode = decode_field(&request, "node", operation)?;
            let save: ResearchSave = decode_field(&request, "save", operation)?;
            let result = purchase_research(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode research purchase: {error}"))
        }
        "computePrestigeReward" => {
            let save: Value = decode_field(&request, "save", operation)?;
            let tiers: Vec<PrestigeTier> = decode_field(&request, "tiers", operation)?;
            Ok(json!({ "reward": compute_prestige_reward(&save, &tiers) }))
        }
        "performPrestigeReset" => {
            let save: Value = decode_field(&request, "save", operation)?;
            let tiers: Vec<PrestigeTier> = decode_field(&request, "tiers", operation)?;
            let now_ms: u64 = decode_field(&request, "nowMs", operation)?;
            Ok(json!({ "save": perform_prestige_reset(&save, &tiers, now_ms) }))
        }
        "prestigeUpgradeCost" => {
            let node: PrestigeUpgradeNode = decode_field(&request, "node", operation)?;
            let current_level: f64 = decode_field(&request, "currentLevel", operation)?;
            Ok(json!({ "cost": get_prestige_upgrade_cost(&node, current_level) }))
        }
        "canPurchasePrestigeUpgrade" => {
            let node: PrestigeUpgradeNode = decode_field(&request, "node", operation)?;
            let save: PrestigeUpgradeSave = decode_field(&request, "save", operation)?;
            let result = can_purchase_prestige_upgrade(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode prestige eligibility: {error}"))
        }
        "purchasePrestigeUpgrade" => {
            let node: PrestigeUpgradeNode = decode_field(&request, "node", operation)?;
            let save: PrestigeUpgradeSave = decode_field(&request, "save", operation)?;
            let result = purchase_prestige_upgrade(&node, &save);
            serde_json::to_value(result).map_err(|error| format!("Could not encode prestige purchase: {error}"))
        }
        "calibrationCost" => {
            let base_cost_rev: f64 = decode_field(&request, "baseCostRev", operation)?;
            let cost_growth: f64 = decode_field(&request, "costGrowth", operation)?;
            let current_level: f64 = decode_field(&request, "currentLevel", operation)?;
            Ok(json!({ "cost": calibration_cost(base_cost_rev, cost_growth, current_level) }))
        }
        "purchaseCalibration" => {
            let mut save: Value = decode_field(&request, "save", operation)?;
            let id: String = decode_field(&request, "id", operation)?;
            let base_cost_rev: f64 = decode_field(&request, "baseCostRev", operation)?;
            let cost_growth: f64 = decode_field(&request, "costGrowth", operation)?;
            let max_level: f64 = decode_field(&request, "maxLevel", operation)?;
            let (purchased, cost, level) = purchase_calibration(
                &mut save, &id, base_cost_rev, cost_growth, max_level
            );
            Ok(json!({ "save": save, "purchased": purchased, "cost": cost, "level": level }))
        }
        "unlockTuning" => {
            let mut save: Value = decode_field(&request, "save", operation)?;
            let id: String = decode_field(&request, "id", operation)?;
            let cost: f64 = decode_field(&request, "cost", operation)?;
            let research_id: Option<String> = request.get("researchId")
                .and_then(Value::as_str).map(str::to_owned);
            let (purchased, cost) = unlock_tuning(&mut save, &id, cost, research_id.as_deref());
            Ok(json!({ "save": save, "purchased": purchased, "cost": cost }))
        }
        "selectTuning" => {
            let mut save: Value = decode_field(&request, "save", operation)?;
            let id: String = decode_field(&request, "id", operation)?;
            let selected = select_tuning(&mut save, &id);
            Ok(json!({ "save": save, "selected": selected }))
        }
        "maintenanceCost" => {
            let save: Value = decode_field(&request, "save", operation)?;
            Ok(json!({ "cost": maintenance_cost(&save) }))
        }
        "purchaseMaintenance" => {
            let mut save: Value = decode_field(&request, "save", operation)?;
            let (purchased, cost) = purchase_maintenance(&mut save);
            Ok(json!({ "save": save, "purchased": purchased, "cost": cost }))
        }
        "applyFixedRevolutionReward" => {
            let mut save: Value = decode_field(&request, "save", operation)?;
            let signed_revolutions_delta: f64 = decode_field(&request, "signedRevolutionsDelta", operation)?;
            let earned = apply_fixed_revolution_reward(&mut save, signed_revolutions_delta);
            Ok(json!({ "save": save, "earned": earned }))
        }
        "checksum" => {
            let request: ChecksumRequest = decode_request(&request, operation)?;
            let json_text = request.json.ok_or_else(||
                "Missing json for checksum operation".to_owned())?;
            Ok(json!({ "checksum": compute_save_checksum(&json_text) }))
        }
        other => Err(format!("Unknown operation: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearing_kinematics_dispatch_matches_reference_and_defaults() {
        let default = process_json(r#"{ "operation": "computeBearingKinematics" }"#)
            .expect("default bearing kinematics should dispatch");
        let explicit = process_json(r#"{ "operation": "computeBearingKinematics", "pitchR": 0.386, "ballR": 0.088 }"#)
            .expect("explicit bearing kinematics should dispatch");
        assert_eq!(default, explicit);
        let cage = default["cageRatio"].as_f64().unwrap();
        let cage_spin = default["ballSpinPerCageRatio"].as_f64().unwrap();
        let outer_spin = default["ballSpinPerOuterRatio"].as_f64().unwrap();
        let world_spin = default["ballWorldSpinRatio"].as_f64().unwrap();
        assert!((cage - (0.386 + 0.088) / (2.0 * 0.386)).abs() < 1e-12);
        assert!((cage_spin - (0.386 - 0.088) / 0.088).abs() < 1e-12);
        assert!((outer_spin - cage * cage_spin).abs() < 1e-12);
        assert!((world_spin - cage - outer_spin).abs() < 1e-12);
    }
    #[test]
    fn missing_operation_has_a_stable_error() {
        assert_eq!(process_json("{}").unwrap_err(), "Missing operation");
        assert_eq!(process_json(r#"{"operation":null}"#).unwrap_err(), "Missing operation");
    }

    #[test]
    fn unknown_operation_is_resolved_before_unrelated_fields() {
        assert_eq!(
            process_json(r#"{"operation":"notAnOperation","state":17}"#).unwrap_err(),
            "Unknown operation: notAnOperation"
        );
    }

    const TEST_CATALOG: &str = r#"{
      "materials": [{
        "id": "test_material", "name": "Test material", "tier": 1,
        "density": 1.0, "stiffness": 1.0, "roughness": 0.5, "metalness": 0.0,
        "colorHex": 16777215, "accentHex": 16777215, "acousticPitch": 1.0,
        "acousticDamping": 1.0, "unlockCost": 0.0, "costCurrency": "spinPoints",
        "description": "", "tradeoff": "", "stats": {}
      }],
      "bearingUpgrades": {}, "bodyUpgrades": {}, "equipment": [], "evolutions": [],
      "research": [], "prestigeTiers": [], "prestigeUpgrades": [], "calibrations": [], "tunings": []
    }"#;

    #[test]
    fn effective_stats_dispatch_uses_canonical_catalog_runtime() {
        let request = json!({
            "operation": "computeEffectiveStats",
            "catalog": serde_json::from_str::<Value>(TEST_CATALOG).unwrap(),
            "save": json!({"selectedMaterialId": "test_material"})
        });
        let result = process_json(&request.to_string()).expect("effective stats should compute");
        assert_eq!(result["bodyMaterial"]["id"], "test_material");
        assert_eq!(result["massGrams"], 22.0);
    }

    #[test]
    fn effective_stats_dispatch_validates_required_inputs() {
        assert_eq!(
            process_json(r#"{"operation":"computeEffectiveStats"}"#).unwrap_err(),
            "Missing catalog for computeEffectiveStats operation"
        );
        let missing_save = json!({
            "operation": "computeEffectiveStats",
            "catalog": serde_json::from_str::<Value>(TEST_CATALOG).unwrap()
        });
        assert_eq!(
            process_json(&missing_save.to_string()).unwrap_err(),
            "Missing save for computeEffectiveStats operation"
        );
    }

    #[test]
    fn progression_helpers_are_available_through_shared_dispatcher() {
        let catalog = json!({
            "materials": [{
                "id":"m1","name":"Base","tier":1,"density":1.0,"stiffness":1.0,
                "roughness":0.5,"metalness":0.0,"colorHex":16777215,"accentHex":16777215,
                "acousticPitch":1.0,"acousticDamping":1.0,"unlockCost":0.0,
                "costCurrency":"spinPoints","description":"","tradeoff":"","stats":{}
            }],
            "bearingUpgradeIds":["br_a"],"bodyUpgradeIds":[],
            "bearingUpgrades":{"br_a":{}},"bodyUpgrades":{},
            "equipment":[{"id":"eq_best","slot":"bearing","name":"Best","quality":99.0,"unlockCost":10.0}],
            "evolutions":[],"research":[],"prestigeTiers":[],"prestigeUpgrades":[],
            "calibrations":[],"tunings":[{"id":"tune_balanced","effect":{}}]
        });
        let unlock = json!({
            "operation":"unlockCategoryContent","catalog":catalog,
            "save":{"bearingUpgrades":{},"unlockedTierIds":[]},"category":"bearings","nowMs":42.0
        });
        let unlocked = process_json(&unlock.to_string()).expect("category unlock should dispatch");
        assert_eq!(unlocked["unlockedCount"], 2);
        assert_eq!(unlocked["save"]["bearingUpgrades"]["br_a"], 1);

        let equip = json!({
            "operation":"equipBestLoadout","catalog":catalog,
            "save":{"unlockedEquipment":["eq_best"],"equipmentLevels":{},
                "equipped":{},"unlockedMaterials":["m1"],"selectedMaterialId":"m1",
                "activeTuningId":"tune_balanced"}
        });
        let equipped = process_json(&equip.to_string()).expect("equip-best should dispatch");
        assert_eq!(equipped["save"]["equipped"]["bearing"], "eq_best");
        assert_eq!(equipped["result"]["equipmentChanged"], 1);
    }

    #[test]
    fn missing_operation_payload_has_stable_error() {
        assert_eq!(
            process_json(r#"{"operation":"normalizeSave"}"#).unwrap_err(),
            "Missing saveJson for normalizeSave operation"
        );
    }
    #[test]
    fn newly_exposed_equipment_research_and_prestige_operations_dispatch() {
        let equipment = process_json(&json!({
            "operation":"purchaseEquipmentUpgrade",
            "node":{"id":"eq_test","maxUpgradeLevel":3.0,"upgradeBaseCost":120.0},
            "save":{"spinPoints":120.0,"unlockedEquipment":["eq_test"],"equipmentLevels":{}}
        }).to_string()).expect("equipment upgrade should dispatch");
        assert_eq!(equipment["purchased"], true);
        assert_eq!(equipment["spinPoints"], 0.0);
        assert_eq!(equipment["equipmentLevels"]["eq_test"], 1.0);

        let research = process_json(&json!({
            "operation":"purchaseResearch",
            "node":{"id":"res_test","name":"Test","cost":25.0,"prerequisites":[]},
            "save":{"research":[],"prestigeTier":0,"researchData":25.0}
        }).to_string()).expect("research purchase should dispatch");
        assert_eq!(research["purchased"], true);
        assert_eq!(research["save"]["research"], json!(["res_test"]));
        assert_eq!(research["save"]["researchData"], 0.0);

        let prestige = process_json(&json!({
            "operation":"purchasePrestigeUpgrade",
            "node":{"id":"prestige_test","baseCost":10.0,"costGrowth":2.0,"maxLevel":3.0,"minPrestigeTier":1.0},
            "save":{"prestigeTier":1.0,"prestigeTokens":10.0,"prestigeUpgrades":{}}
        }).to_string()).expect("prestige upgrade should dispatch");
        assert_eq!(prestige["purchased"], true);
        assert_eq!(prestige["prestigeTokens"], 0.0);
        assert_eq!(prestige["prestigeUpgrades"]["prestige_test"], 1.0);
    }

    #[test]
    fn prestige_reward_and_reset_dispatch_preserve_reference_behavior() {
        let tiers = json!([
            {"tier":1.0,"tokenRewardBase":12.0},
            {"tier":2.0,"tokenRewardBase":24.0}
        ]);
        let save = json!({
            "prestigeTier":0,"prestigeCount":4,
            "stats":{"lifetimeSpinPoints":10000.0},
            "currencies":{"spinPoints":900.0,"researchData":123.99,"materials":234.99,"revolutions":567.25,"prestigeTokens":11.75},
            "bearingUpgrades":{"br_test":2},"bodyUpgrades":{"bd_test":3},
            "unlockedTierIds":["tier_test"],"unlockedMaterials":["plastic_abs","titanium"],
            "selectedMaterialId":"titanium","unlockedEquipment":["eq_custom"],
            "equipmentLevels":{"eq_custom":8},"equipped":{"bearing":"eq_custom"},
            "evolutions":{"evo_keep":3},"research":["res_keep"],
            "prestigeUpgrades":{"pr_keep":2},"bearingCondition":40,"mechanicalCondition":50
        });
        let reward = process_json(&json!({
            "operation":"computePrestigeReward","save":save,"tiers":tiers
        }).to_string()).expect("prestige reward should dispatch");
        assert_eq!(reward["reward"], 13.0);
        let reset = process_json(&json!({
            "operation":"performPrestigeReset","save":save,"tiers":tiers,"nowMs":123456.0
        }).to_string()).expect("prestige reset should dispatch");
        let next = &reset["save"];
        assert_eq!(next["currencies"]["spinPoints"], 0.0);
        assert_eq!(next["currencies"]["researchData"], 30.0);
        assert_eq!(next["currencies"]["materials"], 70.0);
        assert_eq!(next["currencies"]["revolutions"], 567.25);
        assert_eq!(next["currencies"]["prestigeTokens"], 24.75);
        assert_eq!(next["prestigeTier"], 1.0);
        assert_eq!(next["prestigeCount"], 5.0);
        assert_eq!(next["bearingUpgrades"], json!({}));
        assert_eq!(next["bodyUpgrades"], json!({}));
        assert_eq!(next["evolutions"]["evo_keep"], 3);
        assert_eq!(next["research"], json!(["res_keep"]));
        assert_eq!(next["prestigeUpgrades"]["pr_keep"], 2);
        assert_eq!(next["savedAt"], 123456.0);
    }

    #[test]
    fn equipment_manufacturing_operations_dispatch() {
        let node = json!({
            "id":"eq_dispatch_test","name":"Dispatch Test","slot":"bearing",
            "rarity":"precision","quality":50.0,"unlockCost":100.0,
            "costCurrency":"materials","minPrestige":0
        });
        let save = json!({
            "currencies":{"spinPoints":0.0,"researchData":0.0,"materials":100.0,"revolutions":60.0,"prestigeTokens":0.0},
            "prestigeTier":0,"research":[],"unlockedEquipment":[],"equipped":{}
        });
        let requirements = process_json(r#"{"operation":"equipmentManufacturingRequirements","rarity":"precision","slot":"bearing"}"#)
            .expect("requirements should dispatch");
        assert_eq!(requirements["revCost"], 60.0);

        let eligibility = process_json(&json!({
            "operation":"canManufactureEquipment","node":node,"save":save
        }).to_string()).expect("eligibility should dispatch");
        assert_eq!(eligibility["canManufacture"], true);

        let purchase = process_json(&json!({
            "operation":"manufactureEquipment","node":node,"save":save
        }).to_string()).expect("purchase should dispatch");
        assert_eq!(purchase["purchased"], true);
        assert_eq!(purchase["currencies"]["materials"], 0.0);
        assert_eq!(purchase["currencies"]["revolutions"], 0.0);
        assert_eq!(purchase["unlockedEquipment"], json!(["eq_dispatch_test"]));
        assert_eq!(purchase["equipped"]["bearing"], "eq_dispatch_test");

        let bulk = process_json(&json!({
            "operation":"buyAllEquipmentHighestTierFirst",
            "nodes":[node],
            "save":save
        }).to_string()).expect("bulk purchase should dispatch");
        assert_eq!(bulk["purchases"], 1);
        assert_eq!(bulk["topId"], "eq_dispatch_test");
        assert_eq!(bulk["unlockedEquipment"], json!(["eq_dispatch_test"]));
    }

    #[test]
    fn material_manufacturing_operations_dispatch() {
        let node = json!({
            "id":"mat_dispatch_test","name":"Dispatch Material","tier":4,
            "unlockCost":100.0,"costCurrency":"spinPoints"
        });
        let save = json!({
            "currencies":{"spinPoints":100.0,"researchData":0.0,"materials":0.0,"revolutions":40.0,"prestigeTokens":0.0},
            "research":[],"unlockedMaterials":[],"selectedMaterialId":"starter"
        });
        let requirements = process_json(r#"{"operation":"materialManufacturingRequirements","tier":7}"#)
            .expect("requirements should dispatch");
        assert_eq!(requirements["revCost"], 360.0);
        assert_eq!(requirements["researchId"], "res_met_2");

        let eligibility = process_json(&json!({
            "operation":"canManufactureMaterial","node":node,"save":save
        }).to_string()).expect("eligibility should dispatch");
        assert_eq!(eligibility["canManufacture"], true);

        let purchase = process_json(&json!({
            "operation":"manufactureMaterial","node":node,"save":save
        }).to_string()).expect("purchase should dispatch");
        assert_eq!(purchase["purchased"], true);
        assert_eq!(purchase["currencies"]["spinPoints"], 0.0);
        assert_eq!(purchase["currencies"]["revolutions"], 0.0);
        assert_eq!(purchase["unlockedMaterials"], json!(["mat_dispatch_test"]));
        assert_eq!(purchase["selectedMaterialId"], "mat_dispatch_test");

        let bulk = process_json(&json!({
            "operation":"buyAllMaterialsHighestTierFirst","nodes":[node],"save":save
        }).to_string()).expect("bulk purchase should dispatch");
        assert_eq!(bulk["purchases"], 1);
        assert_eq!(bulk["topId"], "mat_dispatch_test");
        assert_eq!(bulk["selectedMaterialId"], "mat_dispatch_test");
    }

    #[test]
    fn evolution_total_stages_and_eligibility_dispatch() {
        let save = json!({
            "currencies": {}, "evolutions": {"a": 2, "b": 3},
            "evolutionHistory": [], "prestigeTier": 0,
            "bearingUpgrades": {}, "bodyUpgrades": {}
        });
        let total = process_json(&json!({
            "operation": "getEvolutionTotalStages", "save": save
        }).to_string()).expect("total stages should dispatch");
        assert_eq!(total["totalStages"], 5);

        let node = json!({
            "id":"target","category":"hybrid","name":"Target","stages":2,
            "prerequisites":["pre"],"minPrestige":2,"minBearingNodes":3,
            "minBodyNodes":4,"costSpinPoints":0,"costResearch":0,
            "costMaterials":0,"costRevolutions":null,"costPrestige":null
        });
        let locked = process_json(&json!({
            "operation":"canUnlockEvolution","node":node,
            "save":{"currencies":{},"evolutions":{},"evolutionHistory":[],
                "prestigeTier":0,"bearingUpgrades":{},"bodyUpgrades":{}},
            "knownNames":{"pre":"Prerequisite"}
        }).to_string()).expect("eligibility should dispatch");
        assert_eq!(locked["unlocked"], false);
        assert_eq!(locked["reason"], "Requires Prestige Tier 2");
    }

    #[test]
    fn evolution_cost_dispatch_matches_staged_purchase_costs() {
        let node = json!({
            "id":"evo_cost_test","category":"bearing","name":"Cost Test",
            "stages":3,"prerequisites":[],"minPrestige":0,
            "minBearingNodes":null,"minBodyNodes":null,
            "costSpinPoints":100.0,"costResearch":2.0,"costMaterials":3.0,
            "costRevolutions":10.0,"costPrestige":2.0
        });
        let first = process_json(&json!({
            "operation":"getEvolutionCost","node":node,"stage":0
        }).to_string()).expect("first-stage evolution cost should dispatch");
        assert_eq!(first["spinPoints"], 100.0);
        assert_eq!(first["researchData"], 2.0);
        assert_eq!(first["materials"], 3.0);
        assert_eq!(first["revolutions"], 10.0);
        assert_eq!(first["prestigeTokens"], 2.0);

        let second = process_json(&json!({
            "operation":"getEvolutionCost","node":node,"stage":1
        }).to_string()).expect("second-stage evolution cost should dispatch");
        assert_eq!(second["spinPoints"], 190.0);
        assert_eq!(second["researchData"], 4.0);
        assert_eq!(second["materials"], 6.0);
        assert_eq!(second["revolutions"], 19.0);
        assert_eq!(second["prestigeTokens"], 4.0);

        let fallback_node = json!({
            "id":"evo_cost_fallback","category":"body","name":"Fallback",
            "stages":2,"prerequisites":[],"minPrestige":0,
            "minBearingNodes":null,"minBodyNodes":null,
            "costSpinPoints":100.0,"costResearch":0.0,"costMaterials":0.0,
            "costRevolutions":null,"costPrestige":null
        });
        let fallback = process_json(&json!({
            "operation":"getEvolutionCost","node":fallback_node,"stage":1
        }).to_string()).expect("fallback evolution cost should dispatch");
        assert_eq!(fallback["revolutions"], 44.0);
    }

    #[test]
    fn evolution_manufacturing_operations_dispatch() {
        let node = json!({
            "id":"evo_dispatch_test","category":"bearing","name":"Dispatch Evolution",
            "stages":2,"prerequisites":[],"minPrestige":0,
            "minBearingNodes":1.0,"minBodyNodes":null,
            "costSpinPoints":100.0,"costResearch":2.0,"costMaterials":3.0,
            "costRevolutions":0.0,"costPrestige":null
        });
        let save = json!({
            "currencies":{"spinPoints":1000.0,"researchData":100.0,"materials":100.0,"revolutions":100.0,"prestigeTokens":10.0},
            "evolutions":{},"evolutionHistory":[],"prestigeTier":0,
            "bearingUpgrades":{"fixture":1.0},"bodyUpgrades":{}
        });
        let purchase = process_json(&json!({
            "operation":"purchaseEvolution","nodes":[node],"save":save,"evoId":"evo_dispatch_test","nowMs":123.0
        }).to_string()).expect("evolution purchase should dispatch");
        assert_eq!(purchase["purchased"], true);
        assert_eq!(purchase["stage"], 1);
        assert_eq!(purchase["currencies"]["spinPoints"], 900.0);
        assert_eq!(purchase["currencies"]["researchData"], 98.0);
        assert_eq!(purchase["currencies"]["materials"], 97.0);
        assert_eq!(purchase["evolutions"]["evo_dispatch_test"], 1);
        assert_eq!(purchase["evolutionHistory"][0]["timestamp"], 123.0);

        let bulk = process_json(&json!({
            "operation":"buyAllEvolutionsHighestTierFirst","nodes":[node],"save":save,"action":"buy","nowMs":456.0
        }).to_string()).expect("bulk evolution purchase should dispatch");
        assert_eq!(bulk["purchases"], 1);
        assert_eq!(bulk["evolutions"]["evo_dispatch_test"], 1);
        assert_eq!(bulk["evolutionHistory"][0]["timestamp"], 456.0);
    }


    #[test]
    fn evolution_dispatch_preserves_stage_costs_and_affordability() {
        let node = json!({
            "id":"evo_stage_test","category":"bearing","name":"Stage Test",
            "stages":3,"prerequisites":[],"minPrestige":0,
            "minBearingNodes":null,"minBodyNodes":null,
            "costSpinPoints":100.0,"costResearch":2.0,"costMaterials":3.0,
            "costRevolutions":10.0,"costPrestige":2.0
        });
        let save = json!({
            "currencies":{"spinPoints":1000.0,"researchData":100.0,"materials":100.0,"revolutions":100.0,"prestigeTokens":20.0},
            "evolutions":{},"evolutionHistory":[],"prestigeTier":0,
            "bearingUpgrades":{},"bodyUpgrades":{}
        });
        let first = process_json(&json!({
            "operation":"purchaseEvolution","nodes":[node],"save":save,
            "evoId":"evo_stage_test","nowMs":10.0
        }).to_string()).expect("first evolution stage should dispatch");
        assert_eq!(first["purchased"], true);
        assert_eq!(first["cost"]["revolutions"], 10.0);
        assert_eq!(first["cost"]["prestigeTokens"], 2.0);
        assert_eq!(first["evolutionHistory"][0]["stage"], 1);

        let second_save = json!({
            "currencies":first["currencies"],
            "evolutions":first["evolutions"],
            "evolutionHistory":first["evolutionHistory"],
            "prestigeTier":0,"bearingUpgrades":{},"bodyUpgrades":{}
        });
        let second = process_json(&json!({
            "operation":"purchaseEvolution","nodes":[node],"save":second_save,
            "evoId":"evo_stage_test","nowMs":20.0
        }).to_string()).expect("second evolution stage should dispatch");
        assert_eq!(second["purchased"], true);
        assert_eq!(second["stage"], 2);
        assert_eq!(second["cost"]["spinPoints"], 190.0);
        assert_eq!(second["cost"]["researchData"], 4.0);
        assert_eq!(second["cost"]["materials"], 6.0);
        assert_eq!(second["cost"]["revolutions"], 19.0);
        assert_eq!(second["cost"]["prestigeTokens"], 4.0);
        assert_eq!(second["evolutionHistory"][0]["timestamp"], 20.0);

        let fallback_node = json!({
            "id":"evo_fallback_test","category":"body","name":"Fallback Test",
            "stages":2,"prerequisites":[],"minPrestige":0,
            "minBearingNodes":null,"minBodyNodes":null,
            "costSpinPoints":100.0,"costResearch":0.0,"costMaterials":0.0,
            "costRevolutions":null,"costPrestige":null
        });
        let fallback = process_json(&json!({
            "operation":"purchaseEvolution","nodes":[fallback_node],
            "save":{"currencies":{"spinPoints":100.0,"researchData":0.0,"materials":0.0,"revolutions":25.0,"prestigeTokens":0.0},
                "evolutions":{},"evolutionHistory":[],"prestigeTier":0},
            "evoId":"evo_fallback_test","nowMs":30.0
        }).to_string()).expect("fallback REV cost should dispatch");
        assert_eq!(fallback["purchased"], true);
        assert_eq!(fallback["cost"]["revolutions"], 25.0);

        let unaffordable = process_json(&json!({
            "operation":"purchaseEvolution","nodes":[fallback_node],
            "save":{"currencies":{"spinPoints":99.0,"researchData":0.0,"materials":0.0,"revolutions":100.0,"prestigeTokens":0.0},
                "evolutions":{},"evolutionHistory":[],"prestigeTier":0},
            "evoId":"evo_fallback_test","nowMs":40.0
        }).to_string()).expect("unaffordable evolution should return a result");
        assert_eq!(unaffordable["purchased"], false);
        assert_eq!(unaffordable["cost"]["spinPoints"], 100.0);
        assert_eq!(unaffordable["evolutions"], json!({}));
    }

    #[test]
    fn tier_unlock_cost_dispatch_matches_reference_table() {
        for (tier, expected) in [
            (0, 0.0), (1, 0.0), (2, 15.0), (3, 45.0), (4, 120.0),
            (5, 280.0), (6, 650.0), (7, 1500.0), (8, 3500.0),
            (9, 8000.0), (10, 18000.0), (11, 39600.0),
        ] {
            let result = process_json(&json!({
                "operation":"getTierUnlockRevCost","tier":tier
            }).to_string()).expect("tier unlock cost should dispatch");
            assert_eq!(result["cost"], expected);
        }
    }

    #[test]
    fn upgrade_purchase_operations_dispatch() {
        let node = json!({
            "id":"upgrade_dispatch_test","name":"Dispatch Upgrade","familyId":"test",
            "costCurrency":"spinPoints","tier":1,"baseCost":10.0,"costGrowth":2.0,
            "maxLevel":3,"prerequisites":[],"minPrestige":null
        });
        let save = json!({"prestigeTier":0,"revolutions":100.0,"unlockedTierIds":[]});
        let eligibility = process_json(&json!({
            "operation":"canUnlockUpgrade","node":node,"levelsMap":{},
            "save":save,"knownNames":{}
        }).to_string()).expect("upgrade eligibility should dispatch");
        assert_eq!(eligibility["unlocked"], true);

        let single = process_json(&json!({
            "operation":"purchaseUpgradeLevel","node":node,"levelsMap":{},
            "save":save,"knownNames":{},"balance":100.0
        }).to_string()).expect("single upgrade should dispatch");
        assert_eq!(single["purchased"], true);
        assert_eq!(single["cost"], 10.0);
        assert_eq!(single["level"], 1.0);
        assert_eq!(single["balance"], 90.0);
        assert_eq!(single["levelsMap"]["upgrade_dispatch_test"], 1.0);

        let bulk = process_json(&json!({
            "operation":"purchaseBulkUpgradeNodes","nodes":[node],"levelsMap":{},
            "save":save,"knownNames":{},"balances":{"spinPoints":100.0},"action":"buy"
        }).to_string()).expect("bulk upgrade should dispatch");
        assert_eq!(bulk["purchases"], 1);
        assert_eq!(bulk["levelsMap"]["upgrade_dispatch_test"], 1.0);
        assert_eq!(bulk["currencies"]["spinPoints"], 90.0);

        let tier_node = json!({
            "id":"tier_dispatch_test","name":"Tier Upgrade","familyId":"test",
            "costCurrency":"spinPoints","tier":2,"baseCost":10.0,"costGrowth":2.0,
            "maxLevel":0,"prerequisites":[],"minPrestige":null
        });
        let tier = process_json(&json!({
            "operation":"purchaseUpgradeTierUnlock","node":tier_node,
            "levelsMap":{},"save":{"prestigeTier":0,"revolutions":20.0,"unlockedTierIds":[]},
            "knownNames":{}
        }).to_string()).expect("tier unlock should dispatch");
        assert_eq!(tier["purchased"], true);
        assert_eq!(tier["cost"], 15.0);
        assert_eq!(tier["revolutions"], 5.0);
        assert_eq!(tier["unlockedTierIds"], json!(["tier_dispatch_test"]));
    }

    #[test]
    fn newly_exposed_engineering_economy_and_maintenance_operations_dispatch() {
        let calibration = process_json(&json!({
            "operation":"purchaseCalibration",
            "id":"cal_test","baseCostRev":5.0,"costGrowth":2.0,"maxLevel":3.0,
            "save":{"currencies":{"revolutions":5.0},"calibrationLevels":{}}
        }).to_string()).expect("calibration purchase should dispatch");
        assert_eq!(calibration["purchased"], true);
        assert_eq!(calibration["level"], 1.0);
        assert_eq!(calibration["save"]["currencies"]["revolutions"], 0.0);

        let tuning = process_json(&json!({
            "operation":"unlockTuning","id":"tune_test","cost":4.0,
            "save":{"currencies":{"revolutions":4.0},"research":[]}
        }).to_string()).expect("tuning unlock should dispatch");
        assert_eq!(tuning["purchased"], true);
        assert_eq!(tuning["save"]["activeTuningId"], "tune_test");

        let reward = process_json(&json!({
            "operation":"applyFixedRevolutionReward","signedRevolutionsDelta":1.25,
            "save":{"stats":{"fractionalRevolutions":0.0,"totalRevolutions":0.0},"currencies":{"revolutions":0.0}}
        }).to_string()).expect("revolution reward should dispatch");
        assert_eq!(reward["earned"], 1.0);
        assert_eq!(reward["save"]["stats"]["totalRevolutions"], 1.0);
        assert_eq!(reward["save"]["currencies"]["revolutions"], 1.0);

        let maintenance = process_json(&json!({
            "operation":"purchaseMaintenance",
            "save":{"bearingCondition":50.0,"mechanicalCondition":50.0,"prestigeTier":0,
                "currencies":{"spinPoints":100.0},"stats":{"totalMaintenanceCount":0}}
        }).to_string()).expect("maintenance purchase should dispatch");
        assert_eq!(maintenance["purchased"], true);
        assert_eq!(maintenance["save"]["bearingCondition"], 100.0);
        assert_eq!(maintenance["save"]["mechanicalCondition"], 100.0);
        assert_eq!(maintenance["save"]["stats"]["totalMaintenanceCount"], 1.0);
    }


    #[test]
    fn upgrade_total_level_dispatch_matches_typescript_sums() {
        let save = json!({
            "bearingUpgrades":{"br_ball_mat_1":2.0,"br_cage_1":3.0},
            "bodyUpgrades":{"bd_housing_1":4.0,"bd_center_hub_1":1.0}
        });
        let bearing = process_json(&json!({
            "operation":"getBearingUpgradeTotalLevels","save":save
        }).to_string()).expect("bearing total should dispatch");
        let body = process_json(&json!({
            "operation":"getBodyUpgradeTotalLevels","save":save
        }).to_string()).expect("body total should dispatch");
        assert_eq!(bearing["totalLevels"], 5.0);
        assert_eq!(body["totalLevels"], 5.0);

        let empty = process_json(r#"{ "operation":"getBearingUpgradeTotalLevels", "save":{} }"#)
            .expect("missing upgrade map should sum to zero");
        assert_eq!(empty["totalLevels"], 0.0);
    }

    #[test]
    fn spin_quality_grade_dispatch_matches_reference_thresholds() {
        for (stability, rpm, expected) in [
            (100.0, 29.99, "D"),
            (52.0, 180.0, "C"),
            (74.0, 180.0, "B"),
            (94.0, 180.0, "A"),
            (72.0, 5040.0, "S"),
            (84.0, 5040.0, "S+"),
            (94.0, 5040.0, "S++"),
        ] {
            let result = process_json(&json!({
                "operation":"getSpinQualityGrade","stability":stability,"rpm":rpm
            }).to_string()).expect("spin quality grade should dispatch");
            assert_eq!(result["grade"], expected);
        }
    }


    #[test]
    fn bulk_evolution_upgrade_action_only_advances_owned_paths() {
        let node = json!({
            "id":"evo_bulk_upgrade_test","category":"bearing","name":"Bulk Upgrade Test",
            "stages":3,"prerequisites":[],"minPrestige":0,
            "minBearingNodes":null,"minBodyNodes":null,
            "costSpinPoints":100.0,"costResearch":0.0,"costMaterials":0.0,
            "costRevolutions":0.0,"costPrestige":null
        });
        let save = json!({
            "currencies":{"spinPoints":200.0,"researchData":0.0,"materials":0.0,"revolutions":0.0,"prestigeTokens":0.0},
            "evolutions":{"evo_bulk_upgrade_test":1},"evolutionHistory":[],
            "prestigeTier":0,"bearingUpgrades":{},"bodyUpgrades":{}
        });

        let upgraded = process_json(&json!({
            "operation":"buyAllEvolutionsHighestTierFirst",
            "nodes":[node],"save":save,"action":"upgrade","nowMs":789.0
        }).to_string()).expect("bulk evolution upgrade should dispatch");
        assert_eq!(upgraded["purchases"], 1);
        assert_eq!(upgraded["evolutions"]["evo_bulk_upgrade_test"], 2);
        assert_eq!(upgraded["currencies"]["spinPoints"], 10.0);
        assert_eq!(upgraded["evolutionHistory"][0]["stage"], 2);
        assert_eq!(upgraded["evolutionHistory"][0]["timestamp"], 789.0);

        let buy_owned = process_json(&json!({
            "operation":"buyAllEvolutionsHighestTierFirst",
            "nodes":[node],"save":save,"action":"buy","nowMs":900.0
        }).to_string()).expect("bulk buy should skip already-owned evolution");
        assert_eq!(buy_owned["purchases"], 0);
        assert_eq!(buy_owned["evolutions"]["evo_bulk_upgrade_test"], 1);
    }

}
