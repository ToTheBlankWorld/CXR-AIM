/**
 * PilssBars — port of PilssBars.kt: TopBar (title/subtitle/back/actions) and
 * SectionHeader (uppercase labelMedium with trailing slot).
 */
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { spacing } from '../tokens';
import { typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';
import { IconChevronLeft } from './PilssIcons';

interface TopBarProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  actions?: React.ReactNode;
}

export function PilssTopBar({ title, subtitle, showBack, onBack, actions }: TopBarProps) {
  const t = useTarisTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.topBar, { backgroundColor: t.background }]}>
      <View style={styles.topBarRow}>
        {showBack ? (
          <Pressable
            onPress={onBack}
            accessibilityLabel="Back"
            accessibilityRole="button"
            hitSlop={12}
            style={styles.backButton}
          >
            <IconChevronLeft size={24} color={t.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.backSpacer} />
        )}
        <View style={styles.titleBlock}>
          <Text style={[typos.titleLarge, { color: t.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[typos.labelSmall, { color: t.textSecondary }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={styles.actions}>{actions}</View>
      </View>
    </SafeAreaView>
  );
}

export function PilssSectionHeader({
  text,
  trailing,
  style,
}: {
  text: string;
  trailing?: React.ReactNode;
  style?: ViewStyle;
}) {
  const t = useTarisTheme();
  return (
    <View style={[styles.sectionHeader, style]}>
      <Text style={[typos.labelMedium, { color: t.textSecondary }]}>{text.toUpperCase()}</Text>
      {trailing}
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    // container matches the app background like the Compose top bar
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.screenPadding - 4,
    paddingVertical: spacing.sm,
    minHeight: 56,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({ android: { marginTop: 0 } }),
  },
  backSpacer: {
    width: 8,
  },
  titleBlock: {
    flex: 1,
    marginLeft: 4,
    gap: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
});
