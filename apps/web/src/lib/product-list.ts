import { STANDARD_UNITS, type ImportProductRow, type StandardUnitCode } from '@vyavora/contracts';

/** Reading a shop's own product list, whatever its columns are called. */

export type Cell = string | number | boolean | Date | null | undefined;

export const COLUMNS = [
  { key: 'name', label: 'Item name', guess: /^(item|product|particulars|description|goods)?\s*(name)?$|item name|product name/i },
  { key: 'hsn', label: 'HSN code', guess: /hsn|sac/i },
  { key: 'gst', label: 'GST rate (%)', guess: /gst.*(%|rate)|^gst$|tax.*(%|rate)|^tax$/i },
  { key: 'unit', label: 'Unit', guess: /^unit$|^uom$|^units?\b/i },
  { key: 'cost', label: 'Cost price', guess: /cost|purchase (price|rate)|^rate$/i },
  { key: 'price', label: 'Selling price', guess: /sell|sale (price|rate)|mrp/i },
  { key: 'stock', label: 'Stock now', guess: /opening stock|balance stock|closing|stock|^qty|quantity/i },
  { key: 'note', label: 'Things to check', guess: /check|note|remark/i },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]['key'];
export type Mapping = Record<ColumnKey, number>;

/** Splits CSV text into rows, following quotes and both kinds of line end. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length > 0) rows.push([...row, cell]);
  return rows;
}

export async function readList(file: File): Promise<Cell[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    return (await readSheet(file)) as Cell[][];
  }
  if (!/\.(csv|txt)$/i.test(file.name)) {
    throw new Error('Choose an Excel (.xlsx) or CSV file. An older .xls file can be saved as .xlsx in Excel first.');
  }
  const bytes = await file.arrayBuffer();
  try {
    return parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    // Excel on Windows often saves CSV in its own older encoding.
    return parseCsv(new TextDecoder('windows-1252').decode(bytes));
  }
}

const words = (cell: Cell) => (cell === null || cell === undefined ? '' : String(cell).replace(/\s+/g, ' ').trim());

/** The first row that looks like column names. */
export function findHeader(rows: Cell[][]): number {
  const at = rows.slice(0, 20).findIndex((row) => row.some((c) => /name|item|product|particular/i.test(words(c))) && row.filter((c) => words(c)).length > 1);
  return Math.max(at, 0);
}

export function guessColumns(header: Cell[]): Mapping {
  const names = header.map(words);
  const used = new Set<number>();
  const mapping = {} as Mapping;
  for (const { key, guess } of COLUMNS) {
    const at = names.findIndex((name, i) => name !== '' && !used.has(i) && guess.test(name));
    mapping[key] = at;
    if (at >= 0) used.add(at);
  }
  return mapping;
}

const UNIT_WORDS: Record<string, StandardUnitCode> = {
  PC: 'PCS', PIECE: 'PCS', PIECES: 'PCS', NOS: 'PCS', NO: 'PCS', EACH: 'PCS', M: 'MTR', METER: 'MTR', METRE: 'MTR', METERS: 'MTR', METRES: 'MTR',
  KG: 'KGS', KILO: 'KGS', KILOGRAM: 'KGS', L: 'LTR', LITRE: 'LTR', LITER: 'LTR', BUNDLE: 'BDL', BOXES: 'BOX', PACKET: 'PAC', PACK: 'PAC', PKT: 'PAC',
  ROLL: 'ROL', ROLLS: 'ROL', SETS: 'SET', BAGS: 'BAG',
};

function readUnit(cell: Cell): StandardUnitCode | null {
  const text = words(cell).toUpperCase().replace(/\.$/, '');
  return STANDARD_UNITS.find((u) => u.code === text)?.code ?? UNIT_WORDS[text] ?? null;
}

