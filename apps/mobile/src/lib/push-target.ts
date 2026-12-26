const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Where a tapped notification leads: Today for the morning summary, one answer, or the list when several came together. */
export interface PushTarget { businessId: string; answerId: string | null; today: boolean }

/** Any app on the phone can open this one with made-up details, so only ids get through. */
export function pushTarget(data: unknown): PushTarget | null {
  const { businessId, answerId, open } = (data ?? {}) as Record<string, unknown>;
  if (typeof businessId !== 'string' || !UUID.test(businessId)) return null;
  return { businessId, answerId: typeof answerId === 'string' && UUID.test(answerId) ? answerId : null, today: open === 'today' };
}
