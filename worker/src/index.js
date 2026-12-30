import { commercialApi, runCommercialScheduler } from "./business-api.js";
import { buildPushPayload } from "@block65/webcrypto-web-push";
import { classifyFcmResponse, cleanFcmToken, deliverFcm, fcmAccessToken, getFcmHealth } from "./fcm-auth.js";
import { runWatchdog, getWatchdogStatus } from "./watchdog.js";
import { checkAdminPassword, createDevSession, verifyDevSession, destroyDevSession } from "./dev-auth.js";
import { sanitizeDolaryConfig, configToJs, DEFAULT_DOLARY_CONFIG } from "./dev-config.js";
import { normalizeDevIcon, iconChanges, iconManifest, iconDescriptor, iconPreviewAsset, normalizeDevVisual, visualChanges, visualDescriptor, visualPreviewAsset } from "./dev-icon.js";
import { getDevDraft, putDevDraft, createDevPreviewToken, getDevPreview, listDevHistory, addDevHistory, getDevIcon, putDevIcon, clearDevIcon, getDevPublishedIcon, putDevPublishedIcon, getDevVisual, putDevVisual, clearDevVisual, getDevPublishedVisual, putDevPublishedVisual } from "./dev-storage.js";
import { publishFilesAtomically, readBranchHead } from "./dev-github.js";
import { renderDevLoginPage, renderDevPage } from "./dev-ui.js";

const MARKET_RATES_URL = "https://pashadollar.com/en/dollar";
const MARKET_SOURCE_URL = "https://pashadollar.com/en/dollar";
const MARKET_CROSSCHECK_URL = "https://iraqsm.com/data/fx.json";
const SHARED_RATE_KEY = "rates:latest";
const MARKET_RATES_CACHE_URL = "https://raw.githubusercontent.com/aehmnazar1234533-bot/Dolary/main/worker/rates-cache.json";
const MAX_CROSSCHECK_DIFFERENCE_IQD_PER_100 = 1000;
const MARKET_CITY_MAP = {
  Baghdad: { slug: "baghdad", name_ar: "بغداد" },
  Erbil: { slug: "erbil", name_ar: "أربيل" },
  Sulaymaniyah: { slug: "slemani", name_ar: "السليمانية" },
  Basra: { slug: "basra", name_ar: "البصرة" },
  Najaf: { slug: "najaf", name_ar: "النجف" },
  Karbala: { slug: "karbala", name_ar: "كربلاء" },
  Kirkuk: { slug: "kirkuk", name_ar: "كركوك" },
  Duhok: { slug: "duhok", name_ar: "دهوك" },
  Mosul: { slug: "mosul", name_ar: "الموصل" },
  Babylon: { slug: "babylon", name_ar: "بابل" },
  Diyala: { slug: "diyala", name_ar: "ديالى" },
  Anbar: { slug: "anbar", name_ar: "الأنبار" },
  Saladin: { slug: "saladin", name_ar: "صلاح الدين" },
  Wasit: { slug: "wasit", name_ar: "واسط" },
  Qadisiyah: { slug: "qadisiyah", name_ar: "القادسية" },
  Muthanna: { slug: "muthanna", name_ar: "المثنى" },
  "Dhi Qar": { slug: "dhi-qar", name_ar: "ذي قار" },
  Maysan: { slug: "maysan", name_ar: "ميسان" },
  Halabja: { slug: "halabja", name_ar: "حلبجة" }
};

function allowedPushEndpoint(endpoint) {
  let url;
  try {
    url = new URL(endpoint);
  } catch (_) {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === "web.push.apple.com" ||
    host.endsWith(".push.apple.com") ||
    host === "fcm.googleapis.com" ||
    host === "updates.push.services.mozilla.com" ||
    host.endsWith(".push.services.mozilla.com") ||
    host.endsWith(".notify.windows.com");
}

function cleanSubscription(input) {
  if (!input || typeof input !== "object") return null;
  if (typeof input.endpoint !== "string" || !allowedPushEndpoint(input.endpoint)) return null;
  if (!input.keys || typeof input.keys.p256dh !== "string" || typeof input.keys.auth !== "string") return null;
  if (input.keys.p256dh.length < 40 || input.keys.p256dh.length > 200 ||
      input.keys.auth.length < 16 || input.keys.auth.length > 100) return null;
  return {
    endpoint: input.endpoint,
    expirationTime: input.expirationTime || null,
    keys: {
      p256dh: input.keys.p256dh,
      auth: input.keys.auth
    }
  };
}

function cleanRule(input) {
  if (input == null) return null;
  if (typeof input !== "object") return undefined;
  const slug = String(input.slug || "").trim();
  const province = String(input.province || "").trim().slice(0, 60);
  const condition = input.condition === "below" ? "below" : input.condition === "above" ? "above" : "";
  const target = Number(input.target);
  if (!/^[a-z0-9-]{1,40}$/i.test(slug) || !province || !condition ||
      !Number.isFinite(target) || target < 1000 || target > 10000000) return undefined;
  return { slug, province, condition, target: Math.round(target) };
}

function cleanBroadcastId(value) {
  const id = String(value == null ? "" : value).trim();
  return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : null;
}

function newBroadcastId() {
  return "broadcast-" + crypto.randomUUID();
}

function deliveryKey(broadcastId, recipientKey) {
  return DELIVERY_PREFIX + broadcastId + ":" + recipientKey.replace(/[^A-Za-z0-9._:-]/g, "_");
}

const SUB_PREFIX = "sub:";
const ANDROID_PREFIX = "android:";
const BROADCAST_PREFIX = "broadcast:";
const DELIVERY_PREFIX = "delivery:";
const MAX_ANDROID_LIST_SIZE = 1000;
const MAX_LIST_SIZE = 1000;

async function listAllPushKeys(env, prefix, pageSize = MAX_LIST_SIZE) {
  if (!env.PUSH_STORE) return [];
  const keys = [];
  let cursor = undefined;
  do {
    const query = { prefix, limit: pageSize };
    if (cursor) query.cursor = cursor;
    const page = await env.PUSH_STORE.list(query);
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

const CURSOR_KEY = "meta:last-key";
const MAX_SUBSCRIPTIONS_PER_TICK = 4;

const BROADCAST_TARGETS = new Set(["all", "android", "pwa"]);
const NOTIFICATION_IMAGE_PREFIX = "notifications/";
const NOTIFICATION_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const NOTIFICATION_IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);
const NOTIFICATION_IMAGE_EXTENSIONS = new Map([
  [".jpg", "jpg"],
  [".jpeg", "jpg"],
  [".png", "png"],
  [".webp", "webp"]
]);
const NOTIFICATION_IMAGE_ROUTE = /^\/api\/admin\/notification-image\/([a-f0-9-]{36})\.(jpg|png|webp)$/i;

function normalizeBroadcastTarget(value) {
  const target = String(value == null ? "all" : value).trim().toLowerCase();
  return BROADCAST_TARGETS.has(target) ? target : null;
}

function defaultBroadcastUrl(env) {
  return (env.APP_URL || "https://aehamtech.top/dolary/") + "?pwa-notifications=1#pwa-notifications";
}

function normalizeBroadcastUrl(value, env, requestUrl) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return defaultBroadcastUrl(env);
  if (raw.length > 2000) return null;
  try {
    const candidate = new URL(raw, env.APP_ORIGIN || requestUrl.origin);
    if (!["http:", "https:"].includes(candidate.protocol)) return null;
    if (candidate.username || candidate.password) return null;
    return candidate.toString();
  } catch (_) {
    return null;
  }
}

function normalizeNotificationImageUrl(value, requestUrl) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return "";
  if (raw.length > 2000) return null;
  try {
    const candidate = new URL(raw, requestUrl.origin);
    if (candidate.protocol !== "https:" && candidate.protocol !== "http:") return null;
    if (candidate.origin !== requestUrl.origin) return null;
    if (!NOTIFICATION_IMAGE_ROUTE.test(candidate.pathname)) return null;
    return candidate.toString();
  } catch (_) {
    return null;
  }
}

function notificationImageStorageKey(value, requestUrl) {
  const normalized = normalizeNotificationImageUrl(value, requestUrl);
  if (normalized === "") return "";
  if (!normalized) return null;
  const candidate = new URL(normalized);
  const match = candidate.pathname.match(NOTIFICATION_IMAGE_ROUTE);
  if (!match) return null;
  return NOTIFICATION_IMAGE_PREFIX + match[1].toLowerCase() + "." + match[2].toLowerCase();
}

async function notificationImageExists(value, requestUrl, env) {
  if (!value) return true;
  const key = notificationImageStorageKey(value, requestUrl);
  if (!key || !env.COMMERCIAL_AD_ASSETS) return false;
  try {
    const stored = await env.COMMERCIAL_AD_ASSETS.get(key, "arrayBuffer");
    return stored !== null;
  } catch (_) {
    return false;
  }
}

function notificationImageExtension(name) {
  const raw = String(name || "").toLowerCase();
  const index = raw.lastIndexOf(".");
  return index >= 0 ? (NOTIFICATION_IMAGE_EXTENSIONS.get(raw.slice(index)) || "") : "";
}

