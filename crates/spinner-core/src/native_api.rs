//! Stable JSON-in/JSON-out C ABI for native desktop hosts.
use crate::effective_stats::EffectiveStats;
use crate::physics_sim::{apply_brake_stop, apply_manual_spin, step_physics};
use crate::save_data::{compute_save_checksum, decode_save_payload, encode_save_envelope};
use crate::{PhysicsState, SpinTechniqueId};
use serde::Deserialize;
use serde_json::{json, Value};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::slice;
const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRequest {
    operation: String,
    #[serde(default)] state: Option<PhysicsState>,
    #[serde(default)] save_json: Option<String>,
    #[serde(default)] json: Option<String>,
    #[serde(default)] now_ms: Option<f64>,
    #[serde(default)] stats: Option<EffectiveStats>,
    #[serde(default)] dt: f64,
    #[serde(default)] active_technique_id: Option<SpinTechniqueId>,
    #[serde(default)] technique_id: Option<SpinTechniqueId>,
    #[serde(default)] strength: Option<f64>,
    #[serde(default)] override_direction: Option<i8>,
}
fn execute(json_text: &str) -> Result<Value, String> {
    let request: NativeRequest = serde_json::from_str(json_text)
        .map_err(|e| format!("Invalid request JSON: {e}"))?;
    match request.operation.as_str() {
        "normalizeSave" => {
            let json_text = request.save_json.as_deref().ok_or("Missing saveJson for normalizeSave operation")?;
            let save = decode_save_payload(json_text, request.now_ms.unwrap_or(0.0))
                .map_err(|e| e.to_string())?;
            Ok(json!({"save":save}))
        }
        "encodeSave" => {
            let json_text = request.save_json.as_deref().ok_or("Missing saveJson for encodeSave operation")?;
            let save: Value = serde_json::from_str(json_text).map_err(|e| format!("Invalid save JSON: {e}"))?;
            let envelope = encode_save_envelope(&save, request.now_ms.unwrap_or(0.0))
                .ok_or("Save payload must be a JSON object")?;
            Ok(json!({"json":envelope}))
        }
        "checksum" => {
            let json_text = request.json.as_deref().ok_or("Missing json for checksum operation")?;
            Ok(json!({"checksum":compute_save_checksum(json_text)}))
        }
        "step" => {
            let mut state = request.state.ok_or("Missing state for step operation")?;
            let stats = request.stats.ok_or("Missing stats for step operation")?;
            let result = step_physics(&mut state, &stats, request.dt,
                request.active_technique_id.unwrap_or(SpinTechniqueId::Precision));
            Ok(json!({"state":state,"result":result}))
        }
        "manualSpin" => {
            let mut state = request.state.ok_or("Missing state for manualSpin operation")?;
            let stats = request.stats.ok_or("Missing stats for manualSpin operation")?;
            apply_manual_spin(&mut state, &stats,
                request.technique_id.unwrap_or(SpinTechniqueId::Precision),
                request.strength.unwrap_or(1.0), request.override_direction);
            Ok(json!({"state":state}))
        }
        "brake" => {
            let mut state = request.state.ok_or("Missing state for brake operation")?;
            let previous_rpm = apply_brake_stop(&mut state);
            Ok(json!({"state":state,"previousRpm":previous_rpm}))
        }
        other => Err(format!("Unknown operation: {other}")),
    }
}
fn error_json(message: impl Into<String>) -> Vec<u8> {
    serde_json::to_vec(&json!({"error":message.into()}))
        .unwrap_or_else(|_| b"{\"error\":\"Native core error\"}".to_vec())
}
fn into_buffer(bytes: Vec<u8>, output_len: *mut usize) -> *mut u8 {
    let boxed = bytes.into_boxed_slice();
    let len = boxed.len();
    let ptr = Box::into_raw(boxed) as *mut u8;
    // SAFETY: output_len was checked by the exported caller.
    unsafe { output_len.write(len) };
    ptr
}

/// Process one UTF-8 JSON request. The operation and payload fields match the
/// WebAssembly JSON boundary. Free the returned buffer with spinner_core_free_buffer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spinner_core_process_json(
    input_ptr: *const u8, input_len: usize, output_len: *mut usize
) -> *mut u8 {
    if output_len.is_null() { return std::ptr::null_mut(); }
    if input_ptr.is_null() || input_len == 0 || input_len > MAX_REQUEST_BYTES {
        return into_buffer(error_json("Input pointer or length is invalid"), output_len);
    }
    let result = catch_unwind(AssertUnwindSafe(|| {
        // SAFETY: caller guarantees input_ptr references input_len readable bytes.
        let input = unsafe { slice::from_raw_parts(input_ptr, input_len) };
        let text = std::str::from_utf8(input).map_err(|e| format!("Input is not UTF-8: {e}"))?;
        execute(text)
    }));
    let bytes = match result {
        Ok(Ok(value)) => serde_json::to_vec(&value).unwrap_or_else(|e| error_json(e.to_string())),
        Ok(Err(error)) => error_json(error),
        Err(_) => error_json("Rust core panicked while processing request"),
    };
    into_buffer(bytes, output_len)
}

/// # Safety
/// ptr and len must be the exact pair returned by process_json, freed once only.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spinner_core_free_buffer(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 { return; }
    let slice_ptr = std::ptr::slice_from_raw_parts_mut(ptr, len);
    // SAFETY: upheld by the C ABI ownership contract.
    unsafe { drop(Box::from_raw(slice_ptr)); }
}
#[unsafe(no_mangle)]
pub extern "C" fn spinner_core_abi_version() -> u32 { 1 }
