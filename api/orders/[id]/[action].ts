import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomInt } from 'crypto';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';
import { notifyWaresync } from '../../_waresync.js';

const VALID_TRANSITIONS: Record<string, string[]> = {
  PENDING:        ['ASSIGNED', 'PICKED_UP', 'CANCELLED'],
  ASSIGNED:       ['PICKED_UP', 'CANCELLED'],
  PICKED_UP:      ['DELIVERED', 'UNDELIVERED', 'RTO_IN_TRANSIT'],
  IN_TRANSIT:     ['DELIVERED', 'UNDELIVERED', 'RTO_IN_TRANSIT'],
  UNDELIVERED:    ['RTO_IN_TRANSIT'],
  RTO_IN_TRANSIT: ['RTO_COMPLETE'],
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = req.query.action as string;
  const orderId = req.query.id as string;

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const sb = supabaseAdmin();

  // PATCH /api/orders/:id/status
  if (action === 'status') {
    if (req.method !== 'PATCH' && req.method !== 'POST') return res.status(405).end();
    const { status, failureReason, failureNotes, codCollected, paymentMethod, lat, lng } = req.body ?? {};
    if (!status) return res.status(400).json({ error: 'status is required.' });
    const { data: order } = await sb.from('delivery_orders').select('*').eq('id', orderId).eq('rider_id', riderId).single();
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    const allowed = VALID_TRANSITIONS[order.status as string] ?? [];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `Cannot transition from ${order.status} to ${status}.` });
    }
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status };
    if (status === 'PICKED_UP') {
      patch.picked_up_at = now;
      if (req.body?.prePickupPhotoUrl) patch.pre_pickup_photo_url = req.body.prePickupPhotoUrl;
    }
    if (status === 'DELIVERED') {
      patch.delivered_at = now;
      if (codCollected != null) patch.payment_collected = codCollected;
      if (paymentMethod) patch.payment_method = paymentMethod;
      if (codCollected) patch.payment_collected_at = now;
      if (req.body?.deliveryPhotoUrl) patch.delivery_photo_url = req.body.deliveryPhotoUrl;
      if (req.body?.paymentScreenshotUrl) patch.payment_photo_url = req.body.paymentScreenshotUrl;
    }
    if (status === 'UNDELIVERED') {
      patch.undelivered_at = now;
      if (failureReason) patch.failure_reason = failureReason;
      if (failureNotes) patch.failure_notes = failureNotes;
      patch.attempt_count = ((order.attempt_count as number) ?? 0) + 1;
    }
    if (status === 'RTO_IN_TRANSIT') patch.rto_initiated_at = now;
    if (status === 'RTO_COMPLETE')   patch.rto_completed_at = now;
    const { data: updated, error } = await sb.from('delivery_orders').update(patch).eq('id', orderId).select('*').single();
    if (error) return res.status(500).json({ error: 'Failed to update order.' });
    if (lat != null && lng != null) {
      await sb.from('rider_locations').upsert({ rider_id: riderId, lat, lng, updated_at: now });
    }
    // Notify Waresync of status change (best-effort, non-blocking)
    if (updated?.wms_order_id) {
      const wmsStatus: Record<string, string> = {
        DELIVERED:      'delivered',
        UNDELIVERED:    'failed',
        RTO_IN_TRANSIT: 'rto',
        PICKED_UP:      'picked_up',
        IN_TRANSIT:     'in_transit',
      };
      const mappedStatus = wmsStatus[status];
      if (mappedStatus) {
        void notifyWaresync({
          wms_order_id: updated.wms_order_id,
          status: mappedStatus,
          rider_id: riderId,
          delivered_at: updated.delivered_at ?? null,
          proof_url: null,
          failure_reason: updated.failure_reason ?? null,
          lat: lat ?? null,
          lng: lng ?? null,
        });
      }
    }
    return res.status(200).json({ success: true, order: updated });
  }

  // POST /api/orders/:id/send-otp
  if (action === 'send-otp') {
    if (req.method !== 'POST') return res.status(405).end();
    const { data: order } = await sb.from('delivery_orders').select('id,customer_phone,status').eq('id', orderId).eq('rider_id', riderId).single();
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.status !== 'PICKED_UP') {
      return res.status(400).json({ error: 'Order must be in PICKED_UP status to send delivery OTP.' });
    }
    const authKey = process.env.MSG91_AUTH_KEY;
    const templateId = process.env.MSG91_DELIVERY_OTP_TEMPLATE_ID;
    if (!authKey || !templateId) return res.status(500).json({ error: 'Delivery OTP service not configured.' });
    const otp = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const sessionKey = `order:${orderId}`;
    await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
    await sb.from('otp_sessions').insert({ mobile: sessionKey, otp, expires_at: expiresAt, attempts: 0 });
    const phone = (order.customer_phone as string).replace(/\D/g, '');
    const mobile = phone.length === 10 ? `91${phone}` : phone;
    let msgData: { type?: string; message?: string };
    try {
      const msgRes = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authkey: authKey },
        body: JSON.stringify({ template_id: templateId, short_url: '0', mobiles: mobile, OTP: otp }),
      });
      msgData = await msgRes.json() as { type?: string; message?: string };
    } catch {
      await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
      return res.status(500).json({ error: 'OTP service unreachable. Check MSG91 credentials in Vercel env vars.' });
    }
    if (msgData.type === 'success') return res.status(200).json({ success: true });
    await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
    return res.status(400).json({ error: msgData.message ?? 'Failed to send delivery OTP.' });
  }

  // POST /api/orders/:id/verify-otp
  if (action === 'verify-otp') {
    if (req.method !== 'POST') return res.status(405).end();
    const { otp, codCollected, paymentMethod } = req.body ?? {};
    if (!otp) return res.status(400).json({ error: 'OTP is required.' });
    const sessionKey = `order:${orderId}`;
    const { data: session } = await sb.from('otp_sessions').select('*').eq('mobile', sessionKey).single();
    if (!session) return res.status(400).json({ error: 'OTP expired or not sent. Send OTP first.' });
    if (new Date(session.expires_at as string) < new Date()) {
      await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
      return res.status(400).json({ error: 'OTP expired. Send a new one.' });
    }
    if ((session.attempts as number) >= 5) {
      await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
      return res.status(400).json({ error: 'Too many attempts. Send a new OTP.' });
    }
    if (session.otp !== String(otp)) {
      await sb.from('otp_sessions').update({ attempts: (session.attempts as number) + 1 }).eq('mobile', sessionKey);
      const left = 4 - (session.attempts as number);
      return res.status(400).json({ error: `Incorrect OTP. ${left} attempt${left !== 1 ? 's' : ''} remaining.` });
    }
    await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
    const now = new Date().toISOString();
    const deliverPatch: Record<string, unknown> = { status: 'DELIVERED', delivered_at: now };
    if (codCollected) {
      deliverPatch.payment_collected = true;
      deliverPatch.payment_collected_at = now;
      if (paymentMethod) deliverPatch.payment_method = paymentMethod;
    }
    const { deliveryPhotoUrl: dPhoto, paymentScreenshotUrl: pScreenshot } = req.body ?? {};
    if (dPhoto) deliverPatch.delivery_photo_url = dPhoto;
    if (pScreenshot) deliverPatch.payment_photo_url = pScreenshot;
    const { data: order } = await sb.from('delivery_orders').update(deliverPatch).eq('id', orderId).eq('rider_id', riderId).select('*').single();
    return res.status(200).json({ success: true, order });
  }

  // POST /api/orders/:id/submit-cod  — rider submits collected cash to hub
  if (action === 'submit-cod') {
    if (req.method !== 'POST') return res.status(405).end();
    const { data: order } = await sb.from('delivery_orders').select('id,is_cod,payment_collected,cod_reconciled,rider_id').eq('id', orderId).eq('rider_id', riderId).single();
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (!order.is_cod) return res.status(400).json({ error: 'Not a COD order.' });
    if (!order.payment_collected) return res.status(400).json({ error: 'COD not yet collected from customer.' });
    const now = new Date().toISOString();
    const { error } = await sb.from('delivery_orders').update({
      cod_reconciled: true,
      cod_reconciled_at: now,
      cod_reconciled_by: 'rider',
    }).eq('id', orderId).eq('rider_id', riderId);
    if (error) return res.status(500).json({ error: 'Failed to mark COD submitted.' });
    return res.status(200).json({ success: true });
  }

  return res.status(404).end();
}
