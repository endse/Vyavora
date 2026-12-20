package com.vyavora.voice

/**
 * Voice session state machine per Docs/08_ANDROID_AND_VOICE.md Section 9.
 *
 * Canonical flow:
 * STANDBY -> WAKE_DETECTED -> LISTENING -> PROCESSING -> SPEAKING -> LISTENING
 * Side transitions: MUTED, PAUSED, RECONNECTING, ERROR, ENDED
 *
 * Inactivity policy: initial 20s, adaptively up to 60s, user configurable.
 * Never times out during active speech, pending tool execution, or confirmation.
 */
enum class VoiceState {
    STANDBY,
    WAKE_DETECTED,
    LISTENING,
    PROCESSING,
    SPEAKING,
    MUTED,
    PAUSED,
    RECONNECTING,
    ERROR,
    ENDED
}

enum class VoiceEvent {
    WAKE,
    SESSION_START,
    SPEECH_END,
    RESPONSE_START,
    RESPONSE_END,
    BARGE_IN,
    MUTE,
    UNMUTE,
    PAUSE,
    RESUME,
    CONNECTION_LOST,
    RECONNECTED,
    FAIL,
    RESET,
    END
}

data class VoiceInactivityConfig(
    val initialTimeoutMs: Long = 20_000L,
    val maxTimeoutMs: Long = 60_000L,
    val currentTimeoutMs: Long = 20_000L
)

class VoiceStateMachine(
    initialState: VoiceState = VoiceState.STANDBY,
    val inactivityConfig: VoiceInactivityConfig = VoiceInactivityConfig()
) {
    var state: VoiceState = initialState
        private set

    fun canTransition(event: VoiceEvent): Boolean {
        return nextState(state, event) != null
    }

    fun transition(event: VoiceEvent): VoiceState {
        val next = nextState(state, event)
            ?: throw IllegalStateException("Invalid voice transition: $state + $event")
        state = next
        return next
    }

    fun canTimeout(
        isActiveSpeech: Boolean,
        isPendingToolExecution: Boolean,
        isAwaitingConfirmation: Boolean
    ): Boolean {
        if (isActiveSpeech || isPendingToolExecution || isAwaitingConfirmation) {
            return false
        }
        return state == VoiceState.LISTENING || state == VoiceState.PAUSED
    }

    companion object {
        fun nextState(current: VoiceState, event: VoiceEvent): VoiceState? = when (current) {
            VoiceState.STANDBY -> when (event) {
                VoiceEvent.WAKE, VoiceEvent.SESSION_START -> VoiceState.WAKE_DETECTED
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.WAKE_DETECTED -> when (event) {
                VoiceEvent.SESSION_START -> VoiceState.LISTENING
                VoiceEvent.MUTE -> VoiceState.MUTED
                VoiceEvent.PAUSE -> VoiceState.PAUSED
                VoiceEvent.CONNECTION_LOST -> VoiceState.RECONNECTING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.LISTENING -> when (event) {
                VoiceEvent.SPEECH_END -> VoiceState.PROCESSING
                VoiceEvent.MUTE -> VoiceState.MUTED
                VoiceEvent.PAUSE -> VoiceState.PAUSED
                VoiceEvent.CONNECTION_LOST -> VoiceState.RECONNECTING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.PROCESSING -> when (event) {
                VoiceEvent.RESPONSE_START -> VoiceState.SPEAKING
                VoiceEvent.BARGE_IN -> VoiceState.LISTENING
                VoiceEvent.CONNECTION_LOST -> VoiceState.RECONNECTING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.SPEAKING -> when (event) {
                VoiceEvent.RESPONSE_END, VoiceEvent.BARGE_IN -> VoiceState.LISTENING
                VoiceEvent.MUTE -> VoiceState.MUTED
                VoiceEvent.PAUSE -> VoiceState.PAUSED
                VoiceEvent.CONNECTION_LOST -> VoiceState.RECONNECTING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.MUTED -> when (event) {
                VoiceEvent.UNMUTE -> VoiceState.LISTENING
                VoiceEvent.PAUSE -> VoiceState.PAUSED
                VoiceEvent.CONNECTION_LOST -> VoiceState.RECONNECTING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.PAUSED -> when (event) {
                VoiceEvent.RESUME -> VoiceState.LISTENING
                VoiceEvent.CONNECTION_LOST -> VoiceState.RECONNECTING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.RECONNECTING -> when (event) {
                VoiceEvent.RECONNECTED -> VoiceState.LISTENING
                VoiceEvent.FAIL -> VoiceState.ERROR
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.ERROR -> when (event) {
                VoiceEvent.RESET -> VoiceState.STANDBY
                VoiceEvent.END -> VoiceState.ENDED
                else -> null
            }
            VoiceState.ENDED -> when (event) {
                VoiceEvent.RESET -> VoiceState.STANDBY
                else -> null
            }
        }
    }
}
