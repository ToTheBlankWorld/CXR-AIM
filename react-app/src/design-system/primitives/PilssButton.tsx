/**
 * PilssButton — port of PilssButtons.kt: filled primary (52dp) and outlined
 * secondary, labelLarge, loading state with 18dp spinner, disabled surface
 * variant. Polish: press-scale + soft glow shadow on the primary.
 */
import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { dimens, motion, radii, spacing } from '../tokens';
import { typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';
import { PilssPressable } from './PilssPressable';

interface BaseProps {
  label: string;
  onPress?: () => void;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  wide?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

function useButtonCommon({ loading, disabled }: { loading?: boolean; disabled?: boolean }) {
  return { isLoading: !!loading, isDisabled: !!disabled || !!loading };
}

export function PilssPrimaryButton({ label, onPress, loading, loadingText, disabled, wide, style, accessibilityLabel }: BaseProps) {
  const t = useTarisTheme();
  const { isLoading, isDisabled } = useButtonCommon({ loading, disabled });
  const showLabel = isLoading && loadingText ? loadingText : label;
  return (
    <PilssPressable
      onPress={onPress}
      disabled={isDisabled}
      scaleTo={0.97}
      accessibilityLabel={accessibilityLabel ?? showLabel}
      accessibilityRole="button"
      style={[
        styles.button,
        styles.primary,
        wide && styles.wide,
        { backgroundColor: isDisabled ? t.surfaceSecondary : t.primary, shadowColor: t.primary },
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator size={18} color={t.onPrimary} />
      ) : null}
      <Text style={[typos.labelLarge, { color: isDisabled ? t.textDisabled : t.onPrimary }]} numberOfLines={1}>
        {showLabel}
      </Text>
    </PilssPressable>
  );
}

export function PilssSecondaryButton({ label, onPress, loading, loadingText, disabled, wide, style, accessibilityLabel }: BaseProps) {
  const t = useTarisTheme();
  const { isLoading, isDisabled } = useButtonCommon({ loading, disabled });
  const showLabel = isLoading && loadingText ? loadingText : label;
  return (
    <PilssPressable
      onPress={onPress}
      disabled={isDisabled}
      scaleTo={0.97}
      accessibilityLabel={accessibilityLabel ?? showLabel}
      accessibilityRole="button"
      style={[
        styles.button,
        styles.secondary,
        wide && styles.wide,
        { backgroundColor: 'transparent', borderColor: isDisabled ? t.outline : t.primary },
        style,
      ]}
    >
      {isLoading ? <ActivityIndicator size={18} color={t.primary} /> : null}
      <Text style={[typos.labelLarge, { color: isDisabled ? t.textDisabled : t.primary }]} numberOfLines={1}>
        {showLabel}
      </Text>
    </PilssPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: dimens.buttonHeight,
    borderRadius: radii.medium,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  primary: {
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  secondary: {
    borderWidth: 1,
  },
  wide: {
    alignSelf: 'stretch',
  },
  disabled: {
    shadowOpacity: 0,
    elevation: 0,
  },
});
