import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import pino from 'pino';
import { config } from './config';
import { initDatabase } from './db/database';
import { connectToWhatsApp } from './whatsapp/client';
import { handleIncomingMessage } from './whatsapp/handlers';
import { apiRouter } from './api/router';
import { qrRouter } from './api/qr';

const logger = pino({
  level: config.logLevel,
  name: 'gateway',
  ...(config.nodeEnv === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true, ignore: 'pid,hostname' } } }
    : {}),
});

async function main() {
  // ── Ensure required directories exist ──────────────────────────────────────
  for (const dir of [
    config.mediaPath,
    config.sessionPath,
    path.dirname(config.dbPath),
    path.join(process.cwd(), 'logs'),
  ]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  // ── Database ────────────────────────────────────────────────────────────────
  logger.info('Initializing database…');
  initDatabase();
  logger.info('Database ready ✓');

  // ── Express app ─────────────────────────────────────────────────────────────
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Static: web UI + downloaded media files
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.use('/media', express.static(config.mediaPath));

  // Health check — no auth required
  app.get('/health', (_req, res) => {
    res.json({ ok: true, server: config.serverId, uptime: process.uptime(), ts: new Date().toISOString() });
  });

  // QR interface (served from public/index.html via static)
  app.get('/qr', (_req, res) => {
    res.sendFile(path.join(process.cwd(), 'public', 'index.html'));
  });

  // API routes
  app.use('/api/qr', qrRouter);
  app.use('/api',    apiRouter);

  // Root → QR page
  app.get('/', (_req, res) => res.redirect('/qr'));

  // ── Start server ────────────────────────────────────────────────────────────
  app.listen(config.port, () => {
    logger.info(`🚀 Server running on port ${config.port}`);
    logger.info(`📱 QR Page  → http://localhost:${config.port}/qr`);
    logger.info(`🔑 API Base → http://localhost:${config.port}/api`);
    logger.info(`💊 Health   → http://localhost:${config.port}/health`);
  });

  // ── Connect WhatsApp ────────────────────────────────────────────────────────
  logger.info('Connecting to WhatsApp…');
  await connectToWhatsApp((msg) => handleIncomingMessage(msg, 'default'));
}

main().catch(err => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
