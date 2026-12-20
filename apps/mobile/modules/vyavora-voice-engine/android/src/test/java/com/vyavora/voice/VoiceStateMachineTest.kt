package com.vyavora.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceStateMachineTest {
    @Test
    fun canonicalVoiceLifecycleTransitionsSucceed() {
        val sm = VoiceStateMachine()
        assertEquals(VoiceState.STANDBY, sm.state)
        assertEquals(VoiceState.WAKE_DETECTED, sm.transition(VoiceEvent.WAKE))
        assertEquals(VoiceState.LISTENING, sm.transition(VoiceEvent.SESSION_START))
        assertEquals(VoiceState.PROCESSING, sm.transition(VoiceEvent.SPEECH_END))
        assertEquals(VoiceState.SPEAKING, sm.transition(VoiceEvent.RESPONSE_START))
        assertEquals(VoiceState.LISTENING, sm.transition(VoiceEvent.RESPONSE_END))
    }

    @Test
    fun bargeInInterruptsSpeakingToListening() {
        val sm = VoiceStateMachine(VoiceState.SPEAKING)
        assertEquals(VoiceState.LISTENING, sm.transition(VoiceEvent.BARGE_IN))
    }

    @Test(expected = IllegalStateException::class)
    fun invalidTransitionFromStandbyToSpeakingThrows() {
        val sm = VoiceStateMachine()
        sm.transition(VoiceEvent.RESPONSE_START)
    }

    @Test
    fun inactivityTimeoutRespects20sTo60sBoundsAndActiveGuards() {
        val sm = VoiceStateMachine(VoiceState.LISTENING)
        assertEquals(20_000L, sm.inactivityConfig.initialTimeoutMs)
        assertEquals(60_000L, sm.inactivityConfig.maxTimeoutMs)
        assertTrue(sm.canTimeout(isActiveSpeech = false, isPendingToolExecution = false, isAwaitingConfirmation = false))
        assertFalse(sm.canTimeout(isActiveSpeech = true, isPendingToolExecution = false, isAwaitingConfirmation = false))
        assertFalse(sm.canTimeout(isActiveSpeech = false, isPendingToolExecution = true, isAwaitingConfirmation = false))
        assertFalse(sm.canTimeout(isActiveSpeech = false, isPendingToolExecution = false, isAwaitingConfirmation = true))
    }
}
