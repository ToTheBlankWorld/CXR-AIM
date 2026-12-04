/**
 * SecureSessionStore — port of KeystoreSecureSessionStore. The bearer token
 * lives in Android Keystore-backed storage (react-native-keychain). No
 * plaintext fallback, mirroring the deliberate Kotlin decision.
 */
import * as Keychain from 'react-native-keychain';

const SERVICE = { username: 'taris', service: 'org.pilss.react.session' };

export async function saveToken(token: string): Promise<void> {
  await Keychain.setGenericPassword(SERVICE.username, token, {
    service: SERVICE.service,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    securityLevel: Keychain.SECURITY_LEVEL.SECURE_SOFTWARE,
  });
}

export async function loadToken(): Promise<string | null> {
  try {
    const result = await Keychain.getGenericPassword({ service: SERVICE.service });
    return result ? result.password : null;
  } catch {
    // storage failure must never surface as a crash; treat as no session
    return null;
  }
}

export async function clearToken(): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE.service });
  } catch {
    // ignore — clearing a missing entry is fine
  }
}
