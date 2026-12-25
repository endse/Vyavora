export interface OpenDocument {
  docId: string;
  docNumber: string;
  dueDate: string;
  docDate: string;
  remainingPaise: bigint;
}

export interface ResolvedAllocation {
  docId: string;
  amountPaise: bigint;
}

/**
 * Settles the earliest-due documents first (ties: document date, then number).
 * Any amount left over is the caller's advance / unallocated balance.
 */
export function allocateOldestFirst(
  documents: readonly OpenDocument[],
  amountPaise: bigint,
): ResolvedAllocation[] {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const ordered = [...documents].sort(
    (a, b) =>
      compare(a.dueDate, b.dueDate) ||
      compare(a.docDate, b.docDate) ||
      compare(a.docNumber, b.docNumber),
  );

  const result: ResolvedAllocation[] = [];
  let left = amountPaise;
  for (const doc of ordered) {
    if (left <= 0n) break;
    if (doc.remainingPaise <= 0n) continue;
    const slice = left < doc.remainingPaise ? left : doc.remainingPaise;
    result.push({ docId: doc.docId, amountPaise: slice });
    left -= slice;
  }
  return result;
}
