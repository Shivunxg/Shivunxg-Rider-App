import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const targetId = req.query.id as string;
  if (riderId !== targetId) return res.status(403).json({ error: 'Forbidden.' });

  const { action } = req.body ?? {};
  const sb = supabaseAdmin();
  const now = new Date().toISOString();
  const today = now.split('T')[0];

  if (action === 'check_in') {
    await sb.from('riders').update({
      is_online: true,
      current_check_in: { startTime: now, date: today, lastSeen: now },
      updated_at: now,
    }).eq('id', riderId);
  } else if (action === 'check_out') {
    await sb.from('riders').update({
      is_online: false,
      current_check_in: null,
      updated_at: now,
    }).eq('id', riderId);
    await sb.from('rider_locations').update({ is_active: false }).eq('rider_id', riderId);
  } else {
    return res.status(400).json({ error: 'action must be check_in or check_out.' });
  }

  const { data: rider } = await sb.from('riders').select('*').eq('id', riderId).single();
  return res.status(200).json({ success: true, rider });
}
