import { describe, expect, it } from 'vitest';
import {
  VoiceStateMachine,
  DEFAULT_VOICE_INACTIVITY_CONFIG,
} from '../src/native/voice-engine';

describe('VoiceStateMachine', () => {
  it('starts in STANDBY with 20s initial and 60s max inactivity config', () => {
    const sm = new VoiceStateMachine();
    expect(sm.state).toBe('STANDBY');
    expect(sm.inactivityConfig.initialTimeoutMs).toBe(20_000);
    expect(sm.inactivityConfig.maxTimeoutMs).toBe(60_000);
    expect(sm.inactivityConfig.currentTimeoutMs).toBe(20_000);
    expect(DEFAULT_VOICE_INACTIVITY_CONFIG.initialTimeoutMs).toBe(20_000);
    expect(DEFAULT_VOICE_INACTIVITY_CONFIG.maxTimeoutMs).toBe(60_000);
  });

  it('supports canonical full-duplex voice cycle', () => {
    const sm = new VoiceStateMachine();
    expect(sm.transition('WAKE')).toBe('WAKE_DETECTED');
    expect(sm.transition('SESSION_START')).toBe('LISTENING');
    expect(sm.transition('SPEECH_END')).toBe('PROCESSING');
    expect(sm.transition('RESPONSE_START')).toBe('SPEAKING');
    expect(sm.transition('RESPONSE_END')).toBe('LISTENING');
  });

  it('supports barge-in from SPEAKING and PROCESSING back to LISTENING', () => {
    const speakingSm = new VoiceStateMachine('SPEAKING');
    expect(speakingSm.transition('BARGE_IN')).toBe('LISTENING');

    const processingSm = new VoiceStateMachine('PROCESSING');
    expect(processingSm.transition('BARGE_IN')).toBe('LISTENING');
  });

  it('supports MUTED, PAUSED, RECONNECTING, ERROR, and ENDED transitions', () => {
    const sm = new VoiceStateMachine('LISTENING');
    expect(sm.transition('MUTE')).toBe('MUTED');
    expect(sm.transition('UNMUTE')).toBe('LISTENING');
    expect(sm.transition('PAUSE')).toBe('PAUSED');
    expect(sm.transition('RESUME')).toBe('LISTENING');
    expect(sm.transition('CONNECTION_LOST')).toBe('RECONNECTING');
    expect(sm.transition('RECONNECTED')).toBe('LISTENING');
    expect(sm.transition('FAIL')).toBe('ERROR');
    expect(sm.transition('RESET')).toBe('STANDBY');
    expect(sm.transition('END')).toBe('ENDED');
    expect(sm.transition('RESET')).toBe('STANDBY');
  });

  it('rejects invalid state transitions', () => {
    const sm = new VoiceStateMachine('STANDBY');
    expect(sm.canTransition('RESPONSE_START')).toBe(false);
    expect(() => sm.transition('RESPONSE_START')).toThrow(/Invalid voice transition/);
    expect(() => sm.transition('BARGE_IN')).toThrow(/Invalid voice transition/);
  });

  it('clamps configurable inactivity timeout between 20s and 60s', () => {
    const low = new VoiceStateMachine('LISTENING', { currentTimeoutMs: 5_000 });
    expect(low.inactivityConfig.currentTimeoutMs).toBe(20_000);

    const high = new VoiceStateMachine('LISTENING', { currentTimeoutMs: 120_000 });
    expect(high.inactivityConfig.currentTimeoutMs).toBe(60_000);
  });

  it('never times out during active speech, pending tool execution, or pending confirmation', () => {
    const sm = new VoiceStateMachine('LISTENING');
    expect(
      sm.canTimeout({
        isActiveSpeech: false,
        isPendingToolExecution: false,
        isAwaitingConfirmation: false,
      }),
    ).toBe(true);
    expect(
      sm.canTimeout({
        isActiveSpeech: true,
        isPendingToolExecution: false,
        isAwaitingConfirmation: false,
      }),
    ).toBe(false);
    expect(
      sm.canTimeout({
        isActiveSpeech: false,
        isPendingToolExecution: true,
        isAwaitingConfirmation: false,
      }),
    ).toBe(false);
    expect(
      sm.canTimeout({
        isActiveSpeech: false,
        isPendingToolExecution: false,
        isAwaitingConfirmation: true,
      }),
    ).toBe(false);
  });
});
