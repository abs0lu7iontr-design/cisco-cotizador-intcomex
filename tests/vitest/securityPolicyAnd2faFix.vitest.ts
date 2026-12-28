import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SECURITY_POLICY,
  readSecurityPolicy,
  writeSecurityPolicy,
} from '../../functions/lib/securityPolicy';

const rootDir = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

describe('Política de Seguridad 1-Clic y Corrección 2FA Santiago CL (v2.53.0)', () => {
  it('mantiene valores por defecto seguros y deshabilita 2FA forzado para admin dentro de Chile', async () => {
    expect(DEFAULT_SECURITY_POLICY.global2FAEnabled).toBe(true);
    expect(DEFAULT_SECURITY_POLICY.require2FAForAdminsInChile).toBe(false);
    expect(DEFAULT_SECURITY_POLICY.require2FAOutsideChile).toBe(true);
    expect(DEFAULT_SECURITY_POLICY.turnstileEnabled).toBe(true);

    const policy = await readSecurityPolicy({} as any);
    expect(policy.require2FAForAdminsInChile).toBe(false);
    expect(policy.global2FAEnabled).toBe(true);
  });

  it('readSecurityPolicy respeta caché KV cuando existe configuración guardada', async () => {
    const kvData = new Map<string, string>();
    const env = {
      EDGE_SECURITY_KV: {
        get: async (k: string) => kvData.get(k) ?? null,
        put: async (k: string, v: string) => { kvData.set(k, v); },
        delete: async (k: string) => { kvData.delete(k); },
      },
    } as any;
    kvData.set(
      'sec-policy:default:v1',
      JSON.stringify({
        global2FAEnabled: false,
        require2FAForAdminsInChile: false,
        require2FAOutsideChile: true,
        turnstileEnabled: false,
        updatedAt: '2026-12-26T00:00:00.000Z',
        updatedBy: 'mskill',
      })
    );
    const loaded = await readSecurityPolicy(env);
    expect(loaded.global2FAEnabled).toBe(false);
    expect(loaded.turnstileEnabled).toBe(false);
    expect(loaded.updatedBy).toBe('mskill');

    const failNoDb = await writeSecurityPolicy({} as any, { global2FAEnabled: false }, 'mskill');
    expect(failNoDb.ok).toBe(false);
  });

  it('session-auth aplica política admin en servidor, audita cambios y TwoFactorModal no dice fuera de Chile en CL', () => {
    const sessionAuth = readSrc('functions/api/session-auth.ts');
    const geoAuth = readSrc('functions/api/geo-auth.ts');
    const twoFactor = readSrc('src/modules/security/TwoFactorModal.tsx');
    const panelBridge = readSrc('src/components/SecurityPolicySettings.tsx');
    const masterPanel = readSrc('src/components/AdminSecurityMasterPanel.tsx');
    const login = readSrc('src/components/LoginScreen.tsx');
    const settings = readSrc('src/components/SettingsView.tsx');

    expect(sessionAuth).toContain("action === 'get_login_config'");
    expect(sessionAuth).toContain("action === 'get_security_policy'");
    expect(sessionAuth).toContain("action === 'set_security_policy'");
    expect(sessionAuth).toContain("action === 'request_security_change_otp'");
    expect(sessionAuth).toContain("action === 'admin_revoke_user_sessions'");
    expect(sessionAuth).toContain('security-policy-updated');
    expect(sessionAuth).toContain('securityPolicy.turnstileEnabled');
    expect(sessionAuth).toContain('securityPolicy.global2FAEnabled');
    expect(sessionAuth).toContain('securityPolicy.require2FAForAdminsInChile');
    expect(sessionAuth).toContain('twoFactorReason');

    expect(geoAuth).toContain('readSecurityPolicy');

    expect(twoFactor).toContain('Verificación de cuenta administradora:');
    expect(twoFactor).toContain("isDomesticAdminChallenge ? 'Admin' : 'Internacional'");

    expect(panelBridge).toContain('AdminSecurityMasterPanel');
    expect(masterPanel).toContain('master-toggle-');
    expect(masterPanel).toContain("'global2FAEnabled'");
    expect(masterPanel).toContain("'require2FAForAdminsInChile'");
    expect(masterPanel).toContain("'turnstileEnabled'");
    expect(masterPanel).toContain('requestAdminSecurityChangeOtp');
    expect(masterPanel).toContain('adminRevokeUserSessions');
    expect(masterPanel).not.toContain('Cloudflare');
    expect(masterPanel).not.toContain('Turnstile');
    expect(masterPanel).not.toContain('Firestore');

    expect(login).toContain('fetchLoginSecurityConfig');
    expect(login).toContain('serverTurnstileEnabled');
    expect(login).toContain('loginSecurityChecked');
    expect(login).toContain('onFocusCapture={triggerTurnstileLoad}');
    expect(login).toContain('showTurnstileWidget && shouldLoadTurnstile');
    expect(login).toContain('reason={pendingTwoFactorReason}');
    expect(settings).toContain('<SecurityPolicySettings />');

    const widget = readSrc('src/modules/security/TurnstileWidget.tsx');
    expect(widget).toContain('?render=explicit');
    expect(widget).toContain("appearance: 'interaction-only'");
    expect(widget).toContain('Cargando verificación de seguridad...');
    expect(widget).toContain('Loader2');
    expect(widget).not.toContain('shouldPreloadTurnstileOnBoot');
  });
});
