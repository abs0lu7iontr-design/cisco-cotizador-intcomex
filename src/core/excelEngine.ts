// ============================================================================
// CISCO AUTOMATED v2.1 - ULTRA-FAST & ACCURATE EXCEL ENGINE
// ============================================================================

import ExcelJS from 'exceljs';
import {
  EstimateHeaderInfo,
  EstimateLineItem,
  ProcessedEstimateResult,
  QuoteParameters,
  OverrideRuleType,
  PricingParameterMode,
  LineParametersMap,
} from './types';
import {
  calculateLineItemCosts,
  assertCommercialMargin,
  isValidCommercialMargin,
  roundQuoteAmount,
  calculateMerakiLicenseCosts,
  extractInitialTermMonths,
  isInformationalRow,
  formatLeadTime,
  resolveEstimateItemsLeadTimes,
  isMainLineItem,
  isCloudSubscriptionSku,
  safeParseFloat,
  normalizeOverrideRule,
  roundFinancial,
  checkIsIntangible,
  checkLlevaArancel,
  estimateHasMainHardware,
  getMotherLineKey,
  normalizeCcwLineNumber,
  isCiscoServiceItem,
} from './calculations';
import { INTCOMEX_LOGO_RAW_BASE64 } from '../lib/intcomexLogoBase64';
import { sanitizeExcelText } from '../utils/exportSanitizers';
import { detectCiscoFileType } from './fileTypeDetector';
import { generateQuotationFileName, isPureLicensingQuote, resolveEffectiveQuoteRates } from './exportUtils';
import {
  parseEstimateWithHierarchy,
  ProcessedEstimateLine,
  EstimateExportGroupingOptions,
} from '../modules/estimate';

export type { EstimateExportGroupingOptions };

const CISCO_ESTIMATE_LEGAL_NOTICE =
  'Price Estimate for planning and information purposes only and is not a binding offer from Cisco.';

async function loadEstimateWorkbook(buffer: ArrayBuffer, _fileName: string): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const bytes = new Uint8Array(buffer);
  const isOpenXml = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  let source = buffer;
  if (!isOpenXml) {
    const { read, write } = await import('xlsx');
    const legacy = read(bytes, {
      type: 'array',
      cellFormula: true,
      cellNF: true,
      cellStyles: true,
    });
    source = write(legacy, { bookType: 'xlsx', type: 'array', cellStyles: true });
  }
  const loadPayload = typeof Buffer !== 'undefined' && !(source instanceof Buffer)
    ? Buffer.from(source)
    : source;
  await workbook.xlsx.load(loadPayload as Parameters<typeof workbook.xlsx.load>[0]);
  return workbook;
}

const isLegalDisclaimerText = (val: string): boolean =>
  /price estimate for planning and information purposes only|not a binding offer from cisco/i.test(val);

const stripLegalDisclaimerText = (val: string): string =>
  val
    .replace(
      /,?\s*Price Estimate for planning and information purposes only and is not a binding offer from Cisco\.?/gi,
      ''
    )
    .replace(/,?\s*is not a binding offer from Cisco\.?/gi, '')
    .trim()
    .replace(/^,+\s*|\s*,+$/g, '')
    .trim();

const isPhoneLineText = (val: string): boolean =>
  /^(?:ph\s*no\s*:|tel\s*:|phone\s*:|tlf\s*:)/i.test(val.trim());

const isDateLineText = (val: string): boolean =>
  /^(?:date|fecha|created_date)\s*:/i.test(val.trim());

const looksLikeStreetAddressText = (val: string): boolean =>
  /\b(?:rosario\s+norte|piso\s+\d+|av\.?\s+|avenida\s+|calle\s+|pasaje\s+)\b/i.test(val) ||
  /,\s*santiago(?:\s*,|\s*$)/i.test(val);

/**
 * Normaliza y sanea `EstimateHeaderInfo` tanto al parsear archivos CCW/re-importados
 * como antes de generar la hoja Excel, evitando que filas desplazadas (ej. Row 7 aviso legal
 * o Row 8 Date:) terminen concatenadas dentro de `A3`, `A4` o `A5`.
 */
export function normalizeEstimateHeaderInfo(raw: EstimateHeaderInfo): EstimateHeaderInfo {
  let customerName = stripLegalDisclaimerText(String(raw.customerName || '').trim());
  let companyName = stripLegalDisclaimerText(String(raw.companyName || '').trim());
  let address = stripLegalDisclaimerText(String(raw.address || '').trim());
  let city = stripLegalDisclaimerText(String(raw.city || '').trim());
  let country = stripLegalDisclaimerText(String(raw.country || '').trim());
  let phone = stripLegalDisclaimerText(String(raw.phone || '').trim());
  let date = stripLegalDisclaimerText(String(raw.date || '').trim());

  // 1. Rescatar Date: si quedó atrapado en `phone` o `address`
  if (isDateLineText(phone)) {
    if (!date || date === '09-Aug-2026') {
      date = phone;
    }
    phone = '';
  }
  if (isDateLineText(address)) {
    if (!date || date === '09-Aug-2026') {
      date = address;
    }
    address = '';
  }

  // 2. Rescatar `Ph no:...` si quedó atrapado dentro de `address` (ej. formato compacto re-importado)
  if (isPhoneLineText(address)) {
    const addrParts = address.split(',').map((s) => s.trim()).filter(Boolean);
    const phonePart = addrParts.find((p) => isPhoneLineText(p)) || address;
    if (!phone) {
      phone = phonePart;
    }
    const nonPhoneParts = addrParts.filter((p) => !isPhoneLineText(p));
    if (nonPhoneParts.length > 0 && !city) {
      city = nonPhoneParts.join(', ');
    }
    address = '';
  }

  // 3. Separar `customerName` si venía combinado con `|` desde A3 (ej. "Mauricio Skill | INTCOMEX CHILE SA | ...")
  if (customerName.includes('|')) {
    const pipeParts = customerName.split('|').map((p) => p.trim()).filter(Boolean);
    customerName = pipeParts[0] || '';
    if (pipeParts.length >= 2) {
      if (companyName && looksLikeStreetAddressText(companyName) && !address) {
        address = companyName;
      }
      if (!companyName || looksLikeStreetAddressText(companyName) || pipeParts[1].toLowerCase() === companyName.toLowerCase()) {
        companyName = pipeParts[1];
      } else if (pipeParts.length >= 3 && !address) {
        address = pipeParts.slice(2).join(', ');
      }
    }
    if (pipeParts.length >= 3 && !address) {
      const rest = pipeParts.slice(2).join(', ');
      if (looksLikeStreetAddressText(rest)) {
        address = rest;
      }
    }
  }

  // 4. Si `companyName` contiene en realidad la dirección de calle (y customerName quedó solo o igual), moverla a `address`
  if (looksLikeStreetAddressText(companyName)) {
    if (!address) {
      address = companyName;
    }
    companyName = customerName ? 'INTCOMEX CHILE SA' : '';
  }

  // 5. Evitar duplicación entre `address`, `city` y `country` cuando `address` ya incluye ciudad/país
  if (isLegalDisclaimerText(city)) city = '';
  if (isLegalDisclaimerText(country)) country = '';
  if (address) {
    const addrLower = address.toLowerCase();
    const cleanCityCheck = city.replace(/,?\s*0-0/g, '').trim().toLowerCase();
    if (cleanCityCheck && addrLower.includes(cleanCityCheck)) {
      city = '';
    }
    if (country && addrLower.includes(country.toLowerCase())) {
      country = '';
    }
  }

  // 6. Fallback limpio si la dirección/teléfono de Intcomex quedaron vacíos tras limpiar campos desplazados
  if (!address && !city && !country && companyName.toUpperCase().includes('INTCOMEX')) {
    address = 'ROSARIO NORTE 615, PISO 6';
    city = 'SANTIAGO';
    country = 'CHILE';
  }
  if (!phone && companyName.toUpperCase().includes('INTCOMEX')) {
    phone = 'Ph no:+56 223637100';
  }

  return {
    ...raw,
    customerName: customerName || 'Mauricio Skill',
    companyName: companyName || 'INTCOMEX CHILE SA',
    address,
    city,
    country,
    phone,
    estimateId: String(raw.estimateId || '011682708571Z').trim(),
    dealId: String(raw.dealId || 'NA').trim(),
    priceList: String(raw.priceList || 'Global Price List Latin America Availability (USD)').trim(),
    date: date || '09-Aug-2026',
  };
}

function getCellString(cell: ExcelJS.Cell | null | undefined): string {
  if (!cell || cell.value === null || cell.value === undefined) return '';
  if (typeof cell.value === 'object') {
    if ('richText' in cell.value && Array.isArray((cell.value as any).richText)) {
      return (cell.value as any).richText.map((t: any) => t.text || '').join('').trim();
    }
    if ('text' in cell.value) {
      return String((cell.value as any).text ?? '').trim();
    }
    if ('result' in cell.value) {
      return String((cell.value as any).result ?? '').trim();
    }
  }
  return String(cell.value).trim();
}

function parseNumericValue(val: any): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (typeof val === 'object' && 'result' in val) {
    return parseNumericValue(val.result);
  }
  return safeParseFloat(val);
}

function safeUnmerge(worksheet: ExcelJS.Worksheet, range: string): void {
  try {
    worksheet.unMergeCells(range);
  } catch {
    // Suppress if not merged
  }
}

/**
 * Codifica una cadena UTF-8 en Base64 de forma robusta y sin usar escape/unescape obsoletos.
 */
export function encodeBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf-8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Decodifica una cadena Base64 a UTF-8 de forma robusta y sin usar escape/unescape obsoletos.
 */
export function decodeBase64Utf8(base64Str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(base64Str, 'base64').toString('utf-8');
  }
  const binary = atob(base64Str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToUint8(base64Str: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64Str, 'base64'));
  }
  const binary = atob(base64Str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Comprime `sys_metadata` con Gzip nativo (`CompressionStream`) cuando reduce tamaño respecto a Base64 plano.
 */
async function encodeSysMetadataPayload(jsonStr: string): Promise<string> {
  const plainB64 = encodeBase64Utf8(jsonStr);
  if (typeof CompressionStream === 'undefined' || plainB64.length < 4096) {
    return plainB64;
  }
  try {
    const cs = new CompressionStream('gzip');
    // Iniciar lectura de cs.readable ANTES de escribir en writable para evitar deadlock por backpressure en Chromium
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    const [compressedBuf] = await Promise.all([
      readPromise,
      writer.write(new TextEncoder().encode(jsonStr)).then(() => writer.close()),
    ]);
    const gzPayload = `gz:${uint8ToBase64(new Uint8Array(compressedBuf))}`;
    return gzPayload.length < plainB64.length ? gzPayload : plainB64;
  } catch {
    return plainB64;
  }
}

/**
 * Decodifica `sys_metadata` soportando tanto payload comprimido `gz:` como Base64 UTF-8 clásico.
 */
async function decodeSysMetadataPayload(rawCell: string): Promise<string> {
  if (rawCell.startsWith('gz:') && typeof DecompressionStream !== 'undefined') {
    try {
      const compressedBytes = base64ToUint8(rawCell.slice(3));
      const ds = new DecompressionStream('gzip');
      // Iniciar lectura de ds.readable ANTES de escribir en writable para evitar deadlock por backpressure en Chromium
      const readPromise = new Response(ds.readable).arrayBuffer();
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(compressedBytes.byteLength);
      copy.set(compressedBytes);
      const [decompressedBuf] = await Promise.all([
        readPromise,
        writer.write(copy).then(() => writer.close()),
      ]);
      return new TextDecoder().decode(decompressedBuf);
    } catch {
      // Fallback en caso de formato inesperado
    }
  }
  try {
    return decodeBase64Utf8(rawCell);
  } catch {
    return typeof atob !== 'undefined'
      ? decodeURIComponent(escape(atob(rawCell)))
      : Buffer.from(rawCell, 'base64').toString('utf-8');
  }
}

export function sanitizeWorkbookForExport(workbook: ExcelJS.Workbook): void {
  try {
    if (typeof (workbook as any).clearThemes === 'function') {
      (workbook as any).clearThemes();
    }
    delete (workbook as any).themes;
    delete (workbook as any)._themes;
    if ((workbook as any).model) {
      delete (workbook as any).model.themes;
      delete (workbook as any).model.theme;
    }
  } catch (e) {
    console.warn('Theme cleanup notice:', e);
  }
}

interface ColumnMapping {
  colLine: number;
  colPart: number;
  colSmart: number;
  colDesc: number;
  colDur: number;
  colLead: number;
  colList: number;
  colTerm: number;
  colQty: number;
  colNet: number;
  colDisc: number;
  colExt: number;
}

function detectColumnMapping(worksheet: ExcelJS.Worksheet, headerRowIndex: number): ColumnMapping {
  const row = worksheet.getRow(headerRowIndex);
  const map: ColumnMapping = {
    colLine: -1,
    colPart: -1,
    colSmart: -1,
    colDesc: -1,
    colDur: -1,
    colLead: -1,
    colList: -1,
    colTerm: -1,
    colQty: -1,
    colNet: -1,
    colDisc: -1,
    colExt: -1,
  };

  row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const text = getCellString(cell).toLowerCase().trim();
    if (!text) return;

    if (
      map.colLine === -1 &&
      (text.includes('line number') ||
        text.includes('line #') ||
        text === 'line' ||
        text.includes('línea') ||
        text === 'item')
    ) {
      map.colLine = colNumber;
    } else if (
      map.colPart === -1 &&
      (text.includes('part') || text.includes('sku') || text.includes('product #'))
    ) {
      map.colPart = colNumber;
    } else if (map.colSmart === -1 && text.includes('smart account')) {
      map.colSmart = colNumber;
    } else if (map.colDesc === -1 && (text.includes('desc') || text.includes('product desc'))) {
      map.colDesc = colNumber;
    } else if (map.colDur === -1 && (text.includes('duration') || text.includes('duración'))) {
      map.colDur = colNumber;
    } else if (
      map.colLead === -1 &&
      (text.includes('lead') || text.includes('entrega') || text.includes('tiempo'))
    ) {
      map.colLead = colNumber;
    } else if (map.colList === -1 && (text.includes('list') || text.includes('lista'))) {
      map.colList = colNumber;
    } else if (map.colTerm === -1 && (text.includes('term') || text.includes('término'))) {
      map.colTerm = colNumber;
    } else if (
      map.colQty === -1 &&
      (text.includes('qty') || text.includes('cant') || text.includes('quantity'))
    ) {
      map.colQty = colNumber;
    } else if (
      map.colDisc === -1 &&
      (text.includes('disc') || text.includes('descuento') || text.includes('%'))
    ) {
      map.colDisc = colNumber;
    } else if (
      map.colExt === -1 &&
      (text.includes('ext') ||
        text.includes('extend') ||
        text.includes('total price') ||
        text.includes('precio ext') ||
        text.includes('net total'))
    ) {
      map.colExt = colNumber;
    } else if (
      map.colNet === -1 &&
      (text.includes('unit net') ||
        text.includes('net price') ||
        text.includes('unit price') ||
        text.includes('precio neto') ||
        text.includes('net')) &&
      !text.includes('ext') &&
      !text.includes('extend') &&
      !text.includes('total')
    ) {
      map.colNet = colNumber;
    }
  });

  // Detect if this is an already-exported 7-column Intcomex layout (Line, Part, Desc, Lead, Qty, Unit Net, Ext Net)
  const isCompact7Col =
    map.colDesc === 3 &&
    map.colLead === 4 &&
    map.colQty === 5 &&
    map.colNet === 6 &&
    map.colExt === 7 &&
    map.colSmart === -1 &&
    map.colList === -1;

  if (isCompact7Col) {
    return {
      colLine: map.colLine !== -1 ? map.colLine : 1,
      colPart: map.colPart !== -1 ? map.colPart : 2,
      colSmart: -1,
      colDesc: 3,
      colDur: -1,
      colLead: 4,
      colList: -1,
      colTerm: -1,
      colQty: 5,
      colNet: 6,
      colDisc: -1,
      colExt: 7,
    };
  }

  // Standard 12-column CCW defaults for any unmapped columns
  return {
    colLine: map.colLine !== -1 ? map.colLine : 1,
    colPart: map.colPart !== -1 ? map.colPart : 2,
    colSmart: map.colSmart !== -1 ? map.colSmart : 3,
    colDesc: map.colDesc !== -1 ? map.colDesc : 4,
    colDur: map.colDur !== -1 ? map.colDur : 5,
    colLead: map.colLead !== -1 ? map.colLead : 6,
    colList: map.colList !== -1 ? map.colList : 7,
    colTerm: map.colTerm !== -1 ? map.colTerm : 8,
    colQty: map.colQty !== -1 ? map.colQty : 9,
    colNet: map.colNet !== -1 ? map.colNet : 10,
    colDisc: map.colDisc !== -1 ? map.colDisc : 11,
    colExt: map.colExt !== -1 ? map.colExt : 12,
  };
}

