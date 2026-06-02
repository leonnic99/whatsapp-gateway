import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const config = {
  // Server
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',

  // Security
  apiKey: process.env.API_KEY || '',

  // Webhook
  webhookUrl: process.env.WEBHOOK_URL || '',
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  webhookRetries: parseInt(process.env.WEBHOOK_RETRIES || '3', 10),

  // URLs & Identity
  baseUrl: process.env.BASE_URL || 'http://localhost:3000',
  serverId: process.env.SERVER_ID || 'whatsapp-gateway',

  // Paths (absolute, relative to CWD)
  sessionPath: path.join(process.cwd(), 'session'),
  mediaPath: path.join(process.cwd(), 'media'),
  dbPath: path.join(process.cwd(), 'data', 'gateway.db'),

  // Logging
  logLevel: process.env.LOG_LEVEL || 'info',
};
