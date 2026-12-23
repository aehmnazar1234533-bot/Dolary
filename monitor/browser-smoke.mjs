import { chromium } from "playwright";

const url = process.env.DOLARY_SITE_URL || "https://aehamtech.top/dolary/";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1
});

const errors = [];
const pageErrors = [];
const thirdPartyErrors = [];
await page.addInitScript(() => {
  window.__dolaryWatchdogWindowErrors = [];
  window.addEventListener("error", event => {
    window.__dolaryWatchdogWindowErrors.push({
      message: event.message || "",
      filename: event.filename || "",
      lineno: event.lineno || 0,
      colno: event.colno || 0
    });
  });
});
page.on("pageerror", error => {
  pageErrors.push("pageerror: " + error.message + (error.stack ? "\n" + error.stack : ""));
});
page.on("console", message => {

  if (message.type() === "error") {
    errors.push("console:error: " + message.text());
  }
});
page.on("requestfailed", request => {
  const resource = request.resourceType();
  if (!["document", "script", "stylesheet", "xhr", "fetch"].includes(resource)) return;
  try {
    const source = new URL(request.url(), url);
    const message = "requestfailed: " + resource + " " + request.url() + " " + (request.failure()?.errorText || "");
    if (source.origin === new URL(url).origin) errors.push(message);
    else thirdPartyErrors.push(message);
  } catch (_) {
    errors.push(
      "requestfailed: " +
      resource +
      " " +
      request.url() +
      " " +
      (request.failure()?.errorText || "")
    );
  }
});

try {
  const response = await page.goto(url + "?watchdog=browser", {
    waitUntil: "domcontentloaded",
    timeout: 30000
  });
  if (!response || !response.ok()) {
    throw new Error("Website navigation failed: HTTP " + (response?.status() ?? "unknown"));
  }

  await page.locator("#rateValue").waitFor({ state: "visible", timeout: 15000 });
  await page.waitForFunction(() => {
    const value = document.querySelector("#rateValue")?.textContent?.trim() || "";
    return /\d[\d,٬،\s]{4,}/.test(value) && value !== "—";
  }, { timeout: 15000 });

  const windowErrors = await page.evaluate(() => window.__dolaryWatchdogWindowErrors || []);
  for (const item of windowErrors) {
    try {
      const source = item.filename ? new URL(item.filename, location.href) : null;
      const firstParty = !source || source.origin === location.origin;
      const thirdParty = source && source.origin !== location.origin;
      if (firstParty) {
        errors.push(
          "window:error: " +
          item.message +
          (item.filename ? " @ " + item.filename + ":" + item.lineno + ":" + item.colno : "")
        );
      } else if (thirdParty) {
        thirdPartyErrors.push(
          "window:error: " +
          item.message +
          " @ " +
          item.filename
        );
      }
    } catch (_) {}
  }

  const firstPartyScriptErrors = await page.evaluate(async () => {
    const results = [];
    const scripts = Array.from(document.scripts);
    for (let i = 0; i < scripts.length; i++) {
      const script = scripts[i];
      const type = (script.type || "").toLowerCase().trim();
      if (type && !["text/javascript", "application/javascript", "application/ecmascript", "text/ecmascript", "module"].includes(type)) continue;
      let source = script.textContent || "";
      const src = script.src || "";
      if (src) {
        try {
          const u = new URL(src, location.href);
          if (u.origin !== location.origin) continue;
          const response = await fetch(u.href, { cache: "no-store" });
          source = await response.text();
        } catch (error) {
          results.push("script-fetch: " + src + " :: " + (error?.message || error));
          continue;
        }
      }
      if (!source.trim()) continue;
      try {
        new Function(source);
      } catch (error) {
        const message = (error?.message || String(error));
        const isPosthogBootstrap = /posthog/i.test(source) && /Unexpected token/.test(message);
        if (isPosthogBootstrap) {
          results.push(
            "third-party-posthog: " +
            message +
            " :: " +
            source.slice(0, 220).replace(/\s+/g, " ")
          );
          continue;
        }
        results.push(
          (src || "inline-script#" + (i + 1)) +
          " :: " +
          (error?.name || "SyntaxError") +
          ": " +
          message +
          " :: " +
          source.slice(0, 260).replace(/\s+/g, " ")
        );
      }
    }
    return results;
  });
  for (const item of firstPartyScriptErrors) {
    if (item.startsWith("third-party-posthog:")) thirdPartyErrors.push(item);
    else errors.push("first-party-script: " + item);
  }

  const rate = (await page.locator("#rateValue").innerText()).trim();
  const updated = (await page.locator("#updated").innerText()).trim();
  const body = await page.locator("body").innerText();

  if (!body.includes("دولاري")) throw new Error("Brand text missing");
  if (!/\d[\d,٬،\s]{4,}/.test(rate)) throw new Error("Rendered rate is not numeric");
  if (updated === "بانتظار البيانات") throw new Error("Rendered timestamp is still waiting for data");

  await page.screenshot({ path: "watchdog-site.png", fullPage: true });
  console.log(JSON.stringify({
    ok: true,
    rate,
    updated,
    firstPartyErrors: errors.slice(0, 20),
    pageErrors: pageErrors.slice(0, 20),
    thirdPartyErrors: thirdPartyErrors.slice(0, 20)
  }, null, 2));

  if (errors.length) {
    console.error("Browser first-party errors detected:");
    for (const error of errors.slice(0, 20)) console.error(error);
    process.exitCode = 1;
  }
} catch (error) {
  await page.screenshot({ path: "watchdog-site-failure.png", fullPage: true }).catch(() => {});
  console.error("BROWSER WATCHDOG FAILED:", error.message);
  if (errors.length) {
    for (const item of errors.slice(0, 20)) console.error(item);
  }
  process.exitCode = 1;
} finally {
  await browser.close();
}
