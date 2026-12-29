// ============================================================================
// CISCO AUTOMATED v2.1 - SECURE RBAC LOGIN SCREEN
// Cloud-Hardened with 3-Attempt Account Lockout, Anti-BruteForce & Rate Limiting
// ============================================================================

import React, { useState, useEffect, useRef } from 'react';
import { UserSession } from '../core/types';
import {
  User,
  Lock,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Eye,
  EyeOff,
  Clock,
  Wifi,
  WifiOff,
  HardDrive,
  Sparkles,
  Fingerprint,
} from 'lucide-react';
import {
  isWebAuthnSupported,
  isCorporateSsoEnabled,
  loginWithPasskey,
} from '../modules/security/passkeyService';
import { fetchLoginSecurityConfig, setEdgeSessionToken } from '../modules/security/edgeSessionService';
// Lazy Firebase Auth import inside passkey flow keeps Login bundle minimal
import {
  CISCO_AUTOMATED_SEAL_DATA_URI,
  getSeasonalLoginLogo,
  getSeasonalTheme,
} from '../core/brandingLogos';
import { getFormattedAppVersion } from '../core/appVersion';
import {
  useOfflineMode,
  setManualOfflineMode,
} from '../core/storage/offlineModeManager';
import {
  getLocalPlatformConfig,
  saveLocalPlatformConfig,
} from '../core/storage/localPlatformConfig';
// Lazy Firestore import inside handleSubmit fallback keeps Login bundle minimal
import type { CloudUserRecord } from '../modules/cloud/types';
import { checkGeoLocation, sendTwoFactorOtp, type GeoLocationInfo, type OtpSessionState } from '../modules/security/twoFactorService';
import { requestEdgeSessionToken, clearEdgeSessionToken } from '../modules/security/edgeSessionService';
import { isTauriRuntime } from '../utils/edgeCors';
import { TurnstileWidget } from '../modules/security/TurnstileWidget';
import { TwoFactorModal } from '../modules/security/TwoFactorModal';
import { PrivacyNoticeModal } from './PrivacyNoticeModal';
import {
  authenticateDeviceOffline,
  enrollDeviceOfflineVerifier,
} from '../modules/security/offlineDeviceAuth';

function isLocalOrDesktopLogin(): boolean {
  if (typeof window === 'undefined') return true;
  if ((window as any).pywebview?.api || isTauriRuntime()) return true;
  const host = (window.location?.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || window.location?.protocol === 'file:';
}

interface LoginScreenProps {
  onLoginSuccess: (user: UserSession) => void;
}

interface SecurityState {
  failedAttempts: number;
  lockedUntil: number; // Timestamp in ms
  lastAttemptTime: number;
  recentRequestTimestamps: number[];
}

const SECURITY_STORAGE_KEY = 'cisco_auth_security_state';
const SAVED_PASSWORD_STORAGE_KEY = 'cisco_local_saved_pass_v1';
const MAX_FAILED_ATTEMPTS = 3;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const FLOOD_WINDOW_MS = 10 * 1000; // 10 seconds
const MAX_FLOOD_REQUESTS = 4;

// Política de seguridad estricta: jamás persistir contraseñas reversibles en localStorage.
// El autocompletado seguro lo gestiona el gestor nativo del navegador (autoComplete="current-password").
function encodePasswordToken(_pass: string): string {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
    }
  } catch {}
  return '';
}

function decodePasswordToken(_token: string): string {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
    }
  } catch {}
  return '';
}

function loadSecurityState(): SecurityState {
  try {
    const raw = localStorage.getItem(SECURITY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        failedAttempts: Number(parsed.failedAttempts) || 0,
        lockedUntil: Number(parsed.lockedUntil) || 0,
        lastAttemptTime: Number(parsed.lastAttemptTime) || 0,
        recentRequestTimestamps: Array.isArray(parsed.recentRequestTimestamps)
          ? parsed.recentRequestTimestamps
          : [],
      };
    }
  } catch {}
  return {
    failedAttempts: 0,
    lockedUntil: 0,
    lastAttemptTime: 0,
    recentRequestTimestamps: [],
  };
}

