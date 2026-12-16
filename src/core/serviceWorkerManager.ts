// ============================================================================
// CISCO AUTOMATED - SERVICE WORKER & PWA INSTALLATION MANAGER (v2.22.0)
// Manages registration of /sw.js, update lifecycle and PWA install events.
// ============================================================================

import { triggerGlobalToast } from '../context/ToastContext';

let deferredInstallPrompt: any = null;

/**
 * Registra el Service Worker en el navegador para habilitar capacidades PWA y caché offline.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  // Evitar registrar Service Worker en entornos file:// o PyWebView Desktop (.exe)
  if (!window.location?.protocol?.startsWith('http') || Boolean((window as any).pywebview?.api)) {
    return;
  }

  let refreshingOnControllerChange = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshingOnControllerChange) return;
    refreshingOnControllerChange = true;
    window.location.reload();
  });

  const doRegister = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        console.log('[PWA] Service Worker registrado con éxito. Scope:', registration.scope);

        // Detectar si hay una nueva versión del Service Worker lista y esperar confirmación o recarga segura
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('[PWA] Nueva actualización de la aplicación disponible en segundo plano.');
                triggerGlobalToast(
                  '✨ Nueva actualización lista. Se activará al reabrir la pestaña o recargar.',
                  'info',
                  6000
                );
              } else if (newWorker.state === 'installed' && !navigator.serviceWorker.controller) {
                newWorker.postMessage({ type: 'SKIP_WAITING' });
              }
            });
          }
        });
      })
      .catch((err) => {
        console.warn('[PWA] No se pudo registrar el Service Worker:', err);
      });
  };

  if (document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister);
  }

  // Capturar evento beforeinstallprompt para permitir instalación PWA asistida
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    console.log('[PWA] Aplicación lista para instalarse como aplicación de escritorio o móvil.');
  });
}

/**
 * Retorna true si el navegador tiene disponible el prompt de instalación PWA.
 */
export function canInstallPwa(): boolean {
  return Boolean(deferredInstallPrompt);
}

/**
 * Dispara el diálogo nativo de instalación PWA ("Agregar a pantalla de inicio").
 */
export async function promptPwaInstall(): Promise<boolean> {
  if (!deferredInstallPrompt) return false;
  try {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    return outcome === 'accepted';
  } catch (err) {
    console.warn('[PWA] Error en prompt de instalación:', err);
    return false;
  }
}
