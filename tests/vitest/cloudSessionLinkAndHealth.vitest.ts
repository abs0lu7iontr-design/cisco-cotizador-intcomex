import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { extractHealthAlertSummary } from '../../src/modules/health/healthService';
import type { SystemHealthReport } from '../../src/modules/health/healthTypes';

const rootDir = path.resolve(__dirname, '..', '..');

function makeReport(overrides: Partial<SystemHealthReport> = {}): SystemHealthReport {
  return {
    overallStatus: 'degraded',
    score: 75,
    timestamp: new Date().toISOString(),
    appVersion: 'v2.50.3',
    checks: {
      firestore: {
        id: 'firestore',
        name: 'Base Cloud (API Corporativa)',
        category: 'cloud',
        status: 'degraded',
        latencyMs: 31,
        message: 'Sesión en la nube no vinculada aún (modo local o sesión expirada). Inicia sesión online para activar sincronización Cloud.',
        details: { projectId: 'cisco-automated', authReady: false },
        lastChecked: new Date().toISOString(),
      },
      storage: {
        id: 'storage',
        name: 'Almacenamiento Local',
        category: 'storage',
        status: 'healthy',
        latencyMs: 5,
        message: 'OK',
        lastChecked: new Date().toISOString(),
      },
    },
    storage: {
      storageManagerSupported: true,
      storageManagerUsageBytes: 1024,
      storageManagerQuotaBytes: 1024 * 1024 * 1024,
      storageManagerUsageFormatted: '1 KB',
      storageManagerQuotaFormatted: '1 GB',
      storageManagerPct: 0.1,
      isPersistentStorage: true,
      storageEngineName: 'SQLite',
      localStorageBytes: 1000,
      localStorageFormatted: '0.00 MB',
      localStoragePct: 1,
      indexedDbSupported: true,
      indexedDbReady: true,
      offlineQueueCount: 0,
      offlineQueueFailedCount: 0,
      tombstonesCount: 0,
    },
    runtime: {
      isDesktop: false,
      isOnline: true,
      isManualOffline: false,
      userAgent: 'Vitest',
      sessionUptimeMinutes: 5,
    },
    rates: {
      usdObs: 980,
      uf: 38000,
      spreadClp: 0,
      effectiveUsd: 980,
      provider: 'BCCh',
      dateKey: '2026-12-23',
      lastUpdated: new Date().toISOString(),
      isCached: false,
    },
    ...overrides,
  };
}

describe('Vinculación In-Place de Sesión Cloud desde Salud y OfflineSync (v2.50.3)', () => {
  it('marca authUnlinked=true cuando authReady=false en modo Online y false cuando está autenticado u Offline', () => {
    const unlinkedAlert = extractHealthAlertSummary(makeReport());
    expect(unlinkedAlert.authUnlinked).toBe(true);
    expect(unlinkedAlert.severity).toBe('degraded');

    const healthyAlert = extractHealthAlertSummary(
      makeReport({
        overallStatus: 'healthy',
        score: 100,
        checks: {
          firestore: {
            id: 'firestore',
            name: 'Base Cloud (API Corporativa)',
            category: 'cloud',
            status: 'healthy',
            latencyMs: 25,
            message: 'OK',
            details: { projectId: 'cisco-automated', authReady: true },
            lastChecked: new Date().toISOString(),
          },
        },
      })
    );
    expect(healthyAlert.authUnlinked).toBe(false);
    expect(healthyAlert.severity).toBe('healthy');
  });

  it('integra CloudSessionLinkModal en HealthDashboardView, OfflineSyncModal y App sin exponer proveedores', () => {
    const linkModal = fs.readFileSync(
      path.join(rootDir, 'src/components/CloudSessionLinkModal.tsx'),
      'utf8'
    );
    const healthView = fs.readFileSync(
      path.join(rootDir, 'src/modules/health/HealthDashboardView.tsx'),
      'utf8'
    );
    const offlineModal = fs.readFileSync(
      path.join(rootDir, 'src/components/OfflineSyncModal.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');

    expect(healthView).toContain('CloudSessionLinkModal');
    expect(healthView).toContain('Vincular Sesión Cloud');
    expect(offlineModal).toContain('CloudSessionLinkModal');
    expect(offlineModal).toContain('verifyActiveEdgeSessionOnServer');
    expect(appSrc).toContain('CloudSessionLinkModal');
    expect(appSrc).toContain('systemHealthAlert.authUnlinked');

    // Mantener reglas de oscuridad de infraestructura (v2.49.2)
    expect(linkModal).not.toContain('Firestore');
    expect(linkModal).not.toContain('Firebase');
    expect(linkModal).not.toContain('Cloudflare');
  });
});
