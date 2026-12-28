// ============================================================================
// CISCO AUTOMATED - ENTERPRISE SERVICE WORKER (PWA & OFFLINE SHELL CACHE)
// Strategies:
// 1. Navigation (HTML): Network-First with safe /index.html fallback (skips query tokens)
// 2. Static Assets (JS/CSS/Fonts/Icons/Manifest): Cache-first for hashed, SWR for shell
// 3. APIs & Sensitive Endpoints: Network-Only (no-store)
// 4. Explicit PURGE_CACHES message support for logout / lost-device wipe
// ============================================================================

const CACHE_NAME = 'cisco-automated-shell-v2.54.14';

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-192.svg',
  '/icon-512.svg',
];

// Lista inyectada automáticamente por scripts/prepare_deploy.js durante el build web
// para pre-cachear el shell mínimo y el punto de entrada sin inflar la memoria móvil.
const PRECACHE_CHUNKS = [];

function isCacheableResponse(response, expectedHtml = false) {
  if (!response || response.status !== 200) return false;
  if (response.type !== 'basic' || response.redirected) return false;
  const cacheControl = (response.headers?.get('cache-control') || '').toLowerCase();
  if (cacheControl.includes('no-store')) return false;
  const contentType = (response.headers?.get('content-type') || '').toLowerCase();
  if (expectedHtml) return contentType.includes('text/html');
  return true;
}

async function precacheChunksResiliently(cache, chunkUrls) {
  if (!Array.isArray(chunkUrls) || chunkUrls.length === 0) return;
  const BATCH_SIZE = 6;
  for (let i = 0; i < chunkUrls.length; i += BATCH_SIZE) {
    const batch = chunkUrls.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (url) => {
        const hit = await cache.match(url);
        if (!hit) {
          await cache.add(url);
        }
      })
    );
  }
}

async function purgeAllAppCaches() {
  const cacheNames = await caches.keys();
  await Promise.all(
    cacheNames.map((name) => {
      if (name.startsWith('cisco-automated-')) {
        return caches.delete(name);
      }
      return Promise.resolve(false);
    })
  );
}

self.addEventListener('message', (event) => {
  const msgType = event.data && event.data.type;
  if (msgType === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (msgType === 'PURGE_CACHES') {
    const replyPort = event.ports && event.ports[0];
    event.waitUntil(
      purgeAllAppCaches()
        .then(() => {
          if (replyPort) replyPort.postMessage({ ok: true });
        })
        .catch(() => {
          if (replyPort) replyPort.postMessage({ ok: false });
        })
    );
  }
});

// 1. Instalación del Service Worker: Pre-cacheo de shell mínimo + chunks del shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(PRECACHE_ASSETS);
      await precacheChunksResiliently(cache, PRECACHE_CHUNKS).catch((err) => {
        console.warn('[ServiceWorker] Falló pre-cacheo parcial de chunks opcionales:', err);
      });
    })
  );
});

// 2. Activación: Limpieza de versiones obsoletas de caché
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((name) => {
            if (name !== CACHE_NAME && name.startsWith('cisco-automated-shell-')) {
              return caches.delete(name);
            }
            return Promise.resolve(false);
          })
        );
      })
      .then(() => self.clients.claim())
  );
});

// 3. Intercepción y Gestión de Peticiones Fetch
self.addEventListener('fetch', (event) => {
  const request = event.request;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Excluir peticiones no GET, no HTTP o cross-origin
  if (
    request.method !== 'GET' ||
    !url.protocol.startsWith('http') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // A. Endpoints internos /api/*, version.json y desktop_build.html -> Network Only
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/version.json' ||
    url.pathname === '/desktop_build.html'
  ) {
    return;
  }

  // B. Peticiones de Navegación (HTML) -> Network First con Fallback normalizado a /index.html
  if (request.mode === 'navigate') {
    const hasSensitiveQuery =
      url.searchParams.has('quote_share') ||
      url.searchParams.has('token') ||
      url.searchParams.has('code');

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!hasSensitiveQuery && isCacheableResponse(response, true)) {
            const responseClone = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', responseClone)).catch(() => {})
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const rootFallback = await cache.match('/index.html');
          if (rootFallback) {
            return rootFallback;
          }
          return new Response(
            '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#020617"><title>Sin conexión | Cisco Automated</title></head><body style="font-family:system-ui,-apple-system,sans-serif;background:#020617;color:#f8fafc;min-height:100dvh;margin:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;"><div style="max-width:360px;background:#0f172a;border:1px solid #334155;border-radius:20px;padding:24px;"><h2 style="margin:0 0 8px;font-size:18px;">Cisco Automated</h2><p style="margin:0 0 16px;font-size:13px;color:#cbd5e1;line-height:1.5;">Sin conexión a Internet. Verifica tu red para reanudar la sesión segura o abrir datos locales autorizados.</p><button onclick="location.reload()" style="background:#4f46e5;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-weight:700;font-size:14px;cursor:pointer;min-height:44px;width:100%;">Reintentar</button></div></body></html>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
          );
        })
    );
    return;
  }

  // C. Assets Estáticos (.js, .css, .svg, .ico, imágenes, fuentes, wasm, manifest.json)
  const isStaticAsset =
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.ico') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.gif') ||
    url.pathname.endsWith('.wasm') ||
    url.pathname.endsWith('.woff2');

  if (isStaticAsset) {
    const isHashedAsset = url.pathname.startsWith('/assets/');
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request, isHashedAsset ? { ignoreSearch: true } : undefined).then((cachedResponse) => {
          if (cachedResponse) {
            if (!isHashedAsset) {
              event.waitUntil(
                fetch(request)
                  .then((networkResponse) => {
                    const ct = (networkResponse?.headers?.get('content-type') || '').toLowerCase();
                    const isUnexpectedHtml =
                      ct.includes('text/html') &&
                      (url.pathname.endsWith('.js') ||
                        url.pathname.endsWith('.css') ||
                        url.pathname.endsWith('.wasm') ||
                        url.pathname === '/manifest.json');
                    if (!isUnexpectedHtml && isCacheableResponse(networkResponse, false)) {
                      return cache.put(request, networkResponse.clone());
                    }
                    return undefined;
                  })
                  .catch(() => {})
              );
            }
            return cachedResponse;
          }

          return fetch(request)
            .then((networkResponse) => {
              const contentType = (networkResponse?.headers?.get('content-type') || '').toLowerCase();
              const isUnexpectedHtmlAsset =
                contentType.includes('text/html') &&
                (isHashedAsset ||
                  url.pathname.endsWith('.js') ||
                  url.pathname.endsWith('.css') ||
                  url.pathname.endsWith('.wasm') ||
                  url.pathname === '/manifest.json');
              if (isUnexpectedHtmlAsset) {
                return Response.error();
              }
              if (isCacheableResponse(networkResponse, false)) {
                event.waitUntil(
                  cache.put(request, networkResponse.clone()).catch(() => undefined)
                );
              }
              return networkResponse;
            })
            .catch(() => Response.error());
        })
      )
    );
  }
});
