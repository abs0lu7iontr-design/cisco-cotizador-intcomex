import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import fixture from './fixtures/financial_reference_option_a.json';
import { closeCollectionsDb } from '../src/modules/storage/indexedDbCollectionStore';
import {
  calculateLineItemCosts, convertQuoteLineTotal, convertQuoteTotal, convertUsdToCurrency,
  recalculateEstimateResult, roundQuoteAmount, solveGoalSeekParameters,
} from '../src/core/calculations';
import { encodeBase64Utf8, generateOptimizedWorkbook, parseEstimateWorkbook, synthesizeOfficialEstimateWorkbook } from '../src/core/excelEngine';
import { generateErpTemplateWorkbook } from '../src/core/erpExportHelper';
import { reconstructProcessedResultFromCloudRecord } from '../src/core/storePersistence';
import type { OverrideRuleType, ProcessedEstimateResult, QuoteParameters } from '../src/core/types';
import { parseCcwrWorkbook } from '../src/modules/ccwrQuote/ccwrParser';
import { recalculateCcwrQuote } from '../src/modules/ccwrQuote/ccwrPricingEngine';
import { DEFAULT_CCWR_PARAMS } from '../src/modules/ccwrQuote/ccwrTypes';
import { buildEstimateDocId, loadEstimateVersionDetail, putLocalEstimateVersionDetail, saveEstimateToCloud } from '../src/modules/cloud/firestoreService';
import type { CloudEstimateRecord, EstimateVersionDetail } from '../src/modules/cloud/types';
import { pricePreventaBom } from '../src/modules/configuriator/pricePreventaBom';
import type { CcwAssembledRow } from '../src/modules/configuriator/ccwExcelGenerator';
import { parseRawDealBom } from '../src/modules/dsv/dsvBomParser';
import { generateCleanDsvWorkbook, transformRawBomToDsv } from '../src/modules/dsv/dsvEngine';
import { convertCiscoEstimateToProcessedResult } from '../src/modules/ciscoApi/ciscoCommerceService';

const [control, standard, service, tariff, limits, duplicates, dsv, ccwr, history, parity] = fixture.cases;
const formats = ['xlsx', 'biff8'] as const;
type Format = typeof formats[number];
type MarginSubcase = { marginPct: number; expectedSaleUnitUsd?: number; shouldThrowOrReject: boolean; forbidFallbackToCost?: boolean };
type CcwrSubcase = { billingModel: string; termMonths: number; manualOverride: boolean };
const extOf = (format: Format) => (format === 'xlsx' ? 'xlsx' : 'xls');
type ReferenceLine = { line?: string; sku: string; qty: number; net: number; list?: number; discount?: number; lead?: number };
const rates = { USD: 1, CLP: fixture.policy.fixedRatesForTest.usdToClpEffective, UF: fixture.policy.fixedRatesForTest.ufToClp };
const baseParams = { internacionPct: 7, arancelPct: 6, margenPct: 5 };
const zeroParams = { internacionPct: 0, arancelPct: 0, margenPct: 0 };

test('Goal Seek deja intacto un objetivo ya alcanzado con margen por bloque', () => {
  const params: QuoteParameters = { ...zeroParams, parameterMode: 'custom_lines',
    lineCustomParams: { '1.0': { margenPct: 20 }, '2.0': { margenPct: 0 } } };
  const setup = structuredClone(params);
  const result = solveGoalSeekParameters([
    { lineNumber: '1.0', partNumber: 'C9300-48P-A', description: '', netCiscoUnit: 100, qty: 1 },
    { lineNumber: '2.0', partNumber: 'C9300-48P-A', description: '', netCiscoUnit: 100, qty: 1 },
  ], 225, 'target_price', params);
  assert.equal(result.alreadyAtTarget, true);
  assert.equal(result.achievedTotal, 225);
  assert.deepEqual(params, setup);
});

before(() => {
  const entries = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  } });
});

after(() => {
  closeCollectionsDb();
});

function workbook(format: Format, sheet: string, rows: (string | number)[][], metadata?: object): ArrayBuffer {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheet);
  if (metadata) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[encodeBase64Utf8(JSON.stringify(metadata))]]), 'sys_metadata');
  }
  return XLSX.write(book, { bookType: format, type: 'array' });
}

