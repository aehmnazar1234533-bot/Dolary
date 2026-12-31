const WATCHDOG_STATE_KEY = "watchdog:state:v1";
const WATCHDOG_LOCK_KEY = "watchdog:lock:v1";
const WATCHDOG_ISSUE_PREFIX = "watchdog:issue:v1:";
const WATCHDOG_VERSION = "1.1.0";
export const MAX_RATE_AGE_MS = 12 * 60 * 60 * 1000;
const WARN_RATE_AGE_MS = 90 * 60 * 1000;
const PROBE_TIMEOUT_MS = 8000;
const MIN_CITY_COUNT = 15;
const WATCHDOG_REPOSITORY = "aehmnazar1234533-bot/Dolary";

function text(value, fallback = "") {
  const valueText = String(value == null ? "" : value).trim();
  return valueText || fallback;
}

function nowIso() {
  return new Date().toISOString();
}

function truncate(value, max = 240) {
  return text(value).slice(0, max);
}

function ageMs(iso, now = Date.now()) {
  const parsed = Date.parse(text(iso));
  return Number.isFinite(parsed) ? now - parsed : null;
}

function validRateCity(city) {
  if (!city || typeof city.slug !== "string" || !city.slug) return false;
  const rate = Number(
    city.usd_iqd_per_100 ??
    city.sell_iqd_per_100 ??
    city.rate ??
    city.market_rate
  );
  return Number.isFinite(rate) && rate > 0;
}

export function validateRatesPayload(data, now = Date.now()) {
  if (!data || !Array.isArray(data.cities) || data.cities.length < MIN_CITY_COUNT) {
    return { ok: false, reason: "invalid_or_too_few_cities", cityCount: Array.isArray(data?.cities) ? data.cities.length : 0 };
  }

  const validCities = data.cities.filter(validRateCity);
  if (validCities.length < MIN_CITY_COUNT) {
    return { ok: false, reason: "too_few_valid_cities", cityCount: validCities.length };
  }

  const updatedAt = text(data.updated_at);
  const updatedMs = ageMs(updatedAt, now);
  if (updatedMs === null) {
    return { ok: false, reason: "missing_updated_at", cityCount: validCities.length };
  }

  if (updatedMs < -60 * 60 * 1000) {
    return { ok: false, reason: "updated_at_in_future", cityCount: validCities.length, updatedAt };
  }

  const stale = updatedMs > MAX_RATE_AGE_MS;
  const aging = updatedMs > WARN_RATE_AGE_MS;

  return {
    ok: !stale,
    reason: stale ? "rate_snapshot_too_old" : null,
    cityCount: validCities.length,
    updatedAt,
    ageMinutes: Math.round(Math.max(0, updatedMs) / 60000),
    aging,
    stale,
    source: text(data.source, "unknown"),
    fallback: Boolean(data.fallback)
  };
}

function overallOk(checks) {
  return Object.values(checks).every(check => check && check.ok !== false);
}

async function watchdogFetchWithTimeout(url, init = {}, timeoutMs = PROBE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("watchdog_timeout"), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "Accept": init.headers?.Accept || "text/plain,application/json,*/*",
        "Cache-Control": "no-cache",
        ...(init.headers || {})
      }
    });
  } finally {
    clearTimeout(timer);
  }
}

async function probeText(url, markers = []) {
  const started = Date.now();
  try {
    const response = await watchdogFetchWithTimeout(url, {
      headers: { Accept: "text/html,application/xhtml+xml,text/plain,*/*" }
    });
    const body = await response.text();
    const missing = markers.filter(marker => !body.includes(marker));
    return {
      ok: response.ok && missing.length === 0,
      status: response.status,
      latencyMs: Date.now() - started,
      bytes: body.length,
      missing
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      error: truncate(error?.message || error || "probe_failed")
    };
  }
}

async function probeJson(url) {
  const started = Date.now();
  try {
    const response = await watchdogFetchWithTimeout(url, {
      headers: { Accept: "application/json" }
    });
    const data = await response.json();
    return {
      ok: response.ok,
      status: response.status,
      latencyMs: Date.now() - started,
      data
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      error: truncate(error?.message || error || "json_probe_failed")
    };
  }
}

