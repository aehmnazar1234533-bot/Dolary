-- Dolary commercial foundation
-- D1 is intentionally isolated from PUSH_STORE.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('clothing','perfume','electronics','restaurant','beauty','furniture','automotive','retail','services','other')),
  province_slug TEXT NOT NULL,
  district TEXT,
  address TEXT,
  phone TEXT,
  whatsapp TEXT,
  description TEXT,
  logo_url TEXT,
  latitude REAL,
  longitude REAL,
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_businesses_status_province
  ON businesses(status, province_slug);

CREATE TABLE IF NOT EXISTS business_join_requests (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('clothing','perfume','electronics','restaurant','beauty','furniture','automotive','retail','services','other')),
  province_slug TEXT NOT NULL,
  district TEXT,
  address TEXT,
  phone TEXT,
  whatsapp TEXT,
  contact_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_join_requests_status_created
  ON business_join_requests(status, created_at);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price_iqd INTEGER NOT NULL CHECK (price_iqd >= 0),
  billing_period TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly','yearly')),
  features_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  business_id TEXT,
  name TEXT NOT NULL,
  placement TEXT NOT NULL CHECK (placement IN ('home_top','home_middle','province_top','business_list','business_detail','favorites')),
  creative_url TEXT,
  target_province_slug TEXT,
  target_district TEXT,
  target_platform TEXT NOT NULL DEFAULT 'all' CHECK (target_platform IN ('all','web','android')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','active','paused','completed','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_active_window
  ON ad_campaigns(status, starts_at, ends_at, placement);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','past_due','cancelled','expired')),
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id)
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_business_status
  ON subscriptions(business_id, status);

CREATE TABLE IF NOT EXISTS analytics_daily (
  event_date TEXT NOT NULL,
  metric TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  province_slug TEXT,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (event_date, metric, entity_type, entity_id, province_slug)
);

CREATE INDEX IF NOT EXISTS idx_analytics_daily_metric_date
  ON analytics_daily(metric, event_date);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_log_entity_created
  ON audit_log(entity_type, entity_id, created_at);

INSERT OR IGNORE INTO plans
  (id, slug, name, price_iqd, billing_period, features_json, enabled, sort_order, created_at, updated_at)
VALUES
  ('plan-starter', 'starter', 'Starter', 25000, 'monthly', '[]', 1, 10, datetime('now'), datetime('now')),
  ('plan-featured', 'featured', 'Featured', 50000, 'monthly', '[]', 1, 20, datetime('now'), datetime('now')),
  ('plan-premium', 'premium', 'Premium', 100000, 'monthly', '[]', 1, 30, datetime('now'), datetime('now'));
