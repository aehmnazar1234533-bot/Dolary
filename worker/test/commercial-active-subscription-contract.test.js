import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const worker = fs.readFileSync(path.join(here, "../src/business-api.js"), "utf8");

test("active commercial subscriptions stay valid when their plan is disabled", () => {
  assert.match(
    worker,
    /INNER JOIN plans p ON p\.id = s\.plan_id WHERE c\.status = 'active'/
  );

  const activeSubscriptionQuery =
    /SELECT s\.id, p\.slug AS plan_slug(?:, p\.sort_order AS plan_priority)?, p\.placement_limit FROM subscriptions s INNER JOIN plans p ON p\.id = s\.plan_id WHERE s\.business_id = \? AND s\.status = 'active' AND s\.starts_at <= \? AND s\.ends_at > \? ORDER BY s\.ends_at DESC LIMIT 1/g;

  assert.equal(
    [...worker.matchAll(activeSubscriptionQuery)].length,
    2,
    "campaign create and edit must both resolve subscriptions by active status/window, not plan availability"
  );

  assert.doesNotMatch(
    worker,
    /WHERE s\.business_id = \? AND s\.status = 'active' AND s\.starts_at <= \? AND s\.ends_at > \? AND p\.enabled = 1/
  );
});

test("plan availability checks remain present for new or renewable subscription flows", () => {
  assert.match(worker, /plan_unavailable/);
  assert.match(worker, /p\.enabled AS plan_enabled/);
  assert.match(worker, /if \(!plan \|\| !plan\.enabled\)/);
  assert.match(worker, /if \(!subscription\.plan_enabled\)/);
});
