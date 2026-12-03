import db from './database';
import { ScoreboardSession, Game, PendingSyncItem } from '../types';

function nowIso(): string {
  return new Date().toISOString();
}

// ─── BILLIARDS ───────────────────────────────────────────

export function saveBilliards(billiards: any[]): void {
  db.runSync('DELETE FROM billiards');
  for (const b of billiards) {
    db.runSync(
      'INSERT OR REPLACE INTO billiards (id, name, code, user_id, created_at) VALUES (?, ?, ?, ?, ?)',
      [b.id, b.name, b.code, b.user_id || '', b.created_at || nowIso()]
    );
  }
}

export function getBilliards(): any[] {
  return db.getAllSync('SELECT * FROM billiards ORDER BY name ASC');
}

// ─── SESSIONS ────────────────────────────────────────────

export function saveSession(session: ScoreboardSession, billiardName: string, billiardCode: string): void {
  db.runSync(
    `INSERT OR REPLACE INTO sessions (
      id, billiard_id, billiard_name, billiard_code,
      player1_name, player2_name,
      player1_score, player2_score,
      player1_matches, player2_matches,
      target_matches, timer_seconds, timer_running,
      white_player, status, games, pending_sync, created_at, finished_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      session.id, session.billiard_id, billiardName, billiardCode,
      session.player1_name, session.player2_name,
      session.player1_score, session.player2_score,
      session.player1_matches, session.player2_matches,
      session.target_matches, session.timer_seconds, 0,
      session.white_player, session.status,
      JSON.stringify(session.games || []),
      0, session.created_at, session.finished_at || null
    ]
  );
}

export function getSession(id: string): any | null {
  const row = db.getFirstSync<any>('SELECT * FROM sessions WHERE id = ?', [id]);
  if (!row) return null;
  return { ...row, games: JSON.parse(row.games || '[]') };
}

export function getActiveSessionForBilliard(billiardId: string): any | null {
  const row = db.getFirstSync<any>(
    "SELECT * FROM sessions WHERE billiard_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
    [billiardId]
  );
  if (!row) return null;
  return { ...row, games: JSON.parse(row.games || '[]') };
}

export function getAllSessions(): any[] {
  const rows = db.getAllSync<any>('SELECT * FROM sessions ORDER BY created_at DESC');
  return rows.map(r => ({ ...r, games: JSON.parse(r.games || '[]') }));
}

export function updateSessionLocal(id: string, updates: Partial<{
  player1_score: number;
  player2_score: number;
  player1_matches: number;
  player2_matches: number;
  player1_name: string;
  player2_name: string;
  timer_seconds: number;
  timer_running: number;
  status: string;
  games: Game[];
  finished_at: string;
  pending_sync: number;
}>): void {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.player1_score !== undefined) { fields.push('player1_score = ?'); values.push(updates.player1_score); }
  if (updates.player2_score !== undefined) { fields.push('player2_score = ?'); values.push(updates.player2_score); }
  if (updates.player1_matches !== undefined) { fields.push('player1_matches = ?'); values.push(updates.player1_matches); }
  if (updates.player2_matches !== undefined) { fields.push('player2_matches = ?'); values.push(updates.player2_matches); }
  if (updates.player1_name !== undefined) { fields.push('player1_name = ?'); values.push(updates.player1_name); }
  if (updates.player2_name !== undefined) { fields.push('player2_name = ?'); values.push(updates.player2_name); }
  if (updates.timer_seconds !== undefined) { fields.push('timer_seconds = ?'); values.push(updates.timer_seconds); }
  if (updates.timer_running !== undefined) { fields.push('timer_running = ?'); values.push(updates.timer_running); }
  if (updates.status !== undefined) { fields.push('status = ?'); values.push(updates.status); }
  if (updates.games !== undefined) { fields.push('games = ?'); values.push(JSON.stringify(updates.games)); }
  if (updates.finished_at !== undefined) { fields.push('finished_at = ?'); values.push(updates.finished_at); }
  if (updates.pending_sync !== undefined) { fields.push('pending_sync = ?'); values.push(updates.pending_sync); }

  if (fields.length === 0) return;
  values.push(id);
  db.runSync(`UPDATE sessions SET ${fields.join(', ')} WHERE id = ?`, values);
}

// ─── PENDING SYNC ─────────────────────────────────────────

export function enqueuePendingSync(entityType: string, entityId: string, payload: object): void {
  db.runSync(
    'INSERT INTO pending_sync (entity_type, entity_id, payload, attempts, created_at) VALUES (?, ?, ?, 0, ?)',
    [entityType, entityId, JSON.stringify(payload), nowIso()]
  );
}

export function getPendingSyncItems(): PendingSyncItem[] {
  return db.getAllSync<PendingSyncItem>(
    'SELECT * FROM pending_sync ORDER BY created_at ASC'
  );
}

export function removePendingSync(id: number): void {
  db.runSync('DELETE FROM pending_sync WHERE id = ?', [id]);
}

export function incrementSyncAttempt(id: number, error: string): void {
  db.runSync(
    'UPDATE pending_sync SET attempts = attempts + 1, last_attempt_at = ?, last_error = ? WHERE id = ?',
    [nowIso(), error, id]
  );
}