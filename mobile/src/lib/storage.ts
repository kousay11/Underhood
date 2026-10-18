// Settings and history, persisted with AsyncStorage (per device).
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { HistoryItem, Role, UiLanguage } from './types';

export interface Settings {
  apiUrl: string;
  apiKey: string;
  language: UiLanguage;
  role: Role | null;          // null until chosen on the welcome screen
}

const SETTINGS_KEY = 'garage.settings.v1';
const HISTORY_KEY = 'garage.history.v1';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string };

/** Without an explicit address, assume the backend runs on the PC that serves the app (port 8000): a phone on the
 * same Wi-Fi then works with no setup. "localhost" would point at the phone itself. */
function defaultApiUrl() {
  const configured = extra.apiUrl ?? '';
  if (configured && !/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(configured)) return configured;
  const host = Platform.OS === 'web'
    ? globalThis.location?.hostname
    : (Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost)?.split(':')[0];
  return host ? `http://${host}:8000` : configured || 'http://localhost:8000';
}

export const DEFAULT_SETTINGS: Settings = {
  apiUrl: defaultApiUrl(),
  apiKey: '',
  language: 'fr',
  role: null,
};

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    const s: Settings = raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
    return { ...s, language: s.language === 'en' ? 'en' : 'fr', role: s.role === 'driver' || s.role === 'pro' ? s.role : null };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export async function loadHistory(): Promise<HistoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as HistoryItem[]) : [];
  } catch {
    return [];
  }
}

export async function addHistory(item: HistoryItem): Promise<void> {
  const list = (await loadHistory()).filter((h) => h.id !== item.id);
  list.unshift(item);
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 50)));
}

export async function removeHistory(id: string): Promise<void> {
  const list = (await loadHistory()).filter((h) => h.id !== id);
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(list));
}

export async function clearHistory(): Promise<void> {
  await AsyncStorage.removeItem(HISTORY_KEY);
}
