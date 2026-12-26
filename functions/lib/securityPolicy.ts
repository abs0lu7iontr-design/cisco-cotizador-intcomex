// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: Server-Side Security Policy Helper
// Persists runtime authentication controls (2FA & anti-bot challenge) in
// Firestore (`system_security_policy/default`) with short-lived KV cache.
// Default policy fixes Santiago CL admin lockout (`require2FAForAdminsInChile: false`)
// while keeping international 2FA and anti-bot challenge enabled by default.
// ============================================================================

import type { EdgeEnv } from './edgeAuth';
import { createServiceRecord, patchServiceRecord, readServiceRecord } from './readServiceRecord';

export const SECURITY_POLICY_COLLECTION = 'system_security_policy';
export const SECURITY_POLICY_DOC_ID = 'default';
const SECURITY_POLICY_KV_KEY = 'sec-policy:default:v1';
const SECURITY_POLICY_KV_TTL_SECONDS = 60;

export interface SecurityPolicy {
  global2FAEnabled: boolean;
  require2FAForAdminsInChile: boolean;
  require2FAOutsideChile: boolean;
  turnstileEnabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  global2FAEnabled: true,
  require2FAForAdminsInChile: false,
  require2FAOutsideChile: true,
  turnstileEnabled: true,
  updatedAt: null,
  updatedBy: null,
};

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
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy.trim() ? raw.updatedBy : null,
  };
}

/** Reads the active security policy (KV cache -> Firestore -> safe defaults). */
export async function readSecurityPolicy(env: EdgeEnv): Promise<SecurityPolicy> {
  if (env?.EDGE_SECURITY_KV) {
    try {
      const cached = await env.EDGE_SECURITY_KV.get(SECURITY_POLICY_KV_KEY);
      if (cached) {
        return normalizePolicy(JSON.parse(cached) as Record<string, unknown>);
      }
    } catch {}
  }

  try {
    const doc = await readServiceRecord(env, `${SECURITY_POLICY_COLLECTION}/${SECURITY_POLICY_DOC_ID}`);
    if (doc) {
      const normalized = normalizePolicy(doc);
      if (env?.EDGE_SECURITY_KV) {
        try {
          await env.EDGE_SECURITY_KV.put(SECURITY_POLICY_KV_KEY, JSON.stringify(normalized), {
            expirationTtl: SECURITY_POLICY_KV_TTL_SECONDS,
          });
        } catch {}
      }
      return normalized;
    }
  } catch {}

  return { ...DEFAULT_SECURITY_POLICY };
}

/** Saves an updated security policy to Firestore (Service Account) and updates KV cache immediately. */
export async function writeSecurityPolicy(
  env: EdgeEnv,
  patch: Partial<Pick<SecurityPolicy, 'global2FAEnabled' | 'require2FAForAdminsInChile' | 'require2FAOutsideChile' | 'turnstileEnabled'>>,
  actorUsername: string
): Promise<{ ok: boolean; policy?: SecurityPolicy }> {
  const current = await readSecurityPolicy(env);
  const next: SecurityPolicy = {
    global2FAEnabled: typeof patch.global2FAEnabled === 'boolean' ? patch.global2FAEnabled : current.global2FAEnabled,
    require2FAForAdminsInChile:
      typeof patch.require2FAForAdminsInChile === 'boolean'
        ? patch.require2FAForAdminsInChile
        : current.require2FAForAdminsInChile,
    require2FAOutsideChile:
      typeof patch.require2FAOutsideChile === 'boolean'
        ? patch.require2FAOutsideChile
        : current.require2FAOutsideChile,
    turnstileEnabled: typeof patch.turnstileEnabled === 'boolean' ? patch.turnstileEnabled : current.turnstileEnabled,
    updatedAt: new Date().toISOString(),
    updatedBy: String(actorUsername || 'admin').trim().toLowerCase(),
  };

  const docPath = `${SECURITY_POLICY_COLLECTION}/${SECURITY_POLICY_DOC_ID}`;
  let saved = await patchServiceRecord(env, docPath, next as unknown as Record<string, unknown>);
  if (!saved) {
    const created = await createServiceRecord(
      env,
      SECURITY_POLICY_COLLECTION,
      SECURITY_POLICY_DOC_ID,
      next as unknown as Record<string, unknown>
    );
    if (created === 'created') {
      saved = true;
    } else if (created === 'exists') {
      saved = await patchServiceRecord(env, docPath, next as unknown as Record<string, unknown>);
    }
  }

  if (!saved) {
    return { ok: false };
  }

  if (env?.EDGE_SECURITY_KV) {
    try {
      await env.EDGE_SECURITY_KV.put(SECURITY_POLICY_KV_KEY, JSON.stringify(next), {
        expirationTtl: SECURITY_POLICY_KV_TTL_SECONDS,
      });
    } catch {}
  }

  return { ok: true, policy: next };
}
