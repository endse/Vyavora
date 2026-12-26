import { keptBill, type BillDraft, type PurchaseDraft } from '@vyavora/contracts';
import * as FileSystem from 'expo-file-system';

/**
 * What is being typed is kept on the phone, so a call or a closed app does not lose it. Its key is
 * kept with it: one whose reply was lost can be saved again without being saved twice.
 */
const fileOf = (name: string) => `${FileSystem.documentDirectory}${name}.json`;
/** Each paper bill keeps what was typed of it apart from the ordinary bill being made. */
const billName = (businessId: string, photoBillId?: string) => `bill-draft-${businessId}${photoBillId ? `-${photoBillId}` : ''}`;

let lastWrite: Promise<unknown> = Promise.resolve();

async function load<T extends { key: string; lines: unknown[] }>(name: string): Promise<T | null> {
  await lastWrite;
  try {
    const saved = JSON.parse(await FileSystem.readAsStringAsync(fileOf(name))) as T | null;
    return saved?.key && Array.isArray(saved.lines) ? saved : null;
  } catch {
    // None kept, or it cannot be read.
    return null;
  }
}

/** Writes one after another, so an older draft can never be kept over a newer one. Null forgets it. */
function keep(name: string, draft: object | null): Promise<unknown> {
  lastWrite = lastWrite
    .then(() =>
      draft
        ? FileSystem.writeAsStringAsync(fileOf(name), JSON.stringify(draft))
        : FileSystem.deleteAsync(fileOf(name), { idempotent: true }),
    )
    .catch(() => {});
  return lastWrite;
}

export async function loadDraft(businessId: string, photoBillId?: string): Promise<BillDraft | null> {
  const saved = await load<BillDraft>(billName(businessId, photoBillId));
  return saved && keptBill(saved);
}
export const keepDraft = (businessId: string, bill: BillDraft | null, photoBillId?: string) => keep(billName(businessId, photoBillId), bill);

/** Where a purchase starts from: typed from nothing, an order, or goods that already arrived. Each keeps its own draft. */
export interface PurchaseSource {
  kind: PurchaseDraft['kind'];
  poId?: string;
  grnId?: string;
}
const purchaseName = (businessId: string, s: PurchaseSource) =>
  `purchase-draft-${businessId}-${s.kind}${s.poId ?? s.grnId ? `-${s.poId ?? s.grnId}` : ''}`;
export const loadPurchase = (businessId: string, source: PurchaseSource) => load<PurchaseDraft>(purchaseName(businessId, source));
export const keepPurchase = (businessId: string, source: PurchaseSource, draft: PurchaseDraft | null) => keep(purchaseName(businessId, source), draft);
