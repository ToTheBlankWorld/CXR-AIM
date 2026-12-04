/**
 * TARIS design tokens — 1:1 port of the Kotlin `ui/theme` package
 * (Color.kt, Shape.kt, Spacing.kt, Dimens.kt, PilssMotion.kt) with
 * light "polish" upgrades that do not change the identity of the palette.
 */

export type ThemeMode = 'system' | 'light' | 'dark';

export interface SemanticColors {
  success: string;
  onSuccess: string;
  warning: string;
  onWarning: string;
  error: string;
  onError: string;
  info: string;
  onInfo: string;
}

export interface TarisTheme {
  mode: 'light' | 'dark';
  isDark: boolean;
  background: string;
  surface: string;
  surfaceSecondary: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  textPrimary: string;
  textSecondary: string;
  textDisabled: string;
  primary: string;
  primaryHover: string;
  primaryPressed: string;
  onPrimary: string;
  outline: string;
  outlineVariant: string;
  divider: string;
  scrim: string;
  statusColors: {
    online: string;
    connecting: string;
    offline: string;
    reconnecting: string;
    stale: string;
    unavailable: string;
    error: string;
  };
  semantic: SemanticColors;
  /** subtle glow shadow used by raised elements */
  glow: string;
  gradient: {
    /** hero band: navy (light) / terracotta-into-surface (dark) */
    hero: [string, string, string];
  };
}

/** TARIS LIGHT — warm, navy-led (from Color.kt) */
const LIGHT: Omit<TarisTheme, 'mode' | 'isDark' | 'statusColors' | 'semantic' | 'glow' | 'gradient'> = {
  background: '#FBF9F6',
  surface: '#FFFFFF',
  surfaceSecondary: '#F5F1EB',
  surfaceContainer: '#FCFBF7',
  surfaceContainerHigh: '#F5F1EB',
  textPrimary: '#191919',
  textSecondary: '#3C3935',
  textDisabled: '#65605A',
  primary: '#003366',
  primaryHover: '#004080',
  primaryPressed: '#002244',
  onPrimary: '#FFFFFF',
  outline: '#E5E0DA',
  outlineVariant: '#EDE8E2',
  divider: '#EDE8E2',
  scrim: '#000000',
};

/** TARIS DARK — warm, terracotta-led (from Color.kt) */
const DARK: Omit<TarisTheme, 'mode' | 'isDark' | 'statusColors' | 'semantic' | 'glow' | 'gradient'> = {
  background: '#191816',
  surface: '#221F1B',
  surfaceSecondary: '#2A2621',
  surfaceContainer: '#1E1B17',
  surfaceContainerHigh: '#2A2621',
  textPrimary: '#F5F2EB',
  textSecondary: '#C4BFB7',
  textDisabled: '#858079',
  primary: '#E08560',
  primaryHover: '#EAA080',
  primaryPressed: '#D16A46',
  onPrimary: '#FFFFFF',
  outline: '#38322B',
  outlineVariant: '#2A251F',
  divider: '#2A251F',
  scrim: '#000000',
};

function buildTheme(mode: 'light' | 'dark'): TarisTheme {
  const base = mode === 'light' ? LIGHT : DARK;
  const dark = mode === 'dark';
  return {
    ...base,
    mode,
    isDark: dark,
    // PilssStatusColors: online→success, connecting→info, offline→error,
    // reconnecting→info, stale→warning, unavailable→onSurfaceVariant, error→error
    statusColors: {
      online: dark ? '#88B084' : '#15803D',
      connecting: dark ? '#789EC4' : '#0369A1',
      offline: dark ? '#D96D6D' : '#B91C1C',
      reconnecting: dark ? '#789EC4' : '#0369A1',
      stale: dark ? '#D9A752' : '#B45309',
      unavailable: base.textDisabled,
      error: dark ? '#D96D6D' : '#B91C1C',
    },
    semantic: {
      success: dark ? '#88B084' : '#15803D',
      onSuccess: '#FFFFFF',
      warning: dark ? '#D9A752' : '#B45309',
      onWarning: '#191919',
      error: dark ? '#D96D6D' : '#B91C1C',
      onError: '#FFFFFF',
      info: dark ? '#789EC4' : '#0369A1',
      onInfo: '#FFFFFF',
    },
    glow: dark ? 'rgba(224,133,96,0.28)' : 'rgba(0,51,102,0.24)',
    gradient: {
      hero: dark
        ? ['#221F1B', '#26221D', '#191816']
        : ['#F5F1EB', '#FCFBF7', '#FFFFFF'],
    },
  };
}

export const lightTheme = buildTheme('light');
export const darkTheme = buildTheme('dark');

/** PilssSpacing */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  mdSm: 12,
  screenPadding: 20,
  cardPadding: 16,
  minTouchTarget: 48,
} as const;

/** PilssShapes + PilssDimens */
export const radii = {
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 20,
  chip: 6,
  pill: 999,
} as const;

export const dimens = {
  borderHairline: 1,
  borderEmphasized: 1.5,
  cornerCard: 12,
  cornerControl: 8,
  cornerChip: 6,
  elevationCard: 1,
  elevationRaised: 3,
  buttonHeight: 52,
  navBarHeight: 72,
  navIconSize: 24,
  topBarIconSize: 22,
  commandHeaderHeight: 84,
  statusDot: 8,
  statusDotLarge: 10,
  accentLineWidth: 2,
  registryListMaxHeight: 480,
  skeletonRowHeight: 52,
  contentMaxWidth: 600,
} as const;

/** PilssMotion — durations (ms) and cubic-bezier easings */
export const motion = {
  MICRO: 140,
  FAST: 150,
  NORMAL: 280,
  SLOW: 420,
  standard: [0.4, 0, 0.2, 1] as const,
  emphasized: [0.2, 0, 0, 1] as const,
  exit: [0.4, 0, 0.6, 1] as const,
  /** Reanimated spring for the interactive elements */
  spring: { damping: 15, stiffness: 150, mass: 1 },
  /** gentler spring for the bottom-bar indicator */
  snapSpring: { damping: 22, stiffness: 260, mass: 1 },
} as const;

/** Native Winddown: easing helper for Animated timing (Easing.bezier) */
export const easing = {
  standard: [0.4, 0, 0.2, 1],
  emphasized: [0.2, 0, 0, 1],
  exit: [0.4, 0, 0.6, 1],
} as const;
