import type { VercelRequest, VercelResponse } from '@vercel/node';

// Bypass login is disabled in production — OTP only
export default function handler(_req: VercelRequest, res: VercelResponse) {
  return res.status(403).json({ error: 'Bypass login is not available.' });
}
