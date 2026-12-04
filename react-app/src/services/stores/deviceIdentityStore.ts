/**
 * DeviceIdentityStore — port of SharedPrefsDeviceIdentityStore: a random
 * installation UUID (never IMEI/serial). reset() regenerates after
 * revocation, since a revoked device_id can never pair again.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const K_ID = 'pilss_device_identity.installation_device_id';

function uuid(): string {
  // RFC4122 v4 — crypto-quality when available, deterministic fallback otherwise
  const cryptoApi = (globalThis as unknown as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function getDeviceId(): Promise<string> {
  const existing = await AsyncStorage.getItem(K_ID);
  if (existing) return existing;
  const fresh = uuid();
  await AsyncStorage.setItem(K_ID, fresh);
  return fresh;
}

export async function resetDeviceId(): Promise<string> {
  await AsyncStorage.removeItem(K_ID);
  return getDeviceId();
}
