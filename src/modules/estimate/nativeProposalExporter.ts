// ============================================================================
// CISCO AUTOMATED v2.37.0 - NATIVE VECTOR PDF & POWERPOINT (.PPTX) EXPORTER
// Reemplaza window.print() por archivos reales vectoriales multipágina (.pdf)
// vía pdf-lib y presentaciones ejecutivas editables (.pptx) vía pptxgenjs.
// Ambas librerías se cargan 100% diferidas (lazy import) para mantener el chunk
// inicial liviano (< 950 KiB).
// ============================================================================

import type { ProcessedEstimateResult, QuoteParameters } from '../../core/types';
import {
  type CurrencyCode,
  type CurrencyConversionRates,
  DEFAULT_CURRENCY_RATES,
  convertQuoteLineTotal,
  convertQuoteTotal,
  convertUsdToCurrency,
  formatCurrencyAmount,
  getMotherLineKey,
  isCiscoServiceItem,
  isCloudSubscriptionSku,
  checkIsIntangible,
  roundFinancial,
  roundQuoteAmount,
  resolveEstimateItemLeadTime,
} from '../../core/calculations';

export interface ProposalExportMetadata {
  partnerName?: string;
  clientName?: string;
  currency?: CurrencyCode;
  rates?: CurrencyConversionRates;
  validityDays?: number;
  preparedBy?: string;
  selectedLine?: string;
  groupByLine?: boolean;
}

function sanitizePdfText(text: string): string {
  // Standard PDF Helvetica WinAnsi safe characters (strips unsupported Unicode emoji/glyphs)
  return String(text || '')
    .normalize('NFC')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(text: string, maxLen: number): string {
  const clean = sanitizePdfText(text);
  if (maxLen <= 3) return clean.slice(0, Math.max(0, maxLen));
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 3)}...` : clean;
}

function fitPdfText(text: string, font: any, fontSize: number, maxWidth: number): string {
  const clean = sanitizePdfText(text);
  if (!clean || font.widthOfTextAtSize(clean, fontSize) <= maxWidth) return clean;
  const ellipsis = '...';
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(clean.slice(0, mid) + ellipsis, fontSize) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${clean.slice(0, lo)}${ellipsis}` : '';
}

function computeConvertedCategoryTotals(
  result: ProcessedEstimateResult,
  currency: CurrencyCode,
  rates: CurrencyConversionRates
): { hardware: number; software: number; services: number; total: number } {
  const preserve = Boolean(result.preserveSavedPrices);
  let hardware = 0;
  let software = 0;
  let services = 0;
  for (const item of result.items || []) {
    if (item.isInfoRow) continue;
    const lineVal = convertQuoteLineTotal(item, currency, rates, preserve);
    const isSoft =
      item.isIntangible !== undefined
        ? Boolean(item.isIntangible)
        : checkIsIntangible(item.partNumber, item.description) || isCloudSubscriptionSku(item.partNumber);
    if (isSoft && isCiscoServiceItem(item.partNumber, item.description)) {
      services += lineVal;
    } else if (isSoft) {
      software += lineVal;
    } else {
      hardware += lineVal;
    }
  }
  const hwRounded = roundQuoteAmount(hardware, currency);
  const swRounded = roundQuoteAmount(software, currency);
  const svcRounded = roundQuoteAmount(services, currency);
  return {
    hardware: hwRounded,
    software: swRounded,
    services: svcRounded,
    total: roundQuoteAmount(hwRounded + swRounded + svcRounded, currency),
  };
}

/**
 * Formatea montos monetarios para celdas de tabla PDF sin truncar jamás ningún dígito.
 * Omite el sufijo redundante de moneda porque la cabecera de columna ya indica Unitario (USD/CLP/UF).
 */
export function formatPdfTableAmount(amount: number, currency: CurrencyCode): string {
  const formatted = sanitizePdfText(formatCurrencyAmount(amount, currency));
  if (currency === 'USD') {
    return formatted.replace(/\s*USD$/i, '').trim();
  }
  if (currency === 'CLP') {
    return formatted.replace(/\s*CLP$/i, '').trim();
  }
  return formatted;
}

