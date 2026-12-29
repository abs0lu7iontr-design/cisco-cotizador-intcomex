import { describe, expect, it, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DAILY_READ_QUOTA_LIMIT,
  getDailyReadQuotaStats,
  recordCloudDbReads,
  resetDailyReadQuotaStateForTests,
} from '../../functions/lib/cloudReadQuota';

const rootDir = path.resolve(__dirname, '..', '..');

beforeEach(() => {
  resetDailyReadQuotaStateForTests();
});

describe('Medidor diario 50K lecturas y optimizaciones de lectura (v2.54.14)', () => {
  it('acumula lecturas por colección en memoria y evita escrituras KV innecesarias antes del umbral', async () => {
    let kvPuts = 0;
    const kvStore = new Map<string, string>();
    const fakeEnv: any = {
      EDGE_SECURITY_KV: {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvPuts += 1;
          kvStore.set(k, v);
        },
      },
    };

    recordCloudDbReads('estimates', 100, fakeEnv);
    recordCloudDbReads('cisco_forecast_records', 50, fakeEnv);
    expect(kvPuts).toBe(0);

    const midStats = await getDailyReadQuotaStats(fakeEnv);
    expect(midStats.readsUsed).toBe(150);
    expect(midStats.dailyLimit).toBe(DAILY_READ_QUOTA_LIMIT);
    expect(midStats.pct).toBe(0.3);
    expect(midStats.byCollection.estimates).toBe(100);
    expect(midStats.byCollection.cisco_forecast_records).toBe(50);
    expect(midStats.resetAtChileLabel).toContain('CL (00:00 PT)');

    const sessionAuthSrc = fs.readFileSync(path.join(rootDir, 'functions/api/session-auth.ts'), 'utf8');
    expect(sessionAuthSrc).toContain("'QUOTA_EXCEEDED'");
    expect(sessionAuthSrc).toContain('00:00 PT');

    // Al consultar como Admin con flushIfPositive, persiste delta una sola vez en KV
    const flushedStats = await getDailyReadQuotaStats(fakeEnv, { flushIfPositive: true });
    expect(flushedStats.readsUsed).toBe(150);
    expect(kvPuts).toBe(1);
    expect(kvStore.size).toBe(1);
  });

  it('cablea caché 60s de health_probe, polling partners_xcl 60 min y tarjeta Admin sin nombres de proveedor', () => {
    const cloudDbSrc = fs.readFileSync(path.join(rootDir, 'functions/api/cloud-db.ts'), 'utf8');
    const edgeClientSrc = fs.readFileSync(path.join(rootDir, 'src/modules/cloud/edgeFirestoreClient.ts'), 'utf8');
    const healthViewSrc = fs.readFileSync(path.join(rootDir, 'src/modules/health/HealthDashboardView.tsx'), 'utf8');

    expect(cloudDbSrc).toContain('HEALTH_PROBE_CACHE_OK_TTL_MS = 60_000');
    expect(cloudDbSrc).toContain('recordCloudDbReads');
    expect(cloudDbSrc).toContain('actor.isAdmin');
    expect(edgeClientSrc).toContain('3600000');

    expect(healthViewSrc).toContain('isAdmin && report?.readQuota');
    expect(healthViewSrc).toContain('Cuota Diaria Base Cloud (50K lecturas)');
    // Sin exponer proveedores en el bloque visible de cuota
    const quotaBlock = healthViewSrc.slice(
      healthViewSrc.indexOf('Cuota Diaria Base Cloud (50K lecturas)'),
      healthViewSrc.indexOf('4 Quadrants of System Health')
    );
    expect(quotaBlock).not.toMatch(/Firestore|Firebase|Cloudflare/i);
  });
});
