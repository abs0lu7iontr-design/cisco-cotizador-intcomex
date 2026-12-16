// ============================================================================
// CISCO AUTOMATED - ADAPTIVE RISK-BASED 2FA & GEOLOCATION SERVICE
// ============================================================================

import { resolveEdgeApiUrl } from '../../utils/edgeCors';

export interface GeoLocationInfo {
  country: string;
  city: string;
  region: string;
  ip: string;
  isChile: boolean;
  requires2FA: boolean;
  detectedAt?: string;
}

export interface OtpSessionState {
  otpSignature: string;
  expiresAt: number;
  nonce?: string;
}

function isLocalOrDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return true;
  if ((window as any).pywebview?.api) return true;
  const host = (window.location?.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || window.location?.protocol === 'file:';
}

interface OtpResponse {
  success?: boolean;
  message?: string;
  error?: string;
  otpSignature?: string;
  expiresAt?: number;
  nonce?: string;
  isOverride?: boolean;
  twoFactorProof?: string;
  code?: string;
  dayStamp?: string;
  target?: string;
}

async function readOtpResponse(response: Response): Promise<OtpResponse> {
  const payload: unknown = await response.json().catch(() => null);
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) return payload as OtpResponse;
  return {
    success: false,
    error: response.ok ? 'El servicio de verificación devolvió una respuesta inválida.' : `Servicio de verificación no disponible (HTTP ${response.status}).`,
  };
}

/**
 * Detects the client connection origin via Cloudflare Pages Edge (/api/geo-auth).
 * Fails closed (`requires2FA: true`) on non-local HTTPS web origins if geo-auth errors/times out.
 */
export async function checkGeoLocation(): Promise<GeoLocationInfo> {
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_geo_auth === 'function') {
    try {
      const data: any = await pyApi.edge_geo_auth();
      if (data && data.country && !data.error) {
        return {
          country: data.country || 'UNKNOWN',
          city: data.city || 'Desconocida',
          region: data.region || 'N/A',
          ip: data.ip || '0.0.0.0',
          isChile: Boolean(data.isChile),
          requires2FA: Boolean(data.requires2FA),
          detectedAt: data.detectedAt,
        };
      }
    } catch (err) {
      console.warn('[2FA Geo Check] Desktop bridge geo fallback:', err);
    }
  }
  try {
    const res = await fetch(resolveEdgeApiUrl('/api/geo-auth'), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(1500) : undefined,
    });
    if (res.ok) {
      const data: any = await res.json();
      return {
        country: data.country || 'UNKNOWN',
        city: data.city || 'Desconocida',
        region: data.region || 'N/A',
        ip: data.ip || '0.0.0.0',
        isChile: Boolean(data.isChile),
        requires2FA: Boolean(data.requires2FA),
        detectedAt: data.detectedAt,
      };
    }
  } catch (err) {
    console.warn('[2FA Geo Check] Local dev or offline fallback:', err);
  }

  const allowDomesticLocalFallback = isLocalOrDesktopRuntime();
  return {
    country: allowDomesticLocalFallback ? 'CL' : 'UNKNOWN',
    city: allowDomesticLocalFallback ? 'Santiago' : 'Desconocida',
    region: allowDomesticLocalFallback ? 'RM' : 'N/A',
    ip: allowDomesticLocalFallback ? '127.0.0.1' : '0.0.0.0',
    isChile: allowDomesticLocalFallback,
    requires2FA: !allowDomesticLocalFallback,
  };
}

async function postTwoFactorBridgeOrFetch(payload: Record<string, unknown>, extraHeaders?: Record<string, string>): Promise<{ ok: boolean; status: number; data: OtpResponse }> {
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_send_2fa_otp === 'function') {
    const token = extraHeaders?.['X-Session-Token'] || '';
    const data = (await pyApi.edge_send_2fa_otp(JSON.stringify(payload), token)) as OtpResponse;
    return {
      ok: Boolean(data?.success),
      status: data?.success ? 200 : Number((data as any)?.status || 400),
      data: data || { success: false, error: 'Respuesta vacía de DesktopBridge 2FA.' },
    };
  }
  const res = await fetch(resolveEdgeApiUrl('/api/send-2fa-otp'), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(extraHeaders || {}) },
    body: JSON.stringify(payload),
  });
  const data = await readOtpResponse(res);
  return { ok: res.ok, status: res.status, data };
}

