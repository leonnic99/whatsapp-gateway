import { Router, Request, Response } from 'express';
import { apiKeyAuth } from './middleware';
import { getConnectionStatus, disconnectWhatsApp } from '../whatsapp/client';
import {
  sendText, sendImage, sendVideo, sendAudio,
  sendDocument, sendSticker, sendLocation,
  sendContact, sendReaction, markAsRead,
} from '../whatsapp/sender';
import { getMessages, getMessageById, getConfig, setConfig } from '../db/queries';
import { config } from '../config';

export const apiRouter = Router();

// All /api/* routes require a valid API key
apiRouter.use(apiKeyAuth);

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ok  = (res: Response, data: object = {}) => res.json({ ok: true, ...data });
const err = (res: Response, status: number, msg: string) =>
  res.status(status).json({ ok: false, error: msg });

function requireBody(res: Response, body: any, fields: string[]): boolean {
  const missing = fields.filter(f => body[f] === undefined || body[f] === null || body[f] === '');
  if (missing.length) { err(res, 400, `Missing required fields: ${missing.join(', ')}`); return false; }
  return true;
}

// ─── Status ───────────────────────────────────────────────────────────────────

/**
 * GET /api/status
 * Returns server status and WhatsApp connection state.
 */
apiRouter.get('/status', (_req: Request, res: Response) => {
  ok(res, {
    server_id: config.serverId,
    uptime_seconds: Math.round(process.uptime()),
    whatsapp: getConnectionStatus(),
  });
});

// ─── Send: Text ───────────────────────────────────────────────────────────────

/**
 * POST /api/send/text
 * Body: { to: "521234567890", text: "Hola!" }
 */
