import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomBytes } from 'crypto';
import { supabaseAdmin } from '../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const { mobile, otp } = req.body ?? {};
  if (!mobile || !otp) return res.status(400).json({ error: 'Mobile and OTP required.' });

  const sb = supabaseAdmin();

  // Verify OTP session
  const { data: session } = await sb
    .from('otp_sessions')
    .select('*')
    .eq('mobile', mobile)
    .single();

  if (!session) return res.status(400).json({ error: 'OTP expired or not found. Request a new one.' });
  if (new Date(session.expires_at) < new Date()) {
    await sb.from('otp_sessions').delete().eq('mobile', mobile);
    return res.status(400).json({ error: 'OTP expired. Request a new one.' });
  }
  if (session.attempts >= 5) {
    await sb.from('otp_sessions').delete().eq('mobile', mobile);
    return res.status(400).json({ error: 'Too many attempts. Request a new OTP.' });
  }
  if (session.otp !== String(otp)) {
    await sb.from('otp_sessions').update({ attempts: session.attempts + 1 }).eq('mobile', mobile);
    const left = 4 - session.attempts;
    return res.status(400).json({ error: `Incorrect OTP. ${left} attempt${left !== 1 ? 's' : ''} remaining.` });
  }

  // OTP correct — consume it
  await sb.from('otp_sessions').delete().eq('mobile', mobile);

  // Load rider
  const { data: rider } = await sb
    .from('riders')
    .select('*')
    .eq('phone', mobile)
    .single();

  if (!rider) return res.status(400).json({ error: 'OTP verified but no rider profile found.' });

  // Issue session token (24h)
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await sb.from('rider_sessions').insert({ token, rider_id: rider.id, mobile, expires_at: expiresAt });

  // Map snake_case DB row to camelCase Rider shape expected by App.tsx
  const riderOut = {
    id: rider.id,
    name: rider.name,
    phone: rider.phone,
    status: rider.status,
    recruiterId: rider.recruiter_id,
    onboardingDate: rider.onboarding_date,
    vehicleType: rider.vehicle_type,
    city: rider.city,
    clientName: rider.client_name,
    earningType: rider.earning_type,
    clientId: rider.client_id,
    plate: rider.plate,
    performanceHistory: rider.performance_history ?? [],
    achievements: rider.achievements ?? [],
    loyaltyLevel: rider.loyalty_level,
    completedModules: rider.completed_modules ?? [],
    isOnline: rider.is_online ?? false,
    currentCheckIn: rider.current_check_in ?? null,
    photoUrl: rider.photo_url,
    aadhaarUrl: rider.aadhaar_url,
    licenseUrl: rider.license_url,
  };

  const telemetry = {
    riderId: rider.id,
    lat: null,
    lng: null,
    isActive: rider.is_online ?? false,
    lastSeen: rider.current_check_in?.lastSeen ?? null,
  };

  return res.status(200).json({ authenticated: true, token, rider: riderOut, telemetry });
}
