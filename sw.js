// NoteTime Service Worker - إشعارات + عمل بدون إنترنت + عبارات تحفيزية بالخلفية
importScripts('quotes.js', 'lang.js');

const CACHE = 'notetime-v3';
const FILES = ['./', 'index.html', 'NoteTime.css', 'NoteTime.js', 'quotes.js', 'lang.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
const SLOTS = [0, 6, 12, 18];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'notetime-meta').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});

/* ---- عبارة تحفيزية بالخلفية (Periodic Background Sync) ---- */
async function maybeQuote() {
  const now = new Date();
  const h = now.getHours();
  if (!SLOTS.includes(h)) return;
  const key = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate() + '-' + h;
  const meta = await caches.open('notetime-meta');
  const res = await meta.match('last-quote');
  if (res && (await res.text()) === key) return;
  await meta.put('last-quote', new Response(key));
  let lang = 'ar';
  const lr = await meta.match('lang');
  if (lr) lang = await lr.text();
  const list = lang === 'ar' ? NT_QUOTES : (NT_QUOTES_I18N[lang] || NT_QUOTES_I18N.en);
  const q = list[Math.floor(Math.random() * list.length)];
  await self.registration.showNotification('NoteTime ✨', { body: q, tag: 'notetime-quote', icon: 'icon-192.png', lang, dir: ['ar','ur','fa'].includes(lang) ? 'rtl' : 'ltr' });
}
self.addEventListener('periodicsync', e => {
  if (e.tag === 'notetime-quotes') e.waitUntil(maybeQuote());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(list => {
      if (list.length) return list[0].focus();
      return self.clients.openWindow('./');
    })
  );
});