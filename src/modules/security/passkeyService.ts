// ============================================================================
// CISCO AUTOMATED v2.37.0 - WEBAUTHN PASSKEYS & CORPORATE SSO CLIENT SERVICE
// Permite registrar y autenticar con Windows Hello / TouchID / YubiKey (FIDO2)
// y ofrece punto de integración opcional para SSO Corporativo (Entra ID / Google).
// ============================================================================

import { getEdgeSessionHeaders } from './edgeSessionService';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';
import { logTelemetry } from '../../core/telemetryLogger';

const PASSKEY_REGISTRY_KEY = 'cisco_automated_passkey_registry_v1';

export interface StoredPasskeyMeta {
  username: string;
  credentialId: string;
  publicKeySpki: string;
  deviceLabel: string;
  createdAt: string;
}

function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials) &&
    window.location?.protocol !== 'file:'
  );
}

export function isCorporateSsoEnabled(): boolean {
  try {
    return String((import.meta as any)?.env?.VITE_ENABLE_CORPORATE_SSO || '').toLowerCase() === 'true';
  } catch {
    return false;
  }
}

export function getRegisteredPasskeys(): StoredPasskeyMeta[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PASSKEY_REGISTRY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRegisteredPasskey(meta: StoredPasskeyMeta): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const existing = getRegisteredPasskeys().filter(
      (k) => !(k.username === meta.username && k.credentialId === meta.credentialId)
    );
    existing.unshift(meta);
    localStorage.setItem(PASSKEY_REGISTRY_KEY, JSON.stringify(existing.slice(0, 10)));
  } catch {
    // ignore storage quota errors
  }
}

export async function removeRegisteredPasskey(
  credentialId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (typeof window !== 'undefined' && !(window as any).pywebview?.api) {
      const res = await fetch(resolveEdgeApiUrl('/api/passkey-auth'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
        body: JSON.stringify({ action: 'revoke', credentialId }),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.revoked) {
        return {
          success: false,
          error: data?.error || 'No se pudo revocar la Passkey en el servidor.',
        };
      }
    }
    if (typeof localStorage !== 'undefined') {
      const remaining = getRegisteredPasskeys().filter((k) => k.credentialId !== credentialId);
      localStorage.setItem(PASSKEY_REGISTRY_KEY, JSON.stringify(remaining));
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error revocando Passkey.' };
  }
}

export async function registerUserPasskey(
  username: string,
  displayName: string,
  currentPassword?: string
): Promise<{ success: boolean; credentialId?: string; message: string }> {
  if (!isWebAuthnSupported()) {
    return {
      success: false,
      message: 'WebAuthn Passkeys requiere navegador HTTPS moderno (no disponible en modo archivo local).',
    };
  }
  const cleanUser = username.trim().toLowerCase();
  try {
    const chRes = await fetch(resolveEdgeApiUrl('/api/passkey-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify({ action: 'challenge', username: cleanUser }),
    });
    const chData: any = await chRes.json().catch(() => null);
    if (!chRes.ok || !chData?.challenge) {
      return { success: false, message: chData?.error || 'No se pudo obtener desafío Passkey del servidor.' };
    }

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: fromBase64Url(chData.challenge).buffer as ArrayBuffer,
        rp: {
          name: 'Cisco Automated Intcomex',
          id: chData.rpId || window.location.hostname,
        },
        user: {
          id: new TextEncoder().encode(cleanUser),
          name: cleanUser,
          displayName: displayName || cleanUser,
        },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }], // ES256 (P-256)
        authenticatorSelection: {
          residentKey: 'required',
          requireResidentKey: true,
          userVerification: 'required',
        },
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      return { success: false, message: 'Registro de Passkey cancelado por el usuario.' };
    }

    const attestation = cred.response as AuthenticatorAttestationResponse;
    const spkiBuf =
      typeof attestation.getPublicKey === 'function' ? attestation.getPublicKey() : null;
    if (!spkiBuf) {
      return {
        success: false,
        message: 'Este navegador no expone getPublicKey() SPKI para registro WebAuthn.',
      };
    }

    const credentialId = toBase64Url(cred.rawId);
    const publicKeySpki = toBase64Url(spkiBuf);
    const clientDataJSON = toBase64Url(attestation.clientDataJSON);
    const attestationObject = toBase64Url(attestation.attestationObject);

    const regRes = await fetch(resolveEdgeApiUrl('/api/passkey-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify({
        action: 'register',
        credentialId,
        publicKeySpki,
        challengeToken: chData.challengeToken,
        clientDataJSON,
        attestationObject,
        ...(currentPassword ? { currentPassword } : {}),
      }),
    });
    const regData: any = await regRes.json().catch(() => null);
    if (!regRes.ok || !regData?.success) {
      return { success: false, message: regData?.error || 'Error registrando Passkey en Edge.' };
    }

    saveRegisteredPasskey({
      username: cleanUser,
      credentialId,
      publicKeySpki,
      deviceLabel: navigator.platform || 'Este Dispositivo',
      createdAt: new Date().toISOString(),
    });
    logTelemetry('info', 'PasskeyAuth', `Passkey registrada para ${cleanUser}`);
    return {
      success: true,
      credentialId,
      message: 'Passkey biométrica/PIN activada correctamente para inicio de sesión sin contraseña.',
    };
  } catch (err: any) {
    logTelemetry('warn', 'PasskeyAuth', 'Error registrando Passkey', err);
    return { success: false, message: err?.message || 'Error al registrar Passkey.' };
  }
}

