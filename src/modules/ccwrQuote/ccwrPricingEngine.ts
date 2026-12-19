// ============================================================================
// CISCO AUTOMATED v2.9 - CCW-R PRICING ENGINE & GOAL SEEK
// Motor de Cálculo Comercial, Margen en Columna Z, Aranceles y Buscador de Objetivo
// ============================================================================

import {
  CcwrLineItem,
  CcwrQuoteParameters,
  CcwrFinancialSummary,
  CcwrProductGroupSummary,
} from './ccwrTypes';
import { roundFinancial } from '../../core/calculations';

/**
 * Aplica los parámetros comerciales (Margen, Arancel, Internación) sobre una lista de ítems CCW-R
 */
export function calculateCcwrItemPricing(
  item: CcwrLineItem,
  params: CcwrQuoteParameters
): CcwrLineItem {
  const netCiscoUnit = item.unitNetPrice;
  const qty = typeof item.quantity === 'number' && Number.isFinite(item.quantity) ? item.quantity : 1;

  // Servicios y licencias CCW-R son intangibles por defecto (0% Internación, 0% Arancel)
  // salvo que el usuario aplique explícitamente una regla manual ('equipo' o 'arancel').
  const isArancel = item.overrideRule === 'arancel';
  const isInternacion = item.overrideRule === 'equipo' || item.overrideRule === 'arancel';

  const arancelRate = isArancel ? params.arancelPct / 100 : 0;
  const internacionRate = isInternacion ? params.internacionPct / 100 : 0;
  const marginRate = params.margenPct / 100;

  if (marginRate >= 1 || marginRate < 0 || Number.isNaN(marginRate)) {
    throw new RangeError(
      `Margen comercial inválido (${params.margenPct}%): debe estar en el rango [0%, 100%). Un margen de 100% genera división por cero.`
    );
  }

  const costoArancel = roundFinancial(netCiscoUnit * arancelRate);
  const costoInternacion = roundFinancial(netCiscoUnit * internacionRate);
  const costoTotalUnitario = roundFinancial(netCiscoUnit + costoArancel + costoInternacion);

  // Fórmula estándar Intcomex: Precio Venta = Costo / (1 - Margen)
  const rawSaleUnitPrice = marginRate < 1 ? costoTotalUnitario / (1 - marginRate) : costoTotalUnitario;
  const precioVentaUnitario = roundFinancial(rawSaleUnitPrice);
  const precioVentaExtendido = roundFinancial(precioVentaUnitario * qty);

  return {
    ...item,
    costoNetoUnitario: netCiscoUnit,
    costoArancel,
    costoInternacion,
    costoTotalUnitario,
    precioVentaUnitario,
    precioVentaExtendido,
  };
}

/**
 * Recalcula toda la cotización y genera las métricas y agregaciones financieras
 */
