import { PERIODS, PERIOD_LABELS, periodDates, type DateRange, type Period } from '@vyavora/contracts';
import { useState, type ReactElement } from 'react';
import { todayIst } from '@/lib/dates';
import { Pills } from './pickers';
import { Field, Notice } from './ui';

/** The days a list or report covers. `query` is null while the typed dates cannot be used. */
export function usePeriod(start: Exclude<Period, 'OTHER'>): { range: DateRange; query: string | null; picker: ReactElement } {
  const today = todayIst();
  const [period, setPeriod] = useState<Period>(start);
  const [typed, setTyped] = useState<DateRange>(() => periodDates(start, today));
  const range = period === 'OTHER' ? typed : periodDates(period, today);
  const usable = Boolean(range.from && range.to) && range.from <= range.to;
  return {
    range,
    query: usable ? `from=${range.from}&to=${range.to}` : null,
    picker: (
      <div className="grid gap-3">
        <Pills
          label="Days to show"
          options={PERIODS.map((p) => [p, PERIOD_LABELS[p]] as const)}
          value={period}
          onChange={(next) => {
            // The other dates start from the ones on screen.
            if (next === 'OTHER') setTyped(range);
            setPeriod(next);
          }}
        />
        {period === 'OTHER' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From" type="date" max={today} value={typed.from} onChange={(e) => setTyped({ ...typed, from: e.target.value })} />
            <Field label="To" type="date" max={today} value={typed.to} onChange={(e) => setTyped({ ...typed, to: e.target.value })} />
          </div>
        )}
        {!usable && <Notice look="problem">{range.from && range.to ? 'The first day must not be after the last.' : 'Choose both days.'}</Notice>}
      </div>
    ),
  };
}
