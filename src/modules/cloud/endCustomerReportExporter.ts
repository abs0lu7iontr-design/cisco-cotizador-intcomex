// ============================================================================
// CISCO AUTOMATED - MODERN END CUSTOMER REPORT EXPORTER (.xlsx)
// Features:
//  - 4-tier equipment hydration (inline -> local SQLite/IDB -> version detail ->
//    legacy root document / v0_RAW) so real Cisco SKUs are always recovered.
//  - Anti-pollution fallback: never leaks Partner or End Customer filenames
//    into the quoted equipment column.
//  - Multi-filter support: End Customer, Partner, PM/Creator, Period / Custom
//    Date Range, SKU/Equipment keyword, Main Equipment Only, Min Amount USD.
//  - Modern 2-sheet Executive Excel (.xlsx): "Resumen Ejecutivo" + "Detalle Cotizado"
//    with final customer sale values (USD), Top SKUs summary & live SUM formulas.
// ============================================================================

import type { CloudEstimateItem, CloudEstimateRecord } from './types';
import { hasCompleteEstimateDetail } from './estimateDetailBlocks';
import {
  buildEstimateDocId,
  getLocalEstimatesCache,
  getLocalEstimateVersionDetail,
  hydrateEstimateVersionsVaultFromIdb,
  loadEstimateVersionDetail,
} from './firestoreService';
import { readFirestoreEstimateBlocks } from './firestoreEstimateBlocks';
import { doc, getDoc, recordCommercialFileEvent } from './edgeFirestoreClient';
import { getFirestoreInstance } from './firebaseConfig';
import { isCiscoAccessorySku } from '../../core/ciscoAccessoriesCatalog';
import { formatPartnerName } from '../../utils/partnerDbUtils';
import {
  CHILE_TIMEZONE,
  UNKNOWN_DATE_LABEL,
  compareDatesUnknownLast,
  matchesPeriodFilter,
  parseDateBySource,
} from '../../utils/dateUtils';
import { isAppOffline } from '../../core/storage/offlineModeManager';
import type { CommercialExecutiveReport } from './commercialExecutiveReport';
import type { CommercialReportCharts } from './commercialReportCharts';

export type EndCustomerReportRowMode = 'per_item' | 'per_quote';

export interface EndCustomerReportFilters {
  customerQuery: string;
  partnerFilter: string; // 'all' or formatted partner name
  customers?: readonly string[]; // empty = all
  partners?: readonly string[]; // empty = all
  creatorFilter: string; // 'all' or username lowercase
  periodFilter: string; // 'all' | 'custom' | 'Q1'..'Q4' | 'YYYY-MM'
  dateFrom?: string; // 'YYYY-MM-DD' when periodFilter === 'custom'
  dateTo?: string; // 'YYYY-MM-DD' when periodFilter === 'custom'
  skuQuery: string; // keyword over SKU / description / model
  onlyMainEquipment: boolean;
  minAmountUsd?: number;
}

export interface EndCustomerReportColumnOptions {
  includeFinalValues: boolean;
  includePartner: boolean;
  includeEstimateRef: boolean;
  includeCreator: boolean;
}

export interface EndCustomerReportRow {
  estimateKey: string;
  clientFinal: string;
  sku: string;
  description: string;
  qty: number;
  quotedWhat: string;
  unitFinalUsd: number | null;
  totalFinalUsd: number | null;
  quotedAt: string;
  partner: string;
  estimateRef: string;
  creator: string;
  isFallbackRow?: boolean;
}

export interface EndCustomerReportSummary {
  quotesCount: number;
  rowsCount: number;
  totalUnits: number;
  totalFinalUsd: number;
  uniqueCustomers: number;
  uniquePartners: number;
  topEquipment: Array<{
    sku: string;
    description: string;
    quotesCount: number;
    totalQty: number;
    totalFinalUsd: number;
  }>;
}

export interface HydratedEstimateItemsMap {
  [estimateKey: string]: CloudEstimateItem[];
}

export const DEFAULT_REPORT_FILTERS: EndCustomerReportFilters = {
  customerQuery: '',
  partnerFilter: 'all',
  creatorFilter: 'all',
  periodFilter: 'all',
  dateFrom: '',
  dateTo: '',
  skuQuery: '',
  onlyMainEquipment: false,
  minAmountUsd: undefined,
};

export const DEFAULT_REPORT_COLUMNS: EndCustomerReportColumnOptions = {
  includeFinalValues: true,
  includePartner: false,
  includeEstimateRef: false,
  includeCreator: false,
};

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

export function getCommercialReportName(value?: string | null): string {
  return normalizeTextForSearch(value).replace(/\s+/g, ' ');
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

export function extractIsoDayInChile(createdAt?: string | null): string | null {
  if (!createdAt || !String(createdAt).trim()) return null;
  const parsed = parseDateBySource(createdAt, { source: 'auto', timeZone: CHILE_TIMEZONE });
  if (!parsed.isValid || !parsed.iso) return null;
  if (parsed.isCalendarDateOnly) return parsed.iso.slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CHILE_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(parsed.iso));
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    if (map.year && map.month && map.day) {
      return `${map.year}-${map.month}-${map.day}`;
    }
  } catch {}
  return parsed.iso.slice(0, 10);
}

export function getEstimateFinalValueUsd(est: CloudEstimateRecord): number {
  const candidates = [
    est.currentAmount,
    est.financialSummary?.totalCotizadoIntcomex,
  ];
  for (const val of candidates) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) return Math.round(num * 100) / 100;
  }
  return 0;
}