export async function loginWithPasskey(username: string): Promise<{
  success: boolean;
  token?: string;
  expiresAt?: number;
  firebaseCustomToken?: string;
  user?: { username: string; full_name: string; role: string; email?: string };
  error?: string;
}> {
  if (!isWebAuthnSupported()) {
    return { success: false, error: 'Passkeys no soportadas en este entorno.' };
  }
  const cleanUser = username.trim().toLowerCase();
  const localKeys = cleanUser ? getRegisteredPasskeys().filter((k) => k.username === cleanUser) : [];

  try {
    const chRes = await fetch(resolveEdgeApiUrl('/api/passkey-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'challenge', username: cleanUser }),
    });
    const chData: any = await chRes.json().catch(() => null);
    if (!chRes.ok || !chData?.challenge || !chData?.challengeToken) {
      return { success: false, error: chData?.error || 'No se pudo iniciar desafío Passkey.' };
    }

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: fromBase64Url(chData.challenge).buffer as ArrayBuffer,
        rpId: chData.rpId || window.location.hostname,
        ...(localKeys.length > 0
          ? {
              allowCredentials: localKeys.map((k) => ({
                id: fromBase64Url(k.credentialId).buffer as ArrayBuffer,
                type: 'public-key' as const,
              })),
            }
          : {}),
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { success: false, error: 'Autenticación Passkey cancelada.' };
    }

    const resp = assertion.response as AuthenticatorAssertionResponse;
    const credentialId = toBase64Url(assertion.rawId);

    const verifyRes = await fetch(resolveEdgeApiUrl('/api/passkey-auth'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify',
        username: cleanUser,
        challengeToken: chData.challengeToken,
        credentialId,
        clientDataJSON: toBase64Url(resp.clientDataJSON),
        authenticatorData: toBase64Url(resp.authenticatorData),
        signature: toBase64Url(resp.signature),
      }),
    });
    const verifyData: any = await verifyRes.json().catch(() => null);
    if (!verifyRes.ok || !verifyData?.success || !verifyData?.user) {
      return { success: false, error: verifyData?.error || 'Verificación Passkey rechazada.' };
    }

    return {
      success: true,
      token: verifyData.token,
      expiresAt: verifyData.expiresAt,
      firebaseCustomToken: verifyData.firebaseCustomToken,
      user: verifyData.user,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al verificar Passkey.' };
  }
}
