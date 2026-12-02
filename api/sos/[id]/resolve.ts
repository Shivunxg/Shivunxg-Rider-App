import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const alertId = req.query.id as string;
  const sb = supabaseAdmin();

  const { data: alert } = await sb
    .from('sos_alerts')
    .update({ resolved: true, resolved_at: new Date().toISOString() })
    .eq('id', alertId)
    .eq('rider_id', riderId)
    .select('*')
    .single();

  if (!alert) return res.status(404).json({ error: 'Alert not found.' });
  return res.status(200).json({ alert });
}
