package com.vyavora.biometrics

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo native Kotlin module exposing BiometricPrompt/device-credential step-up contract.
 * Voice alone is never identity proof (Docs/08_ANDROID_AND_VOICE.md Section 10).
 */
class VyavoraBiometricsModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("VyavoraBiometrics")

        AsyncFunction("isAvailable") {
            // Stubbed capability check; binds to BiometricManager in native Android build.
            mapOf(
                "available" to false,
                "reason" to "NATIVE_BRIDGE_NOT_ATTACHED"
            )
        }

        AsyncFunction("authenticateStepUp") { request: Map<String, Any?> ->
            val reason = request["reason"] as? String
                ?: throw IllegalArgumentException("reason is required for step-up prompt")
            val challengeId = request["challengeId"] as? String
                ?: throw IllegalArgumentException("challengeId is required for step-up prompt")

            // Never falsely succeed when native BiometricPrompt is unavailable.
            mapOf(
                "status" to "UNAVAILABLE",
                "authenticated" to false,
                "challengeId" to challengeId,
                "reason" to reason
            )
        }
    }
}
