/**
 * WelcomeScreen v2 — full-bleed gradient hero, brand logo in a glass card,
 * glowing gradient CTA. Same single-action parity.
 */
import React from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'react-native-linear-gradient';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UIButton } from '../ui/kit/Button';
import { cx, type } from '../ui/tokens';
import { motion } from '../design-system/tokens';
import { useTarisTheme } from '../design-system/ThemeProvider';

const artDark = require('../assets/taris_mainscreen_dark.jpg');
const artLight = require('../assets/taris_mainscreen_light.jpg');

export function WelcomeScreen({ onConnect }: { onConnect: () => void }) {
  const t = useTarisTheme();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-background">
      <LinearGradient
        colors={t.gradient.hero}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 16, paddingHorizontal: 20 },
        ]}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topSpacer} />
        <Animated.View entering={FadeInDown.duration(motion.SLOW)} style={styles.artWrap}>
          <View className="rounded-3xl overflow-hidden border border-outline-soft shadow-lg shadow-black/25 bg-surface">
            <Image
              source={t.isDark ? artDark : artLight}
              style={styles.art}
              resizeMode="contain"
              accessibilityLabel="TARIS — Target Alignment, Registration and Impact Scoring"
            />
          </View>
        </Animated.View>
        <View style={styles.bottomSpacer} />
        <Animated.View entering={FadeInDown.delay(100).duration(motion.NORMAL)} className="gap-4">
          <Text className={cx(type.caption, 'text-text-lo text-center')}>
            Target Alignment, Registration & Impact Scoring
          </Text>
          <UIButton title="CONNECT TO TARIS" size="lg" block icon="link-variant" onPress={onConnect} />
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
  },
  topSpacer: {
    flex: 1,
    minHeight: 80,
  },
  bottomSpacer: {
    flex: 1,
    minHeight: 64,
  },
  artWrap: {
    width: '72%',
    aspectRatio: 1.3,
    alignSelf: 'center',
  },
  art: {
    width: '100%',
    height: '100%',
  },
});