export function recalculateCcwrQuote(
  items: CcwrLineItem[],
  params: CcwrQuoteParameters,
  onlyServicesWithCost: boolean = true
): { calculatedItems: CcwrLineItem[]; summary: CcwrFinancialSummary } {
  const calculatedItems = items.map((it) => calculateCcwrItemPricing(it, params));

  // Filtrar para el resumen solo las líneas activas de servicio/costo
  const activeItems = onlyServicesWithCost
    ? calculatedItems.filter((it) => it.isServiceOrLicense && it.extendedNetPrice > 0)
    : calculatedItems;

  let totalItems = 0;
  let totalQuantity = 0;
  let totalExtendedNetCost = 0;
  let totalCostoArancel = 0;
  let totalCostoInternacion = 0;
  let totalPrecioVenta = 0;

  const serialsSet = new Set<string>();
  const productGroupMap: Record<string, CcwrProductGroupSummary> = {};

  for (const it of activeItems) {
    totalItems++;
    totalQuantity += it.quantity;
    totalExtendedNetCost += it.quantity > 0 ? it.extendedNetPrice : 0;
    totalCostoArancel += it.costoArancel * it.quantity;
    totalCostoInternacion += it.costoInternacion * it.quantity;
    totalPrecioVenta += it.precioVentaExtendido;

    if (it.serialNumber) {
      serialsSet.add(it.serialNumber);
    }

    // Agrupación por modelo de producto + SKU + precio unitario de venta (evita mismatch Qty * Unitario != Total)
    const groupKey = `${it.productNumber}__${it.serviceSku}__${it.precioVentaUnitario.toFixed(2)}`;
    if (!productGroupMap[groupKey]) {
      productGroupMap[groupKey] = {
        productNumber: it.productNumber,
        description: it.productDescription,
        serviceSku: it.serviceSku,
        serviceLevel: it.serviceLevel,
        itemCount: 0,
        totalQty: 0,
        unitNetCost: it.unitNetPrice,
        totalExtendedNetCost: 0,
        unitSalePrice: it.precioVentaUnitario,
        totalSalePrice: 0,
      };
    }

    productGroupMap[groupKey].itemCount++;
    productGroupMap[groupKey].totalQty += it.quantity;
    productGroupMap[groupKey].totalExtendedNetCost += it.quantity > 0 ? it.extendedNetPrice : 0;
    productGroupMap[groupKey].totalSalePrice += it.precioVentaExtendido;
  }

  for (const grp of Object.values(productGroupMap)) {
    grp.totalExtendedNetCost = roundFinancial(grp.totalExtendedNetCost);
    grp.totalSalePrice = roundFinancial(grp.totalSalePrice);
  }

  const roundedExtendedNetCost = roundFinancial(totalExtendedNetCost);
  const roundedCostoArancel = roundFinancial(totalCostoArancel);
  const roundedCostoInternacion = roundFinancial(totalCostoInternacion);
  const roundedCostoGeneral = roundFinancial(roundedExtendedNetCost + roundedCostoArancel + roundedCostoInternacion);
  const roundedPrecioVenta = roundFinancial(totalPrecioVenta);
  const margenBrutoUsd = roundFinancial(roundedPrecioVenta - roundedCostoGeneral);
  const margenBrutoPct = roundedPrecioVenta > 0 ? roundFinancial((margenBrutoUsd / roundedPrecioVenta) * 100) : 0;

  const summary: CcwrFinancialSummary = {
    totalItems,
    totalQuantity,
    uniqueSerialsCount: serialsSet.size,
    totalExtendedNetCost: roundedExtendedNetCost,
    totalCostoArancel: roundedCostoArancel,
    totalCostoInternacion: roundedCostoInternacion,
    totalCostoGeneral: roundedCostoGeneral,
    totalPrecioVenta: roundedPrecioVenta,
    margenBrutoUsd,
    margenBrutoPct,
    byProduct: Object.values(productGroupMap),
  };

  return { calculatedItems, summary };
}

/**
 * Goal Seek (Buscador de Objetivo) para CCW-R:
 * Calcula mediante búsqueda binaria de alta precisión el porcentaje de margen exacto
 * necesario para alcanzar un monto total deseado (ej: $12,329.81 USD).
 */