function estimateBook(format: Format, lines: ReferenceLine[]): ArrayBuffer {
  return workbook(format, 'Price Estimate', [
    ['Price Estimate'], ['Estimate ID', 'QA20261209001'], ['Deal ID', '92000001'],
    ['Line Number', 'Part Number', 'Smart Account Mandatory', 'Description', 'Service Duration (Months)',
      'Lead Time (Days)', 'Unit List Price', 'Pricing Term', 'Qty', 'Unit Net Price', 'Disc (%)', 'Extended Net Price'],
    ...lines.map((line, index) => [line.line ?? `${index + 1}.0`, line.sku, '', `Producto ${line.sku}`, '',
      line.lead ?? 175, line.list ?? line.net, '', line.qty, line.net, line.discount ?? 0, line.net * line.qty]),
  ]);
}

function preventaRow(line: ReferenceLine): CcwAssembledRow {
  return {
    rowId: 'qa', parentIndex: 0, isParent: true, partNumber: line.sku, quantity: line.qty,
    durationMonths: '', listPrice: '', discountPct: '', initialTerm: '', autoRenewTerm: '',
    billingModel: '', requestedStartDate: '', notes: `Producto ${line.sku}`,
    estimatedUnitListUsd: line.list ?? line.net, clientDiscountPct: line.discount ?? 0,
  };
}

test('API Cisco y Excel conservan los importes de suscripción mensual, prepago y descuento total', async () => {
  const lines = [
    { sku: 'LIC-CW-E', desc: 'Meraki Subscription 12 Months', qty: 2, list: 200, net: 100, extended: 2400 },
    { sku: 'CON-SNT-TEST', desc: 'SmartNet 36 Months | Billing Model: Prepaid', qty: 2, list: 500, net: 300, extended: 600 },
    { sku: 'LIC-QA-ZERO', desc: 'Software License', qty: 1, list: 200, net: 0, extended: 0 },
  ];
  const api = convertCiscoEstimateToProcessedResult({
    id: 'APIQA12345678', name: 'QA', estimateStatus: 'VALID',
    lines: lines.map((data, index) => ({ line: {
      configurationLineReference: { lineId: index + 1, parentLineId: 0 },
      item: { sku: data.sku, description: data.desc }, quantity: { measurement: data.qty },
      financialDetails: { unitListPrice: { amount: data.list }, unitNetPrice: { amount: data.net },
        extendedNetPrice: { amount: data.extended } },
    } })),
  }, { quoterParams: baseParams }).result;
  const amounts = (data: ProcessedEstimateResult) => data.items.map((item) => [item.netCiscoUnit, item.precioVentaExtendido, item.isPeriodicSubscription === true]);
  assert.deepEqual(amounts(api), [[1200, 2526.32, true], [300, 631.58, false], [0, 0, false]]);
  assert.deepEqual(amounts(recalculateEstimateResult(api, baseParams)), amounts(api));
  for (const format of formats) {
    const input = workbook(format, 'Price Estimate', [
      ['Price Estimate'], ['Estimate ID', 'APIQA12345678'], ['Deal ID', '92000001'],
      ['Line Number', 'Part Number', 'Smart Account Mandatory', 'Description', 'Service Duration (Months)',
        'Lead Time (Days)', 'Unit List Price', 'Pricing Term', 'Qty', 'Unit Net Price', 'Disc (%)', 'Extended Net Price'],
      ...lines.map((data, index) => [String(index + 1) + '.0', data.sku, '', data.desc, '', '', data.list, '',
        data.qty, data.net, (1 - data.net / data.list) * 100, data.extended]),
    ]);
    const excel = (await parseEstimateWorkbook(input, baseParams, 'qa.' + extOf(format))).result;
    assert.deepEqual(amounts(excel), amounts(api));
    assert.equal(excel.finalTotalPrice, api.finalTotalPrice);
    assert.equal(excel.originalProductTotal, api.originalProductTotal);
  }
});

async function sheetOf(buffer: ArrayBuffer): Promise<ExcelJS.Worksheet> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as ArrayBuffer);
  return book.worksheets[0];
}

