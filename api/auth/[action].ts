import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomBytes, randomInt } from 'crypto';
import { supabaseAdmin, verifyRiderToken } from '../_supabase.js';

function mapRider(row: Record<string, unknown>) {
  return {
    id: row.id, name: row.name, phone: row.phone, status: row.status,
    recruiterId: row.recruiter_id, onboardingDate: row.onboarding_date,
    vehicleType: row.vehicle_type, city: row.city, clientName: row.client_name,
    earningType: row.earning_type, clientId: row.client_id, plate: row.plate,
    performanceHistory: (row.performance_history as unknown[]) ?? [],
    achievements: (row.achievements as string[]) ?? [],
    loyaltyLevel: row.loyalty_level,
    completedModules: (row.completed_modules as string[]) ?? [],
    isOnline: row.is_online ?? false,
    currentCheckIn: row.current_check_in ?? null,
    photoUrl: row.photo_url, aadhaarUrl: row.aadhaar_url, licenseUrl: row.license_url,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = req.query.action as string;

  // GET /api/auth/onboarded
  if (action === 'onboarded') {
    const msg91Configured = !!(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID);
    return res.status(200).json({ onboarded: true, msg91Configured, bypassEnabled: false });
  }

  // GET /api/auth/session
  if (action === 'session') {
    if (req.method !== 'GET') return res.status(405).end();
    const riderId = await verifyRiderToken(req);
    if (!riderId) return res.status(401).json({ authenticated: false });
    const sb = supabaseAdmin();
    const { data: row } = await sb.from('riders').select('*').eq('id', riderId).single();
    if (!row) return res.status(401).json({ authenticated: false });
    const { data: loc } = await sb.from('rider_locations').select('lat,lng').eq('rider_id', riderId).single();
    return res.status(200).json({
      authenticated: true,
      rider: mapRider(row as Record<string, unknown>),
      telemetry: {
        riderId: row.id, lat: loc?.lat ?? null, lng: loc?.lng ?? null,
        isActive: row.is_online ?? false, lastSeen: row.current_check_in?.lastSeen ?? null,
      },
    });
  }

  // POST /api/auth/logout
  if (action === 'logout') {
    if (req.method !== 'POST') return res.status(405).end();
    const auth = req.headers['authorization'] ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (token) await supabaseAdmin().from('rider_sessions').delete().eq('token', token);
    return res.status(200).json({ success: true });
  }

  // POST /api/auth/bypass-login — disabled in production
  if (action === 'bypass-login') {
    return res.status(403).json({ error: 'Bypass login is not available.' });
  }

  // POST /api/auth/request-otp
  if (action === 'request-otp') {
    if (req.method !== 'POST') return res.status(405).end();
    const { mobile } = req.body ?? {};
    if (!mobile || !/^\d{10}$/.test(mobile)) {
      return res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
    }
    const authKey = process.env.MSG91_AUTH_KEY;
    const templateId = process.env.MSG91_TEMPLATE_ID;
    if (!authKey || !templateId) return res.status(500).json({ error: 'OTP service not configured.' });
    const sb = supabaseAdmin();
    const { data: rider } = await sb.from('riders').select('id,name,status').eq('phone', mobile).single();
    if (!rider) return res.status(400).json({ error: 'Number not found in rider registry. Contact your hub manager.' });
    if (rider.status === 'SUSPENDED' || rider.status === 'OFFBOARDED') {
      return res.status(403).json({ error: `Your account is ${(rider.status as string).toLowerCase()}. Contact support.` });
    }
    const otp = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await sb.from('otp_sessions').delete().eq('mobile', mobile);
    const { error: dbErr } = await sb.from('otp_sessions').insert({ mobile, otp, expires_at: expiresAt, attempts: 0 });
    if (dbErr) return res.status(500).json({ error: 'Failed to create OTP session.' });
    let msgData: { type?: string; message?: string };
    try {
      const msgRes = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authkey: authKey },
        body: JSON.stringify({ template_id: templateId, short_url: '0', mobiles: `91${mobile}`, OTP: otp }),
      });
      msgData = await msgRes.json() as { type?: string; message?: string };
    } catch {
      await sb.from('otp_sessions').delete().eq('mobile', mobile);
      return res.status(500).json({ error: 'OTP service unreachable. Check MSG91 credentials in Vercel env vars.' });
    }
    if (msgData.type === 'success') {
      const masked = `+91 ${mobile.slice(0, 2)}****${mobile.slice(-2)}`;
      return res.status(200).json({ success: true, phone: mobile, maskedPhone: masked, riderName: rider.name, provider: 'msg91' });
    }
    await sb.from('otp_sessions').delete().eq('mobile', mobile);
    return res.status(400).json({ error: msgData.message ?? 'Failed to send OTP.' });
  }

  // POST /api/auth/verify-otp
  if (action === 'verify-otp') {
    if (req.method !== 'POST') return res.status(405).end();
    const { mobile, otp } = req.body ?? {};
    if (!mobile || !otp) return res.status(400).json({ error: 'Mobile and OTP required.' });
    const sb = supabaseAdmin();
    const { data: session } = await sb.from('otp_sessions').select('*').eq('mobile', mobile).single();
    if (!session) return res.status(400).json({ error: 'OTP expired or not found. Request a new one.' });
    if (new Date(session.expires_at as string) < new Date()) {
      await sb.from('otp_sessions').delete().eq('mobile', mobile);
      return res.status(400).json({ error: 'OTP expired. Request a new one.' });
    }
    if ((session.attempts as number) >= 5) {
      await sb.from('otp_sessions').delete().eq('mobile', mobile);
      return res.status(400).json({ error: 'Too many attempts. Request a new OTP.' });
    }
    if (session.otp !== String(otp)) {
      await sb.from('otp_sessions').update({ attempts: (session.attempts as number) + 1 }).eq('mobile', mobile);
      const left = 4 - (session.attempts as number);
      return res.status(400).json({ error: `Incorrect OTP. ${left} attempt${left !== 1 ? 's' : ''} remaining.` });
    }
    await sb.from('otp_sessions').delete().eq('mobile', mobile);
    const { data: row } = await sb.from('riders').select('*').eq('phone', mobile).single();
    if (!row) return res.status(400).json({ error: 'OTP verified but no rider profile found.' });
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await sb.from('rider_sessions').insert({ token, rider_id: row.id, mobile, expires_at: expiresAt });
    return res.status(200).json({
      authenticated: true, token,
      rider: mapRider(row as Record<string, unknown>),
      telemetry: { riderId: row.id, lat: null, lng: null, isActive: row.is_online ?? false, lastSeen: row.current_check_in?.lastSeen ?? null },
    });
  }

  return res.status(404).end();
}
