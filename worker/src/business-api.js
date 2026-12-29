const BUSINESS_TYPES = new Set(["clothing", "perfume", "electronics", "restaurant", "beauty", "furniture", "automotive", "retail", "services", "other"]);
const EVENT_METRICS = new Set(["ad_impression", "ad_click", "business_view", "phone_click", "whatsapp_click", "campaign_view", "campaign_click"]);
const BUSINESS_STATUSES = new Set(["pending", "approved", "rejected", "suspended"]);
const AD_PLACEMENTS = new Set(["home_top", "home_middle", "province_top", "business_list", "business_detail", "favorites"]);
const AD_PLATFORMS = new Set(["all", "web", "android"]);
const COMMERCIAL_AD_ASSET_MAX_BYTES = 5 * 1024 * 1024;
const COMMERCIAL_AD_ASSET_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);

import { initZainCashPayment, inquireZainCashPayment, normalizeZainCashStatus, verifyZainCashWebhookToken, zainCashConfigured } from "./payment-gateway.js";

function commercialJson(data, status = 200, origin = null, env = null) {
  const allowed = env?.APP_ORIGIN || "https://aehamtech.top";
  const cors = origin === "null" ? "*" : (origin && origin === allowed ? origin : allowed);
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": cors,
      "Vary": "Origin"
    }
  });
}

function id(prefix) {
  return prefix + "-" + crypto.randomUUID();
}

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function text(value, max = 500) {
  const result = String(value ?? "").trim();
  return result ? result.slice(0, max) : null;
}

function int(value, fallback = 0) {
  const n = Number(value);
  return Number.isInteger(n) ? n : fallback;
}

async function bodyJson(request) {
  try {
    return await request.json();
  } catch (_) {
    return null;
  }
}

function adminAuthorized(request, env) {
  const password = request.headers.get("X-Dolary-Admin-Password") || "";
  return Boolean(env.ADMIN_PASSWORD && password === env.ADMIN_PASSWORD);
}

function normalizeContact(value) {
  let s = String(value || "").replace(/[^0-9]/g, "");
  if (s.startsWith("964")) return s;
  if (s.startsWith("0")) return "964" + s.slice(1);
  return s;
}

async function commercialOrderForSubscription(env, subscriptionId) {
  return await env.DOLARY_DB.prepare(
    "SELECT id FROM commercial_orders WHERE subscription_id = ? ORDER BY updated_at DESC LIMIT 1"
  ).bind(subscriptionId).first();
}

async function updateCommercialOrder(env, subscriptionId, status) {
  if (!subscriptionId) return;
  await env.DOLARY_DB.prepare(
    "UPDATE commercial_orders SET status = ?, updated_at = ? WHERE subscription_id = ?"
  ).bind(status, new Date().toISOString(), subscriptionId).run();
}

async function notifyCommercial(env, payload) {
  const now = payload.created_at || new Date().toISOString();
  await env.DOLARY_DB.prepare(
    "INSERT OR IGNORE INTO commercial_notifications (id, order_id, business_id, subscription_id, campaign_id, type, title, body, dedupe_key, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)"
  ).bind(
    id("notify"),
    payload.order_id || null,
    payload.business_id || null,
    payload.subscription_id || null,
    payload.campaign_id || null,
    payload.type,
    payload.title,
    payload.body,
    payload.dedupe_key,
    now
  ).run();
}

async function notifyBusiness(env, businessId, payload) {
  const order = await env.DOLARY_DB.prepare(
    "SELECT id FROM commercial_orders WHERE business_id = ? ORDER BY updated_at DESC LIMIT 1"
  ).bind(businessId).first();
  await notifyCommercial(env, {
    ...payload,
    business_id: businessId,
    order_id: payload.order_id || order?.id || null
  });
}

async function activateSubscriptionFromPayment(env, subscriptionId, now) {
  const subscription = await env.DOLARY_DB.prepare(
    "SELECT s.id, s.business_id, s.status, p.billing_period, p.name AS plan_name FROM subscriptions s INNER JOIN plans p ON p.id = s.plan_id WHERE s.id = ? LIMIT 1"
  ).bind(subscriptionId).first();
  if (!subscription || subscription.status !== "pending") return false;

  const end = new Date(now);
  if (subscription.billing_period === "yearly") end.setUTCFullYear(end.getUTCFullYear() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);

  await env.DOLARY_DB.prepare(
    "UPDATE subscriptions SET status = 'active', starts_at = COALESCE(starts_at, ?), ends_at = COALESCE(ends_at, ?), paid_at = COALESCE(paid_at, ?), activated_at = COALESCE(activated_at, ?), updated_at = ? WHERE id = ? AND status = 'pending'"
  ).bind(now, end.toISOString(), now, now, now, subscriptionId).run();
  await updateCommercialOrder(env, subscriptionId, "active");
  await notifyBusiness(env, subscription.business_id, {
    subscription_id: subscriptionId,
    type: "subscription_activated",
    title: "تم تفعيل اشتراكك",
    body: "تم تفعيل خطة " + subscription.plan_name + " ويمكنك الآن تشغيل حملتك الإعلانية.",
    dedupe_key: "subscription-active:" + subscriptionId + ":" + now.slice(0, 13)
  });
  return true;
}

