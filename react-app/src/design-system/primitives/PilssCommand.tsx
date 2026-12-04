/**
 * PilssCommandComponents — port of PilssCommandComponents.kt:
 * CommandHeader, RealtimeStatusBadge (literal status labels),
 * AnimatedCounter (animated value), SkeletonRows live in PilssStates.
 */
import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { motion, radii, spacing } from '../tokens';
import { metric, typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';

/** RealtimeState mirrors the Kotlin client state machine. */
export type RealtimeState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'AUTH_FAILED'
  | 'FORBIDDEN'
  | 'DEVICE_REVOKED'
  | 'SERVER_UNAVAILABLE'
  | 'CLOSED';

/** presentRealtimeState — the exact literal labels from the Compose app. */
export function presentRealtimeState(state: RealtimeState): { label: string; online: boolean; pending: boolean } {
  switch (state) {
    case 'CONNECTED':
      return { label: 'live', online: true, pending: false };
    case 'CONNECTING':
      return { label: 'connecting', online: false, pending: true };
    case 'RECONNECTING':
      return { label: 'reconnecting', online: false, pending: true };
    case 'DISCONNECTED':
      return { label: 'offline', online: false, pending: true };
    case 'AUTH_FAILED':
      return { label: 'auth failed', online: false, pending: false };
    case 'FORBIDDEN':
      return { label: 'access restricted', online: false, pending: false };
    case 'DEVICE_REVOKED':
      return { label: 'device revoked', online: false, pending: false };
    case 'SERVER_UNAVAILABLE':
      return { label: 'server unavailable', online: false, pending: true };
    case 'CLOSED':
      return { label: 'closed', online: false, pending: false };
  }
}

/** RealtimeStatusBadge — chip, 6dp dot, semantic color. */
export function RealtimeStatusBadge({ state }: { state: RealtimeState }) {
  const t = useTarisTheme();
  const { label } = presentRealtimeState(state);
  const color =
    state === 'CONNECTED'
      ? t.statusColors.online
      : state === 'AUTH_FAILED' || state === 'FORBIDDEN' || state === 'DEVICE_REVOKED' || state === 'CLOSED'
        ? t.statusColors.error
        : t.statusColors.connecting;
  return (
    <View style={[styles.badge, { backgroundColor: t.surfaceSecondary }]} accessibilityLabel={`Realtime status: ${label}`}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[typos.labelSmall, { color: t.textSecondary }]}>{label}</Text>
    </View>
  );
}

/** PilssCommandHeader — title/subtitle left, dot + uppercase status right. */
export function PilssCommandHeader({
  title,
  subtitle,
  statusText,
  statusOnline,
}: {
  title: string;
  subtitle?: string;
  statusText: string;
  statusOnline: boolean;
}) {
  const t = useTarisTheme();
  return (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        <Text style={[typos.titleLarge, { color: t.textPrimary }]}>{title}</Text>
        {subtitle ? <Text style={[typos.labelSmall, { color: t.textSecondary }]}>{subtitle}</Text> : null}
      </View>
      <View style={styles.headerStatus} accessibilityLabel={subtitle ? `${subtitle}: ${statusText}` : statusText}>
        <View style={[styles.dotLarge, { backgroundColor: statusOnline ? t.statusColors.online : t.statusColors.offline }]} />
        <Text style={[typos.labelLarge, { color: t.textPrimary }]}>{statusText.toUpperCase()}</Text>
      </View>
    </View>
  );
}

/**
 * AnimatedCounter — animates the integer with a soft slide-up on change
 * (upgrade over Compose's animateIntAsState; same 280ms feel).
 */
export function AnimatedCounter({ value, style }: { value: number; style?: 'large' | 'medium' }) {
  const t = useTarisTheme();
  const prev = useRef(value);
  useEffect(() => {
    prev.current = value;
  }, [value]);
  return (
    <Animated.View key={value} entering={FadeInDown.duration(motion.NORMAL).easing(Easing.bezier(...motion.emphasized))}>
      <Text style={[style === 'large' ? metric.large : metric.medium, { color: t.primary }]} accessibilityLabel={`Count: ${value}`}>
        {value}
      </Text>
    </Animated.View>
  );
}

/** Small fade-in-up helper for section content (mirrors contentFadeIn). */
export function ContentEnter({ children, delay = 0, style }: { children: React.ReactNode; delay?: number; style?: object }) {
  return (
    <Animated.View
      style={style}
      entering={FadeInUp.duration(motion.NORMAL).delay(delay).easing(Easing.bezier(...motion.emphasized))}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    borderRadius: radii.chip,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotLarge: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerLeft: {
    flexShrink: 1,
    gap: 2,
  },
  headerStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: 2,
  },
});
