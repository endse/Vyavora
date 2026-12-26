import crypto from 'node:crypto';
import { upiText, type ShopUpiDto } from '@vyavora/contracts';
import * as QRCode from 'qrcode';

export interface PaymentToAsk {
  id: string;
  amountPaise: number;
  note: string;
}

/**
 * Where a payment QR comes from. A paid provider could later say by itself that the money arrived, and
 * cancel a QR; the requests, receipts and screens would stay as they are.
 */
export interface PaymentRequestProvider {
  readonly id: 'OWN_UPI';
  /** Who says that the money arrived. */
  readonly confirmedBy: 'PERSON';
  /** What the QR says. */
  payText(shop: ShopUpiDto, payment: PaymentToAsk): string;
}

/** The shop's own UPI ID. Nothing tells the shop's software that money came, so a person looks and says so. */
export const ownUpi: PaymentRequestProvider = {
  id: 'OWN_UPI',
  confirmedBy: 'PERSON',
  payText: upiText,
};

const LOOK = { errorCorrectionLevel: 'M', margin: 4, width: 640 } as const;
export const qrPicture = (text: string): Promise<string> => QRCode.toDataURL(text, LOOK);
export const qrFile = (text: string): Promise<Buffer> => QRCode.toBuffer(text, LOOK);

/** The same paper printed again asks with the same reference. */
export const printedId = (...parts: Array<string | number>): string =>
  crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
