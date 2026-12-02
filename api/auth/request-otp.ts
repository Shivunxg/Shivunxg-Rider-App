import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomInt } from 'crypto';
import { supabaseAdmin } from '../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const { mobile } = req.body ?? {};
  if (!mobile || !/^\d{10}$/.test(mobile)) {
    return res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
  }

  const authKey = process.env.MSG91_AUTH_KEY;
  const templateId = process.env.MSG91_TEMPLATE_ID;
  if (!authKey || !templateId) {
    return res.status(500).json({ error: 'OTP service not configured.' });
  }

  // Check rider exists
  const sb = supabaseAdmin();
  const { data: rider } = await sb
    .from('riders')
    .select('id, name, status')
    .eq('phone', mobile)
    .single();

  if (!rider) {
    return res.status(400).json({ error: 'Number not found in rider registry. Contact your hub manager.' });
  }
  if (rider.status === 'SUSPENDED' || rider.status === 'OFFBOARDED') {
    return res.status(403).json({ error: `Your account is ${rider.status.toLowerCase()}. Contact support.` });
  }

  const otp = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await sb.from('otp_sessions').delete().eq('mobile', mobile);
  const { error: dbErr } = await sb.from('otp_sessions').insert({ mobile, otp, expires_at: expiresAt });
  if (dbErr) return res.status(500).json({ error: 'Failed to create OTP session.' });

  const response = await fetch('https://control.msg91.com/api/v5/flow/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authkey: authKey },
    body: JSON.stringify({ template_id: templateId, short_url: '0', mobiles: `91${mobile}`, OTP: otp }),
  });
  const data = await response.json();

  if (data.type === 'success') {
    const masked = `+91 ${mobile.slice(0, 2)}****${mobile.slice(-2)}`;
    return res.status(200).json({
      success: true,
      phone: mobile,
      maskedPhone: masked,
      riderName: rider.name,
      provider: 'msg91',
    });
  }

  await sb.from('otp_sessions').delete().eq('mobile', mobile);
  return res.status(400).json({ error: data.message ?? 'Failed to send OTP.' });
}
