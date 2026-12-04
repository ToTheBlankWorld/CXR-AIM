/**
 * PilssStates — port of PilssStates.kt: loading indicator, empty/error
 * typographic states, and skeleton rows. Polish: the skeletons get a
 * shimmering sweep instead of a plain opacity pulse.
 */
import React, { useEffect } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'react-native-linear-gradient';
import { motion, radii, spacing } from '../tokens';
import { dimens } from '../tokens';
import { typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';
import { PilssPrimaryButton } from './PilssButton';
export function PilssLoadingIndicator({ label, accent }: { label?: string; accent?: string }) {
  const t = useTarisTheme();
  return (
    <View style={styles.loadingWrap} accessibilityLabel={label ?? 'Loading'}>
      <View style={[styles.spinnerRing, { borderColor: accent ?? t.primary }]} />
      {label ? <Text style={[typos.bodyMedium, { color: t.textSecondary }]}>{label}</Text> : null}
    </View>
  );
}

export function PilssEmptyState({ title, message }: { title: string; message?: string }) {
  const t = useTarisTheme();
  return (
    <View style={styles.stateWrap}>
      <Text style={[typos.titleMedium, { color: t.textPrimary }]}>{title}</Text>
      {message ? <Text style={[typos.bodyMedium, { color: t.textSecondary }]}>{message}</Text> : null}
    </View>
  );
}

export function PilssErrorState({
  title,
  message,
  retryLabel,
  onRetry,
}: {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}) {
  const t = useTarisTheme();
  return (
    <View style={styles.stateWrap}>
      <Text style={[typos.titleMedium, { color: t.textPrimary }]}>{title ?? 'Something went wrong'}</Text>
      <Text style={[typos.bodyMedium, { color: t.textSecondary }]}>{message}</Text>
      {onRetry && retryLabel ? <PilssPrimaryButton label={retryLabel} onPress={onRetry} /> : null}
    </View>
  );
}

function SkeletonRow({ index }: { index: number }) {
  const t = useTarisTheme();
  const shimmer = useSharedValue(0);
  useEffect(() => {
    shimmer.value = withDelay(index * 90, withRepeat(withTiming(1, { duration: motion.SLOW * 2 }), -1, false));
    return () => {
      shimmer.value = 0;
    };
  }, [index, shimmer]);
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: -160 + shimmer.value * 340 }],
  }));
  return (
    <View style={[styles.skeletonRow, { backgroundColor: t.surfaceSecondary }]}>
      <View style={styles.clip}>
        <Animated.View style={[styles.skeletonSweep, sweep]}>
          <LinearGradient
            colors={[t.isDark ? 'rgba(224,133,96,0.10)' : 'rgba(0,51,102,0.08)', t.isDark ? 'rgba(224,133,96,0.02)' : 'rgba(0,51,102,0.02)', 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>
    </View>
  );
}

/** PilssSkeletonRows — 3 rows default, max 8. */
export function PilssSkeletonRows({ rows = 3 }: { rows?: number }) {
  const count = Math.min(Math.max(rows, 1), 8);
  return (
    <View style={styles.skeletonWrap}>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonRow key={i} index={i} />
      ))}
    </View>
  );
}

/** Local "spinner" — a thin arc ring matching Compose's CircularProgressIndicator. */
const styles = StyleSheet.create({
  loadingWrap: {
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  spinnerRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    borderTopColor: 'transparent',
  },
  stateWrap: {
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.xs,
  },
  skeletonWrap: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  skeletonRow: {
    height: dimens.skeletonRowHeight,
    borderRadius: radii.medium,
    overflow: 'hidden',
  },
  clip: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  skeletonSweep: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 160,
  },
});

export type ViewStyle2 = ViewStyle;
