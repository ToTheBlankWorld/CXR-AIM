/**
 * PilssStatus — port of PilssStatus.kt: status dot + label with the
 * "always color + text" accessibility rule, plus the pill ConnectionBadge
 * and full-width StatusRow.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { motion } from '../tokens';
import { dimens, radii, spacing } from '../tokens';
import { typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';

/** Mirror of the Kotlin PilssStatus enum. */
export type PilssStatus = 'ONLINE' | 'CONNECTING' | 'OFFLINE' | 'WARNING' | 'PENDING';

function mapStatusColor(t: ReturnType<typeof useTarisTheme>, status: PilssStatus): string {
  switch (status) {
    case 'ONLINE':
      return t.statusColors.online;
    case 'CONNECTING':
      return t.statusColors.connecting;
    case 'OFFLINE':
      return t.statusColors.offline;
    case 'WARNING':
      return t.statusColors.stale;
    default:
      return t.statusColors.unavailable;
  }
}

interface IndicatorProps {
  label: string;
  status: PilssStatus;
  large?: boolean;
}

/** PilssStatusIndicator — e.g. renders "CONNECTION online". */
export function PilssStatusIndicator({ label, status, large }: IndicatorProps) {
  const t = useTarisTheme();
  const color = mapStatusColor(t, status);
  const pulsing = status === 'ONLINE' || status === 'CONNECTING';
  const dotStyle = useAnimatedStyle(() => ({
    opacity: pulsing
      ? withRepeat(withSequence(withTiming(1, { duration: motion.SLOW }), withTiming(0.45, { duration: motion.SLOW })), -1, true)
      : 1,
  }));
  return (
    <View style={styles.row} accessibilityLabel={`${label}: ${status.toLowerCase()}`}>
      <Animated.View
        style={[
          styles.dot,
          large && styles.dotLarge,
          { backgroundColor: color },
          pulsing && dotStyle,
        ]}
      />
      <Text style={[typos.labelLarge, { color: t.textPrimary }]}>
        {label} {status.toLowerCase()}
      </Text>
    </View>
  );
}

interface BadgeProps {
  text: string;
  status: PilssStatus;
}

/** PilssConnectionBadge — pill with status dot (used e.g. "Developer access"). */
export function PilssConnectionBadge({ text, status }: BadgeProps) {
  const t = useTarisTheme();
  return (
    <View style={[styles.badge, { backgroundColor: t.surfaceSecondary }]}>
      <View style={[styles.dot, { backgroundColor: mapStatusColor(t, status) }]} />
      <Text style={[typos.labelSmall, { color: t.textSecondary }]}>{text}</Text>
    </View>
  );
}

/** PilssStatusRow — full-width indicator row. */
export function PilssStatusRow({ label, status }: { label: string; status: PilssStatus }) {
  return (
    <View style={styles.rowWrap}>
      <PilssStatusIndicator label={label} status={status} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowWrap: {
    alignSelf: 'stretch',
  },
  dot: {
    width: dimens.statusDot,
    height: dimens.statusDot,
    borderRadius: dimens.statusDot / 2,
  },
  dotLarge: {
    width: dimens.statusDotLarge,
    height: dimens.statusDotLarge,
    borderRadius: dimens.statusDotLarge / 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignSelf: 'flex-start',
  },
});
