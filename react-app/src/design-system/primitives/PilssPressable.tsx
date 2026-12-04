/**
 * Pressable with springy press feedback (polish layer on top of the
 * Compose ripple feel). Per RN skill rules: Pressable + Reanimated,
 * animating only transform/opacity.
 */
import React from 'react';
import { Pressable, PressableProps, StyleProp, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { motion } from '../tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface Props extends PressableProps {
  scaleTo?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** disable the scale animation (e.g. full-width rows) */
  noScale?: boolean;
}

export function PilssPressable({ scaleTo = 0.97, children, style, noScale, onPressIn, onPressOut, ...rest }: Props) {
  const pressed = useSharedValue(0);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * (1 - scaleTo) }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        pressed.value = withSpring(1, motion.spring);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = withSpring(0, motion.spring);
        onPressOut?.(e);
      }}
      style={noScale ? style : [animStyle, style]}
    >
      {children as React.ReactNode}
    </AnimatedPressable>
  );
}

/** Accessibility-only wrapper: a non-interactive View container. */
export function PilssRow({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={style}>{children}</View>;
}
