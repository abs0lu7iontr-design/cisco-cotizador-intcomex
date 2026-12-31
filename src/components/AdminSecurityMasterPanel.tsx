// ============================================================================
// CISCO AUTOMATED - PANEL MAESTRO DE SEGURIDAD Y CIBERSEGURIDAD (SOLO ADMIN)
// Permite al Administrador controlar en tiempo real las políticas maestras
// del servidor corporativo con validación obligatoria mediante código de 6
// dígitos enviado al correo del Administrador antes de desactivar o relajar
// cualquier control de seguridad o ejecutar acciones críticas de emergencia.
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Shield,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  UserX,
  Bot,
  Globe,
  Fingerprint,
  Gauge,
  Wrench,
  RotateCcw,
  X,
  Clock,
} from 'lucide-react';
import { useCiscoAutomatedStore } from '../core/store';
import { saveLocalPlatformConfig } from '../core/storage/localPlatformConfig';
import { isAdminRole } from '../utils/accessControl';
import { useAccessibleModal } from '../utils/useAccessibleModal';
import {
  adminRevokeUserSessions,
  getAdminSecurityPolicy,
  requestAdminSecurityChangeOtp,
  updateAdminSecurityPolicy,
  type AdminSecurityOtpChallenge,
  type AdminSecurityOtpIntent,
  type AdminSecurityOtpSubmission,
  type AdminSecurityPolicy,
  type AdminSecurityPolicyBooleanKey,
} from '../modules/security/edgeSessionService';

interface PendingMasterAction {
  kind: 'policy_patch' | 'revoke_user';
  title: string;
  changeSummary: string;
  riskDescription: string;
  patch?: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>>;
  targetUsername?: string;
}

interface SecurityControlMeta {
  key: AdminSecurityPolicyBooleanKey;
  title: string;
  description: string;
  group: 'auth' | 'services' | 'commercial';
  icon: React.ComponentType<{ className?: string }>;
  /** Si true, el estado seguro normal es `false` (ej. Modo Mantenimiento). */
  inverted?: boolean;
  /** Si true, es una política comercial (no penaliza la postura de ciberseguridad). */
  isCommercial?: boolean;
  activeBadgeLabel?: string;
  inactiveBadgeLabel?: string;
  warningWhenInsecure?: string;
  otpHint: string;
  dependsOnGlobal2FA?: boolean;
}

