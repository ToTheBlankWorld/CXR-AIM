/**
 * AuthenticatedShell v2 — glass-gradient header with role avatar, and a
 * floating pill bottom bar (rounded-full, shadow, springy indicator).
 * Guards + tab routing unchanged from the parity build.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import {
  IconAudit,
  IconBrightness,
  IconDarkMode,
  IconDevices,
  IconGps,
  IconHistory,
  IconHome,
  IconLightMode,
  IconPerson,
  IconSettings,
  IconTools,
} from '../../design-system/primitives/PilssIcons';
import { motion } from '../../design-system/tokens';
import { useTheme, useTarisTheme } from '../../design-system/ThemeProvider';
import { UserRole } from '../../services/models';
import { getPairedWorkstation } from '../../services/stores/pairingStore';
import { Haptics } from '../../services/native';
import { useApp } from '../../state/appState';
import { cx, type } from '../../ui/tokens';
import { UIAvatar } from '../../ui/kit/Surfaces';
import { SessionProvider } from '../../state/appState';
import { HomeTab } from '../tabs/HomeTab';
import { LiveSessionTab } from '../tabs/LiveSessionTab';
import { HistoryTab } from '../tabs/HistoryTab';
import { DevicesTab } from '../tabs/DevicesTab';
import { AuditTab } from '../tabs/AuditTab';
import { DiagnosticsTab } from '../tabs/DiagnosticsTab';
import { ProfileTab } from '../tabs/ProfileTab';
import { SettingsTab } from '../tabs/SettingsTab';
import { shellShouldLeaveForUnpaired } from '../../services/shellGuards';

type TabKey = 'HOME' | 'LIVE' | 'HISTORY' | 'TOOLS' | 'DEVICES' | 'AUDIT' | 'PROFILE' | 'SETTINGS';

interface ShellTabDef {
  key: TabKey;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
}

const BASE_TABS: ShellTabDef[] = [
  { key: 'HOME', label: 'Home', Icon: IconHome },
  { key: 'LIVE', label: 'Live', Icon: IconGps },
  { key: 'PROFILE', label: 'Profile', Icon: IconPerson },
  { key: 'SETTINGS', label: 'Settings', Icon: IconSettings },
];

const HISTORY_TAB: ShellTabDef = { key: 'HISTORY', label: 'History', Icon: IconHistory };
const TOOLS_TAB: ShellTabDef = { key: 'TOOLS', label: 'Tools', Icon: IconTools };
const DEVICES_TAB: ShellTabDef = { key: 'DEVICES', label: 'Devices', Icon: IconDevices };
const AUDIT_TAB: ShellTabDef = { key: 'AUDIT', label: 'Audit', Icon: IconAudit };

function tabsForRole(role: UserRole | null): ShellTabDef[] {
  const tabs = [...BASE_TABS];
  if (role?.raw === 'shooter' || role?.raw === 'instructor') {
    tabs.splice(2, 0, HISTORY_TAB);
  } else if (role?.raw === 'technician') {
    tabs.splice(2, 0, TOOLS_TAB);
  } else if (role?.raw === 'developer') {
    tabs.splice(2, 0, DEVICES_TAB);
    tabs.splice(3, 0, AUDIT_TAB);
  }
  return tabs;
}

interface ShellProps {
  onSignedOut: () => void;
  onDeviceRevoked: () => void;
  onUnpaired: () => void;
}

export function AuthenticatedShell({ onSignedOut, onDeviceRevoked, onUnpaired }: ShellProps) {
  const t = useTarisTheme();
  const { theme, mode, cycle } = useTheme();
  const { authState, user, loginMode } = useApp();
  const [selected, setSelected] = useState<TabKey>('HOME');

  const role = user?.role ?? null;
  const tabs = useMemo(() => tabsForRole(role), [role]);

  useEffect(() => {
    if (authState === 'LOGGED_OUT' || authState === 'SESSION_EXPIRED') {
      onSignedOut();
      return;
    }
    if (authState === 'DEVICE_REVOKED') {
      Haptics.reject();
      onDeviceRevoked();
    }
  }, [authState, onSignedOut, onDeviceRevoked]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const leave = await shellShouldLeaveForUnpaired(loginMode, authState);
      const paired = await getPairedWorkstation();
      if (!alive) return;
      if (leave && authState === 'AUTHENTICATED') {
        onUnpaired();
      }
    })();
    return () => {
      alive = false;
    };
  }, [loginMode, authState, onUnpaired]);

  const ThemeIcon = mode === 'system' ? IconBrightness : mode === 'light' ? IconLightMode : IconDarkMode;
  const roleInitials = (user?.username ?? '??').slice(0, 2);

  const renderTab = useCallback(() => {
    const switchIfPresent = (key: TabKey) => () => {
      if (tabs.some((tab) => tab.key === key)) {
        setSelected(key);
      }
    };
    switch (selected) {
      case 'HOME':
        return (
          <HomeTab
            onOpenLive={() => setSelected('LIVE')}
            onOpenHistory={switchIfPresent('HISTORY')}
            onOpenTools={switchIfPresent('TOOLS')}
            onOpenDevices={switchIfPresent('DEVICES')}
            onOpenAudit={switchIfPresent('AUDIT')}
            onOpenProfile={() => setSelected('PROFILE')}
          />
        );
      case 'LIVE':
        return <LiveSessionTab />;
      case 'HISTORY':
        return <HistoryTab />;
      case 'TOOLS':
        return <DiagnosticsTab />;
      case 'DEVICES':
        return <DevicesTab />;
      case 'AUDIT':
        return <AuditTab />;
      case 'PROFILE':
        return <ProfileTab onSignedOut={() => onSignedOut()} />;
      case 'SETTINGS':
        return <SettingsTab onUnpairConfirmed={() => { void onUnpaired(); }} />;
    }
  }, [selected, onUnpaired, onSignedOut, tabs]);

  return (
    <View className="flex-1 bg-background">
      <SafeAreaView edges={['top', 'bottom']} className="flex-1">
        {/* header */}
        <View className="flex-row items-center gap-3 px-5 pt-2 pb-3">
          <UIAvatar initials={roleInitials} size={42} />
          <View className="flex-1 gap-0.5">
            <Text className={cx(type.title, 'text-text-hi')}>
              {tabs.find((tab) => tab.key === selected)?.label}
            </Text>
            <Text className={cx(type.micro, 'uppercase text-text-lo tracking-[1.2px]')}>
              {`TARIS · ${role?.raw?.toUpperCase() ?? 'RESTRICTED'}`}
            </Text>
          </View>
          <Pressable
            onPress={cycle}
            accessibilityLabel={`Appearance: ${theme.mode}. Tap to change.`}
            accessibilityRole="button"
            hitSlop={10}
            className="w-10 h-10 rounded-2xl bg-primary-soft items-center justify-center"
          >
            <ThemeIcon size={20} color={t.primary} />
          </Pressable>
        </View>

        <View className="flex-1">
          <SessionProvider>{renderTab()}</SessionProvider>
        </View>

        <FloatingBottomBar tabs={tabs} selected={selected} onSelect={setSelected} />
      </SafeAreaView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// FloatingBottomBar — rounded-full floating pill w/ springy indicator
