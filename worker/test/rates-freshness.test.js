import test from "node:test";
import assert from "node:assert/strict";
import { marketRateFreshness, marketRateMaxAgeMs } from "../src/rates-freshness.js";

const hour = 60 * 60 * 1000;

test("active Baghdad market window allows at most 12 hours", () => {
  const now = Date.parse("2027-01-03T12:00:00.000Z"); // Sunday 15:00 Baghdad.
  assert.equal(marketRateMaxAgeMs(now), 12 * hour);
  assert.equal(marketRateFreshness(new Date(now - 11 * hour).toISOString(), now).ok, true);
  assert.equal(marketRateFreshness(new Date(now - 13 * hour).toISOString(), now).ok, false);
});

test("closed-market periods allow the last published rate for up to 72 hours", () => {
  const friday = Date.parse("2027-01-01T12:00:00.000Z"); // Friday 15:00 Baghdad.
  assert.equal(marketRateMaxAgeMs(friday), 72 * hour);
  assert.equal(marketRateFreshness(new Date(friday - 48 * hour).toISOString(), friday).ok, true);
  const sundayMorning = Date.parse("2027-01-03T09:00:00.000Z");
  assert.equal(marketRateMaxAgeMs(sundayMorning), 72 * hour);
});

test("missing, invalid and materially future timestamps are rejected", () => {
  const now = Date.parse("2027-01-03T12:00:00.000Z");
  assert.equal(marketRateFreshness("", now).reason, "missing_updated_at");
  assert.equal(marketRateFreshness("not-a-date", now).ok, false);
  assert.equal(marketRateFreshness(new Date(now + 2 * hour).toISOString(), now).reason, "timestamp_in_future");
});

test("rates source rejects expired primary, GitHub-cache and shared snapshots", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const worker = fs.readFileSync(path.join(here, "../src/index.js"), "utf8");
  assert.match(worker, /marketRateFreshness\(timestamp\.toISOString\(\), now\.getTime\(\)\)/);
  assert.match(worker, /marketRateFreshness\(payload\.updated_at\)/);
  assert.match(worker, /marketRateFreshness\(snapshot\.updated_at\)/);
  assert.doesNotMatch(worker, /fetchCachedMarketRatesAllowStale/);
  assert.match(worker, /No fresh shared market rate snapshot available/);
});
