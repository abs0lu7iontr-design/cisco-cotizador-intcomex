import assert from 'node:assert';
import { describe, it } from 'node:test';
import { formatLeadTime, PURE_LICENSING_MAX_LEAD_TIME_LABEL, recalculateEstimateResult } from '../src/core/calculations';
import {
  generateOptimizedWorkbook,
  parseEstimateWorkbook,
  synthesizeOfficialEstimateWorkbook,
} from '../src/core/excelEngine';
import { EstimateHeaderInfo, EstimateLineItem, QuoteParameters } from '../src/core/types';

describe('QA Golden Rules: Cisco CCW Lead Time Conversion & Anti-Degradation', () => {
  it('Regla 1: 175 días CCW (IE-3505-8P3S-E) se convierte a 25 semanas + 2 semanas de tránsito = 27 semanas a pedido', () => {
    const formatted = formatLeadTime(175);
    assert.strictEqual(formatted, '27 semanas a pedido');
  });

  it('Regla 2: 35 días CCW se convierte a 5 semanas + 2 semanas de tránsito = 7 semanas a pedido', () => {
    const formatted = formatLeadTime(35);
    assert.strictEqual(formatted, '7 semanas a pedido');
  });

  it('Regla 3: 28 días CCW se convierte a 4 semanas + 2 semanas de tránsito = 6 semanas a pedido', () => {
    const formatted = formatLeadTime(28);
    assert.strictEqual(formatted, '6 semanas a pedido');
  });

  it('Regla 4: 21 días CCW se convierte a 3 semanas + 2 semanas de tránsito = 5 semanas a pedido', () => {
    const formatted = formatLeadTime(21);
    assert.strictEqual(formatted, '5 semanas a pedido');
  });

  it('Regla 5: 14 días CCW se convierte a 2 semanas + 2 semanas = 4 semanas (formateado como 4 a 5 semanas a pedido)', () => {
    const formatted = formatLeadTime(14);
    assert.strictEqual(formatted, '4 a 5 semanas a pedido');
  });

  it('Regla 6: 7 días CCW se convierte a 1 semana + 2 semanas = 3 semanas (regla de oro Intcomex: mínimo 4 semanas a pedido)', () => {
    const formatted = formatLeadTime(7);
    assert.strictEqual(formatted, '4 semanas a pedido');
  });

  it('Regla 6b: 5 días CCW (o 3-6 días) da 1 sem fábrica + 2 sem tránsito = 3 semanas, pero la regla de oro exige mínimo 4 semanas a pedido', () => {
    assert.strictEqual(formatLeadTime(5), '4 semanas a pedido', '5 días debe dar exactamente 4 semanas a pedido');
    assert.strictEqual(formatLeadTime(3), '4 semanas a pedido', '3 días debe dar 4 semanas a pedido');
    assert.strictEqual(formatLeadTime(4), '4 semanas a pedido', '4 días debe dar 4 semanas a pedido');
    assert.strictEqual(formatLeadTime(6), '4 semanas a pedido', '6 días debe dar 4 semanas a pedido');
  });

  it('Regla 7: <= 2 días CCW es stock inmediato (retorna cadena vacía)', () => {
    assert.strictEqual(formatLeadTime(2), '');
    assert.strictEqual(formatLeadTime(0), '');
    assert.strictEqual(formatLeadTime(-1), '');
  });

  it('Regla 8: Protección de Idempotencia y Blindaje contra Degradación Múltiple (Anti-Degradación v1->v2->v3)', () => {
    // Si la función recibe una cadena que ya contiene semanas a pedido, jamás debe re-dividir ni degradar
    assert.strictEqual(formatLeadTime('27 semanas a pedido'), '27 semanas a pedido');
    assert.strictEqual(formatLeadTime('6 semanas a pedido'), '6 semanas a pedido');
    assert.strictEqual(formatLeadTime('4 a 5 semanas a pedido'), '4 a 5 semanas a pedido');
    assert.strictEqual(formatLeadTime('4 semanas a pedido'), '4 semanas a pedido');

    // Múltiples aplicaciones sucesivas deben ser perfectamente estables: f(f(f(175))) === '27 semanas a pedido'
    const r1 = formatLeadTime(175);
    const r2 = formatLeadTime(r1);
    const r3 = formatLeadTime(r2);
    assert.strictEqual(r1, '27 semanas a pedido');
    assert.strictEqual(r2, '27 semanas a pedido');
    assert.strictEqual(r3, '27 semanas a pedido');
  });

  it('Regla 9: Round-Trip Excel y Shadow Snapshot sys_metadata preserva 175 días y 27 semanas sin alteración', async () => {
    const headerInfo: EstimateHeaderInfo = {
      customerName: 'Mauricio Skill',
      companyName: 'INTCOMEX CHILE SA',
      address: 'ROSARIO NORTE 615, PISO 6',
      city: 'SANTIAGO, 0-0',
      country: 'CHILE',
      phone: 'Ph no:+56 223637100',
      estimateId: 'UO169143877OU',
      dealId: 'NA',
      priceList: 'Global Price List Latin America Availability (USD)',
      date: '09-Oct-2026',
    };

    const mockItems: EstimateLineItem[] = [
      {
        rowIdx: 14,
        lineNumber: '1.0',
        partNumber: 'IE-3505-8P3S-E',
        smartAccountMandatory: '-',
        description: 'Cisco IE3500 w/ 8 GE PoE+ and 3 GE SFP, Adv Modular, NE',
        serviceDurationMonths: '---',
        originalLeadTimeDays: 175,
        transformedLeadTime: '27 semanas a pedido',
        unitListPrice: 13027.59,
        pricingTerm: '',
        qty: 5,
        netCiscoUnit: 5471.59,
        discPct: 58,
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 273.58,
        costoArancel: 0,
        costoTotalUnitario: 5745.17,
        precioVentaUnitario: 6047.55,
        precioVentaExtendido: 30237.75,
      },
      {
        rowIdx: 15,
        lineNumber: '1.1',
        partNumber: 'IOT-OTHER',
        smartAccountMandatory: '-',
        description: 'Not related to an IoT Solution; For tracking only.',
        serviceDurationMonths: '---',
        originalLeadTimeDays: 35,
        transformedLeadTime: '7 semanas a pedido',
        unitListPrice: 0,
        pricingTerm: '',
        qty: 5,
        netCiscoUnit: 0,
        discPct: 58,
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
      },
      {
        rowIdx: 16,
        lineNumber: '1.2',
        partNumber: 'NO-IOT-SOLUTION',
        smartAccountMandatory: '-',
        description: 'Not related to an IoT Solution; For tracking only.',
        serviceDurationMonths: '---',
        originalLeadTimeDays: 35,
        transformedLeadTime: '7 semanas a pedido',
        unitListPrice: 0,
        pricingTerm: '',
        qty: 5,
        netCiscoUnit: 0,
        discPct: 58,
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
      },
      {
        rowIdx: 17,
        lineNumber: '1.3',
        partNumber: 'IE3500_SW',
        smartAccountMandatory: '-',
        description: 'Software for Catalyst IE3x00 rugged series',
        serviceDurationMonths: '---',
        originalLeadTimeDays: 28,
        transformedLeadTime: '6 semanas a pedido',
        unitListPrice: 0,
        pricingTerm: '',
        qty: 5,
        netCiscoUnit: 0,
        discPct: 58,
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
      },
    ];

    const params: QuoteParameters = {
      internacionPct: 5.0,
      arancelPct: 6.0,
      margenPct: 5.0,
    };

    const mockResult = {
      fileName: 'supplyline_antucoya_Estimate_UO169143877OU.xlsx',
      headerInfo,
      items: mockItems,
      originalProductTotal: 30237.75,
      calculatedProductTotal: 30237.75,
      serviceTotal: 0,
      subscriptionTotal: 0,
      finalTotalPrice: 30237.75,
      headerRowIndex: 13,
      workbookBuffer: new ArrayBuffer(0),
    };

    // 1. Generar workbook oficial sintetizado Intcomex
    const buffer = await synthesizeOfficialEstimateWorkbook(mockResult, params);
    assert.ok(buffer.byteLength > 1000, 'El buffer generado debe tener contenido válido');

    // 2. Re-importar workbook generado (simulando subida posterior v2/v3)
    const { result: parsed } = await parseEstimateWorkbook(buffer, params, 'supplyline_antucoya_Estimate_UO169143877OU.xlsx');

    assert.ok(parsed.items.length === 4, 'Deben re-parsearse los 4 items');

    const item1 = parsed.items.find((i) => i.lineNumber === '1.0');
    assert.ok(item1, 'Debe encontrarse item 1.0 (IE-3505-8P3S-E)');
    assert.strictEqual(
      item1.transformedLeadTime,
      '27 semanas a pedido',
      'El lead time de IE-3505-8P3S-E debe preservarse exactamente en 27 semanas a pedido (NO 6 semanas)'
    );
    assert.strictEqual(
      Number(item1.originalLeadTimeDays),
      175,
      'originalLeadTimeDays debe restaurarse en 175 días'
    );

    const item2 = parsed.items.find((i) => i.lineNumber === '1.1');
    assert.ok(item2, 'Debe encontrarse item 1.1 (IOT-OTHER)');
    assert.strictEqual(
      item2.transformedLeadTime,
      PURE_LICENSING_MAX_LEAD_TIME_LABEL,
      'IOT-OTHER está clasificado como intangible y usa plazo digital'
    );

    const item4 = parsed.items.find((i) => i.lineNumber === '1.3');
    assert.ok(item4, 'Debe encontrarse item 1.3 (IE3500_SW)');
    assert.strictEqual(
      item4.transformedLeadTime,
      PURE_LICENSING_MAX_LEAD_TIME_LABEL,
      'IE3500_SW está clasificado como intangible y usa plazo digital'
    );
  });

  it('Regla 10: Importar archivo v3 previamente exportado no degrada el lead time existente a 4 semanas', async () => {
    const fs = await import('node:fs');
    const path = 'scratch/user_zip/supplyline_antucoya_Cisco_Estimate_UO169143877OU_I5M5_v3_11-18_13-10-26.xlsx';
    if (!fs.existsSync(path)) return;

    const fileBuf = fs.readFileSync(path);
    const params: QuoteParameters = {
      internacionPct: 5.0,
      arancelPct: 6.0,
      margenPct: 5.0,
    };

    const { result: parsed } = await parseEstimateWorkbook(
      fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength),
      params,
      'supplyline_antucoya_Estimate_UO169143877OU.xlsx'
    );

    const item1 = parsed.items.find((i) => i.lineNumber === '1.0');
    assert.ok(item1);
    // En el archivo v3 venía "6 semanas a pedido", la protección anti-degradación debe asegurar que NO caiga a 4 semanas
    assert.strictEqual(item1.transformedLeadTime, '6 semanas a pedido');
  });

  it('Regla 11: BOM 100% Licencias (sin hardware) limita Lead Time a <= 5 días ("Hasta 5 días (Digital)") en Excel y round-trip', async () => {
    const headerInfo: EstimateHeaderInfo = {
      customerName: 'Test Partner',
      companyName: 'INTCOMEX CHILE SA',
      address: 'ROSARIO NORTE 615',
      city: 'SANTIAGO',
      country: 'CHILE',
      phone: '',
      estimateId: 'LIC123456',
      dealId: 'NA',
      priceList: 'Global Price List',
      date: '16-Dec-2026',
    };

    const licenseOnlyItems: EstimateLineItem[] = [
      {
        rowIdx: 14,
        lineNumber: '1.0',
        partNumber: 'LIC-ENT-1YR',
        smartAccountMandatory: '-',
        description: 'Meraki MR Enterprise License, 1YR',
        serviceDurationMonths: '12 Months',
        originalLeadTimeDays: 0,
        transformedLeadTime: '',
        unitListPrice: 150,
        pricingTerm: '',
        qty: 3,
        netCiscoUnit: 106.76,
        discPct: 28.83,
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 106.76,
        precioVentaUnitario: 112.38,
        precioVentaExtendido: 337.14,
      },
      {
        rowIdx: 15,
        lineNumber: '3.0',
        partNumber: 'LIC-MS120-24-1YR',
        smartAccountMandatory: '-',
        description: 'Meraki MS120-24 Enterprise License and Support, 1 Year',
        serviceDurationMonths: '12 Months',
        originalLeadTimeDays: 7,
        transformedLeadTime: '4 semanas a pedido',
        unitListPrice: 80,
        pricingTerm: '',
        qty: 1,
        netCiscoUnit: 42.73,
        discPct: 46.59,
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 42.73,
        precioVentaUnitario: 44.98,
        precioVentaExtendido: 44.98,
      },
    ];

    const params: QuoteParameters = { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 };
    const buf = await synthesizeOfficialEstimateWorkbook(
      {
        fileName: 'Partner_Client_Estimate_LIC123456.xlsx',
        headerInfo,
        items: licenseOnlyItems,
        originalProductTotal: 363.01,
        calculatedProductTotal: 382.12,
        serviceTotal: 0,
        subscriptionTotal: 0,
        finalTotalPrice: 382.12,
        headerRowIndex: 13,
        workbookBuffer: new ArrayBuffer(0),
      },
      params
    );

    const { result: reparsed } = await parseEstimateWorkbook(buf, params, 'Partner_Client_Estimate_LIC123456.xlsx');
    const row1 = reparsed.items.find((i) => i.lineNumber === '1.0');
    const row3 = reparsed.items.find((i) => i.lineNumber === '3.0');
    assert.strictEqual(row1?.transformedLeadTime, '');
    assert.strictEqual(row3?.transformedLeadTime, PURE_LICENSING_MAX_LEAD_TIME_LABEL);

    // Si en UI se fuerza 'equipo' sobre una línea (agregando hardware al BOM), se restaura '4 semanas a pedido'
    const toggledToHw = recalculateEstimateResult(reparsed, params, { [row3!.rowIdx]: 'equipo' });
    const hwItem = toggledToHw.items.find((i) => i.lineNumber === '3.0');
    assert.strictEqual(hwItem?.transformedLeadTime, '4 semanas a pedido');

    // Y si vuelve a 'intangible' (BOM nuevamente sin hardware), vuelve a "Hasta 5 días (Digital)"
    const backToLic = recalculateEstimateResult(toggledToHw, params, { [row3!.rowIdx]: 'intangible' });
    const licItem = backToLic.items.find((i) => i.lineNumber === '3.0');
    assert.strictEqual(licItem?.transformedLeadTime, PURE_LICENSING_MAX_LEAD_TIME_LABEL);
  });

  it('Regla 12: Un BOM mixto conserva el tránsito del hardware y el plazo digital de licencias y servicios', async () => {
    const mixedItems: EstimateLineItem[] = [
      {
        rowIdx: 14,
        lineNumber: '1.0',
        partNumber: 'MS120-24P-HW',
        smartAccountMandatory: '-',
        description: 'Meraki MS120-24P Cloud Managed Switch',
        serviceDurationMonths: '---',
        originalLeadTimeDays: 14,
        transformedLeadTime: '4 a 5 semanas a pedido',
        unitListPrice: 2000,
        pricingTerm: '',
        qty: 1,
        netCiscoUnit: 1000,
        discPct: 50,
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 70,
        costoArancel: 0,
        costoTotalUnitario: 1070,
        precioVentaUnitario: 1126.32,
        precioVentaExtendido: 1126.32,
      },
      {
        rowIdx: 15,
        lineNumber: '2.0',
        partNumber: 'LIC-MS120-24P-1YR',
        smartAccountMandatory: '-',
        description: 'Meraki MS120-24P Enterprise License and Support, 1 Year',
        serviceDurationMonths: '12 Months',
        originalLeadTimeDays: 14,
        transformedLeadTime: '4 a 5 semanas a pedido',
        unitListPrice: 200,
        pricingTerm: '',
        qty: 1,
        netCiscoUnit: 100,
        discPct: 50,
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 100,
        precioVentaUnitario: 105.26,
        precioVentaExtendido: 105.26,
      },
    ];

    const params: QuoteParameters = { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 };
    const recomputed = recalculateEstimateResult(
      {
        fileName: 'Partner_Client_Estimate_MIX123.xlsx',
        headerInfo: {
          companyName: 'Partner',
          customerName: 'Client',
          address: '',
          city: 'Santiago',
          country: 'Chile',
          phone: '',
          estimateId: 'MIX123',
          dealId: 'NA',
          priceList: 'GPL',
          date: '16-Dec-2026',
        },
        items: mixedItems,
        originalProductTotal: 1100,
        calculatedProductTotal: 1231.58,
        serviceTotal: 0,
        subscriptionTotal: 0,
        finalTotalPrice: 1231.58,
        headerRowIndex: 13,
        workbookBuffer: new ArrayBuffer(0),
      },
      params
    );

    const service = { ...mixedItems[1], rowIdx: 18, lineNumber: '3.0', partNumber: 'CON-SNT-MS12024', description: 'Cisco SmartNet Support' };
    const withService = recalculateEstimateResult({ ...recomputed, items: [...recomputed.items, service] }, params);
    assert.deepStrictEqual(withService.items.map((item) => item.transformedLeadTime), [
      '4 a 5 semanas a pedido', PURE_LICENSING_MAX_LEAD_TIME_LABEL, PURE_LICENSING_MAX_LEAD_TIME_LABEL,
    ]);
    const workbook = await synthesizeOfficialEstimateWorkbook(withService, params);
    const { result } = await parseEstimateWorkbook(workbook, params, recomputed.fileName);
    assert.deepStrictEqual(result.items.map((item) => item.transformedLeadTime), withService.items.map((item) => item.transformedLeadTime));
    assert.strictEqual(result.finalTotalPrice, withService.finalTotalPrice);
  });
});