async function renewSubscriptionFromPayment(env, subscriptionId, now) {
  const subscription = await env.DOLARY_DB.prepare(
    "SELECT s.id, s.business_id, s.status, s.ends_at, p.billing_period, p.name AS plan_name FROM subscriptions s INNER JOIN plans p ON p.id = s.plan_id WHERE s.id = ? LIMIT 1"
  ).bind(subscriptionId).first();
  if (!subscription || !["active", "past_due", "expired"].includes(subscription.status)) return false;
  const base = new Date(Math.max(Date.parse(subscription.ends_at || 0), Date.parse(now)));
  const end = new Date(base);
  if (subscription.billing_period === "yearly") end.setUTCFullYear(end.getUTCFullYear() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  await env.DOLARY_DB.prepare(
    "UPDATE subscriptions SET status = 'active', starts_at = COALESCE(starts_at, ?), ends_at = ?, paid_at = ?, activated_at = COALESCE(activated_at, ?), cancelled_at = NULL, updated_at = ? WHERE id = ? AND status IN ('active','past_due','expired')"
  ).bind(now, end.toISOString(), now, now, now, subscriptionId).run();
  await updateCommercialOrder(env, subscriptionId, "active");
  await notifyBusiness(env, subscription.business_id, {
    subscription_id: subscriptionId,
    type: "subscription_renewed",
    title: "تم تجديد اشتراكك",
    body: "تم تمديد اشتراك خطة " + subscription.plan_name + " إلى " + end.toISOString() + ".",
    dedupe_key: "subscription-renewed:" + subscriptionId + ":" + end.toISOString()
  });
  return true;
}

async function audit(env, actor, action, entityType, entityId, metadata = {}) {
  await env.DOLARY_DB.prepare(
    "INSERT INTO audit_log (id, actor, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(id("audit"), actor, action, entityType, entityId || null, JSON.stringify(metadata), new Date().toISOString()).run();
}

function publicBusiness(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    type: row.type,
    province_slug: row.province_slug,
    district: row.district,
    address: row.address,
    phone: row.phone,
    whatsapp: row.whatsapp,
    description: row.description,
    logo_url: row.logo_url,
    latitude: row.latitude,
    longitude: row.longitude,
    verified: Boolean(row.verified),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function publicPlan(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    price_iqd: row.price_iqd,
    billing_period: row.billing_period,
    features: JSON.parse(row.features_json || "[]"),
    enabled: Boolean(row.enabled),
    sort_order: row.sort_order,
    placement_limit: Number(row.placement_limit || 1)
  };
}

export async function runCommercialScheduler(env) {
  if (!env?.DOLARY_DB) return { ok: false, reason: "commercial_storage_unavailable" };
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const inThreeDays = new Date(nowDate.getTime() + 3 * 86400000).toISOString();

  // Keep replay/notification tables bounded. This runs once per day.
  if (nowDate.getUTCHours() === 3 && nowDate.getUTCMinutes() < 30) {
    const eventCutoff = new Date(nowDate.getTime() - 3 * 86400000).toISOString();
    const notificationCutoff = new Date(nowDate.getTime() - 180 * 86400000).toISOString();
    await env.DOLARY_DB.batch([
      env.DOLARY_DB.prepare("DELETE FROM analytics_event_dedup WHERE created_at < ?").bind(eventCutoff),
      env.DOLARY_DB.prepare("DELETE FROM commercial_notifications WHERE created_at < ?").bind(notificationCutoff)
    ]);
  }

  const expiringSoon = await env.DOLARY_DB.prepare(
    "SELECT s.id, s.business_id, s.ends_at, p.name AS plan_name FROM subscriptions s INNER JOIN plans p ON p.id = s.plan_id WHERE s.status = 'active' AND s.ends_at > ? AND s.ends_at <= ?"
  ).bind(now, inThreeDays).all();
  for (const row of (expiringSoon.results || [])) {
    const days = Math.max(1, Math.ceil((Date.parse(row.ends_at) - nowDate.getTime()) / 86400000));
    await notifyBusiness(env, row.business_id, {
      subscription_id: row.id,
      type: "subscription_expiring",
      title: "اشتراكك يقترب من الانتهاء",
      body: "باقي تقريباً " + days + " يوم على انتهاء خطة " + row.plan_name + ". افتح صفحة طلبك لتجديد الاشتراك.",
      dedupe_key: "subscription-expiring:" + row.id + ":" + String(row.ends_at).slice(0, 10)
    });
  }

  const expiredSubscriptions = await env.DOLARY_DB.prepare(
    "SELECT id, business_id, ends_at FROM subscriptions WHERE status = 'active' AND ends_at <= ?"
  ).bind(now).all();
  if (expiredSubscriptions.results?.length) {
    await env.DOLARY_DB.batch(expiredSubscriptions.results.map(row =>
      env.DOLARY_DB.prepare(
        "UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'active' AND ends_at <= ?"
      ).bind(now, row.id, now)
    ));
    for (const row of expiredSubscriptions.results) {
      await updateCommercialOrder(env, row.id, "expired");
      await audit(env, "system", "subscription_expired", "subscription", row.id, { business_id: row.business_id });
      await notifyBusiness(env, row.business_id, {
        subscription_id: row.id,
        type: "subscription_expired",
        title: "انتهى اشتراكك",
        body: "انتهت مدة الاشتراك. يمكنك بدء التجديد من صفحة متابعة الطلب.",
        dedupe_key: "subscription-expired:" + row.id
      });
    }
  }

  const endedCampaigns = await env.DOLARY_DB.prepare(
    "SELECT id, business_id, status FROM ad_campaigns WHERE status IN ('scheduled','active','paused') AND ends_at <= ?"
  ).bind(now).all();
  if (endedCampaigns.results?.length) {
    await env.DOLARY_DB.batch(endedCampaigns.results.map(row =>
      env.DOLARY_DB.prepare(
        "UPDATE ad_campaigns SET status = 'completed', updated_at = ? WHERE id = ? AND status IN ('scheduled','active','paused') AND ends_at <= ?"
      ).bind(now, row.id, now)
    ));
    for (const row of endedCampaigns.results) {
      await audit(env, "system", "campaign_completed", "campaign", row.id, { business_id: row.business_id, previous_status: row.status });
      await notifyBusiness(env, row.business_id, {
        campaign_id: row.id,
        type: "campaign_completed",
        title: "انتهت حملتك الإعلانية",
        body: "انتهت الحملة الإعلانية تلقائياً حسب موعدها المحدد.",
        dedupe_key: "campaign-completed:" + row.id
      });
    }
  }

  const dueCampaigns = await env.DOLARY_DB.prepare(
    "SELECT c.id, c.business_id FROM ad_campaigns c INNER JOIN businesses b ON b.id = c.business_id WHERE c.status = 'scheduled' AND c.starts_at <= ? AND c.ends_at > ? AND b.status = 'approved' AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = c.business_id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ?)"
  ).bind(now, now, now, now).all();
  if (dueCampaigns.results?.length) {
    await env.DOLARY_DB.batch(dueCampaigns.results.map(row =>
      env.DOLARY_DB.prepare(
        "UPDATE ad_campaigns SET status = 'active', updated_at = ? WHERE id = ? AND status = 'scheduled' AND starts_at <= ? AND ends_at > ?"
      ).bind(now, row.id, now, now)
    ));
    for (const row of dueCampaigns.results) {
      await audit(env, "system", "campaign_activated", "campaign", row.id, { business_id: row.business_id });
      await notifyBusiness(env, row.business_id, {
        campaign_id: row.id,
        type: "campaign_started",
        title: "بدأت حملتك الإعلانية",
        body: "حملتك الآن منشورة وتظهر ضمن المواضع التي اخترتها.",
        dedupe_key: "campaign-started:" + row.id
      });
    }
  }

  return {
    ok: true,
    expiring_subscriptions: expiringSoon.results?.length || 0,
    expired_subscriptions: expiredSubscriptions.results?.length || 0,
    completed_campaigns: endedCampaigns.results?.length || 0,
    activated_campaigns: dueCampaigns.results?.length || 0,
    at: now
  };
}

export async function commercialApi(request, env, origin) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/v1/")) return null;

  if (request.method === "OPTIONS") {
    const allowed = env?.APP_ORIGIN || "https://aehamtech.top";
    const cors = origin === "null" ? "*" : (origin && origin === allowed ? origin : allowed);
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": cors,
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept, X-Dolary-Admin-Password",
        "Access-Control-Max-Age": "86400",
        "Cache-Control": "no-store",
        "Vary": "Origin"
      }
    });
  }

  if (!env.DOLARY_DB) {
    return commercialJson({ ok: false, error: "commercial_storage_unavailable" }, 503, origin, env);
  }

  const path = url.pathname.replace(/\/$/, "");

  if (path === "/api/v1/config" && request.method === "GET") {
    const categories = await env.DOLARY_DB.prepare(
      "SELECT slug, name_ar FROM business_categories WHERE enabled = 1 ORDER BY sort_order ASC, slug ASC"
    ).all();
    return commercialJson({
      ok: true,
      api_version: "v1",
      commercial: {
        businesses: true,
        direct_ads: true,
        plans: true,
        campaigns: true,
        subscriptions: true,
        analytics: true,
        payment_mode: "whatsapp_manual"
      },
      placements: [...AD_PLACEMENTS],
      business_types: categories.results?.map(row => row.slug) || [...BUSINESS_TYPES],
      business_categories: categories.results || []
    }, 200, origin, env);
  }

  if (path === "/api/v1/plans" && request.method === "GET") {
    const result = await env.DOLARY_DB.prepare(
      "SELECT id, slug, name, price_iqd, billing_period, features_json, enabled, sort_order, placement_limit FROM plans WHERE enabled = 1 ORDER BY sort_order ASC, price_iqd ASC"
    ).all();
    return commercialJson({ ok: true, plans: result.results.map(publicPlan) }, 200, origin, env);
  }

  if (path === "/api/v1/businesses" && request.method === "GET") {
    const province = text(url.searchParams.get("province"), 80);
    const type = text(url.searchParams.get("type"), 30);
    const now = new Date().toISOString();
    const nowDate = new Date(now);
    const campaignStartDate = new Date(startsAt);
    if (!Number.isFinite(campaignStartDate.getTime())) {
      return commercialJson({ ok: false, error: "invalid_campaign" }, 400, origin, env);
    }
    const initialStatus = campaignStartDate <= nowDate ? "active" : "scheduled";
    const params = [now, now, province];
    let sql = "SELECT b.* FROM businesses b WHERE b.status = 'approved' AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ?)";
    if (province) { sql += " AND b.province_slug = ?"; }
    else { params.pop(); }
    if (type && BUSINESS_TYPES.has(type)) { sql += " AND b.type = ?"; params.push(type); }
    sql += " ORDER BY b.verified DESC, b.name ASC LIMIT 100";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, businesses: result.results.map(publicBusiness) }, 200, origin, env);
  }

  const detail = path.match(/^\/api\/v1\/businesses\/([^/]+)$/);
  if (detail && request.method === "GET") {
    const now = new Date().toISOString();
    const result = await env.DOLARY_DB.prepare(
      "SELECT b.* FROM businesses b WHERE b.slug = ? AND b.status = 'approved' AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ?) LIMIT 1"
    ).bind(detail[1], now, now).first();
    if (!result) return commercialJson({ ok: false, error: "business_not_found" }, 404, origin, env);
    return commercialJson({ ok: true, business: publicBusiness(result) }, 200, origin, env);
  }

  if (path === "/api/v1/businesses/join" && request.method === "POST") {
    const data = await bodyJson(request);
    if (!data || !BUSINESS_TYPES.has(String(data.type || ""))) {
      return commercialJson({ ok: false, error: "invalid_business_type" }, 400, origin, env);
    }
    const name = text(data.name, 120);
    const contactName = text(data.contact_name, 120);
    const province = text(data.province_slug, 80);
    const whatsapp = text(data.whatsapp, 40);
    const requestedPlanId = text(data.requested_plan_id, 120);
    if (!name || !contactName || !province || !whatsapp || !requestedPlanId) {
      return commercialJson({ ok: false, error: "missing_required_fields" }, 400, origin, env);
    }

    const plan = await env.DOLARY_DB.prepare(
      "SELECT id, enabled FROM plans WHERE id = ? LIMIT 1"
    ).bind(requestedPlanId).first();
    if (!plan || !plan.enabled) {
      return commercialJson({ ok: false, error: "plan_unavailable" }, 400, origin, env);
    }

    const duplicateRequest = await env.DOLARY_DB.prepare(
      "SELECT id FROM business_join_requests WHERE status = 'pending' AND whatsapp = ? LIMIT 1"
    ).bind(whatsapp).first();
    if (duplicateRequest) {
      return commercialJson({ ok: false, error: "duplicate_pending_request" }, 409, origin, env);
    }

    const requestId = id("join");
    const orderId = id("order");
    const now = new Date().toISOString();
    await env.DOLARY_DB.prepare(
      "INSERT INTO commercial_orders (id, join_request_id, business_id, subscription_id, whatsapp, requested_plan_id, status, created_at, updated_at) VALUES (?, ?, NULL, NULL, ?, ?, 'pending', ?, ?)"
    ).bind(orderId, requestId, whatsapp, requestedPlanId, now, now).run();
    await env.DOLARY_DB.prepare(
      "INSERT INTO business_join_requests (id, order_id, name, type, province_slug, district, address, phone, whatsapp, contact_name, requested_plan_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
    ).bind(
      requestId, orderId, name, data.type, province, text(data.district, 120), text(data.address, 300),
      text(data.phone, 40), whatsapp, contactName, requestedPlanId, now, now
    ).run();
    await notifyCommercial(env, {
      order_id: orderId,
      type: "order_received",
      title: "تم استلام طلبك",
      body: "استلمنا طلب الإعلان. الحالة الآن: قيد المراجعة.",
      dedupe_key: "order-received:" + orderId,
      created_at: now
    });

    return commercialJson({ ok: true, request_id: requestId, order_id: orderId, status: "pending" }, 201, origin, env);
  }

  const adAsset = path.match(/^\/api\/v1\/ad-assets\/([a-f0-9-]{36}\.(?:jpg|jpeg|png|webp))$/i);
  if (adAsset && request.method === "GET") {
    if (!env.COMMERCIAL_AD_ASSETS) {
      return new Response("Ad asset storage unavailable", {
        status: 503,
        headers: { "Cache-Control": "no-store" }
      });
    }
    const key = "ads/" + adAsset[1].toLowerCase();
    const ext = key.split(".").pop().toLowerCase();
    const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    const value = await env.COMMERCIAL_AD_ASSETS.get(key, "arrayBuffer");
    if (value == null) {
      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "public, max-age=60" }
      });
    }
    return new Response(value, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }

  if (path === "/api/v1/ads" && request.method === "GET") {
    const placement = text(url.searchParams.get("placement"), 40);
    const province = text(url.searchParams.get("province"), 80);
    const district = text(url.searchParams.get("district"), 120);
    const platform = text(url.searchParams.get("platform"), 20) || "all";
    const now = new Date().toISOString();
    if (platform !== "all" && !AD_PLATFORMS.has(platform)) {
      return commercialJson({ ok: false, error: "invalid_platform" }, 400, origin, env);
    }
    const params = [now, now, now, now, platform];
    let sql = "SELECT c.id, c.business_id, c.name, c.placement, c.creative_url, c.destination_url, c.target_province_slug, c.target_district, c.target_platform, c.starts_at, c.ends_at, b.name AS business_name, b.slug AS business_slug, b.type AS business_type, b.logo_url AS business_logo_url, b.verified AS business_verified, p.name AS plan_name, p.slug AS plan_slug, p.sort_order AS plan_priority FROM ad_campaigns c INNER JOIN businesses b ON b.id = c.business_id AND b.status = 'approved' INNER JOIN subscriptions s ON s.business_id = b.id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ? INNER JOIN plans p ON p.id = s.plan_id AND p.enabled = 1 WHERE c.status = 'active' AND c.starts_at <= ? AND c.ends_at > ? AND (c.target_platform = 'all' OR c.target_platform = ?)";
    if (placement && AD_PLACEMENTS.has(placement)) { sql += " AND c.placement = ?"; params.push(placement); }
    if (province) { sql += " AND (c.target_province_slug IS NULL OR c.target_province_slug = ?)"; params.push(province); }
    if (district) { sql += " AND (c.target_district IS NULL OR c.target_district = ?)"; params.push(district); }
    sql += " ORDER BY p.sort_order DESC, CASE c.placement WHEN 'home_top' THEN 60 WHEN 'home_middle' THEN 50 WHEN 'province_top' THEN 40 WHEN 'favorites' THEN 30 WHEN 'business_list' THEN 20 WHEN 'business_detail' THEN 10 ELSE 0 END DESC, c.starts_at DESC LIMIT 20";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, ads: result.results }, 200, origin, env);
  }

  if (path === "/api/v1/subscriptions/renew" && request.method === "POST") {
    const data = await bodyJson(request);
    const subscriptionId = text(data?.subscription_id, 120);
    const whatsapp = text(data?.whatsapp, 40);
    if (!subscriptionId || !whatsapp) return commercialJson({ ok: false, error: "subscription_and_whatsapp_required" }, 400, origin, env);
    const subscription = await env.DOLARY_DB.prepare(
      "SELECT s.id, s.status, s.ends_at, b.status AS business_status, b.whatsapp, p.name AS plan_name, p.price_iqd, p.enabled AS plan_enabled FROM subscriptions s INNER JOIN businesses b ON b.id = s.business_id INNER JOIN plans p ON p.id = s.plan_id WHERE s.id = ? LIMIT 1"
    ).bind(subscriptionId).first();
    if (!subscription) return commercialJson({ ok: false, error: "subscription_not_found" }, 404, origin, env);
    if (String(subscription.whatsapp || "") !== whatsapp) return commercialJson({ ok: false, error: "renewal_contact_mismatch" }, 403, origin, env);
    if (!["active", "past_due", "expired"].includes(subscription.status)) return commercialJson({ ok: false, error: "subscription_not_renewable" }, 409, origin, env);
    if (!subscription.plan_enabled) return commercialJson({ ok: false, error: "plan_unavailable" }, 400, origin, env);
    await notifyCommercial(env, {
      subscription_id: subscription.id,
      type: "renewal_requested",
      title: "تم تجهيز طلب التجديد",
      body: "تم تسجيل طلب تجديد خطة " + subscription.plan_name + ". أكمل التواصل مع دولاري لإتمام الدفع.",
      dedupe_key: "renewal-request:" + subscription.id + ":" + new Date().toISOString().slice(0, 10)
    });
    return commercialJson({
      ok: true,
      subscription_id: subscription.id,
      status: subscription.status,
      ends_at: subscription.ends_at,
      plan_name: subscription.plan_name,
      amount_iqd: subscription.price_iqd,
      payment: { endpoint: "/api/v1/payments/init", renewal: true }
    }, 200, origin, env);
  }

  if (path === "/api/v1/payments/init" && request.method === "POST") {
    const data = await bodyJson(request);
    const subscriptionId = text(data?.subscription_id, 120);
    const renewal = Boolean(data?.renewal);
    const customerPhone = text(data?.customer_phone, 40);
    const language = ["ar", "en", "ku"].includes(String(data?.language || "")) ? String(data.language) : "ar";
    if (!subscriptionId) return commercialJson({ ok: false, error: "subscription_id_required" }, 400, origin, env);

    const subscription = await env.DOLARY_DB.prepare(
      "SELECT s.id, s.business_id, s.status, b.status AS business_status, p.name AS plan_name, p.price_iqd, p.enabled AS plan_enabled FROM subscriptions s INNER JOIN businesses b ON b.id = s.business_id INNER JOIN plans p ON p.id = s.plan_id WHERE s.id = ? LIMIT 1"
    ).bind(subscriptionId).first();
    if (!subscription) return commercialJson({ ok: false, error: "subscription_not_found" }, 404, origin, env);
    if (renewal ? !["active", "past_due", "expired"].includes(subscription.status) : subscription.status !== "pending") return commercialJson({ ok: false, error: renewal ? "subscription_not_renewable" : "subscription_not_pending" }, 409, origin, env);
    if (subscription.business_status !== "approved") return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);
    if (!subscription.plan_enabled) return commercialJson({ ok: false, error: "plan_unavailable" }, 400, origin, env);
    if (!zainCashConfigured(env)) return commercialJson({ ok: false, error: "payment_provider_not_configured" }, 503, origin, env);

    const existing = await env.DOLARY_DB.prepare(
      "SELECT id, provider_transaction_id, payment_url, status FROM payment_transactions WHERE subscription_id = ? AND status IN ('pending','otp_sent') ORDER BY created_at DESC LIMIT 1"
    ).bind(subscriptionId).first();
    if (existing?.payment_url) {
      return commercialJson({
        ok: true,
        provider: "zaincash",
        transaction_id: existing.provider_transaction_id,
        payment_url: existing.payment_url,
        status: existing.status
      }, 200, origin, env);
    }

    const paymentId = id("payment");
    const externalReferenceId = crypto.randomUUID();
    const orderId = renewal ? "renewal:" + subscriptionId + ":" + crypto.randomUUID() : subscriptionId;
    const now = new Date().toISOString();
    const successUrl = (env.APP_URL || "https://aehamtech.top/dolary/") + "?commercialPayment=success";
    const failureUrl = (env.APP_URL || "https://aehamtech.top/dolary/") + "?commercialPayment=failure";

    await env.DOLARY_DB.prepare(
      "INSERT INTO payment_transactions (id, subscription_id, provider, external_reference_id, order_id, amount_iqd, currency, status, created_at, updated_at) VALUES (?, ?, 'zaincash', ?, ?, ?, 'IQD', 'pending', ?, ?)"
    ).bind(paymentId, subscriptionId, externalReferenceId, orderId, subscription.price_iqd, now, now).run();

    try {
      const gateway = await initZainCashPayment(env, {
        externalReferenceId,
        orderId,
        amountIqd: subscription.price_iqd,
        successUrl,
        failureUrl,
        language,
        serviceType: "subscription",
        customerPhone
      });
      const normalized = normalizeZainCashStatus(gateway.status);
      await env.DOLARY_DB.prepare(
        "UPDATE payment_transactions SET provider_transaction_id = ?, payment_url = ?, status = ?, provider_status = ?, updated_at = ? WHERE id = ?"
      ).bind(gateway.transactionId, gateway.redirectUrl, normalized, gateway.status, new Date().toISOString(), paymentId).run();
      await env.DOLARY_DB.prepare(
        "UPDATE subscriptions SET payment_method = 'zaincash', payment_reference = ?, updated_at = ? WHERE id = ?"
      ).bind(externalReferenceId, new Date().toISOString(), subscriptionId).run();
      return commercialJson({
        ok: true,
        provider: "zaincash",
        transaction_id: gateway.transactionId,
        payment_url: gateway.redirectUrl,
        status: normalized,
        amount_iqd: subscription.price_iqd,
        plan_name: subscription.plan_name
      }, 201, origin, env);
    } catch (error) {
      await env.DOLARY_DB.prepare(
        "UPDATE payment_transactions SET status = 'failed', provider_status = ?, updated_at = ? WHERE id = ?"
      ).bind(String(error?.message || "payment_init_failed").slice(0, 180), new Date().toISOString(), paymentId).run();
      return commercialJson({ ok: false, error: String(error?.message || "payment_init_failed") }, 502, origin, env);
    }
  }

  if (path === "/api/v1/payments/zaincash/inquiry" && request.method === "GET") {
    const transactionId = text(url.searchParams.get("transaction_id"), 120);
    if (!transactionId) return commercialJson({ ok: false, error: "transaction_id_required" }, 400, origin, env);
    if (!zainCashConfigured(env)) return commercialJson({ ok: false, error: "payment_provider_not_configured" }, 503, origin, env);
    const tx = await env.DOLARY_DB.prepare(
      "SELECT id, subscription_id, provider_transaction_id, order_id, status FROM payment_transactions WHERE provider = 'zaincash' AND provider_transaction_id = ? LIMIT 1"
    ).bind(transactionId).first();
    if (!tx) return commercialJson({ ok: false, error: "payment_not_found" }, 404, origin, env);
    try {
      const payload = await inquireZainCashPayment(env, transactionId);
      const rawStatus = payload?.status || payload?.data?.status || payload?.currentStatus || payload?.data?.currentStatus || "PENDING";
      const status = normalizeZainCashStatus(rawStatus);
      const wasSuccess = tx.status === "success";
      const now = new Date().toISOString();
      await env.DOLARY_DB.prepare(
        "UPDATE payment_transactions SET status = ?, provider_status = ?, updated_at = ?, completed_at = CASE WHEN ? = 'success' THEN COALESCE(completed_at, ?) ELSE completed_at END WHERE id = ?"
      ).bind(status, String(rawStatus), now, status, now, tx.id).run();
      if (status === "success" && !wasSuccess) {
        if (String(tx.order_id || "").startsWith("renewal:")) await renewSubscriptionFromPayment(env, tx.subscription_id, now);
        else await activateSubscriptionFromPayment(env, tx.subscription_id, now);
      }
      return commercialJson({ ok: true, status, provider_status: rawStatus, transaction: payload }, 200, origin, env);
    } catch (error) {
      return commercialJson({ ok: false, error: String(error?.message || "payment_inquiry_failed") }, 502, origin, env);
    }
  }

  if (path === "/api/v1/payments/zaincash/webhook" && request.method === "POST") {
    const body = await bodyJson(request);
    const token = text(body?.webhook_token, 20000);
    if (!token) return commercialJson({ ok: false, error: "webhook_token_required" }, 400, origin, env);
    try {
      const payload = await verifyZainCashWebhookToken(env, token);
      const eventId = text(payload?.eventId, 160);
      const data = payload?.data || {};
      const providerTransactionId = text(data.transactionId, 120);
      const externalReferenceId = text(data.merchantReferenceId, 120);
      const rawStatus = text(data.currentStatus, 40) || "PENDING";
      if (!eventId || !providerTransactionId || !externalReferenceId) {
        return commercialJson({ ok: false, error: "invalid_webhook_payload" }, 400, origin, env);
      }

      const tx = await env.DOLARY_DB.prepare(
        "SELECT * FROM payment_transactions WHERE provider = 'zaincash' AND external_reference_id = ? LIMIT 1"
      ).bind(externalReferenceId).first();
      if (!tx) return commercialJson({ ok: true, ignored: true }, 200, origin, env);

      if (tx.last_webhook_event_id === eventId) {
        return commercialJson({ ok: true, duplicate: true }, 200, origin, env);
      }

      const status = normalizeZainCashStatus(rawStatus);
      const now = new Date().toISOString();
      await env.DOLARY_DB.prepare(
        "UPDATE payment_transactions SET provider_transaction_id = ?, status = ?, provider_status = ?, last_webhook_event_id = ?, updated_at = ?, completed_at = CASE WHEN ? = 'success' THEN COALESCE(completed_at, ?) ELSE completed_at END WHERE id = ?"
      ).bind(providerTransactionId, status, rawStatus, eventId, now, status, now, tx.id).run();

      if (status === "success" && tx.status !== "success") {
        if (String(tx.order_id || "").startsWith("renewal:")) await renewSubscriptionFromPayment(env, tx.subscription_id, now);
        else await activateSubscriptionFromPayment(env, tx.subscription_id, now);
      } else if (["failed", "expired", "refunded"].includes(status)) {
        await env.DOLARY_DB.prepare(
          "UPDATE subscriptions SET status = CASE WHEN status = 'active' AND ? = 'refunded' THEN 'past_due' ELSE status END, updated_at = ? WHERE id = ?"
        ).bind(status, now, tx.subscription_id).run();
      }

      return commercialJson({ ok: true, status, event_id: eventId }, 200, origin, env);
    } catch (error) {
      return commercialJson({ ok: false, error: String(error?.message || "invalid_webhook") }, 401, origin, env);
    }
  }

  if (path === "/api/v1/events" && request.method === "POST") {
    const data = await bodyJson(request);
    const events = Array.isArray(data?.events) ? data.events : [data];
    if (!events.length || events.length > 20) {
      return commercialJson({ ok: false, error: "invalid_event_batch" }, 400, origin, env);
    }
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    let accepted = 0;

    for (const event of events) {
      const metric = text(event?.metric, 60);
      if (!metric || !EVENT_METRICS.has(metric)) continue;
      const entityType = text(event?.entity_type, 40) || "";
      const entityId = text(event?.entity_id, 120) || "";
      const province = text(event?.province_slug, 80) || "";
      const eventId = text(event?.event_id, 160) || ("legacy:" + crypto.randomUUID());
      const value = Math.min(Math.max(int(event?.value, 1), 1), 5);
      if (!entityId) continue;

      let valid = false;
      if (["ad_impression", "ad_click", "campaign_view", "campaign_click"].includes(metric) && entityType === "campaign") {
        const campaign = await env.DOLARY_DB.prepare(
          "SELECT c.id FROM ad_campaigns c INNER JOIN businesses b ON b.id = c.business_id AND b.status = 'approved' WHERE c.id = ? AND c.status = 'active' AND c.starts_at <= ? AND c.ends_at > ? AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = c.business_id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ?) LIMIT 1"
        ).bind(entityId, now.toISOString(), now.toISOString(), now.toISOString(), now.toISOString()).first();
        valid = Boolean(campaign);
      } else if (["business_view", "phone_click", "whatsapp_click"].includes(metric) && entityType === "business") {
        const business = await env.DOLARY_DB.prepare(
          "SELECT b.id FROM businesses b WHERE b.id = ? AND b.status = 'approved' AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ?) LIMIT 1"
        ).bind(entityId, now.toISOString(), now.toISOString()).first();
        valid = Boolean(business);
      }
      if (!valid) continue;

      const dedup = await env.DOLARY_DB.prepare(
        "INSERT OR IGNORE INTO analytics_event_dedup (event_id, metric, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(eventId, metric, entityType, entityId, now.toISOString()).run();
      if (!dedup.meta?.changes) continue;

      await env.DOLARY_DB.prepare(
        "INSERT INTO analytics_daily (event_date, metric, entity_type, entity_id, province_slug, value, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(event_date, metric, entity_type, entity_id, province_slug) DO UPDATE SET value = value + excluded.value, updated_at = excluded.updated_at"
      ).bind(date, metric, entityType, entityId, province, value, now.toISOString()).run();
      accepted += 1;
    }

    return commercialJson({ ok: true, accepted }, 202, origin, env);
  }

  if (path === "/api/v1/orders/status" && request.method === "POST") {
    const data = await bodyJson(request);
    const orderId = text(data?.order_id, 120);
    const whatsapp = text(data?.whatsapp, 40);
    if (!orderId || !whatsapp) return commercialJson({ ok: false, error: "order_and_whatsapp_required" }, 400, origin, env);

    const order = await env.DOLARY_DB.prepare(
      "SELECT o.*, r.name AS request_name, r.contact_name, r.province_slug AS request_province, p.name AS plan_name, p.slug AS plan_slug, p.price_iqd, p.billing_period, s.status AS subscription_status, s.starts_at, s.ends_at, s.payment_method, s.payment_reference, s.paid_at, b.name AS business_name, b.slug AS business_slug, b.status AS business_status FROM commercial_orders o LEFT JOIN business_join_requests r ON r.order_id = o.id LEFT JOIN plans p ON p.id = COALESCE(o.requested_plan_id, (SELECT plan_id FROM subscriptions WHERE id = o.subscription_id LIMIT 1)) LEFT JOIN subscriptions s ON s.id = o.subscription_id LEFT JOIN businesses b ON b.id = o.business_id WHERE o.id = ? LIMIT 1"
    ).bind(orderId).first();
    if (!order || normalizeContact(order.whatsapp) !== normalizeContact(whatsapp)) {
      return commercialJson({ ok: false, error: "order_not_found" }, 404, origin, env);
    }

    const notifications = await env.DOLARY_DB.prepare(
      "SELECT id, type, title, body, read_at, created_at FROM commercial_notifications WHERE order_id = ? ORDER BY created_at DESC LIMIT 50"
    ).bind(orderId).all();

    const campaigns = order.business_id ? await env.DOLARY_DB.prepare(
      "SELECT id, name, placement, creative_url, target_province_slug, target_district, starts_at, ends_at, status, created_at, updated_at FROM ad_campaigns WHERE business_id = ? ORDER BY created_at DESC LIMIT 50"
    ).bind(order.business_id).all() : { results: [] };

    return commercialJson({
      ok: true,
      order: {
        id: order.id,
        request_id: order.join_request_id,
        status: order.status,
        business_id: order.business_id,
        subscription_id: order.subscription_id || null,
        business_name: order.business_name || order.request_name || null,
        business_slug: order.business_slug || null,
        province_slug: order.request_province || null,
        plan_name: order.plan_name || null,
        plan_slug: order.plan_slug || null,
        price_iqd: order.price_iqd || null,
        billing_period: order.billing_period || null,
        subscription_status: order.subscription_status || null,
        starts_at: order.starts_at || null,
        ends_at: order.ends_at || null,
        payment_method: order.payment_method || null,
        payment_reference: order.payment_reference || null,
        paid_at: order.paid_at || null,
        updated_at: order.updated_at,
        notifications: notifications.results || [],
        campaigns: campaigns.results || []
      }
    }, 200, origin, env);
  }

  if (path === "/api/v1/orders/notifications/read" && request.method === "POST") {
    const data = await bodyJson(request);
    const orderId = text(data?.order_id, 120);
    const whatsapp = text(data?.whatsapp, 40);
    if (!orderId || !whatsapp) return commercialJson({ ok: false, error: "order_and_whatsapp_required" }, 400, origin, env);
    const order = await env.DOLARY_DB.prepare("SELECT whatsapp FROM commercial_orders WHERE id = ? LIMIT 1").bind(orderId).first();
    if (!order || normalizeContact(order.whatsapp) !== normalizeContact(whatsapp)) return commercialJson({ ok: false, error: "order_not_found" }, 404, origin, env);
    await env.DOLARY_DB.prepare(
      "UPDATE commercial_notifications SET read_at = ? WHERE order_id = ? AND read_at IS NULL"
    ).bind(new Date().toISOString(), orderId).run();
    return commercialJson({ ok: true }, 200, origin, env);
  }

  if (path === "/api/v1/admin/businesses" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const status = text(url.searchParams.get("status"), 30);
    const params = [];
    let sql = "SELECT * FROM businesses";
    if (status && BUSINESS_STATUSES.has(status)) { sql += " WHERE status = ?"; params.push(status); }
    sql += " ORDER BY created_at DESC LIMIT 200";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, businesses: result.results.map(publicBusiness) }, 200, origin, env);
  }

  if (path === "/api/v1/admin/join-requests" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const result = await env.DOLARY_DB.prepare(
      "SELECT r.*, p.name AS requested_plan_name, p.slug AS requested_plan_slug, p.price_iqd AS requested_plan_price_iqd, p.billing_period AS requested_plan_billing_period FROM business_join_requests r LEFT JOIN plans p ON p.id = r.requested_plan_id ORDER BY r.created_at DESC LIMIT 200"
    ).all();
    return commercialJson({ ok: true, requests: result.results }, 200, origin, env);
  }

  const adminBusiness = path.match(/^\/api\/v1\/admin\/businesses\/([^/]+)$/);
  if (adminBusiness && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const current = await env.DOLARY_DB.prepare("SELECT * FROM businesses WHERE id = ? LIMIT 1").bind(adminBusiness[1]).first();
    if (!current) return commercialJson({ ok: false, error: "business_not_found" }, 404, origin, env);
    const status = data?.status == null ? current.status : text(data.status, 30);
    const type = data?.type == null ? current.type : text(data.type, 30);
    if (!BUSINESS_STATUSES.has(status) || !BUSINESS_TYPES.has(type)) return commercialJson({ ok: false, error: "invalid_business" }, 400, origin, env);
    const name = data?.name == null ? current.name : text(data.name, 120);
    const province = data?.province_slug == null ? current.province_slug : text(data.province_slug, 80);
    if (!name || !province) return commercialJson({ ok: false, error: "invalid_business" }, 400, origin, env);
    const now = new Date().toISOString();
    await env.DOLARY_DB.prepare(
      "UPDATE businesses SET name = ?, type = ?, province_slug = ?, district = ?, address = ?, phone = ?, whatsapp = ?, description = ?, logo_url = ?, verified = ?, status = ?, updated_at = ? WHERE id = ?"
    ).bind(
      name, type, province,
      data?.district == null ? current.district : text(data.district, 120),
      data?.address == null ? current.address : text(data.address, 300),
      data?.phone == null ? current.phone : text(data.phone, 40),
      data?.whatsapp == null ? current.whatsapp : text(data.whatsapp, 40),
      data?.description == null ? current.description : text(data.description, 500),
      data?.logo_url == null ? current.logo_url : text(data.logo_url, 500),
      data?.verified == null ? current.verified : (data.verified ? 1 : 0),
      status, now, adminBusiness[1]
    ).run();
    if (status !== current.status) {
      const title = status === "suspended" ? "تم تعليق النشاط التجاري" : status === "approved" ? "تم اعتماد النشاط التجاري" : "تم تحديث حالة النشاط التجاري";
      await notifyBusiness(env, adminBusiness[1], {
        type: "business_status_changed",
        title,
        body: "تم تحديث حالة نشاطك التجاري من لوحة إدارة دولاري.",
        dedupe_key: "business-status:" + adminBusiness[1] + ":" + status + ":" + now.slice(0, 19),
        created_at: now
      });
    }
    await audit(env, "admin", "business_updated", "business", adminBusiness[1], { status, verified: Boolean(data?.verified ?? current.verified) });
    const updated = await env.DOLARY_DB.prepare("SELECT * FROM businesses WHERE id = ? LIMIT 1").bind(adminBusiness[1]).first();
    return commercialJson({ ok: true, business: publicBusiness(updated) }, 200, origin, env);
  }

  const approval = path.match(/^\/api\/v1\/admin\/businesses\/([^/]+)\/status$/);
  if (approval && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const status = text(data?.status, 30);
    if (!BUSINESS_STATUSES.has(status)) return commercialJson({ ok: false, error: "invalid_status" }, 400, origin, env);
    const now = new Date().toISOString();
    const result = await env.DOLARY_DB.prepare(
      "UPDATE businesses SET status = ?, verified = CASE WHEN ? = 'approved' THEN verified ELSE 0 END, updated_at = ? WHERE id = ?"
    ).bind(status, status, now, approval[1]).run();
    if (!result.meta?.changes) return commercialJson({ ok: false, error: "business_not_found" }, 404, origin, env);
    await audit(env, "admin", "business_status_changed", "business", approval[1], { status });
    return commercialJson({ ok: true, status }, 200, origin, env);
  }

  const joinApproval = path.match(/^\/api\/v1\/admin\/join-requests\/([^/]+)\/status$/);
  if (joinApproval && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const status = text(data?.status, 30);
    if (!["approved", "rejected"].includes(status)) {
      return commercialJson({ ok: false, error: "invalid_join_status" }, 400, origin, env);
    }
    const joinRequest = await env.DOLARY_DB.prepare(
      "SELECT * FROM business_join_requests WHERE id = ? LIMIT 1"
    ).bind(joinApproval[1]).first();
    if (!joinRequest) return commercialJson({ ok: false, error: "join_request_not_found" }, 404, origin, env);
    if (joinRequest.status !== "pending") {
      return commercialJson({ ok: false, error: "join_request_already_processed" }, 409, origin, env);
    }

    const now = new Date().toISOString();
    let businessId = null;
    let slug = null;
    let subscriptionId = null;
    if (status === "approved") {
      const requestedPlan = joinRequest.requested_plan_id
        ? await env.DOLARY_DB.prepare("SELECT id, enabled FROM plans WHERE id = ? LIMIT 1").bind(joinRequest.requested_plan_id).first()
        : null;
      if (!requestedPlan || !requestedPlan.enabled) {
        return commercialJson({ ok: false, error: "plan_unavailable" }, 400, origin, env);
      }

      businessId = id("business");
      slug = (slugify(joinRequest.name) || businessId) + "-" + crypto.randomUUID().slice(0, 8);
      await env.DOLARY_DB.prepare(
        "INSERT INTO businesses (id, slug, name, type, province_slug, district, address, phone, whatsapp, verified, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'approved', ?, ?)"
      ).bind(
        businessId, slug, joinRequest.name, joinRequest.type, joinRequest.province_slug,
        joinRequest.district, joinRequest.address, joinRequest.phone, joinRequest.whatsapp, now, now
      ).run();

      subscriptionId = id("subscription");
      await env.DOLARY_DB.prepare(
        "INSERT INTO subscriptions (id, business_id, plan_id, status, starts_at, ends_at, payment_method, payment_reference, paid_at, activated_at, cancelled_at, created_at, updated_at) VALUES (?, ?, ?, 'pending', NULL, NULL, 'whatsapp', NULL, NULL, NULL, NULL, ?, ?)"
      ).bind(subscriptionId, businessId, requestedPlan.id, now, now).run();
    }

    if (status === "rejected") {
      await env.DOLARY_DB.prepare(
        "UPDATE commercial_orders SET status = 'rejected', updated_at = ? WHERE id = ?"
      ).bind(now, joinRequest.order_id).run();
      await env.DOLARY_DB.prepare(
        "DELETE FROM business_join_requests WHERE id = ? AND status = 'pending'"
      ).bind(joinApproval[1]).run();
      await notifyCommercial(env, {
        order_id: joinRequest.order_id,
        type: "order_rejected",
        title: "تم رفض طلب الإعلان",
        body: "تعذر قبول طلب الإعلان حالياً. يمكنك التواصل مع دولاري عبر واتساب لمعرفة التفاصيل.",
        dedupe_key: "order-rejected:" + joinApproval[1],
        created_at: now
      });
    } else {
      await env.DOLARY_DB.prepare(
        "UPDATE business_join_requests SET status = 'approved', business_id = ?, updated_at = ? WHERE id = ?"
      ).bind(businessId, now, joinApproval[1]).run();
      await env.DOLARY_DB.prepare(
        "UPDATE commercial_orders SET status = 'awaiting_payment', business_id = ?, subscription_id = ?, updated_at = ? WHERE id = ?"
      ).bind(businessId, subscriptionId, now, joinRequest.order_id).run();
      await notifyCommercial(env, {
        order_id: joinRequest.order_id,
        business_id: businessId,
        subscription_id: subscriptionId,
        type: "order_approved",
        title: "تمت الموافقة على طلبك",
        body: "تمت الموافقة على طلب الإعلان. الاشتراك الآن بانتظار إكمال الدفع والتفعيل.",
        dedupe_key: "order-approved:" + joinApproval[1],
        created_at: now
      });
    }
    await audit(env, "admin", "join_request_status_changed", "business_join_request", joinApproval[1], {
      status, business_id: businessId, subscription_id: subscriptionId, payment_method: "whatsapp"
    });
    return commercialJson({ ok: true, status, business_id: businessId, slug, subscription_id: subscriptionId, order_id: joinRequest.order_id || null }, 200, origin, env);
  }

  if (path === "/api/v1/admin/subscriptions" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const status = text(url.searchParams.get("status"), 30);
    const params = [];
    let sql = "SELECT s.*, b.name AS business_name, b.slug AS business_slug, p.name AS plan_name, p.slug AS plan_slug, p.price_iqd FROM subscriptions s INNER JOIN businesses b ON b.id = s.business_id INNER JOIN plans p ON p.id = s.plan_id";
    if (status && ["pending", "active", "past_due", "cancelled", "expired"].includes(status)) {
      sql += " WHERE s.status = ?";
      params.push(status);
    }
    sql += " ORDER BY s.created_at DESC LIMIT 300";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, subscriptions: result.results }, 200, origin, env);
  }

  if (path === "/api/v1/admin/subscriptions" && request.method === "POST") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const businessId = text(data?.business_id, 120);
    const planId = text(data?.plan_id, 120);
    if (!businessId || !planId) return commercialJson({ ok: false, error: "business_and_plan_required" }, 400, origin, env);

    const business = await env.DOLARY_DB.prepare(
      "SELECT id, status FROM businesses WHERE id = ? LIMIT 1"
    ).bind(businessId).first();
    if (!business || business.status !== "approved") return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);

    const plan = await env.DOLARY_DB.prepare(
      "SELECT id, slug, enabled, billing_period FROM plans WHERE id = ? LIMIT 1"
    ).bind(planId).first();
    if (!plan || !plan.enabled) return commercialJson({ ok: false, error: "plan_unavailable" }, 400, origin, env);

    const subscriptionId = id("subscription");
    const now = new Date().toISOString();
    const paymentMethod = text(data.payment_method, 40);
    const paymentReference = text(data.payment_reference, 160);
    await env.DOLARY_DB.prepare(
      "INSERT INTO subscriptions (id, business_id, plan_id, status, starts_at, ends_at, payment_method, payment_reference, paid_at, activated_at, cancelled_at, created_at, updated_at) VALUES (?, ?, ?, 'pending', NULL, NULL, ?, ?, NULL, NULL, NULL, ?, ?)"
    ).bind(subscriptionId, businessId, planId, paymentMethod, paymentReference, now, now).run();

    await audit(env, "admin", "subscription_created", "subscription", subscriptionId, {
      business_id: businessId,
      plan_id: planId,
      payment_method: paymentMethod,
      payment_reference: paymentReference
    });
    return commercialJson({ ok: true, id: subscriptionId, status: "pending" }, 201, origin, env);
  }

  const subscriptionStatus = path.match(/^\/api\/v1\/admin\/subscriptions\/([^/]+)\/status$/);
  if (subscriptionStatus && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const status = text(data?.status, 30);
    if (!["pending", "active", "past_due", "cancelled", "expired"].includes(status)) {
      return commercialJson({ ok: false, error: "invalid_subscription_status" }, 400, origin, env);
    }

    const subscription = await env.DOLARY_DB.prepare(
      "SELECT s.*, b.status AS business_status, p.enabled AS plan_enabled, p.billing_period FROM subscriptions s INNER JOIN businesses b ON b.id = s.business_id INNER JOIN plans p ON p.id = s.plan_id WHERE s.id = ? LIMIT 1"
    ).bind(subscriptionStatus[1]).first();
    if (!subscription) return commercialJson({ ok: false, error: "subscription_not_found" }, 404, origin, env);
    if (!subscription.plan_enabled) return commercialJson({ ok: false, error: "plan_unavailable" }, 400, origin, env);
    if (status === "active" && subscription.business_status !== "approved") {
      return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);
    }

    if (status === "active") {
      const existing = await env.DOLARY_DB.prepare(
        "SELECT id FROM subscriptions WHERE business_id = ? AND status = 'active' AND id <> ? AND ends_at > ? LIMIT 1"
      ).bind(subscription.business_id, subscriptionStatus[1], new Date().toISOString()).first();
      if (existing) return commercialJson({ ok: false, error: "active_subscription_exists" }, 409, origin, env);
    }

    const nowDate = new Date();
    let startsAt = text(data.starts_at, 40);
    let endsAt = text(data.ends_at, 40);
    if (status === "active") {
      startsAt = startsAt || nowDate.toISOString();
      if (!endsAt) {
        const end = new Date(nowDate);
        if (subscription.billing_period === "yearly") end.setUTCFullYear(end.getUTCFullYear() + 1);
        else end.setUTCMonth(end.getUTCMonth() + 1);
        endsAt = end.toISOString();
      }
      if (new Date(endsAt) <= new Date(startsAt)) {
        return commercialJson({ ok: false, error: "invalid_subscription_window" }, 400, origin, env);
      }
    }

    const paymentMethod = text(data.payment_method, 40) || subscription.payment_method || null;
    const paymentReference = text(data.payment_reference, 160) || subscription.payment_reference || null;
    const now = nowDate.toISOString();
    const paidAt = status === "active" ? (text(data.paid_at, 40) || subscription.paid_at || now) : subscription.paid_at;
    const activatedAt = status === "active" ? (subscription.activated_at || now) : subscription.activated_at;
    const cancelledAt = status === "cancelled" ? now : subscription.cancelled_at;

    await env.DOLARY_DB.prepare(
      "UPDATE subscriptions SET status = ?, starts_at = ?, ends_at = ?, payment_method = ?, payment_reference = ?, paid_at = ?, activated_at = ?, cancelled_at = ?, updated_at = ? WHERE id = ?"
    ).bind(status, startsAt, endsAt, paymentMethod, paymentReference, paidAt, activatedAt, cancelledAt, now, subscriptionStatus[1]).run();
    if (status === "active") {
      await env.DOLARY_DB.prepare(
        "UPDATE businesses SET status = 'approved', updated_at = ? WHERE id = ?"
      ).bind(now, subscription.business_id).run();
    }

    const orderStatus = status === "active" ? "active" : status === "expired" ? "expired" : status === "past_due" ? "past_due" : status === "cancelled" ? "cancelled" : status === "pending" ? "awaiting_payment" : null;
    if (orderStatus) await updateCommercialOrder(env, subscriptionStatus[1], orderStatus);

    if (status === "active") {
      await notifyBusiness(env, subscription.business_id, {
        subscription_id: subscriptionStatus[1],
        type: "subscription_activated",
        title: "تم تفعيل اشتراكك",
        body: "تم تفعيل اشتراكك بنجاح. يمكنك الآن تشغيل حملتك الإعلانية.",
        dedupe_key: "admin-subscription-active:" + subscriptionStatus[1] + ":" + now.slice(0, 13),
        created_at: now
      });
    } else if (status === "cancelled") {
      await notifyBusiness(env, subscription.business_id, {
        subscription_id: subscriptionStatus[1],
        type: "subscription_cancelled",
        title: "تم إلغاء الاشتراك",
        body: "تم إلغاء اشتراكك التجاري من لوحة الإدارة.",
        dedupe_key: "subscription-cancelled:" + subscriptionStatus[1] + ":" + now.slice(0, 13),
        created_at: now
      });
    }

    await audit(env, "admin", "subscription_status_changed", "subscription", subscriptionStatus[1], {
      status,
      starts_at: startsAt,
      ends_at: endsAt,
      payment_method: paymentMethod,
      payment_reference: paymentReference
    });
    return commercialJson({ ok: true, status, starts_at: startsAt, ends_at: endsAt }, 200, origin, env);
  }

  if (path === "/api/v1/admin/campaigns" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const status = text(url.searchParams.get("status"), 30);
    const params = [];
    let sql = "SELECT * FROM ad_campaigns";
    if (status && ["draft", "scheduled", "active", "paused", "completed", "cancelled"].includes(status)) {
      sql += " WHERE status = ?";
      params.push(status);
    }
    sql += " ORDER BY created_at DESC LIMIT 200";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, campaigns: result.results }, 200, origin, env);
  }

  const campaignEdit = path.match(/^\/api\/v1\/admin\/campaigns\/([^/]+)$/);
  if (campaignEdit && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const current = await env.DOLARY_DB.prepare(
      "SELECT * FROM ad_campaigns WHERE id = ? LIMIT 1"
    ).bind(campaignEdit[1]).first();
    if (!current) return commercialJson({ ok: false, error: "campaign_not_found" }, 404, origin, env);
    if (["completed", "cancelled"].includes(current.status)) {
      return commercialJson({ ok: false, error: "campaign_not_editable" }, 409, origin, env);
    }

    const contentType = request.headers.get("Content-Type") || "";
    let data = {};
    let creativeFile = null;
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      const form = await request.formData();
      for (const [key, value] of form.entries()) {
        if (key === "creative_file" && value && typeof value === "object" && typeof value.arrayBuffer === "function") creativeFile = value;
        else if (typeof value === "string") data[key] = value;
      }
    } else {
      data = await bodyJson(request);
    }

    const name = data?.name == null ? current.name : text(data.name, 160);
    const placement = text(data?.placement, 40) || current.placement;
    const startsAt = text(data?.starts_at, 40) || current.starts_at;
    const endsAt = text(data?.ends_at, 40) || current.ends_at;
    const targetProvince = data?.target_province_slug == null ? current.target_province_slug : text(data.target_province_slug, 80);
    const targetDistrict = data?.target_district == null ? current.target_district : text(data.target_district, 120);
    if (!name || !AD_PLACEMENTS.has(placement) || new Date(endsAt) <= new Date(startsAt)) {
      return commercialJson({ ok: false, error: "invalid_campaign" }, 400, origin, env);
    }

    const nowDate = new Date();
    const now = nowDate.toISOString();
    if (new Date(endsAt) <= nowDate) return commercialJson({ ok: false, error: "campaign_end_in_past" }, 400, origin, env);

    const business = await env.DOLARY_DB.prepare(
      "SELECT id, status FROM businesses WHERE id = ? LIMIT 1"
    ).bind(current.business_id).first();
    if (!business || business.status !== "approved") return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);

    const activeSubscription = await env.DOLARY_DB.prepare(
      "SELECT s.id, p.slug AS plan_slug, p.placement_limit FROM subscriptions s INNER JOIN plans p ON p.id = s.plan_id WHERE s.business_id = ? AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ? AND p.enabled = 1 ORDER BY s.ends_at DESC LIMIT 1"
    ).bind(current.business_id, now, now).first();
    if (!activeSubscription) return commercialJson({ ok: false, error: "subscription_required" }, 400, origin, env);

    const requestedPlacements = [...new Set([placement])];
    const occupiedRows = await env.DOLARY_DB.prepare(
      "SELECT DISTINCT placement FROM ad_campaigns WHERE business_id = ? AND id <> ? AND status IN ('scheduled','active','paused') AND ends_at > ?"
    ).bind(current.business_id, current.id, now).all();
    const occupiedPlacements = new Set((occupiedRows.results || []).map(row => row.placement).filter(Boolean));
    const placementLimit = Number(activeSubscription.placement_limit || 1);
    const totalPlacements = new Set([...occupiedPlacements, ...requestedPlacements]).size;
    if (totalPlacements > placementLimit) {
      return commercialJson({ ok: false, error: "plan_placement_limit", max_placements: placementLimit, current_placements: occupiedPlacements.size, plan: activeSubscription.plan_slug }, 400, origin, env);
    }

    let creativeUrl = current.creative_url;
    let destinationUrl = data?.destination_url == null ? (current.destination_url || null) : text(data.destination_url, 2000);
    if (destinationUrl && !/^https?:\/\/[^\s]+$/i.test(destinationUrl)) {
      return commercialJson({ ok: false, error: "invalid_destination_url" }, 400, origin, env);
    }
    let storedAssetKey = null;
    if (creativeFile && creativeFile.size) {
      if (!env.COMMERCIAL_AD_ASSETS) return commercialJson({ ok: false, error: "ad_asset_storage_unavailable" }, 503, origin, env);
      if (creativeFile.size > COMMERCIAL_AD_ASSET_MAX_BYTES) return commercialJson({ ok: false, error: "ad_image_too_large", max_bytes: COMMERCIAL_AD_ASSET_MAX_BYTES }, 400, origin, env);
      const extension = COMMERCIAL_AD_ASSET_TYPES.get(String(creativeFile.type || "").toLowerCase());
      if (!extension) return commercialJson({ ok: false, error: "unsupported_ad_image_type" }, 400, origin, env);
      const assetId = crypto.randomUUID();
      storedAssetKey = "ads/" + assetId + "." + extension;
      await env.COMMERCIAL_AD_ASSETS.put(storedAssetKey, await creativeFile.arrayBuffer(), {expirationTtl: 60 * 60 * 24 * 400});
      const assetUrl = new URL(request.url);
      assetUrl.pathname = "/api/v1/ad-assets/" + assetId + "." + extension;
      assetUrl.search = "";
      creativeUrl = assetUrl.toString();
    } else if (data?.creative_url != null) {
      const nextUrl = String(data.creative_url || "").trim();
      if (nextUrl && !/^https?:\/\/.+/i.test(nextUrl)) return commercialJson({ ok: false, error: "invalid_creative_url" }, 400, origin, env);
      creativeUrl = nextUrl || null;
    }

    let nextStatus = current.status;
    if (["scheduled", "active"].includes(current.status)) nextStatus = new Date(startsAt) <= nowDate ? "active" : "scheduled";

    await env.DOLARY_DB.prepare(
      "UPDATE ad_campaigns SET name = ?, placement = ?, creative_url = ?, destination_url = ?, target_province_slug = ?, target_district = ?, target_platform = 'all', starts_at = ?, ends_at = ?, status = ?, updated_at = ? WHERE id = ?"
    ).bind(name, placement, creativeUrl, destinationUrl, targetProvince, targetDistrict, startsAt, endsAt, nextStatus, now, current.id).run();

    await audit(env, "admin", "campaign_updated", "campaign", current.id, {
      placement,
      target_province_slug: targetProvince,
      target_district: targetDistrict,
      starts_at: startsAt,
      ends_at: endsAt,
      has_creative_upload: Boolean(storedAssetKey)
    });

    await notifyBusiness(env, current.business_id, {
      campaign_id: current.id,
      type: "campaign_updated",
      title: "تم تحديث حملتك",
      body: "تم تحديث بيانات حملتك الإعلانية ومواعيدها وموضع ظهورها من لوحة دولاري.",
      dedupe_key: "campaign-updated:" + current.id + ":" + now.slice(0, 19),
      created_at: now
    });

    return commercialJson({ ok: true, id: current.id, status: nextStatus, creative_url: creativeUrl, placement }, 200, origin, env);
  }

  const campaignStatus = path.match(/^\/api\/v1\/admin\/campaigns\/([^/]+)\/status$/);
  if (campaignStatus && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const status = text(data?.status, 30);
    if (!["draft", "scheduled", "active", "paused", "completed", "cancelled"].includes(status)) {
      return commercialJson({ ok: false, error: "invalid_campaign_status" }, 400, origin, env);
    }
    if (status === "active") {
      const eligibility = await env.DOLARY_DB.prepare(
        "SELECT c.business_id, b.status AS business_status, EXISTS(SELECT 1 FROM subscriptions s WHERE s.business_id = c.business_id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ?) AS has_active_subscription FROM ad_campaigns c INNER JOIN businesses b ON b.id = c.business_id WHERE c.id = ? LIMIT 1"
      ).bind(new Date().toISOString(), new Date().toISOString(), campaignStatus[1]).first();
      if (!eligibility) return commercialJson({ ok: false, error: "campaign_not_found" }, 404, origin, env);
      if (eligibility.business_status !== "approved") return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);
      if (!eligibility.has_active_subscription) return commercialJson({ ok: false, error: "subscription_required" }, 400, origin, env);
    }
    const now = new Date().toISOString();
    const result = await env.DOLARY_DB.prepare(
      "UPDATE ad_campaigns SET status = ?, updated_at = ? WHERE id = ?"
    ).bind(status, now, campaignStatus[1]).run();
    if (!result.meta?.changes) return commercialJson({ ok: false, error: "campaign_not_found" }, 404, origin, env);
    const campaignRow = await env.DOLARY_DB.prepare("SELECT business_id FROM ad_campaigns WHERE id = ? LIMIT 1").bind(campaignStatus[1]).first();
    if (campaignRow?.business_id) {
      const statusText = ({active:"تم نشر الحملة",paused:"تم إيقاف الحملة مؤقتاً",completed:"تم إنهاء الحملة",cancelled:"تم إلغاء الحملة",scheduled:"تمت جدولة الحملة",draft:"تم تحويل الحملة إلى مسودة"})[status] || "تم تحديث حالة الحملة";
      await notifyBusiness(env, campaignRow.business_id, {
        campaign_id: campaignStatus[1],
        type: "campaign_status_changed",
        title: statusText,
        body: "تم تحديث حالة الحملة الإعلانية من لوحة إدارة دولاري.",
        dedupe_key: "campaign-status:" + campaignStatus[1] + ":" + status + ":" + now.slice(0, 19),
        created_at: now
      });
    }
    await audit(env, "admin", "campaign_status_changed", "campaign", campaignStatus[1], { status });
    return commercialJson({ ok: true, status }, 200, origin, env);
  }

  if (path === "/api/v1/admin/plans" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const result = await env.DOLARY_DB.prepare(
      "SELECT id, slug, name, price_iqd, billing_period, features_json, enabled, sort_order, placement_limit, created_at, updated_at FROM plans ORDER BY sort_order ASC, price_iqd ASC"
    ).all();
    return commercialJson({ ok: true, plans: result.results.map(publicPlan) }, 200, origin, env);
  }

  const adminPlan = path.match(/^\/api\/v1\/admin\/plans\/([^/]+)$/);
  if (adminPlan && request.method === "PATCH") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const data = await bodyJson(request);
    const current = await env.DOLARY_DB.prepare("SELECT * FROM plans WHERE id = ? LIMIT 1").bind(adminPlan[1]).first();
    if (!current) return commercialJson({ ok: false, error: "plan_not_found" }, 404, origin, env);
    const price = data?.price_iqd == null ? current.price_iqd : int(data.price_iqd, -1);
    const name = data?.name == null ? current.name : text(data.name, 120);
    const billing = data?.billing_period == null ? current.billing_period : text(data.billing_period, 20);
    const enabled = data?.enabled == null ? current.enabled : (data.enabled ? 1 : 0);
    const sortOrder = data?.sort_order == null ? current.sort_order : int(data.sort_order, current.sort_order);
    const placementLimit = data?.placement_limit == null ? Number(current.placement_limit || 1) : int(data.placement_limit, 1);
    let features = current.features_json;
    if (Array.isArray(data?.features)) features = JSON.stringify(data.features.map(value => text(value, 300)).filter(Boolean).slice(0, 20));
    if (!name || price < 0 || placementLimit < 1 || placementLimit > 50 || !["monthly", "yearly"].includes(billing)) {
      return commercialJson({ ok: false, error: "invalid_plan" }, 400, origin, env);
    }
    const now = new Date().toISOString();
    await env.DOLARY_DB.prepare(
      "UPDATE plans SET name = ?, price_iqd = ?, billing_period = ?, features_json = ?, enabled = ?, sort_order = ?, placement_limit = ?, updated_at = ? WHERE id = ?"
    ).bind(name, price, billing, features, enabled, sortOrder, placementLimit, now, adminPlan[1]).run();
    await audit(env, "admin", "plan_updated", "plan", adminPlan[1], { price_iqd: price, billing_period: billing, enabled: Boolean(enabled) });
    const updated = await env.DOLARY_DB.prepare("SELECT * FROM plans WHERE id = ? LIMIT 1").bind(adminPlan[1]).first();
    return commercialJson({ ok: true, plan: publicPlan(updated) }, 200, origin, env);
  }

  if (path === "/api/v1/admin/finance" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const days = Math.min(Math.max(int(url.searchParams.get("days"), 30), 1), 365);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const summary = await env.DOLARY_DB.prepare(
      "SELECT COUNT(*) AS transactions, COALESCE(SUM(CASE WHEN status = 'success' THEN amount_iqd ELSE 0 END), 0) AS revenue_iqd, COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successful_payments, COALESCE(SUM(CASE WHEN status IN ('pending','otp_sent') THEN 1 ELSE 0 END), 0) AS pending_payments, COALESCE(SUM(CASE WHEN status IN ('failed','expired','cancelled') THEN 1 ELSE 0 END), 0) AS failed_payments FROM payment_transactions WHERE created_at >= ?"
    ).bind(since).first();
    const byPlan = await env.DOLARY_DB.prepare(
      "SELECT p.id, p.slug, p.name, COUNT(t.id) AS payments, COALESCE(SUM(CASE WHEN t.status = 'success' THEN t.amount_iqd ELSE 0 END), 0) AS revenue_iqd FROM payment_transactions t INNER JOIN subscriptions s ON s.id = t.subscription_id INNER JOIN plans p ON p.id = s.plan_id WHERE t.created_at >= ? GROUP BY p.id, p.slug, p.name ORDER BY revenue_iqd DESC"
    ).bind(since).all();
    const byProvider = await env.DOLARY_DB.prepare(
      "SELECT provider, COUNT(*) AS transactions, COALESCE(SUM(CASE WHEN status = 'success' THEN amount_iqd ELSE 0 END), 0) AS revenue_iqd FROM payment_transactions WHERE created_at >= ? GROUP BY provider ORDER BY revenue_iqd DESC"
    ).bind(since).all();
    return commercialJson({ ok: true, days, summary, by_plan: byPlan.results, by_provider: byProvider.results }, 200, origin, env);
  }

  if (path === "/api/v1/admin/reports/campaigns" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const days = Math.min(Math.max(int(url.searchParams.get("days"), 30), 1), 365);
    const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
    const businessId = text(url.searchParams.get("business_id"), 120);
    const province = text(url.searchParams.get("province"), 80);
    const campaignId = text(url.searchParams.get("campaign_id"), 120);

    const campaignParams = [since];
    let campaignSql = "SELECT c.id, c.business_id, b.name AS business_name, b.province_slug, c.name, c.placement, c.target_province_slug, c.target_district, c.starts_at, c.ends_at, c.status, COALESCE(SUM(CASE WHEN a.metric = 'ad_impression' THEN a.value ELSE 0 END),0) AS impressions, COALESCE(SUM(CASE WHEN a.metric = 'ad_click' THEN a.value ELSE 0 END),0) AS clicks FROM ad_campaigns c INNER JOIN businesses b ON b.id = c.business_id LEFT JOIN analytics_daily a ON a.entity_type = 'campaign' AND a.entity_id = c.id AND a.event_date >= ? WHERE 1 = 1";
    if (businessId) { campaignSql += " AND c.business_id = ?"; campaignParams.push(businessId); }
    if (province) { campaignSql += " AND (b.province_slug = ? OR c.target_province_slug = ?)"; campaignParams.push(province, province); }
    if (campaignId) { campaignSql += " AND c.id = ?"; campaignParams.push(campaignId); }
    campaignSql += " GROUP BY c.id, c.business_id, b.name, b.province_slug, c.name, c.placement, c.target_province_slug, c.target_district, c.starts_at, c.ends_at, c.status ORDER BY impressions DESC LIMIT 500";
    const campaignRows = await env.DOLARY_DB.prepare(campaignSql).bind(...campaignParams).all();

    const campaigns = (campaignRows.results || []).map(row => ({
      ...row,
      ctr: Number(row.impressions) > 0 ? Number((Number(row.clicks) / Number(row.impressions) * 100).toFixed(2)) : 0
    }));

    const businessParams = [since];
    let businessSql = "SELECT b.id, b.name, b.province_slug, COALESCE(SUM(CASE WHEN a.metric = 'business_view' THEN a.value ELSE 0 END),0) AS business_views, COALESCE(SUM(CASE WHEN a.metric = 'phone_click' THEN a.value ELSE 0 END),0) AS phone_clicks, COALESCE(SUM(CASE WHEN a.metric = 'whatsapp_click' THEN a.value ELSE 0 END),0) AS whatsapp_clicks FROM businesses b LEFT JOIN analytics_daily a ON a.entity_type = 'business' AND a.entity_id = b.id AND a.event_date >= ? WHERE 1 = 1";
    if (businessId) { businessSql += " AND b.id = ?"; businessParams.push(businessId); }
    if (province) { businessSql += " AND b.province_slug = ?"; businessParams.push(province); }
    businessSql += " GROUP BY b.id, b.name, b.province_slug ORDER BY business_views DESC LIMIT 200";
    const businessRows = await env.DOLARY_DB.prepare(businessSql).bind(...businessParams).all();

    const placementRows = await env.DOLARY_DB.prepare(
      "SELECT c.placement, COALESCE(SUM(CASE WHEN a.metric = 'ad_impression' THEN a.value ELSE 0 END),0) AS impressions, COALESCE(SUM(CASE WHEN a.metric = 'ad_click' THEN a.value ELSE 0 END),0) AS clicks FROM ad_campaigns c LEFT JOIN analytics_daily a ON a.entity_type = 'campaign' AND a.entity_id = c.id AND a.event_date >= ? GROUP BY c.placement ORDER BY impressions DESC LIMIT 20"
    ).bind(since).all();

    const provinceRows = await env.DOLARY_DB.prepare(
      "SELECT province_slug, COALESCE(SUM(CASE WHEN metric = 'ad_impression' THEN value ELSE 0 END),0) AS impressions, COALESCE(SUM(CASE WHEN metric = 'ad_click' THEN value ELSE 0 END),0) AS clicks FROM analytics_daily WHERE event_date >= ? AND entity_type = 'campaign' GROUP BY province_slug ORDER BY impressions DESC LIMIT 20"
    ).bind(since).all();

    const totals = campaigns.reduce((acc, row) => {
      acc.impressions += Number(row.impressions || 0);
      acc.clicks += Number(row.clicks || 0);
      return acc;
    }, { impressions: 0, clicks: 0 });
    totals.ctr = totals.impressions > 0 ? Number((totals.clicks / totals.impressions * 100).toFixed(2)) : 0;

    return commercialJson({
      ok: true,
      days,
      since,
      totals,
      campaigns,
      business_engagement: businessRows.results || [],
      by_placement: placementRows.results || [],
      by_province: provinceRows.results || []
    }, 200, origin, env);
  }

  if (path === "/api/v1/admin/analytics" && request.method === "GET") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    const metric = text(url.searchParams.get("metric"), 60);
    const province = text(url.searchParams.get("province"), 80);
    const params = [];
    let sql = "SELECT event_date, metric, entity_type, entity_id, province_slug, value FROM analytics_daily WHERE 1 = 1";
    if (metric && EVENT_METRICS.has(metric)) { sql += " AND metric = ?"; params.push(metric); }
    if (province) { sql += " AND province_slug = ?"; params.push(province); }
    sql += " ORDER BY event_date DESC LIMIT 500";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, analytics: result.results }, 200, origin, env);
  }

  const campaign = path.match(/^\/api\/v1\/admin\/campaigns(?:\/([^/]+))?$/);
  if (campaign && request.method === "POST") {
    if (!adminAuthorized(request, env)) return commercialJson({ ok: false, error: "admin_not_authorized" }, 401, origin, env);

    const contentType = request.headers.get("Content-Type") || "";
    let data = {};
    let creativeFile = null;

    if (contentType.toLowerCase().includes("multipart/form-data")) {
      try {
        const form = await request.formData();
        for (const [key, value] of form.entries()) {
          if (key === "creative_file" && value && typeof value === "object" && typeof value.arrayBuffer === "function") {
            creativeFile = value;
          } else if (typeof value === "string") {
            data[key] = value;
          }
        }
      } catch (_) {
        return commercialJson({ ok: false, error: "invalid_form_data" }, 400, origin, env);
      }
    } else {
      data = await bodyJson(request);
    }

    const name = text(data?.name, 160);
    const startsAt = text(data?.starts_at, 40);
    const endsAt = text(data?.ends_at, 40);
    const campaignStartDate = new Date(startsAt);
    const campaignEndDate = new Date(endsAt);
    if (!name || !startsAt || !endsAt || !Number.isFinite(campaignStartDate.getTime()) || !Number.isFinite(campaignEndDate.getTime()) || campaignEndDate <= campaignStartDate) {
      return commercialJson({ ok: false, error: "invalid_campaign" }, 400, origin, env);
    }

    let placements = [];
    if (Array.isArray(data?.placements)) placements = data.placements;
    else if (typeof data?.placements === "string") {
      try { placements = JSON.parse(data.placements); } catch (_) { placements = data.placements.split(","); }
    }
    if (!placements.length && data?.placement) placements = [data.placement];
    placements = [...new Set(placements.map(value => text(value, 40)).filter(value => value && AD_PLACEMENTS.has(value)))];
    if (!placements.length) return commercialJson({ ok: false, error: "placement_required" }, 400, origin, env);

    const businessId = text(data?.business_id, 120);
    if (!businessId) return commercialJson({ ok: false, error: "business_id_required" }, 400, origin, env);

    const now = new Date().toISOString();
    const nowDate = new Date(now);
    const initialStatus = campaignStartDate <= nowDate ? "active" : "scheduled";
    const activeSubscription = await env.DOLARY_DB.prepare(
      "SELECT s.id, p.slug AS plan_slug, p.sort_order AS plan_priority, p.placement_limit FROM subscriptions s INNER JOIN plans p ON p.id = s.plan_id WHERE s.business_id = ? AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ? AND p.enabled = 1 ORDER BY s.ends_at DESC LIMIT 1"
    ).bind(businessId, now, now).first();
    if (!activeSubscription) return commercialJson({ ok: false, error: "subscription_required" }, 400, origin, env);

    const placementLimit = Number(activeSubscription.placement_limit || 1);
    const occupiedRows = await env.DOLARY_DB.prepare(
      "SELECT DISTINCT placement FROM ad_campaigns WHERE business_id = ? AND status IN ('scheduled','active','paused') AND ends_at > ?"
    ).bind(businessId, now).all();
    const occupiedPlacements = new Set((occupiedRows.results || []).map(row => row.placement).filter(Boolean));
    const requestedPlacements = new Set(placements);
    const totalPlacements = new Set([...occupiedPlacements, ...requestedPlacements]).size;
    if (totalPlacements > placementLimit) {
      return commercialJson({
        ok: false,
        error: "plan_placement_limit",
        max_placements: placementLimit,
        current_placements: occupiedPlacements.size,
        requested_new_placements: [...requestedPlacements].filter(value => !occupiedPlacements.has(value)).length,
        plan: activeSubscription.plan_slug
      }, 400, origin, env);
    }

    const business = await env.DOLARY_DB.prepare(
      "SELECT id, status FROM businesses WHERE id = ? LIMIT 1"
    ).bind(businessId).first();
    if (!business || business.status !== "approved") {
      return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);
    }

    let creativeUrl = text(data?.creative_url, 500);
    let destinationUrl = text(data?.destination_url, 2000);
    if (destinationUrl && !/^https?:\/\/[^\s]+$/i.test(destinationUrl)) {
      return commercialJson({ ok: false, error: "invalid_destination_url" }, 400, origin, env);
    }
    let storedAssetKey = null;

    if (creativeFile && creativeFile.size) {
      if (!env.COMMERCIAL_AD_ASSETS) {
        return commercialJson({ ok: false, error: "ad_asset_storage_unavailable" }, 503, origin, env);
      }
      if (creativeFile.size > COMMERCIAL_AD_ASSET_MAX_BYTES) {
        return commercialJson({ ok: false, error: "ad_image_too_large", max_bytes: COMMERCIAL_AD_ASSET_MAX_BYTES }, 400, origin, env);
      }
      const extension = COMMERCIAL_AD_ASSET_TYPES.get(String(creativeFile.type || "").toLowerCase());
      if (!extension) {
        return commercialJson({ ok: false, error: "unsupported_ad_image_type" }, 400, origin, env);
      }

      const assetId = crypto.randomUUID();
      storedAssetKey = "ads/" + assetId + "." + extension;
      const bytes = await creativeFile.arrayBuffer();
      await env.COMMERCIAL_AD_ASSETS.put(storedAssetKey, bytes, {
        expirationTtl: 60 * 60 * 24 * 400
      });

      const assetUrl = new URL(request.url);
      assetUrl.pathname = "/api/v1/ad-assets/" + assetId + "." + extension;
      assetUrl.search = "";
      creativeUrl = assetUrl.toString();
    }

    const campaignIds = placements.map(() => id("campaign"));
    try {
      const statements = placements.map((placement, index) =>
        env.DOLARY_DB.prepare(
          "INSERT INTO ad_campaigns (id, business_id, name, placement, creative_url, destination_url, target_province_slug, target_district, target_platform, starts_at, ends_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          campaignIds[index], businessId, name, placement, creativeUrl, destinationUrl || null,
          text(data?.target_province_slug, 80), text(data?.target_district, 120),
          "all", startsAt, endsAt, initialStatus, now, now
        )
      );
      await env.DOLARY_DB.batch(statements);
    } catch (error) {
      if (storedAssetKey && env.COMMERCIAL_AD_ASSETS) {
        try { await env.COMMERCIAL_AD_ASSETS.delete(storedAssetKey); } catch (_) {}
      }
      throw error;
    }

    await audit(env, "admin", "campaign_created", "campaign", campaignIds[0], {
      has_creative_upload: Boolean(storedAssetKey),
      creative_url: creativeUrl || null,
      placements,
      placement_count: placements.length,
      plan: activeSubscription.plan_slug,
      target_platform: "all",
      status: initialStatus
    });
    return commercialJson({
      ok: true,
      ids: campaignIds,
      id: campaignIds[0],
      status: initialStatus,
      creative_url: creativeUrl || null,
      placement_count: placements.length,
      target_platform: "all",
      plan: activeSubscription.plan_slug
    }, 201, origin, env);
  }

  return commercialJson({ ok: false, error: "commercial_route_not_found" }, 404, origin, env);
}
