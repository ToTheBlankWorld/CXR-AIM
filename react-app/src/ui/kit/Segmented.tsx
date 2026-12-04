/**
 * Segmented — gluestack-style segmented control with a sliding pill
 * indicator (Reanimated spring), used for the theme selector.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { cx, type } from '../tokens';
import { motion } from '../../design-system/tokens';

interface Option<T extends string> {
  value: T;
  label: string;
}

export function UISegmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const pos = useSharedValue(index);

  const onChangeValue = (v: T, i: number) => {
    pos.value = withSpring(i, motion.snapSpring);
    onChange(v);
  };
  if (pos.value !== index) {
    pos.value = index; // external value change (e.g. restore)
  }

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${pos.value * 100}%` }],
  }));

  return (
    <View
      className={cx('flex-row rounded-2xl bg-surface-2 border border-outline-soft p-1', className)}
      accessibilityRole="radiogroup"
    >
      <Animated.View
        pointerEvents="none"
        className="absolute top-1 bottom-1 left-1 rounded-xl bg-primary"
        style={[indicatorStyle, { width: `${100 / options.length}%` }]}
      />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChangeValue(o.value, options.findIndex((x) => x.value === o.value))}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            className="flex-1 items-center justify-center py-2.5"
          >
            <Text className={cx(type.label, active ? 'text-on-primary' : 'text-text-lo')}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
