import { useEffect, useState, type ReactElement } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  createBlindStocktakeMobile,
  createNewBusinessMobile,
  createPurchaseOrderMobile,
  createSalesReturnMobile,
  getCustomerDetailMobile,
  getSaleDetailMobile,
  getSupplierBillDetailMobile,
  getSupplierDetailMobile,
  listAssistantThreadsMobile,
  listCoaAccountsMobile,
  listSupplierBillsMobile,
  listUserBusinessesMobile,
  recordQuickPayment,
  submitStocktakeCountMobile,
  updateBillReviewMobile,
  uploadSampleBillAttachmentMobile,
  type MobileSession,
  type MobileSnapshot,
} from '../api/mobile-store';
import { showDemo } from '../lib/demo';
import { newIdempotencyKey, parsePaise } from '../lib/input';
import { formatInrFromPaise, palette } from '../theme';

export type ModuleSheetKind =
  | 'auth'
  | 'business'
  | 'notifications'
  | 'customers'
  | 'customer-detail'
  | 'payment'
  | 'suppliers'
  | 'supplier-detail'
  | 'products'
  | 'purchase'
  | 'invoice'
  | 'sales'
  | 'sale-detail'
  | 'accounting'
  | 'session'
  | 'dashboard'
  | 'language'
  | 'settings'
  | null;

