export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'error';
export type SessionStatus = 'active' | 'finished';

export interface Billiard {
  id: string;
  name: string;
  code: string;
  user_id: string;
  created_at: string;
}

export interface Game {
  id: string;
  session_id: string;
  player1_score: number;
  player2_score: number;
  winner_id: 1 | 2 | null;
  timer_seconds: number;
  created_at: string;
}

export interface ScoreboardSession {
  id: string;
  billiard_id: string;
  user_id: string;
  player1_name: string;
  player2_name: string;
  player1_score: number;
  player2_score: number;
  player1_matches: number;
  player2_matches: number;
  target_matches: number;
  timer_seconds: number;
  white_player: number;
  status: SessionStatus;
  games: Game[];
  created_at: string;
  finished_at: string | null;
}

export interface LocalSession {
  session: ScoreboardSession;
  timerRunning: boolean;
  pendingSync: boolean;
  savedAt: string;
}

export type SyncStatusType = 'pending' | 'syncing' | 'synced' | 'error';

export interface PendingSyncItem {
  id: number;
  entity_type: 'session_update' | 'game' | 'session_finish';
  entity_id: string;
  payload: string;
  attempts: number;
  last_attempt_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface AppConfig {
  device_id: string;
  device_name: string | null;
  api_base_url: string;
  auth_token: string | null;
}