export function filterEstimatesForReport(
  estimates: CloudEstimateRecord[],
  filters: EndCustomerReportFilters
): CloudEstimateRecord[] {
  const partnerTarget = normalizeTextForSearch(filters.partnerFilter);
  const partnerSelection = new Set(filters.partners?.map(getCommercialReportName));
  const customerSelection = new Set(filters.customers?.map(getCommercialReportName));
  const creatorTarget = normalizeTextForSearch(filters.creatorFilter);
  const minAmt =
    typeof filters.minAmountUsd === 'number' && Number.isFinite(filters.minAmountUsd) && filters.minAmountUsd > 0
      ? filters.minAmountUsd
      : 0;

  return estimates.filter((est) => {
    if (!matchesEndCustomerQuery(est.clientFinalName, filters.customerQuery)) return false;
    if (customerSelection.size && !customerSelection.has(getCommercialReportName(est.clientFinalName))) return false;
    if (partnerSelection.size && !partnerSelection.has(getCommercialReportName(est.partnerName))) return false;

    if (partnerTarget && partnerTarget !== 'all') {
      const estPartnerFmt = normalizeTextForSearch(formatPartnerName(est.partnerName));
      const estPartnerRaw = normalizeTextForSearch(est.partnerName);
      if (estPartnerFmt !== partnerTarget && estPartnerRaw !== partnerTarget) return false;
    }

    if (creatorTarget && creatorTarget !== 'all') {
      const estCreator = normalizeTextForSearch(est.creator?.username);
      if (estCreator !== creatorTarget) return false;
    }

    if (!matchesCommercialReportPeriod(est.createdAt, filters)) return false;

    if (minAmt > 0 && getEstimateFinalValueUsd(est) < minAmt) {
      return false;
    }

    return true;
  });
}

export function matchesCommercialReportPeriod(
  date: string | undefined,
  { periodFilter, dateFrom, dateTo }: Pick<EndCustomerReportFilters, 'periodFilter' | 'dateFrom' | 'dateTo'>
): boolean {
  if (!periodFilter || periodFilter === 'all') return true;
  if (periodFilter === 'custom') {
    const day = extractIsoDayInChile(date);
    return Boolean(day && (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo));
  }
  const day = extractIsoDayInChile(date);
  if (/^\d{4}-\d{2}$/.test(periodFilter)) return day?.slice(0, 7) === periodFilter;
  return Boolean(day && matchesPeriodFilter(day, periodFilter));
}

/**
 * Determines whether a line item is auxiliary/non-main equipment (cables, brackets,
 * blank panels, zero-priced auto-included config flags, or catalog physical accessories).
 */
export function isAuxiliaryEquipmentItem(item: CloudEstimateItem): boolean {
  const sku = String(item.partNumber || '').trim().toUpperCase();
  const desc = String(item.description || '').trim();
  const lowerDesc = desc.toLowerCase();

  if (!sku) return true;
  if (
    sku.startsWith('CAB-') ||
    sku.startsWith('PWR-C') ||
    sku.startsWith('STACK-') ||
    sku.startsWith('C9200-STACK') ||
    sku.startsWith('C9300-STACK') ||
    sku.includes('-BLANK') ||
    sku.includes('BRACKET') ||
    sku.includes('MNT-') ||
    sku.includes('RACK-') ||
    sku.startsWith('NETWORK-PNP') ||
    sku.startsWith('SC9') ||
    sku.startsWith('S9') ||
    sku.endsWith('-RF') === false && sku.includes('NO-SSD') ||
    sku.includes('NO-PWR') ||
    sku.includes('NO-LIC') ||
    lowerDesc.includes('power cord') ||
    lowerDesc.includes('cable de poder') ||
    lowerDesc.includes('mounting kit') ||
    lowerDesc.includes('rack mount') ||
    lowerDesc.includes('blank cover') ||
    lowerDesc.includes('no power cable') ||
    lowerDesc.includes('network plug-n-play')
  ) {
    return true;
  }

  const extSale = Number(item.precioVentaExtendido) || 0;
  const listPrice = Number(item.unitListPrice) || 0;
  if (extSale === 0 && listPrice === 0 && (sku.includes('NW-') || sku.includes('-EDU') || lowerDesc.includes('included') || lowerDesc.includes('software image'))) {
    return true;
  }

  return isCiscoAccessorySku(sku, desc);
}

/**
 * Cleans fallback metadata when an estimate has no hydrated items, ensuring
 * Partner names, End Customer names, and raw filenames NEVER pollute "Lo que Cotizó".
 */
