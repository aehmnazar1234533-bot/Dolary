const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const FCM_ENDPOINT = "https://fcm.googleapis.com/v1/projects/{projectId}/messages:send";
const TOKEN_REFRESH_SKEW_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

let serviceAccountCache = null;
let accessTokenCache = null;
let accessTokenPromise = null;

function fcmError(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function base64UrlEncodeBytes(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlEncodeText(value) {
  return base64UrlEncodeBytes(new TextEncoder().encode(String(value)));
}

function pemToBytes(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n").trim();
  const base64 = normalized
    .replace(/^-----BEGIN PRIVATE KEY-----/i, "")
    .replace(/-----END PRIVATE KEY-----$/i, "")
    .replace(/\s+/g, "");
  if (!base64) throw fcmError("secret_invalid");
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch (_) {
    throw fcmError("secret_invalid");
  }
}

async function getServiceAccount(env) {
  const raw = String(env?.FCM_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) throw fcmError("secret_missing");

  if (serviceAccountCache?.raw === raw) return serviceAccountCache.value;

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    throw fcmError("secret_invalid");
  }

  const projectId = String(parsed?.project_id || "").trim();
  const clientEmail = String(parsed?.client_email || "").trim();
  const privateKeyPem = String(parsed?.private_key || "").trim();

  if (!projectId || !clientEmail || !clientEmail.includes("@") || !privateKeyPem) {
    throw fcmError("secret_invalid");
  }

  try {
    const privateKey = await crypto.subtle.importKey(
      "pkcs8",
      pemToBytes(privateKeyPem),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const value = { projectId, clientEmail, privateKey };
    serviceAccountCache = { raw, value };
    return value;
  } catch (_) {
    throw fcmError("secret_invalid");
  }
}

async function createServiceAccountJwt(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncodeText(JSON.stringify({
    alg: "RS256",
    typ: "JWT"
  }));
  const claim = base64UrlEncodeText(JSON.stringify({
    iss: serviceAccount.clientEmail,
    scope: FCM_SCOPE,
    aud: OAUTH_TOKEN_URL,
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claim;
  const signature = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    serviceAccount.privateKey,
    new TextEncoder().encode(unsigned)
  );
  return unsigned + "." + base64UrlEncodeBytes(new Uint8Array(signature));
}

async function fetchWithTimeout(url, init = {}, timeoutMs = FETCH_TIMEOUT_MS) {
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

async function exchangeAccessToken(env) {
  const serviceAccount = await getServiceAccount(env);
  const configuredProject = String(env?.FIREBASE_ANDROID_PROJECT_ID || "").trim();
  if (configuredProject && serviceAccount.projectId !== configuredProject) {
    throw fcmError("project_mismatch");
  }
  const assertion = await createServiceAccountJwt(serviceAccount);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion
  });

  let response;
  try {
    response = await fetchWithTimeout(OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json"
      },
      body
    });
  } catch (_) {
    throw fcmError("oauth_unavailable");
  }

  let payload = null;
  try {
    payload = await response.clone().json();
  } catch (_) {
    payload = null;
  }

  if (!response.ok) {
    const error = fcmError("oauth_failed");
    error.status = response.status;
    error.providerCode = String(payload?.error || "").slice(0, 80);
    throw error;
  }

  const accessToken = String(payload?.access_token || "").trim();
  const expiresIn = Number(payload?.expires_in || 3600);
  if (!accessToken) throw fcmError("oauth_invalid_response");

  return {
    accessToken,
    projectId: serviceAccount.projectId,
    expiresAt: Date.now() + Math.max(60, Number.isFinite(expiresIn) ? expiresIn - 60 : 3540) * 1000
  };
}

export async function fcmAccessToken(env, { force = false } = {}) {
  const serviceAccount = await getServiceAccount(env);
  const configuredProject = String(env?.FIREBASE_ANDROID_PROJECT_ID || "").trim();
  if (configuredProject && serviceAccount.projectId !== configuredProject) {
    throw fcmError("project_mismatch");
  }

  if (accessTokenPromise) return accessTokenPromise;

  if (
    !force &&
    accessTokenCache &&
    accessTokenCache.projectId === serviceAccount.projectId &&
    accessTokenCache.expiresAt > Date.now() + TOKEN_REFRESH_SKEW_MS
  ) {
    return accessTokenCache;
  }

  accessTokenPromise = exchangeAccessToken(env)
    .then(value => {
      accessTokenCache = value;
      return value;
    })
    .finally(() => {
      accessTokenPromise = null;
    });

  return accessTokenPromise;
}

export function invalidateFcmAccessToken(accessToken = null) {
  if (!accessTokenCache) return;
  if (!accessToken || accessTokenCache.accessToken === accessToken) {
    accessTokenCache = null;
  }
}

async function sendFcmMessage(token, data, auth) {
  const url = FCM_ENDPOINT.replace("{projectId}", encodeURIComponent(auth.projectId));
  return fetchWithTimeout(url, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + auth.accessToken,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      message: {
        token,
        data: Object.fromEntries(
          Object.entries(data || {}).map(([key, value]) => [key, String(value ?? "")])
        )
      }
    })
  });
}

