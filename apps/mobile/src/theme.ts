export const palette = {
  bg: '#15191D',
  bgSubtle: '#181D22',
  surface: '#1D2329',
  surface2: '#252B31',
  surface3: '#2D343B',
  text: '#F4F5F0',
  muted: '#9CA3AF',
  faint: '#6E7781',
  line: '#323940',
  lineSoft: '#262C32',
  lime: '#A3E635',
  limeInk: '#141D0B',
  limeSoft: 'rgba(163, 230, 53, 0.14)',
  green: '#4ADE80',
  greenSoft: 'rgba(74, 222, 128, 0.14)',
  amber: '#FBBF24',
  amberSoft: 'rgba(251, 191, 36, 0.14)',
  red: '#F87171',
  redSoft: 'rgba(248, 113, 113, 0.14)',
  blue: '#60A5FA',
  blueSoft: 'rgba(96, 165, 250, 0.14)',
} as const;

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  })}`;
}

export function compactInrFromPaise(paise: number): string {
  const r = paise / 100;
  const abs = Math.abs(r);
  const sign = r < 0 ? '-' : '';
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2)}Cr`;
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(2)}L`;
  if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)}K`;
  return `${sign}₹${Math.round(abs)}`;
}
