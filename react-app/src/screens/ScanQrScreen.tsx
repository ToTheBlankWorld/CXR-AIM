/**
 * ScanQrScreen — port of ScanQrScreen.kt + QrAnalyzer. Camera preview with
 * the built-in ML Kit barcode scanner (react-native-camera-kit), reticle
 * overlay (dashed frame + sweep line), and every pairing-attempt status
 * line. Camera permission is requested here only. Auto-closes 1500ms after
 * PAIRED or a terminal failure.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Linking, StyleSheet, Text, View } from 'react-native';
import { Camera, CameraType } from 'react-native-camera-kit';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  PilssPrimaryButton,
  radii,
  spacing,
  typos,
  useTarisTheme,
} from '../design-system';
import { IconChevronLeft } from '../design-system/primitives/PilssIcons';
import { container } from '../services/container';
import { PairingAttempt, pairFromQr } from '../services/pairing';
import { ensureCameraAccess, ensureLocalNetworkAccess } from '../services/permissions';

const TERMINAL: PairingAttempt[] = [
  'PAIRED',
  'QR_MALFORMED',
  'QR_WRONG_TYPE',
  'QR_UNSUPPORTED_VERSION',
  'QR_INVALID_ENDPOINT',
  'QR_EXPIRED',
  'QR_ALREADY_USED',
  'REJECTED_BY_SERVER',
  'DEVICE_LIMIT',
  'SERVER_ERROR',
  'NETWORK_ERROR',
  'TIMEOUT',
];

interface ScanQrScreenProps {
  onBack: () => void;
}

export function ScanQrScreen({ onBack }: ScanQrScreenProps) {
  const t = useTarisTheme();
  const insets = useSafeAreaInsets();
  const [granted, setGranted] = useState(false);
  const [checked, setChecked] = useState(false);
  const [attempt, setAttempt] = useState<PairingAttempt>('IDLE');
  const deliveredRef = useRef(false);
  const closedRef = useRef(false);

  useEffect(() => {
    void (async () => {
      const ok = await ensureCameraAccess();
      setGranted(ok);
      setChecked(true);
    })();
  }, []);

  const finishWithDelay = useCallback(
    (_a: PairingAttempt) => {
      if (closedRef.current) return;
      closedRef.current = true;
      setTimeout(() => onBack(), 1500);
    },
    [onBack],
  );

  const handleCode = useCallback(
    (code: string) => {
      if (deliveredRef.current || closedRef.current) return;
      if (!code) return;
      deliveredRef.current = true;
      container.pairingEvents.emit('IN_PROGRESS');
      void pairFromQr(code, {
        onAttempt: (a) => {
          setAttempt(a);
          container.pairingEvents.emit(a);
          const notice = container.pairingNoticeFor(a);
          if (notice) {
            container.notifications.post(notice.severity, notice.title, notice.message, notice.category, notice.system);
          }
          if (a === 'PAIRED' || TERMINAL.includes(a)) {
            finishWithDelay(a);
          }
        },
        onPaired: () => {
          void ensureLocalNetworkAccess();
        },
      });
    },
    [finishWithDelay],
  );

  const statusLine = (() => {
    switch (attempt) {
      case 'IDLE':
        return 'Point your camera at the TARIS workstation QR code.';
      case 'IN_PROGRESS':
        return 'Pairing…';
      case 'PAIRED':
        return '✓ TARIS WORKSTATION PAIRED';
      case 'QR_MALFORMED':
        return 'INVALID PAIRING DATA';
      case 'QR_WRONG_TYPE':
        return 'INVALID TARIS QR';
      case 'QR_UNSUPPORTED_VERSION':
        return 'UNSUPPORTED PAIRING VERSION';
      case 'QR_INVALID_ENDPOINT':
        return 'INVALID TARIS QR';
      case 'QR_EXPIRED':
        return 'PAIRING QR EXPIRED — GENERATE A NEW CODE';
      case 'QR_ALREADY_USED':
        return 'THIS PAIRING CODE HAS ALREADY BEEN USED';
      case 'REJECTED_BY_SERVER':
        return 'PAIRING REJECTED BY WORKSTATION';
      case 'DEVICE_LIMIT':
        return 'DEVICE LIMIT REACHED — CONTACT ADMIN';
      case 'SERVER_ERROR':
        return 'WORKSTATION ERROR — TRY AGAIN';
      case 'NETWORK_ERROR':
        return 'UNABLE TO REACH TARIS WORKSTATION';
      case 'TIMEOUT':
        return 'PAIRING TIMED OUT — TRY AGAIN';
      default:
        return '';
    }
  })();

  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <View className="flex-row items-center gap-2 px-5 pt-2 pb-3" style={{ paddingTop: 12 }}>
        <Pressable
          onPress={onBack}
          accessibilityLabel="Back"
          accessibilityRole="button"
          hitSlop={12}
          className="w-10 h-10 rounded-2xl bg-surface-2 items-center justify-center"
        >
          <IconChevronLeft size={22} color={t.textPrimary} />
        </Pressable>
        <View className="flex-1 gap-0.5">
          <Text style={[typos.titleMedium, { color: t.textPrimary }]}>Scan QR code</Text>
          <Text style={[typos.labelSmall, { color: t.textSecondary, letterSpacing: 1.2 }]}>WORKSTATION PAIRING</Text>
        </View>
      </View>
      {checked && granted ? (
        <View style={styles.cameraWrap}>
          <Camera
            style={styles.camera}
            cameraType={CameraType.Back}
            scanBarcode
            onReadCode={(e) => handleCode(e.nativeEvent.codeStringValue)}
          />
          <ScanReticleOverlay />
        </View>
      ) : (
        <View style={styles.permissionBody}>
          <Text style={[typos.bodyLarge, { color: t.textPrimary, textAlign: 'center' }]}>
            {granted
              ? 'No camera device available.'
              : 'Camera access was declined. Grant camera access to scan the workstation pairing QR.'}
          </Text>
          {!granted ? (
            <PilssPrimaryButton
              wide
              label="GRANT CAMERA ACCESS"
              onPress={() => {
                void ensureCameraAccess().then((ok) => setGranted(ok));
              }}
            />
          ) : (
            <PilssPrimaryButton wide label="OPEN SETTINGS" onPress={() => Linking.openSettings()} />
          )}
        </View>
      )}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Animated.View key={attempt} entering={FadeInDown.duration(280)}>
          <Text style={[typos.labelLarge, { color: attempt === 'PAIRED' ? t.statusColors.online : t.textPrimary, textAlign: 'center' }]}>
            {statusLine}
          </Text>
        </Animated.View>
        <View style={styles.footerGap} />
        <PilssPrimaryButton wide label="CONNECTION OPTIONS" onPress={onBack} />
      </View>
    </View>
  );
}

/**
 * ScanReticleOverlay — square window at 78% width, white@75% dashed rounded
 * frame corners + horizontal sweep line (1800ms loop).
 */
