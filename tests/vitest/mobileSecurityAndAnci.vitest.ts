import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  authenticateDeviceOffline,
  clearAllOfflineDeviceVerifiers,
  enrollDeviceOfflineVerifier,
} from '../../src/modules/security/offlineDeviceAuth';
import { formatQuoteShareText } from '../../src/utils/mobileShareHelper';

const rootDir = path.resolve(__dirname, '..', '..');
const readFile = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

describe('Seguridad Móvil, PWA y Cumplimiento ANCI / Ley N° 21.719 (v2.52.0)', () => {
  it('index.html, manifest.json, _headers y sw.js aplican controles móviles seguros y no-store', () => {
    const html = readFile('index.html');
    const manifest = JSON.parse(readFile('public/manifest.json'));
    const headers = readFile('public/_headers');
    const sw = readFile('public/sw.js');

    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('format-detection" content="telephone=no"');
    expect(html).toContain('apple-touch-icon.png');
    expect(html).toContain('overflow-x-clip');

    expect(manifest.theme_color).toBe('#020617');
    expect(manifest.background_color).toBe('#020617');
    expect(manifest.icons.some((i: any) => i.src === '/icon-512-maskable.png' && i.purpose === 'maskable')).toBe(true);
    expect(manifest.icons.some((i: any) => i.src === '/icon-192.png' && i.type === 'image/png')).toBe(true);

    expect(headers).toContain('Cross-Origin-Resource-Policy: same-origin');
    expect(headers).toContain('publickey-credentials-get=(self)');
    expect(headers).toContain('/sw.js');
    expect(headers).toContain('/api/*');
    expect(headers).toContain('Cache-Control: no-store, max-age=0');

    expect(sw).toContain('PURGE_CACHES');
    expect(sw).toContain('quote_share');
    expect(sw).toContain('no-store');
    expect(sw).toContain('isCacheableResponse');
    expect(sw).toContain('width=device-width,initial-scale=1,viewport-fit=cover');
  });

  it('serviceWorkerManager no fuerza reload sin aprobación del usuario y ofrece PURGE_CACHES', () => {
    const mgr = readFile('src/core/serviceWorkerManager.ts');
    expect(mgr).toContain("updateViaCache: 'none'");
    expect(mgr).toContain('if (!userRequestedUpdate || refreshingOnControllerChange) return;');
    expect(mgr).toContain('applyPendingServiceWorkerUpdate');
    expect(mgr).toContain('purgeServiceWorkerCaches');
  });

  it('logout limpia secretos de sesión antes de navegar, soporta wipeLocalDevice y revokeAllSessions', () => {
    const store = readFile('src/core/store.tsx');
    const sessionAuth = readFile('functions/api/session-auth.ts');
    const cloudDb = readFile('functions/api/cloud-db.ts');
    const partnerPortal = readFile('src/components/PartnerQuotePortalView.tsx');
    const twoFactor = readFile('src/modules/security/TwoFactorModal.tsx');

    expect(store).toContain('clearClientSessionArtifacts');
    expect(store).toContain('revokeAllEdgeSessions');
    expect(store).toContain('clearAllOfflineDeviceVerifiers');
    expect(store).toContain('purgeServiceWorkerCaches');
    expect(store.indexOf('logoutEdgeSession()')).toBeLessThan(store.indexOf('checkAndApplyUpdateOnLogout()'));

    expect(sessionAuth).toContain("action === 'revoke_all'");
    expect(sessionAuth).toContain('sessionEpoch: crypto.randomUUID()');
    expect(cloudDb).toContain("action === 'report_security_incident'");
    expect(cloudDb).toContain('computeAnciDeadlines');

    expect(partnerPortal).toContain("cleanUrl.searchParams.delete('quote_share')");
    expect(partnerPortal).toContain('history.replaceState');

    expect(twoFactor).toContain('inputMode="numeric"');
    expect(twoFactor).not.toContain('(mskill)');
    expect(twoFactor).not.toContain('Notificar a mskill');
  });

  it('MobileEstimateCardList bloquea reclasificación en Modo Cliente / sin onSetRule y MobileMenuDrawer expone controles ANCI', () => {
    const cards = readFile('src/components/mobile/MobileEstimateCardList.tsx');
    const drawer = readFile('src/components/mobile/MobileMenuDrawer.tsx');
    const gov = readFile('src/components/GovernanceSettings.tsx');
    const app = readFile('src/App.tsx');

    expect(cards).toContain('{!isClientMode && onSetRule && (');
    expect(cards).toContain('useAccessibleModal');
    expect(cards).toContain('max-h-[85dvh]');

    expect(drawer).toContain('Reportar incidente / extravío (ANCI)');
    expect(drawer).toContain('Aviso de Privacidad y Datos (ARCOP+)');
    expect(drawer).toContain('Cerrar y borrar datos de este equipo');
    expect(drawer).toContain('onToggleClientMode');
    expect(drawer).toContain('max-h-[85dvh]');

    expect(gov).toContain('delete safe.passwordHash;');
    expect(gov).toContain('delete safe.sessionEpoch;');
    expect(gov).toContain('datetime-local');

    expect(app).toContain('MobilePrivacyCurtain');
    expect(app).toContain('h-dvh');
  });

  it('formatQuoteShareText nunca expone margen ni URL develop hardcodeada y oculta cliente en Modo Cliente', () => {
    const text = formatQuoteShareText({
      clientName: 'Cliente Secreto SpA',
      dealId: 'DEAL-999',
      itemsCount: 3,
      totalUsd: 12345.67,
      marginPct: 28,
      hideClientName: true,
    });
    expect(text).not.toContain('Cliente Secreto SpA');
    expect(text).not.toContain('28%');
    expect(text).not.toContain('develop.cisco-automated.pages.dev');
    expect(text).toContain('DEAL-999');
  });

  it('offlineDeviceAuth bloquea acceso tras 5 intentos fallidos consecutivos en dispositivo extraviado', async () => {
    await clearAllOfflineDeviceVerifiers();
    const ok = await enrollDeviceOfflineVerifier('movilqa', 'ClaveSegura123!', {
      username: 'movilqa',
      full_name: 'Usuario Movil QA',
      role: 'pm',
      email: 'movil@test.cl',
    });
    expect(ok).toBe(true);

    for (let i = 1; i < 5; i++) {
      const fail = await authenticateDeviceOffline('movilqa', 'incorrecta');
      expect(fail.success).toBe(false);
      if (!fail.success) expect(fail.reason).toBe('invalid_credentials');
    }

    const fifth = await authenticateDeviceOffline('movilqa', 'incorrecta');
    expect(fifth.success).toBe(false);
    if (!fifth.success) expect(fifth.reason).toBe('locked');

    const evenCorrect = await authenticateDeviceOffline('movilqa', 'ClaveSegura123!');
    expect(evenCorrect.success).toBe(false);
    if (!evenCorrect.success) expect(evenCorrect.reason).toBe('locked');

    await clearAllOfflineDeviceVerifiers();
  });
});
