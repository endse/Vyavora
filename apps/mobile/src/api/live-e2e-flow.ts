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
  const body = (await res.json()) as Partial<HealthSnapshot>;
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

  // 1. Health check
  const health = await fetchApiHealth(root, fetchImpl);
  if (health.status !== 'ok') {
    throw new Error(`API unhealthy: ${JSON.stringify(health)}`);
  }

  // 2. Register user (Argon2id + JWT)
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
  const regBody = (await regRes.json()) as { accessToken?: string };
  if (!regBody.accessToken) {
    throw new Error('Register response missing accessToken');
  }
  const authHeader = { authorization: `Bearer ${regBody.accessToken}` };

  // 3. Create business (auto-seeds Indian Starter CoA + FY Apr-Mar periods + sequences)
  const bizRes = await fetchImpl(`${root}/api/v1/businesses`, {
    method: 'POST',
    headers: { ...authHeader, 'content-type': 'application/json' },
    body: JSON.stringify({
      legalName: `OnePlus Shop ${nonce} Pvt Ltd`,
      displayName: `OnePlus Shop ${nonce}`,
      timezone: 'Asia/Kolkata',
      fiscalYearStartMonth: 4,
    }),
  });
  if (!bizRes.ok) {
    throw new Error(`Create business failed (${bizRes.status}): ${await bizRes.text()}`);
  }
  const bizBody = (await bizRes.json()) as { business?: { id?: string } };
  const businessId = bizBody.business?.id;
  if (!businessId) {
    throw new Error('Create business response missing business.id');
  }

  // 4. Fetch starter CoA (expect 21 accounts including 1100 AR, 4100 Revenue, 2150 GRNI, 2200 Advances)
  const coaRes = await fetchImpl(`${root}/api/v1/accounting/accounts`, {
    headers: { ...authHeader, 'x-business-id': businessId },
  });
  if (!coaRes.ok) {
    throw new Error(`Fetch accounts failed (${coaRes.status}): ${await coaRes.text()}`);
  }
  const coaBody = (await coaRes.json()) as
    | Array<{ id: string; code: string }>
    | { accounts?: Array<{ id: string; code: string }> };
  const accounts = Array.isArray(coaBody) ? coaBody : (coaBody.accounts ?? []);
  const arAccount = accounts.find((a) => a.code === '1100');
  const revAccount = accounts.find((a) => a.code === '4100');
  if (!arAccount || !revAccount) {
    throw new Error(`Starter CoA missing 1100 or 4100 (found ${accounts.length} accounts)`);
  }

  // 5. Post balanced double-entry journal (₹1,180.00 = 118000 paise) with Idempotency-Key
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
  const jrnBody = (await jrnRes.json()) as {
    entryNumber?: string;
    totalDebitPaise?: number;
  };
  if (!jrnBody.entryNumber) {
    throw new Error('Journal response missing entryNumber');
  }

  // 6. Verify balanced Trial Balance
  const tbRes = await fetchImpl(
    `${root}/api/v1/reports/trial-balance?asOf=${encodeURIComponent(entryDate)}`,
    {
      headers: { ...authHeader, 'x-business-id': businessId },
    },
  );
  if (!tbRes.ok) {
    throw new Error(`Trial balance failed (${tbRes.status}): ${await tbRes.text()}`);
  }
  const tbBody = (await tbRes.json()) as {
    isBalanced?: boolean;
    totalDebitsPaise?: number;
  };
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
