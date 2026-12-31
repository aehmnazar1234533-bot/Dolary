import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("commercial API source is versioned and isolated from push storage", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /\/api\/v1\/businesses/);
  assert.match(source, /DOLARY_DB/);
  assert.doesNotMatch(source, /PUSH_STORE/);
});

test("commercial migration contains required foundation tables", async () => {
  const sql = await readFile(new URL("../migrations/0001_commercial_foundation.sql", import.meta.url), "utf8");
  for (const table of ["businesses","business_join_requests","plans","ad_campaigns","subscriptions","analytics_daily","audit_log"]) {
    assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
});


test("commercial join requests require WhatsApp contact and a valid plan", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0005_whatsapp_manual_ad_requests.sql", import.meta.url), "utf8");
  assert.match(source, /requested_plan_id/);
  assert.match(source, /whatsapp/);
  assert.match(source, /payment_mode: "whatsapp_manual"/);
  assert.match(source, /'whatsapp'/);
  assert.match(migration, /ADD COLUMN requested_plan_id/);
});

test("commercial categories exclude exchange-office specific types", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /clothing/);
  assert.match(source, /perfume/);
  assert.match(source, /restaurant/);
  assert.doesNotMatch(source, /new Set\(\["exchange", "gold"/);
});


test("commercial API keeps analytics metrics bounded", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /ad_impression/);
  assert.match(source, /ad_click/);
  assert.match(source, /business_view/);
  assert.match(source, /phone_click/);
  assert.match(source, /whatsapp_click/);
  assert.doesNotMatch(source, /if \(!metric \|\| !\/\^\[a-z0-9_\.\\-\]\+\$\/.test\(metric\)\)/);
});

test("commercial ads require an approved business", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /business_id_required/);
  assert.match(source, /business_not_approved/);
  assert.match(source, /target_district/);
});

test("commercial admin workflow supports join approvals, campaign status and analytics", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /join-requests.*status/);
  assert.match(source, /join_request_already_processed/);
  assert.match(source, /campaignStatus/);
  assert.match(source, /campaign_status_changed/);
  assert.ok(source.includes("/api/v1/admin/analytics"));
});

test("commercial ads include approved business context and public detail route", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /INNER JOIN businesses b/);
  assert.match(source, /b\.status = 'approved'/);
  assert.match(source, /business_name/);
  assert.match(source, /business_slug/);
});

test("commercial subscriptions are gated and admin-controlled", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0003_subscription_lifecycle.sql", import.meta.url), "utf8");
  assert.match(source, /INNER JOIN subscriptions s/);
  assert.match(source, /s\.status = 'active'/);
  assert.match(source, /admin\/subscriptions/);
  assert.match(source, /active_subscription_exists/);
  assert.match(source, /payment_reference/);
  assert.match(migration, /ALTER TABLE subscriptions ADD COLUMN payment_method/);
  assert.match(migration, /ALTER TABLE subscriptions ADD COLUMN payment_reference/);
  assert.match(migration, /idx_subscriptions_status_window/);
});

test("commercial campaign activation requires an active subscription", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /subscription_required/);
  assert.match(source, /has_active_subscription/);
});

test("commercial dashboard supports WhatsApp contact and manual activation", async () => {
  const dashboard = await readFile(new URL("../../docs/dolary/commercial-admin.html", import.meta.url), "utf8");
  const ads = await readFile(new URL("../../docs/dolary/commercial-ads.js", import.meta.url), "utf8");
  assert.match(dashboard, /X-Dolary-Admin-Password/);
  assert.match(dashboard, /wa.me/);
  assert.match(dashboard, /payment_method:'whatsapp'/);
  assert.match(ads, /function initPlans/);
  assert.match(ads, /requested_plan_id/);
});

test("commercial campaign manager covers creation, targeting, publishing and analytics", async () => {
  const dashboard = await readFile(new URL("../../docs/dolary/admin-commercial.js", import.meta.url), "utf8");
  const admin = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(dashboard, /campaignBusiness/);
  assert.match(dashboard, /campaignPlacement/);
  assert.match(dashboard, /campaignCreativeUrl/);
  assert.match(dashboard, /toFixed\(2\)/);
  assert.match(dashboard, /phone_click/);
  assert.match(dashboard, /whatsapp_click/);
  assert.match(dashboard, /campaignCreativeFile/);
  assert.match(dashboard, /FormData/);
  assert.match(dashboard, /\/admin\/campaigns/);
  assert.match(dashboard, /\/admin\/analytics/);
  assert.match(dashboard, /changeCampaignStatus/);
  assert.match(admin, /\/api\/v1\/admin\/campaigns/);
  assert.match(admin, /\/api\/v1\/admin\/analytics/);
  assert.match(admin, /COMMERCIAL_AD_ASSETS/);
  assert.match(admin, /ad_image_too_large/);
  assert.match(admin, /unsupported_ad_image_type/);
  assert.match(admin, /subscription_required/);
  assert.match(admin, /initialStatus/);
  assert.match(admin, /campaignStartDate <= nowDate/);
});

test("commercial payment activation honors yearly billing periods", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /billing_period === "yearly"/);
  assert.match(source, /setUTCFullYear/);
  assert.match(source, /activateSubscriptionFromPayment/);
});

test("expired commercial subscriptions can be reactivated after successful renewal payment", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /renewSubscriptionFromPayment/);
  assert.match(source, /WHERE id = \? AND status IN \('active',\s*'past_due',\s*'expired'\)/);
});


test("commercial promotion plan runs automatic subscription and campaign lifecycle", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /runCommercialScheduler/);
  assert.match(source, /status = 'expired'/);
  assert.match(source, /status = 'completed'/);
  assert.match(source, /status = 'active'/);
  assert.match(source, /campaign_activated/);
  assert.match(source, /subscription_expired/);
});

