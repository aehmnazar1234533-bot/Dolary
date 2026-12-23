import test from "node:test";
import assert from "node:assert/strict";
import { validateRatesPayload } from "../src/watchdog.js";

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

test("watchdog flags a too-old snapshot", () => {
  const cities = Array.from({ length: 19 }, (_, i) => goodCity("city-" + i));
  const result = validateRatesPayload({
    updated_at: new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString(),
    cities
  });
  assert.equal(result.ok, false);
  assert.equal(result.stale, true);
});
