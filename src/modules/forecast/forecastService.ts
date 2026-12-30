// ============================================================================
// CISCO AUTOMATED v2.9 - FORECAST SERVICE ENGINE
// Reconciliación cruzada con CCW Estimates, BO Tracking y DSV Records,
// Motor anti-duplicación estricto, Recordatorios y Sincronización Google Sheets
// ============================================================================

import {
  ForecastRecord,
  ForecastStats,
  ForecastFilterOptions,
  ForecastReminderItem,
  FORECAST_36_COLUMNS,
} from './forecastTypes';
import { ProcessedEstimateResult } from '../../core/types';
import { hasAssignedBoSalesOrder, hasConfirmedBoSalesOrder, isInactiveCiscoOrderStatus, isRealPoNumber, type BoOrderTrackingRecord } from '../bo/boTrackingTypes';
import { DsvModalFormData } from '../dsv/types';
import { PipelineDealRecord } from '../pipeline/pipelineTypes';
import {
  formatCommercialDate,
  formatCommercialDateHyphen,
  matchesPeriodFilter,
  parseDateBySource,
} from '../../utils/dateUtils';
import { getChileTodayDateKey } from '../../core/chileanExchangeRateService';
import { sanitizeCsvCell } from '../../utils/exportSanitizers';
import {
  COMMERCIAL_SHEET_HEADER_SCAN_ROWS,
  createWrongModuleError,
  detectCommercialSheetKind,
  normalizeSheetHeader,
  WrongSpreadsheetModuleError,
} from '../../utils/spreadsheetSchemaDetector';

export { formatCommercialDate, formatCommercialDateHyphen };

export function allocateForecastId(records: readonly Pick<ForecastRecord, 'id'>[]): string {
  const max = records.reduce((highest, { id }) => {
    const number = Number(/^FC-(\d+)$/i.exec(id)?.[1]);
    return Number.isSafeInteger(number) ? Math.max(highest, number) : highest;
  }, 0);
  return max < Number.MAX_SAFE_INTEGER ? `FC-${String(max + 1).padStart(4, '0')}` : `FC-${crypto.randomUUID()}`;
}

// ----------------------------------------------------------------------------
// Deduplication & Normalization Match Engine
// ----------------------------------------------------------------------------

/**
 * Parsea de manera tolerante números y divisas soportando formatos mixtos:
 * - Formato chileno / europeo: "1.085.000,50" o "$1.085.000"
 * - Formato anglosajón / US: "1,085,000.50" o "$107,849.40"
 * - Formato simple: "107849.40", "107849,40" o "$45.0"
 */
export function parseFlexibleNumber(val: any): number {
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }
  if (!val) return 0;

  let str = String(val)
    .trim()
    .replace(/^(US\$|\$US|USD|CLP|UF)\s*/i, '')
    .replace(/\s*(USD|CLP|UF)$/i, '')
    .replace(/[$£€\s]/gi, '');
  if (!str) return 0;

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    const firstComma = str.indexOf(',');
    const firstDot = str.indexOf('.');
    if (firstDot < firstComma) {
      // 1.085.000,50 -> punto miles, coma decimal
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,085,000.50 -> coma miles, punto decimal
      str = str.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    const parts = str.split(',');
    if (parts.length > 2) {
      // Múltiples comas son separadores de miles
      str = str.replace(/,/g, '');
    } else if (parts.length === 2) {
      if (parts[1].length === 3 && parts[0].length <= 3 && !/^-?0+$/.test(parts[0])) {
        str = str.replace(',', '');
      } else {
        str = parts[0] + '.' + parts[1];
      }
    }
  } else if (hasDot && !hasComma) {
    const parts = str.split('.');
    if (parts.length > 2) {
      // Múltiples puntos son separadores de miles (formato CLP / Intcomex)
      str = str.replace(/\./g, '');
    } else if (parts.length === 2) {
      // Solo interpretar punto como separador de miles si parte entera no es 0 (evita convertir 0.125 en 125)
      if (parts[1].length === 3 && parts[0].length <= 3 && !/^-?0+$/.test(parts[0])) {
        str = str.replace('.', '');
      }
    }
  }

  const num = parseFloat(str);
  return isNaN(num) ? 0 : Number(num.toFixed(4));
}

