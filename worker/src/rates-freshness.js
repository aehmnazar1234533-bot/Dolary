const BAGHDAD_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const ACTIVE_MARKET_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const CLOSED_MARKET_MAX_AGE_MS = 72 * 60 * 60 * 1000;
const FUTURE_CLOCK_SKEW_MS = 60 * 60 * 1000;

// Iraqi market days are Sunday through Thursday. Keep this aligned with the external Watchdog.
export function marketRateMaxAgeMs(now = Date.now()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(nowMs)) throw new TypeError("Invalid market freshness clock");
  const baghdad = new Date(nowMs + BAGHDAD_UTC_OFFSET_MS);
  const day = baghdad.getUTCDay();
  const hour = baghdad.getUTCHours();
  const activeMarketWindow = day >= 0 && day <= 4 && hour >= 14;
  return activeMarketWindow ? ACTIVE_MARKET_MAX_AGE_MS : CLOSED_MARKET_MAX_AGE_MS;
}

export function marketRateFreshness(updatedAt, now = Date.now()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const maxAgeMs = marketRateMaxAgeMs(nowMs);
  const timestamp = Date.parse(String(updatedAt ?? ""));
  if (!Number.isFinite(timestamp)) {
    return { ok: false, reason: "missing_updated_at", ageMs: null, maxAgeMs };
  }
  const rawAgeMs = nowMs - timestamp;
  if (rawAgeMs < -FUTURE_CLOCK_SKEW_MS) {
    return { ok: false, reason: "timestamp_in_future", ageMs: 0, maxAgeMs };
  }
  const ageMs = Math.max(0, rawAgeMs);
  const ok = ageMs <= maxAgeMs;
  return { ok, reason: ok ? null : "rate_snapshot_too_old", ageMs, maxAgeMs };
}
