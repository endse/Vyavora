import { LockKeyhole } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { AppState, BackHandler, Keyboard, Modal, StyleSheet, Text, View } from 'react-native';
import { lockAfterAsking, mustLock, type UnlockResult } from '../lib/app-lock';
import { hasPhoneLock, hideInRecents, unlockWithPhone } from '../native/app-lock';
import { palette, themed } from '../theme';
import { keepLock, savedLock } from './prefs';
import { Btn, Card, Choices, styles as ui } from './ui';

export interface AppLock {
  on: boolean;
  /** Asks first, also to switch it off, so nobody holding an open phone can do it. */
  change: (on: boolean) => Promise<UnlockResult>;
}

/** Locks the app when it starts and after a minute away. */
export function useAppLock() {
  const [on, setOn] = useState(savedLock);
  const [locked, setLocked] = useState(on);
  /** Drawn over the app while it is away, so nothing shows for a moment on the way back. */
  const [covered, setCovered] = useState(false);
  const awaySince = useRef<number | null>(null);

  useEffect(() => hideInRecents(on), [on]);
  useEffect(() => {
    if (!on) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        awaySince.current ??= Date.now();
        setCovered(true);
      } else if (state === 'active') {
        if (awaySince.current !== null && mustLock(awaySince.current, Date.now())) {
          Keyboard.dismiss();
          setLocked(true);
        }
        awaySince.current = null;
        setCovered(false);
      }
    });
    return () => sub.remove();
  }, [on]);

  const open = useCallback(() => {
    // Typing the phone's PIN is itself time away from the app.
    awaySince.current = null;
    setLocked(false);
    setCovered(false);
  }, []);
  const set = useCallback((next: boolean) => {
    keepLock(next);
    setOn(next);
    open();
  }, [open]);
  const change = useCallback(async (wanted: boolean) => {
    const result = await unlockWithPhone(wanted ? 'Switch on the app lock' : 'Switch off the app lock');
    if (result !== 'CANCELLED') set(lockAfterAsking(wanted, result));
    return result;
  }, [set]);
  return { on, locked, covered: covered && on, open, change, switchOff: useCallback(() => set(false), [set]) };
}

export function LockScreen({ locked, onOpen, onSignOut }: { /** False while it only covers the app. */ locked: boolean; onOpen: () => void; onSignOut: () => void }): ReactElement {
  const [noPhoneLock, setNoPhoneLock] = useState(false);
  const ask = useCallback(async () => {
    const result = await unlockWithPhone('Unlock Vyavora');
    if (result === 'UNLOCKED') onOpen();
    setNoPhoneLock(result === 'NO_PHONE_LOCK');
  }, [onOpen]);
  useEffect(() => {
    if (locked) void ask();
  }, [locked, ask]);
  return (
    // A window of its own, because the app's sheets are too and would lie over anything else.
    <Modal visible statusBarTranslucent animationType="none" onRequestClose={() => BackHandler.exitApp()}>
      <View style={styles.screen}>
        <LockKeyhole size={48} color={palette.lime} />
        <Text accessibilityRole="header" style={styles.title}>Vyavora is locked</Text>
        {locked && (noPhoneLock ? (
          <>
            <Text style={[ui.muted, styles.text]}>This phone no longer has a screen lock. Set one in the phone’s settings, or sign out and sign in with your password.</Text>
            <Btn label="Try again" big onPress={() => void ask()} />
            <Btn label="Sign out" look="danger" onPress={onSignOut} />
          </>
        ) : (
          <Btn label="Unlock" look="primary" big onPress={() => void ask()} />
        ))}
      </View>
    </Modal>
  );
}

export function AppLockCard({ lock }: { lock: AppLock }): ReactElement {
  const [problem, setProblem] = useState('');
  const change = async (on: boolean) => {
    if (on === lock.on) return;
    if (on && !hasPhoneLock()) return setProblem('Set a screen lock in the phone’s settings first.');
    setProblem((await lock.change(on)) === 'CANCELLED' ? 'Not changed.' : '');
  };
  return (
    <Card title="App lock">
      <Text style={ui.muted}>Asks for your fingerprint, face or phone PIN when Vyavora opens, and after a minute away.</Text>
      <Choices label="App lock" value={lock.on ? 'on' : 'off'} options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} onChange={(v) => void change(v === 'on')} />
      {problem !== '' && <Text accessibilityLiveRegion="polite" style={ui.muted}>{problem}</Text>}
    </Card>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32 },
    title: { color: palette.text, fontSize: 22, fontWeight: '700' },
    text: { textAlign: 'center' },
  }),
);
