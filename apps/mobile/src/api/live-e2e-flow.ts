export interface LiveE2eResult {
  ok: boolean;
  healthStatus: string;
  businessId: string;
  coaCount: number;
  entryNumber: string;
  totalDebitsPaise: number;
  trialBalanceBalanced: boolean;
  elapsedMs: number;
}

export interface HealthSnapshot {
  status: string;
  db: string;
  redis: string;
}

export function unwrapApiData<T>(payload: unknown): T {
  if (
    payload &&
    typeof payload === 'object' &&
    'success' in payload &&
    (payload as { success?: unknown }).success === true &&
    'data' in payload
  ) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

function makeUuidLike(): string {
  const hex = '0123456789abcdef';
  const seg = (len: number) =>
    Array.from({ length: len }, () => hex[Math.floor(Math.random() * 16)]).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-a${seg(3)}-${seg(12)}`;
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchApiHealth(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<HealthSnapshot> {
  const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/v1/health`);
  if (!res.ok) {
    throw new Error(`Health check failed with HTTP ${res.status}`);
  }
  const body = unwrapApiData<Partial<HealthSnapshot>>(await res.json());
  return {
    status: String(body.status ?? 'unknown'),
    db: String(body.db ?? 'unknown'),
    redis: String(body.redis ?? 'unknown'),
  };
}

export async function runLiveApiSmokeFlow(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LiveE2eResult> {
  const startedAt = Date.now();
  const root = baseUrl.replace(/\/$/, '');
  const nonce = makeUuidLike().slice(0, 8);

  const health = await fetchApiHealth(root, fetchImpl);
  if (health.status !== 'ok') {
    throw new Error(`API unhealthy: ${JSON.stringify(health)}`);
  }

  const regRes = await fetchImpl(`${root}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `android-e2e-${nonce}@vyavora.test`,
      fullName: 'OnePlus E2E Owner',
      password: 'StrongPassword#2026',
    }),
  });
  if (!regRes.ok) {
    throw new Error(`Register failed (${regRes.status}): ${await regRes.text()}`);
  }
  const regBody = unwrapApiData<{ accessToken?: string }>(await regRes.json());
  if (!regBody.accessToken) {
    throw new Error('Register response missing accessToken');
  }
  const authHeader = { authorization: `Bearer ${regBody.accessToken}` };

  const bizRes = await fetchImpl(`${root}/api/v1/businesses`, {
    method: 'POST',
    headers: { ...authHeader, 'content-type': 'application/json' },
    body: JSON.stringify({
      legalName: `OnePlus Shop ${nonce} Pvt Ltd`,
      displayName: `OnePlus Shop ${nonce}`,
      baseCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      fiscalYearStartMonth: 4,
    }),
  });
  if (!bizRes.ok) {
    throw new Error(`Create business failed (${bizRes.status}): ${await bizRes.text()}`);
  }
  const bizBody = unwrapApiData<{ business?: { id?: string } }>(await bizRes.json());
  const businessId = bizBody.business?.id;
  if (!businessId) {
    throw new Error('Create business response missing business.id');
  }

  const coaRes = await fetchImpl(`${root}/api/v1/accounting/accounts`, {
    headers: { ...authHeader, 'x-business-id': businessId },
  });
  if (!coaRes.ok) {
    throw new Error(`Fetch accounts failed (${coaRes.status}): ${await coaRes.text()}`);
  }
  const coaBody = unwrapApiData<
    Array<{ id: string; code: string }> | { accounts?: Array<{ id: string; code: string }> }
  >(await coaRes.json());
  const accounts = Array.isArray(coaBody) ? coaBody : (coaBody.accounts ?? []);
  const arAccount = accounts.find((a) => a.code === '1100');
  const revAccount = accounts.find((a) => a.code === '4100');
  if (!arAccount || !revAccount) {
    throw new Error(`Starter CoA missing 1100 or 4100 (found ${accounts.length} accounts)`);
  }

  const entryDate = todayIsoDate();
  const jrnRes = await fetchImpl(`${root}/api/v1/accounting/journals`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'x-business-id': businessId,
      'idempotency-key': `android-e2e-${makeUuidLike()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      entryDate,
      description: 'OnePlus live E2E credit sale',
      autoPost: true,
      lines: [
        { accountId: arAccount.id, debitPaise: 118000, creditPaise: 0 },
        { accountId: revAccount.id, debitPaise: 0, creditPaise: 118000 },
      ],
    }),
  });
  if (!jrnRes.ok) {
    throw new Error(`Post journal failed (${jrnRes.status}): ${await jrnRes.text()}`);
  }
  const jrnBody = unwrapApiData<{ entryNumber?: string }>(await jrnRes.json());
  if (!jrnBody.entryNumber) {
    throw new Error('Journal response missing entryNumber');
  }

  const tbRes = await fetchImpl(
    `${root}/api/v1/reports/trial-balance?asOf=${encodeURIComponent(entryDate)}`,
    { headers: { ...authHeader, 'x-business-id': businessId } },
  );
  if (!tbRes.ok) {
    throw new Error(`Trial balance failed (${tbRes.status}): ${await tbRes.text()}`);
  }
  const tbBody = unwrapApiData<{ isBalanced?: boolean; totalDebitsPaise?: number }>(await tbRes.json());
  if (!tbBody.isBalanced || tbBody.totalDebitsPaise !== 118000) {
    throw new Error(`Trial balance check failed: ${JSON.stringify(tbBody)}`);
  }

  return {
    ok: true,
    healthStatus: health.status,
    businessId,
    coaCount: accounts.length,
    entryNumber: jrnBody.entryNumber,
    totalDebitsPaise: tbBody.totalDebitsPaise,
    trialBalanceBalanced: true,
    elapsedMs: Date.now() - startedAt,
  };
}
