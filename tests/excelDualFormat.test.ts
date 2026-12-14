import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { detectCiscoFileType } from '../src/core/fileTypeDetector';
import { generateOptimizedWorkbook, parseEstimateWorkbook } from '../src/core/excelEngine';
import { parseRawDealBom } from '../src/modules/dsv/dsvBomParser';
import { parseCcwrWorkbook } from '../src/modules/ccwrQuote/ccwrParser';

const reference = JSON.parse(readFileSync(new URL('./fixtures/excel-compatibility.json', import.meta.url), 'utf8'));
const { params, estimateId, dealId, sku, qty, list, net, expectedUnit, expectedTotal } = reference;

function workbookWithRows(name: string, rows: (string | number)[][]): XLSX.WorkBook {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return book;
}

const deal = workbookWithRows('Deal BOM', [
  ['AUTHORIZATION NUMBER', 'RESELLER NAME', 'ENDUSER NAME', 'LINE#', 'CISCO SKU',
    'QUANTITY', 'LIST_PRICE', 'UNIT NET PRICE', 'DISTI DISCOUNT'],
  [dealId, 'QA Partner', 'QA Client', '1.0', sku, qty, list, net, 50],
]);
const ccwr = workbookWithRows('CCW-R', [
  ['Quote Number', '920000010'],
  ['Quote Name', 'QA Servicios'],
  ['Buy Method', 'Distribution'],
  ['Deal ID', dealId],
  ['Product Number', 'Product Description', 'PAK/Serial Number', 'Service Level Description',
    'SKU', 'Quantity', 'Unit List Price', 'Extended Net Price'],
  [sku, 'Equipo QA', 'SERIE-QA', 'QA', 'CON-SNT-C920024E', qty, list, net * qty],
]);

let modernBOM: Awaited<ReturnType<typeof parseRawDealBom>> | undefined;
let modernCCWR: ReturnType<typeof parseCcwrWorkbook> | undefined;
for (const [extension, bookType, fixture] of [
  ['xlsx', 'xlsx', 'phase1-estimate.xlsx'],
  ['xls', 'biff8', 'phase1-estimate.xls'],
  ['xls', 'xlml', 'phase1-estimate-xml.xls'],
] as const) {
  const toBytes = (book: XLSX.WorkBook): ArrayBuffer => XLSX.write(book, { bookType, type: 'array' });
  const filename = `QA_Partner_Cliente_${estimateId}.${extension}`;
  const buffer = Uint8Array.from(readFileSync(new URL(`./fixtures/${fixture}`, import.meta.url))).buffer;
  assert.equal(detectCiscoFileType(buffer).fileType, 'ccw_estimate');
  const { result } = await parseEstimateWorkbook(buffer, params, filename);
  assert.deepEqual(result.items.map((row) => [
    row.partNumber, row.qty, row.originalLeadTimeDays, row.precioVentaUnitario, row.precioVentaExtendido,
  ]), [[sku, qty, 175, expectedUnit, expectedTotal]]);
  assert.equal(result.finalTotalPrice, expectedTotal);
  const { modifiedBuffer } = await generateOptimizedWorkbook(buffer, params, filename, {}, {}, result);
  const exported = new ExcelJS.Workbook();
  await exported.xlsx.load(modifiedBuffer as ArrayBuffer);
  const metadataCell = exported.getWorksheet('Referencia QA')?.getCell('D1');
  if (bookType === 'biff8') {
    // SheetJS writes the cached value without the expression when generating BIFF8 fixtures.
    assert.equal(metadataCell?.value, 6);
  } else {
    assert.equal(metadataCell?.formula, 'B1*C1');
    assert.equal(metadataCell?.result, 6);
  }
  assert.equal(metadataCell?.numFmt, '#,##0.000');
  const reopened = await parseEstimateWorkbook(modifiedBuffer, params, 'QA-reopened.xlsx');
  assert.equal(reopened.result.finalTotalPrice, expectedTotal);

  const dealBom = await parseRawDealBom(toBytes(deal), `${dealId}_QA.${extension}`);
  assert.equal(dealBom.items.length, 1);
  assert.equal(dealBom.items[0].partNumber, sku);
  if (modernBOM) assert.deepEqual(dealBom, { ...modernBOM, fileName: dealBom.fileName });
  modernBOM = dealBom;

  const quote = parseCcwrWorkbook(toBytes(ccwr), `QA-CCWR.${extension}`);
  assert.equal(quote.headerInfo.quoteNumber, '920000010');
  assert.equal(quote.items.length, 1);
  if (modernCCWR) {
    assert.deepEqual(quote.headerInfo, modernCCWR.headerInfo);
    assert.deepEqual(quote.items.map(({ id, ...item }) => item), modernCCWR.items.map(({ id, ...item }) => item));
  }
  modernCCWR = quote;
  console.log(`.${extension} (${bookType}) · Estimate USD ${result.finalTotalPrice.toFixed(2)} · DSV y CCW-R con una línea`);
}