function cloudRecord(result: ProcessedEstimateResult, params: QuoteParameters, id: string): CloudEstimateRecord {
  return {
    dealId: '92000001', estimateId: id, partnerName: 'QA', clientFinalName: 'QA',
    originalFileName: `${id}.xlsx`, createdAt: '2026-12-09T10:00:00.000Z',
    creator: { username: 'qa', fullName: 'QA', email: 'qa@example.invalid', role: 'admin' },
    financialSummary: { totalNetCisco: result.originalProductTotal, totalCotizadoIntcomex: result.finalTotalPrice,
      gananciaIntcomexUsd: 0, margenPct: params.margenPct, currency: 'USD', params },
    headerInfo: { ...result.headerInfo, estimateId: id },
    itemsCount: result.items.length, items: result.items, customOverrideMap: {},
  };
}

async function localRoundTrip(
  result: ProcessedEstimateResult, params: QuoteParameters, id: string,
  overrides?: Record<number, OverrideRuleType>, promos?: Record<number, number>
) {
  const record = cloudRecord(result, params, id);
  const saved = await saveEstimateToCloud({ ...record, customOverrideMap: overrides ?? {}, fastTrackPromoMap: promos }, { isLocalOnly: true });
  assert.equal(saved.syncStatus, 'LOCAL_ONLY');
  assert.ok(saved.id && saved.versionTag);
  const loaded = await loadEstimateVersionDetail(saved.id, saved.versionTag);
  assert.equal(loaded.success, true, loaded.error);
  assert.equal(loaded.data?.totalAmount, result.finalTotalPrice);
  const reopened = reconstructProcessedResultFromCloudRecord({ ...record, items: loaded.data!.items });
  assert.equal(reopened.processedResult.finalTotalPrice, result.finalTotalPrice);
  return { reopened: reopened.processedResult, version: loaded.data! };
}

for (const spec of [control, standard, service]) {
  test(`${spec.id} · importe, Preventa, almacenamiento y ambos Excel`, async () => {
    const line = { sku: spec.sku!, qty: spec.qty!, net: spec.netUnitUsd!, list: spec.listPriceUsd!, discount: spec.discountPct! };
    const params = { internacionPct: spec.internacionPct!, arancelPct: spec.arancelPct!, margenPct: spec.marginPct! };
    const prevention = pricePreventaBom([preventaRow(line)], params, 38, false)[0];
    for (const format of formats) {
      const input = estimateBook(format, [line]);
      const filename = format === 'xlsx' ? 'QA.xlsx' : 'QA.xls';
      const { result } = await parseEstimateWorkbook(input, params, filename);
      const item = result.items[0];
      assert.equal(item.costoInternacion, spec.expected!.internacionUnitUsd);
      assert.equal(item.costoArancel, spec.expected!.arancelUnitUsd ?? 0);
      assert.equal(item.costoTotalUnitario, spec.expected!.costUnitUsd);
      assert.equal(item.precioVentaUnitario, spec.expected!.saleUnitUsd);
      assert.equal(item.precioVentaExtendido, spec.expected!.extendedUsd);
      assert.equal(prevention.precioVentaExtendido, item.precioVentaExtendido);
      if (spec.expected!.saleUnitClpAt960) {
        assert.equal(convertUsdToCurrency(item.precioVentaUnitario, 'CLP', rates), spec.expected!.saleUnitClpAt960);
        assert.equal(convertQuoteLineTotal(item, 'CLP', rates), spec.expected!.saleUnitClpAt960 * line.qty);
        assert.equal(convertQuoteTotal(result, 'UF', rates), 284.544);
      }
      const { modifiedBuffer } = await generateOptimizedWorkbook(input, params, filename, {}, {}, result);
      const exported = await sheetOf(modifiedBuffer);
      assert.equal(exported.getCell('G14').formula, 'ROUND(F14*E14,2)');
      assert.equal(exported.getCell('G14').result, spec.expected!.extendedUsd);
      const { reopened } = await localRoundTrip(result, params, `${spec.id}-${format}`);
      const restoredExcel = await synthesizeOfficialEstimateWorkbook(reopened, params);
      assert.equal((await sheetOf(restoredExcel)).getCell('G14').value, spec.expected!.extendedUsd);
      assert.equal((await parseEstimateWorkbook(restoredExcel, zeroParams, 'restored.xlsx')).result.finalTotalPrice, spec.expected!.extendedUsd);
    }
  });
}

