/**
 * RootNavigator — port of PilssNavHost + StartupViewModel. Splash waits
 * 600ms, runs restore in parallel, then after 250ms navigates per the
 * destination matrix, popping the splash. Navigation transitions mirror
 * PilssMotion (slide + fade).
 */
import React, { useEffect, useRef, useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';
import { container } from '../services/container';
import { RestoreResult } from '../services/models';
import { getPairedWorkstation } from '../services/stores/pairingStore';
import { getManualWorkstation } from '../services/stores/workstationConfigStore';
import { useTarisTheme } from '../design-system/ThemeProvider';
import { SplashScreen } from '../screens/SplashScreen';
import { WelcomeScreen } from '../screens/WelcomeScreen';
import { ConnectScreen } from '../screens/ConnectScreen';
import { ScanQrScreen } from '../screens/ScanQrScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RevokedScreen } from '../screens/RevokedScreen';
import { AuthenticatedShell } from '../screens/shell/AuthenticatedShell';

export type RootStackParamList = {
  splash: undefined;
  welcome: undefined;
  connect: undefined;
  scan_qr: undefined;
  login: undefined;
  shell: undefined;
  device_revoked: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

async function computeStartupDestination(): Promise<
  'welcome' | 'connect' | 'login' | 'shell' | 'device_revoked'
> {
  const [paired, manual] = await Promise.all([getPairedWorkstation(), getManualWorkstation()]);
  const restore = await container.auth.restoreStartup();

  if (!paired && !manual) return 'welcome';

  if (!paired && manual) {
    switch (restore) {
      case 'AUTHENTICATED':
        return 'shell';
      case 'WORKSTATION_UNREACHABLE':
        return 'connect';
      case 'DEVICE_REVOKED':
        return 'device_revoked';
      default:
        return 'login';
    }
  }

  // paired
  switch (restore) {
    case 'AUTHENTICATED':
      return 'shell';
    case 'NO_SESSION':
    case 'SESSION_EXPIRED':
    case 'AUTH_ERROR':
      return 'login';
    case 'WORKSTATION_UNREACHABLE':
      return 'connect';
    case 'DEVICE_REVOKED':
      return 'device_revoked';
  }
}

export function RootNavigator() {
  const t = useTarisTheme();
  return (
    <NavigationContainer theme={navThemeFrom(t.isDark, t.background, t.textPrimary)}>
      <StartupRouter />
    </NavigationContainer>
  );
}

/**
 * Lives INSIDE the NavigationContainer so useNavigation() is valid when
 * the startup decision resolves (port of StartupViewModel: 600ms splash
 * hold → restore → 250ms → navigate, popping the splash).
 */
function StartupRouter() {
  const t = useTarisTheme();
  const nav = useTypedNav();
  const decidedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      await new Promise<void>((r) => setTimeout(r, 600)); // splash hold
      const destination = await computeStartupDestination();
      await new Promise<void>((r) => setTimeout(r, 250)); // settle delay
      if (!alive || decidedRef.current) return;
      decidedRef.current = true;
      nav.reset({
        index: 0,
        routes: [{ name: destination }],
      });
    };
    void run();
    return () => {
      alive = false;
    };
  }, [nav]);

  return (
    <Stack.Navigator
      initialRouteName="splash"
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        animationDuration: 280,
        contentStyle: { backgroundColor: t.background },
      }}
    >
      <Stack.Screen name="splash" component={SplashScreen} />
      <Stack.Screen
        name="welcome"
        component={WelcomeWrapper}
        options={{ animation: 'fade' }}
      />
      <Stack.Screen name="connect" component={ConnectWrapper} />
      <Stack.Screen name="scan_qr" component={ScanQrWrapper} />
      <Stack.Screen name="login" component={LoginWrapper} />
      <Stack.Screen name="shell" component={ShellWrapper} options={{ animation: 'fade' }} />
      <Stack.Screen name="device_revoked" component={RevokedWrapper} options={{ animation: 'fade' }} />
    </Stack.Navigator>
  );
}

// wrappers wire navigation callbacks (screens stay navigation-agnostic)

import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function useTypedNav(): Nav {
  return useNavigation<Nav>();
}

function WelcomeWrapper() {
  const nav = useTypedNav();
  return <WelcomeScreen onConnect={() => nav.navigate('connect')} />;
}

function ConnectWrapper() {
  const nav = useTypedNav();
  return (
    <ConnectScreen
      onBack={() => nav.goBack()}
      onScanQr={() => nav.navigate('scan_qr')}
      onContinueToLogin={() => nav.navigate('login')}
      onUnpaired={() => {
        // after unpair from the paired card, stay here (unpaired path renders)
      }}
    />
  );
}

function ScanQrWrapper() {
  const nav = useTypedNav();
  return <ScanQrScreen onBack={() => nav.goBack()} />;
}

function LoginWrapper() {
  const nav = useTypedNav();
  return (
    <LoginScreen
      onBack={() => nav.goBack()}
      onAuthenticated={() => nav.reset({ index: 0, routes: [{ name: 'shell' }] })}
      onScanQr={() => nav.navigate('scan_qr')}
    />
  );
}

function ShellWrapper() {
  const nav = useTypedNav();
  return (
    <AuthenticatedShell
      onSignedOut={() =>
        nav.reset({ index: 0, routes: [{ name: 'login' }] })
      }
      onDeviceRevoked={() =>
        nav.reset({ index: 0, routes: [{ name: 'device_revoked' }] })
      }
      onUnpaired={() =>
        nav.reset({ index: 0, routes: [{ name: 'welcome' }] })
      }
    />
  );
}

function RevokedWrapper() {
  const nav = useTypedNav();
  return (
    <RevokedScreen
      onReturnToConnect={() => nav.reset({ index: 0, routes: [{ name: 'welcome' }] })}
    />
  );
}

/** Map TarisTheme onto @react-navigation's Theme (colors only matter). */
function navThemeFrom(isDark: boolean, background: string, textPrimary: string) {
  return {
    dark: isDark,
    colors: {
      primary: textPrimary,
      background,
      card: background,
      text: textPrimary,
      border: background,
      notification: textPrimary,
    },
    fonts: {
      regular: { fontFamily: 'inter_regular', fontWeight: '400' as const },
      medium: { fontFamily: 'inter_medium', fontWeight: '500' as const },
      bold: { fontFamily: 'inter_bold', fontWeight: '700' as const },
      heavy: { fontFamily: 'inter_bold', fontWeight: '800' as const },
    },
  } as const;
}
