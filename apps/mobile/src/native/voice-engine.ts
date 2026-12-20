export type VoiceState =
  | 'STANDBY'
  | 'WAKE_DETECTED'
  | 'LISTENING'
  | 'PROCESSING'
  | 'SPEAKING'
  | 'MUTED'
  | 'PAUSED'
  | 'RECONNECTING'
  | 'ERROR'
  | 'ENDED';

export type VoiceEvent =
  | 'WAKE'
  | 'SESSION_START'
  | 'SPEECH_END'
  | 'RESPONSE_START'
  | 'RESPONSE_END'
  | 'BARGE_IN'
  | 'MUTE'
  | 'UNMUTE'
  | 'PAUSE'
  | 'RESUME'
  | 'CONNECTION_LOST'
  | 'RECONNECTED'
  | 'FAIL'
  | 'RESET'
  | 'END';

export interface VoiceInactivityConfig {
  readonly initialTimeoutMs: number;
  readonly maxTimeoutMs: number;
  readonly currentTimeoutMs: number;
}

export interface TimeoutGuardContext {
  isActiveSpeech: boolean;
  isPendingToolExecution: boolean;
  isAwaitingConfirmation: boolean;
}

export const DEFAULT_VOICE_INACTIVITY_CONFIG: VoiceInactivityConfig = {
  initialTimeoutMs: 20_000,
  maxTimeoutMs: 60_000,
  currentTimeoutMs: 20_000,
};

const TRANSITIONS: Record<VoiceState, Partial<Record<VoiceEvent, VoiceState>>> = {
  STANDBY: {
    WAKE: 'WAKE_DETECTED',
    SESSION_START: 'WAKE_DETECTED',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  WAKE_DETECTED: {
    SESSION_START: 'LISTENING',
    MUTE: 'MUTED',
    PAUSE: 'PAUSED',
    CONNECTION_LOST: 'RECONNECTING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  LISTENING: {
    SPEECH_END: 'PROCESSING',
    MUTE: 'MUTED',
    PAUSE: 'PAUSED',
    CONNECTION_LOST: 'RECONNECTING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  PROCESSING: {
    RESPONSE_START: 'SPEAKING',
    BARGE_IN: 'LISTENING',
    CONNECTION_LOST: 'RECONNECTING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  SPEAKING: {
    RESPONSE_END: 'LISTENING',
    BARGE_IN: 'LISTENING',
    MUTE: 'MUTED',
    PAUSE: 'PAUSED',
    CONNECTION_LOST: 'RECONNECTING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  MUTED: {
    UNMUTE: 'LISTENING',
    PAUSE: 'PAUSED',
    CONNECTION_LOST: 'RECONNECTING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  PAUSED: {
    RESUME: 'LISTENING',
    CONNECTION_LOST: 'RECONNECTING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  RECONNECTING: {
    RECONNECTED: 'LISTENING',
    FAIL: 'ERROR',
    END: 'ENDED',
  },
  ERROR: {
    RESET: 'STANDBY',
    END: 'ENDED',
  },
  ENDED: {
    RESET: 'STANDBY',
  },
};

function clampTimeout(ms: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, ms));
}

export class VoiceStateMachine {
  private _state: VoiceState;
  readonly inactivityConfig: VoiceInactivityConfig;

  constructor(
    initialState: VoiceState = 'STANDBY',
    configOverride?: Partial<VoiceInactivityConfig>,
  ) {
    this._state = initialState;
    const initialTimeoutMs =
      configOverride?.initialTimeoutMs ?? DEFAULT_VOICE_INACTIVITY_CONFIG.initialTimeoutMs;
    const maxTimeoutMs =
      configOverride?.maxTimeoutMs ?? DEFAULT_VOICE_INACTIVITY_CONFIG.maxTimeoutMs;
    const requestedCurrent =
      configOverride?.currentTimeoutMs ?? DEFAULT_VOICE_INACTIVITY_CONFIG.currentTimeoutMs;

    this.inactivityConfig = {
      initialTimeoutMs,
      maxTimeoutMs,
      currentTimeoutMs: clampTimeout(requestedCurrent, initialTimeoutMs, maxTimeoutMs),
    };
  }

  get state(): VoiceState {
    return this._state;
  }

  static nextState(current: VoiceState, event: VoiceEvent): VoiceState | undefined {
    return TRANSITIONS[current][event];
  }

  canTransition(event: VoiceEvent): boolean {
    return VoiceStateMachine.nextState(this._state, event) !== undefined;
  }

  transition(event: VoiceEvent): VoiceState {
    const next = VoiceStateMachine.nextState(this._state, event);
    if (!next) {
      throw new Error(`Invalid voice transition: ${this._state} + ${event}`);
    }
    this._state = next;
    return next;
  }

  canTimeout(context: TimeoutGuardContext): boolean {
    if (
      context.isActiveSpeech ||
      context.isPendingToolExecution ||
      context.isAwaitingConfirmation
    ) {
      return false;
    }
    return this._state === 'LISTENING' || this._state === 'PAUSED';
  }
}
