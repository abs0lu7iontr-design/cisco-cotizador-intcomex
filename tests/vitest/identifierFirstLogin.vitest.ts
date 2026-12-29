import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SECURITY_POLICY,
  doesPolicyPatchRequireEmailOtp,
  SECURITY_POLICY_BOOLEAN_KEYS,
} from '../../functions/lib/securityPolicy';

const rootDir = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

describe('Inicio de Sesión en Dos Pasos (Identifier-First) con Selector Admin (v2.55.0)', () => {
  it('activa identifierFirstLogin por defecto y exige OTP por correo al volver al modo clásico', () => {
    expect(SECURITY_POLICY_BOOLEAN_KEYS).toContain('identifierFirstLogin');
    expect(DEFAULT_SECURITY_POLICY.identifierFirstLogin).toBe(true);

    // Deshabilitar dos pasos (volver a clásico) exige código OTP por correo del Administrador
    expect(
      doesPolicyPatchRequireEmailOtp(DEFAULT_SECURITY_POLICY, { identifierFirstLogin: false })
    ).toBe(true);

    // Reactivar dos pasos desde clásico es endurecimiento directo (1 clic sin OTP)
    expect(
      doesPolicyPatchRequireEmailOtp(
        { ...DEFAULT_SECURITY_POLICY, identifierFirstLogin: false },
        { identifierFirstLogin: true }
      )
    ).toBe(false);
  });

  it('expone identifierFirstLogin en get_login_config, Panel Maestro Admin y LoginScreen (2 pasos + clásico)', () => {
    const sessionAuth = readSrc('functions/api/session-auth.ts');
    const masterPanel = readSrc('src/components/AdminSecurityMasterPanel.tsx');
    const loginScreen = readSrc('src/components/LoginScreen.tsx');
    const edgeSession = readSrc('src/modules/security/edgeSessionService.ts');

    expect(sessionAuth).toContain('identifierFirstLogin: policy.identifierFirstLogin');
    expect(edgeSession).toContain('identifierFirstLogin');

    expect(masterPanel).toContain("key: 'identifierFirstLogin'");
    expect(masterPanel).toContain('Inicio de Sesión en Dos Pasos (Identifier-First)');
    expect(masterPanel).toContain('saveLocalPlatformConfig({ identifierFirstLogin: res.policy.identifierFirstLogin })');

    // LoginScreen implementa Paso 1 / Paso 2 sin leyendas de reconocimiento pre-auth + fallback clásico
    expect(loginScreen).toContain('serverIdentifierFirst');
    expect(loginScreen).toContain("loginStep === 'identifier'");
    expect(loginScreen).toContain('handleContinueToCredentials');
    expect(loginScreen).toContain('handleBackToIdentifier');
    expect(loginScreen).toContain('Verificar con Passkey (Biometría / PIN)');
    expect(loginScreen).toContain('Recordar usuario en este computador');

    // Sin leyendas de reconocimiento para atacantes en pantalla de login pre-autenticación
    expect(loginScreen).not.toContain('Paso 1 de 2');
    expect(loginScreen).not.toContain('Paso 2 de 2');
    expect(loginScreen).not.toContain('Sin guardado automático');
    expect(loginScreen).not.toContain('getFormattedAppVersion');
    expect(loginScreen).not.toContain('Solo cuentas administradoras pueden iniciar sesión');
    expect(loginScreen).not.toContain('SSO Corporativo habilitado');
    expect(loginScreen).not.toContain('WebAuthn FIDO2');

    const turnstileWidget = readSrc('src/modules/security/TurnstileWidget.tsx');
    expect(turnstileWidget).not.toContain('Error Code:');
    expect(turnstileWidget).not.toContain('Error 110600');

    // Mantiene oscuridad de infraestructura en Panel Maestro (sin etiquetas visibles de proveedores)
    expect(masterPanel).not.toContain('Firestore');
    expect(masterPanel).not.toContain('Firebase');
    expect(masterPanel).not.toContain('Cloudflare');
    expect(masterPanel).not.toContain('Turnstile');
  });
});
