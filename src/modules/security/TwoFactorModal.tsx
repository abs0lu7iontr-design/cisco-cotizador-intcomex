// ============================================================================
// CISCO AUTOMATED - TWO FACTOR AUTHENTICATION (2FA) MODAL
// Adaptive Risk-Based Verification for International Access
// Hardened for mobile: wall-clock timers, smart paste sanitization, dvh scroll,
// 44px touch targets, and no internal admin username leaked pre-auth.
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Globe,
  Mail,
  Clock,
  ArrowRight,
  RefreshCw,
  AlertCircle,
  HelpCircle,
  Loader2,
  X,
  Send,
} from 'lucide-react';
import {
  GeoLocationInfo,
  OtpSessionState,
  sendTwoFactorOtp,
  verifyTwoFactorOtp,
  requestAdminUnlock,
} from './twoFactorService';
import { useAccessibleModal } from '../../utils/useAccessibleModal';

interface TwoFactorModalProps {
  isOpen: boolean;
  username: string;
  email: string;
  geoInfo: GeoLocationInfo;
  reason?: 'international' | 'admin_policy';
  initialOtpSession?: OtpSessionState;
  initialErrorMsg?: string;
  twoFactorChallenge?: string;
  onVerified: (twoFactorProof?: string) => void;
  onCancel: () => void;
}

