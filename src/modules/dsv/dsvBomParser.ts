// ============================================================================
// CISCO AUTOMATED - UNIVERSAL CISCO DEAL BOM PARSER (.XLS & .XLSX)
// ============================================================================

import * as XLSX from 'xlsx';
import { safeParseFloat } from '../../core/calculations';

export interface RawBomItem {
  rowIdx: number;
  authorizationNumber: string; // Col A (0) - AUTHORIZATION NUMBER / Deal ID
  resellerName: string;        // Col C (2) - RESELLER NAME
  endUserName: string;         // Col E (4) - ENDUSER NAME
  lineNumber: string;          // Col F (5) - LINE# (e.g. 1.0, 1.0.1)
  magicKey: string;            // Col G (6) - MAGIC KEY
  ciscoSku: string;            // Col H (7) - CISCO SKU
  partNumber?: string;         // Alias for ciscoSku
  qty: number;                 // Col J (9) - QUANTITY
  durationMonths: number;      // Col K (10) - DURATION(Months)
  listPrice: number;           // Col O (14) - LIST_PRICE (Strictly unit list price)
  extendedListPrice?: number;  // Col P (15) - EXTENDED LIST PRICE
  unitNetPrice?: number;       // Col Q (16) - UNIT NET PRICE
  extendedNetPrice?: number;   // Col R (17) - EXTENDED NET PRICE
  distiDiscountPct: number;    // Col S (18) - DISTI DISCOUNT (%)
  billingModel?: string;       // Col X (23) - BILLING MODEL (ej: 'Prepaid Term')
  skuIdentifier?: string;      // Col Y (24) - SKU IDENTIFIER (ej: 'XAAS')
  description?: string;
  durationListPrice?: number;  // Col AD (29) - DURATION LIST PRICE
  durationNetPrice?: number;   // Col AE (30) - DURATION NET PRICE
  pricingTerm?: number;        // Col AF (31) - PRICING TERM
  distiDiscount?: number;      // Col S (18) - DISTI DISCOUNT
}

export interface RawBomParsedResult {
  fileName: string;
  dealIdFromBom: string;
  authorizationNumber: string;
  resellerName: string;
  endUserName: string;
  items: RawBomItem[];
}

export function sanitizeTrim(val: any): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function normalizeLineNumber(value: any): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return `${value}.0`;
  }
  const clean = String(value).trim().replace(/,/g, '.');
  if (/^\d+$/.test(clean)) {
    return `${clean}.0`;
  }
  return clean;
}

export function parseUniversalNumber(val: any): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  return safeParseFloat(val);
}

/**
 * Universal Deal BOM Parser: Supports legacy .xls (BIFF8/HTML/XML) and modern .xlsx
 */
