/**
 * DevicesTab v2 — registry as modern list items with avatar tiles,
 * status badges, and a ConfirmSheet for revocation.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { UIConfirmSheet, UIEmptyState, UIListItem, UISection } from '../../ui/index';
import { UIButton, UIChipButton } from '../../ui/kit/Button';
import { UIStatusPill } from '../../ui/kit/Surfaces';
import { cx, type } from '../../ui/tokens';
import { container } from '../../services/container';
import { MobileDeviceDto } from '../../services/models';
import { DevicesState, loadDevices, registryLoadErrorMessage, revokeDeviceById } from '../../services/dataSources';
import { resolveWorkstation } from '../../services/container';

export function DevicesTab() {
  const [state, setState] = useState<DevicesState>({ loading: true, error: null, devices: null });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    const address = await resolveWorkstation();
    if (!address) {
      setState({ loading: false, error: { kind: 'NETWORK_UNREACHABLE', message: 'No workstation configured.' }, devices: null });
      return;
    }
    const res = await loadDevices(address);
    if (res.ok) {
      setState({ loading: false, error: null, devices: res.data });
    } else {
      setState({
        loading: false,
        error: { kind: res.kind, message: registryLoadErrorMessage(res.kind, 'mobile device registry') },
        devices: null,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = useCallback(
    async (deviceId: string) => {
      const address = await resolveWorkstation();
      if (!address) return;
      setBusy(true);
      const res = await revokeDeviceById(address, deviceId);
      setBusy(false);
      setConfirming(null);
      setNotice({ ok: res.ok });
      void load();
    },
    [load],
  );

  const confirmingDevice = (state.devices?.devices ?? []).find((d) => d.device_id === confirming);

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      {notice ? (
        <UIListItem
          icon={notice.ok ? 'shield-check' : 'shield-alert'}
          iconTone={notice.ok ? 'online' : 'offline'}
          title={notice.ok ? 'DEVICE REVOKED' : 'Revocation failed'}
          subtitle={notice.ok ? 'Its sessions were terminated.' : 'The workstation rejected the revocation.'}
        />
      ) : null}

      {state.loading ? (
        <UIListItem icon="progress-clock" iconTone="muted" title="Loading devices…" />
      ) : null}

      {state.error ? (
        <UIListItem
          icon="database-off"
          iconTone="offline"
          title="Registry unavailable"
          subtitle={state.error.message}
          trailing={<UIChipButton title="RETRY" variant="soft" onPress={load} />}
        />
      ) : null}

      {!state.loading && !state.error && (state.devices?.devices.length ?? 0) === 0 ? (
        <UIEmptyState icon="devices" title="No mobile devices registered." />
      ) : null}

      {(state.devices?.devices ?? []).map((device) => (
        <View key={device.device_id} className="mb-3 gap-2">
          <UIListItem
            icon={device.status === 'revoked' ? 'shield-off' : 'cellphone'}
            iconTone={device.status === 'revoked' ? 'offline' : badgeStatus(device, state.devices?.stale_after_minutes ?? 2)}
            title={device.display_name ?? device.device_id.slice(0, 8)}
            subtitle={[
              `${device.platform.toUpperCase()} · ${device.app_version ?? '?'}`,
              device.last_username ? `Last user: ${device.last_username} · ${device.last_role ?? '?'}` : null,
              device.last_seen_at ? `Last seen: ${formatTimestamp(device.last_seen_at)}` : null,
            ]
              .filter(Boolean)
              .join('\n')}
            trailing={<StatusBadge device={device} staleAfter={state.devices?.stale_after_minutes ?? 2} />}
          />
          {device.status === 'active' ? (
            <UIButton title="REVOKE" variant="outline" icon="shield-off" onPress={() => setConfirming(device.device_id)} block={false} />
          ) : null}
        </View>
      ))}

      <UIConfirmSheet
        visible={confirmingDevice !== undefined}
        title={`Revoke device ${confirmingDevice?.device_id.slice(0, 8) ?? ''}?`}
        message="This immediately terminates all sessions for this device."
        confirmLabel="REVOKE"
        danger
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirmingDevice) void revoke(confirmingDevice.device_id);
        }}
      />
    </ScrollView>
  );
}

function StatusBadge({ device, staleAfter }: { device: MobileDeviceDto; staleAfter: number }) {
  const label = deviceBadgeLabel(device, staleAfter);
  const tone: 'online' | 'stale' | 'offline' | 'pending' =
    label === 'online' ? 'online' : label === 'stale' ? 'stale' : label === 'revoked' || label === 'offline' ? 'offline' : 'pending';
  return <UIStatusPill label="" status={tone} />;
}

function badgeStatus(device: MobileDeviceDto, staleAfter: number): 'online' | 'stale' | 'offline' | 'muted' {
  const label = deviceBadgeLabel(device, staleAfter);
  if (label === 'online') return 'online';
  if (label === 'stale') return 'stale';
  if (label === 'revoked' || label === 'offline') return 'offline';
  return 'muted';
}

function deviceBadgeLabel(device: MobileDeviceDto, staleAfterMinutes: number): string {
  switch (device.status) {
    case 'active': {
      if (device.last_seen_at) {
        const lastSeen = Date.parse(device.last_seen_at);
        if (Number.isFinite(lastSeen) && Date.now() - lastSeen > staleAfterMinutes * 60_000) {
          return 'stale';
        }
      }
      return 'online';
    }
    case 'revoked':
      return 'revoked';
    case 'inactive':
      return 'inactive';
    default:
      return 'offline';
  }
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
