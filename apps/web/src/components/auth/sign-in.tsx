import { useState, type ReactElement } from 'react';
import { Logo } from '@/components/ui';
import { showDemo } from '@/lib/demo';
import { ApiClientError, apiRequest, type WebAuthSession } from '@/lib/api-client';
import { Btn, Field, Notice } from '@/shop/ui';
import { errorText } from '@/shop/use-shop';

/** The first page a signed-out person sees. */
export function SignInPage({ onAuthenticated }: { onAuthenticated: (session: WebAuthSession) => void }): ReactElement {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
                displayName: businessName.trim() || 'My shop',
                legalName: businessName.trim() || 'My shop',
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
      } else {
        const res = await apiRequest<{
          accessToken: string;
          refreshToken?: string;
          user: { email: string; fullName: string };
        }>('/api/v1/auth/register', {
          method: 'POST',
          body: {
            email,
            fullName: fullName.trim() || 'Owner',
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
              displayName: businessName.trim() || 'My shop',
              legalName: businessName.trim() || 'My shop',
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
      }
    } catch (e) {
      if (e instanceof ApiClientError && e.error.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
      }
      setError(errorText(e));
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
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form
        className="grid w-full max-w-md gap-4 rounded-2xl border border-linesoft bg-surface p-6 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <Logo />
        <h1 className="m-0 text-[24px] font-bold tracking-[-0.02em]">{mode === 'login' ? 'Sign in' : 'Create an account'}</h1>
        {mode === 'register' && (
          <>
            <Field label="Your name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            <Field label="Shop name" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
          </>
        )}
        <Field
          label={mode === 'login' ? 'Email or mobile number' : 'Email'}
          type={mode === 'login' ? 'text' : 'email'}
          autoComplete="username"
          autoFocus
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setMfaRequired(false);
            setTotpCode('');
          }}
        />
        {mode === 'register' && (
          <Field label="Mobile number (optional, for signing in)" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        )}
        <Field
          label="Password"
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {mode === 'login' && mfaRequired && (
          <Field
            label="Authenticator code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
          />
        )}
        {error && <Notice look="problem">{error}</Notice>}
        <Btn type="submit" look="primary" big disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </Btn>
        <Btn
          look="quiet"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError(null);
          }}
        >
          {mode === 'login' ? 'New here? Create an account' : 'I already have an account'}
        </Btn>
        {showDemo && (
          <Btn disabled={busy} onClick={() => void handleQuickDemo()}>
            Open a demo shop (development only)
          </Btn>
        )}
      </form>
    </main>
  );
}
