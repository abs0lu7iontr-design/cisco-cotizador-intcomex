import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  detectSkuFamily,
  extractSkusAndQuantitiesFromText,
  computeStockRecommendation,
  computeMedian,
  computeHerfindahlAndEffectiveN,
  computeTrendDirection,
  getFamilyWinsorCap,
  getFamilyStockCap,
  generateDemandIntelligenceReport,
} from '../../src/modules/demandIntelligence/demandIntelligenceService';
import * as firestoreService from '../../src/modules/cloud/firestoreService';
import * as forecastStorage from '../../src/modules/forecast/forecastStorage';
import * as boTrackingService from '../../src/modules/bo/boTrackingService';
import * as ccwrStorage from '../../src/modules/ccwrQuote/ccwrStorage';
import * as pipelineStorage from '../../src/modules/pipeline/pipelineStorage';
import * as mirrorHook from '../../src/hooks/useEstimatesMirror';
import * as firebaseConfig from '../../src/modules/cloud/firebaseConfig';
import * as offlineMode from '../../src/core/storage/offlineModeManager';
import type { CloudEstimateItem, CloudEstimateRecord, EstimateVersionDetail } from '../../src/modules/cloud/types';
import type { BoOrderTrackingRecord } from '../../src/modules/bo/boTrackingTypes';