/** A number in a cell, or null when there is something there that is not one. An empty cell is undefined. */
function readNumber(cell: Cell): number | null | undefined {
  if (typeof cell === 'number') return cell;
  const text = words(cell).replace(/[₹,\s]|rs\.?/gi, '');
  if (text === '' || text === '-') return undefined;
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

export interface PlannedRow {
  /** Row number as Excel shows it. */
  rowNo: number;
  row: ImportProductRow;
  /** What was changed or is doubtful, in plain words. Saved with the item. */
  notes: string[];
}
export interface Plan {
  rows: PlannedRow[];
  problems: Array<{ rowNo: number; text: string }>;
}

/**
 * Turns the sheet into items to load. Doubtful details are loaded safely with a note, so one
 * odd row never stops the list and never puts wrong stock or cost in the books.
 */
export function planImport(rows: Cell[][], headerAt: number, mapping: Mapping, defaults: { gst: string }): Plan {
  const plan: Plan = { rows: [], problems: [] };
  const at = (row: Cell[], key: ColumnKey): Cell => (mapping[key] >= 0 ? row[mapping[key]] : undefined);
  rows.slice(headerAt + 1).forEach((cells, i) => {
    const rowNo = headerAt + i + 2;
    const name = words(at(cells, 'name'));
    if (!name) {
      if ((['cost', 'price', 'stock'] as const).some((k) => words(at(cells, k)))) plan.problems.push({ rowNo, text: 'No item name' });
      return;
    }
    if (name.length > 160) return void plan.problems.push({ rowNo, text: 'The name is longer than 160 letters' });
    const notes = words(at(cells, 'note')) ? [words(at(cells, 'note'))] : [];

    const hsnText = words(at(cells, 'hsn')).replace(/\s/g, '');
    const hsnSac = /^\d{4,8}$/.test(hsnText) ? hsnText : undefined;
    if (hsnText && !hsnSac) notes.push(`HSN "${hsnText}" is not 4 to 8 digits, so it was left out`);

    const gstCell = readNumber(typeof at(cells, 'gst') === 'number' ? at(cells, 'gst') : words(at(cells, 'gst')).replace('%', ''));
    // Excel keeps a cell formatted as 18% as 0.18.
    const gst = typeof gstCell === 'number' && gstCell > 0 && gstCell < 1 ? Math.round(gstCell * 10000) / 100 : gstCell;
    const gstGood = typeof gst === 'number' && gst >= 0 && gst <= 100;
    if (mapping.gst >= 0 && !gstGood) notes.push(`No GST rate in the list, so ${defaults.gst}% was used`);

    const unit = readUnit(at(cells, 'unit'));
    if (mapping.unit >= 0 && !unit) notes.push(`Unit "${words(at(cells, 'unit'))}" is not known, so piece was used`);

    const money = (key: 'cost' | 'price', label: string) => {
      const value = readNumber(at(cells, key));
      if (value === null || (value ?? 0) < 0) notes.push(`${label} "${words(at(cells, key))}" could not be read`);
      return typeof value === 'number' && value > 0 ? Math.round(value * 100) : 0;
    };
    const costPaise = money('cost', 'Cost');
    const sellingPricePaise = money('price', 'Selling price');

    const stock = readNumber(at(cells, 'stock'));
    let openingQty = typeof stock === 'number' ? stock : 0;
    if (stock === null) notes.push(`Stock "${words(at(cells, 'stock'))}" could not be read`);
    if (openingQty < 0) {
      notes.push(`Stock was ${openingQty}, loaded as 0`);
      openingQty = 0;
    } else if (openingQty > 0 && costPaise === 0) {
      notes.push(`Stock of ${openingQty} not loaded because there is no cost`);
      openingQty = 0;
    }
    plan.rows.push({
      rowNo,
      notes,
      row: {
        name,
        ...(hsnSac ? { hsnSac } : {}),
        taxRatePercent: String(gstGood ? gst : defaults.gst),
        unitCode: unit ?? 'PCS',
        costPaise,
        sellingPricePaise,
        openingQty: openingQty.toFixed(6),
      },
    });
  });

  const seen = new Map<string, PlannedRow[]>();
  for (const planned of plan.rows) {
    const key = planned.row.name.toLowerCase();
    seen.set(key, [...(seen.get(key) ?? []), planned]);
  }
  for (const same of seen.values()) {
    if (same.length < 2) continue;
    for (const planned of same) {
      const others = same.filter((p) => p !== planned).map((p) => p.rowNo);
      if (!planned.notes.some((n) => /same name/i.test(n))) planned.notes.push(`Same name as row ${others.join(', ')}`);
    }
  }
  for (const planned of plan.rows) {
    if (planned.notes.length > 0) planned.row.reviewNote = planned.notes.join('. ').slice(0, 300);
  }
  return plan;
}
