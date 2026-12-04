/**
 * Taris — PILSS / GREYHOUNDS AIM TRAINING. React Native client.
 * Root: ThemeProvider (NativeWind vars) → AppProvider → NoticesProvider →
 * RootNavigator, with the stacked UIToastHost above everything.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from './design-system/ThemeProvider';
import { container } from './services/container';
import { AppProvider, NoticesProvider, useAppLifecycleBridge, useNotices } from './state/appState';
import { RootNavigator } from './navigation/RootNavigator';
import { UIToastStack } from './ui/kit/Toasts';

function UIToastHost() {
  const { notices, dismiss } = useNotices();
  return <UIToastStack notices={notices} onDismiss={dismiss} />;
}

function Root() {
  useAppLifecycleBridge();
  return (
    <View style={styles.fill}>
      <RootNavigator />
      <UIToastHost />
    </View>
  );
}

export default function App() {
  useEffect(() => {
    container.init();
  }, []);
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppProvider>
            <NoticesProvider>
              <Root />
            </NoticesProvider>
          </AppProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
