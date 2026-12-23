/** Design tokens. They mirror apps/web/src/styles.css; see docs/mobile/04-DESIGN-SYSTEM.md. */
export const color = {
  canvas: '#f8fafc',
  surface: '#ffffff',
  sunken: '#f1f5f9',
  line: '#e2e8f0',
  lineStrong: '#cbd5e1',
  ink: '#0f172a',
  ink2: '#334155',
  ink3: '#56647a',
  rail: '#082327',
  /** Brand emerald, darkened so white text on it reaches 5.1:1. */
  brand: '#007f4c',
  brandPressed: '#00663d',
  brandSoft: '#e8f7ef',
  mint: '#65e6b0',
  accent: '#0a7169',
  positive: '#067647',
  positiveSoft: '#e7f8ef',
  warning: '#b54708',
  warningSoft: '#fff4e0',
  danger: '#c4320a',
  dangerSoft: '#feefea',
  info: '#175cd3',
  infoSoft: '#eaf2ff',
  scrim: 'rgba(8,35,39,0.45)',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 8, lg: 10, pill: 999 } as const;
/** Smallest height of anything that can be tapped. */
export const TOUCH = 48;

export const font = {
  regular: 'FiraSans_400Regular',
  medium: 'FiraSans_500Medium',
  semibold: 'FiraSans_600SemiBold',
  mono: 'FiraCode_500Medium',
} as const;

export const type = {
  title: { fontFamily: font.semibold, fontSize: 22, lineHeight: 28 },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },
  figure: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34 },
} as const;

export type Tone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';
export const toneColors: Record<Tone, { fg: string; bg: string }> = {
  neutral: { fg: color.ink2, bg: color.sunken },
  positive: { fg: color.positive, bg: color.positiveSoft },
  warning: { fg: color.warning, bg: color.warningSoft },
  danger: { fg: color.danger, bg: color.dangerSoft },
  info: { fg: color.info, bg: color.infoSoft },
};
