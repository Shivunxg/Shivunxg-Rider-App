import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const targetId = req.query.id as string;
  if (riderId !== targetId) return res.status(403).json({ error: 'Forbidden.' });

  const sb = supabaseAdmin();

  // Update lastSeen inside current_check_in JSONB
  const { data: rider } = await sb.from('riders').select('current_check_in').eq('id', riderId).single();
  if (rider?.current_check_in) {
    await sb.from('riders').update({
      current_check_in: { ...rider.current_check_in, lastSeen: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    }).eq('id', riderId);
  }

  // Update location if provided
  const { lat, lng } = req.body ?? {};
  if (lat != null && lng != null) {
    await sb.from('rider_locations').upsert({
      rider_id: riderId,
      lat: Number(lat),
      lng: Number(lng),
      is_active: true,
      updated_at: new Date().toISOString(),
    });
  }

  return res.status(200).json({ ok: true });
}