/**
 * Reads cell string only if the cell is NOT a slave cell of a horizontal merge from an earlier column.
 * In CCW Estimates, Group/Note rows (like Row 19) often merge B19:L19, which otherwise causes ExcelJS
 * to repeat the column B text across Description, List Price, Qty, Net Price, and Extended Price.
 */
function getDistinctColumnString(
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  colNumber: number
): string {
  if (!colNumber || colNumber <= 0) return '';
  const cell = worksheet.getCell(rowNumber, colNumber);
  if (!cell) return '';
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
    return '';
  }
  return getCellString(cell);
}

/**
 * CCW Mother Lines are ALWAYS "1.0", "2.0", "3.0", "4.0", "5.0", "6.0", "7.0", "8.0", "9.0", "10.0", "11.0"...
 * never "1", "2", "3", "4", "5". If Excel stores a displayed "1.0" as numeric 1 or "1,0",
 * normalize it to "1.0" while preserving child lines ("1.1", "1.2", "2.1", "1.0.1").
 */
function getLineNumberString(worksheet: ExcelJS.Worksheet, rowNumber: number, colNumber: number): string {
  if (!colNumber || colNumber <= 0) return '';
  const cell = worksheet.getCell(rowNumber, colNumber);
  if (!cell || (cell.isMerged && cell.master && cell.master.address !== cell.address)) return '';

  try {
    const displayed = (cell.text || '').trim().replace(/,/g, '.');
    if (/^\d+$/.test(displayed)) return `${displayed}.0`;
    if (/^\d+(\.\d+)+$/.test(displayed)) return displayed;
  } catch {}

  const value = cell.value;
  if (typeof value === 'number' && !isNaN(value) && value >= 0) {
    if (Number.isInteger(value)) return `${value}.0`;
    return String(value);
  }
  const rawStr = getCellString(cell).trim().replace(/,/g, '.');
  if (/^\d+$/.test(rawStr)) return `${rawStr}.0`;
  return rawStr;
}

function getDistinctColumnNumeric(
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  colNumber: number
): number {
  if (!colNumber || colNumber <= 0) return 0;
  const cell = worksheet.getCell(rowNumber, colNumber);
  if (!cell) return 0;
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
    return 0;
  }
  return parseNumericValue(cell.value);
}

/**
 * Detects if a row is a footer, legal disclaimer note, or bottom total row
 * (e.g. 'Validez de la Oferta', 'Product Total', 'Service Total', 'Total Price', etc.)
 */
export function isFooterOrNoteRow(lineStr: string, partStr: string, descStr: string): boolean {
  const lineLower = (lineStr || '').toLowerCase().trim();
  const partLower = (partStr || '').toLowerCase().trim();
  const descLower = (descStr || '').toLowerCase().trim();
  const combined = `${lineLower} ${partLower} ${descLower}`;

  // If the row has a valid CCW numeric line number (e.g. "1.0", "1.1", "2.0"), it is never a footer row
  if (/^\d+(\.\d+)*$/.test(lineLower)) {
    return false;
  }

  const stopKeywords = [
    'validez de la oferta',
    'validez de oferta',
    'esta cotización tiene una validez',
    'esta cotizacion tiene una validez',
    'plazo de entrega:',
    'tiempo final de despacho',
    'mayor tiempo de espera',
    'validación técnica y responsabilidad',
    'validacion tecnica y responsabilidad',
    'propuesta referencial de preventa',
    'es responsabilidad exclusiva del partner',
    'no asumirá costos ni mermas',
    'no asumira costos ni mermas',
    'valid through',
    'fob point',
    'terminos y condiciones',
    'términos y condiciones',
    'terms and conditions',
    'terms & conditions',
    'product total',
    'service total',
    'subscription total',
    'total price',
    'price total',
    'grand total',
    'subtotal',
    'total general',
    'total cotización',
    'total cotizacion',
    'total neto',
    'resumen ejecutivo',
    'días corridos a contar',
    'dias corridos a contar',
    'fecha de emisión',
    'fecha de emision',
  ];

  if (stopKeywords.some((kw) => combined.includes(kw))) {
    return true;
  }

  if (
    partLower.startsWith('validez') ||
    partLower.startsWith('product total') ||
    partLower.startsWith('service total') ||
    partLower.startsWith('subscription total') ||
    partLower.startsWith('total price') ||
    partLower.startsWith('price total') ||
    partLower.startsWith('grand total') ||
    partLower === 'total' ||
    partLower.startsWith('total:') ||
    partLower.startsWith('total ')
  ) {
    return true;
  }

  return false;
}

/**
 * Detects if a row is a CCW subscription billing term metadata row
 * (e.g. "Initial Term: 36.00 Months | Auto Renewal Term: 0 Months | Billing Model: Prepaid")
 */
export function isSubscriptionBillingInfoRow(partStr: string, descStr: string): boolean {
  const combined = `${partStr || ''} ${descStr || ''}`.toLowerCase();
  return (
    combined.includes('initial term') ||
    combined.includes('auto renewal term') ||
    combined.includes('auto-renewal term') ||
    combined.includes('billing model')
  );
}

/**
 * Detects if a row in a CCW Estimate (such as Row 19 right below the table header, or a group/solution banner row)
 * is an equipment description, group header, or user note without a valid SKU that should be skipped (`continue`),
 * preventing it from being added as a $0.00 cell/row or prematurely stopping the parser.
 */
export function isEquipmentDescriptionOrGroupRow(
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  colMap: ColumnMapping,
  lineStr: string,
  partStr: string,
  descStr: string,
  unitListPrice: number,
  rawNetCiscoUnit: number,
  rawExtCost: number
): boolean {
  const cleanLine = (lineStr || '').trim();
  const cleanPart = (partStr || '').trim();
  const cleanDesc = (descStr || '').trim();

  // Never skip true subscription billing info rows ("Initial Term - 36.00 Months | Auto Renewal Term...")
  if (isSubscriptionBillingInfoRow(cleanPart, cleanDesc)) {
    return false;
  }

  const hasValidLineNumber = /^\d+(\.\d+)*$/.test(cleanLine);
  const hasZeroPrices = unitListPrice === 0 && rawNetCiscoUnit === 0 && rawExtCost === 0;

  // Rule 1: Row without a valid Line Number:
  // If it has no part number, an excessively long text, or is a natural-language description/banner, skip it.
  // Genuine child components/services with a valid SKU are preserved and assigned to the current mother line.
  if (!hasValidLineNumber) {
    if (!cleanPart || cleanPart.length > 45 || (cleanPart.split(/\s+/).length >= 3 && hasZeroPrices)) {
      return true;
    }
  }

  // Rule 2: Missing Part Number or abnormally long text (> 45 chars) in Part Number column
  if (!cleanPart || cleanPart.length > 45) {
    return true;
  }

  // Rule 3: Horizontal merge across Part Number and adjacent columns
  if (colMap.colPart > 0) {
    const partCell = worksheet.getCell(rowNumber, colMap.colPart);
    if (partCell?.isMerged && partCell.master && partCell.master.address !== partCell.address) {
      return true;
    }
  }

  // Rule 4: Part Number column contains a natural-language phrase (3+ space-separated words) with $0 prices
  // Valid Cisco/Meraki SKUs never contain 3+ space-separated words.
  if (cleanPart.split(/\s+/).length >= 3 && hasZeroPrices) {
    return true;
  }

  return false;
}


/**
 * ULTRA-FAST PARSER: Reads Excel buffer in milliseconds without heavy writeBuffer operations.
 */
