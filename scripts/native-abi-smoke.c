#include "spinner_core.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static char *copy_output(const uint8_t *output, size_t length) {
    char *text = (char *)malloc(length + 1);
    assert(text != NULL);
    memcpy(text, output, length);
    text[length] = '\0';
    return text;
}

static void assert_error_response(const char *request, const char *expected) {
    size_t length = 0;
    uint8_t *output = spinner_core_process_json(
        (const uint8_t *)request, strlen(request), &length);
    assert(output != NULL && length > 0);
    char *text = copy_output(output, length);
    assert(strstr(text, "\"error\"") != NULL);
    assert(strstr(text, expected) != NULL);
    free(text);
    spinner_core_free_buffer(output, length);
}

int main(void) {
    const char *request =
        "{\"operation\":\"brake\",\"state\":{"
        "\"angularVelocity\":0,\"angularAcceleration\":0,\"angle\":0,"
        "\"rpm\":0,\"direction\":0,\"angularMomentum\":0,"
        "\"temperatureC\":24,\"vibration\":0,\"stability\":45,"
        "\"spinQuality\":\"D\",\"isSpinning\":false,"
        "\"currentSpinTime\":0,\"lastSpinTime\":0,"
        "\"currentSpinPeakRpm\":0,\"lastSpinPeakRpm\":0,"
        "\"bearingCondition\":82,\"mechanicalCondition\":88,"
        "\"lastTorqueFriction\":0,\"lastTorqueAero\":0,"
        "\"estimatedRemainingSec\":0}}";
    size_t length = 0;
    assert(spinner_core_abi_version() == 1);
    uint8_t *output = spinner_core_process_json(
        (const uint8_t *)request, strlen(request), &length);
    assert(output != NULL && length > 0);
    char *text = copy_output(output, length);
    assert(strstr(text, "\"previousRpm\":0") != NULL);
    assert(strstr(text, "\"isSpinning\":false") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    const char *save_request =
        "{\"operation\":\"normalizeSave\",\"saveJson\":\"{\\\"version\\\":1,\\\"currencies\\\":{}}\",\"nowMs\":1700000000000}";
    length = 0;
    output = spinner_core_process_json(
        (const uint8_t *)save_request, strlen(save_request), &length);
    assert(output != NULL && length > 0);
    text = copy_output(output, length);
    assert(strstr(text, "\"savedAt\":1700000000000") != NULL);
    assert(strstr(text, "\"spinPoints\":0") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    const char *encode_request =
        "{\"operation\":\"encodeSave\",\"saveJson\":\"{\\\"version\\\":1,\\\"currencies\\\":{\\\"spinPoints\\\":0}}\",\"nowMs\":1700000000001}";
    length = 0;
    output = spinner_core_process_json(
        (const uint8_t *)encode_request, strlen(encode_request), &length);
    assert(output != NULL && length > 0);
    text = copy_output(output, length);
    assert(strstr(text, "\"json\"") != NULL);
    assert(strstr(text, "INFINITE_SPIN_SAVE") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    const char *checksum_request =
        "{\"operation\":\"checksum\",\"json\":\"{}\"}";
    length = 0;
    output = spinner_core_process_json(
        (const uint8_t *)checksum_request, strlen(checksum_request), &length);
    assert(output != NULL && length > 0);
    text = copy_output(output, length);
    assert(strstr(text, "\"checksum\"") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    const char *effective_stats_request =
        "{\\"operation\\":\\"computeEffectiveStats\\","
        "\\"catalogJson\\":\\"{\\\\\\"materials\\\\\\":[{\\\\\\"id\\\\\\":\\\\\\"test_material\\\\\\",\\\\\\"name\\\\\\":\\\\\\"Test material\\\\\\",\\\\\\"tier\\\\\\":1,\\\\\\"density\\\\\\":1,\\\\\\"stiffness\\\\\\":1,\\\\\\"roughness\\\\\\":0.5,\\\\\\"metalness\\\\\\":0,\\\\\\"colorHex\\\\\\":16777215,\\\\\\"accentHex\\\\\\":16777215,\\\\\\"acousticPitch\\\\\\":1,\\\\\\"acousticDamping\\\\\\":1,\\\\\\"unlockCost\\\\\\":0,\\\\\\"costCurrency\\\\\\":\\\\\\"spinPoints\\\\\\",\\\\\\"description\\\\\\":\\\\\\"\\\\\\",\\\\\\"tradeoff\\\\\\":\\\\\\"\\\\\\",\\\\\\"stats\\\\\\":{}}],\\\\\\"bearingUpgrades\\\\\\":{},\\\\\\"bodyUpgrades\\\\\\":{},\\\\\\"equipment\\\\\\":[],\\\\\\"evolutions\\\\\\":[],\\\\\\"research\\\\\\":[],\\\\\\"prestigeTiers\\\\\\":[],\\\\\\"prestigeUpgrades\\\\\\":[],\\\\\\"calibrations\\\\\\":[],\\\\\\"tunings\\\\\\":[]}\\\","
        "\\"saveJson\\":\\"{\\\\\\"selectedMaterialId\\\\\\":\\\\\\"test_material\\\\\\"}\\\"}";
    length = 0;
    output = spinner_core_process_json(
        (const uint8_t *)effective_stats_request, strlen(effective_stats_request), &length);
    assert(output != NULL && length > 0);
    text = copy_output(output, length);
    assert(strstr(text, "\\"bodyMaterial\\":{") != NULL);
    assert(strstr(text, "\\"id\\":\\"test_material\\"") != NULL);
    assert(strstr(text, "\\"massGrams\\":22") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    const char *unknown_request = "{\"operation\":\"notAnOperation\"}";
    length = 0;
    output = spinner_core_process_json(
        (const uint8_t *)unknown_request, strlen(unknown_request), &length);
    assert(output != NULL && length > 0);
    text = copy_output(output, length);
    assert(strstr(text, "\"error\"") != NULL);
    assert(strstr(text, "Unknown operation") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    const char *invalid = "{bad";
    length = 0;
    output = spinner_core_process_json(
        (const uint8_t *)invalid, strlen(invalid), &length);
    assert(output != NULL && length > 0);
    text = copy_output(output, length);
    assert(strstr(text, "\"error\"") != NULL);
    free(text);
    spinner_core_free_buffer(output, length);

    assert_error_response("{}", "Missing operation");
    assert_error_response(
        "{\"operation\":\"notAnOperation\",\"state\":17}",
        "Unknown operation: notAnOperation");
    assert_error_response(
        "{\"operation\":\"normalizeSave\"}",
        "Missing saveJson for normalizeSave operation");
    assert_error_response(
        "{\"operation\":\"step\"}",
        "Invalid step request");

    puts("Native C ABI smoke test passed: ABI, physics, save normalization/encoding, effective-stats dispatch, checksum, and error handling.");
    return 0;
}
