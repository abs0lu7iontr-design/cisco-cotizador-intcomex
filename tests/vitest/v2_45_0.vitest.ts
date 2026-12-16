import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isVirtualSaasContainerParentSku,
  resolveChassisRule,
  computeProposalSolutionGpl,
} from '../../src/modules/configuriator/catalogRules';
import { calculateCcwrGoalSeekMargin } from '../../src/modules/ccwrQuote/ccwrPricingEngine';
import { DEFAULT_CCWR_PARAMS, type CcwrLineItem } from '../../src/modules/ccwrQuote/ccwrTypes';

const rootDir = path.resolve(__dirname, '../..');

describe('Cisco Automated v2.45.0 — Auth, SaaS Pricing, Storage, Offline Queue, CCW-R Goal Seek & RBAC', () => {
  it('D4-P0-03: Contenedores SaaS virtuales (A-FLEX-3, UMB-SIG-ESS, DUO-MFA, AC-PLS-P-3Y-S) no cobran doble GPL ni absorben SKUs standalone', () => {
    expect(isVirtualSaasContainerParentSku('A-FLEX-3')).toBe(true);
    expect(isVirtualSaasContainerParentSku('UMB-SIG-ESS')).toBe(true);
    expect(isVirtualSaasContainerParentSku('DUO-MFA')).toBe(true);
    expect(isVirtualSaasContainerParentSku('AC-PLS-P-3Y-S')).toBe(true);
    expect(isVirtualSaasContainerParentSku('A-FLEX-CALL-E-USR')).toBe(false);

    const standaloneRule = resolveChassisRule('A-FLEX-CALL-E-USR');
    expect(standaloneRule?.parentSku).not.toBe('A-FLEX-3');

    const umbSolution = computeProposalSolutionGpl('UMB-SIG-ESS', {
      quantity: 10,
      termYears: 3,
      licenseTier: 'Essentials',
    });
    const umbChildrenSum = umbSolution.subItemsBreakdown.reduce((acc, s) => acc + s.totalGplUsd, 0);
    expect(Math.abs(umbSolution.totalSolutionGplUsd - umbChildrenSum)).toBeLessThan(0.05);
  });

  it('D3-P1-04: calculateCcwrGoalSeekMargin resuelve correctamente objetivos de monto grande ($150,000 USD)', () => {
    const mockItem: CcwrLineItem = {
      id: 'ccwr_1',
      lineNumber: 1,
      productNumber: 'CON-SNT-C9200L24',
      productDescription: 'Catalyst 9200L 24-port',
      serialNumber: 'SN0001',
      serviceLevel: 'SNT',
      serviceLevelDescription: 'SNTC 8X5XNBD',
      serviceSku: 'CON-SNT-C9200L24',
      startDate: '2026-01-01',
      endDate: '2027-01-01',
      quantity: 1,
      unitListPrice: 200000,
      proratedListPrice: 200000,
      totalDiscounts: 40,
      extendedNetPrice: 120000,
      unitNetPrice: 120000,
      endCustomerId: 'EC-1',
      endCustomerName: 'Cliente Demo',
      endCustomerAddress: 'Santiago',
      isServiceOrLicense: true,
      costoNetoUnitario: 120000,
      costoArancel: 0,
      costoInternacion: 0,
      costoTotalUnitario: 120000,
      precioVentaUnitario: 126315.79,
      precioVentaExtendido: 126315.79,
    };

    const result = calculateCcwrGoalSeekMargin(
      [mockItem],
      150000,
      { ...DEFAULT_CCWR_PARAMS, internacionPct: 0, arancelPct: 0, margenPct: 5 },
      true
    );

    expect(result.success).toBe(true);
    expect(result.targetMarginPct).toBeCloseTo(20, 1);
    expect(Math.abs(result.achievedTotal - 150000)).toBeLessThan(5);
  });

  it('D1 / D5: LoginScreen, store.tsx, desktop_window.py y autoUpdateManager protegen Tauri v2, 2FA internacional y auto-update', () => {
    const loginCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LoginScreen.tsx'), 'utf8');
    expect(loginCode).toContain('isTauriRuntime()');
    expect(loginCode).toContain('if (currentGeo.requires2FA && !isOffline && !twoFactorChallenge)');

    const storeCode = fs.readFileSync(path.join(rootDir, 'src', 'core', 'store.tsx'), 'utf8');
    const logoutUpdateIdx = storeCode.indexOf('checkAndApplyUpdateOnLogout()');
    const desktopLogoutIdx = storeCode.indexOf('desktopApi.logout_user()');
    expect(logoutUpdateIdx).toBeGreaterThan(-1);
    expect(desktopLogoutIdx).toBeGreaterThan(logoutUpdateIdx);

    const desktopPy = fs.readFileSync(path.join(rootDir, 'desktop_app', 'desktop_window.py'), 'utf8');
    expect(desktopPy).toContain('"standard"');
    expect(desktopPy).toContain('"preventa"');

    const updateMgr = fs.readFileSync(path.join(rootDir, 'src', 'core', 'autoUpdateManager.ts'), 'utf8');
    expect(updateMgr).toContain('isTauriRuntime()');
  });

  it('D2: Almacenamiento, cola offline parcial, sqliteVacuum y firestore.rules se preservan sin regresiones', () => {
    const modernStorage = fs.readFileSync(path.join(rootDir, 'src', 'core', 'storage', 'modernStorageEngine.ts'), 'utf8');
    expect(modernStorage).not.toContain("'cisco_shared_sku_rules_cache_v2'");

    const sqliteEngine = fs.readFileSync(path.join(rootDir, 'src', 'core', 'storage', 'sqliteStorageEngine.ts'), 'utf8');
    expect(sqliteEngine).toContain('skipSavepoint?: boolean');

    const offlineQueue = fs.readFileSync(path.join(rootDir, 'src', 'core', 'storage', 'offlineSyncQueue.ts'), 'utf8');
    expect(offlineQueue).toContain("'delete_ticket'");
    expect(offlineQueue).toContain('updatedPayload');

    const rulesCode = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
    expect(rulesCode).toContain('(isAdmin() || isFeedbackTicketAuthor(resource.data) || isDocOwner(resource.data)) && isNotViewer()');
  });

  it('D5: Modo Cliente móvil, guardrails por línea/efectivo, RBAC admin/writer y descargas seguras Desktop/Web', () => {
    const mobileCards = fs.readFileSync(
      path.join(rootDir, 'src', 'components', 'mobile', 'MobileEstimateCardList.tsx'),
      'utf8'
    );
    expect(mobileCards).toContain('isClientMode');

    const downloadModal = fs.readFileSync(path.join(rootDir, 'src', 'components', 'DownloadModal.tsx'), 'utf8');
    expect(downloadModal).toContain('hasCustomLowMargin');
    expect(downloadModal).toContain('effectiveRates.marginPct < 4.0');

    const sidebarCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Sidebar.tsx'), 'utf8');
    expect(sidebarCode).toContain('isAdmin && onOpenSharedSku');
    expect(sidebarCode).toContain('isAdmin && onOpenFastTrack');

    const fastTrackModal = fs.readFileSync(
      path.join(rootDir, 'src', 'modules', 'fasttrack', 'FastTrackAdminModal.tsx'),
      'utf8'
    );
    expect(fastTrackModal).toContain('isAdminRole(currentUser)');

    for (const relPath of [
      'src/components/UploadView.tsx',
      'src/modules/ccwrQuote/CcwrQuoteView.tsx',
      'src/modules/demandIntelligence/DemandIntelligenceView.tsx',
      'src/modules/dsv/DsvModal.tsx',
      'src/modules/dsv/DsvView.tsx',
      'src/modules/bo/BoRequestModal.tsx',
    ]) {
      const code = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      expect(code).toContain('saveDesktopBinaryFile');
      expect(code).toContain('downloadBlobSafe');
    }
  });
});
