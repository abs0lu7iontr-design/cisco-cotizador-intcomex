import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, test } from 'node:test';
import * as XLSX from 'xlsx';
import { generateOptimizedWorkbook, parseEstimateWorkbook } from '../src/core/excelEngine';
import { reconstructProcessedResultFromCloudRecord } from '../src/core/storePersistence';
import {
  packEstimateDetail,
  unpackEstimateDetail,
  validEstimateManifest,
} from '../src/modules/cloud/estimateDetailBlocks';
import {
  compareEstimateRecordsDeterministic,
  paginateAndFilterEstimates,
  type EstimatePaginationCursor,
} from '../src/modules/cloud/firestoreService';
import type { CloudEstimateRecord } from '../src/modules/cloud/types';
import { closeCollectionsDb } from '../src/modules/storage/indexedDbCollectionStore';

after(() => {
  closeCollectionsDb();
});

function build200LineBomBuffer(bookType: 'xlsx' | 'biff8'): ArrayBuffer {
  const rows: (string | number)[][] = [
    ['Price Estimate'],
    ['Estimate ID', 'PERF2026120901'],
    ['Deal ID', '95000001'],
    [
      'Line Number',
      'Part Number',
      'Smart Account Mandatory',
      'Description',
      'Service Duration (Months)',
      'Lead Time (Days)',
      'Unit List Price',
      'Pricing Term',
      'Qty',
      'Unit Net Price',
      'Disc (%)',
      'Extended Net Price',
    ],
  ];

  for (let i = 1; i <= 200; i++) {
    const isIntangible = i % 3 === 0;
    const sku = isIntangible ? `CON-SNT-C9200L${i}` : `C9200L-24P-4G-E`;
    const list = isIntangible ? 250 : 1850;
    const net = isIntangible ? 125 : 925;
    rows.push([
      `${i}.0`,
      sku,
      '',
      isIntangible ? `SNTC 8X5XNBD Line ${i}` : `Catalyst 9200L Switch Line ${i}`,
      isIntangible ? '36' : '',
      isIntangible ? 0 : 175,
      list,
      '',
      2,
      net,
      50,
      net * 2,
    ]);
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Price Estimate');
  return XLSX.write(wb, { bookType, type: 'array' });
}

test('Phase 5 · Benchmark y paridad dual .xlsx vs .xls sobre BOM de 200 líneas', async () => {
  const params = { internacionPct: 7, arancelPct: 6, margenPct: 5 };
  const xlsxBuf = build200LineBomBuffer('xlsx');
  const xlsBuf = build200LineBomBuffer('biff8');

  const t0Xlsx = performance.now();
  const parsedXlsx = await parseEstimateWorkbook(xlsxBuf, params, 'bench_200.xlsx');
  const parseXlsxMs = performance.now() - t0Xlsx;

  const t0Xls = performance.now();
  const parsedXls = await parseEstimateWorkbook(xlsBuf, params, 'bench_200.xls');
  const parseXlsMs = performance.now() - t0Xls;

  assert.equal(parsedXlsx.result.items.length, 200);
  assert.equal(parsedXls.result.items.length, 200);
  assert.equal(parsedXlsx.result.finalTotalPrice, parsedXls.result.finalTotalPrice);
  assert.deepEqual(
    parsedXlsx.result.items.map((it) => [it.lineNumber, it.partNumber, it.precioVentaExtendido]),
    parsedXls.result.items.map((it) => [it.lineNumber, it.partNumber, it.precioVentaExtendido])
  );

  const t1Xlsx = performance.now();
  const outXlsx = await generateOptimizedWorkbook(xlsxBuf, params, 'bench_200.xlsx', {}, {}, parsedXlsx.result);
  const exportXlsxMs = performance.now() - t1Xlsx;

  const t1Xls = performance.now();
  const outXls = await generateOptimizedWorkbook(xlsBuf, params, 'bench_200.xls', {}, {}, parsedXls.result);
  const exportXlsMs = performance.now() - t1Xls;

  assert.ok(outXlsx.modifiedBuffer.byteLength > 5000);
  assert.ok(outXls.modifiedBuffer.byteLength > 5000);
  console.log(
    `📊 Benchmark 200 líneas · .xlsx parse=${parseXlsxMs.toFixed(1)}ms export=${exportXlsxMs.toFixed(1)}ms | .xls parse=${parseXlsMs.toFixed(1)}ms export=${exportXlsMs.toFixed(1)}ms | Total=$${parsedXlsx.result.finalTotalPrice}`
  );
});

test('Phase 5 · Paginación por cursor determinista con timestamps idénticos y borrado en frontera', () => {
  const tiedTimestamp = '2026-12-08T15:00:00.000Z';
  const records: CloudEstimateRecord[] = [];
  for (let i = 0; i < 35; i++) {
    const id = `est_${String(i).padStart(3, '0')}`;
    const createdAt =
      i >= 10 && i < 25
        ? tiedTimestamp
        : new Date(Date.UTC(2026, 11, 1 + i, 12, 0, 0)).toISOString();
    records.push({
      id,
      dealId: `D-${i}`,
      estimateId: `E-${i}`,
      partnerName: 'Partner QA',
      clientFinalName: 'Cliente QA',
      originalFileName: `${id}.xlsx`,
      createdAt,
      creator: { username: 'mskill', fullName: 'Mauricio', email: 'm@example.invalid', role: 'admin' },
      financialSummary: {
        totalNetCisco: 100,
        totalCotizadoIntcomex: 120,
        gananciaIntcomexUsd: 10,
        margenPct: 5,
        currency: 'USD',
        params: { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      },
      headerInfo: {
        customerName: 'Cliente QA',
        companyName: 'Partner QA',
        address: '',
        city: 'Santiago',
        country: 'Chile',
        phone: '',
        estimateId: `E-${i}`,
        dealId: `D-${i}`,
        priceList: 'GPL',
        date: '2026-12-08',
      },
      itemsCount: 0,
      items: [],
      customOverrideMap: {},
    });
  }

  // Recorrer todas las páginas con pageSize=6 sin duplicados ni saltos pese a 15 fechas empatadas
  const visitedIds: string[] = [];
  let cursor: EstimatePaginationCursor | null = null;
  let pages = 0;
  while (true) {
    const page = paginateAndFilterEstimates(records, { pageSize: 6, cursor });
    pages++;
    visitedIds.push(...page.items.map((r) => r.id!));
    if (!page.hasMore) break;
    cursor = page.nextCursor;
    assert.ok(pages < 20, 'Paginación por cursor entró en bucle infinito');
  }

  assert.equal(visitedIds.length, 35);
  assert.equal(new Set(visitedIds).size, 35);
  const expectedOrder = [...records].sort(compareEstimateRecordsDeterministic).map((r) => r.id!);
  assert.deepEqual(visitedIds, expectedOrder);

  // Simular eliminación del documento exacto del cursor entre página 2 y página 3 (dentro del bloque de fechas empatadas)
  const page1 = paginateAndFilterEstimates(records, { pageSize: 12 });
  assert.ok(page1.nextCursor);
  const remainingWithoutCursorDoc = records.filter((r) => r.id !== page1.nextCursor!.id);
  const page2AfterDelete = paginateAndFilterEstimates(remainingWithoutCursorDoc, {
    pageSize: 12,
    cursor: page1.nextCursor,
  });
  for (const item of page2AfterDelete.items) {
    assert.ok(
      !page1.items.some((prev) => prev.id === item.id),
      `El registro ${item.id} no debe repetirse al avanzar el cursor tras borrar el documento frontera`
    );
  }
});

test('Phase 5 · Retrocompatibilidad, recuperación tras interrupción y reversión segura (bloques + histórico)', async () => {
  const sampleItems = Array.from({ length: 12 }, (_, idx) => ({
    rowIdx: 19 + idx,
    lineNumber: `${idx + 1}.0`,
    partNumber: `C9300-24T`,
    description: `Switch ${idx + 1}`,
    qty: 100,
    unitListPrice: 0.15,
    netCiscoUnit: 0.15,
    discPct: 0,
    isIntangible: false,
    llevaArancel: false,
    costoInternacion: 0.01,
    costoArancel: 0,
    costoTotalUnitario: 0.16,
    precioVentaUnitario: 0.16,
    precioVentaExtendido: 16,
    originalLeadTimeDays: 175,
    transformedLeadTime: '27 semanas a pedido',
  }));

  const packed = await packEstimateDetail(
    { items: sampleItems, customOverrideMap: { 19: 'equipo' }, fastTrackPromoMap: { 20: 0.14 } },
    'op-phase5-compat'
  );
  assert.equal(validEstimateManifest(packed.manifest), true);

  // Interrupción a mitad de subida (bloque faltante) -> debe fallar verificación de integridad
  await assert.rejects(
    () => unpackEstimateDetail(packed.manifest, [null]),
    /no tiene todos los bloques/
  );

  // Recuperación íntegra con todos los bloques -> preserva orden, overrides, promos e importes históricos
  const restored = await unpackEstimateDetail(packed.manifest, packed.blocks);
  assert.equal(restored.items.length, 12);
  assert.equal(restored.customOverrideMap?.[19], 'equipo');
  assert.equal(restored.fastTrackPromoMap?.[20], 0.14);

  // Retrocompatibilidad al abrir versión histórica v0_RAW (USD 16.00) -> no muta importes
  const legacyCloud: CloudEstimateRecord = {
    id: 'est_legacy_v0',
    dealId: '92000001',
    estimateId: 'LEGACY-V0',
    partnerName: 'Partner Histórico',
    clientFinalName: 'Cliente Histórico',
    originalFileName: 'LEGACY-V0.xlsx',
    createdAt: '2026-01-15T10:00:00.000Z',
    activeVersion: 0,
    currentAmount: 192,
    creator: { username: 'mskill', fullName: 'Mauricio', email: 'm@example.invalid', role: 'admin' },
    financialSummary: {
      totalNetCisco: 180,
      totalCotizadoIntcomex: 192,
      gananciaIntcomexUsd: 0,
      margenPct: 0,
      currency: 'USD',
      params: { internacionPct: 10, arancelPct: 0, margenPct: 0 },
    },
    headerInfo: {
      customerName: 'Cliente Histórico',
      companyName: 'Partner Histórico',
      address: '',
      city: 'Santiago',
      country: 'Chile',
      phone: '',
      estimateId: 'LEGACY-V0',
      dealId: '92000001',
      priceList: 'GPL',
      date: '2026-01-15',
    },
    itemsCount: restored.items.length,
    items: restored.items,
    customOverrideMap: restored.customOverrideMap ?? {},
  };
  const { processedResult } = reconstructProcessedResultFromCloudRecord(legacyCloud);
  assert.equal(processedResult.preserveSavedPrices, true);
  assert.equal(processedResult.finalTotalPrice, 192);
  assert.equal(processedResult.items[0].precioVentaExtendido, 16);
});

test('Phase 5 · Configuración dinámica Supabase en Desktop preservada', () => {
  const dbManagerPath = path.resolve(process.cwd(), 'desktop_app', 'db_manager.py');
  const source = fs.readFileSync(dbManagerPath, 'utf8');
  assert.ok(source.includes('SUPABASE_URL'), 'db_manager.py debe conservar soporte configurable SUPABASE_URL');
  assert.ok(source.includes('SUPABASE_KEY'), 'db_manager.py debe conservar soporte configurable SUPABASE_KEY');
  assert.ok(source.includes('from supabase import create_client'), 'db_manager.py debe mantener conector Supabase opcional');
});
