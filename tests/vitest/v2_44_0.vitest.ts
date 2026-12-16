import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(__dirname, '../..');

describe('Cisco Automated v2.44.0 — Rendimiento, Boot, Sync & Bugs P1/P2', () => {
  it('AuthManager Desktop usa 100,000 iteraciones PBKDF2-SHA256 y verifica legacy SHA-256 / 310k', () => {
    const pyScript = `
import hashlib, json, sys
sys.path.insert(0, 'desktop_app')
from auth_manager import AuthManager

assert AuthManager.PBKDF2_ITERATIONS == 100000, AuthManager.PBKDF2_ITERATIONS
hashed = AuthManager.hash_password('ClaveSegura#2026!')
assert hashed.startswith('pbkdf2$100000$'), hashed
assert AuthManager.verify_password('ClaveSegura#2026!', hashed)
assert not AuthManager.verify_password('WrongPass', hashed)

legacy_sha = hashlib.sha256(('Legacy#2026' + 'Cisco_Automated_Intcomex_Salt_2026!').encode()).hexdigest()
assert AuthManager.verify_password('Legacy#2026', legacy_sha)
assert AuthManager.PBKDF2_ITERATIONS == 100000
print('OK')
`;
    const output = execFileSync('python', ['-c', pyScript], { cwd: rootDir, encoding: 'utf8' });
    expect(output.trim()).toBe('OK');
  });

  it('desktop_window.py unifica todos los puentes Edge sobre _forward_edge_request', () => {
    const pyCode = fs.readFileSync(path.join(rootDir, 'desktop_app', 'desktop_window.py'), 'utf8');
    const unifiedMethods = [
      'edge_session_auth',
      'refresh_firebase_token',
      'edge_send_2fa_otp',
      'edge_fedex_track',
      'edge_deal_reminder',
      'edge_geo_auth',
      'edge_cisco_proxy',
      'edge_logout',
      'edge_partner_quote',
      'edge_ai_proxy',
      'edge_mining_audit',
    ];
    for (const method of unifiedMethods) {
      const idx = pyCode.indexOf(`def ${method}(`);
      expect(idx).toBeGreaterThan(-1);
      const snippet = pyCode.slice(idx, idx + 1500);
      expect(snippet).toContain('_forward_edge_request(');
    }
  });

  it('LoginScreen.tsx protege el flujo 2FA con && twoFactorChallenge y no importa firestoreService/firebaseConfig estáticamente', () => {
    const loginCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LoginScreen.tsx'), 'utf8');
    expect(loginCode).toContain('if (currentGeo.requires2FA && !isOffline && twoFactorChallenge)');
    expect(loginCode).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+['"]\.\.\/modules\/cloud\/firestoreService['"]/m);
    expect(loginCode).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+['"]\.\.\/modules\/cloud\/firebaseConfig['"]/m);
  });

  it('store.tsx difiere módulos pesados Firebase/Firestore/FastTrack y Login precache excluye vendor-firebase', () => {
    const storeCode = fs.readFileSync(path.join(rootDir, 'src', 'core', 'store.tsx'), 'utf8');
    expect(storeCode).not.toMatch(/^import\s+\{[^}]*saveEstimateToCloud[^}]*\}\s+from\s+['"]\.\.\/modules\/cloud\/firestoreService['"]/m);
    expect(storeCode).not.toMatch(/^import\s+\{[^}]*ensureFirebaseAuthSession[^}]*\}\s+from\s+['"]\.\.\/modules\/cloud\/firebaseConfig['"]/m);
    expect(storeCode).not.toMatch(/^import\s+\{[^}]*auditEstimateWithFastTrack[^}]*\}\s+from\s+['"]\.\.\/modules\/fasttrack\/fastTrackAuditor['"]/m);

    const prepareCode = fs.readFileSync(path.join(rootDir, 'scripts', 'prepare_deploy.js'), 'utf8');
    expect(prepareCode).not.toMatch(/PRECACHE_CHUNKS\s*=.*vendor-firebase/);
  });

  it('excelWorker.ts carga sub-motores Excel/PDF/DSV/CCW-R bajo demanda y sin @google/genai en dependencias', () => {
    const workerCode = fs.readFileSync(path.join(rootDir, 'src', 'core', 'workers', 'excelWorker.ts'), 'utf8');
    expect(workerCode).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+['"]\.\.\/excelEngine['"]/m);
    expect(workerCode).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/modules\/estimate\/nativeProposalExporter['"]/m);
    expect(workerCode).toContain("await import('../excelEngine')");
    expect(workerCode).toContain("await import('../../modules/estimate/nativeProposalExporter')");

    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@google/genai']).toBeUndefined();
    const viteCode = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
    expect(viteCode).not.toContain('vendor-genai');
  });

  it('feedbackService.ts preserva tickets creados offline pendientes al sincronizar con la nube', () => {
    const fbCode = fs.readFileSync(path.join(rootDir, 'src', 'modules', 'feedback', 'feedbackService.ts'), 'utf8');
    expect(fbCode).toContain('getLocalCachedTickets()');
    expect(fbCode).toContain('pendingTicketIds');
    expect(fbCode).toContain('mergedTickets');
  });

  it('Los 5 consumos migrados usan useCurrentUserSession y los servicios nube implementan in-flight coalescing', () => {
    const zustandConsumers = [
      'src/modules/health/HealthDashboardView.tsx',
      'src/modules/demandIntelligence/DemandIntelligenceView.tsx',
      'src/components/AccessNotificationsDropdown.tsx',
      'src/modules/bo/DealReminderAlertModal.tsx',
      'src/modules/bo/FedExApiConfigModal.tsx',
    ];
    for (const relPath of zustandConsumers) {
      const code = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      expect(code).toContain('useCurrentUserSession');
      expect(code).not.toContain('useCiscoAutomatedStore');
    }

    const syncServices = [
      { file: 'src/modules/bo/boTrackingService.ts', guard: 'boTrackingsInFlight' },
      { file: 'src/modules/pipeline/pipelineStorage.ts', guard: 'pipelineSyncInFlight' },
      { file: 'src/modules/forecast/forecastStorage.ts', guard: 'forecastSyncInFlight' },
      { file: 'src/modules/bo/boSkuCatalogService.ts', guard: 'boSkuFetchInFlight' },
    ];
    for (const svc of syncServices) {
      const code = fs.readFileSync(path.join(rootDir, svc.file), 'utf8');
      expect(code).toContain(svc.guard);
    }
  });
});
