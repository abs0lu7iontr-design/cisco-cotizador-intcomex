// ============================================================================
// CISCO AUTOMATED - EDGE SESSION TOKEN CLIENT MANAGER
// Stores short-lived server-signed Edge session tokens in sessionStorage
// (never persists raw passwords) to authenticate /api/cisco-proxy & /api/deal-reminder-cron.
// ============================================================================

import { resolveEdgeApiUrl } from '../../utils/edgeCors';

const EDGE_SESSION_STORAGE_KEY = 'cisco_edge_session_v1';
const EDGE_AUTH_BROADCAST_CHANNEL = 'cisco_edge_auth_channel';

interface StoredEdgeSession {
  token: string;
  expiresAt: number;
  username: string;
  role?: string;
}

let memorySession: StoredEdgeSession | null = null;
let verifiedCookieUser: { username: string; role: string } | null = null;

export function getEdgeSessionToken(): string | null {
  const now = Date.now();
  if (memorySession && memorySession.expiresAt > now + 30_000) {
    return memorySession.token;
  }
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(EDGE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredEdgeSession;
    if (parsed?.token && parsed.expiresAt > now + 30_000) {
      memorySession = parsed;
      return parsed.token;
    }
    sessionStorage.removeItem(EDGE_SESSION_STORAGE_KEY);
  } catch {}
  return null;
}

export function getEdgeSessionHeaders(): Record<string, string> {
  const token = getEdgeSessionToken();
  return token ? { 'X-Session-Token': token } : {};
}

export function setEdgeSessionToken(
  token: string,
  expiresAt: number,
  username: string,
  role?: string
): void {
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanRole = role ? String(role).trim().toLowerCase() : undefined;
  const record: StoredEdgeSession = {
    token,
    expiresAt: Number(expiresAt) || Date.now() + 12 * 60 * 60 * 1000,
    username: cleanUser,
    ...(cleanRole ? { role: cleanRole } : {}),
  };
  memorySession = record;
  verifiedCookieUser = cleanRole ? { username: cleanUser, role: cleanRole } : { username: cleanUser, role: 'standard' };
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(EDGE_SESSION_STORAGE_KEY, JSON.stringify(record));
    } catch {}
  }
}

export function clearEdgeSessionToken(): void {
  memorySession = null;
  verifiedCookieUser = null;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(EDGE_SESSION_STORAGE_KEY);
    } catch {}
  }
}

export function getActiveEdgeSessionUser(): { username: string; role: string } | null {
  const tok = getEdgeSessionToken();
  if (tok && memorySession?.username) {
    return {
      username: memorySession.username,
      role: memorySession.role || verifiedCookieUser?.role || 'standard',
    };
  }
  return verifiedCookieUser;
}

export async function verifyActiveEdgeSessionOnServer(forceServerCheck = false): Promise<{
  authenticated: boolean;
  username?: string;
  role?: string;
}> {
  const current = getActiveEdgeSessionUser();
  if (!forceServerCheck && current && getEdgeSessionToken()) {
    return { authenticated: true, username: current.username, role: current.role };
  }
  const hasPyWebViewBridge = typeof window !== 'undefined' && Boolean((window as any).pywebview?.api);
  if (typeof window === 'undefined' || (!window.location?.protocol?.startsWith('http') && hasPyWebViewBridge)) {
    return current ? { authenticated: true, username: current.username, role: current.role } : { authenticated: false };
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...getEdgeSessionHeaders(),
      },
      body: JSON.stringify({ action: 'check' }),
    });
    if (!res.ok) {
      if (res.status >= 500) {
        // Error transitorio del servidor: no limpiar identidad verificada en memoria
        return current
          ? { authenticated: true, username: current.username, role: current.role }
          : { authenticated: false };
      }
      verifiedCookieUser = null;
      return { authenticated: false };
    }
    const data: any = await res.json().catch(() => null);
    if (data?.authenticated && data?.user?.username) {
      verifiedCookieUser = {
        username: String(data.user.username).trim().toLowerCase(),
        role: String(data.user.role || 'standard').trim().toLowerCase(),
      };
      return {
        authenticated: true,
        username: verifiedCookieUser.username,
        role: verifiedCookieUser.role,
      };
    }
    return { authenticated: false };
  } catch {
    return { authenticated: false };
  }
}

