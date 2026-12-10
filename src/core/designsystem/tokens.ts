/**
 * Centralized Design System Tokens for وَفّي - Waffi (com.waffi.app).
 * Brand palette: Deep Emerald Green (#0B3D2E) & Royal Gold (#C9A227).
 */

export const AppColors = {
  canvasLight: '#F4F7F6',
  canvasDark: '#020617',
  surfaceLight: '#FFFFFF',
  surfaceDark: '#0F172A',
  primary: '#0B3D2E',
  primaryHover: '#082E22',
  gold: '#C9A227',
  navy: '#0F172A',
  mutedText: '#64748B',
  receivableGreen: '#15803D',
  payableRed: '#DC2626',
  warningAmber: '#C9A227',
  borderLight: '#E2E8F0',
  borderDark: '#1E293B',
} as const;

export const AppTypography = {
  display: 'text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50',
  sectionTitle: 'text-lg font-bold text-slate-900 dark:text-slate-100',
  cardTitle: 'text-base font-semibold text-slate-900 dark:text-slate-100',
  body: 'text-sm text-slate-700 dark:text-slate-300 leading-relaxed',
  caption: 'text-xs text-slate-500 dark:text-slate-400',
  metricLarge: 'text-2xl sm:text-3xl font-bold font-num tabular-nums tracking-tight',
  metricMedium: 'text-lg sm:text-xl font-bold font-num tabular-nums',
} as const;

export const AppDimens = {
  touchMin: 'min-h-[44px]',
  cardPadding: 'p-4 sm:p-5',
  sectionGap: 'space-y-5',
  containerMax: 'max-w-7xl mx-auto w-full',
} as const;

export const AppShapes = {
  card: 'rounded-2xl',
  button: 'rounded-xl',
  input: 'rounded-xl',
  modal: 'rounded-2xl sm:rounded-3xl',
  chip: 'rounded-lg',
} as const;