/**
 * Dispatches an email with a 6-digit verification code to the user's corporate email
 */
export async function sendTwoFactorOtp(
  username: string,
  email: string,
  geoInfo: GeoLocationInfo,
  twoFactorChallenge?: string
): Promise<{ success: boolean; message: string; otpSession?: OtpSessionState; error?: string }> {
  try {
    const { ok, data } = await postTwoFactorBridgeOrFetch({
      action: 'send',
      username,
      email,
      country: geoInfo.country,
      city: geoInfo.city,
      ip: geoInfo.ip,
      ...(twoFactorChallenge ? { twoFactorChallenge } : {}),
    });

    if (ok && data.success === true && typeof data.otpSignature === 'string' && typeof data.expiresAt === 'number') {
      return {
        success: true,
        message: data.message || 'Código de verificación enviado.',
        otpSession: {
          otpSignature: data.otpSignature,
          expiresAt: data.expiresAt,
          nonce: data.nonce,
        },
      };
    }
    return {
      success: false,
      message: data.error || 'No se pudo enviar el código de verificación.',
      error: data.error,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error de conexión al despachar 2FA.',
      error: err?.message,
    };
  }
}

/**
 * Verifies the 6-digit OTP code or Admin Override Code
 */
export async function verifyTwoFactorOtp(
  username: string,
  code: string,
  otpSession?: OtpSessionState,
  twoFactorChallenge?: string
): Promise<{ success: boolean; message?: string; isOverride?: boolean; twoFactorProof?: string; error?: string }> {
  try {
    const { ok, data } = await postTwoFactorBridgeOrFetch({
      action: 'verify',
      username,
      code,
      otpSignature: otpSession?.otpSignature,
      expiresAt: otpSession?.expiresAt,
      nonce: otpSession?.nonce,
      twoFactorChallenge,
    });

    if (ok && data.success === true) {
      return {
        success: true,
        message: data.message,
        isOverride: data.isOverride,
        twoFactorProof: data.twoFactorProof,
      };
    }
    return {
      success: false,
      error: data.error || 'Código incorrecto o expirado.',
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error de conexión al verificar 2FA.',
    };
  }
}

/**
 * Notifies Root Admin (mskill) to request international access authorization
 */
export async function requestAdminUnlock(
  username: string,
  email: string,
  geoInfo: GeoLocationInfo,
  twoFactorChallenge?: string
): Promise<{ success: boolean; message: string }> {
  try {
    const { ok, data } = await postTwoFactorBridgeOrFetch({
      action: 'request_admin_unlock',
      username,
      email,
      country: geoInfo.country,
      city: geoInfo.city,
      ip: geoInfo.ip,
      ...(twoFactorChallenge ? { twoFactorChallenge } : {}),
    });
    if (ok && data.success === true) {
      return { success: true, message: data.message || 'Se ha notificado al Administrador Principal.' };
    }
    return { success: false, message: data.error || data.message || 'No se pudo contactar al Administrador.' };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error al contactar al Administrador.',
    };
  }
}

/**
 * Obtains or generates an admin contingency override code for a traveling user
 */
export async function getAdminOverrideCode(
  username?: string,
  adminCredentials?: { adminUsername: string; adminPassword: string }
): Promise<{ success: boolean; code?: string; dayStamp?: string; target?: string; error?: string }> {
  try {
    const { getEdgeSessionHeaders } = await import('./edgeSessionService');
    const { ok, data } = await postTwoFactorBridgeOrFetch(
      {
        action: 'generate_admin_override',
        username: username || '',
        ...(adminCredentials?.adminUsername ? { adminUsername: adminCredentials.adminUsername } : {}),
        ...(adminCredentials?.adminPassword ? { adminPassword: adminCredentials.adminPassword } : {}),
      },
      getEdgeSessionHeaders()
    );
    if (ok && data.success === true) {
      return {
        success: true,
        code: data.code,
        dayStamp: data.dayStamp,
        target: data.target,
      };
    }
    return {
      success: false,
      error: data.error || 'Error al generar código de contingencia.',
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error de conexión al generar código.',
    };
  }
}
