-- Add Waresync WMS integration columns to delivery_orders
ALTER TABLE delivery_orders
  ADD COLUMN IF NOT EXISTS wms_order_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS customer_name TEXT,
  ADD COLUMN IF NOT EXISTS customer_address TEXT,
  ADD COLUMN IF NOT EXISTS delivery_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS delivery_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS cod_amount NUMERIC(10,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_cod BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS items JSONB,
  ADD COLUMN IF NOT EXISTS weight NUMERIC(8,3);

-- Index for fast WMS duplicate-check lookups
CREATE INDEX IF NOT EXISTS idx_delivery_orders_wms_order_id ON delivery_orders (wms_order_id);
