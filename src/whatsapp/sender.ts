import pino from 'pino';
import { config } from '../config';
import { getSocket } from './client';
import { getJidByPhone } from '../db/queries';

const logger = pino({ level: config.logLevel, name: 'sender' });

function toJid(phone: string): string {
  // If already a full JID (contains @), pass through as-is.
  // This handles WhatsApp @lid addresses used in multi-device protocol.
  if (phone.includes('@')) return phone;

  // Try to find the exact JID (including @lid) from the messages table
  const dbJid = getJidByPhone(phone);
  if (dbJid) return dbJid;

  return `${phone.replace(/[^\d]/g, '')}@s.whatsapp.net`;
}

function requireSocket() {
  const sock = getSocket();
  if (!sock) throw new Error('WhatsApp is not connected');
  return sock;
}

// ─── Text ──────────────────────────────────────────────────────────────────────

export async function sendText(to: string, text: string): Promise<{ id: string }> {
  const sock = requireSocket();
  const result = await sock.sendMessage(toJid(to), { text });
  logger.info({ to, id: result?.key.id }, 'Text sent');
  return { id: result?.key.id || '' };
}

// ─── Image ────────────────────────────────────────────────────────────────────

export async function sendImage(
  to: string,
  source: { url?: string; base64?: string },
  caption?: string
): Promise<{ id: string }> {
  const sock = requireSocket();
  const image = source.url ? { url: source.url } : Buffer.from(source.base64!, 'base64');
  const result = await sock.sendMessage(toJid(to), { image: image as any, caption });
  logger.info({ to, id: result?.key.id }, 'Image sent');
  return { id: result?.key.id || '' };
}

// ─── Video ────────────────────────────────────────────────────────────────────

export async function sendVideo(
  to: string,
  source: { url?: string; base64?: string },
  caption?: string
): Promise<{ id: string }> {
  const sock = requireSocket();
  const video = source.url ? { url: source.url } : Buffer.from(source.base64!, 'base64');
  const result = await sock.sendMessage(toJid(to), { video: video as any, caption });
  logger.info({ to, id: result?.key.id }, 'Video sent');
  return { id: result?.key.id || '' };
}

// ─── Audio ────────────────────────────────────────────────────────────────────

export async function sendAudio(
  to: string,
  source: { url?: string; base64?: string },
  asVoiceNote = true
): Promise<{ id: string }> {
  const sock = requireSocket();
  const audio = source.url ? { url: source.url } : Buffer.from(source.base64!, 'base64');
  const result = await sock.sendMessage(toJid(to), {
    audio: audio as any,
    mimetype: 'audio/ogg; codecs=opus',
    ptt: asVoiceNote,
  });
  logger.info({ to, id: result?.key.id }, 'Audio sent');
  return { id: result?.key.id || '' };
}

// ─── Document ─────────────────────────────────────────────────────────────────

export async function sendDocument(
  to: string,
  source: { url?: string; base64?: string },
  opts: { mimetype?: string; filename?: string; caption?: string } = {}
): Promise<{ id: string }> {
  const sock = requireSocket();
  const document = source.url ? { url: source.url } : Buffer.from(source.base64!, 'base64');
  const result = await sock.sendMessage(toJid(to), {
    document: document as any,
    mimetype: opts.mimetype || 'application/octet-stream',
    fileName: opts.filename || 'file',
    caption:  opts.caption,
  });
  logger.info({ to, id: result?.key.id }, 'Document sent');
  return { id: result?.key.id || '' };
}

// ─── Sticker ──────────────────────────────────────────────────────────────────

export async function sendSticker(
  to: string,
  source: { url?: string; base64?: string }
): Promise<{ id: string }> {
  const sock = requireSocket();
  const sticker = source.url ? { url: source.url } : Buffer.from(source.base64!, 'base64');
  const result = await sock.sendMessage(toJid(to), { sticker: sticker as any });
  logger.info({ to, id: result?.key.id }, 'Sticker sent');
  return { id: result?.key.id || '' };
}

// ─── Location ─────────────────────────────────────────────────────────────────

export async function sendLocation(
  to: string,
  latitude: number,
  longitude: number,
  opts: { name?: string; address?: string } = {}
): Promise<{ id: string }> {
  const sock = requireSocket();
  const result = await sock.sendMessage(toJid(to), {
    location: {
      degreesLatitude: latitude,
      degreesLongitude: longitude,
      name: opts.name,
      address: opts.address,
    },
  });
  logger.info({ to, id: result?.key.id }, 'Location sent');
  return { id: result?.key.id || '' };
}

// ─── Contact card ─────────────────────────────────────────────────────────────

export async function sendContact(
  to: string,
  displayName: string,
  phoneNumber: string
): Promise<{ id: string }> {
  const sock = requireSocket();
  const phone = phoneNumber.replace(/\D/g, '');
  const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${displayName}\nTEL;type=CELL;type=VOICE;waid=${phone}:+${phone}\nEND:VCARD`;
  const result = await sock.sendMessage(toJid(to), {
    contacts: { displayName, contacts: [{ vcard }] },
  });
  logger.info({ to, id: result?.key.id }, 'Contact sent');
  return { id: result?.key.id || '' };
}

// ─── Reaction ─────────────────────────────────────────────────────────────────

export async function sendReaction(
  to: string,
  messageId: string,
  emoji: string
): Promise<{ id: string }> {
  const sock = requireSocket();
  const jid = toJid(to);
  const result = await sock.sendMessage(jid, {
    react: { text: emoji, key: { id: messageId, remoteJid: jid, fromMe: false } },
  });
  logger.info({ to, messageId, emoji, id: result?.key.id }, 'Reaction sent');
  return { id: result?.key.id || '' };
}

// ─── Mark as read ─────────────────────────────────────────────────────────────

export async function markAsRead(to: string, messageId: string): Promise<void> {
  const sock = requireSocket();
  const jid = toJid(to);
  await sock.readMessages([{ id: messageId, remoteJid: jid, fromMe: false }]);
}
