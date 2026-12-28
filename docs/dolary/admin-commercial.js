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
  const campaignNew = document.getElementById('campaignNew');
  const campaignCancel = document.getElementById('campaignCancel');
  const campaignFormWrap = document.getElementById('campaignFormWrap');
  const campaignForm = document.getElementById('campaignForm');
  const campaignBusiness = document.getElementById('campaignBusiness');
  const campaignName = document.getElementById('campaignName');
  const campaignPlacement = document.getElementById('campaignPlacement');
  const campaignPlatform = document.getElementById('campaignPlatform');
  const campaignProvince = document.getElementById('campaignProvince');
  const campaignDistrict = document.getElementById('campaignDistrict');
  const campaignCreativeUrl = document.getElementById('campaignCreativeUrl');
  const campaignDestinationUrl = document.getElementById('campaignDestinationUrl');
  const campaignCreativeFile = document.getElementById('campaignCreativeFile');
  const campaignStarts = document.getElementById('campaignStarts');
  const campaignEnds = document.getElementById('campaignEnds');
  const campaignPreview = document.getElementById('campaignPreview');
  const campaignPreviewImg = document.getElementById('campaignPreviewImg');
  const campaignFormStatus = document.getElementById('campaignFormStatus');
  const campaignsList = document.getElementById('campaignsList');
  const campaignSummary = document.getElementById('campaignSummary');

  if (!passwordEl || !tabNotifications || !tabCommercial || !notificationsPanel || !commercialPanel) return;

  const API = '/api/v1';
  let loaded = false;
  let busy = false;
  let editingCampaignId = null;
  const managementPanel = document.createElement('section');
  managementPanel.className = 'commercial-management-live';
  commercialPanel.appendChild(managementPanel);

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
      badge.textContent = ({pending:'قيد المراجعة',approved:'تمت الموافقة',rejected:'مرفوض'})[request.status] || request.status || 'قيد المراجعة';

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
      badge.textContent = ({pending:'بانتظار الدفع',active:'فعّال',past_due:'متأخر',cancelled:'ملغى',expired:'منتهي'})[subscription.status] || subscription.status;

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

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function setDefaultCampaignDates() {
    const now = new Date();
    now.setMinutes(Math.ceil(now.getMinutes() / 5) * 5, 0, 0);
    const end = new Date(now);
    end.setUTCDate(end.getUTCDate() + 30);
    function localValue(date) {
      return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
        'T' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
    }
    campaignStarts.value = localValue(now);
    campaignEnds.value = localValue(end);
  }

  function toggleCampaignForm(open) {
    campaignFormWrap.classList.toggle('hidden', !open);
    if (open) {
      editingCampaignId = null;
      campaignForm.reset();
      Array.from(campaignPlacement.options).forEach((option, index) => { option.selected = index === 1; });
      campaignFormStatus.textContent = 'اختر نشاطًا لديه اشتراك مفعّل ثم حدد أماكن الظهور.';
      campaignPreview.classList.add('hidden');
      if (campaignPreviewImg.dataset.objectUrl) {
        URL.revokeObjectURL(campaignPreviewImg.dataset.objectUrl);
        delete campaignPreviewImg.dataset.objectUrl;
      }
      setDefaultCampaignDates();
      populateCampaignBusinesses(window.__dolaryCommercialBusinesses || [], window.__dolaryCommercialSubscriptions || []);
    }
  }

  function openCampaignEditor(campaign) {
    editingCampaignId = campaign.id;
    campaignFormWrap.classList.remove('hidden');
    populateCampaignBusinesses(window.__dolaryCommercialBusinesses || [], window.__dolaryCommercialSubscriptions || []);
    campaignBusiness.value = campaign.business_id || '';
    campaignName.value = campaign.name || '';
    campaignProvince.value = campaign.target_province_slug || '';
    campaignDistrict.value = campaign.target_district || '';
    campaignCreativeUrl.value = campaign.creative_url || '';
    if (campaignDestinationUrl) campaignDestinationUrl.value = campaign.destination_url || '';
    campaignStarts.value = campaign.starts_at ? new Date(campaign.starts_at).toISOString().slice(0,16) : '';
    campaignEnds.value = campaign.ends_at ? new Date(campaign.ends_at).toISOString().slice(0,16) : '';
    Array.from(campaignPlacement.options).forEach((option) => { option.selected = option.value === campaign.placement; });
    campaignFormStatus.textContent = 'تعديل الحملة: ' + (campaign.name || 'إعلان تجاري') + ' — احفظ التغييرات حتى تُطبّق.';
    campaignPreview.classList.add('hidden');
    if (campaignCreativeFile) campaignCreativeFile.value = '';
    updateCampaignPreview();
    campaignForm.scrollIntoView({behavior:'smooth',block:'start'});
  }

  function populateCampaignBusinesses(businesses, subscriptions) {
    const activeBusinessIds = new Set(
      subscriptions.filter((item) => item.status === 'active').map((item) => String(item.business_id))
    );
    const eligible = businesses.filter((item) => item.status === 'approved' && activeBusinessIds.has(String(item.id)));
    campaignBusiness.replaceChildren();

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = eligible.length ? 'اختر النشاط التجاري' : 'لا توجد أنشطة باشتراك مفعّل';
    placeholder.disabled = true;
    placeholder.selected = true;
    campaignBusiness.append(placeholder);

    eligible.forEach((business) => {
      const option = document.createElement('option');
      option.value = business.id;
      option.textContent = business.name + ' — ' + (business.province_slug || 'العراق');
      campaignBusiness.append(option);
    });

    campaignBusiness.disabled = !eligible.length;
  }

  function updateCampaignPreview() {
    const file = campaignCreativeFile && campaignCreativeFile.files ? campaignCreativeFile.files[0] : null;
    if (campaignPreviewImg.dataset.objectUrl) {
      URL.revokeObjectURL(campaignPreviewImg.dataset.objectUrl);
      delete campaignPreviewImg.dataset.objectUrl;
    }

    if (file) {
      const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
      if (!allowed.has(file.type)) {
        campaignPreview.classList.add('hidden');
        campaignPreviewImg.removeAttribute('src');
        campaignFormStatus.textContent = 'الصورة لازم تكون JPG أو PNG أو WebP.';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        campaignPreview.classList.add('hidden');
        campaignPreviewImg.removeAttribute('src');
        campaignFormStatus.textContent = 'حجم الصورة لازم يكون 5MB أو أقل.';
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      campaignPreviewImg.dataset.objectUrl = objectUrl;
      campaignPreviewImg.onload = () => campaignPreview.classList.remove('hidden');
      campaignPreviewImg.onerror = () => campaignPreview.classList.add('hidden');
      campaignPreviewImg.src = objectUrl;
      return;
    }

    const url = String(campaignCreativeUrl.value || '').trim();
    if (!/^https?:\/\/.+/i.test(url)) {
      campaignPreview.classList.add('hidden');
      campaignPreviewImg.removeAttribute('src');
      return;
    }
    campaignPreviewImg.onload = () => campaignPreview.classList.remove('hidden');
    campaignPreviewImg.onerror = () => campaignPreview.classList.add('hidden');
    campaignPreviewImg.src = url;
  }

  function toIso(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }

  const PROVINCE_NAMES = {
    baghdad: 'بغداد', basra: 'البصرة', mosul: 'الموصل', erbil: 'أربيل', slemani: 'السليمانية',
    duhok: 'دهوك', kirkuk: 'كركوك', anbar: 'الأنبار', diyala: 'ديالى', saladin: 'صلاح الدين',
    najaf: 'النجف', karbala: 'كربلاء', babylon: 'بابل', wasit: 'واسط', qadisiyah: 'القادسية',
    maysan: 'ميسان', 'dhi-qar': 'ذي قار', muthanna: 'المثنى', halabja: 'حلبجة'
  };
  const PLACEMENT_NAMES = {
    home_middle: 'الرئيسية — وسط الصفحة', home_top: 'الرئيسية — أعلى الصفحة',
    province_top: 'صفحة المحافظة', favorites: 'المفضلة', business_list: 'قائمة الأنشطة',
    business_detail: 'صفحة النشاط'
  };
  const PLATFORM_NAMES = {all: 'الموقع + التطبيق', web: 'الموقع', android: 'التطبيق'};

  function formatDate(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('ar-IQ', {dateStyle: 'short', timeStyle: 'short'}) : '—';
  }

    function renderCampaignSummary(campaigns, analytics) {
    const total = {impressions: 0, clicks: 0, views: 0, phones: 0, whatsapp: 0};
    analytics.forEach((row) => {
      const value = Number(row.value || 0);
      if (row.metric === 'ad_impression') total.impressions += value;
      if (row.metric === 'ad_click') total.clicks += value;
      if (row.metric === 'business_view') total.views += value;
      if (row.metric === 'phone_click') total.phones += value;
      if (row.metric === 'whatsapp_click') total.whatsapp += value;
    });
    const active = campaigns.filter((row) => row.status === 'active').length;
    const ctr = total.impressions > 0 ? (total.clicks / total.impressions) * 100 : 0;
    campaignSummary.innerHTML =
      '<div class="commercial-stat"><span>إجمالي الحملات</span><b>' + campaigns.length + '</b></div>' +
      '<div class="commercial-stat"><span>حملات منشورة</span><b>' + active + '</b></div>' +
      '<div class="commercial-stat"><span>المشاهدات</span><b>' + total.impressions.toLocaleString('en-US') + '</b></div>' +
      '<div class="commercial-stat"><span>CTR</span><b>' + ctr.toFixed(2) + '%</b></div>' +
      '<div class="commercial-stat"><span>فتح النشاط</span><b>' + total.views.toLocaleString('en-US') + '</b></div>' +
      '<div class="commercial-stat"><span>الهاتف • واتساب</span><b>' + total.phones.toLocaleString('en-US') + ' • ' + total.whatsapp.toLocaleString('en-US') + '</b></div>';
  }

  function stateLabel(status) {
    return ({scheduled:'مجدول',active:'منشور',paused:'متوقف مؤقتًا',completed:'منتهي',cancelled:'ملغى',draft:'مسودة'})[status] || status;
  }

  function renderCampaigns(campaigns, businesses, analytics) {
    campaignsList.replaceChildren();
    const businessMap = new Map(businesses.map((item) => [String(item.id), item]));
    const metricMap = new Map();

    analytics.forEach((row) => {
      const id = String(row.entity_id || '');
      if (!id) return;
      const current = metricMap.get(id) || {impressions: 0, clicks: 0, views: 0, phones: 0, whatsapp: 0};
      const value = Number(row.value || 0);
      if (row.metric === 'ad_impression') current.impressions += value;
      if (row.metric === 'ad_click') current.clicks += value;
      if (row.metric === 'business_view') current.views += value;
      if (row.metric === 'phone_click') current.phones += value;
      if (row.metric === 'whatsapp_click') current.whatsapp += value;
      metricMap.set(id, current);
    });

    if (!campaigns.length) {
      campaignsList.innerHTML = '<div class="commercial-empty">ماكو حملات إعلانية بعد. بعد تفعيل الاشتراك، أنشئ أول إعلان من زر «إنشاء إعلان».</div>';
      return;
    }

    campaigns.forEach((campaign) => {
      const business = businessMap.get(String(campaign.business_id));
      const metrics = metricMap.get(String(campaign.id)) || {impressions: 0, clicks: 0, views: 0, phones: 0, whatsapp: 0};
      const item = document.createElement('article');
      item.className = 'commercial-item';

      const head = document.createElement('div');
      head.className = 'commercial-item-head';

      const left = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'commercial-item-title';
      title.textContent = campaign.name || 'إعلان تجاري';

      const sub = document.createElement('div');
      sub.className = 'small';
      sub.textContent = (business?.name || campaign.business_id || 'نشاط') + ' • ' + (PROVINCE_NAMES[campaign.target_province_slug] || 'كل المحافظات');

      left.append(title, sub);

      const badge = document.createElement('span');
      badge.className = 'commercial-badge campaign-state-' + String(campaign.status || '').replace(/[^a-z_]/g, '');
      badge.textContent = stateLabel(campaign.status);

      head.append(left, badge);
      item.append(head);

      if (campaign.creative_url) {
        const media = document.createElement('div');
        media.className = 'campaign-item-media';
        const img = document.createElement('img');
        img.alt = 'صورة الإعلان';
        img.loading = 'lazy';
        img.src = campaign.creative_url;
        img.onerror = () => media.remove();
        media.append(img);
        item.append(media);
      }

      const meta = document.createElement('div');
      meta.className = 'commercial-meta';
      [
        ['المكان', PLACEMENT_NAMES[campaign.placement] || campaign.placement || '—'],
        ['المنصة', PLATFORM_NAMES[campaign.target_platform] || campaign.target_platform || 'all'],
        ['المنطقة', campaign.target_district || 'كل المحافظة'],
        ['المدة', formatDate(campaign.starts_at) + ' → ' + formatDate(campaign.ends_at)]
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

      const metricsEl = document.createElement('div');
      metricsEl.className = 'campaign-metrics';
      const ctr = metrics.impressions > 0 ? (metrics.clicks / metrics.impressions) * 100 : 0;
      [
        ['مشاهدات', metrics.impressions.toLocaleString('en-US')],
        ['نقرات', metrics.clicks.toLocaleString('en-US')],
        ['CTR', ctr.toFixed(2) + '%'],
        ['فتح النشاط', metrics.views.toLocaleString('en-US')],
        ['الهاتف', metrics.phones.toLocaleString('en-US')],
        ['واتساب', metrics.whatsapp.toLocaleString('en-US')]
      ].forEach(([label, value]) => {
        const el = document.createElement('span');
        el.className = 'campaign-metric';
        el.innerHTML = label + ' <b>' + value + '</b>';
        metricsEl.append(el);
      });
      item.append(metricsEl);

      const actions = document.createElement('div');
      actions.className = 'commercial-row';

      if (campaign.status === 'scheduled' || campaign.status === 'paused') {
        actions.append(makeButton(
          campaign.status === 'scheduled' ? 'نشر الآن' : 'استئناف',
          'commercial-btn',
          () => changeCampaignStatus(campaign.id, 'active')
        ));
      }

      if (campaign.status === 'active') {
        actions.append(makeButton('إيقاف مؤقت', 'commercial-btn secondary', () => changeCampaignStatus(campaign.id, 'paused')));
        actions.append(makeButton('إنهاء الحملة', 'commercial-btn secondary', () => changeCampaignStatus(campaign.id, 'completed')));
      }

      if (['scheduled','paused','active','draft'].includes(campaign.status)) {
        actions.append(makeButton('تعديل', 'commercial-btn', () => openCampaignEditor(campaign)));
        actions.append(makeButton('إلغاء', 'commercial-btn secondary', () => changeCampaignStatus(campaign.id, 'cancelled')));
      }

      item.append(actions);
      campaignsList.append(item);
    });
  }

  async function changeCampaignStatus(id, status) {
    commercialStatus.textContent = 'جارٍ تحديث حالة الحملة…';
    try {
      await api('/admin/campaigns/' + encodeURIComponent(id) + '/status', {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({status})
      });
      await loadCommercial();
    } catch (error) {
      commercialStatus.textContent = 'فشل تحديث الحملة: ' + error.message;
    }
  }

  async function createCampaign(event) {
    event.preventDefault();
    const startsAt = toIso(campaignStarts.value);
    const endsAt = toIso(campaignEnds.value);
    const file = campaignCreativeFile && campaignCreativeFile.files ? campaignCreativeFile.files[0] : null;
    const selectedPlacements = Array.from(campaignPlacement.options).filter((option) => option.selected).map((option) => option.value).filter(Boolean);
    if (!campaignBusiness.value || !campaignName.value.trim() || !startsAt || !endsAt || !selectedPlacements.length) {
      campaignFormStatus.textContent = 'كمّل بيانات الإعلان واختر مكان ظهور واحد على الأقل.';
      return;
    }
    if (new Date(endsAt) <= new Date(startsAt)) {
      campaignFormStatus.textContent = 'تاريخ النهاية لازم يكون بعد تاريخ البداية.';
      return;
    }
    if (file) {
      if (!new Set(['image/jpeg', 'image/png', 'image/webp']).has(file.type)) {
        campaignFormStatus.textContent = 'الصورة لازم تكون JPG أو PNG أو WebP.';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        campaignFormStatus.textContent = 'حجم الصورة لازم يكون 5MB أو أقل.';
        return;
      }
    }

    const editing = Boolean(editingCampaignId);
    campaignFormStatus.textContent = file ? (editing ? 'جارٍ رفع الصورة وتحديث الحملة…' : 'جارٍ رفع الصورة وإنشاء الحملة…') : (editing ? 'جارٍ تحديث الحملة…' : 'جارٍ حفظ وجدولة الإعلان…');
    const button = campaignForm.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      let result = null;
      const body = new FormData();
      body.append('name', campaignName.value.trim());
      body.append('target_province_slug', campaignProvince.value || '');
      body.append('target_district', campaignDistrict.value.trim() || '');
      body.append('target_platform', 'all');
      body.append('destination_url', campaignDestinationUrl ? campaignDestinationUrl.value.trim() : '');
      body.append('starts_at', startsAt);
      body.append('ends_at', endsAt);
      if (editing) {
        body.append('placement', selectedPlacements[0]);
        if (file) body.append('creative_file', file, file.name);
        else body.append('creative_url', campaignCreativeUrl.value.trim());
        await api('/admin/campaigns/' + encodeURIComponent(editingCampaignId), {method:'PATCH',body});
        campaignFormStatus.textContent = 'تم تحديث الحملة بنجاح.';
      } else {
        body.append('business_id', campaignBusiness.value);
        body.append('placements', JSON.stringify(selectedPlacements));
        if (file) body.append('creative_file', file, file.name);
        else if (campaignCreativeUrl.value.trim()) body.append('creative_url', campaignCreativeUrl.value.trim());
        result = await api('/admin/campaigns', {method:'POST',body});
        const createdCount = Number(result && result.placement_count || selectedPlacements.length || 1);
        const createdStatus = result && result.status === 'active' ? 'منشور الآن' : 'مجدول';
        campaignFormStatus.textContent = 'تم إنشاء ' + createdCount + ' مواضع إعلانية. الحالة الآن: ' + createdStatus + '.';
      }
      toggleCampaignForm(false);
      await loadCommercial();
      commercialStatus.textContent = editing
        ? 'تم تحديث الحملة بنجاح.'
        : 'تم إنشاء الحملة و' + selectedPlacements.length + ' مواضع ظهور بنجاح' + ((result && result.status === 'active') ? ' — الإعلان منشور الآن.' : ' — الإعلان مجدول.');
    } catch (error) {
      const messages = {
        plan_placement_limit: 'الخطة الحالية لا تسمح بهذا العدد من مواضع الظهور.',
        subscription_required: 'لا يوجد اشتراك مفعّل لهذا النشاط.',
        business_not_approved: 'النشاط غير معتمد حالياً.',
        invalid_campaign: 'بيانات الحملة غير صحيحة.',
        campaign_not_editable: 'الحملة المنتهية أو الملغاة لا يمكن تعديلها.',
        campaign_end_in_past: 'تاريخ نهاية الحملة يجب أن يكون في المستقبل.',
        invalid_creative_url: 'رابط صورة الإعلان غير صالح.',
        invalid_destination_url: 'رابط الوجهة غير صالح. استخدم رابطًا يبدأ بـ https:// أو http://.',
        placement_required: 'اختر مكان ظهور واحد على الأقل.'
      };
      campaignFormStatus.textContent = (editing ? 'فشل تحديث الحملة: ' : 'فشل إنشاء الحملة: ') + (messages[error.message] || error.message);
    } finally {
      button.disabled = false;
    }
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

  function renderCommercialManagement(finance, plans, report, businesses) {
    managementPanel.replaceChildren();
    const style = document.createElement('style');
    style.textContent = '.commercial-management-live{margin-top:16px}.commercial-live-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.commercial-live-card{padding:14px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(255,255,255,.035)}.commercial-live-card h3{margin:0 0 8px;font-size:14px}.commercial-live-card .small{display:block;margin-top:4px}.commercial-live-plan{display:grid;grid-template-columns:1fr 110px 100px 90px auto auto;gap:8px;align-items:center;margin-top:8px}.commercial-live-plan input,.commercial-live-plan select,.commercial-live-plan textarea{min-width:0}.commercial-live-report{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.commercial-live-report .commercial-stat{padding:11px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08)}.commercial-live-report span{display:block;font-size:10px;color:#8d99ad}.commercial-live-report b{display:block;margin-top:4px}.commercial-live-columns{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}.commercial-live-list{margin:0;padding:0;list-style:none}.commercial-live-list li{padding:8px 0;border-bottom:1px solid rgba(255,255,255,.07);font-size:11px}.commercial-live-list li:last-child{border-bottom:0}@media(max-width:800px){.commercial-live-grid,.commercial-live-columns,.commercial-live-report{grid-template-columns:1fr}.commercial-live-plan{grid-template-columns:1fr 1fr}}';
    managementPanel.appendChild(style);

    const financeCard = document.createElement('section'); financeCard.className='commercial-live-card';
    financeCard.innerHTML='<h3>المالية — آخر 30 يوم</h3>';
    const financeGrid=document.createElement('div'); financeGrid.className='commercial-live-report';
    const summary=finance.summary||{};
    [['الإيرادات',money(summary.revenue_iqd)],['المدفوعات الناجحة',summary.successful_payments||0],['قيد الانتظار',summary.pending_payments||0],['الفاشلة',summary.failed_payments||0]].forEach(([k,v])=>{
      const x=document.createElement('div');x.className='commercial-stat';const s=document.createElement('span');s.textContent=k;const b=document.createElement('b');b.textContent=v;x.append(s,b);financeGrid.appendChild(x);
    });
    financeCard.appendChild(financeGrid);
    if((finance.by_plan||[]).length){const small=document.createElement('div');small.className='small';small.textContent=(finance.by_plan||[]).map(p=>p.name+': '+money(p.revenue_iqd)).join(' • ');financeCard.appendChild(small);}

    const planCard=document.createElement('section');planCard.className='commercial-live-card';
    const ph=document.createElement('h3');ph.textContent='إدارة الخطط';planCard.appendChild(ph);
    (plans||[]).forEach(plan=>{
      const row=document.createElement('div');row.className='commercial-live-plan';
      const name=document.createElement('input');name.value=plan.name||'';name.setAttribute('aria-label','اسم الخطة');
      const price=document.createElement('input');price.type='number';price.min='0';price.value=plan.price_iqd||0;price.setAttribute('aria-label','السعر');
      const billing=document.createElement('select');[['monthly','شهري'],['yearly','سنوي']].forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;o.selected=plan.billing_period===v;billing.appendChild(o);});
      const limit=document.createElement('input');limit.type='number';limit.min='1';limit.max='50';limit.value=plan.placement_limit||1;limit.setAttribute('aria-label','حد مواضع الظهور');
      const enabled=document.createElement('button');enabled.className=plan.enabled?'commercial-btn':'commercial-btn secondary';enabled.textContent=plan.enabled?'مفعّلة':'متوقفة';
      const features=document.createElement('textarea');features.rows=3;features.value=(plan.features||[]).join('\n');features.placeholder='ميزة واحدة بكل سطر';features.setAttribute('aria-label','مميزات الخطة');
      enabled.addEventListener('click',async()=>{enabled.disabled=true;try{await api('/admin/plans/'+encodeURIComponent(plan.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.value.trim(),price_iqd:Number(price.value),billing_period:billing.value,placement_limit:Number(limit.value),features:features.value.split(/\n+/).map(x=>x.trim()).filter(Boolean),enabled:!plan.enabled})});await loadCommercial();}catch(e){commercialStatus.textContent='فشل تحديث الخطة: '+e.message;}finally{enabled.disabled=false;}});
      const save=makeButton('حفظ','commercial-btn',async()=>{save.disabled=true;try{await api('/admin/plans/'+encodeURIComponent(plan.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.value.trim(),price_iqd:Number(price.value),billing_period:billing.value,placement_limit:Number(limit.value),features:features.value.split(/\n+/).map(x=>x.trim()).filter(Boolean),enabled:Boolean(plan.enabled)})});await loadCommercial();}catch(e){commercialStatus.textContent='فشل حفظ الخطة: '+e.message;}finally{save.disabled=false;}});
      row.append(name,price,billing,limit,enabled,save);
      const featureLabel=document.createElement('div');featureLabel.className='small';featureLabel.textContent='المميزات — سطر لكل ميزة';
      const featureWrap=document.createElement('div');featureWrap.style.marginTop='8px';featureWrap.append(featureLabel,features);
      planCard.append(row,featureWrap);
    });

    const reportCard=document.createElement('section');reportCard.className='commercial-live-card';
    const rh=document.createElement('h3');rh.textContent='التقرير الاحترافي — آخر 30 يوم';reportCard.appendChild(rh);
    const rg=document.createElement('div');rg.className='commercial-live-report';
    [['الظهور',report.totals?.impressions||0],['النقرات',report.totals?.clicks||0],['CTR',(report.totals?.ctr||0)+'%'],['الحملات',report.campaigns?.length||0]].forEach(([k,v])=>{const x=document.createElement('div');x.className='commercial-stat';const s=document.createElement('span');s.textContent=k;const b=document.createElement('b');b.textContent=typeof v==='number'?v.toLocaleString('en-US'):v;x.append(s,b);rg.appendChild(x);});reportCard.appendChild(rg);
    const cols=document.createElement('div');cols.className='commercial-live-columns';
    [['أفضل المواضع',report.by_placement||[], 'placement'],['أفضل المحافظات',report.by_province||[],'province_slug']].forEach(([title,rows,key])=>{const box=document.createElement('div');const h=document.createElement('div');h.className='small';h.textContent=title;const ul=document.createElement('ul');ul.className='commercial-live-list';rows.slice(0,5).forEach(row=>{const li=document.createElement('li');li.textContent=(row[key]||'—')+' • '+Number(row.impressions||0).toLocaleString('en-US')+' ظهور • '+Number(row.clicks||0).toLocaleString('en-US')+' نقرة';ul.appendChild(li);});box.append(h,ul);cols.appendChild(box);});reportCard.appendChild(cols);

    const businessCard=document.createElement('section');businessCard.className='commercial-live-card';
    const bh=document.createElement('h3');bh.textContent='إدارة الأنشطة التجارية';businessCard.appendChild(bh);
    const bnote=document.createElement('div');bnote.className='small';bnote.textContent='تعديل بيانات النشاط أو تعليق/إعادة اعتماد النشاط دون حذف السجل.';businessCard.appendChild(bnote);
    (businesses||[]).slice(0,100).forEach(business=>{
      const row=document.createElement('div');row.className='commercial-live-plan';
      const name=document.createElement('input');name.value=business.name||'';name.setAttribute('aria-label','اسم النشاط');
      const province=document.createElement('input');province.value=business.province_slug||'';province.setAttribute('aria-label','المحافظة');
      const district=document.createElement('input');district.value=business.district||'';district.setAttribute('aria-label','المنطقة');
      const status=document.createElement('select');[['approved','معتمد'],['suspended','معلّق'],['pending','قيد المراجعة'],['rejected','مرفوض']].forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;o.selected=business.status===v;status.appendChild(o);});
      const save=makeButton('حفظ','commercial-btn',async()=>{save.disabled=true;try{await api('/admin/businesses/'+encodeURIComponent(business.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.value.trim(),province_slug:province.value.trim(),district:district.value.trim(),status:status.value,type:business.type})});await loadCommercial();}catch(e){commercialStatus.textContent='فشل تحديث النشاط: '+e.message;}finally{save.disabled=false;}});
      row.append(name,province,district,status,save);businessCard.appendChild(row);
    });

    const wrapper=document.createElement('div');wrapper.className='commercial-live-grid';wrapper.append(financeCard,planCard,reportCard,businessCard);managementPanel.appendChild(wrapper);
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
      const [requestsData, subscriptionsData, businessesData, campaignsData, analyticsData, financeData, plansData, reportData] = await Promise.all([
        api('/admin/join-requests'),
        api('/admin/subscriptions'),
        api('/admin/businesses'),
        api('/admin/campaigns'),
        api('/admin/analytics'),
        api('/admin/finance?days=30'),
        api('/admin/plans'),
        api('/admin/reports/campaigns?days=30')
      ]);

      const requests = requestsData.requests || [];
      const subscriptions = subscriptionsData.subscriptions || [];
      const businesses = businessesData.businesses || [];
      const campaigns = campaignsData.campaigns || [];
      const analytics = analyticsData.analytics || [];
      const finance = financeData || {};
      const plans = plansData.plans || [];
      const report = reportData || {};
      window.__dolaryCommercialBusinesses = businesses;
      window.__dolaryCommercialSubscriptions = subscriptions;

      document.getElementById('commercialPendingRequests').textContent =
        String(requests.filter((item) => item.status === 'pending').length);

      document.getElementById('commercialPendingSubscriptions').textContent =
        String(subscriptions.filter((item) => item.status === 'pending').length);

      document.getElementById('commercialActiveSubscriptions').textContent =
        String(subscriptions.filter((item) => item.status === 'active').length);

      renderRequests(requests);
      renderSubscriptions(subscriptions);
      populateCampaignBusinesses(businesses, subscriptions);
      renderCampaignSummary(campaigns, analytics);
      renderCampaigns(campaigns, businesses, analytics);
      renderCommercialManagement(finance, plans, report, businesses);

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
  if (campaignNew) campaignNew.addEventListener('click', () => toggleCampaignForm(true));
  if (campaignCancel) campaignCancel.addEventListener('click', () => toggleCampaignForm(false));
  if (campaignForm) campaignForm.addEventListener('submit', createCampaign);
  if (campaignCreativeUrl) campaignCreativeUrl.addEventListener('input', updateCampaignPreview);
  if (campaignCreativeFile) campaignCreativeFile.addEventListener('change', updateCampaignPreview);

  passwordEl.addEventListener('input', () => { loaded = false; });
  passwordEl.addEventListener('change', () => {
    loaded = false;
    if (!commercialPanel.classList.contains('hidden')) loadCommercial();
  });
})();
