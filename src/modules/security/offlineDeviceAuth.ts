// ============================================================================
// CISCO AUTOMATED - SECURE DEVICE OFFLINE AUTHENTICATION VAULT
// Enables authenticated Modo Offline logins on browsers/Tauri after at least
// one verified Online login on the same device. Uses per-device random salts
// with PBKDF2-SHA256 (100,000 iterations) stored exclusively in IndexedDB
// (never in localStorage and never copying cloud password hashes).
// ============================================================================

import { UserSession } from '../../core/types';
import { STORES, idbGet, idbSet } from '../../core/storage/indexedDbStorage';

const DEVICE_OFFLINE_AUTH_KEY = 'cisco_device_offline_auth_v1';
const OFFLINE_ENROLLMENT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 días desde último ingreso Online
const PBKDF2_ITERATIONS = 100_000;

interface DeviceOfflineAuthEntry {
  username: string;
  full_name: string;
  role: UserSession['role'];
  email?: string;
  verifier: string; // pbkdf2$100000$<saltHex>$<digestHex>
  enrolledAt: number;
  expiresAt: number;
}

export type DeviceOfflineAuthResult =
  | { success: true; user: UserSession }
  | {
      success: false;
      reason: 'not_enrolled' | 'expired' | 'invalid_credentials' | 'crypto_unavailable';
      error: string;
    };

const memoryFallbackStore = new Map<string, Record<string, DeviceOfflineAuthEntry>>();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  let diff = 0;
  for (let i = 0; i < aHex.length; i++) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  passwordPlain: string,
  salt: Uint8Array,
  iterations: number
): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;

  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(passwordPlain),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(salt).buffer;
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBuffer,
      iterations,
    },
    baseKey,
    256
  );
  return toHex(new Uint8Array(derivedBits));
}

async function createDeviceVerifier(passwordPlain: string): Promise<string | null> {
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle) {
    return null;
  }
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const digestHex = await derivePbkdf2Hex(passwordPlain, salt, PBKDF2_ITERATIONS);
  if (!digestHex) return null;
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${digestHex}`;
}

async function verifyDeviceVerifier(passwordPlain: string, encoded: string): Promise<boolean> {
  const parts = String(encoded || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 500_000) {
    return false;
  }
  const salt = fromHex(parts[2]);
  const expectedHex = parts[3];
  if (!salt || !expectedHex) return false;
  const actualHex = await derivePbkdf2Hex(passwordPlain, salt, iterations);
  if (!actualHex) return false;
  return constantTimeEqualHex(actualHex, expectedHex);
}

async function readDeviceVault(): Promise<Record<string, DeviceOfflineAuthEntry>> {
  try {
    const stored = await idbGet<Record<string, DeviceOfflineAuthEntry>>(
      STORES.KEYVAL,
      DEVICE_OFFLINE_AUTH_KEY
    );
    if (stored && typeof stored === 'object') {
      return stored;
    }
  } catch {}
  return memoryFallbackStore.get(DEVICE_OFFLINE_AUTH_KEY) || {};
}

async function writeDeviceVault(vault: Record<string, DeviceOfflineAuthEntry>): Promise<void> {
  memoryFallbackStore.set(DEVICE_OFFLINE_AUTH_KEY, vault);
  try {
    await idbSet(STORES.KEYVAL, DEVICE_OFFLINE_AUTH_KEY, vault);
  } catch {}
}

/**
 * Enrolls or refreshes a per-device PBKDF2-SHA256 verifier right after a
 * verified online authentication so the user can sign in while Modo Offline is active.
 */
export async function enrollDeviceOfflineVerifier(
  usernameInput: string,
  passwordPlain: string,
  user: UserSession
): Promise<boolean> {
  const cleanUser = usernameInput.trim().toLowerCase();
  const cleanPass = passwordPlain.trim();
  if (!cleanUser || !cleanPass) return false;

  const verifier = await createDeviceVerifier(cleanPass);
  if (!verifier) return false;

  const now = Date.now();
  const vault = await readDeviceVault();
  vault[cleanUser] = {
    username: cleanUser,
    full_name: user.full_name || cleanUser,
    role: user.role,
    email: user.email || '',
    verifier,
    enrolledAt: now,
    expiresAt: now + OFFLINE_ENROLLMENT_TTL_MS,
  };
  await writeDeviceVault(vault);
  return true;
}

/**
 * Verifies user credentials against the enrolled local IndexedDB PBKDF2 verifier
 * when the app is operating in Modo Offline or without internet connectivity.
 */
export async function authenticateDeviceOffline(
  usernameInput: string,
  passwordPlain: string
): Promise<DeviceOfflineAuthResult> {
  const cleanUser = usernameInput.trim().toLowerCase();
  const cleanPass = passwordPlain.trim();
  if (!cleanUser || !cleanPass) {
    return {
      success: false,
      reason: 'invalid_credentials',
      error: 'Por favor complete el usuario y la contraseña.',
    };
  }

  if (!globalThis.crypto?.subtle) {
    return {
      success: false,
      reason: 'crypto_unavailable',
      error: 'El navegador actual no soporta verificación criptográfica offline.',
    };
  }

  const vault = await readDeviceVault();
  const entry = vault[cleanUser];
  if (!entry || !entry.verifier) {
    return {
      success: false,
      reason: 'not_enrolled',
      error: `Este computador aún no tiene acceso offline habilitado para @${cleanUser}. Inicia sesión una vez en modo ONLINE para activar el ingreso offline local, o cambia temporalmente a ONLINE.`,
    };
  }

  if (Date.now() > entry.expiresAt) {
    return {
      success: false,
      reason: 'expired',
      error: `La autorización offline local de @${cleanUser} expiró (30 días sin validar en línea). Cambia a ONLINE para renovarla.`,
    };
  }

  const valid = await verifyDeviceVerifier(cleanPass, entry.verifier);
  if (!valid) {
    return {
      success: false,
      reason: 'invalid_credentials',
      error: 'Usuario o contraseña incorrectos (verificación offline local).',
    };
  }

  return {
    success: true,
    user: {
      username: entry.username,
      full_name: entry.full_name,
      role: entry.role,
      email: entry.email || '',
    },
  };
}
