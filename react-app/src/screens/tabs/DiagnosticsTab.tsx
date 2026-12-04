/**
 * DiagnosticsTab v2 — technician tools: workstation/camera/AI-verifier
 * list items with status badges + refresh. Null = unknown, never fake-offline.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { UIListItem, UISection, UIStatusPill } from '../../ui/index';
import { UIButton } from '../../ui/kit/Button';
import { UIKeyRow } from '../../ui/kit/Surfaces';
import { cx, type } from '../../ui/tokens';
import { DiagnosticsSnapshot, loadDiagnostics } from '../../services/dataSources';
import { resolveWorkstation } from '../../services/container';

export function DiagnosticsTab() {
  const [snap, setSnap] = useState<DiagnosticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const address = await resolveWorkstation();
    if (!address) {
      setSnap(null);
      setLoading(false);
      return;
    }
    const result = await loadDiagnostics(address);
    setSnap(result);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <UISection title="Workstation" />
      <UIListItem
        icon="server"
        iconTone={snap?.health ? 'online' : 'offline'}
        title={snap?.health ? 'TARIS SERVER' : 'TARIS SERVER offline'}
        subtitle={snap?.health ? undefined : 'Status unavailable — workstation did not respond.'}
        trailing={<UIStatusPill label="" status={snap?.health ? 'online' : 'offline'} />}
      />
      {snap?.health ? (
        <View className="rounded-3xl bg-surface border border-outline-soft p-4 mt-3 gap-1">
          <UIKeyRow label="Version" value={snap.health.version ?? '—'} mono />
          <UIKeyRow label="Protocol" value={`v${snap.health.protocolVersion}`} mono />
        </View>
      ) : null}

      <UISection title="Camera" />
      {loading ? (
        <UIListItem icon="progress-clock" iconTone="muted" title="Checking camera…" />
      ) : snap?.camera === 'unknown' ? (
        <UIListItem icon="camera-off" iconTone="muted" title="CAMERA STATUS UNAVAILABLE" />
      ) : snap?.camera && typeof snap.camera === 'object' && snap.camera.online ? (
        <UIListItem
          icon="camera"
          iconTone="online"
          title="CAMERA online"
          subtitle={`${snap.camera.width ?? '?'} × ${snap.camera.height ?? '?'} px (reported by workstation)`}
        />
      ) : (
        <UIListItem icon="camera-off" iconTone="offline" title="CAMERA offline" subtitle="Camera is not running on the workstation." />
      )}

      <UISection title="Configuration" />
      <UIListItem
        icon="robot-outline"
        iconTone={snap && snap.aiVerifier !== 'unknown' ? (snap.aiVerifier.enabled ? 'online' : 'stale') : 'muted'}
        title="AI VERIFIER"
        subtitle={snap && snap.aiVerifier !== 'unknown' ? (snap.aiVerifier.enabled ? 'Enabled on the workstation.' : 'Disabled on the workstation.') : 'Status unavailable.'}
      />

      <View className="mt-6">
        <UIButton title="REFRESH DIAGNOSTICS" variant="outline" block icon="refresh" onPress={load} loading={loading} />
      </View>
      <Text className={cx(type.caption, 'text-text-lo mt-3')}>
        Monitoring only — the workstation owns all camera and CV processing.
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