export async function parseEstimateWorkbook(
  arrayBuffer: ArrayBuffer,
  params: QuoteParameters,
  fileName: string,
  overrides?: Record<number, OverrideRuleType>,
  promoNetPrices?: Record<number, number>,
  options?: {
    forceParams?: boolean;
    skipTypeCheck?: boolean;
  }
): Promise<{ result: ProcessedEstimateResult }> {
  // Always clone arrayBuffer to prevent memory detachment / buffer consumption issues
  const bufferCopy = arrayBuffer instanceof ArrayBuffer
    ? arrayBuffer.slice(0)
    : (typeof Buffer !== 'undefined' && Buffer.isBuffer(arrayBuffer)
      ? arrayBuffer
      : (arrayBuffer && (arrayBuffer as any).buffer
        ? (arrayBuffer as any).buffer.slice(
            (arrayBuffer as any).byteOffset || 0,
            ((arrayBuffer as any).byteOffset || 0) + ((arrayBuffer as any).byteLength || (arrayBuffer as any).length || 0)
          )
        : (arrayBuffer && typeof (arrayBuffer as any).slice === 'function' ? (arrayBuffer as any).slice(0) : arrayBuffer)));

  // Verificación de formato (omitida si el llamador ya ejecutó detectCiscoFileTypeOffThread)
  if (!options?.skipTypeCheck) {
    const fileTypeCheck = detectCiscoFileType(bufferCopy);
    if (fileTypeCheck.fileType === 'ccwr_quote') {
      throw new Error(
        `El archivo '${fileName}' corresponde a una Cotización de Servicios y Licencias Cisco CCW-R${fileTypeCheck.quoteNumber ? ` (Quote #${fileTypeCheck.quoteNumber})` : ''}, no a un Price Estimate de Cisco CCW. Por favor utiliza el módulo 'Cotizador CCW-R (Servicios & Licencias)' para cotizarlo.`
      );
    }
  }

  const workbook = await loadEstimateWorkbook(bufferCopy, fileName);

  let isPreviouslyProcessed = false;
  let priorMargin = 5.0;
  let priorInternacion = 7.0;
  let priorArancel = 6.0;
  let priorTimestamp = '';
  let priorParameterMode: PricingParameterMode = 'standard';
  let priorLineCustomParams: LineParametersMap = {};
  const shadowSnapshot: Record<string, any> = {};

  const metaSheet = workbook.getWorksheet('sys_metadata');
  if (metaSheet) {
    try {
      const chunks: string[] = [];
      for (let r = 1; r <= Math.max(1, metaSheet.rowCount); r++) {
        const cellVal = metaSheet.getCell(`A${r}`).value?.toString() || '';
        if (cellVal) chunks.push(cellVal);
      }
      const rawCell = chunks.join('');
      const decoded = await decodeSysMetadataPayload(rawCell);
      const parsed = JSON.parse(decoded);

      if (parsed.token === 'cisco-ca-v2' && Array.isArray(parsed.huerto)) {
        isPreviouslyProcessed = true;
        const rawPlatano = parsed.platano !== undefined ? Number(parsed.platano) : 5.0;
        priorMargin = Number.isFinite(rawPlatano) ? rawPlatano : 5.0;
        const rawUva = parsed.uva !== undefined ? Number(parsed.uva) : 7.0;
        priorInternacion = Number.isFinite(rawUva) ? rawUva : 7.0;
        const rawNaranja = parsed.naranja !== undefined ? Number(parsed.naranja) : 6.0;
        priorArancel = Number.isFinite(rawNaranja) ? rawNaranja : 6.0;
        priorTimestamp = parsed.kiwi ?? '';
        priorParameterMode = parsed.modo === 'custom_lines' ? 'custom_lines' : 'standard';
        if (parsed.lineasCustom && typeof parsed.lineasCustom === 'object') {
          priorLineCustomParams = parsed.lineasCustom;
        }

        const shadowOccCounts = new Map<string, number>();
        parsed.huerto.forEach((entry: any) => {
          if (entry && entry.line) {
            const lineKey = String(entry.line).trim();
            const occ = shadowOccCounts.get(lineKey) ?? 0;
            shadowOccCounts.set(lineKey, occ + 1);
            shadowSnapshot[`${lineKey}__#${occ}`] = entry;
            if (occ === 0) {
              shadowSnapshot[lineKey] = entry;
            }
          }
        });
      }
    } catch {
      console.warn('Metadatos ilegibles o archivo original sin procesar.');
    }
  }

  // Active Parameters for calculation:
  // If forceParams is explicitly true, respect the caller's provided params (e.g. from sliders or reset).
  // Otherwise, if the file was previously processed, calculate using the file's exact saved parameters.
  const activeCalculationParams: QuoteParameters =
    options?.forceParams
      ? params
      : isPreviouslyProcessed
      ? {
          internacionPct: priorInternacion,
          arancelPct: priorArancel,
          margenPct: priorMargin,
          parameterMode: priorParameterMode,
          lineCustomParams: priorLineCustomParams,
        }
      : params;

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('El archivo Excel no contiene ninguna hoja de cálculo válida.');
  }

  // 1. Dynamic Header Row Detection (Requires at least 2 distinct header columns on the same row
  // so a free-text Deal/Group description above Row 18 containing the word "description" never false-positives)
  let headerRowIndex = -1;
  for (let r = 1; r <= Math.min(worksheet.rowCount, 45); r++) {
    let hasLineCol = false;
    let hasPartCol = false;
    let hasDescCol = false;
    let hasPriceOrQtyCol = false;
    const seenMasterAddresses = new Set<string>();

    for (let c = 1; c <= 14; c++) {
      const cell = worksheet.getCell(r, c);
      const masterAddr = cell?.isMerged && cell.master ? cell.master.address : cell.address;
      if (seenMasterAddresses.has(masterAddr)) continue;
      seenMasterAddresses.add(masterAddr);

      const cellVal = getCellString(cell).toLowerCase().trim();
      if (!cellVal || cellVal.length > 45) continue;

      if (cellVal === 'line' || cellVal.includes('line number') || cellVal.includes('line #') || cellVal.includes('línea')) {
        hasLineCol = true;
      } else if (cellVal.includes('part number') || cellVal.includes('product #') || cellVal === 'sku' || cellVal === 'item') {
        hasPartCol = true;
      } else if (cellVal === 'description' || cellVal.includes('item description') || cellVal.includes('descripción')) {
        hasDescCol = true;
      } else if (cellVal.includes('qty') || cellVal.includes('quantity') || cellVal.includes('net price') || cellVal.includes('list price')) {
        hasPriceOrQtyCol = true;
      }
    }

    if ((hasLineCol && (hasPartCol || hasDescCol)) || (hasPartCol && hasDescCol && hasPriceOrQtyCol)) {
      headerRowIndex = r;
      break;
    }
  }
  if (headerRowIndex === -1) headerRowIndex = 18;

  // 2. Detect Columns
  const colMap = detectColumnMapping(worksheet, headerRowIndex);
  const hasActiveOverrides = Boolean(overrides && Object.keys(overrides).length > 0);
  const hasActivePromos = Boolean(promoNetPrices && Object.keys(promoNetPrices).length > 0);
  const preserveSavedPrices = isPreviouslyProcessed && !options?.forceParams &&
    !hasActiveOverrides && !hasActivePromos &&
    colMap.colList < 0 && colMap.colNet > 0 && colMap.colExt > 0;
  if (!preserveSavedPrices) assertCommercialMargin(activeCalculationParams.margenPct);
  const savedLinePrices = new Map<number, { unit: number; extended: number }>();
  let savedTotal: number | undefined;
  if (preserveSavedPrices) {
    for (let r = headerRowIndex + 1; r <= worksheet.rowCount; r++) {
      if (/^price total\s*:?$/i.test(getDistinctColumnString(worksheet, r, colMap.colPart))) {
        const cell = worksheet.getCell(r, colMap.colExt);
        const value = cell.result ?? cell.value;
        if (typeof value === 'number' && Number.isFinite(value)) savedTotal = value;
      }
    }
  }

  // 3. Extract Metadata from Top Rows (Strictly above headerRowIndex so 7-col CALC/RECALC files
  // with headerRowIndex=13 never read table headers/prices from Row 13/14 as Estimate ID or Deal ID)
  let detectedEstimateId = '';
  let detectedDealId = '';
  let detectedPriceList = '';
  let detectedDate = '';
  let detectedCustomerName = '';
  let detectedCompanyName = '';

  const readLabelAdjacentValue = (r: number, labelCol: number): string => {
    const labelCell = worksheet.getCell(r, labelCol);
    const labelMaster = labelCell?.isMerged && labelCell.master ? labelCell.master.address : labelCell.address;
    for (let c = labelCol + 1; c <= 16; c++) {
      const candidateCell = worksheet.getCell(r, c);
      const candidateMaster = candidateCell?.isMerged && candidateCell.master ? candidateCell.master.address : candidateCell.address;
      if (candidateMaster === labelMaster) continue;
      const val = getCellString(candidateCell).trim();
      if (val) return val;
    }
    return '';
  };

  for (let r = 1; r < headerRowIndex; r++) {
    for (let c = 1; c <= 14; c++) {
      const rawText = getCellString(worksheet.getCell(r, c)).trim();
      if (!rawText) continue;
      const lower = rawText.toLowerCase();

      if (!detectedEstimateId && (lower === 'estimate id' || lower.startsWith('estimate id:') || lower === 'estimate #')) {
        const inlineVal = rawText.includes(':') ? rawText.split(':').slice(1).join(':').trim() : '';
        detectedEstimateId = inlineVal || readLabelAdjacentValue(r, c);
      } else if (!detectedDealId && (lower === 'deal id' || lower.startsWith('deal id:'))) {
        const inlineVal = rawText.includes(':') ? rawText.split(':').slice(1).join(':').trim() : '';
        detectedDealId = inlineVal || readLabelAdjacentValue(r, c);
      } else if (!detectedCustomerName && (lower === 'customer name' || lower === 'customer' || lower.startsWith('customer name:') || lower.startsWith('customer:') || lower === 'prepared for' || lower.startsWith('prepared for:'))) {
        const inlineVal = rawText.includes(':') ? rawText.split(':').slice(1).join(':').trim() : '';
        detectedCustomerName = inlineVal || readLabelAdjacentValue(r, c);
      } else if (!detectedCompanyName && (lower === 'company name' || lower === 'company' || lower.startsWith('company name:') || lower.startsWith('company:') || lower === 'partner name' || lower.startsWith('partner name:'))) {
        const inlineVal = rawText.includes(':') ? rawText.split(':').slice(1).join(':').trim() : '';
        detectedCompanyName = inlineVal || readLabelAdjacentValue(r, c);
      } else if (!detectedPriceList && (lower === 'price list' || lower.startsWith('price list:'))) {
        const inlineVal = rawText.includes(':') ? rawText.split(':').slice(1).join(':').trim() : '';
        detectedPriceList = inlineVal || readLabelAdjacentValue(r, c);
      } else if (!detectedDate && (lower.startsWith('date:') || lower.startsWith('created_date') || lower.startsWith('fecha:'))) {
        detectedDate = rawText;
      }
    }
  }

  // Fallback to classic CCW row 13-15 coordinates ONLY if those rows are strictly above headerRowIndex
  if (!detectedEstimateId && headerRowIndex > 13) {
    detectedEstimateId = getCellString(worksheet.getCell(13, 12));
  }
  if (!detectedDealId && headerRowIndex > 14) {
    detectedDealId = getCellString(worksheet.getCell(14, 12));
  }
  if (!detectedPriceList && headerRowIndex > 15) {
    detectedPriceList = getCellString(worksheet.getCell(15, 12));
  }
  if (!detectedDate && headerRowIndex > 13) {
    detectedDate = getCellString(worksheet.getCell(13, 1));
  }

  const row3Text = getCellString(worksheet.getCell(3, 1)).trim();
  const row4Text = getCellString(worksheet.getCell(4, 1)).trim();
  const row5Text = getCellString(worksheet.getCell(5, 1)).trim();
  const row6Text = getCellString(worksheet.getCell(6, 1)).trim();
  const row7Text = getCellString(worksheet.getCell(7, 1)).trim();
  const row8Text = getCellString(worksheet.getCell(8, 1)).trim();

  const isCompactExportHeader =
    row3Text.includes('|') ||
    isLegalDisclaimerText(row7Text) ||
    isDateLineText(row8Text) ||
    isPhoneLineText(row5Text);

  const safeRowVal = (val: string): string =>
    isLegalDisclaimerText(val) || isDateLineText(val) ? '' : val;

  const headerInfo: EstimateHeaderInfo = normalizeEstimateHeaderInfo(
    isCompactExportHeader
      ? {
          customerName: detectedCustomerName || row3Text || 'Mauricio Skill',
          companyName: detectedCompanyName || '',
          address: safeRowVal(isPhoneLineText(row4Text) ? '' : row4Text),
          city: safeRowVal(isPhoneLineText(row6Text) ? '' : row6Text),
          country: safeRowVal(row7Text),
          phone: isPhoneLineText(row5Text)
            ? row5Text
            : isPhoneLineText(row8Text)
            ? row8Text
            : '',
          estimateId: detectedEstimateId || '011682708571Z',
          dealId: detectedDealId || 'NA',
          priceList: detectedPriceList || 'Global Price List Latin America Availability (USD)',
          date: detectedDate || (isDateLineText(row8Text) ? row8Text : '') || '09-Aug-2026',
        }
      : {
          customerName: detectedCustomerName || row3Text || 'Mauricio Skill',
          companyName: detectedCompanyName || safeRowVal(row4Text) || 'INTCOMEX CHILE SA',
          address: safeRowVal(row5Text) || 'ROSARIO NORTE 615, PISO 6',
          city: safeRowVal(row6Text) || 'SANTIAGO, 0-0',
          country: safeRowVal(row7Text) || 'CHILE',
          phone: isDateLineText(row8Text) ? '' : safeRowVal(row8Text) || 'Ph no:+56 223637100',
          estimateId: detectedEstimateId || '011682708571Z',
          dealId: detectedDealId || 'NA',
          priceList: detectedPriceList || 'Global Price List Latin America Availability (USD)',
          date: detectedDate || (isDateLineText(row8Text) ? row8Text : '') || '09-Aug-2026',
        }
  );

  const items: EstimateLineItem[] = [];
  let calculatedProductTotal = 0;
  let originalProductTotal = 0;

  // 3.5. Pre-scan Product Row Boundaries (firstProductRowIndex & lastProductRowIndex)
  // Every genuine Cisco CCW line item has a hierarchical Line Number in Col A (e.g. "1.0", "1.0.1", "1.1", "2.0").
  // By locating the first and last numbered product rows first:
  // - Any unnumbered description/banner row BEFORE firstProductRowIndex (such as Row 19) is unconditionally omitted (continue)
  //   and can NEVER trigger a footer break ($0.00 bug) or be inserted as a $0.00 item.
  // - No row at or before lastProductRowIndex can ever trigger a premature footer break.
  let firstProductRowIndex = -1;
  let lastProductRowIndex = -1;
  for (let r = headerRowIndex + 1; r <= worksheet.rowCount; r++) {
    const lineCandidate = getLineNumberString(worksheet, r, colMap.colLine);
    if (/^\d+(\.\d+)*$/.test(lineCandidate)) {
      if (firstProductRowIndex === -1) {
        firstProductRowIndex = r;
      }
      lastProductRowIndex = r;
    }
  }

  // 4. Pre-parse rows with Hierarchical Parser (Multi-Block Initial Terms & Subscriptions)
  const rawRows: any[][] = [];
  let preMotherLine = '1.0';
  let preServiceCounter = 0;
  let preComponentCounter = 0;
  for (let r = headerRowIndex + 1; r <= worksheet.rowCount; r++) {
    // Strictly omit any pre-table description/banner rows (such as Row 19 when 1.0 starts at Row 20)
    if (firstProductRowIndex !== -1 && r < firstProductRowIndex) {
      continue;
    }

    const lineNum = getLineNumberString(worksheet, r, colMap.colLine);
    const partNum = getDistinctColumnString(worksheet, r, colMap.colPart);
    const desc = getDistinctColumnString(worksheet, r, colMap.colDesc);
    if (!lineNum && !partNum && !desc) continue;

    // Only allow footer break AFTER the last numbered product row
    const isPastLastProductRow = lastProductRowIndex === -1 || r > lastProductRowIndex;
    const isSummaryOrNote = isFooterOrNoteRow(lineNum, partNum, desc);
    if (isPastLastProductRow && isSummaryOrNote) {
      break;
    }
    if (!isPastLastProductRow && isSummaryOrNote) {
      continue;
    }
    if (
      /^(line(\s*(number|#))?|l[ií]nea)$/i.test(lineNum.trim()) &&
      /^(part\s*number|sku)$/i.test(partNum.trim())
    ) {
      continue;
    }

    const unitList = getDistinctColumnNumeric(worksheet, r, colMap.colList);
    const unitNet = getDistinctColumnNumeric(worksheet, r, colMap.colNet);
    const extNet = getDistinctColumnNumeric(worksheet, r, colMap.colExt);

    if (
      isEquipmentDescriptionOrGroupRow(
        worksheet,
        r,
        colMap,
        lineNum,
        partNum,
        desc,
        unitList,
        unitNet,
        extNet
      )
    ) {
      continue;
    }

    let resolvedPreLine: string;
    if (lineNum) {
      const cleanLine = normalizeCcwLineNumber(lineNum);
      if (isMainLineItem(cleanLine)) {
        preMotherLine = cleanLine;
        preServiceCounter = 0;
        preComponentCounter = 0;
        resolvedPreLine = cleanLine;
      } else {
        preMotherLine = getMotherLineKey(cleanLine) || preMotherLine;
        resolvedPreLine = cleanLine;
        const sMatch = cleanLine.match(/^\d+\.0\.(\d+)$/);
        if (sMatch) {
          preServiceCounter = Math.max(preServiceCounter, parseInt(sMatch[1], 10));
        } else {
          const cMatch = cleanLine.match(/^\d+\.(\d+)$/);
          if (cMatch) {
            preComponentCounter = Math.max(preComponentCounter, parseInt(cMatch[1], 10));
          }
        }
      }
    } else if (isSubscriptionBillingInfoRow(partNum, desc) || isInformationalRow(partNum, desc)) {
      resolvedPreLine = '';
    } else {
      const motherPrefix = preMotherLine.replace(/\.0$/, '') || '1';
      const isService = isCiscoServiceItem(partNum, desc);
      if (isService) {
        preServiceCounter++;
        resolvedPreLine = `${motherPrefix}.0.${preServiceCounter}`;
      } else {
        preComponentCounter++;
        resolvedPreLine = `${motherPrefix}.${preComponentCounter}`;
      }
    }

    const rowArr: any[] = [];
    rowArr[0] = resolvedPreLine;
    rowArr[1] = partNum;
    rowArr[2] = getDistinctColumnString(worksheet, r, colMap.colSmart);
    rowArr[3] = desc;
    rowArr[4] = getDistinctColumnString(worksheet, r, colMap.colDur);
    rowArr[5] = colMap.colLead > 0 ? worksheet.getCell(r, colMap.colLead).value : '';
    rowArr[6] = unitList;
    rowArr[7] = getDistinctColumnString(worksheet, r, colMap.colTerm);
    rowArr[8] = colMap.colQty > 0 ? getDistinctColumnNumeric(worksheet, r, colMap.colQty) : 1;
    rowArr[9] = unitNet;
    rowArr[10] = getDistinctColumnNumeric(worksheet, r, colMap.colDisc);
    rowArr[11] = extNet;
    rawRows.push(rowArr);
  }

  const hierarchicalLines = parseEstimateWithHierarchy(rawRows);
  const hierMap = new Map<string, ProcessedEstimateLine>();
  const hierOccCounts = new Map<string, number>();
  hierarchicalLines.forEach((hl) => {
    const lineKey = String(hl.lineNumber || '').trim();
    if (!lineKey) return;
    const occ = hierOccCounts.get(lineKey) ?? 0;
    hierOccCounts.set(lineKey, occ + 1);
    hierMap.set(`${lineKey}__#${occ}`, hl);
    if (occ === 0) {
      hierMap.set(lineKey, hl);
    }
  });
  const rowLineOccCounts = new Map<string, number>();
  const rowRawLineOccCounts = new Map<string, number>();
  const itemShadowKeyByRowIdx = new Map<number, string>();

  // 5. Extract and calculate line items
  let currentMotherLine = '1.0';
  let childServiceCounter = 0;
  let childComponentCounter = 0;
  for (let r = headerRowIndex + 1; r <= worksheet.rowCount; r++) {
    // Option A: Strictly omit any pre-table description/comment rows (e.g., Row 19 before 1.0 on Row 20)
    if (firstProductRowIndex !== -1 && r < firstProductRowIndex) {
      continue;
    }

    const lineNumStr = getLineNumberString(worksheet, r, colMap.colLine);
    const partNumStr = getDistinctColumnString(worksheet, r, colMap.colPart);
    const rawDescStr = colMap.colDesc > 0 ? getCellString(worksheet.getCell(r, colMap.colDesc)) || '' : '';
    const description = getDistinctColumnString(worksheet, r, colMap.colDesc) || '';

    // Check stop conditions (footer rows / disclaimer notes) ONLY after the last numbered product row
    const isPastLastProductRow = lastProductRowIndex === -1 || r > lastProductRowIndex;
    const isSummaryOrNote = isFooterOrNoteRow(lineNumStr, partNumStr, rawDescStr);
    if (isPastLastProductRow && isSummaryOrNote) {
      break;
    }

    // Mid-table group subtotals ("Subtotal Línea 1.0:") or repeated group headers ("Line Number" / "Part Number")
    if (!isPastLastProductRow && isSummaryOrNote) {
      continue;
    }
    if (
      /^(line(\s*(number|#))?|l[ií]nea)$/i.test(lineNumStr.trim()) &&
      /^(part\s*number|sku)$/i.test(partNumStr.trim())
    ) {
      continue;
    }

    // Skip empty separator rows without content
    if (!lineNumStr && !partNumStr && !rawDescStr) {
      continue;
    }

    let unitListPrice = getDistinctColumnNumeric(worksheet, r, colMap.colList);
    let rawNetCiscoUnit = getDistinctColumnNumeric(worksheet, r, colMap.colNet);
    const rawExtCost = getDistinctColumnNumeric(worksheet, r, colMap.colExt);
    if (preserveSavedPrices) savedLinePrices.set(r, { unit: rawNetCiscoUnit, extended: rawExtCost });

    // Skip CCW equipment description / group header / comment rows (e.g., Row 19 or mid-table group banners without values)
    if (
      isEquipmentDescriptionOrGroupRow(
        worksheet,
        r,
        colMap,
        lineNumStr,
        partNumStr,
        description || rawDescStr,
        unitListPrice,
        rawNetCiscoUnit,
        rawExtCost
      )
    ) {
      continue;
    }

    // 1. Aislamiento de Filas Informativas y Deduplicación de Términos Redundantes
    if (isInformationalRow(partNumStr, description || rawDescStr)) {
      const cleanDesc = (
        isSubscriptionBillingInfoRow(partNumStr, '') && !description
          ? partNumStr
          : description || rawDescStr
      ).trim();
      const isCurrentInitialTerm = cleanDesc.toLowerCase().includes('initial term');

      // Deduplication check with previous info row
      if (items.length > 0) {
        const lastItem = items[items.length - 1];
        if (lastItem.isInfoRow) {
          const lastDesc = (lastItem.description || '').trim();
          const isLastInitialTerm = lastDesc.toLowerCase().includes('initial term');

          // If both consecutive info rows are "Initial Term" descriptions
          if (isCurrentInitialTerm && isLastInitialTerm) {
            // Keep the more complete/detailed description
            if (cleanDesc.length > lastDesc.length) {
              lastItem.description = cleanDesc;
              if (lineNumStr && !lastItem.lineNumber) {
                lastItem.lineNumber = lineNumStr;
              }
            }
            continue; // Skip creating a duplicate row!
          }

          // If exact duplicate description
          if (cleanDesc.toLowerCase() === lastDesc.toLowerCase()) {
            continue; // Skip exact duplicate
          }
        }
      }

      items.push({
        rowIdx: r,
        lineNumber: lineNumStr || '',
        partNumber: '',
        smartAccountMandatory: '-',
        description: cleanDesc,
        serviceDurationMonths: '---',
        originalLeadTimeDays: 0,
        transformedLeadTime: '',
        unitListPrice: 0,
        pricingTerm: '',
        qty: 0,
        netCiscoUnit: 0,
        discPct: 0,
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
        isInfoRow: true,
      });
      continue; // Strictly prohibited from calculating margins, totals or goal seek
    }

    const sku = partNumStr.trim().toUpperCase();
    const smartAccount = getDistinctColumnString(worksheet, r, colMap.colSmart) || '-';
    const serviceDuration = getDistinctColumnString(worksheet, r, colMap.colDur) || '---';

    // NUEVO: Rescate de duración y conversión a estándar "Y"
    let finalDescription = description.trim();
    const durMatch = String(serviceDuration).match(/(\d+)/);
    
    if (durMatch) {
      const parsedMonths = parseInt(durMatch[1], 10);
      if (parsedMonths > 0) {
        const formattedDur = parsedMonths % 12 === 0 ? `${parsedMonths / 12}Y` : `${parsedMonths} Meses`;
        finalDescription += ` (${formattedDur})`;
      }
    }

    const rawLeadTime = colMap.colLead > 0 ? worksheet.getCell(r, colMap.colLead).value : 0;
    const rawLeadTimeStr = colMap.colLead > 0 ? getCellString(worksheet.getCell(r, colMap.colLead)).trim() : '';
    const isAlreadyFormattedString =
      /semana/i.test(rawLeadTimeStr) ||
      /pedido/i.test(rawLeadTimeStr) ||
      /stock/i.test(rawLeadTimeStr) ||
      /digital/i.test(rawLeadTimeStr) ||
      /d[ií]a/i.test(rawLeadTimeStr);

    let leadTimeNum: number;
    let transformedLeadTime: string;

    const rawLineOcc = lineNumStr ? (rowRawLineOccCounts.get(lineNumStr) ?? 0) : 0;
    if (lineNumStr) rowRawLineOccCounts.set(lineNumStr, rawLineOcc + 1);
    const earlyShadowEntry = lineNumStr
      ? (shadowSnapshot[`${lineNumStr}__#${rawLineOcc}`] ?? (rawLineOcc === 0 ? shadowSnapshot[lineNumStr] : undefined))
      : undefined;

    if (
      isPreviouslyProcessed &&
      earlyShadowEntry?.limon !== undefined &&
      earlyShadowEntry?.limon !== ''
    ) {
      // 1. Restauración exacta desde shadow snapshot (sys_metadata)
      const snapLead = earlyShadowEntry.limon;
      leadTimeNum = typeof snapLead === 'number' ? snapLead : parseNumericValue(snapLead);
      transformedLeadTime = earlyShadowEntry.nuez || formatLeadTime(leadTimeNum);
    } else if (isAlreadyFormattedString) {
      // 2. Archivo previamente exportado con texto formateado en celda: PRESERVAR texto sin re-dividir
      transformedLeadTime = rawLeadTimeStr;
      const weeksMatch = rawLeadTimeStr.match(/(\d+)\s*(?:a\s*\d+\s*)?semana/i);
      if (weeksMatch) {
        const parsedWeeks = parseInt(weeksMatch[1], 10);
        leadTimeNum = Math.max(0, (parsedWeeks - 2) * 7);
      } else {
        leadTimeNum = 0;
      }
    } else {
      // 3. Archivo original directo desde CCW (número de días calendario de fábrica)
      leadTimeNum = getDistinctColumnNumeric(worksheet, r, colMap.colLead) || parseNumericValue(rawLeadTime);
      transformedLeadTime = formatLeadTime(leadTimeNum);
    }

    const pricingTerm = getDistinctColumnString(worksheet, r, colMap.colTerm) || '';
    const rawQtyCell = colMap.colQty > 0 ? worksheet.getCell(r, colMap.colQty).value : 1;
    const qtyStr = getDistinctColumnString(worksheet, r, colMap.colQty);
    let qty =
      typeof rawQtyCell === 'number' && Number.isFinite(rawQtyCell)
        ? Math.round(rawQtyCell)
        : qtyStr.trim() !== ''
        ? Math.round(safeParseFloat(qtyStr))
        : 1;
    if (!Number.isFinite(qty) || qty < 0) qty = 1;
    const hasPromo = Boolean(promoNetPrices && promoNetPrices[r] !== undefined);
    let netCiscoUnit = hasPromo ? promoNetPrices![r] : rawNetCiscoUnit;

    let discPct = unitListPrice > 0
      ? Number((((unitListPrice - netCiscoUnit) / unitListPrice) * 100).toFixed(4))
      : getDistinctColumnNumeric(worksheet, r, colMap.colDisc);

    // Calcular effectiveLineNumber ANTES de buscar en hierMap y shadowSnapshot
    let effectiveLineNumber: string;
    if (lineNumStr) {
      const cleanLine = normalizeCcwLineNumber(lineNumStr);
      if (isMainLineItem(cleanLine)) {
        currentMotherLine = cleanLine;
        childServiceCounter = 0;
        childComponentCounter = 0;
        effectiveLineNumber = cleanLine;
      } else {
        currentMotherLine = getMotherLineKey(cleanLine) || currentMotherLine;
        effectiveLineNumber = cleanLine;
        const sMatch = cleanLine.match(/^\d+\.0\.(\d+)$/);
        if (sMatch) {
          childServiceCounter = Math.max(childServiceCounter, parseInt(sMatch[1], 10));
        } else {
          const cMatch = cleanLine.match(/^\d+\.(\d+)$/);
          if (cMatch) {
            childComponentCounter = Math.max(childComponentCounter, parseInt(cMatch[1], 10));
          }
        }
      }
    } else {
      const motherPrefix = currentMotherLine.replace(/\.0$/, '') || '1';
      const isService = isCiscoServiceItem(partNumStr, description || rawDescStr);
      if (isService) {
        childServiceCounter++;
        effectiveLineNumber = `${motherPrefix}.0.${childServiceCounter}`;
      } else {
        childComponentCounter++;
        effectiveLineNumber = `${motherPrefix}.${childComponentCounter}`;
      }
    }

    const effLineOcc = rowLineOccCounts.get(effectiveLineNumber) ?? 0;
    rowLineOccCounts.set(effectiveLineNumber, effLineOcc + 1);
    const effOccKey = `${effectiveLineNumber}__#${effLineOcc}`;
    const rawOccKey = lineNumStr ? `${lineNumStr}__#${rawLineOcc}` : '';
    itemShadowKeyByRowIdx.set(r, effOccKey);

    const hierLine =
      hierMap.get(effOccKey) ??
      (rawOccKey ? hierMap.get(rawOccKey) : undefined) ??
      (effLineOcc === 0 ? hierMap.get(effectiveLineNumber) : undefined) ??
      (lineNumStr && rawLineOcc === 0 ? hierMap.get(lineNumStr) : undefined);
    const parentGroup = hierLine ? hierLine.parentGroup : '1';
    let detectedDurationMonths = hierLine ? hierLine.detectedDurationMonths : 1;
    let isPeriodicSubscription = hierLine ? hierLine.isPeriodicSubscription : false;

    // Dentro del bucle de items: Si el archivo fue previamente procesado, restaurar costos de fábrica
    const matchedShadow =
      shadowSnapshot[effOccKey] ??
      (rawOccKey ? shadowSnapshot[rawOccKey] : undefined) ??
      (effLineOcc === 0 ? shadowSnapshot[effectiveLineNumber] : undefined) ??
      (lineNumStr && rawLineOcc === 0 ? shadowSnapshot[lineNumStr] : undefined);
    const isShadowPeriodic = Boolean(
      isPreviouslyProcessed && matchedShadow?.sandia === true
    );
    if (isPreviouslyProcessed && matchedShadow) {
      const snap = matchedShadow;
      let healedPera = snap.pera;
      const healedSandia = snap.sandia !== undefined ? Boolean(snap.sandia) : false;

      // Autocuración: Si un archivo previo guardó el costo total de N meses en `pera`,
      // recuperar el costo neto mensual unitario SIN borrar `sandia = true` en suscripciones periódicas.
      if (healedSandia && snap.manzana > 0 && snap.mango && snap.mango > 1 && healedPera > snap.manzana * 1.05) {
        healedPera = roundFinancial(healedPera / snap.mango);
      }

      netCiscoUnit = hasPromo ? promoNetPrices![r] : healedPera;
      unitListPrice = snap.manzana;    // List price original
      discPct = hasPromo && snap.manzana > 0
        ? roundFinancial((1 - promoNetPrices![r] / snap.manzana) * 100)
        : snap.cereza;           // Descuento original
      rawNetCiscoUnit = healedPera;
      if (snap.mango) detectedDurationMonths = snap.mango;
      isPeriodicSubscription = healedSandia;
      if (snap.limon !== undefined && snap.limon !== '') {
        leadTimeNum = typeof snap.limon === 'number' ? snap.limon : parseNumericValue(snap.limon);
      }
      if (snap.nuez) {
        transformedLeadTime = String(snap.nuez).trim();
      }
    }

    const motherKey = getMotherLineKey(effectiveLineNumber) || currentMotherLine;
    const hasCustomLineParams = Boolean(
      activeCalculationParams.parameterMode === 'custom_lines' &&
      activeCalculationParams.lineCustomParams &&
      activeCalculationParams.lineCustomParams[motherKey]
    );
    const lineCustom = hasCustomLineParams ? activeCalculationParams.lineCustomParams![motherKey] : undefined;

    const effectiveInternacionPct = lineCustom?.internacionPct !== undefined
      ? lineCustom.internacionPct
      : activeCalculationParams.internacionPct;

    const effectiveArancelPct = lineCustom?.arancelPct !== undefined
      ? lineCustom.arancelPct
      : activeCalculationParams.arancelPct;

    const effectiveMargenPct = lineCustom?.margenPct !== undefined
      ? lineCustom.margenPct
      : activeCalculationParams.margenPct;

    const lineEffectiveParams: QuoteParameters = {
      ...activeCalculationParams,
      internacionPct: effectiveInternacionPct,
      arancelPct: effectiveArancelPct,
      margenPct: preserveSavedPrices && !isValidCommercialMargin(effectiveMargenPct) ? 0 : effectiveMargenPct,
    };
    assertCommercialMargin(lineEffectiveParams.margenPct);
    const savedSnapshot = matchedShadow;
    const savedRule = normalizeOverrideRule(savedSnapshot?.rule);
    const rowOverride = overrides?.[r] ?? (sku ? (overrides as any)?.[sku] : undefined) ?? savedRule;

    // Caso Sub-líneas a costo $0.00 (cables incluidos CAB-*, fuentes PWR-*, sub-licencias de fábrica o contenedores .0 a costo 0)
    if (rawNetCiscoUnit === 0 && rawExtCost === 0) {
      const normRule = normalizeOverrideRule(rowOverride);
      const defaultIsIntangible = checkIsIntangible(sku, description);
      const defaultLlevaArancel = checkLlevaArancel(sku, description, effectiveLineNumber);
      const isIntangible =
        normRule === 'intangible'
          ? true
          : normRule === 'arancel' || normRule === 'accesorio' || normRule === 'equipo'
          ? false
          : defaultIsIntangible;
      const llevaArancel =
        normRule === 'arancel' || normRule === 'accesorio'
          ? true
          : normRule === 'intangible' || normRule === 'equipo'
          ? false
          : defaultLlevaArancel;

      items.push({
        rowIdx: r,
        lineNumber: effectiveLineNumber,
        partNumber: partNumStr,
        smartAccountMandatory: smartAccount,
        description: finalDescription,
        serviceDurationMonths: detectedDurationMonths > 1 ? `${detectedDurationMonths} Months` : serviceDuration,
        originalLeadTimeDays: leadTimeNum,
        transformedLeadTime,
        unitListPrice,
        pricingTerm,
        qty,
        netCiscoUnit: 0,
        discPct,
        parentGroup,
        detectedDurationMonths,
        realUnitCost: 0,
        isPeriodicSubscription,
        unitNetPriceCcw: 0,
        extendedNetPriceCcw: 0,
        months: isPeriodicSubscription ? detectedDurationMonths : 1,
        isIntangible,
        llevaArancel,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
        effectiveInternacionPct,
        effectiveArancelPct,
        effectiveMargenPct,
        isCustomParamApplied: hasCustomLineParams,
        inheritedFromMotherLine: motherKey,
        ...(normRule ? { appliedRule: normRule } : {}),
      });
      continue;
    }

    // 2. Excepción de Cálculo Universal SaaS (Look-ahead Failsafe Anti-Contaminación)
    let isMerakiHandled = false;
    let merakiResult: ReturnType<typeof calculateMerakiLicenseCosts> | null = null;

    // Look-ahead estrictamente local (solo fila siguiente) para no mezclar licencias
    const readMetadataRow = (row: number) => {
      const part = getDistinctColumnString(worksheet, row, colMap.colPart);
      const desc = getDistinctColumnString(worksheet, row, colMap.colDesc);
      const hasPrice = [colMap.colList, colMap.colNet, colMap.colExt].some(
        (column) => getDistinctColumnNumeric(worksheet, row, column) !== 0,
      );
      return !hasPrice && (isInformationalRow(part, desc) || isSubscriptionBillingInfoRow(part, desc))
        ? { part, desc } : undefined;
    };
    const next1 = readMetadataRow(r + 1);
    const nextDesc1 = next1?.desc ?? '';

    const isExplicitPrepaid =
      /Billing\s*Model\s*[-:]\s*Prepaid/i.test(nextDesc1) ||
      /Prepaid\s*Term/i.test(nextDesc1) ||
      /\bPrepaid\b/i.test(nextDesc1) ||
      /smartnet/i.test(nextDesc1) ||
      /\bsntc\b/i.test(nextDesc1) ||
      /Billing\s*Model\s*[-:]\s*Prepaid/i.test(description) ||
      /Prepaid\s*Term/i.test(description) ||
      /smartnet/i.test(description) ||
      /\bsntc\b/i.test(description) ||
      sku.startsWith('CON-') ||
      sku.startsWith('CON') ||
      sku.startsWith('SVS-') ||
      sku.startsWith('CX-') ||
      sku.startsWith('CXE-') ||
      sku.startsWith('CXS-') ||
      ((sku.startsWith('C1-') || /^C1[AFP]/.test(sku)) && !/^C1\d{3}/.test(sku)) ||
      sku.startsWith('DCN-');

    // Si el total extendido en CCW es igual al unitario por cantidad (ratio <= 1.05),
    // el Unit Net de Cisco YA ES el total por el plazo (Prepaid / Lump-sum consolidado).
    const isRatioConsolidated =
      rawExtCost > 0 && rawNetCiscoUnit > 0 && qty > 0 && (rawExtCost / (rawNetCiscoUnit * qty)) <= 1.05;

    // Solo se procesa como suscripción periódica multiplicada (tipo Meraki mensual) si:
    // 1) NO es explícitamente prepago ni consolidado en ratio
    // 2) Y el parser jerárquico lo marcó como periódica (ratio > 1.05) O es un SKU Meraki en catálogo
    const shouldCalculatePeriodic =
      !isExplicitPrepaid &&
      (isShadowPeriodic ||
        (!isRatioConsolidated &&
          (isPeriodicSubscription || (hierLine === undefined && isCloudSubscriptionSku(sku, nextDesc1)))));

    if (shouldCalculatePeriodic) {
      try {
        const next2 = next1 ? readMetadataRow(r + 2) : undefined;

        // Extrae el número entero de meses truncando el ".00"
        const months = detectedDurationMonths > 1
          ? detectedDurationMonths
          : extractInitialTermMonths(nextDesc1, next1?.part, next2?.desc, next2?.part, description, serviceDuration);

        detectedDurationMonths = months;
        isPeriodicSubscription = true;

        if (months > 1) {
          const formattedDur = months % 12 === 0 ? `${months / 12}Y` : `${months} Meses`;
          if (!finalDescription.includes(`(${formattedDur})`)) {
            finalDescription += ` (${formattedDur})`;
          }
        }

        // Multiplicación secuencial estricta de Precio Mensual * Meses * Qty (respaldo total contrato si list=0).
        // Al re-importar un libro ya cotizado (isPreviouslyProcessed), rawExtCost es Precio Venta con margen incluido,
        // por lo que jamás debe usarse como costo neto base si rawNetCiscoUnit ya fue restaurado.
        const fallbackContractNet =
          hasPromo && netCiscoUnit > 0
            ? netCiscoUnit * months
            : !isPreviouslyProcessed && rawExtCost > 0 && qty > 0 && rawExtCost > rawNetCiscoUnit * qty * 1.05
            ? rawExtCost / qty
            : (rawNetCiscoUnit > 0 ? rawNetCiscoUnit * months : 0);
        merakiResult = calculateMerakiLicenseCosts(
          unitListPrice,
          discPct,
          qty,
          months,
          lineEffectiveParams,
          rowOverride,
          fallbackContractNet
        );
        isMerakiHandled = true;
      } catch (err) {
        console.warn('[SaaS Look-Ahead Failsafe]: Falling back to standard calculation:', err);
        isMerakiHandled = false;
      }
    }

    if (isMerakiHandled && merakiResult) {
      originalProductTotal += merakiResult.netCiscoUnitCalculated * qty;
      calculatedProductTotal += merakiResult.precioVentaExtendido;

      items.push({
        rowIdx: r,
        lineNumber: effectiveLineNumber,
        partNumber: partNumStr,
        smartAccountMandatory: smartAccount,
        description: finalDescription,
        serviceDurationMonths: `${merakiResult.months} Months`,
        originalLeadTimeDays: leadTimeNum,
        transformedLeadTime,
        unitListPrice,
        pricingTerm,
        qty,
        netCiscoUnit: merakiResult.netCiscoUnitCalculated,
        discPct,
        parentGroup,
        detectedDurationMonths: merakiResult.months,
        realUnitCost: merakiResult.netCiscoUnitCalculated,
        isPeriodicSubscription: true,
        unitNetPriceCcw: rawNetCiscoUnit,
        extendedNetPriceCcw: rawExtCost,
        isFastTrackPromo: hasPromo,
        originalNetCiscoUnit: hasPromo ? (rawNetCiscoUnit * merakiResult.months) : undefined,
        fastTrackDiscountPct: hasPromo ? discPct : undefined,
        fastTrackSavings: hasPromo ? Number((((rawNetCiscoUnit * merakiResult.months) - merakiResult.netCiscoUnitCalculated) * qty).toFixed(2)) : undefined,
        effectiveInternacionPct,
        effectiveArancelPct,
        effectiveMargenPct,
        isCustomParamApplied: hasCustomLineParams,
        inheritedFromMotherLine: motherKey,
        ...(normalizeOverrideRule(rowOverride) ? { appliedRule: normalizeOverrideRule(rowOverride) } : {}),
        ...merakiResult,
      });
    } else {
      const standardDiscount = getDistinctColumnNumeric(worksheet, r, colMap.colDisc);
      if (!hasPromo && !isPreviouslyProcessed && hierLine && hierLine.realUnitCost > 0) {
        netCiscoUnit = hierLine.realUnitCost;
      }
      const baseNetCost = netCiscoUnit > 0
        ? netCiscoUnit
        : (rawNetCiscoUnit > 0 ? rawNetCiscoUnit : (unitListPrice > 0 ? unitListPrice * (1 - (standardDiscount / 100)) : 0));
      originalProductTotal += baseNetCost * qty;

      const calculated = calculateLineItemCosts(
        baseNetCost,
        qty,
        sku,
        description,
        lineEffectiveParams,
        rowOverride,
        effectiveLineNumber
      );

      calculatedProductTotal += calculated.precioVentaExtendido;

      items.push({
        rowIdx: r,
        lineNumber: effectiveLineNumber,
        partNumber: partNumStr,
        smartAccountMandatory: smartAccount,
        description: finalDescription,
        serviceDurationMonths: detectedDurationMonths > 1 ? `${detectedDurationMonths} Months` : serviceDuration,
        originalLeadTimeDays: leadTimeNum,
        transformedLeadTime,
        unitListPrice,
        pricingTerm,
        qty,
        netCiscoUnit: baseNetCost,
        discPct,
        parentGroup,
        detectedDurationMonths,
        realUnitCost: baseNetCost,
        isPeriodicSubscription: false,
        unitNetPriceCcw: rawNetCiscoUnit,
        extendedNetPriceCcw: rawExtCost,
        months: 1,
        isFastTrackPromo: hasPromo,
        originalNetCiscoUnit: hasPromo ? rawNetCiscoUnit : undefined,
        fastTrackDiscountPct: hasPromo ? discPct : undefined,
        fastTrackSavings: hasPromo ? Number(((rawNetCiscoUnit - netCiscoUnit) * qty).toFixed(2)) : undefined,
        effectiveInternacionPct,
        effectiveArancelPct,
        effectiveMargenPct,
        isCustomParamApplied: hasCustomLineParams,
        inheritedFromMotherLine: motherKey,
        ...(normalizeOverrideRule(rowOverride) ? { appliedRule: normalizeOverrideRule(rowOverride) } : {}),
        ...calculated,
      });
    }
  }

  // Regla Comercial Arancel Inteligente: si el Estimate contiene al menos una línea de Hardware
  // principal (en cualquier orden de líneas), los accesorios con arancel automático pasan a 0% arancel.
  // Si el Estimate solo tiene accesorios o licencias + accesorios, se mantiene el arancel (6%).
  if (
    !preserveSavedPrices &&
    (activeCalculationParams.exemptAccessoryArancelWithHardware ?? true) &&
    estimateHasMainHardware(items, overrides)
  ) {
    let adjustedTotal = 0;
    for (const item of items) {
      if (item.isInfoRow) continue;
      if (item.llevaArancel && item.appliedRule !== 'arancel') {
        item.llevaArancel = false;
        item.arancelExemptedByHardware = true;
        item.costoArancel = 0;
        if (item.netCiscoUnit > 0) {
          const itemMarginPct = item.effectiveMargenPct ?? activeCalculationParams.margenPct;
          const marginRate = itemMarginPct / 100;
          item.costoTotalUnitario = roundQuoteAmount(item.netCiscoUnit + item.costoInternacion);
          item.precioVentaUnitario = roundQuoteAmount(item.costoTotalUnitario / (1 - marginRate));
          item.precioVentaExtendido = roundQuoteAmount(item.precioVentaUnitario * item.qty);
        }
      }
      adjustedTotal += item.precioVentaExtendido;
    }
    calculatedProductTotal = adjustedTotal;
  }

  if (preserveSavedPrices) {
    calculatedProductTotal = 0;
    for (const item of items) {
      if (item.isInfoRow) continue;
      const saved = savedLinePrices.get(item.rowIdx);
      if (!saved) continue;
      const rowShadowKey = itemShadowKeyByRowIdx.get(item.rowIdx);
      const snapshot = (rowShadowKey ? shadowSnapshot[rowShadowKey] : undefined) ?? shadowSnapshot[item.lineNumber];
      item.precioVentaUnitario = saved.unit;
      item.precioVentaExtendido = saved.extended;
      if (snapshot) {
        item.costoInternacion = snapshot.internacion ?? item.costoInternacion;
        item.costoArancel = snapshot.arancel ?? item.costoArancel;
        item.costoTotalUnitario = snapshot.costo ?? item.costoTotalUnitario;
        item.isFastTrackPromo = snapshot.promocion === true;
        item.originalNetCiscoUnit = snapshot.netoOriginal;
        item.fastTrackDiscountPct = snapshot.descuentoPromocion;
        item.fastTrackSavings = snapshot.ahorro;
      }
      calculatedProductTotal += saved.extended;
    }
  }
  const roundedProductTotal = savedTotal ?? roundQuoteAmount(calculatedProductTotal);
  const roundedOriginalTotal = Math.round(originalProductTotal * 100) / 100;

  // Unified rounding policy: total must strictly match the sum of rounded line items (precioVentaExtendido)
  const finalCalculatedProductTotal = roundedProductTotal;

  // Resolver el plazo con la clasificación efectiva de cada línea.
  const leadResolvedItems = resolveEstimateItemsLeadTimes(items);
  for (let i = 0; i < items.length; i++) {
    items[i].transformedLeadTime = leadResolvedItems[i].transformedLeadTime;
  }

  const isOnlyLicensing = isPureLicensingQuote(items);

  const hasActiveCustomLines = Boolean(
    activeCalculationParams.parameterMode === 'custom_lines' &&
    activeCalculationParams.lineCustomParams &&
    Object.keys(activeCalculationParams.lineCustomParams).length > 0
  );

  const isRecalc = Boolean(
    isPreviouslyProcessed ||
    hasActiveCustomLines ||
    (activeCalculationParams && ((!isOnlyLicensing && activeCalculationParams.internacionPct !== 7.0) || activeCalculationParams.margenPct !== 5.0)) ||
    (overrides && Object.keys(overrides).length > 0)
  );

  const cleanBase = (fileName || 'Estimate.xlsx').replace(/\.[^/.]+$/, '');
  const parts = cleanBase.split(/[_.\s-]+/);
  const partnerFromName = parts[0] && !parts[0].match(/^(estimate|\d+)$/i) ? parts[0] : 'Intcomex';
  const clientFromName = parts[1] && !parts[1].match(/^(estimate|\d+)$/i) ? parts[1] : 'Cliente';
  const techFromName = parts.length >= 3 && !parts[2].match(/^(estimate|calc|recalc|int\d+|ma\d+|i\d+|m\d+|i\d+m\d+|\d+)$/i) ? parts[2] : 'Cisco';

  const effectiveRates = resolveEffectiveQuoteRates(activeCalculationParams, items);

  const outputFileName = generateQuotationFileName({
    partner: headerInfo?.companyName || partnerFromName,
    customerName: headerInfo?.customerName || clientFromName,
    technologyOrFamily: techFromName,
    dealId: headerInfo?.dealId,
    estimateId: headerInfo?.estimateId || 'ESTIMATE',
    internacionPct: effectiveRates.internacionPct,
    marginPct: effectiveRates.marginPct,
    arancelPct: effectiveRates.arancelPct,
    isRecalculated: isRecalc,
    isOnlyLicensing,
    params: activeCalculationParams,
    items,
  });

  const result: ProcessedEstimateResult = {
    fileName: outputFileName,
    headerInfo,
    items,
    originalProductTotal: roundedOriginalTotal,
    calculatedProductTotal: finalCalculatedProductTotal,
    serviceTotal: 0.0,
    subscriptionTotal: 0.0,
    finalTotalPrice: finalCalculatedProductTotal,
    headerRowIndex,
    workbookBuffer: arrayBuffer,
    isPreviouslyProcessed,
    preserveSavedPrices,
    priorParameters: isPreviouslyProcessed
      ? {
          margin: priorMargin,
          internacion: priorInternacion,
          arancel: priorArancel,
          timestamp: priorTimestamp,
        }
      : undefined,
    detectedAudit: isPreviouslyProcessed
      ? {
          previousMarginPct: priorMargin,
          previousInternacionPct: priorInternacion,
          previousArancelPct: priorArancel,
          processedAt: priorTimestamp,
          isRecalculated: true,
          parameterMode: priorParameterMode,
          lineCustomParams: priorLineCustomParams,
          hasCustomLineParams: Object.keys(priorLineCustomParams).length > 0,
        }
      : null,
  };

  return { result };
}

export const processEstimateWorkbook = parseEstimateWorkbook;

/**
 * Renders the Estimate items table, mother-line groupings with subtotals,
 * grand total, optional CLP reference, optional executive summary card,
 * and the 3 official legal footers.
 */
function renderEstimateTableAndFooters(
  worksheet: ExcelJS.Worksheet,
  items: EstimateLineItem[],
  calculatedProductTotal: number,
  exportOptions?: EstimateExportGroupingOptions,
  startHeaderRow: number = 13,
  preserveSavedPrices = false
): { totalRowIndex: number; finalTotal: number; renderedItems: EstimateLineItem[] } {
  // 1. Filtrar ítems si se seleccionó una Línea Madre específica (incluyendo sus filas info asociadas)
  let activeItems = items;
  if (exportOptions?.selectedLine && exportOptions.selectedLine !== 'ALL') {
    let lastObservedMother = '';
    activeItems = items.filter((it) => {
      if (it.isInfoRow) {
        const infoMother = it.inheritedFromMotherLine || (it.lineNumber ? getMotherLineKey(it.lineNumber) : lastObservedMother);
        return infoMother === exportOptions.selectedLine;
      }
      const mKey = getMotherLineKey(it.lineNumber);
      lastObservedMother = mKey;
      return mKey === exportOptions.selectedLine;
    });
  }

  const completeBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  const writeItemRow = (item: EstimateLineItem, r: number, isAlternate: boolean) => {
    const row = worksheet.getRow(r);
    const isMain = isMainLineItem(item ? item.lineNumber : '1.0');

    if (item.isInfoRow) {
      row.getCell(1).value = '';
      row.getCell(2).value = sanitizeExcelText(String(item.description || '').trim());
      row.getCell(3).value = '';
      row.getCell(4).value = '';
      row.getCell(5).value = '';
      row.getCell(6).value = '';
      row.getCell(7).value = '';
      row.height = 20;

      for (let c = 1; c <= 7; c++) {
        const cell = row.getCell(c);
        cell.border = completeBorder;
        if (isAlternate) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        }
      }
      row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
      try {
        worksheet.mergeCells(r, 2, r, 7);
      } catch {}
      const mergedCell = row.getCell(2);
      mergedCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: false, indent: 1 };
      mergedCell.font = { name: 'Arial', size: 8.5, italic: true, color: { argb: 'FF595959' } };
      return;
    }

    row.getCell(1).value = sanitizeExcelText(String(item.lineNumber || '').trim());
    row.getCell(2).value = sanitizeExcelText(String(item.partNumber || '').trim());
    row.getCell(3).value = sanitizeExcelText(String(item.description || '').trim());
    row.getCell(4).value = sanitizeExcelText(String(item.transformedLeadTime || '').trim());
    row.getCell(5).value = typeof item.qty === 'number' && !isNaN(item.qty) ? item.qty : 1;
    row.getCell(6).value = Number(item.precioVentaUnitario) || 0;
    const extendedPrice = Number(item.precioVentaExtendido) || 0;
    row.getCell(7).value = preserveSavedPrices ? extendedPrice : {
      formula: `ROUND(F${r}*E${r},2)`,
      result: extendedPrice,
    };

    const descStr = String(row.getCell(3).value || '');
    const lines = Math.max(1, Math.ceil(descStr.length / 36));
    row.height = lines > 1 ? Math.max(22, lines * 16) : 22;

    for (let c = 1; c <= 7; c++) {
      const cell = row.getCell(c);
      cell.border = completeBorder;

      if (isAlternate) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }

      if (c === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.font = {
          name: 'Arial',
          size: 9,
          bold: isMain,
          color: { argb: isMain ? 'FF000000' : 'FF475569' },
        };
      } else if (c === 2) {
        cell.alignment = {
          vertical: 'middle',
          horizontal: 'left',
          indent: isMain ? 0 : 1,
        };
        cell.font = {
          name: 'Arial',
          size: 9,
          bold: isMain,
          color: { argb: isMain ? 'FF000000' : 'FF334155' },
        };
      } else if (c === 3) {
        cell.alignment = {
          vertical: 'middle',
          horizontal: 'left',
          wrapText: true,
          indent: isMain ? 0 : 1,
        };
        cell.font = {
          name: 'Arial',
          size: 9,
          bold: false,
          color: { argb: 'FF1E293B' },
        };
      } else if (c === 4) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.font = {
          name: 'Arial',
          size: 8.5,
          bold: false,
          color: { argb: 'FF64748B' },
        };
      } else if (c === 5) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.font = {
          name: 'Arial',
          size: 9,
          bold: false,
          color: { argb: 'FF0F172A' },
        };
        cell.numFmt = '0';
      } else if (c === 6 || c === 7) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.font = {
          name: 'Arial',
          size: 9,
          bold: false,
          color: { argb: 'FF0F172A' },
        };
        cell.numFmt = '"$"#,##0.00';
      }
    }
  };

  let currentRow = startHeaderRow + 1;
  const subtotalCells: string[] = [];
  let calculatedGrandTotal = 0;

  if (exportOptions?.groupByLine) {
    // Agrupación por Línea Madre (con Subtotales por OC)
    const motherMap = new Map<string, EstimateLineItem[]>();
    let lastMotherKey = '';
    const leadingInfoRows: EstimateLineItem[] = [];

    for (const it of activeItems) {
      if (it.isInfoRow) {
        if (!lastMotherKey) {
          leadingInfoRows.push(it);
        } else {
          if (!motherMap.has(lastMotherKey)) motherMap.set(lastMotherKey, []);
          motherMap.get(lastMotherKey)!.push(it);
        }
        continue;
      }
      const mKey = getMotherLineKey(it.lineNumber) || '1.0';
      lastMotherKey = mKey;
      if (!motherMap.has(mKey)) motherMap.set(mKey, []);
      if (leadingInfoRows.length > 0) {
        motherMap.get(mKey)!.push(...leadingInfoRows.splice(0, leadingInfoRows.length));
      }
      motherMap.get(mKey)!.push(it);
    }
    if (leadingInfoRows.length > 0) {
      motherMap.set('1.0', leadingInfoRows);
    }

    const sortedKeys = Array.from(motherMap.keys()).sort(
      (a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0)
    );

    const headers7 = [
      'Line Number',
      'Part Number',
      'Description',
      'Estimated Lead Time (Weeks)',
      'Qty',
      'Unit Net Price',
      'Extended Net Price',
    ];

    const writeHeaderRow = (rowNumber: number) => {
      const headerRow = worksheet.getRow(rowNumber);
      headerRow.height = 26;
      for (let c = 1; c <= 7; c++) {
        const cell = headerRow.getCell(c);
        cell.value = headers7[c - 1];
        cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF1F1F1F' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFD9D9D9' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF94A3B8' } },
          bottom: { style: 'medium', color: { argb: 'FF475569' } },
          left: { style: 'thin', color: { argb: 'FF94A3B8' } },
          right: { style: 'thin', color: { argb: 'FF94A3B8' } },
        };
      }
    };

    for (let groupIdx = 0; groupIdx < sortedKeys.length; groupIdx++) {
      const motherKey = sortedKeys[groupIdx];
      const groupItems = motherMap.get(motherKey)!;

      // Para Línea 2.0 en adelante, repetimos el encabezado oficial de columnas
      // (Línea 1.0 ya tiene el encabezado principal de la fila 13)
      if (groupIdx > 0) {
        writeHeaderRow(currentRow);
        currentRow++;
      }

      // 1. Filas de productos e informativas del bloque
      const blockStartRow = currentRow;
      for (let idx = 0; idx < groupItems.length; idx++) {
        const it = groupItems[idx];
        writeItemRow(it, currentRow, idx % 2 === 1);
        currentRow++;
      }
      const blockEndRow = currentRow - 1;

      // 3. Fila de Subtotal de Línea Madre
      const subtotalRow = worksheet.getRow(currentRow);
      subtotalRow.height = 22;
      const groupSubtotal = roundQuoteAmount(
        groupItems.reduce((acc, it) => acc + (Number(it.precioVentaExtendido) || 0), 0)
      );
      calculatedGrandTotal += groupSubtotal;

      for (let c = 1; c <= 7; c++) {
        const cell = subtotalRow.getCell(c);
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF94A3B8' } },
          bottom: { style: 'thin', color: { argb: 'FF475569' } },
          left: c === 1 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
          right: c === 7 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
        };

        if (c === 2) {
          cell.value = `Subtotal Línea ${motherKey}:`;
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF1E293B' } };
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else if (c === 5) {
          cell.value = {
            formula: `SUM(E${blockStartRow}:E${blockEndRow})`,
            result: groupItems.reduce(
              (acc, it) => (it.isInfoRow ? acc : acc + (typeof it.qty === 'number' ? it.qty : 1)),
              0
            ),
          };
          cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF0F172A' } };
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
          cell.numFmt = '0';
        } else if (c === 7) {
          cell.value = {
            formula: `SUM(G${blockStartRow}:G${blockEndRow})`,
            result: groupSubtotal,
          };
          cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = '"$"#,##0.00';
        }
      }

      subtotalCells.push(`G${currentRow}`);
      currentRow++;

      // Espaciador sutil entre bloques
      const spacerRow = worksheet.getRow(currentRow);
      spacerRow.height = 10;
      currentRow++;
    }
  } else {
    // Modo Continuo Estándar (CCW original)
    for (let idx = 0; idx < activeItems.length; idx++) {
      const it = activeItems[idx];
      writeItemRow(it, currentRow, idx % 2 === 1);
      currentRow++;
    }
    calculatedGrandTotal =
      exportOptions?.selectedLine && exportOptions.selectedLine !== 'ALL'
        ? roundFinancial(
            activeItems.reduce(
              (sum, it) => sum + (it.isInfoRow ? 0 : it.precioVentaExtendido || 0),
              0
            )
          )
        : calculatedProductTotal;
  }

  // 4. Fila de Total General (Price Total:)
  const totalRowIndex = currentRow;
  const totalRow = worksheet.getRow(totalRowIndex);
  totalRow.height = 26;

  for (let c = 1; c <= 7; c++) {
    const cell = totalRow.getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };

    if (c === 2 || c === 5) {
      if (c === 2) {
        cell.value = 'Price Total:';
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    } else if (c === 7) {
      const fullHistoricalExport = preserveSavedPrices &&
        (!exportOptions?.selectedLine || exportOptions.selectedLine === 'ALL');
      const finalVal = fullHistoricalExport ? calculatedProductTotal : roundQuoteAmount(calculatedGrandTotal);
      if (fullHistoricalExport) {
        cell.value = finalVal;
        calculatedGrandTotal = finalVal;
      } else if (exportOptions?.groupByLine && subtotalCells.length > 0) {
        cell.value = {
          formula: `SUM(${subtotalCells.join(',')})`,
          result: finalVal,
        };
      } else {
        const firstDataRow = startHeaderRow + 1;
        const lastDataRow = totalRowIndex - 1;
        if (lastDataRow < firstDataRow) {
          cell.value = 0;
        } else {
          cell.value = {
            formula: `SUM(G${firstDataRow}:G${lastDataRow})`,
            result: finalVal,
          };
        }
      }
      cell.font = { name: 'Arial', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = '"$"#,##0.00';
    } else {
      cell.value = null;
    }
  }
  currentRow++;

  // 5. Idea 4: Fila Referencial en Pesos Chilenos (CLP) si está habilitada
  const clpRate = exportOptions?.clpExchangeRate || 0;
  if (clpRate > 0) {
    const clpRowIndex = currentRow;
    const clpRow = worksheet.getRow(clpRowIndex);
    clpRow.height = 22;

    for (let c = 1; c <= 7; c++) {
      const cell = clpRow.getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF0FDF4' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF86EFAC' } },
        bottom: { style: 'thin', color: { argb: 'FF86EFAC' } },
        left: c === 1 ? { style: 'thin', color: { argb: 'FF86EFAC' } } : undefined,
        right: c === 7 ? { style: 'thin', color: { argb: 'FF86EFAC' } } : undefined,
      };
    }

    safeUnmerge(worksheet, `A${clpRowIndex}:D${clpRowIndex}`);
    worksheet.getCell(`A${clpRowIndex}`).value = `Total Solución Referencial Moneda Local (T/C: $${clpRate} CLP/USD):`;
    worksheet.getCell(`A${clpRowIndex}`).font = {
      name: 'Arial',
      size: 9,
      bold: true,
      color: { argb: 'FF166534' },
    };
    worksheet.getCell(`A${clpRowIndex}`).alignment = { vertical: 'middle', horizontal: 'right' };
    worksheet.mergeCells(`A${clpRowIndex}:D${clpRowIndex}`);

    safeUnmerge(worksheet, `E${clpRowIndex}:G${clpRowIndex}`);
    const clpTotalVal = roundQuoteAmount(calculatedGrandTotal * clpRate, 'CLP');
    const clpCell = worksheet.getCell(`E${clpRowIndex}`);
    // Fórmula numérica estándar 100% compatible con Excel es-CL y en-US (sin CSE SUMPRODUCT ni TEXT dependiente de idioma)
    clpCell.value = {
      formula: `ROUND(G${totalRowIndex}*${clpRate},0)`,
      result: clpTotalVal,
    };
    clpCell.numFmt = '"$"#,##0" CLP"';
    clpCell.font = {
      name: 'Arial',
      size: 9.5,
      bold: true,
      color: { argb: 'FF166534' },
    };
    clpCell.alignment = { vertical: 'middle', horizontal: 'right' };
    worksheet.mergeCells(`E${clpRowIndex}:G${clpRowIndex}`);
    currentRow++;
  }

  // 7. Ordered Footers (Validity, Lead Time & Technical Validation)
  currentRow++; // Fila de separación
  const validityRow = currentRow;
  worksheet.getRow(validityRow).height = 16;
  safeUnmerge(worksheet, `A${validityRow}:G${validityRow}`);
  const validityCell = worksheet.getCell(`A${validityRow}`);
  validityCell.value = {
    richText: [
      {
        text: 'Validez de la Oferta: ',
        font: { name: 'Arial', size: 7.5, bold: true, color: { argb: 'FF334155' } },
      },
      {
        text: 'Esta cotización tiene una validez de ',
        font: { name: 'Arial', size: 7.5, italic: true, color: { argb: 'FF64748B' } },
      },
      {
        text: '14 días corridos',
        font: { name: 'Arial', size: 7.5, bold: true, italic: true, color: { argb: 'FFB91C1C' } },
      },
      {
        text: ' a contar de su fecha de emisión.',
        font: { name: 'Arial', size: 7.5, italic: true, color: { argb: 'FF64748B' } },
      },
    ],
  };
  validityCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
  validityCell.border = undefined as any;
  validityCell.fill = undefined as any;
  worksheet.mergeCells(`A${validityRow}:G${validityRow}`);
  currentRow++;

  const leadTimeNoticeRow = currentRow;
  worksheet.getRow(leadTimeNoticeRow).height = 16;
  safeUnmerge(worksheet, `A${leadTimeNoticeRow}:G${leadTimeNoticeRow}`);
  const leadTimeCell = worksheet.getCell(`A${leadTimeNoticeRow}`);
  leadTimeCell.value = {
    richText: [
      {
        text: 'Plazo de entrega: ',
        font: { name: 'Arial', size: 7.5, bold: true, color: { argb: 'FF334155' } },
      },
      {
        text: 'El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden.',
        font: { name: 'Arial', size: 7.5, italic: true, color: { argb: 'FF64748B' } },
      },
    ],
  };
  leadTimeCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
  leadTimeCell.border = undefined as any;
  leadTimeCell.fill = undefined as any;
  worksheet.mergeCells(`A${leadTimeNoticeRow}:G${leadTimeNoticeRow}`);
  currentRow++;

  const technicalValidationRow = currentRow;
  worksheet.getRow(technicalValidationRow).height = 30;
  safeUnmerge(worksheet, `A${technicalValidationRow}:G${technicalValidationRow}`);
  const technicalCell = worksheet.getCell(`A${technicalValidationRow}`);
  technicalCell.value = {
    richText: [
      {
        text: 'Validación Técnica y Responsabilidad: ',
        font: { name: 'Arial', size: 7.5, bold: true, color: { argb: 'FF334155' } },
      },
      {
        text: 'La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner.',
        font: { name: 'Arial', size: 7.5, italic: true, color: { argb: 'FF64748B' } },
      },
    ],
  };
  technicalCell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
  technicalCell.border = undefined as any;
  technicalCell.fill = undefined as any;
  worksheet.mergeCells(`A${technicalValidationRow}:G${technicalValidationRow}`);

  return {
    totalRowIndex,
    finalTotal: roundQuoteAmount(calculatedGrandTotal),
    renderedItems: activeItems,
  };
}

