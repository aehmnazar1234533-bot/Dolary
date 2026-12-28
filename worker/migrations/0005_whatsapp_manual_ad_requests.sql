-- Manual commercial payment via WhatsApp.
-- Keeps payment outside automated gateways; the admin contacts the advertiser directly.

ALTER TABLE business_join_requests
  ADD COLUMN requested_plan_id TEXT;

CREATE INDEX IF NOT EXISTS idx_join_requests_plan
  ON business_join_requests(requested_plan_id);
