import { screen, within } from '@testing-library/react';
import { periodDates } from '@vyavora/contracts';
import { expect, it } from 'vitest';
import { todayIst } from '../lib/dates';
import { fakeServer, open } from './testing';

let balanced = true;
const today = todayIst();
const month = periodDates('MONTH', today);
const server = fakeServer(() => ({
  [`GET /reports/trial-balance?asOf=${today}`]: () => ({
    isBalanced: balanced,
    accounts: [
      { accountId: 'a1', code: '1010', name: 'Cash', debitBalancePaise: 70000, creditBalancePaise: 0 },
      { accountId: 'a2', code: '4010', name: 'Sales', debitBalancePaise: 0, creditBalancePaise: 59322 },
      { accountId: 'a3', code: '2110', name: 'GST to pay', debitBalancePaise: 0, creditBalancePaise: 10678 },
      { accountId: 'a4', code: '1020', name: 'Bank', debitBalancePaise: 0, creditBalancePaise: 0 },
    ],
  }),
  [`GET /reports/balance-sheet?asOf=${today}`]: () => ({ isBalanced: true }),
  [`GET /accounting/journals?from=${month.from}&to=${month.to}`]: () => [{
    id: 'j1', entryNumber: 'JRN/1', entryDate: today, description: 'Sale INV/1',
    lines: [
      { id: 'l1', accountId: 'a1', debitPaise: 70000, creditPaise: 0 },
      { id: 'l2', accountId: 'a2', debitPaise: 0, creditPaise: 59322 },
      { id: 'l3', accountId: 'a3', debitPaise: 0, creditPaise: 10678 },
    ],
  }],
}));

it('shows the CA the real balances and the entries behind them', async () => {
  balanced = true;
  open('/accounts');
  const table = await screen.findByRole('table', { name: 'Trial balance' });
  expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual([
    'AccountDebitCredit', 'Cash 1010₹700.00', 'Sales 4010₹593.22', 'GST to pay 2110₹106.78', 'Total₹700.00₹700.00',
  ]);
  const entry = await screen.findByRole('article', { name: 'JRN/1' });
  expect(within(entry).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Cash₹700.00', 'Sales₹593.22', 'GST to pay₹106.78']);
  expect(await screen.findByText(/The accounts balance/)).toBeTruthy();
  expect(server.calls.some((c) => c.path === '/commerce/dashboard')).toBe(false);
});

it('warns when the accounts do not balance', async () => {
  balanced = false;
  open('/accounts');
  expect((await screen.findByRole('alert')).textContent).toContain('do not balance');
});
