import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  __resetFcmAuthForTests,
  classifyFcmResponse,
  deliverFcm,
  fcmAccessToken,
  getFcmHealth
} from "../src/fcm-auth.js";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 0x10001
});

const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

function env(overrides = {}) {
  return {
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      type: "service_account",
      project_id: "taqsedate-cloud",
      client_email: "dolary-fcm@test-project.iam.gserviceaccount.com",
      private_key: privateKeyPem
    }),
    FIREBASE_ANDROID_PROJECT_ID: "taqsedate-cloud",
    ...overrides
  };
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Buffer.from(padded, "base64");
}

test.beforeEach(async () => {
  await __resetFcmAuthForTests();
});

test("FCM OAuth exchanges a service-account JWT and caches the access token", async () => {
  const originalFetch = globalThis.fetch;
  let oauthCalls = 0;
  let capturedJwt = "";

  globalThis.fetch = async (url, init = {}) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    oauthCalls++;
    const params = new URLSearchParams(init.body);
    capturedJwt = params.get("assertion") || "";
    return new Response(
      JSON.stringify({ access_token: "access-1", expires_in: 3600 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  try {
    const first = await fcmAccessToken(env());
    const second = await fcmAccessToken(env());

    assert.equal(first.accessToken, "access-1");
    assert.equal(second.accessToken, "access-1");
    assert.equal(first.projectId, "taqsedate-cloud");
    assert.equal(oauthCalls, 1);

    const parts = capturedJwt.split(".");
    assert.equal(parts.length, 3);

    const header = JSON.parse(decodeBase64Url(parts[0]).toString("utf8"));
    const claims = JSON.parse(decodeBase64Url(parts[1]).toString("utf8"));

    assert.equal(header.alg, "RS256");
    assert.equal(header.typ, "JWT");
    assert.equal(claims.iss, "dolary-fcm@test-project.iam.gserviceaccount.com");
    assert.equal(claims.scope, "https://www.googleapis.com/auth/firebase.messaging");
    assert.equal(claims.aud, "https://oauth2.googleapis.com/token");
    assert.ok(Number.isInteger(claims.iat));
    assert.ok(claims.exp > claims.iat);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("401 from FCM refreshes the access token and retries exactly once", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let oauthCalls = 0;

  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, auth: init.headers?.Authorization || "" });

    if (url === "https://oauth2.googleapis.com/token") {
      oauthCalls++;
      return new Response(
        JSON.stringify({ access_token: "access-" + oauthCalls, expires_in: 3600 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (calls.filter(item => item.url.startsWith("https://fcm.googleapis.com/")).length === 1) {
      return new Response(
        JSON.stringify({ error: { status: "UNAUTHENTICATED" } }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ name: "projects/taqsedate-cloud/messages/1" }), { status: 200 });
  };

  try {
    const response = await deliverFcm(
      "fake-fcm-token-abcdefghijklmnopqrstuvwxyz",
      { title: "دولاري", body: "اختبار" },
      env()
    );

    assert.equal(response.status, 200);
    assert.equal(oauthCalls, 2);
    assert.equal(
      calls.filter(item => item.url.startsWith("https://fcm.googleapis.com/")).length,
      2
    );
    assert.equal(calls[1].auth, "Bearer access-1");
    assert.equal(calls[3].auth, "Bearer access-2");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("FCM invalid-token errors are classified for safe cleanup", async () => {
  const response = new Response(
    JSON.stringify({
      error: {
        code: 404,
        status: "NOT_FOUND",
        details: [
          {
            "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError",
            errorCode: "UNREGISTERED"
          }
        ]
      }
    }),
    { status: 404, headers: { "Content-Type": "application/json" } }
  );

  const result = await classifyFcmResponse(response);
  assert.equal(result.tokenInvalid, true);
  assert.equal(result.errorCode, "UNREGISTERED");
});

test("400 invalid token field violations are classified for cleanup", async () => {
  const response = new Response(
    JSON.stringify({
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.BadRequest",
            fieldViolations: [{ field: "message.token", description: "invalid registration token" }]
          }
        ]
      }
    }),
    { status: 400, headers: { "Content-Type": "application/json" } }
  );

  const result = await classifyFcmResponse(response);
  assert.equal(result.tokenInvalid, true);
  assert.equal(result.detail, "INVALID_ARGUMENT");
});

test("FCM auth errors are not classified as token invalid", async () => {
  const response = new Response(
    JSON.stringify({
      error: {
        code: 403,
        status: "PERMISSION_DENIED"
      }
    }),
    { status: 403, headers: { "Content-Type": "application/json" } }
  );

  const result = await classifyFcmResponse(response);
  assert.equal(result.tokenInvalid, false);
  assert.equal(result.detail, "PERMISSION_DENIED");
});

test("health distinguishes project mismatch and ready state without exposing credentials", async () => {
  const mismatch = await getFcmHealth(env({ FIREBASE_ANDROID_PROJECT_ID: "another-project" }));
  assert.equal(mismatch.ready, false);
  assert.equal(mismatch.status, "project_mismatch");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ access_token: "health-access", expires_in: 3600 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  try {
    await __resetFcmAuthForTests();
    const healthy = await getFcmHealth(env());
    assert.equal(healthy.ready, true);
    assert.equal(healthy.status, "fcm_ready");
    assert.equal(healthy.projectMatch, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
