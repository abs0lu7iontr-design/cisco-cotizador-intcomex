import {
  assertCommercialMargin,
  calculateLineItemCosts,
  formatLeadTime,
  getMotherLineKey,
  roundQuoteAmount,
} from '../../core/calculations';
import type { EstimateLineItem, QuoteParameters } from '../../core/types';
import type { CcwAssembledRow } from './ccwExcelGenerator';

export function pricePreventaBom(
  rows: CcwAssembledRow[], params: QuoteParameters, globalDiscountPct: number, pureGpl: boolean
): EstimateLineItem[] {
  assertCommercialMargin(params.margenPct);
  let parent = 0;
  let child = 0;

  return rows.map((row, index) => {
    if (row.isParent) {
      parent++;
      child = 0;
    }
    const lineNumber = row.isParent ? `${parent}.0` : `${parent}.0.${++child}`;
    const mother = getMotherLineKey(lineNumber);
    const lineParams = params.parameterMode === 'custom_lines' ? params.lineCustomParams?.[mother] : undefined;
    const effectiveParams = { ...params, ...lineParams };
    const sku = row.partNumber.toUpperCase();
    const description = row.notes || row.partNumber;
    const qty = row.quantity > 0 ? row.quantity : 1;
    const unitListPrice = row.estimatedUnitListUsd ?? 0;
    const discPct = pureGpl
      ? 0
      : row.clientDiscountPct !== undefined
        ? row.clientDiscountPct
        : row.fastTrackInfo && unitListPrice > 0
          ? row.fastTrackInfo.distributorDiscount
          : sku.startsWith('CON-')
            ? Math.min(globalDiscountPct, 22.65)
            : globalDiscountPct;
    const netCiscoUnit = roundQuoteAmount(unitListPrice * (1 - discPct / 100));
    const costs = calculateLineItemCosts(
      netCiscoUnit, qty, sku, description, effectiveParams, row.durationMonths ? 'intangible' : undefined, lineNumber
    );
    return {
      ...costs,
      rowIdx: index + 19,
      lineNumber,
      partNumber: row.partNumber,
      description,
      qty,
      unitListPrice,
      netCiscoUnit,
      discPct,
      originalLeadTimeDays: costs.isIntangible ? 0 : 21,
      transformedLeadTime: costs.isIntangible ? 'Entrega Digital (ED)' : formatLeadTime(21),
      serviceDurationMonths: row.durationMonths ? String(row.durationMonths) : '',
      smartAccountMandatory: '',
      pricingTerm: '',
      isFastTrackPromo: Boolean(row.fastTrackInfo),
      inheritedFromMotherLine: mother,
      isCustomParamApplied: Boolean(lineParams),
      effectiveInternacionPct: effectiveParams.internacionPct,
      effectiveArancelPct: effectiveParams.arancelPct,
      effectiveMargenPct: effectiveParams.margenPct,
    };
  });
}
