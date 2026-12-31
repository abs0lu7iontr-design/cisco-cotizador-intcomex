// ============================================================================
// CISCO AUTOMATED v2.1 - MINING & INDUSTRIAL AUDITOR ENGINE
// ============================================================================

import { AuditedLineItem, AuditReport } from './types';
import { matchCustomerAccount, CustomerMatchInput } from './customerMatcher';
import { classifyCiscoLine } from './serviceClassifier';

const TOLERANCE_PCT = 0.5; // Tolerancia de 0.5 puntos porcentuales para redondeo

export function runMiningAudit(
  rawCustomerInput: string | CustomerMatchInput,
  items: any[],
  bomTotalUsd: number
): AuditReport {
  const matchResult = matchCustomerAccount(rawCustomerInput);
  const matchedRule = matchResult.matchedRule;
  const auditedLines: AuditedLineItem[] = [];
  const summary: string[] = [];
  let sntCount = 0;
  let hasUnconfigured = false;

  // Evaluar tramos comerciales con Precio de Lista (GPL) cuando exista en los ítems o usar bomTotalUsd recibido
  let computedListTotalUsd = 0;
  for (const item of items) {
    if (!item || item.isInfoRow) continue;
    const qty = Number(item.qty ?? item.quantity ?? 1);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const unitList = Number(item.unitListPrice ?? item.listPrice ?? 0);
    if (!Number.isFinite(unitList) || unitList <= 0) continue;
    const durationMonths = item.isPeriodicSubscription
      ? Math.max(1, Number(item.detectedDurationMonths || item.months || 1))
      : 1;
    computedListTotalUsd += unitList * durationMonths * qty;
  }
  const effectiveBomGplUsd =
    bomTotalUsd > 0
      ? bomTotalUsd
      : Math.round((computedListTotalUsd + Number.EPSILON) * 100) / 100;

  for (const item of items) {
    if (item.isInfoRow || (item.qty !== undefined && item.qty === 0)) {
      continue;
    }

    const { category, iotStatus, ruleEvidence } = classifyCiscoLine(item.partNumber, item.description);

    const unitListRaw = Number(item.unitListPrice ?? item.listPrice ?? 0) || 0;
    const unitNetRaw = Number(item.netCiscoUnit ?? item.unitNetPrice ?? 0) || 0;
    const isPeriodic = Boolean(item.isPeriodicSubscription);
    const durationMonths = isPeriodic
      ? Math.max(1, Number(item.detectedDurationMonths || item.months || 1))
      : 1;
    const effectiveListPrice = isPeriodic ? unitListRaw * durationMonths : unitListRaw;

    // Ítems incluidos sin costo ($0 USD: cables, power cords, licencias base NW, accesorios incluidos)
    // nunca deben marcarse como MISMATCH de descuento comercial
    const isZeroDollarIncludedItem = effectiveListPrice <= 0 && unitNetRaw <= 0;

    let calculatedDisc: number | null = null;
    if (effectiveListPrice > 0 && (item.netCiscoUnit !== undefined || item.unitNetPrice !== undefined)) {
      calculatedDisc = Math.round(((1 - (unitNetRaw / effectiveListPrice)) * 100 + Number.EPSILON) * 100) / 100;
    }

    // Normalizar escala de descuento observado a 0-100 SIN corromper descuentos <= 1% (ej. 1% -> 100% o 0.5% -> 50%):
    // Solo escalar una fracción decimal (< 1) si calculatedDisc confirma que venía en formato 0..1 (ej. 0.45 vs 45%)
    const rawDisc =
      typeof item.discPct === 'number' && Number.isFinite(item.discPct)
        ? item.discPct
        : (calculatedDisc ?? 0);
    const isDecimalFraction =
      rawDisc > 0 &&
      rawDisc < 1 &&
      calculatedDisc !== null &&
      Math.abs(rawDisc * 100 - calculatedDisc) < Math.abs(rawDisc - calculatedDisc);
    const observedDisc = isDecimalFraction
      ? Math.round((rawDisc * 100 + Number.EPSILON) * 100) / 100
      : rawDisc;

    let expectedDisc: number | null = null;
    let status: AuditedLineItem['status'] = 'MANUAL_REVIEW';
    let notes = ruleEvidence;

    if (!matchedRule) {
      status = 'UNCONFIGURED';
      notes = 'Sin cuenta comercial asociada';
    } else if (isZeroDollarIncludedItem) {
      status = 'MATCH';
      expectedDisc = null;
      notes = 'Componente/accesorio incluido sin costo ($0 USD); excluido de evaluación de descuento';
    } else {
      switch (category) {
        case 'SOLUTION_SUPPORT':
        case 'SUCCESS_TRACK':
          if (matchedRule.solutionSupportDiscountPct !== undefined) {
            expectedDisc = matchedRule.solutionSupportDiscountPct;
          } else {
            status = 'UNCONFIGURED';
            notes = `Descuento SS/CX no informado para ${matchedRule.groupName}`;
            hasUnconfigured = true;
          }
          break;

        case 'SMARTNET_SNT':
          sntCount++;
          status = 'CONTRACT_CHECK_REQUIRED';
          notes = 'Condición contractual requerida. Oportunidad: migrar a Success Track / Solution Support.';
          break;

        case 'SUBSCRIPTION':
          if (iotStatus === 'YES' && matchedRule.iotSubscriptionDiscountPct !== undefined) {
            expectedDisc = matchedRule.iotSubscriptionDiscountPct;
          } else if (matchedRule.subscriptionDiscountPct !== undefined) {
            expectedDisc = matchedRule.subscriptionDiscountPct;
          } else {
            status = 'UNCONFIGURED';
            hasUnconfigured = true;
          }
          break;

        case 'PRODUCT': {
          const tiers = (iotStatus === 'YES' && matchedRule.iotProductTiers) 
            ? matchedRule.iotProductTiers 
            : matchedRule.productTiers;

          const matchedTier = tiers.find(t => effectiveBomGplUsd >= t.minUsd && effectiveBomGplUsd <= t.maxUsd);
          if (matchedTier) {
            expectedDisc = matchedTier.discountPct;
          } else {
            status = 'UNCONFIGURED';
            notes = `Monto BOM GPL ($${effectiveBomGplUsd.toLocaleString()} USD) fuera de tramos comerciales configurados`;
            hasUnconfigured = true;
          }
          break;
        }

        default:
          status = 'MANUAL_REVIEW';
      }

      if (expectedDisc !== null) {
        const diff = Math.round((observedDisc - expectedDisc + Number.EPSILON) * 100) / 100;
        if (Math.abs(diff) <= TOLERANCE_PCT) {
          status = 'MATCH';
          notes = `Descuento coincide con la referencia (${expectedDisc}%)`;
        } else {
          status = 'MISMATCH';
          notes = `Diferencia de ${diff > 0 ? '+' : ''}${diff} pts porcentuales respecto a norma (${expectedDisc}%)`;
        }
      }
    }

    auditedLines.push({
      lineNumber: String(item.lineNumber || ''),
      partNumber: item.partNumber || '',
      description: item.description || '',
      category,
      iotStatus,
      unitListPrice: effectiveListPrice,
      unitNetPrice: unitNetRaw,
      observedDiscountPct: observedDisc,
      calculatedDiscountPct: calculatedDisc,
      expectedDiscountPct: expectedDisc,
      differencePct: expectedDisc !== null ? observedDisc - expectedDisc : null,
      status,
      notes
    });
  }

  if (sntCount > 0 && matchedRule?.solutionSupportDiscountPct) {
    summary.push(`Se detectaron ${sntCount} contratos SNT. Se recomienda posicionar Success Track / Solution Support (55%).`);
  }

  const overallStatus = !matchedRule 
    ? 'NO_RULES' 
    : auditedLines.some(l => l.status === 'MISMATCH') 
    ? 'REQUIRES_REVIEW' 
    : hasUnconfigured 
    ? 'NOT_EVALUABLE' 
    : 'COMPLIANT';

  const resolvedCustomerName =
    typeof rawCustomerInput === 'string'
      ? rawCustomerInput
      : (matchResult.rawTargetFound || rawCustomerInput.companyName || rawCustomerInput.customerName || rawCustomerInput.fileName || 'No Identificado');

  return {
    timestamp: new Date().toISOString(),
    bomFingerprint: `${items.length}_${effectiveBomGplUsd}`,
    customerNameRaw: resolvedCustomerName,
    matchedAccount: matchedRule,
    identificationSource: matchResult.matchedSource,
    lines: auditedLines,
    sntOpportunityCount: sntCount,
    hasUnconfiguredTiers: hasUnconfigured,
    overallStatus,
    summaryObservations: summary
  };
}
