import type { VercelRequest, VercelResponse } from '@vercel/node';

// Always return true — Supabase-backed deployment, no bypass mode
export default function handler(_req: VercelRequest, res: VercelResponse) {
  return res.status(200).json({ onboarded: true });
}
