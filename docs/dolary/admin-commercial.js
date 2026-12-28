(() => {
  'use strict';

  const passwordEl = document.getElementById('p');
  const tabNotifications = document.getElementById('tabNotifications');
  const tabCommercial = document.getElementById('tabCommercial');
  const notificationsPanel = document.getElementById('notificationsPanel');
  const commercialPanel = document.getElementById('commercialPanel');
  const commercialStatus = document.getElementById('commercialStatus');
  const requestsEl = document.getElementById('commercialRequests');
  const subscriptionsEl = document.getElementById('commercialSubscriptions');
  const refresh = document.getElementById('commercialRefresh');

  if (!passwordEl || !tabNotifications || !tabCommercial || !notificationsPanel || !commercialPanel) return;

  const API = '/api/v1';
  let loaded = false;
  let busy = false;

  function money(value) {
    return Number(value || 0).toLocaleString('en-US') + ' د.ع';
  }

  function waNumber(value) {
    let number = String(value || '').replace(/[^0-9]/g, '');
    if (number.startsWith('964')) return number;
    if (number.startsWith('0')) return '964' + number.slice(1);
    return number;
  }

  function waLink(value, name, plan) {
    const number = waNumber(value);
    if (!number) return '#';
    const message = 'هلا بيك، بخصوص إعلان ' + (name || 'نشاطك التجاري') +
      ' داخل دولاري.\nالخطة المطلوبة: ' + (plan || 'غير محددة') +
      '\nنكمل إجراءات الدفع والتفعيل هنا.';
    return 'https://wa.me/' + number + '?text=' + encodeURIComponent(message);
  }

  function setTab(name) {
    const commercial = name === 'commercial';
    tabNotifications.classList.toggle('active', !commercial);
    tabCommercial.classList.toggle('active', commercial);
    tabNotifications.setAttribute('aria-selected', String(!commercial));
    tabCommercial.setAttribute('aria-selected', String(commercial));
    notificationsPanel.classList.toggle('hidden', commercial);
    commercialPanel.classList.toggle('hidden', !commercial);
    if (commercial && !loaded) loadCommercial();
  }

  async function api(path, options) {
    const opts = Object.assign({
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {}
    }, options || {});
    opts.headers = Object.assign({}, opts.headers, {
      'X-Dolary-Admin-Password': passwordEl.value.trim()
    });
    const response = await fetch(API + path, opts);
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data || data.ok === false) {
      throw new Error(data.error || ('HTTP ' + response.status));
    }
    return data;
  }

  function makeButton(label, className, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className || '';
    button.textContent = label;
    button.addEventListener('click', handler);
    return button;
  }

  function renderRequests(rows) {
    requestsEl.replaceChildren();

    if (!rows.length) {
      requestsEl.innerHTML = '<div class="commercial-empty">لا توجد طلبات إعلان حالياً.</div>';
      return;
    }

    rows.forEach((request) => {
      const item = document.createElement('article');
      item.className = 'commercial-item';

      const head = document.createElement('div');
      head.className = 'commercial-item-head';

      const left = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'commercial-item-title';
      title.textContent = request.name || 'نشاط تجاري';

      const subtitle = document.createElement('div');
      subtitle.className = 'small';
      subtitle.textContent = (request.requested_plan_name || 'خطة غير محددة') + ' • ' + (request.province_slug || '');

      left.append(title, subtitle);

      const badge = document.createElement('span');
      badge.className = 'commercial-badge';
      badge.textContent = request.status || 'pending';

      head.append(left, badge);
      item.append(head);

      const meta = document.createElement('div');
      meta.className = 'commercial-meta';

      [
        ['اسم المسؤول', request.contact_name],
        ['واتساب', request.whatsapp || '—'],
        ['الهاتف', request.phone || '—'],
        ['الخطة', (request.requested_plan_name || '—') + ' — ' + money(request.requested_plan_price_iqd)]
      ].forEach(([label, value]) => {
        const cell = document.createElement('div');
        const name = document.createElement('span');
        const valueEl = document.createElement('b');
        name.textContent = label;
        valueEl.textContent = value;
        cell.append(name, valueEl);
        meta.append(cell);
      });

      item.append(meta);

      const row = document.createElement('div');
      row.className = 'commercial-row';

      if (request.whatsapp) {
        const link = document.createElement('a');
        link.className = 'commercial-btn';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.href = waLink(request.whatsapp, request.name, request.requested_plan_name);
        link.textContent = 'فتح واتساب';
        row.append(link);
      }

      if (request.status === 'pending') {
        row.append(
          makeButton('موافقة وتحضير الاشتراك', 'commercial-btn', () => changeRequest(request.id, 'approved')),
          makeButton('رفض', 'commercial-btn secondary', () => changeRequest(request.id, 'rejected'))
        );
      }

      item.append(row);
      requestsEl.append(item);
    });
  }

  function renderSubscriptions(rows) {
    subscriptionsEl.replaceChildren();

    if (!rows.length) {
      subscriptionsEl.innerHTML = '<div class="commercial-empty">لا توجد اشتراكات حالياً.</div>';
      return;
    }

    rows.forEach((subscription) => {
      const item = document.createElement('article');
      item.className = 'commercial-item';

      const head = document.createElement('div');
      head.className = 'commercial-item-head';

      const title = document.createElement('div');
      title.className = 'commercial-item-title';
      title.textContent = subscription.business_name || subscription.business_id;

      const badge = document.createElement('span');
      badge.className = 'commercial-badge';
      badge.textContent = subscription.status;

      head.append(title, badge);
      item.append(head);

      const meta = document.createElement('div');
      meta.className = 'commercial-meta';

      [
        ['الخطة', subscription.plan_name || subscription.plan_slug],
        ['السعر', money(subscription.price_iqd)],
        ['طريقة الدفع', subscription.payment_method || '—'],
        ['رقم المرجع', subscription.payment_reference || '—']
      ].forEach(([label, value]) => {
        const cell = document.createElement('div');
        const name = document.createElement('span');
        const valueEl = document.createElement('b');
        name.textContent = label;
        valueEl.textContent = value;
        cell.append(name, valueEl);
        meta.append(cell);
      });

      item.append(meta);

      const row = document.createElement('div');
      row.className = 'commercial-row';

      if (subscription.status === 'pending') {
        row.append(makeButton(
          'تفعيل بعد الدفع',
          'commercial-btn',
          () => activateSubscription(subscription.id)
        ));
      }

      if (subscription.status === 'active') {
        const expiry = document.createElement('span');
        expiry.className = 'small';
        expiry.textContent = 'ينتهي: ' + (subscription.ends_at || '—');
        row.append(expiry);
      }

      item.append(row);
      subscriptionsEl.append(item);
    });
  }

  async function changeRequest(id, nextStatus) {
    commercialStatus.textContent = 'جارٍ تحديث الطلب…';
    try {
      await api('/admin/join-requests/' + encodeURIComponent(id) + '/status', {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({status: nextStatus})
      });
      await loadCommercial();
    } catch (error) {
      commercialStatus.textContent = 'فشل تحديث الطلب: ' + error.message;
    }
  }

  async function activateSubscription(id) {
    commercialStatus.textContent = 'جارٍ تفعيل الاشتراك…';
    try {
      await api('/admin/subscriptions/' + encodeURIComponent(id) + '/status', {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          status: 'active',
          payment_method: 'whatsapp',
          payment_reference: 'manual_whatsapp'
        })
      });
      await loadCommercial();
    } catch (error) {
      commercialStatus.textContent = 'فشل التفعيل: ' + error.message;
    }
  }

  async function loadCommercial() {
    const password = passwordEl.value.trim();

    if (!password) {
      commercialStatus.textContent = 'اكتب كلمة مرور الإدارة أولاً.';
      return;
    }

    if (busy) return;

    busy = true;
    commercialStatus.textContent = 'جاري تحميل الإعلانات التجارية…';

    try {
      const [requestsData, subscriptionsData] = await Promise.all([
        api('/admin/join-requests'),
        api('/admin/subscriptions')
      ]);

      const requests = requestsData.requests || [];
      const subscriptions = subscriptionsData.subscriptions || [];

      document.getElementById('commercialPendingRequests').textContent =
        String(requests.filter((item) => item.status === 'pending').length);

      document.getElementById('commercialPendingSubscriptions').textContent =
        String(subscriptions.filter((item) => item.status === 'pending').length);

      document.getElementById('commercialActiveSubscriptions').textContent =
        String(subscriptions.filter((item) => item.status === 'active').length);

      renderRequests(requests);
      renderSubscriptions(subscriptions);

      commercialStatus.textContent = 'تم تحديث قسم الإعلانات التجارية.';
      loaded = true;
    } catch (error) {
      loaded = false;
      commercialStatus.textContent = 'تعذر تحميل الإعلانات التجارية: ' + error.message;
    } finally {
      busy = false;
    }
  }

  tabNotifications.addEventListener('click', () => setTab('notifications'));
  tabCommercial.addEventListener('click', () => setTab('commercial'));
  if (refresh) refresh.addEventListener('click', loadCommercial);

  passwordEl.addEventListener('input', () => { loaded = false; });
  passwordEl.addEventListener('change', () => {
    loaded = false;
    if (!commercialPanel.classList.contains('hidden')) loadCommercial();
  });
})();
