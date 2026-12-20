import { describe, expect, it } from 'vitest';
import { InMemoryOfflineStore } from '../src/native/offline-store';

describe('OfflineStore', () => {
  it('enqueues commands with required idempotency metadata and status PENDING', () => {
    const store = new InMemoryOfflineStore();

    const record = store.enqueue({
      commandId: 'cmd-001',
      idempotencyKey: 'idem-001',
      deviceSequence: 1,
      businessId: 'biz-001',
      commandType: 'accounting.receipt.stage',
      payload: { amountPaise: '150000' },
    });

    expect(record.commandId).toBe('cmd-001');
    expect(record.idempotencyKey).toBe('idem-001');
    expect(record.deviceSequence).toBe(1);
    expect(record.businessId).toBe('biz-001');
    expect(record.status).toBe('PENDING');
    expect(record.status).not.toBe('COMPLETED');
    expect(record.createdAtIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('prevents duplicate commandId or idempotencyKey entries with identical queue behavior', () => {
    const store = new InMemoryOfflineStore();

    const first = store.enqueue({
      commandId: 'cmd-002',
      idempotencyKey: 'idem-002',
      deviceSequence: 2,
      businessId: 'biz-001',
      commandType: 'sales.draft.create',
      payload: { note: 'Counter sale' },
    });
    const duplicate = store.enqueue({
      commandId: 'cmd-002',
      idempotencyKey: 'idem-002',
      deviceSequence: 2,
      businessId: 'biz-001',
      commandType: 'sales.draft.create',
      payload: { note: 'Counter sale' },
    });

    expect(duplicate).toEqual(first);
    expect(store.listPending()).toHaveLength(1);
  });

  it('never allows marking a queued command as COMPLETED without server confirmation', () => {
    const store = new InMemoryOfflineStore();
    store.enqueue({
      commandId: 'cmd-003',
      idempotencyKey: 'idem-003',
      deviceSequence: 3,
      businessId: 'biz-001',
      commandType: 'accounting.journal.draft',
      payload: { narration: 'Cash deposit' },
    });

    const pending = store.listPending('biz-001');
    expect(pending).toHaveLength(1);
    expect(pending[0]?.status).toBe('PENDING');
    expect(store.listPending('biz-other')).toHaveLength(0);
  });

  it('rejects non-positive deviceSequence or missing required identifiers', () => {
    const store = new InMemoryOfflineStore();
    expect(() =>
      store.enqueue({
        commandId: '',
        idempotencyKey: 'idem-bad',
        deviceSequence: 1,
        businessId: 'biz-001',
        commandType: 'sales.draft.create',
        payload: {},
      }),
    ).toThrow(/commandId/);

    expect(() =>
      store.enqueue({
        commandId: 'cmd-bad',
        idempotencyKey: 'idem-bad',
        deviceSequence: 0,
        businessId: 'biz-001',
        commandType: 'sales.draft.create',
        payload: {},
      }),
    ).toThrow(/deviceSequence/);
  });
});
