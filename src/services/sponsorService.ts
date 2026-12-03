import { Platform } from 'react-native';
import db from '../db/database';
import { fetchActiveSponsors, postSponsorImpression } from './api';
import { isOnline } from './syncService';
import { getDeviceId } from './deviceService';

export interface Sponsor {
  id: string;
  name: string;
  image_url: string;
  weight: number;
}

export async function syncSponsorsCache(): Promise<void> {
  if (Platform.OS === 'web') return;
  const online = await isOnline();
  if (!online) return;

  const res = await fetchActiveSponsors();
  if (!res.ok || !res.data) return;

  const now = new Date().toISOString();
  db.execSync('DELETE FROM sponsors_cache');
  for (const s of res.data) {
    db.runSync(
      'INSERT INTO sponsors_cache (id, name, image_url, weight, updated_at) VALUES (?, ?, ?, ?, ?)',
      [s.id, s.name || '', s.image_url || '', s.weight ?? 1, now]
    );
  }
}

/** Legge gli sponsor dalla cache locale (funziona sempre, anche offline) */
export function getCachedSponsors(): Sponsor[] {
  if (Platform.OS === 'web') return [];
  return db.getAllSync<Sponsor>('SELECT * FROM sponsors_cache');
}

/**
 * Sceglie uno sponsor a caso dalla cache, con probabilità proporzionale
 * al suo "weight". Se la cache è vuota, ritorna null (chi chiama mostra
 * il fallback col logo AR Billiards).
 */
export function pickWeightedSponsor(sponsors: Sponsor[]): Sponsor | null {
  if (sponsors.length === 0) return null;
  const totalWeight = sponsors.reduce((sum, s) => sum + (s.weight || 1), 0);
  let rand = Math.random() * totalWeight;
  for (const s of sponsors) {
    rand -= s.weight || 1;
    if (rand <= 0) return s;
  }
  return sponsors[sponsors.length - 1];
}

/** Registra un'impression: invia subito se online, altrimenti la accoda */
export async function recordImpression(sponsorId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const online = await isOnline();
  const deviceId = getDeviceId();

  if (online) {
    const res = await postSponsorImpression(sponsorId, deviceId);
    if (res.ok) return;
  }

  db.runSync(
    'INSERT INTO pending_impressions (sponsor_id, created_at) VALUES (?, ?)',
    [sponsorId, new Date().toISOString()]
  );
}

/** Prova a svuotare la coda di impression accumulate offline */
export async function flushPendingImpressions(): Promise<void> {
  if (Platform.OS === 'web') return;
  const online = await isOnline();
  if (!online) return;

  const deviceId = getDeviceId();
  const pending = db.getAllSync<{ id: number; sponsor_id: string }>(
    'SELECT id, sponsor_id FROM pending_impressions ORDER BY created_at ASC LIMIT 20'
  );

  for (const item of pending) {
    const res = await postSponsorImpression(item.sponsor_id, deviceId);
    if (res.ok) {
      db.runSync('DELETE FROM pending_impressions WHERE id = ?', [item.id]);
    } else {
      break;
    }
  }
}
