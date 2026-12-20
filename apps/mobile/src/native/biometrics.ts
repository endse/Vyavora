export type BiometricsAvailability = {
  available: boolean;
  reason?: string;
};

export type StepUpRequest = {
  challengeId: string;
  reason: string;
  businessId: string;
};

export type StepUpStatus = 'AUTHENTICATED' | 'CANCELLED' | 'UNAVAILABLE' | 'FAILED';

export type StepUpResult = {
  status: StepUpStatus;
  authenticated: boolean;
  challengeId?: string;
  reason?: string;
};

export interface NativeBiometricsBridge {
  isAvailable(): Promise<BiometricsAvailability>;
  authenticateStepUp(request: StepUpRequest): Promise<StepUpResult>;
}

/**
 * Default non-native fallback bridge: never claims false authentication success.
 */
export const fallbackBiometricsBridge: NativeBiometricsBridge = {
  async isAvailable(): Promise<BiometricsAvailability> {
    return {
      available: false,
      reason: 'NATIVE_BRIDGE_NOT_ATTACHED',
    };
  },
  async authenticateStepUp(request: StepUpRequest): Promise<StepUpResult> {
    return {
      status: 'UNAVAILABLE',
      authenticated: false,
      challengeId: request.challengeId,
      reason: 'NATIVE_BRIDGE_NOT_ATTACHED',
    };
  },
};

export class BiometricsClient {
  constructor(private readonly bridge: NativeBiometricsBridge = fallbackBiometricsBridge) {}

  async checkAvailability(): Promise<BiometricsAvailability> {
    return this.bridge.isAvailable();
  }

  async requestStepUp(request: StepUpRequest): Promise<StepUpResult> {
    if (!request.challengeId || request.challengeId.trim().length === 0) {
      throw new Error('challengeId is required for biometric step-up authentication');
    }
    if (!request.reason || request.reason.trim().length === 0) {
      throw new Error('reason is required for biometric step-up authentication');
    }
    if (!request.businessId || request.businessId.trim().length === 0) {
      throw new Error('businessId is required for biometric step-up authentication');
    }

    const result = await this.bridge.authenticateStepUp(request);
    if (result.status !== 'AUTHENTICATED') {
      return { ...result, authenticated: false };
    }
    return result;
  }
}
