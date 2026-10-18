// Design tokens: "night cockpit". Every colour, size, glow and motion value used by the app lives here.
import { Easing, cubicBezier } from 'react-native-reanimated';
import { StyleSheet } from 'react-native';

import type { Confidence, Urgency } from './lib/types';

export const colors = {
  bg0: '#04060C',
  bg1: '#081022',
  bg2: '#0D1832',
  surface: 'rgba(16, 25, 48, 0.62)',
  surfaceStrong: 'rgba(20, 31, 60, 0.86)',
  surfaceSolid: '#101A33',
  border: 'rgba(130, 170, 255, 0.16)',
  borderStrong: 'rgba(130, 170, 255, 0.32)',
  hairline: 'rgba(255, 255, 255, 0.07)',
  text: '#EEF3FF',
  textDim: '#A5B2D1',
  textMute: '#66759A',
  cyan: '#3DE0FF',
  blue: '#4C7DFF',
  violet: '#8B5CFF',
  red: '#FF3B5C',
  amber: '#FFB547',
  green: '#2BE3A0',
  white: '#FFFFFF',
  black: '#000000',
  overlay: 'rgba(2, 4, 10, 0.78)',
} as const;

/** Colour of a lit warning light, as the detector / rules name it. */
export const lightColors: Record<string, string> = {
  red: colors.red,
  amber: colors.amber,
  orange: colors.amber,
  green: colors.green,
  blue: colors.blue,
  white: '#DDE6FF',
};

export const urgencyColors: Record<Urgency, { fg: string; bg: string; glow: string }> = {
  stop: { fg: colors.red, bg: 'rgba(255, 59, 92, 0.14)', glow: 'rgba(255, 59, 92, 0.55)' },
  soon: { fg: colors.amber, bg: 'rgba(255, 181, 71, 0.14)', glow: 'rgba(255, 181, 71, 0.5)' },
  monitor: { fg: colors.green, bg: 'rgba(43, 227, 160, 0.14)', glow: 'rgba(43, 227, 160, 0.45)' },
};

export const confidenceColors: Record<Confidence, string> = {
  high: colors.green,
  medium: colors.amber,
  low: colors.textDim,
};

export const confidenceValue: Record<Confidence, number> = { low: 0.3, medium: 0.62, high: 0.9 };

export const gradients = {
  brand: [colors.cyan, colors.blue, colors.violet] as const,
  brandSoft: ['rgba(61,224,255,0.22)', 'rgba(76,125,255,0.16)', 'rgba(139,92,255,0.14)'] as const,
  danger: ['#FF6B6B', colors.red, '#C2185B'] as const,
  warn: ['#FFD27A', colors.amber, '#FF8A3D'] as const,
  ok: ['#7CFFCB', colors.green, '#13A774'] as const,
  screen: [colors.bg0, colors.bg1, colors.bg0] as const,
  sheen: ['rgba(255,255,255,0)', 'rgba(255,255,255,0.28)', 'rgba(255,255,255,0)'] as const,
};

export function urgencyGradient(u: Urgency) {
  return u === 'stop' ? gradients.danger : u === 'soon' ? gradients.warn : gradients.ok;
}

/** Phone-width column on wide (desktop) windows: the app is designed for phones. */
export const APP_MAX_WIDTH = 560;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48, s12: 12, s20: 20 } as const;
export const radius = { sm: 10, md: 14, lg: 20, xl: 28, full: 999 } as const;

export function glow(color: string, size = 24, spread = 0) {
  return `0 0 ${size}px ${spread}px ${color}`;
}

export const shadows = {
  card: '0 10px 30px rgba(0, 0, 0, 0.35)',
  raised: '0 16px 40px rgba(0, 0, 0, 0.45)',
  brandGlow: glow('rgba(61, 224, 255, 0.45)', 28),
} as const;

export const fonts = {
  display: 'SpaceGrotesk_700Bold',
  displayMedium: 'SpaceGrotesk_600SemiBold',
  mono: 'SpaceGrotesk_500Medium',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
} as const;

export const type = StyleSheet.create({
  hero: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: colors.text, letterSpacing: -0.6 },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, color: colors.text, letterSpacing: -0.3 },
  heading: { fontFamily: fonts.displayMedium, fontSize: 18, lineHeight: 23, color: colors.text },
  label: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 17, color: colors.textDim, letterSpacing: 0.6, textTransform: 'uppercase' },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
  bodyStrong: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 22, color: colors.text },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textDim },
  tiny: { fontFamily: fonts.bodyMedium, fontSize: 11, lineHeight: 14, color: colors.textMute, letterSpacing: 0.3 },
  number: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, color: colors.text },
});

// motion: durations (ms), curves and springs shared by every animation
export const motion = {
  press: 120,
  fast: 180,
  base: 260,
  slow: 420,
  stagger: 55,
} as const;

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const CSS_EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const CSS_EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);
/** CSS-transition curve that overshoots a little: a state change that "pops" without a spring. */
export const CSS_POP = cubicBezier(0.34, 1.56, 0.64, 1);

export const springs = {
  settle: { duration: 400, dampingRatio: 1 },
  snap: { duration: 400, dampingRatio: 0.8 },
  pop: { duration: 420, dampingRatio: 0.55 },
  sheet: { duration: 300, dampingRatio: 0.8 },
} as const;

export const common = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  center: { alignItems: 'center', justifyContent: 'center' },
  screenPad: { paddingHorizontal: spacing.md },
});
