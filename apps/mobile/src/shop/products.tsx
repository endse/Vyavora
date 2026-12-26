import {
  GST_RATES, STANDARD_UNITS, emptyProduct, isRunningLow, qtyText, readProduct, rupeesText, searchItems, shopItems, unitLabel,
  type ProductForm, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { Plus } from 'lucide-react-native';
import { useMemo, useState, type ReactElement } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Field, SubmitButton, SwitchRow } from '../components/form';
import { palette, themed } from '../theme';
import { Spot } from './spots';
import { Btn, Choices, Header, Loading, Nothing, Notice, Page, Row, SearchBox, money, styles as ui } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const FILTERS = {
  all: { label: 'All', keep: () => true },
  check: { label: 'To check', keep: (i: ShopItem) => Boolean(i.reviewNote) },
  price: { label: 'No price', keep: (i: ShopItem) => i.sellingPricePaise === 0 },
  stock: { label: 'No stock', keep: (i: ShopItem) => Number(i.onHandQty) <= 0 },
  low: { label: 'Running low', keep: isRunningLow },
};
type Filter = keyof typeof FILTERS;

/** The item list. Opened on the items running low, it has a way back. */
export function ProductsScreen({ low = false, onBack }: { low?: boolean; onBack?: () => void }): ReactElement {
  const { go } = useShop();
  const { data, error, reload } = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(low ? 'low' : 'all');
  const items = useMemo(() => shopItems(data?.products ?? []), [data]);
  const shown = useMemo(() => searchItems(items.filter(FILTERS[filter].keep), query, 1000), [items, filter, query]);
  return (
    <View style={ui.page}>
      <Header title="Products" {...(onBack ? { onBack } : {})}>
        <Btn label="Add" accessibilityLabel="Add item" icon={Plus} look="primary" style={styles.headBtn} onPress={() => go({ name: 'product', id: 'new' })} />
      </Header>
      <View style={[styles.top, onBack && styles.topBelowBar]}>
        <SearchBox label="Search items" value={query} onChange={setQuery} />
        <Choices
          label="Show"
          value={filter}
          options={(Object.keys(FILTERS) as Filter[]).map((key) => ({ value: key, label: `${FILTERS[key].label}${data ? ` ${items.filter(FILTERS[key].keep).length}` : ''}` }))}
          onChange={setFilter}
        />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(i) => i.variantId}
        renderItem={({ item }) => (
          <Row
            title={item.name}
            sub={`GST ${qtyText(item.taxRatePercent)}%${item.hsnSac ? ` · HSN ${item.hsnSac}` : ''}`}
            warn={item.reviewNote ? `To check: ${item.reviewNote}` : undefined}
            right={item.sellingPricePaise > 0 ? money(item.sellingPricePaise) : 'No price yet'}
            rightSub={`${qtyText(item.onHandQty)} ${unitLabel(item.unitCode)}`}
            rightWarn={Number(item.onHandQty) <= 0 || isRunningLow(item)}
            onPress={() => go({ name: 'product', id: item.productId })}
          />
        )}
        ItemSeparatorComponent={() => <View style={ui.line} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
        refreshing={false}
        onRefresh={reload}
        ListEmptyComponent={
          data ? <Nothing art={items.length === 0 ? 'shelf' : 'search'}>{items.length === 0 ? 'No items yet. Add one here, or load your Excel list on the web.' : 'Nothing matches.'}</Nothing> : <Loading error={error} onRetry={reload} />
        }
      />
    </View>
  );
}

export function ProductScreen({ id }: { id: string }): ReactElement {
  const { back, toast, changed } = useShop();
  const isNew = id === 'new';
  const { data, error, reload } = useLoad<{ products: ShopProduct[] }>(isNew ? null : '/commerce/products');
  const product = data?.products.find((p) => p.id === id);
  return (
    <Page title={isNew ? 'Add item' : 'Item details'} onBack={back}>
      {!isNew && !product ? (
        data ? <Nothing>This item is no longer in the list.</Nothing> : <Loading error={error} onRetry={reload} />
      ) : (
        <ProductEditor
          key={id}
          {...(product ? { product } : {})}
          onSaved={(name) => {
            toast(isNew ? `${name} added` : `${name} saved`);
            changed();
            back();
          }}
        />
      )}
    </Page>
  );
}

