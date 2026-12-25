/** Reads a typed rupee amount as paise. Null when it is not a plain positive amount. */
export function parsePaise(text: string): number | null {
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s₹]/g, ''));
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paise > 0 ? paise : null;
}

/** Reads a typed quantity as the six-decimal text the server expects. Null when it is not valid. */
export function parseQuantity(text: string): string | null {
  const match = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(text.replace(/[,\s]/g, ''));
  if (!match) return null;
  const quantity = `${Number(match[1])}.${(match[2] ?? '').padEnd(6, '0')}`;
  return Number(quantity) > 0 ? quantity : null;
}

/** Identifies one thing the user is saving, so sending it again cannot save it twice. */
export function newIdempotencyKey(): string {
  const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return `mob-${Date.now().toString(36)}-${part()}${part()}`;
}