test("commercial placement limits are cumulative across campaigns", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /SELECT DISTINCT placement FROM ad_campaigns/);
  assert.match(source, /occupiedPlacements/);
  assert.match(source, /totalPlacements/);
  assert.match(source, /plan_placement_limit/);
});

test("commercial promotion surfaces exist on web and business detail", async () => {
  const home = await readFile(new URL("../../docs/dolary/index.html", import.meta.url), "utf8");
  const directory = await readFile(new URL("../../docs/dolary/businesses.html", import.meta.url), "utf8");
  const ads = await readFile(new URL("../../docs/dolary/commercial-ads.js", import.meta.url), "utf8");
  const detail = await readFile(new URL("../../docs/dolary/commercial-business.js", import.meta.url), "utf8");
  assert.match(ads, /commercialProvinceAds/);
  assert.match(home, /businesses.html/);
  assert.match(directory, /businessDirectoryList/);
  assert.match(directory, /businessDirectoryAds/);
  assert.match(detail, /business_detail/);
  assert.match(detail, /ad_impression/);
});


test("commercial completion includes renewal, finance and plan administration", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  const indexes = await readFile(new URL("../migrations/0005_commercial_indexes.sql", import.meta.url), "utf8");
  assert.match(source, /\/api\/v1\/subscriptions\/renew/);
  assert.match(source, /renewal:/);
  assert.match(source, /renewSubscriptionFromPayment/);
  assert.match(source, /\/api\/v1\/admin\/finance/);
  assert.match(source, /\/api\/v1\/admin\/plans/);
  assert.match(source, /plan_updated/);
  assert.match(indexes, /idx_subscriptions_status_ends/);
  assert.match(indexes, /idx_campaigns_status_window/);
  assert.match(indexes, /idx_analytics_date_metric_entity/);
  assert.match(indexes, /idx_payment_transactions_created_status/);
});

test("commercial scheduler cadence is optimized without changing the existing 10-minute cron", async () => {
  const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(source, /commercialMinute % 30 === 0/);
  assert.match(source, /runCommercialScheduler/);
});


test("commercial advertiser lifecycle covers durable order status and notifications", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0006_commercial_orders_notifications.sql", import.meta.url), "utf8");
  assert.match(source, /\/api\/v1\/orders\/status/);
  assert.match(source, /\/api\/v1\/orders\/notifications\/read/);
  assert.match(source, /commercial_notifications/);
  assert.match(source, /subscription_expiring/);
  assert.match(source, /subscription_activated/);
  assert.match(source, /campaign_started/);
  assert.match(source, /campaign_completed/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS commercial_orders/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS commercial_notifications/);
});

test("commercial campaign editing and reporting are protected by admin auth", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(source, /campaignEdit/);
  assert.match(source, /campaign_updated/);
  assert.match(source, /\/api\/v1\/admin\/reports\/campaigns/);
  assert.match(source, /business_engagement/);
  assert.match(source, /by_placement/);
  assert.match(source, /by_province/);
});

test("commercial analytics uses replay-safe event ids and active-entity validation", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  const web = await readFile(new URL("../../docs/dolary/commercial-ads.js", import.meta.url), "utf8");
  const detail = await readFile(new URL("../../docs/dolary/commercial-business.js", import.meta.url), "utf8");
  const android = await readFile(new URL("../../app/src/main/assets/index.html", import.meta.url), "utf8");
  assert.match(source, /analytics_event_dedup/);
  assert.match(source, /INSERT OR IGNORE INTO analytics_event_dedup/);
  assert.match(source, /campaign_not_found|business_view/);
  assert.match(web, /event_id/);
  assert.match(detail, /event_id/);
  assert.match(android, /event_id/);
});

test("advertiser page exposes persistent order follow-up", async () => {
  const advertise = await readFile(new URL("../../docs/dolary/advertise.html", import.meta.url), "utf8");
  const script = await readFile(new URL("../../docs/dolary/commercial-ads.js", import.meta.url), "utf8");
  const order = await readFile(new URL("../../docs/dolary/order.html", import.meta.url), "utf8");
  assert.match(advertise, /order\.html/);
  assert.match(script, /result\.order_id/);
  assert.match(order, /API\+'\/orders\/status'/);
  assert.match(order, /commercial_notifications|notifications/);
});


test("commercial plans persist configurable placement limits", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  const migration = await readFile(new URL("../migrations/0007_commercial_plan_limits.sql", import.meta.url), "utf8");
  const admin = await readFile(new URL("../../docs/dolary/admin-commercial.js", import.meta.url), "utf8");
  assert.match(source, /placement_limit/);
  assert.match(source, /plan_placement_limit/);
  assert.match(source, /placementLimit/);
  assert.match(migration, /ALTER TABLE plans ADD COLUMN placement_limit/);
  assert.match(admin, /placement_limit/);
});


test("commercial campaign form is not nested inside broadcast form", async () => {
  const html = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(html, /history[^<]*<\/div><\/form><\/section><section id="commercialPanel"/);
  assert.match(html, /<form id="campaignForm" class="campaign-form" novalidate>/);
});

test("commercial ad endpoint excludes province-targeted campaigns from other provinces", async () => {
  const source = await readFile(new URL("../src/business-api.js", import.meta.url), "utf8");
  assert.match(
    source,
    /if \(province\) \{ sql \+= " AND \(c\\.target_province_slug IS NULL OR c\\.target_province_slug = \\?\)"; params\.push\(province\); \}/
  );
  assert.match(source, /const province = text\(url\.searchParams\.get\("province"\), 80\)/);
});
