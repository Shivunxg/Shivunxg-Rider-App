import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const sb = supabaseAdmin();

  if (req.method === 'GET') {
    const { data } = await sb.from('sos_alerts').select('*').eq('rider_id', riderId).order('created_at', { ascending: false });
    return res.status(200).json({ alerts: data ?? [] });
  }

  if (req.method === 'POST') {
    const { category, lat, lng } = req.body ?? {};
    const { data: alert, error } = await sb
      .from('sos_alerts')
      .insert({ rider_id: riderId, category: category ?? 'GENERAL', lat, lng })
      .select('*')
      .single();

    if (error) return res.status(500).json({ error: 'Failed to create SOS alert.' });
    return res.status(201).json({ alert });
  }

  return res.status(405).end();
}
