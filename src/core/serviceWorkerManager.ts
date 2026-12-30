// ============================================================================
// CISCO AUTOMATED - SERVICE WORKER & PWA INSTALLATION MANAGER
// Manages safe registration of /sw.js, explicit user-approved updates,
// cache purging on logout/wipe, and PWA install events.
// ============================================================================

import { triggerGlobalToast } from '../context/ToastContext';

let deferredInstallPrompt: any = null;
let waitingWorkerRef: ServiceWorker | null = null;
let userRequestedUpdate = false;
const updateListeners = new Set<(hasPendingUpdate: boolean) => void>();

function notifyPendingUpdate(hasPending: boolean): void {
  updateListeners.forEach((fn) => {
    try {
      fn(hasPending);
    } catch {}
  });
}

export function subscribeServiceWorkerUpdate(listener: (hasPendingUpdate: boolean) => void): () => void {
  updateListeners.add(listener);
  listener(Boolean(waitingWorkerRef));
  return () => {
    updateListeners.delete(listener);
  };
}

export function hasPendingServiceWorkerUpdate(): boolean {
  return Boolean(waitingWorkerRef);
}

/**
 * Activa una actualización de Service Worker pendiente solo cuando el usuario
 * lo aprueba explícitamente (evita recargas forzadas a mitad de una cotización o 2FA).
 */
export function applyPendingServiceWorkerUpdate(): boolean {
  if (!waitingWorkerRef) return false;
  userRequestedUpdate = true;
  waitingWorkerRef.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

/**
 * Purga las cachés shell de la aplicación en el Service Worker (logout o borrado de dispositivo).
 */
export async function purgeServiceWorkerCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        const timer = setTimeout(resolve, 600);
        channel.port1.onmessage = () => {
          clearTimeout(timer);
          resolve();
        };
        navigator.serviceWorker.controller?.postMessage({ type: 'PURGE_CACHES' }, [channel.port2]);
      });
    }
  } catch {}
  try {
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('cisco-automated-'))
          .map((name) => caches.delete(name))
      );
    }
  } catch {}
}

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
    // Solo recargar si el usuario confirmó la actualización; evita perder datos en curso
    if (!userRequestedUpdate || refreshingOnControllerChange) return;
    refreshingOnControllerChange = true;
    window.location.reload();
  });

  const doRegister = () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        const trackWaitingWorker = (worker: ServiceWorker) => {
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated' || worker.state === 'redundant') {
              if (waitingWorkerRef === worker) {
                waitingWorkerRef = null;
                notifyPendingUpdate(false);
              }
            }
          });
        };

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          waitingWorkerRef = null;
          notifyPendingUpdate(false);
        });

        if (registration.waiting && navigator.serviceWorker.controller) {
          waitingWorkerRef = registration.waiting;
          trackWaitingWorker(registration.waiting);
          notifyPendingUpdate(true);
        }

        const checkUpdateSafely = () => {
          if (typeof navigator !== 'undefined' && navigator.onLine) {
            registration.update().catch(() => {});
          }
        };
        window.addEventListener('online', checkUpdateSafely);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkUpdateSafely();
          }
        });

        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                waitingWorkerRef = newWorker;
                notifyPendingUpdate(true);
                triggerGlobalToast(
                  'Nueva versión lista. Guarda tu trabajo y actualiza desde Menú o al cerrar sesión.',
                  'info',
                  7000
                );
              } else if (newWorker.state === 'activated' || newWorker.state === 'redundant') {
                if (waitingWorkerRef === newWorker) {
                  waitingWorkerRef = null;
                  notifyPendingUpdate(false);
                }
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
