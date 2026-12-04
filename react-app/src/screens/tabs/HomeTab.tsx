/**
 * HomeTab v2 — hero brand card with role badge, stat tiles, and modern
 * list-item quick actions. Role routing unchanged (shooter / instructor /
 * developer / restricted).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'react-native-linear-gradient';
import Animated, { FadeInUp } from 'react-native-reanimated';
import {
  UIAvatar,
  UIBadge,
  UIIconTile,
  UIListItem,
  UISection,
  UIStatTile,
  UIStatusPill,
} from '../../ui/index';
import { UIButton, UIChipButton } from '../../ui/kit/Button';
import { cx, type } from '../../ui/tokens';
import { motion } from '../../design-system/tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { getActiveSessions } from '../../services/api';
import { SessionDto, DeviceRegistryResponse } from '../../services/models';
import { loadDevices } from '../../services/dataSources';
import { resolveWorkstation } from '../../services/container';
import { useApp } from '../../state/appState';

interface HomeTabProps {
  onOpenLive?: () => void;
  onOpenHistory?: () => void;
  onOpenTools?: () => void;
  onOpenDevices?: () => void;
  onOpenAudit?: () => void;
  onOpenProfile?: () => void;
}

export function HomeTab(props: HomeTabProps) {
  const { user } = useApp();
  const role = user?.role ?? null;
  switch (role?.raw) {
    case 'shooter':
      return <ShooterHomeContent {...props} />;
    case 'instructor':
      return <InstructorHomeContent {...props} />;
    case 'technician':
      return <TechnicianHomeContent {...props} />;
    case 'developer':
      return <DeveloperHomeContent {...props} />;
    default:
      return <GenericHomeContent {...props} />;
  }
}

// ---------------------------------------------------------------------------
// Shared hero
// ---------------------------------------------------------------------------

function HomeHero({ roleLine, status }: { roleLine: string; status: { label: string; tone: 'online' | 'offline' | 'pending' } }) {
  const t = useTarisTheme();
  return (
    <View className="rounded-3xl overflow-hidden border border-outline-soft">
      <LinearGradient
        colors={t.isDark ? ['#2A2621', '#221F1B', '#191816'] : ['#003366', '#004080', '#002244']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
      />
      <View className="p-5 gap-3">
        <View className="flex-row items-center gap-3">
          <View className="flex-1 min-w-0 gap-0.5">
            <Text className={cx(type.h2, 'text-white')} numberOfLines={1} adjustsFontSizeToFit>
              GREYHOUNDS
            </Text>
            <Text className={cx(type.caption, 'text-white/70')} numberOfLines={2}>
              Target Alignment · Registration · Impact Scoring
            </Text>
          </View>
          <View className="flex-shrink-0">
            <UIAvatar initials="TG" size={46} />
          </View>
        </View>
        <View className="flex-row items-center justify-between gap-3">
          <Text className={cx(type.label, 'text-white/90 flex-1')} numberOfLines={1}>
            {roleLine}
          </Text>
          <View
            className="rounded-full px-3 py-1.5 flex-row items-center gap-1.5 flex-shrink-0"
            style={{ backgroundColor: status.tone === 'online' ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.10)' }}
          >
            <View
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: status.tone === 'online' ? '#A7D9A0' : '#E8D27A' }}
            />
            <Text className={cx(type.micro, 'uppercase text-white')} numberOfLines={1}>
              {status.label}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Session overview (shared)
// ---------------------------------------------------------------------------

function SessionOverview({ onOpenLive }: { onOpenLive?: () => void }) {
  const { workstation } = useApp();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [session, setSession] = useState<SessionDto | null>(null);

  const load = useCallback(async () => {
    const address = workstation.active;
    if (!address) {
      setError(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    const res = await getActiveSessions(address);
    if (res.ok) {
      setSession(res.value[0] ?? null);
    } else {
      setError(true);
    }
    setLoading(false);
  }, [workstation.active]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <UIListItem icon="progress-clock" iconTone="muted" title="Checking for active sessions…" subtitle="Loaded via authenticated REST" />
    );
  }
  if (error) {
    return (
      <UIListItem
        icon="wifi-off"
        iconTone="offline"
        title="Workstation offline"
        subtitle="Could not load sessions from the workstation."
        trailing={<UIChipButton title="RETRY" variant="soft" onPress={load} />}
      />
    );
  }
  if (session) {
    return (
      <UIListItem
        icon="target"
        iconTone="online"
        title={session.name}
        subtitle={`Unit ${session.unit_number ?? '—'} · ${session.status.toUpperCase()}`}
        trailing={<UIBadge label="active" tone="online" />}
      />
    );
  }
  return (
    <UIListItem
      icon="clock-alert-outline"
      iconTone="muted"
      title="No active session"
      subtitle="Waiting for the workstation to start a session."
    />
  );
}

// ---------------------------------------------------------------------------
// Shooter home
// ---------------------------------------------------------------------------

function ShooterHomeContent({ onOpenLive, onOpenHistory }: HomeTabProps) {
  const { workstation } = useApp();
  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <Animated.View entering={FadeInUp.duration(motion.NORMAL)}>
        <HomeHero
          roleLine="Shooter access"
          status={{ label: workstation.active ? 'LAN online' : 'offline', tone: workstation.active ? 'online' : 'pending' }}
        />
      </Animated.View>
      <UISection title="Session" />
      <SessionOverview onOpenLive={onOpenLive} />
      <View className="mt-3">
        <UIButton title="OPEN LIVE SESSION" icon="crosshairs-gps" block onPress={onOpenLive} />
      </View>
      <UISection title="History" />
      <UIButton title="SESSION HISTORY & STATISTICS" icon="history" variant="outline" block onPress={onOpenHistory} />
      <View className="mt-3">
        <UIStatusPill label="CONNECTION" status={workstation.active ? 'online' : 'offline'} />
      </View>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Instructor home
// ---------------------------------------------------------------------------

function InstructorHomeContent({ onOpenLive, onOpenHistory }: HomeTabProps) {
  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <HomeHero roleLine="Instructor access" status={{ label: 'shared sessions', tone: 'pending' }} />
      <UISection title="Session" />
      <SessionOverview onOpenLive={onOpenLive} />
      <View className="mt-3">
        <UIButton title="OPEN LIVE SESSION" icon="crosshairs-gps" block onPress={onOpenLive} />
      </View>
      <UISection title="Sessions & statistics" />
      <UIButton title="SESSION HISTORY & STATISTICS" icon="history" variant="outline" block onPress={onOpenHistory} />
      <Text className={cx(type.caption, 'text-text-lo mt-3')}>
        Note: the workstation does not model session ownership — session data is shared across
        authenticated roles.
      </Text>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Technician home
// ---------------------------------------------------------------------------

function TechnicianHomeContent({ onOpenLive, onOpenTools }: HomeTabProps) {
  const { workstation } = useApp();
  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <HomeHero
        roleLine="Technician access"
        status={{ label: workstation.active ? 'LAN online' : 'offline', tone: workstation.active ? 'online' : 'pending' }}
      />
      <UISection title="Session" />
      <SessionOverview onOpenLive={onOpenLive} />
      <View className="mt-3">
        <UIButton title="OPEN LIVE SESSION" icon="crosshairs-gps" block onPress={onOpenLive} />
      </View>
      <UISection title="Monitoring" />
      <UIListItem
        icon="tools"
        title="Diagnostics tools"
        subtitle="Workstation health, camera ping and AI-verifier status"
        trailing={<UIChipButton title="TOOLS" variant="soft" onPress={onOpenTools} />}
      />
      <Text className={cx(type.caption, 'text-text-lo mt-3')}>
        Monitoring only — the workstation owns all camera and CV processing.
      </Text>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Developer home
// ---------------------------------------------------------------------------

function DeveloperHomeContent({ onOpenLive, onOpenDevices, onOpenAudit }: HomeTabProps) {
  const [registry, setRegistry] = useState<DeviceRegistryResponse | null>(null);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const { workstation } = useApp();

  const load = useCallback(async () => {
    setState('loading');
    const address = await resolveWorkstation();
    if (!address) {
      setState('error');
      return;
    }
    const res = await loadDevices(address);
    if (res.ok) {
      setRegistry(res.data);
      setState('ready');
    } else {
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = registry?.devices.filter((d) => d.status === 'active').length ?? 0;
  const total = registry?.total ?? 0;

  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <HomeHero
        roleLine="Developer access"
        status={{ label: workstation.active ? 'LAN online' : 'offline', tone: workstation.active ? 'online' : 'pending' }}
      />
      <UISection title="Session" />
      <SessionOverview onOpenLive={onOpenLive} />
      <View className="mt-3">
        <UIButton title="OPEN LIVE SESSION" icon="crosshairs-gps" block onPress={onOpenLive} />
      </View>
      <UISection title="Registry" />
      <View className="flex-row gap-3">
        <UIStatTile icon="shield-check" label="Active" value={String(active)} tone={active > 0 ? 'online' : 'stale'} />
        <UIStatTile icon="devices" label="Total devices" value={String(total)} />
      </View>
      <View className="mt-3 gap-3">
        {state === 'loading' ? (
          <UIListItem icon="progress-clock" iconTone="muted" title="Loading device registry…" />
        ) : state === 'error' ? (
          <UIListItem
            icon="database-off"
            iconTone="offline"
            title="Registry unavailable"
            subtitle="Unable to load the mobile device registry right now."
            trailing={<UIChipButton title="RETRY" variant="soft" onPress={load} />}
          />
        ) : (
          <UIListItem
            icon="devices"
            title="Manage mobile devices"
            subtitle={`${active} active · ${total} total`}
            trailing={<UIChipButton title="OPEN" variant="soft" onPress={onOpenDevices} />}
          />
        )}
        <UIListItem
          icon="clipboard-check"
          title="Audit log"
          subtitle="Workstation security & operation events"
          trailing={<UIChipButton title="VIEW" variant="soft" onPress={onOpenAudit} />}
        />
      </View>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Generic (restricted) home
// ---------------------------------------------------------------------------

function GenericHomeContent({ onOpenLive, onOpenProfile }: HomeTabProps) {
  const { user, workstation } = useApp();
  const role = user?.role ?? null;
  const badgeText =
    role?.raw === 'developer'
      ? 'Developer access'
      : role?.raw === 'technician'
        ? 'Technician access'
        : role?.raw === 'instructor'
          ? 'Instructor access'
          : role?.raw === 'shooter'
            ? 'Shooter access'
            : 'Restricted';
  return (
    <ScrollView contentContainerStyle={styles.scroll} bounces={false} showsVerticalScrollIndicator={false}>
      <HomeHero roleLine={badgeText} status={{ label: 'restricted', tone: 'pending' }} />
      <UISection title="Workstation" />
      <UIListItem
        icon="lan"
        title={workstation.active ? `${workstation.active.host}:${workstation.active.port}` : 'Not paired'}
        subtitle="Single active workstation — paired endpoints take precedence"
        trailing={<UIBadge label={workstation.active ? 'online' : 'offline'} tone={workstation.active ? 'online' : 'offline'} />}
      />
      <UISection title="Quick actions" />
      <View className="gap-3">
        <UIButton title="OPEN LIVE SESSION" icon="crosshairs-gps" block onPress={onOpenLive} />
        <UIButton title="VIEW PROFILE" icon="account" variant="outline" block onPress={onOpenProfile} />
      </View>
      <Text className={cx(type.micro, 'uppercase text-text-dim text-center tracking-[1.6px] mt-8')}>
        Target Alignment, Registration & Impact Scoring
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 20,
    paddingBottom: 32,
    maxWidth: 600,
    alignSelf: 'center',
    width: '100%',
  },
});
