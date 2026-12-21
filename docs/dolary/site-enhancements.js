/* Dolary website-only UX helpers.
 * The chart stores only rates actually rendered for this browser.
 * It is intentionally separate from the installed PWA, ads and push code.
 */
(function () {
  'use strict';

  /* Never run website-only helpers inside the installed PWA shell. */
  if (document.documentElement.classList.contains('pwa-mode')) return;

  var STORAGE_KEY = 'dolary.site.rateHistory.v1';
  var RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
  var currentRange = 24;
  var captureTimer = null;

  function byId(id) { return document.getElementById(id); }
  function formatRate(value) {
    if (!Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
  }
  function normalizeDigits(value) {
    return String(value == null ? '' : value)
      .replace(/[٠-٩]/g, function (ch) { return String(ch.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (ch) { return String(ch.charCodeAt(0) - 1776); });
  }
  function parseRate(value) {
    var raw = normalizeDigits(value).replace(/[,\s٬،]/g, '');
    var match = raw.match(/\d+(?:\.\d+)?/);
    if (!match) return null;
    var result = Number(match[0]);
    return Number.isFinite(result) && result > 0 ? result : null;
  }
  function readHistory() {
    try {
      var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }
  function saveHistory(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (_) {
      return false;
    }
  }
  function selectedSlug() {
    var select = byId('provinceSelect');
    return select && select.value ? select.value : 'baghdad';
  }
  function selectedName() {
    var label = byId('provincePickerLabel');
    return label && label.textContent.trim() ? label.textContent.trim() : 'المحافظة المختارة';
  }

  function captureRate() {
    var rateEl = byId('rateValue');
    var status = byId('status');
    if (!rateEl || !status) return;
    if (/غير متاح|تعذر|جاري التحديث/i.test(status.textContent || '')) return;
    var rate = parseRate(rateEl.textContent);
    var slug = selectedSlug();
    if (!rate || !slug) return;

    var now = Date.now();
    var data = readHistory();
    var entries = Array.isArray(data[slug]) ? data[slug] : [];
    var last = entries.length ? entries[entries.length - 1] : null;

    /* Ignore repeated animation frames and duplicate refresh observations. */
    if (last && last.r === rate && now - Number(last.t || 0) < 90000) {
      renderHistory();
      return;
    }

    entries.push({ t: now, r: rate });
    entries = entries.filter(function (entry) {
      return entry && Number.isFinite(Number(entry.t)) &&
        Number.isFinite(Number(entry.r)) &&
        Number(entry.t) >= now - RETENTION_MS &&
        Number(entry.r) > 0;
    }).slice(-500);
    data[slug] = entries;
    if (!saveHistory(data)) {
      setHistoryEmpty('تعذر حفظ السجل على هذا الجهاز. تحقق من مساحة التخزين في المتصفح.');
      return;
    }
    renderHistory();
  }

  function scheduleCapture() {
    if (captureTimer !== null) window.clearTimeout(captureTimer);
    captureTimer = window.setTimeout(function () {
      captureTimer = null;
      captureRate();
    }, 850);
  }

  function svgNode(name, attrs, value) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.keys(attrs || {}).forEach(function (key) {
      node.setAttribute(key, String(attrs[key]));
    });
    if (value != null) node.textContent = String(value);
    return node;
  }

  function setHistoryEmpty(message) {
    var empty = byId('historyEmpty');
    var svg = byId('rateHistoryChart');
    if (empty) {
      empty.hidden = false;
      empty.textContent = message;
    }
    if (svg) svg.hidden = true;
  }

  function renderHistory() {
    var svg = byId('rateHistoryChart');
    var empty = byId('historyEmpty');
    if (!svg || !empty) return;

    var slug = selectedSlug();
    var data = readHistory();
    var all = Array.isArray(data[slug]) ? data[slug] : [];
    var cutoff = Date.now() - currentRange * 60 * 60 * 1000;
    var points = all.filter(function (entry) {
      return Number(entry.t) >= cutoff && Number.isFinite(Number(entry.r));
    }).sort(function (a, b) { return Number(a.t) - Number(b.t); });

    var city = byId('historyCity');
    if (city) city.textContent = 'المحافظة: ' + selectedName();

    var latest = points.length ? Number(points[points.length - 1].r) :
      (all.length ? Number(all[all.length - 1].r) : null);
    var high = points.length ? Math.max.apply(null, points.map(function (p) { return Number(p.r); })) : null;
    var low = points.length ? Math.min.apply(null, points.map(function (p) { return Number(p.r); })) : null;
    if (byId('historyLatest')) byId('historyLatest').textContent = latest ? formatRate(latest) : '—';
    if (byId('historyHigh')) byId('historyHigh').textContent = high ? formatRate(high) : '—';
    if (byId('historyLow')) byId('historyLow').textContent = low ? formatRate(low) : '—';

    if (points.length < 2) {
      var msg = points.length === 0
        ? (all.length === 0
          ? 'بدأنا نجمع القراءات من زياراتك الآن. سيظهر الرسم بعد تسجيل قراءتين فعليتين على الأقل لهذه المحافظة.'
          : 'لا توجد قراءات مرصودة ضمن هذه الفترة. جرّب فترة 7 أيام أو ارجع لاحقاً بعد تسجيل قراءات جديدة.')
        : 'لدينا قراءة فعلية واحدة فقط لهذه المدة. استخدم دولاري لاحقاً حتى يكتمل الرسم؛ لن نعرض بيانات تقديرية.';
      setHistoryEmpty(msg);
      return;
    }

    empty.hidden = true;
    svg.hidden = false;
    svg.replaceChildren();

    var width = 680, height = 220;
    var left = 64, right = 650, top = 18, bottom = 174;
    var minValue = low, maxValue = high;
    var span = maxValue - minValue;
    var padding = span === 0 ? Math.max(100, maxValue * 0.001) : span * 0.18;
    var minY = minValue - padding, maxY = maxValue + padding;
    var timeStart = Number(points[0].t), timeEnd = Number(points[points.length - 1].t);
    var timeSpan = Math.max(1, timeEnd - timeStart);
    function xAt(t) { return left + ((Number(t) - timeStart) / timeSpan) * (right - left); }
    function yAt(v) { return bottom - ((Number(v) - minY) / Math.max(1, maxY - minY)) * (bottom - top); }

    for (var i = 0; i < 4; i++) {
      var ratio = i / 3;
      var y = top + ratio * (bottom - top);
      var labelValue = maxY - ratio * (maxY - minY);
      svg.appendChild(svgNode('line', { x1: left, y1: y, x2: right, y2: y, class: 'history-gridline' }));
      svg.appendChild(svgNode('text', { x: left - 9, y: y + 4, 'text-anchor': 'end', class: 'history-axis-label' }, formatRate(labelValue)));
    }

    var coords = points.map(function (p) {
      return { x: xAt(p.t), y: yAt(p.r), r: Number(p.r) };
    });
    var polyPoints = coords.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
    var areaPoints = left + ',' + bottom + ' ' + polyPoints + ' ' + right + ',' + bottom;
    svg.appendChild(svgNode('polygon', { points: areaPoints, class: 'history-area' }));
    svg.appendChild(svgNode('polyline', { points: polyPoints, class: 'history-line' }));

    coords.forEach(function (p, index) {
      if (index === 0 || index === coords.length - 1 || index % Math.max(1, Math.floor(coords.length / 5)) === 0) {
        svg.appendChild(svgNode('circle', { cx: p.x, cy: p.y, r: 4, class: 'history-point' }));
      }
    });

    var firstDate = new Date(timeStart), lastDate = new Date(timeEnd);
    var firstLabel = currentRange === 24
      ? firstDate.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' })
      : firstDate.toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric' });
    var lastLabel = currentRange === 24
      ? lastDate.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' })
      : lastDate.toLocaleDateString('ar-IQ', { month: 'short', day: 'numeric' });
    svg.appendChild(svgNode('text', { x: left, y: 205, 'text-anchor': 'start', class: 'history-axis-label' }, firstLabel));
    svg.appendChild(svgNode('text', { x: right, y: 205, 'text-anchor': 'end', class: 'history-axis-label' }, lastLabel));
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('aria-label', 'تغير السعر المرصود محلياً لمحافظة ' + selectedName());
  }

  function filterProvinceCards() {
    var input = byId('provinceRatesSearch');
    var list = byId('provinceRates');
    if (!input || !list) return;
    var query = input.value.trim().toLocaleLowerCase('ar');
    var cards = Array.prototype.slice.call(list.querySelectorAll('.province-rate'));
    var visible = 0;
    cards.forEach(function (card) {
      var match = !query || card.textContent.toLocaleLowerCase('ar').indexOf(query) >= 0;
      card.hidden = !match;
      if (match) visible++;
    });
    var empty = list.querySelector('.province-search-empty');
    if (query && cards.length && !visible) {
      if (!empty) {
        empty = document.createElement('div');
        empty.className = 'province-search-empty';
        empty.textContent = 'ما لكينا محافظة بهذا الاسم.';
        list.appendChild(empty);
      }
    } else if (empty) {
      empty.remove();
    }
  }

  function init() {
    var rangeButtons = document.querySelectorAll('[data-history-range]');
    Array.prototype.forEach.call(rangeButtons, function (button) {
      button.addEventListener('click', function () {
        currentRange = button.getAttribute('data-history-range') === '168' ? 168 : 24;
        Array.prototype.forEach.call(rangeButtons, function (item) {
          item.setAttribute('aria-pressed', String(item === button));
        });
        renderHistory();
      });
    });

    var search = byId('provinceRatesSearch');
    if (search) search.addEventListener('input', filterProvinceCards);

    var list = byId('provinceRates');
    if (list && window.MutationObserver) {
      new MutationObserver(filterProvinceCards).observe(list, { childList: true });
    }

    var rateEl = byId('rateValue');
    var cityLabel = byId('provincePickerLabel');
    var updated = byId('updated');
    if (window.MutationObserver) {
      var observer = new MutationObserver(function () {
        /* Debounce rate animations; draw only after a stable observed value. */
        scheduleCapture();
      });
      [rateEl, cityLabel, updated].forEach(function (node) {
        if (node) observer.observe(node, { childList: true, characterData: true, subtree: true });
      });
    }

    renderHistory();
    filterProvinceCards();
    scheduleCapture();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