export function extractCleanEquipmentFallback(est: CloudEstimateRecord): string {
  const partnerNorm = normalizeTextForSearch(est.partnerName);
  const partnerFmtNorm = normalizeTextForSearch(formatPartnerName(est.partnerName));
  const clientNorm = normalizeTextForSearch(est.clientFinalName);

  const isNoiseToken = (token: string): boolean => {
    const t = normalizeTextForSearch(token);
    if (!t || t.length < 2) return true;
    if (partnerNorm && (t === partnerNorm || partnerNorm.includes(t) || t.includes(partnerNorm))) return true;
    if (partnerFmtNorm && (t === partnerFmtNorm || partnerFmtNorm.includes(t) || t.includes(partnerFmtNorm))) return true;
    if (clientNorm && (t === clientNorm || clientNorm.includes(t) || t.includes(clientNorm))) return true;
    if (/^(estimate|cotizacion|cot|quote|cisco|intcomex|ccw|deal|pk\d+[a-z]*|rev\d*|v\d+|final|modificado|editado|copia|xls|xlsx|\d{4,})$/i.test(t)) {
      return true;
    }
    return false;
  };

  // 1. Check modelName first (strip noise tokens while preserving hyphens inside SKUs)
  const rawModel = String(est.modelName || '').trim();
  if (rawModel) {
    const modelTokens = rawModel
      .split(/[\s_/|\\]+/)
      .map((tok) => tok.replace(/^[-–—]+|[-–—]+$/g, ''))
      .filter((tok) => tok && !isNoiseToken(tok));
    if (modelTokens.length > 0) {
      return modelTokens.join(' ').slice(0, 120);
    }
  }

  // 2. Inspect originalFileName ONLY for real Cisco SKU / qty-SKU tokens (e.g., 19xC9200L, MX85, MR46, FPR1120)
  const rawFile = String(est.originalFileName || '')
    .replace(/\.(xlsx|xls|csv)$/i, '')
    .replace(/[_/\\|]+/g, ' ');
  if (rawFile) {
    const skuPattern = /\b(?:\d+\s*x\s*)?(?:C9\d{3}[A-Z0-9-]*|WS-C\d{4}[A-Z0-9-]*|CW9\d{3}[A-Z0-9-]*|MR\d{2}[A-Z0-9-]*|MX\d{2,3}[A-Z0-9-]*|MS\d{3}[A-Z0-9-]*|MV\d{2}[A-Z0-9-]*|FPR\d{4}[A-Z0-9-]*|ISR\d{4}[A-Z0-9-]*|ASR\d{4}[A-Z0-9-]*|N9K-[A-Z0-9-]+|UCS[A-Z0-9-]+|AIR-[A-Z0-9-]+|CON-[A-Z0-9-]+|LIC-[A-Z0-9-]+|DNA-[A-Z0-9-]+)\b/gi;
    const matches = Array.from(new Set((rawFile.match(skuPattern) || []).map((m) => m.trim())));
    if (matches.length > 0) {
      return matches.join(', ');
    }
  }

  const count = Number(est.itemsCount) || 0;
  return count > 0
    ? `Detalle de equipos no disponible (${count} ítem${count === 1 ? '' : 's'} en historial)`
    : 'Detalle de equipos no disponible en archivo histórico';
}

function parseOptionalNonNegNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function getItemUnitFinalUsd(item: CloudEstimateItem): number | null {
  const unit = parseOptionalNonNegNumber(item.precioVentaUnitario);
  if (unit !== null) return Math.round(unit * 100) / 100;
  const qty = Number(item.qty);
  const ext = parseOptionalNonNegNumber(item.precioVentaExtendido);
  if (ext !== null && Number.isFinite(qty) && qty > 0) {
    return Math.round((ext / qty) * 100) / 100;
  }
  return null;
}

function getItemTotalFinalUsd(item: CloudEstimateItem): number | null {
  const ext = parseOptionalNonNegNumber(item.precioVentaExtendido);
  if (ext !== null) return Math.round(ext * 100) / 100;
  const qty = Number(item.qty);
  const unit = parseOptionalNonNegNumber(item.precioVentaUnitario);
  if (unit !== null && Number.isFinite(qty) && qty > 0) {
    return Math.round(unit * qty * 100) / 100;
  }
  return null;
}

function formatSingleQuotedItem(item: CloudEstimateItem): { sku: string; description: string; qty: number; label: string } | null {
  const part = String(item.partNumber || '').trim();
  const desc = String(item.description || '').trim();
  const qty = Number(item.qty);
  const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;

  // Skip informational / note rows without an actual SKU or zero-quantity zero-value rows
  if (item.isInfoRow && !part) return null;
  if (!part && !desc) return null;
  const extVal = parseOptionalNonNegNumber(item.precioVentaExtendido) ?? 0;
  if (safeQty === 0 && extVal <= 0) return null;

  const qtyPrefix = safeQty > 0 ? `${safeQty}x ` : '';
  const cleanDesc = desc && desc.toLowerCase() !== part.toLowerCase() ? desc : '';
  const label = part && cleanDesc
    ? `${qtyPrefix}${part} — ${cleanDesc}`
    : part
      ? `${qtyPrefix}${part}`
      : `${qtyPrefix}${desc}`;

  return {
    sku: part || '—',
    description: cleanDesc || desc || part,
    qty: safeQty,
    label,
  };
}

export function getEstimateReportKey(est: CloudEstimateRecord): string {
  return String(est.id || est.estimateId || `${est.clientFinalName}_${est.createdAt}`).trim();
}