async function writeQuoteSnapshot(
  workbook: ExcelJS.Workbook,
  items: EstimateLineItem[],
  params: QuoteParameters,
  overrides?: Record<number, OverrideRuleType>
): Promise<void> {
  const existingMetaSheet = workbook.getWorksheet('sys_metadata');
  if (existingMetaSheet) {
    workbook.removeWorksheet(existingMetaSheet.id);
  }
  const metaSheet = workbook.addWorksheet('sys_metadata', { state: 'veryHidden' });

  const shadowLedger = items.map((item) => ({
    line: item.lineNumber,
    rule: overrides?.[item.rowIdx] ?? item.appliedRule ??
      (item.isIntangible ? 'intangible' : item.llevaArancel ? 'arancel' : 'equipo'),
    internacion: item.costoInternacion,
    arancel: item.costoArancel,
    costo: item.costoTotalUnitario,
    promocion: item.isFastTrackPromo || undefined,
    netoOriginal: item.originalNetCiscoUnit,
    descuentoPromocion: item.fastTrackDiscountPct,
    ahorro: item.fastTrackSavings,
    manzana: item.unitListPrice ?? 0,
    cereza: item.isFastTrackPromo
      ? (item.fastTrackDiscountPct ?? item.discPct ?? 0)
      : ((item.unitNetPriceCcw ?? 0) > 0 && (item.unitListPrice ?? 0) > 0
          ? ((1 - ((item.unitNetPriceCcw ?? 0) / item.unitListPrice)) * 100)
          : (item.discPct ?? 0)),
    pera: item.isPeriodicSubscription
      ? (item.isFastTrackPromo
          ? (item.months && item.months > 1
              ? roundFinancial((item.netCiscoUnit ?? 0) / item.months)
              : (item.netCiscoUnit ?? 0))
          : ((item.unitNetPriceCcw ?? 0) > 0
              ? item.unitNetPriceCcw
              : (item.months && item.months > 1
                  ? roundFinancial((item.netCiscoUnit ?? 0) / item.months)
                  : (item.netCiscoUnit ?? 0))))
      : (item.isFastTrackPromo
          ? (item.netCiscoUnit ?? item.realUnitCost ?? 0)
          : (item.realUnitCost ?? item.originalUnitCost ?? item.originalNetCiscoUnit ?? item.netCiscoUnit ?? 0)),
    mango: item.detectedDurationMonths ?? item.months ?? (parseInt(item.serviceDurationMonths, 10) || 1),
    sandia: Boolean(item.isPeriodicSubscription),
    limon: item.originalLeadTimeDays !== undefined && item.originalLeadTimeDays !== '' ? item.originalLeadTimeDays : 0,
    nuez: item.transformedLeadTime || '',
  }));

  const payload = {
    platano: params.targetMargin ?? params.margenPct,
    uva: params.internacionPct ?? 7.0,
    naranja: params.arancelPct ?? 6.0,
    kiwi: new Date().toISOString(),
    huerto: shadowLedger,
    token: 'cisco-ca-v2',
    pctUnit: 'percent',
    modo: params.parameterMode ?? 'standard',
    lineasCustom: params.lineCustomParams ?? {},
  };

  const jsonString = JSON.stringify(payload);
  const encodedPayload = await encodeSysMetadataPayload(jsonString);
  // Excel impone un límite estricto de 32,767 caracteres por celda: fragmentar en bloques de 30,000 en col A
  const CHUNK_LIMIT = 30000;
  for (let i = 0, rowIdx = 1; i < encodedPayload.length || rowIdx === 1; i += CHUNK_LIMIT, rowIdx++) {
    metaSheet.getCell(`A${rowIdx}`).value = encodedPayload.slice(i, i + CHUNK_LIMIT);
  }
  await metaSheet.protect('cisco-vault-hash-key', {});
}

