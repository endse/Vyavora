import {
  ApiErrorEnvelopeSchema,
  type ApiErrorEnvelope,
} from '@vyavora/contracts';
import type { OfflineCommandInput } from '../native/offline-store';

export class VyavoraApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly envelope: ApiErrorEnvelope,
  ) {
    super(envelope.error.message);
    this.name = 'VyavoraApiError';
  }
}

export interface MobileApiClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => string | undefined;
}

export class VyavoraMobileApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly getAccessToken: (() => string | undefined) | undefined;

  constructor(options: MobileApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.getAccessToken = options.getAccessToken;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const headers = new Headers(init.headers);
    if (!headers.has('accept')) {
      headers.set('accept', 'application/json');
    }
    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    const token = this.getAccessToken?.();
    if (token && !headers.has('authorization')) {
      headers.set('authorization', `Bearer ${token}`);
    }

    const response = await this.fetchImpl(`${this.baseUrl}${normalizedPath}`, {
      ...init,
      headers,
    });

    if (!response.ok) {
      let parsedEnvelope: ApiErrorEnvelope | undefined;
      try {
        const raw: unknown = await response.json();
        const result = ApiErrorEnvelopeSchema.safeParse(raw);
        if (result.success) {
          parsedEnvelope = result.data;
        }
      } catch {
        // Fallback envelope below when server returns non-JSON error body.
      }

      const fallbackEnvelope: ApiErrorEnvelope = parsedEnvelope ?? {
        success: false,
        error: {
          code: 'CONFLICT',
          message: `HTTP ${response.status} error from Vyavora API`,
          correlationId: response.headers.get('x-correlation-id') ?? 'unknown',
          retryable: response.status >= 500,
        },
      };

      throw new VyavoraApiError(response.status, fallbackEnvelope);
    }

    return (await response.json()) as T;
  }
}

export interface OfflineJournalLineInput {
  accountId: string;
  debitPaise: string;
  creditPaise: string;
}

export interface OfflineJournalCommandInput {
  businessId: string;
  commandId: string;
  idempotencyKey: string;
  deviceSequence: number;
  entryDate: string;
  narration: string;
  lines: OfflineJournalLineInput[];
}

export function buildOfflineJournalCommand(
  input: OfflineJournalCommandInput,
): OfflineCommandInput {
  return {
    commandId: input.commandId,
    idempotencyKey: input.idempotencyKey,
    deviceSequence: input.deviceSequence,
    businessId: input.businessId,
    commandType: 'accounting.journal.draft',
    payload: {
      businessId: input.businessId,
      entryDate: input.entryDate,
      narration: input.narration,
      currency: 'INR',
      lines: input.lines,
    },
  };
}
