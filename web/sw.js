'use strict';
// Caches only the app shell (code), never user data, so the messenger opens offline like an installed app.
const CACHE = 'pm-shell-v4', STATE = 'pm-state';
/* The unread counter on the app icon while the app is CLOSED: the page cannot run then, so the service worker keeps the
   count itself (in Cache Storage, because the worker is stopped between events) and sets the OS badge. */
async function setBadge(n) {
  try { await (await caches.open(STATE)).put('/__badge', new Response(String(n))); } catch (e) { /* ignore */ }
  try { if (self.navigator && navigator.setAppBadge) { if (n > 0) await navigator.setAppBadge(n); else await navigator.clearAppBadge(); } } catch (e) { /* not supported */ }
  return n;
}
async function getBadge() {
  try { const r = await (await caches.open(STATE)).match('/__badge'); return r ? (parseInt(await r.text(), 10) || 0) : 0; } catch (e) { return 0; }
}
// A wake-up push carries no content (the server never sees any). While the app is on screen it only tells the page;
// otherwise it shows a generic notification and raises the icon badge.
self.addEventListener('push', e => {
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async list => {
    const seen = list.filter(c => c.visibilityState === 'visible');
    if (seen.length) { seen.forEach(c => c.postMessage({ push: true })); return; }
    const n = await setBadge((await getBadge()) + 1);
    return self.registration.showNotification('Private Messenger', {
      body: n > 1 ? n + ' new notifications. Open the app to read them.' : 'Someone is trying to reach you. Open the app to see it.',
      tag: 'pm-wake', icon: '/icon-192.png', badge: '/icon-192.png', renotify: true, requireInteraction: false });
  }));
});
// The page tells us the real unread count whenever it changes, so the next wake-up counts on from the right number.
self.addEventListener('message', e => { const d = e.data || {}; if (d.t === 'badge') e.waitUntil(setBadge(Math.max(0, +d.n || 0))); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const cid = e.notification.data && e.notification.data.cid;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => new URL(c.url).pathname === '/') || list[0];
    if (w) { w.postMessage({ cid }); return w.focus(); }
    return self.clients.openWindow('/');
  }));
});
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/manifest.webmanifest', '/icon.svg'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {  // only retire OLD shell caches: never touch the badge counter or the app's own diagnostics markers
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pm-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/ws')) return;
  const key = u.pathname === '/' || u.pathname.startsWith('/r/') ? '/' : e.request;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key)));
});
