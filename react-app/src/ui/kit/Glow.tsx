/**
 * Glow engine — the depth/interaction layer.
 *
 * GlowPressable: shape/border/background live on the OUTER container (which
 * clips via overflow-hidden), so outlines are always clean rounded rects.
 * The inner pressable is a transparent flex row that scales on press and
 * emits a light bloom from the exact touch point (transform/opacity only).
 *
 * PulsingDot: breathing halo for status dots.
 */
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { cx } from '../tokens';
import { motion } from '../../design-system/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';

const BLOOM = 190; // light-circle diameter

export interface GlowPressableProps {
  onPress?: () => void;
  disabled?: boolean;
  /** shape + sizing + border + background classes (rounded-*, h-*, border-*, bg-*) */
  containerClassName?: string;
  /** transparent flex-layout classes for the content row (flex-row, p-*, gap-*, h-full) */
  contentClassName?: string;
  /** light-bloom tint; defaults to theme-aware */
  bloomColor?: string;
  /** soft under-glow color while pressed */
  underGlowColor?: string;
  scaleTo?: number;
  children: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  testID?: string;
}

export function GlowPressable({
  onPress,
  disabled,
  containerClassName,
  contentClassName,
  bloomColor,
  underGlowColor,
  scaleTo = 0.97,
  children,
  accessibilityLabel,
  accessibilityRole,
  testID,
}: GlowPressableProps) {
  const t = useTarisTheme();
  const pressed = useSharedValue(0);
  const bloomOp = useSharedValue(0);
  const bloomScale = useSharedValue(0.25);
  const bloomX = useSharedValue(0);
  const bloomY = useSharedValue(0);

  const bloom = bloomColor ?? (t.isDark ? 'rgba(255,235,220,0.30)' : 'rgba(255,255,255,0.60)');
  const under = underGlowColor ?? (t.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,51,102,0.08)');

  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * (1 - scaleTo) }],
  }));

  const underStyle = useAnimatedStyle(() => ({
    opacity: pressed.value,
  }));

  const bloomStyle = useAnimatedStyle(() => ({
    opacity: bloomOp.value,
    transform: [
      { translateX: bloomX.value - BLOOM / 2 },
      { translateY: bloomY.value - BLOOM / 2 },
      { scale: bloomScale.value },
    ],
  }));

  return (
    <View className={cx('overflow-hidden', containerClassName)}>
      <AnimatedPressable
        disabled={disabled}
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole={accessibilityRole}
        testID={testID}
        onPressIn={(e) => {
          pressed.value = withSpring(1, motion.spring);
          const nx = e.nativeEvent.locationX;
          const ny = e.nativeEvent.locationY;
          if (typeof nx === 'number' && Number.isFinite(nx)) {
            bloomX.value = nx;
            bloomY.value = ny;
          }
          bloomScale.value = 0.2;
          bloomOp.value = 1;
          bloomScale.value = withSpring(1.15, { damping: 18, stiffness: 190 });
          bloomOp.value = withTiming(0, { duration: 550, easing: Easing.out(Easing.quad) });
        }}
        onPressOut={() => {
          pressed.value = withSpring(0, motion.spring);
          bloomOp.value = withTiming(0, { duration: 220 });
        }}
        // No `w-full` here: when the outer container hugs its content
        // (self-start / auto width), a percentage width on the child resolves
        // against the parent's *available* width instead of the measured one,
        // so the row ended up wider than the border box and got clipped —
        // labels sat flush against the right edge (devices REVOKE button).
        // Cross-axis stretch already fills the container in both the hug and
        // the block/flex-1 cases.
        className={cx('h-full', contentClassName)}
        style={scaleStyle}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: under }, underStyle]}
        />
        <Animated.View pointerEvents="none" style={[styles.bloom, { backgroundColor: bloom }, bloomStyle]} />
        {children}
      </AnimatedPressable>
    </View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// ---------------------------------------------------------------------------
// PulsingDot — breathing halo for status dots (badges, pills)
// ---------------------------------------------------------------------------

export function PulsingDot({
  color,
  size = 8,
  glow = true,
}: {
  color: string;
  size?: number;
  glow?: boolean;
}) {
  const pulse = useSharedValue(0);
  const t = useTarisTheme();
  const haloColor = t.isDark ? 'rgba(255,235,220,0.30)' : 'rgba(255,255,255,0.65)';

  useEffect(() => {
    const tick = () => {
      pulse.value = 0;
      pulse.value = withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) });
    };
    tick();
    const id = setInterval(tick, 1800);
    return () => clearInterval(id);
  }, [pulse]);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: glow ? 0.9 - pulse.value * 0.75 : 0,
    transform: [{ scale: 1 + pulse.value * 1.1 }],
  }));

  return (
    <View style={{ width: size * 2.4, height: size * 2.4, alignItems: 'center', justifyContent: 'center' }}>
      {glow ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              width: size * 2.2,
              height: size * 2.2,
              borderRadius: size * 1.1,
              backgroundColor: haloColor,
            },
            haloStyle,
          ]}
        />
      ) : null}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

const styles = StyleSheet.create({
  bloom: {
    position: 'absolute',
    width: BLOOM,
    height: BLOOM,
    borderRadius: BLOOM / 2,
  },
});