/** Adds an item, or changes one. */
export function ProductEditor({ product, startName = '', onSaved }: { product?: ShopProduct; startName?: string; onSaved: (name: string, created?: ShopProduct) => void }): ReactElement {
  const { api } = useShop();
  const only = product?.variants.length === 1 ? product.variants[0] : undefined;
  const [form, setForm] = useState<ProductForm>(() =>
    product
      ? {
          name: product.name,
          hsnSac: product.hsnSac ?? '',
          taxRate: qtyText(product.taxRatePercent),
          unitCode: product.unitCode ?? 'PCS',
          sellingPrice: only?.sellingPricePaise ? rupeesText(only.sellingPricePaise) : '',
          lowStock: only?.lowStockQty ? qtyText(only.lowStockQty) : '',
        }
      : { ...emptyProduct, name: startName },
  );
  const [checked, setChecked] = useState(false);
  const [wrong, setWrong] = useState<{ field?: keyof ProductForm; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const put = (field: keyof ProductForm) => (text: string) => {
    setForm((f) => ({ ...f, [field]: text }));
    setWrong(null);
  };
  const box = (field: keyof ProductForm) => ({ value: form[field], error: wrong?.field === field && wrong.text, onChangeText: put(field) });
  const rates: string[] = GST_RATES.includes(form.taxRate as never) ? [...GST_RATES] : [...GST_RATES, form.taxRate];
  const units: Array<{ code: string; name: string }> = STANDARD_UNITS.some((u) => u.code === form.unitCode)
    ? [...STANDARD_UNITS]
    : [{ code: form.unitCode, name: form.unitCode }, ...STANDARD_UNITS];

  const save = async () => {
    const read = readProduct(form);
    if (!read.ok) return setWrong(read);
    const { name, hsnSac, taxRatePercent, unitCode, sellingPricePaise, lowStockQty } = read;
    setSaving(true);
    try {
      if (product) {
        await api(`/commerce/products/${product.id}`, {
          method: 'PATCH',
          body: {
            name,
            hsnSac,
            ...(Number(taxRatePercent) !== Number(product.taxRatePercent) ? { taxRatePercent } : {}),
            ...(unitCode !== product.unitCode ? { unitCode } : {}),
            ...(only && sellingPricePaise !== only.sellingPricePaise ? { sellingPricePaise } : {}),
            ...(only && qtyText(lowStockQty ?? '') !== qtyText(only.lowStockQty ?? '') ? { lowStockQty } : {}),
            ...(checked ? { reviewNote: null } : {}),
          },
        });
        onSaved(name);
      } else {
        const created = await api<ShopProduct>('/commerce/products', {
          method: 'POST',
          body: {
            name,
            ...(hsnSac ? { hsnSac } : {}),
            taxRatePercent,
            unitCode,
            variants: [{ name: 'Standard', sellingPricePaise, priceIncludesTax: true, ...(lowStockQty ? { lowStockQty } : {}) }],
          },
        });
        onSaved(name, created);
      }
    } catch (e) {
      setWrong({ text: `Not saved. ${errorText(e)}` });
      setSaving(false);
    }
  };

  return (
    <View style={styles.form}>
      {product?.reviewNote && (
        <Notice look="careful">
          <Text style={styles.note}>To check: {product.reviewNote}</Text>
          <SwitchRow label="I have checked this" value={checked} onChange={setChecked} />
        </Notice>
      )}
      <Spot name="item-name"><Field label="Item name" maxLength={160} autoFocus={!product && !startName} {...box('name')} /></Spot>
      {(!product || only) && (
        <Spot name="item-price"><Field
          label={only && !only.priceIncludesTax ? 'Selling price before GST (₹)' : 'Selling price with GST (₹)'}
          keyboardType="decimal-pad"
          hint="You can leave it empty and type it on the first bill."
          {...box('sellingPrice')}
        /></Spot>
      )}
      <Spot name="item-unit" style={styles.form}>
      <View style={styles.group}>
        <Text style={styles.label}>Unit</Text>
        <Choices label="Unit" value={form.unitCode} options={units.map((u) => ({ value: u.code, label: u.name }))} onChange={put('unitCode')} />
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>GST rate</Text>
        <Choices label="GST rate" value={form.taxRate} options={rates.map((r) => ({ value: r, label: `${r}%` }))} onChange={put('taxRate')} />
      </View>
      </Spot>
      <Field label="HSN code" keyboardType="number-pad" maxLength={8} {...box('hsnSac')} />
      {(!product || only) && (
        <Field
          label={`Tell me when stock falls to (${unitLabel(form.unitCode)})`}
          keyboardType="decimal-pad"
          hint="Leave it empty if you do not want to be told."
          {...box('lowStock')}
        />
      )}
      {product && only && (
        <Text style={ui.muted}>
          In stock: {qtyText(only.onHandQty)} {unitLabel(product.unitCode)}
          {only.purchasePricePaise > 0 && `\nLast cost before GST: ${money(only.purchasePricePaise)}`}
        </Text>
      )}
      {wrong && !wrong.field && <Notice look="problem">{wrong.text}</Notice>}
      <Spot name="save"><SubmitButton label={product ? 'Save changes' : 'Add item'} busy={saving} onPress={() => void save()} /></Spot>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    headBtn: { marginRight: 10 },
    top: { paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
    topBelowBar: { paddingTop: 12 },
    list: { paddingHorizontal: 16, paddingBottom: 24 },
    form: { gap: 18 },
    group: { gap: 8 },
    label: { color: palette.text, fontSize: 15, fontWeight: '500' },
    note: { color: palette.amber, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  }),
);
