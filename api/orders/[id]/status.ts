import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

const VALID_TRANSITIONS: Record<string, string[]> = {
  PENDING:    ['ASSIGNED'],
  ASSIGNED:   ['PICKED_UP', 'CANCELLED'],
  PICKED_UP:  ['DELIVERED', 'UNDELIVERED', 'RTO_INITIATED'],
  UNDELIVERED:['RTO_INITIATED'],
  RTO_INITIATED: ['RTO_COMPLETED'],
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const orderId = req.query.id as string;
  const { status, failureReason, failureNotes, codCollected, paymentMethod, lat, lng } = req.body ?? {};
  if (!status) return res.status(400).json({ error: 'status is required.' });

  const sb = supabaseAdmin();
  const { data: order } = await sb
    .from('delivery_orders')
    .select('*')
    .eq('id', orderId)
    .eq('rider_id', riderId)
    .single();

  if (!order) return res.status(404).json({ error: 'Order not found.' });

  const allowed = VALID_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `Cannot transition from ${order.status} to ${status}.` });
  }

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status };

  if (status === 'PICKED_UP') patch.picked_up_at = now;
  if (status === 'DELIVERED') {
    patch.delivered_at = now;
    if (codCollected != null) patch.payment_collected = codCollected;
    if (paymentMethod) patch.payment_method = paymentMethod;
    if (codCollected) patch.payment_collected_at = now;
  }
  if (status === 'UNDELIVERED') {
    patch.undelivered_at = now;
    if (failureReason) patch.failure_reason = failureReason;
    if (failureNotes) patch.failure_notes = failureNotes;
    patch.attempt_count = (order.attempt_count ?? 0) + 1;
  }
  if (status === 'RTO_INITIATED') patch.rto_initiated_at = now;
  if (status === 'RTO_COMPLETED') patch.rto_completed_at = now;

  const { data: updated, error } = await sb
    .from('delivery_orders')
    .update(patch)
    .eq('id', orderId)
    .select('*')
    .single();

  if (error) return res.status(500).json({ error: 'Failed to update order.' });

  // Update rider GPS if provided with status update
  if (lat != null && lng != null) {
    await sb.from('rider_locations').upsert({ rider_id: riderId, lat, lng, updated_at: now });
  }

  return res.status(200).json({ success: true, order: updated });
}