export function calculateCcwrGoalSeekMargin(
  items: CcwrLineItem[],
  targetTotalSalePrice: number,
  baseParams: CcwrQuoteParameters,
  onlyServicesWithCost: boolean = true
): { targetMarginPct: number; achievedTotal: number; difference: number; success: boolean } {
  if (targetTotalSalePrice <= 0) {
    return { targetMarginPct: baseParams.margenPct, achievedTotal: 0, difference: 0, success: false };
  }

  // 1. Validar piso mínimo (Margen 0%) y precomputar tuplas [costoTotalUnitario, qty] una sola vez
  const minResult = recalculateCcwrQuote(items, { ...baseParams, margenPct: 0.0 }, onlyServicesWithCost);
  const floorCost = minResult.summary.totalPrecioVenta;

  if (targetTotalSalePrice < floorCost - 0.01) {
    return {
      targetMarginPct: 0.0,
      achievedTotal: floorCost,
      difference: roundFinancial(targetTotalSalePrice - floorCost),
      success: false,
    };
  }

  const activeTuples: Array<[number, number]> = (
    onlyServicesWithCost
      ? minResult.calculatedItems.filter((it) => it.isServiceOrLicense && it.extendedNetPrice > 0)
      : minResult.calculatedItems
  ).map((it) => [
    it.costoTotalUnitario,
    typeof it.quantity === 'number' && Number.isFinite(it.quantity) ? it.quantity : 1,
  ]);

  const evalTotalAtMargin = (marginPct: number): number => {
    const denom = 1 - marginPct / 100;
    let total = 0;
    for (let i = 0; i < activeTuples.length; i++) {
      const [cost, qty] = activeTuples[i];
      const unitSale = denom > 0 ? roundFinancial(cost / denom) : cost;
      total += roundFinancial(unitSale * qty);
    }
    return roundFinancial(total);
  };

  // 2. Verificar límites alcanzables [piso 0%, techo 99%] antes de búsqueda binaria
  const floorTotal = minResult.summary.totalPrecioVenta;
  const maxResult = recalculateCcwrQuote(items, { ...baseParams, margenPct: 99.0 }, onlyServicesWithCost);
  const ceilTotal = maxResult.summary.totalPrecioVenta;
  if (targetTotalSalePrice < floorTotal - 0.01) {
    return {
      targetMarginPct: 0.0,
      achievedTotal: floorTotal,
      difference: roundFinancial(floorTotal - targetTotalSalePrice),
      success: false,
    };
  }
  if (targetTotalSalePrice > ceilTotal + 0.01) {
    return {
      targetMarginPct: 99.0,
      achievedTotal: ceilTotal,
      difference: roundFinancial(ceilTotal - targetTotalSalePrice),
      success: false,
    };
  }

  // 3. Búsqueda binaria puramente numérica entre 0% y 99% (cero asignaciones de objetos por iteración)
  let low = 0.0;
  let high = 99.0;
  let bestMargin = 0.0;
  let minDiff = Infinity;

  for (let iter = 0; iter < 50; iter++) {
    const mid = (low + high) / 2;
    const currentTotal = evalTotalAtMargin(mid);
    const diff = Math.abs(currentTotal - targetTotalSalePrice);

    if (diff < minDiff) {
      minDiff = diff;
      bestMargin = mid;
    }

    if (diff <= 0.01) {
      break;
    }

    if (currentTotal < targetTotalSalePrice) {
      low = mid;
    } else {
      high = mid;
    }
  }

  const baseRounded = Math.min(99.0, Math.max(0.0, roundFinancial(bestMargin)));
  const candidates = [
    baseRounded,
    Math.max(0.0, roundFinancial(baseRounded - 0.01)),
    Math.min(99.0, roundFinancial(baseRounded + 0.01)),
  ];
  let bestRoundedMargin = baseRounded;
  let bestVerifiedTotal = floorTotal;
  let bestAbsDiff = Infinity;
  for (const candidate of candidates) {
    const res = recalculateCcwrQuote(items, { ...baseParams, margenPct: candidate }, onlyServicesWithCost);
    const absDiff = Math.abs(res.summary.totalPrecioVenta - targetTotalSalePrice);
    if (absDiff < bestAbsDiff) {
      bestAbsDiff = absDiff;
      bestRoundedMargin = candidate;
      bestVerifiedTotal = res.summary.totalPrecioVenta;
    }
  }

  const verifiedDiff = roundFinancial(bestVerifiedTotal - targetTotalSalePrice);
  const withinMarginGranularity = Math.abs(verifiedDiff) <= Math.max(0.5, targetTotalSalePrice * 0.001);
  return {
    targetMarginPct: bestRoundedMargin,
    achievedTotal: bestVerifiedTotal,
    difference: verifiedDiff,
    success: withinMarginGranularity,
  };
}
