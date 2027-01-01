import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildEndCustomerReportFilename,
  buildEndCustomerReportRows,
  buildEndCustomerReportWorkbook,
  DEFAULT_REPORT_FILTERS,
  extractCleanEquipmentFallback,
  filterEstimatesForReport,
  isAuxiliaryEquipmentItem,
  matchesEndCustomerQuery,
  sanitizeExcelCellText,
} from '../../src/modules/cloud/endCustomerReportExporter';
import type { CloudEstimateItem, CloudEstimateRecord } from '../../src/modules/cloud/types';
import type { BoOrderTrackingRecord } from '../../src/modules/bo/boTrackingTypes';
import { buildCommercialExecutiveReport, currentCommercialQuotes } from '../../src/modules/cloud/commercialExecutiveReport';

const rootDir = path.resolve(__dirname, '..', '..');

function makeOrder(overrides: Partial<BoOrderTrackingRecord> = {}): BoOrderTrackingRecord {
  return {
    id: 'TRACK-1', estimateId: 'EST-1', estimateVersionTag: 'v1', dealId: 'DEAL-1',
    partnerName: 'Supplyline', endCustomerName: 'Codelco', clientPoNumber: 'PO-1',
    ciscoSoNumber: 'SO-1', ciscoSoAddedAt: '2026-06-15', clientPoAddedAt: '2026-06-13',
    courier: 'FedEx', currentStage: 'CISCO_SO_BOOKED', createdAt: '2026-06-13', updatedAt: '2026-06-15',
    totalSaleUsd: 3000, salePending: false, grossProfitUsd: 1, itemsCount: 1, notes: [], ...overrides,
  };
}

function makeItem(overrides: Partial<CloudEstimateItem> = {}): CloudEstimateItem {
  return {
    rowIdx: 1,
    lineNumber: '1.0',
    partNumber: 'C9200L-48P-4X-E',
    description: 'Catalyst 9200L 48-port PoE+',
    qty: 4,
    unitListPrice: 5000,
    netCiscoUnit: 2500,
    discPct: 50,
    transformedLeadTime: '28 días',
    isIntangible: false,
    llevaArancel: false,
    costoInternacion: 0,
    costoArancel: 0,
    costoTotalUnitario: 2500,
    precioVentaUnitario: 3000,
    precioVentaExtendido: 12000,
    ...overrides,
  };
}

function makeEstimate(overrides: Partial<CloudEstimateRecord> = {}): CloudEstimateRecord {
  return {
    id: 'est_1',
    dealId: 'DEAL-1',
    estimateId: 'EST-1',
    partnerName: 'Supplyline',
    clientFinalName: 'Codelco',
    originalFileName: 'Supplyline_Codelco_Estimate_PK999.xlsx',
    createdAt: '2026-12-28T15:30:00.000Z',
    creator: { username: 'mskill', fullName: 'Mauricio Skill', role: 'admin' },
    financialSummary: {
      totalNetCisco: 10000,
      totalCotizadoIntcomex: 12000,
      gananciaIntcomexUsd: 2000,
      margenPct: 5,
      currency: 'USD',
      params: { margenPct: 5, internacionPct: 7, arancelPct: 6, costoFinancieroPct: 0, tipoCambio: 950 } as any,
    },
    headerInfo: {} as any,
    itemsCount: 2,
    items: [
      makeItem(),
      makeItem({
        rowIdx: 2,
        partNumber: 'CAB-TA-NA',
        description: 'North America AC Type A Power Cable',
        qty: 4,
        unitListPrice: 0,
        netCiscoUnit: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
      }),
      makeItem({
        rowIdx: 3,
        lineNumber: '',
        partNumber: '',
        description: 'Nota informativa interna',
        qty: 0,
        unitListPrice: 0,
        netCiscoUnit: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
        isInfoRow: true,
      }),
    ],
    customOverrideMap: {},
    ...overrides,
  };
}

