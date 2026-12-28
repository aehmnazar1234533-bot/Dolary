-- Durable commercial order state and advertiser notifications.
ALTER TABLE business_join_requests ADD COLUMN order_id TEXT;

CREATE TABLE IF NOT EXISTS commercial_orders (
  id TEXT PRIMARY KEY,
  join_request_id TEXT UNIQUE,
  business_id TEXT,
  subscription_id TEXT,
  whatsapp TEXT NOT NULL,
  requested_plan_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','awaiting_payment','active','past_due','expired','rejected','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS commercial_notifications (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  business_id TEXT,
  subscription_id TEXT,
  campaign_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_event_dedup (
  event_id TEXT PRIMARY KEY,
  metric TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_commercial_orders_whatsapp_created
  ON commercial_orders (whatsapp, created_at);

CREATE INDEX IF NOT EXISTS idx_commercial_orders_status_updated
  ON commercial_orders (status, updated_at);

CREATE INDEX IF NOT EXISTS idx_commercial_notifications_order_created
  ON commercial_notifications (order_id, created_at);

CREATE INDEX IF NOT EXISTS idx_commercial_notifications_business_created
  ON commercial_notifications (business_id, created_at);

CREATE INDEX IF NOT EXISTS idx_analytics_event_dedup_created
  ON analytics_event_dedup (created_at);
