// ============================================================================
// CISCO AUTOMATED - ENTERPRISE SERVICE WORKER (PWA & OFFLINE SHELL CACHE)
// Version: 2.22.0
// Strategies:
// 1. Navigation (HTML): Network-First with Cache Fallback for 100% offline opening
// 2. Static Assets (JS/CSS/Fonts/Icons): stale-while-revalidate
// 3. Cloud & Firestore APIs: Network-Only (handled by IndexedDB offline vaults)
// ============================================================================

const CACHE_NAME = 'cisco-automated-shell-v2.26.6';

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.ico',
  '/icon-192.svg',
  '/icon-512.svg',
];

// Lista inyectada automáticamente por scripts/prepare_deploy.js durante el build web
// para pre-cachear en segundo plano todos los chunks lazy (.js / .css) y garantizar 100% modo offline.
const PRECACHE_CHUNKS = [];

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

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// 1. Instalación del Service Worker: Pre-cacheo de shell mínimo + chunks divididos (Code-Splitting Offline)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // No tragar errores de addAll sobre assets críticos del shell: si falla,
      // aborta la instalación para no purgar el caché válido previo en activate.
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
              console.log('[ServiceWorker] Purgando caché obsoleta:', name);
              return caches.delete(name);
            }
          })
        );
      })
      .then(() => {
        return self.clients.claim();
      })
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

  // Excluir peticiones no GET, no HTTP o cross-origin (ej. firestore.googleapis.com, APIs Google/OpenRouter/FedEx)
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

  // B. Peticiones de Navegación (HTML de la aplicación) -> Network First con Fallback normalizado a /index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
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
            '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"></head><body style="font-family:sans-serif;background:#030712;color:white;text-align:center;padding:50px;"><h2>Cisco Automated</h2><p>Estás en modo offline. Revisa tu conexión o abre tu acceso directo guardado.</p></body></html>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  // C. Assets Estáticos (.js, .css, .svg, .ico, imágenes, fuentes, wasm) -> Stale-While-Revalidate
  const isStaticAsset =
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
                        url.pathname.endsWith('.wasm'));
                    if (!isUnexpectedHtml && networkResponse && networkResponse.status === 200) {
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
                  url.pathname.endsWith('.wasm'));
              if (isUnexpectedHtmlAsset) {
                return Response.error();
              }
              if (networkResponse && networkResponse.status === 200) {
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