function notificationImageFormat(bytes) {
  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
      bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {
    return { mime: "image/png", ext: "png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

async function notificationImageAssetResponse(env, imagePath) {
  const match = String(imagePath || "").match(NOTIFICATION_IMAGE_ROUTE);
  if (!match || !env.COMMERCIAL_AD_ASSETS) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
  const key = NOTIFICATION_IMAGE_PREFIX + match[1].toLowerCase() + "." + match[2].toLowerCase();
  const stored = await env.COMMERCIAL_AD_ASSETS.get(key, "arrayBuffer");
  if (stored == null) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" } });
  }
  const contentType = match[2].toLowerCase() === "png"
    ? "image/png"
    : match[2].toLowerCase() === "webp"
      ? "image/webp"
      : "image/jpeg";
  return new Response(stored, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(stored.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function uploadNotificationImage(request, env, origin) {
  const suppliedPassword = request.headers.get("X-Dolary-Admin-Password") || "";
  if (!env.ADMIN_PASSWORD || suppliedPassword !== env.ADMIN_PASSWORD) {
    return json({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
  }
  if (!env.COMMERCIAL_AD_ASSETS) {
    return json({ ok: false, error: "notification_image_storage_unavailable" }, 503, origin, env);
  }

  const declaredRequestSize = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredRequestSize) && declaredRequestSize > NOTIFICATION_IMAGE_MAX_BYTES + 64 * 1024) {
    return json({ ok: false, error: "image_request_too_large", max_bytes: NOTIFICATION_IMAGE_MAX_BYTES }, 413, origin, env);
  }

  let form;
  try {
    form = await request.formData();
  } catch (_) {
    return json({ ok: false, error: "invalid_multipart" }, 400, origin, env);
  }

  const file = form.get("image");
  if (!file || typeof file.arrayBuffer !== "function" || !Number.isFinite(Number(file.size)) || Number(file.size) <= 0) {
    return json({ ok: false, error: "image_required" }, 400, origin, env);
  }
  const size = Number(file.size);
  if (size > NOTIFICATION_IMAGE_MAX_BYTES) {
    return json({ ok: false, error: "image_too_large", max_bytes: NOTIFICATION_IMAGE_MAX_BYTES }, 400, origin, env);
  }

  const declaredMime = String(file.type || "").toLowerCase();
  const declaredExtension = notificationImageExtension(file.name);
  if (!declaredExtension) {
    return json({ ok: false, error: "unsupported_image_extension" }, 400, origin, env);
  }
  if (declaredMime && !NOTIFICATION_IMAGE_TYPES.has(declaredMime)) {
    return json({ ok: false, error: "unsupported_image_type" }, 400, origin, env);
  }

  let bytes;
  try {
    bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  } catch (_) {
    return json({ ok: false, error: "invalid_image" }, 400, origin, env);
  }
  const format = notificationImageFormat(bytes);
  if (!format || declaredExtension !== format.ext || (declaredMime && declaredMime !== format.mime)) {
    return json({ ok: false, error: "invalid_image" }, 400, origin, env);
  }

  const assetId = crypto.randomUUID();
  const key = NOTIFICATION_IMAGE_PREFIX + assetId + "." + format.ext;
  try {
    const body = await file.arrayBuffer();
    await env.COMMERCIAL_AD_ASSETS.put(key, body);
  } catch (_) {
    console.warn("[notification-image] storage failed");
    return json({ ok: false, error: "image_store_failed" }, 503, origin, env);
  }

  console.info("[notification-image] stored", {
    key,
    size,
    mimeType: format.mime
  });

  const assetUrl = new URL(request.url);
  assetUrl.pathname = "/api/admin/notification-image/" + assetId + "." + format.ext;
  assetUrl.search = "";
  return json({
    ok: true,
    imageUrl: assetUrl.toString(),
    size,
    mimeType: format.mime,
    extension: format.ext
  }, 201, origin, env);
}

function json(data, status = 200, origin = null, env = null) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  const allowedOrigin = env?.APP_ORIGIN || "https://aehamtech.top";
  headers.set("Access-Control-Allow-Origin", origin && origin === allowedOrigin ? origin : allowedOrigin);
  return new Response(JSON.stringify(data), { status, headers });
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("request_timeout"), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeArabicDigits(value) {
  return String(value || "").replace(/[٠-٩]/g, ch => String("٠١٢٣٤٥٦٧٨٩".indexOf(ch)));
}

function cleanHtmlCell(html) {
  return normalizeArabicDigits(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;/gi, "'")
      .replace(/&lrm;|&rlm;|&zwnj;|&zwj;/gi, " ")
      .replace(/&ndash;/gi, "-")
      .replace(/&mdash;/gi, "—")
  ).replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

function parseMarketNumber(value) {
  const normalized = normalizeArabicDigits(value).replace(/[,٬،\s]/g, "");
  const number = Number(normalized);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : null;
}

function parseMarketPer100(value) {
  const number = Number(normalizeArabicDigits(value).replace(/[,٬،\s]/g, ""));
  if (!Number.isFinite(number) || number <= 0) return null;
  return number < 20000 ? Math.round(number * 100) : Math.round(number);
}

function parseIqWealthCrosscheck(payload) {
  const parallel = payload?.data?.parallel || payload?.parallel || null;
  if (!parallel) return null;

  const sell = parseMarketPer100(parallel.sell);
  const buy = parseMarketPer100(parallel.buy);
  if (!sell || !buy) return null;

  return {
    sell_iqd_per_100: sell,
    buy_iqd_per_100: buy,
    published_at: String(parallel.publishedAt || payload?.publishedAt || payload?.asOf || "").trim() || null
  };
}

async function fetchIqWealthCrosscheck() {
  const response = await fetchWithTimeout(MARKET_CROSSCHECK_URL, {
    headers: {
      "Accept": "application/json",
      "User-Agent": "Dolary Worker/1.0"
    },
    cf: {
      cacheEverything: true,
      cacheTtl: 900
    }
  }, 10000);

  if (!response.ok) throw new Error("Cross-check source returned " + response.status);

  const payload = await response.json();
  const rates = parseIqWealthCrosscheck(payload);
  if (!rates) throw new Error("Cross-check source returned invalid Baghdad rates");
  return rates;
}

async function validateBaghdadCrosscheck(cities) {
  const baghdad = cities.find(item => item && item.slug === "baghdad");
  if (!baghdad) return null;

  const crosscheck = await fetchIqWealthCrosscheck();
  const sellDiff = Math.abs(Number(baghdad.sell_iqd_per_100) - crosscheck.sell_iqd_per_100);
  const buyDiff = Math.abs(Number(baghdad.buy_iqd_per_100) - crosscheck.buy_iqd_per_100);

  if (sellDiff > MAX_CROSSCHECK_DIFFERENCE_IQD_PER_100 || buyDiff > MAX_CROSSCHECK_DIFFERENCE_IQD_PER_100) {
    throw new Error(
      "Market cross-check mismatch: Pasha sell/buy " +
      baghdad.sell_iqd_per_100 + "/" + baghdad.buy_iqd_per_100 +
      " vs IQWealth " + crosscheck.sell_iqd_per_100 + "/" + crosscheck.buy_iqd_per_100
    );
  }

  return {
    source: "iqwealth-public",
    source_url: MARKET_CROSSCHECK_URL,
    sell_iqd_per_100: crosscheck.sell_iqd_per_100,
    buy_iqd_per_100: crosscheck.buy_iqd_per_100,
    published_at: crosscheck.published_at,
    max_difference_iqd_per_100: Math.max(sellDiff, buyDiff)
  };
}

function parseMarketUpdatedAt(pageText) {
  const match = pageText.match(/Last updated\s+(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*(?:[—–-]\s*)?Baghdad time/i);
  if (!match) return null;

  const now = new Date();
  let year = now.getUTCFullYear();
  const month = Number(match[2]);
  const day = Number(match[1]);
  const hour = Number(match[3]);
  const minute = Number(match[4]);
  let timestamp = new Date(
    String(year).padStart(4, "0") + "-" +
    String(month).padStart(2, "0") + "-" +
    String(day).padStart(2, "0") + "T" +
    String(hour).padStart(2, "0") + ":" +
    String(minute).padStart(2, "0") + ":00+03:00"
  );

  if (!Number.isFinite(timestamp.getTime())) return null;
  if (timestamp.getTime() > now.getTime() + 36 * 60 * 60 * 1000) {
    year -= 1;
    timestamp = new Date(
      String(year).padStart(4, "0") + "-" +
      String(month).padStart(2, "0") + "-" +
      String(day).padStart(2, "0") + "T" +
      String(hour).padStart(2, "0") + ":" +
      String(minute).padStart(2, "0") + ":00+03:00"
    );
  }

  const ageMs = now.getTime() - timestamp.getTime();
  if (ageMs < -60 * 60 * 1000 || ageMs > 72 * 60 * 60 * 1000) return null;
  return timestamp.toISOString();
}


async function fetchCachedMarketRates() {
  const cacheUrl = new URL(MARKET_RATES_CACHE_URL);
  cacheUrl.searchParams.set("_", String(Date.now()));
  const response = await fetchWithTimeout(cacheUrl.toString(), {
    cache: "no-store",
    headers: {
      "Accept": "application/json",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache"
    }
  }, 10000);

  if (!response.ok) throw new Error("GitHub rates cache returned " + response.status);

  const payload = await response.json();
  if (!payload || !Array.isArray(payload.cities) || payload.cities.length < 3) {
    throw new Error("GitHub rates cache is invalid");
  }

  const updatedAt = Date.parse(String(payload.updated_at || ""));
  if (!Number.isFinite(updatedAt) || (Date.now() - updatedAt) > 72 * 60 * 60 * 1000) {
    throw new Error("GitHub rates cache is stale");
  }

  return {
    ...payload,
    ok: true,
    source: "dolary-github-rates-cache",
    source_url: MARKET_RATES_CACHE_URL,
    fallback: true
  };
}

async function fetchCachedMarketRatesAllowStale() {
  const cacheUrl = new URL(MARKET_RATES_CACHE_URL);
  cacheUrl.searchParams.set("_", String(Date.now()));
  const response = await fetchWithTimeout(cacheUrl.toString(), {
    cache: "no-store",
    headers: {
      "Accept": "application/json",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache"
    }
  }, 10000);
  if (!response.ok) throw new Error("GitHub rates cache returned " + response.status);
  const payload = await response.json();
  if (!payload || !Array.isArray(payload.cities) || payload.cities.length < 3) throw new Error("GitHub rates cache is invalid");
  return { ...payload, ok: true, source: "dolary-github-rates-cache", source_url: MARKET_RATES_CACHE_URL, fallback: true, stale: true };
}

async function fetchMarketRates({ crossCheck = false } = {}) {
  // Pasha may serve a different response for cache-busting URLs to automated clients.
  // Try the normal public page first, then a cache-busting URL as a fallback.
  const candidateUrls = [
    MARKET_RATES_URL,
    MARKET_RATES_URL + "?_=" + String(Date.now())
  ];

  let html = null;
  let updatedAt = null;
  let lastStatus = null;
  let lastError = null;

  for (const candidateUrl of candidateUrls) {
    try {
      const response = await fetchWithTimeout(candidateUrl, {
        cache: "no-store",
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
          "Cache-Control": "no-cache",
          "Pragma": "no-cache",
          "Referer": "https://pashadollar.com/en/",
          "User-Agent": "Mozilla/5.0 (compatible; DolaryRatesBot/1.0)"
        }
      }, 12000);

      lastStatus = response.status;
      if (!response.ok) continue;

      const candidateHtml = await response.text();
      const candidateUpdatedAt = parseMarketUpdatedAt(cleanHtmlCell(candidateHtml));
      if (!candidateUpdatedAt) continue;

      html = candidateHtml;
      updatedAt = candidateUpdatedAt;
      break;
    } catch (error) {
      lastError = error;
    }
  }

  if (!html || !updatedAt) {
    throw new Error(
      "Market source unavailable or timestamp missing/stale" +
      (lastStatus ? " (HTTP " + lastStatus + ")" : "") +
      (lastError ? ": " + String(lastError?.message || lastError) : "")
    );
  }

  const pageText = cleanHtmlCell(html);
  const rows = [];
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(html))) {
    const cells = [];
    const cellRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch;
    while ((cellMatch = cellRegex.exec(rowMatch[1]))) {
      cells.push(cleanHtmlCell(cellMatch[1]));
    }
    if (cells.length < 3) continue;

    const sourceCity = cells[0].replace(/\s+/g, " ").trim();
    const city = MARKET_CITY_MAP[sourceCity];
    if (!city) continue;

    const sell = parseMarketNumber(cells[1]);
    const buy = parseMarketNumber(cells[2]);
    if (!sell || !buy) continue;

    rows.push({
      slug: city.slug,
      name_ar: city.name_ar,
      name: { ar: city.name_ar },
      usd_iqd_per_100: sell,
      buy_iqd_per_100: buy,
      sell_iqd_per_100: sell,
      updated_at: updatedAt,
      source: "pashadollar-public"
    });
  }

  const unique = new Map();
  for (const row of rows) unique.set(row.slug, row);

  let cities = Array.from(unique.values());

  // Pasha Dollar can change its table markup without changing the visible page.
  // Keep the scraper resilient by parsing the cleaned page text as a fallback.
  if (cities.length < 3) {
    const numericPattern = "([0-9٠-٩][0-9٠-٩,٬،]{2,12})";
    for (const [sourceCity, city] of Object.entries(MARKET_CITY_MAP)) {
      if (cities.some(item => item.slug === city.slug)) continue;
      const cityPattern = sourceCity.replace(/\s+/g, "\\s+");
      const match = pageText.match(new RegExp("\\b" + cityPattern + "\\b\\s+" + numericPattern + "\\s+" + numericPattern, "i"));
      if (!match) continue;
      const sell = parseMarketNumber(match[1]);
      const buy = parseMarketNumber(match[2]);
      if (!sell || !buy) continue;
      cities.push({
        slug: city.slug,
        name_ar: city.name_ar,
        name: { ar: city.name_ar },
        usd_iqd_per_100: sell,
        buy_iqd_per_100: buy,
        sell_iqd_per_100: sell,
        updated_at: updatedAt,
        source: "pashadollar-public"
      });
    }
  }

  if (cities.length < 3) throw new Error("Market source returned too few valid provinces");

  const validation = crossCheck ? await validateBaghdadCrosscheck(cities) : null;

  return {
    ok: true,
    source: "pashadollar-public",
    source_url: MARKET_SOURCE_URL,
    updated_at: updatedAt,
    crosscheck: validation,
    cities
  };
}

async function fcmTokenId(token) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, "0")).join("");
}

async function endpointId(endpoint) {
  const bytes = new TextEncoder().encode(endpoint);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, "0")).join("");
}

function vapidConfig(env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    throw new Error("VAPID is not configured");
  }
  return {
    subject: env.VAPID_SUBJECT,
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY
  };
}

async function deliver(subscription, data, env) {
  const payload = await buildPushPayload(
    {
      data,
      options: {
        ttl: 900,
        urgency: "high"
      }
    },
    subscription,
    vapidConfig(env)
  );
  return fetchWithTimeout(subscription.endpoint, payload, 8000);
}

