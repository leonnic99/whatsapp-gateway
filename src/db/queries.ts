import { getDb } from './database';

export interface MessageRecord {
  id: string;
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
      id, from_jid, from_phone, from_push_name,
      chat_id, is_group,
      type, content,
      media_url, media_local_path, media_mime, media_filename,
      media_size, media_caption, media_width, media_height, media_duration,
      quoted_message_id, quoted_content,
      is_forwarded, forwarded_score, mentioned_jids,
      reaction, location_json, contact_json,
      timestamp, raw_json
    ) VALUES (
      @id, @from_jid, @from_phone, @from_push_name,
      @chat_id, @is_group,
      @type, @content,
      @media_url, @media_local_path, @media_mime, @media_filename,
      @media_size, @media_caption, @media_width, @media_height, @media_duration,
      @quoted_message_id, @quoted_content,
      @is_forwarded, @forwarded_score, @mentioned_jids,
      @reaction, @location_json, @contact_json,
      @timestamp, @raw_json
    )
  `).run(msg);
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
  chatId?: string;
  type?: string;
  since?: number;
  until?: number;
} = {}): MessageRecord[] {
  const { limit = 50, offset = 0, chatId, type, since, until } = options;
  let q = 'SELECT * FROM messages WHERE 1=1';
  const p: any[] = [];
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
  message_id?: string;
  url: string;
  attempt: number;
  status_code?: number;
  response?: string;
  error?: string;
}): void {
  getDb().prepare(`
    INSERT INTO webhook_log (message_id, url, attempt, status_code, response, error)
    VALUES (@message_id, @url, @attempt, @status_code, @response, @error)
  `).run(log);
}