export interface ModuleSheetsProps {
  apiBaseUrl: string;
  session: MobileSession | null;
  kind: ModuleSheetKind;
  selectedId: string | null;
  snapshot: MobileSnapshot | null;
  voiceLanguage: string;
  dashboardMode: 'priority' | 'performance' | 'operations';
  onClose: () => void;
  onNavigateSheet: (next: ModuleSheetKind, id?: string) => void;
  onSwitchBusiness: (next: { id: string; displayName: string }) => Promise<void>;
  onSelectLanguage: (lang: string) => void;
  onSelectMode: (mode: 'priority' | 'performance' | 'operations') => void;
  onLogin: (email: string, password: string, totpCode?: string) => Promise<void>;
  onQuickDemo: () => Promise<void>;
  onSignOut: () => void;
  onOpenShopDetails: () => void;
  onOpenQuickAction: (action: 'sale' | 'stock' | 'expense' | 'customer') => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ModuleSheets({
  apiBaseUrl,
  session,
  kind,
  selectedId,
  snapshot,
  voiceLanguage,
  dashboardMode,
  onClose,
  onNavigateSheet,
  onSwitchBusiness,
  onSelectLanguage,
  onSelectMode,
  onLogin,
  onQuickDemo,
  onSignOut,
  onOpenShopDetails,
  onOpenQuickAction,
  onRefresh,
  onToast,
}: ModuleSheetsProps): ReactElement {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [textA, setTextA] = useState('');
  const [numA, setNumA] = useState('');
  const [paymentKey, setPaymentKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'ledger' | 'purchases' | 'details'>('ledger');

  const [bizList, setBizList] = useState<Array<{ id: string; displayName: string; legalName: string }>>([]);
  const [custDetail, setCustDetail] = useState<Awaited<ReturnType<typeof getCustomerDetailMobile>> | null>(null);
  const [saleDetail, setSaleDetail] = useState<Awaited<ReturnType<typeof getSaleDetailMobile>> | null>(null);
  const [supDetail, setSupDetail] = useState<Awaited<ReturnType<typeof getSupplierDetailMobile>> | null>(null);
  const [billsList, setBillsList] = useState<Array<{ id: string; billNumber: string; supplierInvoiceNumber: string; totalPaise: number; reviewStatus?: string }>>([]);
  const [billDetail, setBillDetail] = useState<Awaited<ReturnType<typeof getSupplierBillDetailMobile>> | null>(null);
  const [coaList, setCoaList] = useState<Array<{ id: string; code: string; name: string; accountType: string }>>([]);
  const [threads, setThreads] = useState<Array<{ id: string; title: string; channel: string; updatedAt: string }>>([]);

  useEffect(() => {
    if (!kind) return;
    setErr(null);
    setNumA('');
    // One key per opened form, so trying again cannot save the payment twice.
    setPaymentKey(newIdempotencyKey());
    setCustDetail(null);
    setSaleDetail(null);
    setSupDetail(null);
    setBillDetail(null);
    if (!session) return;
    if (kind === 'business') {
      void listUserBusinessesMobile(apiBaseUrl, session)
        .then((r) => setBizList(Array.isArray(r?.businesses) ? r.businesses : []))
        .catch((e) => setErr(messageOf(e)));
    } else if (kind === 'customer-detail' && selectedId) {
      setDetailTab('ledger');
      void getCustomerDetailMobile(apiBaseUrl, session, selectedId).then(setCustDetail).catch((e) => setErr(messageOf(e)));
    } else if (kind === 'sale-detail' && selectedId) {
      void getSaleDetailMobile(apiBaseUrl, session, selectedId).then(setSaleDetail).catch((e) => setErr(messageOf(e)));
    } else if (kind === 'supplier-detail' && selectedId) {
      void getSupplierDetailMobile(apiBaseUrl, session, selectedId).then(setSupDetail).catch((e) => setErr(messageOf(e)));
    } else if (kind === 'invoice') {
      if (selectedId) {
        void getSupplierBillDetailMobile(apiBaseUrl, session, selectedId).then(setBillDetail).catch((e) => setErr(messageOf(e)));
      } else {
        void listSupplierBillsMobile(apiBaseUrl, session)
          .then((r) => setBillsList(Array.isArray(r?.bills) ? r.bills : []))
          .catch((e) => setErr(messageOf(e)));
      }
    } else if (kind === 'accounting') {
      void listCoaAccountsMobile(apiBaseUrl, session)
        .then((r) => setCoaList(Array.isArray(r?.accounts) ? r.accounts : []))
        .catch((e) => setErr(messageOf(e)));
    } else if (kind === 'session') {
      void listAssistantThreadsMobile(apiBaseUrl, session)
        .then((r) => setThreads(Array.isArray(r?.threads) ? r.threads : []))
        .catch((e) => setErr(messageOf(e)));
    }
    // Not on every session change: a renewed sign-in must not clear what is being typed.
  }, [kind, selectedId, session?.email, session?.businessId, apiBaseUrl]);

  const titles: Record<Exclude<ModuleSheetKind, null>, string> = {
    auth: 'Account',
    business: 'Business Switcher',
    notifications: 'Notifications & Alerts',
    customers: 'Customers',
    'customer-detail': 'Customer Profile',
    payment: 'Record payment',
    suppliers: 'Suppliers',
    'supplier-detail': 'Supplier Profile',
    products: 'Products',
    purchase: 'Purchases',
    invoice: 'Supplier bills',
    sales: 'Sales & Invoices',
    'sale-detail': 'Sale Detail & Returns',
    accounting: 'Accounting',
    session: 'Assistant history',
    dashboard: 'Dashboard Arrangement',
    language: 'Voice Language',
    settings: 'Settings',
  };

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={kind !== null} transparent animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.handleWrap}>
            <View style={styles.handleBar} />
          </View>
          <View style={styles.header}>
            <Text style={styles.title}>{kind ? titles[kind] : ''}</Text>
            <Pressable style={styles.closeBtn} disabled={busy} onPress={onClose}>
              <Text style={styles.closeText}>Done</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {err && <Text style={styles.err}>{err}</Text>}

            {/* AUTH */}
            {kind === 'auth' && (
              <>
                <Text style={styles.muted}>Sign in with the account you use on the web.</Text>
                <TextInput style={styles.input} placeholder="Email or mobile number" placeholderTextColor={palette.faint} value={email} onChangeText={setEmail} autoCapitalize="none" />
                <TextInput style={styles.input} placeholder="Password" placeholderTextColor={palette.faint} value={password} onChangeText={setPassword} secureTextEntry />
                <TextInput style={styles.input} placeholder="Authenticator code (if enabled)" placeholderTextColor={palette.faint} value={totpCode} onChangeText={setTotpCode} keyboardType="number-pad" maxLength={6} />
                <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => void runAction(async () => { await onLogin(email, password, totpCode.trim() || undefined); setTotpCode(''); onClose(); })}>
                  <Text style={styles.primaryText}>{busy ? 'Signing in...' : 'Sign In'}</Text>
                </Pressable>
                {showDemo && (
                  <Pressable style={styles.secondaryBtn} disabled={busy} onPress={() => void runAction(async () => { await onQuickDemo(); onClose(); })}>
                    <Text style={styles.secondaryText}>Open demo store</Text>
                  </Pressable>
                )}
                {session && (
                  <Pressable style={styles.dangerBtn} onPress={() => { onSignOut(); onClose(); }}>
                    <Text style={styles.dangerText}>Sign Out ({session.email})</Text>
                  </Pressable>
                )}
              </>
            )}

