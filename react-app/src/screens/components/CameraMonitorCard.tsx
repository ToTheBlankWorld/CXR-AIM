/**
 * CameraMonitorCard — port of CameraMonitorCard.kt + CameraMonitorViewModel:
 * native MJPEG stream (PilssMjpeg module), 4:3 preview, exact state copy
 * (CONNECTING TO CAMERA / WAITING FOR VIDEO / CAMERA OFFLINE / CAMERA
 * STREAM UNAVAILABLE + RETRY), status indicator, and lifecycle gating —
 * the stream runs ONLY while the card is visible and the app foregrounded.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Image, StyleSheet, Text, View } from 'react-native';
import {
  PilssCard,
  PilssSecondaryButton,
  PilssStatusIndicator,
  metric,
  radii,
  spacing,
  typos,
  useTarisTheme,
} from '../../design-system';
import { Mjpeg, MjpegState } from '../../services/native';
import { loadToken } from '../../services/stores/secureSession';
import { WorkstationAddress, mjpegUrl } from '../../services/workstation';

type MonitorState = 'STOPPED' | 'CONNECTING' | 'NO_FRAME' | 'STREAMING' | 'OFFLINE' | 'ERROR';

interface CameraMonitorCardProps {
  address: WorkstationAddress | null;
}

export function CameraMonitorCard({ address }: CameraMonitorCardProps) {
  try {
    return <CameraMonitorCardInner address={address} />;
  } catch (err) {
    console.error('[taris] CameraMonitorCard render error:', err); // eslint-disable-line no-console
    return null;
  }
}

function CameraMonitorCardInner({ address }: CameraMonitorCardProps) {
  const t = useTarisTheme();
  const [appState, setAppState] = useState<AppStateStatus>((AppState.currentState ?? 'active') as AppStateStatus);
  const [state, setState] = useState<MonitorState>('STOPPED');
  const [frameB64, setFrameB64] = useState<string | null>(null);
  const startedRef = useRef(false);
  const lastFrameAtRef = useRef(0);

  const indicator = ((s: MonitorState) => {
    switch (s) {
      case 'STREAMING':
        return 'ONLINE';
      case 'CONNECTING':
      case 'NO_FRAME':
        return 'CONNECTING';
      case 'OFFLINE':
      case 'ERROR':
        return 'OFFLINE';
      default:
        return 'PENDING';
    }
  })(state);

  const stop = useCallback(() => {
    if (startedRef.current) {
      startedRef.current = false;
      Mjpeg.stop();
    }
  }, []);

  const start = useCallback(async () => {
    if (!address || startedRef.current) return;
    startedRef.current = true;
    setState('CONNECTING');
    const token = await loadToken();
    Mjpeg.start(mjpegUrl(address), token ? `Bearer ${token}` : null);
  }, [address]);

  useEffect(() => {
    const stateSub = Mjpeg.onState((s: MjpegState) => {
      setState(s);
      if (s === 'STREAMING') {
        lastFrameAtRef.current = Date.now();
      }
    });
    const frameSub = Mjpeg.onFrame((b64: string) => {
      lastFrameAtRef.current = Date.now();
      setFrameB64(b64);
    });
    return () => {
      stateSub.remove();
      frameSub.remove();
      stop();
    };
  }, [stop]);

  // lifecycle gating — only stream while card visible + app foreground
  useEffect(() => {
    if (appState === 'active' && address) {
      void start();
    } else {
      stop();
      setState('STOPPED');
    }
  }, [appState, address, start, stop]);

  // NO_FRAME watchdog: connected but no frames for a while
  useEffect(() => {
    if (state !== 'CONNECTING' && state !== 'NO_FRAME') return;
    const timer = setInterval(() => {
      if (Date.now() - lastFrameAtRef.current > 6000 && lastFrameAtRef.current > 0) {
        setState('NO_FRAME');
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [state]);

  const retry = useCallback(() => {
    stop();
    setState('STOPPED');
    setTimeout(() => void start(), 120);
  }, [stop, start]);

  return (
    <PilssCard>
      <View style={styles.header}>
        <Text style={[typos.labelMedium, { color: t.textSecondary }]}>CAMERA MONITOR</Text>
        <PilssStatusIndicator label="Camera" status={indicator as 'ONLINE' | 'CONNECTING' | 'OFFLINE' | 'PENDING'} />
      </View>
      <CameraPreview
        t={t}
        state={state}
        frameB64={frameB64}
        onRetry={retry}
      />
    </PilssCard>
  );
}

/** Isolated + guarded so a preview-render failure degrades, never crashes. */
function CameraPreview({
  t,
  state,
  frameB64,
  onRetry,
}: {
  t: ReturnType<typeof useTarisTheme>;
  state: MonitorState;
  frameB64: string | null;
  onRetry: () => void;
}) {
  try {
    const statusA11y = `Camera preview not available. Status: ${state.toLowerCase()}.`;
    return (
      <View style={[styles.preview, { backgroundColor: t.surfaceSecondary }]}>
        {state === 'STREAMING' && frameB64 ? (
          <LiveFrame base64={frameB64} />
        ) : state === 'CONNECTING' ? (
          <View style={styles.overlay} accessibilityLabel={statusA11y}>
            <Text style={[metric.small, { color: t.textSecondary }]}>CONNECTING TO CAMERA</Text>
          </View>
        ) : state === 'NO_FRAME' ? (
          <View style={styles.overlay} accessibilityLabel={statusA11y}>
            <Text style={[typos.labelLarge, { color: t.textSecondary }]}>WAITING FOR VIDEO</Text>
          </View>
        ) : state === 'OFFLINE' ? (
          <View style={styles.overlay} accessibilityLabel={statusA11y}>
            <Text style={[typos.labelLarge, { color: t.textSecondary }]}>CAMERA OFFLINE</Text>
          </View>
        ) : state === 'ERROR' ? (
          <View style={styles.overlay} accessibilityLabel={statusA11y}>
            <Text style={[typos.labelLarge, { color: t.semantic.error }]}>CAMERA STREAM UNAVAILABLE</Text>
            <View style={styles.gapSm} />
            <PilssSecondaryButton label="RETRY" onPress={onRetry} />
          </View>
        ) : (
          <View style={styles.overlay} accessibilityLabel={statusA11y} />
        )}
      </View>
    );
  } catch (err) {
    console.error('[taris] CameraPreview error:', err); // eslint-disable-line no-console
    return null;
  }
}


