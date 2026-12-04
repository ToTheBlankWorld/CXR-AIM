/**
 * HistoryTab v2 — paginated history as list items, detail view with stats
 * card + ShotPlot + rows. REST-only parity behavior preserved.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  UIEmptyState,
  UIKeyRow,
  UIListItem,
  UISection,
  UISkeleton,
} from '../../ui/index';
import { UIButton, UIChipButton } from '../../ui/kit/Button';
import { cx, type } from '../../ui/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { IconChevronLeft } from '../../design-system/primitives/PilssIcons';
import { getSession, getShots, getStatistics, getSessions } from '../../services/api';
import { SessionDto, ShotDto, StatisticsDto } from '../../services/models';
import { resolveWorkstation } from '../../services/container';
import { ShotPlot } from '../components/ShotPlot';

/** Shared top-left back button for the history detail view. */
function DetailBackButton({ onBack }: { onBack: () => void }) {
  const t = useTarisTheme();
  return (
    <Pressable
      onPress={onBack}
      accessibilityLabel="Back to history"
      accessibilityRole="button"
      hitSlop={12}
      className="w-10 h-10 rounded-2xl bg-surface-2 items-center justify-center flex-shrink-0"
    >
      <IconChevronLeft size={22} color={t.textPrimary} />
    </Pressable>
  );
}

const PAGE_SIZE = 50;

