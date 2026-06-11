import {
  proto,
  downloadMediaMessage,
  getContentType,
} from '@whiskeysockets/baileys';
import path from 'path';
import fs from 'fs';
import mime from 'mime-types';
import pino from 'pino';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { sessionManager } from './sessionManager';
import { insertMessage, MessageRecord } from '../db/queries';
import { sendWebhook, WebhookPayload } from '../webhook/sender';

const logger = pino({ level: config.logLevel, name: 'handler' });

if (!fs.existsSync(config.mediaPath)) {
  fs.mkdirSync(config.mediaPath, { recursive: true });
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

const phoneFromJid = (jid: string) => jid.split('@')[0].split(':')[0];
const isGroup = (jid: string) => jid.endsWith('@g.us');

async function downloadMedia(
  message: proto.IWebMessageInfo,
  ext: string,
  sessionId: string
): Promise<string | null> {
  const sock = sessionManager.getSocket(sessionId);
  try {
    const buffer = await downloadMediaMessage(
      message,
      'buffer',
      {},
      { logger: pino({ level: 'silent' }) as any, reuploadRequest: sock!.updateMediaMessage }
    );
    if (!buffer || !Buffer.isBuffer(buffer)) return null;

    const filename = `${Date.now()}_${(message.key.id || 'x').slice(0, 8)}.${ext}`;
    const filepath = path.join(config.mediaPath, filename);
    fs.writeFileSync(filepath, buffer as Buffer);
    logger.debug({ filename, bytes: (buffer as Buffer).length }, 'Media saved');
    return filepath;
  } catch (err) {
    logger.error({ err }, 'Failed to download media');
    return null;
  }
}

// ─── Main handler ──────────────────────────────────────────────────────────────

export async function handleIncomingMessage(raw: proto.IWebMessageInfo, sessionId: string): Promise<void> {
  const msgId     = raw.key.id || uuidv4();
  const fromJid   = raw.key.remoteJid || '';
  const pushName  = raw.pushName || null;
  const timestamp = Number(raw.messageTimestamp) || Math.floor(Date.now() / 1000);
  const group     = isGroup(fromJid);

  // For group messages the actual sender is in key.participant
  const senderJid   = group ? (raw.key.participant || fromJid) : fromJid;
  const senderPhone = phoneFromJid(senderJid);

  const msgContent = raw.message!;
  const contentType = getContentType(msgContent) || 'unknown';

  logger.info({ msgId, from: senderPhone, group, type: contentType }, '← Message received');

  // ─── Shared context (quoted, mentions, forward) ──────────────────────────
  const ctx: any = (msgContent as any)?.[contentType]?.contextInfo ?? {};
  const quotedInfo = ctx.quotedMessage
    ? { id: ctx.stanzaId || '', content: JSON.stringify(ctx.quotedMessage) }
    : null;
  const isForwarded   = Boolean(ctx.isForwarded);
  const fwdScore      = ctx.forwardingScore || 0;
  const mentionedJids: string[] = ctx.mentionedJid || [];

  // ─── Per-type parsing ────────────────────────────────────────────────────
  let type        = 'unknown';
  let textContent: string | null = null;
  let mediaFields: Partial<MessageRecord> = {};
  let locationJson: string | null = null;
  let contactJson: string | null  = null;
  let reaction: string | null     = null;

  switch (contentType) {
    // Plain text
    case 'conversation':
    case 'extendedTextMessage': {
      type = 'text';
      textContent = msgContent.conversation ?? msgContent.extendedTextMessage?.text ?? null;
      break;
    }

    // Image
    case 'imageMessage': {
      type = 'image';
      const img = msgContent.imageMessage!;
      textContent = img.caption || null;
      mediaFields = {
        media_mime:    img.mimetype || 'image/jpeg',
        media_caption: img.caption  || undefined,
        media_width:   img.width    || undefined,
        media_height:  img.height   || undefined,
        media_size:    Number(img.fileLength) || undefined,
      };
      const p = await downloadMedia(raw, 'jpg', sessionId);
      if (p) { mediaFields.media_local_path = p; mediaFields.media_url = `${config.baseUrl}/media/${path.basename(p)}`; mediaFields.media_filename = path.basename(p); }
      break;
    }

    // Video
    case 'videoMessage': {
      type = 'video';
      const vid = msgContent.videoMessage!;
      textContent = vid.caption || null;
      mediaFields = {
        media_mime:     vid.mimetype || 'video/mp4',
        media_caption:  vid.caption  || undefined,
        media_width:    vid.width    || undefined,
        media_height:   vid.height   || undefined,
        media_size:     Number(vid.fileLength) || undefined,
        media_duration: vid.seconds  || undefined,
      };
      const p = await downloadMedia(raw, 'mp4', sessionId);
      if (p) { mediaFields.media_local_path = p; mediaFields.media_url = `${config.baseUrl}/media/${path.basename(p)}`; mediaFields.media_filename = path.basename(p); }
      break;
    }

    // Audio / Voice note
    case 'audioMessage': {
      type = 'audio';
      const audio = msgContent.audioMessage!;
      const ext = audio.mimetype?.includes('ogg') ? 'ogg' : 'mp4';
      mediaFields = {
        media_mime:     audio.mimetype || 'audio/ogg',
        media_size:     Number(audio.fileLength) || undefined,
        media_duration: audio.seconds || undefined,
      };
      const p = await downloadMedia(raw, ext, sessionId);
      if (p) { mediaFields.media_local_path = p; mediaFields.media_url = `${config.baseUrl}/media/${path.basename(p)}`; mediaFields.media_filename = path.basename(p); }
      break;
    }

    // Document / PDF / File
    case 'documentMessage': {
      type = 'document';
      const doc = msgContent.documentMessage!;
      const ext = mime.extension(doc.mimetype || 'application/octet-stream') || 'bin';
      textContent = doc.title || doc.caption || null;
      mediaFields = {
        media_mime:     doc.mimetype   || undefined,
        media_filename: doc.fileName   || undefined,
        media_size:     Number(doc.fileLength) || undefined,
        media_caption:  doc.caption    || undefined,
      };
      const p = await downloadMedia(raw, ext as string, sessionId);
      if (p) { mediaFields.media_local_path = p; mediaFields.media_url = `${config.baseUrl}/media/${path.basename(p)}`; if (!mediaFields.media_filename) mediaFields.media_filename = path.basename(p); }
      break;
    }

    // Sticker
    case 'stickerMessage': {
      type = 'sticker';
      const s = msgContent.stickerMessage!;
      mediaFields = { media_mime: s.mimetype || 'image/webp', media_size: Number(s.fileLength) || undefined };
      const p = await downloadMedia(raw, 'webp', sessionId);
      if (p) { mediaFields.media_local_path = p; mediaFields.media_url = `${config.baseUrl}/media/${path.basename(p)}`; mediaFields.media_filename = path.basename(p); }
      break;
    }

    // Location
    case 'locationMessage': {
      type = 'location';
      const loc = msgContent.locationMessage!;
      locationJson = JSON.stringify({ latitude: loc.degreesLatitude, longitude: loc.degreesLongitude, name: loc.name || null, address: loc.address || null });
      textContent = loc.name || loc.address || null;
      break;
    }

    // Live location
    case 'liveLocationMessage': {
      type = 'live_location';
      const ll = msgContent.liveLocationMessage!;
      locationJson = JSON.stringify({ latitude: ll.degreesLatitude, longitude: ll.degreesLongitude, accuracy: ll.accuracyInMeters, speed: ll.speedInMps });
      break;
    }

    // Contact card
    case 'contactMessage': {
      type = 'contact';
      const c = msgContent.contactMessage!;
      textContent = c.displayName || null;
      contactJson = JSON.stringify({ displayName: c.displayName, vcard: c.vcard });
      break;
    }

    // Multiple contact cards
    case 'contactsArrayMessage': {
      type = 'contacts';
      const ca = msgContent.contactsArrayMessage!;
      contactJson = JSON.stringify(ca.contacts?.map(c => ({ displayName: c.displayName, vcard: c.vcard })));
      break;
    }

    // Emoji reaction
    case 'reactionMessage': {
      type = 'reaction';
      reaction = msgContent.reactionMessage?.text || null;
      textContent = reaction;
      break;
    }

    // Deleted message notification
    case 'protocolMessage': {
      type = 'deleted';
      break;
    }

    default: {
      type = contentType.replace('Message', '').toLowerCase() || 'unknown';
    }
  }

  // ─── Save to DB ───────────────────────────────────────────────────────────
  const record: MessageRecord = {
    id:                 msgId,
    session_id:         sessionId,
    from_jid:           senderJid,
    from_phone:         senderPhone,
    from_push_name:     pushName || undefined,
    chat_id:            fromJid,
    is_group:           group ? 1 : 0,
    type,
    content:            textContent || undefined,
    ...mediaFields,
    quoted_message_id:  quotedInfo?.id,
    quoted_content:     quotedInfo?.content,
    is_forwarded:       isForwarded ? 1 : 0,
    forwarded_score:    fwdScore,
    mentioned_jids:     mentionedJids.length ? JSON.stringify(mentionedJids) : undefined,
    reaction:           reaction || undefined,
    location_json:      locationJson || undefined,
    contact_json:       contactJson  || undefined,
    timestamp,
    raw_json:           JSON.stringify(raw),
  };

  try { insertMessage(record); } catch (err) { logger.error({ err, msgId }, 'DB insert failed'); }

  // ─── Fire webhook ─────────────────────────────────────────────────────────
  const hasMedia = Object.keys(mediaFields).length > 0;
  const payload: WebhookPayload = {
    event: 'message.received',
    timestamp: new Date().toISOString(),
    server_id: config.serverId,
    message: {
      id: msgId,
      from: { jid: senderJid, phone: senderPhone, pushName, isGroup: group },
      chat: { id: fromJid, isGroup: group },
      type,
      timestamp,
      text: textContent,
      media: hasMedia ? {
        url:      mediaFields.media_url      || null,
        mimetype: mediaFields.media_mime     || null,
        filename: mediaFields.media_filename || null,
        filesize: mediaFields.media_size     || null,
        caption:  mediaFields.media_caption  || null,
        width:    mediaFields.media_width    || null,
        height:   mediaFields.media_height   || null,
        duration: mediaFields.media_duration || null,
      } : null,
      quoted: quotedInfo,
      forwarded: isForwarded,
      forwardedScore: fwdScore,
      mentionedJids,
      reaction,
      location: locationJson ? JSON.parse(locationJson) : null,
      contact:  contactJson  ? JSON.parse(contactJson)  : null,
      raw,
    },
  };

  await sendWebhook(payload, msgId, sessionId);
}
