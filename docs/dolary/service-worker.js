'use strict';
const CACHE_NAME = "dolary-pwa-brand-35";
const APP_SHELL = './';
const DOLARY_PUSH_API_ORIGIN = 'https://dolary.aehmnazar-1234533.workers.dev';
const NOTIFICATION_IMAGE_PATH = /^\/api\/admin\/notification-image\/[a-f0-9-]{36}\.(jpg|png|webp)$/i;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(new Request(APP_SHELL, { cache: 'reload' }));
    await cache.add(new Request('./manifest.webmanifest?v=launch-5', { cache: 'reload' }));
    await cache.add(new Request('./pwa-app.css?v=29', { cache: 'reload' }));
    await cache.add(new Request('./pwa-app.js?v=70', { cache: 'reload' }));
    await cache.add(new Request('./calculator.js?v=4', { cache: 'reload' }));
    await cache.add(new Request('./pwa-push-config.js?v=3', { cache: 'reload' }));
    await cache.add(new Request('./pwa-push.js?v=12', { cache: 'reload' }));
    await cache.add(new Request('./dolary-config.js?v=1', { cache: 'reload' }));
    await cache.add(new Request('./privacy_policy.html', { cache: 'reload' }));
    await cache.add(new Request('./branding/dolary-master.svg?v=brand', { cache: 'reload' }));
    await cache.add(new Request('./pwa-icon-192.png?v=brand-2', { cache: 'reload' }));
    await cache.add(new Request('./pwa-icon-512.png?v=brand-2', { cache: 'reload' }));
    await self.skipWaiting();
    await cache.add(new Request('./branding/dolary-visual.png?v=brand', { cache: 'reload' }));
    await cache.add(new Request('./dolary-512.webp?v=brand-20', { cache: 'reload' }));
    await cache.add(new Request('./dolary-notification.png', { cache: 'reload' }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('dolary-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    const cachedShellPromise = caches.match(request).then(hit => hit || caches.match(APP_SHELL));
    const refreshPromise = fetch(request, { cache: 'no-store' }).then(response => {
      if (response && response.ok) {
        return caches.open(CACHE_NAME).then(cache => {
          cache.put(APP_SHELL, response.clone()).catch(() => {});
          return response;
        });
      }
      return response;
    });

    event.respondWith((async () => {
      const cached = await cachedShellPromise;
      if (cached) return cached;
      try {
        return await refreshPromise;
      } catch (_) {
        return Response.error();
      }
    })());

    event.waitUntil(refreshPromise.catch(() => {}));
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request, { cache: 'no-store' });
      if (response && response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (_) {
      return cached || Response.error();
    }
  })());
});

