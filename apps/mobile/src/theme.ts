const dark = {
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
  /** Words, icons and edges. */
  lime: '#A3E635',
  /** Behind the main buttons, always with limeInk on it. */
  limeFill: '#A3E635',
  limeInk: '#141D0B',
  limeSoft: 'rgba(163, 230, 53, 0.12)',
  limeBorder: 'rgba(163, 230, 53, 0.28)',
  aiSurface: 'rgba(163, 230, 53, 0.065)',
  green: '#4ADE80',
  greenSoft: 'rgba(74, 222, 128, 0.14)',
  amber: '#FBBF24',
  amberSoft: 'rgba(251, 191, 36, 0.12)',
  amberBorder: 'rgba(251, 191, 36, 0.26)',
  red: '#F87171',
  redSoft: 'rgba(248, 113, 113, 0.12)',
  redBorder: 'rgba(248, 113, 113, 0.28)',
  blue: '#60A5FA',
  blueSoft: 'rgba(96, 165, 250, 0.12)',
  blueBorder: 'rgba(96, 165, 250, 0.26)',
  avatarBg: '#D7C5A5',
  avatarInk: '#282319',
};
export type Palette = typeof dark;

/** The same colours as the web app's light look. */
const light: Palette = {
  bg: '#F7F6F2',
  bgSubtle: '#F0EEE7',
  surface: '#FFFFFF',
  surface2: '#F3F1EA',
  surface3: '#E8E5DB',
  text: '#18181B',
  muted: '#57554E',
  faint: '#6B6960',
  line: '#D8D4C8',
  lineSoft: '#E8E5DB',
  lime: '#3F6212',
  limeFill: '#A3E635',
  limeInk: '#141D0B',
  limeSoft: 'rgba(163, 230, 53, 0.24)',
  limeBorder: 'rgba(63, 98, 18, 0.34)',
  aiSurface: 'rgba(163, 230, 53, 0.10)',
  green: '#047857',
  greenSoft: 'rgba(4, 120, 87, 0.10)',
  amber: '#92400E',
  amberSoft: 'rgba(146, 64, 14, 0.09)',
  amberBorder: 'rgba(146, 64, 14, 0.30)',
  red: '#B91C1C',
  redSoft: 'rgba(185, 28, 28, 0.08)',
  redBorder: 'rgba(185, 28, 28, 0.32)',
  blue: '#2563EB',
  blueSoft: 'rgba(37, 99, 235, 0.10)',
  blueBorder: 'rgba(37, 99, 235, 0.30)',
  avatarBg: '#D7C5A5',
  avatarInk: '#282319',
};

export type Look = 'light' | 'dark';
let look: Look = 'light';

/** Changes the colours. Whatever is on screen has to be drawn again afterwards. */
export function setLook(next: Look): void {
  look = next;
}

/** The colours of the look in use. */
export const palette: Palette = new Proxy(dark, {
  get: (_, name) => (look === 'dark' ? dark : light)[name as keyof Palette],
});

/** Styles that follow the look: made once for each and picked when used. */
export function themed<T extends object>(make: () => T): T {
  const made: Partial<Record<Look, T>> = {};
  const now = () => (made[look] ??= make());
  return new Proxy({} as T, { get: (_, name) => now()[name as keyof T] });
}

/** `null` means the signed-in user may not see the figure. */
export function formatInrFromPaise(paise: number | null): string {
  if (paise === null) return '—';
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  })}`;
}

export function compactInrFromPaise(paise: number | null): string {
  if (paise === null) return '—';
  const r = paise / 100;
  const abs = Math.abs(r);
  const sign = r < 0 ? '-' : '';
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2)}Cr`;
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(2)}L`;
  if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)}K`;
  return `${sign}₹${Math.round(abs)}`;
}
