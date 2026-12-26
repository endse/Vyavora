import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getShopDetailsMobile,
  loginLiveMobileStore,
  logoutMobile,
  MobileApiError,
  onSessionChange,
  registerMobile,
  setCurrentSession,
  shopRequest,
  withSignIn,
  type MobileSession,
} from '../src/api/mobile-store';

const signedIn: MobileSession = {
  accessToken: 'old',
  refreshToken: 'r1',
  businessId: 'b1',
  businessName: 'Shop',
  email: 'owner@example.test',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const ok = (data: unknown) => json(200, { success: true, data });
const failed = (status: number, code: string, message: string) => json(status, { success: false, error: { code, message } });

let calls: Array<{ path: string; token: string | null; key: string | null; body: unknown }>;
let refresh: () => Response | Promise<Response>;
let reply: (path: string) => Response;
let seen: Array<MobileSession | null>;
let stop: () => void;

const fetchImpl: typeof fetch = async (url, init) => {
  const path = String(url).replace('http://api', '');
  const headers = new Headers(init?.headers);
  const token = headers.get('authorization')?.replace('Bearer ', '') ?? null;
  calls.push({ path, token, key: headers.get('idempotency-key'), body: init?.body ? JSON.parse(String(init.body)) : undefined });
  if (path === '/api/v1/auth/refresh') return refresh();
  if (token === 'old') return failed(401, 'UNAUTHENTICATED', 'expired');
  return reply(path);
};
const refreshes = () => calls.filter((c) => c.path === '/api/v1/auth/refresh');

beforeEach(() => {
  calls = [];
  seen = [];
  refresh = () => ok({ accessToken: 'new', refreshToken: 'r2' });
  reply = () => ok({});
  setCurrentSession(signedIn);
  stop = onSessionChange((s) => seen.push(s));
});
afterEach(() => {
  stop();
  setCurrentSession(null);
});

describe('an expired sign-in on the phone', () => {
  it('is renewed once for requests made together, and passed on to be kept', async () => {
    await Promise.all(['/commerce/dashboard', '/commerce/customers', '/commerce/sales'].map((path) => shopRequest('http://api', path, {}, fetchImpl)));
    expect(refreshes()).toHaveLength(1);
    expect(seen).toEqual([{ ...signedIn, accessToken: 'new', refreshToken: 'r2' }]);
  });

  it('is not renewed again by a screen still holding the old sign-in', async () => {
    await getShopDetailsMobile('http://api', signedIn, fetchImpl);
    await getShopDetailsMobile('http://api', signedIn, fetchImpl);
    expect(refreshes()).toHaveLength(1);
  });

  it('signs out when the server refuses to renew it', async () => {
    refresh = () => failed(401, 'UNAUTHENTICATED', 'revoked');
    await expect(getShopDetailsMobile('http://api', signedIn, fetchImpl)).rejects.toMatchObject({ status: 401 });
    expect(seen).toEqual([null]);
  });

  it('keeps the person signed in when the connection drops during renewal', async () => {
    refresh = () => Promise.reject(new TypeError('Network request failed'));
    await expect(getShopDetailsMobile('http://api', signedIn, fetchImpl)).rejects.toThrow('Could not reach Vyavora');
    expect(seen).toEqual([]);
  });

  it('stays signed out if the person signs out while it is being renewed', async () => {
    refresh = () => {
      setCurrentSession(null);
      return ok({ accessToken: 'new', refreshToken: 'r2' });
    };
    await expect(getShopDetailsMobile('http://api', signedIn, fetchImpl)).rejects.toMatchObject({ status: 401 });
    expect(seen).toEqual([]);
  });

  it('is ended on the server at sign out even when it has expired', async () => {
    setCurrentSession(null);
    await logoutMobile('http://api', signedIn, fetchImpl);
    expect(calls.at(-1)).toMatchObject({ path: '/api/v1/auth/logout', token: 'new' });
  });
});

describe('signing in on the phone', () => {
  it('keeps the refresh token and opens the first business', async () => {
    reply = (path) =>
      path.endsWith('/login')
        ? ok({ accessToken: 'a', refreshToken: 'r', user: { email: 'owner@example.test' } })
        : ok({ businesses: [{ id: 'b9', displayName: 'My shop' }] });
    await expect(loginLiveMobileStore('http://api', 'owner@example.test', 'pw', fetchImpl)).resolves.toMatchObject({
      refreshToken: 'r',
      businessId: 'b9',
      businessName: 'My shop',
    });
  });

  it("shows the server's own words, not raw JSON", async () => {
    reply = () => failed(401, 'INVALID_CREDENTIALS', 'Wrong email or password');
    await expect(loginLiveMobileStore('http://api', 'a@example.test', 'pw', fetchImpl)).rejects.toEqual(
      new MobileApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password'),
    );
  });
});


it("reads the shop's details from the server's reply", async () => {
  reply = () => ok({ business: { displayName: 'Shop', billTrialCopy: true } });
  await expect(getShopDetailsMobile('http://api', signedIn, fetchImpl)).resolves.toEqual({ displayName: 'Shop', billTrialCopy: true });
});

describe('requests from the shop screens', () => {
  it('passes on the details the server gives with a refusal', async () => {
    setCurrentSession({ ...signedIn, accessToken: 'new' });
    reply = () => json(409, { success: false, error: { code: 'CONFLICT', message: 'Over the limit', details: { limitPaise: 500 } } });
    await expect(shopRequest('http://api', '/commerce/sales', { method: 'POST', body: {}, idempotencyKey: 'k1' }, fetchImpl)).rejects.toMatchObject({
      status: 409, details: { limitPaise: 500 },
    });
    expect(calls).toEqual([{ path: '/api/v1/commerce/sales', token: 'new', key: 'k1', body: {} }]);
  });

  it('says a payment may already be saved when its key was used with other details', async () => {
    setCurrentSession({ ...signedIn, accessToken: 'new' });
    reply = () => failed(409, 'IDEMPOTENCY_CONFLICT', 'Key reused');
    await expect(
      shopRequest('http://api', '/commerce/payments/received', { method: 'POST', body: { amountPaise: 1 }, idempotencyKey: 'k' }, fetchImpl),
    ).rejects.toThrow('may already be saved');
  });

  it('renews an expired sign-in before downloading a bill again', async () => {
    const tokens: Array<string | undefined> = [];
    const file = await withSignIn('http://api', async (headers) => {
      tokens.push(headers.authorization);
      return { status: headers.authorization === 'Bearer new' ? 200 : 401 };
    }, fetchImpl);
    expect(file.status).toBe(200);
    expect(tokens).toEqual(['Bearer old', 'Bearer new']);
  });

  it('asks for a sign-in when nobody is signed in', async () => {
    setCurrentSession(null);
    await expect(shopRequest('http://api', '/commerce/sales', {}, fetchImpl)).rejects.toMatchObject({ status: 401 });
    expect(calls).toEqual([]);
  });
});

describe('making an account on the phone', () => {
  const person = { fullName: ' Asha ', shopName: ' Asha Hardware ', email: ' asha@example.test ', phone: '', password: 'long enough' };
  const account = { accessToken: 'first', refreshToken: 'r9', user: { email: 'asha@example.test' } };

  it('makes the account and its shop, and signs in', async () => {
    reply = (path) => (path.endsWith('/register') ? ok(account) : ok({ business: { id: 'b9', displayName: 'Asha Hardware' } }));
    await expect(registerMobile('http://api', person, fetchImpl)).resolves.toEqual({
      accessToken: 'first', refreshToken: 'r9', email: 'asha@example.test', businessId: 'b9', businessName: 'Asha Hardware',
    });
    expect(calls[0]).toMatchObject({ path: '/api/v1/auth/register', body: { email: 'asha@example.test', fullName: 'Asha', password: 'long enough' } });
    expect(calls[0]!.body).not.toHaveProperty('phone');
    expect(calls[1]).toMatchObject({ path: '/api/v1/businesses', token: 'first', body: { displayName: 'Asha Hardware', baseCurrency: 'INR' } });
  });

  it('passes on why the account could not be made', async () => {
    reply = () => failed(409, 'CONFLICT', 'This email is already used.');
    await expect(registerMobile('http://api', person, fetchImpl)).rejects.toThrow('already used');
    expect(calls).toHaveLength(1);
  });

  it('says to sign in when only the shop failed, and signing in then opens one', async () => {
    reply = (path) => (path.endsWith('/register') ? ok(account) : failed(500, 'INTERNAL', 'no'));
    await expect(registerMobile('http://api', person, fetchImpl)).rejects.toThrow('Sign in to finish');
    calls = [];
    reply = (path) => {
      if (path.endsWith('/login')) return ok(account);
      return calls.at(-1)!.body ? ok({ business: { id: 'b9', displayName: 'My shop' } }) : ok({ businesses: [] });
    };
    await expect(loginLiveMobileStore('http://api', person.email, person.password, fetchImpl)).resolves.toMatchObject({ businessId: 'b9', businessName: 'My shop' });
  });
});
