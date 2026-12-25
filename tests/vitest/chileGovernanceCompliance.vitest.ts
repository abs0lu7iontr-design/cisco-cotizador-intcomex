import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeAnciDeadlines,
  computeArcopDueDate,
  computeTaxRetentionUntilIso,
  isUnderLegalHold,
  redactChileanPiiForAi,
} from '../../src/core/governance/chileCompliance';
import { minimizeCommercialAiText } from '../../src/modules/configuriator/aiCommercialData';

const rootDir = path.resolve(__dirname, '..', '..');

describe('Gobernanza de Datos y Cumplimiento Legal Chile (v2.51.1)', () => {
  it('calcula retención tributaria de 6 años (Código Tributario / Ley N° 21.713) y evalúa legalHold', () => {
    const base = '2026-12-25T12:00:00.000Z';
    const until = computeTaxRetentionUntilIso(base);
    expect(until).toBe('2032-12-25T12:00:00.000Z');

    expect(isUnderLegalHold({ legalHold: true }, Date.parse('2035-01-01T00:00:00Z'))).toBe(true);
    expect(isUnderLegalHold({ retentionUntil: until }, Date.parse('2030-01-01T00:00:00Z'))).toBe(true);
    expect(isUnderLegalHold({ retentionUntil: until }, Date.parse('2033-01-01T00:00:00Z'))).toBe(false);
    expect(isUnderLegalHold({}, Date.parse(base))).toBe(false);
  });

  it('calcula plazos legales ARCOP+ (30/60 días Art. 11 Ley N° 21.719) y ANCI (3h / 72h / 15d Ley N° 21.663)', () => {
    const base = '2026-12-01T10:00:00.000Z';
    expect(computeArcopDueDate(base, false)).toBe('2026-12-31');
    expect(computeArcopDueDate(base, true)).toBe('2027-01-30');

    const anci = computeAnciDeadlines(base);
    expect(anci.earlyWarningAt).toBe('2026-12-01T13:00:00.000Z');
    expect(anci.technicalUpdateAt).toBe('2026-12-04T10:00:00.000Z');
    expect(anci.finalReportAt).toBe('2026-12-16T10:00:00.000Z');
  });

  it('elimina RUT chileno, correos, teléfonos y etiquetas personales antes de enviar texto a IA externa', () => {
    const raw =
      'Cliente Juan Perez RUT: 12.345.678-9 correo: juan@cliente.cl fono +56 9 8765 4321 solicita 4 switch C9200L-24P-4G-E PoE+';
    const redacted = redactChileanPiiForAi(raw);
    expect(redacted).not.toContain('12.345.678-9');
    expect(redacted).not.toContain('juan@cliente.cl');
    expect(redacted).not.toContain('8765 4321');
    expect(redacted).toContain('C9200L-24P-4G-E');

    const minimized = minimizeCommercialAiText(raw);
    expect(minimized).toContain('c9200l-24p-4g-e');
    expect(minimized).toContain('switch');
    expect(minimized).not.toContain('juan');
    expect(minimized).not.toContain('12.345.678-9');
    expect(minimized).not.toContain('correo');
  });

  it('mantiene PrivacyNoticeModal sin exponer proveedores internos ni secretos (compatibilidad con security_ui_obscurity)', () => {
    const privacyModal = fs.readFileSync(path.join(rootDir, 'src/components/PrivacyNoticeModal.tsx'), 'utf8');
    const governanceSettings = fs.readFileSync(path.join(rootDir, 'src/components/GovernanceSettings.tsx'), 'utf8');
    const cloudDb = fs.readFileSync(path.join(rootDir, 'functions/api/cloud-db.ts'), 'utf8');

    for (const content of [privacyModal, governanceSettings]) {
      expect(content).not.toContain('abs0lu7iontr@gmail.com');
      expect(content).not.toContain('Cloud Firestore');
      expect(content).not.toContain('Firestore NoSQL');
      expect(content).not.toContain('Supabase Cloud');
      expect(content).not.toContain('Cloudflare Pages CDN');
    }

    expect(cloudDb).toContain('SERVER_APPEND_ONLY_COLLECTIONS');
    expect(cloudDb).toContain('isUnderLegalHold');
    expect(cloudDb).toContain('governance_audit_events');
    expect(cloudDb).toContain('partner_quote_receipts');
  });
});
