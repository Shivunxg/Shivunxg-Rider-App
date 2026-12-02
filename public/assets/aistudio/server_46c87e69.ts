import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({
    origin: (process.env.ALLOWED_ORIGINS ?? 'https://riderflow.sendit.co.in').split(',').map(s => s.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
  }));
  app.use(rateLimit({ windowMs: 60_000, max: 200, standardHeaders: true, legacyHeaders: false }));
  app.use(express.json());

  // Server-side Supabase client — defined early so auth middleware can use it
  const supabaseUrl = process.env.SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
  const supa = createClient(supabaseUrl, supabaseKey);

  // Validates Supabase JWT from Authorization: Bearer header
  const requireUserAuth = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing authorization header' }); return;
    }
    const { data: { user }, error } = await supa.auth.getUser(header.slice(7));
    if (error || !user) { res.status(401).json({ error: 'Invalid or expired token' }); return; }
    (req as express.Request & { user: typeof user }).user = user;
    next();
  };

  // Lazy-loaded Gemini AI
  let genAI: GoogleGenAI | null = null;
  const getGenAI = () => {
    if (!genAI) {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        throw new Error("GEMINI_API_KEY environment variable is required");
      }
      genAI = new GoogleGenAI({ apiKey });
    }
    return genAI;
  };

  // AI API Routes — require authenticated user to prevent quota abuse
  app.post("/api/ai/analyze-rider", requireUserAuth, async (req, res) => {
    try {
      const { rider } = req.body;
      const ai = getGenAI();
      
      const historyStr = JSON.stringify((rider.performanceHistory || []).slice(0, 7));
      const prompt = `
        Analyze last 7 days for rider ${rider.name}: ${historyStr}
        Provide 3 concise bullets: 1. Trend 2. Key Strength 3. Short coaching tip.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: prompt
      });
      
      res.json({ text: response.text || "Analysis currently unavailable." });
    } catch (error: any) {
      console.error("Gemini Analyze Rider Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ai/fleet-strategy", requireUserAuth, async (req, res) => {
    try {
      const { riders, clientCount, scopeContext } = req.body;
      const ai = getGenAI();

      const totalRiders = riders.length;
      const activeRiders = riders.filter((r: any) => r.status === 'ACTIVE').length;
      const totalDeliveries = riders.reduce((acc: number, r: any) => 
        acc + (r.performanceHistory?.reduce((pAcc: number, p: any) => pAcc + p.deliveries, 0) || 0), 0);

      const prompt = `
        LOGISTICS ANALYSIS SCOPE: ${scopeContext || "Global Fleet"}
        
        SEGMENT DATA:
        Total Riders in Segment: ${totalRiders}
        Active Status: ${activeRiders}
        Enterprise Clients Managed: ${clientCount}
        Segment Deliveries (Cumulative): ${totalDeliveries}

        As a logistics strategy AI, provide 3 specific tactical insights for this exact group:
        1. Segment Efficiency Assessment
        2. Primary Bottleneck for this specific manager/group
        3. High-impact 30-day move to increase retention in this subgroup.
        Be professional, authoritative, and direct.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: prompt
      });
      
      res.json({ text: response.text || "Strategic data is being re-indexed." });
    } catch (error: any) {
      console.error("Gemini Fleet Strategy Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/ai/onboarding-tips", requireUserAuth, async (req, res) => {
    try {
      const { riderName, vehicle, context } = req.body;
      const ai = getGenAI();

      const prompt = `Quick 3 tips for ${riderName} using ${vehicle}. Context: ${context || 'Standard logistics'}. Max 15 words per tip.`;
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt
      });
      
      res.json({ text: response.text || "Welcome to the team!" });
    } catch (error: any) {
      console.error("Gemini Onboarding Tips Error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // POST /api/ai/verify-payment
  // Analyze a payment proof photo and return an AI verdict.
  // Body: { imageUrl: string (data: URL or https Storage URL), codAmount?: number, orderId?: string }
  app.post("/api/ai/verify-payment", requireUserAuth, async (req, res) => {
    try {
      const { imageUrl, codAmount, orderId } = req.body as {
        imageUrl: string; codAmount?: number; orderId?: string;
      };
      if (!imageUrl) { res.status(400).json({ error: 'imageUrl required' }); return; }

      const ai = getGenAI();

      // Decode image to base64 + mimeType for inline submission
      let imageData: string;
      let mimeType = 'image/jpeg';
      if (imageUrl.startsWith('data:')) {
        const match = imageUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/s);
        if (!match) { res.status(400).json({ error: 'Invalid data URL' }); return; }
        mimeType = match[1];
        imageData = match[2];
      } else {
        const imgRes = await fetch(imageUrl);
        if (!imgRes.ok) { res.status(500).json({ error: 'Could not fetch image from Storage' }); return; }
        const buf = await imgRes.arrayBuffer();
        imageData = Buffer.from(buf).toString('base64');
        mimeType = imgRes.headers.get('content-type') ?? 'image/jpeg';
      }

      const amountHint = codAmount ? `The expected COD amount for this order is ₹${codAmount}.` : '';
      const prompt = `You are a fraud-detection AI verifying a payment proof photo submitted by a delivery rider for a cash-on-delivery order. ${amountHint}

Analyze the image carefully and respond ONLY with valid JSON in this exact format:
{
  "verdict": "valid",
  "reason": "one sentence in English",
  "amount_visible": "₹500"
}

Verdict rules:
- "valid"      → clearly shows payment confirmation: UPI/QR success screen, cash handover, printed receipt, bank transfer confirmation
- "suspicious" → payment-related but unclear: blurry, partial screenshot, amount doesn't match expected, low quality
- "invalid"    → NOT a payment image: shows goods, products, store interior, street, blank/dark, selfie, or anything unrelated to payment`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.0-flash',
        contents: [{
          parts: [
            { inlineData: { mimeType, data: imageData } },
            { text: prompt },
          ],
        }],
      });

      const raw = response.text ?? '';
      const jsonMatch = raw.match(/\{[\s\S]*?\}/);
      if (!jsonMatch) { res.status(500).json({ error: 'AI did not return JSON', raw }); return; }
      const result = JSON.parse(jsonMatch[0]) as {
        verdict: 'valid' | 'suspicious' | 'invalid';
        reason: string;
        amount_visible?: string | null;
      };

      // Persist verdict to DB so we don't re-verify the same photo
      if (orderId) {
        await supa.from('delivery_orders').update({
          payment_ai_verdict: result.verdict,
          payment_ai_reason: result.reason,
          payment_ai_verified_at: new Date().toISOString(),
        }).eq('id', orderId);
      }

      res.json(result);
    } catch (err: any) {
      console.error('[verify-payment]', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ─── WareSync Integration API ─────────────────────────────────────────────
  // Auth: WareSync must pass x-api-key matching WARESYNC_API_KEY env var.

  const WARESYNC_API_KEY = process.env.WARESYNC_API_KEY;
  if (!WARESYNC_API_KEY) console.warn('[startup] WARESYNC_API_KEY not set — integration endpoints will reject all requests');

  // supa and requireWareSync now defined at top of startServer; reuse here
  function requireWareSync(req: express.Request, res: express.Response, next: express.NextFunction) {
    const key = req.headers['x-api-key'];
    if (!WARESYNC_API_KEY || !key || key !== WARESYNC_API_KEY) {
      res.status(401).json({ error: 'Invalid or missing x-api-key' });
      return;
    }
    next();
  }

  // Maps RiderFlow UPPERCASE statuses to WareSync lowercase equivalents
  function toWareSyncStatus(rfStatus: string): string {
    const map: Record<string, string> = {
      PICKED_UP:    'picked_up',
      IN_TRANSIT:   'in_transit',
      DELIVERED:    'delivered',
      UNDELIVERED:  'failed',
      RTO_IN_TRANSIT: 'rto',
      RTO_COMPLETE:   'rto',
      CANCELLED:    'failed',
    };
    return map[rfStatus] ?? rfStatus.toLowerCase();
  }

  // Fires a webhook POST to WareSync whenever a delivery_orders row changes status
  async function notifyWareSync(order: Record<string, unknown>): Promise<void> {
    const webhookUrl = process.env.WARESYNC_WEBHOOK_URL;
    if (!webhookUrl || !order.status) return;
    const body = JSON.stringify({
      wms_order_id:   order.waresync_order_id,
      order_id:       order.id,
      status:         toWareSyncStatus(order.status as string),
      delivered_at:   order.delivered_at ?? null,
      proof_url:      order.proof_photo_url ?? null,
      failure_reason: order.failure_reason ?? null,
      rider_id:       order.rider_id ?? null,
    });
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const secret = process.env.WARESYNC_WEBHOOK_SECRET;
    if (secret) {
      headers['x-riderflow-signature'] = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
    }
    try {
      const res = await fetch(webhookUrl, { method: 'POST', headers, body });
      if (!res.ok) console.error(`[webhook] WareSync returned ${res.status}`);
    } catch (e) {
      console.error('[webhook] Failed to notify WareSync:', e);
    }
  }

  // Realtime listener — fires notifyWareSync on every delivery_orders UPDATE
  supa
    .channel('waresync-webhook')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'delivery_orders' },
      (payload) => { notifyWareSync(payload.new as Record<string, unknown>); })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') console.log('[realtime] Watching delivery_orders for WareSync webhook');
      if (status === 'CHANNEL_ERROR') console.error('[realtime] Failed to subscribe to delivery_orders');
    });

  // POST /api/integration/orders
  // WareSync pushes a new delivery order into RiderFlow.
  // Body: { waresyncOrderId, customerName, customerPhone, deliveryAddress, city, pincode,
  //         lat?, lng?, items, scheduledDate, hubName, hubAddress, isCOD, codAmount?,
  //         specialInstructions? }
  app.post('/api/integration/orders', requireWareSync, async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const required = ['waresyncOrderId', 'customerName', 'customerPhone', 'deliveryAddress',
                      'city', 'pincode', 'items', 'scheduledDate', 'hubName', 'hubAddress'];
    const missing = required.filter(f => !body[f]);
    if (missing.length) {
      res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });
      return;
    }

    const id = `WS-${Date.now()}`;
    const row = {
      id,
      waresync_order_id: body.waresyncOrderId,
      customer_name: body.customerName,
      customer_phone: body.customerPhone,
      delivery_address: body.deliveryAddress,
      city: body.city,
      pincode: body.pincode,
      lat: body.lat ?? null,
      lng: body.lng ?? null,
      items: body.items,
      scheduled_date: body.scheduledDate,
      hub_name: body.hubName,
      hub_address: body.hubAddress,
      special_instructions: body.specialInstructions ?? null,
      status: 'PENDING',
      attempt_count: 0,
      is_cod: body.isCOD ?? false,
      cod_amount: body.codAmount ?? null,
      created_at: new Date().toISOString(),
    };
    const { error } = await supa.from('delivery_orders').insert(row);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.status(201).json({ id, message: 'Order created', order: row });
  });

  // PATCH /api/integration/orders/:id/assign
  // Assign an order to a specific rider.
  // Body: { riderId }
  app.patch('/api/integration/orders/:id/assign', requireWareSync, async (req, res) => {
    const id = req.params.id as string;
    const { riderId } = req.body as { riderId?: string };
    if (!riderId) {
      res.status(400).json({ error: 'riderId is required' });
      return;
    }
    const { data, error } = await supa
      .from('delivery_orders')
      .update({ rider_id: riderId, assigned_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error || !data) {
      res.status(error ? 500 : 404).json({ error: error?.message ?? `Order ${id} not found` });
      return;
    }
    res.json({ message: 'Order assigned', order: data });
  });

  // PATCH /api/integration/orders/:id/status
  // WareSync pushes a status change (e.g. CANCELLED) back into RiderFlow.
  // Body: { status, failureReason?, failureNotes? }
  // Valid statuses: PENDING | PICKED_UP | IN_TRANSIT | DELIVERED | UNDELIVERED |
  //                 RTO_IN_TRANSIT | RTO_COMPLETE | CANCELLED
  app.patch('/api/integration/orders/:id/status', requireWareSync, async (req, res) => {
    const id = req.params.id as string;
    const VALID = new Set(['PENDING','PICKED_UP','IN_TRANSIT','DELIVERED',
                           'UNDELIVERED','RTO_IN_TRANSIT','RTO_COMPLETE','CANCELLED']);
    const { status, failureReason, failureNotes } = req.body as {
      status?: string; failureReason?: string; failureNotes?: string;
    };
    if (!status || !VALID.has(status)) {
      res.status(400).json({ error: `status must be one of: ${[...VALID].join(', ')}` });
      return;
    }
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status };
    if (failureReason)             patch.failure_reason = failureReason;
    if (failureNotes)              patch.failure_notes  = failureNotes;
    if (status === 'PICKED_UP')    patch.picked_up_at   = now;
    if (status === 'DELIVERED')    patch.delivered_at   = now;
    if (status === 'UNDELIVERED')  patch.undelivered_at = now;
    if (status === 'RTO_IN_TRANSIT') patch.rto_initiated_at = now;
    if (status === 'RTO_COMPLETE') patch.rto_completed_at = now;

    const { data, error } = await supa
      .from('delivery_orders')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error || !data) {
      res.status(error ? 500 : 404).json({ error: error?.message ?? `Order ${id} not found` });
      return;
    }
    notifyWareSync(data as Record<string, unknown>);
    res.json({ message: 'Status updated', order: data });
  });

  // GET /api/integration/health
  // Simple ping so WareSync can verify the connection and API key are valid.
  app.get('/api/integration/health', requireWareSync, (_req, res) => {
    res.json({ ok: true, service: 'RiderFlow', timestamp: new Date().toISOString() });
  });

  // GET /api/integration/orders
  // List all orders with current status, proof-of-delivery photo URLs, and failure info.
  // Query params: ?riderId=&status=&date=YYYY-MM-DD
  app.get('/api/integration/orders', requireWareSync, async (req, res) => {
    const { riderId, status, date } = req.query as Record<string, string>;
    let q = supa.from('delivery_orders').select('*');
    if (riderId) q = q.eq('rider_id', riderId);
    if (status)  q = q.eq('status', status);
    if (date)    q = q.eq('scheduled_date', date);
    const { data, error } = await q.order('created_at', { ascending: false });
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.json({ count: data?.length ?? 0, orders: data ?? [] });
  });

  // GET /api/integration/orders/:id
  // Full detail for a single order including photos and timestamps.
  app.get('/api/integration/orders/:id', requireWareSync, async (req, res) => {
    const id = req.params.id as string;
    const { data, error } = await supa
      .from('delivery_orders')
      .select('*')
      .eq('id', id)
      .single();
    if (error || !data) {
      res.status(error ? 500 : 404).json({ error: error?.message ?? `Order ${id} not found` });
      return;
    }
    res.json(data);
  });

  // GET /api/integration/riders
  // Returns the full rider roster so WareSync can sync/upsert its local copy.
  // Query params: ?status=ACTIVE|INACTIVE  ?city=
  app.get('/api/integration/riders', requireWareSync, async (req, res) => {
    const { status, city } = req.query as Record<string, string>;
    let q = supa.from('riders').select('id, name, phone, status, vehicle_type, city, is_online');
    if (status) q = q.eq('status', status);
    if (city)   q = q.eq('city', city);
    const { data, error } = await q.order('name');
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.json({ count: data?.length ?? 0, riders: data ?? [] });
  });

  // GET /api/integration/riders/:id/location
  // Returns the rider's last known GPS fix from Supabase rider_locations table.
  app.get('/api/integration/riders/:id/location', requireWareSync, async (req, res) => {
    const id = req.params.id as string;
    const { data, error } = await supa
      .from('rider_locations')
      .select('*')
      .eq('rider_id', id)
      .single();
    if (error || !data) {
      res.status(error ? 500 : 404).json({ error: error?.message ?? `No location data for rider ${id}` });
      return;
    }
    res.json(data);
  });

  // Internal endpoint called by the RiderFlow client to push GPS updates server-side.
  // The browser client also writes to Supabase directly via supabase.ts.
  app.post('/api/internal/location', requireUserAuth, async (req, res) => {
    const { riderId, lat, lng, accuracy, heading, speed, isActive } = req.body;
    if (!riderId || lat === undefined || lng === undefined) {
      res.status(400).json({ error: 'riderId, lat, lng required' });
      return;
    }
    const { error } = await supa.from('rider_locations').upsert({
      rider_id: riderId, lat, lng, accuracy, heading, speed,
      is_active: isActive, updated_at: new Date().toISOString(),
    }, { onConflict: 'rider_id' });
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.json({ ok: true });
  });

  // ─── End WareSync Integration API ─────────────────────────────────────────

  // ─── Admin API (requires authenticated RiderFlow user) ───────────────────

  // GET /api/admin/orders — fetch all orders with optional filters
  app.get('/api/admin/orders', requireUserAuth, async (req, res) => {
    let q = supa.from('delivery_orders').select('*');
    if (req.query.status)   q = q.eq('status', req.query.status as string);
    if (req.query.rider_id) q = q.eq('rider_id', req.query.rider_id as string);
    if (req.query.date)     q = q.eq('scheduled_date', req.query.date as string);
    const { data, error } = await q.order('created_at', { ascending: false });
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.json(data ?? []);
  });

  // PATCH /api/admin/orders/:id/assign — assign or unassign a rider
  app.patch('/api/admin/orders/:id/assign', requireUserAuth, async (req, res) => {
    const { id } = req.params;
    const { rider_id } = req.body as { rider_id: string | null };
    const { error } = await supa
      .from('delivery_orders')
      .update({ rider_id: rider_id ?? null, assigned_at: rider_id ? new Date().toISOString() : null })
      .eq('id', id);
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.json({ ok: true });
  });

  // POST /api/admin/orders/bulk — insert multiple orders
  app.post('/api/admin/orders/bulk', requireUserAuth, async (req, res) => {
    const rows: Record<string, unknown>[] = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Body must be a non-empty array of order objects' }); return;
    }
    const { data, error } = await supa.from('delivery_orders').insert(rows).select();
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.json({ inserted: data?.length ?? 0 });
  });

  // ─── End Admin API ────────────────────────────────────────────────────────

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
