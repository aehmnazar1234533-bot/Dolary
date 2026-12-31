import test from "node:test";
import assert from "node:assert/strict";
import { validateRatesPayload } from "../src/watchdog.js";

const goodCity = (slug) => ({
  slug,
  usd_iqd_per_100: 168000
});

test("watchdog accepts a healthy rates payload", () => {
  const cities = Array.from({ length: 19 }, (_, i) => goodCity("city-" + i));
  const now = Date.parse("2027-01-03T12:00:00.000Z"); // Sunday 15:00 Baghdad.
  const result = validateRatesPayload({
    ok: true,
    source: "test",
    updated_at: new Date(now - 10 * 60 * 1000).toISOString(),
    cities
  }, now);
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
  const now = Date.parse("2027-01-03T12:00:00.000Z"); // Sunday 15:00 Baghdad.
  const result = validateRatesPayload({
    updated_at: new Date(now - 13 * 60 * 60 * 1000).toISOString(),
    cities
  }, now);
  assert.equal(result.ok, false);
  assert.equal(result.stale, true);
});


test("watchdog allows the last published snapshot while the market is closed", () => {
  const cities = Array.from({ length: 19 }, (_, i) => goodCity("city-" + i));
  const now = Date.parse("2027-01-01T12:00:00.000Z"); // Friday 15:00 Baghdad.
  const result = validateRatesPayload({
    updated_at: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
    cities
  }, now);
  assert.equal(result.ok, true);
  assert.equal(result.stale, false);
});