test(`${tariff.id} · arancel sobre el neto y piso`, async () => {
  const params = { internacionPct: tariff.internacionPct!, arancelPct: tariff.arancelPct!, margenPct: tariff.marginPct! };
  for (const format of formats) {
    const line = { sku: tariff.sku!, qty: tariff.qty!, net: tariff.netUnitUsd! };
    const { result } = await parseEstimateWorkbook(estimateBook(format, [line]), params, `tariff.${extOf(format)}`);
    assert.equal(result.items[0].costoArancel, 60);
    assert.equal(result.items[0].costoTotalUnitario, 1130);
    const target = solveGoalSeekParameters(result.items, 5700, 'target_price', params);
    assert.equal(target.newArancelPct, 6);
    assert.ok(target.achievedTotal! >= target.minPossibleTotal!);
    const unreachable = solveGoalSeekParameters(result.items, 5299, 'target_price', params);
    assert.equal(unreachable.success, false);
    assert.equal(unreachable.minPossibleTotal, 5300);
    await localRoundTrip(result, params, `${tariff.id}-${format}`);
  }
});

test(`${limits.id} · rechaza márgenes inválidos en todas las entradas`, async () => {
  const line = { sku: limits.sku!, qty: limits.qty!, net: limits.netUnitUsd! };
  for (const format of formats) {
    for (const subcase of limits.subcases as unknown as MarginSubcase[]) {
      const params = { ...zeroParams, margenPct: subcase.marginPct };
      const importPrice = () => parseEstimateWorkbook(estimateBook(format, [line]), params, `limit.${extOf(format)}`);
      const preventa = () => pricePreventaBom([preventaRow(line)], params, 38, false);
      if (subcase.shouldThrowOrReject) {
        assert.throws(preventa, RangeError);
        await assert.rejects(importPrice, RangeError);
      } else {
        assert.equal(preventa()[0].precioVentaUnitario, subcase.expectedSaleUnitUsd);
        assert.equal((await importPrice()).result.items[0].precioVentaUnitario, subcase.expectedSaleUnitUsd);
      }
    }
  }
  const cost = (margin: number) => calculateLineItemCosts(100, 1, line.sku, '', { ...zeroParams, margenPct: margin });
  assert.throws(() => cost(99.5), RangeError);
  assert.equal(roundQuoteAmount(10.075), 10.08);
  assert.equal(roundQuoteAmount(-1.005), -1.01);
  assert.equal(roundQuoteAmount(0.12345, 'UF'), 0.1235);
  assert.equal(roundQuoteAmount(100.5, 'CLP'), 101);
});

test(`${duplicates.id} / ${parity.id} · identidad, promoción, agrupación y bodega`, async () => {
  const lines = duplicates.lines!.map((line, index) => ({
    line: line.lineId, sku: line.sku, qty: line.qty, net: 100, lead: index === 1 ? 0 : 175,
  }));
  const params: QuoteParameters = { ...baseParams, parameterMode: 'custom_lines', lineCustomParams: {
    '1.0': { margenPct: 8 }, '2.0': { margenPct: 5 },
  } };
  let modern: unknown;
  for (const format of formats) {
    const fname = `duplicate.${extOf(format)}`;
    const input = estimateBook(format, lines);
    const initial = (await parseEstimateWorkbook(input, params, fname)).result;
    const overrides = { [initial.items[0].rowIdx]: 'arancel' as const };
    const promos = { [initial.items[2].rowIdx]: 80 };
    const { result } = await parseEstimateWorkbook(input, params, fname, overrides, promos);
    assert.deepEqual(result.items.map((item) => [item.lineNumber, item.effectiveMargenPct, item.isFastTrackPromo]),
      [['1.0', 8, false], ['1.1', 8, false], ['2.0', 5, true]]);
    assert.equal(result.items[1].inheritedFromMotherLine, '1.0');
    assert.equal(result.items[0].llevaArancel, true);
    assert.equal(result.items[2].llevaArancel, false);
    assert.deepEqual(result.items.map((item) => item.precioVentaExtendido), [245.66, 217.4, 360.44]);
    const { reopened, version } = await localRoundTrip(result, params, `${duplicates.id}-${format}`, overrides, promos);
    assert.deepEqual(version.customOverrideMap, overrides);
    assert.deepEqual(version.fastTrackPromoMap, promos);
    assert.deepEqual(reopened.items.map((item) => item.originalLeadTimeDays), [175, 0, 175]);
    if (modern) assert.deepEqual(result.items, modern);
    modern = result.items;
    const { modifiedBuffer } = await generateOptimizedWorkbook(input, params, fname, overrides, promos, result, { groupByLine: true });
    const exported = await sheetOf(modifiedBuffer);
    const exportedSkus: string[] = [];
    exported.eachRow((row) => {
      if (!lines.some((line) => line.sku === row.getCell(2).value)) return;
      exportedSkus.push(row.getCell(2).value as string);
      assert.equal(row.getCell(7).formula, `ROUND(F${row.number}*E${row.number},2)`);
    });
    assert.deepEqual(exportedSkus, lines.map((line) => line.sku));
    const roundTrip = (await parseEstimateWorkbook(modifiedBuffer, baseParams, 'grouped.xlsx')).result;
    assert.deepEqual(roundTrip.items.filter((item) => !item.isInfoRow).map((item) => [item.lineNumber, item.precioVentaExtendido, item.originalLeadTimeDays]),
      [['1.0', 245.66, 175], ['1.1', 217.4, 0], ['2.0', 360.44, 175]]);
    const mixed = await sheetOf(await generateErpTemplateWorkbook(reopened.items));
    const digital = await sheetOf(await generateErpTemplateWorkbook(reopened.items.filter((item) => item.isIntangible)));
    assert.equal(mixed.getCell('D2').value, 'E1');
    assert.equal(digital.getCell('D2').value, 'ED');
  }
});

