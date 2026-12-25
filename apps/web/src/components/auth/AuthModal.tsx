import { useState, type ReactElement } from 'react';
import { showDemo } from '@/lib/demo';
import { ApiClientError, apiRequest, type WebAuthSession } from '@/lib/api-client';

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (session: WebAuthSession) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps): ReactElement | null {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('My Vyavora Store');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        const res = await apiRequest<{
          accessToken: string;
          refreshToken?: string;
          user: { email: string; fullName: string };
        }>('/api/v1/auth/login', {
          method: 'POST',
          body: {
            ...(email.includes('@') ? { email: email.trim() } : { phone: email }),
            password,
            ...(mfaRequired ? { totpCode } : {}),
          },
        });
        const bizRes = await apiRequest<{ businesses: Array<{ id: string; displayName: string }> }>(
          '/api/v1/businesses',
          { token: res.data.accessToken },
        );
        let biz = bizRes.data.businesses[0];
        if (!biz) {
          const created = await apiRequest<{ business: { id: string; displayName: string } }>(
            '/api/v1/businesses',
            {
              method: 'POST',
              token: res.data.accessToken,
              body: {
                displayName: businessName || 'Vyavora Store',
                legalName: businessName || 'Vyavora Store',
                baseCurrency: 'INR',
                timezone: 'Asia/Kolkata',
                fiscalYearStartMonth: 4,
              },
            },
          );
          biz = created.data.business;
        }
        onAuthenticated({
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken,
          userEmail: res.data.user.email,
          userName: res.data.user.fullName,
          businessId: biz.id,
          businessName: biz.displayName,
        });
        onClose();
      } else {
        const res = await apiRequest<{
          accessToken: string;
          refreshToken?: string;
          user: { email: string; fullName: string };
        }>('/api/v1/auth/register', {
          method: 'POST',
          body: {
            email,
            fullName: fullName || 'Store Owner',
            password,
            ...(phone.trim() ? { phone } : {}),
          },
        });
        const created = await apiRequest<{ business: { id: string; displayName: string } }>(
          '/api/v1/businesses',
          {
            method: 'POST',
            token: res.data.accessToken,
            body: {
              displayName: businessName || 'Vyavora Store',
              legalName: businessName || 'Vyavora Store',
              baseCurrency: 'INR',
              timezone: 'Asia/Kolkata',
              fiscalYearStartMonth: 4,
            },
          },
        );
        onAuthenticated({
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken,
          userEmail: res.data.user.email,
          userName: res.data.user.fullName,
          businessId: created.data.business.id,
          businessName: created.data.business.displayName,
        });
        onClose();
      }
    } catch (e) {
      if (e instanceof ApiClientError && e.error.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken?: string;
        user: { email: string; fullName: string };
        business: { id: string; displayName: string };
      }>('/api/v1/dev/seed-demo-store', { method: 'POST' });
      onAuthenticated({
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
        userEmail: res.data.user.email,
        userName: res.data.user.fullName,
        businessId: res.data.business.id,
        businessName: res.data.business.displayName,
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-ink shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">Connect Vyavora Backend</h2>
            <p className="text-xs text-muted">PostgreSQL 17 • FORCE RLS • RustFS S3 • INR Paise</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-ink"
          >
            Close
          </button>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold ${
              mode === 'login' ? 'border-lime bg-lime/15 text-lime' : 'border-line text-muted'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold ${
              mode === 'register' ? 'border-lime bg-lime/15 text-lime' : 'border-line text-muted'
            }`}
          >
            Create Account
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs text-muted">Full Name</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Rajesh Sharma"
                  className="w-full rounded-lg border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none focus:border-lime"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Business Name</label>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Sharma General Store"
                  className="w-full rounded-lg border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none focus:border-lime"
                />
              </div>
            </>
          )}
          <div>
            <label htmlFor="auth-identity" className="mb-1 block text-xs text-muted">
              {mode === 'login' ? 'Email or mobile number' : 'Email'}
            </label>
            <input
              id="auth-identity"
              type={mode === 'login' ? 'text' : 'email'}
              autoComplete="username"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setMfaRequired(false);
                setTotpCode('');
              }}
              placeholder="owner@store.in"
              className="w-full rounded-lg border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none focus:border-lime"
            />
          </div>
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-phone" className="mb-1 block text-xs text-muted">
                Mobile number (optional, for signing in)
              </label>
              <input
                id="auth-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="98765 43210"
                className="w-full rounded-lg border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none focus:border-lime"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs text-muted">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="StrongPassword#2026"
              className="w-full rounded-lg border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none focus:border-lime"
            />
          </div>
          {mode === 'login' && mfaRequired && (
            <div>
              <label htmlFor="auth-totp" className="mb-1 block text-xs text-muted">
                Authenticator code
              </label>
              <input
                id="auth-totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="w-full rounded-lg border border-line bg-surface2 px-3 py-2 text-sm text-ink outline-none focus:border-lime"
              />
            </div>
          )}
        </div>

        {error && <p className="mt-3 rounded-lg border border-danger/40 bg-danger/10 p-2 text-xs text-danger">{error}</p>}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="w-full rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-limeink disabled:opacity-60"
          >
            {busy ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Register & Create Business'}
          </button>
          {showDemo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickDemo()}
              className="w-full rounded-xl border border-lime/50 bg-lime/10 px-4 py-2 text-xs font-semibold text-lime disabled:opacity-60"
            >
              Quick Demo Store (Seeds Live PostgreSQL Business)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
