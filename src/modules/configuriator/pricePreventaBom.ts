import {
  assertCommercialMargin,
  calculateLineItemCosts,
  formatLeadTime,
  getMotherLineKey,
  roundQuoteAmount,
} from '../../core/calculations';
import type { EstimateLineItem, QuoteParameters } from '../../core/types';
import type { CcwAssembledRow } from './ccwExcelGenerator';

export function resolveEffectiveRowPricing(
  row: CcwAssembledRow,
  globalDiscountPct: number,
  pureGpl: boolean
): { effectiveDiscountPct: number; unitListPrice: number; unitNetUsd: number; totalListUsd: number; totalNetUsd: number } {
  const sku = (row.partNumber || '').toUpperCase();
  const qty = row.quantity > 0 ? row.quantity : 1;
  const unitListPrice = Number(row.estimatedUnitListUsd) || 0;
  const totalListUsd =
    typeof row.estimatedTotalListUsd === 'number' && row.estimatedTotalListUsd > 0
      ? roundQuoteAmount(row.estimatedTotalListUsd)
      : roundQuoteAmount(unitListPrice * qty);

  const effectiveDiscountPct = pureGpl
    ? 0
    : row.clientDiscountPct !== undefined
      ? row.clientDiscountPct
      : row.fastTrackInfo && unitListPrice > 0
        ? row.fastTrackInfo.distributorDiscount
        : sku.startsWith('CON-')
          ? Math.min(globalDiscountPct, 22.65)
          : globalDiscountPct;

  const clampedDisc = Math.max(0, Math.min(99, Number(effectiveDiscountPct) || 0));
  const unitNetUsd = roundQuoteAmount(unitListPrice * (1 - clampedDisc / 100));
  const totalNetUsd = roundQuoteAmount(unitNetUsd * qty);
  return {
    effectiveDiscountPct: clampedDisc,
    unitListPrice,
    unitNetUsd,
    totalListUsd,
    totalNetUsd,
  };
}

export function pricePreventaBom(
  rows: CcwAssembledRow[], params: QuoteParameters, globalDiscountPct: number, pureGpl: boolean
): EstimateLineItem[] {
  assertCommercialMargin(params.margenPct);
  let parent = 0;
  let child = 0;

  return rows.map((row, index) => {
    if (row.isParent || parent === 0) {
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
    const { effectiveDiscountPct: discPct, unitListPrice, unitNetUsd: netCiscoUnit } =
      resolveEffectiveRowPricing(row, globalDiscountPct, pureGpl);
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
