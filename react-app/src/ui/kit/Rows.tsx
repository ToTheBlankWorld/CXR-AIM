/**
 * SwitchRow + ConfirmSheet — modern settings rows and a bottom sheet
 * (slide-up + scrim) replacing inline confirm cards.
 */
import React, { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { cx, type } from '../tokens';
import { motion } from '../../design-system/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons } from '../../design-system/primitives/PilssIcons';
import { UIButton } from './Button';

// ---------------------------------------------------------------------------
// SwitchRow
// ---------------------------------------------------------------------------

export function UISwitchRow({
  label,
  description,
  value,
  onValueChange,
  disabled,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const t = useTarisTheme();
  return (
    <View className="flex-row items-center justify-between py-1.5 min-h-[44px]">
      <View className="flex-1 pr-3 gap-0.5">
        <Text className={cx(type.body, 'text-text-hi')}>{label}</Text>
        {description ? <Text className={cx(type.caption, 'text-text-lo')}>{description}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: t.outline, true: t.primary }}
        thumbColor={value ? t.onPrimary : t.textSecondary}
        accessibilityLabel={label}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// ConfirmSheet — bottom sheet with scrim (replaces inline confirm cards)
// ---------------------------------------------------------------------------

export function UIConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTarisTheme();
  const progress = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, {
      duration: 240,
      easing: Easing.bezier(...motion.emphasized),
    });
  }, [visible, progress]);

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 320 }],
  }));

  return (
    <Modal transparent visible={visible} onRequestClose={onCancel} animationType="none" statusBarTranslucent>
      <View className="flex-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
        <Pressable className="flex-1" onPress={onCancel} />
        <Animated.View
          style={[sheetStyle]}
          className="rounded-t-3xl bg-surface border-t border-outline-soft p-6 pb-10 gap-3"
        >
          <View className="self-center w-10 h-1 rounded-full bg-outline mb-2" />
          <View className="flex-row items-center gap-2">
            {danger ? (
              <MaterialCommunityIcons name="shield-alert" size={22} color={t.statusColors.offline} />
            ) : (
              <MaterialCommunityIcons name="information" size={22} color={t.primary} />
            )}
            <Text className={cx(type.h3, 'text-text-hi flex-1')}>{title}</Text>
          </View>
          <Text className={cx(type.bodySm, 'text-text-lo')}>{message}</Text>
          <View className="flex-row gap-3 mt-2">
            <UIButton title="CANCEL" variant="outline" onPress={onCancel} className="flex-1" />
            <UIButton
              title={confirmLabel}
              variant={danger ? 'soft' : 'solid'}
              onPress={onConfirm}
              className="flex-1"
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
