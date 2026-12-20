import { describe, expect, it } from 'vitest';
import {
  BiometricsClient,
  type NativeBiometricsBridge,
} from '../src/native/biometrics';

describe('BiometricsClient', () => {
  it('returns UNAVAILABLE and authenticated=false when hardware/bridge is unavailable', async () => {
    const bridge: NativeBiometricsBridge = {
      isAvailable: async () => ({
        available: false,
        reason: 'NO_BIOMETRIC_ENROLLED',
      }),
      authenticateStepUp: async () => ({
        status: 'UNAVAILABLE',
        authenticated: false,
      }),
    };

    const client = new BiometricsClient(bridge);
    const availability = await client.checkAvailability();
    expect(availability.available).toBe(false);
    expect(availability.reason).toBe('NO_BIOMETRIC_ENROLLED');

    const result = await client.requestStepUp({
      challengeId: 'chal-001',
      reason: 'Confirm payment approval',
      businessId: 'biz-001',
    });
    expect(result.status).toBe('UNAVAILABLE');
    expect(result.authenticated).toBe(false);
  });

  it('handles user cancellation cleanly without throwing or claiming auth success', async () => {
    const bridge: NativeBiometricsBridge = {
      isAvailable: async () => ({ available: true }),
      authenticateStepUp: async () => ({
        status: 'CANCELLED',
        authenticated: false,
      }),
    };

    const client = new BiometricsClient(bridge);
    const result = await client.requestStepUp({
      challengeId: 'chal-002',
      reason: 'Approve high-value journal reversal',
      businessId: 'biz-001',
    });
    expect(result.status).toBe('CANCELLED');
    expect(result.authenticated).toBe(false);
  });

  it('returns AUTHENTICATED with challengeId when biometric step-up succeeds', async () => {
    const bridge: NativeBiometricsBridge = {
      isAvailable: async () => ({ available: true }),
      authenticateStepUp: async (req) => ({
        status: 'AUTHENTICATED',
        authenticated: true,
        challengeId: req.challengeId,
      }),
    };

    const client = new BiometricsClient(bridge);
    const result = await client.requestStepUp({
      challengeId: 'chal-003',
      reason: 'Reopen closed accounting period',
      businessId: 'biz-001',
    });
    expect(result.status).toBe('AUTHENTICATED');
    expect(result.authenticated).toBe(true);
    expect(result.challengeId).toBe('chal-003');
  });

  it('rejects empty challengeId or reason before invoking native prompt', async () => {
    let called = false;
    const bridge: NativeBiometricsBridge = {
      isAvailable: async () => ({ available: true }),
      authenticateStepUp: async () => {
        called = true;
        return { status: 'AUTHENTICATED', authenticated: true };
      },
    };

    const client = new BiometricsClient(bridge);
    await expect(
      client.requestStepUp({
        challengeId: '',
        reason: 'Approve action',
        businessId: 'biz-001',
      }),
    ).rejects.toThrow(/challengeId/);
    expect(called).toBe(false);
  });
});
