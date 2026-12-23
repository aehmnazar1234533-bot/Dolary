import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../docs/dolary/pwa-app.js", import.meta.url), "utf8");
const start = source.indexOf("var pwaCalcState={");
const end = source.indexOf("var FAV_KEY=", start);
assert.ok(start >= 0 && end > start, "PWA calculator block must remain present");

function createCalculator(ratePer100, amount, direction = "usd") {
  const values = {
    pwaCalcAmount: { value: "" },
    pwaCalcResult: { textContent: "" },
    pwaCalcUnit: { textContent: "" },
    pwaCalcResultUnit: { textContent: "" },
    pwaCalcResultLabel: { textContent: "" },
    pwaPaperCount: { textContent: "" },
    pwaPaperRemainder: { textContent: "" },
    pwaRemainderIqdValue: { textContent: "" }
  };

  const context = {
    pwaCalcState: { rawAmount: amount, directionUsd: direction === "usd" },
    appState: { ratePer100 },
    window: { matchMedia() { return { matches: false }; }, setTimeout() {} },
    document: { getElementById(id) { return values[id] || null; } },
    navigator: {},
    fmtCalc(value, digits) {
      return new Intl.NumberFormat("en-US", {
        minimumFractionDigits: digits ? Math.min(digits, 2) : 0,
        maximumFractionDigits: digits || 0
      }).format(value);
    }
  };

  const block = source.slice(start, end) + "\nthis.__renderPwaCalculator = renderPwaCalculator;";
  vm.runInNewContext(block, context);
  assert.equal(typeof context.__renderPwaCalculator, "function");
  context.pwaCalcState.rawAmount = amount;
  context.pwaCalcState.directionUsd = direction === "usd";
  context.__renderPwaCalculator();
  return values;
}

test("USD to IQD calculation returns the expected formatted amount", () => {
  const values = createCalculator(169450, "100", "usd");
  assert.equal(values.pwaCalcResult.textContent, "169,450");
  assert.equal(values.pwaCalcResultUnit.textContent, "د.ع");
  assert.equal(values.pwaPaperCount.textContent, "1 ورقة");
  assert.equal(values.pwaPaperRemainder.textContent, "المتبقي 0 USD");
  assert.equal(values.pwaRemainderIqdValue.textContent, "0 د.ع");
});

test("IQD to USD calculation returns a whole-dollar result by default", () => {
  const values = createCalculator(169450, "169450", "iqd");
  assert.equal(values.pwaCalcResult.textContent, "100.00");
  assert.equal(values.pwaCalcResultUnit.textContent, "USD");
  assert.equal(values.pwaPaperCount.textContent, "1 ورقة");
});

test("USD paper calculator handles thousands and keeps the remainder correct", () => {
  const values = createCalculator(166950, "1250", "usd");
  assert.equal(values.pwaCalcResult.textContent, "2,086,875");
  assert.equal(values.pwaPaperCount.textContent, "12 ورقة");
  assert.equal(values.pwaPaperRemainder.textContent, "المتبقي 50 USD");
  assert.equal(values.pwaRemainderIqdValue.textContent, "83,475 د.ع");
});

test("Calculator accepts pasted thousands separators", () => {
  const values = createCalculator(166950, "1,250", "usd");
  assert.equal(values.pwaCalcResult.textContent, "2,086,875");
  assert.equal(values.pwaPaperCount.textContent, "12 ورقة");
});

test("Blank calculator input never becomes zero", () => {
  const values = createCalculator(169450, "", "usd");
  assert.equal(values.pwaCalcResult.textContent, "—");
  assert.equal(values.pwaPaperCount.textContent, "—");
});

test("Calculator waits for a valid rate", () => {
  const values = createCalculator(0, "100", "usd");
  assert.equal(values.pwaCalcResult.textContent, "—");
  assert.equal(values.pwaPaperCount.textContent, "—");
});