test(`${history.id} · histórico USD 16 y nueva versión USD 17`, async () => {
  for (const format of formats) {
    const filename = `${history.id}-${format}.${extOf(format)}`;
    const params = { ...zeroParams, internacionPct: 10 };
    const input = workbook(format, 'Price Estimate', [
      ['Price Estimate'], ['Line Number', 'Part Number', 'Description', 'Estimated Lead Time (Weeks)', 'Qty', 'Unit Net Price', 'Extended Net Price'],
      ['1.0', control.sku!, 'Equipo histórico', '27 semanas a pedido', 100, 0.16, 16],
      ['', 'Price Total:', '', '', '', '', 16],
    ], { token: 'cisco-ca-v2', platano: 0, uva: 10, naranja: 0,
      huerto: [{ line: '1.0', manzana: 0.15, pera: 0.15, cereza: 0, limon: 175 }] });
    const historical = (await parseEstimateWorkbook(input, baseParams, filename)).result;
    assert.equal(historical.finalTotalPrice, 16);
    assert.equal(historical.preserveSavedPrices, true);
    const original = cloudRecord(historical, params, `${history.id}-${format}`);
    const docId = buildEstimateDocId(original.estimateId, original.dealId, original.originalFileName);
    const detail: EstimateVersionDetail = { estimateId: original.estimateId, versionTag: 'v0_RAW', versionNumber: 0,
      type: 'ORIGINAL_RAW', totalAmount: 16, netCiscoTotal: 15, marginPct: 0, itemsCount: 1,
      createdAt: original.createdAt, items: original.items };
    putLocalEstimateVersionDetail(docId, 'v0_RAW', detail);
    const v0 = await loadEstimateVersionDetail(docId, 'v0_RAW');
    assert.equal(v0.data?.totalAmount, 16);
    const reopened = reconstructProcessedResultFromCloudRecord({ ...original, activeVersion: 0, items: v0.data!.items }).processedResult;
    const historicalExport = await sheetOf(await synthesizeOfficialEstimateWorkbook(reopened, params));
    assert.equal(historicalExport.getCell('G14').value, 16);
    assert.equal(historicalExport.getCell('G15').value, 16);
    const recalc = recalculateEstimateResult(reopened, params);
    assert.equal(recalc.finalTotalPrice, 17);
    assert.equal(recalc.preserveSavedPrices, false);
    const saved = await saveEstimateToCloud({ ...cloudRecord(recalc, params, original.estimateId), activeVersion: 2 },
      { isLocalOnly: true, preservePreviousVersions: true });
    assert.equal(saved.versionTag, 'v2');
    assert.equal((await loadEstimateVersionDetail(docId, 'v2')).data?.totalAmount, 17);
    assert.deepEqual((await loadEstimateVersionDetail(docId, 'v0_RAW')).data, v0.data);
  }
});

