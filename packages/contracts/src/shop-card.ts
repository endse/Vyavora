/** The shop's business card: one picture to send to customers. The server draws it; both apps and the assistant say the same about it. */

export interface ShopCard {
  name: string;
  phone: string | null;
  address: string | null;
  /** The shop's QR is on the card only after its ₹1 test. */
  qr: 'ON' | 'NOT_ADDED' | 'NOT_TESTED';
}

/** What the owner could still add, in words. */
export const shopCardMissing = (card: ShopCard): string[] => [
  ...(card.phone ? [] : ['The phone number is not in the shop details.']),
  ...(card.address ? [] : ['The address is not in the shop details.']),
  ...(card.qr === 'ON' ? [] : [card.qr === 'NOT_ADDED' ? 'The shop’s UPI QR is not added.' : 'The shop’s UPI QR is not tested with ₹1 yet.']),
];

export const shopCardShows = (card: ShopCard): string[] => [
  'shop name', ...(card.phone ? ['phone number'] : []), ...(card.address ? ['address'] : []), ...(card.qr === 'ON' ? ['UPI QR'] : []),
];

/** A name for the file, safe on every device. */
export const shopCardFile = (name: string): string => `Business card ${name.replace(/[\\/:*?"<>|\p{Cc}\s]+/gu, ' ').trim().slice(0, 80)}`.trim() + '.png';

export const CARD_WORDS = {
  about: 'One picture to send to customers on WhatsApp.',
  any: 'The QR has no fixed amount: the customer types what they pay. Record the payment here when you see the money.',
  old: 'If you change these details or the UPI ID, send the new card. Cards already sent stay as they were.',
} as const;
