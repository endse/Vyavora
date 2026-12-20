import {
  fallbackBiometricsBridge,
  type BiometricsAvailability,
  type NativeBiometricsBridge,
} from './biometrics';
import {
  InMemoryOfflineStore,
  type OfflineCommandInput,
  type OfflineCommandRecord,
  type OfflineStore,
} from './offline-store';
import {
  VoiceStateMachine,
  type VoiceEvent,
  type VoiceState,
} from './voice-engine';

export interface NativeVoiceEngineRaw {
  isNativeBacked(): boolean;
  getState(): VoiceState;
  transition(eventName: VoiceEvent): VoiceState;
}

export interface NativeOfflineStoreRaw {
  isNativeBacked(): boolean;
  enqueue(recordMap: Record<string, unknown>): OfflineCommandRecord;
  listPending(): OfflineCommandRecord[];
}

export interface ExtendedBiometricsAvailability extends BiometricsAvailability {
  deviceModel?: string;
  androidVersion?: string;
  nativeBacked?: boolean;
}

export interface NativeBiometricsRaw extends NativeBiometricsBridge {
  isNativeBacked(): boolean;
  isAvailable(): Promise<ExtendedBiometricsAvailability>;
}

export interface RuntimeBridges {
  nativeBacked: boolean;
  voiceEngine: {
    getState(): VoiceState;
    transition(event: VoiceEvent): VoiceState;
  };
  offlineStore: OfflineStore;
  biometrics: {
    isAvailable(): Promise<ExtendedBiometricsAvailability>;
  };
}

function tryLoadNativeModule<T>(name: string): T | null {
  try {
    // Only loads inside Expo / React Native runtime; cleanly returns null in Node/Vitest.
    const maybeGlobal = globalThis as { navigator?: { product?: string } };
    if (maybeGlobal.navigator?.product !== 'ReactNative') {
      return null;
    }
    // Dynamic require avoids bundler errors in Node/Vitest while keeping Expo autolinking intact.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: <M>(moduleName: string) => M | null;
    };
    return core.requireOptionalNativeModule ? core.requireOptionalNativeModule<T>(name) : null;
  } catch {
    return null;
  }
}

export function getRuntimeBridges(): RuntimeBridges {
  const nativeVoice = tryLoadNativeModule<NativeVoiceEngineRaw>('VyavoraVoiceEngine');
  const nativeOffline = tryLoadNativeModule<NativeOfflineStoreRaw>('VyavoraOfflineStore');
  const nativeBio = tryLoadNativeModule<NativeBiometricsRaw>('VyavoraBiometrics');

  const fallbackVoice = new VoiceStateMachine();
  const fallbackOffline = new InMemoryOfflineStore();

  const nativeBacked = Boolean(
    nativeVoice?.isNativeBacked?.() &&
      nativeOffline?.isNativeBacked?.() &&
      nativeBio?.isNativeBacked?.(),
  );

  return {
    nativeBacked,
    voiceEngine: nativeVoice
      ? {
          getState: () => nativeVoice.getState(),
          transition: (event: VoiceEvent) => nativeVoice.transition(event),
        }
      : {
          getState: () => fallbackVoice.state,
          transition: (event: VoiceEvent) => fallbackVoice.transition(event),
        },
    offlineStore: nativeOffline
      ? {
          enqueue: (input: OfflineCommandInput): OfflineCommandRecord =>
            nativeOffline.enqueue({
              commandId: input.commandId,
              idempotencyKey: input.idempotencyKey,
              deviceSequence: input.deviceSequence,
              businessId: input.businessId,
              commandType: input.commandType,
              payloadJson: JSON.stringify(input.payload),
              createdAtIso: new Date().toISOString(),
            }),
          listPending: (businessId?: string): OfflineCommandRecord[] => {
            const items = nativeOffline.listPending();
            return businessId ? items.filter((r) => r.businessId === businessId) : items;
          },
        }
      : fallbackOffline,
    biometrics: nativeBio
      ? {
          isAvailable: () => nativeBio.isAvailable(),
        }
      : {
          isAvailable: async () => ({
            ...(await fallbackBiometricsBridge.isAvailable()),
            nativeBacked: false,
          }),
        },
  };
}
