import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ error: 'Unauthorized.' });

  const orderId = req.query.id as string;
  const { otp } = req.body ?? {};
  if (!otp) return res.status(400).json({ error: 'OTP is required.' });

  const sb = supabaseAdmin();
  const sessionKey = `order:${orderId}`;

  const { data: session } = await sb
    .from('otp_sessions')
    .select('*')
    .eq('mobile', sessionKey)
    .single();

  if (!session) return res.status(400).json({ error: 'OTP expired or not sent. Send OTP first.' });
  if (new Date(session.expires_at) < new Date()) {
    await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
    return res.status(400).json({ error: 'OTP expired. Send a new one.' });
  }
  if (session.attempts >= 5) {
    await sb.from('otp_sessions').delete().eq('mobile', sessionKey);
    return res.status(400).json({ error: 'Too many attempts. Send a new OTP.' });
  }
  if (session.otp !== String(otp)) {
    await sb.from('otp_sessions').update({ attempts: session.attempts + 1 }).eq('mobile', sessionKey);
    const left = 4 - session.attempts;
    return res.status(400).json({ error: `Incorrect OTP. ${left} attempt${left !== 1 ? 's' : ''} remaining.` });
  }

  // OTP correct — consume it and mark order as DELIVERED
  await sb.from('otp_sessions').delete().eq('mobile', sessionKey);

  const now = new Date().toISOString();
  const { data: order } = await sb
    .from('delivery_orders')
    .update({ status: 'DELIVERED', delivered_at: now, payment_collected_at: now })
    .eq('id', orderId)
    .eq('rider_id', riderId)
    .select('*')
    .single();

  return res.status(200).json({ success: true, order });
}