export function TwoFactorModal({
  isOpen,
  username,
  email,
  geoInfo,
  reason,
  initialOtpSession,
  initialErrorMsg,
  twoFactorChallenge,
  onVerified,
  onCancel,
}: TwoFactorModalProps) {
  const [code, setCode] = useState('');
  const [otpSession, setOtpSession] = useState<OtpSessionState | undefined>(initialOtpSession);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isNotifyingAdmin, setIsNotifyingAdmin] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialErrorMsg || '');
  const [infoMsg, setInfoMsg] = useState('');
  const [expiresAtMs, setExpiresAtMs] = useState<number>(() => initialOtpSession?.expiresAt || Date.now() + 600_000);
  const [resendReadyAtMs, setResendReadyAtMs] = useState<number>(() => (initialErrorMsg ? 0 : Date.now() + 30_000));
  const [remainingSeconds, setRemainingSeconds] = useState(600);
  const [resendCooldown, setResendCooldown] = useState(initialErrorMsg ? 0 : 30);
  const [showAdminSection, setShowAdminSection] = useState(Boolean(initialErrorMsg));
  const [adminOverrideCode, setAdminOverrideCode] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const { dialogProps, titleId } = useAccessibleModal({
    isOpen,
    onClose: onCancel,
    initialFocusRef: inputRef,
  });

  // Sync initial session & fallback error state
  useEffect(() => {
    setOtpSession(initialOtpSession);
    if (initialOtpSession?.expiresAt) {
      setExpiresAtMs(initialOtpSession.expiresAt);
      const diffSec = Math.max(0, Math.floor((initialOtpSession.expiresAt - Date.now()) / 1000));
      setRemainingSeconds(diffSec > 0 ? diffSec : 600);
    }
  }, [initialOtpSession]);

  useEffect(() => {
    if (initialErrorMsg) {
      setErrorMsg(initialErrorMsg);
      setShowAdminSection(true);
      setResendReadyAtMs(0);
      setResendCooldown(0);
    }
  }, [initialErrorMsg]);

  // Wall-clock timers so switching to Mail app on iOS/Android doesn't freeze countdown
  useEffect(() => {
    if (!isOpen) return;
    const syncTimers = () => {
      const now = Date.now();
      setRemainingSeconds(Math.max(0, Math.ceil((expiresAtMs - now) / 1000)));
      setResendCooldown(resendReadyAtMs > now ? Math.ceil((resendReadyAtMs - now) / 1000) : 0);
    };
    syncTimers();
    const interval = setInterval(syncTimers, 1000);
    document.addEventListener('visibilitychange', syncTimers);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', syncTimers);
    };
  }, [isOpen, expiresAtMs, resendReadyAtMs]);

  if (!isOpen) return null;

  const maskedEmail = email
    ? email.replace(/(.{2})(.*)(@.*)/, '$1***$3')
    : 'tu correo corporativo';
  const isDomesticAdminChallenge =
    reason === 'admin_policy' ||
    geoInfo.isChile === true ||
    String(geoInfo.country || '').toUpperCase() === 'CL';

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    return `${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleOtpChange = (rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '').slice(0, 6);
    setCode(digitsOnly);
    setErrorMsg('');
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text') || '';
    const match = pasted.match(/\b(\d{6})\b/);
    const cleanDigits = (match ? match[1] : pasted.replace(/\D/g, '')).slice(0, 6);
    if (cleanDigits) {
      e.preventDefault();
      setCode(cleanDigits);
      setErrorMsg('');
    }
  };

  const handleVerify = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanCode = (adminOverrideCode.trim() || code.trim()).replace(/\s+/g, '');

    if (!cleanCode) {
      setErrorMsg('Por favor introduce el código de verificación.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const res = await verifyTwoFactorOtp(username, cleanCode, otpSession, twoFactorChallenge);
      if (res.success) {
        onVerified(res.twoFactorProof);
      } else {
        setErrorMsg(res.error || 'Código incorrecto o expirado.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error de verificación.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || isResending) return;
    setIsResending(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const res = await sendTwoFactorOtp(username, email, geoInfo, twoFactorChallenge);
      if (res.success && res.otpSession) {
        setOtpSession(res.otpSession);
        setExpiresAtMs(res.otpSession.expiresAt || Date.now() + 600_000);
        setResendReadyAtMs(Date.now() + 45_000);
        setInfoMsg('¡Nuevo código enviado exitosamente a tu correo!');
      } else {
        setErrorMsg(res.error || res.message);
      }
    } catch {
      setErrorMsg('Error al reenviar el código.');
    } finally {
      setIsResending(false);
    }
  };

  const handleNotifyAdmin = async () => {
    if (isNotifyingAdmin) return;
    setIsNotifyingAdmin(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const res = await requestAdminUnlock(username, email, geoInfo, twoFactorChallenge);
      if (res.success) {
        setInfoMsg(res.message);
      } else {
        setErrorMsg(res.message);
      }
    } catch {
      setErrorMsg('No se pudo contactar al administrador.');
    } finally {
      setIsNotifyingAdmin(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
      <div
        {...dialogProps}
        className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto custom-scrollbar my-auto bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-5 sm:p-7 space-y-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shadow-inner shrink-0">
              <Globe className="w-6 h-6 animate-pulse" aria-hidden="true" />
            </div>
            <div>
              <h3 id={titleId} className="text-lg font-bold text-white tracking-tight flex flex-wrap items-center gap-2">
                Verificación 2FA
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-950 text-indigo-300 border border-indigo-700/50">
                  {isDomesticAdminChallenge ? 'Admin' : 'Internacional'}
                </span>
              </h3>
              <p className="text-xs text-slate-400">Autenticación en Dos Pasos</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar verificación 2FA"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer shrink-0"
            title="Cancelar"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Location Banner */}
        <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-2xl space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-slate-300 font-semibold">
            <span className="flex items-center gap-1.5 text-amber-400">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              {isDomesticAdminChallenge
                ? 'Verificación de cuenta administradora:'
                : 'Conexión fuera de Chile detectada:'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-200 font-mono text-[11px]">
              {geoInfo.country} • {geoInfo.city || 'Desconocida'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {isDomesticAdminChallenge
              ? 'Por directiva de seguridad administrativa activa, debes validar el código temporal enviado a tu correo. El administrador puede ajustar esta regla en Configuración → Seguridad de Acceso.'
              : 'Por directivas de seguridad corporativas, todo inicio de sesión fuera de territorio nacional requiere validar el código temporal enviado a tu correo.'}
          </p>
        </div>

        {/* Info or Error Alert */}
        {errorMsg && (
          <div role="alert" className="p-3 bg-rose-950/60 border border-rose-800/80 rounded-xl text-rose-300 text-xs flex items-center gap-2 animate-shake">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div role="status" className="p-3 bg-emerald-950/60 border border-emerald-800/80 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* Verification Form */}
        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-slate-300 mb-2">
              <span className="flex items-center gap-1.5 text-slate-300 font-medium">
                <Mail className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                {otpSession ? (
                  <>Código enviado a <strong className="text-white">{maskedEmail}</strong>:</>
                ) : (
                  <>Despacho a <strong className="text-white">{maskedEmail}</strong> pendiente — usa Desbloqueo Admin abajo o Reenviar:</>
                )}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-mono font-bold text-amber-400 shrink-0">
                <Clock className="w-3 h-3" />
                {formatTimer(remainingSeconds)}
              </span>
            </div>

            <div className="relative">
              <input
                ref={inputRef}
                data-otp-input="true"
                aria-label="Código de verificación"
                aria-invalid={Boolean(errorMsg)}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                value={code}
                onPaste={handleOtpPaste}
                onChange={(e) => handleOtpChange(e.target.value)}
                placeholder="000000"
                className="w-full h-14 bg-slate-950 border border-slate-700/80 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/20 rounded-2xl text-center text-2xl sm:text-3xl font-mono font-black tracking-[0.25em] sm:tracking-[0.4em] text-white placeholder-slate-600 transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isVerifying || !code.trim()}
            className="w-full min-h-[48px] bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white font-bold text-sm rounded-xl shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isVerifying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Verificando...
              </>
            ) : (
              <>
                Verificar e Ingresar
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Resend & Admin Options */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">¿No recibiste el correo?</span>
            <button
              type="button"
              onClick={handleResend}
              disabled={resendCooldown > 0 || isResending}
              className="min-h-[44px] px-2 text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 disabled:opacity-40 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isResending ? 'animate-spin' : ''}`} />
              {resendCooldown > 0 ? `Reenviar en ${resendCooldown}s` : 'Reenviar código'}
            </button>
          </div>

          {/* Admin Override Dropdown (sin exponer nombre de usuario admin antes de autenticar) */}
          <div className="text-xs">
            <button
              type="button"
              onClick={() => setShowAdminSection(!showAdminSection)}
              className="min-h-[44px] text-slate-400 hover:text-slate-200 flex items-center gap-1.5 transition font-medium cursor-pointer text-left"
            >
              <HelpCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              ¿Sin acceso al correo? Desbloqueo por Administrador
            </button>

            {showAdminSection && (
              <div className="mt-2 p-3.5 bg-slate-950/90 border border-slate-800 rounded-xl space-y-3 animate-fadeIn">
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Si estás en viaje o tu buzón corporativo no está accesible, puedes notificar al Administrador de la plataforma o ingresar un <strong>Código Maestro de Contingencia</strong>.
                </p>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleNotifyAdmin}
                    disabled={isNotifyingAdmin}
                    className="flex-1 min-h-[44px] py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 text-amber-400" />
                    {isNotifyingAdmin ? 'Notificando...' : 'Notificar al Administrador'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                    Código Maestro entregado por Administrador:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="CÓDIGO-ADMIN"
                      aria-label="Código de administrador"
                      autoComplete="off"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="go"
                      value={adminOverrideCode}
                      onChange={(e) => setAdminOverrideCode(e.target.value.replace(/\s+/g, '').toUpperCase())}
                      className="flex-1 min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3 text-base sm:text-xs font-mono text-white placeholder-slate-600 focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleVerify()}
                      disabled={isVerifying || !adminOverrideCode.trim()}
                      className="min-h-[44px] px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
