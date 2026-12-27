// ============================================================================
// CISCO AUTOMATED - ANTI-BOT SECURITY WIDGET (INVISIBLE + LAZY RENDER)
// Carga bajo demanda al interactuar con el formulario usando ?render=explicit
// y appearance: 'interaction-only' para impacto de 0 KB en la carga inicial.
// ============================================================================

import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ShieldCheck, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { TURNSTILE_SITE_KEY } from './turnstileService';

interface TurnstileWidgetProps {
  onSuccess: (token: string) => void;
  onError?: (error: string) => void;
  onExpire?: () => void;
  resetSignal?: number;
  theme?: 'dark' | 'light' | 'auto';
  className?: string;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          theme?: 'dark' | 'light' | 'auto';
          appearance?: 'always' | 'execute' | 'interaction-only';
          callback?: (token: string) => void;
          'error-callback'?: (errorCode: string) => void;
          'expired-callback'?: () => void;
          size?: 'normal' | 'compact' | 'flexible';
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script';
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/**
 * Inyecta de forma asíncrona (no bloqueante) el script bajo demanda
 * solo cuando el usuario interactúa con el formulario de inicio de sesión.
 */
export function ensureTurnstileScriptLoaded(): HTMLScriptElement | null {
  if (typeof document === 'undefined') return null;
  let script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
  if (!script && !window.turnstile) {
    script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }
  return script;
}

export function TurnstileWidget({
  onSuccess,
  onError,
  onExpire,
  resetSignal = 0,
  theme = 'dark',
  className = '',
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const renderWidgetRef = useRef<(() => void) | null>(null);
  const emitSuccess = useEffectEvent((token: string) => onSuccess(token));
  const emitError = useEffectEvent((errorCode: string) => onError?.(errorCode));
  const emitExpire = useEffectEvent(() => onExpire?.());

  const [isVerified, setIsVerified] = useState(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(null);
  const [scriptReloadSeq, setScriptReloadSeq] = useState(0);

  useEffect(() => {
    let isSubscribed = true;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let loadTimeout: ReturnType<typeof setTimeout> | null = null;
    let loadScriptEl: HTMLScriptElement | null = null;

    const clearLoadTimers = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (loadTimeout) {
        clearTimeout(loadTimeout);
        loadTimeout = null;
      }
    };

    const renderWidget = () => {
      if (!isSubscribed || !containerRef.current || !window.turnstile || widgetIdRef.current) return;

      try {
        containerRef.current.replaceChildren();

        const id = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme,
          appearance: 'interaction-only',
          size: 'normal',
          callback: (token: string) => {
            if (!isSubscribed) return;
            setIsVerified(true);
            setWidgetError(null);
            setLastErrorCode(null);
            emitSuccess(token);
          },
          'error-callback': (errorCode: string) => {
            if (!isSubscribed) return;
            console.warn('[Security Widget Error Callback - Code]:', errorCode);
            setIsVerified(false);
            setLastErrorCode(errorCode || 'unknown');

            let explanation = 'Desafío de seguridad no superado.';
            if (errorCode === '110600' || errorCode === '600000') {
              explanation = 'Dominio no autorizado para la verificación de seguridad (Error 110600).';
            } else if (errorCode === '110200') {
              explanation = 'Clave de verificación no válida o inactiva (Error 110200).';
            } else if (errorCode === '300030') {
              explanation = 'Fallo de red o conexión bloqueada (Error 300030).';
            }

            setWidgetError(`[Verificación ${errorCode || 'N/A'}] ${explanation}`);
            emitError(errorCode);
          },
          'expired-callback': () => {
            if (!isSubscribed) return;
            setIsVerified(false);
            setWidgetError('La verificación de seguridad expiró. Por favor inténtalo nuevamente.');
            emitExpire();
          },
        });

        widgetIdRef.current = id;
      } catch (err: any) {
        console.warn('[Security Widget Render Error]:', err);
        if (isSubscribed) {
          setWidgetError(`Error al inicializar verificación de seguridad: ${err?.message || err}`);
        }
      }
    };
    renderWidgetRef.current = renderWidget;

    const handleScriptLoad = () => {
      if (window.turnstile) {
        clearLoadTimers();
        renderWidget();
      }
    };

    const handleScriptError = () => {
      if (!isSubscribed) return;
      clearLoadTimers();
      setIsVerified(false);
      setLastErrorCode('300030');
      setWidgetError('[Verificación 300030] No se pudo cargar el módulo de verificación de seguridad.');
      emitError('300030');
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      loadScriptEl = ensureTurnstileScriptLoaded();
      loadScriptEl?.addEventListener('load', handleScriptLoad);
      loadScriptEl?.addEventListener('error', handleScriptError);
      pollTimer = setInterval(() => {
        if (window.turnstile) {
          clearLoadTimers();
          renderWidget();
        }
      }, 25);
      loadTimeout = setTimeout(() => {
        if (!window.turnstile && isSubscribed) {
          handleScriptError();
        }
      }, 10_000);
    }

    return () => {
      isSubscribed = false;
      renderWidgetRef.current = null;
      clearLoadTimers();
      loadScriptEl?.removeEventListener('load', handleScriptLoad);
      loadScriptEl?.removeEventListener('error', handleScriptError);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [theme, scriptReloadSeq]);

  useEffect(() => {
    if (!resetSignal) return;
    setIsVerified(false);
    setWidgetError(null);
    setLastErrorCode(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        widgetIdRef.current = null;
        renderWidgetRef.current?.();
      }
    }
  }, [resetSignal]);

  const handleManualRetry = () => {
    setWidgetError(null);
    setLastErrorCode(null);
    setIsVerified(false);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        if (containerRef.current) {
          containerRef.current.replaceChildren();
          widgetIdRef.current = null;
          renderWidgetRef.current?.();
        }
      }
    } else if (window.turnstile) {
      renderWidgetRef.current?.();
    } else if (typeof document !== 'undefined') {
      document.getElementById(TURNSTILE_SCRIPT_ID)?.remove();
      setScriptReloadSeq((n) => n + 1);
    }
  };

  return (
    <div className={`flex flex-col items-center justify-center space-y-2 py-1 ${className}`}>
      {/* Contenedor silencioso (0px en modo Invisible / interaction-only salvo error o reto) */}
      <div
        ref={containerRef}
        className={isVerified ? 'hidden' : 'flex items-center justify-center overflow-hidden rounded-xl'}
        style={isVerified ? { display: 'none' } : undefined}
      />

      {/* Icono de carga restaurado en la misma ubicación hasta verificar o fallar */}
      {!isVerified && !widgetError && (
        <div className="flex items-center justify-center space-x-2 text-xs text-slate-400 py-2 font-mono">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" aria-hidden="true" />
          <span>Cargando verificación de seguridad...</span>
        </div>
      )}

      {widgetError && (
        <div className="mt-1 flex items-start justify-between w-full p-2.5 bg-rose-950/50 border border-rose-500/50 rounded-xl text-rose-200 text-xs gap-2">
          <div className="flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <span className="font-mono">{widgetError}</span>
              {lastErrorCode && (
                <div className="mt-1 text-[10px] text-rose-300/80 font-mono">
                  Error Code: <span className="font-bold text-rose-100">{lastErrorCode}</span>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualRetry}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-rose-300 hover:text-white hover:bg-rose-900/60 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Reintentar verificación"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isVerified && (
        <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 font-bold bg-emerald-950/60 border border-emerald-500/40 px-3 py-1 rounded-xl shadow-md animate-fadeIn">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>Desafío de seguridad verificado</span>
        </div>
      )}
    </div>
  );
}
