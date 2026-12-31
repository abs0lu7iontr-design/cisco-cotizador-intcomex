// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: Server-Side Security Policy Helper
// Persists runtime authentication controls (2FA & anti-bot challenge) in
// Firestore (`system_security_policy/default`) with short-lived KV cache.
// Default policy fixes Santiago CL admin lockout (`require2FAForAdminsInChile: false`)
// while keeping international 2FA and anti-bot challenge enabled by default.
// ============================================================================

import type { EdgeEnv } from './edgeAuth';
import { createServiceRecord, patchServiceRecord, readServiceRecordDetailed } from './readServiceRecord';
import { recordCloudDbReads } from './cloudReadQuota';

export const SECURITY_POLICY_COLLECTION = 'system_security_policy';
export const SECURITY_POLICY_DOC_ID = 'default';
const SECURITY_POLICY_KV_KEY = 'sec-policy:default:v1';
const SECURITY_POLICY_KV_TTL_SECONDS = 60;
const SECURITY_POLICY_MEM_TTL_MS = 30_000;

let policyMemCache: { policy: SecurityPolicy; found: boolean; expiresAt: number } | null = null;

export interface SecurityPolicy {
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

export type SecurityPolicyBooleanKey =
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

export const SECURITY_POLICY_BOOLEAN_KEYS: readonly SecurityPolicyBooleanKey[] = [
  'global2FAEnabled',
  'require2FAForAdminsInChile',
  'require2FAOutsideChile',
  'turnstileEnabled',
  'passkeyAuthEnabled',
  'partnerPortalEnabled',
  'aiProxyEnabled',
  'strictLoginRateLimit',
  'identifierFirstLogin',
  'maintenanceMode',
  'exemptAccessoryArancelWithHardware',
] as const;

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  global2FAEnabled: true,
  require2FAForAdminsInChile: false,
  require2FAOutsideChile: true,
  turnstileEnabled: true,
  passkeyAuthEnabled: true,
  partnerPortalEnabled: true,
  aiProxyEnabled: true,
  strictLoginRateLimit: true,
  identifierFirstLogin: true,
  maintenanceMode: false,
  exemptAccessoryArancelWithHardware: true,
  updatedAt: null,
  updatedBy: null,
};

/**
 * Determina si un cambio de política deshabilita o relaja una protección de ciberseguridad
 * (o activa modo mantenimiento), exigiendo código OTP enviado al correo del Administrador.
 */
export function doesPolicyPatchRequireEmailOtp(
  current: SecurityPolicy,
  patch: Partial<Record<SecurityPolicyBooleanKey, boolean>>
): boolean {
  const disableKeys: SecurityPolicyBooleanKey[] = [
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

function normalizePolicy(raw: Record<string, unknown> | null | undefined): SecurityPolicy {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SECURITY_POLICY };
  }
  return {
    global2FAEnabled: typeof raw.global2FAEnabled === 'boolean' ? raw.global2FAEnabled : DEFAULT_SECURITY_POLICY.global2FAEnabled,
    require2FAForAdminsInChile:
      typeof raw.require2FAForAdminsInChile === 'boolean'
        ? raw.require2FAForAdminsInChile
        : DEFAULT_SECURITY_POLICY.require2FAForAdminsInChile,
    require2FAOutsideChile:
      typeof raw.require2FAOutsideChile === 'boolean'
        ? raw.require2FAOutsideChile
        : DEFAULT_SECURITY_POLICY.require2FAOutsideChile,
    turnstileEnabled: typeof raw.turnstileEnabled === 'boolean' ? raw.turnstileEnabled : DEFAULT_SECURITY_POLICY.turnstileEnabled,
    passkeyAuthEnabled: typeof raw.passkeyAuthEnabled === 'boolean' ? raw.passkeyAuthEnabled : DEFAULT_SECURITY_POLICY.passkeyAuthEnabled,
    partnerPortalEnabled: typeof raw.partnerPortalEnabled === 'boolean' ? raw.partnerPortalEnabled : DEFAULT_SECURITY_POLICY.partnerPortalEnabled,
    aiProxyEnabled: typeof raw.aiProxyEnabled === 'boolean' ? raw.aiProxyEnabled : DEFAULT_SECURITY_POLICY.aiProxyEnabled,
    strictLoginRateLimit: typeof raw.strictLoginRateLimit === 'boolean' ? raw.strictLoginRateLimit : DEFAULT_SECURITY_POLICY.strictLoginRateLimit,
    identifierFirstLogin: typeof raw.identifierFirstLogin === 'boolean' ? raw.identifierFirstLogin : DEFAULT_SECURITY_POLICY.identifierFirstLogin,
    maintenanceMode: typeof raw.maintenanceMode === 'boolean' ? raw.maintenanceMode : DEFAULT_SECURITY_POLICY.maintenanceMode,
    exemptAccessoryArancelWithHardware:
      typeof raw.exemptAccessoryArancelWithHardware === 'boolean'
        ? raw.exemptAccessoryArancelWithHardware
        : DEFAULT_SECURITY_POLICY.exemptAccessoryArancelWithHardware,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy.trim() ? raw.updatedBy : null,
  };
}