export async function parseRawDealBom(
  arrayBuffer: ArrayBuffer,
  fileName: string
): Promise<RawBomParsedResult> {
  const workbook = XLSX.read(new Uint8Array(arrayBuffer), {
    type: 'array',
    raw: false,
    cellDates: true,
  });

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('El archivo no contiene ninguna hoja de cálculo válida.');
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const rawRows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

  if (!rawRows || rawRows.length === 0) {
    throw new Error('La hoja de cálculo está vacía.');
  }

  // 1. Extraer Deal ID del nombre del archivo (ej: 85890781_Cisco-Deal-BOM...)
  let dealIdFromBom = '';
  const filenameMatch = fileName.match(/^(\d{6,12})_/);
  if (filenameMatch && filenameMatch[1]) {
    dealIdFromBom = filenameMatch[1].trim();
  }

  let globalAuthNumber = dealIdFromBom;
  let globalResellerName = '';
  let globalEndUserName = '';

  // 2. Dynamic Header Row Detection
  let bestHeaderRowIndex = 0;
  let maxScore = 0;

  for (let r = 0; r < Math.min(rawRows.length, 30); r++) {
    const row = rawRows[r];
    if (!row || !Array.isArray(row)) continue;
    let score = 0;
    const rowStr = row.map((c) => sanitizeTrim(c).toUpperCase()).join(' ');

    if (rowStr.includes('AUTHORIZATION')) score += 3;
    if (rowStr.includes('RESELLER') || rowStr.includes('PARTNER') || rowStr.includes('CANAL')) score += 2;
    if (rowStr.includes('ENDUSER') || rowStr.includes('END USER') || rowStr.includes('CUSTOMER') || rowStr.includes('CLIENTE')) score += 2;
    if (rowStr.includes('LINE#') || rowStr.includes('LINE #')) score += 3;
    if (rowStr.includes('MAGIC KEY')) score += 2;
    if (rowStr.includes('CISCO SKU') || rowStr.includes('SKU')) score += 3;
    if (rowStr.includes('QUANTITY') || rowStr.includes('QTY')) score += 2;
    if (rowStr.includes('LIST_PRICE') || rowStr.includes('LIST PRICE')) score += 3;
    if (rowStr.includes('DISTI DISCOUNT')) score += 3;

    if (score > maxScore) {
      maxScore = score;
      bestHeaderRowIndex = r;
    }
  }

  // Pre-scan metadata rows before header row to detect partner/customer if present in key-value format
  for (let r = 0; r < Math.min(rawRows.length, 25); r++) {
    const row = rawRows[r];
    if (!row || !Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      const cellVal = sanitizeTrim(row[c]);
      if (!cellVal) continue;
      const mReseller = cellVal.match(/^(?:reseller|partner|canal)\s*(?:name)?\s*[:=]\s*(.+)$/i);
      if (mReseller && mReseller[1] && !globalResellerName) {
        globalResellerName = sanitizeTrim(mReseller[1]);
      }
      const mEndUser = cellVal.match(/^(?:end\s*user|end\s*customer|customer|cliente\s*final|cliente)\s*(?:name)?\s*[:=]\s*(.+)$/i);
      if (mEndUser && mEndUser[1] && !globalEndUserName) {
        globalEndUserName = sanitizeTrim(mEndUser[1]);
      }
    }
  }

  // Exact 0-based column indices according to official Cisco Deal BOM specification
  let colAuth = 0;        // Col A (0) - AUTHORIZATION NUMBER
  let colReseller = 2;    // Col C (2) - RESELLER NAME
  let colEndUser = 4;     // Col E (4) - ENDUSER NAME
  let colLine = 5;        // Col F (5) - LINE#
  let colMagicKey = 6;    // Col G (6) - MAGIC KEY
  let colSku = 7;         // Col H (7) - CISCO SKU
  let colQty = 9;         // Col J (9) - QUANTITY
  let colDuration = 10;   // Col K (10) - DURATION(Months)
  let colListPrice = 14;  // Col O (14) - LIST_PRICE
  let colExtList = -1;
  let colUnitNet = -1;
  let colExtNet = -1;
  let colDiscount = 18;   // Col S (18) - DISTI DISCOUNT
  let colBillingModel = -1;
  let colSkuIdentifier = -1;
  let colDurationListPrice = -1;
  let colDurationNetPrice = -1;
  let colPricingTerm = -1;
  let colDesc = -1;

  if (maxScore >= 4) {
    colAuth = -1;
    colReseller = -1;
    colEndUser = -1;
    colLine = -1;
    colMagicKey = -1;
    colSku = -1;
    colQty = -1;
    colDuration = -1;
    colListPrice = -1;
    colDiscount = -1;
    const matched = new Set<string>();
    const headerRow = rawRows[bestHeaderRowIndex] || [];
    headerRow.forEach((cellVal, colIdx) => {
      const text = sanitizeTrim(cellVal).toUpperCase();
      if (!text) return;

      if (!matched.has('auth') && (text === 'AUTHORIZATION NUMBER' || (text.includes('AUTHORIZATION') && !text.includes('DISTRIBUTOR')))) {
        colAuth = colIdx;
        matched.add('auth');
      } else if (
        !matched.has('reseller') && (
        text === 'RESELLER NAME' ||
        text === 'PARTNER NAME' ||
        text === 'RESELLER' ||
        text === 'PARTNER' ||
        text === 'CANAL' ||
        (text.includes('RESELLER') && text.includes('NAME')) ||
        (text.includes('PARTNER') && text.includes('NAME')))
      ) {
        colReseller = colIdx;
        matched.add('reseller');
      } else if (
        !matched.has('endUser') && (
        text === 'ENDUSER NAME' ||
        text === 'END USER NAME' ||
        text === 'END CUSTOMER NAME' ||
        text === 'CUSTOMER NAME' ||
        text === 'ENDUSER' ||
        text === 'END USER' ||
        text === 'END CUSTOMER' ||
        text === 'CUSTOMER' ||
        text === 'CLIENTE' ||
        text === 'CLIENTE FINAL' ||
        (text.includes('ENDUSER') && text.includes('NAME')) ||
        (text.includes('CUSTOMER') && text.includes('NAME')))
      ) {
        colEndUser = colIdx;
        matched.add('endUser');
      } else if (!matched.has('line') && (text === 'LINE#' || text === 'LINE #' || text === 'LINE NUMBER')) {
        colLine = colIdx;
        matched.add('line');
      } else if (!matched.has('magicKey') && text === 'MAGIC KEY' && !text.includes('SOFTLINK')) {
        colMagicKey = colIdx;
        matched.add('magicKey');
      } else if (!matched.has('sku') && (text === 'CISCO SKU' || (text.includes('SKU') && !text.includes('SPARE') && !text.includes('IDENTIFIER') && !text.includes('DISTRIBUTOR')))) {
        colSku = colIdx;
        matched.add('sku');
      } else if (!matched.has('qty') && (text === 'QUANTITY' || text === 'QTY')) {
        colQty = colIdx;
        matched.add('qty');
      } else if (!matched.has('duration') && (text === 'DURATION(MONTHS)' || text === 'DURATION (MONTHS)' || (text.includes('DURATION') && !text.includes('PRICE') && !text.includes('NET') && !text.includes('LIST')))) {
        colDuration = colIdx;
        matched.add('duration');
      } else if (
        !matched.has('listPrice') && (
        text === 'LIST_PRICE' ||
        text === 'LIST PRICE' ||
        text === 'UNIT LIST PRICE' ||
        (text.includes('LIST') && text.includes('PRICE') && !text.includes('EXTENDED') && !text.includes('ORIGINAL') && !text.includes('SPARE') && !text.includes('DURATION')))
      ) {
        colListPrice = colIdx;
        matched.add('listPrice');
      } else if (!matched.has('extList') && text.includes('EXTENDED') && text.includes('LIST') && text.includes('PRICE')) {
        colExtList = colIdx;
        matched.add('extList');
      } else if (!matched.has('unitNet') && text.includes('UNIT') && text.includes('NET') && text.includes('PRICE')) {
        colUnitNet = colIdx;
        matched.add('unitNet');
      } else if (!matched.has('extNet') && text.includes('EXTENDED') && text.includes('NET') && text.includes('PRICE')) {
        colExtNet = colIdx;
        matched.add('extNet');
      } else if (
        !matched.has('discount') &&
        (text === 'DISTI DISCOUNT' || text === 'DISTI DISCOUNT (%)' || text === 'DISTRIBUTOR DISCOUNT')
      ) {
        colDiscount = colIdx;
        matched.add('discount');
      } else if (!matched.has('billingModel') && (text === 'BILLING MODEL' || text === 'BILLING_MODEL' || (text.includes('BILLING') && text.includes('MODEL')))) {
        colBillingModel = colIdx;
        matched.add('billingModel');
      } else if (!matched.has('skuIdentifier') && (text === 'SKU IDENTIFIER' || text === 'SKU_IDENTIFIER' || text.includes('IDENTIFIER'))) {
        colSkuIdentifier = colIdx;
        matched.add('skuIdentifier');
      } else if (!matched.has('durationNet') && text.includes('DURATION') && text.includes('NET') && text.includes('PRICE') && !text.includes('ORIGINAL')) {
        colDurationNetPrice = colIdx;
        matched.add('durationNet');
      } else if (!matched.has('durationList') && text.includes('DURATION') && text.includes('LIST') && text.includes('PRICE') && !text.includes('ORIGINAL')) {
        colDurationListPrice = colIdx;
        matched.add('durationList');
      } else if (!matched.has('pricingTerm') && (text === 'PRICING TERM' || text === 'PRICING_TERM' || (text.includes('PRICING') && text.includes('TERM')))) {
        colPricingTerm = colIdx;
        matched.add('pricingTerm');
      } else if (!matched.has('desc') && (text === 'DESCRIPTION' || text === 'DESC' || text === 'PRODUCT DESCRIPTION')) {
        colDesc = colIdx;
        matched.add('desc');
      }
    });
    if (!matched.has('discount')) {
      headerRow.forEach((cellVal, colIdx) => {
        if (matched.has('discount')) return;
        const text = sanitizeTrim(cellVal).toUpperCase();
        if (text === 'DISCOUNT (%)' || (text.includes('DISCOUNT') && !text.includes('SPARE'))) {
          colDiscount = colIdx;
          matched.add('discount');
        }
      });
    }
  } else {
    // Fallback posicional estándar cuando no se encontró fila de cabecera reconocible
    colExtList = 15;
    colUnitNet = 16;
    colExtNet = 17;
    colBillingModel = 23;
    colSkuIdentifier = 24;
    colDurationListPrice = 29;
    colDurationNetPrice = 30;
    colPricingTerm = 31;
  }

  // 3. Extract items from rows
  const items: RawBomItem[] = [];

  for (let r = bestHeaderRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row.length === 0) continue;

    const skuStr = colSku !== -1 ? sanitizeTrim(row[colSku]) : '';
    const lineStr = colLine !== -1 ? normalizeLineNumber(row[colLine]) : '';

    const skuUpper = skuStr.toUpperCase();
    const lineUpper = lineStr.toUpperCase();

    // Check stop conditions (footer rows)
    if (
      lineUpper.includes('VALID THROUGH') ||
      lineUpper.includes('FOB POINT') ||
      lineUpper.includes('NOTES') ||
      lineUpper.includes('PRODUCT TOTAL') ||
      lineUpper.includes('TOTAL PRICE') ||
      skuUpper.includes('PRODUCT TOTAL') ||
      skuUpper.includes('TOTAL PRICE') ||
      skuUpper.includes('GRAND TOTAL')
    ) {
      break;
    }

    if (!skuStr || skuUpper === 'NONE' || skuUpper === '-' || skuUpper === 'CISCO SKU' || skuUpper === 'PRODUCT #' || skuUpper === 'SKU') {
      continue;
    }

    const authStr = colAuth !== -1 ? sanitizeTrim(row[colAuth]) : '';
    const resellerStr = colReseller !== -1 ? sanitizeTrim(row[colReseller]) : '';
    const endUserStr = colEndUser !== -1 ? sanitizeTrim(row[colEndUser]) : '';
    const magicKeyStr = colMagicKey !== -1 ? sanitizeTrim(row[colMagicKey]) : '';
    const descStr = colDesc !== -1 ? sanitizeTrim(row[colDesc]) : '';

    const rawQtyCell = colQty !== -1 ? row[colQty] : undefined;
    const qtyStr = sanitizeTrim(rawQtyCell);
    let qtyVal =
      typeof rawQtyCell === 'number' && Number.isFinite(rawQtyCell)
        ? Math.round(rawQtyCell)
        : qtyStr !== ''
        ? Math.round(safeParseFloat(qtyStr))
        : 1;
    if (!Number.isFinite(qtyVal) || qtyVal < 0) qtyVal = 1;

    const durationVal = colDuration !== -1 ? Math.round(safeParseFloat(row[colDuration])) : 0;
    const listVal = colListPrice !== -1 ? safeParseFloat(row[colListPrice]) : 0;
    const extListVal = colExtList !== -1 ? safeParseFloat(row[colExtList]) : 0;
    const unitNetVal = colUnitNet !== -1 ? safeParseFloat(row[colUnitNet]) : 0;
    const extNetVal = colExtNet !== -1 ? safeParseFloat(row[colExtNet]) : 0;
    let discountVal = 0;
    if (colDiscount !== -1) {
      const rawDiscVal = row[colDiscount];
      const discStr = sanitizeTrim(rawDiscVal);
      const cellAddr = XLSX.utils.encode_cell({ r, c: colDiscount });
      const cellMeta = worksheet[cellAddr];
      const fmtStr = String(cellMeta?.z || '');
      const hasPctFormat = discStr.includes('%') || fmtStr.includes('%') || String(cellMeta?.w || '').includes('%');
      discountVal = safeParseFloat(rawDiscVal);
      if (hasPctFormat && discountVal > 0 && discountVal <= 1 && !discStr.includes('%')) {
        discountVal = Number((discountVal * 100).toFixed(4));
      } else if (!hasPctFormat && typeof cellMeta?.v === 'number' && cellMeta.v > 0 && cellMeta.v < 1 && discountVal === cellMeta.v) {
        discountVal = Number((cellMeta.v * 100).toFixed(4));
      }
    }
    const billingModelVal = colBillingModel !== -1 ? sanitizeTrim(row[colBillingModel]) : '';
    const skuIdentifierVal = colSkuIdentifier !== -1 ? sanitizeTrim(row[colSkuIdentifier]) : '';

    const durationNetPrice = colDurationNetPrice !== -1 ? safeParseFloat(row[colDurationNetPrice]) : 0;
    const durationListPrice = colDurationListPrice !== -1 ? safeParseFloat(row[colDurationListPrice]) : 0;
    const pricingTermVal = colPricingTerm !== -1 ? Math.round(safeParseFloat(row[colPricingTerm])) : 0;
    const distiDiscount = discountVal;

    if (authStr && !globalAuthNumber) {
      globalAuthNumber = authStr;
      if (!dealIdFromBom) dealIdFromBom = authStr;
    }
    if (resellerStr && !globalResellerName) globalResellerName = resellerStr;
    if (endUserStr && !globalEndUserName) globalEndUserName = endUserStr;

    items.push({
      rowIdx: r + 1,
      authorizationNumber: authStr || globalAuthNumber,
      resellerName: resellerStr || globalResellerName,
      endUserName: endUserStr || globalEndUserName,
      lineNumber: lineStr || `${items.length + 1}.0`,
      magicKey: magicKeyStr,
      ciscoSku: skuStr,
      partNumber: skuStr,
      qty: qtyVal,
      durationMonths: durationVal,
      listPrice: listVal,
      extendedListPrice: extListVal,
      unitNetPrice: unitNetVal,
      extendedNetPrice: extNetVal,
      distiDiscountPct: discountVal,
      billingModel: billingModelVal,
      skuIdentifier: skuIdentifierVal,
      description: descStr,
      durationNetPrice,
      durationListPrice,
      pricingTerm: pricingTermVal,
      distiDiscount,
    });
  }

  // 4. Fallback: Si no se encontraron en celdas ni columnas, inferir de partes del nombre de archivo
  if (!globalResellerName || !globalEndUserName) {
    const cleanBase = fileName.replace(/\.[^/.]+$/, '');
    const parts = cleanBase.split(/[_.\s-]+/);
    const meaningful = parts.filter(
      (p) => !p.match(/^(cisco|deal|bom|pricing|details|estimate|\d+|dsv)$/i)
    );
    if (!globalResellerName && meaningful[0]) {
      globalResellerName = meaningful[0];
    }
    if (!globalEndUserName && meaningful[1]) {
      globalEndUserName = meaningful[1];
    }
  }

  return {
    fileName,
    dealIdFromBom: dealIdFromBom || globalAuthNumber || '',
    authorizationNumber: globalAuthNumber || dealIdFromBom || '',
    resellerName: globalResellerName || '',
    endUserName: globalEndUserName || '',
    items,
  };
}