export function subscribeEdgeAuthEvents(onRemoteLogout: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(EDGE_AUTH_BROADCAST_CHANNEL);
    channel.onmessage = (event) => {
      if (event?.data?.type === 'LOGOUT') {
        clearEdgeSessionToken();
        onRemoteLogout();
      }
    };
    return () => {
      try {
        channel.close();
      } catch {}
    };
  } catch {
    return () => {};
  }
}

export async function logoutEdgeSession(): Promise<void> {
  const token = getEdgeSessionToken();
  const headers = getEdgeSessionHeaders();
  clearEdgeSessionToken();
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(EDGE_AUTH_BROADCAST_CHANNEL);
      ch.postMessage({ type: 'LOGOUT', at: Date.now() });
      ch.close();
    } catch {}
  }
  if (typeof window === 'undefined') {
    return;
  }
  const pyApi = (window as any).pywebview?.api;
  if (!window.location?.protocol?.startsWith('http') && pyApi) {
    if (typeof pyApi.edge_logout === 'function' && token) {
      try {
        await pyApi.edge_logout(token);
      } catch {}
    }
    return;
  }
  try {
    await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ action: 'logout' }),
    });
  } catch {}
}

/**
 * Cierra la sesión actual e invalida el epoch del usuario en el servidor
 * para expulsar inmediatamente teléfonos extraviados u otros navegadores activos.
 */
export async function revokeAllEdgeSessions(): Promise<{ success: boolean; error?: string }> {
  const headers = getEdgeSessionHeaders();
  if (typeof window === 'undefined') {
    return { success: false, error: 'Entorno no disponible.' };
  }
  const pyApi = (window as any).pywebview?.api;
  if (!window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_session_action === 'function') {
    try {
      const data: any = await pyApi.edge_session_action('revoke_all', '{}', getEdgeSessionToken() || '');
      if (!data?.success) {
        return { success: false, error: data?.error || 'No se pudo cerrar sesión en todos los dispositivos.' };
      }
      clearEdgeSessionToken();
      return { success: true };
    } catch {
      return { success: false, error: 'Error de red al revocar sesiones activas.' };
    }
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ action: 'revoke_all' }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return { success: false, error: data?.error || 'No se pudo cerrar sesión en todos los dispositivos.' };
    }
    clearEdgeSessionToken();
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(EDGE_AUTH_BROADCAST_CHANNEL);
        ch.postMessage({ type: 'LOGOUT', at: Date.now() });
        ch.close();
      } catch {}
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Error de red al revocar sesiones activas.' };
  }
}

export interface EdgeSessionAuthResult {
  success: boolean;
  requires2FA?: boolean;
  twoFactorReason?: 'international' | 'admin_policy';
  twoFactorChallenge?: string;
  geo?: {
    country: string;
    city: string;
    region: string;
    ip: string;
    isChile: boolean;
    requires2FA: boolean;
  };
  user?: {
    username: string;
    role: string;
    full_name: string;
    email: string;
  };
  firebaseCustomToken?: string;
  error?: string;
  code?: string;
  status?: number;
  isEdgeUnavailable?: boolean;
}

