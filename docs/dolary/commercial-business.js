(function(){
'use strict';
var API='https://dolary.aehmnazar-1234533.workers.dev/api/v1';
var labels={clothing:'ملابس وأزياء',perfume:'عطور',electronics:'إلكترونيات وموبايلات',restaurant:'مطاعم وكافيهات',beauty:'تجميل وعناية',furniture:'أثاث ومفروشات',automotive:'سيارات وخدمات سيارات',retail:'متاجر وتجزئة',services:'خدمات',other:'أخرى'};
function escUrl(v){var s=String(v||'').trim();return /^https?:\/\//i.test(s)?s:null;}
function api(path){return fetch(API+path,{cache:'no-store',credentials:'omit'}).then(function(r){return r.json().then(function(d){if(!r.ok||!d||d.ok===false)throw new Error(d&&d.error||'request_failed');return d;});});}
function loadBusinessDetailAd(b){
 var host=document.getElementById('businessCard');if(!host)return;
 var section=document.createElement('section');section.className='commercial-ad-section';section.setAttribute('aria-label','إعلان تجاري داخل صفحة النشاط');
 section.innerHTML='<div class="commercial-ad-shell"><div class="commercial-ad-kicker"><strong>إعلان تجاري</strong><span class="commercial-ad-badge">داخل صفحة النشاط</span></div><div class="commercial-ad-list"></div></div>';
 host.parentNode.insertBefore(section,host);
 fetch(API+'/ads?placement=business_detail&platform=web&province='+encodeURIComponent(b.province_slug||''),{cache:'no-store',credentials:'omit'}).then(function(r){return r.json();}).then(function(d){
   var list=section.querySelector('.commercial-ad-list'),ads=(d&&d.ads||[]).slice(0,2);
   if(!ads.length){section.remove();return;}
   ads.forEach(function(ad){
     var card=document.createElement('article');card.className='commercial-ad-card';
     if(ad.creative_url){var media=document.createElement('div');media.className='commercial-ad-media';var img=document.createElement('img');img.src=escUrl(ad.creative_url)||'';img.alt='صورة الإعلان';img.loading='lazy';media.appendChild(img);card.appendChild(media);}
     var copy=document.createElement('div');copy.className='commercial-ad-copy';var title=document.createElement('strong');title.textContent=ad.business_name||'إعلان تجاري';var meta=document.createElement('small');meta.textContent=(labels[ad.business_type]||'نشاط تجاري')+(ad.target_district?' • '+ad.target_district:'');var desc=document.createElement('span');desc.className='commercial-ad-desc';desc.textContent=ad.name||'اكتشف هذا الإعلان داخل دولاري';copy.append(title,meta,desc);
     var cta=document.createElement('span');cta.className='commercial-ad-cta';cta.textContent='عرض';card.append(copy,cta);
     card.addEventListener('click',function(){trackAd('ad_click',ad,b.province_slug);if(ad.business_slug)location.href='./business.html?slug='+encodeURIComponent(ad.business_slug);},{passive:true});
     list.appendChild(card);trackAd('ad_impression',ad,b.province_slug);
   });
 }).catch(function(){section.remove();});
}
function eventId(){return (crypto&&crypto.randomUUID)?crypto.randomUUID():(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
function trackAd(metric,ad,province){fetch(API+'/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({events:[{event_id:eventId(),metric:metric,entity_type:'campaign',entity_id:String(ad.id||''),province_slug:String(province||'')||null,value:1}]})}).catch(function(){});}
function track(metric,business){fetch(API+'/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({events:[{event_id:eventId(),metric:metric,entity_type:'business',entity_id:String(business.id||''),province_slug:String(business.province_slug||'')||null,value:1}]})}).catch(function(){});}
function render(b){
 var card=document.getElementById('businessCard');if(!card)return;
 card.replaceChildren();
 var head=document.createElement('div');head.className='biz-head';
 var logo=document.createElement('div');logo.className='biz-logo';var url=escUrl(b.logo_url);
 if(url){var img=document.createElement('img');img.src=url;img.alt='';img.onerror=function(){logo.textContent=(b.name||'د').slice(0,1);};logo.appendChild(img);}else logo.textContent=(b.name||'د').slice(0,1);
 var copy=document.createElement('div');copy.className='biz-copy';
 var h=document.createElement('h1');h.textContent=b.name||'نشاط تجاري';
 var p=document.createElement('p');p.textContent=(labels[b.type]||'نشاط تجاري')+' • '+String(b.province_slug||'').replace(/-/g,' ');
 copy.append(h,p);
 if(b.verified){var badge=document.createElement('span');badge.className='biz-badge';badge.textContent='نشاط موثّق';copy.appendChild(badge);}
 head.append(logo,copy);
 card.appendChild(head);
 if(b.description){var desc=document.createElement('div');desc.className='biz-description';desc.textContent=b.description;card.appendChild(desc);}
 var info=document.createElement('div');info.className='biz-info';
 [['المحافظة',b.province_slug],['القضاء / المنطقة',b.district],['العنوان',b.address]].forEach(function(pair){if(!pair[1])return;var box=document.createElement('div'),sm=document.createElement('small'),st=document.createElement('strong');sm.textContent=pair[0];st.textContent=pair[1];box.append(sm,st);info.appendChild(box);});
 card.appendChild(info);
 var actions=document.createElement('div');actions.className='biz-actions';
 if(b.phone){var a=document.createElement('a');a.className='biz-action primary';a.href='tel:'+encodeURIComponent(b.phone);a.textContent='اتصال';a.addEventListener('click',function(){track('phone_click',b);},{passive:true});actions.appendChild(a);}
 if(b.whatsapp){var w=document.createElement('a');w.className='biz-action';w.target='_blank';w.rel='noopener noreferrer';w.href='https://wa.me/'+String(b.whatsapp).replace(/[^0-9+]/g,'').replace(/^\+/,'');w.textContent='واتساب';w.addEventListener('click',function(){track('whatsapp_click',b);},{passive:true});actions.appendChild(w);}
 if(actions.children.length)card.appendChild(actions);
 var note=document.createElement('div');note.className='biz-note';note.textContent='الإعلان التجاري مستقل عن بيانات أسعار الدولار المعروضة في دولاري.';card.appendChild(note);
 track('business_view',b);
 loadBusinessDetailAd(b);
}
var slug=new URLSearchParams(location.search).get('slug');
if(!slug){document.getElementById('businessCard').innerHTML='<div class="biz-status">لم يتم تحديد النشاط التجاري.</div>';return;}
api('/businesses/'+encodeURIComponent(slug)).then(function(d){render(d.business);}).catch(function(){document.getElementById('businessCard').innerHTML='<div class="biz-status">تعذر تحميل بيانات النشاط حالياً.</div>';});
})();