import { Request, Response, NextFunction } from 'express';
import { config } from '../config';

/**
 * Middleware: validates the Bearer API key in the Authorization header.
 * Also accepts ?api_key= as a query param for convenience.
 */
export function apiKeyAuth(req: Request, res: Response, next: NextFunction): void {
  if (!config.apiKey) {
    res.status(500).json({ error: 'Server misconfiguration: API_KEY is not set' });
    return;
  }

  const authHeader = req.headers.authorization;
  const provided   = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : (req.query.api_key as string | undefined);

  if (!provided || provided !== config.apiKey) {
    res.status(401).json({
      error: 'Unauthorized',
      hint:  'Send header: Authorization: Bearer <YOUR_API_KEY>',
    });
    return;
  }

  next();
}