export async function deliverFcm(token, data, env, auth = null) {
  let resolvedAuth = auth || await fcmAccessToken(env);
  let response = await sendFcmMessage(token, data, resolvedAuth);

  if (response.status === 401) {
    invalidateFcmAccessToken(resolvedAuth.accessToken);
    resolvedAuth = await fcmAccessToken(env, { force: true });
    response = await sendFcmMessage(token, data, resolvedAuth);
  }

  return response;
}

export async function classifyFcmResponse(response) {
  let payload = null;
  try {
    payload = await response.clone().json();
  } catch (_) {}

  const error = payload?.error || {};
  const statusName = String(error.status || "").trim();
  const details = Array.isArray(error.details) ? error.details : [];
  const fcmDetail = details.find(item =>
    String(item?.["@type"] || "").includes("google.firebase.fcm.v1.FcmError")
  );
  const errorCode = String(fcmDetail?.errorCode || "").trim();
  const tokenFieldViolation = details.some(item =>
    String(item?.["@type"] || "").includes("google.rpc.BadRequest") &&
    Array.isArray(item?.fieldViolations) &&
    item.fieldViolations.some(field => String(field?.field || "") === "message.token")
  );
  const tokenInvalid =
    errorCode === "UNREGISTERED" ||
    (errorCode === "INVALID_ARGUMENT" && Boolean(fcmDetail)) ||
    (statusName === "INVALID_ARGUMENT" && tokenFieldViolation);

  const detail = errorCode || statusName || ("HTTP_" + response.status);

  return {
    status: response.status,
    ok: response.ok,
    tokenInvalid,
    errorCode: errorCode || null,
    statusName: statusName || null,
    detail
  };
}

export async function getFcmHealth(env) {
  const raw = String(env?.FCM_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) {
    return { ready: false, status: "secret_missing", projectMatch: null };
  }

  try {
    const serviceAccount = await getServiceAccount(env);
    const configuredProject = String(env?.FIREBASE_ANDROID_PROJECT_ID || "").trim();
    const projectMatch = configuredProject ? serviceAccount.projectId === configuredProject : null;

    if (projectMatch === false) {
      return { ready: false, status: "project_mismatch", projectMatch };
    }

    await fcmAccessToken(env);
    return { ready: true, status: "fcm_ready", projectMatch };
  } catch (error) {
    const code = String(error?.code || "oauth_failed");
    const status = ["secret_missing", "secret_invalid"].includes(code) ? code : "fcm_unavailable";
    return { ready: false, status, projectMatch: null };
  }
}

export function cleanFcmToken(value) {
  const token = String(value ?? "").trim();
  if (token.length < 20 || token.length > 4096) return null;
  if (/[\u0000-\u001F\u007F\s]/.test(token)) return null;
  return token;
}

export async function __resetFcmAuthForTests() {
  serviceAccountCache = null;
  accessTokenCache = null;
  accessTokenPromise = null;
}
