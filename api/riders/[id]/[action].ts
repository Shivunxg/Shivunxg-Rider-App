import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = req.query.action as string;
  const targetId = req.query.id as string;

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });
  if (riderId !== targetId) return res.status(403).json({ error: 'Forbidden.' });

  const sb = supabaseAdmin();

  // POST /api/riders/:id/heartbeat
  if (action === 'heartbeat') {
    if (req.method !== 'POST') return res.status(405).end();
    const { data: rider } = await sb.from('riders').select('current_check_in').eq('id', riderId).single();
    if (rider?.current_check_in) {
      await sb.from('riders').update({
        current_check_in: { ...(rider.current_check_in as object), lastSeen: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      }).eq('id', riderId);
    }
    const { lat, lng } = req.body ?? {};
    if (lat != null && lng != null) {
      await sb.from('rider_locations').upsert({
        rider_id: riderId, lat: Number(lat), lng: Number(lng),
        is_online: true, updated_at: new Date().toISOString(),
      }, { onConflict: 'rider_id' });
    }
    return res.status(200).json({ ok: true });
  }

  // POST /api/riders/:id/shift
  if (action === 'shift') {
    if (req.method !== 'POST') return res.status(405).end();
    const { action: shiftAction } = req.body ?? {};
    const now = new Date().toISOString();
    const today = now.split('T')[0];
    if (shiftAction === 'check_in') {
      await sb.from('riders').update({
        is_online: true,
        current_check_in: { startTime: now, date: today, lastSeen: now },
        updated_at: now,
      }).eq('id', riderId);
    } else if (shiftAction === 'check_out') {
      await sb.from('riders').update({ is_online: false, current_check_in: null, updated_at: now }).eq('id', riderId);
      await sb.from('rider_locations').update({ is_online: false }).eq('rider_id', riderId);
    } else {
      return res.status(400).json({ error: 'action must be check_in or check_out.' });
    }
    const { data: row } = await sb.from('riders').select('*').eq('id', riderId).single();
    return res.status(200).json({ success: true, rider: row });
  }

  return res.status(404).end();
}
