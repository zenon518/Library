/* The service worker serves only a fixed, local application shell. No media or credentials. */
const CACHE='library-shell-v1';
const base=new URL('./',self.location.href);
const urls=['./','./index.html','./app.js','./crypto.js','./db.js','./style.css','./manifest.webmanifest','./icon-192.png','./icon-512.png'].map(x=>new URL(x,base).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(urls)})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const u=e.request.url;
 if(e.request.method!=='GET'||!urls.includes(u)){e.respondWith(new Response('Unavailable',{status:403}));return}
 e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(u)||new Response('Offline shell unavailable',{status:503})})());
});
