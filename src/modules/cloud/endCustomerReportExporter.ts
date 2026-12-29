// ============================================================================
// CISCO AUTOMATED - END CUSTOMER REPORT EXPORTER (.xlsx)
// Generates a clean 3-column Excel report containing ONLY:
//   1) Cliente Final
//   2) Lo que Cotizó
//   3) Cuándo se Cotizó
// Automatically hydrates detail_blocks when needed in bounded batches.
// ============================================================================

import type { CloudEstimateItem, CloudEstimateRecord } from './types';
import { hasCompleteEstimateDetail } from './estimateDetailBlocks';
import { loadEstimateVersionDetail } from './firestoreService';
import { recordCommercialFileEvent } from './edgeFirestoreClient';
import { CHILE_TIMEZONE, UNKNOWN_DATE_LABEL, compareDatesUnknownLast, parseDateBySource } from '../../utils/dateUtils';
import { isAppOffline } from '../../core/storage/offlineModeManager';

export type EndCustomerReportRowMode = 'per_item' | 'per_quote';

export interface EndCustomerReportRow {
  clientFinal: string;
  quotedWhat: string;
  quotedAt: string;
}

export interface HydratedEstimateItemsMap {
  [estimateKey: string]: CloudEstimateItem[];
}

export function normalizeTextForSearch(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function matchesEndCustomerQuery(clientFinalName?: string | null, query?: string | null): boolean {
  const cleanQuery = normalizeTextForSearch(query);
  if (!cleanQuery) return true;
  const cleanClient = normalizeTextForSearch(clientFinalName);
  if (!cleanClient) return false;
  return cleanClient.includes(cleanQuery);
}

/** Neutralizes potential Excel formula injection on untrusted text values. */
export function sanitizeExcelCellText(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/^[=+\-@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

export function formatReportQuoteDate(createdAt?: string | null): string {
  if (!createdAt || !String(createdAt).trim()) return UNKNOWN_DATE_LABEL;
  const parsed = parseDateBySource(createdAt, { source: 'auto', timeZone: CHILE_TIMEZONE });
  if (!parsed.isValid || !parsed.iso) return UNKNOWN_DATE_LABEL;
  try {
    const dt = new Date(parsed.iso);
    if (Number.isNaN(dt.getTime())) return UNKNOWN_DATE_LABEL;
    return new Intl.DateTimeFormat('es-CL', {
      timeZone: CHILE_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(dt);
  } catch {
    return parsed.iso.slice(0, 10);
  }
}

function formatSingleQuotedItem(item: CloudEstimateItem): string | null {
  const part = String(item.partNumber || '').trim();
  const desc = String(item.description || '').trim();
  const qty = Number(item.qty);

  if (item.isInfoRow && !part) return null;
  if (!part && !desc) return null;

  const qtyPrefix = Number.isFinite(qty) && qty > 0 ? `${qty}x ` : '';
  if (part && desc && desc.toLowerCase() !== part.toLowerCase()) {
    return `${qtyPrefix}${part} — ${desc}`;
  }
  if (part) {
    return `${qtyPrefix}${part}`;
  }
  return `${qtyPrefix}${desc}`;
}

export function getEstimateReportKey(est: CloudEstimateRecord): string {
  return String(est.id || est.estimateId || `${est.clientFinalName}_${est.createdAt}`).trim();
}

export function buildEndCustomerReportRows(
  estimates: CloudEstimateRecord[],
  hydratedItemsByKey: HydratedEstimateItemsMap = {},
  rowMode: EndCustomerReportRowMode = 'per_item'
): EndCustomerReportRow[] {
  const sorted = [...estimates].sort((a, b) => compareDatesUnknownLast(a.createdAt, b.createdAt, 'desc'));
  const rows: EndCustomerReportRow[] = [];

  for (const est of sorted) {
    const key = getEstimateReportKey(est);
    const clientFinal = sanitizeExcelCellText(est.clientFinalName || 'Sin Cliente Final');
    const quotedAt = formatReportQuoteDate(est.createdAt);

    const rawItems =
      Array.isArray(hydratedItemsByKey[key]) && hydratedItemsByKey[key].length > 0
        ? hydratedItemsByKey[key]
        : Array.isArray(est.items)
          ? est.items
          : [];

    const formattedItems = rawItems
      .map(formatSingleQuotedItem)
      .filter((line): line is string => Boolean(line));

    if (formattedItems.length === 0) {
      const fallbackText =
        String(est.modelName || '').trim() ||
        String(est.originalFileName || '').replace(/\.(xlsx|xls|csv)$/i, '').trim() ||
        'Cotización registrada';
      rows.push({
        clientFinal,
        quotedWhat: sanitizeExcelCellText(fallbackText),
        quotedAt,
      });
      continue;
    }

    if (rowMode === 'per_quote') {
      rows.push({
        clientFinal,
        quotedWhat: sanitizeExcelCellText(formattedItems.join('\n')),
        quotedAt,
      });
    } else {
      for (const line of formattedItems) {
        rows.push({
          clientFinal,
          quotedWhat: sanitizeExcelCellText(line),
          quotedAt,
        });
      }
    }
  }

  return rows;
}

/**
 * Hydrates missing detail_blocks for estimates that do not yet have their items inline.
 * Runs in small batches of 4 to stay gentle on Cloud DB read quota.
 */
export async function hydrateEstimatesForEndCustomerReport(
  estimates: CloudEstimateRecord[],
  onProgress?: (done: number, total: number) => void
): Promise<HydratedEstimateItemsMap> {
  const map: HydratedEstimateItemsMap = {};
  const toHydrate = estimates.filter((est) => {
    const hasInline = Array.isArray(est.items) && est.items.length > 0 && hasCompleteEstimateDetail(est);
    if (hasInline) return false;
    return Boolean(est.id || est.estimateId) && Boolean(est.detailManifest || !hasCompleteEstimateDetail(est));
  });

  if (toHydrate.length === 0 || isAppOffline()) {
    onProgress?.(toHydrate.length, toHydrate.length);
    return map;
  }

  const BATCH_SIZE = 4;
  onProgress?.(0, toHydrate.length);

  for (let i = 0; i < toHydrate.length; i += BATCH_SIZE) {
    const batch = toHydrate.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (est) => {
        const key = getEstimateReportKey(est);
        const estimateId = est.id || est.estimateId;
        if (!estimateId) return;
        const activeTag =
          est.activeVersionTag ||
          (est.activeVersion === 0 ? 'v0_RAW' : `v${est.activeVersion || 1}`);
        try {
          const res = await loadEstimateVersionDetail(estimateId, activeTag);
          if (res.success && res.data && Array.isArray(res.data.items) && res.data.items.length > 0) {
            map[key] = res.data.items;
          }
        } catch {
          // Graceful fallback to inline items / modelName
        }
      })
    );
    onProgress?.(Math.min(toHydrate.length, i + batch.length), toHydrate.length);
  }

  return map;
}

export async function buildEndCustomerReportWorkbook(rows: EndCustomerReportRow[]): Promise<Uint8Array> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = (ExcelJSModule as any).default || ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Cisco Automated';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Informe Cliente Final', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Cliente Final', key: 'clientFinal', width: 34 },
    { header: 'Lo que Cotizó', key: 'quotedWhat', width: 76 },
    { header: 'Cuándo se Cotizó', key: 'quotedAt', width: 20 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell: any) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'medium', color: { argb: 'FF38BDF8' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  rows.forEach((row, idx) => {
    const excelRow = sheet.addRow({
      clientFinal: row.clientFinal,
      quotedWhat: row.quotedWhat,
      quotedAt: row.quotedAt,
    });
    const isEven = idx % 2 === 1;
    excelRow.eachCell({ includeEmpty: true }, (cell: any, colNumber: number) => {
      cell.font = { size: 10, name: 'Calibri', color: { argb: 'FF0F172A' } };
      if (isEven) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.alignment = {
        vertical: 'top',
        horizontal: colNumber === 3 ? 'center' : 'left',
        wrapText: colNumber === 2,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 3 },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}

export function buildEndCustomerReportFilename(customerQuery: string): string {
  const slug = normalizeTextForSearch(customerQuery)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return `Informe_${slug || 'Clientes_Finales'}_${dateStamp}.xlsx`;
}

export async function downloadEndCustomerReportExcel(
  rows: EndCustomerReportRow[],
  customerQuery: string
): Promise<{ filename: string; savedViaDesktop: boolean; cancelled?: boolean }> {
  const bytes = await buildEndCustomerReportWorkbook(rows);
  const filename = buildEndCustomerReportFilename(customerQuery);

  const { getDesktopApi, saveDesktopBinaryFile } = await import('../../core/desktopBridge');
  if (getDesktopApi()) {
    const res = await saveDesktopBinaryFile(filename, bytes, 'Informe Cliente Final');
    if (res.cancelled) {
      return { filename, savedViaDesktop: true, cancelled: true };
    }
    if (!res.success) {
      throw new Error(res.error || 'No se pudo guardar el informe Excel en Desktop.');
    }
    void recordCommercialFileEvent('estimate-export', rows.length).catch(() => {});
    return { filename, savedViaDesktop: true };
  }

  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  void recordCommercialFileEvent('estimate-export', rows.length).catch(() => {});
  return { filename, savedViaDesktop: false };
}
