import * as Network from 'expo-network';
import { patchSession, postGame, finishSession } from './api';
import {
  getPendingSyncItems,
  removePendingSync,
  incrementSyncAttempt,
  updateSessionLocal,
} from '../db/sessionRepository';

const MAX_ATTEMPTS = 8;
let syncInProgress = false;
let intervalHandle: ReturnType<typeof setInterval> | null = null;

export async function isOnline(): Promise<boolean> {
  const state = await Network.getNetworkStateAsync();
  return !!state.isConnected && !!state.isInternetReachable;
}

export async function syncPendingItems(): Promise<{ synced: number; failed: number }> {
  if (syncInProgress) return { synced: 0, failed: 0 };
  syncInProgress = true;

  let synced = 0;
  let failed = 0;

  try {
    const online = await isOnline();
    if (!online) return { synced, failed };

    const items = getPendingSyncItems();

    for (const item of items) {
      if (item.attempts >= MAX_ATTEMPTS) continue;

      const payload = JSON.parse(item.payload);
      let res: { ok: boolean; error: string | null; status: number; data: any };

      if (item.entity_type === 'session_update') {
        res = await patchSession(item.entity_id, payload);
      } else if (item.entity_type === 'game') {
        res = await postGame(
          payload.session_id,
          payload.player1_score,
          payload.player2_score,
          payload.winner_id,
          payload.timer_seconds
        );
      } else if (item.entity_type === 'session_finish') {
        res = await finishSession(item.entity_id);
      } else {
        removePendingSync(item.id);
        continue;
      }

      if (res.ok) {
        removePendingSync(item.id);
        updateSessionLocal(item.entity_id, { pending_sync: 0 });
        synced++;
      } else {
        incrementSyncAttempt(item.id, res.error ?? 'unknown error');
        failed++;
        if (res.status === 0) break;
      }
    }
  } finally {
    syncInProgress = false;
  }

  return { synced, failed };
}

export function startAutoSync(intervalMs: number = 30_000): void {
  if (intervalHandle) return;
  intervalHandle = setInterval(() => {
    syncPendingItems().catch(() => {});
  }, intervalMs);
}

export function stopAutoSync(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}