/** Reads the active security policy strictly, distinguishing unavailable backend from missing doc. */
export async function readSecurityPolicyStrict(
  env: EdgeEnv,
  options?: { bypassCache?: boolean; waitUntil?: (p: Promise<unknown>) => void }
): Promise<{ ok: true; policy: SecurityPolicy; found: boolean } | { ok: false; policy: SecurityPolicy }> {
  const nowMs = Date.now();
  if (!options?.bypassCache && policyMemCache && nowMs < policyMemCache.expiresAt) {
    return { ok: true, policy: { ...policyMemCache.policy }, found: policyMemCache.found };
  }
  if (!options?.bypassCache && env?.EDGE_SECURITY_KV) {
    try {
      const cached = await env.EDGE_SECURITY_KV.get(SECURITY_POLICY_KV_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as Record<string, unknown>;
        const isEnvelope = typeof parsed?.found === 'boolean' && parsed?.policy && typeof parsed.policy === 'object';
        const policy = normalizePolicy(isEnvelope ? (parsed.policy as Record<string, unknown>) : parsed);
        const found = isEnvelope ? Boolean(parsed.found) : true;
        policyMemCache = { policy, found, expiresAt: nowMs + SECURITY_POLICY_MEM_TTL_MS };
        return { ok: true, policy, found };
      }
    } catch {}
  }

  try {
    const result = await readServiceRecordDetailed(env, `${SECURITY_POLICY_COLLECTION}/${SECURITY_POLICY_DOC_ID}`);
    if (result.status === 'unavailable') {
      return { ok: false, policy: { ...DEFAULT_SECURITY_POLICY } };
    }
    recordCloudDbReads(SECURITY_POLICY_COLLECTION, 1, env, options?.waitUntil);
    if (result.status === 'not_found') {
      const fallbackPolicy = { ...DEFAULT_SECURITY_POLICY };
      policyMemCache = { policy: fallbackPolicy, found: false, expiresAt: Date.now() + SECURITY_POLICY_MEM_TTL_MS };
      if (env?.EDGE_SECURITY_KV) {
        try {
          await env.EDGE_SECURITY_KV.put(
            SECURITY_POLICY_KV_KEY,
            JSON.stringify({ found: false, policy: fallbackPolicy }),
            { expirationTtl: SECURITY_POLICY_KV_TTL_SECONDS }
          );
        } catch {}
      }
      return { ok: true, policy: fallbackPolicy, found: false };
    }
    const normalized = normalizePolicy(result.data);
    policyMemCache = { policy: normalized, found: true, expiresAt: Date.now() + SECURITY_POLICY_MEM_TTL_MS };
    if (env?.EDGE_SECURITY_KV) {
      try {
        await env.EDGE_SECURITY_KV.put(
          SECURITY_POLICY_KV_KEY,
          JSON.stringify({ found: true, policy: normalized }),
          { expirationTtl: SECURITY_POLICY_KV_TTL_SECONDS }
        );
      } catch {}
    }
    return { ok: true, policy: normalized, found: true };
  } catch {
    return { ok: false, policy: { ...DEFAULT_SECURITY_POLICY } };
  }
}

