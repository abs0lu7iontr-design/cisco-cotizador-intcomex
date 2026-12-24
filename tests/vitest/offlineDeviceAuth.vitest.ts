import { describe, expect, it } from 'vitest';
import {
  authenticateDeviceOffline,
  enrollDeviceOfflineVerifier,
} from '../../src/modules/security/offlineDeviceAuth';

describe('Autenticación Offline Segura por Dispositivo (v2.50.2)', () => {
  it('rechaza acceso offline si el usuario no ha validado sesión Online en este PC', async () => {
    const res = await authenticateDeviceOffline('nuevo_pm_offline', 'ClaveTest#2026');
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.reason).toBe('not_enrolled');
      expect(res.error).toContain('ONLINE');
    }
  });

  it('habilita ingreso Offline tras login Online verificado usando PBKDF2-SHA256 y bloquea clave incorrecta', async () => {
    const enrolled = await enrollDeviceOfflineVerifier('mskill', 'MiClaveSegura#2026', {
      username: 'mskill',
      full_name: 'Mauricio Skill',
      role: 'admin',
      email: 'mskill@intcomex.com',
    });
    expect(enrolled).toBe(true);

    const wrongPass = await authenticateDeviceOffline('mskill', 'ClaveEquivocada');
    expect(wrongPass.success).toBe(false);
    if (!wrongPass.success) {
      expect(wrongPass.reason).toBe('invalid_credentials');
    }

    const ok = await authenticateDeviceOffline('mskill', 'MiClaveSegura#2026');
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.user.username).toBe('mskill');
      expect(ok.user.role).toBe('admin');
      expect(ok.user.full_name).toBe('Mauricio Skill');
    }
  });
});
