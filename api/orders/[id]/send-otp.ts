import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomInt } from 'crypto';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const orderId = req.query.id as string;
  const sb = supabaseAdmin();

  const { data: order } = await sb
    .from('delivery_orders')
    .select('id, customer_phone, status')
    .eq('id', orderId)
    .eq('rider_id', riderId)
    .single();

  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.status !== 'PICKED_UP') {
    return res.status(400).json({ error: 'Order must be in PICKED_UP status to send delivery OTP.' });
  }

  const authKey = process.env.MSG91_AUTH_KEY;
  const templateId = process.env.MSG91_DELIVERY_OTP_TEMPLATE_ID;
  if (!authKey || !templateId) {
    return res.status(500).json({ error: 'Delivery OTP service not configured.' });
  }

  const otp = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  // Store OTP against order id (reuse otp_sessions with orderId as key)
  const sessionKey = `order:${orderId}`;
  await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
  await sb.from('otp_sessions').insert({ mobile: sessionKey, otp, expires_at: expiresAt });

  // Send to customer
  const phone = order.customer_phone.replace(/\D/g, '');
  const mobile = phone.length === 10 ? `91${phone}` : phone;

  const response = await fetch('https://control.msg91.com/api/v5/flow/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authkey: authKey },
    body: JSON.stringify({ template_id: templateId, short_url: '0', mobiles: mobile, OTP: otp }),
  });
  const data = await response.json();

  if (data.type === 'success') return res.status(200).json({ success: true });

  await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
  return res.status(400).json({ error: data.message ?? 'Failed to send delivery OTP.' });
}
