/**
 * TARIS typography — port of Kotlin Type.kt.
 * Display/headline/title = Lora (serif), body/labels = Inter,
 * machine values = monospace. All fonts bundled, zero network.
 */
import { StyleSheet, TextStyle } from 'react-native';

export const fonts = {
  lora: {
    regular: 'lora_regular',
    medium: 'lora_medium',
    semibold: 'lora_semibold',
    bold: 'lora_bold',
  },
  inter: {
    regular: 'inter_regular',
    medium: 'inter_medium',
    semibold: 'inter_semibold',
    bold: 'inter_bold',
  },
  mono: 'monospace',
} as const;

export interface TypeStyle extends TextStyle {
  fontFamily: string;
}

const T = (t: TypeStyle): TypeStyle => t;

/** Material-3-style scale as defined in Type.kt (size/lineHeight sp, letterSpacing). */
export const type = {
  displayLarge: T({
    fontFamily: fonts.lora.bold,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -0.6,
  }),
  displaySmall: T({
    fontFamily: fonts.lora.semibold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.3,
  }),
  headlineMedium: T({
    fontFamily: fonts.lora.semibold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.2,
  }),
  headlineSmall: T({
    fontFamily: fonts.lora.semibold,
    fontSize: 21,
    lineHeight: 27,
  }),
  titleLarge: T({
    fontFamily: fonts.lora.semibold,
    fontSize: 18,
    lineHeight: 24,
  }),
  titleMedium: T({
    fontFamily: fonts.lora.semibold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0.1,
  }),
  titleSmall: T({
    fontFamily: fonts.lora.semibold,
    fontSize: 14,
    lineHeight: 20,
  }),
  bodyLarge: T({
    fontFamily: fonts.inter.regular,
    fontSize: 16,
    lineHeight: 24,
  }),
  bodyMedium: T({
    fontFamily: fonts.inter.regular,
    fontSize: 15,
    lineHeight: 22,
  }),
  bodySmall: T({
    fontFamily: fonts.inter.regular,
    fontSize: 13,
    lineHeight: 18,
  }),
  labelLarge: T({
    fontFamily: fonts.inter.semibold,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0.2,
  }),
  labelMedium: T({
    fontFamily: fonts.inter.medium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.6,
  }),
  labelSmall: T({
    fontFamily: fonts.inter.medium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.7,
  }),
} as const;

/** PilssTextStyles — monospace machine-value styles. */
export const metric = {
  large: T({
    fontFamily: fonts.mono,
    fontWeight: '600',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.5,
  }),
  medium: T({
    fontFamily: fonts.mono,
    fontWeight: '600',
    fontSize: 20,
    lineHeight: 26,
  }),
  small: T({
    fontFamily: fonts.mono,
    fontWeight: '500',
    fontSize: 13,
    lineHeight: 18,
  }),
} as const;

/** Hoisted StyleSheet (created once, never per render). */
export const typos = StyleSheet.create<Record<keyof typeof type, TextStyle>>(
  type as unknown as Record<keyof typeof type, TextStyle>,
);