apiRouter.post('/send/text', async (req: Request, res: Response) => {
  if (!requireBody(res, req.body, ['to', 'text'])) return;
  try { ok(res, await sendText(req.body.to, req.body.text)); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Image ──────────────────────────────────────────────────────────────

/**
 * POST /api/send/image
 * Body: { to, url?, base64?, caption? }
 */
apiRouter.post('/send/image', async (req: Request, res: Response) => {
  const { to, url, base64, caption } = req.body;
  if (!to || (!url && !base64)) { err(res, 400, 'Provide to + url or base64'); return; }
  try { ok(res, await sendImage(to, { url, base64 }, caption)); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Video ──────────────────────────────────────────────────────────────

/**
 * POST /api/send/video
 * Body: { to, url?, base64?, caption? }
 */
apiRouter.post('/send/video', async (req: Request, res: Response) => {
  const { to, url, base64, caption } = req.body;
  if (!to || (!url && !base64)) { err(res, 400, 'Provide to + url or base64'); return; }
  try { ok(res, await sendVideo(to, { url, base64 }, caption)); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Audio ──────────────────────────────────────────────────────────────

/**
 * POST /api/send/audio
 * Body: { to, url?, base64?, ptt? }   ptt=true sends as voice note
 */
apiRouter.post('/send/audio', async (req: Request, res: Response) => {
  const { to, url, base64, ptt } = req.body;
  if (!to || (!url && !base64)) { err(res, 400, 'Provide to + url or base64'); return; }
  try { ok(res, await sendAudio(to, { url, base64 }, ptt !== false)); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Document ───────────────────────────────────────────────────────────

/**
 * POST /api/send/document
 * Body: { to, url?, base64?, mimetype?, filename?, caption? }
 */
apiRouter.post('/send/document', async (req: Request, res: Response) => {
  const { to, url, base64, mimetype, filename, caption } = req.body;
  if (!to || (!url && !base64)) { err(res, 400, 'Provide to + url or base64'); return; }
  try { ok(res, await sendDocument(to, { url, base64 }, { mimetype, filename, caption })); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Sticker ────────────────────────────────────────────────────────────

/**
 * POST /api/send/sticker
 * Body: { to, url?, base64? }  (must be WebP)
 */
apiRouter.post('/send/sticker', async (req: Request, res: Response) => {
  const { to, url, base64 } = req.body;
  if (!to || (!url && !base64)) { err(res, 400, 'Provide to + url or base64'); return; }
  try { ok(res, await sendSticker(to, { url, base64 })); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Location ───────────────────────────────────────────────────────────

/**
 * POST /api/send/location
 * Body: { to, latitude, longitude, name?, address? }
 */
apiRouter.post('/send/location', async (req: Request, res: Response) => {
  const { to, latitude, longitude, name, address } = req.body;
  if (!to || latitude === undefined || longitude === undefined) {
    err(res, 400, 'Provide to, latitude, longitude'); return;
  }
  try { ok(res, await sendLocation(to, parseFloat(latitude), parseFloat(longitude), { name, address })); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Contact ────────────────────────────────────────────────────────────

/**
 * POST /api/send/contact
 * Body: { to, displayName, phoneNumber }
 */
apiRouter.post('/send/contact', async (req: Request, res: Response) => {
  if (!requireBody(res, req.body, ['to', 'displayName', 'phoneNumber'])) return;
  const { to, displayName, phoneNumber } = req.body;
  try { ok(res, await sendContact(to, displayName, phoneNumber)); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Send: Reaction ───────────────────────────────────────────────────────────

/**
 * POST /api/send/reaction
 * Body: { to, messageId, emoji }
 */
apiRouter.post('/send/reaction', async (req: Request, res: Response) => {
  if (!requireBody(res, req.body, ['to', 'messageId', 'emoji'])) return;
  const { to, messageId, emoji } = req.body;
  try { ok(res, await sendReaction(to, messageId, emoji)); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Action: Mark as read ─────────────────────────────────────────────────────

/**
 * POST /api/action/mark-read
 * Body: { to, messageId }
 */
apiRouter.post('/action/mark-read', async (req: Request, res: Response) => {
  if (!requireBody(res, req.body, ['to', 'messageId'])) return;
  try { await markAsRead(req.body.to, req.body.messageId); ok(res); }
  catch (e: any) { err(res, 500, e.message); }
});

// ─── Messages history ─────────────────────────────────────────────────────────

/**
 * GET /api/messages?limit=50&offset=0&chatId=&type=&since=&until=
 */
apiRouter.get('/messages', (req: Request, res: Response) => {
  try {
    const msgs = getMessages({
      limit:  req.query.limit  ? parseInt(req.query.limit  as string) : 50,
      offset: req.query.offset ? parseInt(req.query.offset as string) : 0,
      chatId: req.query.chatId as string | undefined,
      type:   req.query.type   as string | undefined,
      since:  req.query.since  ? parseInt(req.query.since  as string) : undefined,
      until:  req.query.until  ? parseInt(req.query.until  as string) : undefined,
    });
    ok(res, { count: msgs.length, messages: msgs });
  } catch (e: any) { err(res, 500, e.message); }
});

/**
 * GET /api/messages/:id
 */
apiRouter.get('/messages/:id', (req: Request, res: Response) => {
  const msg = getMessageById(req.params.id);
  if (!msg) { err(res, 404, 'Message not found'); return; }
  ok(res, { message: msg });
});

// ─── Webhook config ───────────────────────────────────────────────────────────

/**
 * GET /api/webhook/config
 */
apiRouter.get('/webhook/config', (_req: Request, res: Response) => {
  const url = getConfig('webhook_url') || config.webhookUrl || '';
  ok(res, { webhook_url: url });
});

/**
 * POST /api/webhook/config
 * Body: { webhook_url: "https://..." }
 */
apiRouter.post('/webhook/config', (req: Request, res: Response) => {
  const { webhook_url } = req.body;
  if (!webhook_url) { err(res, 400, 'Missing webhook_url'); return; }
  try {
    setConfig('webhook_url', webhook_url);
    ok(res, { message: 'Webhook URL updated', webhook_url });
  } catch (e: any) { err(res, 500, e.message); }
});

// ─── Session ──────────────────────────────────────────────────────────────────

/**
 * POST /api/logout
 * Logs out from WhatsApp and deletes the session.
 */
apiRouter.post('/logout', async (_req: Request, res: Response) => {
  try {
    await disconnectWhatsApp();
    ok(res, { message: 'Logged out. A new QR will appear shortly.' });
  } catch (e: any) { err(res, 500, e.message); }
});
