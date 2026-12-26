import { quickSearch, shopItems, type QuickFound, type QuickPage, type ShopProduct } from '@vyavora/contracts';
import { ChevronRight, ClipboardList, Package, ReceiptText, Truck, UserRound, type LucideIcon } from 'lucide-react-native';
import { useMemo, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { palette, themed } from '../theme';
import type { BillSummary } from './bills';
import type { List } from './navigation';
import type { Party } from './parties';
import { Btn, Header, Loading, Nothing, Notice, SearchBox, styles as ui } from './ui';
import { useLoad, useShop, type Route } from './use-shop';

/** A section's own list opens in its section; everything else opens over this screen. */
const PAGES: Record<QuickPage, Route | List> = {
  'new-bill': { name: 'new-bill' },
  receive: { name: 'payment', kind: 'customer' },
  collect: 'collect',
  'qr-payments': { name: 'qr-payments' },
  answers: { name: 'answers' },
  'new-purchase': { name: 'new-purchase', kind: 'BILL' },
  'new-expense': { name: 'new-expense' },
  'day-end': { name: 'day-end' },
  pay: { name: 'payment', kind: 'supplier' },
  'new-customer': { name: 'party', kind: 'customer', id: 'new' },
  'new-supplier': { name: 'party', kind: 'supplier', id: 'new' },
  'new-item': { name: 'product', id: 'new' },
  bills: 'bills',
  'paper-bills': 'paper-bills',
  customers: 'customers',
  products: 'products',
  'running-low': { name: 'running-low' },
  stock: 'stock-now',
  count: { name: 'counts' },
  purchases: 'purchases',
  suppliers: 'suppliers',
  expenses: { name: 'expenses' },
  money: { name: 'money' },
  reports: { name: 'reports' },
  opening: { name: 'opening' },
  accounts: { name: 'earlier', show: 'accounting' },
  'business-card': { name: 'business-card' },
  settings: { name: 'settings' },
};
const ICONS: Record<QuickFound['kind'], LucideIcon> = { customer: UserRound, supplier: Truck, item: Package, bill: ReceiptText, page: ClipboardList };

/** Finds a customer, supplier, item, bill or page. */
export function SearchScreen(): ReactElement {
  const { back, go, goList } = useShop();
  const [query, setQuery] = useState('');
  const customers = useLoad<{ customers: Party[] }>('/commerce/customers');
  const suppliers = useLoad<{ suppliers: Party[] }>('/commerce/suppliers');
  const products = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const bills = useLoad<{ sales: BillSummary[] }>('/commerce/sales');
  const loads = [customers, suppliers, products, bills];
  const items = useMemo(() => shopItems(products.data?.products ?? []), [products.data]);
  const groups = useMemo(
    () => quickSearch({ customers: customers.data?.customers ?? [], suppliers: suppliers.data?.suppliers ?? [], items, bills: bills.data?.sales ?? [] }, query),
    [customers.data, suppliers.data, items, bills.data, query],
  );
  const failed = loads.filter((l) => l.error);
  const loading = loads.some((l) => !l.data && !l.error);

  const open = (found: QuickFound) => {
    if (found.kind === 'page') {
      const page = PAGES[found.id];
      return typeof page === 'string' ? goList(page) : go(page);
    }
    if (found.kind === 'item') return go({ name: 'product', id: found.id });
    if (found.kind === 'bill') return go({ name: 'bill', id: found.id });
    return go({ name: 'party', kind: found.kind, id: found.id });
  };
  return (
    <View style={ui.page}>
      <Header title="Search" onBack={back} />
      <View style={styles.top}>
        <SearchBox label="Customer, item, bill or page" value={query} onChange={setQuery} autoFocus />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {failed.length > 0 && (
          <Notice look="problem">
            <Text style={ui.muted}>Some of the shop could not be loaded, so something may be missing here.</Text>
            <Btn label="Try again" onPress={() => failed.forEach((l) => l.reload())} />
          </Notice>
        )}
        {groups.map((group) => (
          <View key={group.label} style={styles.group}>
            <Text accessibilityRole="header" style={styles.label}>{group.label}</Text>
            <View style={ui.list}>
              {group.found.map((found, i) => {
                const Icon = ICONS[found.kind];
                return (
                  <Pressable
                    key={`${found.kind}${found.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={found.sub ? `${found.title}, ${found.sub}` : found.title}
                    android_ripple={{ color: palette.surface2 }}
                    style={[styles.found, i > 0 && styles.divided]}
                    onPress={() => open(found)}
                  >
                    <Icon size={21} color={palette.lime} />
                    <View style={ui.fill}>
                      <Text style={ui.rowTitle} numberOfLines={1}>{found.title}</Text>
                      {found.sub !== '' && <Text style={ui.rowSub} numberOfLines={1}>{found.sub}</Text>}
                    </View>
                    <ChevronRight size={20} color={palette.faint} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
        {groups.length === 0 && (loading ? <Loading error="" onRetry={() => {}} /> : <Nothing art="search">Nothing matches. Try part of a name, a phone number, a customer number or a bill number.</Nothing>)}
      </ScrollView>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    top: { padding: 16, paddingBottom: 10 },
    body: { paddingHorizontal: 16, paddingBottom: 28, gap: 16 },
    group: { gap: 8 },
    label: { color: palette.muted, fontSize: 15, fontWeight: '600' },
    found: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 9 },
    divided: { borderTopWidth: 1, borderColor: palette.lineSoft },
  }),
);
