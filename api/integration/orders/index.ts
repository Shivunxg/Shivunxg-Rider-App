import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from '../../_supabase.js';
import { checkIntegrationKey } from '../../_waresync.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!checkIntegrationKey(req.headers as Record<string, string | undefined>)) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  // POST /api/integration/orders — WMS pushes a new order
  if (req.method !== 'POST') return res.status(405).end();

  const {
    wms_order_id,
    customer_name,
    customer_phone,
    customer_address,
    delivery_lat,
    delivery_lng,
    cod_amount,
    is_cod,
    rider_id,
    hub_id,
    client_id,
    notes,
    items,
    weight,
  } = req.body ?? {};

  if (!wms_order_id || !customer_phone) {
    return res.status(400).json({ error: 'wms_order_id and customer_phone are required.' });
  }

  const sb = supabaseAdmin();

  // Prevent duplicate imports
  const { data: existing } = await sb
    .from('delivery_orders')
    .select('id')
    .eq('wms_order_id', wms_order_id)
    .single();
  if (existing) {
    return res.status(409).json({ error: 'Order already exists.', id: existing.id });
  }

  const now = new Date().toISOString();
  const { data: order, error } = await sb
    .from('delivery_orders')
    .insert({
      wms_order_id,
      customer_name: customer_name ?? null,
      customer_phone,
      customer_address: customer_address ?? null,
      delivery_lat: delivery_lat ?? null,
      delivery_lng: delivery_lng ?? null,
      cod_amount: cod_amount ?? 0,
      is_cod: is_cod ?? false,
      rider_id: rider_id ?? null,
      hub_id: hub_id ?? null,
      client_id: client_id ?? null,
      notes: notes ?? null,
      items: items ?? null,
      weight: weight ?? null,
      status: rider_id ? 'ASSIGNED' : 'PENDING',
      created_at: now,
      updated_at: now,
    })
    .select('*')
    .single();

  if (error) {
    console.error('integration/orders insert error:', error);
    return res.status(500).json({ error: 'Failed to create order.', detail: error.message });
  }

  return res.status(201).json({ success: true, id: order.id, wms_order_id });
}
