//! Shared JSON operation dispatcher used by native and WebAssembly hosts.
//!
//! Keeping request decoding and operation routing here prevents the two host
//! adapters from drifting in accepted inputs, defaults, and error responses.

use crate::catalog_runtime::EffectiveStatsRuntime;
use crate::effective_stats::{EffectiveStats, EffectiveStatsCatalog, EffectiveStatsSave};
use crate::physics_sim::{apply_brake_stop, apply_manual_spin, step_physics};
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

/// Process one JSON request and return either its result object or a stable error.
pub fn process_json(request_json: &str) -> Result<Value, String> {
    let request: Value = serde_json::from_str(request_json)
        .map_err(|error| format!("Invalid request JSON: {error}"))?;
    let operation = request.get("operation").and_then(Value::as_str)
        .ok_or_else(|| "Missing operation".to_owned())?;

    match operation {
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
}