test(`${dsv.id} · J/K, 48 columnas y decisión del usuario`, async () => {
  for (const format of formats) {
    const combinations = dsv.matrix!.termsMonths.flatMap((months) => dsv.matrix!.discountsPct.map((discount) => ({ months, discount })));
    const rows = combinations.map(({ months, discount }, index) => ['92000001', 'QA', 'QA', `${index + 1}.0`, 'CON-SNT-QA', 1,
      months, 120, discount, 0, 'SNTC']);
    const bom = await parseRawDealBom(workbook(format, 'Deal BOM', [
      ['AUTHORIZATION NUMBER', 'RESELLER NAME', 'ENDUSER NAME', 'LINE#', 'CISCO SKU', 'QUANTITY', 'DURATION(Months)',
        'LIST_PRICE', 'DISTI DISCOUNT', 'DURATION NET PRICE', 'DESCRIPTION'],
      ...rows, ['92000001', 'QA', 'QA', '7.0', 'C9300-24T', 1, 0, 0, 0, 0, 'Excluido'],
      ['92000001', 'QA', 'QA', '8.0', 'CON-SNT-QA', 1, 18, 120, 1, 160, 'SNTC con precio oficial'],
    ]), '92000001_QA.xls');
    const summary = transformRawBomToDsv(bom, { so: '123456789', po: '123456', dealId: '92000001', partnerId: 'XCL001', endCustomerAddress: 'QA' });
    assert.equal(summary.validDsvItems, 7);
    assert.equal(summary.discardedZeroItems, 1);
    // Col J (reportedProductUnitPrice) conserva el descuento oficial Intcomex (37% para <36m -> 120 * 0.63 = 75.6);
    // Col K (reportedNetPrice) aplica la anualización por plazo (18m/30m) y descuento explícito (0%, 0.5%, 1%)
    assert.deepEqual(summary.rows.slice(0, 6).map((row) => [row.reportedProductUnitPrice, row.reportedNetPrice]),
      [[75.6, 180], [75.6, 179.1], [75.6, 178.2], [75.6, 300], [75.6, 298.5], [75.6, 297]]);
    const resolved = summary.rows[6];
    assert.equal(resolved.reportedNetPrice, 160);
    assert.equal(resolved.discrepancy?.calculatedPrice, 178.2);
    resolved.reportedNetPrice = resolved.discrepancy!.calculatedPrice;
    const sheet = await sheetOf((await generateCleanDsvWorkbook(summary.rows)).buffer);
    assert.equal(sheet.columnCount, dsv.matrix!.expectedColumnCount);
    assert.equal(sheet.getCell('K8').value, 178.2);
  }
});

test(`${ccwr.id} · importes del contrato y ajuste manual sin anualizar de nuevo`, () => {
  for (const format of formats) {
    const ccwrSubcases = ccwr.subcases as unknown as CcwrSubcase[];
    const quote = parseCcwrWorkbook(workbook(format, 'CCW-R', [
      ['Quote Number', '920000010'], ['Quote Name', 'QA 36 meses'], ['Buy Method', 'Distribution'],
      ['Product Number', 'Product Description', 'PAK/Serial Number', 'Service Level Description',
        'SKU', 'Quantity', 'Unit List Price', 'Extended Net Price', 'Start Date', 'End Date'],
      ...ccwrSubcases.map((subcase, index) => ['C9300-24T', subcase.billingModel, `QA${index}`, 'SNTC',
        'CON-SNT-QA', 2, 1000, index === 0 ? 360 : 300, '01-Jan-2027', '31-Dec-2029']),
    ]), `ccwr.${extOf(format)}`);
    const [monthly, prepaid] = quote.items;
    assert.equal(monthly.extendedNetPrice, 360);
    assert.equal(prepaid.extendedNetPrice, 300);
    assert.match(monthly.startDate, /2027/);
    assert.match(prepaid.endDate, /2029/);
    const result = recalculateCcwrQuote([
      { ...monthly, durationMonths: ccwrSubcases[0].termMonths },
      { ...prepaid, durationMonths: ccwrSubcases[1].termMonths, overrideRule: 'equipo' },
    ], { ...DEFAULT_CCWR_PARAMS, internacionPct: 7 });
    assert.deepEqual(result.calculatedItems.map((item) => item.durationMonths), [36, 36]);
    // monthly sin overrideRule es servicio intangible (0% internación -> round(180/0.95)*2 = 189.47*2 = 378.94); prepaid con overrideRule='equipo' aplica 7% -> 337.90
    assert.deepEqual(result.calculatedItems.map((item) => item.precioVentaExtendido), [378.94, 337.9]);
  }
});
