/**
 * LoginScreen v2 — workstation card as modern list item, gluestack-style
 * inputs, gradient CTA. All parity behaviors preserved (remember-me,
 * failure copy, gate, constraints).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  UIBadge,
  UIButton,
  UIEmptyState,
  UIInput,
  UIKeyRow,
  UIListItem,
  UIStatusPill,
} from '../ui/index';
import { cx, type } from '../ui/tokens';
import { motion } from '../design-system/tokens';
import { useTarisTheme } from '../design-system/ThemeProvider';
import { IconChevronLeft } from '../design-system/primitives/PilssIcons';
import { container } from '../services/container';
import { AuthManager, loginFailureMessage, LoginFailureKind } from '../services/authManager';
import { getPairedWorkstation, PairedWorkstation } from '../services/stores/pairingStore';
import { isRememberEnabled, loadRemembered } from '../services/stores/rememberMeStore';
import { ensureLocalNetworkAccess } from '../services/permissions';
import { workstationReachability, Reachability } from '../services/reachability';
import { useApp } from '../state/appState';
import { LocalNetworkDeniedNotice } from './ConnectScreen';

type ReachabilityState = 'NOT_CONFIGURED' | 'UNKNOWN' | 'CHECKING' | 'ONLINE' | 'OFFLINE';

const MAX_USERNAME = 64;
const MAX_PASSWORD = 128;

interface LoginScreenProps {
  onBack: () => void;
  onAuthenticated: () => void;
  onScanQr: () => void;
}

export function LoginScreen({ onBack, onAuthenticated, onScanQr }: LoginScreenProps) {
  const t = useTarisTheme();
  const insets = useSafeAreaInsets();
  const { workstation, refreshWorkstation } = useApp();
  const [paired, setPaired] = useState<PairedWorkstation | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<LoginFailureKind | null>(null);
  const [localDenied, setLocalDenied] = useState(false);
  const [reachability, setReachability] = useState<ReachabilityState>('UNKNOWN');

  useEffect(() => {
    void (async () => {
      await refreshWorkstation();
      setPaired(await getPairedWorkstation());
      const remembered = await loadRemembered();
      if (remembered) {
        setUsername(remembered.username);
        setRemember(true);
      }
      if (await isRememberEnabled()) {
        setRemember(true);
      }
    })();
  }, [refreshWorkstation]);

  useEffect(() => {
    let alive = true;
    const address = workstation.active;
    if (!address) {
      setReachability('NOT_CONFIGURED');
      return;
    }
    setReachability('CHECKING');
    void workstationReachability(address).then((r: Reachability) => {
      if (alive) setReachability(r);
    });
    return () => {
      alive = false;
    };
  }, [workstation.active]);

  const sanitizedUsername = useMemo(() => username.replace(/\s+/g, ''), [username]);
  const canSubmit = sanitizedUsername.length > 0 && password.length > 0 && !submitting;

  const signIn = useCallback(async () => {
    try {
      if (!canSubmit) return;
      const address = workstation.active;
      if (!address) return;
      setFailure(null);
      const granted = await ensureLocalNetworkAccess(address.host);
      setLocalDenied(!granted);
      if (!granted) return;
      setSubmitting(true);
      const result = await container.auth.login(address, sanitizedUsername, password, remember, (n) => {
        if (n.kind === 'success') {
          container.notifications.post('success', 'Login successful', `Welcome back, ${n.name}.`, 'LOGIN_SECURITY');
        }
      });
      setSubmitting(false);
      if (result.ok) {
        await refreshWorkstation();
        onAuthenticated();
      } else {
        setFailure(result.kind);
        container.notifications.post('error', 'Login failed', loginFailureMessage(result.kind), 'LOGIN_SECURITY');
      }
    } catch {
      setSubmitting(false);
    }
  }, [canSubmit, workstation.active, sanitizedUsername, password, remember, onAuthenticated, refreshWorkstation]);

  const reachDetail = () => {
    switch (reachability) {
      case 'NOT_CONFIGURED':
        return 'No workstation configured.';
      case 'UNKNOWN':
        return 'Reachability not verified.';
      case 'CHECKING':
        return 'Checking the workstation health endpoint…';
      case 'ONLINE':
        return 'Health endpoint reachable.';
      case 'OFFLINE':
        return 'Configured, but the health endpoint did not answer.';
    }
  };

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center gap-2 px-5 pt-2 pb-3">
        <Pressable onPress={onBack} accessibilityLabel="Back" hitSlop={12} className="w-10 h-10 rounded-2xl bg-surface-2 items-center justify-center">
          <IconChevronLeft size={22} color={t.textPrimary} />
        </Pressable>
        <View className="flex-1 gap-0.5">
          <Text className={cx(type.title, 'text-text-hi')}>Login</Text>
          <Text className={cx(type.micro, 'uppercase text-text-lo tracking-[1.2px]')}>TARIS Workstation</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 16 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* workstation card */}
        {workstation.active ? (
          <UIListItem
            icon="lan-check"
            iconTone={reachability === 'ONLINE' ? 'online' : reachability === 'OFFLINE' ? 'offline' : 'muted'}
            title={`${workstation.active.host}:${workstation.active.port}`}
            subtitle={reachDetail()}
            trailing={
              <UIBadge
                label={reachability === 'ONLINE' ? 'online' : reachability === 'CHECKING' ? 'checking' : reachability === 'OFFLINE' ? 'offline' : 'unknown'}
                tone={reachability === 'ONLINE' ? 'online' : reachability === 'OFFLINE' ? 'offline' : 'pending'}
              />
            }
          />
        ) : (
          <UIEmptyState icon="lan-disconnect" title="No workstation configured" message="Connect first — scan the workstation QR or add the server manually." />
        )}

        <View className="mt-3 rounded-3xl bg-surface border border-outline-soft p-4 gap-2">
          <UIKeyRow label="Login mode" value={paired ? 'QR paired device' : 'Manual workstation login'} />
          {paired ? (
            <View className="flex-row items-center justify-between">
              <UIBadge label="paired" tone="online" />
              <Text className={cx(type.caption, 'text-text-lo flex-1')} numberOfLines={1}>
                {`${paired.host}:${paired.port}`}
              </Text>
            </View>
          ) : (
            <View className="flex-row items-center justify-between gap-3">
              <Text className={cx(type.caption, 'text-text-lo flex-1')} numberOfLines={2}>
                QR pairing is optional for manual login.
              </Text>
              <UIButton title="PAIR WITH QR" size="sm" variant="soft" icon="qrcode-scan" onPress={onScanQr} />
            </View>
          )}
        </View>

        {/* credentials */}
        <View className="mt-6 gap-4">
          <UIInput
            label="Username"
            icon="account-outline"
            value={username}
            onChangeText={(v) => setUsername(v.replace(/\s+/g, '').slice(0, MAX_USERNAME))}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="ascii-capable"
            returnKeyType="next"
          />
          <UIInput
            label="Password"
            icon="lock-outline"
            value={password}
            onChangeText={(v) => setPassword(v.slice(0, MAX_PASSWORD))}
            secureToggle
            returnKeyType="done"
            onSubmitEditing={() => void signIn()}
          />

          <Pressable
            onPress={() => setRemember((v) => !v)}
            className="flex-row items-center gap-3 min-h-[44px]"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: remember }}
            accessibilityLabel="Remember me"
          >
            <View
              className="w-6 h-6 rounded-lg border-2 items-center justify-center"
              style={{
                borderColor: remember ? t.primary : t.textDisabled,
                backgroundColor: remember ? t.primary : 'transparent',
              }}
            >
              {remember ? <Text className="text-on-primary text-[14px] font-bold leading-[18px]">✓</Text> : null}
            </View>
            <Text className={cx(type.bodySm, 'text-text-hi')}>Remember me</Text>
          </Pressable>

          {failure ? (
            <Animated.View entering={FadeInDown.duration(motion.NORMAL)} className="flex-row items-center gap-2 rounded-2xl bg-offline-soft px-4 py-3">
              <Text className={cx(type.caption, 'text-offline flex-1')}>{loginFailureMessage(failure)}</Text>
            </Animated.View>
          ) : null}

          {localDenied ? <LocalNetworkDeniedNotice /> : null}

          <UIButton
            title="SIGN IN"
            size="lg"
            block
            icon="login"
            loading={submitting}
            loadingText="SIGNING IN…"
            disabled={!canSubmit}
            onPress={() => void signIn()}
          />
          <Text className={cx(type.caption, 'text-text-lo text-center px-6')}>
            Your credentials are sent only to the workstation above and are never stored on this device.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 20,
    paddingBottom: 40,
    maxWidth: 600,
    alignSelf: 'center',
    width: '100%',
  },
});