describe('Demand & Stock Intelligence E1 (v2.48.0)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const admin = { username: 'qa', role: 'admin' } as const;
  const skuA: CloudEstimateItem = { rowIdx: 1, lineNumber: '1.0', partNumber: 'C9300-48P-A', description: '', qty: 4,
    unitListPrice: 100, netCiscoUnit: 95, discPct: 5, transformedLeadTime: '', isIntangible: false, llevaArancel: false,
    costoInternacion: 0, costoArancel: 0, costoTotalUnitario: 95, precioVentaUnitario: 100, precioVentaExtendido: 400 };
  const skuB: CloudEstimateItem = { ...skuA, rowIdx: 2, lineNumber: '2.0', partNumber: 'C9200L-24P-4G-E', qty: 3, precioVentaExtendido: 300 };
  const estimate = { id: 'est_QA-V2481', estimateId: 'QA-V2481', dealId: '89771500', activeVersion: 2,
    activeVersionTag: 'v2', itemsCount: 2, items: [skuA, skuB] } as CloudEstimateRecord;

  function mockDemandSources(record: CloudEstimateRecord, orders: BoOrderTrackingRecord[] = []) {
    vi.spyOn(mirrorHook, 'hydrateEstimatesMirrorFromIdb').mockResolvedValue(undefined);
    vi.spyOn(firestoreService, 'hydrateEstimateVersionsVaultFromIdb').mockResolvedValue({});
    vi.spyOn(firestoreService, 'getEstimatesMirrorSnapshot').mockReturnValue([record]);
    vi.spyOn(boTrackingService, 'getBoTrackings').mockResolvedValue(orders);
    vi.spyOn(forecastStorage, 'getForecastRecords').mockResolvedValue([]);
    vi.spyOn(pipelineStorage, 'getPipelineDeals').mockResolvedValue([]);
    vi.spyOn(ccwrStorage, 'getCcwrQuoteHistory').mockResolvedValue([]);
  }

  it('distingue una SO parcial de una venta completa, incluso si la misma SO figura dos veces', async () => {
    const order = { id: 'BO-PARTIAL-2481', estimateId: estimate.estimateId, dealId: estimate.dealId,
      estimateVersionTag: 'v2', ciscoSoNumber: '120700001', estimateMotherLine: '1.0',
      orderedLines: [{ lineNumber: '1.0', partNumber: skuA.partNumber, quantity: 2 }] } as BoOrderTrackingRecord;
    mockDemandSources(estimate, [order, { ...order, id: 'BO-LEGACY-2481', orderedLines: undefined, estimateMotherLine: undefined }]);
    const report = await generateDemandIntelligenceReport(admin);
    expect(report.topHardwareItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ partNumber: skuA.partNumber, realSoldUnits: 2, realSoldUsd: 200, quotedUnits: 2, quotedUsd: 200 }),
      expect.objectContaining({ partNumber: skuB.partNumber, realSoldUnits: 0, quotedUnits: 3, quotedUsd: 300 }),
    ]));
  });

  it('excluye SO canceladas y retenidas incluso cuando Forecast todavía contiene su número', async () => {
    const canceled = { id: 'BO-CANCELLED-2481', estimateId: estimate.estimateId, dealId: estimate.dealId,
      ciscoSoNumber: '120700007', currentStage: 'SHIPPED_COURIER', ciscoOrderStatus: 'CANCELLED',
      orderedLines: [{ lineNumber: '1.0', partNumber: skuA.partNumber, quantity: 2 }] } as BoOrderTrackingRecord;
    const held = { ...canceled, id: 'BO-HOLD-2481', estimateId: 'OTHER-ESTIMATE', ciscoSoNumber: '120700008',
      ciscoOrderStatus: 'CREDIT HOLD', orderedLines: [{ lineNumber: '1.0', partNumber: 'C9500-24Y4C-A', quantity: 3 }] };
    mockDemandSources(estimate, [canceled, held]);
    vi.spyOn(forecastStorage, 'getForecastRecords').mockResolvedValue([
      { id: 'FC-CANCELED', so: '120700007', observacion: 'FACTURADO', detalleProductos: '2 x C9300-48P-A', usdIntcomex: 700 },
    ] as Awaited<ReturnType<typeof forecastStorage.getForecastRecords>>);
    const report = await generateDemandIntelligenceReport(admin);
    expect(report.topHardwareItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ partNumber: skuA.partNumber, realSoldUnits: 0, quotedUnits: 4 }),
    ]));
    expect(report.topHardwareItems.some(({ partNumber }) => partNumber === 'C9500-24Y4C-A')).toBe(false);
  });

  it('ignora BOM de generación anterior y recupera la vigente al volver a solicitar el reporte', async () => {
    const generation = 'qa-generacion-v2';
    mockDemandSources({ ...estimate, items: [skuA], detailManifest: { format: 1, lines: 2, blocks: 1, checksum: '', generation } });
    vi.spyOn(offlineMode, 'isAppOffline').mockReturnValue(false);
    vi.spyOn(firebaseConfig, 'getFirestoreInstance').mockReturnValue({ isReady: true } as ReturnType<typeof firebaseConfig.getFirestoreInstance>);
    const vault = vi.spyOn(firestoreService, 'getLocalEstimateVersionDetail').mockReturnValue({
      items: [skuA, skuB], itemsCount: 2, versionTag: 'v2', detailGeneration: 'anterior',
    } as EstimateVersionDetail);
    const load = vi.spyOn(firestoreService, 'loadEstimateVersionDetail')
      .mockResolvedValueOnce({ success: false, error: 'Sin conexión temporal' })
      .mockResolvedValue({ success: true, data: { items: [skuA, skuB], versionTag: 'v2', detailGeneration: generation } as EstimateVersionDetail });
    const first = await generateDemandIntelligenceReport(admin);
    expect(first.sourcesStats.estimatesMissingDetailCount).toBe(1);
    expect(first.topHardwareItems).toHaveLength(0);
    await generateDemandIntelligenceReport(admin);
    expect(load).toHaveBeenCalledTimes(1);
    const retried = await generateDemandIntelligenceReport(admin, { retryFailedDetails: true });
    expect(retried.sourcesStats.estimatesMissingDetailCount).toBe(0);
    expect(retried.topHardwareItems.map((line) => line.partNumber)).toContain(skuB.partNumber);
    expect(load.mock.calls.every(([, tag]) => tag === 'v2')).toBe(true);
    expect(vault.mock.calls.every(([, tag]) => tag === 'v2')).toBe(true);
  });

  it('no clasifica switches Catalyst físicos como licencias cuando la descripción menciona Network Advantage / Essentials', () => {
    const c9300 = detectSkuFamily(
      'C9300-48P-A',
      'Catalyst 9300 48-port PoE+, Network Advantage',
      false
    );
    expect(c9300.category).toBe('hardware');
    expect(c9300.family).toBe('Catalyst 9300 / 9300X');

    const c9200 = detectSkuFamily(
      'C9200L-24P-4G-E',
      'Catalyst 9200L 24-port PoE+ 4x1G, DNA Essentials',
      false
    );
    expect(c9200.category).toBe('hardware');
    expect(c9200.family).toBe('Catalyst 9200 / 9200L');

    const c9500 = detectSkuFamily('C9500-48Y4C-A', 'Catalyst 9500 48-port 25G', false);
    expect(c9500.category).toBe('hardware');
    expect(c9500.family).toBe('Catalyst 9400 / 9500 / 9600 (Core)');

    const dnaLic = detectSkuFamily(
      'C9200L-DNA-E-24-3Y',
      'C9200L Cisco DNA Essentials, 24-port, 3 Year Term license',
      true
    );
    expect(dnaLic.category).toBe('license');
  });

  it('extrae Part Numbers y cantidades reales desde texto libre sin aceptar órdenes ni inventar SKUs', () => {
    const extracted = extractSkusAndQuantitiesFromText(
      '6 C9200L-24P-4G-M, 6 CON-L2NBD-C92LPPGM, 6 LIC-C9200L-24E-1Y, 6 GLC-TE='
    );
    expect(extracted).toEqual([
      { partNumber: 'C9200L-24P-4G-M', qty: 6 },
      { partNumber: 'CON-L2NBD-C92LPPGM', qty: 6 },
      { partNumber: 'LIC-C9200L-24E-1Y', qty: 6 },
      { partNumber: 'GLC-TE=', qty: 6 },
    ]);

    const merakiAndWifi = extractSkusAndQuantitiesFromText(
      '146 MX68W, 401, CW9174I-RTG, 10 CW9174I-RTG, 50 MG52'
    );
    expect(merakiAndWifi).toEqual([
      { partNumber: 'MX68W', qty: 146 },
      { partNumber: 'CW9174I-RTG', qty: 11 },
      { partNumber: 'MG52', qty: 50 },
    ]);

    const nonSkus = extractSkusAndQuantitiesFromText(
      'ORD-2804072, CMG-1462358, PO_CH-00012800, 12335928, PK169990070MV, subio de precio wifi'
    );
    expect(nonSkus).toEqual([]);
  });

  it('bloquea sugerencias de stock E1 para modelos Legacy/EOL, Core/Data Center y equipos sin ventas reales', () => {
    const eol = computeStockRecommendation('C1000-24T-4G-L', 'hardware', 6, 2, 8, 1125, 3, 2, false);
    expect(eol.suggestedUnits).toBe(0);
    expect(eol.priority).toBe('MADE_TO_ORDER');
    expect(eol.priorityLabel).toContain('EOL');

    const nexus = computeStockRecommendation('N9K-C93180YC-FX3', 'hardware', 0, 39, 39, 15800, 3, 36, false);
    expect(nexus.suggestedUnits).toBe(0);
    expect(nexus.priority).toBe('MADE_TO_ORDER');

    const core = computeStockRecommendation('C9500-48Y4C-A', 'hardware', 0, 25, 25, 15400, 3, 25, false);
    expect(core.suggestedUnits).toBe(0);
    expect(core.priority).toBe('MADE_TO_ORDER');

    const ctoWifi = computeStockRecommendation('CW9178I-CFG', 'hardware', 0, 40, 40, 1945, 3, 37, false);
    expect(ctoWifi.suggestedUnits).toBe(0);
    expect(ctoWifi.priority).toBe('MADE_TO_ORDER');

    const campusReal = computeStockRecommendation('C9200L-24P-4G-E', 'hardware', 8, 14, 22, 1650, 5, 11, false);
    expect(campusReal.priority).toBe('CRITICAL_STOCK');
    expect(campusReal.suggestedUnits).toBeGreaterThanOrEqual(4);
  });

  it('recupera líneas BOM desde el vault de versiones para Estimates con items: [] y no inventa hardware en Forecast', async () => {
    vi.spyOn(mirrorHook, 'hydrateEstimatesMirrorFromIdb').mockResolvedValue(undefined);
    vi.spyOn(firestoreService, 'hydrateEstimateVersionsVaultFromIdb').mockResolvedValue({});
    vi.spyOn(boTrackingService, 'getBoTrackings').mockResolvedValue([]);
    vi.spyOn(pipelineStorage, 'getPipelineDeals').mockResolvedValue([]);
    vi.spyOn(ccwrStorage, 'getCcwrQuoteHistory').mockResolvedValue([]);

    vi.spyOn(firestoreService, 'getEstimatesMirrorSnapshot').mockReturnValue([
      {
        id: 'est_PK169990070MV',
        estimateId: 'PK169990070MV',
        dealId: '12345',
        partnerName: 'Sisdef',
        clientFinalName: 'Armada',
        originalFileName: 'sisdef_19xC9200L.xlsx',
        createdAt: '2026-12-18T12:00:00Z',
        activeVersion: 2,
        activeVersionTag: 'v2',
        itemsCount: 2,
        items: [], // Root doc compacto o guardado por bloques detailManifest
        isRestricted: false,
        creator: { username: 'mskill', fullName: 'Mauricio', role: 'admin' },
        financialSummary: {
          totalNetCisco: 35000,
          totalCotizadoIntcomex: 42000,
          gananciaIntcomexUsd: 4000,
          margenPct: 9.5,
          currency: 'USD',
          params: { internacionPct: 7, arancelPct: 6, margenPct: 5 },
        },
        headerInfo: {
          customerName: 'Armada',
          companyName: 'Sisdef',
          address: '',
          city: 'Santiago',
          country: 'Chile',
          phone: '',
          estimateId: 'PK169990070MV',
          dealId: '12345',
          priceList: 'GPL',
          date: '2026-12-18',
        },
        customOverrideMap: {},
      },
    ]);

    vi.spyOn(firestoreService, 'getLocalEstimateVersionDetail').mockImplementation((docId, verTag) => {
      if (docId === 'est_PK169990070MV' && verTag === 'v2') {
        return {
          id: 'v2',
          estimateId: 'PK169990070MV',
          versionNumber: 2,
          versionTag: 'v2',
          type: 'EDITED',
          totalAmount: 42000,
          netCiscoTotal: 35000,
          marginPct: 9.5,
          itemsCount: 2,
          createdAt: '2026-12-18T12:00:00Z',
          items: [
            {
              rowIdx: 1,
              lineNumber: '1.0',
              partNumber: 'C9200L-48P-4X-E',
              description: 'Catalyst 9200L 48-port PoE+ 4x10G, Network Essentials',
              qty: 19,
              unitListPrice: 5000,
              netCiscoUnit: 1600,
              discPct: 68,
              originalLeadTimeDays: 14,
              transformedLeadTime: '2 semanas a pedido',
              isIntangible: false,
              llevaArancel: false,
              costoInternacion: 112,
              costoArancel: 0,
              costoTotalUnitario: 1712,
              precioVentaUnitario: 1892,
              precioVentaExtendido: 35948,
            },
            {
              rowIdx: 2,
              lineNumber: '1.1',
              partNumber: 'CAB-ACA',
              description: 'AC Power Cord',
              qty: 19,
              unitListPrice: 0,
              netCiscoUnit: 0,
              discPct: 0,
              originalLeadTimeDays: '',
              transformedLeadTime: '',
              isIntangible: false,
              llevaArancel: false,
              costoInternacion: 0,
              costoArancel: 0,
              costoTotalUnitario: 0,
              precioVentaUnitario: 0,
              precioVentaExtendido: 0,
            },
          ],
        };
      }
      return null;
    });

    vi.spyOn(forecastStorage, 'getForecastRecords').mockResolvedValue([
      {
        id: 'FC-TEST-1',
        fechaLevantamiento: '2026-12-10',
        fechaCotizacion: '2026-12-10',
        marca: 'CISCO',
        pmResponsable: 'Mauricio',
        partner: 'Partner Test',
        ejecutivoPartner: 'Ejecutivo',
        endUser: 'Cliente',
        usdIntcomex: 3000,
        emailEjecutivoPartner: '',
        mesFacturacion: '2026-12-15',
        emailClienteFinal: '',
        detalleProductos: 'ORD-2804072, subio de precio Meraki wifi',
        oc: '',
        deal: '',
        productos: 3000,
        suscripciones: 0,
        servicios: 0,
        meraki: 0,
        am: '',
        grupoVentas: '',
        observacion: 'ADJUDICADO',
        dsvSubmission: '',
        po: '',
        so: '120700001',
        submittedDate: '',
        clienteCisco: '',
        promotionAuthorizationNumber: '',
        endCustomerName: '',
        endCustomerAddress1: '',
        numeroVenta: '',
        bodega: 'E1',
        caso: '',
        priceProtectionExpiryDate: '',
        credit: '',
        nuevoCaso: '',
        confirmacionCredito: '',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'FC-TEST-2',
        fechaLevantamiento: '2026-12-11',
        fechaCotizacion: '2026-12-11',
        marca: 'CISCO',
        pmResponsable: 'Mauricio',
        partner: 'Partner Test',
        ejecutivoPartner: 'Ejecutivo',
        endUser: 'Cliente 2',
        usdIntcomex: 1200,
        emailEjecutivoPartner: '',
        mesFacturacion: '2026-12-15',
        emailClienteFinal: '',
        detalleProductos: 'CON-SNT-C93002TA',
        oc: '',
        deal: '',
        productos: 0,
        suscripciones: 0,
        servicios: 1200,
        meraki: 0,
        am: '',
        grupoVentas: '',
        observacion: 'ADJUDICADO',
        dsvSubmission: '',
        po: '',
        so: '120700002',
        submittedDate: '',
        clienteCisco: '',
        promotionAuthorizationNumber: '',
        endCustomerName: '',
        endCustomerAddress1: '',
        numeroVenta: '',
        bodega: 'E1',
        caso: '',
        priceProtectionExpiryDate: '',
        credit: '',
        nuevoCaso: '',
        confirmacionCredito: '',
        createdAt: '2026-12-11T00:00:00Z',
        updatedAt: '2026-12-11T00:00:00Z',
      },
    ]);

    const report = await generateDemandIntelligenceReport({ username: 'mskill', role: 'admin' });
    expect(report.sourcesStats.estimatesAnalyzedCount).toBe(1);
    expect(report.topHardwareItems.map((i) => i.partNumber)).toEqual(['C9200L-48P-4X-E']);
    expect(report.topHardwareItems[0].quotedUnits).toBe(19);
    // Verifica que ni 'MS130-24P', 'CW9164I-A', 'C9300-48P-A' ni 'C1000-24T-4G-L' fueron inventados desde Forecast
    expect(report.topHardwareItems.find((i) => i.partNumber === 'C9300-48P-A')).toBeUndefined();
    expect(report.topHardwareItems.find((i) => i.partNumber === 'MS130-24P')).toBeUndefined();
  });

  it('aplica Winsorización por familia, HHI/N_eff, Mediana y Momentum de tendencia correctamente', () => {
    expect(computeMedian([2, 2, 3, 3, 100])).toBe(3);
    expect(computeMedian([4, 4, 4, 4])).toBe(4);
    expect(computeMedian([])).toBe(0);

    const single = computeHerfindahlAndEffectiveN([100]);
    expect(single.hhi).toBe(1);
    expect(single.effectiveN).toBe(1);

    const concentrated = computeHerfindahlAndEffectiveN([2, 2, 3, 3, 100]);
    expect(concentrated.effectiveN).toBeLessThan(1.5);

    const distributed = computeHerfindahlAndEffectiveN([4, 4, 4, 4, 4]);
    expect(distributed.hhi).toBe(0.2);
    expect(distributed.effectiveN).toBe(5);

    expect(getFamilyWinsorCap('Meraki Cloud Wireless')).toBe(12);
    expect(getFamilyWinsorCap('Catalyst 9200 / 9200L')).toBe(8);
    expect(getFamilyWinsorCap('Cisco Secure Firewalls')).toBe(4);
    expect(getFamilyStockCap('Wireless Wi-Fi 6 / 6E')).toBe(24);
    expect(getFamilyStockCap('Cisco Secure Firewalls')).toBe(6);

    expect(computeTrendDirection(12, 8)).toBe('up');
    expect(computeTrendDirection(5, 10)).toBe('down');
    expect(computeTrendDirection(5, 0)).toBe('new');
    expect(computeTrendDirection(10, 10)).toBe('flat');
  });

  it('doble medición: un mega-proyecto aislado no supera demanda recurrente ni infla Stock E1, y deduplica re-cotizaciones por partner+deal', async () => {
    const mkEst = (
      id: string,
      dealId: string,
      partnerName: string,
      date: string,
      partNumber: string,
      qty: number,
      unitPrice = 1500
    ): CloudEstimateRecord => ({
      id: `est_${id}`,
      estimateId: id,
      dealId,
      partnerName,
      createdAt: `${date}T12:00:00Z`,
      updatedAt: `${date}T12:00:00Z`,
      activeVersion: 1,
      activeVersionTag: 'v1',
      itemsCount: 1,
      items: [{
        rowIdx: 1,
        lineNumber: '1.0',
        partNumber,
        description: partNumber,
        qty,
        unitListPrice: unitPrice,
        netCiscoUnit: unitPrice,
        discPct: 0,
        transformedLeadTime: '',
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: unitPrice,
        precioVentaUnitario: unitPrice,
        precioVentaExtendido: unitPrice * qty,
      }],
    } as CloudEstimateRecord);

    const estimates: CloudEstimateRecord[] = [
      // 1 mega-proyecto vendido de 103 u. (concentrado en 1 solo partner/deal)
      mkEst('MEGA1', 'D-MEGA', 'Partner Mega', '2026-12-01', 'C9200L-48T-4G-E', 103, 1800),
      // 5 cotizaciones recurrentes de 4 u. en 5 partners distintos (3 con SO real!)
      mkEst('REC1', 'D-R1', 'Alpha', '2026-08-15', 'C9200L-24P-4G-E', 4, 1600),
      mkEst('REC2', 'D-R2', 'Beta', '2026-09-20', 'C9200L-24P-4G-E', 4, 1600),
      mkEst('REC3', 'D-R3', 'Gamma', '2026-10-10', 'C9200L-24P-4G-E', 4, 1600),
      mkEst('REC4', 'D-R4', 'Delta', '2026-11-05', 'C9200L-24P-4G-E', 4, 1600),
      mkEst('REC5', 'D-R5', 'Epsilon', '2026-12-12', 'C9200L-24P-4G-E', 4, 1600),
      // Re-cotización del mismo partner+deal que NO debe duplicarse en Medición 1
      mkEst('REC5-DUP', 'D-R5', 'epsilon ', '2026-12-14', 'C9200L-24P-4G-E', 4, 1600),
      // CW9171I-CFG con precio real de Estimate ($1,945/u) + BO con monto distorsionado ($11/u)
      mkEst('CFG1', 'D-C1', 'Alpha', '2026-11-01', 'CW9171I-CFG', 20, 1945),
    ];

    const orders: BoOrderTrackingRecord[] = [
      { id: 'BO-MEGA', estimateId: 'MEGA1', dealId: 'D-MEGA', partnerName: 'Partner Mega',
        ciscoSoNumber: '120900001', createdAt: '2026-12-02T00:00:00Z',
        orderedLines: [{ lineNumber: '1.0', partNumber: 'C9200L-48T-4G-E', quantity: 103 }] } as BoOrderTrackingRecord,
      { id: 'BO-R1', estimateId: 'REC1', dealId: 'D-R1', partnerName: 'Alpha',
        ciscoSoNumber: '120900002', createdAt: '2026-08-20T00:00:00Z',
        orderedLines: [{ lineNumber: '1.0', partNumber: 'C9200L-24P-4G-E', quantity: 4 }] } as BoOrderTrackingRecord,
      { id: 'BO-R2', estimateId: 'REC2', dealId: 'D-R2', partnerName: 'Beta',
        ciscoSoNumber: '120900003', createdAt: '2026-09-25T00:00:00Z',
        orderedLines: [{ lineNumber: '1.0', partNumber: 'C9200L-24P-4G-E', quantity: 4 }] } as BoOrderTrackingRecord,
      { id: 'BO-R3', estimateId: 'REC3', dealId: 'D-R3', partnerName: 'Gamma',
        ciscoSoNumber: '120900004', createdAt: '2026-10-15T00:00:00Z',
        orderedLines: [{ lineNumber: '1.0', partNumber: 'C9200L-24P-4G-E', quantity: 4 }] } as BoOrderTrackingRecord,
      // BO extra sin Estimate con USD distorsionado para CW9171I-CFG
      { id: 'BO-CFG-DIST', estimateId: '', dealId: 'D-CFG-OTHER', partnerName: 'Beta',
        ciscoSoNumber: '120900099', totalSaleUsd: 1100, createdAt: '2026-12-01T00:00:00Z',
        orderedLines: [{ lineNumber: '1.0', partNumber: 'CW9171I-CFG', quantity: 100 }] } as BoOrderTrackingRecord,
    ];

    vi.spyOn(mirrorHook, 'hydrateEstimatesMirrorFromIdb').mockResolvedValue(undefined);
    vi.spyOn(firestoreService, 'hydrateEstimateVersionsVaultFromIdb').mockResolvedValue({});
    vi.spyOn(firestoreService, 'getEstimatesMirrorSnapshot').mockReturnValue(estimates);
    vi.spyOn(boTrackingService, 'getBoTrackings').mockResolvedValue(orders);
    vi.spyOn(forecastStorage, 'getForecastRecords').mockResolvedValue([]);
    vi.spyOn(pipelineStorage, 'getPipelineDeals').mockResolvedValue([]);
    vi.spyOn(ccwrStorage, 'getCcwrQuoteHistory').mockResolvedValue([]);

    const nowMs = Date.parse('2026-12-25T12:00:00Z');
    const reportAll = await generateDemandIntelligenceReport(admin, { timeWindow: 'all', nowMs });

    // 1. Recurrente supera al mega-proyecto en AMBOS rankings
    expect(reportAll.topHardwareItems[0].partNumber).toBe('C9200L-24P-4G-E');
    expect(reportAll.topQuotedOnlyItems?.[0].partNumber).toBe('C9200L-24P-4G-E');

    const recurrent = reportAll.topHardwareItems.find((i) => i.partNumber === 'C9200L-24P-4G-E')!;
    expect(recurrent.quotesOnly?.distinctQuotes).toBe(5); // REC5-DUP deduplicado por partner+deal
    expect(recurrent.quotesOnly?.distinctPartners).toBe(5);
    expect(recurrent.quotesOnly?.effectiveOrders).toBe(5);
    expect(recurrent.stockRecommendation.suggestedUnits).toBeGreaterThan(0);
    expect(recurrent.stockRecommendation.suggestedUnits).toBeLessThan(20); // sin meseta artificial

    const mega = reportAll.topHardwareItems.find((i) => i.partNumber === 'C9200L-48T-4G-E')!;
    expect(mega.isMegadealOutlier).toBe(true);
    expect(mega.quadrant).toBe('MEGA_OUTLIER');
    expect(mega.stockRecommendation.suggestedUnits).toBe(0);
    expect(mega.winsorizedSoldUnits).toBe(8); // tope familia Catalyst 9200L
    expect(mega.inflatedSoldUnits).toBe(95);

    // 2. Mediana de precio unitario prioriza Estimate ($1,945) sobre BO distorsionado ($11/u) -> -CFG sigue Back-to-Back
    const cfg = reportAll.topHardwareItems.find((i) => i.partNumber === 'CW9171I-CFG')!;
    expect(cfg.medianUnitPriceUsd).toBe(1945);
    expect(cfg.stockRecommendation.suggestedUnits).toBe(0);

    // 3. Tendencia mensual y auditoría de inflación pobladas
    expect((reportAll.monthlyTrend || []).length).toBeGreaterThanOrEqual(4);
    expect((reportAll.inflationSummaryTop || []).some((r) => r.partNumber === 'C9200L-48T-4G-E')).toBe(true);

    // 4. Filtro temporal 90d excluye órdenes anteriores al 26-sep-2026
    const report90 = await generateDemandIntelligenceReport(admin, { timeWindow: '90d', nowMs });
    const rec90 = report90.topHardwareItems.find((i) => i.partNumber === 'C9200L-24P-4G-E')!;
    expect(rec90.quotesOnly?.distinctQuotes).toBe(3); // Oct, Nov, Dic
  });
});
