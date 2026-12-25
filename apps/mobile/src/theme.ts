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
} as const;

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

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'VY';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]!}${parts[1]![0]!}`.toUpperCase();
}

export function getGreetingDateLabel(): string {
  try {
    return new Date().toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return 'Today';
  }
}
