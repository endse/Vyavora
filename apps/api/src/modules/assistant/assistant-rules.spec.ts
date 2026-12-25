import { describe, expect, it } from 'vitest';
import { PREDEFINED_ROLES } from '../business/rbac-catalog';
import { hasTopicAccess, parsePeriod } from './assistant-rules';

const role = (name: string) => PREDEFINED_ROLES.find((r) => r.name === name)!.permissions;

describe('assistant topic access', () => {
  it('keeps financial topics away from a cashier', () => {
    const cashier = role('CASHIER');
    expect(hasTopicAccess('sales', cashier)).toBe(true);
    expect(hasTopicAccess('stock', cashier)).toBe(true);
    for (const topic of ['accounting', 'customers', 'invoices', 'expenses'] as const) {
      expect(hasTopicAccess(topic, cashier)).toBe(false);
    }
  });

  it('lets the owner ask anything', () => {
    for (const topic of ['sales', 'stock', 'approvals', 'customers', 'expenses', 'invoices', 'accounting'] as const) {
      expect(hasTopicAccess(topic, role('OWNER'))).toBe(true);
    }
  });
});

describe('assistant periods', () => {
  it('reads today, yesterday and this month from the business date', () => {
    expect(parsePeriod("Today's sales", '2026-12-25')).toMatchObject({ from: '2026-12-25', to: '2026-12-25' });
    expect(parsePeriod('aaj ka kharcha', '2026-12-25')).toMatchObject({ label: 'today' });
    expect(parsePeriod('sales yesterday', '2026-03-01')).toMatchObject({ from: '2026-02-28' });
    expect(parsePeriod('profit this month', '2026-12-25')).toMatchObject({ from: '2026-12-01', to: '2026-12-25' });
    expect(parsePeriod('show sales', '2026-12-25')).toBeNull();
  });
});
