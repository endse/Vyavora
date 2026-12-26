import { unwrapApiData } from './live-e2e-flow';

export interface MobileSession {
  accessToken: string;
  refreshToken?: string | undefined;
  businessId: string;
  businessName: string;
  email: string;
}

export class MobileApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'MobileApiError';
  }
}

let current: MobileSession | null = null;
let onChange: (session: MobileSession | null) => void = () => {};
let renewing: Promise<string | null> | null = null;

/** Tells this module who is signed in, so it can renew the sign-in when it expires. */
export function setCurrentSession(session: MobileSession | null): void {
  current = session;
}

/** The newest sign-in. A copy held since before a request may have expired tokens. */
export function getCurrentSession(): MobileSession | null {
  return current;
}

/** Called when the sign-in is renewed, or ends because it can no longer be renewed. */
export function onSessionChange(listener: (session: MobileSession | null) => void): () => void {
  onChange = listener;
  return () => {
    onChange = () => {};
  };
}

/**
 * Access tokens last 15 minutes. Swaps an expired one for a new one and returns it, or null when
 * the person has to sign in again. A refresh token works once, and using it twice signs the person
 * out everywhere, so requests sent together share one renewal.
 */
function renewToken(baseUrl: string, expired: MobileSession, fetchImpl: typeof fetch): Promise<string | null> {
  const session = current;
  if (!session || session.email !== expired.email) return Promise.resolve(null);
  if (session.accessToken !== expired.accessToken) return Promise.resolve(session.accessToken);
  const { refreshToken } = session;
  if (!refreshToken) return Promise.resolve(null);
  renewing ??= (async () => {
    // Signing out while the renewal is on its way must stay signed out.
    const stillSignedIn = () => current?.refreshToken === refreshToken;
    try {
      const tokens = await sendReq<{ accessToken: string; refreshToken: string }>(
        baseUrl, 'POST', '/api/v1/auth/refresh', undefined, { refreshToken }, undefined, fetchImpl,
      );
      if (!current || !stillSignedIn()) return null;
      current = { ...current, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
      onChange(current);
      return tokens.accessToken;
    } catch (e) {
      if (!(e instanceof MobileApiError) || e.status !== 401) throw e;
      if (stillSignedIn()) {
        current = null;
        onChange(null);
      }
      return null;
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}

async function apiReq<T>(
  baseUrl: string,
  method: string,
  path: string,
  session?: MobileSession,
  body?: unknown,
  idemKey?: string,
  fetchImpl: typeof fetch = fetch,
  read: (reply: unknown) => T = unwrapApiData,
): Promise<T> {
  try {
    return await sendReq<T>(baseUrl, method, path, session, body, idemKey, fetchImpl, read);
  } catch (e) {
    if (!session || !(e instanceof MobileApiError) || e.status !== 401) throw e;
    const accessToken = await renewToken(baseUrl, session, fetchImpl);
    if (!accessToken) throw e;
    return sendReq<T>(baseUrl, method, path, { ...session, accessToken }, body, idemKey, fetchImpl, read);
  }
}

async function sendReq<T>(
  baseUrl: string,
  method: string,
  path: string,
  session: MobileSession | undefined,
  body: unknown,
  idemKey: string | undefined,
  fetchImpl: typeof fetch,
  read: (reply: unknown) => T = unwrapApiData,
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (session) {
    headers.authorization = `Bearer ${session.accessToken}`;
    if (session.businessId) headers['x-business-id'] = session.businessId;
  }
  if (idemKey) headers['idempotency-key'] = idemKey;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}${path}`, init);
  } catch {
    throw new MobileApiError(0, 'NETWORK', 'Could not reach Vyavora. Check the internet connection and try again.');
  }
  if (!res.ok) throw await readError(res);
  return read(await res.json());
}

async function readError(res: Response): Promise<MobileApiError> {
  let error: { code?: string; message?: string; details?: Record<string, unknown> } | undefined;
  try {
    error = ((await res.json()) as { error?: typeof error }).error;
  } catch {
    // Not a Vyavora reply, for example a proxy's own error page.
  }
  const code = error?.code ?? 'UNKNOWN';
  if (code === 'IDEMPOTENCY_CONFLICT') {
    return new MobileApiError(
      res.status,
      code,
      'This may already be saved with the earlier details. Close this form and check the list before saving it again.',
    );
  }
  return new MobileApiError(res.status, code, error?.message ?? `The server could not do this (error ${res.status}). Try again.`, error?.details);
}

const signedOut = () => new MobileApiError(401, 'UNAUTHENTICATED', 'Sign in again.');

/** One request for the shop that is open, always with the newest sign-in. */
export async function shopRequest<T>(
  baseUrl: string,
  path: string,
  options: { method?: string; body?: unknown; idempotencyKey?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  if (!current) throw signedOut();
  return apiReq<T>(baseUrl, options.method ?? 'GET', `/api/v1${path}`, current, options.body, options.idempotencyKey, fetchImpl);
}

/** One page of a long list, and where the next page starts. */
export async function shopPage<T>(baseUrl: string, path: string, fetchImpl: typeof fetch = fetch): Promise<{ items: T[]; next: string | null }> {
  if (!current) throw signedOut();
  return apiReq(baseUrl, 'GET', `/api/v1${path}`, current, undefined, undefined, fetchImpl, (reply) => {
    const { data, meta } = reply as { data: T[]; meta?: { pagination?: { nextCursor: string | null } } };
    return { items: data, next: meta?.pagination?.nextCursor ?? null };
  });
}

/** Runs a download or upload that does not go through fetch, renewing the sign-in when it has expired. */
export async function withSignIn<T extends { status: number }>(
  baseUrl: string,
  download: (headers: Record<string, string>) => Promise<T>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const session = current;
  if (!session) throw signedOut();
  const send = (accessToken: string) =>
    download({ authorization: `Bearer ${accessToken}`, 'x-business-id': session.businessId });
  const reply = await send(session.accessToken);
  if (reply.status !== 401) return reply;
  const accessToken = await renewToken(baseUrl, session, fetchImpl);
  return accessToken ? send(accessToken) : reply;
}

/** Ends the sign-in on the server too. The phone signs out even when this cannot reach it. */
export async function logoutMobile(baseUrl: string, session: MobileSession, fetchImpl: typeof fetch = fetch): Promise<void> {
  const logout = (accessToken: string) =>
    sendReq(baseUrl, 'POST', '/api/v1/auth/logout', { ...session, accessToken }, undefined, undefined, fetchImpl);
  try {
    await logout(session.accessToken);
  } catch (e) {
    if (!(e instanceof MobileApiError) || e.status !== 401 || !session.refreshToken) throw e;
    const { accessToken } = await sendReq<{ accessToken: string }>(
      baseUrl, 'POST', '/api/v1/auth/refresh', undefined, { refreshToken: session.refreshToken }, undefined, fetchImpl,
    );
    await logout(accessToken);
  }
}

/** Opens a new demo shop with sample data. Development only. */
export async function bootstrapLiveMobileStore(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MobileSession> {
  // Prefer the real backend demo-store seeder (registers owner, creates business, seeds PG rows).
  const root = baseUrl.replace(/\/+$/, '');
  const seedRes = await fetchImpl(`${root}/api/v1/dev/seed-demo-store`, { method: 'POST' });
  if (seedRes.ok) {
    const seeded = unwrapApiData<{
      accessToken: string;
      refreshToken?: string;
      user: { email: string };
      business: { id: string; displayName: string };
    }>(await seedRes.json());
    return {
      accessToken: seeded.accessToken,
      refreshToken: seeded.refreshToken,
      businessId: seeded.business.id,
      businessName: seeded.business.displayName,
      email: seeded.user.email,
    };
  }
  throw new Error(`Demo store bootstrap failed (${seedRes.status})`);
}

export async function loginLiveMobileStore(
  baseUrl: string,
  emailOrPhone: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
  totpCode?: string,
): Promise<MobileSession> {
  const identity = emailOrPhone.includes('@') ? { email: emailOrPhone.trim() } : { phone: emailOrPhone };
  const login = await apiReq<{ accessToken: string; refreshToken?: string; user: { email: string } }>(
    baseUrl,
    'POST',
    '/api/v1/auth/login',
    undefined,
    { ...identity, password, ...(totpCode ? { totpCode } : {}) },
    undefined,
    fetchImpl,
  );
  const signedIn: MobileSession = {
    accessToken: login.accessToken,
    refreshToken: login.refreshToken,
    businessId: '',
    businessName: '',
    email: login.user.email,
  };
  const { businesses } = await apiReq<{ businesses: Array<{ id: string; displayName: string }> }>(
    baseUrl, 'GET', '/api/v1/businesses', signedIn, undefined, undefined, fetchImpl,
  );
  // An account whose shop could not be opened when it was made gets one now, as on the web.
  const biz = businesses[0] ?? (await openShop(baseUrl, signedIn, 'My shop', fetchImpl));
  return { ...signedIn, businessId: biz.id, businessName: biz.displayName };
}

async function openShop(baseUrl: string, signedIn: MobileSession, name: string, fetchImpl: typeof fetch) {
  const { business } = await apiReq<{ business: { id: string; displayName: string } }>(
    baseUrl, 'POST', '/api/v1/businesses', signedIn,
    { displayName: name, legalName: name, baseCurrency: 'INR', timezone: 'Asia/Kolkata', fiscalYearStartMonth: 4 },
    undefined, fetchImpl,
  );
  return business;
}

/** The account was made, but its shop was not. Signing in finishes the job. */
export class ShopNotOpenedError extends Error {}

/** Makes an account and its first shop, and signs in. */
export async function registerMobile(
  baseUrl: string,
  person: { fullName: string; shopName: string; email: string; phone: string; password: string },
  fetchImpl: typeof fetch = fetch,
): Promise<MobileSession> {
  const email = person.email.trim();
  const phone = person.phone.trim();
  const made = await apiReq<{ accessToken: string; refreshToken?: string; user: { email: string } }>(
    baseUrl, 'POST', '/api/v1/auth/register', undefined,
    { email, fullName: person.fullName.trim(), password: person.password, ...(phone ? { phone } : {}) },
    undefined, fetchImpl,
  );
  const signedIn: MobileSession = { accessToken: made.accessToken, refreshToken: made.refreshToken, businessId: '', businessName: '', email: made.user.email };
  try {
    const shop = await openShop(baseUrl, signedIn, person.shopName.trim(), fetchImpl);
    return { ...signedIn, businessId: shop.id, businessName: shop.displayName };
  } catch {
    throw new ShopNotOpenedError('Your account is ready, but the shop could not be opened. Sign in to finish.');
  }
}

export async function askMobileAssistant(
  baseUrl: string,
  session: MobileSession,
  text: string,
  language = 'English (India)',
  fetchImpl: typeof fetch = fetch,
) {
  return apiReq<{
    threadId: string;
    intent: string;
    routerSource: string;
    message: { text: string; componentId: string };
  }>(
    baseUrl,
    'POST',
    '/api/v1/assistant/messages',
    session,
    { text, channel: 'VOICE', language },
    undefined,
    fetchImpl,
  );
}

export async function updateMobilePreferences(
  baseUrl: string,
  session: MobileSession,
  prefs: { theme?: 'dark' | 'light'; voiceLanguage?: string; dashboardMode?: 'priority' | 'performance' | 'operations' },
) {
  return apiReq(baseUrl, 'PUT', '/api/v1/commerce/preferences', session, prefs);
}

/** The shop's own details. All of them are printed on its bills. */
export interface ShopDetails {
  displayName: string;
  legalName: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  billTrialCopy: boolean;
}

export async function getShopDetailsMobile(baseUrl: string, session: MobileSession, fetchImpl: typeof fetch = fetch) {
  const { business } = await apiReq<{ business: ShopDetails }>(
    baseUrl, 'GET', `/api/v1/businesses/${session.businessId}`, session, undefined, undefined, fetchImpl,
  );
  return business;
}

export async function saveShopDetailsMobile(
  baseUrl: string,
  session: MobileSession,
  details: Omit<ShopDetails, 'gstin'> & { gstin?: string },
  fetchImpl: typeof fetch = fetch,
) {
  const { business } = await apiReq<{ business: ShopDetails }>(
    baseUrl, 'PATCH', `/api/v1/businesses/${session.businessId}`, session, details, undefined, fetchImpl,
  );
  return business;
}

export interface MobileAgentAction {
  id: string;
  status: string;
  preview: { title: string; rows: Array<{ label: string; value: string }>; warnings: string[] };
  payloadHash: string;
  needsSecondApprover: boolean;
}

export async function listAgentActionsMobile(baseUrl: string, session: MobileSession, fetchImpl: typeof fetch = fetch) {
  return apiReq<{ actions: MobileAgentAction[] }>(
    baseUrl, 'GET', '/api/v1/assistant/actions', session, undefined, undefined, fetchImpl,
  );
}

/** Approval sends back the fingerprint of the card the person saw. */
export async function decideAgentActionMobile(
  baseUrl: string,
  session: MobileSession,
  action: MobileAgentAction,
  decision: 'approve' | 'reject',
  fetchImpl: typeof fetch = fetch,
) {
  return apiReq<MobileAgentAction>(
    baseUrl,
    'POST',
    `/api/v1/assistant/actions/${action.id}/${decision}`,
    session,
    decision === 'approve' ? { payloadHash: action.payloadHash } : {},
    undefined,
    fetchImpl,
  );
}
