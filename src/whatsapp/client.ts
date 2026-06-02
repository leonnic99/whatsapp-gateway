import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers,
  WASocket,
  ConnectionState,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import NodeCache from 'node-cache';
import fs from 'fs';
import pino from 'pino';
import { EventEmitter } from 'events';
import { config } from '../config';

const logger = pino({ level: config.logLevel, name: 'whatsapp' });
const silentLogger = pino({ level: 'silent' });

// ─── Shared state ──────────────────────────────────────────────────────────────

export const waEvents = new EventEmitter();
waEvents.setMaxListeners(50);

let socket: WASocket | null = null;
let currentQR: string | null = null;
let connectionStatus: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'logged_out' = 'disconnected';
let connectedPhone: string | null = null;
let connectedName: string | null = null;

export const getSocket = (): WASocket | null => socket;
export const getQR = (): string | null => currentQR;
export const getConnectionStatus = () => ({
  status: connectionStatus,
  phone: connectedPhone,
  name: connectedName,
});

// ─── Main connect function ─────────────────────────────────────────────────────

export async function connectToWhatsApp(
  messageHandler?: (msg: any) => Promise<void>
): Promise<void> {
  // Ensure session directory exists
  if (!fs.existsSync(config.sessionPath)) {
    fs.mkdirSync(config.sessionPath, { recursive: true });
  }

  const { state, saveCreds } = await useMultiFileAuthState(config.sessionPath);
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info({ version, isLatest }, 'WhatsApp version fetched');

  connectionStatus = 'connecting';
  waEvents.emit('status', { status: connectionStatus });

  const msgRetryCounterCache = new NodeCache();

  socket = makeWASocket({
    version,
    logger: silentLogger as any,
    printQRInTerminal: true,       // also prints in terminal as fallback
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, silentLogger as any),
    },
    msgRetryCounterCache,
    generateHighQualityLinkPreview: true,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
  });

  // Persist credentials on every change
  socket.ev.on('creds.update', saveCreds);

  // ─── Connection state changes ──────────────────────────────────────────────
  socket.ev.on('connection.update', async (update: Partial<ConnectionState>) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      currentQR = qr;
      connectionStatus = 'qr';
      logger.info('QR ready — waiting for scan…');
      waEvents.emit('qr', qr);
      waEvents.emit('status', { status: connectionStatus });
    }

    if (connection === 'close') {
      currentQR = null;
      const code = (lastDisconnect?.error as Boom)?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;

      logger.warn({ code, loggedOut }, 'Connection closed');

      if (loggedOut) {
        connectionStatus = 'logged_out';
        connectedPhone = null;
        connectedName = null;
        logger.warn('Logged out — deleting session and waiting for new QR…');
        // Delete session files so next connect shows a fresh QR
        if (fs.existsSync(config.sessionPath)) {
          fs.rmSync(config.sessionPath, { recursive: true, force: true });
        }
        waEvents.emit('status', { status: connectionStatus });
        // Reconnect to show a new QR
        setTimeout(() => connectToWhatsApp(messageHandler), 3000);
      } else {
        connectionStatus = 'disconnected';
        waEvents.emit('status', { status: connectionStatus });
        logger.info('Reconnecting in 5 seconds…');
        setTimeout(() => connectToWhatsApp(messageHandler), 5000);
      }
    }

    if (connection === 'open') {
      currentQR = null;
      connectionStatus = 'connected';
      if (socket?.user) {
        connectedPhone = socket.user.id.split(':')[0].split('@')[0];
        connectedName = socket.user.name || null;
      }
      logger.info({ phone: connectedPhone, name: connectedName }, '✅ WhatsApp connected!');
      waEvents.emit('connected', { phone: connectedPhone, name: connectedName });
      waEvents.emit('status', { status: 'connected', phone: connectedPhone, name: connectedName });
    }
  });

  // ─── Incoming messages ─────────────────────────────────────────────────────
  socket.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      if (msg.key.fromMe || !msg.message) continue;
      try {
        if (messageHandler) await messageHandler(msg);
      } catch (err) {
        logger.error({ err }, 'Error processing incoming message');
      }
    }
  });
}

// ─── Logout ────────────────────────────────────────────────────────────────────
export async function disconnectWhatsApp(): Promise<void> {
  if (socket) {
    await socket.logout();
    socket = null;
  }
}
