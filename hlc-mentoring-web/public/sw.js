const CACHE_NAME = 'hlc-pwa-static-v1';
const STATIC_ASSETS = [
  '/offline.html',
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/brand/hlc-logo-256.png',
  '/brand/hlc-logo-horizontal.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Chỉ xử lý request cùng origin; KHÔNG cache API backend hoặc dữ liệu đăng nhập
  if (url.origin !== self.location.origin) return;

  // Điều hướng trang (HTML): luôn lấy từ mạng; chỉ hiện offline.html khi mất mạng
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match('/offline.html');
        return cached || new Response('Không có kết nối mạng. Vui lòng thử lại.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })
    );
    return;
  }

  // Tài nguyên tĩnh thương hiệu / icon: ưu tiên cache để mở app tức thì
  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/brand/') || url.pathname === '/manifest.json') {
    event.respondWith(
      caches.match(request).then((cached) =>
        cached || fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => undefined);
          }
          return res;
        })
      )
    );
  }
});
