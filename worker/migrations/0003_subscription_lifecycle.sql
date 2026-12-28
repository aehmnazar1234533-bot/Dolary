-- Commercial subscription lifecycle and payment references.
-- Payment gateway is intentionally not hard-wired here; activation remains admin-controlled until a provider is selected.

ALTER TABLE subscriptions ADD COLUMN payment_method TEXT;
ALTER TABLE subscriptions ADD COLUMN payment_reference TEXT;
ALTER TABLE subscriptions ADD COLUMN paid_at TEXT;
ALTER TABLE subscriptions ADD COLUMN activated_at TEXT;
ALTER TABLE subscriptions ADD COLUMN cancelled_at TEXT;

CREATE INDEX IF NOT EXISTS idx_subscriptions_status_window
  ON subscriptions(status, starts_at, ends_at);

UPDATE plans
SET features_json = '["إدراج النشاط التجاري","حملة إعلانية أساسية","إحصائيات أساسية"]'
WHERE slug = 'starter' AND (features_json = '[]' OR features_json IS NULL);

UPDATE plans
SET features_json = '["كل مزايا Starter","ظهور مميز","حملات متعددة","إحصائيات متقدمة"]'
WHERE slug = 'featured' AND (features_json = '[]' OR features_json IS NULL);

UPDATE plans
SET features_json = '["كل مزايا Featured","أولوية الظهور","حملات موسعة","تقارير أداء متقدمة"]'
WHERE slug = 'premium' AND (features_json = '[]' OR features_json IS NULL);
