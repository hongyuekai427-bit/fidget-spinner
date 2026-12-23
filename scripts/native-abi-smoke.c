#include "spinner_core.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
 const char *request = "{\"operation\":\"brake\",\"state\":{\"angularVelocity\":0,\"angularAcceleration\":0,\"angle\":0,\"rpm\":0,\"direction\":0,\"angularMomentum\":0,\"temperatureC\":24,\"vibration\":0,\"stability\":45,\"spinQuality\":\"D\",\"isSpinning\":false,\"currentSpinTime\":0,\"lastSpinTime\":0,\"currentSpinPeakRpm\":0,\"lastSpinPeakRpm\":0,\"bearingCondition\":82,\"mechanicalCondition\":88,\"lastTorqueFriction\":0,\"lastTorqueAero\":0,\"estimatedRemainingSec\":0}}";
 size_t len=0; assert(spinner_core_abi_version()==1);
 uint8_t *out=spinner_core_process_json((const uint8_t*)request,strlen(request),&len);
 assert(out && len>0); assert(strstr((const char*)out,"\"result\":0")!=NULL);
 assert(strstr((const char*)out,"\"isSpinning\":false")!=NULL);
 spinner_core_free_buffer(out,len);
 const char *bad="{bad"; len=0;
 out=spinner_core_process_json((const uint8_t*)bad,strlen(bad),&len);
 assert(out && strstr((const char*)out,"\"error\"")!=NULL);
 spinner_core_free_buffer(out,len);
 puts("Native C ABI smoke test passed: ABI, brake operation, and error handling.");
 return 0;
}