function saveSecurityState(state: SecurityState) {
  try {
    localStorage.setItem(SECURITY_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const { isOffline, isManualOffline } = useOfflineMode();
  const localConfig = getLocalPlatformConfig();
  const initialIdentifierFirst = localConfig.identifierFirstLogin !== false;

  const [serverIdentifierFirst, setServerIdentifierFirst] = useState<boolean>(() => initialIdentifierFirst);
  const [loginStep, setLoginStep] = useState<'identifier' | 'credentials'>('identifier');
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const [username, setUsername] = useState(() => {
    if (initialIdentifierFirst) return '';
    if (!localConfig.rememberLastUser) return '';
    const rawUser = (localConfig.lastUsername || '').trim();
    // Jamás autocompletar con 'pm_cisco' por defecto; solo mostrar si es un usuario legítimo guardado por el usuario
    return rawUser.toLowerCase() === 'pm_cisco' ? '' : rawUser;
  });

  const [password, setPassword] = useState(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const legacyStored = localStorage.getItem(SAVED_PASSWORD_STORAGE_KEY);
        if (legacyStored) {
          decodePasswordToken(legacyStored);
        }
      }
    } catch {}
    return '';
  });

  const [rememberUser, setRememberUser] = useState<boolean>(() => {
    return localConfig.rememberLastUser ?? true;
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Security Lockout & Countdown Timer State
  const [isLocked, setIsLocked] = useState(false);
  const [remainingLockSeconds, setRemainingLockSeconds] = useState(0);
  const [, setFailedCount] = useState(0);


  // Adaptive 2FA & Geolocation State
  const [geoInfo, setGeoInfo] = useState<GeoLocationInfo | null>(null);
  const [showTwoFactorModal, setShowTwoFactorModal] = useState(false);
  const [showPrivacyNotice, setShowPrivacyNotice] = useState(false);
  const [pendingUserSession, setPendingUserSession] = useState<UserSession | null>(null);
  const [pendingOtpSession, setPendingOtpSession] = useState<OtpSessionState | undefined>(undefined);
  const [pendingTwoFactorError, setPendingTwoFactorError] = useState<string | undefined>(undefined);
  const [pendingTwoFactorChallenge, setPendingTwoFactorChallenge] = useState<string | undefined>(undefined);
  const [pendingTwoFactorReason, setPendingTwoFactorReason] = useState<'international' | 'admin_policy' | undefined>(undefined);
  const [serverTurnstileEnabled, setServerTurnstileEnabled] = useState<boolean>(true);
  const [serverPasskeyEnabled, setServerPasskeyEnabled] = useState<boolean>(true);
  const [serverMaintenanceMode, setServerMaintenanceMode] = useState<boolean>(false);
  const [loginSecurityChecked, setLoginSecurityChecked] = useState<boolean>(() => isLocalOrDesktopLogin() || isOffline);
  const loginSecurityPromiseRef = useRef<Promise<boolean> | null>(null);
  const loginSecurityReqIdRef = useRef<number>(0);
  const submittingRef = useRef<boolean>(false);
  const pendingPasswordRef = useRef<string>('');
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileUnavailable, setTurnstileUnavailable] = useState<boolean>(false);
  const [isWaitingTurnstile, setIsWaitingTurnstile] = useState<boolean>(false);
  const [shouldLoadTurnstile, setShouldLoadTurnstile] = useState<boolean>(false);
  const [turnstileResetSeq, setTurnstileResetSeq] = useState<number>(0);
  const turnstileTokenRef = useRef<string>('');
  const turnstileUnavailableRef = useRef<boolean>(false);
  const turnstileWaitersRef = useRef<Array<(result: { token: string; unavailable: boolean; error?: string }) => void>>([]);
  const showTurnstileWidget = !isOffline && !isLocalOrDesktopLogin() && serverTurnstileEnabled;
  const resetTurnstileToken = () => {
    turnstileTokenRef.current = '';
    setTurnstileToken('');
    setTurnstileResetSeq((n) => n + 1);
  };
  const triggerTurnstileLoad = () => {
    if (loginSecurityChecked && showTurnstileWidget && !shouldLoadTurnstile) {
      setShouldLoadTurnstile(true);
    }
  };

  const resolveTurnstileWaiters = (result: { token: string; unavailable: boolean; error?: string }) => {
    const waiters = turnstileWaitersRef.current.splice(0);
    waiters.forEach((resolve) => resolve(result));
  };

  const waitForTurnstileToken = (
    timeoutMs = 10000
  ): Promise<{ token: string; unavailable: boolean; error?: string }> => {
    if (turnstileTokenRef.current) {
      return Promise.resolve({ token: turnstileTokenRef.current, unavailable: false });
    }
    if (turnstileUnavailableRef.current) {
      return Promise.resolve({ token: '', unavailable: true });
    }
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const wrapped = (res: { token: string; unavailable: boolean; error?: string }) => {
        if (timer) clearTimeout(timer);
        resolve(res);
      };
      turnstileWaitersRef.current.push(wrapped);
      timer = setTimeout(() => {
        turnstileWaitersRef.current = turnstileWaitersRef.current.filter((w) => w !== wrapped);
        resolve({ token: '', unavailable: false });
      }, timeoutMs);
    });
  };

  // Sync Cloud Users and check security on mount
  useEffect(() => {
    let cancelled = false;
    const reqId = ++loginSecurityReqIdRef.current;
    if (isOffline) {
      loginSecurityPromiseRef.current = null;
      turnstileTokenRef.current = '';
      turnstileUnavailableRef.current = false;
      setTurnstileToken('');
      setTurnstileUnavailable(false);
      // En modo offline asigna inmediatamente la geolocalización local sin realizar llamadas HTTP externas
      setGeoInfo({
        country: 'CL',
        city: 'Santiago',
        region: 'RM',
        ip: '127.0.0.1',
        isChile: true,
        requires2FA: false,
      });
    } else {
      // Detect Geolocation origin and server anti-bot login toggle
      checkGeoLocation()
        .then((info) => setGeoInfo(info))
        .catch(() => {
          setGeoInfo({
            country: 'CL',
            city: 'Santiago',
            region: 'RM',
            ip: '127.0.0.1',
            isChile: true,
            requires2FA: false,
          });
        });
      if (!isLocalOrDesktopLogin()) {
        setLoginSecurityChecked(false);
        const cfgPromise = fetchLoginSecurityConfig()
          .then((cfg) => {
            if (!cancelled && loginSecurityReqIdRef.current === reqId) {
              setServerTurnstileEnabled(cfg.turnstileEnabled);
              setServerPasskeyEnabled(cfg.passkeyAuthEnabled);
              setServerIdentifierFirst((prev) => {
                if (!prev && cfg.identifierFirstLogin) {
                  setLoginStep('identifier');
                  setUsername('');
                  setPassword('');
                }
                return cfg.identifierFirstLogin;
              });
              setServerMaintenanceMode(cfg.maintenanceMode);
              saveLocalPlatformConfig({ identifierFirstLogin: cfg.identifierFirstLogin });
            }
            return cfg.turnstileEnabled;
          })
          .catch(() => {
            if (!cancelled && loginSecurityReqIdRef.current === reqId) {
              setServerTurnstileEnabled(true);
              setServerPasskeyEnabled(true);
              setServerMaintenanceMode(false);
            }
            return true;
          })
          .finally(() => {
            if (!cancelled && loginSecurityReqIdRef.current === reqId) {
              setLoginSecurityChecked(true);
            }
          });
        loginSecurityPromiseRef.current = cfgPromise;
      } else {
        setLoginSecurityChecked(true);
      }
    }

    // 2. Clear any stale lock
    const state = loadSecurityState();
    const now = Date.now();

    if (state.lockedUntil > now) {
      setIsLocked(true);
      const remSec = Math.ceil((state.lockedUntil - now) / 1000);
      setRemainingLockSeconds(remSec);
      setFailedCount(state.failedAttempts);
    } else {
      if (state.lockedUntil > 0 && state.lockedUntil <= now) {
        saveSecurityState({
          ...state,
          failedAttempts: 0,
          lockedUntil: 0,
        });
        setIsLocked(false);
        setRemainingLockSeconds(0);
        setFailedCount(0);
      } else {
        setFailedCount(state.failedAttempts);
      }
    }
    return () => {
      cancelled = true;
    };
  }, [isOffline]);

  // Arranca el desafío invisible apenas la página termina de cargar y se confirma que está activo
  // (no bloquea el primer render, pero ya queda listo aunque el usuario use autocompletado y no haga clic en campos)
  useEffect(() => {
    if (!showTurnstileWidget || !loginSecurityChecked || shouldLoadTurnstile) return;
    const timer = window.setTimeout(() => {
      setShouldLoadTurnstile(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [showTurnstileWidget, loginSecurityChecked, shouldLoadTurnstile]);

  // Interval timer for live countdown
  useEffect(() => {
    if (!isLocked) return;
    const tick = () => {
      const state = loadSecurityState();
      const remaining = Math.max(0, Math.ceil((state.lockedUntil - Date.now()) / 1000));
      setRemainingLockSeconds(remaining);
      if (remaining === 0) {
        if (state.lockedUntil > 0) saveSecurityState({ ...state, failedAttempts: 0, lockedUntil: 0 });
        setIsLocked(false);
        setFailedCount(0);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isLocked]);

  const handleTwoFactorVerified = async (twoFactorProof?: string) => {
    setShowTwoFactorModal(false);
    const sessionToComplete = pendingUserSession;
    const challengePass = pendingPasswordRef.current;
    pendingPasswordRef.current = '';
    setPendingTwoFactorChallenge(undefined);

    if (sessionToComplete) {
      if (!isOffline && challengePass && twoFactorProof) {
        const edgeRes = await requestEdgeSessionToken(sessionToComplete.username, challengePass, {
          twoFactorProof,
        }).catch(() => ({ success: false, error: 'Error completando sesión Edge tras 2FA.' }));
        if (!edgeRes?.success) {
          clearEdgeSessionToken();
          setPendingUserSession(null);
          if (showTurnstileWidget) resetTurnstileToken();
          setErrorMsg(
            (edgeRes as any)?.error ||
              'La verificación 2FA se completó, pero no se pudo emitir la sesión segura en el servidor. Intenta iniciar sesión nuevamente.'
          );
          return;
        }
        if (challengePass) {
          void enrollDeviceOfflineVerifier(
            sessionToComplete.username,
            challengePass,
            sessionToComplete
          ).catch(() => {});
        }
      }
      onLoginSuccess(sessionToComplete);
      setPendingUserSession(null);
    }
  };

  const handleTwoFactorCancel = () => {
    pendingPasswordRef.current = '';
    setShowTwoFactorModal(false);
    setPendingUserSession(null);
    setPendingTwoFactorError(undefined);
    setPendingTwoFactorChallenge(undefined);
    setPendingTwoFactorReason(undefined);
    if (showTurnstileWidget) resetTurnstileToken();
    clearEdgeSessionToken();
    try {
      void (window as any).pywebview?.api?.logout_user?.();
    } catch {}
    setErrorMsg('Verificación 2FA cancelada. Se requiere autenticación de doble factor para conexiones internacionales.');
  };

  const formatCountdown = (totalSeconds: number): string => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleContinueToCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || isLoading) return;
    const cleanUser = username.trim();
    if (!cleanUser) {
      setErrorMsg('Por favor ingrese su usuario de sistema para continuar.');
      usernameInputRef.current?.focus();
      return;
    }
    if (!/^[a-zA-Z0-9._@-]{2,64}$/.test(cleanUser)) {
      setErrorMsg('Formato de usuario inválido. Verifica que no contenga espacios ni caracteres especiales.');
      usernameInputRef.current?.focus();
      return;
    }
    // Anti-enumeración (OWASP / NIST SP 800-63B): avanza siempre al Paso 2 sin consultar ni revelar si la cuenta existe
    setErrorMsg(null);
    setPassword('');
    setShowPassword(false);
    triggerTurnstileLoad();
    setLoginStep('credentials');
    window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  };

  const handleBackToIdentifier = () => {
    if (isLoading) return;
    setPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    setLoginStep('identifier');
    window.setTimeout(() => {
      usernameInputRef.current?.focus();
    }, 30);
  };

  const handlePasskeySignIn = async () => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await loginWithPasskey(username.trim());
      if (res.success && res.user) {
        if (res.token) {
          setEdgeSessionToken(
            res.token,
            res.expiresAt || Date.now() + 12 * 60 * 60 * 1000,
            res.user.username,
            res.user.role
          );
        }
        if (serverIdentifierFirst) {
          saveLocalPlatformConfig({ rememberLastUser: false, lastUsername: '' });
          try {
            if (typeof localStorage !== 'undefined') localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
          } catch {}
        }
        onLoginSuccess({
          username: res.user.username,
          full_name: res.user.full_name,
          role: res.user.role as any,
          email: res.user.email || '',
        });
      } else {
        setErrorMsg(res.error || 'No se pudo autenticar con Passkey.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || submittingRef.current) return;
    submittingRef.current = true;
    try {
      const cleanUser = username.trim().toLowerCase();
    const cleanPass = password;

    if (isLocked) {
      setErrorMsg(
        `⛔ Acceso bloqueado temporalmente por seguridad. Reintente en ${formatCountdown(
          remainingLockSeconds
        )}.`
      );
      return;
    }

    if (!cleanUser || !cleanPass) {
      setErrorMsg('Por favor ingrese usuario y contraseña.');
      return;
    }

    const now = Date.now();
    const secState = loadSecurityState();
    const recentRequests = (secState.recentRequestTimestamps || []).filter(
      (ts) => now - ts < FLOOD_WINDOW_MS
    );
    recentRequests.push(now);

    if (recentRequests.length > MAX_FLOOD_REQUESTS) {
      saveSecurityState({ ...secState, recentRequestTimestamps: recentRequests });
      setErrorMsg('⏳ Demasiados intentos en pocos segundos. Espera un momento antes de reintentar.');
      return;
    }

    let effectiveTurnstileToken = turnstileTokenRef.current || turnstileToken;
    let effectiveUnavailable = turnstileUnavailableRef.current || turnstileUnavailable;

    let resolvedTurnstileRequired = showTurnstileWidget;
    if (!loginSecurityChecked && !isOffline && !isLocalOrDesktopLogin()) {
      setIsWaitingTurnstile(true);
      setIsLoading(true);
      const pendingPolicy = loginSecurityPromiseRef.current;
      resolvedTurnstileRequired = pendingPolicy ? await pendingPolicy : true;
      setServerTurnstileEnabled(resolvedTurnstileRequired);
      setLoginSecurityChecked(true);
      setIsWaitingTurnstile(false);
    }

    if (resolvedTurnstileRequired && !effectiveTurnstileToken && !effectiveUnavailable) {
      if (!shouldLoadTurnstile) {
        setShouldLoadTurnstile(true);
      }
      setIsWaitingTurnstile(true);
      setIsLoading(true);
      setErrorMsg(null);
      const waitRes = await waitForTurnstileToken(10000);
      setIsWaitingTurnstile(false);
      effectiveTurnstileToken = waitRes.token;
      effectiveUnavailable = waitRes.unavailable;

      if (!effectiveTurnstileToken && !effectiveUnavailable) {
        setIsLoading(false);
        setErrorMsg('Por favor completa la verificación de seguridad antes de ingresar.');
        return;
      }
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      // 1. Desktop PyWebView Backend Authentication
      if ((window as any).pywebview?.api?.login_user) {
        const res = await (window as any).pywebview.api.login_user(cleanUser, cleanPass);
        if (res && res.success && res.user) {
          saveSecurityState({
            failedAttempts: 0,
            lockedUntil: 0,
            lastAttemptTime: now,
            recentRequestTimestamps: [],
          });
          if (!serverIdentifierFirst && rememberUser && cleanUser) {
            saveLocalPlatformConfig({
              rememberLastUser: true,
              lastUsername: cleanUser,
            });
            encodePasswordToken(cleanPass);
          } else {
            saveLocalPlatformConfig({
              rememberLastUser: false,
              lastUsername: '',
            });
            try {
              if (typeof localStorage !== 'undefined') {
                localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
              }
            } catch {}
          }

          let twoFactorChallenge: string | undefined;
          let currentGeo = geoInfo || (await checkGeoLocation());
          if (!geoInfo) setGeoInfo(currentGeo);

          if (!isOffline) {
            const edgeRes = await requestEdgeSessionToken(cleanUser, cleanPass, {
              ...(effectiveTurnstileToken ? { turnstileToken: effectiveTurnstileToken } : {}),
            });
            if (!edgeRes.success && !edgeRes.requires2FA) {
              try {
                await (window as any).pywebview?.api?.logout_user?.();
              } catch {}
              setErrorMsg(
                edgeRes.error ||
                  'No se pudo validar tu sesión con el servidor de seguridad Edge. Verifica tu conexión o activa Modo Offline.'
              );
              setIsLoading(false);
              return;
            }
            if (edgeRes.requires2FA) {
              twoFactorChallenge = edgeRes.twoFactorChallenge;
              if (edgeRes.geo) currentGeo = edgeRes.geo;
              if (edgeRes.twoFactorReason) setPendingTwoFactorReason(edgeRes.twoFactorReason);
            }
          }

          if (currentGeo.requires2FA && !isOffline && !twoFactorChallenge) {
            try {
              await (window as any).pywebview?.api?.logout_user?.();
            } catch {}
            setErrorMsg(
              '🔐 Verificación 2FA internacional requerida por seguridad. Contacta al administrador para habilitar el acceso remoto.'
            );
            setIsLoading(false);
            return;
          }

          if (currentGeo.requires2FA && !isOffline && twoFactorChallenge) {
            const otpRes = await sendTwoFactorOtp(cleanUser, res.user.email || '', currentGeo, twoFactorChallenge);
            pendingPasswordRef.current = cleanPass;
            setPendingTwoFactorChallenge(twoFactorChallenge);
            setPendingUserSession(res.user);
            setPendingOtpSession(otpRes.success ? otpRes.otpSession : undefined);
            setPendingTwoFactorError(
              otpRes.success
                ? undefined
                : otpRes.error || otpRes.message || 'No se pudo enviar el código 2FA por correo. Solicita desbloqueo o ingresa tu Código Maestro.'
            );
            setShowTwoFactorModal(true);
            setIsLoading(false);
            return;
          }
          onLoginSuccess(res.user);
          return;
        } else {
          const newFailed = secState.failedAttempts + 1;
          const willLock = newFailed >= MAX_FAILED_ATTEMPTS;
          const lockedUntil = willLock ? now + LOCKOUT_DURATION_MS : 0;

          saveSecurityState({
            failedAttempts: willLock ? MAX_FAILED_ATTEMPTS : newFailed,
            lockedUntil,
            lastAttemptTime: now,
            recentRequestTimestamps: recentRequests,
          });

          setFailedCount(newFailed);

          if (willLock) {
            setIsLocked(true);
            setRemainingLockSeconds(LOCKOUT_DURATION_MS / 1000);
            setErrorMsg('⛔ Acceso restringido temporalmente por motivos de seguridad.');
          } else {
            setErrorMsg('Usuario o contraseña incorrectos.');
          }
          return;
        }
      }

      // 2. Autenticación Segura Server-First (Cloudflare Edge + Firestore Auth)
      let foundUser: CloudUserRecord | null = null;
      let serverAuthHandled = false;

      if (!isOffline) {
        const edgeRes = await requestEdgeSessionToken(cleanUser, cleanPass, {
          ...(effectiveTurnstileToken ? { turnstileToken: effectiveTurnstileToken } : {}),
        });

        if (edgeRes.requires2FA && edgeRes.user) {
          saveSecurityState({
            failedAttempts: 0,
            lockedUntil: 0,
            lastAttemptTime: now,
            recentRequestTimestamps: [],
          });
          setFailedCount(0);
          const resolvedGeo = edgeRes.geo || {
            country: 'EXT',
            city: 'Desconocida',
            region: 'N/A',
            ip: '0.0.0.0',
            isChile: false,
            requires2FA: true,
          };
          setGeoInfo(resolvedGeo);
          const otpRes = await sendTwoFactorOtp(
            cleanUser,
            edgeRes.user.email || '',
            resolvedGeo,
            edgeRes.twoFactorChallenge
          );
          pendingPasswordRef.current = cleanPass;
          setPendingTwoFactorChallenge(edgeRes.twoFactorChallenge);
          setPendingTwoFactorReason(edgeRes.twoFactorReason);
          setPendingUserSession({
            username: cleanUser,
            full_name: edgeRes.user.full_name,
            role: edgeRes.user.role as any,
            email: edgeRes.user.email,
          });
          setPendingOtpSession(otpRes.success ? otpRes.otpSession : undefined);
          setPendingTwoFactorError(
            otpRes.success
              ? undefined
              : otpRes.error || otpRes.message || 'No se pudo enviar el código 2FA por correo. Solicita desbloqueo o ingresa tu Código Maestro.'
          );
          setShowTwoFactorModal(true);
          setIsLoading(false);
          return;
        }

        if (edgeRes.success && edgeRes.user) {
          serverAuthHandled = true;
          foundUser = {
            username: cleanUser,
            full_name: edgeRes.user.full_name,
            role: edgeRes.user.role as any,
            email: edgeRes.user.email,
            is_active: 1,
            created_at: new Date().toISOString(),
          };
        } else if (!edgeRes.isEdgeUnavailable) {
          const isCredentialRejection = edgeRes.status === 401;
          if (isCredentialRejection) {
            const newFailed = secState.failedAttempts + 1;
            const willLock = newFailed >= MAX_FAILED_ATTEMPTS;
            const lockedUntil = willLock ? now + LOCKOUT_DURATION_MS : 0;

            saveSecurityState({
              failedAttempts: willLock ? MAX_FAILED_ATTEMPTS : newFailed,
              lockedUntil,
              lastAttemptTime: now,
              recentRequestTimestamps: recentRequests,
            });

            setFailedCount(newFailed);
            if (willLock) {
              setIsLocked(true);
              setRemainingLockSeconds(LOCKOUT_DURATION_MS / 1000);
              setErrorMsg('⛔ Acceso restringido temporalmente por motivos de seguridad.');
              return;
            }
          }
          if (
            resolvedTurnstileRequired &&
            (edgeRes.status === 401 || edgeRes.status === 403 || edgeRes.status === 429 || edgeRes.status === 503)
          ) {
            resetTurnstileToken();
          }
          setErrorMsg(edgeRes.error || 'Usuario o contraseña incorrectos.');
          return;
        }
      }

      if (!serverAuthHandled && !isOffline && isTauriRuntime()) {
        setErrorMsg('La sesión de escritorio requiere conexión activa con el servidor de autenticación (o activar Modo Offline con credenciales previas).');
        return;
      }

      if (!serverAuthHandled) {
        if (isOffline) {
          const offlineRes = await authenticateDeviceOffline(cleanUser, cleanPass);
          if (!offlineRes.success) {
            if (offlineRes.reason === 'not_enrolled' || offlineRes.reason === 'expired' || offlineRes.reason === 'crypto_unavailable') {
              setErrorMsg(offlineRes.error);
              return;
            }

            const newFailed = secState.failedAttempts + 1;
            const willLock = newFailed >= MAX_FAILED_ATTEMPTS;
            const lockedUntil = willLock ? now + LOCKOUT_DURATION_MS : 0;

            saveSecurityState({
              failedAttempts: willLock ? MAX_FAILED_ATTEMPTS : newFailed,
              lockedUntil,
              lastAttemptTime: now,
              recentRequestTimestamps: recentRequests,
            });

            setFailedCount(newFailed);
            if (willLock) {
              setIsLocked(true);
              setRemainingLockSeconds(LOCKOUT_DURATION_MS / 1000);
              setErrorMsg('⛔ Acceso restringido temporalmente por motivos de seguridad.');
            } else {
              setErrorMsg(offlineRes.error);
            }
            return;
          }

          foundUser = {
            username: offlineRes.user.username,
            full_name: offlineRes.user.full_name,
            role: offlineRes.user.role,
            email: offlineRes.user.email || '',
            is_active: 1,
            created_at: new Date().toISOString(),
          };
        } else {
          setErrorMsg(
            'El servicio de autenticación corporativo no está disponible temporalmente. Intenta nuevamente en unos segundos o activa Modo Offline.'
          );
          return;
        }
      }

      if (!foundUser) {
        setErrorMsg('Usuario o contraseña incorrectos.');
        return;
      }

      // Reset security state on success
      saveSecurityState({
        failedAttempts: 0,
        lockedUntil: 0,
        lastAttemptTime: now,
        recentRequestTimestamps: [],
      });
      setFailedCount(0);

      if (!serverIdentifierFirst && rememberUser && cleanUser) {
        saveLocalPlatformConfig({
          rememberLastUser: true,
          lastUsername: cleanUser,
        });
        encodePasswordToken(cleanPass);
      } else {
        saveLocalPlatformConfig({
          rememberLastUser: false,
          lastUsername: '',
        });
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
          }
        } catch {}
      }

      if (!isOffline && !serverAuthHandled) {
        import('../modules/cloud/firestoreService')
          .then(({ saveCloudUser }) =>
            saveCloudUser({
              ...foundUser,
              last_login: new Date().toISOString(),
            })
          )
          .catch(() => {});
      }

      const userSession: UserSession = {
        username: cleanUser,
        full_name: foundUser.full_name,
        role: foundUser.role as any,
        email: foundUser.email,
      };

      if (!isOffline) {
        void enrollDeviceOfflineVerifier(cleanUser, cleanPass, userSession).catch(() => {});
      }

      onLoginSuccess(userSession);
      return;
    } catch (err: any) {
      setErrorMsg('Error de autenticación: ' + (err?.message || 'Fallo de conexión'));
    } finally {
      setIsLoading(false);
    }
    } finally {
      submittingRef.current = false;
    }
  };

  const seasonalTheme = getSeasonalTheme();
  const seasonalLogo = getSeasonalLoginLogo();
  const isChristmasTheme = seasonalTheme === 'christmas';
  const isSeasonalFeatured = seasonalTheme !== 'default';

  const festiveSnowflakes = isChristmasTheme
    ? [
        { left: '6%', size: 'text-xs', delay: '0s', duration: '11s', opacity: 'opacity-40' },
        { left: '14%', size: 'text-sm', delay: '-3s', duration: '14s', opacity: 'opacity-30' },
        { left: '23%', size: 'text-[10px]', delay: '-6s', duration: '10s', opacity: 'opacity-50' },
        { left: '34%', size: 'text-xs', delay: '-1.5s', duration: '13s', opacity: 'opacity-35' },
        { left: '46%', size: 'text-sm', delay: '-7s', duration: '15s', opacity: 'opacity-25' },
        { left: '58%', size: 'text-[10px]', delay: '-4s', duration: '12s', opacity: 'opacity-45' },
        { left: '69%', size: 'text-xs', delay: '-9s', duration: '13.5s', opacity: 'opacity-35' },
        { left: '78%', size: 'text-sm', delay: '-2s', duration: '11.5s', opacity: 'opacity-30' },
        { left: '87%', size: 'text-xs', delay: '-5.5s', duration: '14.5s', opacity: 'opacity-40' },
        { left: '94%', size: 'text-[10px]', delay: '-8s', duration: '10.5s', opacity: 'opacity-45' },
      ]
    : [];

  return (
    <div
      className={`min-h-dvh w-full flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-slate-100 selection:bg-indigo-500 selection:text-white relative overflow-x-hidden overflow-y-auto ${
        isChristmasTheme
          ? 'bg-gradient-to-br from-[#040b14] via-[#081726] to-[#1a0a12]'
          : 'bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/40'
      }`}
    >
      {/* Fondo Estacional Navideño Transparente + Nieve Sutil */}
      {isSeasonalFeatured && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden select-none z-0" aria-hidden="true">
          {/* Halo bokeh invernal de ambiente */}
          {isChristmasTheme && (
            <>
              <div className="absolute -top-32 left-1/4 w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl" />
              <div className="absolute bottom-0 right-1/5 w-[420px] h-[420px] bg-rose-600/15 rounded-full blur-3xl" />
              <div className="absolute top-1/3 -left-24 w-72 h-72 bg-amber-400/10 rounded-full blur-3xl" />
            </>
          )}

          {/* Logo Navideño / Estacional como marca de agua transparente centrada */}
          <div className="absolute inset-0 flex items-center justify-center">
            <img
              src={seasonalLogo}
              alt=""
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className={`w-[440px] h-[440px] sm:w-[620px] sm:h-[620px] object-contain ${
                isChristmasTheme ? 'opacity-[0.14]' : 'opacity-[0.10]'
              } [mask-image:radial-gradient(circle,black_22%,transparent_72%)]`}
            />
          </div>

          {/* Copos de nieve ligeros por CSS puro (GPU transform) */}
          {festiveSnowflakes.map((flake, idx) => (
            <span
              key={idx}
              className={`login-snowflake fixed top-0 text-sky-100/80 ${flake.size} ${flake.opacity}`}
              style={{
                left: flake.left,
                animationDelay: flake.delay,
                animationDuration: flake.duration,
              }}
            >
              ❄
            </span>
          ))}
        </div>
      )}

      <div className="w-full max-w-md login-pride-laser-shell relative z-10">
        {/* Halo luminoso y borde láser Cisco Pride girando lentamente por el rectángulo */}
        <div className="login-pride-laser-glow" aria-hidden="true" />
        <div
          className={`w-full rounded-3xl p-6 sm:p-7 shadow-2xl relative overflow-hidden z-10 ${
            isChristmasTheme
              ? 'bg-slate-900/72 backdrop-blur-2xl shadow-[0_24px_70px_-15px_rgba(16,185,129,0.22)]'
              : 'bg-slate-900/90 backdrop-blur-xl'
          }`}
        >

        {/* Subtle Ambient Glow */}
        <div
          className={`absolute -top-24 -left-24 w-48 h-48 rounded-full blur-3xl pointer-events-none ${
            isChristmasTheme ? 'bg-emerald-500/20' : 'bg-indigo-600/20'
          }`}
        />
        <div
          className={`absolute -bottom-24 -right-24 w-48 h-48 rounded-full blur-3xl pointer-events-none ${
            isChristmasTheme ? 'bg-rose-500/20' : 'bg-emerald-600/15'
          }`}
        />

        {/* Official Intcomex Metallic Brand Logo & Header */}
        <div className="text-center mb-5 relative z-10">
          <div
            className={`inline-flex items-center justify-center rounded-2xl bg-slate-950/90 shadow-2xl mb-3 overflow-hidden hover:scale-105 transition-transform relative ${
              isSeasonalFeatured
                ? isChristmasTheme
                  ? 'w-28 h-28 sm:w-32 sm:h-32 p-1 border-2 border-amber-300/45 ring-4 ring-emerald-500/15 shadow-[0_0_32px_rgba(16,185,129,0.28)]'
                  : 'w-28 h-28 sm:w-32 sm:h-32 p-1 border-2 border-indigo-400/40 shadow-indigo-600/25'
                : 'w-20 h-20 p-1.5 border-2 border-slate-700/80 shadow-indigo-600/20'
            }`}
          >
            <img
              src={seasonalLogo}
              alt="Logo oficial de Cisco Automated"
              onError={(e) => {
                e.currentTarget.src = CISCO_AUTOMATED_SEAL_DATA_URI;
              }}
              className={`w-full h-full rounded-xl ${isSeasonalFeatured ? 'object-cover' : 'object-contain'}`}
            />
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-2xl font-black tracking-tight text-white">Cisco Automated</h1>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                isChristmasTheme
                  ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500/50'
                  : 'bg-indigo-950 text-indigo-200 border-indigo-600/60'
              }`}
            >
              {getFormattedAppVersion()}
            </span>
          </div>
          <p
            className={`text-xs font-extrabold mt-1 uppercase tracking-widest ${
              isChristmasTheme ? 'text-amber-200/90' : 'text-indigo-300'
            }`}
          >
            Portal Corporativo &bull; Intcomex
          </p>
          {isChristmasTheme && (
            <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-emerald-950/90 via-slate-900/90 to-rose-950/90 border border-amber-400/35 text-[10px] font-bold text-amber-200 shadow-sm">
              <Sparkles className="w-3 h-3 text-amber-300" aria-hidden="true" />
              <span>Edición Navideña &bull; Felices Fiestas</span>
            </div>
          )}
        </div>

        {/* Security Lockout Banner (Active when locked) */}
        {isLocked && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-4 p-3.5 bg-rose-950/90 border border-rose-600 rounded-2xl text-rose-200 text-xs space-y-2 shadow-lg shadow-rose-950/50 animate-pulse"
          >
            <div className="flex items-center space-x-2.5 font-bold text-rose-200">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" aria-hidden="true" />
              <span>Acceso Temporalmente Restringido</span>
            </div>
            <p className="text-[11px] text-rose-200/95 leading-relaxed">
              El acceso se encuentra temporalmente restringido por motivos de seguridad institucional.
            </p>
            <div className="flex items-center justify-between pt-1 border-t border-rose-800/40 text-[11px]">
              <span className="flex items-center gap-1 text-rose-200 font-semibold">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" /> Tiempo de espera:
              </span>
              <span className="font-mono font-black text-rose-100 bg-rose-900/80 px-2.5 py-0.5 rounded-md border border-rose-700/50">
                {formatCountdown(remainingLockSeconds)}
              </span>
            </div>
          </div>
        )}

        {/* Warning / Error Alert (When not in full lockout) */}
        {!isLocked && errorMsg && (
          <div
            role="alert"
            aria-live="polite"
            className="mb-4 p-3 bg-rose-950/85 border border-rose-500/70 rounded-xl text-rose-100 text-xs flex items-center space-x-2.5"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span className="leading-snug">{errorMsg}</span>
          </div>
        )}

        {/* Device Offline/Online Mode Indicator & Quick Toggle */}
        <div className="mb-4 p-2.5 bg-slate-950/75 border border-slate-800 rounded-2xl flex items-center justify-between text-xs relative z-10">
          <div className="flex items-center space-x-2 text-slate-200">
            <HardDrive className="w-4 h-4 text-slate-300 shrink-0" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="text-xs font-bold text-slate-100">Perfil de este Computador</span>
              {isOffline && (
                <span className="text-[11px] text-slate-300">
                  Operación local aislada
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setManualOfflineMode(!isManualOffline)}
            aria-pressed={isOffline}
            aria-label={
              isOffline
                ? 'Modo Offline activo. Activar conexión Online con la nube'
                : 'Modo Online activo. Cambiar a Modo Offline local'
            }
            className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-[11px] font-black border transition-all cursor-pointer shadow-sm ${
              isOffline
                ? 'bg-amber-950/80 text-amber-200 border-amber-500/60 hover:bg-amber-900/90 hover:border-amber-400'
                : 'bg-emerald-950/80 text-emerald-200 border-emerald-500/60 hover:bg-emerald-900/90 hover:border-emerald-400'
            }`}
            title={
              isOffline
                ? 'Modo Offline activo en este PC. Clic para pasar a Online.'
                : 'Modo Online activo. Clic para activar Modo Offline en este PC.'
            }
          >
            {isOffline ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>MODO OFFLINE</span>
              </>
            ) : (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>ONLINE</span>
              </>
            )}
          </button>
        </div>

        {/* Formulario de Login: Dos Pasos (Identifier-First Seguro) o Clásico (configurable por Administrador) */}
        <form
          onSubmit={serverIdentifierFirst && loginStep === 'identifier' ? handleContinueToCredentials : handleLogin}
          onFocusCapture={triggerTurnstileLoad}
          onPointerDown={triggerTurnstileLoad}
          autoComplete={serverIdentifierFirst ? 'off' : 'on'}
          className="space-y-3.5 relative z-10"
        >
          {serverIdentifierFirst ? (
            <>
              {/* Indicador de progreso seguro de 2 pasos */}
              <div className="flex items-center justify-between text-[11px] px-1">
                <span className="font-bold text-indigo-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>
                    {loginStep === 'identifier' ? 'Paso 1 de 2 · Identificación' : 'Paso 2 de 2 · Verificación'}
                  </span>
                </span>
                <span className="text-[10px] font-semibold text-slate-400">
                  Sin guardado automático
                </span>
              </div>

              {loginStep === 'identifier' ? (
                <>
                  <div>
                    <label htmlFor="username" className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Usuario de Sistema
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <User className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <input
                        ref={usernameInputRef}
                        id="username"
                        name="login_identifier_step1"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Ingrese su usuario..."
                        autoComplete="off"
                        enterKeyHint="next"
                        spellCheck="false"
                        autoCorrect="off"
                        autoCapitalize="none"
                        disabled={isLocked || isLoading}
                        className="w-full min-h-[44px] bg-slate-950/85 border border-slate-700 rounded-xl pl-10 pr-4 py-2.5 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/40 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {showTurnstileWidget && shouldLoadTurnstile && (
                    <TurnstileWidget
                      theme="dark"
                      resetSignal={turnstileResetSeq}
                      onSuccess={(tok) => {
                        turnstileTokenRef.current = tok;
                        turnstileUnavailableRef.current = false;
                        setTurnstileToken(tok);
                        setTurnstileUnavailable(false);
                        resolveTurnstileWaiters({ token: tok, unavailable: false });
                      }}
                      onExpire={() => {
                        turnstileTokenRef.current = '';
                        setTurnstileToken('');
                      }}
                      onError={(errCode) => {
                        turnstileTokenRef.current = '';
                        setTurnstileToken('');
                        const isNetworkUnavailable = errCode === '110600' || errCode === '300030';
                        if (isNetworkUnavailable) {
                          turnstileUnavailableRef.current = true;
                          setTurnstileUnavailable(true);
                        }
                        resolveTurnstileWaiters({
                          token: '',
                          unavailable: isNetworkUnavailable,
                          error: errCode,
                        });
                      }}
                    />
                  )}

                  <button
                    type="submit"
                    disabled={isLocked || isLoading || !username.trim()}
                    className={`w-full mt-2 text-white font-bold py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-60 disabled:cursor-not-allowed group cursor-pointer focus:outline-none focus:ring-2 ${
                      isChristmasTheme
                        ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-500 hover:via-teal-500 hover:to-indigo-500 shadow-emerald-900/40 focus:ring-emerald-300 border border-amber-300/20'
                        : 'bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-600 shadow-indigo-600/30 focus:ring-indigo-300'
                    }`}
                  >
                    {isLocked ? (
                      <>
                        <ShieldAlert className="w-4 h-4 text-rose-300" aria-hidden="true" />
                        <span>Bloqueo Activo ({formatCountdown(remainingLockSeconds)})</span>
                      </>
                    ) : (
                      <>
                        <span>Continuar</span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  {!isOffline && serverPasskeyEnabled && isWebAuthnSupported() && !(window as any).pywebview?.api && (
                    <button
                      type="button"
                      disabled={isLocked || isLoading}
                      onClick={() => void handlePasskeySignIn()}
                      className="w-full mt-2 py-2.5 px-4 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-indigo-500/40 text-indigo-200 font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                      title="Iniciar sesión sin contraseña con Windows Hello, TouchID o llave de seguridad (FIDO2)"
                    >
                      <Fingerprint className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                      <span>Ingresar con Passkey (Biometría / PIN)</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  {/* Identidad confirmada en Paso 1 + botón Cambiar cuenta */}
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-950/90 border border-indigo-500/35 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0">
                        <User className="w-3.5 h-3.5" aria-hidden="true" />
                      </div>
                      <span className="font-mono text-xs font-bold text-white truncate">
                        {username.trim()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleBackToIdentifier}
                      disabled={isLoading}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                      <span>Cambiar</span>
                    </button>
                  </div>

                  {/* Passkey-First (FIDO2) promovido en Paso 2 */}
                  {!isOffline && serverPasskeyEnabled && isWebAuthnSupported() && !(window as any).pywebview?.api && (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        disabled={isLocked || isLoading}
                        onClick={() => void handlePasskeySignIn()}
                        className="w-full py-2.5 px-4 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-400/50 text-indigo-100 font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                        title="Iniciar sesión sin contraseña con Windows Hello, TouchID o llave de seguridad (FIDO2)"
                      >
                        <Fingerprint className="w-4 h-4 text-indigo-300" aria-hidden="true" />
                        <span>Verificar con Passkey (Biometría / PIN)</span>
                      </button>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500 uppercase tracking-wider">
                        <div className="flex-1 h-px bg-slate-800" />
                        <span>o ingresa tu contraseña</span>
                        <div className="flex-1 h-px bg-slate-800" />
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="password" className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Contraseña
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <input
                        ref={passwordInputRef}
                        id="password"
                        name="login_secret_step2"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        autoComplete="new-password"
                        enterKeyHint="go"
                        spellCheck="false"
                        disabled={isLocked || isLoading}
                        className="w-full min-h-[44px] bg-slate-950/85 border border-slate-700 rounded-xl pl-10 pr-12 py-2.5 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/40 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        aria-pressed={showPassword}
                        title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-300 hover:text-white focus:outline-none focus:text-indigo-300 transition-colors cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                      </button>
                    </div>
                  </div>

                  {showTurnstileWidget && shouldLoadTurnstile && (
                    <TurnstileWidget
                      theme="dark"
                      resetSignal={turnstileResetSeq}
                      onSuccess={(tok) => {
                        turnstileTokenRef.current = tok;
                        turnstileUnavailableRef.current = false;
                        setTurnstileToken(tok);
                        setTurnstileUnavailable(false);
                        resolveTurnstileWaiters({ token: tok, unavailable: false });
                      }}
                      onExpire={() => {
                        turnstileTokenRef.current = '';
                        setTurnstileToken('');
                      }}
                      onError={(errCode) => {
                        turnstileTokenRef.current = '';
                        setTurnstileToken('');
                        const isNetworkUnavailable = errCode === '110600' || errCode === '300030';
                        if (isNetworkUnavailable) {
                          turnstileUnavailableRef.current = true;
                          setTurnstileUnavailable(true);
                        }
                        resolveTurnstileWaiters({
                          token: '',
                          unavailable: isNetworkUnavailable,
                          error: errCode,
                        });
                      }}
                    />
                  )}

                  <button
                    type="submit"
                    disabled={isLocked || isLoading || !username.trim() || !password}
                    className={`w-full mt-2 text-white font-bold py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-60 disabled:cursor-not-allowed group cursor-pointer focus:outline-none focus:ring-2 ${
                      isChristmasTheme
                        ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-500 hover:via-teal-500 hover:to-indigo-500 shadow-emerald-900/40 focus:ring-emerald-300 border border-amber-300/20'
                        : 'bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-600 shadow-indigo-600/30 focus:ring-indigo-300'
                    }`}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" aria-hidden="true" />
                        <span>
                          {isWaitingTurnstile
                            ? 'Completando verificación de seguridad...'
                            : 'Verificando Credenciales...'}
                        </span>
                      </>
                    ) : isLocked ? (
                      <>
                        <ShieldAlert className="w-4 h-4 text-rose-300" aria-hidden="true" />
                        <span>Bloqueo Activo ({formatCountdown(remainingLockSeconds)})</span>
                      </>
                    ) : (
                      <>
                        <span>Iniciar Sesión</span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <div>
                <label htmlFor="username" className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Usuario de Sistema
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <input
                    ref={usernameInputRef}
                    id="username"
                    name="username"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUsername(val);
                      // Si el usuario borra o cambia el username y había contraseña guardada, limpiarla
                      if (!val.trim() && password) {
                        setPassword('');
                        try {
                          localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
                        } catch {}
                      }
                    }}
                    placeholder="Ingrese su usuario..."
                    autoComplete="username webauthn"
                    enterKeyHint="next"
                    spellCheck="false"
                    autoCorrect="off"
                    autoCapitalize="none"
                    disabled={isLocked || isLoading}
                    className="w-full min-h-[44px] bg-slate-950/85 border border-slate-700 rounded-xl pl-10 pr-4 py-2.5 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/40 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Contraseña
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <input
                    ref={passwordInputRef}
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="current-password"
                    enterKeyHint="go"
                    spellCheck="false"
                    disabled={isLocked || isLoading}
                    className="w-full min-h-[44px] bg-slate-950/85 border border-slate-700 rounded-xl pl-10 pr-12 py-2.5 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/40 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-300 hover:text-white focus:outline-none focus:text-indigo-300 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {/* Remember User Checkbox on this Device */}
              <div className="flex items-center justify-between pt-0.5">
                <label className="flex items-center space-x-2.5 min-h-[44px] text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberUser}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setRememberUser(val);
                      if (val) {
                        saveLocalPlatformConfig({
                          rememberLastUser: true,
                          lastUsername: username.trim(),
                        });
                        encodePasswordToken(password);
                      } else {
                        saveLocalPlatformConfig({
                          rememberLastUser: false,
                          lastUsername: '',
                        });
                        try {
                          localStorage.removeItem(SAVED_PASSWORD_STORAGE_KEY);
                        } catch {}
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-600 bg-slate-950 text-indigo-500 focus:ring-2 focus:ring-indigo-400 cursor-pointer"
                  />
                  <span className="text-xs text-slate-200 font-medium">Recordar usuario en este computador</span>
                </label>
              </div>

              {showTurnstileWidget && shouldLoadTurnstile && (
                <TurnstileWidget
                  theme="dark"
                  resetSignal={turnstileResetSeq}
                  onSuccess={(tok) => {
                    turnstileTokenRef.current = tok;
                    turnstileUnavailableRef.current = false;
                    setTurnstileToken(tok);
                    setTurnstileUnavailable(false);
                    resolveTurnstileWaiters({ token: tok, unavailable: false });
                  }}
                  onExpire={() => {
                    turnstileTokenRef.current = '';
                    setTurnstileToken('');
                  }}
                  onError={(errCode) => {
                    turnstileTokenRef.current = '';
                    setTurnstileToken('');
                    const isNetworkUnavailable = errCode === '110600' || errCode === '300030';
                    if (isNetworkUnavailable) {
                      turnstileUnavailableRef.current = true;
                      setTurnstileUnavailable(true);
                    }
                    resolveTurnstileWaiters({
                      token: '',
                      unavailable: isNetworkUnavailable,
                      error: errCode,
                    });
                  }}
                />
              )}

              <button
                type="submit"
                disabled={isLocked || isLoading || !username.trim() || !password}
                className={`w-full mt-2 text-white font-bold py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-60 disabled:cursor-not-allowed group cursor-pointer focus:outline-none focus:ring-2 ${
                  isChristmasTheme
                    ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-500 hover:via-teal-500 hover:to-indigo-500 shadow-emerald-900/40 focus:ring-emerald-300 border border-amber-300/20'
                    : 'bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-600 shadow-indigo-600/30 focus:ring-indigo-300'
                }`}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" aria-hidden="true" />
                    <span>
                      {isWaitingTurnstile
                        ? 'Completando verificación de seguridad...'
                        : 'Verificando Credenciales...'}
                    </span>
                  </>
                ) : isLocked ? (
                  <>
                    <ShieldAlert className="w-4 h-4 text-rose-300" aria-hidden="true" />
                    <span>Bloqueo Activo ({formatCountdown(remainingLockSeconds)})</span>
                  </>
                ) : (
                  <>
                    <span>Iniciar Sesión</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
                  </>
                )}
              </button>

              {!isOffline && serverPasskeyEnabled && isWebAuthnSupported() && !(window as any).pywebview?.api && (
                <button
                  type="button"
                  disabled={isLocked || isLoading}
                  onClick={() => void handlePasskeySignIn()}
                  className="w-full mt-2 py-2.5 px-4 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-indigo-500/40 text-indigo-200 font-bold text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                  title="Iniciar sesión sin contraseña con Windows Hello, TouchID o YubiKey (WebAuthn FIDO2)"
                >
                  <Fingerprint className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                  <span>Ingresar con Passkey (Biometría / PIN)</span>
                </button>
              )}
            </>
          )}

          {serverMaintenanceMode && !isOffline && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/45 text-amber-200 text-xs flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong>Modo mantenimiento activo.</strong> Solo cuentas administradoras pueden iniciar sesión temporalmente.
              </span>
            </div>
          )}

          {!isOffline && isCorporateSsoEnabled() && (
            <div className="mt-2 text-center text-[11px] text-slate-400">
              SSO Corporativo habilitado.
            </div>
          )}
        </form>

        {/* Footer */}
        <div className="mt-5 pt-4 border-t border-slate-800/80 text-center space-y-1.5">
          <div className="text-[11px] text-slate-300">
            © Cisco Automated &bull; Intcomex Chile SA
          </div>
          <button
            type="button"
            onClick={() => setShowPrivacyNotice(true)}
            className="text-[10px] text-slate-400 hover:text-indigo-300 underline cursor-pointer"
          >
            Aviso de Privacidad y Gobernanza de Datos (Chile)
          </button>
        </div>
        </div>
        <div className="login-pride-laser-border" aria-hidden="true" />
      </div>
      <PrivacyNoticeModal isOpen={showPrivacyNotice} onClose={() => setShowPrivacyNotice(false)} />

      {/* Adaptive 2FA Modal */}
      {showTwoFactorModal && pendingUserSession && (
        <TwoFactorModal
          isOpen={showTwoFactorModal}
          username={pendingUserSession.username}
          email={pendingUserSession.email || ''}
          geoInfo={geoInfo || { country: 'EXT', city: '', region: '', ip: '', isChile: false, requires2FA: true }}
          initialOtpSession={pendingOtpSession}
          initialErrorMsg={pendingTwoFactorError}
          reason={pendingTwoFactorReason}
          twoFactorChallenge={pendingTwoFactorChallenge}
          onVerified={handleTwoFactorVerified}
          onCancel={handleTwoFactorCancel}
        />
      )}
    </div>
  );
}