            {/* BUSINESS SWITCHER */}
            {kind === 'business' && (
              <>
                {(bizList.length > 0 ? bizList : session ? [{ id: session.businessId, displayName: session.businessName, legalName: '' }] : []).map((b) => (
                  <Pressable key={b.id} style={[styles.row, session?.businessId === b.id && styles.rowActive]} onPress={() => void runAction(async () => { await onSwitchBusiness(b); onClose(); })}>
                    <View>
                      <Text style={styles.itemTitle}>{b.displayName}</Text>
                      <Text style={styles.muted}>India • INR</Text>
                    </View>
                    <Text style={styles.limeText}>{session?.businessId === b.id ? 'ACTIVE' : 'SWITCH'}</Text>
                  </Pressable>
                ))}
                {session && (
                  <View style={styles.card}>
                    <Text style={styles.itemTitle}>Create New Business</Text>
                    <TextInput style={styles.input} placeholder="e.g., Northstar Traders" placeholderTextColor={palette.faint} value={textA} onChangeText={setTextA} />
                    <Pressable style={styles.primaryBtn} disabled={busy || !textA.trim()} onPress={() => void runAction(async () => {
                      const created = await createNewBusinessMobile(apiBaseUrl, session, textA.trim());
                      await onSwitchBusiness(created.business);
                      setTextA('');
                      onToast(`Created ${created.business.displayName}`);
                      onClose();
                    })}>
                      <Text style={styles.primaryText}>Create & Switch</Text>
                    </Pressable>
                  </View>
                )}
              </>
            )}

            {/* NOTIFICATIONS */}
            {kind === 'notifications' && (
              <>
                <View style={styles.card}>
                  <Text style={styles.itemTitle}>Open Shortages: {snapshot?.kpis.openShortageCount ?? 0}</Text>
                  <Text style={styles.itemTitle}>Pending Stocktakes: {snapshot?.kpis.pendingStocktakeCount ?? 0}</Text>
                  <Text style={styles.itemTitle}>Customers owe: {formatInrFromPaise(snapshot?.kpis.receivablesPaise ?? 0)}</Text>
                </View>
                <Pressable style={styles.secondaryBtn} onPress={() => onNavigateSheet('invoice')}>
                  <Text style={styles.secondaryText}>Review Supplier Invoices</Text>
                </Pressable>
              </>
            )}

            {/* CUSTOMERS LIST */}
            {kind === 'customers' && (
              <>
                {(snapshot?.customers ?? []).map((c) => (
                  <Pressable key={c.id} style={styles.row} onPress={() => onNavigateSheet('customer-detail', c.id)}>
                    <View>
                      <Text style={styles.itemTitle}>{c.displayName}</Text>
                      <Text style={styles.muted}>{c.phone ?? 'No phone'} • Tap for ledger</Text>
                    </View>
                    <Text style={styles.muted}>{c.creditLimitPaise > 0 ? `Limit ${formatInrFromPaise(c.creditLimitPaise)}` : 'No limit'}</Text>
                  </Pressable>
                ))}
                <Pressable style={styles.primaryBtn} onPress={() => { onClose(); onOpenQuickAction('customer'); }}>
                  <Text style={styles.primaryText}>Add Customer</Text>
                </Pressable>
              </>
            )}