async function probeUrl(url) {
  const started = Date.now();
  try {
    const response = await watchdogFetchWithTimeout(url, {
      method: "HEAD",
      headers: { Accept: "*/*" }
    });
    return {
      ok: response.ok,
      status: response.status,
      latencyMs: Date.now() - started,
      error: null
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      error: truncate(error?.message || error || "url_probe_failed")
    };
  }
}

function workerBaseUrl(_env) {
  return "https://dolary.aehmnazar-1234533.workers.dev";
}

function appBaseUrl(env) {
  return text(env.APP_URL, "https://aehamtech.top/dolary/").replace(/\/$/, "");
}

function staticUrl(env, file) {
  return appBaseUrl(env) + "/" + file.replace(/^\//, "");
}

async function readSnapshot(env) {
  if (!env.PUSH_STORE) return null;
  try {
    const data = await env.PUSH_STORE.get("rates:latest", "json");
    if (!data || !Array.isArray(data.cities)) return null;
    return data;
  } catch (_) {
    return null;
  }
}

async function saveState(env, state) {
  try {
    await env.PUSH_STORE.put(WATCHDOG_STATE_KEY, JSON.stringify(state), { expirationTtl: 60 * 60 * 24 * 30 });
  } catch (_) {}
}

async function readState(env) {
  if (!env.PUSH_STORE) return null;
  try {
    return await env.PUSH_STORE.get(WATCHDOG_STATE_KEY, "json");
  } catch (_) {
    return null;
  }
}

async function tryAcquireLock(env) {
  if (!env.PUSH_STORE) return false;
  try {
    const existing = await env.PUSH_STORE.get(WATCHDOG_LOCK_KEY);
    if (existing) return false;
    await env.PUSH_STORE.put(WATCHDOG_LOCK_KEY, nowIso(), { expirationTtl: 150 });
    return true;
  } catch (_) {
    return false;
  }
}

async function releaseLock(env) {
  try { await env.PUSH_STORE.delete(WATCHDOG_LOCK_KEY); } catch (_) {}
}

function fingerprintFor(checks) {
  return Object.entries(checks)
    .filter(([, check]) => check && check.ok === false)
    .map(([name, check]) => name + ":" + (check.reason || check.status || check.error || "failed"))
    .sort()
    .join("|")
    .slice(0, 240) || "healthy";
}

async function digestFingerprint(value) {
  const bytes = new TextEncoder().encode(String(value));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function maybeCreateGitHubIssue(env, fingerprint, state) {
  if (!env.GITHUB_TOKEN || !env.PUSH_STORE || !fingerprint || fingerprint === "healthy") {
    return { created: false, reason: "github_issue_disabled_or_healthy" };
  }

  const issueKey = WATCHDOG_ISSUE_PREFIX + await digestFingerprint(fingerprint);
  try {
    const alreadyReported = await env.PUSH_STORE.get(issueKey);
    if (alreadyReported) return { created: false, reason: "already_reported" };

    const body = [
      "## Dolary Watchdog incident",
      "",
      "- Watchdog version: " + WATCHDOG_VERSION,
      "- Detected at: " + state.lastRun,
      "- Consecutive failed runs: " + state.consecutiveFailures,
      "- Fingerprint: " + fingerprint,
      "",
      "### Checks",
      JSON.stringify(state.checks, null, 2).slice(0, 12000),
      "",
      "The watchdog deliberately does not modify application code automatically."
    ].join("\\n");

    const response = await watchdogFetchWithTimeout(
      "https://api.github.com/repos/" + encodeURIComponent(WATCHDOG_REPOSITORY) + "/issues",
      {
        method: "POST",
        headers: {
          "Accept": "application/vnd.github+json",
          "Content-Type": "application/json",
          "Authorization": "Bearer " + env.GITHUB_TOKEN,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Dolary-Watchdog/" + WATCHDOG_VERSION
        },
        body: JSON.stringify({
          title: "Dolary Watchdog incident: " + fingerprint.slice(0, 120),
          body
        })
      },
      10000
    );

    if (!response.ok) {
      return { created: false, reason: "github_http_" + response.status };
    }

    await env.PUSH_STORE.put(issueKey, nowIso(), { expirationTtl: 24 * 60 * 60 });
    const data = await response.json().catch(() => null);
    return { created: true, url: data?.html_url || null };
  } catch (error) {
    return { created: false, reason: truncate(error?.message || error || "github_issue_failed") };
  }
}

export async function getWatchdogStatus(env) {
  const state = await readState(env);
  if (!state) {
    return {
      ok: false,
      configured: Boolean(env.PUSH_STORE),
      status: "not_initialized",
      watchdogVersion: WATCHDOG_VERSION
    };
  }

  return {
    ok: Boolean(state.ok),
    configured: Boolean(env.PUSH_STORE),
    status: state.ok ? "healthy" : "degraded",
    watchdogVersion: WATCHDOG_VERSION,
    lastRun: state.lastRun,
    durationMs: state.durationMs,
    consecutiveFailures: state.consecutiveFailures || 0,
    fingerprint: state.fingerprint || "healthy",
    checks: state.checks || {},
    selfHeal: state.selfHeal || null,
    issue: state.issue || null
  };
}

export async function runWatchdog(env, options = {}) {
  if (!env.PUSH_STORE) {
    return { ok: false, status: "storage_unavailable", watchdogVersion: WATCHDOG_VERSION };
  }

  const acquired = await tryAcquireLock(env);
  if (!acquired) {
    return { ok: true, skipped: true, status: "already_running", watchdogVersion: WATCHDOG_VERSION };
  }

  const started = Date.now();
  try {
    const appUrl = appBaseUrl(env);
    const checks = {};

    checks.workerHealth = {
      ok: true,
      status: 200,
      latencyMs: 0,
      storageReady: Boolean(env.PUSH_STORE),
      vapidReady: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT),
      androidPushReady: Boolean(env.FCM_SERVICE_ACCOUNT_JSON),
      mode: "internal"
    };

    checks.website = await probeUrl(appUrl + "?watchdog=1");

    // Verify the real public API path, not only the upstream source.
    // This catches CORS, routing, deployment, and Worker regressions that a
    // direct market-source fetch cannot detect.
    checks.workerApi = await (async () => {
      const probe = await probeJson(workerBaseUrl(env) + "/api/rates?watchdog=internal");
      if (!probe.ok) {
        return { ok: false, status: probe.status, latencyMs: probe.latencyMs, reason: "api_unreachable", error: probe.error || null };
      }
      const validation = validateRatesPayload(probe.data);
      return {
        ok: validation.ok,
        status: probe.status,
        latencyMs: probe.latencyMs,
        cityCount: validation.cityCount || 0,
        updatedAt: validation.updatedAt || null,
        ageMinutes: validation.ageMinutes ?? null,
        stale: Boolean(validation.stale),
        fallback: Boolean(probe.data?.fallback),
        source: text(probe.data?.source, "unknown"),
        reason: validation.reason || null
      };
    })();

    const staticFiles = [
      ["pwa", "pwa-app.js"],
      ["calculator", "calculator.js"],
      ["serviceWorker", "service-worker.js"],
      ["manifest", "manifest.webmanifest"]
    ];
    for (const [name, file] of staticFiles) {
      checks[name] = await probeUrl(staticUrl(env, file) + "?watchdog=1");
    }

    let ratesData = null;
    let ratesSource = "unknown";
    let ratesError = null;

    try {
      ratesData = await fetchMarketRates();
      ratesSource = "live";
      const liveValidation = validateRatesPayload(ratesData);
      if (liveValidation.ok) await putSharedRateSnapshot(env, ratesData);
    } catch (liveError) {
      ratesError = truncate(liveError?.message || liveError || "live_source_failed");
      try {
        ratesData = await fetchCachedMarketRates();
        ratesSource = "github-cache";
      } catch (cacheError) {
        ratesData = await readSnapshot(env);
        ratesSource = ratesData ? "shared-snapshot" : "unavailable";
      }
    }

    const rateValidation = validateRatesPayload(ratesData);
    checks.rates = {
      ok: rateValidation.ok,
      status: rateValidation.ok ? 200 : null,
      latencyMs: Date.now() - started,
      cityCount: rateValidation.cityCount || 0,
      updatedAt: rateValidation.updatedAt || null,
      ageMinutes: rateValidation.ageMinutes ?? null,
      aging: Boolean(rateValidation.aging),
      stale: Boolean(rateValidation.stale),
      source: ratesSource,
      fallback: ratesSource !== "live",
      reason: rateValidation.reason || null,
      error: ratesError
    };

    const snapshot = await readSnapshot(env);
    const snapshotValidation = validateRatesPayload(snapshot);
    checks.snapshot = {
      ok: Boolean(snapshot && snapshotValidation.ok),
      cityCount: snapshotValidation.cityCount || 0,
      updatedAt: snapshotValidation.updatedAt || null,
      ageMinutes: snapshotValidation.ageMinutes ?? null,
      stale: Boolean(snapshotValidation.stale),
      source: snapshotValidation.source || null,
      reason: snapshot ? (snapshotValidation.reason || null) : "snapshot_missing"
    };

    let selfHeal = { attempted: false, success: false, reason: "not_needed" };

    if ((!checks.rates.ok || !checks.snapshot.ok || !checks.workerApi.ok) && typeof options.refreshRates === "function") {
      selfHeal = { attempted: true, success: false, reason: "repair_attempted" };
      try {
        const refreshed = await options.refreshRates();
        const refreshedValidation = validateRatesPayload(refreshed);
        selfHeal = {
          attempted: true,
          success: refreshedValidation.ok,
          reason: refreshedValidation.ok ? "shared_snapshot_refreshed" : refreshedValidation.reason,
          updatedAt: refreshedValidation.updatedAt || null,
          cityCount: refreshedValidation.cityCount || 0
        };

        if (refreshedValidation.ok) {
          // Re-check the public API after healing so a successful upstream
          // refresh is not mistaken for a healthy deployed endpoint.
          const apiAfterHeal = await probeJson(workerBaseUrl(env) + "/api/rates?watchdog=self-heal");
          const apiAfterValidation = validateRatesPayload(apiAfterHeal.data);
          checks.workerApi = {
            ok: apiAfterHeal.ok && apiAfterValidation.ok,
            status: apiAfterHeal.status,
            latencyMs: apiAfterHeal.latencyMs,
            cityCount: apiAfterValidation.cityCount || 0,
            updatedAt: apiAfterValidation.updatedAt || null,
            ageMinutes: apiAfterValidation.ageMinutes ?? null,
            stale: Boolean(apiAfterValidation.stale),
            fallback: Boolean(apiAfterHeal.data?.fallback),
            source: text(apiAfterHeal.data?.source, "unknown"),
            reason: apiAfterHeal.ok ? (apiAfterValidation.reason || null) : "api_unreachable"
          };

          checks.rates = {
            ok: true,
            status: 200,
            latencyMs: Date.now() - started,
            cityCount: refreshedValidation.cityCount,
            updatedAt: refreshedValidation.updatedAt,
            ageMinutes: refreshedValidation.ageMinutes,
            aging: Boolean(refreshedValidation.aging),
            stale: Boolean(refreshedValidation.stale),
            source: "self-heal-live",
            fallback: false,
            reason: null,
            error: null
          };
          checks.snapshot = {
            ok: true,
            cityCount: refreshedValidation.cityCount,
            updatedAt: refreshedValidation.updatedAt,
            ageMinutes: refreshedValidation.ageMinutes,
            stale: Boolean(refreshedValidation.stale),
            source: "self-heal-live",
            reason: null
          };
        }
      } catch (error) {
        selfHeal = {
          attempted: true,
          success: false,
          reason: truncate(error?.message || error || "repair_failed")
        };
      }
    }

    const ok = overallOk(checks);
    const previous = await readState(env);
    const previousFingerprint = previous?.fingerprint || "healthy";
    const fingerprint = ok ? "healthy" : fingerprintFor(checks);
    const consecutiveFailures = ok
      ? 0
      : (previousFingerprint === fingerprint ? Number(previous?.consecutiveFailures || 0) + 1 : 1);

    const state = {
      ok,
      watchdogVersion: WATCHDOG_VERSION,
      lastRun: nowIso(),
      durationMs: Date.now() - started,
      consecutiveFailures,
      fingerprint,
      checks,
      selfHeal,
      issue: null
    };

    if (!ok && consecutiveFailures >= 2) {
      state.issue = await maybeCreateGitHubIssue(env, fingerprint, state);
    }

    await saveState(env, state);
    return state;
  } finally {
    await releaseLock(env);
  }
}
