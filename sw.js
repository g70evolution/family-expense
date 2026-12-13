// Service Worker: เก็บไฟล์หน้าแอปไว้ในเครื่อง เปิดได้แม้ออฟไลน์ (ข้อมูลยังมาจาก API)
const VERSION = 'fet-v1.4.1';
const ASSETS = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/api.js', 'js/store.js', 'js/util.js', 'js/components.js',
  'js/views/home.js', 'js/views/history.js', 'js/views/form.js', 'js/views/detail.js',
  'js/views/goals.js', 'js/views/debts.js', 'js/views/settings.js',
  'icons/icon-192.png', 'icons/apple-touch-icon.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API และ Google ไม่แคช
  // network-first: ได้ไฟล์ล่าสุดเมื่อออนไลน์, ใช้แคชเมื่อออฟไลน์
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(VERSION).then(c => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
