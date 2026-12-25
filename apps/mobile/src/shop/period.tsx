import { PERIODS, PERIOD_LABELS, parseTypedDate, periodDates, typedDate, type DateRange, type Period } from '@vyavora/contracts';
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { Field } from '../components/form';
import { todayIst } from '../lib/dates';
import { Choices, Notice, showDate, styles as ui } from './ui';

/** The days a list or report covers. `query` is null while the typed dates cannot be used. */
export function usePeriod(start: Exclude<Period, 'OTHER'>): { range: DateRange; query: string | null; picker: ReactElement } {
  const today = todayIst();
  const [period, setPeriod] = useState<Period>(start);
  const [typed, setTyped] = useState({ from: '', to: '' });
  const read = (text: string) => parseTypedDate(text, today) ?? '';
  const range = period === 'OTHER' ? { from: read(typed.from), to: read(typed.to) } : periodDates(period, today);
  const usable = Boolean(range.from && range.to) && range.from <= range.to;
  const box = (label: string, key: 'from' | 'to') => (
    <View style={ui.fill}>
      <Field label={label} keyboardType="numbers-and-punctuation" selectTextOnFocus value={typed[key]} onChangeText={(text) => setTyped((t) => ({ ...t, [key]: text }))} hint={range[key] ? showDate(range[key]) : 'Like 5/3/2026'} />
    </View>
  );
  return {
    range,
    query: usable ? `from=${range.from}&to=${range.to}` : null,
    picker: (
      <>
        <Choices
          label="Days to show"
          value={period}
          options={PERIODS.map((p) => ({ value: p, label: PERIOD_LABELS[p] }))}
          onChange={(next) => {
            // The other dates start from the ones on screen.
            if (next === 'OTHER' && usable) setTyped({ from: typedDate(range.from), to: typedDate(range.to) });
            setPeriod(next);
          }}
        />
        {period === 'OTHER' && <View style={ui.pair}>{box('From', 'from')}{box('To', 'to')}</View>}
        {!usable && <Notice look="problem">{range.from && range.to ? 'The first day must not be after the last.' : 'Enter both days.'}</Notice>}
      </>
    ),
  };
}
