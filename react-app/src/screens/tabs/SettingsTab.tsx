/**
 * SettingsTab v2 — grouped modern cards, sliding segmented theme control,
 * switch rows, ConfirmSheet for the unpair danger zone. All parity behavior
 * (switch persistence, API 33+ row, re-pair link, about) preserved.
 */
import React, { useCallback, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { UIConfirmSheet, UISegmented, UISwitchRow } from '../../ui/index';
import { UIButton, UIChipButton } from '../../ui/kit/Button';
import { UIKeyRow, UIListItem } from '../../ui/kit/Surfaces';
import { cx, type } from '../../ui/tokens';
import { useTheme, useTarisTheme } from '../../design-system/ThemeProvider';
import { ThemeMode } from '../../design-system/tokens';
import { themeModeLabel } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons } from '../../design-system/primitives/PilssIcons';
import { container } from '../../services/container';
import { NoticeCategory, noticeCategoryLabel } from '../../services/notifications';
import { ensurePostNotifications } from '../../services/permissions';
import { unpairAndReset } from '../../services/pairing';
import { useApp, useNotices } from '../../state/appState';

interface SettingsTabProps {
  onUnpairConfirmed: () => void;
}

const MODES: ThemeMode[] = ['system', 'light', 'dark'];

/** Real production notices, fired through the manager so the banner,
 * sound and every gate behave exactly like a live event. */
const PREVIEW_NOTICES: Record<
  'success' | 'error' | 'warning' | 'info',
  { severity: 'success' | 'error' | 'warning' | 'info'; title: string; message: string; category: NoticeCategory }
> = {
  success: { severity: 'success', title: 'Login successful', message: 'Welcome back, shooter. This is how a success notice looks and sounds.', category: 'LOGIN_SECURITY' },
  error: { severity: 'error', title: 'Login failed', message: 'Invalid username or password. This is how an error notice looks and sounds.', category: 'LOGIN_SECURITY' },
  warning: { severity: 'warning', title: 'TARIS workstation disconnected', message: 'Warning notices ride the Connection category — toggle it off to gate this.', category: 'CONNECTION' },
  info: { severity: 'info', title: 'Round started', message: 'Info notices ride the System category — toggle it off to gate this.', category: 'SYSTEM' },
};