/** Reads the active security policy (KV cache -> Firestore -> safe defaults). */
export async function readSecurityPolicy(
  env: EdgeEnv,
  options?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<SecurityPolicy> {
  const result = await readSecurityPolicyStrict(env, options);
  return result.policy;
}

/** Saves an updated security policy to Firestore (Service Account) without overwriting untouched keys from stale cache. */
export async function writeSecurityPolicy(
  env: EdgeEnv,
  patch: Partial<Record<SecurityPolicyBooleanKey, boolean>>,
  actorUsername: string,
  options?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<{ ok: boolean; unavailable?: boolean; policy?: SecurityPolicy }> {
  const currentRes = await readSecurityPolicyStrict(env, { bypassCache: true, waitUntil: options?.waitUntil });
  if (!currentRes.ok) {
    return { ok: false, unavailable: true };
  }

  const patchKeys: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
    updatedBy: String(actorUsername || 'admin').trim().toLowerCase(),
  };
  for (const key of SECURITY_POLICY_BOOLEAN_KEYS) {
    if (typeof patch[key] === 'boolean') {
      patchKeys[key] = patch[key];
    }
  }

  const next: SecurityPolicy = {
    global2FAEnabled: typeof patch.global2FAEnabled === 'boolean' ? patch.global2FAEnabled : currentRes.policy.global2FAEnabled,
    require2FAForAdminsInChile:
      typeof patch.require2FAForAdminsInChile === 'boolean'
        ? patch.require2FAForAdminsInChile
        : currentRes.policy.require2FAForAdminsInChile,
    require2FAOutsideChile:
      typeof patch.require2FAOutsideChile === 'boolean'
        ? patch.require2FAOutsideChile
        : currentRes.policy.require2FAOutsideChile,
    turnstileEnabled: typeof patch.turnstileEnabled === 'boolean' ? patch.turnstileEnabled : currentRes.policy.turnstileEnabled,
    passkeyAuthEnabled: typeof patch.passkeyAuthEnabled === 'boolean' ? patch.passkeyAuthEnabled : currentRes.policy.passkeyAuthEnabled,
    partnerPortalEnabled: typeof patch.partnerPortalEnabled === 'boolean' ? patch.partnerPortalEnabled : currentRes.policy.partnerPortalEnabled,
    aiProxyEnabled: typeof patch.aiProxyEnabled === 'boolean' ? patch.aiProxyEnabled : currentRes.policy.aiProxyEnabled,
    strictLoginRateLimit: typeof patch.strictLoginRateLimit === 'boolean' ? patch.strictLoginRateLimit : currentRes.policy.strictLoginRateLimit,
    identifierFirstLogin: typeof patch.identifierFirstLogin === 'boolean' ? patch.identifierFirstLogin : currentRes.policy.identifierFirstLogin,
    maintenanceMode: typeof patch.maintenanceMode === 'boolean' ? patch.maintenanceMode : currentRes.policy.maintenanceMode,
    exemptAccessoryArancelWithHardware:
      typeof patch.exemptAccessoryArancelWithHardware === 'boolean'
        ? patch.exemptAccessoryArancelWithHardware
        : currentRes.policy.exemptAccessoryArancelWithHardware,
    updatedAt: patchKeys.updatedAt as string,
    updatedBy: patchKeys.updatedBy as string,
  };

  const docPath = `${SECURITY_POLICY_COLLECTION}/${SECURITY_POLICY_DOC_ID}`;
  let saved = false;
  if (currentRes.found) {
    saved = await patchServiceRecord(env, docPath, patchKeys);
  } else {
    const created = await createServiceRecord(
      env,
      SECURITY_POLICY_COLLECTION,
      SECURITY_POLICY_DOC_ID,
      next as unknown as Record<string, unknown>
    );
    if (created === 'created') {
      saved = true;
    } else if (created === 'exists') {
      saved = await patchServiceRecord(env, docPath, patchKeys);
    }
  }

  if (!saved) {
    return { ok: false };
  }

  policyMemCache = { policy: next, found: true, expiresAt: Date.now() + SECURITY_POLICY_MEM_TTL_MS };
  if (env?.EDGE_SECURITY_KV) {
    try {
      await env.EDGE_SECURITY_KV.put(
        SECURITY_POLICY_KV_KEY,
        JSON.stringify({ found: true, policy: next }),
        { expirationTtl: SECURITY_POLICY_KV_TTL_SECONDS }
      );
    } catch {}
  }

  return { ok: true, policy: next };
}
