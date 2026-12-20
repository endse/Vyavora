package com.vyavora.biometrics

import android.os.Build
import androidx.biometric.BiometricManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo native Kotlin module exposing BiometricManager / device-credential step-up capability.
 * Voice alone is never identity proof (Docs/08_ANDROID_AND_VOICE.md Section 10).
 */
class VyavoraBiometricsModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("VyavoraBiometrics")

        Function("isNativeBacked") {
            true
        }

        AsyncFunction("isAvailable") {
            val ctx = appContext.reactContext
            if (ctx == null) {
                mapOf(
                    "available" to false,
                    "reason" to "NO_REACT_CONTEXT",
                    "deviceModel" to Build.MODEL,
                    "androidVersion" to Build.VERSION.RELEASE,
                    "nativeBacked" to true
                )
            } else {
                val manager = BiometricManager.from(ctx)
                val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL
                val code = manager.canAuthenticate(authenticators)
                val available = code == BiometricManager.BIOMETRIC_SUCCESS
                val reason = when (code) {
                    BiometricManager.BIOMETRIC_SUCCESS -> "READY"
                    BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "NONE_ENROLLED"
                    BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "NO_HARDWARE"
                    BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "HW_UNAVAILABLE"
                    else -> "STATUS_$code"
                }
                mapOf(
                    "available" to available,
                    "reason" to reason,
                    "deviceModel" to Build.MODEL,
                    "androidVersion" to Build.VERSION.RELEASE,
                    "nativeBacked" to true
                )
            }
        }

        AsyncFunction("authenticateStepUp") { request: Map<String, Any?> ->
            val reason = request["reason"] as? String
                ?: throw IllegalArgumentException("reason is required for step-up prompt")
            val challengeId = request["challengeId"] as? String
                ?: throw IllegalArgumentException("challengeId is required for step-up prompt")

            // Full interactive BiometricPrompt dialog binds in Phase 2 auth UI.
            // Never falsely succeed when prompt is not completed.
            mapOf(
                "status" to "UNAVAILABLE",
                "authenticated" to false,
                "challengeId" to challengeId,
                "reason" to reason
            )
        }
    }
}
