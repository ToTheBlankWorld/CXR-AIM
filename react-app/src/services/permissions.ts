/**
 * Permissions — ports of the local-network gate + camera + notifications.
 * ACCESS_LOCAL_NETWORK (Android 17 / API 37) gates plain-HTTP LAN access;
 * it is requested only from user-initiated screens (Connect/Login/Scan),
 * never at startup. Loopback is exempt server-side.
 */
import { PermissionsAndroid, Platform } from 'react-native';

export const LOCAL_NETWORK_PERMISSION = 'android.permission.ACCESS_LOCAL_NETWORK' as const;

/** Loopback destinations (127.0.0.1, localhost) are exempt from the
 * Android 17 local-network gate. */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'localhost' || h.startsWith('127.');
}

/** ensureLocalNetworkAccess — resolves true when usable. */
export async function ensureLocalNetworkAccess(host?: string): Promise<boolean> {
  if (host && isLoopbackHost(host)) return true; // loopback is exempt
  if (Number(Platform.Version) < 37) return true; // pre-Android-17: not enforced
  try {
    const already = await PermissionsAndroid.check(LOCAL_NETWORK_PERMISSION);
    if (already) return true;
    const result = await PermissionsAndroid.request(LOCAL_NETWORK_PERMISSION);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** ensureCameraAccess — requested only on the Scan QR screen. */
export async function ensureCameraAccess(): Promise<boolean> {
  try {
    const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (already) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** ensurePostNotifications — API 33+ runtime gate for system tray. */
export async function ensurePostNotifications(): Promise<boolean> {
  if (Number(Platform.Version) < 33) return true;
  try {
    const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    if (already) return true;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}