export function buildEndCustomerReportRows(
  estimates: CloudEstimateRecord[],
  hydratedItemsByKey: HydratedEstimateItemsMap = {},
  rowMode: EndCustomerReportRowMode = 'per_item',
  options?: { skuQuery?: string; onlyMainEquipment?: boolean }
): EndCustomerReportRow[] {
  const sorted = [...estimates].sort((a, b) => compareDatesUnknownLast(a.createdAt, b.createdAt, 'desc'));
  const skuNeedle = normalizeTextForSearch(options?.skuQuery);
  const onlyMain = Boolean(options?.onlyMainEquipment);
  const rows: EndCustomerReportRow[] = [];

  for (const est of sorted) {
    const key = getEstimateReportKey(est);
    const clientFinal = sanitizeExcelCellText(est.clientFinalName || 'Sin Cliente Final');
    const quotedAt = formatReportQuoteDate(est.createdAt);
    const partner = sanitizeExcelCellText(formatPartnerName(est.partnerName) || '—');
    const estimateRef = sanitizeExcelCellText(
      est.estimateId && est.estimateId !== '—' ? est.estimateId : est.dealId || '—'
    );
    const creator = sanitizeExcelCellText(est.creator?.fullName || est.creator?.username || '—');
    const quoteTotalFinalUsd = getEstimateFinalValueUsd(est);

    const rawItems =
      Array.isArray(hydratedItemsByKey[key]) && hydratedItemsByKey[key].length > 0
        ? hydratedItemsByKey[key]
        : Array.isArray(est.items)
          ? est.items
          : [];

    const validItems = rawItems
      .map((item) => ({ item, formatted: formatSingleQuotedItem(item) }))
      .filter(
        (entry): entry is { item: CloudEstimateItem; formatted: NonNullable<ReturnType<typeof formatSingleQuotedItem>> } =>
          Boolean(entry.formatted)
      );

    // Apply optional main-equipment filter (if filtering removes everything, keep original validItems only when no sku filter is active? No, strictly honor filter!)
    let filteredItems = onlyMain
      ? validItems.filter(({ item }) => !isAuxiliaryEquipmentItem(item))
      : validItems;

    if (skuNeedle) {
      filteredItems = filteredItems.filter(({ formatted }) => {
        const hay = normalizeTextForSearch(`${formatted.sku} ${formatted.description}`);
        return hay.includes(skuNeedle);
      });
    }

    if (validItems.length === 0) {
      // No items available in estimate even after hydration
      const fallbackText = extractCleanEquipmentFallback(est);
      if (skuNeedle && !normalizeTextForSearch(fallbackText).includes(skuNeedle)) {
        continue;
      }
      rows.push({
        estimateKey: key,
        clientFinal,
        sku: '—',
        description: sanitizeExcelCellText(fallbackText),
        qty: Math.max(1, Number(est.itemsCount) || 1),
        quotedWhat: sanitizeExcelCellText(fallbackText),
        unitFinalUsd: null,
        totalFinalUsd: quoteTotalFinalUsd > 0 ? quoteTotalFinalUsd : null,
        quotedAt,
        partner,
        estimateRef,
        creator,
        isFallbackRow: true,
      });
      continue;
    }

    if (filteredItems.length === 0) {
      continue;
    }

    if (rowMode === 'per_quote') {
      const totalQty = filteredItems.reduce((acc, e) => acc + e.formatted.qty, 0);
      const filteredSumUsd = filteredItems.reduce((acc, e) => acc + (getItemTotalFinalUsd(e.item) || 0), 0);
      const isSubset = filteredItems.length < validItems.length;
      const effectiveTotal = isSubset
        ? Math.round(filteredSumUsd * 100) / 100
        : quoteTotalFinalUsd > 0
          ? quoteTotalFinalUsd
          : Math.round(filteredSumUsd * 100) / 100;

      const skusCompact = Array.from(
        new Set(filteredItems.map((e) => e.formatted.sku).filter((s) => s && s !== '—'))
      )
        .slice(0, 6)
        .join(', ');

      rows.push({
        estimateKey: key,
        clientFinal,
        sku: sanitizeExcelCellText(skusCompact || 'Varios'),
        description: sanitizeExcelCellText(filteredItems.map((e) => e.formatted.label).join('\n')),
        qty: totalQty,
        quotedWhat: sanitizeExcelCellText(filteredItems.map((e) => e.formatted.label).join('\n')),
        unitFinalUsd: null,
        totalFinalUsd: effectiveTotal > 0 ? effectiveTotal : null,
        quotedAt,
        partner,
        estimateRef,
        creator,
        itemsBreakdown: filteredItems.map(({ item, formatted }) => ({
          sku: formatted.sku,
          description: formatted.description,
          qty: formatted.qty,
          totalFinalUsd: getItemTotalFinalUsd(item) || 0,
        })),
      } as EndCustomerReportRow);
    } else {
      for (const { item, formatted } of filteredItems) {
        rows.push({
          estimateKey: key,
          clientFinal,
          sku: sanitizeExcelCellText(formatted.sku),
          description: sanitizeExcelCellText(formatted.description),
          qty: formatted.qty,
          quotedWhat: sanitizeExcelCellText(formatted.label),
          unitFinalUsd: getItemUnitFinalUsd(item),
          totalFinalUsd: getItemTotalFinalUsd(item),
          quotedAt,
          partner,
          estimateRef,
          creator,
        });
      }
    }
  }

  return rows;
}

export function computeEndCustomerReportSummary(rows: EndCustomerReportRow[]): EndCustomerReportSummary {
  const quoteKeys = new Set<string>();
  const customers = new Set<string>();
  const partners = new Set<string>();
  let totalUnits = 0;
  let totalFinalUsd = 0;

  const skuAgg = new Map<
    string,
    { sku: string; description: string; quotes: Set<string>; totalQty: number; totalFinalUsd: number }
  >();

  for (const row of rows) {
    quoteKeys.add(row.estimateKey);
    if (row.clientFinal && row.clientFinal !== 'Sin Cliente Final') customers.add(row.clientFinal.toLowerCase());
    if (row.partner && row.partner !== '—') partners.add(row.partner.toLowerCase());
    totalUnits += Number(row.qty) || 0;
    totalFinalUsd += Number(row.totalFinalUsd) || 0;

    const breakdown = (row as EndCustomerReportRow & {
      itemsBreakdown?: Array<{ sku: string; description: string; qty: number; totalFinalUsd: number }>;
    }).itemsBreakdown;

    if (Array.isArray(breakdown) && breakdown.length > 0) {
      for (const sub of breakdown) {
        if (!sub.sku || sub.sku === '—' || sub.sku === 'Varios') continue;
        const k = sub.sku.toUpperCase();
        const prev = skuAgg.get(k);
        if (prev) {
          prev.quotes.add(row.estimateKey);
          prev.totalQty += Number(sub.qty) || 0;
          prev.totalFinalUsd += Number(sub.totalFinalUsd) || 0;
        } else {
          skuAgg.set(k, {
            sku: sub.sku,
            description: sub.description,
            quotes: new Set([row.estimateKey]),
            totalQty: Number(sub.qty) || 0,
            totalFinalUsd: Number(sub.totalFinalUsd) || 0,
          });
        }
      }
    } else if (!row.isFallbackRow && row.sku && row.sku !== '—' && row.sku !== 'Varios' && !row.sku.includes(', ')) {
      const k = row.sku.toUpperCase();
      const prev = skuAgg.get(k);
      if (prev) {
        prev.quotes.add(row.estimateKey);
        prev.totalQty += Number(row.qty) || 0;
        prev.totalFinalUsd += Number(row.totalFinalUsd) || 0;
      } else {
        skuAgg.set(k, {
          sku: row.sku,
          description: row.description,
          quotes: new Set([row.estimateKey]),
          totalQty: Number(row.qty) || 0,
          totalFinalUsd: Number(row.totalFinalUsd) || 0,
        });
      }
    }
  }

  const topEquipment = Array.from(skuAgg.values())
    .map((entry) => ({
      sku: entry.sku,
      description: entry.description,
      quotesCount: entry.quotes.size,
      totalQty: entry.totalQty,
      totalFinalUsd: Math.round(entry.totalFinalUsd * 100) / 100,
    }))
    .sort((a, b) => b.totalFinalUsd - a.totalFinalUsd || b.totalQty - a.totalQty)
    .slice(0, 15);

  return {
    quotesCount: quoteKeys.size,
    rowsCount: rows.length,
    totalUnits,
    totalFinalUsd: Math.round(totalFinalUsd * 100) / 100,
    uniqueCustomers: customers.size,
    uniquePartners: partners.size,
    topEquipment,
  };
}

