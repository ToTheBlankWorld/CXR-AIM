/**
 * SplashScreen — brand artwork + "INITIALIZING SYSTEM". The restore
 * decision matrix lives in the navigation (StartupViewModel port).
 */
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { spacing } from '../design-system';
import { typos } from '../design-system/typography';
import { useTarisTheme } from '../design-system/ThemeProvider';

const artDark = require('../assets/taris_mainscreen_dark.jpg');
const artLight = require('../assets/taris_mainscreen_light.jpg');

export function SplashScreen() {
  const t = useTarisTheme();
  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <Animated.View
        entering={ZoomIn.duration(420).easing(Easing.bezier(...[0.2, 0, 0, 1] as const))}
        style={styles.artWrap}
      >
        <Image
          source={t.isDark ? artDark : artLight}
          style={styles.art}
          resizeMode="contain"
          accessibilityLabel="TARIS — Target Alignment, Registration and Impact Scoring"
        />
      </Animated.View>
      <Animated.Text
        entering={FadeInDown.delay(120).duration(280)}
        style={[typos.labelSmall, styles.caption, { color: t.textSecondary }]}
      >
        INITIALIZING SYSTEM
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  artWrap: {
    width: '68%',
    aspectRatio: 1.3,
  },
  art: {
    width: '100%',
    height: '100%',
  },
  caption: {
    marginTop: spacing.lg,
    letterSpacing: 2.2,
  },
});