describe('Informe Ejecutivo Comercial por Cliente Final (.xlsx) (v2.55.2)', () => {
  it('combina varios nombres exactos mediante OR por lista y AND entre listas, con opción Todos', () => {
    const quotes = [
      makeEstimate({ id: 'A', partnerName: ' Red   Sur ', clientFinalName: 'Ácme' }),
      makeEstimate({ id: 'B', partnerName: 'Partner B', clientFinalName: 'Cliente B' }),
      makeEstimate({ id: 'C', partnerName: 'Otro', clientFinalName: 'ACME' }),
      makeEstimate({ id: 'D', partnerName: 'Partner B', clientFinalName: 'Cliente B Sucursal' }),
    ];
    const filtered = filterEstimatesForReport(quotes, { ...DEFAULT_REPORT_FILTERS,
      customers: ['ACME', 'Cliente B'], partners: ['Red Sur', 'Partner B'] });
    expect(filtered.map(({ id }) => id)).toEqual(['A', 'B']);
    expect(filterEstimatesForReport(quotes, { ...DEFAULT_REPORT_FILTERS, customers: [], partners: [] })).toHaveLength(4);
  });

  it('distingue revisiones, órdenes independientes y montos faltantes en compras parciales', async () => {
    const estimate = makeEstimate({ activeVersion: 2, createdAt: '2026-05-01' });
    const previous = { ...estimate, id: 'revision-1', activeVersion: 1 };
    const visible = currentCommercialQuotes([previous, estimate]);
    expect(visible).toEqual([estimate]);
    const quoteRows = buildEndCustomerReportRows(visible, {}, 'per_item');
    const filters = { ...DEFAULT_REPORT_FILTERS, periodFilter: '2026-06' };
    const report = buildCommercialExecutiveReport({ accessibleEstimates: visible, scopedEstimates: visible, quoteRows,
      orderSnapshot: { source: 'cloud', orders: [
        makeOrder({ id: 'previous-order', totalSaleUsd: 12000, updatedAt: '2026-06-14' }),
        makeOrder({ sourceDsvId: 'partial-1', quotedSaleUsd: 12000, dsvCiscoCostUsd: 2400 }),
        makeOrder({ id: 'same-oc-other-so', ciscoSoNumber: 'SO-2', totalSaleUsd: 100, salePending: true }),
        makeOrder({ id: 'cancelled', ciscoSoNumber: 'SO-3', ciscoOrderStatus: 'CANCELLED' }),
        makeOrder({ id: 'other-client', ciscoSoNumber: 'SO-4', endCustomerName: 'Otro' }),
        makeOrder({ id: 'restricted', ciscoSoNumber: 'SO-5', estimateId: 'EST-99' }),
        makeOrder({ id: 'missing-date', ciscoSoNumber: 'SO-6', ciscoSoAddedAt: undefined }),
      ] }, filters, estimatesFromCache: false, now: new Date('2026-12-31T16:00:00Z') });
    expect(report.totals).toMatchObject({ quotes: 0, orders: 2, pricedOrders: 1, confirmedUsd: 3000 });
    expect(report.trends[0]).toMatchObject({ month: '2026-06', current: { orders: 2, confirmedUsd: 3000 } });
    expect(report.orders.map(({ so, amount }) => ({ so, amount }))).toEqual([{ so: 'SO-1', amount: 3000 }, { so: 'SO-2', amount: null }, { so: 'SO-3', amount: null }]);

    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
    const bytes = await buildEndCustomerReportWorkbook([], { executive: report, charts: { trend: image, ranking: image },
      columns: { includePartner: true, includeFinalValues: true, includeEstimateRef: true, includeCreator: false } });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
    expect(workbook.worksheets.map(({ name }) => name)).toEqual(['Resumen Ejecutivo', 'Detalle Cotizado', 'Tendencias', 'Clientes', 'Partners', 'Pedidos', 'Cobertura']);
    expect(workbook.getWorksheet('Resumen Ejecutivo')?.getImages()).toHaveLength(2);
    expect(workbook.getWorksheet('Pedidos')?.getCell('K2').value).toBe(3000);
    expect(workbook.getWorksheet('Pedidos')?.getCell('K3').value).toBeNull();
    expect(workbook.getWorksheet('Tendencias')?.autoFilter).toBeTruthy();

    const restrictedBytes = await buildEndCustomerReportWorkbook([], { executive: report,
      columns: { includeFinalValues: false, includePartner: false, includeEstimateRef: false, includeCreator: false } });
    await workbook.xlsx.load(Uint8Array.from(restrictedBytes).buffer);
    expect(workbook.getWorksheet('Partners')).toBeUndefined();
    expect(workbook.getWorksheet('Pedidos')?.getRow(1).values).not.toContain('SO Cisco');
    expect(JSON.stringify(workbook.getWorksheet('Pedidos')?.getRow(2).values)).not.toContain('3000');
  });

  it('compara meses completos y aplica el filtro SKU solo al alcance comprado', () => {
    const estimate = makeEstimate({ createdAt: '2026-04-01' });
    const report = buildCommercialExecutiveReport({ accessibleEstimates: [estimate], scopedEstimates: [estimate],
      quoteRows: buildEndCustomerReportRows([estimate], {}, 'per_item', { skuQuery: 'c9200' }),
      orderSnapshot: { source: 'cloud', orders: [makeOrder({ totalSaleUsd: 12000, orderedLines: [
        { lineNumber: '1.0', partNumber: 'C9200L-48P-4X-E', quantity: 1, unitSaleUsd: 3000 },
        { lineNumber: '2.0', partNumber: 'OTRO', quantity: 1, unitSaleUsd: 9000 },
      ] })] }, filters: { ...DEFAULT_REPORT_FILTERS, skuQuery: 'c9200' }, estimatesFromCache: false,
      now: new Date('2026-08-05T15:00:00Z') });
    expect(report.conversion).toEqual({ eligible: 1, converted: 1 });
    expect(report.totals.confirmedUsd).toBe(3000);
    expect(report.trends.at(-1)).toMatchObject({ month: '2026-08', partial: true, prior: null });
    expect(report.trends.find(({ month }) => month === '2026-06')?.current.confirmedUsd).toBe(3000);
  });
  it('jamás filtra el nombre del Partner o Cliente Final en la columna de equipos cuando faltan ítems', () => {
    const pollutedLegacy = makeEstimate({
      id: 'est_legacy_1',
      partnerName: 'Supplyline',
      clientFinalName: 'Codelco',
      modelName: 'Supplyline - Codelco',
      originalFileName: 'Supplyline_Codelco_Estimate_PK169990070MV.xlsx',
      itemsCount: 12,
      items: [],
    });
    const fallback = extractCleanEquipmentFallback(pollutedLegacy);
    expect(fallback.toLowerCase()).not.toContain('supplyline');
    expect(fallback.toLowerCase()).not.toContain('codelco');
    expect(fallback).toContain('12 ítems');

    // Si el archivo sí contiene un SKU real de Cisco, lo extrae limpio sin Partner ni Cliente
    const skuNamedFile = makeEstimate({
      id: 'est_legacy_2',
      partnerName: 'Sisdef',
      clientFinalName: 'Armada',
      modelName: '',
      originalFileName: 'sisdef_armada_19xC9200L_Estimate_PK169990070MV.xlsx',
      items: [],
    });
    const extracted = extractCleanEquipmentFallback(skuNamedFile);
    expect(extracted).toContain('19xC9200L');
    expect(extracted.toLowerCase()).not.toContain('sisdef');
  });

  it('aplica filtros combinados (Cliente, Partner, PM, Rango Fechas, Monto Mínimo, SKU y Solo Equipos Principales)', () => {
    expect(matchesEndCustomerQuery('CODELCO CHILE - División El Teniente', 'codelco')).toBe(true);
    expect(sanitizeExcelCellText('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(buildEndCustomerReportFilename('Codelco Chile')).toMatch(/^Informe_codelco_chile_\d{4}-\d{2}-\d{2}\.xlsx$/);

    const e1 = makeEstimate({ id: 'est_a', partnerName: 'Supplyline', createdAt: '2026-12-20T15:00:00.000Z' });
    const e2 = makeEstimate({
      id: 'est_b',
      partnerName: 'Siemens',
      creator: { username: 'jmiranda', fullName: 'Johana Miranda', role: 'standard' },
      createdAt: '2026-10-05T15:00:00.000Z',
      financialSummary: { ...e1.financialSummary, totalCotizadoIntcomex: 3000 },
    });

    const byPartnerAndRange = filterEstimatesForReport([e1, e2], {
      ...DEFAULT_REPORT_FILTERS,
      customerQuery: 'codelco',
      partnerFilter: 'Supplyline',
      periodFilter: 'custom',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      minAmountUsd: 5000,
    });
    expect(byPartnerAndRange.map((x) => x.id)).toEqual(['est_a']);

    // Solo equipos principales oculta CAB-TA-NA y deja C9200L-48P-4X-E
    expect(isAuxiliaryEquipmentItem(e1.items[1])).toBe(true);
    expect(isAuxiliaryEquipmentItem(e1.items[0])).toBe(false);

    const mainOnlyRows = buildEndCustomerReportRows([e1], {}, 'per_item', {
      onlyMainEquipment: true,
      skuQuery: 'C9200L',
    });
    expect(mainOnlyRows).toHaveLength(1);
    expect(mainOnlyRows[0].sku).toBe('C9200L-48P-4X-E');
    expect(mainOnlyRows[0].unitFinalUsd).toBe(3000);
    expect(mainOnlyRows[0].totalFinalUsd).toBe(12000);
  });

  it('genera Excel moderno de 2 hojas (Resumen Ejecutivo + Detalle Cotizado) con valores finales USD y fórmula SUM', async () => {
    const est1 = makeEstimate();
    const rows = buildEndCustomerReportRows([est1], {}, 'per_item', { onlyMainEquipment: true });

    const bytes = await buildEndCustomerReportWorkbook(rows, {
      titleFilterLabel: 'Codelco',
      filterSummary: 'Cliente: Codelco | Todo el histórico',
      rowMode: 'per_item',
      columns: {
        includeFinalValues: true,
        includePartner: false,
        includeEstimateRef: false,
        includeCreator: false,
      },
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

    const summarySheet = wb.getWorksheet('Resumen Ejecutivo');
    const detailSheet = wb.getWorksheet('Detalle Cotizado');
    expect(summarySheet).toBeDefined();
    expect(detailSheet).toBeDefined();

    // Encabezados exactos sin columnas internas de costo/margen
    expect(detailSheet!.getRow(1).values).toEqual([
      undefined,
      'Cliente Final',
      'SKU / Equipo',
      'Descripción del Equipo',
      'Cant.',
      'Valor Unit. Final (USD)',
      'Valor Total Final (USD)',
      'Cuándo se Cotizó',
    ]);
    // Fila de total general con fórmula SUBTOTAL(9, ...) compatible con AutoFilter
    const totalRow = detailSheet!.getRow(3);
    expect(String(totalRow.getCell(1).value)).toContain('TOTAL GENERAL');
    expect((totalRow.getCell(6).value as any)?.formula).toBe('SUBTOTAL(9,F2:F2)');
  });

  it('integra el botón y modal en EstimatesHistoryView respetando privacidad y sin exponer proveedores', () => {
    const historySrc = fs.readFileSync(path.join(rootDir, 'src/components/EstimatesHistoryView.tsx'), 'utf8');
    const modalSrc = fs.readFileSync(path.join(rootDir, 'src/components/EndCustomerReportModal.tsx'), 'utf8');
    expect(historySrc).toContain('EndCustomerReportModal');
    expect(historySrc).toContain('accessibleEstimatesForReport');
    expect(modalSrc).toContain('Valores Finales (USD)');
    expect(modalSrc).toContain('Solo equipos principales');
    expect(modalSrc).not.toMatch(/Firestore|Firebase|Cloudflare/i);
  });
});