function currentRate(city) {
  const candidates = [
    city && city.usd_iqd_per_100,
    city && city.usd_iqd_per_1 != null ? Number(city.usd_iqd_per_1) * 100 : null,
    city && city.rate,
    city && city.sell_rate,
    city && city.market_rate
  ];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

function crossing(rule, previous, current) {
  if (rule.condition === "above") return previous < rule.target && current >= rule.target;
  return previous > rule.target && current <= rule.target;
}

async function developerRoutes(request, env) {
  const url = new URL(request.url);
  const requestOriginHeader = request.headers.get("Origin");
  const sameOrigin = requestOriginHeader === url.origin || requestOriginHeader === (env.APP_ORIGIN || "https://aehamtech.top");
  if (url.pathname === "/dev" && request.method === "GET") {
    const session = await verifyDevSession(request, env);
    if (!session) return renderDevLoginPage();
    const draft = await getDevDraft(env);
    return renderDevPage(draft || DEFAULT_DOLARY_CONFIG, await listDevHistory(env), env.APP_URL || "https://aehamtech.top/dolary/");
  }
  if (url.pathname === "/api/dev/login" && request.method === "POST") {
    let password = "";
    const type = request.headers.get("Content-Type") || "";
    try {
      if (type.includes("application/json")) password = String((await request.json()).password || "");
      else password = String((await request.formData()).get("password") || "");
    } catch (_) {}
    if (!await checkAdminPassword(password, env)) return renderDevLoginPage("كلمة المرور غير صحيحة.");
    const session = await createDevSession(env);
    return new Response(null, { status: 302, headers: { "Location": "/dev", "Set-Cookie": session.setCookie, "Cache-Control": "no-store" } });
  }
  if (url.pathname === "/api/dev/preview-config" && request.method === "GET") {
    const config = await getDevPreview(env, url.searchParams.get("token"));
    return config ? json({ ok: true, config }, 200, requestOriginHeader, env) : json({ ok: false, error: "preview_expired" }, 404, requestOriginHeader, env);
  }
  if (url.pathname.startsWith("/api/dev/")) {
    const session = await verifyDevSession(request, env);
    if (!session) return json({ ok: false, error: "unauthorized" }, 401);
    if (!sameOrigin && request.method !== "GET") return json({ ok: false, error: "origin_not_allowed" }, 403);
    if (url.pathname === "/api/dev/logout" && request.method === "POST") {
      const result = await destroyDevSession(request, env);
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": result.cookie } });
    }
    if (url.pathname === "/api/dev/session" && request.method === "GET") return json({ ok: true }, 200, null, env);
    if (url.pathname === "/api/dev/draft" && request.method === "GET") return json({ ok: true, config: (await getDevDraft(env)) || DEFAULT_DOLARY_CONFIG }, 200, null, env);
    if (url.pathname === "/api/dev/draft" && request.method === "POST") {
      let body; try { body = await request.json(); } catch (_) { return json({ ok: false, error: "invalid_json" }, 400); }
      try { const config = sanitizeDolaryConfig(body?.config); await putDevDraft(env, config); return json({ ok: true, config }, 200, null, env); }
      catch (_) { return json({ ok: false, error: "invalid_config" }, 400); }
    }
    if (url.pathname === "/api/dev/icon-preview" && request.method === "GET") {
      const icon = await getDevIcon(env);
      if (!icon) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      try {
        const asset = iconPreviewAsset(icon);
        return new Response(asset.bytes, { headers: { "Content-Type": asset.mime, "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
      } catch (_) {
        return new Response(null, { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      }
    }
    if (url.pathname === "/api/dev/visual-preview" && request.method === "GET") {
      const visual = await getDevVisual(env);
      if (!visual) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      try {
        const asset = visualPreviewAsset(visual);
        return new Response(asset.bytes, { headers: { "Content-Type": asset.mime, "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
      } catch (_) {
        return new Response(null, { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      }
    }
    if (url.pathname === "/api/dev/visual" && request.method === "GET") {
      const visual = await getDevVisual(env);
      const published = await getDevPublishedVisual(env);
      const baseUrl = (env.APP_URL || "https://aehamtech.top/dolary/").replace(/\/?$/, "/");
      return json({ ok: true, pending: Boolean(visual), previewUrl: visual ? "/api/dev/visual-preview" : null, currentUrl: baseUrl + "branding/dolary-visual.png?v=brand" }, 200, null, env);
    }
    if (url.pathname === "/api/dev/visual" && request.method === "POST") {
      let body; try { body = await request.json(); } catch (_) { return json({ ok: false, error: "invalid_json" }, 400); }
      try { const visual = normalizeDevVisual(body); await putDevVisual(env, visual); return json({ ok: true }, 200, null, env); }
      catch (_) { return json({ ok: false, error: "invalid_visual" }, 400, null, env); }
    }
    if (url.pathname === "/api/dev/visual" && request.method === "DELETE") {
      await clearDevVisual(env);
      return json({ ok: true }, 200, null, env);
    }
    if (url.pathname === "/api/dev/icon" && request.method === "GET") {
      const icon = await getDevIcon(env);
      const published = await getDevPublishedIcon(env);
      const baseUrl = (env.APP_URL || "https://aehamtech.top/dolary/").replace(/\/?$/, "/");
      const currentFile = "pwa-icon-512.png";
      return json({ ok: true, pending: Boolean(icon), previewUrl: icon ? "/api/dev/icon-preview" : null, currentUrl: baseUrl + currentFile + "?v=1" }, 200, null, env);
    }
    if (url.pathname === "/api/dev/icon" && request.method === "POST") {
      let body; try { body = await request.json(); } catch (_) { return json({ ok: false, error: "invalid_json" }, 400); }
      try { const icon = normalizeDevIcon(body); await putDevIcon(env, icon); return json({ ok: true }, 200, null, env); }
      catch (_) { return json({ ok: false, error: "invalid_icon" }, 400, null, env); }
    }
    if (url.pathname === "/api/dev/icon" && request.method === "DELETE") {
      await clearDevIcon(env);
      return json({ ok: true }, 200, null, env);
    }
    if (url.pathname === "/api/dev/preview-token" && request.method === "POST") {
      const draft = await getDevDraft(env); if (!draft) return json({ ok: false, error: "draft_missing" }, 400);
      return json({ ok: true, token: await createDevPreviewToken(env, sanitizeDolaryConfig(draft)) }, 200, null, env);
    }
    if (url.pathname === "/api/dev/history" && request.method === "GET") return json({ ok: true, history: await listDevHistory(env) }, 200, null, env);
    if (url.pathname === "/api/dev/publish" && request.method === "POST") {
      let body; try { body = await request.json(); } catch (_) { return json({ ok: false, error: "invalid_json" }, 400); }
      let config; try { config = sanitizeDolaryConfig(body?.config || await getDevDraft(env)); } catch (_) { return json({ ok: false, error: "invalid_config" }, 400); }
      const previous = await env.PUSH_STORE.get("dev:last-published", "json") || DEFAULT_DOLARY_CONFIG;
      const pendingIcon = await getDevIcon(env);
      const publishedIcon = await getDevPublishedIcon(env);
      const pendingVisual = await getDevVisual(env);
      const publishedVisual = await getDevPublishedVisual(env);
      const activeIcon = pendingIcon || publishedIcon || { kind: "generated" };
      const manifest = JSON.stringify({id:(env.APP_URL||"https://aehamtech.top/dolary/"),name:config.pwa.name,short_name:config.pwa.shortName,description:config.pwa.description,lang:"ar-IQ",dir:"rtl",start_url:(env.APP_URL||"https://aehamtech.top/dolary/"),scope:(env.APP_URL||"https://aehamtech.top/dolary/"),display:"standalone",display_override:["standalone","minimal-ui"],background_color:config.pwa.backgroundColor,theme_color:config.pwa.themeColor,orientation:"portrait-primary",prefer_related_applications:false,icons:iconManifest(activeIcon)},null,2)+"\n";
      try {
        const changes = [
          {path:"docs/dolary/dolary-config.js",content:configToJs(config)},
          {path:"docs/dolary/manifest.webmanifest",content:manifest}
        ];
        if (pendingIcon) changes.push(...iconChanges(pendingIcon));
        if (pendingVisual) changes.push(...visualChanges(pendingVisual));
        const result = await publishFilesAtomically(env,changes,String(body?.message||"chore: update Dolary PWA settings").slice(0,120));
        await env.PUSH_STORE.put("dev:last-published",JSON.stringify(config));
        if (pendingIcon) { await putDevPublishedIcon(env, iconDescriptor(pendingIcon)); await clearDevIcon(env); }
        if (pendingVisual) { await putDevPublishedVisual(env, visualDescriptor(pendingVisual)); await clearDevVisual(env); }
        await addDevHistory(env,{commitSha:result.commitSha,parentSha:result.parentSha,paths:result.paths,summary:"تحديث إعدادات دولاري",previousConfig:previous});
        await putDevDraft(env,config);
        return json({ ok: true, ...result }, 200, null, env);
      } catch (error) {
        const code = error?.code || "publish_failed";
        const detail = String(error?.message || "").slice(0, 220);
        return json({ ok: false, error: code, detail }, 409, null, env);
      }
    }
    if (url.pathname === "/api/dev/rollback" && request.method === "POST") {
      const history = await listDevHistory(env), id = String((await request.json()).id || ""), item = history.find(x => x.id === id);
      if (!item?.previousConfig) return json({ ok: false, error: "history_not_found" }, 404);
      const rollbackPrevious = await env.PUSH_STORE.get("dev:last-published", "json") || DEFAULT_DOLARY_CONFIG;
      const config = sanitizeDolaryConfig(item.previousConfig);
      try {
        const publishedIcon = await getDevPublishedIcon(env);
        const manifest = JSON.stringify({id:(env.APP_URL||"https://aehamtech.top/dolary/"),name:config.pwa.name,short_name:config.pwa.shortName,description:config.pwa.description,lang:"ar-IQ",dir:"rtl",start_url:(env.APP_URL||"https://aehamtech.top/dolary/"),scope:(env.APP_URL||"https://aehamtech.top/dolary/"),display:"standalone",background_color:config.pwa.backgroundColor,theme_color:config.pwa.themeColor,icons:iconManifest(publishedIcon || { kind: "generated" })},null,2)+"\n";
        const result=await publishFilesAtomically(env,[{path:"docs/dolary/dolary-config.js",content:configToJs(config)},{path:"docs/dolary/manifest.webmanifest",content:manifest}],"chore: rollback Dolary developer settings");
        await env.PUSH_STORE.put("dev:last-published",JSON.stringify(config));
        await putDevDraft(env,config);
        await addDevHistory(env,{commitSha:result.commitSha,parentSha:result.parentSha,paths:result.paths,summary:"تراجع عن تحديث سابق",previousConfig:rollbackPrevious});
        return json({ ok: true, ...result }, 200, null, env);
      } catch (error) { return json({ ok: false, error: error?.code || "rollback_failed" }, 409, null, env); }
    }
  }
  return null;
}

async function getSharedRateSnapshot(env) {
  if (!env.PUSH_STORE) return null;
  try {
    const snapshot = await env.PUSH_STORE.get(SHARED_RATE_KEY, "json");
    if (!snapshot || !Array.isArray(snapshot.cities) || snapshot.cities.length < 3) return null;
    return snapshot;
  } catch (_) { return null; }
}

async function putSharedRateSnapshot(env, data) {
  if (!env.PUSH_STORE || !data || !Array.isArray(data.cities) || data.cities.length < 3) return;
  try {
    await env.PUSH_STORE.put(SHARED_RATE_KEY, JSON.stringify({
      ok: true,
      source: data.source || "pashadollar-public",
      source_url: data.source_url || MARKET_SOURCE_URL,
      updated_at: data.updated_at || new Date().toISOString(),
      cache_generated_at: new Date().toISOString(),
      cities: data.cities
    }));
  } catch (_) {}
}

async function api(request, env) {
  const developerResponse = await developerRoutes(request, env);
  if (developerResponse) return developerResponse;
  const commercialResponse = await commercialApi(request, env, request.headers.get("Origin"));
  if (commercialResponse) return commercialResponse;
  const origin = request.headers.get("Origin");
  const expectedOrigin = env.APP_ORIGIN || "https://aehamtech.top";
  const requestUrl = new URL(request.url);
  const requestOrigin = requestUrl.origin;
  const allowedOrigins = new Set([expectedOrigin, requestOrigin]);
  if (origin && !allowedOrigins.has(origin)) {
    return json({ ok: false, error: "origin_not_allowed" }, 403);
  }
  // The protected admin broadcast form may arrive without an Origin header
  // (for example from a native HTML form or the Worker's internal handoff).
  // Authentication is still enforced by ADMIN_PASSWORD below.
  if (!origin && request.method !== "GET" &&
      requestUrl.pathname !== "/api/broadcast-form" &&
      requestUrl.pathname !== "/api/broadcast" &&
      requestUrl.pathname !== "/api/admin/notification-image") {
    return json({ ok: false, error: "origin_required" }, 403);
  }

  if (request.method === "OPTIONS") {
    const corsOrigin = origin && allowedOrigins.has(origin) ? origin : expectedOrigin;
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": corsOrigin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept, X-Dolary-Admin-Password",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin"
      }
    });
  }

  const url = new URL(request.url);
  if (url.pathname === "/api/health" && request.method === "GET") {
    const fcmHealth = await getFcmHealth(env);
    return json({
      ok: true,
      service: "dolary-push",
      storageReady: Boolean(env.PUSH_STORE),
      vapidReady: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT),
      androidPushReady: fcmHealth.ready,
      androidPushStatus: fcmHealth.status,
      androidProjectMatch: fcmHealth.projectMatch,
      schedule: "every 10 minutes"
    }, 200, origin, env);
  }
  if (url.pathname === "/api/watchdog/status" && request.method === "GET") {
    const status = await getWatchdogStatus(env);
    return json(status, status.status === "healthy" ? 200 : 503, origin, env);
  }

  if (url.pathname === "/api/watchdog/run" && request.method === "POST") {
    const suppliedPassword = request.headers.get("X-Dolary-Admin-Password") || "";
    if (!env.ADMIN_PASSWORD || suppliedPassword !== env.ADMIN_PASSWORD) {
      return json({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    }

    const status = await runWatchdog(env, {
      refreshRates: async () => {
        const data = await fetchMarketRates();
        await putSharedRateSnapshot(env, data);
        return data;
      }
    });

    return json(status, status.ok ? 200 : 503, origin, env);
  }


  const notificationImagePath = url.pathname.match(NOTIFICATION_IMAGE_ROUTE);
  if (notificationImagePath && request.method === "GET") {
    return notificationImageAssetResponse(env, url.pathname);
  }

  if (url.pathname === "/api/admin/notification-image" && request.method === "POST") {
    return uploadNotificationImage(request, env, origin);
  }

  if (url.pathname === "/api/admin/stats" && request.method === "POST") {
    let suppliedPassword = request.headers.get("X-Dolary-Admin-Password") || "";
    if (!suppliedPassword) {
      try {
        const type = request.headers.get("Content-Type") || "";
        if (type.includes("application/x-www-form-urlencoded")) {
          const form = await request.formData();
          suppliedPassword = String(form.get("password") || "");
        } else if (type.includes("application/json")) {
          const body = await request.json();
          suppliedPassword = String(body?.password || "");
        }
      } catch (_) {}
    }
    if (!env.ADMIN_PASSWORD || suppliedPassword !== env.ADMIN_PASSWORD) return json({ ok: false, error: "admin_not_authorized" }, 401, origin, env);
    if (!env.PUSH_STORE) return json({ ok: false, error: "storage_not_configured" }, 503, origin, env);
    const [webKeys, androidKeys, broadcasts] = await Promise.all([
      listAllPushKeys(env, SUB_PREFIX, MAX_LIST_SIZE),
      listAllPushKeys(env, ANDROID_PREFIX, MAX_ANDROID_LIST_SIZE),
      env.PUSH_STORE.list({ prefix: BROADCAST_PREFIX, limit: 1 })
    ]);
    const items = broadcasts.keys.length
      ? [await env.PUSH_STORE.get(broadcasts.keys[0].name, "json")].filter(Boolean)
      : [];
    return json({
      ok: true,
      diagnostics: {
        adminPasswordConfigured: Boolean(env.ADMIN_PASSWORD),
        pushStoreConfigured: Boolean(env.PUSH_STORE),
        vapidConfigured: Boolean(env.VAPID_PRIVATE_KEY && env.VAPID_PUBLIC_KEY && env.VAPID_SUBJECT),
        androidPushReady: Boolean(env.FCM_SERVICE_ACCOUNT_JSON)
      },
      webSubscriptions: webKeys.length,
      androidSubscriptions: androidKeys.length,
      totalSubscriptions: webKeys.length + androidKeys.length,
      lastBroadcast: items[0] || null,
      recentBroadcasts: items.slice(0, 10)
    }, 200, origin, env);
  }
  if (url.pathname === "/api/config" && request.method === "GET") {
    return json({
      ok: true,
      publicKey: env.VAPID_PUBLIC_KEY || "",
      pushReady: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.PUSH_STORE)
    }, 200, origin, env);
  }

  if (url.pathname === "/api/rates" && request.method === "GET") {
    try {
      let data;
      try {
        data = await fetchMarketRates();
        await putSharedRateSnapshot(env, data);
      } catch (liveError) {
        try {
          data = await fetchCachedMarketRates();
          await putSharedRateSnapshot(env, data);
        } catch (cacheError) {
          data = await getSharedRateSnapshot(env);
          if (!data) data = await fetchCachedMarketRatesAllowStale();
          data.fallback = true;
          data.fallback_reason = "live_source_unavailable_shared_last_known_snapshot";
        }
      }
      const response = json(data, 200, origin, env);
      response.headers.set("Cache-Control", "public, max-age=60, s-maxage=600");
      return response;
    } catch (error) {
      return json({
        ok: false,
        error: "rates_unavailable",
        source: "pashadollar-public",
        detail: String(error && error.message || error)
      }, 502, origin, env);
    }
  }

  if (url.pathname === "/api/android/register" && request.method === "POST") {
    if (!env.PUSH_STORE) return json({ ok: false, error: "storage_not_configured" }, 503, origin, env);
    let body;
    try { body = await request.json(); }
    catch (_) { return json({ ok: false, error: "invalid_json" }, 400, origin, env); }
    const token = cleanFcmToken(body && body.token);
    if (!token) return json({ ok: false, error: "invalid_fcm_token" }, 400, origin, env);

    const id = await fcmTokenId(token);
    const key = ANDROID_PREFIX + id;
    const previous = await env.PUSH_STORE.get(key, "json");
    const now = new Date().toISOString();
    await env.PUSH_STORE.put(key, JSON.stringify({
      token,
      app: "dolary-android",
      createdAt: previous?.createdAt || now,
      updatedAt: now
    }));
    return json({ ok: true, registered: true }, 201, origin, env);
  }

  if (url.pathname === "/api/android/unregister" && request.method === "POST") {
    if (!env.PUSH_STORE) return json({ ok: false, error: "storage_not_configured" }, 503, origin, env);
    let body;
    try { body = await request.json(); }
    catch (_) { return json({ ok: false, error: "invalid_json" }, 400, origin, env); }
    const token = cleanFcmToken(body && body.token);
    if (!token) return json({ ok: false, error: "invalid_fcm_token" }, 400, origin, env);
    await env.PUSH_STORE.delete(ANDROID_PREFIX + await fcmTokenId(token));
    return json({ ok: true, removed: true }, 200, origin, env);
  }

  if (!env.PUSH_STORE) {
    return json({ ok: false, error: "storage_not_configured" }, 503, origin, env);
  }

  if (url.pathname === "/api/subscribe" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return json({ ok: false, error: "invalid_json" }, 400, origin, env);
    }

    const subscription = cleanSubscription(body && body.subscription);
    if (!subscription) {
      return json({ ok: false, error: "invalid_subscription" }, 400, origin, env);
    }
    // Web Push مسموح فقط للتطبيق المثبت PWA، وليس لصفحة الموقع العادية.
    if (body.clientType !== "pwa" || body.displayMode !== "standalone") {
      return json({ ok: false, error: "pwa_only" }, 403, origin, env);
    }
    const rule = cleanRule(body.rule);
    if (rule === undefined) {
      return json({ ok: false, error: "invalid_price_rule" }, 400, origin, env);
    }

    const id = await endpointId(subscription.endpoint);
    const key = SUB_PREFIX + id;
    const previous = await env.PUSH_STORE.get(key, "json");
    const sameRule = previous && JSON.stringify(previous.rule || null) === JSON.stringify(rule || null);
    const record = {
      subscription,
      rule,
      lastRate: sameRule ? previous.lastRate : null,
      createdAt: previous && previous.createdAt ? previous.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await env.PUSH_STORE.put(key, JSON.stringify(record));
    return json({ ok: true, subscriptionId: id, ruleEnabled: Boolean(rule) }, 201, origin, env);
  }

  if (url.pathname === "/api/remove-rule" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return json({ ok: false, error: "invalid_json" }, 400, origin, env);
    }
    const subscription = cleanSubscription(body && body.subscription);
    if (!subscription) return json({ ok: false, error: "invalid_subscription" }, 400, origin, env);
    const id = await endpointId(subscription.endpoint);
    const key = SUB_PREFIX + id;
    const record = await env.PUSH_STORE.get(key, "json");
    if (!record) return json({ ok: true, removed: false }, 200, origin, env);
    record.rule = null;
    record.lastRate = null;
    record.updatedAt = new Date().toISOString();
    await env.PUSH_STORE.put(key, JSON.stringify(record));
    return json({ ok: true, removed: true }, 200, origin, env);
  }

  if (url.pathname === "/api/unsubscribe" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return json({ ok: false, error: "invalid_json" }, 400, origin, env);
    }
    const subscription = cleanSubscription(body && body.subscription);
    if (!subscription) return json({ ok: false, error: "invalid_subscription" }, 400, origin, env);
    const id = await endpointId(subscription.endpoint);
    await env.PUSH_STORE.delete(SUB_PREFIX + id);
    return json({ ok: true, removed: true }, 200, origin, env);
  }

  if (url.pathname === "/api/test" && request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return json({ ok: false, error: "invalid_json" }, 400, origin, env);
    }
    const subscription = cleanSubscription(body && body.subscription);
    if (!subscription) return json({ ok: false, error: "invalid_subscription" }, 400, origin, env);
    const id = await endpointId(subscription.endpoint);
    const record = await env.PUSH_STORE.get(SUB_PREFIX + id, "json");
    if (!record) return json({ ok: false, error: "subscription_not_found" }, 404, origin, env);

    try {
      const result = await deliver(subscription, {
        title: "دولاري",
        body: "تم تفعيل إشعارات دولاري على هذا الجهاز بنجاح.",
        url: (env.APP_URL || "https://aehamtech.top/dolary/") + "?pwa-notifications=1#pwa-notifications",
        id: "test-" + Date.now()
      }, env);
      if (result.status === 404 || result.status === 410) {
        await env.PUSH_STORE.delete(SUB_PREFIX + id);
        return json({ ok: false, error: "subscription_expired" }, 410, origin, env);
      }
      if (!result.ok) {
        return json({ ok: false, error: "push_service_rejected", status: result.status }, 502, origin, env);
      }
      return json({ ok: true, delivered: true }, 200, origin, env);
    } catch (error) {
      return json({ ok: false, error: "push_send_failed" }, 500, origin, env);
    }
  }


  if (url.pathname === "/admin-icon.svg" && request.method === "GET") {
    return new Response("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 512\"><defs><linearGradient id=\"bg\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#073b8f\"/><stop offset=\"1\" stop-color=\"#06142f\"/></linearGradient><linearGradient id=\"gold\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#fff1a8\"/><stop offset=\".45\" stop-color=\"#ffc72c\"/><stop offset=\"1\" stop-color=\"#e58a00\"/></linearGradient><linearGradient id=\"blue\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop stop-color=\"#43a5ff\"/><stop offset=\"1\" stop-color=\"#0759db\"/></linearGradient><filter id=\"shadow\"><feDropShadow dx=\"0\" dy=\"10\" stdDeviation=\"12\" flood-opacity=\".35\"/></filter></defs><rect width=\"512\" height=\"512\" rx=\"104\" fill=\"url(#bg)\"/><rect x=\"18\" y=\"18\" width=\"476\" height=\"476\" rx=\"92\" fill=\"none\" stroke=\"url(#gold)\" stroke-width=\"10\"/><circle cx=\"370\" cy=\"145\" r=\"74\" fill=\"#0b5bcf\" opacity=\".5\"/><path d=\"M328 145c38-42 93-50 133-18M319 165c46-24 91-20 124 7\" fill=\"none\" stroke=\"#6fc2ff\" stroke-width=\"8\" stroke-linecap=\"round\" opacity=\".8\"/><g filter=\"url(#shadow)\"><path d=\"M82 205 L275 130 L340 235 L146 311 Z\" fill=\"#fff\"/><path d=\"M82 205 L146 311 L116 330 L55 226 Z\" fill=\"url(#blue)\"/><path d=\"M275 130 L340 235 L316 258 L249 153 Z\" fill=\"url(#gold)\"/><path d=\"M143 305 L190 287 L224 364 L174 383 Z\" fill=\"url(#blue)\" stroke=\"#fff\" stroke-width=\"8\"/></g><path d=\"M349 207c27 10 43 32 47 61M373 187c42 15 67 47 73 91M394 168c57 20 91 61 99 120\" fill=\"none\" stroke=\"url(#gold)\" stroke-width=\"13\" stroke-linecap=\"round\"/><g filter=\"url(#shadow)\"><path d=\"M346 310c0-31 18-54 44-66v-12c0-10 8-18 18-18s18 8 18 18v12c26 12 44 35 44 66v17l13 20H333l13-20z\" fill=\"url(#gold)\"/><circle cx=\"408\" cy=\"365\" r=\"16\" fill=\"#e89500\"/><circle cx=\"458\" cy=\"281\" r=\"27\" fill=\"#ef3d2f\" stroke=\"#fff\" stroke-width=\"5\"/><text x=\"458\" y=\"291\" text-anchor=\"middle\" font-family=\"Arial,sans-serif\" font-size=\"25\" font-weight=\"800\" fill=\"#fff\">1</text></g><rect x=\"72\" y=\"392\" width=\"368\" height=\"76\" rx=\"30\" fill=\"#071b49\" stroke=\"url(#gold)\" stroke-width=\"4\"/><text x=\"256\" y=\"438\" text-anchor=\"middle\" direction=\"rtl\" font-family=\"Tahoma,Arial,sans-serif\" font-size=\"48\" font-weight=\"900\" fill=\"#fff\">دولاري</text></svg>", {headers: {"Content-Type":"image/svg+xml; charset=utf-8","Cache-Control":"public, max-age=31536000, immutable"}});
  }

  if (url.pathname === "/admin-manifest.webmanifest" && request.method === "GET") {
    return new Response("{\"name\":\"دولاري | لوحة الإشعار العام\",\"short_name\":\"دولاري أدمن\",\"start_url\":\"/admin\",\"scope\":\"/admin\",\"display\":\"standalone\",\"background_color\":\"#0b0b0f\",\"theme_color\":\"#071b49\",\"lang\":\"ar\",\"dir\":\"rtl\",\"icons\":[{\"src\":\"/admin-icon.svg\",\"sizes\":\"512x512\",\"type\":\"image/svg+xml\",\"purpose\":\"any maskable\"}]}", {headers: {"Content-Type":"application/manifest+json; charset=utf-8","Cache-Control":"public, max-age=3600"}});
  }

  if (url.pathname === "/admin" && request.method === "GET") {
    return new Response(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#071b49"><meta http-equiv="Cache-Control" content="no-store, no-cache, must-revalidate, max-age=0"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><link rel="manifest" href="/admin-manifest.webmanifest"><link rel="icon" type="image/svg+xml" href="/admin-icon.svg"><link rel="apple-touch-icon" href="/admin-icon.svg"><title>دولاري | الإشعار العام</title><style>
      *{box-sizing:border-box}body{margin:0;background:#0b0b0f;color:#f7f7fb;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;min-height:100vh;display:grid;place-items:center;padding:20px}
      .card{width:min(560px,100%);background:#17171d;border:1px solid #2b2b35;border-radius:24px;padding:24px;box-shadow:0 20px 60px #0008}.brand{font-size:26px;font-weight:800;margin-bottom:6px}.sub{color:#a7a7b2;margin-bottom:22px}
      label{display:block;font-weight:700;margin:14px 0 7px}input,textarea{width:100%;border:1px solid #343440;background:#101016;color:#fff;border-radius:14px;padding:13px;font:inherit;outline:none}textarea{min-height:130px;resize:vertical}
      button{width:100%;border:0;border-radius:14px;padding:14px;margin-top:18px;background:#fff;color:#111;font-weight:800;font-size:16px;cursor:pointer}.status{margin-top:16px;padding:12px;border-radius:12px;background:#101016;color:#bfc0ca;white-space:pre-wrap}
      .hint{font-size:12px;color:#888995;margin-top:12px;line-height:1.6}.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:16px 0}.stat{background:#101016;border:1px solid #292934;border-radius:14px;padding:12px}.stat b{display:block;font-size:22px;margin-top:4px}.stat span{font-size:12px;color:#9999a5}.row{display:flex;gap:10px}.row button{flex:1}.test{background:#27365f;color:#fff}.history{margin-top:12px;font-size:12px;color:#bfc0ca;white-space:pre-wrap}
      .admin-tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:18px 0 12px}.admin-tab{width:100%;margin:0;background:#101016;color:#9fa6b8;border:1px solid #2c2d37}.admin-tab.active{background:#fff;color:#111;border-color:#fff}.target-group{border:1px solid #343440;border-radius:14px;margin:14px 0;padding:12px}.target-group legend{padding:0 7px;font-weight:800}.target-options{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.target-option{display:flex;align-items:center;justify-content:center;gap:8px;margin:0;padding:11px;border:1px solid #2b2b35;border-radius:12px;background:#101016;cursor:pointer}.target-option input{width:auto;margin:0}.notification-image-box{border:1px solid #343440;background:#101016;border-radius:14px;padding:12px}.notification-image-preview{margin-top:10px;border-radius:12px;overflow:hidden;border:1px solid #2b2b35;background:#0b0b0f}.notification-image-preview img{display:block;width:100%;max-height:220px;object-fit:contain}.notification-image-picker{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px}.notification-image-picker span{font-size:12px;color:#8f909e}.notification-live-preview{margin-top:12px}.notification-live-title{font-size:12px;color:#8f909e;margin-bottom:7px}.notification-live-card{display:flex;align-items:flex-start;gap:10px;padding:12px;border:1px solid #30303a;border-radius:16px;background:linear-gradient(180deg,#17171f,#101016);box-shadow:0 8px 24px rgba(0,0,0,.22);direction:rtl}.notification-live-icon{width:38px;height:38px;flex:0 0 38px;border-radius:11px;background:#111827;color:#f5c451;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px}.notification-live-main{min-width:0;flex:1}.notification-live-app{font-size:11px;color:#8f909e;margin-bottom:3px}.notification-live-heading{font-size:14px;font-weight:800;color:#fff;line-height:1.35}.notification-live-body{font-size:12px;color:#c7c7d0;line-height:1.5;margin-top:3px}.notification-live-image{width:76px;height:76px;flex:0 0 76px;border-radius:12px;overflow:hidden;background:#0b0b0f;border:1px solid #2b2b35}.notification-live-image img{display:block;width:100%;height:100%;object-fit:cover}.notification-image-meta{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap}.secondary-button{width:auto!important;margin:0!important;padding:9px 12px!important;font-size:13px!important}.hidden{display:none!important}@media(max-width:480px){.target-options{grid-template-columns:1fr}.notification-image-meta{align-items:flex-start;flex-direction:column}.secondary-button{width:100%!important}}.admin-panel.hidden{display:none!important}
      .commercial-head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin:16px 0}.commercial-title{font-size:22px;font-weight:800}.commercial-sub{font-size:12px;color:#8f909e;margin-top:5px;line-height:1.6}.commercial-actions{display:flex;gap:8px;flex-wrap:wrap}.commercial-btn{display:inline-flex;align-items:center;justify-content:center;width:auto;margin:0;padding:10px 13px;border-radius:12px;background:#fff;color:#111;text-decoration:none;font-weight:800;font-size:13px}.commercial-btn.secondary{background:#27365f;color:#fff}
      .commercial-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}.commercial-stat{background:#101016;border:1px solid #292934;border-radius:14px;padding:12px}.commercial-stat b{display:block;font-size:22px;margin-top:4px}.commercial-stat span{font-size:12px;color:#9999a5}
      .commercial-status{margin:12px 0;padding:12px;border-radius:12px;background:#101016;color:#bfc0ca;white-space:pre-wrap}.commercial-block{margin-top:14px;border-top:1px solid #292934;padding-top:14px}.commercial-block-head{display:flex;justify-content:space-between;gap:12px;margin-bottom:8px}.commercial-block-head b{font-size:16px}.commercial-block-head small{display:block;color:#888995;font-size:11px;margin-top:4px}
      .commercial-item{background:#101016;border:1px solid #292934;border-radius:16px;padding:12px;margin-top:9px}.commercial-item-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.commercial-item-title{font-weight:800}.commercial-badge{padding:4px 8px;border-radius:999px;background:#22232b;color:#c7c9d3;font-size:11px}.commercial-meta{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:10px 0}.commercial-meta>div{background:#15161d;border-radius:11px;padding:8px}.commercial-meta span{display:block;font-size:10px;color:#7f8290}.commercial-meta b{display:block;font-size:12px;margin-top:3px;word-break:break-word}.commercial-row{display:flex;gap:8px;flex-wrap:wrap}.commercial-row button,.commercial-row a{width:auto;margin:0;font-size:12px;padding:9px 11px}.commercial-empty{padding:14px;border-radius:12px;background:#101016;color:#8f909e;font-size:12px}
      .campaign-form-wrap{margin-top:12px;padding:14px;border:1px solid #2b3347;border-radius:18px;background:#0d131f}.campaign-form-wrap.hidden{display:none!important}.campaign-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.campaign-grid>div{min-width:0}.campaign-grid .campaign-span{grid-column:1/-1}
      select,input[type="url"],input[type="datetime-local"]{width:100%;border:1px solid #343440;background:#101016;color:#fff;border-radius:14px;padding:12px 13px;font:inherit;outline:none}
      .campaign-help{display:block;font-size:10px;color:#7f8798;margin-top:6px;line-height:1.7}.campaign-preview{margin-top:10px;max-height:220px;overflow:hidden;border-radius:14px;border:1px solid #2b3347;background:#080c14}.campaign-preview img{display:block;width:100%;height:auto;max-height:220px;object-fit:cover}.campaign-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}.campaign-summary .commercial-stat{padding:11px}.campaign-form-actions{justify-content:flex-start}.campaign-form-actions .commercial-btn{min-width:130px}.campaign-item-media{margin-top:10px;border-radius:14px;overflow:hidden;border:1px solid #2b3347;background:#080c14}.campaign-item-media img{display:block;width:100%;max-height:180px;object-fit:cover}.campaign-metrics{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.campaign-metric{padding:6px 9px;border-radius:999px;background:#151b28;border:1px solid #252e42;color:#aebbd0;font-size:11px}.campaign-metric b{color:#fff}.campaign-state-scheduled{color:#f6d58b}.campaign-state-active{color:#7ef0c0}.campaign-state-paused{color:#f5b4a8}.campaign-state-completed,.campaign-state-cancelled{color:#8f97a9}
      @media(max-width:620px){.campaign-grid{grid-template-columns:1fr}.campaign-grid .campaign-span{grid-column:auto}.campaign-summary{grid-template-columns:1fr 1fr}.campaign-form-actions .commercial-btn{flex:1}}
      @media(max-width:480px){.commercial-empty{padding:14px;border-radius:12px;background:#101016;color:#8f909e;font-size:12px}
      @media(max-width:480px){.commercial-stats{grid-template-columns:1fr}.commercial-head{align-items:flex-start;flex-direction:column}.commercial-actions{width:100%}.commercial-btn{flex:1}.commercial-meta{grid-template-columns:1fr}}
    </style></head><body><main class="card"><div class="brand">دولاري</div><div class="sub">لوحة الإشعار العام — Android + iPhone</div>
    <div class="admin-tabs" role="tablist" aria-label="أقسام لوحة دولاري"><button type="button" class="admin-tab active" id="tabNotifications" role="tab" aria-selected="true" aria-controls="notificationsPanel">الإشعارات</button><button type="button" class="admin-tab" id="tabCommercial" role="tab" aria-selected="false" aria-controls="commercialPanel">الإعلانات التجارية</button></div><section id="notificationsPanel" class="admin-panel" role="tabpanel" aria-labelledby="tabNotifications"><form id="broadcastForm" method="POST" action="/api/broadcast-form"><input id="broadcastId" name="broadcastId" type="hidden" value="">
     <label>كلمة مرور الإدارة</label><input id="p" name="password" type="password" autocomplete="current-password" placeholder="كلمة مرور الإدارة" required>
     <label>عنوان الإشعار</label><input id="t" name="title" maxlength="120" placeholder="مثلاً: تنبيه مهم" required>
     <label>نص الإشعار</label><textarea id="b" name="body" maxlength="1000" placeholder="اكتب الرسالة التي تريد إرسالها للمستخدمين..." required></textarea>
     <fieldset class="target-group"><legend>إرسال إلى</legend><div class="target-options" role="radiogroup" aria-label="جمهور الإشعار">
       <label class="target-option"><input type="radio" name="target" value="all" checked><span>الكل</span></label>
       <label class="target-option"><input type="radio" name="target" value="android"><span>Android</span></label>
       <label class="target-option"><input type="radio" name="target" value="pwa"><span>PWA</span></label>
     </div></fieldset>
     <label>صورة الإشعار — اختياري</label><div class="notification-image-box">
       <div class="notification-image-picker"><button id="pickNotificationImage" type="button" class="secondary-button">اختيار صورة من الجهاز</button><span id="notificationImagePickerHint">JPG أو PNG أو WebP</span></div><input id="notificationImage" name="notificationImage" type="file" accept="image/jpeg,image/png,image/webp" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">
       <input id="notificationImageUrl" name="imageUrl" type="hidden" value="">
       <div id="notificationImagePreviewWrap" class="notification-image-preview hidden"><img id="notificationImagePreview" alt="معاينة صورة الإشعار"></div><div id="notificationLivePreview" class="notification-live-preview hidden" aria-live="polite"><div class="notification-live-title">معاينة الإشعار</div><div class="notification-live-card"><div class="notification-live-icon">د</div><div class="notification-live-main"><div class="notification-live-app">دولاري</div><div id="notificationLiveTitle" class="notification-live-heading">عنوان الإشعار</div><div id="notificationLiveBody" class="notification-live-body">نص الإشعار سيظهر هنا</div></div><div id="notificationLiveImageWrap" class="notification-live-image hidden"><img id="notificationLiveImage" alt="معاينة صورة الإشعار"></div></div></div>
       <div class="notification-image-meta"><span id="notificationImageMeta">لم يتم اختيار صورة.</span><button id="removeNotificationImage" type="button" class="test secondary-button">حذف الصورة</button></div>
       <small class="hint">JPG أو PNG أو WebP، بحد أقصى 5MB. تُرفع الصورة كـasset منفصل ولا تدخل داخل JSON.</small>
     </div>
     <label>رابط عند الضغط — اختياري</label><input id="notificationUrl" name="url" type="url" maxlength="2000" placeholder="https://example.com/">
     <small class="hint">إذا تركته فارغًا، يفتح نفس وجهة إشعارات دولاري الحالية. على PWA يبقى التحقق الأمني الحالي للرابط كما هو.</small>
     <div class="stats"><div class="stat"><span>أجهزة PWA المسجلة</span><b id="webCount">—</b></div><div class="stat"><span>أجهزة Android المسجلة</span><b id="androidCount">—</b></div><div class="stat"><span>آخر إرسال ناجح</span><b id="lastSent">—</b></div><div class="stat"><span>آخر فشل</span><b id="lastFailed">—</b></div></div><div class="row"><button id="send" type="submit">إرسال الإشعار للجميع</button><button id="test" type="button" class="test">إرسال تجريبي</button></div><button id="refreshStats" type="button" class="test" style="margin-top:10px">تحديث إحصائيات الأجهزة</button><div id="s" class="status">جاهز للإرسال.</div><div id="history" class="history">نسخة لوحة الإشعارات: 28-11-2026 — اكتب كلمة المرور لقراءة حالة الأجهزة.</div></form></section><section id="commercialPanel" class="admin-panel hidden" role="tabpanel" aria-labelledby="tabCommercial"><div class="commercial-head"><div><div class="commercial-title">الإعلانات التجارية</div><div class="commercial-sub">طلبات الإعلان والدفع اليدوي عبر واتساب — من نفس لوحة دولاري.</div></div><div class="commercial-actions"><button id="commercialRefresh" type="button" class="commercial-btn secondary">تحديث</button><a class="commercial-btn" href="https://aehamtech.top/dolary/advertise.html" target="_blank" rel="noopener noreferrer">صفحة أعلن معنا ↗</a></div></div><div class="commercial-stats"><div class="commercial-stat"><span>طلبات قيد المراجعة</span><b id="commercialPendingRequests">—</b></div><div class="commercial-stat"><span>اشتراكات بانتظار الدفع</span><b id="commercialPendingSubscriptions">—</b></div><div class="commercial-stat"><span>اشتراكات مفعّلة</span><b id="commercialActiveSubscriptions">—</b></div></div><div id="commercialStatus" class="commercial-status">افتح قسم الإعلانات لتحميل البيانات.</div><div class="commercial-block"><div class="commercial-block-head"><div><b>طلبات الإعلان</b><small>رقم واتساب يظهر هنا للتواصل والدفع.</small></div></div><div id="commercialRequests"></div></div><div class="commercial-block"><div class="commercial-block-head"><div><b>الاشتراكات</b><small>بعد استلام الدفع، فعّل الاشتراك من هنا.</small></div></div><div id="commercialSubscriptions"></div></div>
<div class="commercial-block campaign-manager">
  <div class="commercial-block-head">
    <div><b>مدير الحملات الإعلانية</b><small>من هنا تحول الاشتراك المدفوع إلى إعلان فعلي يظهر داخل دولاري.</small></div>
    <button id="campaignNew" type="button" class="commercial-btn">+ إنشاء إعلان</button>
  </div>
  <div id="campaignFormWrap" class="campaign-form-wrap hidden">
    <form id="campaignForm" class="campaign-form" novalidate>
      <div class="campaign-grid">
        <div><label for="campaignBusiness">النشاط التجاري *</label><select id="campaignBusiness" required><option value="">جاري تحميل الأنشطة…</option></select></div>
        <div><label for="campaignName">اسم الإعلان *</label><input id="campaignName" required maxlength="160" placeholder="مثلاً: خصم 20% على العطور"></div>
        <div><label for="campaignPlacement">أماكن الظهور * <span class="small">حسب الخطة</span></label><select id="campaignPlacement" multiple size="4" required>
          <option value="home_top">الرئيسية — أعلى الصفحة</option>
          <option value="home_middle" selected>الرئيسية — وسط الصفحة</option>
          <option value="province_top">صفحة المحافظة</option>
          <option value="favorites">المفضلة</option>
          <option value="business_list">قائمة الأنشطة</option>
          <option value="business_detail">صفحة النشاط</option>
        </select><small class="campaign-help">الأساسية: موضع واحد • المميزة: حتى 3 مواضع • الاحترافية: حتى 6 مواضع.</small></div>
        <div><label for="campaignPlatform">الظهور على</label><select id="campaignPlatform" disabled>
          <option value="all">الموقع + التطبيق</option>
        </select><small class="campaign-help">كل الإعلانات التجارية المدفوعة تظهر على موقع دولاري وتطبيق دولاري.</small></div>
        <div><label for="campaignProvince">استهداف المحافظة</label><select id="campaignProvince">
          <option value="">كل المحافظات</option>
          <option value="baghdad">بغداد</option><option value="basra">البصرة</option><option value="mosul">الموصل</option><option value="erbil">أربيل</option><option value="slemani">السليمانية</option><option value="duhok">دهوك</option><option value="kirkuk">كركوك</option><option value="anbar">الأنبار</option><option value="diyala">ديالى</option><option value="saladin">صلاح الدين</option><option value="najaf">النجف</option><option value="karbala">كربلاء</option><option value="babylon">بابل</option><option value="wasit">واسط</option><option value="qadisiyah">القادسية</option><option value="maysan">ميسان</option><option value="dhi-qar">ذي قار</option><option value="muthanna">المثنى</option><option value="halabja">حلبجة</option>
        </select></div>
        <div><label for="campaignDistrict">القضاء / المنطقة</label><input id="campaignDistrict" maxlength="120" placeholder="اختياري"></div>
        <div class="campaign-span">
          <label for="campaignCreativeFile">صورة الإعلان</label>
          <input id="campaignCreativeFile" type="file" accept="image/jpeg,image/png,image/webp">
          <div id="campaignPreview" class="campaign-preview hidden"><img id="campaignPreviewImg" alt="معاينة الإعلان"></div>
          <small class="campaign-help">ارفع JPG أو PNG أو WebP بحد أقصى 5MB. يمكنك أيضًا استخدام رابط صورة مباشر كبديل.</small>
        </div>
        <div class="campaign-span">
          <label for="campaignCreativeUrl">رابط صورة بديل</label>
          <input id="campaignCreativeUrl" type="url" maxlength="500" placeholder="https://.../ad.jpg">
          <small class="campaign-help">إذا اخترت صورة من الجهاز، تكون هي المعتمدة وتسبق الرابط.</small>
        </div>
        <div class="campaign-span">
          <label for="campaignDestinationUrl">رابط الوجهة عند الضغط على الإعلان</label>
          <input id="campaignDestinationUrl" type="url" maxlength="2000" placeholder="https://example.com/خصم-اليوم">
          <small class="campaign-help">الصورة وزر «عرض» يفتحان هذا الرابط. اتركه فارغًا للرجوع لصفحة النشاط داخل دولاري.</small>
        </div>
        <div><label for="campaignStarts">تاريخ البداية *</label><input id="campaignStarts" type="datetime-local" required></div>
        <div><label for="campaignEnds">تاريخ النهاية *</label><input id="campaignEnds" type="datetime-local" required></div>
      </div>
      <div id="campaignFormStatus" class="commercial-status">اختر نشاطًا لديه اشتراك مفعّل ثم جهّز الحملة.</div>
      <div class="commercial-row campaign-form-actions">
        <button class="commercial-btn" type="submit">حفظ وجدولة الإعلان</button>
        <button class="commercial-btn secondary" id="campaignCancel" type="button">إلغاء</button>
      </div>
    </form>
  </div>
  <div id="campaignSummary" class="campaign-summary"></div>
  <div id="campaignsList"></div>
</div>
</section>
    <div class="hint">المفتاح لا يُحفظ في الصفحة. الإرسال يتم عبر Worker آمن باستخدام Secret.</div>
    </main><script>
      (() => {
        const form=document.getElementById("broadcastForm"),p=document.getElementById("p"),t=document.getElementById("t"),b=document.getElementById("b");
        const s=document.getElementById("s"),send=document.getElementById("send"),test=document.getElementById("test");
        const refreshStats=document.getElementById("refreshStats"),webCount=document.getElementById("webCount"),androidCount=document.getElementById("androidCount"),lastSent=document.getElementById("lastSent"),lastFailed=document.getElementById("lastFailed"),history=document.getElementById("history");
        const imageInput=document.getElementById("notificationImage"),pickNotificationImage=document.getElementById("pickNotificationImage"),imagePreviewWrap=document.getElementById("notificationImagePreviewWrap"),imagePreview=document.getElementById("notificationImagePreview"),imageMeta=document.getElementById("notificationImageMeta"),removeImage=document.getElementById("removeNotificationImage"),notificationUrl=document.getElementById("notificationUrl"),notificationLivePreview=document.getElementById("notificationLivePreview"),notificationLiveTitle=document.getElementById("notificationLiveTitle"),notificationLiveBody=document.getElementById("notificationLiveBody"),notificationLiveImageWrap=document.getElementById("notificationLiveImageWrap"),notificationLiveImage=document.getElementById("notificationLiveImage");
        if(!form||!p||!t||!b||!s||!send||!test)return;
        try { p.value=sessionStorage.getItem("dolary_admin_password")||""; } catch (_) { p.value=""; }
        const MAX_CLIENT_IMAGE_BYTES=5*1024*1024;
        const STATS_TIMEOUT_MS=8000;
        let statsTimer=null,statsController=null,statsSequence=0,imageObjectUrl="",selectedImageFile=null,selectedImageFingerprint="",uploadedImageUrl="",uploadedImageFingerprint="";
        const targetInputs=()=>[...form.querySelectorAll('input[name="target"]')];
        const selectedTarget=()=>targetInputs().find(x=>x.checked)?.value||"all";
        const targetLabel=v=>v==="android"?"Android":v==="pwa"?"PWA":"الكل";
        const targetButtonLabel=v=>v==="android"?"إرسال إلى Android":v==="pwa"?"إرسال إلى PWA":"إرسال للجميع";
        function setSendLabel(){if(!send.disabled)send.textContent=targetButtonLabel(selectedTarget());}
        function notificationImageFingerprint(file){
          if(!file)return "";
          return [file.name||"",file.size||0,file.lastModified||0,String(file.type||"").toLowerCase()].join("\u0000");
        }
        function updateNotificationLivePreview(file){const title=t.value.trim()||"عنوان الإشعار";const body=b.value.trim()||"نص الإشعار سيظهر هنا";notificationLiveTitle.textContent=title;notificationLiveBody.textContent=body;if(file){notificationLiveImageWrap.classList.remove("hidden");try{notificationLiveImage.src=URL.createObjectURL(file)}catch(_){notificationLiveImage.removeAttribute("src")}}else{notificationLiveImageWrap.classList.add("hidden");notificationLiveImage.removeAttribute("src")}notificationLivePreview.classList.toggle("hidden",!file)}
        function showImagePreview(file){
          if(imageObjectUrl){try{URL.revokeObjectURL(imageObjectUrl)}catch(_){ }imageObjectUrl="";}
          if(!file){imagePreviewWrap.classList.add("hidden");imagePreview.removeAttribute("src");imageMeta.textContent="لم يتم اختيار صورة.";updateNotificationLivePreview(null);return;}
          imageMeta.textContent="تم اختيار الصورة: "+file.name+" — "+Math.max(1,Math.round(file.size/1024))+"KB";updateNotificationLivePreview(file);
          try{
            imageObjectUrl=URL.createObjectURL(file);
            imagePreview.src=imageObjectUrl;
            imagePreviewWrap.classList.remove("hidden");
          }catch(_){
            imagePreview.removeAttribute("src");
            imagePreviewWrap.classList.add("hidden");
          }
        }
        function notificationImageType(file){
          const mime=String(file?.type||"").toLowerCase();
          if(["image/jpeg","image/png","image/webp"].includes(mime))return mime;
          const name=String(file?.name||"").toLowerCase();
          if(/\\.jpe?g$/.test(name))return "image/jpeg";
          if(/\\.png$/.test(name))return "image/png";
          if(/\\.webp$/.test(name))return "image/webp";
          return "";
        }
        async function prepareNotificationImage(file){
          if(!file)return null;
          const type=notificationImageType(file);
          if(!type)throw new Error("اختار JPG أو PNG أو WebP فقط.");
          if(file.size>MAX_CLIENT_IMAGE_BYTES)throw new Error("حجم الصورة أكبر من 5MB.");
          let signature;
          try{signature=new Uint8Array(await file.slice(0,32).arrayBuffer())}catch(_){throw new Error("تعذر قراءة ملف الصورة.")}
          let detected="";
          if(signature.length>=8&&signature[0]===0x89&&signature[1]===0x50&&signature[2]===0x4E&&signature[3]===0x47&&signature[4]===0x0D&&signature[5]===0x0A&&signature[6]===0x1A&&signature[7]===0x0A)detected="image/png";
          else if(signature.length>=3&&signature[0]===0xFF&&signature[1]===0xD8&&signature[2]===0xFF)detected="image/jpeg";
          else if(signature.length>=12&&signature[0]===0x52&&signature[1]===0x49&&signature[2]===0x46&&signature[3]===0x46&&signature[8]===0x57&&signature[9]===0x45&&signature[10]===0x42&&signature[11]===0x50)detected="image/webp";
          if(detected!==type)throw new Error("محتوى الصورة لا يطابق نوع الملف.");
          if(file.size<=2*1024*1024){
            return file.type===type?file:new File([file],file.name,{type,lastModified:file.lastModified||Date.now()});
          }
          try{
            const image=await new Promise((resolve,reject)=>{const u=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(u);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(u);reject(new Error("تعذر قراءة الصورة."))};img.src=u});
            const maxSide=1600,iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height,scale=Math.min(1,maxSide/Math.max(iw,ih));
            const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(iw*scale));canvas.height=Math.max(1,Math.round(ih*scale));const ctx=canvas.getContext("2d");if(!ctx)return file;ctx.drawImage(image,0,0,canvas.width,canvas.height);
            const blob=await new Promise((resolve,reject)=>canvas.toBlob(x=>x?resolve(x):reject(new Error("تعذر ضغط الصورة.")),type,0.9));if(!blob||blob.size>=file.size)return file;return new File([blob],file.name,{type:blob.type||type,lastModified:Date.now()});
          }catch(error){throw error instanceof Error?error:new Error("تعذر قراءة الصورة.")}
        }
        async function uploadSelectedImage(password){
          const fingerprint=notificationImageFingerprint(selectedImageFile);
          if(!selectedImageFile)return "";
          if(uploadedImageUrl&&uploadedImageFingerprint===fingerprint)return uploadedImageUrl;
          uploadedImageUrl="";
          uploadedImageFingerprint="";
          let file;
          try{
            file=await prepareNotificationImage(selectedImageFile);
            imageMeta.textContent="جاري رفع الصورة...";
            const fd=new FormData();fd.append("image",file,file.name||"notification");
            const r=await fetch("/api/admin/notification-image",{method:"POST",headers:{"X-Dolary-Admin-Password":password},body:fd,cache:"no-store"});
            const d=await r.json().catch(()=>({}));
            if(!r.ok||d.ok!==true)throw new Error(d.error||("فشل رفع صورة الإشعار ("+r.status+")."));
            const candidate=String(d.imageUrl||"").trim();
            if(!candidate)throw new Error("الخادم لم يُرجع imageUrl.");
            let parsed;
            try{parsed=new URL(candidate,window.location.origin)}catch(_){throw new Error("imageUrl غير صالح.")}
            if(parsed.origin!==window.location.origin||!/^\/api\/admin\/notification-image\/[a-f0-9-]{36}\.(jpg|png|webp)$/i.test(parsed.pathname))throw new Error("imageUrl غير صالح.");
            uploadedImageUrl=parsed.toString();
            uploadedImageFingerprint=fingerprint;
            const imageUrlField=document.getElementById("notificationImageUrl");
            if(imageUrlField)imageUrlField.value=uploadedImageUrl;
            imageMeta.textContent="تم رفع الصورة بنجاح — "+file.name+" — "+Math.max(1,Math.round((d.size||file.size)/1024))+"KB";
            console.info("[notification-image] upload success",{name:file.name,size:file.size,type:file.type||"unknown"});
            return uploadedImageUrl;
          }catch(error){
            uploadedImageUrl="";
            uploadedImageFingerprint="";
            const reason=String(error?.message||"خطأ غير معروف");
            imageMeta.textContent="فشل رفع الصورة: "+reason;
            const failure=new Error(reason);
            failure.code="IMAGE_UPLOAD_FAILED";
            throw failure;
          }
        }
        function clearSelectedImage(){selectedImageFile=null;selectedImageFingerprint="";uploadedImageUrl="";uploadedImageFingerprint="";imageInput.value="";const imageUrlField=document.getElementById("notificationImageUrl");if(imageUrlField)imageUrlField.value="";showImagePreview(null);}
        function savePending(payload){try{sessionStorage.setItem("dolary_pending_broadcast",JSON.stringify(payload))}catch(_){}}
        function readPending(){try{return JSON.parse(sessionStorage.getItem("dolary_pending_broadcast")||"null")}catch(_){return null}}
        function clearPending(){try{sessionStorage.removeItem("dolary_pending_broadcast")}catch(_){}}
        async function stats(){
          const password=p.value.trim();if(!password){history.textContent="اكتب كلمة مرور الإدارة حتى تظهر إحصائيات الأجهزة.";return}
          const requestId=++statsSequence;
          if(statsController){try{statsController.abort()}catch(_){}}
          const controller=new AbortController();
          statsController=controller;
          const timeoutId=setTimeout(()=>controller.abort(),STATS_TIMEOUT_MS);
          history.textContent="جاري تحديث إحصائيات الأجهزة...";
          try{
            const r=await fetch("/api/admin/stats",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json","X-Dolary-Admin-Password":password},body:JSON.stringify({password}),cache:"no-store",signal:controller.signal});
            const d=await r.json().catch(()=>({}));
            if(requestId!==statsSequence)return;
            if(r.status===401||d.error==="admin_not_authorized"){history.textContent="كلمة مرور الإدارة غير صحيحة.";webCount.textContent="—";androidCount.textContent="—";lastSent.textContent="—";lastFailed.textContent="—";return}
            if(!r.ok||!d.ok){history.textContent="تعذر قراءة الإحصائيات ("+r.status+"): "+(d.error||"خطأ غير معروف");return}
            try{sessionStorage.setItem("dolary_admin_password",password)}catch(_){}
            webCount.textContent=String(d.webSubscriptions??0);androidCount.textContent=String(d.androidSubscriptions??0);const x=d.lastBroadcast;lastSent.textContent=x?String((x.webSent||0)+(x.androidSent||0)):"—";lastFailed.textContent=x?String(x.failed||0):"—";
            history.textContent=x?"آخر إرسال: "+new Date(x.completedAt||x.createdAt).toLocaleString("ar-IQ")+"\nالجمهور: "+targetLabel(x.target||"all")+" | "+(x.imageUrl?"مع صورة":"بدون صورة")+"\nالناجحة: "+((x.webSent||0)+(x.androidSent||0))+" | الفاشلة: "+(x.failed||0)+" | المحذوفة: "+((x.webRemoved||0)+(x.androidRemoved||0))+"\nBroadcast ID: "+String(x.id||"—"):"لا توجد عمليات إرسال بعد.";
          }catch(error){
            if(requestId!==statsSequence)return;
            if(error?.name==="AbortError"){
              history.textContent="تعذر تحديث الإحصائيات خلال 8 ثوانٍ. اضغط «تحديث إحصائيات الأجهزة» للمحاولة مرة أخرى.";
            }else{
              history.textContent="تعذر الاتصال بخدمة الإحصائيات.";
            }
          }finally{
            clearTimeout(timeoutId);
            if(statsController===controller)statsController=null;
          }
        }
        function scheduleStats(){clearTimeout(statsTimer);statsTimer=setTimeout(stats,250)}
        refreshStats&&refreshStats.addEventListener("click",stats);p.addEventListener("change",stats);p.addEventListener("blur",stats);p.addEventListener("input",scheduleStats);p.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();stats()}});targetInputs().forEach(x=>x.addEventListener("change",setSendLabel));stats();setInterval(stats,30000);setSendLabel();
        function syncNotificationImageSelection(file){
          const f=file||imageInput?.files?.[0]||null;
          if(!f)return;
          if(!notificationImageType(f)){
            imageMeta.textContent="اختار JPG أو PNG أو WebP فقط.";
            return;
          }
          if(Number(f.size)>MAX_CLIENT_IMAGE_BYTES){
            imageMeta.textContent="الصورة أكبر من 5MB.";
            return;
          }
          const fingerprint=notificationImageFingerprint(f);
          if(selectedImageFile&&selectedImageFingerprint===fingerprint)return;
          selectedImageFile=f;
          selectedImageFingerprint=fingerprint;
          uploadedImageUrl="";
          uploadedImageFingerprint="";
          const imageUrlField=document.getElementById("notificationImageUrl");
          if(imageUrlField)imageUrlField.value="";
          showImagePreview(f);
        }
        if(imageInput){
          const pickImageFromDevice=async()=>{try{if(window.showOpenFilePicker){const handles=await window.showOpenFilePicker({multiple:false,types:[{description:"صور",accept:{"image/jpeg":[".jpg",".jpeg"],"image/png":[".png"],"image/webp":[".webp"]}}]});const file=await handles[0].getFile();syncNotificationImageSelection(file);try{const dt=new DataTransfer();dt.items.add(file);imageInput.files=dt.files}catch(_){}}else{imageInput.click()}}catch(error){if(error?.name!=="AbortError")imageMeta.textContent="تعذر فتح اختيار الصورة.";}};
          pickNotificationImage&&pickNotificationImage.addEventListener("click",pickImageFromDevice);
          let notificationImagePickerPoll=null;
          const captureNotificationImageSelection=event=>{
            const file=event?.currentTarget?.files?.[0]||event?.target?.files?.[0]||imageInput.files?.[0]||null;
            if(file){syncNotificationImageSelection(file);return;}
            clearInterval(notificationImagePickerPoll);
            let ticks=0;
            notificationImagePickerPoll=setInterval(()=>{
              const picked=imageInput.files?.[0]||null;
              if(picked){
                clearInterval(notificationImagePickerPoll);
                notificationImagePickerPoll=null;
                syncNotificationImageSelection(picked);
                return;
              }
              if(++ticks>=24){
                clearInterval(notificationImagePickerPoll);
                notificationImagePickerPoll=null;
              }
            },250);
          };
          ["change","input"].forEach(type=>imageInput.addEventListener(type,captureNotificationImageSelection));
          imageInput.addEventListener("click",()=>captureNotificationImageSelection({currentTarget:imageInput}),{passive:true});
          const recoverNotificationImageSelection=()=> {
            if(document.hidden)return;
            const file=imageInput.files?.[0]||null;
            if(file)syncNotificationImageSelection(file);
          };
          window.addEventListener("focus",recoverNotificationImageSelection,{passive:true});
          document.addEventListener("visibilitychange",()=>{if(!document.hidden)recoverNotificationImageSelection()});
          form.addEventListener("submit",()=> {
            const file=imageInput.files?.[0]||null;
            if(file)syncNotificationImageSelection(file);
          },{capture:true});
        }
        removeImage&&removeImage.addEventListener("click",clearSelectedImage);
        t.addEventListener("input",()=>updateNotificationLivePreview(selectedImageFile));b.addEventListener("input",()=>updateNotificationLivePreview(selectedImageFile));updateNotificationLivePreview(null);
        test.addEventListener("click",async()=>{
          if(!p.value.trim()){s.textContent="أدخل كلمة مرور الإدارة أولاً.";return}
          test.disabled=true;test.textContent="جارٍ الاختبار...";
          try{
            const password=p.value.trim(),imageUrl=await uploadSelectedImage(password),target=selectedTarget(),url=notificationUrl.value.trim(),id="broadcast-test-"+crypto.randomUUID();
            const payload={title:"اختبار دولاري",body:"هذا إشعار تجريبي للتأكد من عمل نظام الإشعارات.",target,imageUrl,url,broadcastId:id};
            const r=await fetch("/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json","X-Dolary-Admin-Password":password},body:JSON.stringify(payload),cache:"no-store"});const d=await r.json().catch(()=>({}));
            s.textContent=r.ok&&d.ok?("تم الاختبار.\nالجمهور: "+targetLabel(target)+(imageUrl?" | مع صورة":" | بدون صورة")+"\nAndroid: "+(d.androidSent||0)+" | PWA: "+(d.webSent||0)+" | فشل: "+(d.failed||0)+" | محذوف: "+((d.androidRemoved||0)+(d.webRemoved||0))+"\nBroadcast ID: "+(d.broadcastId||id)):"فشل الاختبار: "+(d.error||r.status);await stats();
          }catch(e){s.textContent=e?.code==="IMAGE_UPLOAD_FAILED"?"تعذر رفع صورة الإشعار، لم يتم إرسال الإشعار.":"فشل الاختبار: "+(e.message||"خطأ غير معروف")}finally{test.disabled=false;test.textContent="إرسال تجريبي"}
        });
        form.addEventListener("submit",async e=>{
          e.preventDefault();if(send.disabled)return;send.disabled=true;send.textContent="جارٍ الإرسال...";s.textContent="جاري الإرسال...";
          const password=p.value.trim(),title=t.value.trim(),body=b.value.trim(),target=selectedTarget(),url=notificationUrl.value.trim();if(!password||!title||!body){s.textContent="أكمل كلمة المرور والعنوان والنص.";send.disabled=false;setSendLabel();return}
          try{
            const imageUrl=await uploadSelectedImage(password);let pending=readPending();
            if(!pending||pending.title!==title||pending.body!==body||pending.target!==target||String(pending.url||"")!==url||String(pending.imageUrl||"")!==imageUrl){pending={id:"broadcast-"+crypto.randomUUID(),title,body,target,url,imageUrl};savePending(pending)}
            const r=await fetch("/api/broadcast",{method:"POST",headers:{"Content-Type":"application/json","X-Dolary-Admin-Password":password},body:JSON.stringify({title,body,target,imageUrl,url,broadcastId:pending.id}),cache:"no-store"});const d=await r.json().catch(()=>({}));
            if(r.status===401){s.textContent="كلمة مرور الإدارة غير صحيحة.";return}if(!r.ok||!d.ok){s.textContent="فشل الإرسال: "+(d.error||r.status);return}
            try{sessionStorage.setItem("dolary_admin_password",password)}catch(_){ }clearPending();
            s.textContent="تم الإرسال بنجاح.\nالجمهور: "+targetLabel(target)+"\n"+(target==="all"?"Android: "+d.androidSent+"\nPWA: "+d.webSent+"\nالفاشلة: "+d.failed+"\nالمحذوفة: "+((d.androidRemoved||0)+(d.webRemoved||0)):"المرسل: "+(target==="android"?(d.androidSent||0):(d.webSent||0))+"\nالفاشل: "+(d.failed||0)+"\nالمحذوف: "+((d.androidRemoved||0)+(d.webRemoved||0)))+"\n"+(imageUrl?"الصورة: مرفقة":"الصورة: بدون صورة")+"\nBroadcast ID: "+(d.broadcastId||pending.id);b.value="";clearSelectedImage();await stats();
          }catch(e){s.textContent=e?.code==="IMAGE_UPLOAD_FAILED"?"تعذر رفع صورة الإشعار، لم يتم إرسال الإشعار.":"تعذر الإرسال: "+(e.message||"خطأ غير معروف")}finally{send.disabled=false;setSendLabel()}
        });
      })();
    </script><script src="https://aehamtech.top/dolary/admin-commercial.js?v=5"></script></body></html>`, {headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
  }

  if (url.pathname === "/api/broadcast-form" && request.method === "POST") {
    let form;
    try { form = await request.formData(); } catch (_) { return new Response("بيانات غير صالحة", {status:400, headers:{"Content-Type":"text/plain; charset=utf-8"}}); }
    const password = String(form.get("password") || "");
    const title = String(form.get("title") || "");
    const body = String(form.get("body") || "");
    const target = String(form.get("target") || "all").trim().toLowerCase();
    const imageUrl = String(form.get("imageUrl") || "").trim();
    const urlValue = String(form.get("url") || "").trim();
    const broadcastId = cleanBroadcastId(form.get("broadcastId")) || newBroadcastId();
    const internal = new Request(new URL("/api/broadcast", request.url), {
      method:"POST",
      headers:{"Content-Type":"application/json","X-Dolary-Admin-Password":password},
      body:JSON.stringify({title,body,target,imageUrl,url:urlValue,broadcastId})
    });
    const result = await api(internal, env);
    const data = await result.text();
    let parsed = {};
    try { parsed = JSON.parse(data); } catch (_) {}
    const msg = result.ok && parsed.ok
      ? "تم الإرسال بنجاح"
      : "فشل الإرسال: "+(parsed.error || result.status);
    const detail = result.ok && parsed.ok
      ? '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:20px 0;text-align:right"><div style="background:#22232b;padding:14px;border-radius:14px"><small>الجمهور</small><br><b>'+String(parsed.target || "all")+'</b></div><div style="background:#22232b;padding:14px;border-radius:14px"><small>الصورة</small><br><b>'+(parsed.hasImage ? 'مع صورة' : 'بدون صورة')+'</b></div><div style="background:#22232b;padding:14px;border-radius:14px"><small>Android</small><br><b style="font-size:24px">'+(parsed.androidSent ?? 0)+'</b></div><div style="background:#22232b;padding:14px;border-radius:14px"><small>PWA</small><br><b style="font-size:24px">'+(parsed.webSent ?? 0)+'</b></div><div style="background:#22232b;padding:14px;border-radius:14px"><small>الفاشلة</small><br><b style="font-size:24px">'+(parsed.failed ?? 0)+'</b></div><div style="background:#22232b;padding:14px;border-radius:14px"><small>المحذوفة</small><br><b style="font-size:24px">'+((parsed.androidRemoved ?? 0)+(parsed.webRemoved ?? 0))+'</b></div></div>'
        +(parsed.failureDetails?.length ? '<div style="margin-top:16px;text-align:right;background:#111217;padding:14px;border-radius:14px"><b>تفاصيل الفشل</b><pre style="white-space:pre-wrap;font-size:12px;direction:ltr;text-align:left;max-height:260px;overflow:auto">'+parsed.failureDetails.map(x=>String(x.kind)+' | HTTP '+String(x.status ?? '-')+' | '+String(x.detail || '')).join('\\n')+'</pre></div>' : '')
      : "";
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>دولاري</title><body dir="rtl" style="font-family:system-ui;background:#0b0b0f;color:white;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px"><div style="background:#17171d;padding:28px;border-radius:20px;text-align:center;max-width:520px;width:100%"><h2>'+msg+'</h2>'+detail+'<p><a href="/admin" style="color:white">العودة للوحة الإشعار</a></p></div></body>', {status:200,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
  }

  if (url.pathname === "/api/broadcast" && request.method === "POST") {
    const suppliedPassword = request.headers.get("X-Dolary-Admin-Password") || "";
    if (!env.ADMIN_PASSWORD || suppliedPassword !== env.ADMIN_PASSWORD) {
      return json({ ok: false, error: "broadcast_not_authorized" }, 401, origin, env);
    }

    let body;
    try { body = await request.json(); }
    catch (_) { return json({ ok: false, error: "invalid_json" }, 400, origin, env); }

    const title = String(body && body.title || "").trim().slice(0, 120);
    const message = String(body && (body.body ?? body.message) || "").trim().slice(0, 1000);
    if (!title || !message) return json({ ok: false, error: "title_and_body_required" }, 400, origin, env);

    const target = normalizeBroadcastTarget(body && body.target);
    if (!target) return json({ ok: false, error: "invalid_target" }, 400, origin, env);

    const broadcastUrl = normalizeBroadcastUrl(body && body.url, env, requestUrl);
    if (!broadcastUrl) return json({ ok: false, error: "invalid_url" }, 400, origin, env);

    const imageUrl = normalizeNotificationImageUrl(body && body.imageUrl, requestUrl);
    if (imageUrl === null) return json({ ok: false, error: "invalid_image_url" }, 400, origin, env);
    if (imageUrl) {
      const imageAvailable = await notificationImageExists(imageUrl, requestUrl, env);
      if (!imageAvailable) {
        console.warn("[notification-image] broadcast rejected; stored image missing");
        return json({ ok: false, error: "notification_image_not_found" }, 409, origin, env);
      }
    }

    const requestedBroadcastId =
      cleanBroadcastId(body && (body.broadcastId ?? body.notificationId)) || newBroadcastId();
    const broadcastKey = BROADCAST_PREFIX + requestedBroadcastId;
    let broadcastRecord = await env.PUSH_STORE.get(broadcastKey, "json");

    if (broadcastRecord) {
      const storedTarget = normalizeBroadcastTarget(broadcastRecord.target) || "all";
      const storedImageUrl = String(broadcastRecord.imageUrl || "");
      const storedUrl = String(broadcastRecord.url || defaultBroadcastUrl(env));
      if (String(broadcastRecord.title || "") !== title ||
          String(broadcastRecord.body || "") !== message ||
          storedTarget !== target ||
          storedImageUrl !== imageUrl ||
          storedUrl !== broadcastUrl) {
        return json({ ok: false, error: "broadcast_immutable", broadcastId: requestedBroadcastId }, 409, origin, env);
      }
      broadcastRecord.target = storedTarget;
      broadcastRecord.imageUrl = storedImageUrl;
      broadcastRecord.url = storedUrl;
    } else {
      broadcastRecord = {
        id: requestedBroadcastId,
        title,
        body: message,
        target,
        imageUrl,
        url: broadcastUrl,
        createdAt: new Date().toISOString(),
        completedAt: null,
        webSent: 0,
        androidSent: 0,
        webRemoved: 0,
        androidRemoved: 0,
        failed: 0,
        failureDetails: []
      };
      await env.PUSH_STORE.put(broadcastKey, JSON.stringify(broadcastRecord));
    }

    const notification = {
      title: broadcastRecord.title,
      body: broadcastRecord.body,
      url: broadcastRecord.url,
      broadcastId: broadcastRecord.id,
      notificationId: broadcastRecord.id,
      id: broadcastRecord.id,
      imageUrl: String(broadcastRecord.imageUrl || ""),
      type: "broadcast"
    };

    const [webKeys, androidKeys] = await Promise.all([
      target === "android" ? Promise.resolve([]) : listAllPushKeys(env, SUB_PREFIX, MAX_LIST_SIZE),
      target === "pwa" ? Promise.resolve([]) : listAllPushKeys(env, ANDROID_PREFIX, MAX_ANDROID_LIST_SIZE)
    ]);
    const webListed = { keys: webKeys };
    const androidListed = { keys: androidKeys };

    let webSent = Number(broadcastRecord.webSent || 0);
    let webRemoved = Number(broadcastRecord.webRemoved || 0);
    let androidSent = Number(broadcastRecord.androidSent || 0);
    let androidRemoved = Number(broadcastRecord.androidRemoved || 0);
    let failed = Number(broadcastRecord.failed || 0);
    const failureDetails = Array.isArray(broadcastRecord.failureDetails) ? broadcastRecord.failureDetails.slice(-40) : [];
    async function recordFailure(kind, key, result, error = null) {
      let detail = error ? String(error?.message || error || "unknown_error").slice(0, 300) : "";
      if (!error) {
        try { detail = (await result.text()).slice(0, 300); } catch (_) { detail = "no_response_body"; }
      }
      failureDetails.push({ kind, key, status: result?.status ?? null, detail, at: new Date().toISOString() });
      if (failureDetails.length > 40) failureDetails.splice(0, failureDetails.length - 40);
    }

    for (const item of webListed.keys) {
      const key = item.name;
      const record = await env.PUSH_STORE.get(key, "json");
      if (!record || !record.subscription) continue;
      try {
        const deliveryMarker = deliveryKey(notification.broadcastId, key);
        if (await env.PUSH_STORE.get(deliveryMarker)) continue;
        const result = await deliver(record.subscription, notification, env);
        if (result.status === 404 || result.status === 410) {
          await env.PUSH_STORE.delete(key);
          webRemoved++;
        } else if (result.ok) {
          await env.PUSH_STORE.put(deliveryMarker, JSON.stringify({
            broadcastId: notification.broadcastId,
            recipient: key,
            deliveredAt: new Date().toISOString()
          }));
          webSent++;
        } else {
          failed++;
          await recordFailure("web", key, result);
        }
      } catch (error) {
        failed++;
        await recordFailure("web", key, null, error);
      }
    }

    if (androidListed.keys.length) {
      if (!env.FCM_SERVICE_ACCOUNT_JSON) {
        failed += androidListed.keys.length;
        for (const item of androidListed.keys) {
          failureDetails.push({
            kind: "android",
            key: item.name,
            status: null,
            detail: "android_push_not_configured",
            at: new Date().toISOString()
          });
        }
      } else {
        let auth = null;
        try {
          auth = await fcmAccessToken(env);
        } catch (error) {
          failed += androidListed.keys.length;
          const detail = String(error?.code || "fcm_auth_failed").slice(0, 120);
          for (const item of androidListed.keys) {
            failureDetails.push({
              kind: "android",
              key: item.name,
              status: error?.status ?? null,
              detail,
              at: new Date().toISOString()
            });
          }
        }

        if (auth) {
          for (let i = 0; i < androidListed.keys.length; i += 20) {
            const batch = androidListed.keys.slice(i, i + 20);
            const results = await Promise.all(batch.map(async (item) => {
              const key = item.name;
              const record = await env.PUSH_STORE.get(key, "json");
              if (!record || !record.token) return { key, skipped: true };

              try {
                const deliveryMarker = deliveryKey(notification.broadcastId, key);
                if (await env.PUSH_STORE.get(deliveryMarker)) return { key, skipped: true };

                const result = await deliverFcm(record.token, notification, env, auth);
                const diagnosis = result.ok
                  ? { ok: true, tokenInvalid: false }
                  : await classifyFcmResponse(result);

                if (result.ok) {
                  await env.PUSH_STORE.put(deliveryMarker, JSON.stringify({
                    broadcastId: notification.broadcastId,
                    recipient: key,
                    deliveredAt: new Date().toISOString()
                  }));
                  return { key, sent: true };
                }

                if (diagnosis.tokenInvalid) {
                  await env.PUSH_STORE.delete(key);
                  return {
                    key,
                    removed: true,
                    status: diagnosis.status,
                    detail: diagnosis.detail
                  };
                }

                return {
                  key,
                  failed: true,
                  status: diagnosis.status,
                  detail: diagnosis.detail
                };
              } catch (error) {
                return {
                  key,
                  failed: true,
                  status: error?.status ?? null,
                  detail: String(error?.code || error?.message || "fcm_send_failed").slice(0, 300)
                };
              }
            }));

            for (const result of results) {
              if (result.sent) {
                androidSent++;
              } else if (result.removed) {
                androidRemoved++;
              } else if (result.failed) {
                failed++;
                failureDetails.push({
                  kind: "android",
                  key: result.key,
                  status: result.status ?? null,
                  detail: result.detail || "failed",
                  at: new Date().toISOString()
                });
              }
            }
          }
        }
      }
    }

    broadcastRecord.completedAt = new Date().toISOString();
    broadcastRecord.webSent = webSent;
    broadcastRecord.androidSent = androidSent;
    broadcastRecord.webRemoved = webRemoved;
    broadcastRecord.androidRemoved = androidRemoved;
    broadcastRecord.failed = failed;
    broadcastRecord.target = target;
    broadcastRecord.imageUrl = notification.imageUrl;
    broadcastRecord.url = notification.url;
    broadcastRecord.failureDetails = failureDetails.slice(-40);
    await env.PUSH_STORE.put(broadcastKey, JSON.stringify(broadcastRecord));
    console.info("[broadcast] completed", {
      broadcastId: notification.broadcastId,
      hasImage: Boolean(notification.imageUrl),
      imageUrlPresent: Boolean(notification.imageUrl)
    });
    return json({
      ok: true, target, hasImage: Boolean(notification.imageUrl),
      webSent, androidSent, webRemoved, androidRemoved, failed,
      totalTargets: webListed.keys.length + androidListed.keys.length,
      attempted: webSent + androidSent + webRemoved + androidRemoved + failed,
      androidPushReady: Boolean(env.FCM_SERVICE_ACCOUNT_JSON),
      broadcastId: notification.broadcastId,
      failureDetails: failureDetails.slice(-40)
    }, 200, origin, env);
  }

  return json({ ok: false, error: "not_found" }, 404, origin, env);
}

async function checkRates(env) {
  const pushReady = Boolean(env.PUSH_STORE && env.VAPID_PRIVATE_KEY && env.VAPID_PUBLIC_KEY);
  if (!pushReady) return;

  let data;
  try {
    data = await fetchMarketRates();
  } catch (primaryError) {
    console.warn("Scheduled primary market source unavailable; using GitHub rates cache:", primaryError?.message || primaryError);
    data = await fetchCachedMarketRates();
  }

  if (!pushReady) return;

  const listed = await env.PUSH_STORE.list({ prefix: SUB_PREFIX, limit: MAX_LIST_SIZE });
  const keys = listed.keys.map(item => item.name).sort();
  if (!keys.length) return;

  const lastKey = await env.PUSH_STORE.get(CURSOR_KEY);
  let start = lastKey ? keys.findIndex(key => key > lastKey) : 0;
  if (start < 0) start = 0;

  const batch = keys.slice(start, start + MAX_SUBSCRIPTIONS_PER_TICK);
  await env.PUSH_STORE.put(CURSOR_KEY, batch[batch.length - 1]);

  for (const key of batch) {
    const record = await env.PUSH_STORE.get(key, "json");
    if (!record || !record.rule || !record.subscription) continue;

    const city = data.cities.find(item => item && item.slug === record.rule.slug);
    const rate = city ? currentRate(city) : null;
    if (!Number.isFinite(rate)) continue;

    const previous = Number(record.lastRate);
    if (!Number.isFinite(previous) || previous <= 0) {
      record.lastRate = rate;
      await env.PUSH_STORE.put(key, JSON.stringify(record));
      continue;
    }
    if (previous === rate) continue;

    if (crossing(record.rule, previous, rate)) {
      const isAbove = record.rule.condition === "above";
      const notification = {
        title: "دولاري | " + (isAbove ? "ارتفاع سعر الدولار" : "انخفاض سعر الدولار"),
        body: record.rule.province + "\nالسعر الحالي: " + Math.round(rate).toLocaleString("en-US") +
          " د.ع لكل 100 دولار\n" + (isAbove ? "تجاوز السعر الحد الذي حددته: " : "انخفض السعر إلى الحد الذي حددته: ") +
          Math.round(record.rule.target).toLocaleString("en-US") + " د.ع",
        url: (env.APP_URL || "https://aehamtech.top/dolary/") + "?pwa-notifications=1#pwa-notifications",
        id: "rate-" + key.slice(-24) + "-" + record.rule.condition + "-" + Math.round(previous) + "-" + Math.round(rate),
        province: record.rule.province,
        rate: Math.round(rate),
        message: (isAbove ? "ارتفاع السعر — الحد المحدد " : "انخفاض السعر — الحد المحدد ") +
          Math.round(record.rule.target).toLocaleString("en-US") + " د.ع",
        at: new Date().toISOString()
      };
      try {
        const result = await deliver(record.subscription, notification, env);
        if (result.status === 404 || result.status === 410) {
          await env.PUSH_STORE.delete(key);
          continue;
        }
        if (!result.ok) {
          console.warn("Push service returned", result.status);
          continue;
        }
        record.lastRate = rate;
        record.lastAlertAt = notification.at;
        await env.PUSH_STORE.put(key, JSON.stringify(record));
      } catch (error) {
        console.warn("Push delivery failed:", error && error.message ? error.message : "unknown");
      }
    } else {
      record.lastRate = rate;
      await env.PUSH_STORE.put(key, JSON.stringify(record));
    }
  }
}

export default {
  async fetch(request, env) {
    return api(request, env);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      await checkRates(env).catch(error => {
        console.error("Dolary scheduled price check failed:", error && error.message ? error.message : "unknown");
      });

      const commercialMinute = new Date().getUTCMinutes();
      if (commercialMinute % 30 === 0) {
        await runCommercialScheduler(env).catch(error => {
          console.error("Dolary commercial scheduler failed:", error && error.message ? error.message : "unknown");
        });
      }

      // Watchdog is diagnostic/self-healing work; keep price checks and notifications
      // on the existing 10-minute cadence, but run the heavier watchdog probes every 30 minutes.
      const watchdogMinute = new Date().getUTCMinutes();
      if (watchdogMinute % 30 === 0) {
        await runWatchdog(env, {
          refreshRates: async () => {
            const data = await fetchMarketRates();
            await putSharedRateSnapshot(env, data);
            return data;
          }
        }).catch(error => {
          console.error("Dolary watchdog failed:", error && error.message ? error.message : "unknown");
        });
      }
    })());
  }
};

export { cleanBroadcastId, newBroadcastId };
