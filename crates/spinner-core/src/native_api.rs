//! Stable JSON-in/JSON-out C ABI for native desktop hosts.
use crate::api::process_json;
use serde_json::{json, Value};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::slice;

const MAX_REQUEST_BYTES: usize = 16 * 1024 * 1024;

fn error_json(message: impl Into<String>) -> Vec<u8> {
    serde_json::to_vec(&json!({"error":message.into()}))
        .unwrap_or_else(|_| b"{\\"error\\":\\"Native core error\\"}".to_vec())
}

fn into_buffer(bytes: Vec<u8>, output_len: *mut usize) -> *mut u8 {
    let boxed = bytes.into_boxed_slice();
    let len = boxed.len();
    let ptr = Box::into_raw(boxed) as *mut u8;
    // SAFETY: output_len was checked by the exported caller.
    unsafe { output_len.write(len) };
    ptr
}

/// Process one UTF-8 JSON request. The operation and payload fields are handled
/// by the same dispatcher used by the WebAssembly boundary. Free the returned
/// buffer with spinner_core_free_buffer.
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
        process_json(text)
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
