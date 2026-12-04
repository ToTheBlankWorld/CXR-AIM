/**
 * RevokedScreen — port of RevokedScreen.kt. A revoked device_id can never
 * pair again, so "RETURN TO CONNECT" resets the device identity.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  PilssCard,
  PilssPrimaryButton,
  PilssStatusIndicator,
  metric,
  spacing,
  typos,
  useTarisTheme,
} from '../design-system';
import { unpairAndReset } from '../services/pairing';

export function RevokedScreen({ onReturnToConnect }: { onReturnToConnect: () => void }) {
  const t = useTarisTheme();
  const [busy, setBusy] = useState(false);
  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <PilssCard>
          <Text style={[typos.titleLarge, { color: t.textPrimary }]}>DEVICE ACCESS REVOKED</Text>
          <View style={styles.gapXs} />
          <PilssStatusIndicator label="ACCESS" status="OFFLINE" />
          <Text style={[typos.bodyMedium, { color: t.textPrimary }]}>
            This device has been revoked by the TARIS workstation. Its sessions were terminated and it
            cannot be used until it is paired again.
          </Text>
          <Text style={[typos.bodyMedium, { color: t.textPrimary }]}>
            Returning to the connect flow will start a new pairing with a fresh device identity. Ask the
            workstation operator to generate a new QR code.
          </Text>
          <View style={styles.gapMd} />
          <PilssPrimaryButton
            wide
            label="RETURN TO CONNECT"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              await unpairAndReset(true);
              setBusy(false);
              onReturnToConnect();
            }}
          />
        </PilssCard>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.screenPadding,
    maxWidth: 480,
    alignSelf: 'center',
    width: '100%',
  },
  gapXs: {
    height: spacing.xs,
  },
  gapMd: {
    height: spacing.md,
  },
});