export function normalizeMatchKey(val?: string | null): string {
  if (!val) return '';
  return val
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export interface MatchCandidate {
  dealId?: string;
  so?: string;
  numeroVenta?: string;
  po?: string;
  oc?: string;
  partner?: string;
  endUser?: string;
  usd?: number;
  mesFacturacion?: string;
  fechaCotizacion?: string;
  sourceEstimateId?: string;
}

const NON_UNIQUE_DEAL_REGEX =
  /^(?:pp-fast-[\w-]+|aging(?:\s+cbn)?|standard|solicitar|solicitado|pdte|pendiente|por\s+solicitar|tbd|n\/?a|none|sin\s+deal|sin\s+registro|-+)$/i;
const NON_UNIQUE_REF_REGEX =
  /^(?:rr|ok|si|sí|no|xx|s\/n|sin\s+oc|pend|pdte|pendiente|correo|cotiza|aging(?:\s+cbn)?|anula|anulado|cancela|cancelado|revisar|omitir|se\s+paso|solicitado|solicitar|en\s+espera|gb\s+cisco|web|n\/?a|tbd|-+)$/i;

function getForecastHeaderAliases(key: keyof ForecastRecord): string[] {
  if (key === 'observacion') return ['observacion', 'observaciones', 'notas'];
  if (key === 'dsvSubmission') return ['dsv submission'];
  if (key === 'confirmacionCredito') return ['confirmacion de credito'];
  if (key === 'fechaCotizacion') return ['fecha cotizacion'];
  if (key === 'fechaLevantamiento') return ['fecha levantamiento'];
  if (key === 'mesFacturacion') return ['mes facturacion'];
  if (key === 'clienteCisco') return ['cliente cisco', 'id cliente'];
  if (key === 'usdIntcomex') return ['usd', 'total usd'];
  return [];
}

function isUniqueDealId(val?: string | null): boolean {
  const clean = (val || '').trim().replace(/^[#\s.,]+|[,\s.]+$/g, '');
  if (!clean || clean.length < 4) return false;
  if (NON_UNIQUE_DEAL_REGEX.test(clean)) return false;
  const parts = clean.split(/[,;\n\r/]+|\.\s+|\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    return parts.every(
      (p) => p.length >= 6 && !NON_UNIQUE_DEAL_REGEX.test(p) && !/^quote\b/i.test(p)
    );
  }
  return true;
}

function isUniqueReferenceToken(val?: string | null, minLen = 4): boolean {
  const clean = (val || '').trim().replace(/^[#\s.,]+|[,\s.]+$/g, '');
  if (!clean || clean.length < minLen) return false;
  if (NON_UNIQUE_REF_REGEX.test(clean)) return false;
  return true;
}

function extractSalesOrderNumbers(val?: string | null): string[] {
  if (!val) return [];
  return val
    .split(/[,;/\s]+/)
    .map((p) => p.trim())
    .filter((p) => /^\d{5,10}$/.test(p));
}

function normalizeBillingDateCandidates(val?: string | null): string[] {
  const raw = (val || '').trim();
  if (!raw) return [];
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
  if (iso) return [`${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`];
  const dmyOrMdy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(raw);
  if (dmyOrMdy) {
    const a = Number(dmyOrMdy[1]);
    const b = Number(dmyOrMdy[2]);
    const y = dmyOrMdy[3];
    const out: string[] = [];
    // Soportar DD/MM/YYYY y MM/DD/YYYY cuando ambos componentes <= 12 para evitar falsos conflictos
    if (b >= 1 && b <= 12 && a >= 1 && a <= 31) out.push(`${y}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`);
    if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
      const mdy = `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
      if (!out.includes(mdy)) out.push(mdy);
    }
    return out;
  }
  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(raw);
  if (ym) return [`${ym[1]}-${ym[2].padStart(2, '0')}`];
  const my = /^(\d{1,2})[-/](\d{4})$/.exec(raw);
  if (my && Number(my[1]) >= 1 && Number(my[1]) <= 12) return [`${my[2]}-${my[1].padStart(2, '0')}`];
  const norm = normalizeMatchKey(raw);
  return norm ? [norm] : [];
}

function extractBillingYears(candidates: string[]): Set<string> {
  const years = new Set<string>();
  for (const k of candidates) {
    const m = /^((?:19|20)\d{2})(?:-|$)|[a-z]((?:19|20)\d{2})$/.exec(k);
    const y = m?.[1] || m?.[2];
    if (y) years.add(y);
  }
  return years;
}

function hasIdentityConflict(
  existing: ForecastRecord,
  candNvIds: string[],
  candOcKey: string,
  candMesKeys: string[]
): boolean {
  if (candNvIds.length > 0) {
    const exNv = extractSalesOrderNumbers(existing.numeroVenta);
    if (exNv.length > 0 && !exNv.some((id) => candNvIds.includes(id))) {
      return true;
    }
  }

  if (candOcKey) {
    const exOc = (existing.oc || '').trim();
    if (isRealPoNumber(exOc) && isUniqueReferenceToken(exOc, 2) && normalizeMatchKey(exOc) !== candOcKey) {
      return true;
    }
  }

  // Preserva cuotas EA multi-año (ej. Armada 2027/2028, 01/2027 vs 01/2028, Enero 2027 vs Enero 2028)
  if (candMesKeys.length > 0 && existing.mesFacturacion) {
    const exMesKeys = normalizeBillingDateCandidates(existing.mesFacturacion);
    if (exMesKeys.length > 0 && !exMesKeys.some((k) => candMesKeys.includes(k))) {
      const exYears = extractBillingYears(exMesKeys);
      const candYears = extractBillingYears(candMesKeys);
      if (exYears.size > 0 && candYears.size > 0 && ![...exYears].some((y) => candYears.has(y))) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Motor Anti-Duplicación Multi-Vectorial para Forecast Comercial:
 * 1. Coincidencia exacta por Deal ID / Promotion Authorization Number (excluye PP-Fast, Aging, Standard, etc.)
 * 2. Coincidencia exacta por Cisco SO (Sales Order) o Intcomex Número de Venta (NV)
 * 3. Coincidencia por PO / OC reales cuando el Partner coincide
 * 4. Coincidencia por sourceEstimateId
 * 5. Coincidencia por Partner + End User + Monto USD (±2% o $10) / Mes / Fecha
 * Nunca fusiona registros con distinto Número de Venta (NV), OC real diferente o distinta cuota/fecha EA.
 */
export function findMatchingForecastRecord(
  records: ForecastRecord[],
  candidate: MatchCandidate
): ForecastRecord | undefined {
  if (!candidate) return undefined;

  const candNvIds = extractSalesOrderNumbers(candidate.numeroVenta);
  const candOcRaw = (candidate.oc || '').trim();
  const candOcKey =
    isRealPoNumber(candOcRaw) && isUniqueReferenceToken(candOcRaw, 2) ? normalizeMatchKey(candOcRaw) : '';
  const candMesKeys = normalizeBillingDateCandidates(candidate.mesFacturacion);
  const eligible = (r: ForecastRecord) => !hasIdentityConflict(r, candNvIds, candOcKey, candMesKeys);

  // Vector 1: Deal ID / Promotion Authorization Number oficial único
  const cleanDeal = candidate.dealId?.trim().replace(/^[#\s.,]+|[,\s.]+$/g, '');
  if (isUniqueDealId(cleanDeal)) {
    const cleanDealLower = cleanDeal!.toLowerCase();
    const match = records.find((r) => {
      if (!eligible(r)) return false;
      const rDeal = r.deal?.trim().replace(/^[#\s.,]+|[,\s.]+$/g, '');
      const rPromo = r.promotionAuthorizationNumber?.trim().replace(/^[#\s.,]+|[,\s.]+$/g, '');
      return (
        (isUniqueDealId(rDeal) && rDeal!.toLowerCase() === cleanDealLower) ||
        (isUniqueDealId(rPromo) && rPromo!.toLowerCase() === cleanDealLower)
      );
    });
    if (match) return match;
  }

  // Vector 2: Cisco SO (Sales Order) o Intcomex Número de Venta (NV)
  const cleanSo = candidate.so?.trim().replace(/^[#\s]+/, '');
  if (isUniqueReferenceToken(cleanSo, 5)) {
    const cleanSoLower = cleanSo!.toLowerCase();
    const match = records.find(
      (r) => eligible(r) && r.so?.trim().replace(/^[#\s]+/, '').toLowerCase() === cleanSoLower
    );
    if (match) return match;
  }

  const cleanNv = candidate.numeroVenta?.trim();
  if (isUniqueReferenceToken(cleanNv, 5)) {
    const cleanNvLower = cleanNv!.toLowerCase();
    const match = records.find(
      (r) => eligible(r) && r.numeroVenta?.trim().toLowerCase() === cleanNvLower
    );
    if (match) return match;
  }

  // Vector 3: PO (Purchase Order) u OC (Orden de Compra) reales con Partner coincidente
  const cleanPo = candidate.po?.trim();
  const cleanOc = candidate.oc?.trim();
  const hasRealPo = isUniqueReferenceToken(cleanPo, 4);
  const hasRealOc = isUniqueReferenceToken(cleanOc, 4);
  const cleanPoLower = hasRealPo ? cleanPo!.toLowerCase() : '';
  const cleanOcLower = hasRealOc ? cleanOc!.toLowerCase() : '';
  const normPartner = normalizeMatchKey(candidate.partner);
  if (hasRealPo || hasRealOc) {
    const match = records.find((r) => {
      if (!eligible(r)) return false;
      const rPartner = normalizeMatchKey(r.partner);
      const partnerMatches = !normPartner || !rPartner || rPartner.includes(normPartner) || normPartner.includes(rPartner);
      if (!partnerMatches) return false;
      return (
        (hasRealPo && r.po?.trim().toLowerCase() === cleanPoLower) ||
        (hasRealOc && r.oc?.trim().toLowerCase() === cleanOcLower)
      );
    });
    if (match) return match;
  }

  // Vector 4: Estimate ID
  if (candidate.sourceEstimateId && candidate.sourceEstimateId.trim().length >= 4) {
    const cleanEst = candidate.sourceEstimateId.trim().toLowerCase();
    const match = records.find(
      (r) =>
        eligible(r) &&
        r.sourceEstimateId &&
        r.sourceEstimateId.trim().toLowerCase() === cleanEst
    );
    if (match) return match;
  }

  // Vector 5: Composite Partner + End User + Monto / Mes
  const normEndUser = normalizeMatchKey(candidate.endUser);
  if (normPartner && normEndUser && normEndUser !== 'na' && normEndUser !== '-') {
    const candidateUsd = typeof candidate.usd === 'number' ? candidate.usd : 0;
    const candidateMes = (candidate.mesFacturacion || '').trim().toLowerCase();
    const candidateFecha = (candidate.fechaCotizacion || '').trim();

    for (const r of records) {
      if (!eligible(r)) continue;
      const rPartner = normalizeMatchKey(r.partner);
      const rEndUser = normalizeMatchKey(r.endUser || r.endCustomerName);
      if (!rPartner || !rEndUser) continue;

      const partnerMatches = rPartner.includes(normPartner) || normPartner.includes(rPartner);
      const endUserMatches = rEndUser.includes(normEndUser) || normEndUser.includes(rEndUser);

      if (partnerMatches && endUserMatches) {
        // Sub-criterio A: Monto coincidente (±2% o 10 USD)
        if (candidateUsd > 0 && r.usdIntcomex > 0) {
          const diff = Math.abs(r.usdIntcomex - candidateUsd);
          const pctDiff = diff / Math.max(r.usdIntcomex, candidateUsd);
          if (diff <= 10 || pctDiff <= 0.02) {
            return r;
          }
        }

        // Sub-criterio B: Mes de Facturación coincidente
        if (candidateMes && r.mesFacturacion && r.mesFacturacion.trim().toLowerCase() === candidateMes) {
          if (candidateUsd === 0 || r.usdIntcomex === 0 || Math.abs(r.usdIntcomex - candidateUsd) / Math.max(r.usdIntcomex, candidateUsd) <= 0.15) {
            return r;
          }
        }

        // Sub-criterio C: Fecha de Cotización idéntica
        if (candidateFecha && r.fechaCotizacion && r.fechaCotizacion.trim() === candidateFecha) {
          return r;
        }

        // Sub-criterio D: Fallback solo cuando no se suministraron montos, fechas ni sourceEstimateId discriminatorios
        if (candidateUsd === 0 && !candidateMes && !candidateFecha && !candidate.sourceEstimateId) {
          return r;
        }
      }
    }
  }

  return undefined;
}

// ----------------------------------------------------------------------------
// Statistics & Filter Engine
// ----------------------------------------------------------------------------

export function computeForecastStats(records: ForecastRecord[]): ForecastStats {
  let totalUsdIntcomex = 0;
  let totalProductos = 0;
  let totalSuscripciones = 0;
  let totalServicios = 0;
  let totalMeraki = 0;
  let recordsConSoCount = 0;
  let recordsBodegaE1Count = 0;
  let recordsBodegaEdCount = 0;
  let creditPendingCount = 0;

  records.forEach((r) => {
    totalUsdIntcomex += r.usdIntcomex || 0;
    totalProductos += r.productos || 0;
    totalSuscripciones += r.suscripciones || 0;
    totalServicios += r.servicios || 0;
    totalMeraki += r.meraki || 0;

    if (hasAssignedBoSalesOrder({ ciscoSoNumber: r.so, dealId: r.deal })) recordsConSoCount++;
    if (r.bodega?.includes('E1')) recordsBodegaE1Count++;
    if (r.bodega?.includes('ED')) recordsBodegaEdCount++;
    if (
      r.credit?.toLowerCase().includes('pdte') ||
      r.credit?.toLowerCase().includes('revis')
    ) {
      creditPendingCount++;
    }
  });

  const reminders = generateForecastReminders(records);
  const criticalCount = reminders.filter((item) => item.severity === 'CRITICAL').length;

  return {
    totalRecords: records.length,
    totalUsdIntcomex,
    totalProductos,
    totalSuscripciones,
    totalServicios,
    totalMeraki,
    recordsConSoCount,
    recordsBodegaE1Count,
    recordsBodegaEdCount,
    activeRemindersCount: reminders.length,
    criticalRemindersCount: criticalCount,
    creditPendingCount,
  };
}

export function filterForecastRecords(
  records: ForecastRecord[],
  filters: ForecastFilterOptions
): ForecastRecord[] {
  const query = filters.searchQuery?.trim().toLowerCase();

  return records.filter((r) => {
    if (query) {
      const match =
        r.id.toLowerCase().includes(query) ||
        r.partner.toLowerCase().includes(query) ||
        r.endUser.toLowerCase().includes(query) ||
        r.deal.toLowerCase().includes(query) ||
        r.so.toLowerCase().includes(query) ||
        r.po.toLowerCase().includes(query) ||
        r.numeroVenta.toLowerCase().includes(query) ||
        r.pmResponsable.toLowerCase().includes(query) ||
        r.detalleProductos.toLowerCase().includes(query) ||
        r.clienteCisco.toLowerCase().includes(query) ||
        r.am.toLowerCase().includes(query) ||
        r.caso.toLowerCase().includes(query) ||
        r.nuevoCaso.toLowerCase().includes(query);
      if (!match) return false;
    }

    if (filters.pmResponsable && filters.pmResponsable !== 'ALL') {
      if (r.pmResponsable.trim().toLowerCase() !== filters.pmResponsable.trim().toLowerCase()) {
        return false;
      }
    }

    if (filters.bodega && filters.bodega !== 'ALL') {
      if (!r.bodega?.trim().toLowerCase().includes(filters.bodega.trim().toLowerCase())) {
        return false;
      }
    }

    if (filters.grupoVentas && filters.grupoVentas !== 'ALL') {
      if (r.grupoVentas.trim().toLowerCase() !== filters.grupoVentas.trim().toLowerCase()) {
        return false;
      }
    }

    if (filters.credit && filters.credit !== 'ALL') {
      if (r.credit.trim().toLowerCase() !== filters.credit.trim().toLowerCase()) {
        return false;
      }
    }

    if (filters.am && filters.am !== 'ALL') {
      if (r.am.trim().toLowerCase() !== filters.am.trim().toLowerCase()) {
        return false;
      }
    }

    // Filtro por Periodo / Mes (Mes Actual por defecto, Trimestres Q1-Q4, Año Actual)
    if (filters.periodoMes && filters.periodoMes !== 'ALL' && filters.periodoMes !== 'all') {
      const match =
        matchesPeriodFilter(r.mesFacturacion, filters.periodoMes) ||
        matchesPeriodFilter(r.fechaCotizacion, filters.periodoMes) ||
        matchesPeriodFilter(r.fechaLevantamiento, filters.periodoMes);
      if (!match) return false;
    }

    if (filters.onlyWithReminders) {
      const recReminders = generateForecastReminders([r]);
      if (recReminders.length === 0) return false;
    }

    return true;
  });
}

// ----------------------------------------------------------------------------
// Cross-Module Population Engine (No Duplication)
// ----------------------------------------------------------------------------

/**
 * Cruza un Estimate procesado de CCW hacia el Forecast.
 * Si el deal ya existe, actualiza los campos faltantes (montos, detalle BOM, partner, cliente).
 * Si no existe, crea un nuevo registro sin duplicar.
 */
export function crossSyncEstimateToForecast(
  estimate: ProcessedEstimateResult,
  records: ForecastRecord[]
): { updatedList: ForecastRecord[]; affectedRecord: ForecastRecord; isNew: boolean } {
  const h = estimate.headerInfo;
  const match = findMatchingForecastRecord(records, {
    dealId: h.dealId,
    sourceEstimateId: h.estimateId,
    partner: h.companyName || h.customerName,
    endUser: h.endUser,
    usd: estimate.finalTotalPrice || estimate.calculatedProductTotal || 0,
    fechaCotizacion: h.date,
  });

  const nowIso = new Date().toISOString();
  const todayStr = new Date().toLocaleDateString('es-CL');

  // Resumen de BOM (sin filas informativas vacías)
  const topProducts = estimate.items
    .filter((it) => !it.isInfoRow && (it.qty ?? 0) > 0 && String(it.partNumber || '').trim())
    .slice(0, 4)
    .map((it) => it.partNumber.trim())
    .join(', ');

  // Clasificación real por línea de negocio desde estimate.items
  let estProductos = 0;
  let estServicios = 0;
  let estSuscripciones = 0;
  let estMeraki = 0;
  let hasPhysicalHardware = false;
  for (const it of estimate.items) {
    if (it.isInfoRow || (it.qty ?? 0) <= 0) continue;
    const ext = Number(it.precioVentaExtendido) || 0;
    const pn = String(it.partNumber || '').trim().toUpperCase();
    const desc = String(it.description || '').toLowerCase();
    if (/^(MR|MS|MX|MV|MG|MT|Z\d|LIC-|MA-)/.test(pn) || desc.includes('meraki')) {
      estMeraki += ext;
      if (!it.isIntangible && !pn.startsWith('LIC-')) hasPhysicalHardware = true;
    } else if (pn.startsWith('CON-') || desc.includes('smartnet') || desc.includes('sntc') || desc.includes('support')) {
      estServicios += ext;
    } else if (it.isIntangible || desc.includes('subscription') || desc.includes('license') || desc.includes('dna')) {
      estSuscripciones += ext;
    } else {
      estProductos += ext;
      hasPhysicalHardware = true;
    }
  }
  const resolvedProductos = estProductos || (estServicios + estSuscripciones + estMeraki === 0 ? estimate.calculatedProductTotal || 0 : 0);
  const resolvedBodega: 'E1' | 'ED' = hasPhysicalHardware ? 'E1' : 'ED';

  if (match) {
    // Fusión conservadora: No sobrescribe valores ya confirmados
    const updated: ForecastRecord = {
      ...match,
      usdIntcomex: match.usdIntcomex > 0 ? match.usdIntcomex : estimate.finalTotalPrice || 0,
      productos: match.productos > 0 ? match.productos : Number(resolvedProductos.toFixed(2)),
      servicios: match.servicios > 0 ? match.servicios : Number(estServicios.toFixed(2)),
      suscripciones: match.suscripciones > 0 ? match.suscripciones : Number(estSuscripciones.toFixed(2)),
      meraki: match.meraki > 0 ? match.meraki : Number(estMeraki.toFixed(2)),
      detalleProductos: match.detalleProductos || topProducts,
      deal: match.deal || h.dealId || '',
      partner: match.partner || h.companyName || h.customerName || '',
      endUser: match.endUser || h.endUser || '',
      endCustomerName: match.endCustomerName || h.endUser || '',
      bodega: match.bodega || resolvedBodega,
      sourceEstimateId: h.estimateId || match.sourceEstimateId,
      updatedAt: nowIso,
    };

    const list = records.map((r) => (r.id === match.id ? updated : r));
    return { updatedList: list, affectedRecord: updated, isNew: false };
  }

  // Nuevo registro generado desde Estimate
  const newId = allocateForecastId(records);
  const newRec: ForecastRecord = {
    id: newId,
    fechaLevantamiento: todayStr,
    fechaCotizacion: h.date || todayStr,
    marca: 'CISCO',
    pmResponsable: 'Raul Cuevas',
    partner: h.companyName || h.customerName || '',
    ejecutivoPartner: '',
    endUser: h.endUser || '',
    usdIntcomex: estimate.finalTotalPrice || 0,
    emailEjecutivoPartner: '',
    mesFacturacion: '',
    emailClienteFinal: '',
    detalleProductos: topProducts,
    oc: '',
    deal: h.dealId || '',
    productos: Number(resolvedProductos.toFixed(2)),
    suscripciones: Number(estSuscripciones.toFixed(2)),
    servicios: Number(estServicios.toFixed(2)),
    meraki: Number(estMeraki.toFixed(2)),
    am: '',
    grupoVentas: 'Top Volume',
    observacion: 'Generado desde CCW Estimate',
    dsvSubmission: '',
    po: '',
    so: '',
    submittedDate: '',
    clienteCisco: '',
    promotionAuthorizationNumber: '',
    endCustomerName: h.endUser || '',
    endCustomerAddress1: h.address || '',
    numeroVenta: '',
    bodega: resolvedBodega,
    caso: '',
    priceProtectionExpiryDate: '',
    credit: 'Aprobado',
    nuevoCaso: '',
    confirmacionCredito: '',
    sourceEstimateId: h.estimateId || '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { updatedList: [newRec, ...records], affectedRecord: newRec, isNew: true };
}

/**
 * Cruza órdenes de Back Order Tracking (BO) hacia el Forecast.
 * Enlaza por Deal ID, SO o Partner+EndUser, inyectando SO, OC, Bodega (E1/ED) y Facturación.
 */
export function crossSyncBoToForecast(
  boRecords: BoOrderTrackingRecord[],
  records: ForecastRecord[]
): { updatedList: ForecastRecord[]; updatedCount: number } {
  let updatedCount = 0;
  const list = [...records];
  const nowIso = new Date().toISOString();

  boRecords.forEach((bo) => {
    if (isInactiveCiscoOrderStatus(bo.ciscoOrderStatus)) return;
    const so = hasConfirmedBoSalesOrder(bo) ? bo.ciscoSoNumber?.trim() : undefined;
    const oc = isRealPoNumber(bo.clientPoNumber) ? bo.clientPoNumber.trim() : undefined;
    const match = findMatchingForecastRecord(list, {
      dealId: bo.dealId,
      so,
      po: oc,
      oc,
      partner: bo.partnerName,
      endUser: bo.endCustomerName,
    });

    if (match) {
      const idx = list.findIndex((r) => r.id === match.id);
      if (idx >= 0) {
        let changed = false;
        const cur = list[idx];

        const updated: ForecastRecord = { ...cur };

        if (so && !hasAssignedBoSalesOrder({ dealId: cur.deal, ciscoSoNumber: cur.so })) {
          updated.so = so;
          changed = true;
        }
        if (oc && !isRealPoNumber(cur.oc)) {
          updated.oc = oc;
          changed = true;
        }
        if (bo.bodegaDestino && cur.bodega !== bo.bodegaDestino) {
          updated.bodega = bo.bodegaDestino;
          changed = true;
        }
        if (!cur.deal && bo.dealId) {
          updated.deal = bo.dealId;
          changed = true;
        }
        if (!cur.sourceBoTrackingId) {
          updated.sourceBoTrackingId = bo.id;
          changed = true;
        }

        if (changed) {
          updated.updatedAt = nowIso;
          list[idx] = updated;
          updatedCount++;
        }
      }
    }
  });

  return { updatedList: list, updatedCount };
}

/**
 * Cruza datos de trámites Direct Ship Vendor (DSV) hacia el Forecast.
 * Inyecta PO, SO, # Cliente XCL/XCLN, DSV Submission, Dirección y Promo Auth.
 */
export function crossSyncDsvToForecast(
  dsvForms: DsvModalFormData[],
  records: ForecastRecord[]
): { updatedList: ForecastRecord[]; updatedCount: number } {
  let updatedCount = 0;
  const list = [...records];
  const nowIso = new Date().toISOString();

  dsvForms.forEach((dsv) => {
    const so = hasAssignedBoSalesOrder({ ciscoSoNumber: dsv.so, dealId: dsv.dealId }) ? dsv.so.trim() : undefined;
    const po = isRealPoNumber(dsv.po) ? dsv.po.trim() : undefined;
    const match = findMatchingForecastRecord(list, {
      dealId: dsv.dealId,
      so,
      po,
      partner: dsv.partnerName,
      endUser: dsv.endCustomerName,
    });

    if (match) {
      const idx = list.findIndex((r) => r.id === match.id);
      if (idx >= 0) {
        let changed = false;
        const cur = list[idx];
        const updated: ForecastRecord = { ...cur };

        if (so && !hasAssignedBoSalesOrder({ dealId: cur.deal, ciscoSoNumber: cur.so })) {
          updated.so = so;
          changed = true;
        }
        if (po && !isRealPoNumber(cur.po)) {
          updated.po = po;
          changed = true;
        }
        if (!cur.clienteCisco && dsv.partnerId) {
          updated.clienteCisco = dsv.partnerId;
          changed = true;
        }
        if (!cur.endCustomerAddress1 && dsv.endCustomerAddress) {
          updated.endCustomerAddress1 = dsv.endCustomerAddress;
          changed = true;
        }
        if (!cur.dsvSubmission) {
          updated.dsvSubmission = 'Web';
          changed = true;
        }

        if (changed) {
          updated.updatedAt = nowIso;
          list[idx] = updated;
          updatedCount++;
        }
      }
    }
  });

  return { updatedList: list, updatedCount };
}

/**
 * Convierte oportunidades del Pipeline Comercial al Forecast (Transformar Pipeline en Forecast)
 * sin duplicar las oportunidades que ya se encuentren en el forecast.
 */
export function convertPipelineDealsToForecast(
  pipelineDeals: PipelineDealRecord[],
  records: ForecastRecord[]
): { updatedList: ForecastRecord[]; addedCount: number; mergedCount: number } {
  let addedCount = 0;
  let mergedCount = 0;
  const list = [...records];
  const nowIso = new Date().toISOString();

  pipelineDeals.forEach((pDeal) => {
    const match = findMatchingForecastRecord(list, {
      dealId: pDeal.dealId,
      partner: pDeal.partner,
      endUser: pDeal.endUser,
      usd: pDeal.usd,
      mesFacturacion: pDeal.mesFacturacion || pDeal.mesCierre,
    });

    if (match) {
      // Fusión de campos
      const idx = list.findIndex((r) => r.id === match.id);
      if (idx >= 0) {
        const cur = list[idx];
        list[idx] = {
          ...cur,
          usdIntcomex: cur.usdIntcomex || pDeal.usd,
          pmResponsable: cur.pmResponsable || pDeal.pmResponsable,
          ejecutivoPartner: cur.ejecutivoPartner || pDeal.ejecutivoPartner,
          productos: cur.productos || pDeal.productosSuscripciones,
          servicios: cur.servicios || pDeal.servicios,
          meraki: cur.meraki || pDeal.meraki,
          am: cur.am || pDeal.am,
          grupoVentas: cur.grupoVentas || pDeal.grupoVentas,
          mesFacturacion: cur.mesFacturacion || pDeal.mesFacturacion || pDeal.mesCierre,
          priceProtectionExpiryDate: cur.priceProtectionExpiryDate || pDeal.priceProtectionExpiryDate,
          sourcePipelineId: pDeal.id,
          updatedAt: nowIso,
        };
        mergedCount++;
      }
    } else {
      // Agregar nuevo registro
      const newId = allocateForecastId(list);
      const newRec: ForecastRecord = {
        id: newId,
        fechaLevantamiento: pDeal.fechaLevantamiento,
        fechaCotizacion: pDeal.fechaCotizacion,
        marca: pDeal.marca || 'CISCO',
        pmResponsable: pDeal.pmResponsable,
        partner: pDeal.partner,
        ejecutivoPartner: pDeal.ejecutivoPartner,
        endUser: pDeal.endUser,
        usdIntcomex: pDeal.usd,
        emailEjecutivoPartner: '',
        mesFacturacion: pDeal.mesFacturacion || pDeal.mesCierre,
        emailClienteFinal: '',
        detalleProductos: '',
        oc: '',
        deal: pDeal.dealId,
        productos: pDeal.productosSuscripciones,
        suscripciones: 0,
        servicios: pDeal.servicios,
        meraki: pDeal.meraki,
        am: pDeal.am,
        grupoVentas: pDeal.grupoVentas,
        observacion: pDeal.notas,
        dsvSubmission: '',
        po: '',
        so: '',
        submittedDate: '',
        clienteCisco: '',
        promotionAuthorizationNumber: '',
        endCustomerName: pDeal.endUser,
        endCustomerAddress1: '',
        numeroVenta: '',
        bodega: 'E1',
        caso: '',
        priceProtectionExpiryDate: pDeal.priceProtectionExpiryDate,
        credit: 'Aprobado',
        nuevoCaso: '',
        confirmacionCredito: '',
        sourcePipelineId: pDeal.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      list.unshift(newRec);
      addedCount++;
    }
  });

  return { updatedList: list, addedCount, mergedCount };
}

// ----------------------------------------------------------------------------
// Reminders & Expiration Engine
// ----------------------------------------------------------------------------

export function parseFlexibleDate(dateStr?: string | number): Date | null {
  const parsed = parseProtectionDate(dateStr);
  return parsed.iso ? new Date(parsed.iso) : null;
}

function parseProtectionDate(value?: string | number) {
  const text = typeof value === 'string' ? value.trim() : '';
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text);
  const monthNames = /^(\d{1,2})-([a-z]{3})-(\d{4})$/i.exec(text);
  const normalized = iso ? iso[1] + '-' + iso[2].padStart(2, '0') + '-' + iso[3].padStart(2, '0')
    : monthNames ? monthNames[1] + ' ' + ( { jan: 'ene', apr: 'abr', aug: 'ago', dec: 'dic', sep: 'sep' }[monthNames[2].toLowerCase()] || monthNames[2]) + ' ' + monthNames[3]
    : value;
  return parseDateBySource(normalized);
}

export function getPriceProtectionDaysLeft(value?: string | number, now = new Date()): number | null {
  const parsed = parseProtectionDate(value);
  if (!parsed.iso) return null;
  const dayMs = 86_400_000;
  if (!parsed.isCalendarDateOnly) {
    const remaining = Date.parse(parsed.iso) - now.getTime();
    return remaining < 0 ? -Math.ceil(-remaining / dayMs) : Math.ceil(remaining / dayMs);
  }
  const today = getChileTodayDateKey(now);
  return (Date.parse(parsed.iso.slice(0, 10)) - Date.parse(today)) / dayMs;
}

/**
 * Genera recordatorios comerciales y de vencimiento para el Forecast:
 * - Vencimiento de Price Protection (Alerta roja si expiró, amarilla si vence en 7 días)
 * - Estado de Crédito pendiente o en revisión
 * - Casos u operaciones abiertas
 * - Mes de facturación vencido sin número de orden/venta
 */
export function generateForecastReminders(records: ForecastRecord[], now = new Date()): ForecastReminderItem[] {
  const reminders: ForecastReminderItem[] = [];

  records.forEach((r) => {
    // 1. Recordatorio Price Protection Expiry
    if (r.priceProtectionExpiryDate) {
      const daysLeft = getPriceProtectionDaysLeft(r.priceProtectionExpiryDate, now);
      if (daysLeft !== null) {
        if (daysLeft < 0) {
          // Ya expiró
          reminders.push({
            id: `REM-EXP-${r.id}`,
            forecastId: r.id,
            dealId: r.deal || r.id,
            partner: r.partner,
            endUser: r.endUser,
            type: 'EXPIRY',
            severity: 'CRITICAL',
            title: 'Price Protection Vencida',
            message: `La protección de precio del Deal ${r.deal || r.id} (${r.partner}) venció el ${r.priceProtectionExpiryDate}. Solicitar extensión a Cisco.`,
            dueDate: r.priceProtectionExpiryDate,
            actionLabel: 'Ver Deal',
          });
        } else if (daysLeft <= 7) {
          // Vence en <= 7 días
          reminders.push({
            id: `REM-EXP-SOON-${r.id}`,
            forecastId: r.id,
            dealId: r.deal || r.id,
            partner: r.partner,
            endUser: r.endUser,
            type: 'EXPIRY',
            severity: 'WARNING',
            title: `Price Protection por Vencer (${daysLeft}d)`,
            message: `El Deal ${r.deal || r.id} vence en ${daysLeft} días (${r.priceProtectionExpiryDate}). Cerrar orden o gestionar extensión.`,
            dueDate: r.priceProtectionExpiryDate,
            actionLabel: 'Gestionar',
          });
        }
      }
    }

    // 2. Recordatorio Crédito Pendiente
    if (r.credit) {
      const credLower = r.credit.toLowerCase();
      if (credLower.includes('pdte') || credLower.includes('revis') || credLower.includes('pendiente')) {
        reminders.push({
          id: `REM-CRED-${r.id}`,
          forecastId: r.id,
          dealId: r.deal || r.id,
          partner: r.partner,
          endUser: r.endUser,
          type: 'CREDIT',
          severity: 'WARNING',
          title: 'Crédito Pendiente de Aprobación',
          message: `El negocio ${r.partner} - ${r.endUser} ($${(r.usdIntcomex || 0).toLocaleString('en-US')}) tiene crédito en estado "${r.credit}".`,
          actionLabel: 'Validar Crédito',
        });
      }
    }

    // 3. Casos y Tickets Abiertos
    if (r.caso && r.caso.trim().length > 1) {
      reminders.push({
        id: `REM-CASO-${r.id}`,
        forecastId: r.id,
        dealId: r.deal || r.id,
        partner: r.partner,
        endUser: r.endUser,
        type: 'CASE',
        severity: 'INFO',
        title: `Caso Operacional Activo: ${r.caso}`,
        message: `Caso ${r.caso} asociado al Partner ${r.partner}. Observación: ${r.observacion || 'Sin detalles'}.`,
        actionLabel: 'Revisar Caso',
      });
    }

    if (r.nuevoCaso && r.nuevoCaso.trim().length > 1) {
      reminders.push({
        id: `REM-NEWCASO-${r.id}`,
        forecastId: r.id,
        dealId: r.deal || r.id,
        partner: r.partner,
        endUser: r.endUser,
        type: 'CASE',
        severity: 'INFO',
        title: `Nuevo Caso: ${r.nuevoCaso}`,
        message: `Seguimiento de Nuevo Caso ${r.nuevoCaso} para ${r.partner}.`,
        actionLabel: 'Revisar',
      });
    }
  });

  return reminders;
}

// ----------------------------------------------------------------------------
// Excel (36 Columns) & Google Sheet Import/Export Engine
// ----------------------------------------------------------------------------

export function exportForecastToCsv(records: ForecastRecord[]): string {
  const headerRow = FORECAST_36_COLUMNS.map((col) => `"${col.label}"`).join(',');

  const rows = records.map((r) => {
    return FORECAST_36_COLUMNS.map((col) => {
      const val = r[col.key];
      if (val === undefined || val === null) return '""';
      return sanitizeCsvCell(val);
    }).join(',');
  });

  return [headerRow, ...rows].join('\r\n');
}

function parseForecastDelimitedText(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const counts = new Map([['\t', 0], [';', 0], [',', 0]]);
  let quoted = false;
  for (const char of input.trimStart()) {
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === '\r' || char === '\n') break;
    if (counts.has(char)) counts.set(char, counts.get(char)! + 1);
  }
  const [delimiter] = [...counts].reduce((best, entry) => entry[1] > best[1] ? entry : best, [',', 0]);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"' && (quoted || !field)) {
      if (quoted && input[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (char === '\r' || char === '\n')) {
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = '';
      if (char === '\r' && input[i + 1] === '\n') i++;
    } else if (!quoted && char === delimiter) {
      row.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('El archivo contiene una celda entre comillas sin cerrar.');
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export function parseCsvToForecastRecords(
  csvText: string,
  existingRecords: ForecastRecord[],
  options?: { throwOnWrongModule?: boolean }
): { imported: ForecastRecord[]; updated: ForecastRecord[]; duplicateCount: number; errors: string[] } {
  let table: string[][];
  try {
    table = parseForecastDelimitedText(csvText);
  } catch (error) {
    return { imported: [], updated: [], duplicateCount: 0, errors: [error instanceof Error ? error.message : String(error)] };
  }
  if (table.length < 2) {
    return { imported: [], updated: [], duplicateCount: 0, errors: ['El archivo no contiene suficientes filas.'] };
  }

  const detected = detectCommercialSheetKind(table.slice(0, COMMERCIAL_SHEET_HEADER_SCAN_ROWS));
  if (detected.kind === 'pipeline') {
    const err = createWrongModuleError('forecast', 'pipeline', detected.detectedHeaders);
    if (options?.throwOnWrongModule) throw err;
    return {
      imported: [],
      updated: [],
      duplicateCount: 0,
      errors: [err.message],
    };
  }

  const headerRowIdx = detected.headerRowIdx < table.length ? detected.headerRowIdx : 0;
  const headerTokens = table[headerRowIdx].map(normalizeMatchKey);
  const keyToIndex: Record<string, number> = {};
  FORECAST_36_COLUMNS.forEach((col) => {
    const label = normalizeMatchKey(col.label);
    const aliases = getForecastHeaderAliases(col.key).map(normalizeMatchKey);
    let idx = headerTokens.findIndex((tok) => tok === label);
    if (idx < 0) idx = headerTokens.findIndex((tok) => aliases.includes(tok));
    if (idx >= 0) keyToIndex[col.key] = idx;
  });
  if (!['partner', 'deal', 'so', 'usdIntcomex'].some((key) => key in keyToIndex)) {
    return { imported: [], updated: [], duplicateCount: 0, errors: ['No se reconocen los encabezados del Forecast.'] };
  }

  const pool = new Map(existingRecords.map((record) => [record.id, record]));
  const imported = new Map<string, ForecastRecord>();
  const updated = new Map<string, ForecastRecord>();
  let duplicateCount = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  for (const tokens of table.slice(headerRowIdx + 1)) {

    const getVal = (key: keyof ForecastRecord, def = ''): string => {
      const idx = keyToIndex[key];
      if (idx !== undefined && idx < tokens.length) return tokens[idx].trim();
      return def;
    };

    const getNum = (key: keyof ForecastRecord): number => {
      const str = getVal(key);
      return parseFlexibleNumber(str);
    };

    const partner = getVal('partner');
    const endUser = getVal('endUser');
    const deal = getVal('deal');
    const so = getVal('so');
    const nv = getVal('numeroVenta');
    const po = getVal('po');
    const oc = getVal('oc');
    const usd = getNum('usdIntcomex');
    const mesFact = getVal('mesFacturacion');
    const fechaCot = getVal('fechaCotizacion');

    if (!partner && !deal && !so && usd === 0) continue;

    // Deduplication check against full existing pool (same as importForecastFromExcel)
    const existingMatch = findMatchingForecastRecord([...pool.values()], {
      dealId: deal,
      so,
      numeroVenta: nv,
      po,
      oc,
      partner,
      endUser,
      usd,
      mesFacturacion: mesFact,
      fechaCotizacion: fechaCot,
    });

    if (existingMatch) {
      duplicateCount++;
      const nextFechaLev = getVal('fechaLevantamiento') ? formatCommercialDateHyphen(getVal('fechaLevantamiento')) : '';
      const nextFechaCot = fechaCot ? formatCommercialDateHyphen(fechaCot) : '';
      const nextMesFact = mesFact ? formatCommercialDateHyphen(mesFact) : '';
      const nextSubmitted = getVal('submittedDate') ? formatCommercialDateHyphen(getVal('submittedDate')) : '';
      const nextPriceProt = getVal('priceProtectionExpiryDate') ? formatCommercialDateHyphen(getVal('priceProtectionExpiryDate')) : '';
      const next = {
        ...existingMatch,
        fechaLevantamiento: nextFechaLev || existingMatch.fechaLevantamiento,
        fechaCotizacion: nextFechaCot || existingMatch.fechaCotizacion,
        deal: deal || existingMatch.deal,
        so: so || existingMatch.so,
        po: po || existingMatch.po,
        oc: oc || existingMatch.oc,
        numeroVenta: nv || existingMatch.numeroVenta,
        usdIntcomex: usd > 0 ? usd : existingMatch.usdIntcomex,
        mesFacturacion: nextMesFact || existingMatch.mesFacturacion,
        pmResponsable: getVal('pmResponsable') || existingMatch.pmResponsable,
        ejecutivoPartner: getVal('ejecutivoPartner') || existingMatch.ejecutivoPartner,
        emailEjecutivoPartner: getVal('emailEjecutivoPartner') || existingMatch.emailEjecutivoPartner,
        emailClienteFinal: getVal('emailClienteFinal') || existingMatch.emailClienteFinal,
        detalleProductos: getVal('detalleProductos') || existingMatch.detalleProductos,
        productos: getNum('productos') || existingMatch.productos,
        suscripciones: getNum('suscripciones') || existingMatch.suscripciones,
        servicios: getNum('servicios') || existingMatch.servicios,
        meraki: getNum('meraki') || existingMatch.meraki,
        am: getVal('am') || existingMatch.am,
        grupoVentas: getVal('grupoVentas') || existingMatch.grupoVentas,
        bodega: getVal('bodega') || existingMatch.bodega,
        credit: getVal('credit') || existingMatch.credit,
        observacion: getVal('observacion') || existingMatch.observacion,
        dsvSubmission: getVal('dsvSubmission') || existingMatch.dsvSubmission,
        submittedDate: nextSubmitted || existingMatch.submittedDate,
        clienteCisco: getVal('clienteCisco') || existingMatch.clienteCisco,
        promotionAuthorizationNumber: getVal('promotionAuthorizationNumber') || existingMatch.promotionAuthorizationNumber,
        endCustomerName: getVal('endCustomerName') || existingMatch.endCustomerName,
        endCustomerAddress1: getVal('endCustomerAddress1') || existingMatch.endCustomerAddress1,
        caso: getVal('caso') || existingMatch.caso,
        priceProtectionExpiryDate: nextPriceProt || existingMatch.priceProtectionExpiryDate,
        nuevoCaso: getVal('nuevoCaso') || existingMatch.nuevoCaso,
        confirmacionCredito: getVal('confirmacionCredito') || existingMatch.confirmacionCredito,
      };
      if (Object.entries(next).some(([key, value]) => value !== existingMatch[key as keyof ForecastRecord])) {
        next.updatedAt = nowIso;
        pool.set(next.id, next);
        (imported.has(next.id) ? imported : updated).set(next.id, next);
      }
      continue;
    }

    const recId = allocateForecastId([...pool.values()]);
    const newRec: ForecastRecord = {
      id: recId,
        fechaLevantamiento: getVal('fechaLevantamiento') || fechaCot,
        fechaCotizacion: fechaCot || getVal('fechaLevantamiento'),
      marca: getVal('marca', 'CISCO'),
      pmResponsable: getVal('pmResponsable', 'Raul Cuevas'),
      partner,
      ejecutivoPartner: getVal('ejecutivoPartner'),
      endUser,
      usdIntcomex: usd,
      emailEjecutivoPartner: getVal('emailEjecutivoPartner'),
      mesFacturacion: mesFact,
      emailClienteFinal: getVal('emailClienteFinal'),
      detalleProductos: getVal('detalleProductos'),
      oc,
      deal,
      productos: getNum('productos'),
      suscripciones: getNum('suscripciones'),
      servicios: getNum('servicios'),
      meraki: getNum('meraki'),
      am: getVal('am'),
      grupoVentas: getVal('grupoVentas', 'Top Volume'),
      observacion: getVal('observacion'),
      dsvSubmission: getVal('dsvSubmission'),
      po,
      so,
      submittedDate: getVal('submittedDate'),
      clienteCisco: getVal('clienteCisco'),
      promotionAuthorizationNumber: getVal('promotionAuthorizationNumber'),
      endCustomerName: getVal('endCustomerName', endUser),
      endCustomerAddress1: getVal('endCustomerAddress1'),
      numeroVenta: nv,
      bodega: getVal('bodega', 'E1'),
      caso: getVal('caso'),
      priceProtectionExpiryDate: getVal('priceProtectionExpiryDate'),
      credit: getVal('credit', 'Aprobado'),
      nuevoCaso: getVal('nuevoCaso'),
      confirmacionCredito: getVal('confirmacionCredito'),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    pool.set(recId, newRec);
    imported.set(recId, newRec);
  }

  return { imported: [...imported.values()], updated: [...updated.values()], duplicateCount, errors };
}

/**
 * Parsea un archivo Excel (.xlsx / .xls) o CSV en formato Forecast Intcomex (36 columnas)
 * e importa/reconcilia los registros aplicando el Motor Anti-Duplicación Multi-Vectorial.
 */
export async function importForecastFromExcel(
  arrayBuffer: ArrayBuffer,
  existingRecords: ForecastRecord[]
): Promise<{
  imported: ForecastRecord[];
  changed?: ForecastRecord[];
  addedCount: number;
  updatedCount: number;
  duplicatesSkipped: number;
  warnings?: string[];
}> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(arrayBuffer), { type: 'array' });
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('El archivo Excel no contiene ninguna hoja válida.');

  const rawRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  if (!rawRows || rawRows.length < 2) throw new Error('El archivo no contiene filas de datos.');

  const cleanStr = (val: any): string => (val === null || val === undefined ? '' : String(val).trim());
  const parseNum = (val: any): number => parseFlexibleNumber(val);

  const detected = detectCommercialSheetKind(rawRows);
  if (detected.kind === 'pipeline') {
    throw createWrongModuleError('forecast', 'pipeline', detected.detectedHeaders);
  }

  // 1. Identificar fila de encabezados y mapear columnas
  let headerRowIdx = 0;
  let headerMatched = false;
  const colMap: Record<string, number> = {};

  for (let r = 0; r < Math.min(rawRows.length, COMMERCIAL_SHEET_HEADER_SCAN_ROWS); r++) {
    const row = rawRows[r].map((c) => normalizeSheetHeader(c));
    const matchedCols: Array<{ key: keyof ForecastRecord; idx: number }> = [];

    FORECAST_36_COLUMNS.forEach((col) => {
      const label = normalizeSheetHeader(col.label);
      const aliases = getForecastHeaderAliases(col.key);
      let idx = row.findIndex((tok) => Boolean(tok) && tok === label);
      if (idx < 0) idx = row.findIndex((tok) => Boolean(tok) && aliases.includes(tok));
      if (idx >= 0) matchedCols.push({ key: col.key, idx });
    });

    if (matchedCols.length >= 3) {
      headerRowIdx = r;
      headerMatched = true;
      matchedCols.forEach(({ key, idx }) => {
        colMap[key] = idx;
      });
      break;
    }
  }

  if (!headerMatched) {
    throw new Error(
      'No se reconocieron los encabezados de Forecast Comercial. Verifica que el archivo incluya columnas como «Partner», «USD Intcomex», «Deal», «SO» o «Detalle Productos».'
    );
  }

  const getCol = (row: any[], key: keyof ForecastRecord, _fallbackIdx: number): string => {
    const idx = colMap[key];
    if (idx === undefined) return '';
    const rawVal = row[idx];
    const isDateCol =
      key === 'fechaLevantamiento' ||
      key === 'fechaCotizacion' ||
      key === 'submittedDate' ||
      key === 'priceProtectionExpiryDate';
    if (isDateCol) {
      return formatCommercialDateHyphen(rawVal, '', date1904);
    }
    if (key === 'mesFacturacion' && (typeof rawVal === 'number' || (typeof rawVal === 'string' && /^\d{4,6}(?:\.\d+)?$/.test(rawVal.trim())))) {
      return formatCommercialDateHyphen(rawVal, cleanStr(rawVal), date1904);
    }
    return cleanStr(rawVal);
  };

  const getNumCol = (row: any[], key: keyof ForecastRecord, fallbackIdx: number): number => {
    const str = getCol(row, key, fallbackIdx);
    return parseNum(str);
  };

  const pool = [...existingRecords];
  const changedIds = new Set<string>();
  let addedCount = 0;
  let updatedCount = 0;
  const nowIso = new Date().toISOString();
  const dataRows = rawRows.slice(headerRowIdx + 1);

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    if (!row || row.every((c: any) => !cleanStr(c))) continue;

    const partner = getCol(row, 'partner', 4);
    const endUser = getCol(row, 'endUser', 6);
    const deal = getCol(row, 'deal', 13);
    const so = getCol(row, 'so', 23);
    const po = getCol(row, 'po', 22);
    const oc = getCol(row, 'oc', 12);
    const nv = getCol(row, 'numeroVenta', 29);
    const usd = getNumCol(row, 'usdIntcomex', 7);
    const mesFact = getCol(row, 'mesFacturacion', 9);
    const fechaCot = getCol(row, 'fechaCotizacion', 1);

    if (!partner && !deal && !so && usd === 0) continue;

    // Motor Anti-Duplicación Multi-Vectorial
    const match = findMatchingForecastRecord(pool, {
      dealId: deal,
      so,
      numeroVenta: nv,
      po,
      oc,
      partner,
      endUser,
      usd,
      mesFacturacion: mesFact,
      fechaCotizacion: fechaCot,
    });

    if (match) {
      const idx = pool.findIndex((r) => r.id === match.id);
      if (idx >= 0) {
        const cur = pool[idx];
        const updated: ForecastRecord = {
          ...cur,
          fechaLevantamiento: getCol(row, 'fechaLevantamiento', 0) || cur.fechaLevantamiento,
          fechaCotizacion: fechaCot || cur.fechaCotizacion,
          deal: deal || cur.deal,
          so: so || cur.so,
          po: po || cur.po,
          oc: oc || cur.oc,
          numeroVenta: nv || cur.numeroVenta,
          usdIntcomex: usd > 0 ? usd : cur.usdIntcomex,
          emailEjecutivoPartner: getCol(row, 'emailEjecutivoPartner', 8) || cur.emailEjecutivoPartner,
          mesFacturacion: mesFact || cur.mesFacturacion,
          emailClienteFinal: getCol(row, 'emailClienteFinal', 10) || cur.emailClienteFinal,
          detalleProductos: getCol(row, 'detalleProductos', 11) || cur.detalleProductos,
          pmResponsable: getCol(row, 'pmResponsable', 3) || cur.pmResponsable,
          ejecutivoPartner: getCol(row, 'ejecutivoPartner', 5) || cur.ejecutivoPartner,
          productos: getNumCol(row, 'productos', 14) || cur.productos,
          suscripciones: getNumCol(row, 'suscripciones', 15) || cur.suscripciones,
          servicios: getNumCol(row, 'servicios', 16) || cur.servicios,
          meraki: getNumCol(row, 'meraki', 17) || cur.meraki,
          am: getCol(row, 'am', 18) || cur.am,
          grupoVentas: getCol(row, 'grupoVentas', 19) || cur.grupoVentas,
          observacion: getCol(row, 'observacion', 20) || cur.observacion,
          dsvSubmission: getCol(row, 'dsvSubmission', 21) || cur.dsvSubmission,
          submittedDate: getCol(row, 'submittedDate', 24) || cur.submittedDate,
          clienteCisco: getCol(row, 'clienteCisco', 25) || cur.clienteCisco,
          promotionAuthorizationNumber: getCol(row, 'promotionAuthorizationNumber', 26) || cur.promotionAuthorizationNumber,
          endCustomerName: getCol(row, 'endCustomerName', 27) || cur.endCustomerName,
          endCustomerAddress1: getCol(row, 'endCustomerAddress1', 28) || cur.endCustomerAddress1,
          bodega: getCol(row, 'bodega', 30) || cur.bodega,
          caso: getCol(row, 'caso', 31) || cur.caso,
          priceProtectionExpiryDate: getCol(row, 'priceProtectionExpiryDate', 32) || cur.priceProtectionExpiryDate,
          credit: getCol(row, 'credit', 33) || cur.credit,
          nuevoCaso: getCol(row, 'nuevoCaso', 34) || cur.nuevoCaso,
          confirmacionCredito: getCol(row, 'confirmacionCredito', 35) || cur.confirmacionCredito,
          updatedAt: nowIso,
        };
        pool[idx] = updated;
        changedIds.add(updated.id);
        updatedCount++;
      }
    } else {
      const newId = allocateForecastId(pool);
      const newRec: ForecastRecord = {
        id: newId,
        fechaLevantamiento: getCol(row, 'fechaLevantamiento', 0) || fechaCot,
        fechaCotizacion: fechaCot || getCol(row, 'fechaLevantamiento', 0),
        marca: getCol(row, 'marca', 2) || 'CISCO',
        pmResponsable: getCol(row, 'pmResponsable', 3) || 'Raul Cuevas',
        partner,
        ejecutivoPartner: getCol(row, 'ejecutivoPartner', 5),
        endUser,
        usdIntcomex: usd,
        emailEjecutivoPartner: getCol(row, 'emailEjecutivoPartner', 8),
        mesFacturacion: mesFact,
        emailClienteFinal: getCol(row, 'emailClienteFinal', 10),
        detalleProductos: getCol(row, 'detalleProductos', 11),
        oc,
        deal,
        productos: getNumCol(row, 'productos', 14),
        suscripciones: getNumCol(row, 'suscripciones', 15),
        servicios: getNumCol(row, 'servicios', 16),
        meraki: getNumCol(row, 'meraki', 17),
        am: getCol(row, 'am', 18),
        grupoVentas: getCol(row, 'grupoVentas', 19) || 'Top Volume',
        observacion: getCol(row, 'observacion', 20),
        dsvSubmission: getCol(row, 'dsvSubmission', 21),
        po,
        so,
        submittedDate: getCol(row, 'submittedDate', 24),
        clienteCisco: getCol(row, 'clienteCisco', 25),
        promotionAuthorizationNumber: getCol(row, 'promotionAuthorizationNumber', 26),
        endCustomerName: getCol(row, 'endCustomerName', 27) || endUser,
        endCustomerAddress1: getCol(row, 'endCustomerAddress1', 28),
        numeroVenta: nv,
        bodega: getCol(row, 'bodega', 30) || 'E1',
        caso: getCol(row, 'caso', 31),
        priceProtectionExpiryDate: getCol(row, 'priceProtectionExpiryDate', 32),
        credit: getCol(row, 'credit', 33) || 'Aprobado',
        nuevoCaso: getCol(row, 'nuevoCaso', 34),
        confirmacionCredito: getCol(row, 'confirmacionCredito', 35),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      pool.push(newRec);
      changedIds.add(newRec.id);
      addedCount++;
    }
  }

  const warnings: string[] = [];
  const missingCritical: string[] = [];
  if (colMap.usdIntcomex === undefined) missingCritical.push('USD Intcomex');
  if (colMap.bodega === undefined) {
    missingCritical.push(addedCount > 0 ? 'Bodega (usará E1 en filas nuevas)' : 'Bodega');
  }
  if (colMap.credit === undefined) {
    missingCritical.push(addedCount > 0 ? 'Crédito (usará Aprobado en filas nuevas)' : 'Crédito');
  }
  if (colMap.numeroVenta === undefined) missingCritical.push('Número de Venta');
  if (colMap.deal === undefined) missingCritical.push('Deal');
  if (missingCritical.length > 0) {
    warnings.push(`Columnas no detectadas en el encabezado: ${missingCritical.join(', ')}.`);
  }

  const changedRecords = pool.filter((r) => changedIds.has(r.id));
  return {
    imported: pool,
    changed: changedRecords,
    addedCount,
    updatedCount,
    duplicatesSkipped: updatedCount,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/**
 * Importa datos desde una URL pública de Google Sheets exportada como CSV
 * o desde texto CSV/TSV copiado y pegado directamente de Google Sheets.
 */
export async function importFromGoogleSheetsCsv(
  csvTextOrUrl: string,
  existingRecords: ForecastRecord[]
): Promise<{ imported: ForecastRecord[]; updated: ForecastRecord[]; count: number; duplicatesSkipped: number }> {
  let content = csvTextOrUrl.trim();

  // Si es URL
  if (content.startsWith('http://') || content.startsWith('https://')) {
    // Auto-formatear enlace de Google Sheet a export CSV si es link de edición
    if (content.includes('docs.google.com/spreadsheets')) {
      const match = content.match(/\/d\/([a-zA-Z0-9-_]+)/);
      if (match) {
        content = `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv`;
      }
    }
    const res = await fetch(content);
    if (!res.ok) {
      throw new Error(`Error descargando Google Sheet (HTTP ${res.status}): ${res.statusText}`);
    }
    content = await res.text();
  }

  const { imported, updated, duplicateCount, errors } = parseCsvToForecastRecords(
    content,
    existingRecords,
    { throwOnWrongModule: true }
  );
  if (errors.length) throw new Error(errors.join(' '));
  return { imported, updated, count: imported.length, duplicatesSkipped: duplicateCount - updated.length };
}

export { WrongSpreadsheetModuleError };
