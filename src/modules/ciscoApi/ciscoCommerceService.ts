// ============================================================================
// CISCO AUTOMATED - CISCO MODERN COMMERCE GRAPHQL API SERVICE
// Conecta con Cisco Commerce Modern APIs (it-developer.cisco.com)
// Obtiene Estimates oficiales, Jerarquías Madre-Hijo y Tiempos de Entrega (Lead Time)
// ============================================================================

import { CISCO_ESTIMATE_QUERY } from './ciscoReadQueries';
import { getCiscoConfig } from './ciscoAuthService';
import { callCiscoGateway } from './ciscoApiService';
import { CiscoGraphQLEstimate, CiscoGraphQLLine } from './types';
import { ProcessedEstimateResult, EstimateLineItem, QuoteParameters } from '../../core/types';
import {
  calculateLineItemCosts,
  calculateMerakiLicenseCosts,
  checkIsIntangible,
  estimateHasMainHardware,
  extractInitialTermMonths,
  formatLeadTime,
  roundQuoteAmount,
} from '../../core/calculations';
import { reconcileCcwContractAmounts } from '../estimate/estimateHierarchyParser';

export const COMMERCE_ENDPOINTS = {
  POE: 'https://capitest.cisco.com/commerce/graphql',
  PROD: 'https://capi.cisco.com/commerce/graphql',
};

export interface FetchEstimateOptions {
  environment?: 'POE' | 'PROD';
  priceListCode?: string;
  partnerFallback?: string;
  clientFallback?: string;
  quoterParams?: QuoteParameters;
}

export interface FetchEstimateResult {
  success: boolean;
  estimate?: CiscoGraphQLEstimate;
  processedResult?: ProcessedEstimateResult;
  maxLeadTimeDays?: number;
  maxLeadTimeFormatted?: string;
  error?: string;
  rawResponse?: any;
}

/**
 * Consulta un Estimate oficial en Cisco Modern Commerce GraphQL API
 */
export async function fetchEstimateFromCiscoApi(
  estimateId: string,
  options: FetchEstimateOptions = {}
): Promise<FetchEstimateResult> {
  const cleanId = estimateId.trim();
  if (!cleanId) {
    return { success: false, error: 'Debe ingresar un ID de Estimate válido (ej. OI161111385UO).' };
  }

  const cfg = getCiscoConfig();
  const envMode = options.environment || cfg.commerceEnvironment || 'POE';
  const targetUrl = COMMERCE_ENDPOINTS[envMode] || COMMERCE_ENDPOINTS.POE;
  const priceListCode = options.priceListCode || 'GLUS';

  const query = CISCO_ESTIMATE_QUERY;

  try {
    const payload = await callCiscoGateway(targetUrl, 'POST', {
      query,
      variables: {
        estimateId: cleanId,
        priceListCode,
      },
    });

    if (!payload?.success) {
      const httpStatus = payload?.httpStatus;
      if (httpStatus === 403 || httpStatus === 404 || httpStatus === 503) {
        return {
          success: false,
          error: `Cisco API Gateway retornó HTTP ${httpStatus}. La aplicación "Cisco-Automated-Intcomex" aún se encuentra pendiente de aprobación en el portal Cisco Developer para el entorno ${envMode} (o el servicio se encuentra en aprovisionamiento). Tan pronto como Cisco apruebe el acceso, este endpoint quedará habilitado automáticamente.`,
          rawResponse: payload,
        };
      }
      return {
        success: false,
        error: payload?.error || `Error HTTP ${httpStatus || 'desconocido'} al consultar Cisco API.`,
        rawResponse: payload,
      };
    }

    const gqlData = payload?.data?.data?.getEstimate;

    if (!gqlData || !gqlData.lines || gqlData.lines.length === 0) {
      const msgs = payload?.data?.errors || payload?.data?.data?.getEstimate?.messages || [];
      const errorMsg = msgs.length > 0 ? msgs.map((m: any) => m.description || m.message).join(' | ') : 'No se encontraron líneas para este Estimate.';
      return {
        success: false,
        error: `Cisco API respondió sin datos para Estimate "${cleanId}": ${errorMsg}`,
        rawResponse: payload,
      };
    }

    const processed = convertCiscoEstimateToProcessedResult(gqlData, options);

    return {
      success: true,
      estimate: gqlData,
      processedResult: processed.result,
      maxLeadTimeDays: processed.maxLeadTimeDays,
      maxLeadTimeFormatted: processed.maxLeadTimeFormatted,
      rawResponse: payload,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error inesperado al conectar con Cisco Commerce GraphQL API.',
    };
  }
}