/**
 * EXPORT GENERATOR: Called only when user clicks "Descargar Archivo".
 * Formats the 7 clean columns, styles, and creates the downloadable buffer.
 */
export async function generateOptimizedWorkbook(
  arrayBuffer: ArrayBuffer,
  params: QuoteParameters,
  fileName: string,
  overrides?: Record<number, OverrideRuleType>,
  promoNetPrices?: Record<number, number>,
  precomputedResult?: ProcessedEstimateResult,
  exportOptions?: EstimateExportGroupingOptions
): Promise<{ result: ProcessedEstimateResult; modifiedBuffer: ArrayBuffer }> {
  const workbook = await loadEstimateWorkbook(arrayBuffer, fileName);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('El archivo Excel no contiene ninguna hoja de cálculo válida.');
  }

  // 1. Parse Line Items using the unified parser, o reutilizar precomputedResult si ya está disponible en memoria
  const parsedResult =
    precomputedResult && Array.isArray(precomputedResult.items) && precomputedResult.items.length > 0
      ? precomputedResult
      : (
          await parseEstimateWorkbook(
            arrayBuffer,
            params,
            fileName,
            overrides,
            promoNetPrices
          )
        ).result;

  // Fijar la nueva arquitectura compacta ignorando el headerRowIndex original del CCW
  const EXPORT_HEADER_ROW = 13;
  const items = parsedResult.items;
  const headerInfo = parsedResult.headerInfo;
  const calculatedProductTotal = parsedResult.calculatedProductTotal;
  const originalProductTotal = parsedResult.originalProductTotal;

  // 2. Comprehensive Cleanup: Unmerge ALL existing merges in the entire worksheet first
  try {
    const merges = [...(worksheet.model.merges || [])];
    for (const range of merges) {
      try {
        worksheet.unMergeCells(range);
      } catch {}
    }
  } catch {}

  const maxScanRow = Math.max(worksheet.rowCount, EXPORT_HEADER_ROW + items.length + 50);
  const maxScanCol = Math.max(worksheet.columnCount, 40);

  // WIPE COLUMNS 8+ en cabecera superior (filas 1 a 5) para eliminar metadata duplicada sin iteraciones redundantes
  for (let r = 1; r <= 5; r++) {
    const row = worksheet.getRow(r);
    for (let c = 8; c <= maxScanCol; c++) {
      const cell = row.getCell(c);
      cell.value = null;
      cell.style = {};
      cell.border = undefined as any;
      cell.fill = { type: 'pattern', pattern: 'none' };
      if (cell.model) {
        delete (cell.model as any).formula;
        delete (cell.model as any).sharedFormula;
        delete (cell.model as any).formulaRange;
        delete (cell.model as any).richText;
        delete (cell.model as any).value;
      }
    }
  }

  // WIPE TOTAL: Elimina cualquier rastro del CCW original desde la fila 6 hacia abajo evitando instanciar celdas vacías
  for (let r = 6; r <= maxScanRow; r++) {
    const row = worksheet.getRow(r);
    row.height = 20;
    row.eachCell({ includeEmpty: false }, (cell) => {
      cell.value = null;
      cell.style = {};
      cell.border = undefined as any;
      cell.fill = { type: 'pattern', pattern: 'none' };
      if (cell.model) {
        delete (cell.model as any).formula;
        delete (cell.model as any).sharedFormula;
        delete (cell.model as any).formulaRange;
        delete (cell.model as any).richText;
        delete (cell.model as any).value;
      }
    });
  }

  // Set explicit column widths for the 7 core columns and hide/zero out columns 8+
  const colWidths = [14, 26, 48, 24, 12, 18, 20];
  for (let c = 1; c <= 7; c++) {
    worksheet.getColumn(c).width = colWidths[c - 1];
    worksheet.getColumn(c).hidden = false;
  }
  for (let c = 8; c <= maxScanCol; c++) {
    worksheet.getColumn(c).hidden = true;
    worksheet.getColumn(c).width = 0;
  }

  // 3. Write Table Headers (Row EXPORT_HEADER_ROW)
  const headers7 = [
    'Line Number',
    'Part Number',
    'Description',
    'Estimated Lead Time (Weeks)',
    'Qty',
    'Unit Net Price',
    'Extended Net Price',
  ];

  const headerRow = worksheet.getRow(EXPORT_HEADER_ROW);
  headerRow.height = 26;
  for (let c = 1; c <= 7; c++) {
    const cell = headerRow.getCell(c);
    cell.value = headers7[c - 1];
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF1F1F1F' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD9D9D9' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
  }

  // 4. Restore Clean Top Metadata (Rows 1 to 12)
  try {
    safeUnmerge(worksheet, 'A2:L2');
    safeUnmerge(worksheet, 'A2:G2');
    const titleCell = worksheet.getCell('A2');
    titleCell.value = 'Price Estimate';
    titleCell.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.border = undefined as any;
    worksheet.mergeCells('A2:G2');

    // Fila 3: Creador y Empresa (Dinámico y Fusión Horizontal)
    const normalizedHeader = normalizeEstimateHeaderInfo(headerInfo);
    safeUnmerge(worksheet, 'A3:D3');
    const creatorName = (normalizedHeader.customerName || '').trim();
    const companyName = (normalizedHeader.companyName || '').trim();
    worksheet.getCell('A3').value = sanitizeExcelText([creatorName, companyName].filter(Boolean).join(' | '));
    worksheet.getCell('A3').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    worksheet.getCell('A3').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.getCell('A3').border = undefined as any;
    worksheet.mergeCells('A3:D3');

    // Fila 4: Dirección Completa Concatenada (Limpieza de "0-0")
    safeUnmerge(worksheet, 'A4:D4');
    const cleanCity = (normalizedHeader.city || '').replace(/,?\s*0-0/g, '').trim();
    const fullAddress = [normalizedHeader.address, cleanCity, normalizedHeader.country]
      .filter(Boolean)
      .join(', ');
      
    worksheet.getCell('A4').value = sanitizeExcelText(fullAddress);
    worksheet.getCell('A4').font = { name: 'Arial', size: 9, color: { argb: 'FF334155' } };
    worksheet.getCell('A4').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.getCell('A4').border = undefined as any;
    worksheet.mergeCells('A4:D4');

    // Fila 5: Teléfono de Contacto
    safeUnmerge(worksheet, 'A5:D5');
    worksheet.getCell('A5').value = sanitizeExcelText(normalizedHeader.phone || '');
    worksheet.getCell('A5').font = { name: 'Arial', size: 9, color: { argb: 'FF475569' } };
    worksheet.getCell('A5').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.getCell('A5').border = undefined as any;
    worksheet.mergeCells('A5:D5');

    // Single Horizontal Red Disclaimer Banner on Row 7 (Merged A7:G7)
    safeUnmerge(worksheet, 'A7:G7');
    safeUnmerge(worksheet, 'A7:L7');
    const noticeCell = worksheet.getCell('A7');
    noticeCell.value = CISCO_ESTIMATE_LEGAL_NOTICE;
    noticeCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFBE123C' } };
    noticeCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    noticeCell.border = undefined as any;
    worksheet.mergeCells('A7:G7');

    // Rows 8-10: Clean Date & Metadata (Columns A and E-G)
    const cleanDate = (normalizedHeader.date || '').replace(/^date:\s*/i, '').trim();
    worksheet.getCell('A8').value = sanitizeExcelText('Date: ' + (cleanDate || '18-Aug-2026'));
    worksheet.getCell('A8').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    worksheet.getCell('A8').border = undefined as any;

    worksheet.getCell('E8').value = 'Estimate ID:';
    worksheet.getCell('E8').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    worksheet.getCell('E8').alignment = { horizontal: 'right', vertical: 'middle' };
    worksheet.getCell('E8').border = undefined as any;
    safeUnmerge(worksheet, 'F8:G8');
    worksheet.getCell('F8').value = sanitizeExcelText(headerInfo.estimateId);
    worksheet.getCell('F8').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    worksheet.getCell('F8').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.getCell('F8').border = undefined as any;
    worksheet.mergeCells('F8:G8');

    worksheet.getCell('E9').value = 'Deal ID:';
    worksheet.getCell('E9').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    worksheet.getCell('E9').alignment = { horizontal: 'right', vertical: 'middle' };
    worksheet.getCell('E9').border = undefined as any;
    safeUnmerge(worksheet, 'F9:G9');
    worksheet.getCell('F9').value = sanitizeExcelText(headerInfo.dealId);
    worksheet.getCell('F9').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    worksheet.getCell('F9').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.getCell('F9').border = undefined as any;
    worksheet.mergeCells('F9:G9');

    worksheet.getCell('E10').value = 'Price List:';
    worksheet.getCell('E10').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    worksheet.getCell('E10').alignment = { horizontal: 'right', vertical: 'middle' };
    worksheet.getCell('E10').border = undefined as any;
    safeUnmerge(worksheet, 'F10:G10');
    worksheet.getCell('F10').value = sanitizeExcelText(headerInfo.priceList);
    worksheet.getCell('F10').font = { name: 'Arial', size: 8.5, color: { argb: 'FF334155' } };
    worksheet.getCell('F10').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.getCell('F10').border = undefined as any;
    worksheet.mergeCells('F10:G10');

    // Ensure G11 is clean
    const cellG11 = worksheet.getCell('G11');
    cellG11.value = null;
    cellG11.style = {};

    // Row 12: Notice aligned to right immediately above "Extended Net Price"
    worksheet.getCell('G12').value = 'All prices are shown in USD';
    worksheet.getCell('G12').font = { name: 'Arial', size: 8.5, italic: true, color: { argb: 'FF475569' } };
    worksheet.getCell('G12').alignment = { horizontal: 'right', vertical: 'middle' };
    worksheet.getCell('G12').border = undefined as any;

  } catch (err) {
    console.warn('Metadata restoration note:', err);
  }

  // 5. Inject Intcomex Logo (Single instance, in A1 up to A3, non-duplicated)
  try {
    (worksheet as any)._media = [];
    if ((worksheet as any).model && (worksheet as any).model.media) {
      (worksheet as any).model.media = [];
    }

    const logoImageId = workbook.addImage({
      base64: INTCOMEX_LOGO_RAW_BASE64,
      extension: 'png',
    });

    worksheet.addImage(logoImageId, {
      tl: { col: 0, row: 0 },
      ext: { width: 143, height: 20 },
      editAs: 'oneCell',
    });
  } catch (e) {
    console.warn('Logo injection note:', e);
  }

  worksheet.views = [{ showGridLines: false }];

  // 6. Render Table Items, Mother-Line Groupings, Subtotals, Grand Total & Legal Footers
  const exportReadyItems = resolveEstimateItemsLeadTimes(items);
  const { finalTotal, renderedItems } = renderEstimateTableAndFooters(
    worksheet,
    exportReadyItems,
    calculatedProductTotal,
    exportOptions,
    EXPORT_HEADER_ROW,
    parsedResult.preserveSavedPrices
  );

  const snapshotParams =
    parsedResult.preserveSavedPrices && parsedResult.priorParameters
      ? {
          ...params,
          targetMargin: parsedResult.priorParameters.margin ?? params.targetMargin,
          margenPct: parsedResult.priorParameters.margin ?? params.margenPct,
          internacionPct: parsedResult.priorParameters.internacion ?? params.internacionPct,
          arancelPct: parsedResult.priorParameters.arancel ?? params.arancelPct,
          ...(parsedResult.detectedAudit?.parameterMode
            ? { parameterMode: parsedResult.detectedAudit.parameterMode }
            : {}),
          ...(parsedResult.detectedAudit?.lineCustomParams
            ? { lineCustomParams: parsedResult.detectedAudit.lineCustomParams }
            : {}),
        }
      : params;
  await writeQuoteSnapshot(workbook, renderedItems, snapshotParams, overrides);

  sanitizeWorkbookForExport(workbook);

  const buf = await workbook.xlsx.writeBuffer();
  const modifiedBuffer: ArrayBuffer =
    buf instanceof ArrayBuffer
      ? buf
      : (buf && (buf as any).buffer
        ? (buf as any).buffer.slice(
            (buf as any).byteOffset || 0,
            ((buf as any).byteOffset || 0) + ((buf as any).byteLength || (buf as any).length || 0)
          )
        : (new Uint8Array(buf).buffer as ArrayBuffer));

  // Regla Lead Time Digital: si todo el BOM es intangible (sin hardware físico), las licencias no exceden 5 días
  const leadResolvedItems = resolveEstimateItemsLeadTimes(items);
  for (let i = 0; i < items.length; i++) {
    items[i].transformedLeadTime = leadResolvedItems[i].transformedLeadTime;
  }

  const isOnlyLicensing = isPureLicensingQuote(items);

  const hasActiveCustomLines = Boolean(
    snapshotParams.parameterMode === 'custom_lines' &&
    snapshotParams.lineCustomParams &&
    Object.keys(snapshotParams.lineCustomParams).length > 0
  );

  const isRecalculated = Boolean(
    ((!isOnlyLicensing && snapshotParams.internacionPct !== 7.0) || snapshotParams.margenPct !== 5.0) ||
    hasActiveCustomLines ||
    (overrides && Object.keys(overrides).length > 0)
  );

  const cleanBase = fileName.replace(/\.[^/.]+$/, '');
  const parts = cleanBase.split(/[_.\s-]+/);
  const partnerFromName = parts[0] && !parts[0].match(/^(estimate|\d+)$/i) ? parts[0] : 'Intcomex';
  const clientFromName = parts[1] && !parts[1].match(/^(estimate|\d+)$/i) ? parts[1] : 'Cliente';
  const techFromName = parts.length >= 3 && !parts[2].match(/^(estimate|calc|recalc|int\d+|ma\d+|i\d+|m\d+|i\d+m\d+|\d+)$/i) ? parts[2] : 'Cisco';

  const effectiveRates = resolveEffectiveQuoteRates(snapshotParams, items);

  const outputFileName = generateQuotationFileName({
    partner: headerInfo?.companyName || partnerFromName,
    customerName: headerInfo?.customerName || clientFromName,
    technologyOrFamily: techFromName,
    dealId: headerInfo?.dealId,
    estimateId: headerInfo?.estimateId || 'ESTIMATE',
    internacionPct: effectiveRates.internacionPct,
    marginPct: effectiveRates.marginPct,
    arancelPct: effectiveRates.arancelPct,
    isRecalculated,
    isOnlyLicensing,
    params: snapshotParams,
    items,
  });

  const isSubsetExport = Boolean(exportOptions?.selectedLine && exportOptions.selectedLine !== 'ALL');
  const exportTotal = isSubsetExport ? finalTotal : calculatedProductTotal;
  const exportOriginalTotal = isSubsetExport
    ? roundQuoteAmount(renderedItems.reduce((sum, it) => sum + (it.isInfoRow ? 0 : (it.netCiscoUnit || 0) * (it.qty || 0)), 0))
    : roundQuoteAmount(originalProductTotal);

  const result: ProcessedEstimateResult = {
    fileName: outputFileName,
    headerInfo,
    items: isSubsetExport ? renderedItems : items,
    originalProductTotal: exportOriginalTotal,
    calculatedProductTotal: exportTotal,
    serviceTotal: 0.0,
    subscriptionTotal: 0.0,
    finalTotalPrice: exportTotal,
    headerRowIndex: EXPORT_HEADER_ROW,
    workbookBuffer: modifiedBuffer,
  };

  return { result, modifiedBuffer };
}