/**
 * LiveFrame — double-buffered JPEG renderer.
 *
 * Swapping `source` on a single `<Image>` makes Android cross-fade/clear the
 * drawable while the next data-URI decodes, which at stream rate looks like
 * constant blinking. Keep the previous frame on screen and decode the new one
 * behind it (opacity 0); only promote it once `onLoad` fires. `fadeDuration=0`
 * disables Fresco's default 300 ms cross-fade, which otherwise restarts on
 * every frame.
 */
function LiveFrame({ base64 }: { base64: string }) {
  const seq = useRef(0);
  const [front, setFront] = useState<string | null>(null);
  const [back, setBack] = useState<{ id: number; b64: string } | null>(null);

  useEffect(() => {
    seq.current += 1;
    setBack({ id: seq.current, b64: base64 });
  }, [base64]);

  return (
    <View style={styles.frame} accessibilityLabel="Live camera preview from TARIS workstation.">
      {front ? (
        <Image
          source={{ uri: `data:image/jpeg;base64,${front}` }}
          style={styles.frame}
          resizeMode="contain"
          fadeDuration={0}
          accessible={false}
        />
      ) : null}
      {back ? (
        <Image
          key={back.id}
          source={{ uri: `data:image/jpeg;base64,${back.b64}` }}
          style={[styles.frame, styles.framePending]}
          resizeMode="contain"
          fadeDuration={0}
          accessible={false}
          onLoad={() => {
            setFront(back.b64);
            setBack(null);
          }}
          onError={() => setBack(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  preview: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radii.medium,
    overflow: 'hidden',
    marginTop: spacing.sm,
  },
  frame: {
    width: '100%',
    height: '100%',
  },
  framePending: {
    position: 'absolute',
    top: 0,
    left: 0,
    opacity: 0,
  },
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  gapSm: {
    height: spacing.sm + 4,
  },
});
