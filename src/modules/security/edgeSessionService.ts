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
          (data.status === 401 || data.status === 403 || data.status === 429)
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

export interface AdminSecurityPolicy {
  global2FAEnabled: boolean;
  require2FAForAdminsInChile: boolean;
  require2FAOutsideChile: boolean;
  turnstileEnabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Obtiene únicamente si el desafío anti-bot de login está activo (no expone reglas 2FA pre-auth). */
export async function fetchLoginSecurityConfig(): Promise<{ turnstileEnabled: boolean }> {
  if (typeof window === 'undefined' || !window.location?.protocol?.startsWith('http')) {
    return { turnstileEnabled: false };
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/session-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get_login_config' }),
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(2500) : undefined,
    });
    if (!res.ok) return { turnstileEnabled: true };
    const data: any = await res.json().catch(() => null);
    if (data?.success === true && typeof data.turnstileEnabled === 'boolean') {
      return { turnstileEnabled: data.turnstileEnabled };
    }
  } catch {}
  return { turnstileEnabled: true };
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

export async function updateAdminSecurityPolicy(
  patch: Partial<Pick<AdminSecurityPolicy, 'global2FAEnabled' | 'require2FAForAdminsInChile' | 'require2FAOutsideChile' | 'turnstileEnabled'>>
): Promise<{ success: boolean; policy?: AdminSecurityPolicy; error?: string }> {
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_session_action === 'function') {
    try {
      const data: any = await pyApi.edge_session_action('set_security_policy', JSON.stringify(patch), getEdgeSessionToken() || '');
      if (!data?.success || !data.policy) {
        return { success: false, error: data?.error || 'No se pudo actualizar la política de seguridad.' };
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
      body: JSON.stringify({ action: 'set_security_policy', ...patch }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data.policy) {
      return { success: false, error: data?.error || 'No se pudo actualizar la política de seguridad.' };
    }
    return { success: true, policy: data.policy as AdminSecurityPolicy };
  } catch {
    return { success: false, error: 'Error de red al actualizar la política de seguridad.' };
  }
}
