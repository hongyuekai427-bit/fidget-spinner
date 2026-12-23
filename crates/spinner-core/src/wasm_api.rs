//! Minimal JSON-in/JSON-out WebAssembly boundary for the deterministic physics core.
//! The browser host owns rendering, persistence, scheduling, and audio.

use crate::effective_stats::EffectiveStats;
use crate::physics_sim::{apply_brake_stop, apply_manual_spin, step_physics, StepResult};
use crate::save_data::{compute_save_checksum, decode_save_payload, encode_save_envelope};
use crate::{PhysicsState, SpinTechniqueId};
use serde::Deserialize;
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

fn js_error(context: &str, error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&format!("{context}: {error}"))
}

fn encode(value: &Value) -> Result<String, JsValue> {
    serde_json::to_string(value).map_err(|error| js_error("Could not encode physics result", error))
}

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

/// Executes one deterministic simulation step. All scheduling remains host-owned.
#[wasm_bindgen]
pub fn step_physics_json(request_json: &str) -> Result<String, JsValue> {
    let request: StepRequest = serde_json::from_str(request_json)
        .map_err(|error| js_error("Invalid stepPhysics request", error))?;
    let mut state = request.state;
    let result: StepResult = step_physics(
        &mut state,
        &request.stats,
        request.dt,
        request.active_technique_id.unwrap_or(SpinTechniqueId::Precision),
    );
    encode(&json!({ "state": state, "result": result }))
}

/// Applies one manual flick to a supplied state snapshot.
#[wasm_bindgen]
pub fn apply_manual_spin_json(request_json: &str) -> Result<String, JsValue> {
    let request: ManualSpinRequest = serde_json::from_str(request_json)
        .map_err(|error| js_error("Invalid applyManualSpin request", error))?;
    let mut state = request.state;
    apply_manual_spin(
        &mut state,
        &request.stats,
        request.technique_id.unwrap_or(SpinTechniqueId::Precision),
        request.strength.unwrap_or(1.0),
        request.override_direction,
    );
    encode(&json!({ "state": state }))
}

/// Applies the emergency brake and returns the previous RPM with the new state.
#[wasm_bindgen]
pub fn apply_brake_stop_json(request_json: &str) -> Result<String, JsValue> {
    let request: BrakeRequest = serde_json::from_str(request_json)
        .map_err(|error| js_error("Invalid applyBrakeStop request", error))?;
    let mut state = request.state;
    let previous_rpm = apply_brake_stop(&mut state);
    encode(&json!({ "state": state, "previousRpm": previous_rpm }))
}

/// Normalize a V1 save payload or verify and normalize a checksummed envelope.
/// The browser host supplies its current timestamp for deterministic fallback behavior.
#[wasm_bindgen]
pub fn normalize_save_json(save_json: &str, now_ms: f64) -> Result<String, JsValue> {
    let save = decode_save_payload(save_json, now_ms)
        .map_err(|error| js_error("Could not normalize save", error))?;
    encode(&save)
}

/// Create a TypeScript-compatible timestamped V1 save envelope from a JSON payload.
#[wasm_bindgen]
pub fn encode_save_envelope_json(save_json: &str, now_ms: f64) -> Result<String, JsValue> {
    let save: Value = serde_json::from_str(save_json)
        .map_err(|error| js_error("Invalid save payload JSON", error))?;
    encode_save_envelope(&save, now_ms)
        .ok_or_else(|| JsValue::from_str("Save payload must be a JSON object"))
}

/// Compute the TypeScript-compatible FNV-1a checksum for an exact JSON string.
#[wasm_bindgen]
pub fn compute_save_checksum_json(json_text: &str) -> String {
    compute_save_checksum(json_text)
}

/// Shared operation dispatcher matching the native C ABI JSON contract.
/// Returns a JSON error object on failure, as the native ABI does.
#[wasm_bindgen]
pub fn process_json(request_json: &str) -> String {
    let result = (|| -> Result<String, JsValue> {
        let request: Value = serde_json::from_str(request_json)
            .map_err(|error| js_error("Invalid request JSON", error))?;
        let operation = request.get("operation").and_then(Value::as_str)
            .ok_or_else(|| JsValue::from_str("Missing operation"))?;
        match operation {
            "step" => step_physics_json(request_json),
            "manualSpin" => apply_manual_spin_json(request_json),
            "brake" => apply_brake_stop_json(request_json),
            "normalizeSave" => {
                let save_json = request.get("saveJson").and_then(Value::as_str)
                    .ok_or_else(|| JsValue::from_str("Missing saveJson for normalizeSave operation"))?;
                let now_ms = request.get("nowMs").and_then(Value::as_f64).unwrap_or(0.0);
                let normalized = normalize_save_json(save_json, now_ms)?;
                let save: Value = serde_json::from_str(&normalized)
                    .map_err(|error| js_error("Could not decode normalized save", error))?;
                encode(&json!({ "save": save }))
            }
            "encodeSave" => {
                let save_json = request.get("saveJson").and_then(Value::as_str)
                    .ok_or_else(|| JsValue::from_str("Missing saveJson for encodeSave operation"))?;
                let now_ms = request.get("nowMs").and_then(Value::as_f64).unwrap_or(0.0);
                let envelope = encode_save_envelope_json(save_json, now_ms)?;
                encode(&json!({ "json": envelope }))
            }
            "checksum" => {
                let json_text = request.get("json").and_then(Value::as_str)
                    .ok_or_else(|| JsValue::from_str("Missing json for checksum operation"))?;
                encode(&json!({ "checksum": compute_save_checksum_json(json_text) }))
            }
            other => Err(JsValue::from_str(&format!("Unknown operation: {other}"))),
        }
    })();
    match result {
        Ok(response) => response,
        Err(error) => {
            let message = error.as_string().unwrap_or_else(|| "Core operation failed".to_owned());
            encode(&json!({ "error": message }))
                .unwrap_or_else(|_| "{\\"error\\":\\"Core operation failed\\"}".to_owned())
        }
    }
}

/// Identifies the ABI version independently of the JavaScript package version.
#[wasm_bindgen]
pub fn core_abi_version() -> u32 {
    1
}