/**
 * Creates Sample Cisco CCW Estimate workbook.
 */
export async function createSampleEstimateWorkbook(): Promise<{
  arrayBuffer: ArrayBuffer;
  fileName: string;
}> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Price Estimate');

  try {
    const logoImageId = workbook.addImage({
      base64: INTCOMEX_LOGO_RAW_BASE64,
      extension: 'png',
    });

    worksheet.addImage(logoImageId, {
      tl: { col: 0, row: 0 },
      ext: { width: 160, height: 32 },
      editAs: 'oneCell',
    });
  } catch (e) {
    console.warn('Sample logo error:', e);
  }

  worksheet.getCell('A2').value = 'Price Estimate';
  worksheet.getCell('A2').font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF0F172A' } };
  worksheet.getCell('A2').alignment = { horizontal: 'center' };
  worksheet.mergeCells('A2:L2');

  worksheet.getCell('A3').value = 'Mauricio Skill';
  worksheet.getCell('A3').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  worksheet.getCell('A4').value = 'INTCOMEX CHILE SA';
  worksheet.getCell('A4').font = { name: 'Arial', size: 9, color: { argb: 'FF334155' } };
  worksheet.getCell('A5').value = 'ROSARIO NORTE 615, PISO 6';
  worksheet.getCell('A5').font = { name: 'Arial', size: 9, color: { argb: 'FF334155' } };
  worksheet.getCell('A6').value = 'SANTIAGO, 0-0';
  worksheet.getCell('A6').font = { name: 'Arial', size: 9, color: { argb: 'FF334155' } };
  worksheet.getCell('A7').value = 'CHILE';
  worksheet.getCell('A7').font = { name: 'Arial', size: 9, color: { argb: 'FF334155' } };
  worksheet.getCell('A8').value = 'Ph no:+56 223637100';
  worksheet.getCell('A8').font = { name: 'Arial', size: 9, color: { argb: 'FF475569' } };

  worksheet.getCell('L13').value = '011682708571Z';
  worksheet.getCell('L14').value = 'NA';
  worksheet.getCell('L15').value = 'Global Price List Latin America Availability (USD)';
  worksheet.getCell('A13').value = '09-Aug-2026';

  const headers = [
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
  ];

  const headerRow = worksheet.getRow(18);
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });

  const sampleData = [
    {
      line: '1.0',
      part: 'C9200L-24P-4G-E',
      smart: 'Required',
      desc: 'Catalyst 9200L 24-port PoE+ Network Essentials, with advanced enterprise routing and switching capabilities',
      dur: '---',
      leadDays: 35,
      listPrice: 2800.0,
      term: '',
      qty: 1,
      netPrice: 1400.0,
      disc: 50.0,
      extPrice: 1400.0,
    },
    {
      line: '1.1',
      part: 'C9200-STACK-BLANK',
      smart: '-',
      desc: 'Catalyst 9200 Blank Stack Module',
      dur: '---',
      leadDays: 14,
      listPrice: 50.0,
      term: '',
      qty: 1,
      netPrice: 25.0,
      disc: 50.0,
      extPrice: 25.0,
    },
    {
      line: '1.2',
      part: 'C9200L-DNA-E-24',
      smart: 'Required',
      desc: 'C9200L Cisco DNA Essentials, 24-port Term License for Network Visibility and Automation',
      dur: '36',
      leadDays: 1,
      listPrice: 380.0,
      term: '36 Mo',
      qty: 1,
      netPrice: 190.0,
      disc: 50.0,
      extPrice: 190.0,
    },
    {
      line: '2.0',
      part: 'NETWORK-PNP-LIC',
      smart: '-',
      desc: 'Network Plug and Play License',
      dur: '---',
      leadDays: 1,
      listPrice: 0.0,
      term: '',
      qty: 1,
      netPrice: 0.0,
      disc: 0.0,
      extPrice: 0.0,
    },
    {
      line: '3.0',
      part: 'CON-SNT-C920024E',
      smart: '-',
      desc: 'SNTC-8X5XNBD Catalyst 9200 24-port Enhanced Hardware and Software Support Agreement',
      dur: '36',
      leadDays: 1,
      listPrice: 680.0,
      term: '36 Mo',
      qty: 1,
      netPrice: 340.0,
      disc: 50.0,
      extPrice: 340.0,
    },
    {
      line: '4.0',
      part: 'PWR-C1-1100WAC=',
      smart: '-',
      desc: '1100W AC Config 1 Power Supply Spare Unit =',
      dur: '---',
      leadDays: 14,
      listPrice: 1200.0,
      term: '',
      qty: 2,
      netPrice: 600.0,
      disc: 50.0,
      extPrice: 1200.0,
    },
  ];

  sampleData.forEach((item, index) => {
    const rowNum = 19 + index;
    const row = worksheet.getRow(rowNum);
    row.getCell(1).value = item.line;
    row.getCell(2).value = item.part;
    row.getCell(3).value = item.smart;
    row.getCell(4).value = item.desc;
    row.getCell(5).value = item.dur;
    row.getCell(6).value = item.leadDays;
    row.getCell(7).value = item.listPrice;
    row.getCell(8).value = item.term;
    row.getCell(9).value = item.qty;
    row.getCell(10).value = item.netPrice;
    row.getCell(11).value = item.disc;
    row.getCell(12).value = item.extPrice;
  });

  worksheet.views = [{ showGridLines: false }];
  sanitizeWorkbookForExport(workbook);

  const buf = await workbook.xlsx.writeBuffer();
  const arrayBuffer = buf instanceof ArrayBuffer ? buf : (new Uint8Array(buf).buffer as ArrayBuffer);

  return {
    arrayBuffer,
    fileName: 'Intcomex_BancoDeChile_Estimate_CiscoCCW_2026.xlsx',
  };
}

