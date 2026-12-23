#ifndef SPINNER_CORE_H
#define SPINNER_CORE_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
uint32_t spinner_core_abi_version(void);
/* JSON request: {operation: step|manualSpin|brake, state, ...}. The payload\n * and response fields match the WebAssembly API. Returns an owned UTF-8 JSON\n * buffer; release exactly once with spinner_core_free_buffer. */
uint8_t *spinner_core_process_json(const uint8_t *input_ptr, size_t input_len, size_t *output_len);
void spinner_core_free_buffer(uint8_t *ptr, size_t len);
#ifdef __cplusplus
}
#endif
#endif