/**
 * Convierte la estructura de respuesta GraphQL de Cisco en el modelo interno de Cisco Automated
 */
export function convertCiscoEstimateToProcessedResult(
  gqlEstimate: CiscoGraphQLEstimate,
  options: FetchEstimateOptions = {}
): {
  result: ProcessedEstimateResult;
  maxLeadTimeDays: number;
  maxLeadTimeFormatted: string;
} {
  const lines = gqlEstimate.lines || [];
  const items: EstimateLineItem[] = [];

  type LineNode = { parentId: string; displayNumber?: string; childCount: number };
  const hierarchy = new Map<string, LineNode>();
  const idsByIndex = new Map<number, string>();
  const rootsById = new Map<string, LineNode>();
  let parentCounter = 0;
  lines.forEach(({ line }, index) => {
    if (!line?.item) return;
    const explicitId = String(line.configurationLineReference?.lineId ?? '').trim();
    const id = explicitId ? `cisco:${explicitId}` : `row:${index}`;
    if (hierarchy.has(id)) throw new Error(`Cisco devolvió una línea de configuración duplicada (${explicitId}).`);
    const parentId = String(line.configurationLineReference?.parentLineId ?? '').trim();
    const isRoot = parentId === '' || parentId === '0' || (explicitId !== '' && parentId === explicitId);
    const node = { parentId: isRoot ? '' : `cisco:${parentId}`, displayNumber: isRoot ? `${++parentCounter}.0` : undefined, childCount: 0 };
    idsByIndex.set(index, id);
    hierarchy.set(id, node);
    if (isRoot) rootsById.set(id, node);
  });

  function getRoot(id: string): LineNode {
    const path = new Set<string>();
    let current = id;
    while (!rootsById.has(current)) {
      const node = hierarchy.get(current);
      if (!node || path.has(current)) {
        throw new Error(`Jerarquía incompleta o cíclica en la línea Cisco ${id.split(':')[1]}.`);
      }
      path.add(current);
      current = node.parentId;
    }
    const root = rootsById.get(current)!;
    for (const childId of path) rootsById.set(childId, root);
    return root;
  }
  let maxDays = 0;
  let physicalCount = 0;
  let unknownPhysicalCount = 0;

  // Parámetros comerciales activos del cotizador (fallback estándar Intcomex: 7% internación, 6% arancel, 5% margen)
  const effectiveParams: QuoteParameters = options.quoterParams ?? {
    internacionPct: 7,
    arancelPct: 6,
    margenPct: 5,
  };

  lines.forEach((lineWrapper: CiscoGraphQLLine, index: number) => {
    const lineData = lineWrapper.line;
    if (!lineData || !lineData.item) return;

    const sku = (lineData.item.sku || '').trim();
    const desc = lineData.item.description || sku;
    const id = idsByIndex.get(index)!;
    const root = getRoot(id);
    const isParent = !hierarchy.get(id)!.parentId;
    const displayLineNumber = isParent ? root.displayNumber! : `${root.displayNumber}.${++root.childCount}`;

    // Lead Time
    const isIntangible = checkIsIntangible(sku, desc);

    // Precios (preservar $0 exacto en descuentos 100% y qty = 0 cuando venga explícito; tratar "" como ausente)
    const parseOptionalAmount = (val: unknown): number | undefined => {
      if (val === null || val === undefined) return undefined;
      if (typeof val === 'string' && val.trim() === '') return undefined;
      const num = Number(val);
      return Number.isFinite(num) ? num : undefined;
    };
    const parsedQty = parseOptionalAmount(lineData.quantity?.measurement);
    const qty = parsedQty !== undefined && parsedQty >= 0 ? parsedQty : 1;
    const measurement = parseOptionalAmount(lineData.item.leadTime?.measurement);
    const unit = String(lineData.item.leadTime?.unitOfMeasure || '').trim().toUpperCase().replace(/\(S\)$/, 'S');
    const leadTimeDays = measurement === undefined || measurement <= 0 ? 0
      : /^(W|WK|WKS|WEEK|WEEKS|SEMANA|SEMANAS)$/.test(unit) ? measurement * 7
      : /^(H|HR|HRS|HOUR|HOURS)$/.test(unit) ? Math.ceil(measurement / 24)
      : /^(?:|D|DAY|DAYS|DIA|DIAS|DÍA|DÍAS)$/.test(unit) ? measurement : 0;
    if (!isIntangible && qty > 0) {
      physicalCount++;
      if (leadTimeDays > 0) maxDays = Math.max(maxDays, leadTimeDays);
      else unknownPhysicalCount++;
    }
    const transformedLeadTime = isIntangible ? 'Entrega Digital (ED)'
      : leadTimeDays > 0 ? formatLeadTime(leadTimeDays) : 'Plazo por confirmar';
    const unitListPrice = parseOptionalAmount(lineData.financialDetails?.unitListPrice?.amount) ?? 0;
    const providedDiscount = parseOptionalAmount(lineData.financialDetails?.discounts?.[0]?.rate?.measurement) ?? 0;
    const parsedNetPrice = parseOptionalAmount(lineData.financialDetails?.unitNetPrice?.amount);
    const extendedNetCcw = parseOptionalAmount(lineData.financialDetails?.extendedNetPrice?.amount);
    const unitNetCcw = parsedNetPrice !== undefined ? parsedNetPrice
      : extendedNetCcw !== undefined && qty > 0 ? extendedNetCcw / qty
      : unitListPrice * (1 - providedDiscount / 100);
    const contract = reconcileCcwContractAmounts({ partNumber: sku, description: desc, qty,
      unitNetCcw, extNetCcw: extendedNetCcw ?? unitNetCcw * qty, isMotherLine: isParent });
    const months = contract.detectedDurationMonths > 1 ? contract.detectedDurationMonths : extractInitialTermMonths(desc);
    const isPeriodicSubscription = isIntangible && contract.isPeriodicSubscription && months > 1;
    let rawDiscPct: number;
    if (unitListPrice > 0) {
      const compareAgainstFullTermList =
        isPeriodicSubscription &&
        months > 1 &&
        (unitNetCcw > unitListPrice || (parsedNetPrice === undefined && extendedNetCcw !== undefined));
      const compareListPrice = compareAgainstFullTermList ? unitListPrice * months : unitListPrice;
      const compareNetPrice = compareAgainstFullTermList ? contract.realUnitCost : unitNetCcw;
      rawDiscPct = (1 - compareNetPrice / compareListPrice) * 100;
      if (rawDiscPct < 0 && months > 1 && unitListPrice * months >= compareNetPrice) {
        rawDiscPct = (1 - compareNetPrice / (unitListPrice * months)) * 100;
      }
      if (rawDiscPct < 0) {
        rawDiscPct = providedDiscount >= 0 ? providedDiscount : 0;
      }
    } else {
      rawDiscPct = providedDiscount;
    }
    const discPct = roundQuoteAmount(Math.min(100, Math.max(0, rawDiscPct)));
    const lineParams = effectiveParams.parameterMode === 'custom_lines'
      ? { ...effectiveParams, ...effectiveParams.lineCustomParams?.[`${displayLineNumber.split('.')[0]}.0`] }
      : effectiveParams;
    const periodic = isPeriodicSubscription
      ? calculateMerakiLicenseCosts(unitListPrice, discPct, qty, months, lineParams, undefined, contract.realUnitCost)
      : undefined;
    const netCiscoUnit = periodic?.netCiscoUnitCalculated ?? contract.realUnitCost;
    const calc = periodic ?? calculateLineItemCosts(netCiscoUnit, qty, sku, desc, lineParams, undefined, displayLineNumber);

    items.push({
      rowIdx: index + 19,
      lineNumber: displayLineNumber,
      partNumber: sku,
      smartAccountMandatory: 'No',
      description: desc,
      serviceDurationMonths: months > 1 ? `${months} Months` : '',
      originalLeadTimeDays: leadTimeDays,
      transformedLeadTime,
      unitListPrice,
      pricingTerm: '1',
      qty,
      netCiscoUnit,
      discPct,
      realUnitCost: periodic?.costoTotalUnitario ?? contract.realUnitCost,
      isPeriodicSubscription,
      detectedDurationMonths: months,
      months: periodic?.months ?? 1,
      unitNetPriceCcw: unitNetCcw,
      extendedNetPriceCcw: extendedNetCcw,
      isIntangible,
      llevaArancel: calc.llevaArancel,
      costoInternacion: calc.costoInternacion,
      costoArancel: calc.costoArancel,
      costoTotalUnitario: calc.costoTotalUnitario,
      precioVentaUnitario: calc.precioVentaUnitario,
      precioVentaExtendido: calc.precioVentaExtendido,
      isInfoRow: false,
    });
  });

  // Regla Comercial Arancel Inteligente: si el Estimate API incluye Hardware principal,
  // los accesorios con arancel automático quedan en 0%.
  if (
    (effectiveParams.exemptAccessoryArancelWithHardware ?? true) &&
    estimateHasMainHardware(items)
  ) {
    for (const item of items) {
      if (item.isInfoRow) continue;
      if (item.llevaArancel) {
        const lineParams = effectiveParams.parameterMode === 'custom_lines'
          ? { ...effectiveParams, ...effectiveParams.lineCustomParams?.[`${item.lineNumber.split('.')[0]}.0`] }
          : effectiveParams;
        const marginRate = (lineParams.margenPct ?? effectiveParams.margenPct) / 100;
        item.llevaArancel = false;
        item.arancelExemptedByHardware = true;
        item.costoArancel = 0;
        item.costoTotalUnitario = roundQuoteAmount(item.netCiscoUnit + item.costoInternacion);
        item.precioVentaUnitario = roundQuoteAmount(item.costoTotalUnitario / (1 - marginRate));
        item.precioVentaExtendido = roundQuoteAmount(item.precioVentaUnitario * item.qty);
      }
    }
  }

  const totalCalculated = roundQuoteAmount(items.reduce((sum, item) => sum + item.precioVentaExtendido, 0));
  const totalOriginal = roundQuoteAmount(items.reduce((sum, item) => sum + item.netCiscoUnit * item.qty, 0));

  const estimateId = gqlEstimate.id || 'Cisco-API';
  const partnerName = options.partnerFallback || 'Intcomex';
  const clientName = options.clientFallback || gqlEstimate.name || 'Cliente Final';

  const processedResult: ProcessedEstimateResult = {
    fileName: `Cisco_API_${estimateId}.xlsx`,
    headerInfo: {
      customerName: partnerName,
      companyName: clientName,
      address: '',
      city: 'Santiago',
      country: 'Chile',
      phone: '',
      estimateId,
      dealId: 'API-CCW',
      priceList: gqlEstimate.priceList?.description || 'Global Price List US Availability',
      date: new Date().toISOString().slice(0, 10),
      endUser: clientName,
      quoteName: gqlEstimate.name || estimateId,
    },
    versionTag: 'v1',
    calculatedProductTotal: totalCalculated,
    originalProductTotal: totalOriginal,
    serviceTotal: 0,
    subscriptionTotal: 0,
    finalTotalPrice: totalCalculated,
    headerRowIndex: 18,
    items,
  };

  return {
    result: processedResult,
    maxLeadTimeDays: maxDays,
    maxLeadTimeFormatted: physicalCount === 0 ? (items.some((item) => item.qty > 0 && item.isIntangible) ? 'Inmediato (Digital)' : 'Plazo por confirmar')
      : maxDays === 0 ? 'Plazo por confirmar'
      : `${formatLeadTime(maxDays) || `${maxDays} ${maxDays === 1 ? 'día' : 'días'}`} ${unknownPhysicalCount ? '(hay líneas por confirmar)' : ''}`.trim(),
  };
}
