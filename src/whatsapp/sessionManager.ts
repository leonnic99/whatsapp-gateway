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
import path from 'path';
import pino from 'pino';
import { EventEmitter } from 'events';
import { config } from '../config';
import { handleIncomingMessage } from './handlers';
import { updateSessionStatus, getAllSessions } from '../db/queries';

const logger = pino({ level: config.logLevel, name: 'session-manager' });
const silentLogger = pino({ level: 'silent' });

export interface SessionInfo {
  id: string;
  socket: WASocket;
  qr: string | null;
  status: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'logged_out';
  phone: string | null;
  name: string | null;
}

export const sessionEvents = new EventEmitter();
sessionEvents.setMaxListeners(100);

class SessionManager {
  private sessions = new Map<string, SessionInfo>();

  constructor() {
    if (!fs.existsSync(config.sessionPath)) {
      fs.mkdirSync(config.sessionPath, { recursive: true });
    }
  }

  getSocket(sessionId: string): WASocket | null {
    return this.sessions.get(sessionId)?.socket || null;
  }

  getSession(sessionId: string): SessionInfo | undefined {
    return this.sessions.get(sessionId);
  }

  getAllSessionsInfo() {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      status: s.status,
      phone: s.phone,
      name: s.name,
    }));
  }

  async startAll() {
    const dbSessions = getAllSessions();
    for (const s of dbSessions) {
      await this.connectSession(s.id);
    }
  }

  async connectSession(sessionId: string): Promise<void> {
    logger.info({ sessionId }, 'Starting session connection...');
    const sessionDir = path.join(config.sessionPath, sessionId);
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    const { version } = await fetchLatestBaileysVersion();

    const msgRetryCounterCache = new NodeCache();

    const socket = makeWASocket({
      version,
      logger: silentLogger as any,
      printQRInTerminal: false,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, silentLogger as any),
      },
      msgRetryCounterCache,
      generateHighQualityLinkPreview: true,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
    });

    const sessionData: SessionInfo = {
      id: sessionId,
      socket,
      qr: null,
      status: 'connecting',
      phone: null,
      name: null,
    };
    this.sessions.set(sessionId, sessionData);

    this.emitStatus(sessionId);

    socket.ev.on('creds.update', saveCreds);

    socket.ev.on('connection.update', async (update: Partial<ConnectionState>) => {
      const { connection, lastDisconnect, qr } = update;
      const s = this.sessions.get(sessionId);
      if (!s) return;

      if (qr) {
        s.qr = qr;
        s.status = 'qr';
        logger.info({ sessionId }, 'QR ready for scan');
        sessionEvents.emit(`qr-${sessionId}`, qr);
        this.emitStatus(sessionId);
        updateSessionStatus(sessionId, 'qr');
      }

      if (connection === 'close') {
        s.qr = null;
        const code = (lastDisconnect?.error as Boom)?.output?.statusCode;
        const loggedOut = code === DisconnectReason.loggedOut;

        logger.warn({ sessionId, code, loggedOut }, 'Connection closed');

        if (loggedOut) {
          s.status = 'logged_out';
          s.phone = null;
          s.name = null;
          updateSessionStatus(sessionId, 'logged_out');
          this.emitStatus(sessionId);
          
          if (fs.existsSync(sessionDir)) {
            fs.rmSync(sessionDir, { recursive: true, force: true });
          }
          
          setTimeout(() => this.connectSession(sessionId), 3000);
        } else {
          s.status = 'disconnected';
          updateSessionStatus(sessionId, 'disconnected');
          this.emitStatus(sessionId);
          setTimeout(() => this.connectSession(sessionId), 5000);
        }
      }

      if (connection === 'open') {
        s.qr = null;
        s.status = 'connected';
        if (socket.user) {
          s.phone = socket.user.id.split(':')[0].split('@')[0];
          s.name = socket.user.name || null;
        }
        logger.info({ sessionId, phone: s.phone }, '✅ WhatsApp connected!');
        updateSessionStatus(sessionId, 'connected', s.phone || undefined, s.name || undefined);
        this.emitStatus(sessionId);
      }
    });

    socket.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (msg.key.fromMe || !msg.message) continue;
        try {
          await handleIncomingMessage(msg, sessionId);
        } catch (err) {
          logger.error({ err, sessionId }, 'Error processing incoming message');
        }
      }
    });
  }

  async disconnectSession(sessionId: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (s) {
      await s.socket.logout();
      this.sessions.delete(sessionId);
    }
  }

  private emitStatus(sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (s) {
      sessionEvents.emit(`status-${sessionId}`, {
        status: s.status,
        phone: s.phone,
        name: s.name,
      });
    }
  }
}

export const sessionManager = new SessionManager();