export async function requestEdgeSessionToken(
  username: string,
  password: string,
  options?: { turnstileToken?: string; twoFactorProof?: string; requireTurnstile?: boolean }
): Promise<EdgeSessionAuthResult> {
  if (typeof window === 'undefined') {
    return { success: false, isEdgeUnavailable: true };
  }
  const pyApi = (window as any).pywebview?.api;
  if (!window.location?.protocol?.startsWith('http') && pyApi) {
    if (typeof pyApi.edge_session_auth === 'function' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        const data: any = await pyApi.edge_session_auth(
          username,
          password,
          options?.turnstileToken || '',
          options?.twoFactorProof || ''
        );
        if (data?.requires2FA) {
          return {
            success: false,
            requires2FA: true,
            twoFactorReason: data.twoFactorReason === 'admin_policy' ? 'admin_policy' : 'international',
            twoFactorChallenge: data.twoFactorChallenge,
            geo: data.geo,
            user: data.user,
            error: data.error,
            status: data.status || 200,
          };
        }
        if (data?.success && data?.sessionToken) {
          setEdgeSessionToken(data.sessionToken, data.expiresAt, username, data.user?.role);
          return {
            success: true,
            user: data.user,
            firebaseCustomToken: data.firebaseCustomToken,
            status: data.status || 200,
          };
        }
        if (
          data &&
          !data.isEdgeUnavailable &&
          (data.code || data.status === 401 || data.status === 403 || data.status === 429)
        ) {
          return {
            success: false,
            error: data.error || 'Error de autenticación Edge.',
            code: data.code,
            status: data.status,
          };
        }
      } catch {}
    }
    return { success: false, isEdgeUnavailable: true };
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        password,
        ...(options?.turnstileToken ? { turnstileToken: options.turnstileToken } : {}),
        ...(options?.twoFactorProof ? { twoFactorProof: options.twoFactorProof } : {}),
        ...(options?.requireTurnstile !== undefined ? { requireTurnstile: options.requireTurnstile } : {}),
      }),
    });

    if (res.status === 404 || res.status === 405) {
      return { success: false, status: res.status, isEdgeUnavailable: true };
    }

    const data: any = await res.json().catch(() => null);
    if (!data) {
      return { success: false, status: res.status, isEdgeUnavailable: res.status >= 500 };
    }

    if (res.ok && data.requires2FA) {
      return {
        success: false,
        requires2FA: true,
        twoFactorReason: data.twoFactorReason === 'admin_policy' ? 'admin_policy' : 'international',
        twoFactorChallenge: data.twoFactorChallenge,
        geo: data.geo,
        user: data.user,
        error: data.error,
        status: res.status,
      };
    }

    if (res.ok && data.success && data.sessionToken) {
      setEdgeSessionToken(data.sessionToken, data.expiresAt, username, data.user?.role);
      return {
        success: true,
        user: data.user,
        firebaseCustomToken: data.firebaseCustomToken,
        status: res.status,
      };
    }

    return {
      success: false,
      error: data.error || 'Error de autenticación Edge.',
      code: data.code,
      status: res.status,
    };
  } catch {
    return { success: false, isEdgeUnavailable: true };
  }
}

export type AdminSecurityPolicyBooleanKey =
  | 'global2FAEnabled'
  | 'require2FAForAdminsInChile'
  | 'require2FAOutsideChile'
  | 'turnstileEnabled'
  | 'passkeyAuthEnabled'
  | 'partnerPortalEnabled'
  | 'aiProxyEnabled'
  | 'strictLoginRateLimit'
  | 'identifierFirstLogin'
  | 'maintenanceMode'
  | 'exemptAccessoryArancelWithHardware';

