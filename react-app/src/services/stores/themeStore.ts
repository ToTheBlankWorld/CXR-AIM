/**
 * ThemePreferenceStore — port of SharedPrefsThemePreferenceStore.
 * Absent pref = LIGHT (resolveInitialThemeMode(null)); unknown string falls
 * back to SYSTEM. ThemeMode labels: System / Light / Dark.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeMode } from '../../design-system/tokens';

const K_MODE = 'pilss_appearance.theme_mode';

export async function loadThemeMode(): Promise<ThemeMode> {
  const raw = await AsyncStorage.getItem(K_MODE);
  if (raw === null) return 'light';
  if (raw === 'system' || raw === 'light' || raw === 'dark') return raw;
  return 'system';
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  await AsyncStorage.setItem(K_MODE, mode);
}