/**
 * SYNTHESIZER: Builds an official 7-column Intcomex quotation workbook directly from
 * ProcessedEstimateResult (used when downloading estimates restored from Cloud History where raw CCW buffer is null).
 * Includes official logo, layout, Arial typography, formatting, and formulas.
 */
export async function synthesizeOfficialEstimateWorkbook(
  result: ProcessedEstimateResult,
  params: QuoteParameters,
  overrides?: Record<number, OverrideRuleType>,
  exportOptions?: EstimateExportGroupingOptions
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Price Estimate');

  worksheet.views = [{ showGridLines: false }];

  // 1. Column Widths
  worksheet.columns = [
    { width: 14 }, // Line Number
    { width: 26 }, // Part Number
    { width: 48 }, // Description
    { width: 24 }, // Estimated Lead Time
    { width: 12 }, // Qty
    { width: 18 }, // Unit Net Price
    { width: 20 }, // Extended Net Price
  ];

  // 2. Inject Intcomex Logo (Top-Left)
  try {
    const logoImageId = workbook.addImage({
      base64: INTCOMEX_LOGO_RAW_BASE64,
      extension: 'png',
    });

    worksheet.addImage(logoImageId, {
      tl: { col: 0, row: 0 },
      ext: { width: 143, height: 20 },
      editAs: 'oneCell',
    });
  } catch (e) {
    console.warn('Synthesizer logo injection note:', e);
  }

  // 3. Header Metadata
  const headerInfo: EstimateHeaderInfo = result.headerInfo || {
    companyName: 'Intcomex',
    customerName: 'Cliente Final',
    estimateId: 'ESTIMATE',
    dealId: 'NA',
    date: new Date().toLocaleDateString('es-CL'),
    priceList: 'GLOBAL PRICE LIST',
    address: '',
    city: '',
    country: '',
    phone: '',
  };

  const titleCell = worksheet.getCell('A2');
  titleCell.value = 'Price Estimate';
  titleCell.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.mergeCells('A2:G2');

  // Row 3: Creator | Partner
  const normalizedHeaderClean = normalizeEstimateHeaderInfo(headerInfo);
  const creatorName = (normalizedHeaderClean.customerName || '').trim();
  const companyName = (normalizedHeaderClean.companyName || '').trim();
  worksheet.getCell('A3').value = sanitizeExcelText([creatorName, companyName].filter(Boolean).join(' | ') || 'Intcomex');
  worksheet.getCell('A3').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  worksheet.getCell('A3').alignment = { horizontal: 'left', vertical: 'middle' };
  worksheet.mergeCells('A3:D3');

  // Row 4: Address
  const cleanCity = (normalizedHeaderClean.city || '').replace(/,?\s*0-0/g, '').trim();
  const fullAddress = [normalizedHeaderClean.address, cleanCity, normalizedHeaderClean.country]
    .filter(Boolean)
    .join(', ');
  if (fullAddress) {
    worksheet.getCell('A4').value = sanitizeExcelText(fullAddress);
    worksheet.getCell('A4').font = { name: 'Arial', size: 9, color: { argb: 'FF334155' } };
    worksheet.getCell('A4').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.mergeCells('A4:D4');
  }

  // Row 5: Phone
  if (normalizedHeaderClean.phone) {
    worksheet.getCell('A5').value = sanitizeExcelText(normalizedHeaderClean.phone);
    worksheet.getCell('A5').font = { name: 'Arial', size: 9, color: { argb: 'FF475569' } };
    worksheet.getCell('A5').alignment = { horizontal: 'left', vertical: 'middle' };
    worksheet.mergeCells('A5:D5');
  }

  // Row 7: Legal Disclaimer
  const noticeCell = worksheet.getCell('A7');
  noticeCell.value = CISCO_ESTIMATE_LEGAL_NOTICE;
  noticeCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFBE123C' } };
  noticeCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  worksheet.mergeCells('A7:G7');

  // Rows 8-10: Date & Metadata
  const cleanDate = (normalizedHeaderClean.date || '').replace(/^date:\s*/i, '').trim();
  worksheet.getCell('A8').value = sanitizeExcelText('Date: ' + (cleanDate || new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })));
  worksheet.getCell('A8').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };

  worksheet.getCell('E8').value = 'Estimate ID:';
  worksheet.getCell('E8').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
  worksheet.getCell('E8').alignment = { horizontal: 'right', vertical: 'middle' };
  worksheet.getCell('F8').value = sanitizeExcelText(headerInfo.estimateId || 'N/A');
  worksheet.getCell('F8').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  worksheet.getCell('F8').alignment = { horizontal: 'left', vertical: 'middle' };
  worksheet.mergeCells('F8:G8');

  worksheet.getCell('E9').value = 'Deal ID:';
  worksheet.getCell('E9').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
  worksheet.getCell('E9').alignment = { horizontal: 'right', vertical: 'middle' };
  worksheet.getCell('F9').value = sanitizeExcelText(headerInfo.dealId || 'N/A');
  worksheet.getCell('F9').font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  worksheet.getCell('F9').alignment = { horizontal: 'left', vertical: 'middle' };
  worksheet.mergeCells('F9:G9');

  worksheet.getCell('E10').value = 'Price List:';
  worksheet.getCell('E10').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
  worksheet.getCell('E10').alignment = { horizontal: 'right', vertical: 'middle' };
  worksheet.getCell('F10').value = sanitizeExcelText(headerInfo.priceList || 'GLOBAL PRICE LIST');
  worksheet.getCell('F10').font = { name: 'Arial', size: 8.5, color: { argb: 'FF334155' } };
  worksheet.getCell('F10').alignment = { horizontal: 'left', vertical: 'middle' };
  worksheet.mergeCells('F10:G10');

  // Row 12: Notice
  worksheet.getCell('G12').value = 'All prices are shown in USD';
  worksheet.getCell('G12').font = { name: 'Arial', size: 8.5, italic: true, color: { argb: 'FF475569' } };
  worksheet.getCell('G12').alignment = { horizontal: 'right', vertical: 'middle' };

  // 4. Table Headers on Row 13
  const EXPORT_HEADER_ROW = 13;
  const headers7 = [
    'Line Number',
    'Part Number',
    'Description',
    'Estimated Lead Time (Weeks)',
    'Qty',
    'Unit Net Price',
    'Extended Net Price',
  ];

  const headerRow = worksheet.getRow(EXPORT_HEADER_ROW);
  headerRow.height = 26;
  for (let c = 1; c <= 7; c++) {
    const cell = headerRow.getCell(c);
    cell.value = headers7[c - 1];
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF1F1F1F' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD9D9D9' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
  }

  // 5. Render Table Items, Mother-Line Groupings, Subtotals, Grand Total & Legal Footers
  const items = resolveEstimateItemsLeadTimes(result.items || []);
  const calculatedProductTotal = result.calculatedProductTotal || 0;
  const { renderedItems } = renderEstimateTableAndFooters(
    worksheet,
    items,
    calculatedProductTotal,
    exportOptions,
    EXPORT_HEADER_ROW,
    result.preserveSavedPrices
  );
  const snapshotParams: QuoteParameters =
    result.preserveSavedPrices && result.priorParameters
      ? {
          ...params,
          targetMargin: result.priorParameters.margin ?? params.targetMargin,
          margenPct: result.priorParameters.margin ?? params.margenPct,
          internacionPct: result.priorParameters.internacion ?? params.internacionPct,
          arancelPct: result.priorParameters.arancel ?? params.arancelPct,
          ...(result.detectedAudit?.parameterMode === 'custom_lines'
            ? {
                parameterMode: 'custom_lines' as const,
                lineCustomParams: result.detectedAudit.lineCustomParams,
              }
            : {}),
        }
      : params;
  await writeQuoteSnapshot(workbook, renderedItems, snapshotParams, overrides);

  sanitizeWorkbookForExport(workbook);

  const buf = await workbook.xlsx.writeBuffer();
  return buf instanceof ArrayBuffer ? buf : (new Uint8Array(buf).buffer as ArrayBuffer);
}
