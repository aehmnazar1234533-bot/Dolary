const BUSINESS_TYPES = new Set(["clothing", "perfume", "electronics", "restaurant", "beauty", "furniture", "automotive", "retail", "services", "other"]);
const EVENT_METRICS = new Set(["ad_impression", "ad_click", "business_view", "phone_click", "whatsapp_click", "campaign_view", "campaign_click"]);
const BUSINESS_STATUSES = new Set(["pending", "approved", "rejected", "suspended"]);
const AD_PLACEMENTS = new Set(["home_top", "home_middle", "province_top", "business_list", "business_detail", "favorites"]);
const AD_PLATFORMS = new Set(["all", "web", "android"]);

function commercialJson(data, status = 200, origin = null, env = null) {
  const allowed = env?.APP_ORIGIN || "https://aehamtech.top";
  const cors = origin && origin === allowed ? origin : allowed;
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
    sort_order: row.sort_order
  };
}

export async function commercialApi(request, env, origin) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/v1/")) return null;

  if (!env.DOLARY_DB) {
    return commercialJson({ ok: false, error: "commercial_storage_unavailable" }, 503, origin, env);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": env.APP_ORIGIN || "https://aehamtech.top",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept, X-Dolary-Admin-Password",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin"
      }
    });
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
        analytics: true
      },
      placements: [...AD_PLACEMENTS],
      business_types: categories.results?.map(row => row.slug) || [...BUSINESS_TYPES],
      business_categories: categories.results || []
    }, 200, origin, env);
  }

  if (path === "/api/v1/plans" && request.method === "GET") {
    const result = await env.DOLARY_DB.prepare(
      "SELECT id, slug, name, price_iqd, billing_period, features_json, enabled, sort_order FROM plans WHERE enabled = 1 ORDER BY sort_order ASC, price_iqd ASC"
    ).all();
    return commercialJson({ ok: true, plans: result.results.map(publicPlan) }, 200, origin, env);
  }

  if (path === "/api/v1/businesses" && request.method === "GET") {
    const province = text(url.searchParams.get("province"), 80);
    const type = text(url.searchParams.get("type"), 30);
    const params = ["approved"];
    let sql = "SELECT * FROM businesses WHERE status = ?";
    if (province) { sql += " AND province_slug = ?"; params.push(province); }
    if (type && BUSINESS_TYPES.has(type)) { sql += " AND type = ?"; params.push(type); }
    sql += " ORDER BY verified DESC, name ASC LIMIT 100";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, businesses: result.results.map(publicBusiness) }, 200, origin, env);
  }

  const detail = path.match(/^\/api\/v1\/businesses\/([^/]+)$/);
  if (detail && request.method === "GET") {
    const result = await env.DOLARY_DB.prepare(
      "SELECT * FROM businesses WHERE slug = ? AND status = 'approved' LIMIT 1"
    ).bind(detail[1]).first();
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
    if (!name || !contactName || !province) {
      return commercialJson({ ok: false, error: "missing_required_fields" }, 400, origin, env);
    }

    const requestId = id("join");
    const now = new Date().toISOString();
    await env.DOLARY_DB.prepare(
      "INSERT INTO business_join_requests (id, name, type, province_slug, district, address, phone, whatsapp, contact_name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
    ).bind(
      requestId, name, data.type, province, text(data.district, 120), text(data.address, 300),
      text(data.phone, 40), text(data.whatsapp, 40), contactName, now, now
    ).run();

    return commercialJson({ ok: true, request_id: requestId, status: "pending" }, 201, origin, env);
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
    let sql = "SELECT c.id, c.business_id, c.name, c.placement, c.creative_url, c.target_province_slug, c.target_district, c.target_platform, c.starts_at, c.ends_at, b.name AS business_name, b.slug AS business_slug, b.type AS business_type, b.logo_url AS business_logo_url, b.verified AS business_verified FROM ad_campaigns c INNER JOIN businesses b ON b.id = c.business_id AND b.status = 'approved' INNER JOIN subscriptions s ON s.business_id = b.id AND s.status = 'active' AND s.starts_at <= ? AND s.ends_at > ? WHERE c.status = 'active' AND c.starts_at <= ? AND c.ends_at > ? AND (c.target_platform = 'all' OR c.target_platform = ?)";
    if (placement && AD_PLACEMENTS.has(placement)) { sql += " AND c.placement = ?"; params.push(placement); }
    if (province) { sql += " AND (c.target_province_slug IS NULL OR c.target_province_slug = ?)"; params.push(province); }
    if (district) { sql += " AND (c.target_district IS NULL OR c.target_district = ?)"; params.push(district); }
    sql += " ORDER BY c.starts_at DESC LIMIT 20";
    const result = await env.DOLARY_DB.prepare(sql).bind(...params).all();
    return commercialJson({ ok: true, ads: result.results }, 200, origin, env);
  }

  if (path === "/api/v1/events" && request.method === "POST") {
    const data = await bodyJson(request);
    const events = Array.isArray(data?.events) ? data.events : [data];
    if (!events.length || events.length > 20) {
      return commercialJson({ ok: false, error: "invalid_event_batch" }, 400, origin, env);
    }
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const statements = [];
    for (const event of events) {
      const metric = text(event?.metric, 60);
      if (!metric || !EVENT_METRICS.has(metric)) continue;
      const entityType = text(event?.entity_type, 40) || "";
      const entityId = text(event?.entity_id, 120) || "";
      const province = text(event?.province_slug, 80) || "";
      const value = Math.min(Math.max(int(event?.value, 1), 1), 100);
      statements.push(
        env.DOLARY_DB.prepare(
          "INSERT INTO analytics_daily (event_date, metric, entity_type, entity_id, province_slug, value, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(event_date, metric, entity_type, entity_id, province_slug) DO UPDATE SET value = value + excluded.value, updated_at = excluded.updated_at"
        ).bind(date, metric, entityType, entityId, province, value, now.toISOString())
      );
    }
    if (statements.length) await env.DOLARY_DB.batch(statements);
    return commercialJson({ ok: true, accepted: statements.length }, 202, origin, env);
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
      "SELECT * FROM business_join_requests ORDER BY created_at DESC LIMIT 200"
    ).all();
    return commercialJson({ ok: true, requests: result.results }, 200, origin, env);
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
    if (status === "approved") {
      businessId = id("business");
      slug = (slugify(joinRequest.name) || businessId) + "-" + crypto.randomUUID().slice(0, 8);
      await env.DOLARY_DB.prepare(
        "INSERT INTO businesses (id, slug, name, type, province_slug, district, address, phone, whatsapp, verified, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'approved', ?, ?)"
      ).bind(
        businessId, slug, joinRequest.name, joinRequest.type, joinRequest.province_slug,
        joinRequest.district, joinRequest.address, joinRequest.phone, joinRequest.whatsapp, now, now
      ).run();
    }

    await env.DOLARY_DB.prepare(
      "UPDATE business_join_requests SET status = ?, business_id = ?, updated_at = ? WHERE id = ?"
    ).bind(status, businessId, now, joinApproval[1]).run();
    await audit(env, "admin", "join_request_status_changed", "business_join_request", joinApproval[1], {
      status, business_id: businessId
    });
    return commercialJson({ ok: true, status, business_id: businessId, slug }, 200, origin, env);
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
    await audit(env, "admin", "campaign_status_changed", "campaign", campaignStatus[1], { status });
    return commercialJson({ ok: true, status }, 200, origin, env);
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
    const data = await bodyJson(request);
    const name = text(data?.name, 160);
    const placement = text(data?.placement, 40);
    const startsAt = text(data?.starts_at, 40);
    const endsAt = text(data?.ends_at, 40);
    if (!name || !AD_PLACEMENTS.has(placement) || !startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) {
      return commercialJson({ ok: false, error: "invalid_campaign" }, 400, origin, env);
    }
    const businessId = text(data.business_id, 120);
    if (!businessId) {
      return commercialJson({ ok: false, error: "business_id_required" }, 400, origin, env);
    }
    if (businessId) {
      const business = await env.DOLARY_DB.prepare(
        "SELECT id, status FROM businesses WHERE id = ? LIMIT 1"
      ).bind(businessId).first();
      if (!business || business.status !== "approved") {
        return commercialJson({ ok: false, error: "business_not_approved" }, 400, origin, env);
      }
    }
    const campaignId = id("campaign");
    const now = new Date().toISOString();
    await env.DOLARY_DB.prepare(
      "INSERT INTO ad_campaigns (id, business_id, name, placement, creative_url, target_province_slug, target_district, target_platform, starts_at, ends_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      campaignId, businessId, name, placement, text(data.creative_url, 500),
      text(data.target_province_slug, 80), text(data.target_district, 120),
      AD_PLATFORMS.has(data.target_platform) ? data.target_platform : "all",
      startsAt, endsAt, "scheduled", now, now
    ).run();
    await audit(env, "admin", "campaign_created", "campaign", campaignId);
    return commercialJson({ ok: true, id: campaignId, status: "scheduled" }, 201, origin, env);
  }

  return commercialJson({ ok: false, error: "commercial_route_not_found" }, 404, origin, env);
}
