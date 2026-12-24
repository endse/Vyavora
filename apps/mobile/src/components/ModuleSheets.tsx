import { useState, type ReactElement } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { MobileSnapshot } from '../api/mobile-store';
import { formatInrFromPaise, palette } from '../theme';

export type ModuleSheetKind =
  | 'auth'
  | 'business'
  | 'notifications'
  | 'customers'
  | 'suppliers'
  | 'products'
  | 'sales'
  | 'accounting'
  | 'language'
  | 'settings'
  | null;

export interface ModuleSheetsProps {
  kind: ModuleSheetKind;
  snapshot: MobileSnapshot | null;
  businessName: string;
  voiceLanguage: string;
  onClose: () => void;
  onSelectLanguage: (lang: string) => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onQuickDemo: () => Promise<void>;
  onOpenQuickAction: (action: 'sale' | 'stock' | 'expense' | 'customer') => void;
}

export function ModuleSheets({
  kind,
  snapshot,
  businessName,
  voiceLanguage,
  onClose,
  onSelectLanguage,
  onLogin,
  onQuickDemo,
  onOpenQuickAction,
}: ModuleSheetsProps): ReactElement {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const titles: Record<Exclude<ModuleSheetKind, null>, string> = {
    auth: 'Sign In / Live Store',
    business: 'Business Switcher',
    notifications: 'Notifications & Alerts',
    customers: 'Customers & AR',
    suppliers: 'Suppliers & Bills',
    products: 'Catalogue & FIFO Stock',
    sales: 'Sales & Invoices',
    accounting: 'Accounting Summary',
    language: 'Voice Language',
    settings: 'OS Settings & Preferences',
  };

  return (
    <Modal visible={kind !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{kind ? titles[kind] : ''}</Text>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeText}>Done</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
            {kind === 'auth' && (
              <>
                <Text style={styles.muted}>Sign in to an existing account or launch a live PostgreSQL demo store.</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Email"
                  placeholderTextColor={palette.faint}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                />
                <TextInput
                  style={styles.input}
                  placeholder="Password"
                  placeholderTextColor={palette.faint}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                />
                {err && <Text style={styles.err}>{err}</Text>}
                <Pressable
                  style={styles.primaryBtn}
                  disabled={busy}
                  onPress={() => {
                    setBusy(true);
                    setErr(null);
                    void onLogin(email, password)
                      .then(onClose)
                      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
                      .finally(() => setBusy(false));
                  }}
                >
                  <Text style={styles.primaryText}>{busy ? 'Signing in...' : 'Sign In'}</Text>
                </Pressable>
                <Pressable
                  style={styles.secondaryBtn}
                  disabled={busy}
                  onPress={() => {
                    setBusy(true);
                    void onQuickDemo()
                      .then(onClose)
                      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
                      .finally(() => setBusy(false));
                  }}
                >
                  <Text style={styles.secondaryText}>Quick Demo Store (Seeds Live PG)</Text>
                </Pressable>
              </>
            )}

            {kind === 'business' && (
              <View style={styles.card}>
                <Text style={styles.itemTitle}>{businessName}</Text>
                <Text style={styles.muted}>Isolated tenant • PostgreSQL 17 FORCE RLS • INR</Text>
              </View>
            )}

            {kind === 'notifications' && (
              <>
                <Text style={styles.itemTitle}>
                  Open Shortages: {snapshot?.kpis.openShortageCount ?? 0}
                </Text>
                <Text style={styles.itemTitle}>
                  Pending Stocktakes: {snapshot?.kpis.pendingStocktakeCount ?? 0}
                </Text>
                <Text style={styles.muted}>
                  All live alerts are derived straight from PostgreSQL subledger & inventory tables.
                </Text>
              </>
            )}

            {kind === 'customers' && (
              <>
                {(snapshot?.customers ?? []).map((c) => (
                  <View key={c.id} style={styles.row}>
                    <View>
                      <Text style={styles.itemTitle}>{c.displayName}</Text>
                      <Text style={styles.muted}>{c.phone ?? 'No phone'}</Text>
                    </View>
                    <Text style={styles.limeText}>{formatInrFromPaise(c.creditLimitPaise)}</Text>
                  </View>
                ))}
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => {
                    onClose();
                    onOpenQuickAction('customer');
                  }}
                >
                  <Text style={styles.primaryText}>Add Customer</Text>
                </Pressable>
              </>
            )}

            {kind === 'suppliers' && (
              <>
                {(snapshot?.suppliers ?? []).map((s) => (
                  <View key={s.id} style={styles.row}>
                    <Text style={styles.itemTitle}>{s.displayName}</Text>
                    <Text style={styles.muted}>{s.gstin ?? 'No GSTIN'}</Text>
                  </View>
                ))}
                <Text style={styles.muted}>
                  Total billed payables: {formatInrFromPaise(snapshot?.kpis.payablesPaise ?? 0)}
                </Text>
              </>
            )}

            {kind === 'products' && (
              <>
                {(snapshot?.products ?? []).map((p) => (
                  <View key={p.id} style={styles.row}>
                    <View>
                      <Text style={styles.itemTitle}>{p.name}</Text>
                      <Text style={styles.muted}>{p.variants?.length ?? 0} variant(s)</Text>
                    </View>
                    <Text style={styles.limeText}>
                      {formatInrFromPaise(p.variants?.[0]?.sellingPricePaise ?? 0)}
                    </Text>
                  </View>
                ))}
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => {
                    onClose();
                    onOpenQuickAction('stock');
                  }}
                >
                  <Text style={styles.primaryText}>Receive Stock (GRN)</Text>
                </Pressable>
              </>
            )}

            {kind === 'sales' && (
              <>
                {(snapshot?.sales ?? []).map((s) => (
                  <View key={s.id} style={styles.row}>
                    <View>
                      <Text style={styles.itemTitle}>{s.invoiceNumber}</Text>
                      <Text style={styles.muted}>{s.saleDate} • {s.status}</Text>
                    </View>
                    <Text style={styles.greenText}>{formatInrFromPaise(s.totalPaise)}</Text>
                  </View>
                ))}
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => {
                    onClose();
                    onOpenQuickAction('sale');
                  }}
                >
                  <Text style={styles.primaryText}>New POS Sale</Text>
                </Pressable>
              </>
            )}

            {kind === 'accounting' && (
              <View style={styles.card}>
                <Text style={styles.itemTitle}>
                  Trial Balance: {snapshot?.trialBalanceBalanced ? 'BALANCED' : '—'}
                </Text>
                <Text style={styles.itemTitle}>
                  Balance Sheet: {snapshot?.balanceSheetBalanced ? 'BALANCED' : '—'}
                </Text>
                <Text style={styles.muted}>
                  Total Debits: {formatInrFromPaise(snapshot?.totalDebitsPaise ?? 0)}
                </Text>
                <Text style={styles.muted}>
                  FIFO Stock (GL 1200): {formatInrFromPaise(snapshot?.kpis.inventoryValuePaise ?? 0)}
                </Text>
              </View>
            )}

            {kind === 'language' && (
              <>
                {['English (India)', 'Hinglish', 'Hindi'].map((lang) => (
                  <Pressable
                    key={lang}
                    style={[styles.row, voiceLanguage === lang && styles.rowActive]}
                    onPress={() => {
                      onSelectLanguage(lang);
                      onClose();
                    }}
                  >
                    <Text style={styles.itemTitle}>{lang}</Text>
                    <Text style={styles.limeText}>{voiceLanguage === lang ? 'ACTIVE' : ''}</Text>
                  </Pressable>
                ))}
              </>
            )}

            {kind === 'settings' && (
              <View style={styles.card}>
                <Text style={styles.itemTitle}>Voice Language: {voiceLanguage}</Text>
                <Text style={styles.muted}>Storage: RustFS S3 via NestJS Adapter</Text>
                <Text style={styles.muted}>Currency: INR Paise (BIGINT, no floats)</Text>
                <Text style={styles.muted}>Security: PostgreSQL 17 FORCE RLS</Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '80%',
    backgroundColor: palette.bgSubtle,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.line,
    padding: 20,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { color: palette.text, fontSize: 18, fontWeight: '700' },
  closeBtn: { backgroundColor: palette.surface2, borderColor: palette.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  closeText: { color: palette.text, fontSize: 12, fontWeight: '600' },
  scroll: { maxHeight: 420 },
  body: { gap: 10, paddingBottom: 12 },
  card: { backgroundColor: palette.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: palette.lineSoft, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: palette.lineSoft },
  rowActive: { borderColor: palette.lime, backgroundColor: palette.limeSoft },
  itemTitle: { color: palette.text, fontSize: 13, fontWeight: '600' },
  muted: { color: palette.muted, fontSize: 12 },
  limeText: { color: palette.lime, fontSize: 12, fontWeight: '700' },
  greenText: { color: palette.green, fontSize: 13, fontWeight: '700' },
  input: { backgroundColor: palette.surface, borderColor: palette.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: palette.text },
  err: { color: palette.red, fontSize: 12 },
  primaryBtn: { backgroundColor: palette.lime, borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  primaryText: { color: palette.limeInk, fontSize: 13, fontWeight: '700' },
  secondaryBtn: { backgroundColor: palette.surface2, borderColor: palette.lime, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  secondaryText: { color: palette.lime, fontSize: 12, fontWeight: '600' },
});
