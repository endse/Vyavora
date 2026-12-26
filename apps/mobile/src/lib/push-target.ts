const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Where a tapped notification leads. Several that came together have no answer of their own. */
export interface PushTarget { businessId: string; answerId: string | null }

/** Any app on the phone can open this one with made-up details, so only ids get through. */
export function pushTarget(data: unknown): PushTarget | null {
  const { businessId, answerId } = (data ?? {}) as Record<string, unknown>;
  if (typeof businessId !== 'string' || !UUID.test(businessId)) return null;
  return { businessId, answerId: typeof answerId === 'string' && UUID.test(answerId) ? answerId : null };
}
