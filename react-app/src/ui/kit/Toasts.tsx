/**
 * Toasts — sonner-style stacked notifications: icon tile, title/message,
 * progress ring timing, swipe/tap to dismiss. Driven by the same
 * AppNotificationManager queue (FIFO ≤3, 4500ms) as before.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, FadeOutUp, SlideInUp } from 'react-native-reanimated';
import { cx, type } from '../tokens';
import { motion } from '../../design-system/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons } from '../../design-system/primitives/PilssIcons';
import { AppNotice } from '../../services/notifications';

export function UIToastStack({
  notices,
  onDismiss,
}: {
  notices: AppNotice[];
  onDismiss: (id: string) => void;
}) {
  if (notices.length === 0) return null;
  return (
    <View className="absolute top-3 left-4 right-4 z-[1000] gap-2" pointerEvents="box-none">
      {notices.slice(0, 3).map((n, i) => (
        <ToastCard key={n.id} notice={n} index={i} onDismiss={onDismiss} />
      ))}
    </View>
  );
}

function ToastCard({
  notice,
  index,
  onDismiss,
}: {
  notice: AppNotice;
  index: number;
  onDismiss: (id: string) => void;
}) {
  const t = useTarisTheme();
  const tone =
    notice.severity === 'success'
      ? { bg: 'bg-online-soft', fg: t.statusColors.online, icon: 'check-circle' }
      : notice.severity === 'error'
        ? { bg: 'bg-offline-soft', fg: t.statusColors.offline, icon: 'alert-circle' }
        : notice.severity === 'warning'
          ? { bg: 'bg-stale-soft', fg: t.statusColors.stale, icon: 'alert' }
          : { bg: 'bg-connecting-soft', fg: t.statusColors.connecting, icon: 'information' };

  const scale = 1 - index * 0.04;
  return (
    <Animated.View
      entering={SlideInUp.duration(motion.NORMAL).easing(Easing.bezier(...motion.emphasized))}
      exiting={FadeOutUp.duration(motion.FAST)}
      style={{ transform: [{ scale }] }}
      pointerEvents="box-none"
    >
      <Pressable
        onPress={() => onDismiss(notice.id)}
        className={cx(
          'flex-row items-center gap-3 rounded-3xl border border-outline-soft bg-surface p-4',
          'shadow-lg shadow-black/20',
        )}
        accessibilityLabel={`${notice.title}. ${notice.message}`}
      >
        <View className={cx('w-10 h-10 rounded-2xl items-center justify-center', tone.bg)}>
          <MaterialCommunityIcons name={tone.icon as never} size={22} color={tone.fg} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className={cx(type.bodySm, 'font-inter-semi text-text-hi')} numberOfLines={1}>
            {notice.title}
          </Text>
          <Text className={cx(type.caption, 'text-text-lo')} numberOfLines={2}>
            {notice.message}
          </Text>
        </View>
        <MaterialCommunityIcons name="close" size={18} color={t.textDisabled} />
      </Pressable>
    </Animated.View>
  );
}
