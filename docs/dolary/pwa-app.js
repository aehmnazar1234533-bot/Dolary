
(function(){
  var devPreviewToken = new URLSearchParams(location.search).get("dolaryDevPreview");
  async function loadDevPreviewConfig(){
    if(!devPreviewToken) return null;
    try{
      var r=await fetch("https://dolary.aehmnazar-1234533.workers.dev/api/dev/preview-config?token="+encodeURIComponent(devPreviewToken),{cache:"no-store",credentials:"omit",mode:"cors",referrerPolicy:"no-referrer"});
      if(!r.ok) return null;
      var d=await r.json();
      return d&&d.ok&&d.config?d.config:null;
    }catch(_){return null;}
  }

  'use strict';
  function bootWithConfig(){ start(); }
  function start(){  var isStandalone=(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||(window.matchMedia&&window.matchMedia('(display-mode: fullscreen)').matches)||window.navigator.standalone===true;
  var previewParams=new URLSearchParams(location.search);
  var devPreview=Boolean(previewParams.get('dolaryDevPreview'));
  if(devPreview)document.documentElement.dataset.dolaryPreviewDevice=previewParams.get('dolaryDevice')||'generic';
  if(!devPreview&&!isStandalone)return;

  var app=document.createElement('div');
  app.id='pwaApp';
  app.className='pwa-only';
  app.innerHTML=`
    <header class="pwa-topbar">
      <div class="pwa-brand"><img src="./branding/dolary-master.svg?v=brand-20" alt="دولاري"><div class="pwa-brand-copy"><small>أسعار السوق</small><strong>دولاري</strong></div></div>
      <div class="pwa-top-actions">
        <button type="button" class="pwa-icon-btn pwa-bell" id="pwaNotificationBell" aria-label="التنبيهات"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><span class="pwa-badge" id="pwaNotificationCount">0</span></button>
        <button type="button" class="pwa-icon-btn" id="pwaRefreshBtn" aria-label="تحديث الأسعار"><svg viewBox="0 0 24 24"><path d="M20 11a8.1 8.1 0 0 0-14.9-3.9L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8.1 8.1 0 0 0 14.9 3.9L21 14"/><path d="M21 20v-6h-6"/></svg></button>
      </div>
    </header>
    <main class="pwa-main">
      <section class="pwa-screen active" id="pwaHomeScreen">
        <div class="pwa-hero"><div class="pwa-hero-glow"></div><div class="pwa-hero-coin">$</div><div class="pwa-hero-top"><span class="pwa-live"><i></i> سعر السوق</span><span class="pwa-hero-unit">لكل 100 دولار</span></div>
          <div class="pwa-province-row"><div><div class="pwa-province-label">المحافظة</div><div class="pwa-province-name" id="pwaProvinceName">بغداد</div></div><select class="pwa-province-select" id="pwaProvinceSelect" aria-label="اختيار المحافظة"></select></div>
          <div class="pwa-rate-label">سعر الدولار</div><div class="pwa-rate-value" id="pwaRateValue">— <small>د.ع / 100 USD</small></div>
          <div class="pwa-rate-meta"><span id="pwaUpdatedText">بانتظار البيانات</span><span>المصدر: دولاري iQ</span></div>
        </div>
        <div class="pwa-ad-slot" id="pwaAdHome" aria-label="إعلان"></div>
        <button type="button" class="pwa-share-price-trigger" id="pwaSharePriceTrigger" aria-expanded="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4"></path><path d="m7 9 5-5 5 5"></path><path d="M5 12v7h14v-7"></path></svg>
          <span>مشاركة السعر</span>
        </button>
        <section class="daily-share-section pwa-daily-card-section" id="pwaDailyCard" hidden>
          <div class="daily-share-panel">
            <div class="daily-share-head"><div><h2>بطاقة دولاري اليومية</h2><p>نفس بطاقة تطبيق دولاري، جاهزة للمشاركة</p></div><span class="daily-share-tag">تتحدث تلقائياً</span></div>
            <div class="daily-share-frame"><canvas id="pwaDailyShareCanvas" class="daily-share-canvas" width="1080" height="1350" role="img" aria-label="بطاقة سعر الدولار اليومية من دولاري"></canvas></div>
            <button type="button" class="daily-share-button" id="pwaShareDailyCard">شارك بطاقة اليوم　↗</button>
            <div class="daily-share-actions" id="pwaDailyShareActions" hidden aria-label="خيارات مشاركة بطاقة دولاري">
              <button type="button" class="daily-share-option" id="pwaShareDailySend">إرسال / واتساب</button>
              
              
            </div>
            <small class="daily-share-note">اضغط «شارك بطاقة اليوم» لاختيار طريقة المشاركة</small>          </div>
        </section>
        <div class="pwa-section-title"><div><h2>آخر الأسعار</h2><p>المحافظات المتاحة من المصدر</p></div></div><div class="pwa-list" id="pwaHomeRates"></div>
      </section>
      <section class="pwa-screen" id="pwaFavoritesScreen"><div class="pwa-title-row"><div><h2>المفضلة</h2><p>المحافظات التي تتابع أسعارها بسرعة</p></div><div class="pwa-title-icon"><svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9 4.5 4.4-1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z"></path></svg></div></div><div class="pwa-ad-slot" id="pwaAdFavorites" aria-label="إعلان"></div><div class="pwa-list" id="pwaFavoritesList"></div></section>
      <section class="pwa-screen" id="pwaCalculatorScreen" data-pwa-native-calculator="1">
        <div class="pwa-title-row"><div><h2>حاسبة الدولار</h2><p>احسب قيمة الدولار وأوراق الـ100</p></div><div class="pwa-title-icon pwa-calculator-title-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="2.8" width="14" height="18.4" rx="2.8"></rect><path d="M8 6.5h8M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18.2h.01M12 18.2h.01M15.5 18.2h.01"></path></svg></div></div>
        <div class="pwa-native-calc">
          <section class="pwa-calc-primary">
            <div class="pwa-calc-primary-head"><strong>التحويل</strong><span id="pwaCalcResultLabel">إلى دينار</span></div>
            <div class="pwa-calc-primary-value"><strong id="pwaCalcResult">—</strong><span id="pwaCalcResultUnit">د.ع</span></div>
          </section>
          <div class="pwa-calc-secondary">
            <section class="pwa-calc-mini pwa-calc-remainder">
              <div class="pwa-calc-mini-head"><strong>المتبقي</strong><span>د.ع</span></div>
              <strong id="pwaRemainderIqdValue">0 د.ع</strong>
            </section>
            <section class="pwa-calc-mini pwa-calc-papers">
              <div class="pwa-calc-mini-head"><strong>الأوراق</strong><span>100$</span></div>
              <strong id="pwaPaperCount">0 ورقة</strong>
              <small id="pwaPaperRemainder">المتبقي 0 USD</small>
            </section>
          </div>
          <section class="pwa-calc-input-card">
            <div class="pwa-calc-input-head"><strong>المبلغ</strong><span id="pwaCalcUnit">USD</span></div>
            <input id="pwaCalcAmount" type="text" inputmode="none" readonly value="100" aria-label="المبلغ المدخل">
          </section>
          <div class="pwa-calc-quick">
            <button type="button" data-pwa-quick="10">10</button>
            <button type="button" data-pwa-quick="50">50</button>
            <button type="button" data-pwa-quick="100">100</button>
          </div>
          <div class="pwa-calc-keypad" aria-label="لوحة الحاسبة">
            <div class="pwa-calc-keyrow"><button type="button" data-pwa-key="1">1</button><button type="button" data-pwa-key="2">2</button><button type="button" data-pwa-key="3">3</button><button type="button" data-pwa-key="C" class="danger">C</button></div>
            <div class="pwa-calc-keyrow"><button type="button" data-pwa-key="4">4</button><button type="button" data-pwa-key="5">5</button><button type="button" data-pwa-key="6">6</button><button type="button" data-pwa-key="backspace" class="muted">⌫</button></div>
            <div class="pwa-calc-keyrow"><button type="button" data-pwa-key="7">7</button><button type="button" data-pwa-key="8">8</button><button type="button" data-pwa-key="9">9</button><button type="button" data-pwa-key=".">.</button></div>
            <div class="pwa-calc-keyrow"><button type="button" data-pwa-key="00">00</button><button type="button" data-pwa-key="000">000</button><button type="button" data-pwa-key="0">0</button><button type="button" data-pwa-key="toggle" class="primary">$ ⇄ د.ع</button></div>
          </div>
        </div>
      </section>
      <section class="pwa-screen" id="pwaSettingsScreen"><div class="pwa-title-row"><div><h2>الإعدادات</h2><p>إشعارات وتنبيهات دولاري على الآيفون</p></div><div class="pwa-title-icon"><svg viewBox="0 0 24 24"><path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"></path><path d="m19.4 15 .1.1 1.1 1.8-1.7 1.7-1.8-1.1-.1.1c-.5.3-1-.5-1.5-.6l-.5 2.1h-2.4l-.5-2.1c-.5-.1-1-.3-1.5-.6l-.1-.1-1.8 1.1-1.7-1.7 1.1-1.8.1-.1c-.3-.5-.5-1-.6-1.5L4 13v-2l2.1-.5c.1-.5.3-1 .6-1.5L6.6 8.9 5.5 7.1 7.2 5.4 9 6.5l.1.1c.5-.3 1-.5 1.5-.6l.5-2.1h2.4l.5 2.1c.5.1 1 .3 1.5.6l.1-.1 1.8-1.1 1.7 1.7-1.1 1.8.1.1c-.3-.5-.5-1-.6-1.5L20 11v2l-2.1.5c-.1.5-.3 1-.6 1.5Z"></path></svg></div></div>
        <div class="pwa-privacy-card"><button type="button" class="pwa-privacy-link" id="pwaPrivacyBtn" aria-label="فتح سياسة الخصوصية"><span class="pwa-privacy-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 2.8 8.1 7 10 4.2-1.9 7-5.5 7-10V6l-7-3Z"></path><path d="m9 12 2 2 4-4"></path></svg></span><span><strong>سياسة الخصوصية</strong><small>اضغط هنا لفتح سياسة الخصوصية داخل دولاري</small></span><svg class="pwa-privacy-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"></path></svg></button></div>
        <div class="pwa-settings-card"><div class="pwa-setting-row"><strong>إشعارات دولاري</strong><span id="pwaPermissionStatus" class="pwa-notify-status">تحقق من صلاحية الإشعارات على هذا الجهاز.</span><button type="button" class="primary pwa-notify-control enable" id="pwaPermissionBtn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path></svg><span>تفعيل إشعارات دولاري</span></button><button type="button" class="pwa-notify-control disable" id="pwaDisableNotifications"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path><path d="m4 4 16 16"></path></svg><span>إيقاف إشعارات هذا الجهاز</span></button></div>
          <div class="pwa-setting-row"><strong>تنبيه سعر مستهدف</strong><span>حدد سعراً لمحافظتك؛ عند عبوره يظهر في سجل التنبيهات ويمكن للنظام إظهار إشعار عندما يكون مسموحاً.</span><div class="pwa-alert-form"><select id="pwaAlertProvince"></select><select id="pwaAlertCondition"><option value="above">عندما يصل السعر إلى هذا الرقم أو أعلى</option><option value="below">عندما يصل السعر إلى هذا الرقم أو أقل</option></select><input id="pwaAlertTarget" type="number" min="1" step="250" inputmode="numeric" placeholder="مثال: 150000"></div><div class="pwa-alert-actions"><button type="button" class="primary" id="pwaSaveAlert">تفعيل التنبيه</button><button type="button" id="pwaRemoveAlert">إيقاف</button></div><p class="pwa-note" id="pwaAlertStatus">التنبيه يعمل عند فحص السعر أثناء تشغيل دولاري. الإرسال بالخلفية عند إغلاق التطبيق يحتاج خدمة Web Push خادمية.</p></div></div>
      </section>
      <section class="pwa-screen" id="pwaPrivacyScreen"><div class="pwa-title-row"><div><h2>سياسة الخصوصية</h2><p>سياسة دولاري للموقع وتطبيق Android ونسخة PWA</p></div><button type="button" class="pwa-back-btn" id="pwaPrivacyBack" aria-label="رجوع"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"></path></svg></button></div><div class="pwa-privacy-frame"><iframe src="./privacy_policy.html" title="سياسة الخصوصية – دولاري" loading="eager"></iframe></div></section>
      <section class="pwa-screen" id="pwaNotificationsScreen"><div class="pwa-title-row"><div><h2>التنبيهات</h2><p>آخر تغيّرات أسعار الدولار التي وصلتك</p></div><div class="pwa-title-icon"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path></svg></div></div><div class="pwa-notification-head"><div><strong>آخر التنبيهات</strong><span>هنا تظهر تنبيهات تغيّر الأسعار والتنبيهات التي يعمل عليها دولاري.</span></div><button type="button" id="pwaNotificationsBack" aria-label="رجوع"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"></path></svg></button></div><div class="pwa-notification-list" id="pwaNotificationList"></div></section>
    </main>
    <nav class="pwa-bottom-nav" aria-label="تنقل دولاري">
      <button type="button" class="pwa-nav-item active" data-pwa-screen="pwaHomeScreen"><svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"></path><path d="M5 9v11h14V9"></path><path d="M9 20v-6h6v6"></path></svg><span>الرئيسية</span></button>
      <button type="button" class="pwa-nav-item" data-pwa-screen="pwaFavoritesScreen"><svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9 4.5 4.4-1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z"></path></svg><span>المفضلة</span></button>
      <button type="button" class="pwa-nav-item" data-pwa-screen="pwaCalculatorScreen"><svg viewBox="0 0 24 24"><rect x="5" y="2.8" width="14" height="18.4" rx="2.8"></rect><path d="M8 6.5h8M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18.2h.01M12 18.2h.01M15.5 18.2h.01"></path></svg><span>الحاسبة</span></button>
      <button type="button" class="pwa-nav-item" data-pwa-screen="pwaSettingsScreen"><svg viewBox="0 0 24 24"><path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"></path><path d="m19.4 15 .1.1 1.1 1.8-1.7 1.7-1.8-1.1-.1-.1c-.3-.5-.5-1-.6-1.5L4 13v-2l2.1-.5c.1-.5.3-1 .6-1.5L6.6 8.9 5.5 7.1 7.2 5.4 9 6.5l.1.1c.5-.3 1-.5 1.5-.6l.5-2.1h2.4l.5 2.1c.1.5.3 1 .6 1.5l.1-.1 1.8-1.1 1.7 1.7-1.1 1.8.1.1c-.3-.5-.5-1-.6-1.5L20 11v2l-2.1.5c-.1-.5-.5-1-.6-1.5Z"></path></svg><span>الإعدادات</span></button>
    </nav>
  `;

  (document.body||document.documentElement).appendChild(app);

  function mountPwaAd(containerId,slotId){
    var container=document.getElementById(containerId);
    if(!container||container.dataset.adMounted==='1')return;

    // Keep the ad slot visually collapsed until AdSense actually renders content.
    container.classList.remove('is-loaded');
    var label=document.createElement('span');
    label.className='pwa-ad-label';
    label.textContent='إعلان';

    var ins=document.createElement('ins');
    ins.className='adsbygoogle';
    ins.style.display='block';
    ins.setAttribute('data-ad-client','ca-pub-9157735624204920');
    ins.setAttribute('data-ad-slot',slotId);
    ins.setAttribute('data-ad-format','auto');
    ins.setAttribute('data-full-width-responsive','true');

    container.replaceChildren(label,ins);

    var reveal=function(){
      var rendered=!!ins.querySelector('iframe') ||
        ins.getAttribute('data-adsbygoogle-status')==='done' ||
        ins.getAttribute('data-ad-status')==='filled';
      if(rendered){
        container.classList.add('is-loaded');
        if(observer)observer.disconnect();
      }
    };
    var observer=new MutationObserver(reveal);
    observer.observe(ins,{childList:true,subtree:true,attributes:true,attributeFilter:['data-adsbygoogle-status','data-ad-status','style']});

    try{
      window.adsbygoogle=window.adsbygoogle||[];
      window.adsbygoogle.push({});
      container.dataset.adMounted='1';
      reveal();
    }catch(_){
      if(observer)observer.disconnect();
      container.replaceChildren();
      container.classList.remove('is-loaded');
    }
  }

  /* Android-app parity layer: visual/interaction shell only. Existing rate,
     notification, ads and sharing logic remain on their current paths. */
  function pwaThemeMode(){try{return localStorage.getItem('dollaryThemeMode')||'system';}catch(_){return 'system';}}
  function applyPwaTheme(){
    var mode=pwaThemeMode();
    var dark=mode==='dark'||(mode==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root=document.documentElement, target=document.getElementById('pwaApp');
    if(target)target.setAttribute('data-pwa-theme',dark?'dark':'light');
    root.classList.toggle('theme-dark',dark);
    if(document.body){document.body.style.background=dark?'#09111e':'#f3f6fb';document.body.style.color=dark?'#f1f5fb':'#0f1a2b';}
    document.querySelectorAll('[data-pwa-theme-mode]').forEach(function(b){b.classList.toggle('active',b.getAttribute('data-pwa-theme-mode')===mode);});
    var hint=document.getElementById('pwaThemeHint');if(hint)hint.textContent=mode==='dark'?'الوضع الليلي مفعّل':mode==='light'?'الوضع الفاتح مفعّل':'يتبع إعدادات الجهاز تلقائياً';
  }
  function savePwaTheme(mode){try{localStorage.setItem('dollaryThemeMode',mode);}catch(_){}applyPwaTheme();}
  var pwaRatesTimer=null;
  function startPwaAutoUpdate(){
    if(pwaRatesTimer)clearInterval(pwaRatesTimer);
    var enabled=true;try{enabled=localStorage.getItem('dolary.pwaAutoUpdate')!=='0';}catch(_){}
    var toggle=document.getElementById('pwaAutoUpdateToggle');if(toggle)toggle.checked=enabled;
    if(enabled)pwaRatesTimer=setInterval(loadRates,2400000);
  }
  function syncPwaStats(){
    var maxEl=document.getElementById('pwaStatMax'),avgEl=document.getElementById('pwaStatAvg'),minEl=document.getElementById('pwaStatMin');
    if(!maxEl||!avgEl||!minEl||typeof appState==='undefined')return;
    var rows=(appState.cities||[]).map(function(c){return {c:c,r:Number(rateFor(c))};}).filter(function(x){return Number.isFinite(x.r);});
    if(!rows.length){maxEl.textContent=avgEl.textContent=minEl.textContent='—';return;}
    var max=rows.slice().sort(function(a,b){return b.r-a.r;})[0],min=rows.slice().sort(function(a,b){return a.r-b.r;})[0];
    var avg=rows.reduce(function(s,x){return s+x.r;},0)/rows.length;
    maxEl.textContent=fmt(max.r);minEl.textContent=fmt(min.r);avgEl.textContent=fmt(Math.round(avg));
    var maxN=document.getElementById('pwaStatMaxName'),minN=document.getElementById('pwaStatMinName'),avgN=document.getElementById('pwaStatAvgName');
    if(maxN)maxN.textContent=cityName(max.c);if(minN)minN.textContent=cityName(min.c);
    if(avgN){var near=rows.slice().sort(function(a,b){return Math.abs(a.r-avg)-Math.abs(b.r-avg);})[0];avgN.textContent=near?cityName(near.c):'';}
  }
  function sortPwaFavorites(mode){
    var list=document.getElementById('pwaFavoritesList');if(!list)return;
    var items=Array.from(list.children);
    items.sort(function(a,b){
      var av=Number(((a.querySelector('.pwa-city-rate,.rate-value')||{}).textContent||'').replace(/[^0-9.]/g,''))||0;
      var bv=Number(((b.querySelector('.pwa-city-rate,.rate-value')||{}).textContent||'').replace(/[^0-9.]/g,''))||0;
      if(mode==='name')return String((a.querySelector('.pwa-city-copy strong,.city-name')||{}).textContent||'').localeCompare(String((b.querySelector('.pwa-city-copy strong,.city-name')||{}).textContent||''),'ar');
      return mode==='low'?av-bv:bv-av;
    });
    items.forEach(function(el){list.appendChild(el);});
  }
  function decoratePwaRows(){
    document.querySelectorAll('#pwaHomeRates .pwa-city-row,#pwaFavoritesList .pwa-city-row').forEach(function(row){
      row.classList.add('rate-row');
      if(!row.querySelector('.pwa-parity-city-icon')){
        var copy=row.querySelector('.pwa-city-copy');var name=copy&&copy.querySelector('strong');
        var icon=document.createElement('div');icon.className='pwa-parity-city-icon city-icon';icon.textContent=name?(Array.from(name.textContent||'د')[0]||'د'):'د';
        row.insertBefore(icon,copy||row.firstChild);
      }
      var copy=row.querySelector('.pwa-city-copy');if(copy)copy.classList.add('city-main');
      var value=row.querySelector('.pwa-city-rate');if(value)value.classList.add('city-rate');
      var star=row.querySelector('.pwa-star');if(star)star.classList.add('star-btn');
    });
    syncPwaStats();
  }
  function upgradePwaUi(){
    var app=document.getElementById('pwaApp');if(!app)return;
    var q=function(s){return app.querySelector(s);};
    var top=q('.pwa-topbar');if(top)top.classList.add('topbar');
    var brand=q('.pwa-brand');if(brand)brand.classList.add('brand-head');
    var logo=q('.pwa-brand img');if(logo)logo.classList.add('brand-logo');
    app.querySelectorAll('.pwa-icon-btn').forEach(function(b){b.classList.add('icon-btn');});
    var bell=q('#pwaNotificationBell');if(bell)bell.classList.add('notification-icon-btn');
    var count=q('#pwaNotificationCount');if(count)count.classList.add('notification-count');
    app.querySelectorAll('.pwa-screen').forEach(function(s){s.classList.add('screen');});
    var home=q('#pwaHomeScreen'),hero=q('.pwa-hero');if(home&&hero){
      hero.classList.add('hero-card');
      ['.pwa-hero-glow','.pwa-hero-coin','.pwa-hero-top','.pwa-live','.pwa-hero-unit','.pwa-province-row','.pwa-province-label','.pwa-province-name','.pwa-rate-label','.pwa-rate-value','.pwa-rate-meta'].forEach(function(sel){
        var el=q(sel);if(!el)return;
        var map={'.pwa-hero-glow':'hero-glow','.pwa-hero-coin':'hero-coin','.pwa-hero-top':'hero-top','.pwa-live':'live-pill','.pwa-hero-unit':'hero-unit','.pwa-province-row':'province-banner','.pwa-province-label':'province-label','.pwa-province-name':'province-name','.pwa-rate-label':'hero-title','.pwa-rate-value':'hero-price','.pwa-rate-meta':'hero-meta'};
        el.classList.add(map[sel]);
      });
      var picker=q('#pwaProvinceSelect');if(picker)picker.classList.add('province-select-btn');
      if(!q('.pwa-app-parity-stats')){
        var stats=document.createElement('div');stats.className='pwa-app-parity-stats stats-row';
        stats.innerHTML='<div class="stat hi"><span>الأعلى</span><strong id="pwaStatMax">—</strong><em id="pwaStatMaxName">&nbsp;</em></div><div class="stat"><span>المتوسط</span><strong id="pwaStatAvg">—</strong><em id="pwaStatAvgName">&nbsp;</em></div><div class="stat lo"><span>الأقل</span><strong id="pwaStatMin">—</strong><em id="pwaStatMinName">&nbsp;</em></div>';
        hero.parentNode.insertBefore(stats,hero.nextSibling);
      }
      var list=q('#pwaHomeRates');if(list)list.classList.add('rate-list');
    }
    var fav=q('#pwaFavoritesScreen');
    if(fav&&!q('#pwaFavoritesSort')){
      var sort=document.createElement('div');sort.id='pwaFavoritesSort';sort.className='seg pwa-favorites-sort';
      sort.innerHTML='<button type="button" data-pwa-fav-sort="high" class="active">الأعلى سعراً</button><button type="button" data-pwa-fav-sort="low">الأقل سعراً</button><button type="button" data-pwa-fav-sort="name">حسب الاسم</button>';
      var favList=q('#pwaFavoritesList');fav.insertBefore(sort,favList);
      sort.querySelectorAll('[data-pwa-fav-sort]').forEach(function(b){b.addEventListener('click',function(){sort.querySelectorAll('button').forEach(function(x){x.classList.toggle('active',x===b);});sortPwaFavorites(b.getAttribute('data-pwa-fav-sort')||'high');});});
    }
    var settings=q('#pwaSettingsScreen'),settingsCard=q('#pwaSettingsScreen .pwa-settings-card');
    if(settings&&settingsCard&&!q('#pwaThemeSeg')){
      var parity=document.createElement('div');parity.className='setting-block pwa-parity-settings';
      parity.innerHTML='<strong>مظهر التطبيق</strong><span id="pwaThemeHint">يتبع إعدادات الجهاز تلقائياً</span><div class="seg" id="pwaThemeSeg" role="radiogroup" aria-label="مظهر التطبيق"><button type="button" data-pwa-theme-mode="system">حسب الجهاز</button><button type="button" data-pwa-theme-mode="light">فاتح</button><button type="button" data-pwa-theme-mode="dark">ليلي</button></div>';
      settingsCard.insertBefore(parity,settingsCard.firstChild);
      var update=document.createElement('div');update.className='setting-row pwa-parity-update';
      update.innerHTML='<div><strong>التحديث التلقائي</strong><span>جلب أحدث الأسعار بشكل دوري</span></div><label class="switch"><input type="checkbox" id="pwaAutoUpdateToggle" checked><span></span></label>';
      settingsCard.insertBefore(update,parity.nextSibling);
      var interval=document.createElement('div');interval.className='setting-block pwa-parity-interval';
      interval.innerHTML='<strong>فترة التحديث</strong><span id="pwaIntervalValue">كل 40 دقيقة</span><span class="setting-status">تحديثات دولاري تعمل كل 40 دقيقة.</span>';
      settingsCard.insertBefore(interval,update.nextSibling);
      document.querySelectorAll('[data-pwa-theme-mode]').forEach(function(b){b.addEventListener('click',function(){savePwaTheme(b.getAttribute('data-pwa-theme-mode'));});});
      var toggle=q('#pwaAutoUpdateToggle');if(toggle)toggle.addEventListener('change',function(){try{localStorage.setItem('dolary.pwaAutoUpdate',this.checked?'1':'0');}catch(_){}startPwaAutoUpdate();});
    }
    // Keep PWA navigation isolated from the website's legacy nav CSS.
    // The PWA buttons are styled by .pwa-bottom-nav/.pwa-nav-item only.
    var nav=q('.pwa-bottom-nav');if(nav)nav.classList.remove('bottom-nav');
    app.querySelectorAll('.pwa-nav-item').forEach(function(b){b.classList.remove('nav-item');});
    app.querySelectorAll('.pwa-calc-card,.pwa-native-calc').forEach(function(x){x.classList.add('calculator-new');});
    app.querySelectorAll('[data-pwa-key]').forEach(function(b){
      b.classList.add('pwa-calc-key');
      var key=b.getAttribute('data-pwa-key');
      if(key==='C')b.classList.add('key-clear','danger');
      else if(key==='backspace')b.classList.add('key-delete','muted');
      else if(key==='toggle'){
        b.classList.add('key-swap','primary');
        if(!b.querySelector('.calculator-currency-pair'))b.innerHTML='<span class="calculator-currency-pair"><b>$</b><i>⇄</i><b>د.ع</b></span>';
      }
    });
    app.querySelectorAll('[data-pwa-quick]').forEach(function(b){b.classList.add('calculator-quick');});
    var calc=q('#pwaCalculatorScreen');if(calc)calc.classList.add('calculator-screen-new');
    decoratePwaRows();applyPwaTheme();startPwaAutoUpdate();
    window.setTimeout(function(){mountPwaAd('pwaAdHome','1698680658');},80);
    var observer=new MutationObserver(function(){decoratePwaRows();});
    var hr=q('#pwaHomeRates'),fr=q('#pwaFavoritesList');if(hr)observer.observe(hr,{childList:true,subtree:true});if(fr)observer.observe(fr,{childList:true,subtree:true});
  }
  upgradePwaUi();

  // Premium PWA launch screen: short, polished handoff from the system splash.
  // The system splash cannot be removed by web code, so this layer is intentionally
  // compact and uses the lightweight master mark instead of the large visual card.
  var launchSplash=document.createElement('div');
  launchSplash.className='pwa-launch-splash';
  launchSplash.setAttribute('aria-label','دولاري');
  launchSplash.innerHTML='<div class="pwa-launch-splash-inner"><span class="pwa-launch-orbit" aria-hidden="true"></span><span class="pwa-launch-orbit-inner" aria-hidden="true"></span><img class="pwa-launch-splash-logo" src="./pwa-icon-192.png?v=brand-2" alt="دولاري"><div class="pwa-launch-splash-name">دولاري</div><small class="pwa-launch-splash-subtitle">أسعار السوق في العراق</small></div>';
  (document.body||document.documentElement).appendChild(launchSplash);
  var launchReduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var launchIn=launchReduced?220:700;
  var launchExit=launchReduced?80:220;
  window.setTimeout(function(){
    if(!launchSplash.parentNode)return;
    launchSplash.classList.add('is-exiting');
    window.setTimeout(function(){
      if(launchSplash.parentNode)launchSplash.parentNode.removeChild(launchSplash);
    },launchExit);
  },launchIn);
  var cfg=window.DOLARY_CONFIG||{};
  try{
    var brand=app.querySelector('.pwa-brand-copy strong');if(brand)brand.textContent=cfg.branding&&cfg.branding.appName||'دولاري';
    var title=app.querySelector('.pwa-section-title h2');if(title)title.textContent=cfg.text&&cfg.text.heroTitle||'آخر الأسعار';
    var sub=app.querySelector('.pwa-section-title p');if(sub)sub.textContent=cfg.text&&cfg.text.heroSubtitle||'المحافظات المتاحة من المصدر';
    var calc=app.querySelector('[data-pwa-screen="pwaCalculatorScreen"]');if(calc&&cfg.features&&cfg.features.calculator===false)calc.hidden=true;
    var fav=app.querySelector('[data-pwa-screen="pwaFavoritesScreen"]');if(fav&&cfg.features&&cfg.features.favorites===false)fav.hidden=true;
    var daily=app.querySelector('#pwaDailyCard');if(daily&&cfg.features&&cfg.features.dailyShare===false)daily.hidden=true;
    var style=document.createElement('style');style.textContent=':root{--dolary-dev-accent:'+String(cfg.theme&&cfg.theme.accent||'#67e8f9')+';--dolary-dev-gold:'+String(cfg.theme&&cfg.theme.gold||'#f6d58b')+';--dolary-dev-radius:'+String(cfg.theme&&cfg.theme.radius||26)+'px}.pwa-hero,.pwa-calc-card,.pwa-settings-card,.pwa-privacy-card{border-radius:var(--dolary-dev-radius)!important}.pwa-rate-value{color:var(--dolary-dev-accent)!important}.pwa-rate-label,.pwa-hero-unit{color:var(--dolary-dev-gold)!important}';document.head.appendChild(style);
  }catch(_){}

  var pwaSharePriceStyle=document.createElement('style');
  pwaSharePriceStyle.textContent='.pwa-share-price-trigger{width:100%;margin:12px 0 0;display:flex;align-items:center;justify-content:center;gap:9px;border:1px solid rgba(91,157,255,.32);background:linear-gradient(135deg,rgba(31,83,151,.92),rgba(14,43,84,.96));color:#fff;border-radius:16px;padding:13px 16px;font:700 15px/1 Tajawal,"Noto Sans Arabic",Tahoma,Arial,sans-serif;box-shadow:0 8px 22px rgba(4,20,48,.2);cursor:pointer}.pwa-share-price-trigger svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.pwa-share-price-trigger:active{transform:scale(.985)}.pwa-daily-card-section[hidden]{display:none!important}';
  document.head.appendChild(pwaSharePriceStyle);

  var appState={cities:[],selectedSlug:'baghdad',ratePer100:null,updatedAt:null,rateError:false};

  // Read-only bridge for the standalone calculator; this is the existing appState.
  window.__dolaryAppState=appState;
  function notifyCalculatorState(){
    try{window.dispatchEvent(new CustomEvent('dolary-calculator-state'));}catch(_){}
    try{if(typeof renderPwaCalculator==='function')renderPwaCalculator();}catch(_){}
  }

  var pwaCalcState={rawAmount:'100',directionUsd:true};

  function pwaCalcFormatUsd(value){
    return new Intl.NumberFormat('en-US',{minimumFractionDigits:0,maximumFractionDigits:2}).format(value);
  }

  function pwaCalcInputNumber(){
    var raw=String(pwaCalcState.rawAmount==null?'':pwaCalcState.rawAmount).trim().replace(/,/g,'');
    if(!raw||raw==='.')return NaN;
    var n=Number(raw);
    return Number.isFinite(n)&&n>=0?n:NaN;
  }

  function pwaCalcHaptic(){
    try{if(navigator.vibrate)navigator.vibrate(8);}catch(_){}
  }

  function pwaCalcPress(button){
    button.classList.remove('is-pressing');
    void button.offsetWidth;
    button.classList.add('is-pressing');
    window.setTimeout(function(){button.classList.remove('is-pressing');},140);
    pwaCalcHaptic();
  }

  function pwaCalcApplyKey(key){
    if(key==='C'){
      pwaCalcState.rawAmount='0';
    }else if(key==='backspace'){
      var current=pwaCalcState.rawAmount||'0';
      pwaCalcState.rawAmount=current.length<=1?'0':current.slice(0,-1);
    }else if(key==='.'){
      if(!(pwaCalcState.rawAmount||'').includes('.'))pwaCalcState.rawAmount=(pwaCalcState.rawAmount||'0')+'.';
    }else if(key==='00'||key==='000'){
      if((pwaCalcState.rawAmount||'0')!=='0')pwaCalcState.rawAmount+=key;
    }else if(key==='toggle'){
      pwaCalcState.directionUsd=!pwaCalcState.directionUsd;
    }else{
      pwaCalcState.rawAmount=(pwaCalcState.rawAmount||'0')==='0'?key:(pwaCalcState.rawAmount||'0')+key;
    }
    renderPwaCalculator();
  }

  function renderPwaCalculator(){
    var input=document.getElementById('pwaCalcAmount');
    var result=document.getElementById('pwaCalcResult');
    if(!input||!result)return;
    var unit=document.getElementById('pwaCalcUnit');
    var resultUnit=document.getElementById('pwaCalcResultUnit');
    var resultLabel=document.getElementById('pwaCalcResultLabel');
    var paper=document.getElementById('pwaPaperCount');
    var paperRemainder=document.getElementById('pwaPaperRemainder');
    var remIqdValue=document.getElementById('pwaRemainderIqdValue');
    var rate=Number(appState.ratePer100);
    var amount=pwaCalcInputNumber();

    var rawDisplay=String(pwaCalcState.rawAmount||'0');
    var displayParts=rawDisplay.split('.');
    var displayWhole=(displayParts[0]||'0').replace(/\B(?=(\d{3})+(?!\d))/g,',');
    input.value=displayParts.length>1?displayWhole+'.'+displayParts.slice(1).join(''):displayWhole;
    if(unit)unit.textContent=pwaCalcState.directionUsd?'USD':'د.ع';
    if(resultLabel)resultLabel.textContent=pwaCalcState.directionUsd?'إلى دينار':'إلى دولار';
    if(!Number.isFinite(amount)){
      result.textContent='—';
      if(resultUnit)resultUnit.textContent=pwaCalcState.directionUsd?'د.ع':'USD';
      if(paper)paper.textContent='—';
      if(paperRemainder)paperRemainder.textContent='المتبقي —';
      if(remIqdValue)remIqdValue.textContent='— د.ع';
      return;
    }
    if(!Number.isFinite(rate)||rate<=0){
      result.textContent='—';
      if(resultUnit)resultUnit.textContent=pwaCalcState.directionUsd?'د.ع':'USD';
      if(paper)paper.textContent='—';
      if(paperRemainder)paperRemainder.textContent='المتبقي —';
      if(remIqdValue)remIqdValue.textContent='— د.ع';
      return;
    }

    var perDollar=rate/100;
    var usdAmount=pwaCalcState.directionUsd?amount:amount/perDollar;
    var converted=pwaCalcState.directionUsd?amount*perDollar:usdAmount;
    result.textContent=pwaCalcState.directionUsd?fmtCalc(Math.round(converted),0):fmtCalc(converted,2);
    if(resultUnit)resultUnit.textContent=pwaCalcState.directionUsd?'د.ع':'USD';

    var papers=Math.floor((usdAmount+1e-9)/100);
    var remainderUsd=Math.max(0,usdAmount-papers*100);
    if(remainderUsd<1e-9)remainderUsd=0;

    if(paper)paper.textContent=(papers===1?'1':fmtCalc(papers,0))+' ورقة';
    if(paperRemainder)paperRemainder.textContent='المتبقي '+pwaCalcFormatUsd(remainderUsd)+' USD';
    var remIqdValue=document.getElementById('pwaRemainderIqdValue');
    if(remIqdValue)remIqdValue.textContent=fmtCalc(Math.round(remainderUsd*perDollar),0)+' د.ع';
  }

  function initPwaCalculator(){
    var screen=document.getElementById('pwaCalculatorScreen');
    if(!screen||screen.dataset.calculatorReady==='1')return;
    initPwaCalculatorViewport();
    screen.dataset.calculatorReady='1';
    screen.querySelectorAll('[data-pwa-key]').forEach(function(button){
      button.addEventListener('click',function(){
        pwaCalcPress(button);
        pwaCalcApplyKey(button.getAttribute('data-pwa-key'));
      });
    });
    screen.querySelectorAll('[data-pwa-quick]').forEach(function(button){
      button.addEventListener('click',function(){
        pwaCalcState.rawAmount=button.getAttribute('data-pwa-quick')||'0';
        pwaCalcPress(button);
        renderPwaCalculator();
      });
    });
    renderPwaCalculator();
  }
  /* Runtime calculator viewport engine: measure the real visual viewport and
     actual PWA chrome, then scale the complete calculator proportionally. */
  var pwaCalcViewportState={installed:false,raf:0,safeProbe:null};

  function pwaCalcPx(value){
    return Number(value).toFixed(3)+'px';
  }

  function getPwaSafeAreaInsets(){
    if(!pwaCalcViewportState.safeProbe){
      var probe=document.createElement('div');
      probe.setAttribute('aria-hidden','true');
      probe.style.cssText='position:fixed;left:-9999px;top:0;width:0;height:0;visibility:hidden;pointer-events:none;overflow:hidden;';
      var top=document.createElement('i');
      var bottom=document.createElement('i');
      top.style.cssText='display:block;width:0;height:0;padding-top:env(safe-area-inset-top);';
      bottom.style.cssText='display:block;width:0;height:0;padding-bottom:env(safe-area-inset-bottom);';
      probe.appendChild(top);
      probe.appendChild(bottom);
      (document.documentElement||document.body).appendChild(probe);
      pwaCalcViewportState.safeProbe={probe:probe,top:top,bottom:bottom};
    }
    var p=pwaCalcViewportState.safeProbe;
    var topPx=parseFloat(getComputedStyle(p.top).paddingTop)||0;
    var bottomPx=parseFloat(getComputedStyle(p.bottom).paddingBottom)||0;
    return {top:topPx,bottom:bottomPx};
  }

  function setPwaCalculatorScale(app,scale){
    var s=Number.isFinite(scale)?Math.max(0.01,Math.min(1,scale)):1;
    var set=function(name,value){app.style.setProperty(name,pwaCalcPx(value*s));};
    app.style.setProperty('--calc-scale',s.toFixed(4));
    set('--calc-title-margin-top',4);
    set('--calc-title-margin-bottom',12);
    set('--calc-title-submargin',4);
    set('--calc-title-icon',50);
    set('--calc-title-radius',17);
    set('--calc-title-icon-svg',23);
    set('--calc-title-font',18);
    set('--calc-title-subfont',12);

    set('--calc-gap',8);
    set('--calc-primary-height',92);
    set('--calc-primary-pad-y',10);
    set('--calc-primary-pad-x',15);
    set('--calc-primary-value-min',52);
    set('--calc-font-result',34);
    set('--calc-font-unit',10);

    set('--calc-secondary-height',68);
    set('--calc-secondary-gap',6);
    set('--calc-mini-pad-y',8);
    set('--calc-mini-pad-x',12);
    set('--calc-mini-radius',18);
    set('--calc-mini-head-height',18);
    set('--calc-font-mini-head',9.5);
    set('--calc-font-mini-meta',8);
    set('--calc-mini-value-margin',3);
    set('--calc-font-mini-value',17);
    set('--calc-mini-small-margin',3);
    set('--calc-font-mini-small',7.8);

    set('--calc-input-height',74);
    set('--calc-input-pad-y',8);
    set('--calc-input-pad-x',14);
    set('--calc-input-radius',18);
    set('--calc-input-head-height',18);
    set('--calc-input-head-gap',8);
    set('--calc-font-input-label',10);
    set('--calc-input-badge-y',5);
    set('--calc-input-badge-x',9);
    set('--calc-font-input-badge',9);
    set('--calc-input-control-height',38);
    set('--calc-input-control-margin',1);
    set('--calc-input-control-pad-x',10);
    set('--calc-font-input',31);

    set('--calc-quick-height',42);
    set('--calc-quick-gap',6);
    set('--calc-font-quick',14);

    set('--calc-keypad-margin',2);
    set('--calc-keypad-gap',8);
    set('--calc-key-size',72);
    set('--calc-keypad-height',312);
    set('--calc-key-inner-gap',2);
    set('--calc-font-key',19);
    set('--calc-key-pair-gap',5);
    set('--calc-font-key-pair',18);
    set('--calc-font-key-swap-icon',14);
    set('--calc-font-key-label',6.5);
  }

  function syncPwaCalculatorViewport(){
    var app=document.getElementById('pwaApp');
    var screen=document.getElementById('pwaCalculatorScreen');
    var main=app&&app.querySelector('.pwa-main');
    var top=app&&app.querySelector('.pwa-topbar');
    var bottom=app&&app.querySelector('.pwa-bottom-nav');
    if(!app||!screen||!main||!top||!bottom)return;

    var vv=window.visualViewport;
    var viewportHeight=(vv&&Number.isFinite(vv.height)&&vv.height>0)?vv.height:window.innerHeight;
    var viewportWidth=(vv&&Number.isFinite(vv.width)&&vv.width>0)?vv.width:window.innerWidth;
    var safe=getPwaSafeAreaInsets();

    var topRect=top.getBoundingClientRect();
    var bottomRect=bottom.getBoundingClientRect();
    app.style.setProperty('--pwa-viewport-height',pwaCalcPx(viewportHeight));
    app.style.setProperty('--pwa-viewport-width',pwaCalcPx(viewportWidth));
    app.style.setProperty('--pwa-topbar-height',pwaCalcPx(Math.max(0,topRect.height)));
    app.style.setProperty('--pwa-bottomnav-height',pwaCalcPx(Math.max(0,bottomRect.height)));
    app.style.setProperty('--pwa-safe-top',pwaCalcPx(safe.top));
    app.style.setProperty('--pwa-safe-bottom',pwaCalcPx(safe.bottom));

    var mainStyle=getComputedStyle(main);
    var mainPadTop=parseFloat(mainStyle.paddingTop)||0;
    var mainPadBottom=parseFloat(mainStyle.paddingBottom)||0;
    var mainRect=main.getBoundingClientRect();

    var contentTop=Math.max(topRect.bottom,mainRect.top+mainPadTop);
    var contentBottom=Math.min(bottomRect.top,viewportHeight-mainPadBottom);
    var availableHeight=Math.max(0,contentBottom-contentTop);
    var availableWidth=Math.max(0,screen.clientWidth);

    app.style.setProperty('--pwa-calculator-height',pwaCalcPx(availableHeight));

    setPwaCalculatorScale(app,1);
    var naturalHeight=screen.scrollHeight;
    var naturalWidth=screen.scrollWidth;
    var heightScale=naturalHeight>0&&availableHeight>0?availableHeight/naturalHeight:1;
    var widthScale=naturalWidth>0&&availableWidth>0?availableWidth/naturalWidth:1;
    var scale=Math.min(1,heightScale,widthScale);

    for(var i=0;i<3;i++){
      setPwaCalculatorScale(app,scale);
      var measuredHeight=screen.scrollHeight;
      var measuredWidth=screen.scrollWidth;
      var next=scale;
      if(measuredHeight>availableHeight&&measuredHeight>0)next=Math.min(next,scale*(availableHeight/measuredHeight));
      if(measuredWidth>availableWidth&&measuredWidth>0)next=Math.min(next,scale*(availableWidth/measuredWidth));
      if(!(next<scale-0.0005))break;
      scale=next;
    }
    setPwaCalculatorScale(app,scale);
  }

  function schedulePwaCalculatorViewportSync(){
    if(pwaCalcViewportState.raf)cancelAnimationFrame(pwaCalcViewportState.raf);
    pwaCalcViewportState.raf=requestAnimationFrame(function(){
      pwaCalcViewportState.raf=0;
      syncPwaCalculatorViewport();
    });
  }

  function initPwaCalculatorViewport(){
    if(pwaCalcViewportState.installed)return;
    pwaCalcViewportState.installed=true;
    var schedule=schedulePwaCalculatorViewportSync;
    window.addEventListener('resize',schedule,{passive:true});
    window.addEventListener('orientationchange',schedule,{passive:true});
    if(window.visualViewport){
      window.visualViewport.addEventListener('resize',schedule,{passive:true});
      window.visualViewport.addEventListener('scroll',schedule,{passive:true});
    }
    window.addEventListener('pageshow',schedule,{passive:true});
    document.addEventListener('visibilitychange',function(){if(!document.hidden)schedule();},{passive:true});
    if(document.fonts&&document.fonts.ready){
      document.fonts.ready.then(schedule).catch(function(){});
    }
    schedule();
  }

  var FAV_KEY='dolary.pwaFavorites.v1',UNREAD_KEY='dolary.pwaUnread.v1',HISTORY_KEY='dolary.priceAlertHistory.v1',ALERT_KEY='dolary.priceAlert.v1',KNOWN_KEY='dolary.pwaKnownNotification.v1',RATES_CACHE_KEY='dolary.pwaRatesCache.v1';
  var firstHistoryCheck=true,lastHistorySig='';

  function readJson(k,f){try{var v=JSON.parse(localStorage.getItem(k)||'null');return v===null?f:v;}catch(_){return f;}}
  function fmt(n,d){return new Intl.NumberFormat('en-US',{minimumFractionDigits:d||0,maximumFractionDigits:d||0}).format(n);}
  function fmtCalc(n,d){return new Intl.NumberFormat('en-US',{minimumFractionDigits:d?Math.min(d,2):0,maximumFractionDigits:d||0}).format(n);}
  function cityName(c){var n=c&&(c.name_ar||c.city_ar||c.name);if(n&&typeof n==='object')n=n.ar||n.en||n.ku;return n||c&&c.slug||'العراق';}
  function rateFor(c){
    if(!c||typeof c!=='object')return null;
    if(Array.isArray(c.sides)){
      var middle=c.sides.find(function(side){return side&&(side.side===null||typeof side.side==='undefined')&&side.usd_iqd_per_100!=null;});
      if(middle){
        var value=Number(middle.usd_iqd_per_100);
        if(Number.isFinite(value)&&value>0)return value;
      }
    }
    var fallback=Number(c.usd_iqd_per_100);
    return Number.isFinite(fallback)&&fallback>0?fallback:null;
  }
  function history(){var v=readJson(HISTORY_KEY,[]);return Array.isArray(v)?v:[];}
  function unread(){return Math.max(0,Number(localStorage.getItem(UNREAD_KEY)||0));}
  function setUnread(n){try{localStorage.setItem(UNREAD_KEY,String(Math.max(0,n|0)));}catch(_){}}
  function setBadge(){var n=unread(),b=document.getElementById('pwaNotificationCount'),bell=document.getElementById('pwaNotificationBell');if(b){b.textContent=n>99?'99+':String(n);b.classList.toggle('show',n>0);}if(bell)bell.classList.toggle('has-unread',n>0);try{if('setAppBadge'in navigator&&n>0)navigator.setAppBadge(n);else if(navigator.clearAppBadge)navigator.clearAppBadge();}catch(_){}}
  function sig(item){return item?String(item.at||'')+'|'+String(item.province||'')+'|'+String(item.rate||'')+'|'+String(item.message||''):'';}
  function detectNewNotifications(){var h=history(),top=sig(h[0]);if(firstHistoryCheck){firstHistoryCheck=false;var saved=null;try{saved=localStorage.getItem(KNOWN_KEY);}catch(_){}lastHistorySig=saved||top;if(!saved&&top)try{localStorage.setItem(KNOWN_KEY,top);}catch(_){}}else if(top&&top!==lastHistorySig){var count=0;for(var i=0;i<h.length;i++){if(sig(h[i])===lastHistorySig)break;count++;}setUnread(unread()+Math.max(1,count));lastHistorySig=top;try{localStorage.setItem(KNOWN_KEY,top);}catch(_){}renderNotifications();}setBadge();}
  function renderNotifications(){var list=document.getElementById('pwaNotificationList'),h=history();if(!list)return;list.replaceChildren();if(!h.length){var e=document.createElement('div');e.className='pwa-empty';e.textContent='لا توجد تنبيهات بعد.';list.appendChild(e);return;}h.slice(0,20).forEach(function(item){var row=document.createElement('article');row.className='pwa-notification-item';var t=document.createElement('strong');var rate=Number(item.rate);if(item.province&&Number.isFinite(rate)){t.textContent=item.province+' — '+fmt(rate)+' د.ع لكل 100 دولار';}else{t.textContent=item.title||'دولاري';}var body=document.createElement('span');body.textContent=item.message||item.body||'لديك تنبيه جديد من دولاري.';var d=document.createElement('small');var dt=new Date(item.at);d.textContent=Number.isNaN(dt.getTime())?'وقت غير متاح':dt.toLocaleString('ar-IQ',{dateStyle:'short',timeStyle:'short'});row.append(t,body,d);list.appendChild(row);});}
  function showScreen(id){
    var screens=[].slice.call(document.querySelectorAll('.pwa-screen'));
    var target=document.getElementById(id);
    if(!target)return;
    screens.forEach(function(s){
      s.classList.remove('active','is-entering','is-leaving');
      s.style.removeProperty('transform');
      s.style.removeProperty('opacity');
    });
    target.classList.add('active');
    document.documentElement.classList.toggle('pwa-calculator-locked',id==='pwaCalculatorScreen');
    document.querySelectorAll('.pwa-nav-item').forEach(function(b){b.classList.toggle('active',b.getAttribute('data-pwa-screen')===id);});
    window.scrollTo(0,0);
    if(id==='pwaPrivacyScreen'){var privacyBack=document.getElementById('pwaPrivacyBack');if(privacyBack)privacyBack.focus();}
    if(id==='pwaNotificationsScreen'){setUnread(0);var h=history(),top=sig(h[0]);if(top){lastHistorySig=top;try{localStorage.setItem(KNOWN_KEY,top);}catch(_){} }try{if(navigator.clearAppBadge)navigator.clearAppBadge();}catch(_){}try{if(navigator.serviceWorker&&navigator.serviceWorker.controller)navigator.serviceWorker.controller.postMessage({type:'DOLARY_MARK_ALL_READ'});}catch(_){}renderNotifications();}
    if(id==='pwaSettingsScreen'){renderAlertForm();}
    if(id==='pwaFavoritesScreen')mountPwaAd('pwaAdFavorites','5250465748');
    if(id==='pwaHomeScreen')mountPwaAd('pwaAdHome','1698680658');
    if(id==='pwaCalculatorScreen'){initPwaCalculator();renderPwaCalculator();schedulePwaCalculatorViewportSync();requestAnimationFrame(function(){requestAnimationFrame(schedulePwaCalculatorViewportSync);});try{window.dispatchEvent(new CustomEvent('dolary-calculator-opened'));}catch(_){} }
  }
  // Android system Back: navigate within the PWA first; return false to let Android exit the Activity.
  window.handleBack=function(){
    var active=document.querySelector('.pwa-screen.active');
    if(!active)return false;
    if(active.id==='pwaPrivacyScreen'){showScreen('pwaSettingsScreen');return true;}
    if(active.id==='pwaNotificationsScreen'){showScreen('pwaHomeScreen');return true;}
    if(active.id!=='pwaHomeScreen'){showScreen('pwaHomeScreen');return true;}
    return false;
  };
  function favorites(){var f=readJson(FAV_KEY,[]);return Array.isArray(f)?f:[];}
  function toggleFavorite(slug){var f=favorites(),i=f.indexOf(slug);if(i>=0)f.splice(i,1);else f.unshift(slug);try{localStorage.setItem(FAV_KEY,JSON.stringify(f));}catch(_){}renderHome();renderFavorites();}
  var pwaDailyCardLogo=new Image();
  pwaDailyCardLogo.crossOrigin="anonymous";
  pwaDailyCardLogo.dataset.role="visual";
  pwaDailyCardLogo.decoding="async";
  pwaDailyCardLogo.onerror=function(){pwaDailyCardLogo.onerror=null;pwaDailyCardLogo.src="./branding/dolary-master.svg?v=brand-20";};
  pwaDailyCardLogo.onload=function(){try{var city=appState.cities.find(function(c){return c.slug===appState.selectedSlug;});if(city)renderPwaDailyCard(city);}catch(_){}};
  pwaDailyCardLogo.src="./branding/dolary-visual.png?v=brand";
  function paintPwaDailyCard(canvas,info){
    if(!canvas)return;var ctx=canvas.getContext("2d");if(!ctx)return;var w=canvas.width,h=canvas.height;
    function rounded(x,y,width,height,r){var q=Math.min(r,width/2,height/2);ctx.beginPath();ctx.moveTo(x+q,y);ctx.arcTo(x+width,y,x+width,y+height,q);ctx.arcTo(x+width,y+height,x,y+height,q);ctx.arcTo(x,y+height,x,y,q);ctx.arcTo(x,y,x+width,y,q);ctx.closePath();}
    function text(v,x,y,size,color,align,weight,maxWidth){align=align||"right";weight=weight||700;maxWidth=maxWidth||900;ctx.save();ctx.direction="rtl";ctx.textAlign=align;ctx.textBaseline="alphabetic";var family='Tajawal,"Noto Sans Arabic",Tahoma,Arial,sans-serif',fitted=size;ctx.font=weight+" "+fitted+"px "+family;while(ctx.measureText(String(v)).width>maxWidth&&fitted>14){fitted-=2;ctx.font=weight+" "+fitted+"px "+family;}ctx.fillStyle=color;ctx.fillText(String(v),x,y,maxWidth);ctx.restore();}
    var bg=ctx.createLinearGradient(0,0,w,h);bg.addColorStop(0,"#123a74");bg.addColorStop(.52,"#0b2348");bg.addColorStop(1,"#0a1c3a");ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
    var glow=ctx.createRadialGradient(870,160,20,870,160,690);glow.addColorStop(0,"rgba(65,150,255,.34)");glow.addColorStop(1,"rgba(65,150,255,0)");ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    var lower=ctx.createRadialGradient(90,1190,10,90,1190,430);lower.addColorStop(0,"rgba(80,150,255,.17)");lower.addColorStop(1,"rgba(80,150,255,0)");ctx.fillStyle=lower;ctx.fillRect(0,0,w,h);
    ctx.save();ctx.font="900 720px Arial,sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="rgba(255,255,255,.065)";ctx.shadowColor="rgba(80,150,255,.52)";ctx.shadowBlur=42;ctx.fillText("$",260,790);ctx.shadowBlur=2;ctx.fillStyle="rgba(150,195,255,.035)";ctx.fillText("$",265,790);ctx.restore();
    ctx.save();ctx.strokeStyle="rgba(151,195,255,.09)";ctx.lineWidth=2;for(var i=0;i<5;i++){ctx.beginPath();ctx.arc(70,1120,220+i*75,0,Math.PI*2);ctx.stroke();}ctx.restore();
    rounded(35,35,w-70,h-70,44);ctx.strokeStyle="rgba(178,211,255,.22)";ctx.lineWidth=2;ctx.stroke();
    rounded(825,92,150,150,38);ctx.save();ctx.clip();if(pwaDailyCardLogo.complete&&pwaDailyCardLogo.naturalWidth)ctx.drawImage(pwaDailyCardLogo,825,92,150,150);ctx.restore();
    text("دولاري",785,158,52,"#ffffff","right",900);text("DOLARY  ·  IRAQ EXCHANGE",785,202,17,"#a9c8f7","right",700);
    text("الدولار اليوم",w/2,490,50,"#d7e8ff","center",800,950);text(info.province||"العراق",w/2,610,78,"#ffffff","center",900,940);
    var value=info.rate==null?"غير متوفر":Number(info.rate).toLocaleString("en-US",{maximumFractionDigits:0});text(value,w/2,845,104,"#ffffff","center",900);text("دينار عراقي",w/2,905,29,"#8fb8f0","center",800);
    rounded(85,1000,910,174,32);ctx.fillStyle="rgba(255,255,255,.075)";ctx.fill();ctx.strokeStyle="rgba(175,205,255,.16)";ctx.stroke();
    var today=new Date().toLocaleDateString("en-GB");text("تاريخ اليوم",235,1057,19,"#91acd4","center",700);text(today,235,1110,25,"#ffffff","center",800);text("المحافظة",845,1057,19,"#91acd4","center",700);text(info.province||"—",845,1110,25,"#ffffff","center",800,250);
    ctx.strokeStyle="rgba(175,205,255,.18)";ctx.beginPath();ctx.moveTo(540,1028);ctx.lineTo(540,1145);ctx.stroke();ctx.strokeStyle="rgba(175,205,255,.2)";ctx.beginPath();ctx.moveTo(85,1210);ctx.lineTo(995,1210);ctx.stroke();text("تابع أسعار الدولار في العراق",995,1255,19,"#dceaff","right",700);text("aehamtech.top/dolary",85,1255,14,"#89a9d7","left",700);
  }
  function renderPwaDailyCard(city){var canvas=document.getElementById("pwaDailyShareCanvas");if(canvas)paintPwaDailyCard(canvas,{province:city?cityName(city):"العراق",rate:city?rateFor(city):null});}
  async function buildPwaDailySharePayload(){var canvas=document.getElementById("pwaDailyShareCanvas"),rate=Number(appState.ratePer100);if(!canvas||!Number.isFinite(rate)||rate<=0){window.alert("السعر غير متاح حالياً، حاول تحديث الصفحة");return null;}var city=appState.cities.find(function(c){return c.slug===appState.selectedSlug}),name=city?cityName(city):"العراق",caption="الدولار اليوم في "+name+": "+fmt(rate)+" د.ع لكل 100 دولار. تابع دولاري: "+location.origin+location.pathname;try{if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(caption);}catch(_){}if(window.AndroidBridge&&typeof window.AndroidBridge.shareDailyCard==="function"){return {native:true,caption:caption};}return await new Promise(function(resolve){try{canvas.toBlob(function(blob){if(!blob){window.alert("تعذر تجهيز صورة البطاقة");resolve(null);return;}resolve({blob:blob,file:new File([blob],"dolary-daily-card.jpg",{type:"image/jpeg"}),caption:caption});},"image/jpeg",.94);}catch(_){window.alert("تعذر تجهيز صورة البطاقة");resolve(null);}});}
  async function downloadPwaDailyShareImage(payload){if(!payload)return;var url=URL.createObjectURL(payload.blob),a=document.createElement("a");a.href=url;a.download="dolary-daily-card.jpg";document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},30000);}
  async function sharePwaDailyCard(){var payload=await buildPwaDailySharePayload();if(!payload)return;await sendPwaDailyCard(payload);}
  function renderHome(){var select=document.getElementById('pwaProvinceSelect'),name=document.getElementById('pwaProvinceName'),rate=document.getElementById('pwaRateValue'),updated=document.getElementById('pwaUpdatedText'),list=document.getElementById('pwaHomeRates');if(!select||!list)return;select.replaceChildren();appState.cities.forEach(function(c){var o=document.createElement('option');o.value=c.slug;o.textContent=cityName(c);if(c.slug===appState.selectedSlug)o.selected=true;select.appendChild(o);});var selected=appState.cities.find(function(c){return c.slug===appState.selectedSlug;})||appState.cities[0];if(selected){appState.selectedSlug=selected.slug;appState.ratePer100=rateFor(selected);appState.updatedAt=selected.updated_at||appState.updatedAt||null;}name.textContent=selected?cityName(selected):'بغداد';rate.innerHTML=Number.isFinite(Number(appState.ratePer100))?fmt(Number(appState.ratePer100))+' <small>د.ع / 100 USD</small>':'— <small>د.ع / 100 USD</small>';var selectedForCard=appState.cities.find(function(c){return c.slug===appState.selectedSlug})||appState.cities[0];renderPwaDailyCard(selectedForCard);updated.textContent=appState.rateError?(appState.updatedAt?'آخر سعر محفوظ محلياً — غير محدث':'تعذر جلب السعر'):appState.updatedAt?('آخر تحديث: '+new Date(appState.updatedAt).toLocaleString('ar-IQ',{dateStyle:'short',timeStyle:'short'})):'بانتظار البيانات';list.replaceChildren();appState.cities.filter(function(c){return rateFor(c)!=null;}).forEach(function(c){var row=document.createElement('div');row.className='pwa-city-row';var copy=document.createElement('div');copy.className='pwa-city-copy';var st=document.createElement('strong');st.textContent=cityName(c);var sm=document.createElement('small');sm.textContent=c.slug===appState.selectedSlug?'المحافظة المحددة':'اضغط النجمة لإضافتها للمفضلة';copy.append(st,sm);var v=document.createElement('strong');v.className='pwa-city-rate';var rr=rateFor(c);v.textContent=rr?fmt(rr)+' د.ع':'—';var star=document.createElement('button');star.type='button';star.className='pwa-star'+(favorites().indexOf(c.slug)>=0?' active':'');star.setAttribute('aria-label',favorites().indexOf(c.slug)>=0?'إزالة من المفضلة':'إضافة للمفضلة');star.innerHTML='<svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z"></path></svg>';star.title=favorites().indexOf(c.slug)>=0?'إزالة من المفضلة':'إضافة إلى المفضلة';star.addEventListener('click',function(ev){ev.preventDefault();ev.stopPropagation();toggleFavorite(c.slug);});row.append(copy,v,star);list.appendChild(row);});if(!appState.cities.length){var e=document.createElement('div');e.className='pwa-empty';e.textContent=appState.rateError?'تعذر جلب أسعار المحافظات. اضغط زر التحديث وحاول مرة ثانية.':'جاري تحميل أسعار المحافظات…';list.appendChild(e);}}
  function renderFavorites(){var list=document.getElementById('pwaFavoritesList');if(!list)return;list.replaceChildren();var fav=favorites(),items=appState.cities.filter(function(c){return fav.indexOf(c.slug)>=0;});if(!items.length){var e=document.createElement('div');e.className='pwa-empty';e.textContent='ماكو محافظات بالمفضلة بعد. ارجع للرئيسية واختر النجمة للمحافظة التي تريدها.';list.appendChild(e);return;}items.forEach(function(c){var row=document.createElement('div');row.className='pwa-city-row';var copy=document.createElement('div');copy.className='pwa-city-copy';var st=document.createElement('strong');st.textContent=cityName(c);var sm=document.createElement('small');sm.textContent='محافظة مفضلة';copy.append(st,sm);var v=document.createElement('strong');v.className='pwa-city-rate';var rr=rateFor(c);v.textContent=rr?fmt(rr)+' د.ع':'—';var star=document.createElement('button');star.type='button';star.className='pwa-star active';star.setAttribute('aria-label','إزالة من المفضلة');star.innerHTML='<svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z"></path></svg>';star.addEventListener('click',function(){toggleFavorite(c.slug);});row.append(copy,v,star);list.appendChild(row);});}
  function renderAlertForm(){var sel=document.getElementById('pwaAlertProvince'),target=document.getElementById('pwaAlertTarget'),cond=document.getElementById('pwaAlertCondition'),status=document.getElementById('pwaAlertStatus'),rule=readJson(ALERT_KEY,null);if(!sel)return;sel.replaceChildren();appState.cities.forEach(function(c){var o=document.createElement('option');o.value=c.slug;o.textContent=cityName(c);if(rule&&rule.slug===c.slug)o.selected=true;sel.appendChild(o);});if(rule){target.value=String(rule.target);cond.value=rule.condition;status.textContent='تنبيه مفعّل لمحافظة '+rule.province+'.';}else{target.value='';status.textContent='التنبيه يعمل عند فحص السعر أثناء تشغيل دولاري.';}}
  function permissionStatus(){var el=document.getElementById('pwaPermissionStatus');if(!el)return;el.textContent=('Notification'in window)?(Notification.permission==='granted'?'إشعارات دولاري مفعّلة على هذا الجهاز.':Notification.permission==='denied'?'الإشعارات موقوفة من إعدادات الآيفون.':'اضغط لتفعيل إشعارات دولاري.'):'إشعارات الويب غير مدعومة هنا.';}
  function applyRatesData(data,stale){if(!data||!Array.isArray(data.cities))throw new Error('data');var cities=data.cities.filter(function(c){return c&&typeof c.slug==='string'&&rateFor(c)!==null;});if(!cities.length)throw new Error('empty_rates');appState.cities=cities;appState.rateError=Boolean(stale);var saved=null;try{saved=localStorage.getItem('dolary.pwaSelectedProvince.v1');}catch(_){}appState.selectedSlug=saved||((cities.find(function(c){return c.slug==='baghdad';})||cities[0]||{}).slug||'baghdad');var sel=cities.find(function(c){return c.slug===appState.selectedSlug;})||cities[0];if(sel){appState.selectedSlug=sel.slug;appState.ratePer100=rateFor(sel);appState.updatedAt=sel.updated_at||data.updated_at||null;}renderHome();renderFavorites();renderAlertForm();notifyCalculatorState();}

  function permissionStatus(){var el=document.getElementById('pwaPermissionStatus');if(!el)return;el.textContent=('Notification'in window)?(Notification.permission==='granted'?'إشعارات دولاري مفعّلة على هذا الجهاز.':Notification.permission==='denied'?'الإشعارات موقوفة من إعدادات الآيفون.':'اضغط لتفعيل إشعارات دولاري.'):'إشعارات الويب غير مدعومة هنا.';}
  var pwaProvinceSelect=document.getElementById('pwaProvinceSelect');
  if(pwaProvinceSelect){
    pwaProvinceSelect.addEventListener('change',function(){
      var slug=String(pwaProvinceSelect.value||'');
      syncSelectedProvince(slug);
    });
  }
  function syncSelectedProvince(slug){
    var city=appState.cities.find(function(c){return c&&c.slug===slug;})||null;
    if(!city)return false;
    appState.selectedSlug=city.slug;
    appState.ratePer100=rateFor(city);
    appState.updatedAt=city.updated_at||null;
    try{localStorage.setItem('dolary.pwaSelectedProvince.v1',city.slug);}catch(_){}
    notifyCalculatorState();
    renderHome();
    renderFavorites();
    renderAlertForm();
    return true;
  }
  // Native Android can push a cached/live rate snapshot into the same state path used by the PWA.
  // Keep this bridge rate-only; notifications and ads remain on their existing native/PWA paths.
  window.setLiveRates=function(payload,stale){
    try{
      var data=typeof payload==='string'?JSON.parse(payload):payload;
      applyRatesData(data,Boolean(stale));
      try{localStorage.setItem(RATES_CACHE_KEY,JSON.stringify({data:data,savedAt:new Date().toISOString()}));}catch(_){}
      return true;
    }catch(_){return false;}
  };
  window.setLiveRatesError=function(message){
    appState.rateError=true;
    renderHome();
    renderFavorites();
    renderAlertForm();
    notifyCalculatorState();
    return false;
  };

  async function loadRates(){try{var shared=window.__dolaryRatesData;if(shared&&Array.isArray(shared.cities)){applyRatesData(shared,false);try{localStorage.setItem(RATES_CACHE_KEY,JSON.stringify({data:shared,savedAt:new Date().toISOString()}));}catch(_){}return;}}catch(_){}try{var r=await fetch('https://dolary.aehmnazar-1234533.workers.dev/api/rates',{cache:'no-store',headers:{Accept:'application/json'}});if(!r.ok)throw new Error('rates');var data=await r.json();applyRatesData(data,false);try{localStorage.setItem(RATES_CACHE_KEY,JSON.stringify({data:data,savedAt:new Date().toISOString()}));}catch(_){}return;}catch(_){ }var cached=readJson(RATES_CACHE_KEY,null);if(cached&&cached.data){try{applyRatesData(cached.data,true);return;}catch(__){}}appState.rateError=true;appState.updatedAt=null;renderHome();renderFavorites();renderAlertForm();notifyCalculatorState();}
  document.querySelectorAll('.pwa-nav-item').forEach(function(b){b.addEventListener('click',function(){var screen=b.getAttribute('data-pwa-screen');showScreen(screen);});});
  initPwaCalculator();
  initPwaCalculatorViewport();
  document.querySelectorAll('[data-pwa-go]').forEach(function(b){b.addEventListener('click',function(){showScreen(b.getAttribute('data-pwa-go'));});});
  document.getElementById('pwaNotificationBell').addEventListener('click',function(){showScreen('pwaNotificationsScreen');});
  document.getElementById('pwaNotificationsBack').addEventListener('click',function(){showScreen('pwaHomeScreen');});
  document.getElementById('pwaPrivacyBtn').addEventListener('click',function(){showScreen('pwaPrivacyScreen');});
  document.getElementById('pwaPrivacyBack').addEventListener('click',function(){showScreen('pwaSettingsScreen');});
  document.getElementById('pwaRefreshBtn').addEventListener('click',function(){var b=this;b.classList.add('spinning');loadRates().finally(function(){setTimeout(function(){b.classList.remove('spinning');},400);});});
  document.getElementById('pwaSharePriceTrigger').addEventListener('click',function(){
    var card=document.getElementById('pwaDailyCard'),button=this;
    var opening=card.hidden;
    card.hidden=!opening;
    button.setAttribute('aria-expanded',String(opening));
    button.querySelector('span').textContent=opening?'إخفاء بطاقة السعر':'مشاركة السعر';
    if(opening){setTimeout(function(){card.scrollIntoView({behavior:'smooth',block:'start'});},40);}
  });
  const pwaDailyShareActions=document.getElementById('pwaDailyShareActions');
  async function sendPwaDailyCard(payload){
    if(!payload)return;
    try{
      // Android WebView: keep the existing native share bridge unchanged.
      if(window.AndroidBridge&&typeof window.AndroidBridge.shareDailyCard==='function'){
        var canvas=document.getElementById('pwaDailyShareCanvas');
        if(!canvas)throw new Error('canvas_missing');
        var dataUrl=canvas.toDataURL('image/jpeg',0.92);
        if(!dataUrl||dataUrl.length<100)throw new Error('image_empty');
        window.AndroidBridge.shareDailyCard(dataUrl,payload.caption);
        return;
      }

      // PWA: prefer sharing the generated image. Some Web Share implementations
      // do not expose canShare(), so try file sharing whenever navigator.share exists.
      if(navigator.share){
        var sharedFile=false;
        try{
          var fileCandidate=payload.file;
          var supportsFileShare=!navigator.canShare || navigator.canShare({files:[fileCandidate]});
          if(fileCandidate&&supportsFileShare){
            await navigator.share({files:[fileCandidate],title:'بطاقة دولاري اليومية',text:payload.caption});
            sharedFile=true;
          }
        }catch(fileError){
          if(fileError&&fileError.name==='AbortError')return;
        }
        if(sharedFile)return;

        // Text/URL fallback still opens the native share sheet instead of failing silently.
        try{
          await navigator.share({title:'بطاقة دولاري اليومية',text:payload.caption,url:location.href});
          return;
        }catch(textError){
          if(textError&&textError.name==='AbortError')return;
        }
      }

      await downloadPwaDailyShareImage(payload);
      showPwaToast('تم تجهيز بطاقة دولاري للمشاركة');
    }catch(error){
      if(error&&error.name==='AbortError')return;
      showPwaToast('تعذرت المشاركة، حاول مرة ثانية');
    }
  }
  document.getElementById('pwaShareDailyCard').addEventListener('click',async()=>{
    const payload=await buildPwaDailySharePayload();
    await sendPwaDailyCard(payload);
  });
  document.getElementById('pwaShareDailySend').addEventListener('click',async()=>{
    const payload=await buildPwaDailySharePayload();
    await sendPwaDailyCard(payload);
  });
  document.getElementById('pwaSaveAlert').addEventListener('click',async function(){var slug=document.getElementById('pwaAlertProvince').value,target=Number(document.getElementById('pwaAlertTarget').value),condition=document.getElementById('pwaAlertCondition').value,city=appState.cities.find(function(c){return c.slug===slug;}),status=document.getElementById('pwaAlertStatus');if(!city||!Number.isFinite(target)||target<=0){status.textContent='اكتب سعراً مستهدفاً صحيحاً أولاً.';return;}if('Notification'in window&&Notification.permission!=='granted'){try{await Notification.requestPermission();}catch(_){}}var rule={slug:slug,province:cityName(city),condition:condition,target:target};try{localStorage.setItem(ALERT_KEY,JSON.stringify(rule));status.textContent='تم تفعيل التنبيه لمحافظة '+rule.province+'.';}catch(_){status.textContent='تعذر حفظ التنبيه على هذا الجهاز.';}});
  document.getElementById('pwaRemoveAlert').addEventListener('click',function(){try{localStorage.removeItem(ALERT_KEY);}catch(_){}renderAlertForm();});
  window.addEventListener('storage',function(e){if(e.key===HISTORY_KEY||e.key===UNREAD_KEY){detectNewNotifications();renderNotifications();}if(e.key===ALERT_KEY)renderAlertForm();});
  window.addEventListener('dolary-push-history-updated',function(){renderNotifications();setBadge();});
  document.addEventListener('visibilitychange',function(){if(!document.hidden){detectNewNotifications();renderNotifications();loadRates();}});
  setInterval(detectNewNotifications,2500);
  /* Rate refresh cadence matches the website/app: 40 minutes. */
  startPwaAutoUpdate();
  permissionStatus();renderNotifications();setBadge();loadRates();
  }
  loadDevPreviewConfig().then(function(preview){if(preview){window.DOLARY_CONFIG=preview;bootWithConfig();return;}if(!window.DOLARY_CONFIG){var s=document.createElement('script');s.src='./dolary-config.js?v=1';s.onload=bootWithConfig;s.onerror=bootWithConfig;document.head.appendChild(s);}else bootWithConfig();});
})();