            {/* CUSTOMER DETAIL */}
            {kind === 'customer-detail' && custDetail && (
              <>
                <View style={styles.card}>
                  <Text style={styles.itemTitle}>{custDetail.customer.displayName}</Text>
                  <Text style={styles.muted}>{custDetail.customer.phone ?? '—'} • {custDetail.customer.creditLimitPaise > 0 ? `Limit ${formatInrFromPaise(custDetail.customer.creditLimitPaise)}` : 'No limit'}</Text>
                  <Text style={styles.limeText}>Owes: {formatInrFromPaise(custDetail.customer.outstandingPaise)}</Text>
                </View>
                <View style={styles.tabRow}>
                  {(['ledger', 'purchases', 'details'] as const).map((t) => (
                    <Pressable key={t} style={[styles.tabPill, detailTab === t && styles.tabPillActive]} onPress={() => setDetailTab(t)}>
                      <Text style={[styles.tabText, detailTab === t && styles.limeText]}>{t.toUpperCase()}</Text>
                    </Pressable>
                  ))}
                </View>
                {detailTab === 'ledger' && custDetail.ledger.map((d) => (
                  <View key={d.id} style={styles.row}>
                    <View><Text style={styles.itemTitle}>{d.docNumber}</Text><Text style={styles.muted}>{d.docDate} • {d.docType}</Text></View>
                    <Text style={styles.limeText}>{formatInrFromPaise(d.totalPaise)}</Text>
                  </View>
                ))}
                {detailTab === 'purchases' && custDetail.purchases.map((p) => (
                  <Pressable key={p.id} style={styles.row} onPress={() => onNavigateSheet('sale-detail', p.id)}>
                    <View><Text style={styles.itemTitle}>{p.invoiceNumber}</Text><Text style={styles.muted}>{p.saleDate} • {p.status}</Text></View>
                    <Text style={styles.greenText}>{formatInrFromPaise(p.totalPaise)}</Text>
                  </Pressable>
                ))}
                {detailTab === 'details' && (
                  <View style={styles.card}><Text style={styles.muted}>Email: {custDetail.customer.email ?? '—'}</Text><Text style={styles.muted}>ID: {custDetail.customer.id}</Text></View>
                )}
                <Pressable style={styles.primaryBtn} onPress={() => onNavigateSheet('payment', custDetail.customer.id)}>
                  <Text style={styles.primaryText}>Record payment</Text>
                </Pressable>
              </>
            )}

