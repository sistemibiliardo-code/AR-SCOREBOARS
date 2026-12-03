import 'react-native-get-random-values';
import { Platform } from 'react-native';
import { v4 as uuidv4 } from 'uuid';
import db from '../db/database';

let cachedDeviceId: string | null = null;

export function getDeviceId(): string {
  if (Platform.OS === 'web') return 'web-preview-device';
  if (cachedDeviceId) return cachedDeviceId;

  const row = db.getFirstSync<{ value: string }>(
    `SELECT value FROM app_config WHERE key = 'device_id'`
  );

  if (row?.value) {
    cachedDeviceId = row.value;
    return row.value;
  }

  const newId = uuidv4();
  db.runSync(
    `INSERT INTO app_config (key, value) VALUES ('device_id', ?)`,
    [newId]
  );
  cachedDeviceId = newId;
  return newId;
}

export function getConfigValue(key: string): string | null {
  if (Platform.OS === 'web') return null;
  const row = db.getFirstSync<{ value: string }>(
    `SELECT value FROM app_config WHERE key = ?`,
    [key]
  );
  return row?.value ?? null;
}

export function setConfigValue(key: string, value: string): void {
  if (Platform.OS === 'web') return;
  db.runSync(
    'INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

export function getApiBaseUrl(): string {
  if (Platform.OS === 'web') return 'https://arbilliardsapp.com';
  return getConfigValue('api_base_url') ?? 'https://arbilliardsapp.com';
}
