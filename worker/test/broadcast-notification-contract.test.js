import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const worker = fs.readFileSync(path.join(here, "../src/index.js"), "utf8");
const serviceWorker = fs.readFileSync(path.join(here, "../../docs/dolary/service-worker.js"), "utf8");
const android = fs.readFileSync(path.join(here, "../../app/src/main/java/com/dolary/app/DolaryFirebaseMessagingService.kt"), "utf8");

test("general broadcast target contract is restricted and defaults to all", () => {
  assert.match(worker, /const BROADCAST_TARGETS = new Set\(\["all", "android", "pwa"\]\)/);
  assert.match(worker, /String\(value == null \? "all" : value\)/);
  assert.match(worker, /error: "invalid_target"/);
  assert.match(worker, /target === "android"/);
  assert.match(worker, /target === "pwa"/);
});

test("broadcast payload and idempotency remain unified", () => {
  assert.match(worker, /notificationId: broadcastRecord\.id/);
  assert.match(worker, /imageUrl: String\(broadcastRecord\.imageUrl \|\| ""\)/);
  assert.match(worker, /type: "broadcast"/);
  assert.match(worker, /deliveryKey\(notification\.broadcastId, key\)/);
  assert.match(worker, /error: "broadcast_immutable"/);
  assert.match(worker, /broadcastRecord\.androidRemoved = androidRemoved/);
});

test("notification image upload is isolated, authenticated and type-validated", () => {
  assert.match(worker, /const NOTIFICATION_IMAGE_PREFIX = "notifications\/"/);
  assert.match(worker, /X-Dolary-Admin-Password/);
  assert.match(worker, /NOTIFICATION_IMAGE_MAX_BYTES = 5 \* 1024 \* 1024/);
  assert.match(worker, /notificationImageFormat/);
  assert.match(worker, /NOTIFICATION_IMAGE_ROUTE/);
  assert.match(worker, /env\.COMMERCIAL_AD_ASSETS/);
  assert.match(worker, /Content-Type/);
  assert.match(worker, /31536000, immutable/);
  assert.match(worker, /image_too_large/);
  assert.match(worker, /unsupported_image_type/);
  assert.match(worker, /invalid_image/);
  assert.match(worker, /unsupported_image_extension/);
  assert.match(worker, /declaredExtension !== format\.ext/);
  assert.match(worker, /notificationImageExists/);
  assert.match(worker, /COMMERCIAL_AD_ASSETS\.get\(key, "arrayBuffer"\)/);
  assert.doesNotMatch(worker, /COMMERCIAL_AD_ASSETS\.head\(key\)/);
  assert.match(worker, /notification_image_not_found/);
});