function resolveFilteredProposalResult(
  result: ProcessedEstimateResult,
  selectedLine?: string
): ProcessedEstimateResult {
  if (!selectedLine || selectedLine === 'ALL') return result;
  let lastObservedMother = '';
  const filteredItems = result.items.filter((item) => {
    if (item.isInfoRow) {
      const infoMother = item.inheritedFromMotherLine || (item.lineNumber ? getMotherLineKey(item.lineNumber) : lastObservedMother);
      return infoMother === selectedLine;
    }
    const mKey = getMotherLineKey(item.lineNumber);
    lastObservedMother = mKey;
    return mKey === selectedLine;
  });
  const filteredProductTotal = roundFinancial(
    filteredItems.reduce((sum, item) => sum + (item.isInfoRow ? 0 : Number(item.precioVentaExtendido) || 0), 0)
  );
  return {
    ...result,
    items: filteredItems,
    calculatedProductTotal: filteredProductTotal,
  };
}

/**
 * Genera un documento PDF comercial vectorial multipágina con cabecera Intcomex/Cisco,
 * resumen ejecutivo por categoría (Hardware/Software/Servicios) y tabla paginada limpia.
 */
export async function generateCommercialPdfBuffer(
  result: ProcessedEstimateResult,
  _params: QuoteParameters,
  meta: ProposalExportMetadata = {}
): Promise<{ bytes: Uint8Array; filename: string; pageCount: number }> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');

  const currency: CurrencyCode = meta.currency || 'USD';
  const rates: CurrencyConversionRates = meta.rates || DEFAULT_CURRENCY_RATES;
  const partner = sanitizePdfText(meta.partnerName || result.headerInfo?.companyName || 'Partner Intcomex');
  const client = sanitizePdfText(meta.clientName || result.headerInfo?.customerName || 'Cliente Final');
  const estimateId = sanitizePdfText(result.headerInfo?.estimateId || 'N/A');
  const dealId = sanitizePdfText(result.headerInfo?.dealId || 'N/A');
  const validityDays = meta.validityDays ?? 14;
  const issueDate = new Date().toLocaleDateString('es-CL');

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`Propuesta Comercial Cisco - ${estimateId}`);
  pdfDoc.setAuthor(meta.preparedBy || 'Intcomex Chile - Cisco Automated');
  pdfDoc.setCreator('Cisco Automated v2.37.0');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 portrait
  const pageHeight = 841.89;
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;

  const darkNavy = rgb(0.05, 0.09, 0.17);
  const brandBlue = rgb(0.15, 0.39, 0.92);
  const slateText = rgb(0.2, 0.25, 0.33);
  const mutedText = rgb(0.42, 0.48, 0.56);
  const borderGray = rgb(0.84, 0.87, 0.91);
  const softBg = rgb(0.95, 0.97, 0.99);
  const emerald = rgb(0.04, 0.52, 0.36);

  const effectiveResult = resolveFilteredProposalResult(result, meta.selectedLine);
  const convertedCats = computeConvertedCategoryTotals(effectiveResult, currency, rates);
  const activeItems = effectiveResult.items.filter((i) => !i.isInfoRow);
  const preserveTotal = Boolean(
    effectiveResult.preserveSavedPrices && (!meta.selectedLine || meta.selectedLine === 'ALL')
  );
  const totalAmount =
    preserveTotal || activeItems.length === 0
      ? convertQuoteTotal(effectiveResult, currency, rates)
      : convertedCats.total;

  const drawHeader = (page: any, pageNum: number) => {
    page.drawRectangle({ x: 0, y: pageHeight - 74, width: pageWidth, height: 74, color: darkNavy });
    page.drawRectangle({ x: 0, y: pageHeight - 78, width: pageWidth, height: 4, color: brandBlue });
    page.drawText('INTCOMEX CHILE  |  PROPUESTA COMERCIAL CISCO', {
      x: margin,
      y: pageHeight - 34,
      size: 13,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText(`Estimate ID: ${estimateId}   |   Deal ID: ${dealId}   |   Fecha: ${issueDate}`, {
      x: margin,
      y: pageHeight - 54,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.75, 0.82, 0.95),
    });
    page.drawText(`Pag. ${pageNum}`, {
      x: pageWidth - margin - 42,
      y: pageHeight - 34,
      size: 8.5,
      font: fontBold,
      color: rgb(0.75, 0.82, 0.95),
    });
  };

  let pageNum = 1;
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  drawHeader(page, pageNum);

  let y = pageHeight - 102;

  // Bloque de datos comerciales + KPI Total
  page.drawRectangle({
    x: margin,
    y: y - 58,
    width: contentWidth,
    height: 62,
    color: softBg,
    borderColor: borderGray,
    borderWidth: 1,
  });
  page.drawText(`Partner / Canal: ${truncateText(partner, 42)}`, {
    x: margin + 12,
    y: y - 16,
    size: 9.5,
    font: fontBold,
    color: darkNavy,
  });
  page.drawText(`Cliente Final: ${truncateText(client, 44)}`, {
    x: margin + 12,
    y: y - 32,
    size: 9,
    font: fontRegular,
    color: slateText,
  });
  page.drawText(`Moneda: ${currency}   |   Lineas activas: ${activeItems.length}   |   Validez: ${validityDays} dias`, {
    x: margin + 12,
    y: y - 48,
    size: 8,
    font: fontRegular,
    color: mutedText,
  });

  const totalLabel = sanitizePdfText(formatCurrencyAmount(totalAmount, currency));
  page.drawText('INVERSION TOTAL NETA', {
    x: pageWidth - margin - 168,
    y: y - 18,
    size: 7.5,
    font: fontBold,
    color: mutedText,
  });
  const totalFontSize = totalLabel.length > 18 ? 11.5 : 13.5;
  page.drawText(totalLabel, {
    x: pageWidth - margin - 168,
    y: y - 40,
    size: totalFontSize,
    font: fontBold,
    color: emerald,
  });

  y -= 76;

  // Resumen por categoria reconciliado en moneda objetivo (Hardware + Software + Servicios === Total)
  const catCards = [
    { label: 'Hardware / Equipos', val: convertedCats.hardware },
    { label: 'Software / Licencias', val: convertedCats.software },
    { label: 'Servicios / SmartNet', val: convertedCats.services },
  ];
  const cardGap = 10;
  const cardW = (contentWidth - cardGap * 2) / 3;
  catCards.forEach((c, idx) => {
    const cx = margin + idx * (cardW + cardGap);
    page.drawRectangle({
      x: cx,
      y: y - 36,
      width: cardW,
      height: 38,
      color: rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText(c.label, { x: cx + 8, y: y - 13, size: 7.5, font: fontBold, color: mutedText });
    page.drawText(sanitizePdfText(formatCurrencyAmount(c.val, currency)), {
      x: cx + 8,
      y: y - 28,
      size: 10.5,
      font: fontBold,
      color: darkNavy,
    });
  });

  y -= 54;

  // Encabezado de tabla (columnas numéricas anchas para jamás truncar dígitos monetarios)
  const cols = [
    { x: margin + 3, label: 'Linea', w: 30, align: 'left' as const },
    { x: margin + 35, label: 'Part Number (SKU)', w: 102, align: 'left' as const },
    { x: margin + 139, label: 'Descripcion', w: 150, align: 'left' as const },
    { x: margin + 291, label: 'Entrega', w: 58, align: 'left' as const },
    { x: margin + 351, label: 'Qty', w: 24, align: 'right' as const },
    { x: margin + 377, label: `Unitario (${currency})`, w: 70, align: 'right' as const },
    { x: margin + 449, label: `Extendido (${currency})`, w: 72, align: 'right' as const },
  ];

  const drawRightAlignedAmount = (
    targetPage: any,
    text: string,
    col: { x: number; w: number },
    textY: number,
    font: any,
    color: any,
    baseSize = 6.8
  ) => {
    let size = baseSize;
    let width = font.widthOfTextAtSize(text, size);
    while (width > col.w - 2 && size > 5.0) {
      size = Number((size - 0.3).toFixed(1));
      width = font.widthOfTextAtSize(text, size);
    }
    const drawX = Math.max(col.x, col.x + col.w - width - 2);
    targetPage.drawText(text, { x: drawX, y: textY, size, font, color });
  };

  const drawTableHeader = (targetPage: any, topY: number) => {
    targetPage.drawRectangle({
      x: margin,
      y: topY - 18,
      width: contentWidth,
      height: 20,
      color: darkNavy,
    });
    for (const col of cols) {
      if (col.align === 'right') {
        const w = fontBold.widthOfTextAtSize(col.label, 7.2);
        targetPage.drawText(col.label, {
          x: Math.max(col.x, col.x + col.w - w - 2),
          y: topY - 12,
          size: 7.2,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
      } else {
        targetPage.drawText(col.label, {
          x: col.x,
          y: topY - 12,
          size: 7.2,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
      }
    }
    return topY - 22;
  };

  y = drawTableHeader(page, y);

  const shouldGroupByLine = Boolean(meta?.groupByLine);
  const blockStarts = new Map<number, { label: string; subtotal: number }>();
  if (shouldGroupByLine) {
    let currentKey: string | undefined;
    let block: { label: string; subtotal: number } | undefined;
    const occurrences = new Map<string, number>();
    for (const [index, item] of activeItems.entries()) {
      const mKey = getMotherLineKey(item.lineNumber);
      if (!block || currentKey !== mKey || /^\d+\.0$/.test(item.lineNumber?.trim() || '')) {
        currentKey = mKey;
        const occurrence = (occurrences.get(mKey) || 0) + 1;
        occurrences.set(mKey, occurrence);
        block = { label: occurrence === 1 ? mKey : `${mKey} (${occurrence})`, subtotal: 0 };
        blockStarts.set(index, block);
      }
      const extVal = convertQuoteLineTotal(item, currency, rates, Boolean(effectiveResult.preserveSavedPrices));
      block.subtotal = roundQuoteAmount(block.subtotal + extVal, currency);
    }
  }

  // Filas paginadas
  for (let i = 0; i < activeItems.length; i++) {
    const item = activeItems[i];
    const block = blockStarts.get(i);
    if (block) {
        if (y < 94) {
          pageNum++;
          page = pdfDoc.addPage([pageWidth, pageHeight]);
          drawHeader(page, pageNum);
          y = drawTableHeader(page, pageHeight - 98);
        }
        const grpHeight = 16;
        page.drawRectangle({
          x: margin,
          y: y - grpHeight + 3,
          width: contentWidth,
          height: grpHeight,
          color: rgb(0.91, 0.94, 0.99),
        });
        page.drawText(`BLOQUE LINEA ${block.label}`, {
          x: cols[0].x,
          y: y - 9,
          size: 7,
          font: fontBold,
          color: darkNavy,
        });
        drawRightAlignedAmount(
          page,
          `Subtotal: ${formatPdfTableAmount(block.subtotal, currency)}`,
          { x: cols[5].x, w: cols[5].w + cols[6].w + 2 },
          y - 9,
          fontBold,
          darkNavy,
          6.8
        );
        y -= grpHeight;
    }

    if (y < 76) {
      pageNum++;
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      drawHeader(page, pageNum);
      y = drawTableHeader(page, pageHeight - 98);
    }

    const rowHeight = 16;
    if (i % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: y - rowHeight + 3,
        width: contentWidth,
        height: rowHeight,
        color: softBg,
      });
    }

    const unitConverted = convertUsdToCurrency(item.precioVentaUnitario, currency, rates);
    const extConverted = convertQuoteLineTotal(item, currency, rates, Boolean(effectiveResult.preserveSavedPrices));
    const isMother = /^\d+\.0$/.test((item.lineNumber || '').trim());
    const rowFont = isMother ? fontBold : fontRegular;

    page.drawText(fitPdfText(item.lineNumber || '', rowFont, 6.8, cols[0].w - 2), { x: cols[0].x, y: y - 9, size: 6.8, font: rowFont, color: slateText });
    page.drawText(fitPdfText(item.partNumber || '', rowFont, 6.8, cols[1].w - 2), { x: cols[1].x, y: y - 9, size: 6.8, font: rowFont, color: darkNavy });
    page.drawText(fitPdfText(item.description || '', fontRegular, 6.8, cols[2].w - 2), { x: cols[2].x, y: y - 9, size: 6.8, font: fontRegular, color: slateText });
    page.drawText(fitPdfText(resolveEstimateItemLeadTime(item) || '-', fontRegular, 6.3, cols[3].w - 2), { x: cols[3].x, y: y - 9, size: 6.3, font: fontRegular, color: mutedText });
    drawRightAlignedAmount(page, String(item.qty || 0), cols[4], y - 9, rowFont, darkNavy, 6.8);
    drawRightAlignedAmount(page, formatPdfTableAmount(unitConverted, currency), cols[5], y - 9, fontRegular, slateText, 6.8);
    drawRightAlignedAmount(page, formatPdfTableAmount(extConverted, currency), cols[6], y - 9, fontBold, darkNavy, 6.8);

    y -= rowHeight;
  }

  // Fila Total + Condiciones Comerciales
  if (y < 92) {
    pageNum++;
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    drawHeader(page, pageNum);
    y = pageHeight - 104;
  }
  page.drawRectangle({
    x: margin,
    y: y - 22,
    width: contentWidth,
    height: 22,
    color: rgb(0.92, 0.98, 0.95),
    borderColor: emerald,
    borderWidth: 1,
  });
  page.drawText(`TOTAL COTIZACION (${currency})`, {
    x: margin + 10,
    y: y - 14,
    size: 9,
    font: fontBold,
    color: darkNavy,
  });
  const totalFormattedPdf = sanitizePdfText(formatCurrencyAmount(totalAmount, currency));
  const totalFooterWidth = fontBold.widthOfTextAtSize(totalFormattedPdf, 10);
  page.drawText(totalFormattedPdf, {
    x: Math.max(margin + 180, pageWidth - margin - totalFooterWidth - 10),
    y: y - 14,
    size: 10,
    font: fontBold,
    color: emerald,
  });

  page.drawText(
    `Condiciones: Valores netos + IVA. Validez ${validityDays} dias corridos. Precios y plazos sujetos a disponibilidad Cisco / Intcomex Chile.`,
    { x: margin, y: 34, size: 7, font: fontRegular, color: mutedText }
  );

  const bytes = await pdfDoc.save();
  const safeId = estimateId.replace(/[^A-Za-z0-9_-]/g, '_') || 'Estimate';
  return {
    bytes,
    filename: `Propuesta_Cisco_Intcomex_${safeId}_${currency}.pdf`,
    pageCount: pdfDoc.getPageCount(),
  };
}

/**
 * Genera una presentación PowerPoint (.pptx) ejecutiva de 4 láminas 100% editable
 * para comités comerciales y presentaciones a clientes/partners.
 */
export async function generateExecutivePptxBuffer(
  result: ProcessedEstimateResult,
  _params: QuoteParameters,
  meta: ProposalExportMetadata = {}
): Promise<{ buffer: ArrayBuffer; filename: string; slideCount: number }> {
  const pptxMod = await import('pptxgenjs');
  const PptxGenJS = pptxMod.default ?? (pptxMod as any);
  const pptx = new PptxGenJS();

  const currency: CurrencyCode = meta.currency || 'USD';
  const rates: CurrencyConversionRates = meta.rates || DEFAULT_CURRENCY_RATES;
  const partner = meta.partnerName || result.headerInfo?.companyName || 'Partner Intcomex';
  const client = meta.clientName || result.headerInfo?.customerName || 'Cliente Final';
  const estimateId = result.headerInfo?.estimateId || 'N/A';
  const dealId = result.headerInfo?.dealId || 'N/A';
  const validityDays = meta.validityDays ?? 14;
  const issueDate = new Date().toLocaleDateString('es-CL');

  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = `Propuesta Ejecutiva Cisco - ${client}`;
  pptx.author = meta.preparedBy || 'Intcomex Chile - Cisco Automated';

  const effectiveResult = resolveFilteredProposalResult(result, meta.selectedLine);
  const convertedCats = computeConvertedCategoryTotals(effectiveResult, currency, rates);
  const activeItems = effectiveResult.items.filter((i) => !i.isInfoRow);
  const preserveTotal = Boolean(
    effectiveResult.preserveSavedPrices && (!meta.selectedLine || meta.selectedLine === 'ALL')
  );
  const totalAmount =
    preserveTotal || activeItems.length === 0
      ? convertQuoteTotal(effectiveResult, currency, rates)
      : convertedCats.total;
  const hwTotal = convertedCats.hardware;
  const swTotal = convertedCats.software;
  const svcTotal = convertedCats.services;
  const baseDenom = totalAmount > 0 ? totalAmount : 1;

  // Slide 1: Portada Ejecutiva
  const slide1 = pptx.addSlide();
  slide1.background = { color: '0B1120' };
  slide1.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.18, fill: { color: '3B82F6' } });
  slide1.addText('PROPUESTA COMERCIAL CISCO', {
    x: 0.8, y: 1.5, w: 11.5, h: 0.8, fontSize: 36, bold: true, color: 'FFFFFF', fontFace: 'Arial',
  });
  slide1.addText(`${client}  •  Canal: ${partner}`, {
    x: 0.8, y: 2.45, w: 11.5, h: 0.6, fontSize: 20, color: '93C5FD', fontFace: 'Arial',
  });
  slide1.addText(
    `Estimate ID: ${estimateId}   |   Deal ID: ${dealId}   |   Emisión: ${issueDate}`,
    { x: 0.8, y: 3.3, w: 11.5, h: 0.45, fontSize: 13, color: '94A3B8', fontFace: 'Arial' }
  );
  slide1.addShape(pptx.ShapeType.roundRect, {
    x: 0.8, y: 4.5, w: 5.2, h: 1.6, fill: { color: '0F172A' }, line: { color: '10B981', width: 1.5 },
  });
  slide1.addText(`INVERSIÓN TOTAL NETA (${currency})`, {
    x: 1.05, y: 4.72, w: 4.7, h: 0.35, fontSize: 11, bold: true, color: '6EE7B7',
  });
  slide1.addText(formatCurrencyAmount(totalAmount, currency), {
    x: 1.05, y: 5.12, w: 4.7, h: 0.75, fontSize: 26, bold: true, color: 'FFFFFF',
  });
  slide1.addText('Intcomex Chile · División Cisco Automated Enterprise', {
    x: 0.8, y: 6.75, w: 11.5, h: 0.4, fontSize: 11, color: '64748B',
  });

  // Slide 2: Resumen Ejecutivo & Composición de la Inversión
  const slide2 = pptx.addSlide();
  slide2.background = { color: '0F172A' };
  slide2.addText('Resumen Ejecutivo y Composición Tecnológica', {
    x: 0.6, y: 0.4, w: 12.0, h: 0.6, fontSize: 24, bold: true, color: 'FFFFFF',
  });
  const mixCards = [
    { title: 'Hardware / Infraestructura', value: formatCurrencyAmount(hwTotal, currency), pct: `${((hwTotal / baseDenom) * 100).toFixed(1)}%`, color: '3B82F6' },
    { title: 'Software / Licenciamiento', value: formatCurrencyAmount(swTotal, currency), pct: `${((swTotal / baseDenom) * 100).toFixed(1)}%`, color: 'A855F7' },
    { title: 'Servicios / SmartNet', value: formatCurrencyAmount(svcTotal, currency), pct: `${((svcTotal / baseDenom) * 100).toFixed(1)}%`, color: '10B981' },
  ];
  mixCards.forEach((card, idx) => {
    const x = 0.6 + idx * 4.1;
    slide2.addShape(pptx.ShapeType.roundRect, {
      x, y: 1.4, w: 3.85, h: 2.3, fill: { color: '1E293B' }, line: { color: card.color, width: 1.5 },
    });
    slide2.addText(card.title, { x: x + 0.25, y: 1.65, w: 3.35, h: 0.4, fontSize: 12, bold: true, color: 'CBD5E1' });
    slide2.addText(card.value, { x: x + 0.25, y: 2.15, w: 3.35, h: 0.65, fontSize: 20, bold: true, color: 'FFFFFF' });
    slide2.addText(`Participación: ${card.pct}`, { x: x + 0.25, y: 2.95, w: 3.35, h: 0.35, fontSize: 12, color: card.color, bold: true });
  });
  slide2.addText(
    `Total líneas cotizadas: ${activeItems.length}   •   Validez de oferta: ${validityDays} días corridos   •   Moneda de presentación: ${currency}`,
    { x: 0.6, y: 4.25, w: 12.0, h: 0.5, fontSize: 13, color: '94A3B8' }
  );

  // Slides 3..N: Detalle BOM paginado (14 filas por lámina) con fila de Total General al cierre
  const ROWS_PER_SLIDE = 14;
  const totalBomSlides = Math.max(1, Math.ceil(activeItems.length / ROWS_PER_SLIDE));
  for (let pageIdx = 0; pageIdx < totalBomSlides; pageIdx++) {
    const bomSlide = pptx.addSlide();
    bomSlide.background = { color: '0F172A' };
    const startIdx = pageIdx * ROWS_PER_SLIDE;
    const slice = activeItems.slice(startIdx, startIdx + ROWS_PER_SLIDE);
    const pageSuffix = totalBomSlides > 1 ? ` (${pageIdx + 1}/${totalBomSlides})` : '';
    bomSlide.addText(`Detalle de Arquitectura y Equipamiento${pageSuffix}`, {
      x: 0.6, y: 0.35, w: 12.0, h: 0.55, fontSize: 20, bold: true, color: 'FFFFFF',
    });
    const tableRows: any[][] = [
      [
        { text: 'Línea', options: { bold: true, color: 'FFFFFF', fill: { color: '1E3A8A' } } },
        { text: 'SKU Cisco', options: { bold: true, color: 'FFFFFF', fill: { color: '1E3A8A' } } },
        { text: 'Descripción', options: { bold: true, color: 'FFFFFF', fill: { color: '1E3A8A' } } },
        { text: 'Qty', options: { bold: true, color: 'FFFFFF', fill: { color: '1E3A8A' }, align: 'center' } },
        { text: `Extendido (${currency})`, options: { bold: true, color: 'FFFFFF', fill: { color: '1E3A8A' }, align: 'right' } },
      ],
    ];
    slice.forEach((item, idx) => {
      const ext = convertQuoteLineTotal(item, currency, rates, Boolean(effectiveResult.preserveSavedPrices));
      const fill = idx % 2 === 0 ? '1E293B' : '0F172A';
      tableRows.push([
        { text: item.lineNumber || '-', options: { color: 'CBD5E1', fill: { color: fill } } },
        { text: item.partNumber || '-', options: { bold: true, color: 'FFFFFF', fill: { color: fill } } },
        { text: (item.description || '').slice(0, 58), options: { color: 'CBD5E1', fill: { color: fill } } },
        { text: String(item.qty || 0), options: { color: 'FFFFFF', fill: { color: fill }, align: 'center' } },
        { text: formatCurrencyAmount(ext, currency), options: { bold: true, color: '6EE7B7', fill: { color: fill }, align: 'right' } },
      ]);
    });
    if (pageIdx === totalBomSlides - 1) {
      tableRows.push([
        { text: '', options: { fill: { color: '064E3B' } } },
        { text: `TOTAL (${currency})`, options: { bold: true, color: 'FFFFFF', fill: { color: '064E3B' } } },
        { text: `${activeItems.length} líneas cotizadas`, options: { color: 'A7F3D0', fill: { color: '064E3B' } } },
        { text: '', options: { fill: { color: '064E3B' } } },
        { text: formatCurrencyAmount(totalAmount, currency), options: { bold: true, color: 'FFFFFF', fill: { color: '064E3B' }, align: 'right' } },
      ]);
    }
    bomSlide.addTable(tableRows, {
      x: 0.6, y: 1.05, w: 12.1, fontSize: 10, border: { pt: 0.5, color: '334155' },
      colW: [0.9, 2.5, 5.7, 0.8, 2.2],
    });
  }

  // Última lámina: Condiciones Comerciales y Próximos Pasos
  const slide4 = pptx.addSlide();
  slide4.background = { color: '0B1120' };
  slide4.addText('Condiciones Comerciales y Próximos Pasos', {
    x: 0.8, y: 0.6, w: 11.5, h: 0.6, fontSize: 24, bold: true, color: 'FFFFFF',
  });
  slide4.addText(
    [
      { text: `• Oferta válida por ${validityDays} días corridos desde ${issueDate}.\n`, options: { fontSize: 15, color: 'E2E8F0', breakLine: true } },
      { text: `• Valores expresados en ${currency} netos (+ IVA según legislación vigente en Chile).\n`, options: { fontSize: 15, color: 'E2E8F0', breakLine: true } },
      { text: '• Plazos de entrega sujetos a disponibilidad de fábrica Cisco y bodega Intcomex (E1/ED).\n', options: { fontSize: 15, color: 'E2E8F0', breakLine: true } },
      { text: '• Licenciamiento y contratos SmartNet con entrega digital inmediata tras emisión de OC.\n', options: { fontSize: 15, color: 'E2E8F0', breakLine: true } },
      { text: `• Referencia oficial: Estimate ${estimateId} / Deal ${dealId}.`, options: { fontSize: 15, color: '93C5FD' } },
    ],
    { x: 0.8, y: 1.6, w: 11.5, h: 4.5, paraSpaceAfter: 12 }
  );

  const output = await pptx.write({ outputType: 'arraybuffer' });
  const buffer: ArrayBuffer =
    output instanceof ArrayBuffer
      ? output
      : new Uint8Array(
          (output as Uint8Array).buffer,
          (output as Uint8Array).byteOffset,
          (output as Uint8Array).byteLength
        ).slice().buffer;
  const safeId = estimateId.replace(/[^A-Za-z0-9_-]/g, '_') || 'Estimate';
  return {
    buffer,
    filename: `Presentacion_Ejecutiva_Cisco_${safeId}_${currency}.pptx`,
    slideCount: 3 + totalBomSlides,
  };
}
