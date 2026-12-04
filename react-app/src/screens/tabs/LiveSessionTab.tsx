/**
 * LiveSessionTab v3 — match-day console.
 *
 * Layout follows the operator dashboard: session header with live badge,
 * unit/profile/drill meta, four stat tiles, target & baseline preview,
 * camera configuration, the Before Fire / Trigger Fired action pair, and
 * Session Details split into Confirmed (shot table) and Metrics
 * (statistics + allocated points) tabs.
 *
 * The live MJPEG feed is intentionally gone; the camera is represented by
 * its configuration/status card only. Everything else keeps the parity
 * behaviour: REST is authoritative, the socket is notification-only, and
 * completed sessions stay REST-only.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  UIBadge,
  UIButton,
  UIChipButton,
  UIEmptyState,
  UIKeyRow,
  UIListItem,
  UISection,
  UISegmented,
} from '../../ui/index';
import { cx, type } from '../../ui/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons, IconClose } from '../../design-system/primitives/PilssIcons';
import { container } from '../../services/container';
import { listActiveSessions } from '../../services/sessionRepository';
import { baseUrl } from '../../services/workstation';
import { captureBeforeFire, getCameraPing, triggerShot } from '../../services/api';
import {
  SessionDto,
  SessionUiState,
  ShotDto,
  StatisticsDto,
  TargetDefinitionDto,
} from '../../services/models';
import { useApp, useSession } from '../../state/appState';
import { TargetOrPlot } from '../components/TargetVisualizer';

interface LiveSessionTabProps {
  preselectedSessionId?: string;
}

export function LiveSessionTab({ preselectedSessionId }: LiveSessionTabProps) {
  const { workstation } = useApp();
  const { sessionState } = useSession();
  const openSessionId = sessionState.session?.id ?? null;
  const [pickSession, setPickSession] = useState<SessionDto | null>(null);

  useEffect(() => {
    if (preselectedSessionId && !openSessionId && workstation.active) {
      void (async () => {
        const res = await listActiveSessions(workstation.active!);
        if (res.ok) {
          const found = res.sessions.find((s) => s.id === preselectedSessionId) ?? res.sessions[0];
          if (found) {
            await container.sessionRepository.openSession(workstation.active!, found);
          }
        }
      })();
    }
  }, [preselectedSessionId, openSessionId, workstation.active]);

  useEffect(() => {
    if (pickSession && workstation.active) {
      void container.sessionRepository.openSession(workstation.active, pickSession).then(() => setPickSession(null));
    }
  }, [pickSession, workstation.active]);

  const showSelection = !openSessionId;
  if (showSelection) {
    return <SelectionView address={workstation.active} onSelect={(s) => setPickSession(s)} />;
  }
  return <LiveView sessionState={sessionState} address={workstation.active} />;
}

// ---------------------------------------------------------------------------
// Selection view
// ---------------------------------------------------------------------------

function SelectionView({
  address,
  onSelect,
}: {
  address: { host: string; port: number } | null;
  onSelect: (s: SessionDto) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [sessions, setSessions] = useState<SessionDto[]>([]);

  const load = useCallback(async () => {
    if (!address) {
      setError(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    const res = await listActiveSessions(address);
    if (res.ok) {
      setSessions(res.sessions);
    } else {
      setError(true);
    }
    setLoading(false);
  }, [address]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <Text className={cx(type.bodySm, 'text-text-lo mb-3')}>
        Select an ACTIVE session to open the live console.
      </Text>
      {loading ? <UIListItem icon="progress-clock" iconTone="muted" title="Loading active sessions…" /> : null}
      {error && !loading ? (
        <UIListItem icon="wifi-off" iconTone="offline" title="Unable to load sessions" subtitle="Check the workstation and resync." />
      ) : null}
      {!loading && !error && sessions.length === 0 ? (
        <UIEmptyState icon="target" title="NO ACTIVE SESSIONS" message="Start a session on the TARIS workstation, then resync." />
      ) : null}
      {sessions.map((session) => (
        <View key={session.id} className="gap-2 mb-3">
          <UIListItem
            icon="target"
            title={session.name}
            subtitle={`${session.status.toUpperCase()} · unit ${session.unit_number ?? '—'} · ${session.target_count ?? '?'} targets`}
            trailing={<UIChipButton title="OPEN" variant="soft" onPress={() => onSelect(session)} />}
          />
        </View>
      ))}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Derived session figures
// ---------------------------------------------------------------------------

const MAX_ZONE_FALLBACK = 5;

function zoneCeiling(geometry: TargetDefinitionDto | null): number {
  if (!geometry) return MAX_ZONE_FALLBACK;
  const values = [
    ...(geometry.polygon_regions ?? []).map((r) => r.value),
    ...(geometry.scoring_regions ?? []).map((r) => r.value),
  ].filter((v) => typeof v === 'number' && Number.isFinite(v));
  const max = values.length > 0 ? Math.max(...values) : MAX_ZONE_FALLBACK;
  return max > 0 ? max : MAX_ZONE_FALLBACK;
}

function shotScore(shot: ShotDto): number {
  if (typeof shot.decimal_score === 'number' && Number.isFinite(shot.decimal_score)) return shot.decimal_score;
  if (typeof shot.score === 'number' && Number.isFinite(shot.score)) return shot.score;
  return 0;
}

/** Largest distance between any two scored shots, in millimetres. */
function groupingMm(shots: ShotDto[]): number | null {
  const pts = shots
    .filter((s) => s.is_valid && typeof s.x_calibrated === 'number' && typeof s.y_calibrated === 'number')
    .map((s) => [s.x_calibrated as number, s.y_calibrated as number]);
  if (pts.length < 2) return null;
  let max = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[i][0] - pts[j][0];
      const dy = pts[i][1] - pts[j][1];
      const d = Math.hypot(dx, dy);
      if (d > max) max = d;
    }
  }
  return max;
}

