/** Identifies one thing the user is saving, so sending it again cannot save it twice. */
export function newIdempotencyKey(): string {
  const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return `mob-${Date.now().toString(36)}-${part()}${part()}`;
}
