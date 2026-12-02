-- Run this in Supabase Dashboard → SQL Editor on the SAME project as the management portal
-- This adds the two tables the rider app needs; all other tables already exist.

-- ── rider_sessions ─────────────────────────────────────────────────────────────
-- Issued when a rider verifies OTP. Both apps verify tokens against this table.
CREATE TABLE IF NOT EXISTS rider_sessions (
  token       TEXT PRIMARY KEY,
  rider_id    TEXT NOT NULL,
  mobile      TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE rider_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rider_sessions_service_only" ON rider_sessions
  FOR ALL USING (true) WITH CHECK (true);

-- Auto-clean expired sessions
CREATE INDEX IF NOT EXISTS idx_rider_sessions_expires ON rider_sessions (expires_at);

-- ── sos_alerts ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sos_alerts (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  rider_id    TEXT NOT NULL,
  category    TEXT,
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  resolved    BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE sos_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "sos_alerts_open" ON sos_alerts
  FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_sos_rider ON sos_alerts (rider_id);
CREATE INDEX IF NOT EXISTS idx_sos_resolved ON sos_alerts (resolved);

-- ── Enable Realtime for rider app tables ────────────────────────────────────────
-- In Supabase Dashboard → Database → Replication, also enable:
--   delivery_orders, riders, rider_locations, sos_alerts
-- Or run:
ALTER TABLE delivery_orders  REPLICA IDENTITY FULL;
ALTER TABLE riders           REPLICA IDENTITY FULL;
ALTER TABLE rider_locations  REPLICA IDENTITY FULL;
ALTER TABLE sos_alerts       REPLICA IDENTITY FULL;
