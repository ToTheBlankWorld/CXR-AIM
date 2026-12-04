/**
 * RememberMeStore — port of SharedPrefsRememberMeStore. Stores only
 * non-sensitive data (username, host, port, mode) — NEVER the password.
 * Disabling wipes all keys immediately.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const K_REMEMBER = 'taris_remember_me.remember_me';
const K_USERNAME = 'taris_remember_me.last_username';
const K_HOST = 'taris_remember_me.last_host';
const K_PORT = 'taris_remember_me.last_port';
const K_MODE = 'taris_remember_me.last_mode';

export type RememberedLoginMode = 'MANUAL' | 'QR_PAIRED';

export interface RememberedLogin {
  username: string;
  host: string | null;
  port: number | null;
  mode: RememberedLoginMode | null;
}

export async function isRememberEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(K_REMEMBER)) === 'true';
}

export async function loadRemembered(): Promise<RememberedLogin | null> {
  if (!(await isRememberEnabled())) return null;
  const username = await AsyncStorage.getItem(K_USERNAME);
  if (!username) return null;
  const host = await AsyncStorage.getItem(K_HOST);
  const portRaw = await AsyncStorage.getItem(K_PORT);
  const port = portRaw !== null ? Number.parseInt(portRaw, 10) : NaN;
  const modeRaw = await AsyncStorage.getItem(K_MODE);
  const mode = modeRaw === 'MANUAL' || modeRaw === 'QR_PAIRED' ? modeRaw : null;
  const hostValid = host !== null && host.length > 0 && host.length <= 253;
  return {
    username,
    host: hostValid ? host : null,
    port: Number.isFinite(port) && port >= 1 && port <= 65535 ? port : null,
    mode,
  };
}

export async function saveRemembered(data: RememberedLogin): Promise<void> {
  await Promise.all([
    AsyncStorage.setItem(K_REMEMBER, 'true'),
    AsyncStorage.setItem(K_USERNAME, data.username),
    data.host !== null ? AsyncStorage.setItem(K_HOST, data.host) : AsyncStorage.removeItem(K_HOST),
    data.port !== null ? AsyncStorage.setItem(K_PORT, String(data.port)) : AsyncStorage.removeItem(K_PORT),
    data.mode !== null ? AsyncStorage.setItem(K_MODE, data.mode) : AsyncStorage.removeItem(K_MODE),
  ]);
}

export async function disableRemember(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(K_REMEMBER),
    AsyncStorage.removeItem(K_USERNAME),
    AsyncStorage.removeItem(K_HOST),
    AsyncStorage.removeItem(K_PORT),
    AsyncStorage.removeItem(K_MODE),
  ]);
}
