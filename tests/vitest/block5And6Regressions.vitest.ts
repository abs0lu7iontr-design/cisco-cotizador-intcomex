import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readBoundedJson } from '../../functions/lib/edgeAuth';
import { solveGoalSeekParameters } from '../../src/core/calculations';
import { parseEstimateWorkbook } from '../../src/core/excelEngine';
import { recalculateCcwrQuote } from '../../src/modules/ccwrQuote/ccwrPricingEngine';
import { parseRawDealBom } from '../../src/modules/dsv/dsvBomParser';
import type { CcwrLineItem } from '../../src/modules/ccwrQuote/ccwrTypes';

describe('Cisco Automated v2.40.0 — Regresiones Críticas Bloques 5 & 6', () => {
  it('rechaza payloads JSON sobre el límite en readBoundedJson (Header & Stream)', async () => {
    const oversizedHeaderReq = new Request('https://example.com/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': '131072' },
      body: JSON.stringify({ hello: 'world' }),
    });
    const resHeader = await readBoundedJson(oversizedHeaderReq, 64 * 1024);
    expect(resHeader.ok).toBe(false);
    if (!resHeader.ok) {
      expect(resHeader.status).toBe(413);
    }

    const bigBody = JSON.stringify({ payload: 'x'.repeat(2048) });
    const oversizedStreamReq = new Request('https://example.com/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bigBody,
    });
    const resStream = await readBoundedJson(oversizedStreamReq, 512);
    expect(resStream.ok).toBe(false);
    if (!resStream.ok) {
      expect(resStream.status).toBe(413);
    }

    const validReq = new Request('https://example.com/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true, count: 42 }),
    });
    const resOk = await readBoundedJson(validReq, 1024);
    expect(resOk).toEqual({ ok: true, data: { ok: true, count: 42 } });
  });

  it('mantiene qty=0 en 0 USD y redondea Half-Up el resumen byProduct en CCW-R', () => {
    const items: CcwrLineItem[] = [
      {
        id: 'line-12',
        lineNumber: 1,
        productNumber: 'C9200L-24P-4X-E',
        productDescription: 'Switch 24P PoE+',
        serviceSku: 'CON-SNT-C920L24P',
        serviceLevel: 'SNT',
        serviceLevelDescription: 'SMARTNET 8X5XNBD',
        isServiceOrLicense: true,
        quantity: 0,
        unitListPrice: 150,
        proratedListPrice: 150,
        totalDiscounts: 0,
        unitNetPrice: 120.55,
        extendedNetPrice: 120.55, // Precio fantasma en origen aunque qty === 0
        startDate: '01-Jan-2026',
        endDate: '31-Dec-2026',
        serialNumber: '',
        endCustomerId: 'CUST-1',
        endCustomerName: 'Cliente Test',
        endCustomerAddress: 'Santiago, CL',
        costoNetoUnitario: 120.55,
        costoArancel: 0,
        costoInternacion: 0,
        costoTotalUnitario: 120.55,
        precioVentaUnitario: 126.89,
        precioVentaExtendido: 0,
      },
      {
        id: 'line-13',
        lineNumber: 2,
        productNumber: 'C9200L-24P-4X-E',
        productDescription: 'Switch 24P PoE+',
        serviceSku: 'CON-SNT-C920L24P',
        serviceLevel: 'SNT',
        serviceLevelDescription: 'SMARTNET 8X5XNBD',
        isServiceOrLicense: true,
        quantity: 2,
        unitListPrice: 150,
        proratedListPrice: 150,
        totalDiscounts: 0,
        unitNetPrice: 100.005,
        extendedNetPrice: 200.01,
        startDate: '01-Jan-2026',
        endDate: '31-Dec-2026',
        serialNumber: 'FOC123',
        endCustomerId: 'CUST-1',
        endCustomerName: 'Cliente Test',
        endCustomerAddress: 'Santiago, CL',
        costoNetoUnitario: 100.01,
        costoArancel: 0,
        costoInternacion: 0,
        costoTotalUnitario: 100.01,
        precioVentaUnitario: 105.27,
        precioVentaExtendido: 210.54,
      },
    ];

    const result = recalculateCcwrQuote(items, {
      internacionPct: 7,
      arancelPct: 6,
      margenPct: 5,
      sellerName: 'Test PM',
      companyName: 'Intcomex Chile',
      companyAddress: 'Santiago, Chile',
      sellerPhone: '+56 2 2363 7100',
    });
    expect(result.summary.totalExtendedNetCost).toBe(200.01);
    expect(result.summary.totalPrecioVenta).toBe(210.54);
    expect(result.summary.byProduct.length).toBeGreaterThan(0);
    for (const grp of result.summary.byProduct) {
      expect(grp.totalExtendedNetCost).toBe(Number(grp.totalExtendedNetCost.toFixed(2)));
    }
  });

  it('converge estable en Goal Seek sobre grilla fina 7x7 sin deriva del centro', () => {
    const goal = solveGoalSeekParameters(
      [
        {
          rowIdx: 13,
          lineNumber: '1.0',
          partNumber: 'C9200L-24P-4X-E',
          description: 'Switch 24P',
          netCiscoUnit: 1000,
          qty: 1,
        },
      ],
      1100,
      'target_price',
      { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 }
    );
    expect(goal.success).toBe(true);
    expect(goal.achievedTotal).toBeDefined();
    expect(Math.abs((goal.achievedTotal ?? 0) - 1100)).toBeLessThanOrEqual(2.0);
  });

  it('reconstruye sys_metadata fragmentada en múltiples celdas (>32,767 chars) en parseEstimateWorkbook', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Price Estimate');
    ws.getCell('A3').value = 'Cliente Test';
    ws.getCell('A4').value = 'Intcomex Chile';
    ws.getCell('F8').value = 'Estimate ID: VT99988877AA';
    ws.getCell('A12').value = 'Line Number';
    ws.getCell('B12').value = 'Part Number';
    ws.getCell('C12').value = 'Description';
    ws.getCell('D12').value = 'Lead Time';
    ws.getCell('E12').value = 'Qty';
    ws.getCell('F12').value = 'Unit Net Price';
    ws.getCell('G12').value = 'Extended Net Price';

    ws.getCell('A13').value = '1.0';
    ws.getCell('B13').value = 'C9200L-24P-4X-E';
    ws.getCell('C13').value = 'Catalyst 9200L 24P';
    ws.getCell('D13').value = '21 Days';
    ws.getCell('E13').value = 1;
    ws.getCell('F13').value = 1000;
    ws.getCell('G13').value = 1000;

    // Generar payload shadowLedger > 34,000 caracteres fragmentado en 2 celdas (A1 + A2) de sys_metadata
    const dummyHuerto = Array.from({ length: 420 }, (_, i) => ({
      fruta: `${i + 1}.0`,
      semilla: i === 0 ? 'C9200L-24P-4X-E' : `SKU-PAD-${i}`,
      pera: i === 0 ? 1000 : 10,
      manzana: 2000,
      cereza: 50,
      sandia: false,
      melon: '21 Days',
    }));
    const payload = {
      token: 'cisco-ca-v2',
      platano: 6.2,
      uva: 7.4,
      naranja: 6.0,
      huerto: dummyHuerto,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    expect(encoded.length).toBeGreaterThan(32767);

    const metaWs = wb.addWorksheet('sys_metadata');
    const CHUNK = 30000;
    let rowIdx = 1;
    for (let offset = 0; offset < encoded.length; offset += CHUNK) {
      metaWs.getCell(`A${rowIdx++}`).value = encoded.slice(offset, offset + CHUNK);
    }

    const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const { result } = await parseEstimateWorkbook(
      buf,
      { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      'Test_Multicell.xlsx'
    );

    expect(result.isPreviouslyProcessed).toBe(true);
    expect(result.priorParameters?.margin).toBeCloseTo(6.2, 2);
    expect(result.priorParameters?.internacion).toBeCloseTo(7.4, 2);
  });

  it('evita fallback posicional row[15..31] en parseRawDealBom cuando la cabecera fue resuelta (score >= 4)', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Deal');
    ws.getCell('A1').value = 'LINE #';
    ws.getCell('B1').value = 'CISCO SKU';
    ws.getCell('C1').value = 'DESCRIPTION';
    ws.getCell('D1').value = 'QUANTITY';

    ws.getCell('A2').value = '1.0';
    ws.getCell('B2').value = 'C9200L-24P-4X-E';
    ws.getCell('C2').value = 'Catalyst 9200L 24P PoE+';
    ws.getCell('D2').value = 3;
    // Valores basura en columnas 16..32 (índice 15..31) que no corresponden a precios
    ws.getCell('P2').value = 99999; // row[15]
    ws.getCell('W2').value = 88888; // row[22]

    const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const parsed = await parseRawDealBom(buf, 'Test_BOM_No_Fallback.xlsx');
    expect(parsed.items.length).toBe(1);
    expect(parsed.items[0].qty).toBe(3);
    expect(parsed.items[0].listPrice).toBe(0);
    expect(parsed.items[0].unitNetPrice).toBe(0);
    expect(parsed.items[0].extendedNetPrice).toBe(0);
  });
});
