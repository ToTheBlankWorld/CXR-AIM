/**
 * PilssCard — the signature TARIS card: 12dp radius, 1dp outline, and the
 * 2dp left accent line (primary @ 55% alpha) inset one hairline from the
 * border. Port of PilssCard.kt. PilssMetricCard included.
 */
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { dimens, radii, spacing } from '../tokens';
import { metric, typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';

interface PilssCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** hide the left accent line (rarely) */
  noAccent?: boolean;
  accessibilityLabel?: string;
}

export function PilssCard({ children, style, noAccent, accessibilityLabel }: PilssCardProps) {
  const t = useTarisTheme();
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.card,
        {
          backgroundColor: t.surface,
          borderColor: t.outlineVariant,
          shadowColor: t.isDark ? '#000000' : '#191919',
        },
        style,
      ]}
    >
      {!noAccent && (
        <View
          style={[
            styles.accent,
            { backgroundColor: t.primary, left: dimens.borderHairline + 1 },
          ]}
        />
      )}
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.medium,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: dimens.elevationCard,
  },
  accent: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 2,
    width: dimens.accentLineWidth,
    borderRadius: radii.medium,
  },
  content: {
    padding: spacing.cardPadding,
    gap: spacing.xs,
  },
});

interface MetricCardProps {
  label: string;
  value: string;
  supportingText?: string;
  accent?: string;
}

/** PilssMetricCard — uppercase label over a monospace metric value. */
export function PilssMetricCard({ label, value, supportingText, accent }: MetricCardProps) {
  const t = useTarisTheme();
  const valueColor = accent ?? t.primary;
  const a11y = `${label}: ${value}${supportingText ? `, ${supportingText}` : ''}`;
  return (
    <PilssCard accessibilityLabel={a11y}>
      <Text style={[typos.labelMedium, { color: t.textSecondary }]}>{label.toUpperCase()}</Text>
      <Text style={[metric.medium, { color: valueColor }]}>{value}</Text>
      {supportingText ? (
        <Text style={[typos.bodySmall, { color: t.textSecondary }]}>{supportingText}</Text>
      ) : null}
    </PilssCard>
  );
}
