import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(__dirname, '..', '..');

const readSrc = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

describe('Seguridad UI: Sin exposición de proveedores ni secretos en Login ni Frontend (v2.49.2)', () => {
  it('LoginScreen, TurnstileWidget y Auth APIs no exponen nombres de proveedores ni secretos internos', () => {
    const login = readSrc('src/components/LoginScreen.tsx');
    const turnstile = readSrc('src/modules/security/TurnstileWidget.tsx');
    const sessionAuth = readSrc('functions/api/session-auth.ts');
    const passkeyAuth = readSrc('functions/api/passkey-auth.ts');
    const otpAuth = readSrc('functions/api/send-2fa-otp.ts');

    expect(login).not.toContain('Cloudflare Turnstile');
    expect(login).not.toContain('Completando verificación Cloudflare');
    expect(login).not.toContain('CISCO_DESKTOP_BRIDGE_SECRET');
    expect(login).not.toContain('Entra ID / Google Workspace');

    expect(turnstile).not.toContain('Cloudflare Dashboard');
    expect(turnstile).not.toContain('Esperando script Cloudflare Turnstile');
    expect(turnstile).not.toContain('[Turnstile Error:');

    expect(sessionAuth).not.toContain('Servicio de directorio Firebase no accesible');
    expect(sessionAuth).not.toContain('verifica FIREBASE_SERVICE_ACCOUNT_JSON');
    expect(sessionAuth).not.toContain('Servicio de sesión Edge no configurado');
    expect(passkeyAuth).not.toContain('EDGE_SECURITY_KV activo en Cloudflare Pages');
    expect(passkeyAuth).not.toContain('EDGE_SESSION_SECRET no configurado en Cloudflare');
    expect(otpAuth).not.toContain('RESEND_API_KEY en Cloudflare Pages');
    expect(otpAuth).not.toContain('registrado en Firestore');
  });

  it('vistas internas y modales no muestran leyendas visibles de Firebase, Firestore, Cloudflare Pages o Supabase', () => {
    const filesToCheck = [
      'src/components/DashboardView.tsx',
      'src/components/EstimatesHistoryView.tsx',
      'src/components/SettingsView.tsx',
      'src/components/DownloadModal.tsx',
      'src/components/OfflineSyncModal.tsx',
      'src/components/OnlineRequirementModal.tsx',
      'src/components/SaveEstimateModal.tsx',
      'src/modules/cloud/estimateSaveFeedback.ts',
      'src/modules/bo/BoRequestModal.tsx',
      'src/modules/bo/FedExApiConfigModal.tsx',
      'src/modules/dsv/DsvView.tsx',
      'src/modules/forecast/ForecastView.tsx',
      'src/modules/pipeline/PipelineView.tsx',
      'src/modules/skuOverrides/SharedSkuManagerModal.tsx',
      'src/modules/ciscoApi/CiscoCloudEstimateImportModal.tsx',
      'src/modules/ciscoApi/CiscoApiStatusModal.tsx',
      'src/modules/configuriator/ConfiguriatorView.tsx',
      'src/modules/configuriator/aiBomExtractor.ts',
      'src/modules/health/HealthDashboardView.tsx',
      'src/modules/health/healthService.ts',
    ];

    for (const relPath of filesToCheck) {
      const content = readSrc(relPath);
      expect(content, `${relPath} expone email personal`).not.toContain('abs0lu7iontr@gmail.com');
      expect(content, `${relPath} expone Modo Espejo Firebase`).not.toContain('Modo Espejo Firebase');
      expect(content, `${relPath} expone Sincronizado con Firebase`).not.toContain('Sincronizado con Firebase');
      expect(content, `${relPath} expone Firestore NoSQL`).not.toContain('Firestore NoSQL');
      expect(content, `${relPath} expone Cloud Firestore`).not.toContain('Cloud Firestore');
      expect(content, `${relPath} expone Supabase Cloud`).not.toContain('Supabase Cloud');
      expect(content, `${relPath} expone Cloudflare Pages CDN`).not.toContain('Cloudflare Pages CDN');
      expect(content, `${relPath} expone Cloudflare Secrets`).not.toContain('Cloudflare Secrets');
      expect(content, `${relPath} expone Cloudflare Pages Secrets`).not.toContain('Cloudflare Pages Secrets');
      expect(content, `${relPath} expone Cloudflare CDN`).not.toContain('Cloudflare CDN');
      expect(content, `${relPath} expone CDN de Cloudflare`).not.toContain('CDN de Cloudflare');
      expect(content, `${relPath} expone nombres de secretos FEDEX_API_KEY`).not.toContain('FEDEX_API_KEY');
    }
  });
});
