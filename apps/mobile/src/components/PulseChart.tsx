import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Path, Stop, Circle, Text as SvgText } from 'react-native-svg';
import { compactInrFromPaise, palette, themed } from '../theme';

export interface PulsePoint {
  date: string;
  salesPaise: number;
  expensesPaise: number;
  profitPaise: number;
}

/** A series the user may not see arrives as `null` and is drawn flat. */
export interface PulseInput {
  date: string;
  salesPaise: number | null;
  expensesPaise: number | null;
  profitPaise: number | null;
}

export interface PulseChartProps {
  data: PulseInput[];
  height?: number;
}

const CHART_W = 340;
const PAD_L = 10;
const PAD_R = 10;
const PAD_T = 16;
const PAD_B = 26;

export function PulseChart({ data, height = 168 }: PulseChartProps): ReactElement {
  const safeData: PulsePoint[] =
    data.length >= 2
      ? data.map((d) => ({
          date: d.date,
          salesPaise: d.salesPaise ?? 0,
          expensesPaise: d.expensesPaise ?? 0,
          profitPaise: d.profitPaise ?? 0,
        }))
      : [
          { date: 'D1', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
          { date: 'D2', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
          { date: 'D3', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
          { date: 'D4', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
          { date: 'D5', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
          { date: 'D6', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
          { date: 'D7', salesPaise: 0, expensesPaise: 0, profitPaise: 0 },
        ];

  const maxVal = Math.max(
    100,
    ...safeData.map((d) => Math.max(d.salesPaise, d.expensesPaise)),
  );
  const innerW = CHART_W - PAD_L - PAD_R;
  const innerH = height - PAD_T - PAD_B;
  const stepX = safeData.length > 1 ? innerW / (safeData.length - 1) : innerW;

  const toXY = (val: number, i: number) => ({
    x: PAD_L + i * stepX,
    y: PAD_T + innerH - Math.max(0, Math.min(1, val / maxVal)) * innerH,
  });

  const buildSmoothPath = (vals: number[]) => {
    const pts = vals.map((v, i) => toXY(v, i));
    if (pts.length === 0) return '';
    let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1]!;
      const curr = pts[i]!;
      const cx = (prev.x + curr.x) / 2;
      d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    return d;
  };

  const salesVals = safeData.map((d) => d.salesPaise);
  const expVals = safeData.map((d) => d.expensesPaise);

  const salesLine = buildSmoothPath(salesVals);
  const expLine = buildSmoothPath(expVals);
  const lastX = PAD_L + (safeData.length - 1) * stepX;
  const baseY = PAD_T + innerH;
  const salesArea = `${salesLine} L ${lastX} ${baseY} L ${PAD_L} ${baseY} Z`;

  const lastSalePt = toXY(salesVals[salesVals.length - 1] ?? 0, safeData.length - 1);
  const peakSale = Math.max(...salesVals);

  return (
    <View style={styles.wrap}>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: palette.lime }]} />
          <Text style={styles.legendText}>Sales</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: palette.blue }]} />
          <Text style={styles.legendText}>Expenses</Text>
        </View>
        <Text style={styles.peakText}>Peak {compactInrFromPaise(peakSale)}</Text>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${CHART_W} ${height}`}>
        <Defs>
          <LinearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={palette.lime} stopOpacity="0.28" />
            <Stop offset="100%" stopColor={palette.lime} stopOpacity="0.0" />
          </LinearGradient>
        </Defs>

        {[0, 0.5, 1].map((frac) => {
          const y = PAD_T + innerH * frac;
          return (
            <Line
              key={frac}
              x1={PAD_L}
              y1={y}
              x2={CHART_W - PAD_R}
              y2={y}
              stroke={palette.lineSoft}
              strokeWidth={1}
              {...(frac === 1 ? {} : { strokeDasharray: '4 4' })}
            />
          );
        })}

        <Path d={salesArea} fill="url(#salesGrad)" />
        <Path
          d={expLine}
          fill="none"
          stroke={palette.blue}
          strokeWidth={1.8}
          strokeOpacity={0.85}
        />
        <Path d={salesLine} fill="none" stroke={palette.lime} strokeWidth={2.4} />
        <Circle
          cx={lastSalePt.x}
          cy={lastSalePt.y}
          r={4}
          fill={palette.lime}
          stroke={palette.surface}
          strokeWidth={2}
        />

        {safeData.map((pt, i) => {
          const x = PAD_L + i * stepX;
          return (
            <SvgText
              key={`${pt.date}-${i}`}
              x={x}
              y={height - 6}
              fontSize={9.5}
              fill={palette.faint}
              textAnchor={i === 0 ? 'start' : i === safeData.length - 1 ? 'end' : 'middle'}
            >
              {pt.date.length >= 2 ? pt.date.slice(-2) : pt.date}
            </SvgText>
          );
        })}
      </Svg>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { width: '100%' },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 2,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { color: palette.muted, fontSize: 11, fontWeight: '500' },
  peakText: {
    marginLeft: 'auto',
    color: palette.faint,
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
}));
