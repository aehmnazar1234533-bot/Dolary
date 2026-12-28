-- Commercial payment transaction ledger for provider integrations.
CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('zaincash','qicard','fastpay','manual')),
  external_reference_id TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL,
  provider_transaction_id TEXT,
  amount_iqd INTEGER NOT NULL CHECK (amount_iqd > 0),
  currency TEXT NOT NULL DEFAULT 'IQD' CHECK (currency = 'IQD'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','otp_sent','success','failed','expired','refunded','cancelled')),
  payment_url TEXT,
  provider_status TEXT,
  last_webhook_event_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_subscription
  ON payment_transactions(subscription_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_provider_tx
  ON payment_transactions(provider, provider_transaction_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_transactions_webhook_event
  ON payment_transactions(provider, last_webhook_event_id)
  WHERE last_webhook_event_id IS NOT NULL;
