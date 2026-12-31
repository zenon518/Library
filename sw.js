/* Static application shell only. No media, credentials, or IndexedDB changes. */
const CACHE='library-shell-v1.1';
const base=new URL('./',self.location.href);
const hashes={
 "./": "83fbccd416a742415093e00c13c2a1d2b0846628189b23202d9d9664e221e92d",
 "./index.html": "83fbccd416a742415093e00c13c2a1d2b0846628189b23202d9d9664e221e92d",
 "./app.js": "1ceec88d1c4e949ea7e571bde53fb58049f77e0718c786a20463539448ad0527",
 "./crypto.js": "da90df7724e00ffce99a0ffc007006b872df7ad3c89604b92439fa0c511fa5f7",
 "./db.js": "b3d1021ba0bb79d8d889b36515e4e745014c5e271f185f9f276f8123b8bcebd0",
 "./style.css": "3c57fb3b89848073b7007d8abfe67ab3f44bf7b1d251a0704ca8a4e6d25f7199",
 "./manifest.webmanifest": "b171e8324aed5e3510af6e181ea844d6519beec82c96c301053722bab1413d71",
 "./icon-192.png": "a24f04d1e7a63af6d7613a50363c3ebe1ce336fd0a3536763d4dbf654a40ef21",
 "./icon-512.png": "a9b7f28da4d46155fcbc1676870574c49a8a93ec8379c861e79c0fc174ebb5fb"
};
const urls=Object.keys(hashes).map(x=>new URL(x,base).href);
const hex=buffer=>Array.from(new Uint8Array(buffer),x=>x.toString(16).padStart(2,'0')).join('');
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(CACHE);
 // Only during installation: fresh static assets, not user data.
 await c.addAll(urls.map(u=>new Request(u,{cache:'reload',credentials:'omit'})));
 // Refuse activation if hosting/CDN delivered any mismatched asset.
 for(const [path,expected] of Object.entries(hashes)){
  const response=await c.match(new URL(path,base).href);
  if(!response||hex(await crypto.subtle.digest('SHA-256',await response.arrayBuffer()))!==expected)throw Error('Incomplete application update');
 }
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const u=e.request.url;
 if(e.request.method!=='GET'||!urls.includes(u)){e.respondWith(new Response('Unavailable',{status:403}));return}
 e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(u)||new Response('Offline shell unavailable',{status:503})})());
});
