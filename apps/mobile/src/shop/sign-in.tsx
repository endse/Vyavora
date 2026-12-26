import { useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { MobileApiError, ShopNotOpenedError, bootstrapLiveMobileStore, loginLiveMobileStore, registerMobile, type MobileSession } from '../api/mobile-store';
import { Field, SubmitButton } from '../components/form';
import { showDemo } from '../lib/demo';
import { palette, themed } from '../theme';
import { Btn, Notice, styles as ui } from './ui';
import { errorText } from './use-shop';

/** The first screen a signed-out person sees. */
export function SignInScreen({ apiBaseUrl, note, onSignedIn }: { apiBaseUrl: string; note: string; onSignedIn: (session: MobileSession) => void }): ReactElement {
  const [joining, setJoining] = useState(false);
  const [fullName, setFullName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (signIn: () => Promise<MobileSession>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onSignedIn(await signIn());
    } catch (e) {
      if (e instanceof MobileApiError && e.code === 'MFA_REQUIRED') setNeedsCode(true);
      if (e instanceof ShopNotOpenedError) setJoining(false);
      setError(errorText(e));
      setBusy(false);
    }
  };
  const submit = () => {
    if (joining) {
      if (!fullName.trim() || !shopName.trim()) return setError('Enter your name and your shop\'s name.');
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter your email address.');
      if (password.length < 8) return setError('Use a password of at least 8 characters.');
      return void run(() => registerMobile(apiBaseUrl, { fullName, shopName, email, phone, password }));
    }
    if (!email.trim() || !password) return setError('Enter your email or mobile number and your password.');
    void run(() => loginLiveMobileStore(apiBaseUrl, email.trim(), password, undefined, needsCode ? code : undefined));
  };

  return (
    <ScrollView style={ui.page} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.brand}>
        <View style={styles.mark}><Text style={styles.markText}>V</Text></View>
        <Text style={styles.name}>Vyavora</Text>
      </View>
      <Text accessibilityRole="header" style={styles.title}>{joining ? 'Create an account' : 'Sign in'}</Text>
      <Text style={ui.muted}>{joining ? 'It works here and on the web.' : 'Use the same account as on the web.'}</Text>
      {note !== '' && !error && <Notice look="careful">{note}</Notice>}
      {joining && (
        <>
          <Field label="Your name" value={fullName} onChangeText={setFullName} autoComplete="name" maxLength={200} />
          <Field label="Shop name" value={shopName} onChangeText={setShopName} maxLength={200} />
          <Field label="Mobile number (if you like)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={24} />
        </>
      )}
      <Field
        label={joining ? 'Email' : 'Email or mobile number'}
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setNeedsCode(false);
          setCode('');
        }}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        keyboardType="email-address"
      />
      <Field label="Password" {...(joining ? { hint: 'At least 8 characters' } : {})} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete={joining ? 'new-password' : 'current-password'} onSubmitEditing={submit} />
      {needsCode && !joining && <Field label="Authenticator code" value={code} onChangeText={(text) => setCode(text.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoFocus />}
      {error !== '' && <Notice look="problem">{error}</Notice>}
      <SubmitButton label={joining ? 'Create account' : 'Sign in'} busyLabel={joining ? 'Creating…' : 'Signing in…'} busy={busy} onPress={submit} />
      <Btn
        label={joining ? 'I already have an account' : 'New here? Create an account'}
        look="quiet"
        disabled={busy}
        onPress={() => {
          setJoining(!joining);
          setError('');
        }}
      />
      {showDemo && <Btn label="Open a demo shop (development only)" testID="btn-connect-store" disabled={busy} onPress={() => void run(() => bootstrapLiveMobileStore(apiBaseUrl))} />}
    </ScrollView>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    body: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 16 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    mark: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.limeFill, alignItems: 'center', justifyContent: 'center' },
    markText: { color: palette.limeInk, fontSize: 21, fontWeight: '800' },
    name: { color: palette.text, fontSize: 21, fontWeight: '700' },
    title: { color: palette.text, fontSize: 27, fontWeight: '700' },
  }),
);
