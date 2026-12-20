export type OfflineCommandStatus = 'PENDING';

export interface OfflineCommandInput {
  commandId: string;
  idempotencyKey: string;
  deviceSequence: number;
  businessId: string;
  commandType: string;
  payload: Record<string, unknown>;
}

export interface OfflineCommandRecord {
  readonly commandId: string;
  readonly idempotencyKey: string;
  readonly deviceSequence: number;
  readonly businessId: string;
  readonly commandType: string;
  readonly payloadJson: string;
  readonly status: OfflineCommandStatus;
  readonly createdAtIso: string;
}

export interface OfflineStore {
  enqueue(input: OfflineCommandInput): OfflineCommandRecord;
  listPending(businessId?: string): OfflineCommandRecord[];
}

function assertNonEmpty(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
}

/**
 * JS fallback implementation of VyavoraOfflineStore native Kotlin module.
 * Queued commands strictly remain PENDING until server confirmation occurs;
 * offline enqueue never claims false completion.
 */
export class InMemoryOfflineStore implements OfflineStore {
  private readonly records: OfflineCommandRecord[] = [];
  private readonly byCommandId = new Map<string, OfflineCommandRecord>();
  private readonly byIdempotencyKey = new Map<string, OfflineCommandRecord>();

  enqueue(input: OfflineCommandInput): OfflineCommandRecord {
    assertNonEmpty(input.commandId, 'commandId');
    assertNonEmpty(input.idempotencyKey, 'idempotencyKey');
    assertNonEmpty(input.businessId, 'businessId');
    assertNonEmpty(input.commandType, 'commandType');

    if (!Number.isInteger(input.deviceSequence) || input.deviceSequence <= 0) {
      throw new Error('deviceSequence must be a positive integer');
    }

    const existingById = this.byCommandId.get(input.commandId);
    if (existingById) {
      return existingById;
    }

    const existingByKey = this.byIdempotencyKey.get(input.idempotencyKey);
    if (existingByKey) {
      return existingByKey;
    }

    const record: OfflineCommandRecord = {
      commandId: input.commandId,
      idempotencyKey: input.idempotencyKey,
      deviceSequence: input.deviceSequence,
      businessId: input.businessId,
      commandType: input.commandType,
      payloadJson: JSON.stringify(input.payload),
      status: 'PENDING',
      createdAtIso: new Date().toISOString(),
    };

    this.records.push(record);
    this.byCommandId.set(record.commandId, record);
    this.byIdempotencyKey.set(record.idempotencyKey, record);
    return record;
  }

  listPending(businessId?: string): OfflineCommandRecord[] {
    if (businessId === undefined) {
      return this.records.filter((r) => r.status === 'PENDING');
    }
    return this.records.filter((r) => r.status === 'PENDING' && r.businessId === businessId);
  }
}
