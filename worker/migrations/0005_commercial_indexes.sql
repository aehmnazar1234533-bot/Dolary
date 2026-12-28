-- Keep high-frequency commercial queries index-friendly to reduce D1 rows scanned.
CREATE INDEX IF NOT EXISTS idx_subscriptions_business_status_window
  ON subscriptions (business_id, status, starts_at, ends_at);

CREATE INDEX IF NOT EXISTS idx_subscriptions_status_ends
  ON subscriptions (status, ends_at);

CREATE INDEX IF NOT EXISTS idx_campaigns_business_status_ends
  ON ad_campaigns (business_id, status, ends_at);

CREATE INDEX IF NOT EXISTS idx_campaigns_status_window
  ON ad_campaigns (status, starts_at, ends_at);

CREATE INDEX IF NOT EXISTS idx_analytics_date_metric_entity
  ON analytics_daily (event_date, metric, entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_subscription_status
  ON payment_transactions (subscription_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_created_status
  ON payment_transactions (created_at, status);
