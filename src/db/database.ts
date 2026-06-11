import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { config } from '../config';

let db: Database.Database;

export function initDatabase(): Database.Database {
  // Ensure data directory exists
  const dbDir = path.dirname(config.dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  db = new Database(config.dbPath);

  // Performance optimizations
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');

  // Messages table — stores every incoming message
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id            TEXT PRIMARY KEY,
      webhook_url   TEXT,
      status        TEXT DEFAULT 'disconnected',
      phone_number  TEXT,
      name          TEXT,
      created_at    TEXT DEFAULT (datetime('now')),
      updated_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id                  TEXT PRIMARY KEY,
      session_id          TEXT NOT NULL,
      from_jid            TEXT NOT NULL,
      from_phone          TEXT,
      from_push_name      TEXT,
      chat_id             TEXT NOT NULL,
      is_group            INTEGER DEFAULT 0,
      type                TEXT NOT NULL,
      content             TEXT,
      media_url           TEXT,
      media_local_path    TEXT,
      media_mime          TEXT,
      media_filename      TEXT,
      media_size          INTEGER,
      media_caption       TEXT,
      media_width         INTEGER,
      media_height        INTEGER,
      media_duration      INTEGER,
      quoted_message_id   TEXT,
      quoted_content      TEXT,
      is_forwarded        INTEGER DEFAULT 0,
      forwarded_score     INTEGER DEFAULT 0,
      mentioned_jids      TEXT,
      reaction            TEXT,
      location_json       TEXT,
      contact_json        TEXT,
      timestamp           INTEGER NOT NULL,
      created_at          TEXT DEFAULT (datetime('now')),
      raw_json            TEXT,
      webhook_sent        INTEGER DEFAULT 0,
      webhook_status_code INTEGER,
      webhook_error       TEXT,
      webhook_sent_at     TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_msg_chat     ON messages(chat_id);
    CREATE INDEX IF NOT EXISTS idx_msg_from     ON messages(from_jid);
    CREATE INDEX IF NOT EXISTS idx_msg_ts       ON messages(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_msg_type     ON messages(type);

    -- Key-value store for runtime configuration (webhook URL, etc.)
    CREATE TABLE IF NOT EXISTS config (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Webhook delivery log
    CREATE TABLE IF NOT EXISTS webhook_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id  TEXT NOT NULL,
      message_id  TEXT,
      url         TEXT NOT NULL,
      attempt     INTEGER DEFAULT 1,
      status_code INTEGER,
      response    TEXT,
      error       TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );
  `);

    // Run migrations for existing DBs
    try { db.exec("ALTER TABLE messages ADD COLUMN session_id TEXT NOT NULL DEFAULT 'default'"); } catch (e) {}
    try { db.exec("ALTER TABLE webhook_log ADD COLUMN session_id TEXT NOT NULL DEFAULT 'default'"); } catch (e) {}
    try { db.exec("INSERT OR IGNORE INTO sessions (id, status) VALUES ('default', 'disconnected')"); } catch (e) {}

  return db;
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.');
  return db;
}