            {/* PAYMENT RECEIPT */}
            {kind === 'payment' && selectedId && session && (
              <View style={styles.card}>
                <Text style={styles.itemTitle}>Cash received</Text>
                <TextInput style={styles.input} value={numA} onChangeText={setNumA} keyboardType="numeric" placeholder="Amount in ₹" placeholderTextColor={palette.faint} />
                <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => void runAction(async () => {
                  const paise = parsePaise(numA);
                  if (!paise) throw new Error('Enter an amount in rupees, like 96.50.');
                  await recordQuickPayment(apiBaseUrl, session, selectedId, paise, paymentKey);
                  onToast(`Payment of ${formatInrFromPaise(paise)} saved`);
                  onClose();
                  await onRefresh();
                })}>
                  <Text style={styles.primaryText}>{busy ? 'Saving…' : 'Save payment'}</Text>
                </Pressable>
              </View>
            )}

            {/* SUPPLIERS LIST */}
            {kind === 'suppliers' && (
              <>
                {(snapshot?.suppliers ?? []).map((s) => (
                  <Pressable key={s.id} style={styles.row} onPress={() => onNavigateSheet('supplier-detail', s.id)}>
                    <View><Text style={styles.itemTitle}>{s.displayName}</Text><Text style={styles.muted}>{s.gstin ?? 'No GSTIN'} • Tap for profile</Text></View>
                    <Text style={styles.limeText}>VIEW</Text>
                  </Pressable>
                ))}
                <Pressable style={styles.primaryBtn} onPress={() => onNavigateSheet('purchase')}>
                  <Text style={styles.primaryText}>Create Purchase Order</Text>
                </Pressable>
              </>
            )}

            {/* SUPPLIER DETAIL */}
            {kind === 'supplier-detail' && supDetail && (
              <>
                <View style={styles.card}>
                  <Text style={styles.itemTitle}>{supDetail.supplier.displayName}</Text>
                  <Text style={styles.muted}>GSTIN: {supDetail.supplier.gstin ?? '—'} • Terms: {supDetail.supplier.creditTermsDays}d</Text>
                  <Text style={styles.limeText}>Total Billed: {formatInrFromPaise(supDetail.supplier.totalBilledPaise)}</Text>
                </View>
                {supDetail.bills.map((b) => (
                  <Pressable key={b.id} style={styles.row} onPress={() => onNavigateSheet('invoice', b.id)}>
                    <View><Text style={styles.itemTitle}>{b.supplierInvoiceNumber || b.billNumber}</Text><Text style={styles.muted}>{b.billDate} • {b.reviewStatus}</Text></View>
                    <Text style={styles.greenText}>{formatInrFromPaise(b.totalPaise)}</Text>
                  </Pressable>
                ))}
              </>
            )}

            {/* PRODUCTS / FIFO / STOCKTAKE */}
            {kind === 'products' && (
              <>
                {(snapshot?.products ?? []).map((p) => (
                  <View key={p.id} style={styles.row}>
                    <View><Text style={styles.itemTitle}>{p.name}</Text><Text style={styles.muted}>{p.variants?.length ?? 0} variant(s)</Text></View>
                    <Text style={styles.limeText}>{formatInrFromPaise(p.variants?.[0]?.sellingPricePaise ?? 0)}</Text>
                  </View>
                ))}
                <Pressable style={styles.primaryBtn} onPress={() => { onClose(); onOpenQuickAction('stock'); }}>
                  <Text style={styles.primaryText}>Receive Stock (GRN)</Text>
                </Pressable>
                {showDemo && session?.defaultVariantId && (
                  <Pressable style={styles.secondaryBtn} disabled={busy} onPress={() => void runAction(async () => {
                    const st = await createBlindStocktakeMobile(apiBaseUrl, session, session.defaultVariantId!);
                    await submitStocktakeCountMobile(apiBaseUrl, session, st.id, session.defaultVariantId!, '10.000000');
                    await onRefresh();
                    onToast(`Stocktake ${st.stocktakeNumber} queued for approval`);
                    onClose();
                  })}>
                    <Text style={styles.secondaryText}>Start Blind Stocktake (Count 10)</Text>
                  </Pressable>
                )}
              </>
            )}

            {/* PURCHASE ORDER */}
            {kind === 'purchase' && !showDemo && (
              <Text style={styles.muted}>Purchase orders are not ready on the phone yet. Use the web app.</Text>
            )}
            {kind === 'purchase' && showDemo && session && (
              <View style={styles.card}>
                <Text style={styles.itemTitle}>Quick Purchase Order</Text>
                <Text style={styles.muted}>Demo only: orders the first product from the first supplier.</Text>
                <TextInput style={styles.input} value={numA} onChangeText={setNumA} keyboardType="numeric" placeholder="Quantity (PCS)" placeholderTextColor={palette.faint} />
                <Pressable style={styles.primaryBtn} disabled={busy || !session.defaultSupplierId || !session.defaultVariantId} onPress={() => void runAction(async () => {
                  const qty = Math.max(1, Math.round(Number(numA) || 5));
                  const po = await createPurchaseOrderMobile(apiBaseUrl, session, session.defaultSupplierId!, session.defaultVariantId!, qty, 12000);
                  onToast(`PO created: ${po.poNumber}`);
                  onClose();
                })}>
                  <Text style={styles.primaryText}>{busy ? 'Creating...' : 'Create PO'}</Text>
                </Pressable>
                <Pressable style={styles.secondaryBtn} onPress={() => { onClose(); onOpenQuickAction('stock'); }}>
                  <Text style={styles.secondaryText}>Receive Goods (GRN)</Text>
                </Pressable>
              </View>
            )}

            {/* INVOICE REVIEW & RUSTFS S3 */}
            {kind === 'invoice' && (
              billDetail && session ? (
                <>
                  <View style={styles.card}>
                    <Text style={styles.itemTitle}>{billDetail.supplierInvoiceNumber || billDetail.billNumber}</Text>
                    <Text style={styles.muted}>Total: {formatInrFromPaise(billDetail.totalPaise)} • Status: {billDetail.reviewStatus}</Text>
                    <Text style={styles.muted}>Files: {billDetail.attachments.length}</Text>
                  </View>
                  <View style={styles.btnRow}>
                    <Pressable style={styles.primaryBtnFlex} disabled={busy} onPress={() => void runAction(async () => {
                      await updateBillReviewMobile(apiBaseUrl, session, billDetail.id, 'APPROVED');
                      const updated = await getSupplierBillDetailMobile(apiBaseUrl, session, billDetail.id);
                      setBillDetail(updated);
                      onToast('Invoice APPROVED');
                    })}><Text style={styles.primaryText}>Approve</Text></Pressable>
                    <Pressable style={styles.secondaryBtnFlex} disabled={busy} onPress={() => void runAction(async () => {
                      await updateBillReviewMobile(apiBaseUrl, session, billDetail.id, 'CORRECTION');
                      const updated = await getSupplierBillDetailMobile(apiBaseUrl, session, billDetail.id);
                      setBillDetail(updated);
                      onToast('Flagged for CORRECTION');
                    })}><Text style={styles.secondaryText}>Correction</Text></Pressable>
                  </View>
                  {showDemo && (
                    <Pressable style={styles.secondaryBtn} disabled={busy} onPress={() => void runAction(async () => {
                      const up = await uploadSampleBillAttachmentMobile(apiBaseUrl, session, 'SUPPLIER_BILL', billDetail.id, `receipt-${billDetail.billNumber.replace(/\//g, '-')}.txt`, `Vyavora Mobile Receipt ${billDetail.billNumber} INR ${billDetail.totalPaise}p`);
                      const updated = await getSupplierBillDetailMobile(apiBaseUrl, session, billDetail.id);
                      setBillDetail(updated);
                      onToast(`Uploaded: ${up.fileName}`);
                    })}>
                      <Text style={styles.secondaryText}>Upload sample file (demo)</Text>
                    </Pressable>
                  )}
                </>
              ) : (
                <>
                  {billsList.map((b) => (
                    <Pressable key={b.id} style={styles.row} onPress={() => onNavigateSheet('invoice', b.id)}>
                      <View><Text style={styles.itemTitle}>{b.supplierInvoiceNumber || b.billNumber}</Text><Text style={styles.muted}>{b.reviewStatus ?? 'REVIEW'}</Text></View>
                      <Text style={styles.greenText}>{formatInrFromPaise(b.totalPaise)}</Text>
                    </Pressable>
                  ))}
                  {billsList.length === 0 && <Text style={styles.muted}>No supplier bills yet.</Text>}
                </>
              )
            )}

            {/* SALES LIST */}
            {kind === 'sales' && (
              <>
                {(snapshot?.sales ?? []).map((s) => (
                  <Pressable key={s.id} style={styles.row} onPress={() => onNavigateSheet('sale-detail', s.id)}>
                    <View><Text style={styles.itemTitle}>{s.invoiceNumber}</Text><Text style={styles.muted}>{s.saleDate} • {s.status} • Tap for detail</Text></View>
                    <Text style={styles.greenText}>{formatInrFromPaise(s.totalPaise)}</Text>
                  </Pressable>
                ))}
                <Pressable style={styles.primaryBtn} onPress={() => { onClose(); onOpenQuickAction('sale'); }}>
                  <Text style={styles.primaryText}>New POS Sale</Text>
                </Pressable>
              </>
            )}

            {/* SALE DETAIL & RETURN */}
            {kind === 'sale-detail' && saleDetail && session && (
              <>
                <View style={styles.card}>
                  <Text style={styles.itemTitle}>{saleDetail.invoiceNumber}</Text>
                  <Text style={styles.muted}>{saleDetail.saleDate} • {saleDetail.status} • Paid {formatInrFromPaise(saleDetail.paidPaise)}</Text>
                  <Text style={styles.limeText}>Total: {formatInrFromPaise(saleDetail.totalPaise)}</Text>
                  <Text style={styles.muted}>Lines: {saleDetail.lines.length} • Returns: {saleDetail.returns.length} • Files: {saleDetail.attachments.length}</Text>
                </View>
                {showDemo && saleDetail.lines[0] && (
                  <Pressable style={styles.secondaryBtn} disabled={busy} onPress={() => void runAction(async () => {
                    const ret = await createSalesReturnMobile(apiBaseUrl, session, saleDetail.id, saleDetail.lines[0]!.id, '1.000000');
                    const refreshed = await getSaleDetailMobile(apiBaseUrl, session, saleDetail.id);
                    setSaleDetail(refreshed);
                    await onRefresh();
                    onToast(`Credit note ${ret.creditNoteNumber}`);
                  })}>
                    <Text style={styles.secondaryText}>Return 1 Unit (Credit Note)</Text>
                  </Pressable>
                )}
              </>
            )}

            {/* ACCOUNTING */}
            {kind === 'accounting' && (
              <>
                <View style={styles.card}>
                  <Text style={styles.itemTitle}>Trial Balance: {snapshot?.trialBalanceBalanced ? 'BALANCED' : '—'}</Text>
                  <Text style={styles.itemTitle}>Balance Sheet: {snapshot?.balanceSheetBalanced ? 'BALANCED' : '—'}</Text>
                  <Text style={styles.muted}>Total Debits: {formatInrFromPaise(snapshot?.totalDebitsPaise ?? 0)}</Text>
                </View>
                {coaList.slice(0, 12).map((a) => (
                  <View key={a.id} style={styles.row}>
                    <Text style={styles.itemTitle}>{a.code} • {a.name}</Text>
                    <Text style={styles.muted}>{a.accountType}</Text>
                  </View>
                ))}
              </>
            )}

            {/* VOICE SESSIONS */}
            {kind === 'session' && (
              <>
                {threads.map((t) => (
                  <View key={t.id} style={styles.row}>
                    <View><Text style={styles.itemTitle}>{t.title}</Text><Text style={styles.muted}>{t.channel}</Text></View>
                  </View>
                ))}
                {threads.length === 0 && <Text style={styles.muted}>No saved assistant threads yet. Use the microphone button to ask Vyavora.</Text>}
              </>
            )}

            {/* DASHBOARD MODE */}
            {kind === 'dashboard' && (
              <>
                {(['priority', 'performance', 'operations'] as const).map((m) => (
                  <Pressable key={m} style={[styles.row, dashboardMode === m && styles.rowActive]} onPress={() => { onSelectMode(m); onClose(); }}>
                    <Text style={styles.itemTitle}>{m.toUpperCase()} FIRST</Text>
                    <Text style={styles.limeText}>{dashboardMode === m ? 'ACTIVE' : ''}</Text>
                  </Pressable>
                ))}
              </>
            )}

            {/* LANGUAGE */}
            {kind === 'language' && (
              <>
                {['English (India)', 'Hinglish', 'Hindi'].map((lang) => (
                  <Pressable key={lang} style={[styles.row, voiceLanguage === lang && styles.rowActive]} onPress={() => { onSelectLanguage(lang); onClose(); }}>
                    <Text style={styles.itemTitle}>{lang}</Text>
                    <Text style={styles.limeText}>{voiceLanguage === lang ? 'ACTIVE' : ''}</Text>
                  </Pressable>
                ))}
              </>
            )}

            {/* SETTINGS */}
            {kind === 'settings' && (
              <View style={styles.card}>
                <Text style={styles.itemTitle}>Voice Language: {voiceLanguage}</Text>
                <Text style={styles.itemTitle}>Dashboard Mode: {dashboardMode}</Text>
                {session && (
                  <Pressable accessibilityLabel="btn-shop-details" style={styles.secondaryBtn} onPress={onOpenShopDetails}>
                    <Text style={styles.secondaryText}>Shop details</Text>
                  </Pressable>
                )}
                <Pressable style={styles.secondaryBtn} onPress={() => onNavigateSheet('language')}>
                  <Text style={styles.secondaryText}>Change Voice Language</Text>
                </Pressable>
                <Pressable style={styles.secondaryBtn} onPress={() => onNavigateSheet('dashboard')}>
                  <Text style={styles.secondaryText}>Dashboard Arrangement</Text>
                </Pressable>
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
    maxHeight: '88%',
    backgroundColor: palette.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: palette.line,
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 8,
  },
  handleWrap: { alignItems: 'center', paddingTop: 4, paddingBottom: 12 },
  handleBar: { width: 42, height: 5, borderRadius: 3, backgroundColor: palette.surface3 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { color: palette.text, fontSize: 17, fontWeight: '700' },
  closeBtn: { backgroundColor: palette.surface2, borderColor: palette.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  closeText: { color: palette.text, fontSize: 12, fontWeight: '600' },
  scroll: { maxHeight: 460 },
  body: { gap: 10, paddingBottom: 14 },
  card: { backgroundColor: palette.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: palette.lineSoft, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: palette.lineSoft },
  rowActive: { borderColor: palette.lime, backgroundColor: palette.limeSoft },
  tabRow: { flexDirection: 'row', gap: 6 },
  tabPill: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.lineSoft },
  tabPillActive: { borderColor: palette.lime, backgroundColor: palette.limeSoft },
  tabText: { color: palette.muted, fontSize: 10, fontWeight: '700' },
  btnRow: { flexDirection: 'row', gap: 8 },
  primaryBtnFlex: { flex: 1, backgroundColor: palette.lime, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  secondaryBtnFlex: { flex: 1, backgroundColor: palette.surface2, borderColor: palette.line, borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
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
  dangerBtn: { backgroundColor: palette.redSoft, borderColor: palette.red, borderWidth: 1, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  dangerText: { color: palette.red, fontSize: 12, fontWeight: '600' },
});