function fmtScore(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function fmtMm(n: number | null): string {
  return n === null ? '—' : `${n.toFixed(1)} mm`;
}

function titleCase(raw?: string | null): string {
  if (!raw) return '—';
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Range and caliber are not part of the mobile shooter UI. The backend still
 * stores them, and older sessions embed them in the free-text description
 * ("Drill: stationary, Caliber: 5.56"), so strip those clauses before display.
 */
function sessionSubtitle(session: SessionDto | null): string {
  const raw = session?.description?.trim();
  if (!raw) return 'Live session console';
  const cleaned = raw
    .replace(/\b(?:range|caliber|calibre)\b\s*[:=]?\s*[^,;|]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;|]+|[\s,;|]+$/g, '')
    .trim();
  return cleaned || 'Live session console';
}

// ---------------------------------------------------------------------------
// Live console
// ---------------------------------------------------------------------------

type DetailsTab = 'confirmed' | 'metrics';

type ActionKey = 'before' | 'trigger';
type ActionStatus =
  | { kind: 'idle' }
  | { kind: 'busy'; action: ActionKey }
  | { kind: 'ok'; action: ActionKey; message: string }
  | { kind: 'error'; action: ActionKey; message: string };

function LiveView({ sessionState, address }: { sessionState: SessionUiState; address: { host: string; port: number } | null }) {
  const t = useTarisTheme();
  const { user } = useApp();
  const { resync } = useSession();
  const { session, shots, statistics, targetGeometry, connectionState, sessionClosed, lastSyncEpochMs, baselineFilePath } =
    sessionState;

  const [tab, setTab] = useState<DetailsTab>('confirmed');
  const [cameraOnline, setCameraOnline] = useState<boolean | null>(null);
  const [cameraDims, setCameraDims] = useState<string | null>(null);
  const [action, setAction] = useState<ActionStatus>({ kind: 'idle' });

  const loadCamera = useCallback(async () => {
    if (!address) {
      setCameraOnline(null);
      return;
    }
    const res = await getCameraPing(address);
    if (res.ok) {
      setCameraOnline(res.value.online);
      setCameraDims(
        res.value.width && res.value.height ? `${res.value.width} × ${res.value.height}` : null,
      );
    } else {
      setCameraOnline(null);
      setCameraDims(null);
    }
  }, [address]);

  useEffect(() => {
    void loadCamera();
  }, [loadCamera]);

  // Live sync: REST is authoritative, so poll the open session while the
  // console is on screen. WebSocket frames are notification-only and can be
  // missed (app suspend, flaky Wi-Fi, reconnect gaps) — polling keeps the
  // shot count and target geometry aligned with the workstation.
  const openSessionId = session?.id ?? null;
  const sessionTargetType = session?.target_type ?? null;
  useEffect(() => {
    if (!openSessionId || sessionClosed) return;
    const timer = setInterval(() => {
      void container.sessionRepository.fullResync();
      if (!targetGeometry && sessionTargetType) {
        void container.sessionRepository.loadTargetGeometry(sessionTargetType);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [openSessionId, sessionTargetType, sessionClosed, targetGeometry]);

  const latest = shots.length > 0 ? shots[shots.length - 1] : null;
  // `/sessions/{id}/statistics` is what the workstation range display shows,
  // so it is the authoritative shot total. The local list is only a fallback
  // for the brief window before the first resync lands.
  const recordedShots = statistics?.total_shots ?? shots.length;
  const validShots = shots.filter((s) => s.is_valid).length;
  const missed = shots.filter((s) => !s.is_valid).length;
  const totalScore = shots.reduce((sum, s) => sum + shotScore(s), 0);
  const grouping = groupingMm(shots);
  const bulletsPerDrill =
    typeof session?.bullets_per_drill === 'number' && session.bullets_per_drill > 0 ? session.bullets_per_drill : null;
  const ceiling = zoneCeiling(targetGeometry);
  const allocatedTotal = shots.length * ceiling;
  const scoredTotal = shots.reduce((sum, s) => sum + shotScore(s), 0);
  const meanRadius =
    shots.length > 0
      ? shots.reduce((sum, s) => sum + (typeof s.distance_to_center_mm === 'number' ? s.distance_to_center_mm : 0), 0) /
        shots.length
      : null;
  const bestShot = shots.length > 0 ? Math.max(...shots.map(shotScore)) : null;
  const syncTime = lastSyncEpochMs ? new Date(lastSyncEpochMs).toLocaleTimeString('en-US') : null;
  // The workstation renders shots over the perspective-rectified target photo
  // (the web console's "Target" view). Use that upright image instead of the
  // raw baseline capture, which is landscape and shows the target sideways.
  // A new shot (or a recaptured baseline paired with one) regenerates this
  // photo, so the shot count doubles as the cache-buster.
  const targetImageUri =
    session?.id && address
      ? `${baseUrl(address)}static/uploads/rectified_${session.id}.png?v=${shots.length}`
      : null;

  const runAction = useCallback(
    async (which: ActionKey) => {
      if (!address || !session) return;
      let online = cameraOnline;
      if (online === null) {
        const ping = await getCameraPing(address);
        online = ping.ok ? ping.value.online : null;
        setCameraOnline(online);
      }
      if (!online) {
        setAction({ kind: 'error', action: which, message: 'Camera is offline. Start the lane camera on the workstation.' });
        return;
      }
      setAction({ kind: 'busy', action: which });
      if (which === 'before') {
        const res = await captureBeforeFire(address, session.id);
        if (res.ok) {
          await resync();
          void loadCamera();
          setAction({ kind: 'ok', action: which, message: res.value.method ? `Baseline captured · ${res.value.method}` : 'Baseline captured and calibrated.' });
        } else {
          setAction({ kind: 'error', action: which, message: actionError(res.kind) });
        }
      } else {
        const res = await triggerShot(address, session.id);
        if (res.ok) {
          await resync();
          setAction({ kind: 'ok', action: which, message: 'Trigger processed — shot captured and scored.' });
        } else {
          setAction({ kind: 'error', action: which, message: actionError(res.kind) });
        }
      }
    },
    [address, session, cameraOnline, resync, loadCamera],
  );

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      {/* ---------------------------------------------------------------- */}
      {/* Header                                                           */}
      {/* ---------------------------------------------------------------- */}
      <View className="flex-row items-center gap-3 mb-3">
        <Pressable
          onPress={() => container.sessionRepository.closeSessionView()}
          accessibilityLabel="Close session view"
          accessibilityRole="button"
          hitSlop={12}
          className="w-10 h-10 rounded-2xl bg-surface-2 items-center justify-center"
        >
          <IconClose size={22} color={t.textPrimary} />
        </Pressable>
        <View className="flex-1">
          <Text className={cx(type.h3, 'text-text-hi')} numberOfLines={1}>
            {session?.name ?? 'Session'}
          </Text>
          <Text className={cx(type.micro, 'uppercase text-text-lo mt-0.5')}>
            {sessionSubtitle(session)}
          </Text>
        </View>
        <UIBadge label={sessionClosed ? 'closed' : (session?.status ?? 'active')} tone={sessionClosed ? 'stale' : 'online'} />
      </View>

      {/* Meta strip */}
      <View className="flex-row rounded-3xl bg-surface border border-outline-soft p-4 mb-3">
        <MetaCell label="Unit" value={String(session?.unit_number ?? '—')} />
        <View className="w-px bg-outline-soft mx-3" />
        <MetaCell label="Profile" value={titleCase(session?.target_type)} />
        <View className="w-px bg-outline-soft mx-3" />
        <MetaCell label="Shooter" value={user?.username ?? '—'} />
      </View>

      {/* Stat tiles */}
      <View className="flex-row gap-2">
        <StatTile
          label="Shots"
          value={
            bulletsPerDrill
              ? `${recordedShots}/${Math.max(bulletsPerDrill, recordedShots)}`
              : String(recordedShots)
          }
          tone={t.primary}
        />
        <StatTile label="Missed" value={String(missed)} tone={missed > 0 ? t.semantic.error : t.textPrimary} />
        <StatTile label="Grouping" value={grouping === null ? '—' : `${grouping.toFixed(0)}`} unit={grouping === null ? undefined : 'mm'} tone={t.statusColors.stale} />
        <StatTile label="Score" value={fmtScore(totalScore)} tone={t.statusColors.online} />
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Target & baseline preview                                        */}
      {/* ---------------------------------------------------------------- */}
      <UISection title="Target & baseline" trailing={<UIBadge label={baselineFilePath ? 'baseline set' : 'no baseline'} tone={baselineFilePath ? 'online' : 'stale'} />} />
      <View className="rounded-3xl bg-surface border border-outline-soft overflow-hidden">
        <View className="p-4 pb-2">
          <TargetOrPlot geometry={targetGeometry} shots={shots} maxHeight={420} imageUrl={targetImageUri} />
        </View>
        {!baselineFilePath ? (
          <View className="px-4 pb-4">
            <Text className={cx(type.caption, 'text-text-lo')}>
              No round baseline yet. Capture one with Before Fire before the first shot.
            </Text>
          </View>
        ) : null}
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Camera configuration (no live feed)                              */}
      {/* ---------------------------------------------------------------- */}
      <UISection title="Camera configuration" />
      <View className="rounded-3xl bg-surface border border-outline-soft p-4 gap-1">
        <View className="flex-row items-center gap-3">
          <View className="w-11 h-11 rounded-2xl bg-surface-2 items-center justify-center">
            <MaterialCommunityIcons name="camera" size={22} color={cameraOnline ? t.statusColors.online : t.textDisabled} />
          </View>
          <View className="flex-1">
            <Text className={cx(type.bodySm, 'font-inter-semi text-text-hi')}>Lane camera</Text>
            <Text className={cx(type.caption, 'text-text-lo')} numberOfLines={1}>
              {cameraOnline === null ? 'Status unavailable' : cameraOnline ? `Online${cameraDims ? ` · ${cameraDims}` : ''}` : 'Offline on the workstation'}
            </Text>
          </View>
          <UIBadge
            label={cameraOnline === null ? 'unknown' : cameraOnline ? 'online' : 'offline'}
            tone={cameraOnline === null ? 'pending' : cameraOnline ? 'online' : 'offline'}
          />
        </View>
        <View className="h-px bg-outline-soft my-2" />
        <UIKeyRow label="Live preview" value="Removed from mobile" />
        <UIKeyRow label="Capture mode" value="Before Fire / Trigger" />
        <UIKeyRow label="Calibration" value={baselineFilePath ? 'Baseline ready' : 'Awaiting baseline'} />
        <UIKeyRow label="Realtime sync" value={syncTime ? `REST ${syncTime}` : 'pending'} mono />
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Action pair                                                      */}
      {/* ---------------------------------------------------------------- */}
      <UISection title="Lane control" trailing={<WSBadge state={connectionState} />} />
      <View className="flex-row gap-3">
        <ActionCard
          title="Before Fire"
          subtitle="Capture and calibrate the round baseline"
          icon="camera-outline"
          busy={action.kind === 'busy' && action.action === 'before'}
          onPress={() => void runAction('before')}
        />
        <ActionCard
          title="Trigger Fired"
          subtitle="Capture a shot and run scoring"
          icon="crosshairs-gps"
          primary
          busy={action.kind === 'busy' && action.action === 'trigger'}
          onPress={() => void runAction('trigger')}
        />
      </View>
      {action.kind === 'ok' ? (
        <View className="flex-row items-center gap-2 mt-2 px-1">
          <MaterialCommunityIcons name="check-decagram" size={16} color={t.statusColors.online} />
          <Text className={cx(type.caption, 'text-online flex-1')}>{action.message}</Text>
        </View>
      ) : null}
      {action.kind === 'error' ? (
        <View className="flex-row items-center gap-2 mt-2 px-1">
          <MaterialCommunityIcons name="alert-circle-outline" size={16} color={t.semantic.error} />
          <Text className={cx(type.caption, 'text-offline flex-1')}>{action.message}</Text>
        </View>
      ) : null}

      {/* ---------------------------------------------------------------- */}
      {/* Session details                                                  */}
      {/* ---------------------------------------------------------------- */}
      <UISection title="Session details" />
      <UISegmented
        options={[
          { value: 'confirmed', label: 'Confirmed' },
          { value: 'metrics', label: 'Metrics' },
        ]}
        value={tab}
        onChange={setTab}
      />

      <View className="rounded-3xl bg-surface border border-outline-soft p-4 mt-3">
        {tab === 'confirmed' ? (
          <ConfirmedTable shots={shots} latestShotId={latest?.id ?? null} />
        ) : (
          <MetricsPanel
            shots={shots}
            statistics={statistics}
            validShots={validShots}
            missed={missed}
            grouping={grouping}
            meanRadius={meanRadius}
            bestShot={bestShot}
            ceiling={ceiling}
            allocatedTotal={allocatedTotal}
            scoredTotal={scoredTotal}
          />
        )}
      </View>

      {/* Footer controls */}
      <View className="mt-5 flex-row gap-3">
        <UIButton
          title="RESYNC"
          variant="outline"
          icon="sync"
          onPress={() => {
            void resync();
            void loadCamera();
          }}
          className="flex-1"
        />
        <UIButton
          title="CLOSE VIEW"
          variant="ghost"
          icon="close"
          onPress={() => container.sessionRepository.closeSessionView()}
          className="flex-1"
        />
      </View>

      {sessionClosed ? (
        <View className="mt-3">
          <UIListItem
            icon="flag-checkered"
            iconTone="stale"
            title="SESSION COMPLETE"
            subtitle={`Realtime updates stopped. Final state: ${shots.length} shots recorded.`}
            trailing={<UIBadge label="closed" tone="stale" />}
          />
        </View>
      ) : null}

      <View style={{ height: 16 }} />
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function actionError(kind: string): string {
  switch (kind) {
    case 'UNAUTHORIZED':
      return 'Session expired. Sign in again to capture.';
    case 'FORBIDDEN':
      return 'This account cannot operate the lane camera.';
    case 'CONNECTION_TIMEOUT':
      return 'The workstation did not answer in time. Try again.';
    case 'NETWORK_UNREACHABLE':
      return 'Workstation unreachable. Check the Wi-Fi connection.';
    default:
      return 'The workstation rejected the capture request.';
  }
}

function MetaCell({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1">
      <Text className={cx(type.micro, 'uppercase text-text-lo mb-0.5')}>{label}</Text>
      <Text className={cx(type.bodySm, 'font-inter-semi text-text-hi')} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function StatTile({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone: string }) {
  return (
    <View className="flex-1 rounded-2xl bg-surface border border-outline-soft px-3 py-3">
      <Text className={cx(type.micro, 'uppercase text-text-lo')} numberOfLines={1}>
        {label}
      </Text>
      <View className="flex-row items-end mt-1">
        <Text className={cx(type.metricMd)} style={{ color: tone }} numberOfLines={1}>
          {value}
        </Text>
        {unit ? <Text className={cx(type.micro, 'text-text-lo ml-1 mb-1')}>{unit}</Text> : null}
      </View>
    </View>
  );
}

function ActionCard({
  title,
  subtitle,
  icon,
  onPress,
  busy,
  primary,
}: {
  title: string;
  subtitle: string;
  icon: string;
  onPress: () => void;
  busy?: boolean;
  primary?: boolean;
}) {
  const t = useTarisTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={busy}
      className={cx('flex-1 rounded-3xl border p-4 gap-2', primary ? 'border-transparent' : 'bg-surface border-outline-soft')}
      style={primary ? { backgroundColor: t.primary } : undefined}
    >
      <View
        className="w-10 h-10 rounded-2xl items-center justify-center"
        style={{ backgroundColor: primary ? 'rgba(255,255,255,0.16)' : t.surfaceSecondary }}
      >
        {busy ? (
          <ActivityIndicator size="small" color={primary ? t.onPrimary : t.primary} />
        ) : (
          <MaterialCommunityIcons name={icon as never} size={20} color={primary ? t.onPrimary : t.primary} />
        )}
      </View>
      <Text className={cx(type.label)} style={{ color: primary ? t.onPrimary : t.textPrimary }}>
        {title}
      </Text>
      <Text className={cx(type.caption)} style={{ color: primary ? 'rgba(255,255,255,0.78)' : t.textDisabled }}>
        {subtitle}
      </Text>
    </Pressable>
  );
}

function ConfirmedTable({ shots, latestShotId }: { shots: ShotDto[]; latestShotId: string | null }) {
  if (shots.length === 0) {
    return (
      <UIEmptyState icon="clipboard-list-outline" title="NO CONFIRMED SHOTS" message="Fire a round and the scored shots appear here." />
    );
  }
  return (
    <View>
      <View className="flex-row pb-2 border-b border-outline-soft">
        <TableHead text="#" width={28} />
        <TableHead text="Zone" flex={1} />
        <TableHead text="Score" width={46} align="right" />
        <TableHead text="Dist" width={62} align="right" />
        <TableHead text="State" width={74} align="right" />
      </View>
      {[...shots].reverse().map((shot) => (
        <View
          key={shot.id}
          className={cx('flex-row items-center py-2 border-b border-outline-soft', shot.id === latestShotId ? 'bg-primary-soft/40' : '')}
        >
          <Text className={cx(type.metricSm, 'text-text-hi')} style={{ width: 28 }}>
            {shot.shot_number}
          </Text>
          <Text className={cx(type.bodySm, 'text-text-hi flex-1')} numberOfLines={1}>
            {titleCase(shot.zone_name)}
          </Text>
          <Text className={cx(type.metricSm, 'text-text-hi text-right')} style={{ width: 46 }}>
            {typeof shot.score === 'number' ? shot.score : '—'}
          </Text>
          <Text className={cx(type.metricSm, 'text-text-lo text-right')} style={{ width: 62 }}>
            {typeof shot.distance_to_center_mm === 'number' ? `${shot.distance_to_center_mm.toFixed(1)} mm` : '—'}
          </Text>
          <View style={{ width: 74 }} className="items-end">
            <UIBadge label={shot.is_valid ? 'valid' : 'void'} tone={shot.is_valid ? 'online' : 'offline'} />
          </View>
        </View>
      ))}
    </View>
  );
}

function TableHead({ text, width, flex, align }: { text: string; width?: number; flex?: number; align?: 'right' }) {
  return (
    <Text
      className={cx(type.micro, 'uppercase text-text-lo', align === 'right' ? 'text-right' : '')}
      style={width ? { width } : { flex: flex ?? 1 }}
    >
      {text}
    </Text>
  );
}

function MetricsPanel({
  shots,
  statistics,
  validShots,
  missed,
  grouping,
  meanRadius,
  bestShot,
  ceiling,
  allocatedTotal,
  scoredTotal,
}: {
  shots: ShotDto[];
  statistics: StatisticsDto | null;
  validShots: number;
  missed: number;
  grouping: number | null;
  meanRadius: number | null;
  bestShot: number | null;
  ceiling: number;
  allocatedTotal: number;
  scoredTotal: number;
}) {
  const t = useTarisTheme();
  return (
    <View className="gap-1">
      <Text className={cx(type.overline, 'uppercase text-text-lo mb-1')}>Statistical metrics</Text>
      <UIKeyRow label="Shots recorded" value={String(shots.length)} mono />
      <UIKeyRow label="Workstation total" value={statistics ? String(statistics.total_shots) : '—'} mono />
      <UIKeyRow label="Valid / missed" value={`${validShots} / ${missed}`} mono />
      <UIKeyRow label="Total score" value={fmtScore(scoredTotal)} mono />
      <UIKeyRow label="Best shot" value={bestShot === null ? '—' : fmtScore(bestShot)} mono />
      <UIKeyRow label="Grouping" value={fmtMm(grouping)} mono />
      <UIKeyRow label="Mean radius" value={fmtMm(meanRadius)} mono />
      <UIKeyRow label="Session" value={titleCase(statistics?.session_status ?? '—')} />
      <UIKeyRow label="Camera" value={titleCase(statistics?.camera_status ?? '—')} />

      <View className="h-px bg-outline-soft my-3" />
      <Text className={cx(type.overline, 'uppercase text-text-lo mb-1')}>Allocated points</Text>
      <View className="flex-row pb-2">
        <TableHead text="Shot" width={44} />
        <TableHead text="Zone" flex={1} />
        <TableHead text="Alloc" width={52} align="right" />
        <TableHead text="Scored" width={58} align="right" />
      </View>
      {shots.length === 0 ? (
        <Text className={cx(type.caption, 'text-text-lo py-2')}>No allocation until the first shot is scored.</Text>
      ) : (
        shots.map((shot) => (
          <View key={shot.id} className="flex-row items-center py-1.5 border-b border-outline-soft">
            <Text className={cx(type.metricSm, 'text-text-hi')} style={{ width: 44 }}>
              {shot.shot_number}
            </Text>
            <Text className={cx(type.bodySm, 'text-text-hi flex-1')} numberOfLines={1}>
              {titleCase(shot.zone_name)}
            </Text>
            <Text className={cx(type.metricSm, 'text-text-lo text-right')} style={{ width: 52 }}>
              {ceiling}
            </Text>
            <Text className={cx(type.metricSm, 'text-text-hi text-right')} style={{ width: 58 }}>
              {fmtScore(shotScore(shot))}
            </Text>
          </View>
        ))
      )}
      <View className="flex-row items-center pt-2">
        <Text className={cx(type.label, 'text-text-hi flex-1')}>Total</Text>
        <Text className={cx(type.metricSm, 'text-text-lo text-right')} style={{ width: 52 }}>
          {allocatedTotal}
        </Text>
        <Text className={cx(type.metricSm, 'text-right')} style={{ width: 58, color: t.statusColors.online }}>
          {fmtScore(scoredTotal)}
        </Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Realtime badge
// ---------------------------------------------------------------------------

function WSBadge({ state }: { state: import('../../services/models').RealtimeState }) {
  const label =
    state === 'CONNECTED'
      ? 'live'
      : state === 'CONNECTING'
        ? 'connecting'
        : state === 'RECONNECTING'
          ? 'reconnecting'
          : state === 'AUTH_FAILED'
            ? 'auth failed'
            : state === 'FORBIDDEN'
              ? 'restricted'
              : state === 'DEVICE_REVOKED'
                ? 'revoked'
                : state === 'CLOSED'
                  ? 'closed'
                  : 'server unavailable';
  const tone: 'online' | 'connecting' | 'offline' | 'stale' | 'pending' =
    state === 'CONNECTED'
      ? 'online'
      : state === 'CONNECTING' || state === 'RECONNECTING' || state === 'DISCONNECTED' || state === 'SERVER_UNAVAILABLE'
        ? 'stale'
        : 'offline';
  return <UIBadge label={label} tone={tone} />;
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
