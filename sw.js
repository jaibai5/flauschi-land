/* Service Worker: macht die Testseite offline nutzbar (Tablet ohne WLAN).
   tools/build.mjs setzt SW ein: { version, cache, core: [...], extra: [...] }.
   - Seiten (index.html): zuerst aus dem Netz (höchstens 3 s), sonst aus dem Speicher.
     So kommt ein Update sofort an, und ohne Netz startet die App trotzdem.
   - Alles andere (Symbole, vendor/, assets/welt.bin): aus dem Speicher, sonst aus dem Netz und dann gespeichert.
   - Musik (musik/*.mp3): eigener Speicher SW.mcache (flm-…, überlebt Versionswechsel), siehe music().
   Der Spielstand liegt in localStorage und wird hier nie angefasst. */
'use strict';
const SW = {"version":"0.11.0","cache":"fl-0.11.0-6e674d7374","core":["./","index.html","manifest.webmanifest","icons/icon.svg","icons/icon-192.png","icons/icon-512.png","assets/welt.bin","vendor/three-0.187.0/three.module.js","vendor/three-0.187.0/three.core.js"],"extra":[],"music":["musik/karte-fc7828cf.mp3","musik/land01-e10fb3f8.mp3","musik/land02-e33e2b30.mp3","musik/land03-4fd0366a.mp3","musik/land04-d03ee79c.mp3","musik/land05-05b25c89.mp3","musik/land06-c33e8611.mp3","musik/land07-19d6afd0.mp3","musik/land08-82e89605.mp3","musik/land09-2a0d0b00.mp3","musik/boss-7ca8d0a3.mp3"],"mcache":"flm-musik-v1"};

self.addEventListener('install', e => {
  // core muss vollständig ankommen; extra (große Bibliotheken) nur versuchen
  e.waitUntil(caches.open(SW.cache).then(c => c.addAll(SW.core).then(() =>
    Promise.all(SW.extra.map(u => c.add(u).catch(() => {}))))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.indexOf('fl-') === 0 && k !== SW.cache).map(k => caches.delete(k))))
    .then(() => caches.open(SW.mcache)).then(c => c.keys().then(ks => Promise.all(ks.filter(q => !SW.music.some(f => new URL(q.url).pathname.endsWith('/' + f))).map(q => c.delete(q)))))
    .then(() => self.clients.claim()));
});

// Musik: eigener Speicher (SW.mcache), der Versionswechsel überlebt (26 MB nicht bei jedem Update neu laden).
// Erst beim ersten Abspielen geladen (ganze Datei), danach offline. Browser fragen Audio in Teilen an (Range): Teil aus der ganzen Datei schneiden.
async function music(req, url) {
  const c = await caches.open(SW.mcache), key = url.pathname;
  let full = await c.match(key);
  if (!full) {
    try { const r = await fetch(key, { cache: 'no-store' }); if (!r.ok || r.status !== 200) return r; await c.put(key, r.clone()); full = r; }
    catch (err) { return new Response('', { status: 504 }); }
  }
  const range = req.headers.get('range'); if (!range) return full;
  const buf = await full.arrayBuffer(), n = buf.byteLength, m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let a = m[1] ? +m[1] : 0, b = m[2] ? +m[2] : n - 1; if (!m[1] && m[2]) { a = Math.max(0, n - +m[2]); b = n - 1; }
  b = Math.min(b, n - 1); if (a > b) return new Response('', { status: 416, headers: { 'Content-Range': 'bytes */' + n } });
  return new Response(buf.slice(a, b + 1), { status: 206, headers: { 'Content-Type': 'audio/mpeg', 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': String(b - a + 1), 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('message', e => {
  if (e.data === 'version' && e.source) e.source.postMessage({ sw: SW.version, cache: SW.cache });
});

function fromNet(req, ms) {
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('timeout')), ms);
    fetch(req).then(r => { clearTimeout(t); ok(r); }, err => { clearTimeout(t); no(err); });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (/\/musik\/[^/]+\.mp3$/.test(url.pathname)) { e.respondWith(music(req, url)); return; }
  if (req.mode === 'navigate') {
    // Demo-Schalter (?demo=…) und andere Parameter: gleiche Seite aus dem Speicher
    e.respondWith(fromNet(req, 3000).then(r => {
      if (r && r.ok) { const copy = r.clone(); caches.open(SW.cache).then(c => c.put(url.pathname, copy)); }
      return r;
    }).catch(() => caches.open(SW.cache).then(c => c.match(url.pathname)
      .then(m => m || (/\/(index\.html)?$/.test(url.pathname) ? c.match('./').then(x => x || c.match('index.html')) : null))))
      .then(r => r || new Response('<!DOCTYPE html><meta charset="utf-8"><p style="font:20px sans-serif;padding:30px">Offline und noch nicht gespeichert. Bitte einmal mit Internet öffnen.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;
  }
  e.respondWith(caches.open(SW.cache).then(c => c.match(req, { ignoreSearch: true }).then(m => m || fetch(req).then(r => {
    if (r && r.ok) c.put(req, r.clone());
    return r;
  }))));
});
