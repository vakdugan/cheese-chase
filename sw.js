// Saves the whole game on the device, then always plays from the saved copy.
// Changed the game? Raise the number so devices fetch the new version.
const CACHE='cheese-chase-29',FILES=['./','./index.html','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('cheese-chase-')&&n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||/\/(3d\/|backup\/|privacy|version\.txt)/.test(e.request.url))return; // the 3D trial never touches the saved copy of the game
  const saved=()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'));
  if(e.request.mode==='navigate'){ // newest game when online, saved copy when offline or slow
    const fresh=fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const k=r.clone();caches.open(CACHE).then(c=>c.put('./index.html',k))}return r});
    e.respondWith(Promise.race([fresh,new Promise((_,no)=>setTimeout(no,4000))]).catch(saved));return}
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)))});
