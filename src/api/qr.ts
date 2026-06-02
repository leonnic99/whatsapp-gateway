import { Router, Request, Response } from 'express';
import QRCode from 'qrcode';
import { getQR, getConnectionStatus, waEvents } from '../whatsapp/client';

export const qrRouter = Router();

/**
 * GET /api/qr/stream
 * Server-Sent Events stream — pushes QR codes and status changes to the browser in real-time.
 */
qrRouter.get('/stream', (req: Request, res: Response) => {
  res.setHeader('Content-Type',                'text/event-stream');
  res.setHeader('Cache-Control',               'no-cache');
  res.setHeader('Connection',                  'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders();

  const send = (event: string, data: object) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // ── Send current state immediately on connect ──────────────────────────────
  const status = getConnectionStatus();
  send('status', status);

  if (status.status === 'qr') {
    const qr = getQR();
    if (qr) {
      QRCode.toDataURL(qr, { errorCorrectionLevel: 'M', margin: 1, width: 320 })
        .then(dataUrl => send('qr', { dataUrl }))
        .catch(() => {});
    }
  }

  // ── Subscribe to live events ───────────────────────────────────────────────
  const onQR = async (qrString: string) => {
    try {
      const dataUrl = await QRCode.toDataURL(qrString, { errorCorrectionLevel: 'M', margin: 1, width: 320 });
      send('qr', { dataUrl });
    } catch { /* ignore */ }
  };

  const onStatus    = (data: object) => send('status', data);
  const onConnected = (data: object) => send('connected', data);

  waEvents.on('qr',        onQR);
  waEvents.on('status',    onStatus);
  waEvents.on('connected', onConnected);

  // Keep-alive every 25 s to prevent proxy timeouts
  const ping = setInterval(() => res.write('event: ping\ndata: {}\n\n'), 25_000);

  req.on('close', () => {
    clearInterval(ping);
    waEvents.off('qr',        onQR);
    waEvents.off('status',    onStatus);
    waEvents.off('connected', onConnected);
  });
});

/**
 * GET /api/qr/image
 * Returns the current QR code as a PNG image (useful for scripts/curl).
 */
qrRouter.get('/image', async (req: Request, res: Response) => {
  const qr = getQR();
  if (!qr) {
    const s = getConnectionStatus();
    res.status(404).json({ error: 'No QR available', status: s.status });
    return;
  }
  try {
    const png = await QRCode.toBuffer(qr, { errorCorrectionLevel: 'M', margin: 2, width: 400 });
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  } catch {
    res.status(500).json({ error: 'QR generation failed' });
  }
});
