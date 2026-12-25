import { FileSpreadsheet } from 'lucide-react';
import { GST_RATES, qtyText, unitLabel } from '@vyavora/contracts';
import { useMemo, useState } from 'react';
import { newIdempotencyKey } from '@/lib/api-client';
import { todayIst } from '@/lib/dates';
import { COLUMNS, findHeader, guessColumns, planImport, readList, type Cell, type Mapping } from '@/lib/product-list';
import { Btn, Card, Choice, Field, LinkBtn, Notice, Page, money } from './ui';
import { errorText, useShop } from './use-shop';

const back = { href: '/products', label: 'Products' };

export function ImportProductsPage() {
  const { api } = useShop();
  const [sheet, setSheet] = useState<{ name: string; rows: Cell[][]; headerAt: number } | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [gst, setGst] = useState('18');
  const [costIncludesTax, setCostIncludesTax] = useState(true);
  const [asOfDate, setAsOfDate] = useState(todayIst);
  const [skipExisting, setSkipExisting] = useState(false);
  const [onlyNotes, setOnlyNotes] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(newIdempotencyKey);
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);

  const plan = useMemo(() => (sheet && mapping && mapping.name >= 0 ? planImport(sheet.rows, sheet.headerAt, mapping, { gst }) : null), [sheet, mapping, gst]);
  const noted = plan?.rows.filter((r) => r.notes.length > 0) ?? [];
  const stockPaise = plan?.rows.reduce((sum, { row }) => sum + Math.round(Number(row.openingQty) * (row.costPaise ?? 0)), 0) ?? 0;

  const open = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setKey(newIdempotencyKey());
    try {
      const rows = await readList(file);
      const headerAt = findHeader(rows);
      if (rows.length < 2) throw new Error('This file has no rows to load.');
      setSheet({ name: file.name, rows, headerAt });
      setMapping(guessColumns(rows[headerAt] ?? []));
    } catch (e) {
      setSheet(null);
      setError(e instanceof Error && /file/.test(e.message) ? e.message : 'This file could not be read. Check that it opens in Excel.');
    }
  };

  const save = async () => {
    if (!plan) return;
    setSaving(true);
    setError('');
    try {
      setResult(
        await api('/commerce/products/import', {
          method: 'POST',
          idempotencyKey: key,
          body: { asOfDate, costIncludesTax, skipExisting, rows: plan.rows.map((r) => r.row) },
        }),
      );
    } catch (e) {
      setError(`Nothing was loaded. ${errorText(e)}`);
      // Another try with different choices is a new request.
      setKey(newIdempotencyKey());
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <Page title="Import products" back={back}>
        <Notice look="good" className="mb-4 text-[17px]">
          <b>{result.created} items loaded.</b> {result.skipped > 0 && `${result.skipped} were already in the shop and were left as they are.`}
        </Notice>
        {noted.length > 0 && <p className="text-[16px]">{noted.length} items have something to check. They are marked in Products under “To check”.</p>}
        <LinkBtn href="/products" look="primary" big>Open Products</LinkBtn>
      </Page>
    );
  }

  return (
    <Page title="Import products" back={back}>
      <div className="grid gap-4">
        <Card>
          <label className="focus-within:border-lime flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-5 py-9 text-center hover:bg-surface2">
            <FileSpreadsheet size={32} className="text-lime" />
            <span className="text-[17px] font-semibold">{sheet ? sheet.name : 'Choose an Excel or CSV file'}</span>
            <span className="text-[15px] text-muted">{sheet ? 'Click to choose another file' : 'Nothing is loaded until you have seen it and pressed Load.'}</span>
            <input type="file" aria-label="Product list file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => void open(e.target.files?.[0])} />
          </label>
        </Card>
        {error && <Notice look="problem">{error}</Notice>}
        {sheet && mapping && (
          <Card title="Which column is which?">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {COLUMNS.map(({ key: column, label }) => (
                <Choice key={column} label={label} value={mapping[column]} onChange={(e) => setMapping({ ...mapping, [column]: Number(e.target.value) })}>
                  <option value={-1}>Not in the file</option>
                  {(sheet.rows[sheet.headerAt] ?? []).map((cell, i) => (
                    <option key={i} value={i}>{String(cell ?? '').trim() || `Column ${i + 1}`}</option>
                  ))}
                </Choice>
              ))}
            </div>
            <div className="mt-5 grid gap-4 border-t border-linesoft pt-5 sm:grid-cols-3">
              <Choice label="The cost price" value={String(costIncludesTax)} onChange={(e) => setCostIncludesTax(e.target.value === 'true')}>
                <option value="true">includes GST</option>
                <option value="false">is before GST</option>
              </Choice>
              <Choice label="GST rate where the file has none" value={gst} onChange={(e) => setGst(e.target.value)}>
                {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
              </Choice>
              <Field label="Stock counted on" type="date" max={todayIst()} value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />
            </div>
          </Card>
        )}
        {sheet && !plan && <Notice look="careful">Choose the column that has the item names.</Notice>}
        {plan && (
          <Card title={`${plan.rows.length} items to load`}>
            <p className="m-0 mb-4 text-[15px] text-muted">
              Stock worth {money(stockPaise)} at the cost in the file. {noted.length > 0 && `${noted.length} items have something to check; they are loaded with a note.`}
            </p>
            {plan.problems.length > 0 && (
              <Notice look="careful" className="mb-4">
                Left out: {plan.problems.map((p) => `row ${p.rowNo} (${p.text.toLowerCase()})`).join(', ')}
              </Notice>
            )}
            <label className="mb-3 flex items-center gap-2.5 text-[15px]">
              <input type="checkbox" checked={onlyNotes} onChange={(e) => setOnlyNotes(e.target.checked)} className="h-5 w-5 accent-lime" />
              Show only the items to check
            </label>
            <div className="max-h-[460px] overflow-auto rounded-xl border border-linesoft">
              <table className="w-full border-collapse text-left text-[14px]">
                <thead className="sticky top-0 bg-surface2">
                  <tr>{['Row', 'Item', 'HSN', 'GST', 'Unit', 'Cost', 'Price', 'Stock'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {(onlyNotes ? noted : plan.rows).map(({ rowNo, row, notes }) => (
                    <tr key={rowNo} className="border-t border-linesoft align-top">
                      <td className="px-3 py-2 text-muted">{rowNo}</td>
                      <td className="px-3 py-2">
                        {row.name}
                        {notes.length > 0 && <span className="block text-warning">{notes.join('. ')}</span>}
                      </td>
                      <td className="px-3 py-2">{row.hsnSac ?? '—'}</td>
                      <td className="px-3 py-2">{row.taxRatePercent}%</td>
                      <td className="px-3 py-2">{unitLabel(row.unitCode)}</td>
                      <td className="px-3 py-2 text-right">{row.costPaise ? money(row.costPaise) : '—'}</td>
                      <td className="px-3 py-2 text-right">{row.sellingPricePaise ? money(row.sellingPricePaise) : '—'}</td>
                      <td className="px-3 py-2 text-right">{qtyText(row.openingQty ?? '0')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="mt-4 flex items-center gap-2.5 text-[15px]">
              <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} className="h-5 w-5 accent-lime" />
              Leave out items that are already in Products
            </label>
            <Btn look="primary" big className="mt-4" disabled={saving || plan.rows.length === 0 || !asOfDate} onClick={() => void save()}>
              {saving ? 'Loading…' : `Load ${plan.rows.length} items`}
            </Btn>
          </Card>
        )}
      </div>
    </Page>
  );
}
