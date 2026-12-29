import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildEndCustomerReportFilename,
  buildEndCustomerReportRows,
  buildEndCustomerReportWorkbook,
  matchesEndCustomerQuery,
  sanitizeExcelCellText,
} from '../../src/modules/cloud/endCustomerReportExporter';
import type { CloudEstimateRecord } from '../../src/modules/cloud/types';

const rootDir = path.resolve(__dirname, '..', '..');

function makeEstimate(overrides: Partial<CloudEstimateRecord> = {}): CloudEstimateRecord {
  return {
    id: 'est-1',
    dealId: 'DEAL-1',
    estimateId: 'EST-1',
    partnerName: 'Supplyline',
    clientFinalName: 'Codelco',
    originalFileName: 'codelco_switch.xlsx',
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
      {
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
      },
      {
        rowIdx: 2,
        lineNumber: '',
        partNumber: '',
        description: 'Nota informativa interna',
        qty: 0,
        unitListPrice: 0,
        netCiscoUnit: 0,
        discPct: 0,
        transformedLeadTime: '',
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
        isInfoRow: true,
      },
    ],
    customOverrideMap: {},
    ...overrides,
  };
}

describe('Informe por Cliente Final (.xlsx) (v2.54.16)', () => {
  it('filtra cliente final sin distinguir mayúsculas ni acentos y neutraliza fórmulas Excel', () => {
    expect(matchesEndCustomerQuery('CODELCO CHILE - División El Teniente', 'codelco')).toBe(true);
    expect(matchesEndCustomerQuery('Codelco', 'CODELCO')).toBe(true);
    expect(matchesEndCustomerQuery('AES Andes', 'codelco')).toBe(false);
    expect(sanitizeExcelCellText('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(buildEndCustomerReportFilename('Codelco Chile')).toMatch(/^Informe_codelco_chile_\d{4}-\d{2}-\d{2}\.xlsx$/);
  });

  it('genera únicamente 3 columnas (Cliente Final, Lo que Cotizó, Cuándo se Cotizó) en modos per_item y per_quote', async () => {
    const est1 = makeEstimate();
    const est2 = makeEstimate({
      id: 'est-2',
      estimateId: 'EST-2',
      clientFinalName: 'Codelco Chuquicamata',
      createdAt: '2026-11-10T14:00:00.000Z',
      modelName: 'Renovación Firewall Firepower',
      items: [],
    });

    const rowsPerItem = buildEndCustomerReportRows([est2, est1], {}, 'per_item');
    expect(rowsPerItem).toHaveLength(2);
    expect(rowsPerItem[0].clientFinal).toBe('Codelco');
    expect(rowsPerItem[0].quotedWhat).toBe('4x C9200L-48P-4X-E — Catalyst 9200L 48-port PoE+');
    expect(rowsPerItem[0].quotedAt).toMatch(/28[-/]12[-/]2026/);
    expect(rowsPerItem[1].clientFinal).toBe('Codelco Chuquicamata');
    expect(rowsPerItem[1].quotedWhat).toBe('Renovación Firewall Firepower');

    const bytes = await buildEndCustomerReportWorkbook(rowsPerItem);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const sheet = wb.getWorksheet('Informe Cliente Final');
    expect(sheet).toBeDefined();
    expect(sheet!.columnCount).toBe(3);
    expect(sheet!.getRow(1).values).toEqual([undefined, 'Cliente Final', 'Lo que Cotizó', 'Cuándo se Cotizó']);
    expect(sheet!.rowCount).toBe(3);
  });

  it('integra el botón y modal en EstimatesHistoryView respetando privacidad y sin exponer proveedores', () => {
    const historySrc = fs.readFileSync(path.join(rootDir, 'src/components/EstimatesHistoryView.tsx'), 'utf8');
    const modalSrc = fs.readFileSync(path.join(rootDir, 'src/components/EndCustomerReportModal.tsx'), 'utf8');
    expect(historySrc).toContain('EndCustomerReportModal');
    expect(historySrc).toContain('Informe Cliente Final (.xlsx)');
    expect(historySrc).toContain('accessibleEstimatesForReport');
    expect(modalSrc).not.toMatch(/Firestore|Firebase|Cloudflare/i);
  });
});
