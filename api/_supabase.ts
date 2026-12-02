import { createClient } from '@supabase/supabase-js';
import type { VercelRequest } from '@vercel/node';

export function supabaseAdmin() {
  const url = process.env.SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(url, key);
}

export async function verifyRiderToken(req: VercelRequest) {
  const auth = req.headers['authorization'] ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;

  const sb = supabaseAdmin();
  const { data } = await sb
    .from('rider_sessions')
    .select('rider_id, expires_at')
    .eq('token', token)
    .single();

  if (!data) return null;
  if (new Date(data.expires_at) < new Date()) {
    await sb.from('rider_sessions').delete().eq('token', token);
    return null;
  }
  return data.rider_id as string;
}
