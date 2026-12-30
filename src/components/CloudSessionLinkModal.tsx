// ============================================================================
// CISCO AUTOMATED - IN-SESSION CLOUD LINK MODAL
// Allows linking or renewing Cloud synchronization credentials in place
// (e.g. after entering via Modo Offline or after an expired Edge session)
// without logging out or discarding open estimates/BO/DSV work.
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  KeyRound,
  Lock,
  Loader2,
  AlertCircle,
  Fingerprint,
  Cloud,
} from 'lucide-react';
import { useCurrentUserSession } from '../core/stores/quoterActiveStore';
import {
  fetchLoginSecurityConfig,
  requestEdgeSessionToken,
  clearEdgeSessionToken,
  setEdgeSessionToken,
} from '../modules/security/edgeSessionService';
import { isTauriRuntime } from '../utils/edgeCors';
import { isWebAuthnSupported, loginWithPasskey } from '../modules/security/passkeyService';
import { enrollDeviceOfflineVerifier } from '../modules/security/offlineDeviceAuth';
import { sendTwoFactorOtp, type GeoLocationInfo, type OtpSessionState } from '../modules/security/twoFactorService';
import { TurnstileWidget } from '../modules/security/TurnstileWidget';
import { TwoFactorModal } from '../modules/security/TwoFactorModal';
import { triggerBackgroundHealthCheck } from '../modules/health/healthService';
import { useAccessibleModal } from '../utils/useAccessibleModal';

interface CloudSessionLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLinked?: () => void;
  subtitle?: string;
}

