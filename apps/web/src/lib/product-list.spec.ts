import { describe, expect, it } from 'vitest';
import { findHeader, guessColumns, parseCsv, planImport } from './product-list';

it('reads CSV with quotes, commas inside values and Windows line ends', () => {
  expect(parseCsv('a,"b, ""c"""\r\n1,"2\n3"\n')).toEqual([['a', 'b, "c"'], ['1', '2\n3']]);
});

const load = (csv: string) => {
  const rows = parseCsv(csv);
  const at = findHeader(rows);
  return planImport(rows, at, guessColumns(rows[at]!), { gst: '18' });
};

it('finds the header under a title and knows usual column names', () => {
  const rows = parseCsv('Stock list 2026,,\nS.no,Name,HSN,Rate,Opening stock\n1,Bolt,7318,"₹1,250.50",3');
  expect(findHeader(rows)).toBe(1);
  expect(guessColumns(rows[1]!)).toMatchObject({ name: 1, hsn: 2, cost: 3, stock: 4, gst: -1, price: -1 });
  expect(planImport(rows, 1, guessColumns(rows[1]!), { gst: '5' }).rows[0]).toMatchObject({
    rowNo: 3, notes: [], row: { name: 'Bolt', hsnSac: '7318', costPaise: 125050, openingQty: '3.000000', taxRatePercent: '5', unitCode: 'PCS' },
  });
});

describe('loads doubtful rows safely', () => {
  it('never loads negative stock or stock without a cost', () => {
    const { rows } = load('Name,Cost price,Stock\nFan box,20,-77\nValve,,4\nRod,10,48.7');
    expect(rows.map((r) => [r.row.openingQty, r.row.reviewNote])).toEqual([
      ['0.000000', 'Stock was -77, loaded as 0'],
      ['0.000000', 'Stock of 4 not loaded because there is no cost'],
      ['48.700000', undefined],
    ]);
  });
  it('marks bad codes, unknown units, missing rates and repeated names', () => {
    const { rows } = load('Name,HSN,GST %,Unit\nLamp,853,18%,nos\nlamp,8539,,dozen\nWire,8544,0.18,Metre');
    expect(rows[0]).toMatchObject({ row: { taxRatePercent: '18', unitCode: 'PCS' }, notes: ['HSN "853" is not 4 to 8 digits, so it was left out', 'Same name as row 3'] });
    expect(rows[0]!.row.hsnSac).toBeUndefined();
    expect(rows[1]!.notes).toEqual(['No GST rate in the list, so 18% was used', 'Unit "dozen" is not known, so piece was used', 'Same name as row 2']);
    expect(rows[2]).toMatchObject({ row: { taxRatePercent: '18', unitCode: 'MTR' }, notes: [] });
  });
  it('skips blank rows and reports amounts without a name', () => {
    expect(load('Name,Cost price\n,\n,50\nBolt,5')).toMatchObject({ problems: [{ rowNo: 3, text: 'No item name' }], rows: [{ rowNo: 4 }] });
  });
});
