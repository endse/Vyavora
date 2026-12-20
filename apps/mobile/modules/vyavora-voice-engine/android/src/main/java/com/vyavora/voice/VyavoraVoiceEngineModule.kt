package com.vyavora.voice

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo native Kotlin module exposing Vyavora's voice session state machine.
 * Audio transport, AEC/NS/VAD, and foreground microphone service wire here in later phases.
 */
class VyavoraVoiceEngineModule : Module() {
    private val stateMachine = VoiceStateMachine()

    override fun definition() = ModuleDefinition {
        Name("VyavoraVoiceEngine")

        Events("onStateChanged", "onBargeIn", "onError")

        Function("isNativeBacked") {
            true
        }

        Function("getState") {
            stateMachine.state.name
        }

        Function("getInactivityConfig") {
            mapOf(
                "initialTimeoutMs" to stateMachine.inactivityConfig.initialTimeoutMs,
                "maxTimeoutMs" to stateMachine.inactivityConfig.maxTimeoutMs,
                "currentTimeoutMs" to stateMachine.inactivityConfig.currentTimeoutMs
            )
        }

        Function("transition") { eventName: String ->
            val event = VoiceEvent.valueOf(eventName)
            val previous = stateMachine.state
            val next = stateMachine.transition(event)
            sendEvent(
                "onStateChanged",
                mapOf(
                    "previousState" to previous.name,
                    "currentState" to next.name,
                    "event" to event.name
                )
            )
            if (event == VoiceEvent.BARGE_IN) {
                sendEvent("onBargeIn", mapOf("fromState" to previous.name))
            }
            next.name
        }
    }
}
