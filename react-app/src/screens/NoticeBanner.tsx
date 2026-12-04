/**
 * NoticeBanner — port of ui/notify/NoticeBanner.kt: hosted once above the
 * navigator, slides in from the top, tap-to-dismiss, severity icons.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, SlideInUp, FadeOutUp } from 'react-native-reanimated';
import { IconCheckCircle, IconError, IconInfo, IconWarning } from '../design-system/primitives/PilssIcons';
import { motion, radii, spacing } from '../design-system/tokens';
import { typos } from '../design-system/typography';
import { useTarisTheme } from '../design-system/ThemeProvider';
import { AppNotice } from '../services/notifications';

export function NoticeBanner({ notices, onDismiss }: { notices: AppNotice[]; onDismiss: (id: string) => void }) {
  const t = useTarisTheme();
  if (notices.length === 0) return null;
  const notice = notices[0]; // the queue is FIFO — show the most recent first
  const { severity, title, message, id } = notice;
  const color = severity === 'success' ? t.statusColors.online : severity === 'error' ? t.semantic.error : severity === 'warning' ? t.semantic.warning : t.primary;
  return (
    <Animated.View
      key={id}
      entering={SlideInUp.duration(motion.NORMAL).easing(Easing.bezier(...motion.emphasized))}
      exiting={FadeOutUp.duration(motion.FAST)}
      style={styles.host}
      pointerEvents="box-none"
    >
      <Pressable onPress={() => onDismiss(id)} accessibilityLabel={`${title}. ${message}`}>
        <View style={[styles.card, { backgroundColor: t.surfaceContainerHigh, borderColor: t.outlineVariant }]}>
          <View style={styles.iconWrap}>
            {severity === 'success' ? <IconCheckCircle size={24} color={t.statusColors.online} /> : null}
            {severity === 'error' ? <IconError size={24} color={t.semantic.error} /> : null}
            {severity === 'warning' ? <IconWarning size={24} color={t.semantic.warning} /> : null}
            {severity === 'info' ? <IconInfo size={24} color={t.primary} /> : null}
          </View>
          <View style={styles.textWrap}>
            <Text style={[typos.titleSmall, { color: t.textPrimary }]}>{title}</Text>
            <Text style={[typos.bodySmall, { color: t.textSecondary }]}>{message}</Text>
          </View>
        </View>
      </Pressable>
      {notices.length > 1 ? (
        <View style={[styles.moreChip, { backgroundColor: t.surfaceContainerHigh, borderColor: t.outlineVariant }]}>
          <Text style={[typos.labelSmall, { color: t.textSecondary }]}>+{notices.length - 1} more</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 8,
    left: spacing.screenPadding,
    right: spacing.screenPadding,
    zIndex: 1000,
    elevation: 1000,
  },
  card: {
    flexDirection: 'row',
    gap: spacing.md,
    borderRadius: radii.medium,
    borderWidth: 1,
    padding: spacing.cardPadding,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    shadowColor: '#000000',
    elevation: 4,
  },
  iconWrap: {
    paddingTop: 2,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  moreChip: {
    alignSelf: 'center',
    marginTop: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
});
