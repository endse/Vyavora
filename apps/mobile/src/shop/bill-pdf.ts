import { shopCardFile, type BillPaper, type DateRange } from '@vyavora/contracts';
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { withSignIn } from '../api/mobile-store';

/** Saves a file the server made and gives back where it is on the phone. People see its name when it is shared. */
async function fetchFile(baseUrl: string, path: string, folderName: string, name: string, what: string): Promise<string> {
  const folder = `${FileSystem.cacheDirectory}${folderName}/`;
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
  const target = folder + name;
  const url = `${baseUrl.replace(/\/+$/, '')}/api/v1${path}`;
  const { status, uri } = await withSignIn(baseUrl, (headers) =>
    FileSystem.downloadAsync(url, target, { headers }).catch(() => {
      throw new Error('Could not reach Vyavora. Check the internet connection and try again.');
    }),
  );
  if (status !== 200) {
    // What arrived is an error message, not the file.
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new Error(`The server could not make the ${what} (error ${status}).`);
  }
  return uri;
}

export const fetchBillPdf = (baseUrl: string, id: string, number: string, paper: BillPaper): Promise<string> =>
  fetchFile(baseUrl, `/commerce/sales/${id}/bill.pdf?paper=${paper}`, `bills/${paper}`, `Bill-${number.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`, 'bill');

/** A customer's or supplier's statement for some days. */
export const fetchStatement = (baseUrl: string, kind: 'customer' | 'supplier', id: string, { from, to }: DateRange, name: string, paper: BillPaper): Promise<string> =>
  fetchFile(baseUrl, `/commerce/${kind}s/${id}/statement.pdf?from=${from}&to=${to}&paper=${paper}`, `statements/${id}/${paper}`, `Statement-${name.replace(/[^A-Za-z0-9]+/g, '-')}-${from}-to-${to}.pdf`, 'statement');

/** Every bill a customer has not paid in full, with the total on the first page. */
export const fetchUnpaidBills = (baseUrl: string, customerId: string, name: string, paper: BillPaper): Promise<string> =>
  fetchFile(baseUrl, `/commerce/customers/${customerId}/unpaid-bills.pdf?paper=${paper}`, `unpaid/${customerId}/${paper}`, `Unpaid-bills-${name.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`, 'unpaid bills');

/** The shop's business card. Each fetch has its own folder, or the phone would show the picture it already knows. */
export async function fetchCard(baseUrl: string, name: string): Promise<string> {
  await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}card/`, { idempotent: true });
  return fetchFile(baseUrl, '/commerce/business-card.png', `card/${Date.now()}`, shopCardFile(name).replace(/[^\p{L}\p{M}\p{N}.]+/gu, '-'), 'business card');
}

export const shareCard = (uri: string): Promise<void> => Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share the business card' });

/** The shop's books as an Excel file for the CA. */
export const fetchBooks = (baseUrl: string, { from, to }: DateRange): Promise<string> =>
  fetchFile(baseUrl, `/commerce/books/books.xlsx?from=${from}&to=${to}`, 'books', `Books-${from}-to-${to}.xlsx`, 'Excel file');

export const shareBooks = (uri: string): Promise<void> =>
  Sharing.shareAsync(uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', dialogTitle: 'Share the Excel file' });

/** Opens Android's print window, which can also save the file as a PDF. */
export async function printPdf(uri: string): Promise<void> {
  try {
    await Print.printAsync({ uri });
  } catch (e) {
    // Closing the print window is not a failure.
    if (!/cancel|did not complete/i.test(String(e))) throw e;
  }
}

export const sharePdf = (uri: string, title: string): Promise<void> =>
  Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: title });
