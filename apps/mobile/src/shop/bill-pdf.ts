import type { BillPaper } from '@vyavora/contracts';
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { withSignIn } from '../api/mobile-store';

/** Gets the bill the server drew and gives back where it is on the phone. */
export async function fetchBillPdf(baseUrl: string, id: string, number: string, paper: BillPaper): Promise<string> {
  const folder = `${FileSystem.cacheDirectory}bills/${paper}/`;
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  // The customer sees this name when the bill is shared.
  const target = `${folder}Bill-${number.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`;
  const url = `${baseUrl.replace(/\/+$/, '')}/api/v1/commerce/sales/${id}/bill.pdf?paper=${paper}`;
  const { status, uri } = await withSignIn(baseUrl, (headers) =>
    FileSystem.downloadAsync(url, target, { headers }).catch(() => {
      throw new Error('Could not reach Vyavora. Check the internet connection and try again.');
    }),
  );
  if (status !== 200) {
    // What arrived is an error message, not a bill.
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new Error(`The server could not make the bill (error ${status}).`);
  }
  return uri;
}

/** Opens Android's print window, which can also save the bill as a PDF. */
export async function printBill(uri: string): Promise<void> {
  try {
    await Print.printAsync({ uri });
  } catch (e) {
    // Closing the print window is not a failure.
    if (!/cancel|did not complete/i.test(String(e))) throw e;
  }
}

export const shareBill = (uri: string): Promise<void> =>
  Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Share the bill' });
