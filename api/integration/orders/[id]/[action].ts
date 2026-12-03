import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from '../../../_supabase.js';
import { checkIntegrationKey } from '../../../_waresync.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!checkIntegrationKey(req.headers as Record<string, string | undefined>)) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  if (req.method !== 'PATCH') return res.status(405).end();

  const orderId = req.query.id as string;
  const action = req.query.action as string;
  const sb = supabaseAdmin();
  const now = new Date().toISOString();

  // PATCH /api/integration/orders/:id/assign — WMS assigns or re-assigns a rider
  if (action === 'assign') {
    const { rider_id } = req.body ?? {};
    if (!rider_id) return res.status(400).json({ error: 'rider_id is required.' });

    const { data: order } = await sb.from('delivery_orders').select('id,status').eq('id', orderId).single();
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const { error } = await sb
      .from('delivery_orders')
      .update({ rider_id, status: 'ASSIGNED', updated_at: now })
      .eq('id', orderId);
    if (error) return res.status(500).json({ error: 'Failed to assign rider.' });

    return res.status(200).json({ success: true });
  }

  // PATCH /api/integration/orders/:id/status — WMS cancels or modifies status
  if (action === 'status') {
    const { status, reason } = req.body ?? {};
    if (!status) return res.status(400).json({ error: 'status is required.' });

    const allowed = ['CANCELLED', 'PENDING', 'ASSIGNED'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `WMS can only set status to: ${allowed.join(', ')}.` });
    }

    const patch: Record<string, unknown> = { status, updated_at: now };
    if (reason) patch.failure_reason = reason;

    const { error } = await sb.from('delivery_orders').update(patch).eq('id', orderId);
    if (error) return res.status(500).json({ error: 'Failed to update status.' });

    return res.status(200).json({ success: true });
  }

  return res.status(404).end();
}
