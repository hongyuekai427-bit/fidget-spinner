#ifndef SPINNER_CORE_H
#define SPINNER_CORE_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
uint32_t spinner_core_abi_version(void);
/* JSON requests share the WebAssembly operation contract:
 * Physics: {operation: step|manualSpin|brake, state, ...}
 * Save: {operation: normalizeSave|encodeSave, saveJson, nowMs}
 * Checksum: {operation: checksum, json}
 * Returns an owned UTF-8 JSON buffer; release exactly once with
 * spinner_core_free_buffer. */
uint8_t *spinner_core_process_json(const uint8_t *input_ptr, size_t input_len, size_t *output_len);
void spinner_core_free_buffer(uint8_t *ptr, size_t len);
#ifdef __cplusplus
}
#endif
#endif