const SECURITY_CONTROLS: SecurityControlMeta[] = [
  {
    key: 'identifierFirstLogin',
    title: 'Inicio de Sesión en Dos Pasos (Identifier-First)',
    description:
      'Activo (Seguro): solicita primero el usuario sin guardar ni pre-rellenar credenciales, luego pide Passkey o contraseña en el Paso 2 (anti-enumeración). Desactivado: usa el login clásico de 1 paso con usuario y contraseña juntos.',
    group: 'auth',
    icon: Shield,
    warningWhenInsecure:
      'Modo clásico de 1 paso activo: el formulario muestra usuario y contraseña juntos y permite recordar el último usuario en el computador.',
    otpHint: 'Cambiar al modo clásico de 1 paso requiere código enviado a tu correo',
  },
  {
    key: 'turnstileEnabled',
    title: 'Verificación Anti-Bot en Inicio de Sesión',
    description:
      'Exige validación automática anti-bot en el formulario web y verificación criptográfica en el servidor antes de autenticar.',
    group: 'auth',
    icon: ShieldCheck,
    warningWhenInsecure:
      'Atención: el desafío anti-bot está deshabilitado en el acceso web hasta que vuelvas a activarlo.',
    otpHint: 'Desactivar requiere código enviado a tu correo',
  },
  {
    key: 'global2FAEnabled',
    title: 'Autenticación en Dos Pasos (2FA Global)',
    description:
      'Control maestro del 2FA por correo para todos los perfiles. Si se desactiva, ningún usuario deberá validar código 2FA.',
    group: 'auth',
    icon: Lock,
    warningWhenInsecure:
      'Nivel de riesgo elevado: todos los ingresos (incluidos accesos internacionales) se validan solo con contraseña.',
    otpHint: 'Desactivar requiere código enviado a tu correo',
  },
  {
    key: 'require2FAOutsideChile',
    title: 'Geo-Fence: Exigir 2FA fuera de Chile',
    description:
      'Solicita obligatoriamente un código temporal por correo cuando el inicio de sesión se origina fuera de territorio chileno.',
    group: 'auth',
    icon: Globe,
    dependsOnGlobal2FA: true,
    warningWhenInsecure: 'Las conexiones desde el extranjero no exigirán verificación adicional por correo.',
    otpHint: 'Desactivar requiere código enviado a tu correo',
  },
  {
    key: 'require2FAForAdminsInChile',
    title: 'Exigir 2FA a Administradores dentro de Chile',
    description:
      'Define si las cuentas administradoras conectadas desde Chile (ej. Santiago) deben ingresar código 2FA en cada sesión.',
    group: 'auth',
    icon: KeyRound,
    dependsOnGlobal2FA: true,
    otpHint: 'Desactivar requiere código enviado a tu correo',
  },
  {
    key: 'passkeyAuthEnabled',
    title: 'Acceso Biométrico / PIN con Passkeys (FIDO2)',
    description:
      'Permite iniciar sesión y registrar credenciales biométricas (Windows Hello, Touch ID o llave de seguridad física).',
    group: 'auth',
    icon: Fingerprint,
    warningWhenInsecure: 'El acceso sin contraseña con Passkeys está temporalmente bloqueado en el servidor.',
    otpHint: 'Desactivar requiere código enviado a tu correo',
  },
  {
    key: 'strictLoginRateLimit',
    title: 'Rate-Limit Estricto Anti-Fuerza Bruta',
    description:
      'Activo: máximo 35 intentos/5 min por IP y 10/15 min por cuenta. Contingencia (desactivado): 120/5 min por IP y 30/15 min por cuenta para oficinas con NAT compartido.',
    group: 'auth',
    icon: Gauge,
    warningWhenInsecure:
      'Modo contingencia activo: los límites anti-fuerza bruta están flexibilizados (120/5 min IP · 30/15 min cuenta).',
    otpHint: 'Relajar límite requiere código enviado a tu correo',
  },
  {
    key: 'partnerPortalEnabled',
    title: 'Portal Compartible para Partners',
    description:
      'Habilita enlaces firmados de cotizaciones para lectura externa y firma de conformidad con código OTP de Partners.',
    group: 'services',
    icon: Globe,
    warningWhenInsecure: 'El portal externo para Partners se encuentra temporalmente suspendido (HTTP 503).',
    otpHint: 'Deshabilitar requiere código enviado a tu correo',
  },
  {
    key: 'aiProxyEnabled',
    title: 'Proxy de Inteligencia Artificial Corporativa',
    description:
      'Controla la disponibilidad del asistente de Preventa IA y extracción automática de BOMs en servidor.',
    group: 'services',
    icon: Bot,
    warningWhenInsecure: 'Las consultas al motor de Preventa IA están bloqueadas a nivel de servidor.',
    otpHint: 'Deshabilitar requiere código enviado a tu correo',
  },
  {
    key: 'maintenanceMode',
    title: 'Modo Mantenimiento Global',
    description:
      'Bloquea nuevos inicios de sesión (contraseña y Passkey) para cuentas no administradoras durante ventanas de mantención o incidentes.',
    group: 'services',
    icon: Wrench,
    inverted: true,
    warningWhenInsecure:
      'MODO MANTENIMIENTO ACTIVO: solo cuentas con rol Administrador pueden iniciar sesión en el sistema.',
    otpHint: 'Activar mantenimiento requiere código enviado a tu correo',
  },
  {
    key: 'exemptAccessoryArancelWithHardware',
    title: 'Regla Inteligente de Arancel: 0% en Accesorios cuando existe Hardware en el Estimate',
    description:
      'Activo (Nueva Regla): si cualquier línea del Estimate contiene Hardware principal, los accesorios con arancel quedan automáticamente en 0%; solo se cobra arancel (6%) si el Estimate contiene únicamente accesorios o licencias + accesorios. Desactivado (Configuración Anterior): cobra siempre el 6% de arancel en accesorios línea madre / "=" aunque exista Hardware.',
    group: 'commercial',
    icon: ShieldCheck,
    isCommercial: true,
    activeBadgeLabel: 'Nueva Regla (0% con HW)',
    inactiveBadgeLabel: 'Regla Anterior (6% Siempre)',
    otpHint: 'Cambio comercial inmediato en 1 clic',
  },
];

