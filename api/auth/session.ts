import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ authenticated: false });

  const sb = supabaseAdmin();
  const { data: rider } = await sb.from('riders').select('*').eq('id', riderId).single();
  if (!rider) return res.status(401).json({ authenticated: false });

  const { data: loc } = await sb.from('rider_locations').select('lat,lng').eq('rider_id', riderId).single();

  const telemetry = {
    riderId: rider.id,
    lat: loc?.lat ?? null,
    lng: loc?.lng ?? null,
    isActive: rider.is_online ?? false,
    lastSeen: rider.current_check_in?.lastSeen ?? null,
  };

  return res.status(200).json({ authenticated: true, rider, telemetry });
}