/**
 * 4-Tier Equipment Hydration:
 *  1) Inline items on record
 *  2) Local SQLite / IndexedDB store (0 Cloud reads!)
 *  3) Active version subcollection + detail_blocks via loadEstimateVersionDetail
 *  4) Legacy root Firestore document (estimates/{docId}) + v0_RAW fallback
 */
export async function hydrateEstimatesForEndCustomerReport(
  estimates: CloudEstimateRecord[],
  onProgress?: (done: number, total: number) => void
): Promise<HydratedEstimateItemsMap> {
  const map: HydratedEstimateItemsMap = {};

  // Tier 1 & 2: Check local Versions Vault & local estimates cache before making any remote calls
  const localIndex = new Map<string, CloudEstimateRecord>();
  const isPlaceholderEstimateId = (val?: string) => {
    const clean = String(val || '').trim().toUpperCase();
    return !clean || clean === 'NA' || clean === 'N/A' || clean === '—' || clean === '-';
  };
  try {
    await hydrateEstimateVersionsVaultFromIdb();
  } catch {
    // Non-fatal if IndexedDB unavailable
  }
  try {
    const cachedRecords = getLocalEstimatesCache();
    for (const rec of cachedRecords || []) {
      if (Array.isArray(rec?.items) && rec.items.length > 0) {
        if (rec.id) localIndex.set(String(rec.id), rec);
        if (!isPlaceholderEstimateId(rec.estimateId)) localIndex.set(String(rec.estimateId), rec);
      }
    }
  } catch {
    // Non-fatal
  }

  const resolveActiveTag = (est: CloudEstimateRecord): string =>
    est.activeVersionTag ||
    (est.activeVersion === 0 ? 'v0_RAW' : `v${est.activeVersion || 1}`);

  const resolveDocId = (est: CloudEstimateRecord): string =>
    est.id && String(est.id).startsWith('est_')
      ? String(est.id)
      : buildEstimateDocId(est.estimateId, est.dealId, est.originalFileName);

  const resolveLocalFallbackItems = (est: CloudEstimateRecord): CloudEstimateItem[] | null => {
    const docId = resolveDocId(est);
    const activeTag = resolveActiveTag(est);

    // 1. Stale/unversioned local activeTag (only used when offline or after Cloud is empty/unreachable)
    const activeLocal = docId ? getLocalEstimateVersionDetail(docId, activeTag) : null;
    if (
      activeLocal &&
      Array.isArray(activeLocal.items) &&
      activeLocal.items.length > 0 &&
      hasCompleteEstimateDetail(activeLocal as any)
    ) {
      return activeLocal.items;
    }

    // 2. Local estimates mirror cache
    const localHit =
      (est.id ? localIndex.get(String(est.id)) : undefined) ||
      (!isPlaceholderEstimateId(est.estimateId) ? localIndex.get(String(est.estimateId)) : undefined);
    if (localHit && Array.isArray(localHit.items) && localHit.items.length > 0 && hasCompleteEstimateDetail(localHit)) {
      return localHit.items;
    }

    // 3. Older local vault versions ('v1', 'v0_RAW') strictly as last-resort fallback
    if (docId) {
      const olderTags = [activeTag !== 'v1' ? 'v1' : null, activeTag !== 'v0_RAW' ? 'v0_RAW' : null].filter(
        (t): t is string => Boolean(t)
      );
      for (const fallbackTag of olderTags) {
        const cand = getLocalEstimateVersionDetail(docId, fallbackTag);
        if (cand && Array.isArray(cand.items) && cand.items.length > 0 && hasCompleteEstimateDetail(cand as any)) {
          return cand.items;
        }
      }
    }
    return null;
  };

  const toHydrate: CloudEstimateRecord[] = [];
  for (const est of estimates) {
    const key = getEstimateReportKey(est);
    const hasInline = Array.isArray(est.items) && est.items.length > 0 && hasCompleteEstimateDetail(est);
    if (hasInline) continue;

    // Tier 2a: Local Versions Vault (strictly exact activeTag + strict generation match before Cloud)
    const docId = resolveDocId(est);
    const activeTag = resolveActiveTag(est);
    const localVersion = docId ? getLocalEstimateVersionDetail(docId, activeTag) : null;
    const manifestGen =
      est.detailManifest?.generation ??
      (est as any)?.detailGeneration ??
      (est as any)?.detailBlockVersion;
    const localGen =
      (localVersion as any)?.detailManifest?.generation ??
      (localVersion as any)?.detailGeneration ??
      (localVersion as any)?.detailBlockVersion;
    const versionMatchesGen =
      !manifestGen || (localGen !== undefined && localGen !== null && localGen === manifestGen);
    if (
      localVersion &&
      Array.isArray(localVersion.items) &&
      localVersion.items.length > 0 &&
      versionMatchesGen &&
      hasCompleteEstimateDetail(localVersion as any)
    ) {
      map[key] = localVersion.items;
      continue;
    }

    // Tier 2b: Local estimates mirror cache (only if activeTag & generation match)
    const localHit =
      (est.id ? localIndex.get(String(est.id)) : undefined) ||
      (!isPlaceholderEstimateId(est.estimateId) ? localIndex.get(String(est.estimateId)) : undefined);
    const localHitTag = localHit ? resolveActiveTag(localHit) : null;
    const localHitGen =
      localHit?.detailManifest?.generation ??
      (localHit as any)?.detailGeneration ??
      (localHit as any)?.detailBlockVersion;
    const localHitMatchesGen =
      !manifestGen || (localHitGen !== undefined && localHitGen !== null && localHitGen === manifestGen);
    const localHitMatchesTag = !localHitTag || localHitTag === activeTag;
    if (
      localHit &&
      Array.isArray(localHit.items) &&
      localHit.items.length > 0 &&
      localHitMatchesTag &&
      localHitMatchesGen &&
      hasCompleteEstimateDetail(localHit)
    ) {
      map[key] = localHit.items;
      continue;
    }

    if (est.id || est.estimateId || est.originalFileName) {
      toHydrate.push(est);
    }
  }

  if (toHydrate.length === 0 || isAppOffline()) {
    if (isAppOffline()) {
      for (const est of toHydrate) {
        const key = getEstimateReportKey(est);
        if (!map[key]) {
          const fallbackItems = resolveLocalFallbackItems(est);
          if (fallbackItems) {
            map[key] = fallbackItems;
          }
        }
      }
    }
    onProgress?.(toHydrate.length, toHydrate.length);
    return map;
  }

  const { db, isReady } = getFirestoreInstance();
  const BATCH_SIZE = 4;
  onProgress?.(0, toHydrate.length);

  for (let i = 0; i < toHydrate.length; i += BATCH_SIZE) {
    const batch = toHydrate.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (est) => {
        const key = getEstimateReportKey(est);
        const docId = resolveDocId(est);
        const activeTag = resolveActiveTag(est);

        // Tier 3: Active version detail (versions/{activeTag} + detail_blocks)
        try {
          const res = await loadEstimateVersionDetail(docId, activeTag);
          if (res.success && res.data && Array.isArray(res.data.items) && res.data.items.length > 0) {
            map[key] = res.data.items;
            return;
          }
        } catch {}

        // Tier 4a: Legacy root Firestore document (estimates/{docId}) with inline items or root detailManifest
        if (isReady && db && docId) {
          try {
            const rootRef = doc(db, 'estimates', docId);
            const snap = await getDoc(rootRef);
            if (snap.exists()) {
              const rootData = snap.data() as Record<string, any>;
              if (Array.isArray(rootData?.items) && rootData.items.length > 0) {
                map[key] = rootData.items as CloudEstimateItem[];
                return;
              }
              if (rootData?.detailManifest) {
                const unpacked = await readFirestoreEstimateBlocks(rootRef, activeTag, rootData.detailManifest);
                if (Array.isArray(unpacked.items) && unpacked.items.length > 0) {
                  map[key] = unpacked.items;
                  return;
                }
              }
            }
          } catch {}
        }

        // Tier 4b: Original v0_RAW version fallback from Cloud
        if (activeTag !== 'v0_RAW') {
          try {
            const v0Res = await loadEstimateVersionDetail(docId, 'v0_RAW');
            if (v0Res.success && v0Res.data && Array.isArray(v0Res.data.items) && v0Res.data.items.length > 0) {
              map[key] = v0Res.data.items;
              return;
            }
          } catch {}
        }

        // Tier 4c: Last-resort local fallback only after Cloud tiers returned empty/unreachable
        const fallbackItems = resolveLocalFallbackItems(est);
        if (fallbackItems) {
          map[key] = fallbackItems;
        }
      })
    );
    onProgress?.(Math.min(toHydrate.length, i + batch.length), toHydrate.length);
  }

  return map;
}

