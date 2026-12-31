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
  Eye,
  EyeOff,
  Clock,
  Wifi,
  WifiOff,
  HardDrive,
  Sparkles,
  Sun,
  Globe,
  Fingerprint,
} from 'lucide-react';
import {
  isWebAuthnSupported,
  loginWithPasskey,
} from '../modules/security/passkeyService';
import { fetchLoginSecurityConfig, setEdgeSessionToken } from '../modules/security/edgeSessionService';
// Lazy Firebase Auth import inside passkey flow keeps Login bundle minimal
import {
  CISCO_AUTOMATED_SEAL_DATA_URI,
  getNextSummerContinent,
  getSeasonalLoginLogo,
  getSeasonalTheme,
  resolveSummerContinentOnLoad,
  SUMMER_CONTINENT_CATALOG,
  type SummerContinentId,
} from '../core/brandingLogos';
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
  const [summerContinent, setSummerContinent] = useState<SummerContinentId>(() =>
    resolveSummerContinentOnLoad()
  );
  const [pendingUserSession, setPendingUserSession] = useState<UserSession | null>(null);
  const [pendingOtpSession, setPendingOtpSession] = useState<OtpSessionState | undefined>(undefined);
  const [pendingTwoFactorError, setPendingTwoFactorError] = useState<string | undefined>(undefined);
  const [pendingTwoFactorChallenge, setPendingTwoFactorChallenge] = useState<string | undefined>(undefined);
  const [pendingTwoFactorReason, setPendingTwoFactorReason] = useState<'international' | 'admin_policy' | undefined>(undefined);
  const [serverTurnstileEnabled, setServerTurnstileEnabled] = useState<boolean>(true);
  const [serverPasskeyEnabled, setServerPasskeyEnabled] = useState<boolean>(true);
  const [serverMaintenanceMode, setServerMaintenanceMode] = useState<boolean>(false);
  const serverIdentifierFirstRef = useRef<boolean>(serverIdentifierFirst);
  useEffect(() => {
    serverIdentifierFirstRef.current = serverIdentifierFirst;
  }, [serverIdentifierFirst]);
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
    turnstileUnavailableRef.current = false;
    setTurnstileToken('');
    setTurnstileUnavailable(false);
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
              if (cfg.identifierFirstLogin && !serverIdentifierFirstRef.current) {
                setLoginStep('identifier');
                setUsername('');
                setPassword('');
              }
              serverIdentifierFirstRef.current = cfg.identifierFirstLogin;
              setServerIdentifierFirst(cfg.identifierFirstLogin);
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
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsLoading(true);
    try {
      setShowTwoFactorModal(false);
      const sessionToComplete = pendingUserSession;
      const challengePass = pendingPasswordRef.current;
      pendingPasswordRef.current = '';
      setPendingTwoFactorChallenge(undefined);

      if (sessionToComplete) {
        if (isOffline || !challengePass || !twoFactorProof) {
          clearEdgeSessionToken();
          try {
            void (window as any).pywebview?.api?.logout_user?.();
          } catch {}
          setPendingUserSession(null);
          if (showTurnstileWidget) resetTurnstileToken();
          setErrorMsg(
            'Falta la confirmación segura 2FA o se perdió la conexión para emitir la sesión en el servidor. Intenta iniciar sesión nuevamente.'
          );
          return;
        }
        const edgeRes = await requestEdgeSessionToken(sessionToComplete.username, challengePass, {
          twoFactorProof,
        }).catch(() => ({ success: false, error: 'Error completando sesión Edge tras 2FA.' }));
        if (!edgeRes?.success) {
          clearEdgeSessionToken();
          try {
            void (window as any).pywebview?.api?.logout_user?.();
          } catch {}
          setPendingUserSession(null);
          if (showTurnstileWidget) resetTurnstileToken();
          setErrorMsg(
            (edgeRes as any)?.error ||
              'La verificación 2FA se completó, pero no se pudo emitir la sesión segura en el servidor. Intenta iniciar sesión nuevamente.'
          );
          return;
        }
        void enrollDeviceOfflineVerifier(
          sessionToComplete.username,
          challengePass,
          sessionToComplete
        ).catch(() => {});
        onLoginSuccess(sessionToComplete);
        setPendingUserSession(null);
      }
    } finally {
      setIsLoading(false);
      submittingRef.current = false;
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
  const isSummerTheme = seasonalTheme === 'summer';
  const isChristmasTheme = seasonalTheme === 'christmas';
  const isSeasonalFeatured = seasonalTheme !== 'default';
  const activeContinentMeta = SUMMER_CONTINENT_CATALOG[summerContinent];

  const summerVisualByContinent: Record<
    SummerContinentId,
    {
      pageBg: string;
      cardBg: string;
      laserClass: string;
      submitBtn: string;
      subtitleGradient: string;
      badgeClass: string;
      badgeIconClass: string;
      haloTop: string;
      haloLeft: string;
      haloRight: string;
      haloBottom: string;
      sunOrb: string;
      rayA: string;
      rayB: string;
      cardGlowTop: string;
      cardGlowBottom: string;
      logoAura: string;
      logoFrame: string;
      logoWash: string;
      sunBadge: string;
      sunIconColor: string;
      badgeWaveStops: [string, string, string];
      wave1Stops: [string, string, string];
      wave2Stops: [string, string, string];
      wave3Stops: [string, string, string];
      motePalette: string[];
    }
  > = {
    america: {
      pageBg: 'bg-[radial-gradient(ellipse_at_top,_#164e63_0%,_#0c2a44_36%,_#24163b_70%,_#3d1329_100%)]',
      cardBg: 'bg-[#061826]/78 backdrop-blur-2xl shadow-[0_28px_80px_-14px_rgba(251,146,60,0.34)]',
      laserClass: 'login-summer-laser-shell',
      submitBtn: 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:from-amber-400 hover:via-orange-400 hover:to-rose-400 shadow-orange-600/40 focus:ring-amber-300 border border-amber-200/35',
      subtitleGradient: 'text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-orange-200 to-cyan-200',
      badgeClass: 'bg-gradient-to-r from-amber-500/25 via-orange-500/25 to-cyan-500/25 border-amber-300/50 text-amber-100 shadow-[0_0_16px_rgba(251,146,60,0.3)] hover:border-amber-200/80',
      badgeIconClass: 'text-amber-300',
      haloTop: 'bg-gradient-to-b from-amber-400/30 via-orange-500/20 to-rose-500/10',
      haloLeft: 'bg-cyan-400/20',
      haloRight: 'bg-rose-500/20',
      haloBottom: 'bg-teal-400/20',
      sunOrb: 'bg-gradient-to-b from-yellow-200 via-amber-400 to-rose-500 shadow-[0_0_120px_rgba(251,146,60,0.65)]',
      rayA: 'rgba(253, 224, 71, 0.15)',
      rayB: 'rgba(251, 146, 60, 0.11)',
      cardGlowTop: 'bg-amber-400/25',
      cardGlowBottom: 'bg-cyan-400/22',
      logoAura: 'from-cyan-400/35 via-amber-400/40 to-rose-400/35',
      logoFrame: 'border-amber-300/65 ring-cyan-400/20 shadow-[0_0_38px_rgba(251,146,60,0.42)]',
      logoWash: 'from-cyan-400/15 via-transparent to-amber-300/20',
      sunBadge: 'from-yellow-200 via-amber-400 to-orange-500 border-amber-100/80 shadow-[0_0_20px_rgba(251,191,36,0.85)]',
      sunIconColor: 'text-amber-950',
      badgeWaveStops: ['#06b6d4', '#2dd4bf', '#fbbf24'],
      wave1Stops: ['#0891b2', '#2dd4bf', '#f59e0b'],
      wave2Stops: ['#06b6d4', '#0d9488', '#fb7185'],
      wave3Stops: ['#022c3a', '#0e7490', '#134e4a'],
      motePalette: [
        'bg-amber-300 shadow-[0_0_12px_#fcd34d]',
        'bg-cyan-300 shadow-[0_0_10px_#67e8f9]',
        'bg-orange-300 shadow-[0_0_14px_#fdba74]',
        'bg-rose-300 shadow-[0_0_12px_#fda4af]',
      ],
    },
    europe: {
      pageBg: 'bg-[radial-gradient(ellipse_at_top,_#0369a1_0%,_#1e3a8a_38%,_#1e1b4b_72%,_#0f172a_100%)]',
      cardBg: 'bg-[#081733]/78 backdrop-blur-2xl shadow-[0_28px_80px_-14px_rgba(56,189,248,0.34)]',
      laserClass: 'login-summer-laser-shell login-summer-laser-europe',
      submitBtn: 'bg-gradient-to-r from-sky-500 via-blue-600 to-amber-500 hover:from-sky-400 hover:via-blue-500 hover:to-amber-400 shadow-sky-600/40 focus:ring-sky-300 border border-sky-200/35',
      subtitleGradient: 'text-transparent bg-clip-text bg-gradient-to-r from-sky-200 via-yellow-200 to-blue-200',
      badgeClass: 'bg-gradient-to-r from-sky-500/25 via-blue-500/25 to-amber-400/25 border-sky-300/50 text-sky-100 shadow-[0_0_16px_rgba(56,189,248,0.32)] hover:border-sky-200/80',
      badgeIconClass: 'text-yellow-300',
      haloTop: 'bg-gradient-to-b from-yellow-200/28 via-sky-400/22 to-blue-600/12',
      haloLeft: 'bg-sky-400/22',
      haloRight: 'bg-amber-300/18',
      haloBottom: 'bg-blue-500/24',
      sunOrb: 'bg-gradient-to-b from-yellow-100 via-amber-300 to-sky-400 shadow-[0_0_120px_rgba(250,204,21,0.58)]',
      rayA: 'rgba(254, 240, 138, 0.16)',
      rayB: 'rgba(56, 189, 248, 0.11)',
      cardGlowTop: 'bg-sky-400/25',
      cardGlowBottom: 'bg-amber-300/22',
      logoAura: 'from-sky-400/35 via-yellow-300/40 to-blue-500/35',
      logoFrame: 'border-sky-300/65 ring-amber-300/25 shadow-[0_0_38px_rgba(56,189,248,0.42)]',
      logoWash: 'from-sky-400/18 via-transparent to-yellow-200/20',
      sunBadge: 'from-yellow-100 via-yellow-300 to-amber-400 border-sky-100/80 shadow-[0_0_20px_rgba(250,204,21,0.85)]',
      sunIconColor: 'text-blue-950',
      badgeWaveStops: ['#0284c7', '#38bdf8', '#fde047'],
      wave1Stops: ['#1d4ed8', '#38bdf8', '#facc15'],
      wave2Stops: ['#0284c7', '#2563eb', '#93c5fd'],
      wave3Stops: ['#0c1e4a', '#1e3a8a', '#0369a1'],
      motePalette: [
        'bg-yellow-200 shadow-[0_0_12px_#fef08a]',
        'bg-sky-300 shadow-[0_0_12px_#7dd3fc]',
        'bg-blue-200 shadow-[0_0_10px_#bfdbfe]',
        'bg-amber-300 shadow-[0_0_12px_#fcd34d]',
      ],
    },
    asia: {
      pageBg: 'bg-[radial-gradient(ellipse_at_top,_#881337_0%,_#4c1d4f_38%,_#2e1065_70%,_#0f172a_100%)]',
      cardBg: 'bg-[#1c0b24]/78 backdrop-blur-2xl shadow-[0_28px_80px_-14px_rgba(244,63,94,0.34)]',
      laserClass: 'login-summer-laser-shell login-summer-laser-asia',
      submitBtn: 'bg-gradient-to-r from-rose-500 via-pink-600 to-amber-500 hover:from-rose-400 hover:via-pink-500 hover:to-amber-400 shadow-rose-600/40 focus:ring-rose-300 border border-rose-200/35',
      subtitleGradient: 'text-transparent bg-clip-text bg-gradient-to-r from-rose-200 via-amber-200 to-pink-200',
      badgeClass: 'bg-gradient-to-r from-rose-500/25 via-fuchsia-500/25 to-amber-400/25 border-rose-300/50 text-rose-100 shadow-[0_0_16px_rgba(244,63,94,0.34)] hover:border-rose-200/80',
      badgeIconClass: 'text-amber-300',
      haloTop: 'bg-gradient-to-b from-rose-400/32 via-amber-400/22 to-fuchsia-600/12',
      haloLeft: 'bg-pink-400/22',
      haloRight: 'bg-amber-400/22',
      haloBottom: 'bg-fuchsia-500/20',
      sunOrb: 'bg-gradient-to-b from-amber-100 via-rose-400 to-red-600 shadow-[0_0_120px_rgba(244,63,94,0.68)]',
      rayA: 'rgba(251, 113, 133, 0.16)',
      rayB: 'rgba(253, 224, 71, 0.11)',
      cardGlowTop: 'bg-rose-400/25',
      cardGlowBottom: 'bg-amber-400/22',
      logoAura: 'from-rose-400/35 via-amber-300/40 to-fuchsia-400/35',
      logoFrame: 'border-rose-300/65 ring-amber-300/25 shadow-[0_0_38px_rgba(244,63,94,0.44)]',
      logoWash: 'from-rose-400/16 via-transparent to-amber-300/22',
      sunBadge: 'from-amber-200 via-rose-400 to-red-500 border-rose-100/80 shadow-[0_0_20px_rgba(244,63,94,0.85)]',
      sunIconColor: 'text-rose-950',
      badgeWaveStops: ['#e11d48', '#fb7185', '#fbbf24'],
      wave1Stops: ['#be123c', '#f472b6', '#fbbf24'],
      wave2Stops: ['#9d174d', '#c026d3', '#fda4af'],
      wave3Stops: ['#2e0829', '#581c87', '#881337'],
      motePalette: [
        'bg-pink-300 shadow-[0_0_12px_#f9a8d4]',
        'bg-amber-300 shadow-[0_0_12px_#fcd34d]',
        'bg-rose-300 shadow-[0_0_12px_#fda4af]',
        'bg-yellow-200 shadow-[0_0_10px_#fef08a]',
      ],
    },
    africa: {
      pageBg: 'bg-[radial-gradient(ellipse_at_top,_#b45309_0%,_#7c2d12_38%,_#451a03_72%,_#1c0f07_100%)]',
      cardBg: 'bg-[#1f1008]/80 backdrop-blur-2xl shadow-[0_28px_80px_-14px_rgba(245,158,11,0.38)]',
      laserClass: 'login-summer-laser-shell login-summer-laser-africa',
      submitBtn: 'bg-gradient-to-r from-amber-500 via-orange-600 to-red-600 hover:from-amber-400 hover:via-orange-500 hover:to-red-500 shadow-amber-600/45 focus:ring-amber-300 border border-amber-200/35',
      subtitleGradient: 'text-transparent bg-clip-text bg-gradient-to-r from-yellow-200 via-amber-300 to-orange-200',
      badgeClass: 'bg-gradient-to-r from-amber-500/28 via-orange-600/28 to-yellow-500/25 border-amber-300/55 text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.36)] hover:border-amber-200/85',
      badgeIconClass: 'text-yellow-300',
      haloTop: 'bg-gradient-to-b from-yellow-300/32 via-amber-500/24 to-orange-700/14',
      haloLeft: 'bg-orange-500/22',
      haloRight: 'bg-amber-400/22',
      haloBottom: 'bg-orange-600/24',
      sunOrb: 'bg-gradient-to-b from-yellow-100 via-amber-400 to-orange-600 shadow-[0_0_130px_rgba(245,158,11,0.72)]',
      rayA: 'rgba(253, 224, 71, 0.17)',
      rayB: 'rgba(234, 88, 12, 0.12)',
      cardGlowTop: 'bg-amber-400/28',
      cardGlowBottom: 'bg-orange-500/24',
      logoAura: 'from-yellow-300/35 via-amber-500/40 to-orange-500/35',
      logoFrame: 'border-amber-300/70 ring-orange-400/25 shadow-[0_0_38px_rgba(245,158,11,0.46)]',
      logoWash: 'from-orange-500/18 via-transparent to-yellow-300/22',
      sunBadge: 'from-yellow-100 via-amber-400 to-orange-600 border-yellow-100/80 shadow-[0_0_20px_rgba(245,158,11,0.9)]',
      sunIconColor: 'text-amber-950',
      badgeWaveStops: ['#d97706', '#f59e0b', '#fde047'],
      wave1Stops: ['#b45309', '#f59e0b', '#fde68a'],
      wave2Stops: ['#9a3412', '#d97706', '#fb923c'],
      wave3Stops: ['#2b1206', '#5a230b', '#7c2d12'],
      motePalette: [
        'bg-yellow-200 shadow-[0_0_12px_#fef08a]',
        'bg-amber-400 shadow-[0_0_12px_#fbbf24]',
        'bg-orange-300 shadow-[0_0_14px_#fdba74]',
        'bg-amber-200 shadow-[0_0_10px_#fde68a]',
      ],
    },
    oceania: {
      pageBg: 'bg-[radial-gradient(ellipse_at_top,_#0f766e_0%,_#0e4f68_38%,_#082f49_72%,_#042f2e_100%)]',
      cardBg: 'bg-[#041d24]/78 backdrop-blur-2xl shadow-[0_28px_80px_-14px_rgba(20,184,166,0.36)]',
      laserClass: 'login-summer-laser-shell login-summer-laser-oceania',
      submitBtn: 'bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:via-teal-400 hover:to-cyan-400 shadow-teal-600/45 focus:ring-teal-300 border border-teal-200/35',
      subtitleGradient: 'text-transparent bg-clip-text bg-gradient-to-r from-emerald-200 via-teal-200 to-amber-200',
      badgeClass: 'bg-gradient-to-r from-emerald-500/25 via-teal-500/25 to-cyan-500/25 border-teal-300/55 text-teal-100 shadow-[0_0_16px_rgba(20,184,166,0.34)] hover:border-teal-200/85',
      badgeIconClass: 'text-lime-300',
      haloTop: 'bg-gradient-to-b from-lime-200/25 via-teal-400/24 to-cyan-500/14',
      haloLeft: 'bg-emerald-400/22',
      haloRight: 'bg-cyan-400/24',
      haloBottom: 'bg-teal-400/24',
      sunOrb: 'bg-gradient-to-b from-lime-100 via-teal-300 to-cyan-500 shadow-[0_0_120px_rgba(45,212,191,0.65)]',
      rayA: 'rgba(167, 243, 208, 0.15)',
      rayB: 'rgba(34, 211, 238, 0.12)',
      cardGlowTop: 'bg-emerald-400/25',
      cardGlowBottom: 'bg-cyan-400/24',
      logoAura: 'from-emerald-400/35 via-teal-300/40 to-cyan-400/35',
      logoFrame: 'border-teal-300/65 ring-emerald-400/25 shadow-[0_0_38px_rgba(20,184,166,0.44)]',
      logoWash: 'from-emerald-400/18 via-transparent to-cyan-300/20',
      sunBadge: 'from-lime-100 via-teal-300 to-cyan-500 border-teal-100/80 shadow-[0_0_20px_rgba(45,212,191,0.85)]',
      sunIconColor: 'text-teal-950',
      badgeWaveStops: ['#10b981', '#2dd4bf', '#22d3ee'],
      wave1Stops: ['#059669', '#2dd4bf', '#38bdf8'],
      wave2Stops: ['#0d9488', '#06b6d4', '#a7f3d0'],
      wave3Stops: ['#022c22', '#0f766e', '#155e75'],
      motePalette: [
        'bg-emerald-300 shadow-[0_0_12px_#6ee7b7]',
        'bg-cyan-300 shadow-[0_0_12px_#67e8f9]',
        'bg-teal-200 shadow-[0_0_12px_#99f6e4]',
        'bg-lime-200 shadow-[0_0_10px_#d9f99d]',
      ],
    },
    antarctica: {
      pageBg: 'bg-[radial-gradient(ellipse_at_top,_#155e75_0%,_#1e3a5f_38%,_#0f172a_72%,_#082f49_100%)]',
      cardBg: 'bg-[#071829]/80 backdrop-blur-2xl shadow-[0_28px_80px_-14px_rgba(56,189,248,0.34)]',
      laserClass: 'login-summer-laser-shell login-summer-laser-antarctica',
      submitBtn: 'bg-gradient-to-r from-cyan-500 via-sky-500 to-amber-400 hover:from-cyan-400 hover:via-sky-400 hover:to-amber-300 shadow-cyan-600/40 focus:ring-cyan-300 border border-cyan-200/35',
      subtitleGradient: 'text-transparent bg-clip-text bg-gradient-to-r from-cyan-200 via-sky-100 to-amber-200',
      badgeClass: 'bg-gradient-to-r from-cyan-500/25 via-sky-500/25 to-amber-300/25 border-cyan-300/50 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.32)] hover:border-cyan-200/85',
      badgeIconClass: 'text-amber-200',
      haloTop: 'bg-gradient-to-b from-amber-200/26 via-cyan-300/22 to-sky-600/12',
      haloLeft: 'bg-teal-300/20',
      haloRight: 'bg-sky-400/22',
      haloBottom: 'bg-cyan-400/20',
      sunOrb: 'bg-gradient-to-b from-amber-100 via-amber-300 to-cyan-300 shadow-[0_0_120px_rgba(253,224,71,0.52)]',
      rayA: 'rgba(186, 230, 253, 0.16)',
      rayB: 'rgba(253, 230, 138, 0.12)',
      cardGlowTop: 'bg-cyan-300/25',
      cardGlowBottom: 'bg-amber-300/20',
      logoAura: 'from-cyan-300/35 via-sky-300/40 to-amber-300/35',
      logoFrame: 'border-cyan-200/65 ring-sky-300/25 shadow-[0_0_38px_rgba(56,189,248,0.42)]',
      logoWash: 'from-cyan-300/16 via-transparent to-amber-200/20',
      sunBadge: 'from-amber-100 via-yellow-200 to-cyan-300 border-cyan-100/85 shadow-[0_0_20px_rgba(125,211,252,0.85)]',
      sunIconColor: 'text-slate-900',
      badgeWaveStops: ['#0891b2', '#7dd3fc', '#fde68a'],
      wave1Stops: ['#0e7490', '#67e8f9', '#fde68a'],
      wave2Stops: ['#0369a1', '#38bdf8', '#bae6fd'],
      wave3Stops: ['#082f49', '#0c4a6e', '#164e63'],
      motePalette: [
        'bg-cyan-200 shadow-[0_0_12px_#a5f3fc]',
        'bg-sky-200 shadow-[0_0_12px_#bae6fd]',
        'bg-amber-200 shadow-[0_0_12px_#fde68a]',
        'bg-teal-200 shadow-[0_0_10px_#99f6e4]',
      ],
    },
  };

  const summerPalette = summerVisualByContinent[summerContinent];

  const submitButtonThemeClass = isSummerTheme
    ? summerPalette.submitBtn
    : isChristmasTheme
      ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-500 hover:via-teal-500 hover:to-indigo-500 shadow-emerald-900/40 focus:ring-emerald-300 border border-amber-300/20'
      : 'bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-600 shadow-indigo-600/30 focus:ring-indigo-300';

  const summerMotes = isSummerTheme
    ? [
        { left: '5%', size: 'w-2 h-2', color: summerPalette.motePalette[0], delay: '0s', duration: '11s' },
        { left: '12%', size: 'w-1.5 h-1.5', color: summerPalette.motePalette[1], delay: '-2.5s', duration: '14s' },
        { left: '20%', size: 'w-2.5 h-2.5', color: summerPalette.motePalette[2], delay: '-5s', duration: '12s' },
        { left: '29%', size: 'w-1.5 h-1.5', color: summerPalette.motePalette[3], delay: '-8s', duration: '15s' },
        { left: '38%', size: 'w-2 h-2', color: summerPalette.motePalette[0], delay: '-1.5s', duration: '13s' },
        { left: '47%', size: 'w-1.5 h-1.5', color: summerPalette.motePalette[1], delay: '-6.5s', duration: '10.5s' },
        { left: '56%', size: 'w-2.5 h-2.5', color: summerPalette.motePalette[2], delay: '-3.5s', duration: '13.5s' },
        { left: '65%', size: 'w-1.5 h-1.5', color: summerPalette.motePalette[3], delay: '-9s', duration: '12.5s' },
        { left: '74%', size: 'w-2 h-2', color: summerPalette.motePalette[0], delay: '-4.2s', duration: '11.5s' },
        { left: '83%', size: 'w-2.5 h-2.5', color: summerPalette.motePalette[1], delay: '-7.4s', duration: '14.5s' },
        { left: '91%', size: 'w-1.5 h-1.5', color: summerPalette.motePalette[2], delay: '-2s', duration: '10s' },
        { left: '96%', size: 'w-2 h-2', color: summerPalette.motePalette[3], delay: '-5.8s', duration: '13s' },
      ]
    : [];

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
      className={`min-h-dvh w-full flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-slate-100 selection:bg-amber-500 selection:text-slate-950 relative overflow-x-hidden overflow-y-auto transition-colors duration-700 ${
        isSummerTheme
          ? summerPalette.pageBg
          : isChristmasTheme
            ? 'bg-gradient-to-br from-[#040b14] via-[#081726] to-[#1a0a12]'
            : 'bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/40'
      }`}
    >
      {/* Fondo Estacional (Verano por Continente al Azar / Navideño / Halloween) */}
      {isSeasonalFeatured && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden select-none z-0" aria-hidden="true">
          {/* Escena Veraniega por Continente */}
          {isSummerTheme && (
            <>
              {/* Halos atmosféricos del continente activo */}
              <div className={`absolute -top-28 left-1/2 -translate-x-1/2 w-[560px] h-[560px] rounded-full blur-3xl ${summerPalette.haloTop}`} />
              <div className={`absolute top-1/4 -left-24 w-96 h-96 rounded-full blur-3xl ${summerPalette.haloLeft}`} />
              <div className={`absolute top-1/3 -right-24 w-96 h-96 rounded-full blur-3xl ${summerPalette.haloRight}`} />
              <div className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-[900px] h-72 rounded-full blur-3xl ${summerPalette.haloBottom}`} />

              {/* Aurora austral suave en Antártida */}
              {summerContinent === 'antarctica' && (
                <div className="login-polar-aurora fixed -top-12 left-[-10%] w-[120%] h-56 bg-gradient-to-r from-transparent via-teal-300/25 to-transparent blur-3xl rounded-full" />
              )}

              {/* Rayos solares giratorios adaptados al continente */}
              <div
                className="login-summer-sunbeams fixed top-[14%] left-1/2 w-[920px] h-[920px] rounded-full opacity-55 [mask-image:radial-gradient(circle,black_12%,transparent_66%)]"
                style={
                  {
                    '--summer-ray-a': summerPalette.rayA,
                    '--summer-ray-b': summerPalette.rayB,
                  } as React.CSSProperties
                }
              />

              {/* Orbe Solar vibrante */}
              <div
                className={`login-summer-sun-orb fixed top-[4%] sm:top-[6%] left-1/2 w-52 h-52 sm:w-72 sm:h-72 rounded-full opacity-35 blur-[2px] ${summerPalette.sunOrb}`}
              />

              {/* Siluetas icónicas según el continente sorteado */}
              {summerContinent === 'america' && (
                <>
                  <svg
                    viewBox="0 0 260 320"
                    className="login-palm-sway-left fixed -bottom-6 -left-10 sm:-left-4 w-44 sm:w-64 h-auto text-[#041826]/75 drop-shadow-[0_0_18px_rgba(34,211,238,0.22)]"
                    fill="currentColor"
                  >
                    <path d="M52 320 C68 250 86 195 112 130 L124 134 C99 200 84 256 72 320 Z" />
                    <path d="M116 132 C74 96 32 94 4 114 C44 110 78 122 108 144 Z" />
                    <path d="M118 128 C96 74 58 50 18 50 C60 66 86 92 108 134 Z" />
                    <path d="M122 126 C128 68 106 28 74 8 C100 40 112 78 114 128 Z" />
                    <path d="M124 128 C156 76 194 56 238 62 C196 74 162 96 128 136 Z" />
                    <path d="M122 134 C166 110 212 114 252 138 C206 128 166 132 124 146 Z" />
                    <path d="M118 140 C150 144 184 164 206 196 C174 174 146 158 116 150 Z" />
                  </svg>
                  <svg
                    viewBox="0 0 260 320"
                    className="login-palm-sway-right fixed -bottom-6 -right-10 sm:-right-4 w-44 sm:w-64 h-auto text-[#041826]/75 drop-shadow-[0_0_18px_rgba(251,146,60,0.22)]"
                    fill="currentColor"
                  >
                    <path d="M208 320 C192 250 174 195 148 130 L136 134 C161 200 176 256 188 320 Z" />
                    <path d="M144 132 C186 96 228 94 256 114 C216 110 182 122 152 144 Z" />
                    <path d="M142 128 C164 74 202 50 242 50 C200 66 174 92 152 134 Z" />
                    <path d="M138 126 C132 68 154 28 186 8 C160 40 148 78 146 128 Z" />
                    <path d="M136 128 C104 76 66 56 22 62 C64 74 98 96 132 136 Z" />
                    <path d="M138 134 C94 110 48 114 8 138 C54 128 94 132 136 146 Z" />
                    <path d="M142 140 C110 144 76 164 54 196 C86 174 114 158 144 150 Z" />
                  </svg>
                </>
              )}

              {summerContinent === 'europe' && (
                <>
                  {/* Cúpulas mediterráneas tipo Santorini y cipreses costeros */}
                  <svg
                    viewBox="0 0 280 280"
                    className="fixed bottom-10 -left-6 sm:left-0 w-48 sm:w-64 h-auto text-[#091b42]/75 drop-shadow-[0_0_18px_rgba(56,189,248,0.28)]"
                    fill="currentColor"
                  >
                    <path d="M0 280 L0 170 L32 170 L32 142 C32 118 52 102 74 102 C96 102 116 118 116 142 L116 170 L144 170 L144 196 L186 196 L186 174 C186 158 198 148 214 148 C230 148 242 158 242 174 L242 280 Z" />
                    <path d="M74 88 L74 102 M67 95 L81 95" stroke="currentColor" strokeWidth="4" />
                    <path d="M24 280 C18 220 20 170 28 118 C36 170 38 220 32 280 Z" />
                    <path d="M158 280 C152 232 154 192 161 148 C168 192 170 232 164 280 Z" />
                  </svg>
                  <svg
                    viewBox="0 0 280 280"
                    className="fixed bottom-10 -right-6 sm:right-0 w-48 sm:w-64 h-auto text-[#091b42]/75 drop-shadow-[0_0_18px_rgba(250,204,21,0.24)]"
                    fill="currentColor"
                  >
                    <path d="M280 280 L280 162 L236 162 L236 138 C236 116 218 100 196 100 C174 100 156 116 156 138 L156 184 L108 184 L108 212 L68 212 L68 280 Z" />
                    <path d="M196 86 L196 100 M189 93 L203 93" stroke="currentColor" strokeWidth="4" />
                    <path d="M128 280 C122 225 124 176 132 126 C140 176 142 225 136 280 Z" />
                    <path d="M256 280 C250 230 252 186 259 144 C266 186 268 230 262 280 Z" />
                  </svg>
                </>
              )}

              {summerContinent === 'asia' && (
                <>
                  {/* Portal Torii sobre agua a la izquierda + bambú grácil a la derecha */}
                  <svg
                    viewBox="0 0 280 300"
                    className="fixed bottom-8 -left-6 sm:left-2 w-48 sm:w-64 h-auto text-[#25071b]/80 drop-shadow-[0_0_20px_rgba(244,63,94,0.3)]"
                    fill="currentColor"
                  >
                    <path d="M22 104 C90 120 190 120 258 104 L252 122 C188 134 92 134 28 122 Z" />
                    <rect x="48" y="140" width="184" height="14" rx="4" />
                    <rect x="131" y="116" width="18" height="28" rx="2" />
                    <path d="M74 122 L92 122 L84 300 L64 300 Z" />
                    <path d="M188 122 L206 122 L216 300 L196 300 Z" />
                  </svg>
                  <svg
                    viewBox="0 0 260 320"
                    className="login-palm-sway-right fixed -bottom-4 -right-6 sm:right-0 w-44 sm:w-60 h-auto text-[#25071b]/75 drop-shadow-[0_0_18px_rgba(251,191,36,0.24)]"
                    fill="currentColor"
                  >
                    <path d="M196 320 C190 230 184 150 174 42 L186 42 C196 150 202 230 208 320 Z" />
                    <path d="M150 320 C142 246 134 176 122 92 L132 92 C144 176 152 246 160 320 Z" />
                    <path d="M174 92 C140 82 114 90 96 106 C122 102 148 100 174 104 Z" />
                    <path d="M186 124 C216 108 242 114 256 128 C232 126 208 128 186 136 Z" />
                    <path d="M126 150 C96 138 72 146 54 162 C82 158 104 156 128 162 Z" />
                    <path d="M192 178 C220 166 244 172 258 186 C234 182 212 184 192 190 Z" />
                  </svg>
                </>
              )}

              {summerContinent === 'africa' && (
                <>
                  {/* Acacias africanas de copa plana sobre horizonte de sabana */}
                  <svg
                    viewBox="0 0 300 300"
                    className="fixed bottom-12 -left-8 sm:left-0 w-52 sm:w-72 h-auto text-[#200c04]/82 drop-shadow-[0_0_20px_rgba(245,158,11,0.3)]"
                    fill="currentColor"
                  >
                    <path d="M116 300 C124 238 130 194 128 152 L144 152 C144 194 150 238 158 300 Z" />
                    <path d="M132 162 L74 124 L84 118 L136 148 L194 120 L204 128 L142 162 Z" />
                    <ellipse cx="138" cy="112" rx="116" ry="22" />
                    <ellipse cx="88" cy="100" rx="64" ry="16" />
                    <ellipse cx="196" cy="104" rx="58" ry="15" />
                  </svg>
                  <svg
                    viewBox="0 0 280 280"
                    className="fixed bottom-12 -right-8 sm:right-0 w-44 sm:w-64 h-auto text-[#200c04]/78 drop-shadow-[0_0_20px_rgba(234,88,12,0.28)]"
                    fill="currentColor"
                  >
                    <path d="M158 280 C152 228 148 188 146 150 L134 150 C134 188 130 228 122 280 Z" />
                    <path d="M140 158 L92 126 L100 120 L142 146 L192 124 L198 130 L146 158 Z" />
                    <ellipse cx="144" cy="118" rx="94" ry="18" />
                    <ellipse cx="188" cy="108" rx="52" ry="14" />
                  </svg>
                </>
              )}

              {summerContinent === 'oceania' && (
                <>
                  {/* Frondas tropicales polinesias + aves costeras sobre la laguna */}
                  <svg
                    viewBox="0 0 260 320"
                    className="login-palm-sway-left fixed -bottom-6 -left-8 sm:-left-2 w-44 sm:w-60 h-auto text-[#032624]/75 drop-shadow-[0_0_18px_rgba(45,212,191,0.28)]"
                    fill="currentColor"
                  >
                    <path d="M36 320 C56 246 82 186 118 126 L130 132 C98 192 74 252 56 320 Z" />
                    <path d="M122 128 C78 96 36 96 8 118 C48 112 84 120 114 142 Z" />
                    <path d="M124 124 C104 72 68 48 26 48 C68 64 94 90 116 132 Z" />
                    <path d="M128 126 C162 76 198 58 242 64 C200 76 168 98 134 136 Z" />
                    <path d="M126 134 C170 112 214 118 250 142 C206 132 168 134 128 148 Z" />
                  </svg>
                  <svg
                    viewBox="0 0 260 220"
                    className="fixed top-[18%] right-4 sm:right-12 w-36 sm:w-52 h-auto text-teal-100/35"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                  >
                    <path d="M24 72 Q42 52 60 70 Q78 52 96 72" />
                    <path d="M116 44 Q130 30 144 42 Q158 30 172 44" />
                    <path d="M154 96 Q170 80 186 94 Q202 80 218 96" />
                  </svg>
                </>
              )}

              {summerContinent === 'antarctica' && (
                <>
                  {/* Icebergs facetados iluminados por el Sol de Medianoche */}
                  <svg
                    viewBox="0 0 320 260"
                    className="fixed bottom-12 -left-10 sm:left-0 w-56 sm:w-72 h-auto text-[#0b2a42]/80 drop-shadow-[0_0_22px_rgba(125,211,252,0.3)]"
                    fill="currentColor"
                  >
                    <polygon points="0,260 32,126 84,82 128,132 166,64 218,148 272,188 304,260" />
                    <polygon points="84,82 128,132 104,260 54,260" fill="rgba(186,230,253,0.18)" />
                    <polygon points="166,64 218,148 184,260 146,260" fill="rgba(253,230,138,0.14)" />
                  </svg>
                  <svg
                    viewBox="0 0 300 240"
                    className="fixed bottom-12 -right-10 sm:right-0 w-52 sm:w-72 h-auto text-[#0b2a42]/78 drop-shadow-[0_0_22px_rgba(253,230,138,0.24)]"
                    fill="currentColor"
                  >
                    <polygon points="16,240 68,142 122,92 174,138 228,58 282,124 300,240" />
                    <polygon points="228,58 282,124 246,240 202,240" fill="rgba(186,230,253,0.18)" />
                    <polygon points="122,92 174,138 148,240 104,240" fill="rgba(103,232,249,0.14)" />
                  </svg>
                </>
              )}

              {/* Olas / Dunas / Mar Polar en 3 capas animadas con gradiente del continente */}
              <div className="fixed bottom-0 left-0 right-0 h-44 sm:h-52 overflow-hidden">
                <svg
                  viewBox="0 0 1440 220"
                  preserveAspectRatio="none"
                  className="login-summer-wave-2 absolute bottom-0 left-[-6%] w-[112%] h-40 sm:h-48 opacity-42"
                >
                  <defs>
                    <linearGradient id={`summerWaveGrad1-${summerContinent}`} x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor={summerPalette.wave1Stops[0]} />
                      <stop offset="50%" stopColor={summerPalette.wave1Stops[1]} />
                      <stop offset="100%" stopColor={summerPalette.wave1Stops[2]} />
                    </linearGradient>
                  </defs>
                  <path
                    fill={`url(#summerWaveGrad1-${summerContinent})`}
                    d={
                      summerContinent === 'africa'
                        ? 'M0,132 C260,72 520,148 820,96 C1080,52 1280,124 1440,94 L1440,220 L0,220 Z'
                        : 'M0,112 C180,48 360,176 580,122 C800,68 1020,164 1240,104 C1340,76 1400,90 1440,102 L1440,220 L0,220 Z'
                    }
                  />
                </svg>

                <svg
                  viewBox="0 0 1440 220"
                  preserveAspectRatio="none"
                  className="login-summer-wave-1 absolute bottom-0 left-[-6%] w-[112%] h-32 sm:h-40 opacity-52"
                >
                  <defs>
                    <linearGradient id={`summerWaveGrad2-${summerContinent}`} x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor={summerPalette.wave2Stops[0]} />
                      <stop offset="55%" stopColor={summerPalette.wave2Stops[1]} />
                      <stop offset="100%" stopColor={summerPalette.wave2Stops[2]} />
                    </linearGradient>
                  </defs>
                  <path
                    fill={`url(#summerWaveGrad2-${summerContinent})`}
                    d={
                      summerContinent === 'africa'
                        ? 'M0,148 C300,102 620,176 960,118 C1180,82 1340,144 1440,122 L1440,220 L0,220 Z'
                        : 'M0,132 C240,188 460,64 720,126 C980,188 1200,82 1440,128 L1440,220 L0,220 Z'
                    }
                  />
                </svg>

                <svg
                  viewBox="0 0 1440 220"
                  preserveAspectRatio="none"
                  className="login-summer-wave-3 absolute bottom-0 left-[-6%] w-[112%] h-24 sm:h-28 opacity-68"
                >
                  <defs>
                    <linearGradient id={`summerWaveGrad3-${summerContinent}`} x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor={summerPalette.wave3Stops[0]} />
                      <stop offset="50%" stopColor={summerPalette.wave3Stops[1]} />
                      <stop offset="100%" stopColor={summerPalette.wave3Stops[2]} />
                    </linearGradient>
                  </defs>
                  <path
                    fill={`url(#summerWaveGrad3-${summerContinent})`}
                    d="M0,148 C220,104 420,192 680,142 C940,92 1180,184 1440,136 L1440,220 L0,220 Z"
                  />
                </svg>
              </div>

              {/* Partículas luminosas solares flotantes */}
              {summerMotes.map((mote, idx) => (
                <span
                  key={idx}
                  className={`login-summer-mote fixed top-0 rounded-full ${mote.size} ${mote.color}`}
                  style={{
                    left: mote.left,
                    animationDelay: mote.delay,
                    animationDuration: mote.duration,
                  }}
                />
              ))}
            </>
          )}

          {/* Halo bokeh invernal de ambiente (Navidad) */}
          {isChristmasTheme && (
            <>
              <div className="absolute -top-32 left-1/4 w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl" />
              <div className="absolute bottom-0 right-1/5 w-[420px] h-[420px] bg-rose-600/15 rounded-full blur-3xl" />
              <div className="absolute top-1/3 -left-24 w-72 h-72 bg-amber-400/10 rounded-full blur-3xl" />
            </>
          )}

          {/* Logo Estacional como marca de agua transparente centrada */}
          <div className="absolute inset-0 flex items-center justify-center">
            <img
              src={seasonalLogo}
              alt=""
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className={`w-[440px] h-[440px] sm:w-[620px] sm:h-[620px] object-contain ${
                isSummerTheme ? 'opacity-[0.07]' : isChristmasTheme ? 'opacity-[0.14]' : 'opacity-[0.10]'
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

      <div className={`w-full max-w-md login-pride-laser-shell relative z-10 ${isSummerTheme ? summerPalette.laserClass : ''}`}>
        {/* Halo luminoso y borde láser girando lentamente por el rectángulo */}
        <div className="login-pride-laser-glow" aria-hidden="true" />
        <div
          className={`w-full rounded-3xl p-6 sm:p-7 shadow-2xl relative overflow-hidden z-10 transition-colors duration-500 ${
            isSummerTheme
              ? summerPalette.cardBg
              : isChristmasTheme
                ? 'bg-slate-900/72 backdrop-blur-2xl shadow-[0_24px_70px_-15px_rgba(16,185,129,0.22)]'
                : 'bg-slate-900/90 backdrop-blur-xl'
          }`}
        >

        {/* Subtle Ambient Glow */}
        <div
          className={`absolute -top-24 -left-24 w-52 h-52 rounded-full blur-3xl pointer-events-none ${
            isSummerTheme
              ? summerPalette.cardGlowTop
              : isChristmasTheme
                ? 'bg-emerald-500/20'
                : 'bg-indigo-600/20'
          }`}
        />
        <div
          className={`absolute -bottom-24 -right-24 w-52 h-52 rounded-full blur-3xl pointer-events-none ${
            isSummerTheme
              ? summerPalette.cardGlowBottom
              : isChristmasTheme
                ? 'bg-rose-500/20'
                : 'bg-emerald-600/15'
          }`}
        />

        {/* Official Intcomex Metallic Brand Logo & Header */}
        <div className="text-center mb-5 relative z-10">
          <div className="inline-block relative mb-3">
            {isSummerTheme && (
              <div
                className={`absolute -inset-2 rounded-3xl bg-gradient-to-tr ${summerPalette.logoAura} blur-md pointer-events-none`}
                aria-hidden="true"
              />
            )}
            <div
              className={`inline-flex items-center justify-center rounded-2xl bg-slate-950/90 shadow-2xl overflow-hidden hover:scale-105 transition-transform relative ${
                isSeasonalFeatured
                  ? isSummerTheme
                    ? `w-28 h-28 sm:w-32 sm:h-32 p-1.5 border-2 ring-4 ${summerPalette.logoFrame}`
                    : isChristmasTheme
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
                className={`w-full h-full rounded-xl ${isSeasonalFeatured && !isSummerTheme ? 'object-cover' : 'object-contain'}`}
              />
              {/* Destello solar + ola temática sobre el sello en Edición Verano */}
              {isSummerTheme && (
                <>
                  <div
                    className={`absolute inset-0 bg-gradient-to-tr ${summerPalette.logoWash} pointer-events-none rounded-xl`}
                    aria-hidden="true"
                  />
                  <svg
                    viewBox="0 0 120 34"
                    preserveAspectRatio="none"
                    className="absolute bottom-0 left-0 right-0 w-full h-7 pointer-events-none opacity-85"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id={`badgeSummerWave-${summerContinent}`} x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor={summerPalette.badgeWaveStops[0]} stopOpacity="0.84" />
                        <stop offset="55%" stopColor={summerPalette.badgeWaveStops[1]} stopOpacity="0.74" />
                        <stop offset="100%" stopColor={summerPalette.badgeWaveStops[2]} stopOpacity="0.68" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M0,18 C22,6 44,26 70,15 C92,6 108,18 120,13 L120,34 L0,34 Z"
                      fill={`url(#badgeSummerWave-${summerContinent})`}
                    />
                    <path
                      d="M0,21 C24,11 46,28 72,18 C94,10 108,20 120,16"
                      fill="none"
                      stroke="#ecfeff"
                      strokeWidth="1.5"
                      strokeOpacity="0.75"
                    />
                  </svg>
                </>
              )}
            </div>
            {/* Sol radiante en esquina superior derecha del emblema en Edición Verano */}
            {isSummerTheme && (
              <div
                className={`absolute -top-2.5 -right-2.5 w-9 h-9 rounded-full bg-gradient-to-br border-2 flex items-center justify-center pointer-events-none ${summerPalette.sunBadge}`}
                aria-hidden="true"
              >
                <Sun className={`w-5 h-5 drop-shadow-sm ${summerPalette.sunIconColor}`} />
              </div>
            )}
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-2xl font-black tracking-tight text-white">Cisco Automated</h1>
          </div>
          <p
            className={`text-xs font-extrabold mt-1 uppercase tracking-widest ${
              isSummerTheme
                ? summerPalette.subtitleGradient
                : isChristmasTheme
                  ? 'text-amber-200/90'
                  : 'text-indigo-300'
            }`}
          >
            Portal Corporativo &bull; Intcomex
          </p>
          {isSummerTheme && (
            <button
              type="button"
              onClick={() => setSummerContinent((prev) => getNextSummerContinent(prev))}
              title="Tema veraniego aleatorio por continente (clic para cambiar de continente)"
              className={`mt-2 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border text-[10px] font-extrabold transition-all cursor-pointer ${summerPalette.badgeClass}`}
            >
              <Globe className={`w-3 h-3 ${summerPalette.badgeIconClass}`} aria-hidden="true" />
              <span>{activeContinentMeta.badgeLabel}</span>
            </button>
          )}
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
              <span className="text-xs font-bold text-slate-100">Modo de conexión</span>
              {isOffline && (
                <span className="text-[11px] text-slate-300">
                  Modo local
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

                  <button
                    type="submit"
                    disabled={isLocked || isLoading || !username.trim()}
                    className={`w-full mt-2 text-white font-bold py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-60 disabled:cursor-not-allowed group cursor-pointer focus:outline-none focus:ring-2 ${submitButtonThemeClass}`}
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
                      title="Ingresar con biometría o PIN del dispositivo"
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
                        title="Ingresar con biometría o PIN del dispositivo"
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

                  <button
                    type="submit"
                    disabled={isLocked || isLoading || !username.trim() || !password}
                    className={`w-full mt-2 text-white font-bold py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-60 disabled:cursor-not-allowed group cursor-pointer focus:outline-none focus:ring-2 ${submitButtonThemeClass}`}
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

              <button
                type="submit"
                disabled={isLocked || isLoading || !username.trim() || !password}
                className={`w-full mt-2 text-white font-bold py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-60 disabled:cursor-not-allowed group cursor-pointer focus:outline-none focus:ring-2 ${submitButtonThemeClass}`}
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
                  title="Ingresar con biometría o PIN del dispositivo"
                >
                  <Fingerprint className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                  <span>Ingresar con Passkey (Biometría / PIN)</span>
                </button>
              )}
            </>
          )}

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

          {serverMaintenanceMode && !isOffline && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/45 text-amber-200 text-xs flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Acceso temporalmente limitado por mantención programada.
              </span>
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
