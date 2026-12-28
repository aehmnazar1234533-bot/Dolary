/* Dolary Android Commercial Ads
 * Display layer only. Network loading stays in MainActivity.
 */
(function(){
  'use strict';

  var HOME_SLOT='commercialAndroidHomeAdSlot';
  var FAVORITES_SLOT='commercialAndroidFavoritesAdSlot';
  var seenBySlot={};

  function slot(id){ return document.getElementById(id); }

  function safeText(value){
    return String(value==null?'':value).trim();
  }

  function safeUrl(value){
    var url=safeText(value);
    return /^https?:\/\//i.test(url) ? url : '';
  }

  function track(ad,metric,province){
    try{
      if(window.AndroidBridge && typeof window.AndroidBridge.trackCommercialAdEvent==='function'){
        window.AndroidBridge.trackCommercialAdEvent(
          safeText(ad&&ad.id),
          metric,
          safeText(province)||'baghdad'
        );
      }
    }catch(_){}
  }

  function open(ad,province){
    var destination=safeUrl(ad&&ad.destination_url);
    if(!destination && ad&&ad.business_slug){
      destination='https://aehamtech.top/dolary/business.html?slug='+encodeURIComponent(ad.business_slug);
    }
    if(!destination)return;
    track(ad,'ad_click',province);
    try{
      if(window.AndroidBridge && typeof window.AndroidBridge.openCommercialAd==='function'){
        window.AndroidBridge.openCommercialAd(destination);
        return;
      }
      window.open(destination,'_blank','noopener,noreferrer');
    }catch(_){}
  }

  function observeImpression(container,ad,province){
    var key=safeText(ad&&ad.id);
    if(!key)return;
    seenBySlot[container.id]=seenBySlot[container.id]||{};
    if(seenBySlot[container.id][key])return;

    function mark(){
      if(seenBySlot[container.id][key])return;
      seenBySlot[container.id][key]=true;
      track(ad,'ad_impression',province);
    }

    if('IntersectionObserver' in window){
      var observer=new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          if(entry.isIntersecting && entry.intersectionRatio>=0.35){
            observer.disconnect();
            mark();
          }
        });
      },{threshold:[0.35]});
      observer.observe(container);
      return;
    }
    mark();
  }

  function setLoading(placement,loading){
    var container=placement==='favorites'?slot(FAVORITES_SLOT):slot(HOME_SLOT);
    if(!container)return;
    container.classList.toggle('is-loading',!!loading);
    if(loading){
      container.dataset.state='loading';
      container.innerHTML=
        '<div class="commercial-android-ad-shell commercial-android-ad-skeleton" aria-hidden="true">'+
          '<div class="commercial-android-ad-skeleton-bar"></div>'+
          '<div class="commercial-android-ad-skeleton-bar"></div>'+
        '</div>';
    }
  }

  function renderOne(container,ad,province){
    var shell=document.createElement('div');
    shell.className='commercial-android-ad-shell';

    var head=document.createElement('div');
    head.className='commercial-android-ad-head';

    var headMain=document.createElement('div');
    headMain.className='commercial-android-ad-head-main';

    var dot=document.createElement('span');
    dot.className='commercial-android-ad-dot';

    var title=document.createElement('strong');
    title.textContent='إعلان تجاري';

    var badge=document.createElement('span');
    badge.className='commercial-android-ad-badge';
    badge.textContent='داخل التطبيق';

    headMain.append(dot,title);
    head.append(headMain,badge);

    var card=document.createElement('a');
    card.className='commercial-android-ad-card';
    card.href='#';
    card.addEventListener('click',function(event){
      event.preventDefault();
      open(ad,province);
    });

    if(safeUrl(ad&&ad.creative_url)){
      var media=document.createElement('div');
      media.className='commercial-android-ad-media';

      var img=document.createElement('img');
      img.src=safeUrl(ad.creative_url);
      img.alt='إعلان '+(safeText(ad&&ad.business_name)||'تجاري');
      img.loading='lazy';
      img.referrerPolicy='no-referrer';
      img.addEventListener('error',function(){
        media.remove();
      },{once:true});

      media.appendChild(img);
      card.appendChild(media);
    }

    var body=document.createElement('div');
    body.className='commercial-android-ad-body';

    var logo=document.createElement('div');
    logo.className='commercial-android-ad-logo';
    logo.textContent=(safeText(ad&&ad.business_name)||'د').slice(0,1);

    var copy=document.createElement('div');
    copy.className='commercial-android-ad-copy';

    var businessName=document.createElement('strong');
    businessName.textContent=safeText(ad&&ad.business_name)||'إعلان تجاري';

    var businessType=document.createElement('small');
    businessType.textContent=safeText(ad&&ad.business_type)||'نشاط تجاري';

    var description=document.createElement('span');
    description.textContent=safeText(ad&&ad.name)||'اكتشف هذا الإعلان داخل دولاري';

    copy.append(businessName,businessType,description);

    var cta=document.createElement('span');
    cta.className='commercial-android-ad-cta';
    cta.textContent='عرض';

    body.append(logo,copy,cta);
    card.appendChild(body);

    shell.append(head,card);
    container.appendChild(shell);

    observeImpression(container,ad,province);
  }

  function setData(placement,payload){
    var container=placement==='favorites'?slot(FAVORITES_SLOT):slot(HOME_SLOT);
    if(!container)return;

    container.classList.remove('is-loading');
    container.replaceChildren();

    var data=payload;
    if(typeof payload==='string'){
      try{ data=JSON.parse(payload); }catch(_){ data=null; }
    }

    var ads=data&&Array.isArray(data.ads)?data.ads:[];
    var province=safeText(data&&data.province)||'baghdad';
    var unique={};
    var selected=[];

    ads.forEach(function(ad){
      var id=safeText(ad&&ad.id);
      if(!id||unique[id])return;
      unique[id]=true;
      selected.push(ad);
    });

    /* One commercial creative per slot. Ranking is owned by the backend. */
    selected=selected.slice(0,1);

    if(!selected.length){
      container.dataset.state='hidden';
      container.style.display='none';
      return;
    }

    container.dataset.state='ready';
    container.style.display='block';
    selected.forEach(function(ad){ renderOne(container,ad,province); });
  }

  function clear(placement){
    var container=placement==='favorites'?slot(FAVORITES_SLOT):slot(HOME_SLOT);
    if(!container)return;
    container.classList.remove('is-loading');
    container.dataset.state='hidden';
    container.replaceChildren();
    container.style.display='none';
  }

  function init(){
    [slot(HOME_SLOT),slot(FAVORITES_SLOT)].forEach(function(container){
      if(container){
        container.dataset.state=container.dataset.state||'hidden';
        container.style.display='none';
      }
    });

    var province=document.getElementById('provinceSelect');
    if(province && province.dataset.commercialAdsBound!=='1'){
      province.dataset.commercialAdsBound='1';
      province.addEventListener('change',function(){
        try{
          if(window.AndroidBridge && typeof window.AndroidBridge.reloadCommercialAds==='function'){
            window.AndroidBridge.reloadCommercialAds();
          }
        }catch(_){}
      });
    }

    return true;
  }

  window.DolaryCommercialAds={
    init:init,
    setLoading:setLoading,
    setData:setData,
    clear:clear
  };

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',init,{once:true});
  }else{
    init();
  }
})();
