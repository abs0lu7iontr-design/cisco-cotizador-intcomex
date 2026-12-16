import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { generateOptimizedWorkbook, parseEstimateWorkbook } from '../../src/core/excelEngine';
import { recalculateCcwrQuote, calculateCcwrGoalSeekMargin } from '../../src/modules/ccwrQuote/ccwrPricingEngine';
import type { CcwrLineItem, CcwrQuoteParameters } from '../../src/modules/ccwrQuote/ccwrTypes';
import { isAllowedEdgeOrigin } from '../../src/utils/edgeCors';
import { verifyTwoFactorOtp } from '../../src/modules/security/twoFactorService';

describe('Cisco Automated v2.41.0 — Regresiones Bloques 8, 9 & 10', () => {
  it('envía twoFactorChallenge en verifyTwoFactorOtp para evitar HTTP 401 internacional', async () => {
    const originalFetch = globalThis.fetch;
    let capturedBody: any = null;
    globalThis.fetch = vi.fn(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({ success: true, twoFactorProof: 'proof-ok' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    try {
      const res = await verifyTwoFactorOtp(
        'mskill',
        '123456',
        { otpSignature: 'sig', expiresAt: Date.now() + 60_000, nonce: 'n1' },
        'challenge-token-xyz'
      );
      expect(res.success).toBe(true);
      expect(capturedBody?.action).toBe('verify');
      expect(capturedBody?.twoFactorChallenge).toBe('challenge-token-xyz');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('permite orígenes Tauri v2 en Edge CORS/CSRF sin abrir orígenes externos', () => {
    expect(isAllowedEdgeOrigin('http://tauri.localhost')).toBe(true);
    expect(isAllowedEdgeOrigin('https://tauri.localhost')).toBe(true);
    expect(isAllowedEdgeOrigin('tauri://localhost')).toBe(true);
    expect(isAllowedEdgeOrigin('https://evil.example.com')).toBe(false);
  });

  it('limpia filas sobrantes de sys_metadata y soporta compresión gzip gz: en roundtrip Excel', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Price Estimate');
    ws.getCell('A3').value = 'Cliente QA';
    ws.getCell('A4').value = 'Intcomex Chile';
    ws.getCell('F8').value = 'Estimate ID: VT88877766ZZ';
    ws.getCell('A12').value = 'Line Number';
    ws.getCell('B12').value = 'Part Number';
    ws.getCell('C12').value = 'Description';
    ws.getCell('D12').value = 'Lead Time';
    ws.getCell('E12').value = 'Qty';
    ws.getCell('F12').value = 'Unit Net Price';
    ws.getCell('G12').value = 'Extended Net Price';

    // 140 ítems para disparar compresión gzip (>4 KB JSON) en sys_metadata
    for (let i = 0; i < 140; i++) {
      const r = 13 + i;
      ws.getCell(`A${r}`).value = `${i + 1}.0`;
      ws.getCell(`B${r}`).value = i === 0 ? 'C9200L-24P-4X-E' : `C9200L-24T-4X-E`;
      ws.getCell(`C${r}`).value = 'Catalyst Switch Enterprise Edition';
      ws.getCell(`D${r}`).value = '21 Days';
      ws.getCell(`E${r}`).value = 1;
      ws.getCell(`F${r}`).value = 500;
      ws.getCell(`G${r}`).value = 500;
    }

    // Sembrar filas residuales viejas en sys_metadata que deben eliminarse al re-exportar
    const dirtyMeta = wb.addWorksheet('sys_metadata', { state: 'veryHidden' });
    dirtyMeta.getCell('A1').value = 'STALE_1';
    dirtyMeta.getCell('A2').value = 'STALE_2_SHOULD_BE_REMOVED';
    dirtyMeta.getCell('A3').value = 'STALE_3_SHOULD_BE_REMOVED';

    const inputBuf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const { result } = await parseEstimateWorkbook(
      inputBuf,
      { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      'Bulk_Compress_Test.xlsx',
      undefined,
      undefined,
      { forceParams: true }
    );
    expect(result.items.length).toBe(140);

    // Re-exportar solo línea 1.0 sobre el mismo buffer que tenía 3 filas sucias en sys_metadata
    const { modifiedBuffer: outBuf } = await generateOptimizedWorkbook(
      inputBuf,
      { internacionPct: 7, arancelPct: 6, margenPct: 6.5 },
      'Bulk_Compress_Test_Out.xlsx',
      undefined,
      undefined,
      undefined,
      { groupByLine: false, selectedLine: '1.0' }
    );

    const reimported = await parseEstimateWorkbook(
      outBuf,
      { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      'Bulk_Compress_Test_Out.xlsx'
    );
    expect(reimported.result.isPreviouslyProcessed).toBe(true);
    expect(reimported.result.priorParameters?.margin).toBeCloseTo(6.5, 2);
  });

  it('mantiene exactitud numérica en calculateCcwrGoalSeekMargin optimizado', () => {
    const items: CcwrLineItem[] = Array.from({ length: 25 }, (_, i) => ({
      id: `line-${i}`,
      lineNumber: i + 1,
      productNumber: 'C9300-24P-E',
      productDescription: 'Switch 24P',
      serviceSku: 'CON-SNT-C930024P',
      serviceLevel: 'SNT',
      serviceLevelDescription: 'SMARTNET 8X5XNBD',
      isServiceOrLicense: true,
      quantity: 2,
      unitListPrice: 400,
      proratedListPrice: 400,
      totalDiscounts: 0,
      unitNetPrice: 200,
      extendedNetPrice: 400,
      startDate: '01-Jan-2026',
      endDate: '31-Dec-2026',
      serialNumber: `SN-${i}`,
      endCustomerId: 'C1',
      endCustomerName: 'Cliente',
      endCustomerAddress: 'Santiago',
      costoNetoUnitario: 200,
      costoArancel: 0,
      costoInternacion: 0,
      costoTotalUnitario: 200,
      precioVentaUnitario: 210.53,
      precioVentaExtendido: 421.06,
    }));
    const params: CcwrQuoteParameters = {
      internacionPct: 7,
      arancelPct: 6,
      margenPct: 5,
      sellerName: 'Tester',
      companyName: 'Intcomex',
      companyAddress: 'Santiago',
      sellerPhone: '+56 2 2363 7100',
    };
    const atTenPct = recalculateCcwrQuote(items, { ...params, margenPct: 10 });
    const seek = calculateCcwrGoalSeekMargin(items, atTenPct.summary.totalPrecioVenta, params);
    expect(seek.success).toBe(true);
    expect(seek.targetMarginPct).toBeCloseTo(10, 1);
  });
});
