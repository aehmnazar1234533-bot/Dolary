const ZAINCASH_DEFAULT_BASE_URL = "https://pg-api-uat.zaincash.iq";

function b64urlEncode(bytes) {
  let binary = "";
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacSha256Verify(secret, data, signature) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  return crypto.subtle.verify("HMAC", key, b64urlDecode(signature), new TextEncoder().encode(data));
}

export function zainCashConfigured(env) {
  return Boolean(env.ZAINCASH_CLIENT_ID && env.ZAINCASH_CLIENT_SECRET && env.ZAINCASH_API_KEY);
}

async function zainCashAccessToken(env) {
  if (!zainCashConfigured(env)) throw new Error("zaincash_not_configured");
  const base = String(env.ZAINCASH_BASE_URL || ZAINCASH_DEFAULT_BASE_URL).replace(/\/$/, "");
  const authBody = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: env.ZAINCASH_CLIENT_ID,
    client_secret: env.ZAINCASH_CLIENT_SECRET,
    scope: "payment:read payment:write reverse:read reverse:write"
  });
  const response = await fetch(base + "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: authBody
  });
  if (!response.ok) throw new Error("zaincash_auth_http_" + response.status);
  const payload = await response.json();
  if (!payload?.access_token) throw new Error("zaincash_access_token_missing");
  return payload.access_token;
}

export async function initZainCashPayment(env, {
  externalReferenceId,
  orderId,
  amountIqd,
  successUrl,
  failureUrl,
  language = "ar",
  serviceType = "subscription",
  customerPhone = null
}) {
  const token = await zainCashAccessToken(env);
  const base = String(env.ZAINCASH_BASE_URL || ZAINCASH_DEFAULT_BASE_URL).replace(/\/$/, "");
  const customer = customerPhone ? { phone: customerPhone } : undefined;
  const response = await fetch(base + "/api/v2/payment-gateway/transaction/init", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      language,
      externalReferenceId,
      orderId,
      serviceType,
      amount: { value: String(amountIqd), currency: "IQD" },
      ...(customer ? { customer } : {}),
      redirectUrls: { successUrl, failureUrl }
    })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("zaincash_init_http_" + response.status);
  const transactionId = payload?.transactionId || payload?.data?.transactionId || null;
  const redirectUrl = payload?.redirectUrl || payload?.data?.redirectUrl || null;
  const status = payload?.status || payload?.data?.status || "PENDING";
  if (!transactionId || !redirectUrl) throw new Error("zaincash_init_response_incomplete");
  return { transactionId, redirectUrl, status, raw: payload };
}

export async function inquireZainCashPayment(env, transactionId) {
  const token = await zainCashAccessToken(env);
  const base = String(env.ZAINCASH_BASE_URL || ZAINCASH_DEFAULT_BASE_URL).replace(/\/$/, "");
  const response = await fetch(
    base + "/api/v2/payment-gateway/transaction/inquiry/" + encodeURIComponent(transactionId),
    {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    }
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("zaincash_inquiry_http_" + response.status);
  return payload;
}

export async function verifyZainCashWebhookToken(env, token) {
  if (!env.ZAINCASH_API_KEY) throw new Error("zaincash_not_configured");
  const raw = String(token || "");
  const parts = raw.split(".");
  if (parts.length !== 3) throw new Error("invalid_webhook_token");
  const data = parts[0] + "." + parts[1];
  const valid = await hmacSha256Verify(env.ZAINCASH_API_KEY, data, parts[2]);
  if (!valid) throw new Error("invalid_webhook_signature");
  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
  return payload;
}

export function normalizeZainCashStatus(status) {
  const value = String(status || "").toUpperCase();
  if (value === "SUCCESS" || value === "COMPLETED") return "success";
  if (value === "FAILED") return "failed";
  if (value === "EXPIRED") return "expired";
  if (value === "REFUNDED" || value === "PARTIALLY_REFUNDED") return "refunded";
  if (value === "OTP_SENT") return "otp_sent";
  return "pending";
}