export interface AdminSecurityPolicy {
  global2FAEnabled: boolean;
  require2FAForAdminsInChile: boolean;
  require2FAOutsideChile: boolean;
  turnstileEnabled: boolean;
  passkeyAuthEnabled: boolean;
  partnerPortalEnabled: boolean;
  aiProxyEnabled: boolean;
  strictLoginRateLimit: boolean;
  identifierFirstLogin: boolean;
  maintenanceMode: boolean;
  exemptAccessoryArancelWithHardware: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AdminSecurityOtpChallenge {
  nonce: string;
  expiresAt: number;
  signature: string;
  changeSummary: string;
}

export interface AdminSecurityOtpSubmission extends AdminSecurityOtpChallenge {
  code: string;
}

export interface LoginSecurityConfig {
  turnstileEnabled: boolean;
  passkeyAuthEnabled: boolean;
  identifierFirstLogin: boolean;
  maintenanceMode: boolean;
  exemptAccessoryArancelWithHardware: boolean;
}

/** Obtiene configuración pública mínima del formulario de login (anti-bot, passkey, 2 pasos, mantenimiento y regla de arancel). */
export async function fetchLoginSecurityConfig(): Promise<LoginSecurityConfig> {
  if (typeof window === 'undefined' || !window.location?.protocol?.startsWith('http')) {
    return {
      turnstileEnabled: false,
      passkeyAuthEnabled: true,
      identifierFirstLogin: true,
      maintenanceMode: false,
      exemptAccessoryArancelWithHardware: true,
    };
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get_login_config' }),
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(2500) : undefined,
    });
    if (!res.ok) {
      return {
        turnstileEnabled: true,
        passkeyAuthEnabled: true,
        identifierFirstLogin: true,
        maintenanceMode: false,
        exemptAccessoryArancelWithHardware: true,
      };
    }
    const data: any = await res.json().catch(() => null);
    if (data?.success === true && typeof data.turnstileEnabled === 'boolean') {
      return {
        turnstileEnabled: data.turnstileEnabled,
        passkeyAuthEnabled: typeof data.passkeyAuthEnabled === 'boolean' ? data.passkeyAuthEnabled : true,
        identifierFirstLogin: typeof data.identifierFirstLogin === 'boolean' ? data.identifierFirstLogin : true,
        maintenanceMode: typeof data.maintenanceMode === 'boolean' ? data.maintenanceMode : false,
        exemptAccessoryArancelWithHardware:
          typeof data.exemptAccessoryArancelWithHardware === 'boolean'
            ? data.exemptAccessoryArancelWithHardware
            : true,
      };
    }
  } catch {}
  return {
    turnstileEnabled: true,
    passkeyAuthEnabled: true,
    identifierFirstLogin: true,
    maintenanceMode: false,
    exemptAccessoryArancelWithHardware: true,
  };
}

export async function getAdminSecurityPolicy(): Promise<{
  success: boolean;
  policy?: AdminSecurityPolicy;
  error?: string;
}> {
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_session_action === 'function') {
    try {
      const data: any = await pyApi.edge_session_action('get_security_policy', '{}', getEdgeSessionToken() || '');
      if (!data?.success || !data.policy) {
        return { success: false, error: data?.error || 'No se pudo consultar la política de seguridad.' };
      }
      return { success: true, policy: data.policy as AdminSecurityPolicy };
    } catch {
      return { success: false, error: 'Error de red al consultar la política de seguridad.' };
    }
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify({ action: 'get_security_policy' }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data.policy) {
      return { success: false, error: data?.error || 'No se pudo consultar la política de seguridad.' };
    }
    return { success: true, policy: data.policy as AdminSecurityPolicy };
  } catch {
    return { success: false, error: 'Error de red al consultar la política de seguridad.' };
  }
}

export type AdminSecurityOtpIntent =
  | { action: 'set_security_policy'; patch: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>> }
  | { action: 'admin_revoke_user_sessions'; targetUsername: string };

