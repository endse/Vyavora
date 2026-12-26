import { FileSpreadsheet, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  GST_RATES, STANDARD_UNITS, emptyProduct, isRunningLow, qtyText, readProduct, rupeesText, searchItems, shopItems, unitLabel,
  type ProductForm, type ShopItem, type ShopProduct,
} from '@vyavora/contracts';
import { useMemo, useState } from 'react';
import { Modal } from '@/components/ui';
import { cn } from '@/lib/utils';
import { Btn, Card, Choice, Field, LinkBtn, Loading, Nothing, Notice, Page, SearchBox, money, spot } from './ui';
import { errorText, useLoad, useShop } from './use-shop';

const FILTERS = {
  all: { label: 'All', keep: () => true },
  check: { label: 'To check', keep: (i: ShopItem) => Boolean(i.reviewNote) },
  price: { label: 'No price yet', keep: (i: ShopItem) => i.sellingPricePaise === 0 },
  stock: { label: 'No stock', keep: (i: ShopItem) => Number(i.onHandQty) <= 0 },
  low: { label: 'Running low', keep: isRunningLow },
};

/** The item list, opened on the items running low or with one item open when its address says so. */
export function ProductsPage({ low = false, openId }: { low?: boolean; openId?: string }) {
  const { pushToast } = useShop();
  const router = useRouter();
  const { data, error, reload } = useLoad<{ products: ShopProduct[] }>('/commerce/products');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<keyof typeof FILTERS>(low ? 'low' : 'all');
  const [editing, setEditing] = useState(openId ?? null);
  const close = () => (openId ? router.replace('/products') : setEditing(null));
  const items = useMemo(() => shopItems(data?.products ?? []), [data]);
  const shown = searchItems(items.filter(FILTERS[filter].keep), query, 1000);
  const product = data?.products.find((p) => p.id === editing);

  return (
    <Page
      title="Products"
      actions={
        <>
          <LinkBtn href="/products/import"><FileSpreadsheet size={19} /> Import from Excel</LinkBtn>
          <LinkBtn href="/products/new" look="primary"><Plus size={19} /> Add item</LinkBtn>
        </>
      }
    >
      <SearchBox label="Search items" value={query} onChange={(e) => setQuery(e.target.value)} className="mb-3" />
      <div role="group" aria-label="Show" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(FILTERS) as Array<keyof typeof FILTERS>).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn('focus-ring h-10 rounded-full border px-4 text-[15px] font-medium', filter === key ? 'border-lime bg-lime/12 text-lime' : 'border-line text-muted hover:text-ink')}
          >
            {FILTERS[key].label}{data && ` (${items.filter(FILTERS[key].keep).length})`}
          </button>
        ))}
      </div>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : shown.length === 0 ? (
        <Nothing art={items.length === 0 ? 'shelf' : 'search'}>{items.length === 0 ? 'No items yet. Import your list from Excel or add one.' : 'Nothing matches.'}</Nothing>
      ) : (
        <ul className="m-0 list-none divide-y divide-linesoft overflow-hidden rounded-2xl border border-linesoft bg-surface p-0">
          {shown.map((item) => (
            <li key={item.variantId}>
              <button type="button" onClick={() => setEditing(item.productId)} className="focus-ring flex w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-surface2">
                <span className="min-w-0">
                  <span className="block truncate text-[16px] font-semibold">{item.name}</span>
                  <span className="block text-[14px] text-muted">
                    GST {qtyText(item.taxRatePercent)}% · {item.hsnSac ? `HSN ${item.hsnSac}` : 'No HSN'}
                  </span>
                  {item.reviewNote && <span className="block text-[14px] text-warning">To check: {item.reviewNote}</span>}
                </span>
                <span className="shrink-0 text-right">
                  <span className={cn('block text-[16px] font-semibold', item.sellingPricePaise === 0 && 'font-normal text-muted')}>
                    {item.sellingPricePaise > 0 ? money(item.sellingPricePaise) : 'No price yet'}
                  </span>
                  <span className={cn('text-[14px]', isRunningLow(item) ? 'text-warning' : 'text-muted')}>{qtyText(item.onHandQty)} {unitLabel(item.unitCode)} in stock</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={Boolean(product)} onClose={close} title="Item details">
        {product && (
          <div className="p-5">
            <ProductEditor
              key={product.id}
              product={product}
              onCancel={close}
              onSaved={(name) => {
                pushToast('Item saved', name, 'success');
                close();
                reload();
              }}
            />
          </div>
        )}
      </Modal>
    </Page>
  );
}

export function NewProductPage() {
  const { pushToast } = useShop();
  const router = useRouter();
  return (
    <Page title="Add item" back={{ href: '/products', label: 'Products' }}>
      <Card>
        <ProductEditor
          onSaved={(name) => {
            pushToast(`${name} added`, undefined, 'success');
            router.push('/products');
          }}
        />
      </Card>
    </Page>
  );
}

/** Adds an item, or changes one. */
export function ProductEditor({
  product,
  startName = '',
  onSaved,
  onCancel,
}: {
  product?: ShopProduct;
  startName?: string;
  onSaved: (name: string, created?: ShopProduct) => void;
  onCancel?: () => void;
}) {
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
  const put = (field: keyof ProductForm) => (e: { target: { value: string } }) => {
    setForm({ ...form, [field]: e.target.value });
    if (wrong) setWrong(null);
  };
  const errorAt = (field: keyof ProductForm) => wrong?.field === field && wrong.text;
  const rates = GST_RATES.includes(form.taxRate as never) ? GST_RATES : [...GST_RATES, form.taxRate];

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
    <form
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void save();
      }}
    >
      {product?.reviewNote && (
        <Notice look="careful" className="sm:col-span-2">
          <span className="block">To check: {product.reviewNote}</span>
          <label className="mt-2 flex items-center gap-2.5 text-ink">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="h-5 w-5 accent-lime" />
            I have checked this
          </label>
        </Notice>
      )}
      <Field mark={spot('item-name')} label="Item name" value={form.name} onChange={put('name')} error={errorAt('name')} maxLength={160} autoFocus={!product} className="sm:col-span-2" />
      {(!product || only) && (
        <Field
          mark={spot('item-price')}
          label={only && !only.priceIncludesTax ? 'Selling price before GST (₹)' : 'Selling price with GST (₹)'}
          inputMode="decimal"
          value={form.sellingPrice}
          onChange={put('sellingPrice')}
          error={errorAt('sellingPrice')}
          hint="You can leave it empty and type it on the first bill."
        />
      )}
      <Choice mark={spot('item-unit')} label="Unit" value={form.unitCode} onChange={put('unitCode')}>
        {!STANDARD_UNITS.some((u) => u.code === form.unitCode) && <option value={form.unitCode}>{form.unitCode}</option>}
        {STANDARD_UNITS.map((u) => (
          <option key={u.code} value={u.code}>{u.name}</option>
        ))}
      </Choice>
      <Choice mark={spot('item-unit')} label="GST rate" value={form.taxRate} onChange={put('taxRate')}>
        {rates.map((r) => (
          <option key={r} value={r}>{r}%</option>
        ))}
      </Choice>
      <Field label="HSN code" inputMode="numeric" value={form.hsnSac} onChange={put('hsnSac')} error={errorAt('hsnSac')} maxLength={8} />
      {(!product || only) && (
        <Field
          label={`Tell me when stock falls to (${unitLabel(form.unitCode)})`}
          inputMode="decimal"
          value={form.lowStock}
          onChange={put('lowStock')}
          error={errorAt('lowStock')}
          hint="Leave it empty if you do not want to be told."
          className="sm:col-span-2"
        />
      )}
      {product && only && (
        <p className="m-0 text-[14px] text-muted sm:col-span-2">
          In stock: {qtyText(only.onHandQty)} {unitLabel(product.unitCode)}
          {only.purchasePricePaise > 0 && ` · Last cost before GST: ${money(only.purchasePricePaise)}`}
        </p>
      )}
      {wrong && !wrong.field && <Notice look="problem" className="sm:col-span-2">{wrong.text}</Notice>}
      <div className="flex gap-2.5 sm:col-span-2">
        <Btn type="submit" {...spot('save')} look="primary" disabled={saving}>{saving ? 'Saving…' : product ? 'Save changes' : 'Add item'}</Btn>
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </div>
    </form>
  );
}
