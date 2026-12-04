/**
 * NotificationSettingsStore — port of SharedPrefsNotificationSettingsStore
 * (file taris_notifications). Everything defaults ON.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type NoticeCategory = 'LOGIN_SECURITY' | 'CONNECTION' | 'TRAINING' | 'SYSTEM';

export const noticeCategoryLabel: Record<NoticeCategory, string> = {
  LOGIN_SECURITY: 'Login & Security',
  CONNECTION: 'Connection',
  TRAINING: 'Training / Session',
  SYSTEM: 'System',
};

const K_MASTER = 'taris_notifications.notifications_enabled';
const K_SOUND = 'taris_notifications.notification_sound_enabled';
const K_CATEGORY = 'taris_notifications.category_';

const ALL_CATEGORIES: NoticeCategory[] = ['LOGIN_SECURITY', 'CONNECTION', 'TRAINING', 'SYSTEM'];

export interface NotificationSettings {
  masterEnabled: boolean;
  soundEnabled: boolean;
  categories: Record<NoticeCategory, boolean>;
}

export async function loadNotificationSettings(): Promise<NotificationSettings> {
  const [master, sound, ...cats] = await Promise.all([
    AsyncStorage.getItem(K_MASTER),
    AsyncStorage.getItem(K_SOUND),
    ...ALL_CATEGORIES.map((c) => AsyncStorage.getItem(K_CATEGORY + c.toLowerCase())),
  ]);
  return {
    masterEnabled: master === null ? true : master === 'true',
    soundEnabled: sound === null ? true : sound === 'true',
    categories: {
      LOGIN_SECURITY: cats[0] === null ? true : cats[0] === 'true',
      CONNECTION: cats[1] === null ? true : cats[1] === 'true',
      TRAINING: cats[2] === null ? true : cats[2] === 'true',
      SYSTEM: cats[3] === null ? true : cats[3] === 'true',
    },
  };
}

export async function setMasterEnabled(v: boolean): Promise<void> {
  await AsyncStorage.setItem(K_MASTER, v ? 'true' : 'false');
}

export async function setSoundEnabled(v: boolean): Promise<void> {
  await AsyncStorage.setItem(K_SOUND, v ? 'true' : 'false');
}

export async function setCategoryEnabled(c: NoticeCategory, v: boolean): Promise<void> {
  await AsyncStorage.setItem(K_CATEGORY + c.toLowerCase(), v ? 'true' : 'false');
}