test("admin UI exposes target, optional image and click URL without changing the existing page", () => {
  assert.match(worker, /name="target" value="all" checked/);
  assert.match(worker, /name="target" value="android"/);
  assert.match(worker, /name="target" value="pwa"/);
  assert.match(worker, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(worker, /id="removeNotificationImage"/);
  assert.match(worker, /id="notificationUrl"/);
  assert.match(worker, /إرسال للجميع/);
  assert.match(worker, /إرسال إلى Android/);
  assert.match(worker, /إرسال إلى PWA/);
  assert.equal((worker.match(/<\/script><\/script>/g) || []).length, 0);
});

test("PWA broadcast images are optional, same-origin and have a text fallback", () => {
  assert.match(serviceWorker, /if\(imageUrl\)options\.image=imageUrl/);
  assert.match(serviceWorker, /candidate\.origin===self\.location\.origin/);
  assert.match(serviceWorker, /DOLARY_PUSH_API_ORIGIN/);
  assert.match(serviceWorker, /NOTIFICATION_IMAGE_PATH/);
  assert.match(serviceWorker, /delete fallback\.image/);
  assert.match(serviceWorker, /imageUrl:imageUrl/);
  assert.match(serviceWorker, /tag:broadcastId/);
});

test("Android broadcast images use bounded download and BigPictureStyle with text fallback", () => {
  assert.match(android, /MAX_NOTIFICATION_IMAGE_BYTES = 5 \* 1024 \* 1024/);
  assert.match(android, /connectTimeout = IMAGE_CONNECT_TIMEOUT_MS/);
  assert.match(android, /readTimeout = IMAGE_READ_TIMEOUT_MS/);
  assert.match(android, /connection\.instanceFollowRedirects = false/);
  assert.match(android, /Notification\.BigPictureStyle\(\)\.bigPicture\(image\)/);
  assert.match(android, /Notification\.BigTextStyle\(\)\.bigText\(body\)/);
  assert.match(android, /setSmallIcon\(R\.drawable\.ic_notification_dolary\)/);
  assert.match(android, /put\("imageUrl", sanitizeImageUrl\(imageUrl\)\)/);
});


test("admin image picker preserves JS state and does not treat transient empty DOM state as a clear", () => {
  assert.ok(worker.includes("function notificationImageType(file)"));
  assert.ok(worker.includes("function notificationImageFingerprint(file)"));
  assert.ok(worker.includes("selectedImageFingerprint"));
  assert.ok(worker.includes("uploadedImageFingerprint"));
  assert.ok(worker.includes("[\"image/jpeg\",\"image/png\",\"image/webp\"]"));
  assert.ok(worker.includes("jpe?g$/.test(name))return \"image/jpeg\""));
  assert.ok(worker.includes(".png$/.test(name))return \"image/png\""));
  assert.ok(worker.includes(".webp$/.test(name))return \"image/webp\""));
  assert.ok(worker.includes("const handleNotificationImageChange=event=>"));
  assert.ok(worker.includes('imageInput.addEventListener("change",handleNotificationImageChange,false)'));
  assert.ok(worker.includes('imageInput.addEventListener("input",handleNotificationImageChange,false)'));
  assert.ok(worker.includes('form.addEventListener("change",handleNotificationImageChange,true)'));
  assert.ok(worker.includes('form.addEventListener("input",handleNotificationImageChange,true)'));
  assert.ok(worker.includes('if(!input || input.id!=="notificationImage")return;'));
  assert.ok(worker.includes("const file=input.files?.[0]||null"));
  assert.doesNotMatch(worker, /notificationImagePickerPoll/);
  assert.doesNotMatch(worker, /captureNotificationImageSelection/);
  assert.doesNotMatch(worker, /recoverNotificationImageSelection/);
  assert.ok(worker.includes("imageMeta.textContent=\"تم اختيار الصورة: \"+file.name"));
  assert.ok(worker.includes("return file.type===type?file:new File([file],file.name,{type,lastModified:file.lastModified||Date.now()})"));
  const pickerBlock = worker.slice(worker.indexOf("function syncNotificationImageSelection"), worker.indexOf("removeImage&&"));
  assert.doesNotMatch(pickerBlock, /if\(!f\)\{[\s\S]*selectedImageFile=null/);
  assert.ok(worker.includes("if(!f)return;"));
  assert.doesNotMatch(worker.slice(worker.indexOf("function syncNotificationImageSelection"), worker.indexOf("removeImage&&")), /if\(!f\)\{[\s\S]*selectedImageFile=null/);
  assert.ok(worker.includes('imageMeta.textContent="تم اختيار الصورة: "+file.name'));
  assert.ok(worker.includes('failure.code="IMAGE_UPLOAD_FAILED"'));
  assert.ok(worker.includes('تعذر رفع صورة الإشعار، لم يتم إرسال الإشعار.'));
  assert.ok(worker.includes('if\(!candidate\)throw new Error("الخادم لم يُرجع imageUrl.")'));
});


test("admin notification stats refresh replaces stale requests and has a bounded timeout", () => {
  const start = worker.indexOf("const STATS_TIMEOUT_MS=8000");
  const end = worker.indexOf("function scheduleStats()", start);
  assert.ok(start >= 0 && end > start, "stats refresh block must be present");
  const statsBlock = worker.slice(start, end);
  assert.match(statsBlock, /const requestId=\+\+statsSequence/);
  assert.match(statsBlock, /const requestId=\+\+statsSequence/);
  assert.match(statsBlock, /const controller=new AbortController\(\)/);
  assert.match(statsBlock, /setTimeout\(\(\)=>controller\.abort\(\),STATS_TIMEOUT_MS\)/);
  assert.match(statsBlock, /signal:controller\.signal/);
  assert.match(statsBlock, /if\(statsController===controller\)statsController=null/);
  assert.match(worker, /const MAX_CLIENT_IMAGE_BYTES=5\*1024\*1024/);
  assert.match(worker, /sessionStorage\.setItem\("dolary_admin_password",password\)/);
});


test("FCM delivery uses a dedicated auth module and paginates Android/PWA targets", () => {
  assert.match(worker, /from "\.\/fcm-auth\.js"/);
  assert.match(worker, /async function listAllPushKeys\(env, prefix, pageSize = MAX_LIST_SIZE\)/);
  assert.match(worker, /cursor = page\.list_complete \? undefined : page\.cursor/);
  assert.match(worker, /const \[webKeys, androidKeys\] = await Promise\.all\(/);
  assert.match(worker, /androidPushReady: fcmHealth\.ready/);
  assert.match(worker, /androidPushStatus: fcmHealth\.status/);
  assert.match(worker, /classifyFcmResponse\(result\)/);
  assert.match(worker, /if \(diagnosis\.tokenInvalid\)/);
  assert.doesNotMatch(worker, /result\.status === 404 \|\| result\.status === 400/);
});

test("Android registration preserves createdAt and refreshes updatedAt for the same token", () => {
  assert.match(worker, /const previous = await env\.PUSH_STORE\.get\(key, "json"\)/);
  assert.match(worker, /createdAt: previous\?\.createdAt \|\| now/);
  assert.match(worker, /updatedAt: now/);
});

test("notification KV prefixes and delivery marker helper are defined at runtime", () => {
  assert.match(worker, /const SUB_PREFIX = "sub:"/);
  assert.match(worker, /const ANDROID_PREFIX = "android:"/);
  assert.match(worker, /const BROADCAST_PREFIX = "broadcast:"/);
  assert.match(worker, /const DELIVERY_PREFIX = "delivery:"/);
  assert.match(worker, /const MAX_ANDROID_LIST_SIZE = 1000/);
  assert.match(worker, /const MAX_LIST_SIZE = 1000/);
  assert.match(worker, /function deliveryKey\(broadcastId, recipientKey\)/);
});


test("legacy PWA subscription and scheduled-rate helper definitions remain present", () => {
  assert.match(worker, /function allowedPushEndpoint\(endpoint\)/);
  assert.match(worker, /function cleanSubscription\(input\)/);
  assert.match(worker, /function cleanRule\(input\)/);
  assert.match(worker, /const CURSOR_KEY = "meta:last-key"/);
  assert.match(worker, /const MAX_SUBSCRIPTIONS_PER_TICK = 4/);
  assert.match(worker, /const subscription = cleanSubscription\(body && body\.subscription\)/);
  assert.match(worker, /const rule = cleanRule\(body\.rule\)/);
});
