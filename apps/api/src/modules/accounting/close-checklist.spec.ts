import { describe, expect, it } from 'vitest';
import { buildCloseChecks, type CloseFacts } from './close-checklist.service';

const clean: CloseFacts = {
  unbalancedEntries: 0,
  draftEntries: 0,
  earlierOpenPeriods: [],
  negativeCashAccounts: [],
  receivables: { ledgerPaise: 100, subledgerPaise: 100 },
  payables: { ledgerPaise: 0, subledgerPaise: 0 },
  openStockShortages: 0,
  stockLossItcPaise: 0,
  suspensePaise: 0,
  gst: { outputPaise: 1800, inputPaise: 500 },
};
const failing = (facts: Partial<CloseFacts>) =>
  buildCloseChecks({ ...clean, ...facts })
    .filter((c) => c.status !== 'PASS')
    .map((c) => [c.code, c.status]);

describe('buildCloseChecks', () => {
  it('passes a clean period and reports the GST position', () => {
    expect(failing({})).toEqual([]);
    expect(buildCloseChecks(clean).find((c) => c.code === 'GST_POSITION')?.details).toMatchObject({
      netPayablePaise: 1300,
    });
  });

  it('blocks only on broken or unfinished journals', () => {
    expect(failing({ unbalancedEntries: 1, draftEntries: 2 })).toEqual([
      ['JOURNALS_BALANCED', 'BLOCK'],
      ['NO_DRAFT_JOURNALS', 'BLOCK'],
    ]);
  });

  it('warns on conditions that need review', () => {
    expect(
      failing({
        earlierOpenPeriods: ['2026-04'],
        negativeCashAccounts: [{ code: '1000', name: 'Cash', balancePaise: -5 }],
        receivables: { ledgerPaise: 100, subledgerPaise: 90 },
        openStockShortages: 3,
        stockLossItcPaise: 0,
      }),
    ).toEqual([
      ['EARLIER_PERIODS_CLOSED', 'WARN'],
      ['CASH_BANK_NOT_NEGATIVE', 'WARN'],
      ['RECEIVABLES_RECONCILED', 'WARN'],
      ['INVENTORY_SHORTAGES_RESOLVED', 'WARN'],
    ]);
  });
});
