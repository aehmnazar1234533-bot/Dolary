import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const pwaApp = fs.readFileSync(new URL("../../docs/dolary/pwa-app.js", import.meta.url), "utf8");
const manifest = fs.readFileSync(new URL("../../docs/dolary/manifest.webmanifest", import.meta.url), "utf8");
const indexHtml = fs.readFileSync(new URL("../../docs/dolary/index.html", import.meta.url), "utf8");
const serviceWorker = fs.readFileSync(new URL("../../docs/dolary/service-worker.js", import.meta.url), "utf8");
const workerSource = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

test("PWA supports developer config and preview", () => {
  assert.ok(pwaApp.includes("dolary-config.js"));
  assert.ok(pwaApp.includes("dolaryDevPreview"));
  assert.ok(pwaApp.includes("DOLARY_CONFIG"));
});

test("PWA service worker caches the live PWA asset versions", () => {
  assert.ok(indexHtml.includes("./pwa-app.js?v=65"));
  assert.ok(serviceWorker.includes("dolary-pwa-brand-27"));
  assert.ok(serviceWorker.includes("./pwa-app.js?v=65"));
  assert.ok(indexHtml.includes("./pwa-app.css?v=23"));
  assert.ok(indexHtml.includes("./calculator.js?v=4"));
  assert.ok(indexHtml.includes("./pwa-push-config.js?v=3"));
  assert.ok(indexHtml.includes("./pwa-push.js?v=12"));
  assert.ok(serviceWorker.includes("./pwa-app.css?v=23"));
  assert.ok(serviceWorker.includes("./calculator.js?v=4"));
  assert.ok(serviceWorker.includes("./pwa-push-config.js?v=3"));
  assert.ok(serviceWorker.includes("./pwa-push.js?v=12"));
  const installStart=serviceWorker.indexOf("self.addEventListener('install'");
  const installEnd=serviceWorker.indexOf("\nself.addEventListener('activate'",installStart);
  assert.ok(installStart>=0&&installEnd>installStart);
  const installBlock=serviceWorker.slice(installStart,installEnd);
  assert.doesNotMatch(installBlock,/cache\.add\([^;]+\)\.catch\(/);
  assert.ok(installBlock.includes("await self.skipWaiting();"));
  assert.ok(serviceWorker.includes("./dolary-config.js?v=1"));
  assert.ok(manifest.includes("./pwa-icon-192.png?v=brand-2"));
  assert.ok(manifest.includes("./pwa-icon-512.png?v=brand-2"));
  assert.ok(manifest.includes(\"\\\"type\\\": \\\"image/png\\\"\"));
  assert.ok(serviceWorker.includes("./pwa-icon-192.png?v=brand-2"));
  assert.ok(serviceWorker.includes("./pwa-icon-512.png?v=brand-2"));
  assert.ok(indexHtml.includes("./manifest.webmanifest?v=launch-4"));
  assert.ok(indexHtml.includes("./service-worker.js?v=25"));
  assert.ok(pwaApp.includes('pwa-launch-splash-logo" src="./branding/dolary-master.svg?v=brand-20"'));
  const launchStart=pwaApp.indexOf("Premium PWA launch screen:");
  const launchEnd=pwaApp.indexOf("var cfg=window.DOLARY_CONFIG||{};");
  assert.ok(launchStart>=0&&launchEnd>launchStart);
  assert.ok(!pwaApp.slice(launchStart,launchEnd).includes("./branding/dolary-visual.png?v=brand"));
  assert.ok(!serviceWorker.includes("./pwa-app.js?v=54"));
  assert.ok(!serviceWorker.includes("./pwa-app.css?v=12"));
  assert.ok(!serviceWorker.includes("./calculator.js?v=3"));
  assert.ok(!indexHtml.includes("./pwa-app.js?v=7"));
  assert.ok(!serviceWorker.includes("./pwa-app.js?v=7"));
});

test("PWA rates use the Dolary Worker proxy", () => {
  assert.ok(pwaApp.includes("https://dolary.aehmnazar-1234533.workers.dev/api/rates"));
  assert.ok(workerSource.includes('url.pathname === "/api/rates" && request.method === "GET"'));
  assert.ok(workerSource.includes("data = await fetchMarketRates();"));
  assert.ok(workerSource.includes("function json("));
  assert.ok(workerSource.includes("async function fetchWithTimeout("));
  assert.ok(workerSource.includes('Array.isArray(data.cities)'));
});


test("PWA keeps a local last-known rate cache for offline fallback", () => {
  assert.ok(pwaApp.includes("RATES_CACHE_KEY='dolary.pwaRatesCache.v1'"));
  assert.ok(pwaApp.includes("localStorage.setItem(RATES_CACHE_KEY"));
  assert.ok(pwaApp.includes("var cached=readJson(RATES_CACHE_KEY,null)"));
  assert.ok(pwaApp.includes("appState.rateError=true"));
});

test("Main site rates use the same Dolary Worker proxy", () => {
  assert.ok(indexHtml.includes("https://dolary.aehmnazar-1234533.workers.dev/api/rates"));
  assert.ok(!indexHtml.includes("https://xeiqd.com/rates.json"));
});


test("PWA uses the same nested-side rate shape as the main calculator", () => {
  assert.ok(pwaApp.includes("Array.isArray(c.sides)"));
  assert.ok(pwaApp.includes("side.side===null"));
  assert.ok(pwaApp.includes("side.usd_iqd_per_100!=null"));
});


test("PWA is enabled for Android standalone mode", () => {
  assert.ok(pwaApp.includes("if(!devPreview&&!isStandalone)return;"));
  assert.ok(indexHtml.includes("if(standalone)document.documentElement.classList.add('pwa-mode');"));
});

test("PWA daily sharing has a browser fallback and no duplicate alert renderer", () => {
  assert.equal(
    (pwaApp.match(/function renderAlertForm\(/g) || []).length,
    1
  );
  assert.ok(pwaApp.includes("supportsFileShare=!navigator.canShare || navigator.canShare({files:[fileCandidate]})"));
  assert.ok(pwaApp.includes("await navigator.share({title:'بطاقة دولاري اليومية',text:payload.caption,url:location.href});"));
  assert.ok(pwaApp.includes("showPwaToast('تم تجهيز بطاقة دولاري للمشاركة')"));
});

test("PWA province preference storage is resilient", () => {
  assert.ok(pwaApp.includes("var saved=null;try{saved=localStorage.getItem('dolary.pwaSelectedProvince.v1');}catch(_){}"));
});

test("PWA launch text remains visible with reduced motion", () => {
  const reducedStart=fs.readFileSync(new URL("../../docs/dolary/pwa-app.css", import.meta.url), "utf8").indexOf("@media(prefers-reduced-motion:reduce)");
  const css=fs.readFileSync(new URL("../../docs/dolary/pwa-app.css", import.meta.url), "utf8");
  const reducedEnd=css.indexOf("@keyframes pwaBellPulse",reducedStart);
  const block=css.slice(reducedStart,reducedEnd);
  assert.ok(block.includes(".pwa-launch-splash-name,.pwa-launch-splash-subtitle{opacity:1;transform:none}"));
});
