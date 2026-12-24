import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  getOfflineModeSnapshotObject,
  setManualOfflineMode,
  subscribeOfflineState,
} from '../../src/core/storage/offlineModeManager';
import {
  getLocalPlatformConfig,
  saveLocalPlatformConfig,
  subscribeLocalPlatformConfig,
} from '../../src/core/storage/localPlatformConfig';

const rootDir = path.resolve(__dirname, '..', '..');

describe('Reactividad Instantánea Offline/Online & React Compiler Safe (v2.50.1)', () => {
  it('actualiza de forma síncrona el snapshot y notifica suscriptores al alternar setManualOfflineMode', () => {
    setManualOfflineMode(false);
    const initial = getOfflineModeSnapshotObject();
    expect(initial.isManualOffline).toBe(false);

    let notifications = 0;
    const unsub = subscribeOfflineState(() => {
      notifications += 1;
    });

    setManualOfflineMode(true);
    const afterOffline = getOfflineModeSnapshotObject();
    expect(afterOffline.isManualOffline).toBe(true);
    expect(afterOffline.isOffline).toBe(true);
    expect(afterOffline).not.toBe(initial);
    expect(notifications).toBeGreaterThanOrEqual(1);

    setManualOfflineMode(false);
    const afterOnline = getOfflineModeSnapshotObject();
    expect(afterOnline.isManualOffline).toBe(false);
    expect(afterOnline).not.toBe(afterOffline);
    unsub();
  });

  it('useLocalPlatformConfig notifica cambios con referencias nuevas para useSyncExternalStore', () => {
    let configNotifs = 0;
    const unsub = subscribeLocalPlatformConfig(() => {
      configNotifs += 1;
    });
    const prev = getLocalPlatformConfig();
    const next = saveLocalPlatformConfig({ isManualOffline: true });
    expect(next).not.toBe(prev);
    expect(next.isManualOffline).toBe(true);
    expect(configNotifs).toBe(1);
    saveLocalPlatformConfig({ isManualOffline: false });
    unsub();
  });

  it('ningún hook retorna un valor distinto tras descartar el retorno de useSyncExternalStore (evita cacheo de React Compiler)', () => {
    const offlineSrc = fs.readFileSync(
      path.join(rootDir, 'src/core/storage/offlineModeManager.ts'),
      'utf8'
    );
    const configSrc = fs.readFileSync(
      path.join(rootDir, 'src/core/storage/localPlatformConfig.ts'),
      'utf8'
    );

    expect(offlineSrc).toContain('return useSyncExternalStore(');
    expect(configSrc).toContain('return useSyncExternalStore(');
  });
});
