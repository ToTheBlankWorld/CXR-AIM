/**
 * ProfileTab v2 — avatar identity header, modern detail rows, refresh/logout.
 */
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { UIAvatar, UIBadge, UIKeyRow, UIListItem, UIStatusPill } from '../../ui/index';
import { UIButton } from '../../ui/kit/Button';
import { cx, type } from '../../ui/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { container } from '../../services/container';
import { useApp } from '../../state/appState';

interface ProfileTabProps {
  onSignedOut: () => void;
}

export function ProfileTab({ onSignedOut }: ProfileTabProps) {
  const { user, authState, workstation, refreshWorkstation } = useApp();
  const [busy, setBusy] = useState<'refresh' | 'logout' | null>(null);

  const refresh = useCallback(async () => {
    const address = workstation.active;
    if (!address) return;
    setBusy('refresh');
    await container.auth.refreshCurrentUser(address);
    setBusy(null);
    await refreshWorkstation();
  }, [workstation.active, refreshWorkstation]);

  const logout = useCallback(async () => {
    const address = workstation.active;
    if (!address) return;
    setBusy('logout');
    await container.auth.logout(address);
    setBusy(null);
    onSignedOut();
  }, [workstation.active, onSignedOut]);

  const sessionStatus =
    authState === 'AUTHENTICATED' && user ? 'online' : authState === 'AUTHENTICATING' ? 'connecting' : 'pending';

  const t = useTarisTheme();

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <View className="rounded-3xl bg-surface border border-outline-soft p-5 flex-row items-center gap-4">
        <UIAvatar initials={(user?.username ?? '??').slice(0, 2)} size={56} />
        <View className="flex-1 gap-0.5 min-w-0">
          <Text className={cx(type.h3, 'text-text-hi')} numberOfLines={1}>
            {(user?.username ?? '…').toUpperCase()}
          </Text>
          <Text className={cx(type.subtitle, 'text-text-lo')} numberOfLines={1}>
            {user?.role ? user.role.raw.toUpperCase() : 'RESTRICTED (UNKNOWN ROLE)'}
          </Text>
        </View>
        <View className="flex-shrink-0">
          <UIBadge label={authState === 'AUTHENTICATED' ? 'auth ok' : 'pending'} tone={authState === 'AUTHENTICATED' ? 'online' : 'pending'} />
        </View>
      </View>

      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-6')}>Details</Text>
      <View className="rounded-3xl bg-surface border border-outline-soft p-4 gap-1">
        <UIKeyRow label="User" value={user?.username ?? '—'} />
        <UIKeyRow label="Role" value={user?.role?.raw ?? '—'} />
        <UIKeyRow label="Device" value={workstation.paired ? workstation.paired.deviceId.slice(0, 8) : '—'} mono />
        <UIKeyRow
          label="Workstation"
          value={workstation.active ? `${workstation.active.host}:${workstation.active.port}` : '—'}
          mono
        />
        <View className="pt-2">
          <UIStatusPill label="AUTH SESSION" status={sessionStatus as 'online' | 'connecting' | 'pending'} />
        </View>
        <Text className={cx(type.caption, 'text-text-lo mt-1')}>
          Authentication only. Live shooting session status is shown on the Live tab.
        </Text>
      </View>

      <View className="mt-6 gap-3">
        <UIButton title="REFRESH PROFILE" block icon="refresh" loading={busy === 'refresh'} onPress={refresh} />
        <UIButton title="LOGOUT" variant="outline" block icon="logout" loading={busy === 'logout'} onPress={logout} />
      </View>
      <Text className={cx(type.caption, 'text-text-lo text-center mt-4 px-6')}>
        Profile data comes from the workstation (/auth/me) — never from local storage. Logout keeps this
        device paired.
      </Text>
    </ScrollView>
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