// Keep all existing push/history logic below unchanged.
function openPushDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('dolary-push-history', 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('processed')) db.createObjectStore('processed', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function claimPushId(id) {
  if (!id) return false;
  const db = await openPushDb(); let claimed = false;
  await new Promise((resolve) => { try {
    const tx = db.transaction('processed', 'readwrite');
    tx.objectStore('processed').add({ id: String(id), at: Date.now() });
    tx.oncomplete = () => { claimed = true; resolve(); }; tx.onerror = () => resolve(); tx.onabort = () => resolve();
  } catch (_) { resolve(); }});
  if (claimed) { try { await new Promise((resolve) => {
    const cleanup = db.transaction('processed', 'readwrite'), store = cleanup.objectStore('processed'), getAll = store.getAll();
    getAll.onsuccess = () => { const rows = (getAll.result || []).sort((a,b)=>(b.at||0)-(a.at||0)); for(let i=200;i<rows.length;i++) store.delete(rows[i].id); };
    cleanup.oncomplete=()=>resolve(); cleanup.onerror=()=>resolve(); cleanup.onabort=()=>resolve();
  }); } catch (_) {}}
  db.close(); return claimed;
}
async function setSystemBadge(count) {
  try { const registration=self.registration; if(typeof registration.setAppBadge==='function'){ if(count>0) await registration.setAppBadge(count); else if(typeof registration.clearAppBadge==='function') await registration.clearAppBadge(); } } catch (_) {}
}
async function changeBadgeCount(delta) {
  return new Promise((resolve) => {
    const request=indexedDB.open('dolary-push-history',2);
    request.onupgradeneeded=()=>{ const db=request.result; if(!db.objectStoreNames.contains('events'))db.createObjectStore('events',{keyPath:'id'}); if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta',{keyPath:'key'}); };
    request.onsuccess=()=>{ const db=request.result; try { const tx=db.transaction('meta','readwrite'),store=tx.objectStore('meta'),get=store.get('unread');
      get.onsuccess=()=>{ const current=Math.max(0,Number(get.result&&get.result.value)||0),next=Math.max(0,current+delta); store.put({key:'unread',value:next}); tx.oncomplete=()=>{db.close();setSystemBadge(next).finally(()=>resolve(next));}; };
      get.onerror=()=>{db.close();resolve(0)}; tx.onerror=()=>{db.close();resolve(0)};
    } catch(_){db.close();resolve(0)} }; request.onerror=()=>resolve(0);
  });
}
function storePushHistory(record) {
  return new Promise((resolve,reject)=>{ const request=indexedDB.open('dolary-push-history',2);
    request.onupgradeneeded=()=>{ if(!request.result.objectStoreNames.contains('events'))request.result.createObjectStore('events',{keyPath:'id'}); if(!request.result.objectStoreNames.contains('meta'))request.result.createObjectStore('meta',{keyPath:'key'}); };
    request.onsuccess=()=>{ const db=request.result; try { const tx=db.transaction('events','readwrite'); tx.objectStore('events').put(record); tx.oncomplete=()=>{db.close();resolve()}; tx.onerror=()=>{db.close();reject(tx.error)}; } catch(e){db.close();reject(e)} };
    request.onerror=()=>reject(request.error);
  });
}
self.addEventListener('push',event=>{ event.waitUntil((async()=>{ let data={}; try{data=event.data?event.data.json():{}}catch(_){data={title:'دولاري',body:event.data?event.data.text():'لديك تنبيه جديد.'}};
  const title=data.title||'دولاري';
  let broadcastId=String(data.broadcastId||data.notificationId||data.id||'').trim();
  if(!broadcastId) broadcastId='push-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
  let alreadySeen=false;
  try{alreadySeen=!(await claimPushId(broadcastId));}catch(_){alreadySeen=false;}
  if(alreadySeen)return;
  const options={body:data.body||'لديك تنبيه جديد من دولاري.',icon:'./branding/dolary-master.svg?v=brand',badge:'./dolary-notification.png',tag:broadcastId,renotify:false,data:{url:data.url||new URL('./?pwa-notifications=1#pwa-notifications',self.location.href).href}};
  const rawImageUrl=typeof data.imageUrl==='string'?data.imageUrl.trim():'';
  let imageUrl='';
  if(rawImageUrl){try{const candidate=new URL(rawImageUrl,self.location.href);const trustedOrigin=candidate.origin===self.location.origin||candidate.origin===DOLARY_PUSH_API_ORIGIN;if((candidate.protocol==='https:'||candidate.protocol==='http:')&&trustedOrigin&&NOTIFICATION_IMAGE_PATH.test(candidate.pathname))imageUrl=candidate.href}catch(_){}}
  if(imageUrl)options.image=imageUrl;
  const record={id:broadcastId,title:String(data.title||title),body:String(data.body||'لديك تنبيه جديد من دولاري.'),province:data.province?String(data.province):'',rate:Number.isFinite(Number(data.rate))?Number(data.rate):null,message:String(data.message||data.body||'تنبيه جديد من دولاري'),at:String(data.at||new Date().toISOString()),url:options.data.url,imageUrl:imageUrl};
  try{await self.registration.showNotification(title,options);}catch(_){if(options.image){try{const fallback={...options};delete fallback.image;await self.registration.showNotification(title,fallback)}catch(__){return}}else{return}}
  try{await changeBadgeCount(1);}catch(_){}
  try{await storePushHistory(record);}catch(_){}
  try{const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of clients)client.postMessage({type:'DOLARY_PUSH_RECEIVED',record})}catch(_){} })() )});
self.addEventListener('message',event=>{if(event.data&&event.data.type==='DOLARY_MARK_ALL_READ'){event.waitUntil((async()=>{const count=await changeBadgeCount(-999999),clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of clients)client.postMessage({type:'DOLARY_BADGE_CHANGED',count})})())}});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const nextUnread=await changeBadgeCount(-1),windowsForBadge=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windowsForBadge)client.postMessage({type:'DOLARY_BADGE_CHANGED',count:nextUnread});let target=new URL('./?pwa-notifications=1#pwa-notifications',self.location.href).href;try{const requested=event.notification.data&&event.notification.data.url;if(requested){const candidate=new URL(requested,self.location.href);if(candidate.origin===self.location.origin)target=candidate.href}}catch(_){} const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows){if('focus'in client){await client.focus();if('navigate'in client)await client.navigate(target);return}}if(self.clients.openWindow)await self.clients.openWindow(target)})())});
