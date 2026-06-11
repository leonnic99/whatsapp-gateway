import axios from 'axios';
import pino from 'pino';
import { config } from '../config';
import { getSession, getConfig, insertWebhookLog, updateWebhookStatus } from '../db/queries';

const logger = pino({ level: config.logLevel, name: 'webhook' });

export interface WebhookPayload {
  event: string;
  timestamp: string;
  server_id: string;
  message: {
    id: string;
    from: {
      jid: string;
      phone: string;
      pushName: string | null;
      isGroup: boolean;
    };
    chat: {
      id: string;
      isGroup: boolean;
    };
    type: string;
    timestamp: number;
    text: string | null;
    media: {
      url: string | null;
      mimetype: string | null;
      filename: string | null;
      filesize: number | null;
      caption: string | null;
      width: number | null;
      height: number | null;
      duration: number | null;
    } | null;
    quoted: { id: string; content: string } | null;
    forwarded: boolean;
    forwardedScore: number;
    mentionedJids: string[];
    reaction: string | null;
    location: {
      latitude: number;
      longitude: number;
      name: string | null;
      address: string | null;
    } | null;
    contact: any | null;
    raw: any;
  };
}

export async function sendWebhook(payload: WebhookPayload, messageId: string, sessionId: string): Promise<void> {
  const session = getSession(sessionId);
  const webhookUrl = session?.webhook_url || getConfig('webhook_url') || config.webhookUrl;

  if (!webhookUrl) {
    logger.warn({ sessionId }, 'No webhook URL configured for this session — skipping dispatch');
    return;
  }

  const maxRetries = config.webhookRetries;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Gateway-Server': config.serverId,
        'X-Gateway-Event': payload.event,
      };
      if (config.webhookSecret) {
        headers['X-Gateway-Signature'] = config.webhookSecret;
      }

      const response = await axios.post(webhookUrl, payload, {
        headers,
        timeout: 10_000,
      });

      logger.info({ messageId, status: response.status, attempt }, 'Webhook delivered ✓');

      insertWebhookLog({
        session_id: sessionId,
        message_id: messageId,
        url: webhookUrl,
        attempt,
        status_code: response.status,
        response: JSON.stringify(response.data).slice(0, 500),
      });

      if (messageId) updateWebhookStatus(messageId, true, response.status);
      return;

    } catch (err: any) {
      const statusCode = err.response?.status;
      const errMsg = err.message as string;

      logger.warn({ messageId, attempt, maxRetries, error: errMsg, statusCode },
        `Webhook attempt ${attempt}/${maxRetries} failed`);

      insertWebhookLog({
        session_id: sessionId,
        message_id: messageId,
        url: webhookUrl,
        attempt,
        status_code: statusCode,
        error: errMsg,
      });

      if (attempt < maxRetries) {
        // Exponential back-off: 1s, 2s, 4s...
        await new Promise(r => setTimeout(r, 1000 * Math.pow(2, attempt - 1)));
      } else {
        logger.error({ messageId, error: errMsg }, 'All webhook retries exhausted');
        if (messageId) updateWebhookStatus(messageId, false, statusCode, errMsg);
      }
    }
  }
}
