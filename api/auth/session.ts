import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin, verifyRiderToken } from '../_supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).end();

  const riderId = await verifyRiderToken(req);
  if (!riderId) return res.status(401).json({ authenticated: false });

  const sb = supabaseAdmin();
  const { data: row } = await sb.from('riders').select('*').eq('id', riderId).single();
  if (!row) return res.status(401).json({ authenticated: false });

  const { data: loc } = await sb.from('rider_locations').select('lat,lng').eq('rider_id', riderId).single();

  // Map snake_case DB row to camelCase Rider shape expected by App.tsx
  const rider = {
    id: row.id,
    name: row.name,
    phone: row.phone,
    status: row.status,
    recruiterId: row.recruiter_id,
    onboardingDate: row.onboarding_date,
    vehicleType: row.vehicle_type,
    city: row.city,
    clientName: row.client_name,
    earningType: row.earning_type,
    clientId: row.client_id,
    plate: row.plate,
    performanceHistory: row.performance_history ?? [],
    achievements: row.achievements ?? [],
    loyaltyLevel: row.loyalty_level,
    completedModules: row.completed_modules ?? [],
    isOnline: row.is_online ?? false,
    currentCheckIn: row.current_check_in ?? null,
    photoUrl: row.photo_url,
    aadhaarUrl: row.aadhaar_url,
    licenseUrl: row.license_url,
  };

  const telemetry = {
    riderId: row.id,
    lat: loc?.lat ?? null,
    lng: loc?.lng ?? null,
    isActive: row.is_online ?? false,
    lastSeen: row.current_check_in?.lastSeen ?? null,
  };

  return res.status(200).json({ authenticated: true, rider, telemetry });
}
