/**
 * ConnectScreen v2 — same logic/parity, gluestack-style visuals: list-item
 * status cards, UIInputs, badges, animated manual section.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  UIBadge,
  UIButton,
  UIEmptyState,
  UIInput,
  UIKeyRow,
  UIListItem,
} from '../ui/index';
import { IconChevronLeft } from '../design-system/primitives/PilssIcons';
import { useTarisTheme } from '../design-system/ThemeProvider';
import { cx, type } from '../ui/tokens';
import { motion } from '../design-system/tokens';
import { container } from '../services/container';
import { getHealth } from '../services/api';
import { ServerHealth } from '../services/models';
import { PairingAttempt } from '../services/pairing';
import { ensureLocalNetworkAccess } from '../services/permissions';
import { getPairedWorkstation, PairedWorkstation } from '../services/stores/pairingStore';
import { getManualWorkstation, setManualWorkstation } from '../services/stores/workstationConfigStore';
import { useApp } from '../state/appState';
import {
  WorkstationAddress,
  hostAndPort,
  hostErrorText,
  isTarisService,
  parsePort,
  sanitizeHostInput,
  validateHost,
  validatePort,
} from '../services/workstation';

type TestState = 'IDLE' | 'CHECKING' | 'CONNECTED' | 'TIMEOUT' | 'UNREACHABLE' | 'INVALID_SERVER' | 'SERVER_ERROR';

interface ConnectScreenProps {
  onBack: () => void;
  onScanQr: () => void;
  onContinueToLogin: () => void;
  onUnpaired?: () => void;
}

export function ConnectScreen({ onBack, onScanQr, onContinueToLogin, onUnpaired }: ConnectScreenProps) {
  const t = useTarisTheme();
  const insets = useSafeAreaInsets();
  const [paired, setPaired] = useState<PairedWorkstation | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState<PairingAttempt>('IDLE');

  useEffect(() => {
    void (async () => {
      setPaired(await getPairedWorkstation());
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    const unsub = container.pairingEvents.subscribe((a) => {
      setAttempt(a);
      if (a === 'PAIRED') {
        void getPairedWorkstation().then(setPaired);
      }
    });
    return unsub;
  }, []);

  if (!loaded) {
    return <View className="flex-1 bg-background" />;
  }

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center gap-2 px-5 pt-2 pb-3">
        <Pressable onPress={onBack} accessibilityLabel="Back" hitSlop={12} className="w-10 h-10 rounded-2xl bg-surface-2 items-center justify-center">
          <IconChevronLeft size={22} color={t.textPrimary} />
        </Pressable>
        <View className="flex-1 gap-0.5">
          <Text className={cx(type.title, 'text-text-hi')}>Connect to TARIS</Text>
          <Text className={cx(type.micro, 'uppercase text-text-lo tracking-[1.2px]')}>Workstation pairing</Text>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 16 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {paired ? (
          <PairedContent
            paired={paired}
            onUnpaired={async () => {
              setPaired(null);
              onUnpaired?.();
            }}
          />
        ) : (
          <UnpairedContent attempt={attempt} onScanQr={onScanQr} />
        )}
        <View className="mt-6">
          <UIButton title="CONTINUE TO LOGIN" variant="outline" block onPress={onContinueToLogin} />
        </View>
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Unpaired path
// ---------------------------------------------------------------------------

function UnpairedContent({ attempt, onScanQr }: { attempt: PairingAttempt; onScanQr: () => void }) {
  const [manualVisible, setManualVisible] = useState(false);
  const [localDenied, setLocalDenied] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('8000');
  const [hostError, setHostError] = useState<string | null>(null);
  const [portError, setPortError] = useState<string | null>(null);
  const [saved, setSaved] = useState<WorkstationAddress | null>(null);
  const [testState, setTestState] = useState<TestState>('IDLE');
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [verified, setVerified] = useState<{ address: WorkstationAddress; health: ServerHealth } | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    void getManualWorkstation().then(setSaved);
  }, []);

  const runTest = useCallback(async () => {
    const seq = ++seqRef.current;
    const sanitized = sanitizeHostInput(host);
    const parsedPort = parsePort(port);
    const hErr = validateHost(sanitized ?? '');
    const pErr = validatePort(parsedPort);
    setHostError(hErr ? hostErrorText(hErr, sanitized ?? '') : null);
    setPortError(pErr);
    if (!sanitized || hErr || pErr || parsedPort === null) return;
    const address: WorkstationAddress = { host: sanitized, port: parsedPort };
    setTestState('CHECKING');
    try {
      const res = await getHealth(address);
      if (seq !== seqRef.current) return;
      if (res.ok) {
        setHealth(res.value);
        setVerified({ address, health: res.value });
        setTestState('CONNECTED');
      } else {
        setHealth(null);
        setTestState(
          res.kind === 'CONNECTION_TIMEOUT'
            ? 'TIMEOUT'
            : res.kind === 'NETWORK_UNREACHABLE'
              ? 'UNREACHABLE'
              : res.kind === 'INVALID_SERVER' || res.kind === 'MALFORMED_RESPONSE'
                ? 'INVALID_SERVER'
                : 'SERVER_ERROR',
        );
      }
    } catch {
      if (seq !== seqRef.current) return;
      setHealth(null);
      setTestState('UNREACHABLE');
    }
  }, [host, port]);

  const connectToWorkstation = useCallback(async () => {
    const sanitized = sanitizeHostInput(host);
    const parsedPort = parsePort(port);
    if (!sanitized || parsedPort === null) return;
    const address: WorkstationAddress = { host: sanitized, port: parsedPort };
    setConnecting(true);
    const res = await getHealth(address);
    setConnecting(false);
    if (res.ok && isTarisService(res.value.service)) {
      await setManualWorkstation(address);
      setSaved(address);
      setVerified({ address, health: res.value });
      setHealth(res.value);
      setTestState('CONNECTED');
    }
  }, [host, port]);

  const handleScanQr = useCallback(async () => {
    const granted = await ensureLocalNetworkAccess();
    setLocalDenied(!granted);
    if (granted) {
      onScanQr();
    }
  }, [onScanQr]);

  const enabledForConnect =
    testState === 'CONNECTED' &&
    verified !== null &&
    verified.address.host === sanitizeHostInput(host) &&
    verified.address.port === parsePort(port);

  return (
    <View className="gap-4">
      <Text className={cx(type.body, 'text-text-hi')}>
        Scan the QR code shown on your TARIS workstation.
      </Text>
      <UIButton title="SCAN QR CODE" icon="qrcode-scan" block onPress={handleScanQr} />
      {attempt !== 'IDLE' && attempt !== 'IN_PROGRESS' ? <PairingOutcomeCard attempt={attempt} /> : null}

      <Text
        onPress={() => setManualVisible((v) => !v)}
        className={cx(type.label, 'text-primary text-center py-3')}
      >
        {manualVisible ? 'HIDE MANUAL CONNECTION' : 'OR — ENTER SERVER MANUALLY'}
      </Text>

      {manualVisible ? (
        <Animated.View entering={FadeInDown.duration(motion.NORMAL)} className="gap-4">
          <UIInput
            label="Server address (IP or hostname)"
            icon="ip-network-outline"
            placeholder="192.168.x.x"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            value={host}
            onChangeText={(v) => setHost(v)}
            returnKeyType="next"
            error={hostError ?? undefined}
          />
          <UIInput
            label="Port"
            icon="ethernet"
            placeholder="8000"
            keyboardType="number-pad"
            value={port}
            onChangeText={(v) => setPort(v)}
            returnKeyType="done"
            onSubmitEditing={runTest}
            error={portError ?? undefined}
          />
          <View className="flex-row gap-3">
            <UIButton title="TEST CONNECTION" variant="outline" onPress={runTest} loading={testState === 'CHECKING'} className="flex-1" />
          </View>
          {saved ? (
            <UIListItem
              icon="content-save-outline"
              iconTone="muted"
              title="Saved workstation"
              subtitle={hostAndPort(saved)}
            />
          ) : null}
          <UIButton
            title={connecting ? 'CONNECTING…' : 'CONNECT TO WORKSTATION'}
            block
            icon="lan-connect"
            onPress={connectToWorkstation}
            loading={connecting}
            disabled={!enabledForConnect && !connecting}
          />
          <ConnectionStatusCard testState={testState} health={health} />
        </Animated.View>
      ) : null}
      {localDenied ? <LocalNetworkDeniedNotice /> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Pairing outcome card (all attempt states, exact copy)
// ---------------------------------------------------------------------------

function PairingOutcomeCard({ attempt }: { attempt: PairingAttempt }) {
  const [resetting, setResetting] = useState(false);

  const tone: 'online' | 'offline' | 'stale' | 'pending' =
    attempt === 'PAIRED' ? 'online' : attempt === 'QR_EXPIRED' || attempt === 'QR_ALREADY_USED' ? 'stale' : 'offline';
  const statusLabel = attempt === 'IN_PROGRESS' ? 'pairing' : attempt === 'PAIRED' ? 'paired' : 'failed';

  let label = '';
  let note: string | null = null;
  let explanation: string | null = null;
  let showReset = false;
  switch (attempt) {
    case 'IN_PROGRESS':
      label = 'Pairing…';
      break;
    case 'PAIRED':
      label = 'PAIRED — TARIS WORKSTATION CONNECTED';
      break;
    case 'QR_MALFORMED':
    case 'QR_WRONG_TYPE':
    case 'QR_INVALID_ENDPOINT':
      label = 'Invalid or unreadable pairing code.';
      break;
    case 'QR_UNSUPPORTED_VERSION':
      label = 'Unsupported pairing version. Update the TARIS app, then generate a new code.';
      break;
    case 'QR_EXPIRED':
      label = 'This pairing code has expired. Generate a new code.';
      break;
    case 'QR_ALREADY_USED':
      label = 'This pairing code has already been used.';
      note = 'Each code works once — generate a new code on the workstation.';
      break;
    case 'REJECTED_BY_SERVER':
      label = 'TARIS rejected this pairing request.';
      explanation =
        'This device was removed from TARIS. Reset Device Identity to pair again — then generate a NEW code on the workstation and scan it.';
      showReset = true;
      break;
    case 'DEVICE_LIMIT':
      label = 'No additional mobile devices can be paired.';
      break;
    case 'SERVER_ERROR':
      label = 'TARIS workstation encountered an error.';
      break;
    case 'NETWORK_ERROR':
      label = 'Unable to reach TARIS workstation.';
      break;
    case 'TIMEOUT':
      label = 'Pairing timed out. Try again.';
      break;
  }

  const onResetIdentity = async () => {
    setResetting(true);
    const { resetDeviceId } = await import('../services/stores/deviceIdentityStore');
    await resetDeviceId();
    setResetting(false);
  };

  return (
    <Animated.View entering={FadeInDown.duration(motion.NORMAL)}>
      <UIListItem
        icon={attempt === 'PAIRED' ? 'check-decagram' : 'qrcode-remove'}
        iconTone={attempt === 'PAIRED' ? 'online' : attempt === 'QR_ALREADY_USED' || attempt === 'QR_EXPIRED' ? 'stale' : 'offline'}
        title={label}
        subtitle={explanation ?? note ?? undefined}
        trailing={<UIBadge label={statusLabel} tone={tone} />}
      />
      {showReset ? (
        <View className="mt-3">
          <UIButton title="RESET DEVICE IDENTITY" variant="soft" onPress={onResetIdentity} loading={resetting} />
        </View>
      ) : null}
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------
// Connection status card
// ---------------------------------------------------------------------------

function ConnectionStatusCard({ testState, health }: { testState: TestState; health: ServerHealth | null }) {
  if (testState === 'CHECKING') {
    return <UIListItem icon="progress-clock" iconTone="muted" title="Checking TARIS workstation…" />;
  }
  if (testState === 'CONNECTED' && health) {
    return (
      <View className="gap-2">
        <UIListItem
          icon="check-decagram"
          iconTone="online"
          title="TARIS WORKSTATION FOUND"
          trailing={<UIBadge label="online" tone="online" />}
        />
        <View className="rounded-3xl bg-surface border border-outline-soft p-4">
          <UIKeyRow label="Server" value={health.service} mono />
          <UIKeyRow label="Status" value={health.status.toUpperCase()} mono />
          <UIKeyRow label="Protocol" value={`v${health.protocol_version}`} mono />
        </View>
      </View>
    );
  }
  const headline =
    testState === 'TIMEOUT'
      ? 'The workstation did not respond in time.'
      : testState === 'UNREACHABLE'
        ? 'Unable to reach TARIS workstation.'
        : testState === 'INVALID_SERVER'
          ? 'That address is not responding as a TARIS workstation.'
          : testState === 'SERVER_ERROR'
            ? 'The workstation returned an error.'
            : null;
  if (headline) {
    return (
      <View className="gap-2">
        <UIListItem icon="lan-disconnect" iconTone="offline" title={headline} trailing={<UIBadge label="offline" tone="offline" />} />
        <View className="rounded-3xl bg-surface border border-outline-soft p-4 gap-1">
          <Text className={cx(type.micro, 'uppercase text-text-lo')}>Possible causes</Text>
          {['Wrong IP address', 'Wrong port', 'The TARIS laptop is not running', 'This device is not on the same Wi-Fi', 'Windows Firewall blocking the port (allow port 8000 on the Private profile)'].map(
            (cause) => (
              <Text key={cause} className={cx(type.caption, 'text-text-lo')}>
                • {cause}
              </Text>
            ),
          )}
        </View>
      </View>
    );
  }
  return (
    <UIListItem icon="lan-disconnect" iconTone="muted" title="Not connected yet." trailing={<UIBadge label="offline" tone="offline" />} />
  );
}

// ---------------------------------------------------------------------------
// Paired path
// ---------------------------------------------------------------------------

function PairedContent({ paired, onUnpaired }: { paired: PairedWorkstation; onUnpaired: () => void }) {
  const [checking, setChecking] = useState(true);
  const [connected, setConnected] = useState(false);
  const [health, setHealth] = useState<ServerHealth | null>(null);

  const runCheck = useCallback(async () => {
    setChecking(true);
    const res = await getHealth({ host: paired.host, port: paired.port });
    setHealth(res.ok ? res.value : null);
    setConnected(res.ok && isTarisService(res.value.service));
    setChecking(false);
  }, [paired]);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  return (
    <View className="gap-3">
      <UIListItem
        icon="lan-check"
        iconTone={checking ? 'muted' : connected ? 'online' : 'offline'}
        title={hostAndPort(paired)}
        subtitle={checking ? 'Checking TARIS workstation…' : connected ? 'Pairing is active on this network.' : 'Pairing is kept. Check that the laptop is running and this device is on the same Wi-Fi.'}
        trailing={<UIBadge label={checking ? 'checking' : connected ? 'paired' : 'offline'} tone={checking ? 'pending' : connected ? 'online' : 'offline'} />}
      />
      <View className="rounded-3xl bg-surface border border-outline-soft p-4">
        <UIKeyRow label="Workstation" value={hostAndPort(paired)} mono />
        <UIKeyRow label="Device" value={paired.deviceId.slice(0, 8)} mono />
        <UIKeyRow label="Protocol" value={`v${paired.protocolVersion}`} mono />
      </View>
      <UIButton title="RETRY CONNECTION" block icon="refresh" onPress={runCheck} loading={checking} />
      <UIButton title="UNPAIR WORKSTATION" variant="outline" block icon="link-off" onPress={onUnpaired} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// LocalNetworkDeniedNotice — exact copy
// ---------------------------------------------------------------------------

export function LocalNetworkDeniedNotice() {
  const openSettings = () => {
    void (async () => {
      const { Linking } = await import('react-native');
      Linking.openSettings();
    })();
  };
  return (
    <Animated.View entering={FadeInDown.duration(motion.NORMAL)} className="mt-3">
      <UIListItem
        icon="shield-alert"
        iconTone="offline"
        title="LOCAL NETWORK ACCESS BLOCKED"
        subtitle="TARIS reaches your workstation directly on your network. Android only allows that after you grant the nearby-devices (local network) permission — try the action again to be asked, or enable it for TARIS in Android Settings."
        trailing={<UIButton title="SETTINGS" size="sm" variant="soft" onPress={openSettings} />}
      />
    </Animated.View>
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