export interface BuildWorkbookMeta {
  titleFilterLabel?: string;
  filterSummary?: string;
  rowMode?: EndCustomerReportRowMode;
  columns?: EndCustomerReportColumnOptions;
  executive?: CommercialExecutiveReport;
  charts?: CommercialReportCharts;
}

function columnNumberToLetter(colNum: number): string {
  let n = colNum;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export async function buildEndCustomerReportWorkbook(
  rows: EndCustomerReportRow[],
  meta: BuildWorkbookMeta = {}
): Promise<Uint8Array> {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = (ExcelJSModule as any).default || ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Cisco Automated';
  workbook.created = new Date();

  const rowMode: EndCustomerReportRowMode = meta.rowMode || 'per_item';
  const cols: EndCustomerReportColumnOptions = {
    ...DEFAULT_REPORT_COLUMNS,
    ...(meta.columns || {}),
  };
  const summary = computeEndCustomerReportSummary(rows);

  // =========================================================================
  // SHEET 1: RESUMEN EJECUTIVO (Modern Executive Dashboard)
  // =========================================================================
  const summarySheet = workbook.addWorksheet('Resumen Ejecutivo', {
    views: [{ showGridLines: false }],
  });
  summarySheet.columns = [
    { width: 28 },
    { width: 46 },
    { width: 16 },
    { width: 16 },
    { width: 22 },
  ];

  // Executive Hero Banner
  summarySheet.mergeCells('A1:E1');
  const titleCell = summarySheet.getCell('A1');
  const title = meta.executive ? 'INFORME COMERCIAL EJECUTIVO' : 'INFORME DE COTIZACIONES';
  const scopeTitle = meta.titleFilterLabel?.trim() ? `${title} • ${meta.titleFilterLabel.trim().toUpperCase()}` : title;
  titleCell.value = sanitizeExcelCellText(scopeTitle);
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(1).height = 34;

  summarySheet.mergeCells('A2:E2');
  const subCell = summarySheet.getCell('A2');
  const genDate = formatReportQuoteDate(new Date().toISOString());
  subCell.value = sanitizeExcelCellText(
    `Generado: ${genDate} • Filtros: ${meta.filterSummary || 'Histórico completo'} • Modo: ${
      rowMode === 'per_item' ? 'Detalle por equipo' : 'Resumen por cotización'
    }`
  );
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFCBD5E1' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(2).height = 22;
  if (meta.executive) {
    subCell.alignment = { ...subCell.alignment, wrapText: true };
    summarySheet.getRow(2).height = 34;
  }

  // KPI Strip (Rows 4-5)
  const kpiCards = [
    { col: 'A', label: 'COTIZACIONES', value: summary.quotesCount, numFmt: '#,##0', accent: 'FF0284C7' },
    { col: 'B', label: 'CLIENTES FINALES', value: summary.uniqueCustomers, numFmt: '#,##0', accent: 'FF6366F1' },
    { col: 'C', label: 'LÍNEAS', value: summary.rowsCount, numFmt: '#,##0', accent: 'FF0D9488' },
    { col: 'D', label: 'UNIDADES', value: summary.totalUnits, numFmt: '#,##0', accent: 'FFD97706' },
    cols.includeFinalValues
      ? { col: 'E', label: 'VALOR FINAL TOTAL (USD)', value: summary.totalFinalUsd, numFmt: '$#,##0.00', accent: 'FF059669' }
      : { col: 'E', label: 'PARTNERS', value: summary.uniquePartners, numFmt: '#,##0', accent: 'FF059669' },
  ];

  summarySheet.getRow(4).height = 18;
  summarySheet.getRow(5).height = 28;
  for (const kpi of kpiCards) {
    const lbl = summarySheet.getCell(`${kpi.col}4`);
    lbl.value = kpi.label;
    lbl.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF475569' } };
    lbl.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    lbl.alignment = { vertical: 'middle', horizontal: 'center' };
    lbl.border = {
      top: { style: 'medium', color: { argb: kpi.accent } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };

    const val = summarySheet.getCell(`${kpi.col}5`);
    val.value = kpi.value;
    val.numFmt = kpi.numFmt;
    val.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    val.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    val.alignment = { vertical: 'middle', horizontal: 'center' };
    val.border = {
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }

  // Top Equipment Table on Summary Sheet (when SKU breakdown exists)
  if (summary.topEquipment.length > 0) {
    const equipmentRow = meta.executive ? 44 : 7;
    summarySheet.mergeCells(equipmentRow, 1, equipmentRow, 5);
    const secTitle = summarySheet.getCell(equipmentRow, 1);
    secTitle.value = 'TOP EQUIPOS / SKUs COTIZADOS';
    secTitle.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    summarySheet.getRow(equipmentRow).height = 22;

    const topHeaders = cols.includeFinalValues
      ? ['SKU / Part Number', 'Descripción del Equipo', 'Cotizaciones', 'Unidades', 'Valor Final Total (USD)']
      : ['SKU / Part Number', 'Descripción del Equipo', 'Cotizaciones', 'Unidades', 'Participación'];

    const thRow = summarySheet.getRow(equipmentRow + 1);
    thRow.height = 24;
    topHeaders.forEach((text, i) => {
      const cell = thRow.getCell(i + 1);
      cell.value = text;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: i >= 2 ? 'center' : 'left', indent: i < 2 ? 1 : 0 };
    });

    const totalAllUnits = summary.totalUnits || 1;
    summary.topEquipment.forEach((item, idx) => {
      const r = summarySheet.getRow(equipmentRow + 2 + idx);
      r.height = 20;
      r.getCell(1).value = sanitizeExcelCellText(item.sku);
      r.getCell(2).value = sanitizeExcelCellText(item.description);
      r.getCell(3).value = item.quotesCount;
      r.getCell(4).value = item.totalQty;
      if (cols.includeFinalValues) {
        r.getCell(5).value = item.totalFinalUsd;
        r.getCell(5).numFmt = '$#,##0.00';
      } else {
        r.getCell(5).value = item.totalQty / totalAllUnits;
        r.getCell(5).numFmt = '0.0%';
      }
      r.getCell(3).numFmt = '#,##0';
      r.getCell(4).numFmt = '#,##0';

      const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
      for (let c = 1; c <= 5; c++) {
        const cell = r.getCell(c);
        cell.font = { name: 'Calibri', size: 10, bold: c === 1, color: { argb: 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: c === 5 ? 'right' : c >= 3 ? 'center' : 'left',
          wrapText: c === 2,
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
    });
  }

  // =========================================================================
  // SHEET 2: DETALLE COTIZADO (Clean, Filterable Table with SUM footer)
  // =========================================================================
  const detailSheet = workbook.addWorksheet('Detalle Cotizado', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  type ColSpec = {
    header: string;
    key: string;
    width: number;
    align: 'left' | 'center' | 'right';
    numFmt?: string;
    wrapText?: boolean;
    sumFooter?: boolean;
  };

  const colSpecs: ColSpec[] = [
    { header: 'Cliente Final', key: 'clientFinal', width: 30, align: 'left' },
  ];

  if (cols.includePartner) {
    colSpecs.push({ header: 'Partner / Reseller', key: 'partner', width: 26, align: 'left' });
  }
  if (cols.includeEstimateRef) {
    colSpecs.push({ header: 'Estimate / Deal', key: 'estimateRef', width: 18, align: 'center' });
  }

  if (rowMode === 'per_item') {
    colSpecs.push(
      { header: 'SKU / Equipo', key: 'sku', width: 24, align: 'left' },
      { header: 'Descripción del Equipo', key: 'description', width: 52, align: 'left', wrapText: true },
      { header: 'Cant.', key: 'qty', width: 10, align: 'center', numFmt: '#,##0', sumFooter: true }
    );
    if (cols.includeFinalValues) {
      colSpecs.push(
        { header: 'Valor Unit. Final (USD)', key: 'unitFinalUsd', width: 20, align: 'right', numFmt: '$#,##0.00' },
        { header: 'Valor Total Final (USD)', key: 'totalFinalUsd', width: 22, align: 'right', numFmt: '$#,##0.00', sumFooter: true }
      );
    }
  } else {
    colSpecs.push(
      { header: 'Equipos Cotizados', key: 'quotedWhat', width: 64, align: 'left', wrapText: true },
      { header: 'Unidades', key: 'qty', width: 12, align: 'center', numFmt: '#,##0', sumFooter: true }
    );
    if (cols.includeFinalValues) {
      colSpecs.push({
        header: 'Valor Final Cotizado (USD)',
        key: 'totalFinalUsd',
        width: 24,
        align: 'right',
        numFmt: '$#,##0.00',
        sumFooter: true,
      });
    }
  }

  if (cols.includeCreator) {
    colSpecs.push({ header: 'Ejecutivo / PM', key: 'creator', width: 22, align: 'left' });
  }

  colSpecs.push({ header: 'Cuándo se Cotizó', key: 'quotedAt', width: 18, align: 'center' });

  detailSheet.columns = colSpecs.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  const headerRow = detailSheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell: any) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10.5, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'medium', color: { argb: 'FF10B981' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  rows.forEach((row, idx) => {
    const excelRow = detailSheet.addRow({
      clientFinal: row.clientFinal,
      partner: row.partner,
      estimateRef: row.estimateRef,
      sku: row.sku,
      description: row.description,
      quotedWhat: row.quotedWhat,
      qty: row.qty,
      unitFinalUsd: row.unitFinalUsd,
      totalFinalUsd: row.totalFinalUsd,
      creator: row.creator,
      quotedAt: row.quotedAt,
    });
    const isEven = idx % 2 === 1;
    colSpecs.forEach((spec, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      cell.font = {
        size: 10,
        name: 'Calibri',
        bold: spec.key === 'sku' || spec.key === 'totalFinalUsd',
        color: { argb: row.isFallbackRow && (spec.key === 'description' || spec.key === 'quotedWhat') ? 'FF64748B' : 'FF0F172A' },
      };
      if (isEven) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      if (spec.numFmt && cell.value !== null && cell.value !== undefined && cell.value !== '') {
        cell.numFmt = spec.numFmt;
      }
      cell.alignment = {
        vertical: 'top',
        horizontal: spec.align,
        wrapText: Boolean(spec.wrapText),
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  // Live SUM Total Footer Row
  if (rows.length > 0) {
    const firstDataRow = 2;
    const lastDataRow = rows.length + 1;
    const totalRow = detailSheet.addRow({});
    totalRow.height = 24;
    colSpecs.forEach((spec, cIdx) => {
      const cell = totalRow.getCell(cIdx + 1);
      if (cIdx === 0) {
        cell.value = `TOTAL GENERAL (${rows.length} línea${rows.length === 1 ? '' : 's'})`;
      } else if (spec.sumFooter) {
        const colLetter = columnNumberToLetter(cIdx + 1);
        cell.value = { formula: `SUBTOTAL(9,${colLetter}${firstDataRow}:${colLetter}${lastDataRow})` };
        if (spec.numFmt) cell.numFmt = spec.numFmt;
      }
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.alignment = { vertical: 'middle', horizontal: cIdx === 0 ? 'left' : spec.align };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF0F172A' } },
        bottom: { style: 'double', color: { argb: 'FF0F172A' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  }

  detailSheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, rows.length + 1), column: colSpecs.length },
  };

  if (meta.executive) {
    const { appendCommercialExecutiveReport } = await import('./commercialExecutiveWorkbook');
    appendCommercialExecutiveReport(workbook, summarySheet, meta.executive, cols, meta.charts);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}

export function buildEndCustomerReportFilename(customerQuery: string): string {
  const slug = normalizeTextForSearch(customerQuery)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const chileParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHILE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const dateStamp = /^\d{4}-\d{2}-\d{2}$/.test(chileParts) ? chileParts : new Date().toISOString().slice(0, 10);
  return `Informe_${slug || 'Clientes_Finales'}_${dateStamp}.xlsx`;
}

export async function downloadEndCustomerReportExcel(
  rows: EndCustomerReportRow[],
  customerQuery: string,
  meta: BuildWorkbookMeta = {}
): Promise<{ filename: string; savedViaDesktop: boolean; cancelled?: boolean }> {
  const workbookMeta = {
    titleFilterLabel: customerQuery,
    ...meta,
  };
  const bytes = meta.executive
    ? await (await import('../../core/workers/excelWorkerClient')).generateExecutiveWorkbookOffThread(rows, workbookMeta)
    : await buildEndCustomerReportWorkbook(rows, workbookMeta);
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
