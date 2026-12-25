import { describe, expect, it } from 'vitest';
import { allocateOldestFirst, type OpenDocument } from './allocation';

const doc = (docId: string, dueDate: string, remainingPaise: bigint): OpenDocument => ({
  docId,
  docNumber: docId,
  dueDate,
  docDate: dueDate,
  remainingPaise,
});

describe('allocateOldestFirst', () => {
  const docs = [
    doc('c', '2026-06-01', 500n),
    doc('a', '2026-04-01', 300n),
    doc('settled', '2026-03-01', 0n),
    doc('b', '2026-05-01', 400n),
  ];

  it('settles by due date and leaves the last one partly paid', () => {
    expect(allocateOldestFirst(docs, 800n)).toEqual([
      { docId: 'a', amountPaise: 300n },
      { docId: 'b', amountPaise: 400n },
      { docId: 'c', amountPaise: 100n },
    ]);
  });

  it('never allocates more than is owed', () => {
    const total = allocateOldestFirst(docs, 5_000n).reduce((s, a) => s + a.amountPaise, 0n);
    expect(total).toBe(1_200n);
  });

  it('returns nothing when there is nothing to settle', () => {
    expect(allocateOldestFirst([], 100n)).toEqual([]);
  });
});
