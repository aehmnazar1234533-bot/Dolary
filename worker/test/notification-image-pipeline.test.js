import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function makeKv() {
  const store = new Map();
  return {
    async get(key, type) {
      const value = store.get(String(key));
      if (value == null) return null;
      if (type === "json") {
        try { return JSON.parse(value); } catch (_) { return null; }
      }
      return value;
    },
    async put(key, value) {
      store.set(String(key), String(value));
    },
    async delete(key) {
      store.delete(String(key));
    },
    async list({ prefix = "", limit = 1000 } = {}) {
      const keys = [...store.keys()]
        .filter(key => key.startsWith(prefix))
        .slice(0, limit)
        .map(name => ({ name }));
      return { keys, list_complete: true };
    },
    raw(key) {
      return store.get(String(key));
    }
  };
}

function makeR2() {
  const objects = new Map();
  return {
    async put(key, body) {
      const bytes = body instanceof ArrayBuffer
        ? new Uint8Array(body)
        : new Uint8Array(await new Response(body).arrayBuffer());
      objects.set(String(key), bytes);
    },
    async head(key) {
      const bytes = objects.get(String(key));
      return bytes ? { size: bytes.byteLength } : null;
    },
    async get(key, options) {
      const bytes = objects.get(String(key));
      if (!bytes) return null;
      if (options === "arrayBuffer") return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      return { body: new Blob([bytes]) };
    },
    has(key) {
      return objects.has(String(key));
    }
  };
}

function makeEnv() {
  return {
    ADMIN_PASSWORD: "test-secret",
    APP_URL: "https://dolary.test/dolary/",
    PUSH_STORE: makeKv(),
    COMMERCIAL_AD_ASSETS: makeR2()
  };
}

async function jsonResponse(request, env) {
  return worker.fetch(request, env);
}

async function upload(env, name, type, bytes) {
  const form = new FormData();
  form.set("image", new File([bytes], name, { type }));
  const response = await jsonResponse(
    new Request("https://dolary.test/api/admin/notification-image", {
      method: "POST",
      headers: { "X-Dolary-Admin-Password": "test-secret" },
      body: form
    }),
    env
  );
  const data = await response.json();
  return { response, data };
}

async function broadcast(env, payload) {
  return jsonResponse(
    new Request("https://dolary.test/api/broadcast", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dolary-Admin-Password": "test-secret"
      },
      body: JSON.stringify(payload)
    }),
    env
  );
}

const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0x00]);
const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

test("broadcast without an image stays on the normal text-only path", async () => {
  const env = makeEnv();
  const id = "broadcast-no-image";
  const response = await broadcast(env, { title: "عنوان", body: "نص", target: "android", broadcastId: id });

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.hasImage, false);

  const record = JSON.parse(env.PUSH_STORE.raw("broadcast:" + id));
  assert.equal(record.imageUrl, "");
});

test("JPG upload stores the object and broadcast persists its exact imageUrl", async () => {
  const env = makeEnv();
  const uploadResult = await upload(env, "notification.jpg", "image/jpeg", jpeg);

  assert.equal(uploadResult.response.status, 201);
  assert.equal(uploadResult.data.ok, true);
  assert.match(uploadResult.data.imageUrl, /^https:\/\/dolary\.test\/api\/admin\/notification-image\/[a-f0-9-]{36}\.jpg$/i);
  const uploadedFilename = uploadResult.data.imageUrl.split("/").pop();
  assert.ok(env.COMMERCIAL_AD_ASSETS.has("notifications/" + uploadedFilename));

  const id = "broadcast-with-jpg";
  const response = await broadcast(env, {
    title: "عنوان",
    body: "نص",
    target: "android",
    imageUrl: uploadResult.data.imageUrl,
    broadcastId: id
  });

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.hasImage, true);

  const record = JSON.parse(env.PUSH_STORE.raw("broadcast:" + id));
  assert.equal(record.imageUrl, uploadResult.data.imageUrl);
});

test("PNG and WEBP uploads pass the same storage contract", async () => {
  for (const [name, type, bytes, extension] of [
    ["notification.png", "image/png", png, "png"],
    ["notification.webp", "image/webp", webp, "webp"]
  ]) {
    const env = makeEnv();
    const result = await upload(env, name, type, bytes);
    assert.equal(result.response.status, 201);
    assert.equal(result.data.ok, true);
    assert.match(result.data.imageUrl, new RegExp("\\." + extension + "$", "i"));
  }
});

test("oversized and spoofed images are rejected before broadcast", async () => {
  const env = makeEnv();
  const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
  oversized.set(jpeg);

  const oversizedResult = await upload(env, "too-large.jpg", "image/jpeg", oversized);
  assert.equal(oversizedResult.response.status, 400);
  assert.equal(oversizedResult.data.ok, false);
  assert.equal(oversizedResult.data.error, "image_too_large");

  const spoofed = await upload(env, "spoofed.jpg", "image/jpeg", new Uint8Array([0x00, 0x01, 0x02, 0x03]));
  assert.equal(spoofed.response.status, 400);
  assert.equal(spoofed.data.ok, false);
  assert.equal(spoofed.data.error, "invalid_image");
});

test("MIME/extension mismatch and missing stored image cannot reach broadcast", async () => {
  const env = makeEnv();
  const mismatch = await upload(env, "mismatch.jpg", "image/png", jpeg);
  assert.equal(mismatch.response.status, 400);
  assert.equal(mismatch.data.error, "invalid_image");

  const missingUrl = "https://dolary.test/api/admin/notification-image/11111111-1111-1111-1111-111111111111.jpg";
  const response = await broadcast(env, {
    title: "عنوان",
    body: "نص",
    target: "android",
    imageUrl: missingUrl,
    broadcastId: "broadcast-missing-image"
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "notification_image_not_found");
  assert.equal(env.PUSH_STORE.raw("broadcast:broadcast-missing-image"), undefined);
});