function requiresAdminEmailOtp(
  current: AdminSecurityPolicy,
  patch: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>>
): boolean {
  const disableKeys: AdminSecurityPolicyBooleanKey[] = [
    'global2FAEnabled',
    'require2FAForAdminsInChile',
    'require2FAOutsideChile',
    'turnstileEnabled',
    'passkeyAuthEnabled',
    'partnerPortalEnabled',
    'aiProxyEnabled',
    'strictLoginRateLimit',
    'identifierFirstLogin',
  ];
  for (const key of disableKeys) {
    if (patch[key] === false && current[key] !== false) {
      return true;
    }
  }
  if (patch.maintenanceMode === true && current.maintenanceMode !== true) {
    return true;
  }
  return false;
}

function formatSecondsMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface SecurityMasterOtpModalProps {
  pendingAction: PendingMasterAction | null;
  onClose: () => void;
  onConfirmWithOtp: (
    action: PendingMasterAction,
    otp: AdminSecurityOtpSubmission
  ) => Promise<{ ok: boolean; error?: string }>;
}

const SecurityMasterOtpModal: React.FC<SecurityMasterOtpModalProps> = ({
  pendingAction,
  onClose,
  onConfirmWithOtp,
}) => {
  const isOpen = Boolean(pendingAction);
  const { dialogProps, titleId } = useAccessibleModal({ isOpen, onClose });
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [challenge, setChallenge] = useState<AdminSecurityOtpChallenge | null>(null);
  const [code, setCode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [resendUntilMs, setResendUntilMs] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const otpReqSeqRef = useRef(0);

  const buildIntent = (action: PendingMasterAction): AdminSecurityOtpIntent | undefined => {
    if (action.kind === 'policy_patch' && action.patch) {
      return { action: 'set_security_policy', patch: action.patch };
    }
    if (action.kind === 'revoke_user' && action.targetUsername) {
      return { action: 'admin_revoke_user_sessions', targetUsername: action.targetUsername };
    }
    return undefined;
  };

  const sendOtp = useCallback(async (action: PendingMasterAction) => {
    const reqSeq = ++otpReqSeqRef.current;
    setSending(true);
    setErrorMsg('');
    setCode('');
    const res = await requestAdminSecurityChangeOtp(action.changeSummary, buildIntent(action));
    if (otpReqSeqRef.current !== reqSeq) return;
    setSending(false);
    if (!res.success || !res.challenge) {
      setChallenge(null);
      setErrorMsg(res.error || 'No se pudo enviar el código de seguridad a tu correo corporativo.');
      return;
    }
    setChallenge(res.challenge);
    setMaskedEmail(res.maskedEmail || 'tu correo de Administrador');
    const now = Date.now();
    setResendUntilMs(now + 30_000);
    setResendCooldown(30);
    setRemainingSeconds(Math.max(0, res.challenge.expiresAt - Math.floor(now / 1000)));
    setTimeout(() => inputRef.current?.focus(), 60);
  }, []);

  useEffect(() => {
    if (!pendingAction) {
      otpReqSeqRef.current += 1;
      setSending(false);
      setChallenge(null);
      setCode('');
      setErrorMsg('');
      setMaskedEmail('');
      setResendUntilMs(0);
      setResendCooldown(0);
      setRemainingSeconds(0);
      return;
    }
    void sendOtp(pendingAction);
  }, [pendingAction, sendOtp]);

  useEffect(() => {
    if (!isOpen) return;
    const syncTimers = () => {
      const now = Date.now();
      if (resendUntilMs > 0) {
        setResendCooldown(Math.max(0, Math.ceil((resendUntilMs - now) / 1000)));
      }
      if (challenge?.expiresAt) {
        setRemainingSeconds(Math.max(0, challenge.expiresAt - Math.floor(now / 1000)));
      }
    };
    syncTimers();
    const timer = window.setInterval(syncTimers, 1000);
    document.addEventListener('visibilitychange', syncTimers);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncTimers);
    };
  }, [isOpen, challenge?.expiresAt, resendUntilMs]);

  if (!pendingAction) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge || submitting) return;
    const cleanCode = code.replace(/\D+/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setErrorMsg('Ingresa los 6 dígitos del código enviado a tu correo.');
      return;
    }
    if (remainingSeconds <= 0) {
      setErrorMsg('El código expiró. Presiona "Reenviar código" para generar uno nuevo.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    const result = await onConfirmWithOtp(pendingAction, {
      ...challenge,
      code: cleanCode,
    });
    setSubmitting(false);
    if (result.ok) {
      onClose();
    } else {
      setErrorMsg(result.error || 'Código inválido o expirado.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        {...dialogProps}
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-slate-900 border border-amber-500/45 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-amber-950/70 via-slate-900 to-rose-950/60 border-b border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-sm font-black text-white">
                Autorización Maestra por Correo
              </h3>
              <p className="text-[11px] text-amber-200/90 mt-0.5">
                Validación obligatoria antes de reducir seguridad o ejecutar acciones críticas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
              Cambio a Autorizar
            </div>
            <div className="text-xs font-bold text-white">{pendingAction.title}</div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {pendingAction.riskDescription}
            </p>
          </div>

          {sending ? (
            <div className="py-5 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              <span>Enviando código de 6 dígitos a tu correo de Administrador...</span>
            </div>
          ) : challenge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  Enviado a <strong className="text-white">{maskedEmail}</strong>
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold ${
                    remainingSeconds <= 60 ? 'text-rose-400' : 'text-amber-300'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  {formatSecondsMmSs(remainingSeconds)}
                </span>
              </div>

              <div>
                <label
                  htmlFor="master-security-otp-input"
                  className="block text-[11px] font-bold text-slate-300 mb-1.5"
                >
                  Código de seguridad (6 dígitos)
                </label>
                <input
                  ref={inputRef}
                  id="master-security-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D+/g, '').slice(0, 6));
                    if (errorMsg) setErrorMsg('');
                  }}
                  disabled={submitting}
                  className="w-full text-center font-mono text-2xl tracking-[0.5em] py-3 px-4 rounded-xl bg-slate-950 border border-indigo-500/50 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-400/60"
                />
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Código de uso único, auditado en bitácora.</span>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || sending || submitting}
                  onClick={() => void sendOtp(pendingAction)}
                  className="text-cyan-300 hover:text-cyan-200 font-semibold disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0 ? `Reenviar en ${resendCooldown}s` : 'Reenviar código'}
                </button>
              </div>
            </div>
          ) : (
            <div className="py-2 flex justify-center">
              <button
                type="button"
                onClick={() => void sendOtp(pendingAction)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                Reintentar envío de código
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/45 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!challenge || sending || submitting || code.replace(/\D+/g, '').length !== 6}
              className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Verificando...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Confirmar y Aplicar</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AdminSecurityMasterPanelProps {
  compact?: boolean;
}

export const AdminSecurityMasterPanel: React.FC<AdminSecurityMasterPanelProps> = ({
  compact = false,
}) => {
  const { currentUser, setParams } = useCiscoAutomatedStore();
  const isAdmin = isAdminRole(currentUser);

  const [policy, setPolicy] = useState<AdminSecurityPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingMasterAction | null>(null);

  // Emergency User Revocation State
  const [revokeTarget, setRevokeTarget] = useState('');

  const loadPolicy = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    const res = await getAdminSecurityPolicy();
    if (res.success && res.policy) {
      setPolicy(res.policy);
    } else {
      setErrorMsg(res.error || 'No se pudo cargar la política maestra de seguridad desde el servidor.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadPolicy();
  }, [isAdmin, loadPolicy]);

  const posture = useMemo(() => {
    if (!policy) {
      return { activeCount: 0, totalCore: 9, isReduced: false, isMaintenance: false };
    }
    const coreChecks = [
      policy.identifierFirstLogin,
      policy.global2FAEnabled,
      policy.require2FAOutsideChile,
      policy.turnstileEnabled,
      policy.passkeyAuthEnabled,
      policy.partnerPortalEnabled,
      policy.aiProxyEnabled,
      policy.strictLoginRateLimit,
      !policy.maintenanceMode,
    ];
    const activeCount = coreChecks.filter(Boolean).length;
    const isReduced =
      !policy.identifierFirstLogin ||
      !policy.global2FAEnabled ||
      !policy.require2FAOutsideChile ||
      !policy.turnstileEnabled ||
      !policy.strictLoginRateLimit;
    return {
      activeCount,
      totalCore: coreChecks.length,
      isReduced,
      isMaintenance: policy.maintenanceMode,
    };
  }, [policy]);

  const needsSafeRestore = useMemo(() => {
    if (!policy) return false;
    return (
      !policy.identifierFirstLogin ||
      !policy.global2FAEnabled ||
      !policy.require2FAOutsideChile ||
      !policy.turnstileEnabled ||
      !policy.passkeyAuthEnabled ||
      !policy.partnerPortalEnabled ||
      !policy.aiProxyEnabled ||
      !policy.strictLoginRateLimit ||
      policy.maintenanceMode
    );
  }, [policy]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto p-6 rounded-2xl bg-slate-900 border border-rose-500/40 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
        <h2 className="text-base font-black text-white">Acceso Restringido al Administrador</h2>
        <p className="text-xs text-slate-400">
          El Panel Maestro de Seguridad solo está disponible para cuentas con rol Administrador.
        </p>
      </div>
    );
  }

  const executeDirectPatch = async (
    keyLabel: string,
    patch: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>>,
    successMessage: string
  ) => {
    if (!policy || savingKey) return;
    setSavingKey(keyLabel);
    setErrorMsg('');
    setStatusMsg('');
    const res = await updateAdminSecurityPolicy(patch);
    setSavingKey(null);
    if (!res.success || !res.policy) {
      setErrorMsg(res.error || 'No se pudo aplicar el cambio en el servidor.');
      return;
    }
    setPolicy(res.policy);
    saveLocalPlatformConfig({
      identifierFirstLogin: res.policy.identifierFirstLogin,
      exemptAccessoryArancelWithHardware: res.policy.exemptAccessoryArancelWithHardware,
    });
    setParams((prev) => ({
      ...prev,
      exemptAccessoryArancelWithHardware: res.policy!.exemptAccessoryArancelWithHardware,
    }));
    setStatusMsg(successMessage);
  };

  const handleToggleControl = (meta: SecurityControlMeta) => {
    if (!policy || savingKey) return;
    const nextValue = !policy[meta.key];
    const patch: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>> = { [meta.key]: nextValue };

    if (requiresAdminEmailOtp(policy, patch)) {
      const actionVerb = meta.inverted ? 'Activar' : 'Desactivar';
      setPendingAction({
        kind: 'policy_patch',
        title: `${actionVerb}: ${meta.title}`,
        changeSummary: `${actionVerb} ${meta.title} (${meta.key}=${String(nextValue)})`,
        riskDescription:
          meta.warningWhenInsecure ||
          'Esta modificación cambia la postura de seguridad del servidor corporativo y quedará registrada en la bitácora de auditoría.',
        patch,
      });
      return;
    }

    // Re-enabling a protection or exiting maintenance mode is instant 1-click hardening
    void executeDirectPatch(
      meta.key,
      patch,
      `${meta.title} ${nextValue ? 'activado' : 'desactivado'} y registrado en auditoría.`
    );
  };

  const handleRestoreSafeDefaults = () => {
    if (!policy || savingKey || !needsSafeRestore) return;
    // Solo endurece controles (jamás desactiva require2FAForAdminsInChile si el admin lo encendió),
    // por lo que el servidor lo permite en 1 clic sin requerir OTP.
    const safePatch: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>> = {
      identifierFirstLogin: true,
      global2FAEnabled: true,
      require2FAOutsideChile: true,
      turnstileEnabled: true,
      passkeyAuthEnabled: true,
      partnerPortalEnabled: true,
      aiProxyEnabled: true,
      strictLoginRateLimit: true,
      maintenanceMode: false,
    };
    void executeDirectPatch(
      'restore_safe',
      safePatch,
      'Valores seguros restaurados en servidor y registrados en bitácora de auditoría.'
    );
  };

  const handleStartRevokeUser = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = revokeTarget.trim().toLowerCase();
    if (!cleanUser || !/^[a-z0-9._-]{2,64}$/.test(cleanUser)) {
      setErrorMsg('Ingresa un nombre de usuario válido (ej. jmiranda o mskill) para revocar sus sesiones.');
      return;
    }
    setErrorMsg('');
    setPendingAction({
      kind: 'revoke_user',
      title: `Revocar todas las sesiones de @${cleanUser}`,
      changeSummary: `Revocar sesiones activas de todos los dispositivos del usuario ${cleanUser}`,
      riskDescription:
        'Esta acción rotará la sesión maestra de la cuenta y expulsará de inmediato todos los navegadores, teléfonos y sesiones Desktop abiertas de ese usuario.',
      targetUsername: cleanUser,
    });
  };

  const handleConfirmPendingWithOtp = async (
    action: PendingMasterAction,
    otp: AdminSecurityOtpSubmission
  ): Promise<{ ok: boolean; error?: string }> => {
    setErrorMsg('');
    setStatusMsg('');
    if (action.kind === 'policy_patch' && action.patch) {
      setSavingKey('otp_patch');
      const res = await updateAdminSecurityPolicy(action.patch, otp);
      setSavingKey(null);
      if (!res.success || !res.policy) {
        return { ok: false, error: res.error || 'No se pudo aplicar el cambio de seguridad.' };
      }
      setPolicy(res.policy);
      saveLocalPlatformConfig({ identifierFirstLogin: res.policy.identifierFirstLogin });
      setStatusMsg(`Cambio maestro autorizado por correo y aplicado: ${action.title}.`);
      return { ok: true };
    }

    if (action.kind === 'revoke_user' && action.targetUsername) {
      setSavingKey('otp_revoke');
      const res = await adminRevokeUserSessions(action.targetUsername, otp);
      setSavingKey(null);
      if (!res.success) {
        return { ok: false, error: res.error || 'No se pudieron revocar las sesiones del usuario.' };
      }
      setRevokeTarget('');
      setStatusMsg(
        `Sesiones activas revocadas para @${res.targetUsername || action.targetUsername}. Todos sus dispositivos fueron expulsados.`
      );
      return { ok: true };
    }

    return { ok: false, error: 'Acción no reconocida.' };
  };

  const renderControlCard = (meta: SecurityControlMeta) => {
    if (!policy) return null;
    const Icon = meta.icon;
    const checked = policy[meta.key];
    const isInsecureState = meta.isCommercial ? false : meta.inverted ? checked : !checked;
    const isDisabledByParent = Boolean(meta.dependsOnGlobal2FA && !policy.global2FAEnabled);
    const willRequireOtp = requiresAdminEmailOtp(policy, { [meta.key]: !checked });

    return (
      <div
        key={meta.key}
        className={`flex items-start justify-between gap-4 p-4 rounded-xl border transition-colors ${
          isInsecureState
            ? 'bg-amber-950/20 border-amber-500/40'
            : 'bg-slate-950/75 border-slate-800 hover:border-slate-700'
        }`}
      >
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Icon
              className={`w-4 h-4 shrink-0 ${
                isInsecureState ? 'text-amber-400' : 'text-indigo-400'
              }`}
            />
            <span className="text-xs font-bold text-white">{meta.title}</span>
            <span
              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                meta.inverted
                  ? checked
                    ? 'bg-rose-950 text-rose-300 border-rose-600/50'
                    : 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                  : checked
                    ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                    : 'bg-amber-950 text-amber-300 border-amber-600/50'
              }`}
            >
              {meta.isCommercial
                ? checked
                  ? meta.activeBadgeLabel || 'Nueva Regla'
                  : meta.inactiveBadgeLabel || 'Regla Anterior'
                : meta.inverted
                  ? checked
                    ? 'Activo (Bloqueo)'
                    : 'Inactivo (Normal)'
                  : checked
                    ? 'Activo'
                    : 'Desactivado'}
            </span>
            {willRequireOtp && !isDisabledByParent && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-950/80 text-indigo-300 border border-indigo-600/40">
                <Mail className="w-2.5 h-2.5" />
                Código al correo
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">{meta.description}</p>
          {isInsecureState && meta.warningWhenInsecure && (
            <p className="text-[11px] text-amber-300 font-semibold">{meta.warningWhenInsecure}</p>
          )}
          {isDisabledByParent && (
            <p className="text-[10px] text-slate-500 italic">
              Control inactivo mientras 2FA Global esté deshabilitado.
            </p>
          )}
        </div>

        <button
          id={`master-toggle-${meta.key}`}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={meta.title}
          disabled={Boolean(savingKey) || isDisabledByParent}
          onClick={() => handleToggleControl(meta)}
          title={willRequireOtp ? meta.otpHint : 'Aplicar en 1 clic'}
          className={`relative shrink-0 min-h-[44px] min-w-[60px] flex items-center justify-center rounded-xl transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            checked ? 'hover:bg-emerald-950/30' : 'hover:bg-slate-800/60'
          }`}
        >
          <span
            className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors ${
              meta.inverted
                ? checked
                  ? 'bg-rose-600 border-rose-400/60'
                  : 'bg-slate-800 border-slate-600'
                : checked
                  ? 'bg-emerald-600 border-emerald-400/60'
                  : 'bg-slate-800 border-slate-600'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                checked ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
        </button>
      </div>
    );
  };

  const authControls = SECURITY_CONTROLS.filter((c) => c.group === 'auth');
  const serviceControls = SECURITY_CONTROLS.filter((c) => c.group === 'services');
  const commercialControls = SECURITY_CONTROLS.filter((c) => c.group === 'commercial');

  return (
    <div className={compact ? 'space-y-4' : 'max-w-5xl mx-auto space-y-6'}>
      <section
        className="bg-slate-900/95 border border-slate-800 p-4 sm:p-6 rounded-2xl text-sm text-slate-200 space-y-5 shadow-xl"
        aria-label="Panel Maestro de Seguridad"
      >
        {/* Header + Posture Summary */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className={compact ? 'font-black text-white text-base' : 'font-black text-white text-xl'}>
                  Panel Maestro de Seguridad & Ciberseguridad
                </h1>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-950/80 text-rose-300 border border-rose-700/50">
                  Solo Administrador
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Deshabilitar o relajar cualquier protección exige validar un <strong className="text-slate-200">código temporal de 6 dígitos</strong> enviado a tu correo corporativo. Reactivar protecciones es inmediato en 1 clic.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {needsSafeRestore && (
              <button
                type="button"
                disabled={Boolean(savingKey) || loading}
                onClick={handleRestoreSafeDefaults}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-lg shadow-emerald-900/30"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restaurar Valores Seguros (1 Clic)</span>
              </button>
            )}
            <button
              type="button"
              disabled={loading || Boolean(savingKey)}
              onClick={() => void loadPolicy()}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Recargar política desde el servidor"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Live Posture Bar */}
        {!loading && policy && (
          <div
            className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
              posture.isMaintenance
                ? 'bg-rose-950/45 border-rose-500/45 text-rose-100'
                : posture.isReduced
                  ? 'bg-amber-950/45 border-amber-500/45 text-amber-100'
                  : 'bg-emerald-950/35 border-emerald-500/35 text-emerald-100'
            }`}
          >
            <div className="flex items-center gap-2.5 text-xs">
              {posture.isMaintenance || posture.isReduced ? (
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              )}
              <div>
                <strong className="font-black">
                  {posture.isMaintenance
                    ? 'Modo Mantenimiento Activo'
                    : posture.isReduced
                      ? 'Postura de Seguridad Reducida'
                      : 'Postura de Seguridad Óptima'}
                </strong>
                <span className="ml-2 text-[11px] opacity-85">
                  ({posture.activeCount}/{posture.totalCore} controles principales en estado seguro)
                </span>
              </div>
            </div>
            {policy.updatedAt && (
              <div className="text-[11px] opacity-85">
                Último cambio:{' '}
                <strong className="font-mono">{policy.updatedAt.slice(0, 19).replace('T', ' ')} UTC</strong>
                {policy.updatedBy ? <> por <strong>@{policy.updatedBy}</strong></> : null}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Consultando política maestra en servidor...</span>
          </div>
        ) : policy ? (
          <div className="space-y-6">
            {/* Group 1: Auth & Access */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-indigo-300 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5" />
                <span>Autenticación, Anti-Bot y Defensa de Acceso</span>
              </div>
              <div className="space-y-2.5">{authControls.map(renderControlCard)}</div>
            </div>

            {/* Group 2: External Services & Operational Continuity */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                <Wrench className="w-3.5 h-3.5" />
                <span>Servicios Externos y Continuidad Operacional</span>
              </div>
              <div className="space-y-2.5">{serviceControls.map(renderControlCard)}</div>
            </div>

            {/* Group 2B: Commercial Pricing Rules */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-purple-300 flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Política Comercial Global (Motor de Arancel Aduanero)</span>
              </div>
              <div className="space-y-2.5">{commercialControls.map(renderControlCard)}</div>
            </div>

            {/* Group 3: Emergency Master Actions */}
            <div className="p-4 rounded-xl bg-slate-950/85 border border-rose-900/45 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-rose-300 uppercase tracking-wider">
                  <UserX className="w-4 h-4" />
                  <span>Acción Maestra de Emergencia: Revocar Sesiones de un Usuario</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-950/80 text-rose-300 border border-rose-600/40">
                  <Mail className="w-2.5 h-2.5" />
                  Exige código al correo
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Expulsa de inmediato todos los navegadores, teléfonos y clientes Desktop conectados con una cuenta específica (útil ante extravío de equipo o sospecha de compromiso).
              </p>
              <form onSubmit={handleStartRevokeUser} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={revokeTarget}
                  onChange={(e) => setRevokeTarget(e.target.value)}
                  placeholder="Nombre de usuario exacto (ej. jmiranda)"
                  spellCheck={false}
                  autoCapitalize="none"
                  disabled={Boolean(savingKey)}
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-400"
                />
                <button
                  type="submit"
                  disabled={Boolean(savingKey) || !revokeTarget.trim()}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black transition disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  <UserX className="w-4 h-4" />
                  <span>Revocar Todos sus Dispositivos</span>
                </button>
              </form>
            </div>
          </div>
        ) : null}
      </section>

      <SecurityMasterOtpModal
        pendingAction={pendingAction}
        onClose={() => setPendingAction(null)}
        onConfirmWithOtp={handleConfirmPendingWithOtp}
      />
    </div>
  );
};
