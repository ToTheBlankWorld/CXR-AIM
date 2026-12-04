/**
 * PairingStore — port of SharedPrefsPairingStore: paired workstation
 * coordinates + the one-time pairing replay guard (which deliberately
 * survives unpair).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WorkstationAddress } from '../workstation';

const FILE = 'pilss_pairing_state';
const K_HOST = `${FILE}.paired_host`;
const K_PORT = `${FILE}.paired_port`;
const K_DEVICE = `${FILE}.paired_device_id`;
const K_AT = `${FILE}.paired_at`;
const K_PROTOCOL = `${FILE}.paired_protocol`;
const K_LAST_PAIRING = `${FILE}.last_consumed_pairing_id`;

export interface PairedWorkstation extends WorkstationAddress {
  deviceId: string;
  pairedAtEpochMs: number;
  protocolVersion: number;
}

export async function getPairedWorkstation(): Promise<PairedWorkstation | null> {
  const [host, port, deviceId, at, protocol] = await Promise.all([
    AsyncStorage.getItem(K_HOST),
    AsyncStorage.getItem(K_PORT),
    AsyncStorage.getItem(K_DEVICE),
    AsyncStorage.getItem(K_AT),
    AsyncStorage.getItem(K_PROTOCOL),
  ]);
  if (!host || !deviceId) return null;
  const portNum = Number.parseInt(port ?? '', 10);
  if (!Number.isFinite(portNum) || portNum < 1 || portNum > 65535) return null;
  return {
    host,
    port: portNum,
    deviceId,
    pairedAtEpochMs: Number.parseInt(at ?? '0', 10) || 0,
    protocolVersion: Number.parseInt(protocol ?? '1', 10) || 1,
  };
}

export async function setPairedWorkstation(p: PairedWorkstation): Promise<void> {
  await Promise.all([
    AsyncStorage.setItem(K_HOST, p.host),
    AsyncStorage.setItem(K_PORT, String(p.port)),
    AsyncStorage.setItem(K_DEVICE, p.deviceId),
    AsyncStorage.setItem(K_AT, String(p.pairedAtEpochMs)),
    AsyncStorage.setItem(K_PROTOCOL, String(p.protocolVersion)),
  ]);
}

/** unpair removes exactly the five keys, keeping the replay guard. */
export async function unpair(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(K_HOST),
    AsyncStorage.removeItem(K_PORT),
    AsyncStorage.removeItem(K_DEVICE),
    AsyncStorage.removeItem(K_AT),
    AsyncStorage.removeItem(K_PROTOCOL),
  ]);
}

export async function getLastConsumedPairingId(): Promise<string | null> {
  return AsyncStorage.getItem(K_LAST_PAIRING);
}

export async function setLastConsumedPairingId(id: string): Promise<void> {
  await AsyncStorage.setItem(K_LAST_PAIRING, id);
}
