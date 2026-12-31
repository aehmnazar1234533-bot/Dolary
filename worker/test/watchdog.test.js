import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validateRatesPayload } from "../src/watchdog.js";

const here = path.dirname(new URL(import.meta.url).pathname);
const workerSource = fs.readFileSync(path.join(here, "../src/index.js"), "utf8");
const androidHtml = fs.readFileSync(path.join(here, "../../app/src/main/assets/index.html"), "utf8");

const goodCity = (slug) => ({
  slug,
  usd_iqd_per_100: 168000
});

test("watchdog accepts a healthy rates payload", () => {
  const cities = Array.from({ length: 19 }, (_, i) => goodCity("city-" + i));
  const result = validateRatesPayload({
    ok: true,
    source: "test",
    updated_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    cities
  });
  assert.equal(result.ok, true);
  assert.equal(result.cityCount, 19);
  assert.equal(result.stale, false);
});

test("watchdog rejects empty or undersized rates", () => {
  assert.equal(validateRatesPayload({ updated_at: new Date().toISOString(), cities: [] }).ok, false);
  assert.equal(validateRatesPayload({ updated_at: new Date().toISOString(), cities: [goodCity("baghdad")] }).ok, false);
});

test("watchdog rejects a future-dated snapshot", () => {
  const cities = Array.from({ length: 19 }, (_, i) => goodCity("city-" + i));
  const result = validateRatesPayload({
    updated_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    cities
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "updated_at_in_future");
});

test("watchdog flags a too-old snapshot", () => {
  const cities = Array.from({ length: 19 }, (_, i) => goodCity("city-" + i));
  const result = validateRatesPayload({
    updated_at: new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString(),
    cities
  });
  assert.equal(result.ok, false);
  assert.equal(result.stale, true);
});


test("rate cache and public API never use the unlimited stale fallback", () => {
  assert.match(workerSource, /validateRatesPayload\(payload\)/);
  assert.match(workerSource, /const validation = validateRatesPayload\(snapshot\)/);
  const apiStart = workerSource.indexOf('if (url.pathname === "/api/rates" && request.method === "GET")');
  assert.ok(apiStart >= 0);
  const apiBlock = workerSource.slice(apiStart, workerSource.indexOf('  return json({', apiStart + 20));
  assert.doesNotMatch(apiBlock, /fetchCachedMarketRatesAllowStale\(\)/);
  assert.match(workerSource, /fallback_reason = "live_source_unavailable_github_cache"/);
  assert.match(workerSource, /fallback_reason = "live_source_unavailable_shared_last_known_snapshot"/);
});

test("Android web shell and Worker use the same canonical province slugs", () => {
  const slugs = [
    "baghdad", "erbil", "slemani", "basra", "najaf", "karbala", "kirkuk",
    "duhok", "mosul", "babylon", "diyala", "anbar", "saladin", "wasit",
    "qadisiyah", "muthanna", "dhi-qar", "maysan", "halabja"
  ];
  for (const slug of slugs) {
    assert.match(workerSource, new RegExp('slug: "' + slug + '"'));
    assert.match(androidHtml, new RegExp('slug:"' + slug + '"'));
  }
  assert.match(androidHtml, /const intervalOptions = \[40\]/);
  assert.match(androidHtml, /data-min="40"/);
});
