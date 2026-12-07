import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const sb = supabaseAdmin();

  if (req.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const { data: orders, error } = await sb
      .from('delivery_orders')
      .select('*')
      .eq('rider_id', riderId)
      .or(`scheduled_date.eq.${today},status.not.in.(DELIVERED,CANCELLED,RTO_COMPLETE)`)
      .order('created_at', { ascending: false });

    if (error) return res.status(500).json({ error: 'Failed to fetch orders.' });
    return res.status(200).json({ orders: orders ?? [] });
  }

  return res.status(405).end();
}
