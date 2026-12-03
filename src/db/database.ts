import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

// expo-sqlite non funziona su web — su web db è un oggetto vuoto
const db = Platform.OS !== 'web'
  ? SQLite.openDatabaseSync('ar_billiards.db')
  : null as unknown as SQLite.SQLiteDatabase;

export function initDatabase(): void {
  if (Platform.OS === 'web') return; // skip su web
  db.execSync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS billiards (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY NOT NULL,
      billiard_id TEXT NOT NULL,
      billiard_name TEXT NOT NULL,
      billiard_code TEXT NOT NULL,
      player1_name TEXT NOT NULL,
      player2_name TEXT NOT NULL,
      player1_score INTEGER NOT NULL DEFAULT 0,
      player2_score INTEGER NOT NULL DEFAULT 0,
      player1_matches INTEGER NOT NULL DEFAULT 0,
      player2_matches INTEGER NOT NULL DEFAULT 0,
      target_matches INTEGER NOT NULL DEFAULT 5,
      timer_seconds INTEGER NOT NULL DEFAULT 0,
      timer_running INTEGER NOT NULL DEFAULT 0,
      white_player INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      games TEXT NOT NULL DEFAULT '[]',
      pending_sync INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pending_sync (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_attempt_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offline_matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      score1 INTEGER, score2 INTEGER,
      match1 INTEGER, match2 INTEGER,
      saved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS offline_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      score1 INTEGER NOT NULL DEFAULT 0,
      score2 INTEGER NOT NULL DEFAULT 0,
      match1 INTEGER NOT NULL DEFAULT 0,
      match2 INTEGER NOT NULL DEFAULT 0,
      last_tiro1 INTEGER NOT NULL DEFAULT 0,
      last_tiro2 INTEGER NOT NULL DEFAULT 0,
      tiro_history TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sponsors_cache (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT,
      image_url TEXT,
      weight REAL DEFAULT 1,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pending_impressions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sponsor_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions (status);
    CREATE INDEX IF NOT EXISTS idx_sessions_billiard ON sessions (billiard_id);
    CREATE INDEX IF NOT EXISTS idx_pending_sync_entity ON pending_sync (entity_type, entity_id);
  `);
}

export default db;
