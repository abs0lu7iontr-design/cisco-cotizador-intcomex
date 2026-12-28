import { describe, expect, it, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkEdgeRateLimit,
  invalidateEdgeUserStatusCache,
  mintEdgeSessionToken,
  verifyEdgeSessionToken,
} from '../../functions/lib/edgeAuth';

const rootDir = path.resolve(__dirname, '..', '..');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Opción A: Rate limiting nativo, caché de sesión y alertas de salud (v2.54.13)', () => {
  it('usa EDGE_AUTH_RATE_LIMITER / EDGE_RATE_LIMITER sin llamar a Firestore ni fallar 503 si el binding lanza error', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('should not hit firestore'));
    let kvPuts = 0;
    const limiterKeys: string[] = [];

    const envWithNative: any = {
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'a@b.c', private_key: 'invalid' }),
      EDGE_AUTH_RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          limiterKeys.push(key);
          return { success: true };
        },
      },
      EDGE_SECURITY_KV: {
        get: async () => null,
        put: async () => {
          kvPuts += 1;
        },
      },
    };

    const bucket = `opt-a-native-${Date.now()}`;
    const r1 = await checkEdgeRateLimit(bucket, 2, 60, envWithNative, { useKv: true });
    const r2 = await checkEdgeRateLimit(bucket, 2, 60, envWithNative, { useKv: true });
    const r3 = await checkEdgeRateLimit(bucket, 2, 60, envWithNative, { useKv: true });

    expect(r1.allowed).toBe(true);
    expect(r1.unavailable).toBeUndefined();
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(limiterKeys).toEqual([bucket, bucket, bucket]);
    expect(kvPuts).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Si el binding nativo falla, degrada a memoria local sin retornar unavailable:true (sin 503)
    const envFailingLimiter: any = {
      EDGE_AUTH_RATE_LIMITER: {
        limit: async () => {
          throw new Error('limiter glitch');
        },
      },
    };
    const rFallback = await checkEdgeRateLimit(`opt-a-fallback-${Date.now()}`, 5, 60, envFailingLimiter, { useKv: true });
    expect(rFallback.allowed).toBe(true);
    expect(rFallback.unavailable).toBeUndefined();
  });

  it('si EDGE_SECURITY_KV falla con error/cuota, degrada a memoria/Cache API sin 503 ni Firestore', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('should not hit firestore'));
    const envWithFailingKv: any = {
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'a@b.c', private_key: 'invalid' }),
      EDGE_SECURITY_KV: {
        get: async () => {
          throw new Error('KV 429 limit exceeded');
        },
        put: async () => {
          throw new Error('KV 429 limit exceeded');
        },
      },
    };

    const bucket = `opt-a-kv-fallback-${Date.now()}`;
    const r1 = await checkEdgeRateLimit(bucket, 2, 60, envWithFailingKv, { useKv: true });
    const r2 = await checkEdgeRateLimit(bucket, 2, 60, envWithFailingKv, { useKv: true });
    const r3 = await checkEdgeRateLimit(bucket, 2, 60, envWithFailingKv, { useKv: true });

    expect(r1.allowed).toBe(true);
    expect(r1.unavailable).toBeUndefined();
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('verifyEdgeSessionToken expone invalidación de caché y distingue backendError 503 de 401', async () => {
    await invalidateEdgeUserStatusCache('qauser', 'cisco-automated');
    const env: any = {
      EDGE_SESSION_SECRET: 'super-secret-test-key-v2-54-13',
      FIREBASE_PROJECT_ID: 'cisco-automated',
    };
    const minted = await mintEdgeSessionToken('qauser', 'admin', env, 3600);
    expect(minted?.token).toBeTruthy();

    const req = new Request('https://cisco-automated.pages.dev/api/cloud-db', {
      headers: { 'X-Session-Token': minted!.token },
    });
    const verified = await verifyEdgeSessionToken(req, env);
    expect(verified.valid).toBe(true);
    expect(verified.username).toBe('qauser');

    const cloudDbSrc = fs.readFileSync(path.join(rootDir, 'functions/api/cloud-db.ts'), 'utf8');
    const sessionAuthSrc = fs.readFileSync(path.join(rootDir, 'functions/api/session-auth.ts'), 'utf8');
    const healthSrc = fs.readFileSync(path.join(rootDir, 'src/modules/health/healthService.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');

    expect(cloudDbSrc).toContain('session.backendError');
    expect(cloudDbSrc).toContain('invalidateEdgeUserStatusCache');
    expect(sessionAuthSrc).toContain('current.backendError');
    expect(sessionAuthSrc).toContain('invalidateEdgeUserStatusCache');
    expect(healthSrc).toContain('isTransient');
    expect(appSrc).toContain('isAdminUser &&');
    expect(appSrc).toContain('healthRetryCountRef');
  });
});
