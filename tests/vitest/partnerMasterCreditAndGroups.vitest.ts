import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  MASTER_PARTNER_DIRECTORY,
  resolveMasterPartner,
  getRelatedGroupMembers,
  evaluatePartnerCreditStatus,
  getMasterPartnerSeedRecords,
} from '../../src/core/partnerMasterCatalog';

const rootDir = path.resolve(__dirname, '..', '..');

describe('Maestro XCL Partners, Semáforo de Crédito & Grupos Relacionados (v2.50.0)', () => {
  it('mantiene 67 registros únicos limpios sin duplicados ni anotaciones pegadas al nombre', () => {
    expect(MASTER_PARTNER_DIRECTORY.length).toBe(67);
    const xclSet = new Set(MASTER_PARTNER_DIRECTORY.map((p) => p.xclCode));
    expect(xclSet.size).toBe(67);

    for (const p of MASTER_PARTNER_DIRECTORY) {
      expect(p.resellerName).not.toMatch(/relacionad|solo debe/i);
    }

    const seedRecords = getMasterPartnerSeedRecords();
    expect(seedRecords.some((s) => s.resellerName === 'SINATEX' && s.xclCode === 'XCL008745')).toBe(
      true
    );
  });

  it('resuelve aliases, nombres legales y grupos relacionados de los 8 clústeres', () => {
    const sinatex = resolveMasterPartner('SINATEX CHILE');
    expect(sinatex?.xclCode).toBe('XCL008745');

    const ryc = resolveMasterPartner('R Y C SERVICIOS LTDA');
    expect(ryc?.xclCode).toBe('XCL000535');

    const opcionesGroup = getRelatedGroupMembers('OPCIONES');
    expect(opcionesGroup.map((m) => m.xclCode)).toEqual([
      'XCL005388', // Concepcion $3.2B
      'XCL002164', // P Montt $1.5B
      'XCL005387', // Temuco $150M
      'XCLN13882', // Santiago $50M
    ]);

    const sicotGroup = getRelatedGroupMembers(resolveMasterPartner('NUOVO INTERACTIVO SPA'));
    expect(sicotGroup.map((m) => m.xclCode)).toEqual(['XCL001254', 'XCL008383', 'XCL011537']);
  });

  it('evalúa correctamente semáforo rojo/ámbar/verde y alternativas de grupo', () => {
    // 1. Solo debe -> Rojo
    const dreamtec = resolveMasterPartner('DREAMTEC');
    const evalDreamtec = evaluatePartnerCreditStatus(dreamtec, 5000, 980);
    expect(evalDreamtec.level).toBe('red');
    expect(evalDreamtec.requiresPrepay).toBe(true);

    // 2. XCASH / Contado -> Rojo
    const book = resolveMasterPartner('BOOKCOMPUTER COMERCIALIZADORA SPA');
    const evalBook = evaluatePartnerCreditStatus(book, 10000, 980);
    expect(evalBook.level).toBe('red');
    expect(evalBook.requiresPrepay).toBe(true);

    // 3. Excede cupo con alternativa en grupo (ARTEC SpA $20M vs $30k USD)
    const artecSpa = resolveMasterPartner(null, 'XCL009709');
    const evalArtec = evaluatePartnerCreditStatus(artecSpa, 30000, 980);
    expect(evalArtec.level).toBe('red');
    expect(evalArtec.exceedsLimit).toBe(true);
    expect(evalArtec.hasRelatedAlternatives).toBe(true);
    expect(evalArtec.alternativeMembers[0].xclCode).toBe('XCL009300');

    // 4. XP30 restringido -> Ámbar y sugiere SINATEX
    const goffice = resolveMasterPartner(null, 'XCLN15127');
    const evalGoffice = evaluatePartnerCreditStatus(goffice, 2000, 980);
    expect(evalGoffice.level).toBe('amber');
    expect(evalGoffice.alternativeMembers[0].xclCode).toBe('XCL008745');

    // 5. Uso elevado >= 80% -> Ámbar
    const surti = resolveMasterPartner(null, 'XCL005466'); // $75M
    const evalSurti = evaluatePartnerCreditStatus(surti, 65000, 980); // ~63.7M = 84.9%
    expect(evalSurti.level).toBe('amber');
    expect(evalSurti.utilizationPct).toBeGreaterThanOrEqual(80);

    // 6. Línea habilitada < 80% -> Verde
    const prisa = resolveMasterPartner('PRISA S.A.');
    const evalPrisa = evaluatePartnerCreditStatus(prisa, 20000, 980); // ~19.6M / 1000M
    expect(evalPrisa.level).toBe('green');
    expect(evalPrisa.requiresPrepay).toBe(false);
    expect(evalPrisa.exceedsLimit).toBe(false);
  });

  it('PartnerCreditAndGroupBanner oculta datos financieros internos en Modo Cliente y está integrado en CCW, BO y DSV', () => {
    const bannerSrc = fs.readFileSync(
      path.join(rootDir, 'src/components/PartnerCreditAndGroupBanner.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
    const boSrc = fs.readFileSync(path.join(rootDir, 'src/modules/bo/BoRequestModal.tsx'), 'utf8');
    const dsvSrc = fs.readFileSync(path.join(rootDir, 'src/modules/dsv/DsvModal.tsx'), 'utf8');

    expect(bannerSrc).toContain('if (isClientMode) return null;');
    expect(appSrc).toContain('PartnerCreditAndGroupBanner');
    expect(boSrc).toContain('PartnerCreditAndGroupBanner');
    expect(dsvSrc).toContain('PartnerCreditAndGroupBanner');
  });
});