/** Envía un código OTP de 6 dígitos de uso único al correo del Administrador vinculado a la acción exacta. */
export async function requestAdminSecurityChangeOtp(
  changeSummary: string,
  intent?: AdminSecurityOtpIntent
): Promise<{
  success: boolean;
  maskedEmail?: string;
  expiresAt?: number;
  challenge?: AdminSecurityOtpChallenge;
  error?: string;
}> {
  const cleanSummary = String(changeSummary || 'Modificación maestra de seguridad').trim().slice(0, 240);
  const bodyPayload = { changeSummary: cleanSummary, ...(intent ? { intent } : {}) };
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_session_action === 'function') {
    try {
      const data: any = await pyApi.edge_session_action(
        'request_security_change_otp',
        JSON.stringify(bodyPayload),
        getEdgeSessionToken() || ''
      );
      if (!data?.success || !data.challenge) {
        return { success: false, error: data?.error || 'No se pudo enviar el código de seguridad por correo.' };
      }
      return {
        success: true,
        maskedEmail: data.maskedEmail,
        expiresAt: data.expiresAt,
        challenge: data.challenge as AdminSecurityOtpChallenge,
      };
    } catch {
      return { success: false, error: 'Error de red al solicitar el código de seguridad por correo.' };
    }
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify({ action: 'request_security_change_otp', ...bodyPayload }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data.challenge) {
      return { success: false, error: data?.error || 'No se pudo enviar el código de seguridad por correo.' };
    }
    return {
      success: true,
      maskedEmail: data.maskedEmail,
      expiresAt: data.expiresAt,
      challenge: data.challenge as AdminSecurityOtpChallenge,
    };
  } catch {
    return { success: false, error: 'Error de red al solicitar el código de seguridad por correo.' };
  }
}

export async function updateAdminSecurityPolicy(
  patch: Partial<Record<AdminSecurityPolicyBooleanKey, boolean>>,
  securityOtp?: AdminSecurityOtpSubmission
): Promise<{ success: boolean; policy?: AdminSecurityPolicy; error?: string; code?: string }> {
  const payload = { ...patch, ...(securityOtp ? { securityOtp } : {}) };
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_session_action === 'function') {
    try {
      const data: any = await pyApi.edge_session_action('set_security_policy', JSON.stringify(payload), getEdgeSessionToken() || '');
      if (!data?.success || !data.policy) {
        return {
          success: false,
          code: data?.code,
          error: data?.error || 'No se pudo actualizar la política de seguridad.',
        };
      }
      return { success: true, policy: data.policy as AdminSecurityPolicy };
    } catch {
      return { success: false, error: 'Error de red al actualizar la política de seguridad.' };
    }
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify({ action: 'set_security_policy', ...payload }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data.policy) {
      return {
        success: false,
        code: data?.code,
        error: data?.error || 'No se pudo actualizar la política de seguridad.',
      };
    }
    return { success: true, policy: data.policy as AdminSecurityPolicy };
  } catch {
    return { success: false, error: 'Error de red al actualizar la política de seguridad.' };
  }
}

/** Revoca todas las sesiones activas de un usuario específico (exige código maestro enviado por correo al Admin). */
export async function adminRevokeUserSessions(
  targetUsername: string,
  securityOtp: AdminSecurityOtpSubmission
): Promise<{ success: boolean; targetUsername?: string; error?: string; code?: string }> {
  const cleanTarget = String(targetUsername || '').trim().toLowerCase();
  const payload = { targetUsername: cleanTarget, securityOtp };
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_session_action === 'function') {
    try {
      const data: any = await pyApi.edge_session_action(
        'admin_revoke_user_sessions',
        JSON.stringify(payload),
        getEdgeSessionToken() || ''
      );
      if (!data?.success) {
        return {
          success: false,
          code: data?.code,
          error: data?.error || 'No se pudieron revocar las sesiones del usuario.',
        };
      }
      return { success: true, targetUsername: data.targetUsername || cleanTarget };
    } catch {
      return { success: false, error: 'Error de red al revocar las sesiones del usuario.' };
    }
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify({ action: 'admin_revoke_user_sessions', ...payload }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        error: data?.error || 'No se pudieron revocar las sesiones del usuario.',
      };
    }
    return { success: true, targetUsername: data.targetUsername || cleanTarget };
  } catch {
    return { success: false, error: 'Error de red al revocar las sesiones del usuario.' };
  }
}
