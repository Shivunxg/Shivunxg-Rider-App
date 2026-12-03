import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from '../_supabase.js';
import { checkIntegrationKey } from '../_waresync.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!checkIntegrationKey(req.headers as Record<string, string | undefined>)) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const resource = req.query.resource as string;

  // GET /api/integration/health
  if (resource === 'health') {
    return res.status(200).json({ status: 'ok', timestamp: new Date().toISOString(), service: 'sendit-rider-riderflow' });
  }

  // GET /api/integration/riders
  if (resource === 'riders') {
    if (req.method !== 'GET') return res.status(405).end();
    const { data, error } = await supabaseAdmin()
      .from('riders')
      .select('id,name,phone,status,is_online,city,vehicle_type,plate')
      .in('status', ['ACTIVE', 'ONBOARDED']);
    if (error) return res.status(500).json({ error: 'Failed to fetch riders.' });
    return res.status(200).json({ riders: data ?? [] });
  }

  return res.status(404).end();
}
