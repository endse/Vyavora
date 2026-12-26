package com.vyavora.biometrics

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.Promise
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

        // --- The app lock: the phone's own fingerprint, face, PIN, pattern or password ---

        Function("hasPhoneLock") {
            val keyguard = appContext.reactContext?.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            keyguard?.isDeviceSecure ?: false
        }

        AsyncFunction("unlock") { title: String, promise: Promise ->
            val activity = appContext.currentActivity as? FragmentActivity
            if (activity == null) {
                promise.resolve("CANCELLED")
            } else {
                activity.runOnUiThread { askToUnlock(activity, title, promise) }
            }
        }

        AsyncFunction("hideInRecents") { hide: Boolean ->
            val activity = appContext.currentActivity
            if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                activity.runOnUiThread { activity.setRecentsScreenshotEnabled(!hide) }
            }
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

    /** Answers once. A wrong finger is not an answer: the phone lets the person try again. */
    private fun askToUnlock(activity: FragmentActivity, title: String, promise: Promise) {
        // Android ignores a prompt while the app is away, and would then never answer.
        if (activity.supportFragmentManager.isStateSaved) {
            promise.resolve("CANCELLED")
            return
        }
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = promise.resolve("UNLOCKED")

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) =
                promise.resolve(if (errorCode == BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL) "NO_PHONE_LOCK" else "CANCELLED")
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                // Every Android version takes this pair; the strong kind with a PIN is refused on Android 9 and 10.
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                .build()
        )
    }
}