// ---------------------------------------------------------------------------

function FloatingBottomBar({
  tabs,
  selected,
  onSelect,
}: {
  tabs: ShellTabDef[];
  selected: TabKey;
  onSelect: (key: TabKey) => void;
}) {
  const t = useTarisTheme();
  const index = Math.max(0, tabs.findIndex((tab) => tab.key === selected));
  const indicator = useSharedValue(index);

  useEffect(() => {
    indicator.value = withSpring(tabs.findIndex((tab) => tab.key === selected), motion.snapSpring);
  }, [selected, tabs, indicator]);

  const tabWidth = 100 / tabs.length;
  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${indicator.value * 100}%` }],
    width: `${tabWidth}%`,
  }));

  return (
    <View className="px-4 pb-3 pt-1 bg-background">
      <View
        className="rounded-full bg-surface-3 border border-outline-soft px-1.5 py-1.5 flex-row"
        style={{ shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 10 }}
      >
        <Animated.View
          pointerEvents="none"
          className="absolute top-1.5 bottom-1.5 left-1.5"
          style={[indicatorStyle]}
        >
          <View
            className="flex-1 rounded-full mx-1"
            style={{ backgroundColor: t.isDark ? 'rgba(224,133,96,0.18)' : 'rgba(0,51,102,0.12)' }}
          />
        </Animated.View>
        {tabs.map((tab) => {
          const isSelected = tab.key === selected;
          const Icon = tab.Icon;
          return (
            <Pressable
              key={tab.key}
              onPress={() => onSelect(tab.key)}
              accessibilityLabel={`${tab.label}, ${isSelected ? 'selected' : 'not selected'}`}
              accessibilityRole="tab"
              className="flex-1 items-center justify-center gap-0.5 py-2"
            >
              <TabIcon isActive={isSelected}>
                <Icon size={22} color={isSelected ? t.primary : t.textSecondary} />
              </TabIcon>
              <Text
                className={cx(type.micro, isSelected ? 'text-primary font-inter-semi' : 'text-text-lo')}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function TabIcon({ isActive, children }: { isActive: boolean; children: React.ReactNode }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    scale.value = withTiming(isActive ? 1.12 : 1, { duration: motion.NORMAL, easing: Easing.bezier(...motion.standard) });
  }, [isActive, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