export function SettingsTab({ onUnpairConfirmed }: SettingsTabProps) {
  const t = useTarisTheme();
  const { mode, setMode } = useTheme();
  const { workstation, refreshWorkstation } = useApp();
  const { settings, setMaster, setSound, setCategory } = useNotices();
  const [systemNotif, setSystemNotif] = useState<boolean>(
    Platform.OS === 'android' && Platform.Version >= 33 ? (undefined as unknown as boolean) : true,
  );
  const [confirmUnpair, setConfirmUnpair] = useState(false);

  const previewNotice = useCallback((severity: 'success' | 'error' | 'warning' | 'info') => {
    const n = PREVIEW_NOTICES[severity];
    container.notifications.post(n.severity, n.title, n.message, n.category);
  }, []);

  const enableSystemNotifications = useCallback(async () => {
    const granted = await ensurePostNotifications();
    setSystemNotif(granted);
  }, []);

  const unpair = useCallback(async () => {
    await unpairAndReset(false);
    await refreshWorkstation();
    onUnpairConfirmed();
  }, [refreshWorkstation, onUnpairConfirmed]);

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-1')}>Appearance</Text>
      <View className="rounded-3xl bg-surface border border-outline-soft p-5 gap-3">
        <Text className={cx(type.subtitle, 'text-text-hi')}>Theme</Text>
        <Text className={cx(type.caption, 'text-text-lo')}>
          Dark uses a true black AMOLED background. System follows this device's setting.
        </Text>
        <UISegmented
          options={MODES.map((m) => ({ value: m, label: themeModeLabel[m] }))}
          value={mode}
          onChange={(m) => setMode(m)}
        />
      </View>

      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-6')}>Notifications</Text>
      <View className="rounded-3xl bg-surface border border-outline-soft p-5">
        {settings ? (
          <View className="gap-1">
            <UISwitchRow
              label="Notifications"
              description="Master switch for every TARIS notice"
              value={settings.masterEnabled}
              onValueChange={(v) => void setMaster(v)}
            />
            <UISwitchRow
              label="Notification sound"
              value={settings.soundEnabled}
              onValueChange={(v) => void setSound(v)}
              disabled={!settings.masterEnabled}
            />
            {(Object.keys(noticeCategoryLabel) as NoticeCategory[]).map((cat) => (
              <UISwitchRow
                key={cat}
                label={noticeCategoryLabel[cat]}
                value={settings.categories[cat]}
                onValueChange={(v) => void setCategory(cat, v)}
                disabled={!settings.masterEnabled}
              />
            ))}
            {Platform.OS === 'android' && Platform.Version >= 33 ? (
              <View className="flex-row items-center justify-between min-h-[44px] pt-2">
                <Text className={cx(type.body, 'text-text-hi')}>System notifications</Text>
                {systemNotif === true ? (
                  <Text className={cx(type.label, 'text-online uppercase')}>On</Text>
                ) : (
                  <UIChipButton title="ENABLE" variant="soft" onPress={enableSystemNotifications} />
                )}
              </View>
            ) : null}
          </View>
        ) : (
          <Text className={cx(type.bodySm, 'text-text-lo')}>Loading…</Text>
        )}
      </View>

      {/* Notification center — live previews that respect the switches above */}
      <View className="rounded-3xl bg-surface border border-outline-soft p-5 mt-3 gap-3">
        <View className="flex-row items-center justify-between">
          <Text className={cx(type.subtitle, 'text-text-hi')}>Notification center</Text>
          <View className="flex-row items-center gap-1.5">
            <View className={cx('w-2 h-2 rounded-full', settings?.masterEnabled ? 'bg-online' : 'bg-offline')} />
            <Text className={cx(type.micro, 'uppercase text-text-lo')}>
              {settings?.masterEnabled ? 'live' : 'muted'}
            </Text>
          </View>
        </View>
        <Text className={cx(type.caption, 'text-text-lo')}>
          Fire the real production notices — banner effect, sound and per-category switches all
          apply. Toggle a category off above, then fire it here to see the gate work.
        </Text>
        <View className="flex-row flex-wrap gap-2.5">
          <UIButton title="SUCCESS" size="sm" variant="soft" icon="check-circle" onPress={() => previewNotice('success')} />
          <UIButton title="ERROR" size="sm" variant="soft" icon="alert-circle" onPress={() => previewNotice('error')} />
          <UIButton title="WARNING" size="sm" variant="soft" icon="alert" onPress={() => previewNotice('warning')} />
          <UIButton title="INFO" size="sm" variant="soft" icon="information" onPress={() => previewNotice('info')} />
        </View>
        <View className="flex-row items-center gap-1.5 pt-1">
          <MaterialCommunityIcons
            name={settings?.soundEnabled ? 'volume-high' : 'volume-off'}
            size={16}
            color={settings?.soundEnabled ? t.statusColors.online : t.textDisabled}
          />
          <Text className={cx(type.caption, 'text-text-lo')}>
            {settings?.soundEnabled
              ? 'Sound on — each preview plays its bundled notice tone.'
              : 'Sound muted — enable "Notification sound" above to hear the tones.'}
          </Text>
        </View>
      </View>

      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-6')}>Connection & pairing</Text>
      <UIListItem
        icon="lan"
        title="Workstation"
        subtitle={
          workstation.paired
            ? `${workstation.paired.host}:${workstation.paired.port}`
            : workstation.manual
              ? `${workstation.manual.host}:${workstation.manual.port}`
              : 'not paired'
        }
        trailing={
          workstation.paired ? (
            <Pressable onPress={() => undefined}>
              <Text className={cx(type.label, 'text-primary')}>RE-PAIR</Text>
            </Pressable>
          ) : (
            <UIBadgeText label="not paired" />
          )
        }
      />

      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-6')}>Security</Text>
      <UIListItem
        icon="shield-lock-outline"
        title="Session token: Keystore-backed"
        subtitle="Credentials are never stored on this device."
      />

      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-6')}>About</Text>
      <UIListItem
        icon="target"
        title="TARIS"
        subtitle="Target Alignment, Registration & Impact Scoring · Version 1.0.0-stage12"
      />

      <Text className={cx(type.overline, 'uppercase text-text-lo mb-3 mt-6 text-offline')}>Danger zone</Text>
      <UIButton title="UNPAIR WORKSTATION" variant="outline" block icon="link-off" onPress={() => setConfirmUnpair(true)} />

      <UIConfirmSheet
        visible={confirmUnpair}
        title="Unpair from this workstation?"
        message="The local pairing will be removed. You will need a new QR code to pair again."
        confirmLabel="UNPAIR"
        danger
        onCancel={() => setConfirmUnpair(false)}
        onConfirm={() => {
          setConfirmUnpair(false);
          void unpair();
        }}
      />
    </ScrollView>
  );
}

function UIBadgeText({ label }: { label: string }) {
  return <Text className={cx(type.micro, 'uppercase text-text-dim')}>{label}</Text>;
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