export function HistoryTab() {
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [endReached, setEndReached] = useState(false);
  const [error, setError] = useState(false);
  const [partialError, setPartialError] = useState(false);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<DetailState | null>(null);

  const loadPage = useCallback(async (nextOffset: number) => {
    setLoading(true);
    setError(false);
    const address = await resolveWorkstation();
    if (!address) {
      setError(true);
      setLoading(false);
      return;
    }
    const res = await getSessions(address, PAGE_SIZE, nextOffset);
    if (res.ok) {
      setSessions((prev) => (nextOffset === 0 ? res.value : [...prev, ...res.value]));
      setEndReached(res.value.length < PAGE_SIZE);
      setOffset(nextOffset);
    } else {
      if (nextOffset === 0) {
        setError(true);
      } else {
        setPartialError(true);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadPage(0);
  }, [loadPage]);

  if (detail) {
    return <HistoryDetailView state={detail} onBack={() => setDetail(null)} />;
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      {loading && sessions.length === 0 ? <UISkeleton rows={4} /> : null}
      {error && !loading && sessions.length === 0 ? (
        <UIListItem
          icon="wifi-off"
          iconTone="offline"
          title="Unable to load session history"
          subtitle="The workstation did not respond."
          trailing={<UIChipButton title="RETRY" variant="soft" onPress={() => void loadPage(0)} />}
        />
      ) : null}
      {!loading && !error && sessions.length === 0 ? (
        <UIEmptyState icon="history" title="NO SESSION HISTORY" message="Sessions recorded by the workstation will appear here." />
      ) : null}
      {sessions.map((session) => (
        <View key={session.id} className="mb-3">
          <UIListItem
            icon="target"
            title={session.name}
            subtitle={`${session.status.toUpperCase()} · ${session.session_date ?? session.created_at?.slice(0, 10) ?? '—'}`}
            trailing={<UIChipButton title="OPEN" variant="soft" onPress={() => void openDetail(session)} />}
          />
        </View>
      ))}
      {!endReached && sessions.length > 0 ? (
        <UIButton title="LOAD MORE" variant="outline" block icon="chevron-down" onPress={() => void loadPage(offset + PAGE_SIZE)} loading={loading} />
      ) : null}
      {partialError ? (
        <Text className={cx(type.caption, 'text-text-lo mt-2')}>Some history could not be loaded.</Text>
      ) : null}
    </ScrollView>
  );

  async function openDetail(session: SessionDto) {
    const address = await resolveWorkstation();
    if (!address) {
      setDetail({ kind: 'not-found', session });
      return;
    }
    setDetail({ kind: 'loading', session });
    const [sessionRes, shotsRes, statsRes] = await Promise.all([
      getSession(address, session.id),
      getShots(address, session.id, 500, null),
      getStatistics(address, session.id),
    ]);
    if (!sessionRes.ok) {
      setDetail({ kind: 'not-found', session });
      return;
    }
    setDetail({
      kind: 'ready',
      session: sessionRes.value,
      shots: shotsRes.ok ? shotsRes.value : [],
      statistics: statsRes.ok ? statsRes.value : null,
    });
  }
}

interface DetailState {
  kind: 'loading' | 'not-found' | 'ready';
  session: SessionDto;
  shots?: ShotDto[];
  statistics?: StatisticsDto | null;
}

function HistoryDetailView({ state, onBack }: { state: DetailState; onBack: () => void }) {
  if (state.kind === 'not-found') {
    return (
      <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
        <View className="flex-row items-center gap-3 px-1 pt-1 pb-4">
          <DetailBackButton onBack={onBack} />
          <Text className={cx(type.overline, 'uppercase text-text-lo tracking-[1.2px]')}>Session detail</Text>
        </View>
        <UIListItem
          icon="alert-circle"
          iconTone="offline"
          title="SESSION UNAVAILABLE"
          subtitle="This session could not be loaded from the workstation."
          trailing={<UIButton title="BACK" size="sm" variant="soft" onPress={onBack} />}
        />
      </ScrollView>
    );
  }
  if (state.kind === 'loading') {
    return (
      <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
        <View className="flex-row items-center gap-3 px-1 pt-1 pb-4">
          <DetailBackButton onBack={onBack} />
          <Text className={cx(type.subtitle, 'text-text-lo')}>Loading session…</Text>
        </View>
        <UISkeleton rows={4} />
      </ScrollView>
    );
  }
  const { session, shots = [], statistics } = state;
  const last10 = [...shots].reverse().slice(0, 10);
  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <View className="flex-row items-center gap-3 px-1 pt-1 pb-2">
        <DetailBackButton onBack={onBack} />
        <Text className={cx(type.overline, 'uppercase text-text-lo tracking-[1.2px]')}>
          Session detail
        </Text>
      </View>
      <Text className={cx(type.h3, 'text-text-hi mb-1')}>{session.name}</Text>
      <Text className={cx(type.metricSm, 'text-text-lo')}>
        {`${session.status.toUpperCase()} · unit ${session.unit_number ?? '—'}`}
      </Text>

      <UISection title="Final statistics" />
      <View className="rounded-3xl bg-surface border border-outline-soft p-4 gap-1">
        <UIKeyRow label="Total shots" value={String(statistics?.total_shots ?? shots.length)} mono />
        {typeof statistics?.average_diameter_px === 'number' ? (
          <UIKeyRow label="Avg diameter" value={`${statistics.average_diameter_px} px`} mono />
        ) : null}
        {statistics?.camera_status ? <UIKeyRow label="Camera" value={statistics.camera_status} /> : null}
      </View>

      <UISection title="Shot positions" />
      <View className="rounded-3xl bg-surface border border-outline-soft p-4">
        <ShotPlot shots={shots} />
      </View>

      <UISection title={`Shots (${shots.length})`} />
      {shots.length === 0 ? (
        <Text className={cx(type.bodySm, 'text-text-lo')}>No shots recorded in this session.</Text>
      ) : (
        <View className="rounded-3xl bg-surface border border-outline-soft p-4">
          {last10.map((shot) => (
            <View key={shot.id} className="flex-row justify-between py-1">
              <Text className={cx(type.metricSm, 'text-text-hi')}>
                {`#${shot.shot_number}${shot.is_valid ? '' : ' (invalid)'}`}
              </Text>
              <Text className={cx(type.metricSm, 'text-text-lo')}>
                {shot.zone_name
                  ? `${shot.zone_name}${typeof shot.score === 'number' ? ` · ${shot.score} pts` : ''}`
                  : 'zone —'}
              </Text>
            </View>
          ))}
        </View>
      )}
      <View className="mt-6">
        <UIButton title="BACK TO HISTORY" variant="outline" block icon="arrow-left" onPress={onBack} />
      </View>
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
