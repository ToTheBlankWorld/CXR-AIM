/**
 * AuditTab v2 — audit entries as list items with action chips.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { UIEmptyState, UIListItem, UISection } from '../../ui/index';
import { UIButton, UIChipButton } from '../../ui/kit/Button';
import { cx, type } from '../../ui/tokens';
import { AuditState, loadAudit, registryLoadErrorMessage } from '../../services/dataSources';
import { resolveWorkstation } from '../../services/container';

export function AuditTab() {
  const [state, setState] = useState<AuditState>({ loading: true, error: null, entries: [] });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    const address = await resolveWorkstation();
    if (!address) {
      setState({
        loading: false,
        error: { kind: 'NETWORK_UNREACHABLE', message: registryLoadErrorMessage('NETWORK_UNREACHABLE', 'audit log') },
        entries: [],
      });
      return;
    }
    const res = await loadAudit(address);
    if (res.ok) {
      setState({ loading: false, error: null, entries: res.entries });
    } else {
      setState({
        loading: false,
        error: { kind: res.kind, message: registryLoadErrorMessage(res.kind, 'audit log') },
        entries: [],
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      {state.loading ? <UIListItem icon="progress-clock" iconTone="muted" title="Loading audit log…" /> : null}
      {state.error ? (
        <UIListItem
          icon="database-off"
          iconTone="offline"
          title="Audit log unavailable"
          subtitle={state.error.message}
          trailing={<UIChipButton title="RETRY" variant="soft" onPress={load} />}
        />
      ) : null}
      {!state.loading && !state.error && state.entries.length === 0 ? (
        <UIEmptyState icon="clipboard-check" title="No audit events yet." />
      ) : null}
      {state.entries.map((entry) => (
        <View key={entry.id} className="mb-3">
          <UIListItem
            icon="clipboard-check"
            title={entry.action}
            subtitle={[entry.detail ?? null, entry.username ? `user: ${entry.username}` : null].filter(Boolean).join(' · ') || undefined}
            trailing={
              entry.created_at ? (
                <Text className={cx(type.micro, 'text-text-dim')}>
                  {entry.created_at.replace('T', ' ').slice(0, 19)}
                </Text>
              ) : null
            }
          />
        </View>
      ))}
      <UIButton title="REFRESH" variant="outline" block icon="refresh" onPress={load} loading={state.loading} />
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
