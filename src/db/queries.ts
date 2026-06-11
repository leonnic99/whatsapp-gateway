import { getDb } from './database';

export interface MessageRecord {
  id: string;
  session_id: string;
  from_jid: string;
  from_phone?: string;
  from_push_name?: string;
  chat_id: string;
  is_group: number;
  type: string;
  content?: string;
  media_url?: string;
  media_local_path?: string;
  media_mime?: string;
  media_filename?: string;
  media_size?: number;
  media_caption?: string;
  media_width?: number;
  media_height?: number;
  media_duration?: number;
  quoted_message_id?: string;
  quoted_content?: string;
  is_forwarded: number;
  forwarded_score?: number;
  mentioned_jids?: string;
  reaction?: string;
  location_json?: string;
  contact_json?: string;
  timestamp: number;
  raw_json?: string;
  webhook_sent?: number;
  webhook_status_code?: number;
  webhook_error?: string;
  webhook_sent_at?: string;
}

export function insertMessage(msg: MessageRecord): void {
  getDb().prepare(`
    INSERT OR REPLACE INTO messages (
      id, session_id, from_jid, from_phone, from_push_name,
      chat_id, is_group,
      type, content,
      media_url, media_local_path, media_mime, media_filename,
      media_size, media_caption, media_width, media_height, media_duration,
      quoted_message_id, quoted_content,
      is_forwarded, forwarded_score, mentioned_jids,
      reaction, location_json, contact_json,
      timestamp, raw_json
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?,
      ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?
    )
  `).run(
    msg.id, msg.session_id, msg.from_jid, msg.from_phone ?? null, msg.from_push_name ?? null,
    msg.chat_id, msg.is_group,
    msg.type, msg.content ?? null,
    msg.media_url ?? null, msg.media_local_path ?? null, msg.media_mime ?? null, msg.media_filename ?? null,
    msg.media_size ?? null, msg.media_caption ?? null, msg.media_width ?? null, msg.media_height ?? null, msg.media_duration ?? null,
    msg.quoted_message_id ?? null, msg.quoted_content ?? null,
    msg.is_forwarded, msg.forwarded_score ?? null, msg.mentioned_jids ?? null,
    msg.reaction ?? null, msg.location_json ?? null, msg.contact_json ?? null,
    msg.timestamp, msg.raw_json ?? null
  );
}

export function updateWebhookStatus(
  messageId: string,
  sent: boolean,
  statusCode?: number,
  error?: string
): void {
  getDb().prepare(`
    UPDATE messages SET
      webhook_sent        = ?,
      webhook_status_code = ?,
      webhook_error       = ?,
      webhook_sent_at     = datetime('now')
    WHERE id = ?
  `).run(sent ? 1 : 0, statusCode ?? null, error ?? null, messageId);
}

export function getMessages(options: {
  limit?: number;
  offset?: number;
  sessionId?: string;
  chatId?: string;
  type?: string;
  since?: number;
  until?: number;
} = {}): MessageRecord[] {
  const { limit = 50, offset = 0, sessionId, chatId, type, since, until } = options;
  let q = 'SELECT * FROM messages WHERE 1=1';
  const p: any[] = [];
  if (sessionId) { q += ' AND session_id = ?'; p.push(sessionId); }
  if (chatId) { q += ' AND chat_id = ?'; p.push(chatId); }
  if (type)   { q += ' AND type = ?';    p.push(type); }
  if (since)  { q += ' AND timestamp >= ?'; p.push(since); }
  if (until)  { q += ' AND timestamp <= ?'; p.push(until); }
  q += ' ORDER BY timestamp DESC LIMIT ? OFFSET ?';
  p.push(limit, offset);
  return getDb().prepare(q).all(...p) as MessageRecord[];
}

export function getMessageById(id: string): MessageRecord | undefined {
  return getDb().prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRecord | undefined;
}

export function getJidByPhone(phone: string): string | undefined {
  const cleanPhone = phone.replace(/[^\d]/g, '');
  const row = getDb().prepare(
    'SELECT from_jid FROM messages WHERE from_phone = ? ORDER BY timestamp DESC LIMIT 1'
  ).get(cleanPhone) as { from_jid: string } | undefined;
  return row?.from_jid;
}

// ─── Sessions ─────────────────────────────────────────────────────────────

export interface SessionRecord {
  id: string;
  webhook_url?: string;
  status: string;
  phone_number?: string;
  name?: string;
  created_at: string;
  updated_at: string;
}

export function createSession(id: string): void {
  getDb().prepare(`
    INSERT OR IGNORE INTO sessions (id, status)
    VALUES (?, 'disconnected')
  `).run(id);
}

export function getSession(id: string): SessionRecord | undefined {
  return getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRecord | undefined;
}

export function getAllSessions(): SessionRecord[] {
  return getDb().prepare('SELECT * FROM sessions ORDER BY created_at DESC').all() as SessionRecord[];
}

export function updateSessionStatus(id: string, status: string, phone_number?: string, name?: string): void {
  getDb().prepare(`
    UPDATE sessions SET
      status = ?,
      phone_number = COALESCE(?, phone_number),
      name = COALESCE(?, name),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(status, phone_number ?? null, name ?? null, id);
}

export function updateSessionWebhook(id: string, webhook_url: string): void {
  getDb().prepare(`
    UPDATE sessions SET
      webhook_url = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(webhook_url, id);
}

export function deleteSession(id: string): void {
  getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
  // Also delete associated messages and webhooks to keep DB clean
  getDb().prepare('DELETE FROM messages WHERE session_id = ?').run(id);
  getDb().prepare('DELETE FROM webhook_log WHERE session_id = ?').run(id);
}

// ─── Config ───────────────────────────────────────────────────────────────

export function getConfig(key: string): string | undefined {
  const row = getDb().prepare('SELECT value FROM config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function setConfig(key: string, value: string): void {
  getDb().prepare(`
    INSERT OR REPLACE INTO config (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
  `).run(key, value);
}

export function insertWebhookLog(log: {
  session_id: string;
  message_id?: string;
  url: string;
  attempt: number;
  status_code?: number;
  response?: string;
  error?: string;
}): void {
  getDb().prepare(`
    INSERT INTO webhook_log (session_id, message_id, url, attempt, status_code, response, error)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    log.session_id,
    log.message_id ?? null,
    log.url,
    log.attempt,
    log.status_code ?? null,
    log.response ?? null,
    log.error ?? null
  );
}
