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
    if (!slug) return null;
    var cities = Array.isArray(state.cities) ? state.cities : [];
    var city = cities.find(function (item) { return item && item.slug === slug; });
    return cityRate(city);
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

  function fetchRate() {
    return waitForSelectedAppRate();
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function animateNumber(id, textValue) {
    var el = document.getElementById(id);
    if (!el) return;
    var targetText = String(textValue == null ? el.textContent : textValue);
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var targetMatch = targetText.match(/-?[\\d,]+(?:\\.\\d+)?/);
    if (reduceMotion || !targetMatch) {
      el.textContent = targetText;
      return;
    }
    var target = Number(targetMatch[0].replace(/,/g, ''));
    if (!Number.isFinite(target)) {
      el.textContent = targetText;
      return;
    }
    var previous = Number(el.dataset.calcAnimValue);
    if (!Number.isFinite(previous)) previous = target;
    var prefix = targetText.slice(0, targetMatch.index);
    var suffix = targetText.slice(targetMatch.index + targetMatch[0].length);
    var start = performance.now();
    var duration = 360;
    el.classList.remove('dolary-calc-animate');
    void el.offsetWidth;
    el.classList.add('dolary-calc-animate');
    function frame(now) {
      var progress = Math.min(1, (now - start) / duration);
      var eased = 1 - Math.pow(1 - progress, 3);
      var value = previous + (target - previous) * eased;
      var decimals = /\\.\\d+/.test(targetMatch[0]) ? Math.min(2, targetMatch[0].split('.')[1].length) : 0;
      var shown = new Intl.NumberFormat('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      }).format(value);
      el.textContent = prefix + shown + suffix;
      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        el.dataset.calcAnimValue = String(target);
        el.textContent = targetText;
      }
    }
    requestAnimationFrame(frame);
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
    ratePer100 = Number.isFinite(liveRate) && liveRate > 0 ? liveRate : null;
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
    var resultText = direction === 'usd' ? shownResult + ' د.ع' : 'USD ' + shownResult;
    animateNumber(RESULT_ID, resultText);

    setText(BREAKDOWN_ID, direction === 'usd'
      ? shownAmount + ' USD × ' + shownRate + ' د.ع / 100 USD = ' + shownResult + ' د.ع'
      : shownAmount + ' د.ع ÷ ' + format(perDollar, 2) + ' د.ع / USD = ' + shownResult + ' USD');

    var usdAmount = direction === 'usd' ? amount : converted;
    var papers = Math.floor((usdAmount + 1e-9) / 100);
    var remainderUsd = Math.max(0, usdAmount - papers * 100);
    if (remainderUsd < 1e-9) remainderUsd = 0;

    animateNumber(PAPER_ID, format(papers, 0));
    setText(REM_USD_ID, format(remainderUsd, 2) + ' USD');
    setText(REM_IQD_ID, format(remainderUsd * perDollar, 0) + ' د.ع');
    setText(STATUS_ID, 'السعر مأخوذ من حالة المحافظة الحالية في دولاري.');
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
      '#dolaryStandaloneCalcCard{position:relative;overflow:hidden;padding:16px;border-radius:24px;background:linear-gradient(155deg,rgba(19,39,72,.96),rgba(8,13,27,.98));border:1px solid rgba(120,199,255,.16);box-shadow:0 20px 55px rgba(0,0,0,.28),inset 0 1px rgba(255,255,255,.07);isolation:isolate}', 
      '#dolaryStandaloneCalcCard:before{content:"";position:absolute;inset:-80px auto auto -70px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(103,200,255,.14),rgba(103,200,255,0) 70%);pointer-events:none;z-index:-1}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg{display:flex;gap:8px;margin-bottom:14px;padding:4px;border-radius:17px;background:rgba(0,0,0,.16);border:1px solid rgba(255,255,255,.06)}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg button{flex:1;min-height:44px;border:1px solid transparent;background:transparent;color:#9eabc0;border-radius:13px;padding:10px 8px;font:800 12px "IBM Plex Sans Arabic",Tahoma,sans-serif;cursor:pointer;transition:transform .18s ease,background .22s ease,color .22s ease,border-color .22s ease;touch-action:manipulation;-webkit-tap-highlight-color:transparent}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg button.active{border-color:rgba(103,232,249,.24);background:linear-gradient(135deg,rgba(103,232,249,.16),rgba(130,156,255,.10));color:#8feaff;box-shadow:0 7px 18px rgba(67,183,255,.10)}',
      '#dolaryStandaloneCalcCard .dolary-calc-seg button:active{transform:scale(.97)}',
      '#dolaryStandaloneCalcCard .dolary-calc-label{display:block;color:#b9c5d8;font-size:13px;margin:4px 0 8px}',
      '#dolaryStandaloneCalcCard .dolary-calc-input{display:flex;align-items:center;gap:10px;background:rgba(3,9,20,.56);border:1px solid rgba(255,255,255,.10);border-radius:17px;padding:0 14px;transition:border-color .22s ease,box-shadow .22s ease,transform .22s ease}',
      '#dolaryStandaloneCalcCard .dolary-calc-input:focus-within{border-color:rgba(103,232,249,.42);box-shadow:0 0 0 4px rgba(103,232,249,.07),0 10px 26px rgba(0,0,0,.16);transform:translateY(-1px)}',
      '#dolaryStandaloneCalcCard input{width:100%;min-width:0;background:transparent;border:0;outline:0;color:#fff;font:700 clamp(25px,8.2vw,34px)/1.2 Tahoma,Arial,sans-serif;padding:13px 0;text-align:right;font-variant-numeric:tabular-nums}',
      '#dolaryStandaloneCalcCard .dolary-calc-input span{color:#67e8f9;font-size:13px;white-space:nowrap}',
      '#dolaryStandaloneCalcCard .dolary-calc-result{position:relative;margin-top:12px;padding:16px;border-radius:18px;background:linear-gradient(135deg,rgba(54,145,255,.13),rgba(103,232,249,.055));border:1px solid rgba(103,200,255,.18);box-shadow:inset 0 1px rgba(255,255,255,.04);overflow:hidden}',
      '#dolaryStandaloneCalcCard .dolary-calc-result:after{content:"";position:absolute;top:-55px;left:-35px;width:130px;height:130px;border-radius:50%;background:rgba(103,232,249,.07);filter:blur(3px);pointer-events:none}',
      '#dolaryStandaloneCalcCard .dolary-calc-result small{display:block;color:#a9b7cb;line-height:1.8}',
      '#dolaryStandaloneCalcCard .dolary-calc-result strong{display:flex;align-items:center;justify-content:center;min-height:54px;width:100%;font-size:clamp(23px,7.2vw,32px);line-height:1.18;margin-top:5px;color:#fff;font-weight:900;direction:ltr;unicode-bidi:plaintext;text-align:center;font-variant-numeric:tabular-nums;white-space:normal;overflow-wrap:anywhere;word-break:break-word;letter-spacing:-.45px}',
      '#dolaryStandaloneCalcCard .dolary-calc-breakdown{display:block;margin-top:8px;color:#8fa0b9;font-size:clamp(9px,2.8vw,11px);line-height:1.8}',
      '#dolaryStandaloneCalcCard .dolary-calc-rate{margin-top:10px;color:#f6d58b;font-size:11px}',
      '#dolaryStandaloneCalcCard .dolary-paper{margin-top:10px;padding:14px;border-radius:18px;background:linear-gradient(145deg,rgba(255,255,255,.055),rgba(255,255,255,.025));border:1px solid rgba(255,255,255,.08);box-shadow:inset 0 1px rgba(255,255,255,.035)}',
      '#dolaryStandaloneCalcCard .dolary-paper-head{display:flex;justify-content:space-between;align-items:center}',
      '#dolaryStandaloneCalcCard .dolary-paper-head strong{display:block;font-size:15px}',
      '#dolaryStandaloneCalcCard .dolary-paper-head small{display:block;color:#8fa0b9;margin-top:3px}',
      '#dolaryStandaloneCalcCard .dolary-paper-count{text-align:center;padding:13px 0}',
      '#dolaryStandaloneCalcCard .dolary-paper-count strong{font-size:clamp(28px,8.8vw,36px);font-weight:900;font-variant-numeric:tabular-nums;line-height:1.1}',
      '#dolaryStandaloneCalcCard .dolary-paper-count span{color:#67e8f9;margin-right:7px}',
      '#dolaryStandaloneCalcCard .dolary-rem{display:grid;grid-template-columns:1fr 1fr;gap:9px}',
      '#dolaryStandaloneCalcCard .dolary-rem>div{padding:11px;border-radius:13px;background:rgba(0,0,0,.16);border:1px solid rgba(255,255,255,.07)}',
      '#dolaryStandaloneCalcCard .dolary-rem small{display:block;color:#8fa0b9;font-size:10px;line-height:1.6}',
      '#dolaryStandaloneCalcCard .dolary-rem strong{display:block;margin-top:4px;font-size:clamp(12px,3.6vw,14px);line-height:1.35;overflow-wrap:anywhere}',
      '#dolaryStandaloneCalcCard .dolary-calc-status{display:block;margin-top:11px;color:#8fa0b9;font-size:10px;line-height:1.7}',
      '#dolaryStandaloneCalcCard .dolary-calc-animate{animation:dolaryCalcNumberIn .42s cubic-bezier(.22,.8,.24,1) both}',
      '#dolaryStandaloneCalcCard .dolary-calc-status{transition:opacity .22s ease,color .22s ease}',
      '@keyframes dolaryCalcNumberIn{0%{opacity:.35;transform:translateY(5px) scale(.96);filter:blur(1px)}55%{opacity:1;transform:translateY(-1px) scale(1.015);filter:blur(0)}100%{opacity:1;transform:translateY(0) scale(1)}}',
      '@media(prefers-reduced-motion:reduce){#dolaryStandaloneCalcCard .dolary-calc-animate{animation:none!important}}',
      '@media(max-width:420px){#dolaryStandaloneCalcCard{padding:14px}.dolary-rem{grid-template-columns:1fr 1fr}}',
      '@media(prefers-reduced-motion:reduce){#dolaryStandaloneCalcCard *{scroll-behavior:auto!important}#dolaryStandaloneCalcCard .dolary-calc-seg button,#dolaryStandaloneCalcCard .dolary-calc-input,#dolaryStandaloneCalcCard .dolary-calc-status{transition:none!important}}'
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

  window.addEventListener('dolary-calculator-opened', function () {
    calculate();
  });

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
    if (screen.getAttribute('data-pwa-native-calculator') === '1') {
      mounted = true;
      return;
    }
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