function isLocalOrNativeHost(): boolean {
  if (typeof window === 'undefined') return true;
  if ((window as any).pywebview?.api || isTauriRuntime()) return true;
  const host = (window.location?.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || window.location?.protocol === 'file:';
}

export const CloudSessionLinkModal: React.FC<CloudSessionLinkModalProps> = ({
  isOpen,
  onClose,
  onLinked,
  subtitle = 'Iniciaste sesión en modo local o tu sesión expiró. Valida tus credenciales sin cerrar tu trabajo actual.',
}) => {
  const currentUser = useCurrentUserSession();
  const username = (currentUser?.username || '').trim().toLowerCase();
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileUnavailable, setTurnstileUnavailable] = useState(false);
  const [serverTurnstileEnabled, setServerTurnstileEnabled] = useState(true);
  const [serverPasskeyEnabled, setServerPasskeyEnabled] = useState(true);
  const [turnstileResetSeq, setTurnstileResetSeq] = useState(0);

  const [showTwoFactorModal, setShowTwoFactorModal] = useState(false);
  const [pendingChallenge, setPendingChallenge] = useState<string | undefined>(undefined);
  const [pendingOtpSession, setPendingOtpSession] = useState<OtpSessionState | undefined>(undefined);
  const [pendingTwoFactorError, setPendingTwoFactorError] = useState<string | undefined>(undefined);
  const [geoInfo, setGeoInfo] = useState<GeoLocationInfo | null>(null);
  const pendingPasswordRef = useRef('');
  const passInputRef = useRef<HTMLInputElement | null>(null);

  const { dialogProps, titleId } = useAccessibleModal<HTMLDivElement>({
    isOpen,
    onClose,
    titleId: 'cloud-link-modal-title',
    initialFocusRef: passInputRef,
  });

  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setErrorMsg(null);
      setTurnstileToken('');
      setTurnstileUnavailable(false);
      setShowTwoFactorModal(false);
      setPendingChallenge(undefined);
      pendingPasswordRef.current = '';
      return;
    }
    if (!isLocalOrNativeHost()) {
      let active = true;
      fetchLoginSecurityConfig()
        .then((cfg) => {
          if (active) {
            setServerTurnstileEnabled(cfg.turnstileEnabled);
            setServerPasskeyEnabled(cfg.passkeyAuthEnabled);
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const showTurnstile = !isLocalOrNativeHost() && serverTurnstileEnabled;

  const finalizeLinkedSession = async (plainPassword?: string) => {
    if (plainPassword && currentUser) {
      void enrollDeviceOfflineVerifier(username, plainPassword, currentUser).catch(() => {});
    }
    try {
      await triggerBackgroundHealthCheck(true);
    } catch {}
    onLinked?.();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) {
      setErrorMsg('Ingresa tu contraseña para vincular la sesión Cloud.');
      return;
    }
    if (showTurnstile && !turnstileToken && !turnstileUnavailable) {
      setErrorMsg('Completa la verificación de seguridad antes de continuar.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const edgeRes = await requestEdgeSessionToken(username, password, {
        ...(turnstileToken ? { turnstileToken } : {}),
      });

      if (edgeRes.requires2FA) {
        const resolvedGeo: GeoLocationInfo = edgeRes.geo || {
          country: 'EXT',
          city: 'Desconocida',
          region: 'N/A',
          ip: '0.0.0.0',
          isChile: false,
          requires2FA: true,
        };
        setGeoInfo(resolvedGeo);
        const otpRes = await sendTwoFactorOtp(
          username,
          currentUser?.email || edgeRes.user?.email || '',
          resolvedGeo,
          edgeRes.twoFactorChallenge
        );
        pendingPasswordRef.current = password;
        setPendingChallenge(edgeRes.twoFactorChallenge);
        setPendingOtpSession(otpRes.success ? otpRes.otpSession : undefined);
        setPendingTwoFactorError(
          otpRes.success
            ? undefined
            : otpRes.error || otpRes.message || 'No se pudo enviar el código 2FA por correo. Solicita desbloqueo o ingresa tu Código Maestro.'
        );
        setShowTwoFactorModal(true);
        return;
      }

      if (!edgeRes.success) {
        if (showTurnstile) {
          setTurnstileToken('');
          setTurnstileUnavailable(false);
          setTurnstileResetSeq((n) => n + 1);
        }
        setErrorMsg(
          edgeRes.error ||
            'No se pudo validar tu sesión con el servidor Cloud. Verifica tu contraseña o conexión.'
        );
        return;
      }

      await finalizeLinkedSession(password);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al vincular la sesión Cloud.');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasskeyLink = async () => {
    if (!username) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await loginWithPasskey(username);
      if (res.success && res.token && res.user) {
        setEdgeSessionToken(
          res.token,
          res.expiresAt || Date.now() + 12 * 60 * 60 * 1000,
          res.user.username,
          res.user.role
        );
        await finalizeLinkedSession();
      } else {
        setErrorMsg(res.error || 'No se pudo autenticar con Passkey.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error autenticando con Passkey.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTwoFactorVerified = async (twoFactorProof?: string) => {
    setShowTwoFactorModal(false);
    const challengePass = pendingPasswordRef.current;
    pendingPasswordRef.current = '';
    setPendingChallenge(undefined);

    if (!challengePass || !twoFactorProof) {
      setErrorMsg('Falta confirmación 2FA para emitir la sesión Cloud.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await requestEdgeSessionToken(username, challengePass, { twoFactorProof });
      if (!res.success) {
        clearEdgeSessionToken();
        setErrorMsg(res.error || 'No se pudo completar la vinculación tras 2FA.');
        return;
      }
      await finalizeLinkedSession(challengePass);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div
        {...dialogProps}
        className="w-full max-w-md bg-slate-900 border border-sky-500/40 rounded-3xl shadow-2xl overflow-hidden text-slate-100"
      >
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-sky-500/15 border border-sky-500/40 text-sky-300">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-sm font-black text-white">
                Vincular Sesión Cloud
              </h3>
              <p className="text-[11px] text-slate-400">
                Sincronización en vivo sin perder cotizaciones abiertas
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de vinculación"
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <p className="text-slate-300 leading-relaxed">{subtitle}</p>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Usuario Activo
            </label>
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-slate-800 font-mono text-white font-bold flex items-center justify-between">
              <span>@{username || 'usuario'}</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                Sesión Local Activa
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="cloud-link-password"
              className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
            >
              Contraseña Corporativa
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={passInputRef}
                id="cloud-link-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                autoComplete="current-password"
                disabled={isLoading}
                className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>
          </div>

          {showTurnstile && (
            <TurnstileWidget
              theme="dark"
              resetSignal={turnstileResetSeq}
              onSuccess={(tok) => {
                setTurnstileToken(tok);
                setTurnstileUnavailable(false);
              }}
              onExpire={() => setTurnstileToken('')}
              onError={(code) => {
                setTurnstileToken('');
                if (code === '110600' || code === '300030') {
                  setTurnstileUnavailable(true);
                }
              }}
            />
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={isLoading || !password}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Vinculando Sesión Cloud...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>Vincular y Activar Sincronización Cloud</span>
                </>
              )}
            </button>

            {!isLocalOrNativeHost() && serverPasskeyEnabled && isWebAuthnSupported() && (
              <button
                type="button"
                disabled={isLoading || !username}
                onClick={handlePasskeyLink}
                className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-indigo-500/40 text-indigo-200 font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Fingerprint className="w-4 h-4 text-indigo-400" />
                <span>Vincular con Passkey (Biometría / PIN)</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {showTwoFactorModal && username && (
        <TwoFactorModal
          isOpen={showTwoFactorModal}
          username={username}
          email={currentUser?.email || ''}
          geoInfo={geoInfo || { country: 'EXT', city: '', region: '', ip: '', isChile: false, requires2FA: true }}
          initialOtpSession={pendingOtpSession}
          initialErrorMsg={pendingTwoFactorError}
          twoFactorChallenge={pendingChallenge}
          onVerified={handleTwoFactorVerified}
          onCancel={() => {
            pendingPasswordRef.current = '';
            setShowTwoFactorModal(false);
            setPendingTwoFactorError(undefined);
            setPendingChallenge(undefined);
            if (showTurnstile) {
              setTurnstileToken('');
              setTurnstileUnavailable(false);
              setTurnstileResetSeq((n) => n + 1);
            }
          }}
        />
      )}
    </div>
  );
};