function ScanReticleOverlay() {
  const t = useTarisTheme();
  const sweep = useSharedValue(0);
  useEffect(() => {
    sweep.value = withRepeat(
      withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.ease) }),
      -1,
      false,
    );
    return () => {
      sweep.value = 0;
    };
  }, [sweep]);

  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sweep.value * 300 }],
    opacity: 0.9 - sweep.value * 0.15,
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={styles.reticle}>
        {[styles.cornerTL, styles.cornerTR, styles.cornerBL, styles.cornerBR].map((corner, i) => (
          <View key={i} style={[corner, { borderColor: 'rgba(255,255,255,0.75)' }]} />
        ))}
        <Animated.View style={[styles.sweepLine, sweepStyle, { backgroundColor: t.primary }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  cameraWrap: {
    flex: 1,
    overflow: 'hidden',
  },
  camera: {
    flex: 1,
  },
  permissionBody: {
    flex: 1,
    padding: spacing.screenPadding,
    gap: spacing.lg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  footer: {
    padding: spacing.screenPadding,
    paddingBottom: spacing.xl,
  },
  footerGap: {
    height: spacing.md,
  },
  reticle: {
    position: 'absolute',
    width: '78%',
    aspectRatio: 1,
    alignSelf: 'center',
    top: '16%',
  },
  cornerTL: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 36,
    height: 36,
    borderLeftWidth: 4,
    borderTopWidth: 4,
    borderTopLeftRadius: radii.extraLarge + 16,
  },
  cornerTR: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 36,
    height: 36,
    borderRightWidth: 4,
    borderTopWidth: 4,
    borderTopRightRadius: radii.extraLarge + 16,
  },
  cornerBL: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 36,
    height: 36,
    borderLeftWidth: 4,
    borderBottomWidth: 4,
    borderBottomLeftRadius: radii.extraLarge + 16,
  },
  cornerBR: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 36,
    height: 36,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderBottomRightRadius: radii.extraLarge + 16,
  },
  sweepLine: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: 0,
    height: 3,
    borderRadius: 2,
  },
});
