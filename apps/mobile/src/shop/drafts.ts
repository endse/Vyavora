import type { BillDraft } from '@vyavora/contracts';
import * as FileSystem from 'expo-file-system';

/**
 * The bill being made is kept on the phone, so a call or a closed app does not lose it. Its key is
 * kept with it: a bill whose reply was lost can be saved again without being saved twice.
 */
const fileOf = (businessId: string) => `${FileSystem.documentDirectory}bill-draft-${businessId}.json`;

export async function loadDraft(businessId: string): Promise<BillDraft | null> {
  await lastWrite;
  try {
    const saved = JSON.parse(await FileSystem.readAsStringAsync(fileOf(businessId))) as BillDraft | null;
    return saved?.key && Array.isArray(saved.lines) ? saved : null;
  } catch {
    // None kept, or it cannot be read.
    return null;
  }
}

let lastWrite: Promise<unknown> = Promise.resolve();

/** Writes one after another, so an older bill can never be kept over a newer one. Null forgets it. */
export function keepDraft(businessId: string, bill: BillDraft | null): Promise<unknown> {
  lastWrite = lastWrite
    .then(() =>
      bill
        ? FileSystem.writeAsStringAsync(fileOf(businessId), JSON.stringify(bill))
        : FileSystem.deleteAsync(fileOf(businessId), { idempotent: true }),
    )
    .catch(() => {});
  return lastWrite;
}
