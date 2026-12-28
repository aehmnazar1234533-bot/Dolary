(function(){
  'use strict';

  var API='https://dolary.aehmnazar-1234533.workers.dev/api/v1';
  var API_TIMEOUT_MS=8000;
  var CATEGORY_NAMES={};
  var provinceNames={};
  var FALLBACK_CATEGORIES=[
    {slug:'clothing',name_ar:'ملابس وأزياء'},{slug:'perfume',name_ar:'عطور'},
    {slug:'electronics',name_ar:'إلكترونيات وموبايلات'},{slug:'restaurant',name_ar:'مطاعم وكافيهات'},
    {slug:'beauty',name_ar:'تجميل وعناية'},{slug:'furniture',name_ar:'أثاث ومفروشات'},
    {slug:'automotive',name_ar:'سيارات وخدمات سيارات'},{slug:'retail',name_ar:'متاجر وتجزئة'},
    {slug:'services',name_ar:'خدمات'},{slug:'other',name_ar:'أخرى'}
  ];
  var FALLBACK_PLANS=[
    {id:'plan-starter',name:'Starter',price_iqd:25000,billing_period:'monthly'},
    {id:'plan-featured',name:'Featured',price_iqd:50000,billing_period:'monthly'},
    {id:'plan-premium',name:'Premium',price_iqd:100000,billing_period:'monthly'}
  ];
  var PLAN_NAMES={starter:'الأساسية',featured:'المميزة',premium:'الاحترافية'};
  function planName(plan){
    var id=String(plan&&plan.id||'').replace(/^plan-/,'');
    return PLAN_NAMES[id]||String(plan&&plan.name||'خطة إعلان');
  }

  var labelMap={
    clothing:'ملابس وأزياء',perfume:'عطور',electronics:'إلكترونيات وموبايلات',
    restaurant:'مطاعم وكافيهات',beauty:'تجميل وعناية',furniture:'أثاث ومفروشات',
    automotive:'سيارات وخدمات سيارات',retail:'متاجر وتجزئة',services:'خدمات',other:'أخرى'
  };

  function escUrl(value){
    var s=String(value||'').trim();
    if(!/^https?:\/\//i.test(s)) return null;
    return s;
  }

  async function api(path,options){
    var controller=new AbortController();
    var timer=setTimeout(function(){controller.abort();},API_TIMEOUT_MS);
    try{
      var opts=Object.assign({cache:'no-store',credentials:'omit'},options||{});
      opts.signal=controller.signal;
      var r=await fetch(API+path,opts);
      var data=null;
      try{data=await r.json();}catch(_){}
      if(!r.ok||!data||data.ok===false) throw new Error(data&&data.error?data.error:'commercial_request_failed');
      return data;
    }finally{
      clearTimeout(timer);
    }
  }

  function eventId(){return (crypto&&crypto.randomUUID)?crypto.randomUUID():(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
  function trackEvent(metric,entityId,province){
    api('/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      events:[{event_id:eventId(),metric:metric,entity_type:'campaign',entity_id:String(entityId||''),province_slug:String(province||'')||null,value:1}]
    })}).catch(function(){});
  }
  function trackBusiness(metric,entityId,province){
    api('/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      events:[{event_id:eventId(),metric:metric,entity_type:'business',entity_id:String(entityId||''),province_slug:String(province||'')||null,value:1}]
    })}).catch(function(){});
  }

  function categoryName(slug){return CATEGORY_NAMES[slug]||labelMap[slug]||'نشاط تجاري';}
  function makeLogo(ad){
    var box=document.createElement('div');box.className='commercial-ad-logo';
    var url=escUrl(ad.business_logo_url);
    if(url){
      var img=document.createElement('img');img.src=url;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=function(){box.textContent=(ad.business_name||'د').slice(0,1);};box.appendChild(img);
    }else box.textContent=(ad.business_name||'د').slice(0,1);
    return box;
  }
  function adDestination(ad){
    var configured=escUrl(ad&&ad.destination_url);
    if(configured)return configured;
    if(ad&&ad.business_slug){
      return new URL('./business.html?slug='+encodeURIComponent(ad.business_slug),location.href).toString();
    }
    return null;
  }

  function wireAdLink(link,ad,province){
    link.addEventListener('click',function(){
      trackEvent('ad_click',ad.id,province);
    },{passive:true});
  }

  function makeCard(ad,province){
    var card=document.createElement('article');card.className='commercial-ad-card';card.setAttribute('data-commercial-campaign',ad.id);
    var destination=adDestination(ad);
    if(ad.creative_url){
      var media=document.createElement(destination?'a':'div');
      media.className='commercial-ad-media';
      if(destination){
        media.href=destination;
        media.target='_blank';
        media.rel='noopener noreferrer';
        wireAdLink(media,ad,province);
        media.setAttribute('aria-label','فتح الإعلان');
      }
      var img=document.createElement('img');img.src=escUrl(ad.creative_url)||'';img.alt='صورة الإعلان';img.loading='lazy';img.referrerPolicy='no-referrer';
      img.onerror=function(){media.remove();};
      media.appendChild(img);card.appendChild(media);
    }
    var copy=document.createElement('div');copy.className='commercial-ad-copy';
    var title=document.createElement('strong');title.textContent=ad.business_name||'إعلان تجاري';
    var meta=document.createElement('small');meta.textContent=categoryName(ad.business_type)+(ad.target_district?' • '+ad.target_district:'');
    var desc=document.createElement('span');desc.className='commercial-ad-desc';desc.textContent=ad.name||'اكتشف هذا النشاط التجاري داخل دولاري';
    copy.append(title,meta,desc);
    var cta=document.createElement(destination?'a':'span');
    cta.className='commercial-ad-cta';cta.textContent='عرض';
    if(destination){
      cta.href=destination;
      cta.target='_blank';
      cta.rel='noopener noreferrer';
      cta.setAttribute('aria-label','فتح الإعلان');
      wireAdLink(cta,ad,province);
    }
    card.append(makeLogo(ad),copy,cta);
    return card;
  }
  function renderAds(container,ads,province){
    container.replaceChildren();
    if(!ads||!ads.length){
      var empty=document.createElement('div');empty.className='commercial-ad-empty';empty.textContent='لا توجد إعلانات تجارية مميزة في هذه الخانة حالياً.';container.appendChild(empty);return;
    }
    ads.slice(0,3).forEach(function(ad){container.appendChild(makeCard(ad,province));});
    if('IntersectionObserver' in window){
      var observer=new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          if(!entry.isIntersecting)return;
          var id=entry.target.getAttribute('data-commercial-campaign');
          var ad=ads.find(function(item){return String(item.id)===String(id);});
          if(ad){trackEvent('ad_impression',ad.id,province);}
          observer.unobserve(entry.target);
        });
      },{threshold:.35});
      container.querySelectorAll('[data-commercial-campaign]').forEach(function(el){observer.observe(el);});
    }else ads.slice(0,3).forEach(function(ad){trackEvent('ad_impression',ad.id,province);});
  }
  async function loadAdsInto(container,placement,province){
    if(!container)return;
    try{
      var q='?placement='+encodeURIComponent(placement)+'&platform=web';
      if(province)q+='&province='+encodeURIComponent(province);
      var data=await api('/ads'+q);
      renderAds(container,data.ads||[],province);
    }catch(_){
      container.replaceChildren();
      var empty=document.createElement('div');empty.className='commercial-ad-empty';empty.textContent='تعذر تحميل الإعلانات التجارية الآن.';container.appendChild(empty);
    }
  }

  function initWebAds(){
    var section=document.getElementById('commercialAds');
    var list=document.getElementById('commercialWebAdsList');
    if(!section||!list)return;
    var province=document.getElementById('provinceSelect');
    var current=function(){return province&&province.value?province.value:'baghdad';};
    loadAdsInto(list,'home_middle',current());

    var provinceSection=document.getElementById('commercialProvinceAds');
    if(!provinceSection){
      provinceSection=document.createElement('section');
      provinceSection.className='wrap commercial-ad-section';
      provinceSection.id='commercialProvinceAds';
      provinceSection.setAttribute('aria-label','إعلانات المحافظة');
      provinceSection.innerHTML='<div class="commercial-ad-shell"><div class="commercial-ad-kicker"><strong>إعلانات هذه المحافظة</strong><span class="commercial-ad-badge">استهداف محلي</span></div><div class="commercial-ad-list" id="commercialProvinceAdsList"></div></div>';
      section.insertAdjacentElement('afterend',provinceSection);
    }
    var provinceList=document.getElementById('commercialProvinceAdsList');
    loadAdsInto(provinceList,'province_top',current());
    if(province)province.addEventListener('change',function(){
      var value=current();
      loadAdsInto(list,'home_middle',value);
      loadAdsInto(provinceList,'province_top',value);
    });
  }

  function initBusinessDirectory(){
    var root=document.getElementById('businessDirectoryList');
    if(!root)return;
    var province=document.getElementById('businessDirectoryProvince');
    var type=document.getElementById('businessDirectoryType');
    var status=document.getElementById('businessDirectoryStatus');
    var adList=document.getElementById('businessDirectoryAds');
    var names={};
    function render(items){
      root.replaceChildren();
      if(!items.length){
        var empty=document.createElement('div');empty.className='commercial-ad-empty';empty.textContent='لا توجد أنشطة تجارية متاحة حالياً.';root.appendChild(empty);return;
      }
      items.forEach(function(b){
        var card=document.createElement('a');
        card.href='./business.html?slug='+encodeURIComponent(b.slug);
        card.className='business-directory-card';
        card.innerHTML='<div class="business-directory-logo">'+(b.logo_url?'<img src="'+escUrl(b.logo_url)+'" alt="">':String(b.name||'د').slice(0,1))+'</div><div class="business-directory-copy"><strong></strong><small></small><span></span></div><b>عرض</b>';
        card.querySelector('strong').textContent=b.name||'نشاط تجاري';
        card.querySelector('small').textContent=categoryName(b.type)+' • '+String(b.province_slug||'').replace(/-/g,' ');
        card.querySelector('span').textContent=b.district||b.address||'نشاط تجاري داخل دولاري';
        card.addEventListener('click',function(){trackBusiness('business_view',b.id,b.province_slug);},{passive:true});
        root.appendChild(card);
      });
    }
    async function load(){
      var q='?';
      if(province&&province.value)q+='province='+encodeURIComponent(province.value)+'&';
      if(type&&type.value)q+='type='+encodeURIComponent(type.value)+'&';
      status.textContent='جاري تحميل الأنشطة…';
      try{
        var data=await api('/businesses'+q);
        render(data.businesses||[]);
        status.textContent='تم تحديث دليل الأنشطة التجارية.';
        if(adList)loadAdsInto(adList,'business_list',province&&province.value||'baghdad');
      }catch(_){
        root.replaceChildren();
        var empty=document.createElement('div');empty.className='commercial-ad-empty';empty.textContent='تعذر تحميل دليل الأنشطة حالياً.';root.appendChild(empty);
        status.textContent='تعذر الاتصال بدليل الأنشطة.';
      }
    }
    if(province)province.addEventListener('change',load);
    if(type)type.addEventListener('change',load);
    load();
  }

  function fillCategorySelect(select,categories){
    if(!select)return;
    select.replaceChildren();
    var placeholder=document.createElement('option');
    placeholder.value='';
    placeholder.textContent='اختر نوع النشاط';
    placeholder.disabled=true;
    placeholder.selected=true;
    select.appendChild(placeholder);
    categories.forEach(function(item){
      CATEGORY_NAMES[item.slug]=item.name_ar||labelMap[item.slug]||item.slug;
      var opt=document.createElement('option');opt.value=item.slug;opt.textContent=item.name_ar||labelMap[item.slug]||item.slug;select.appendChild(opt);
    });
    if(!categories.length) categories=FALLBACK_CATEGORIES.slice();
  }

  function renderPlans(select,plans){
    if(!select)return;
    select.replaceChildren();
    var placeholder=document.createElement('option');
    placeholder.value='';
    placeholder.textContent='اختر خطة الإعلان';
    placeholder.disabled=true;
    placeholder.selected=true;
    select.appendChild(placeholder);
    (plans||[]).forEach(function(plan){
      var opt=document.createElement('option');
      opt.value=plan.id;
      opt.textContent=planName(plan)+' — '+Number(plan.price_iqd||0).toLocaleString('en-US')+' د.ع / '+(plan.billing_period==='yearly'?'سنة':'شهر');
      select.appendChild(opt);
    });
    if(!select.options.length)select.innerHTML='<option value="">لا توجد خطط متاحة حالياً</option>';
  }

  function renderPlanCards(plans){
    var list=document.getElementById('commercialPlansList');
    if(!list)return;
    list.replaceChildren();
    var items=(plans&&plans.length)?plans:FALLBACK_PLANS;
    items.forEach(function(plan){
      var card=document.createElement('article');
      card.className='commercial-plan-card';
      var head=document.createElement('div');
      head.className='commercial-plan-head';
      var name=document.createElement('strong');
      name.textContent=planName(plan);
      var price=document.createElement('b');
      price.textContent=Number(plan.price_iqd||0).toLocaleString('en-US')+' د.ع / '+(plan.billing_period==='yearly'?'سنة':'شهر');
      head.append(name,price);
      var features=document.createElement('div');
      features.className='commercial-plan-features';
      var planId=String(plan&&plan.id||'').replace(/^plan-/,'');
      var featureMap={
        starter:[
          'يظهر على موقع دولاري + تطبيق دولاري',
          'ظهور حسب المحافظة',
          'عرض اسم النشاط ونوعه',
          'صورة الإعلان',
          'إحصائيات المشاهدات والنقرات'
        ],
        featured:[
          'يظهر على موقع دولاري + تطبيق دولاري',
          'أولوية ظهور أعلى',
          'استهداف المحافظة والمنطقة',
          'ظهور في أكثر من موضع',
          'صورة الإعلان',
          'إحصائيات متقدمة للمشاهدات والنقرات'
        ],
        premium:[
          'يظهر على موقع دولاري + تطبيق دولاري',
          'أولوية ظهور قصوى',
          'استهداف دقيق للمحافظة والمنطقة',
          'ظهور في أبرز مواضع الإعلانات',
          'صورة إعلان مميزة',
          'تقارير متقدمة للحملة',
          'أولوية بالتفعيل والإدارة'
        ]
      };
      var apiFeatures=Array.isArray(plan.features)?plan.features.filter(function(item){return String(item||'').trim();}):[];
      (apiFeatures.length?apiFeatures:(featureMap[planId]||featureMap.starter)).forEach(function(text){
        var feature=document.createElement('span');
        feature.textContent=text;
        features.appendChild(feature);
      });
      var note=document.createElement('small');
      note.textContent='الدفع والتفعيل يتمان يدوياً عبر واتساب بعد مراجعة الطلب.';
      card.append(head,features,note);
      list.appendChild(card);
    });
  }

  async function initPlans(){
    var select=document.getElementById('commercialJoinPlan');
    renderPlanCards(FALLBACK_PLANS);
    if(select)renderPlans(select,FALLBACK_PLANS);
    try{
      var data=await api('/plans');
      var plans=(data.plans&&data.plans.length)?data.plans:FALLBACK_PLANS;
      renderPlanCards(plans);
      if(select)renderPlans(select,plans);
    }catch(_){
      renderPlanCards(FALLBACK_PLANS);
      if(select)renderPlans(select,FALLBACK_PLANS);
    }
  }

  async function initJoinForm(){
    var form=document.getElementById('commercialJoinForm');if(!form)return;
    if(form.dataset.joinBound==='1')return;
    form.dataset.joinBound='1';
    var typeSelect=document.getElementById('commercialJoinType'),province=document.getElementById('commercialJoinProvince'),planSelect=document.getElementById('commercialJoinPlan'),status=document.getElementById('commercialJoinStatus'),button=form.querySelector('button[type=submit]');
    
    fillCategorySelect(typeSelect,FALLBACK_CATEGORIES);
    
    var provinceSource=document.getElementById('provinceSelect');
    if(provinceSource&&province){
      function syncJoinProvinces(){
        var current=provinceSource.value||'baghdad';
        province.replaceChildren();
        Array.prototype.slice.call(provinceSource.options).forEach(function(opt){province.appendChild(opt.cloneNode(true));});
        if(province.options.length)province.value=Array.prototype.some.call(province.options,function(opt){return opt.value===current;})?current:province.options[0].value;
      }
      syncJoinProvinces();
      provinceSource.addEventListener('change',function(){province.value=provinceSource.value;});
      if('MutationObserver' in window){
        var po=new MutationObserver(syncJoinProvinces);
        po.observe(provinceSource,{childList:true});
      }
    }
    
    form.addEventListener('submit',async function(e){
      e.preventDefault();
      if(!form.checkValidity()){
        form.reportValidity();
        status.textContent='كمّل الحقول المطلوبة قبل إرسال الطلب.';
        return;
      }
      status.textContent='جارٍ إرسال الطلب…';button.disabled=true;
      var fd=new FormData(form);
      var payload={
        name:String(fd.get('name')||'').trim(),
        type:String(fd.get('type')||'').trim(),
        province_slug:String(fd.get('province_slug')||'').trim(),
        district:String(fd.get('district')||'').trim(),
        address:String(fd.get('address')||'').trim(),
        phone:String(fd.get('phone')||'').trim(),
        whatsapp:String(fd.get('whatsapp')||'').trim(),
        requested_plan_id:String(fd.get('requested_plan_id')||'').trim(),
        contact_name:String(fd.get('contact_name')||'').trim()
      };
      try{
        var result=await api('/businesses/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        if(!result||result.status!=='pending')throw new Error('join_request_not_pending');
        status.replaceChildren();
        status.appendChild(document.createTextNode('تم إرسال طلبك، بانتظار المراجعة. رقم الطلب: ' + String(result.order_id || result.request_id || '—') + ' '));
        if(result.order_id){
          var follow=document.createElement('a');
          follow.href='./order.html?order='+encodeURIComponent(result.order_id);
          follow.textContent='متابعة الطلب';
          follow.style.marginInlineStart='6px';
          follow.style.fontWeight='800';
          status.appendChild(follow);
        }
        form.reset();
        if(provinceSource)province.value=provinceSource.value;
        if(window.dolaryTrack)window.dolaryTrack('commercial_join_submitted',{business_type:payload.type});
      }catch(err){
        var messageMap={
          duplicate_pending_request:'عندك طلب قيد المراجعة بنفس رقم واتساب. انتظر المراجعة قبل إرسال طلب جديد.',
          plan_unavailable:'خطة الإعلان المختارة غير متاحة حالياً.',
          invalid_business_type:'نوع النشاط غير صحيح.',
          missing_required_fields:'تأكد من تعبئة الحقول المطلوبة.'
        };
        status.textContent=messageMap[err.message]||'تعذر إرسال الطلب حالياً. تأكد من البيانات وحاول مرة ثانية.';
      }finally{button.disabled=false;}
    });
    
    try{
      var cfg=await api('/config');
      fillCategorySelect(typeSelect,(cfg.business_categories&&cfg.business_categories.length)?cfg.business_categories:FALLBACK_CATEGORIES);
    }catch(_){
      fillCategorySelect(typeSelect,FALLBACK_CATEGORIES);
    }
  }

  function makePwaSlot(beforeId,id,placement){
    var before=document.getElementById(beforeId);
    if(!before||document.getElementById(id))return null;
    var wrap=document.createElement('section');wrap.className='commercial-ad-section';wrap.id=id;
    wrap.innerHTML='<div class="commercial-ad-shell"><div class="commercial-ad-kicker"><strong>إعلانات محلية</strong><span class="commercial-ad-badge">إعلان مباشر</span></div><div class="commercial-ad-list"></div></div>';
    before.parentNode.insertBefore(wrap,before);
    loadAdsInto(wrap.querySelector('.commercial-ad-list'),placement,(document.getElementById('pwaProvinceSelect')||{}).value||'baghdad');
    return wrap;
  }

  function initPwaAds(){
    if(!document.getElementById('pwaApp'))return;
    var home=makePwaSlot('pwaAdHome','pwaCommercialAdHome','home_middle');
    var fav=makePwaSlot('pwaAdFavorites','pwaCommercialAdFavorites','favorites');
    var select=document.getElementById('pwaProvinceSelect');
    if(select){
      select.addEventListener('change',function(){
        var province=select.value||'baghdad';
        if(home)loadAdsInto(home.querySelector('.commercial-ad-list'),'home_middle',province);
        if(fav)loadAdsInto(fav.querySelector('.commercial-ad-list'),'favorites',province);
      });
    }
  }

  function boot(){
    initWebAds();initJoinForm();initPlans();initBusinessDirectory();
    if(document.getElementById('pwaApp'))initPwaAds();
    else{
      var observer=new MutationObserver(function(){
        if(document.getElementById('pwaApp')){initPwaAds();observer.disconnect();}
      });
      observer.observe(document.body||document.documentElement,{childList:true,subtree:true});
      setTimeout(function(){observer.disconnect();},10000);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();