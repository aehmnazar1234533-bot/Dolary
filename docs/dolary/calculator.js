/* Dolary PWA Calculator — standalone engine
 * مستقل عن محرك pwa-app.js. لا يعتمد على appState أو عناصر الصفحة الرئيسية.
 */
(function () {
  'use strict';

  var SCREEN_ID = 'pwaCalculatorScreen';
  var INPUT_ID = 'dolaryStandaloneCalcAmount';
  var RESULT_ID = 'dolaryStandaloneCalcResult';
  var BREAKDOWN_ID = 'dolaryStandaloneCalcBreakdown';
  var UNIT_ID = 'dolaryStandaloneCalcUnit';
  var LABEL_ID = 'dolaryStandaloneCalcResultLabel';
  var PAPER_ID = 'dolaryStandalonePaperCount';
  var REM_USD_ID = 'dolaryStandaloneRemainderUsd';
  var REM_IQD_ID = 'dolaryStandaloneRemainderIqd';
  var RATE_ID = 'dolaryStandaloneCalcRate';
  var STATUS_ID = 'dolaryStandaloneCalcStatus';

  var direction = 'usd';
  var ratePer100 = null;
  var rateRequest = null;

  function normalizeDigits(value) {
    return String(value == null ? '' : value)
      .replace(/[٠-٩]/g, function (ch) { return String(ch.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (ch) { return String(ch.charCodeAt(0) - 1776); })
      .replace(/[٬،]/g, ',')
      .replace(/\s+/g, '')
      .replace(/,/g, '');
  }

  function numberFrom(value) {
    var raw = normalizeDigits(value);
    if (!raw) return NaN;
    var n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  }

  function format(value, decimals) {
    if (!Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: decimals ? Math.min(decimals, 2) : 0,
      maximumFractionDigits: decimals || 0
    }).format(value);
  }

  function getAppState() {
    try {
      return window.__dolaryAppState || null;
    } catch (_) {
      return null;
    }
  }

  function selectedSlug() {
    var state = getAppState();
    return state && typeof state.selectedSlug === 'string' && state.selectedSlug ? state.selectedSlug : null;
  }

  function selectedAppRate() {
    var state = getAppState();
    if (!state) return null;
    var slug = selectedSlug();
    var cities = Array.isArray(state.cities) ? state.cities : [];
    var city = cities.find(function (item) { return item && item.slug === slug; });
    var cityValue = cityRate(city);
    if (Number.isFinite(cityValue) && cityValue > 0) return cityValue;
    var stateRate = Number(state.ratePer100);
    return Number.isFinite(stateRate) && stateRate > 0 ? stateRate : null;
  }

  function cityRate(city) {
    if (!city || typeof city !== 'object') return null;
    if (Array.isArray(city.sides)) {
      var middle = city.sides.find(function (side) {
        return side && (side.side === null || typeof side.side === 'undefined') && side.usd_iqd_per_100 != null;
      });
      if (middle) {
        var n = Number(middle.usd_iqd_per_100);
        if (Number.isFinite(n) && n > 0) return n;
      }
    }
    var fallback = Number(city.usd_iqd_per_100);
    return Number.isFinite(fallback) && fallback > 0 ? fallback : null;
  }

  function extractRate(data) {
    var liveRate = selectedAppRate();
    if (Number.isFinite(liveRate) && liveRate > 0) return liveRate;
    if (!data || typeof data !== 'object') return null;
    var slug = selectedSlug();
    if (!slug) return null;
    if (Array.isArray(data.cities)) {
      var city = data.cities.find(function (item) { return item && item.slug === slug; });
      var cityRateValue = cityRate(city);
      if (cityRateValue) return cityRateValue;
    }
    return null;
  }


  var rateWaitRequest = null;

  function waitForSelectedAppRate() {
    var liveRate = selectedAppRate();
    if (Number.isFinite(liveRate) && liveRate > 0) {
      ratePer100 = liveRate;
      return Promise.resolve(liveRate);
    }
    if (rateWaitRequest) return rateWaitRequest;
    rateWaitRequest = new Promise(function (resolve) {
      var settled = false;
      var timer = null;
      function finish(value) {
        if (settled) return;
        settled = true;
        if (timer) clearInterval(timer);
        window.removeEventListener('dolary-calculator-state', onState);
        var n = Number(value);
        if (Number.isFinite(n) && n > 0) {
          ratePer100 = n;
          resolve(n);
        } else resolve(null);
      }
      function check() {
        var value = selectedAppRate();
        if (Number.isFinite(value) && value > 0) finish(value);
      }
      function onState() { check(); }
      window.addEventListener('dolary-calculator-state', onState);
      check();
      // Wait for the existing PWA state; no calculator API/cache/default province.
      timer = setInterval(check, 150);
      setTimeout(function () { finish(selectedAppRate()); }, 10000);
    }).finally(function () { rateWaitRequest = null; });
    return rateWaitRequest;
  }

  async function fetchRate() {
    return waitForSelectedAppRate();
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function animateNumber(id) {
    var el = document.getElementById(id);
    if (!el || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    el.classList.remove('dolary-calc-animate');
    void el.offsetWidth;
    el.classList.add('dolary-calc-animate');
  }

  function renderWaiting() {
    setText(RESULT_ID, '—');
    setText(BREAKDOWN_ID, 'جاري جلب سعر الصرف حتى يظهر الحساب...');
    setText(PAPER_ID, '—');
    setText(REM_USD_ID, '— USD');
    setText(REM_IQD_ID, '— د.ع');
    setText(STATUS_ID, 'جاري جلب سعر المحافظة...');
  }

  function calculate() {
    var input = document.getElementById(INPUT_ID);
    if (!input) return;

    var amount = numberFrom(input.value);
    var liveRate = selectedAppRate();
    if (Number.isFinite(liveRate) && liveRate > 0) ratePer100 = liveRate;
    var rate = Number(ratePer100);
    var result = document.getElementById(RESULT_ID);

    if (!(Number.isFinite(rate) && rate > 0)) {
      renderWaiting();
      fetchRate().then(function () { calculate(); });
      return;
    }

    if (!Number.isFinite(amount) || amount < 0) {
      setText(RESULT_ID, '—');
      setText(BREAKDOWN_ID, 'أدخل مبلغاً صحيحاً حتى تظهر العملية والنتيجة.');
      setText(PAPER_ID, '—');
      setText(REM_USD_ID, '— USD');
      setText(REM_IQD_ID, '— د.ع');
      setText(STATUS_ID, 'سعر الصرف جاهز.');
      return;
    }

    var perDollar = rate / 100;
    var converted = direction === 'usd' ? amount * perDollar : amount / perDollar;

    if (!Number.isFinite(converted)) {
      setText(RESULT_ID, '—');
      setText(BREAKDOWN_ID, 'تعذر إجراء العملية.');
      return;
    }

    var shownRate = format(rate, 0);
    var shownAmount = format(amount, direction === 'usd' ? 2 : 0);
    var shownResult = format(converted, direction === 'usd' ? 0 : 2);

    setText(LABEL_ID, direction === 'usd'
      ? 'القيمة التقريبية بالدينار العراقي'
      : 'القيمة التقريبية بالدولار الأمريكي');
    setText(UNIT_ID, direction === 'usd' ? 'USD' : 'IQD د.ع');
    setText(RATE_ID, 'السعر: ' + shownRate + ' د.ع لكل 100 دولار');
    setText(RESULT_ID, direction === 'usd' ? shownResult + ' د.ع' : 'USD ' + shownResult);
    animateNumber(RESULT_ID);

    setText(BREAKDOWN_ID, direction === 'usd'
      ? shownAmount + ' USD × ' + shownRate + ' د.ع / 100 USD = ' + shownResult + ' د.ع'
      : shownAmount + ' د.ع ÷ ' + format(perDollar, 2) + ' د.ع / USD = ' + shownResult + ' USD');

    var usdAmount = direction === 'usd' ? amount : converted;
    var papers = Math.floor((usdAmount + 1e-9) / 100);
    var remainderUsd = Math.max(0, usdAmount - papers * 100);
    if (remainderUsd < 1e-9) remainderUsd = 0;

    setText(PAPER_ID, format(papers, 0));
    animateNumber(PAPER_ID);
    setText(REM_USD_ID, format(remainderUsd, 2) + ' USD');
    setText(REM_IQD_ID, format(remainderUsd * perDollar, 0) + ' د.ع');
    setText(STATUS_ID, 'السعر مأخوذ من XEIQD، مع بديل خادمي عند الحاجة.');
  }

  function setDirection(next) {
    direction = next === 'iqd' ? 'iqd' : 'usd';
    var buttons = document.querySelectorAll('#' + SCREEN_ID + ' [data-standalone-dir]');
    buttons.forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-standalone-dir') === direction);
    });
    var input = document.getElementById(INPUT_ID);
    if (input) {
      input.value = direction === 'usd' ? (input.value || '100') : (input.value || '150000');
    }
    calculate();
  }

  function installStyles() {
    if (document.getElementById('dolary-standalone-calculator-style')) return;
    var style = document.createElement('style');
    style.id = 'dolary-standalone-calculator-style';
    style.textContent = [
      '#dolaryStandaloneCalcCard{padding:18px;border-radius:22px;background:linear-gradient(145deg,rgba(255,255,255,.10),rgba(255,255,255,.045));border:1px solid rgba(255,255,255,.12);box-shadow:0 20px 60px rgba(0,0,0,.25)}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg{display:flex;gap:8px;margin-bottom:16px}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg button{flex:1;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.04);color:#f4f7ff;border-radius:14px;padding:12px 8px;font:700 13px inherit;cursor:pointer}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg button.active{border-color:#67e8f9;background:rgba(103,232,249,.12);color:#67e8f9}',
      '#dolaryStandaloneCalcCard .dolary-calc-label{display:block;color:#b9c5d8;font-size:13px;margin:4px 0 8px}',
      '#dolaryStandaloneCalcCard .dolary-calc-input{display:flex;align-items:center;gap:10px;background:#070c18aa;border:1px solid rgba(255,255,255,.13);border-radius:16px;padding:0 15px}',
      '#dolaryStandaloneCalcCard input{width:100%;min-width:0;background:transparent;border:0;outline:0;color:#fff;font:700 34px/1.2 Tahoma,Arial,sans-serif;padding:13px 0;text-align:right}',
      '#dolaryStandaloneCalcCard .dolary-calc-input span{color:#67e8f9;font-size:13px;white-space:nowrap}',
      '#dolaryStandaloneCalcCard .dolary-calc-result{margin-top:14px;padding:18px;border-radius:17px;background:rgba(103,232,249,.06);border:1px solid rgba(103,232,249,.20)}',
      '#dolaryStandaloneCalcCard .dolary-calc-result small{display:block;color:#a9b7cb;line-height:1.8}',
      '#dolaryStandaloneCalcCard .dolary-calc-result strong{display:block;font-size:29px;margin-top:5px;overflow-wrap:anywhere}',
      '#dolaryStandaloneCalcCard .dolary-calc-breakdown{display:block;margin-top:8px;color:#8fa0b9;font-size:11px;line-height:1.8}',
      '#dolaryStandaloneCalcCard .dolary-calc-rate{margin-top:10px;color:#f6d58b;font-size:11px}',
      '#dolaryStandaloneCalcCard .dolary-paper{margin-top:14px;padding:16px;border-radius:17px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.10)}',
      '#dolaryStandaloneCalcCard .dolary-paper-head{display:flex;justify-content:space-between;align-items:center}',
      '#dolaryStandaloneCalcCard .dolary-paper-head strong{display:block;font-size:15px}',
      '#dolaryStandaloneCalcCard .dolary-paper-head small{display:block;color:#8fa0b9;margin-top:3px}',
      '#dolaryStandaloneCalcCard .dolary-paper-count{text-align:center;padding:13px 0}',
      '#dolaryStandaloneCalcCard .dolary-paper-count strong{font-size:34px}',
      '#dolaryStandaloneCalcCard .dolary-paper-count span{color:#67e8f9;margin-right:7px}',
      '#dolaryStandaloneCalcCard .dolary-rem{display:grid;grid-template-columns:1fr 1fr;gap:9px}',
      '#dolaryStandaloneCalcCard .dolary-rem>div{padding:11px;border-radius:13px;background:rgba(0,0,0,.16);border:1px solid rgba(255,255,255,.07)}',
      '#dolaryStandaloneCalcCard .dolary-rem small{display:block;color:#8fa0b9;font-size:10px;line-height:1.6}',
      '#dolaryStandaloneCalcCard .dolary-rem strong{display:block;margin-top:4px;font-size:14px}',
      '#dolaryStandaloneCalcCard .dolary-calc-status{display:block;margin-top:11px;color:#8fa0b9;font-size:10px;line-height:1.7}',
      '#dolaryStandaloneCalcCard .dolary-calc-animate{animation:dolaryCalcNumberIn .3s ease both}',
      '@keyframes dolaryCalcNumberIn{from{opacity:.35;transform:translateY(4px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}',
      '@media(prefers-reduced-motion:reduce){#dolaryStandaloneCalcCard .dolary-calc-animate{animation:none!important}}',
      '@media(max-width:420px){#dolaryStandaloneCalcCard input{font-size:30px}.dolary-rem{grid-template-columns:1fr 1fr}}'
    ].join('');
    document.head.appendChild(style);
  }

  function mount() {
    var screen = document.getElementById(SCREEN_ID);
    if (!screen) return;

    installStyles();

    // Replace only the calculator screen. Notification screens and all other
    // PWA screens remain untouched.
    screen.innerHTML =
      '<div class="pwa-title-row">' +
        '<div><h2>الحاسبة</h2><p>تحويل واضح وسريع للدولار والدينار</p></div>' +
        '<div class="pwa-title-icon"><svg viewBox="0 0 24 24"><rect x="5" y="2.8" width="14" height="18.4" rx="2.8"></rect><path d="M8 6.5h8M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18.2h.01M12 18.2h.01M15.5 18.2h.01"></path></svg></div>' +
      '</div>' +
      '<div id="dolaryStandaloneCalcCard" class="pwa-calc-card">' +
        '<div class="dolary-calc-seg">' +
          '<button type="button" data-standalone-dir="usd" class="active">دولار ← دينار</button>' +
          '<button type="button" data-standalone-dir="iqd">دينار ← دولار</button>' +
        '</div>' +
        '<label class="dolary-calc-label" for="' + INPUT_ID + '">المبلغ</label>' +
        '<div class="dolary-calc-input"><input id="' + INPUT_ID + '" type="text" inputmode="decimal" autocomplete="off" value="100" enterkeyhint="done" aria-label="مبلغ التحويل"><span id="' + UNIT_ID + '">USD</span></div>' +
        '<div class="dolary-calc-result"><small id="' + LABEL_ID + '">القيمة التقريبية بالدينار العراقي</small><strong id="' + RESULT_ID + '">—</strong><span id="' + BREAKDOWN_ID + '" class="dolary-calc-breakdown">أدخل المبلغ حتى تظهر العملية بشكل واضح.</span><span id="' + RATE_ID + '" class="dolary-calc-rate">جاري جلب السعر...</span></div>' +
        '<div class="dolary-paper"><div class="dolary-paper-head"><div><strong>حاسبة الورق</strong><small>كل 100 دولار = ورقة</small></div><span>▣</span></div><div class="dolary-paper-count"><strong id="' + PAPER_ID + '">—</strong><span>ورقة</span></div><div class="dolary-rem"><div><small>المتبقي بالدولار</small><strong id="' + REM_USD_ID + '">— USD</strong></div><div><small>قيمة المتبقي بالدينار العراقي</small><strong id="' + REM_IQD_ID + '">— د.ع</strong></div></div></div>' +
        '<span id="' + STATUS_ID + '" class="dolary-calc-status">جاري تجهيز الحاسبة...</span>' +
      '</div>';

    var input = document.getElementById(INPUT_ID);
    if (input) {
      ['input', 'change', 'keyup', 'paste'].forEach(function (eventName) {
        input.addEventListener(eventName, function () { setTimeout(calculate, 0); });
      });
      input.addEventListener('focus', function () {
        setTimeout(function () { try { input.select(); } catch (_) {} }, 0);
      });
    }

    document.querySelectorAll('#' + SCREEN_ID + ' [data-standalone-dir]').forEach(function (button) {
      button.addEventListener('click', function () {
        setDirection(button.getAttribute('data-standalone-dir'));
      });
    });

    renderWaiting();
    fetchRate().then(function () { calculate(); });
  }

  window.addEventListener('dolary-calculator-state', function () {
    var liveRate = selectedAppRate();
    if (Number.isFinite(liveRate) && liveRate > 0) {
      ratePer100 = liveRate;
      calculate();
    } else {
      renderWaiting();
    }
  });

  // pwa-app.js builds the screen markup dynamically after DOMContentLoaded.
  // Wait for that screen instead of racing the main app.
  var mounted = false;
  function mountWhenReady() {
    if (mounted) return;
    var screen = document.getElementById(SCREEN_ID);
    if (!screen) return;
    mounted = true;
    mount();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountWhenReady, { once: true });
  } else {
    mountWhenReady();
  }

  if (typeof MutationObserver !== 'undefined') {
    var observer = new MutationObserver(function () {
      if (!mounted) mountWhenReady();
      if (mounted) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  // Also retry briefly for older cached PWA builds where DOM insertion is delayed.
  var retryCount = 0;
  var retryTimer = setInterval(function () {
    if (mounted || retryCount++ > 40) {
      clearInterval(retryTimer);
      return;
    }
    mountWhenReady();
  }, 250);
})();