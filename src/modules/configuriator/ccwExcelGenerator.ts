// ============================================================================
// CISCO AUTOMATED v2.1 - CCW UPLOAD EXCEL GENERATOR (10-COLUMN MADRE-HIJO)
// Genera el archivo Excel oficial "UploadExcelTemplate" con hoja "Sheet1" y
// orden secuencial estricto MADRE -> HIJOS para ensamblado VALID en Cisco CCW.
// Soporta todo el portafolio Cisco & Meraki (Enterprise, Industrial IE, UCS M7,
// Nexus DC, Seguridad FPR/MX, Colaboración DP-9800/Room Bar), cable por defecto
// Norma Chile/Italia (CAB-IT: CAB-ACA / CAB-TA-IT / MA-PWR-CORD-IT), SmartNet
// (CON-SNT) y transceivers SFP compatibles.
// ============================================================================

import ExcelJS from 'exceljs';
import { sanitizeCsvCell } from '../../utils/exportSanitizers';
import {
  ExtractedRequirementResult,
  ExtractedRequirementItem,
  normalizeParentChassisSku,
} from './aiBomExtractor';
import {
  EOL_CATALOG_2026,
  EOL_MAPPING,
  resolveChassisRule,
  resolveMerakiSubLicense,
  resolvePowerCordSubItem,
  resolveSmartNetSubItem,
  estimateReferencePriceUsd,
  isVirtualSaasContainerParentSku,
  checkSkusInFastTrackDbBatch,
  normalizeCiscoDnaTermYears,
  sanitizeAndValidateCcwSku,
  SubItemConfig,
  PowerCordStandard,
  HomologatedProposal,
  ProposalPrioritySortMode,
  generateHomologatedProposalsForItem,
} from './catalogRules';
import { FastTrackProduct } from '../fasttrack/types';

function toExactArrayBuffer(data: ArrayBuffer | ArrayBufferLike | ArrayBufferView): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) {
    const out = new Uint8Array(data.byteLength);
    out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    return out.buffer;
  }
  const view = new Uint8Array(data);
  const out = new Uint8Array(view.byteLength);
  out.set(view);
  return out.buffer;
}

export interface CcwAssembledRow {
  rowId: string;
  parentIndex: number;
  isParent: boolean;
  partNumber: string;
  quantity: number;
  durationMonths: number | '';
  listPrice: number | '';
  discountPct: number | '';
  initialTerm: number | '';
  autoRenewTerm: number | '';
  billingModel: string;
  requestedStartDate: string;
  notes: string;
  // Metadatos enriquecidos para vista previa en UI y Valor GPL (Sin Descuento)
  rawMentionedSku?: string;
  resolvedChildModel?: string;
  wasReplacedFromEol?: boolean;
  isNonExistentSku?: boolean;
  clientRequestedPowerCord?: boolean;
  eolReason?: string;
  officialCiscoUrl?: string;
  fastTrackInfo?: FastTrackProduct | null;
  estimatedUnitListUsd?: number;
  estimatedTotalListUsd?: number;
  isGoldenTemplate?: boolean;
  goldenTemplateName?: string;
  goldenTemplateSource?: string;
  /** Valor GPL Unitario del Chasis físico (Sin Descuento) */
  unitChassisGplUsd?: number;
  /** Valor GPL Unitario de la Solución Madre-Hijo completa (Chasis + Licencia + Fuente/Módulo, Sin Descuento) */
  unitSolutionGplUsd?: number;
  /** Valor GPL Total de la Solución Madre-Hijo completa (Sin Descuento) */
  totalSolutionGplUsd?: number;
  clientDiscountPct?: number;
  estimatedUnitNetUsd?: number;
  estimatedTotalNetUsd?: number;
}

/**
 * Resuelve el SKU Madre objetivo de un ítem respetando:
 * 1) Si el ingeniero seleccionó una tarjeta de alternativa EOL en UI (`selectedEolAlternativeSku`).
 * 2) Si el modelo está en EOL 2026 o fue corregido por `sanitizeAndValidateCcwSku`.
 * 3) Si es un contenedor Meraki MS130 (`MS130-SWITCHES:MS130-48P`) o cualquier línea Cisco vigente.
 */
export function resolveTargetSkuForItem(item: ExtractedRequirementItem): {
  targetSku: string;
  wasReplacedFromEol: boolean;
  eolReason?: string;
  officialCiscoUrl?: string;
} {
  const tier = item.licenseTier === 'Advantage' ? 'Advantage' : 'Essentials';
  const rawSku = (item.rawMentionedSku || '').trim().toUpperCase();
  const eolEntry = EOL_CATALOG_2026[rawSku] || EOL_CATALOG_2026[rawSku.replace(/-HW$/i, '')];

  // 1. Si el usuario eligió explícitamente una alternativa EOL / Oficial en las tarjetas interactivas
  if (item.selectedEolAlternativeSku && (!item.keepOriginalSku || item.isNonExistentSku)) {
    const chosen = normalizeParentChassisSku(item.selectedEolAlternativeSku, tier);
    return {
      targetSku: chosen,
      wasReplacedFromEol: Boolean(rawSku && rawSku !== chosen),
      eolReason: item.eolReason || eolEntry?.eolNote,
      officialCiscoUrl: item.officialCiscoUrl || eolEntry?.officialCiscoDocUrl,
    };
  }

  const sanitizedSuggested = sanitizeAndValidateCcwSku(item.suggestedActiveSku || '');
  const suggested = normalizeParentChassisSku(sanitizedSuggested.sanitizedSku || item.suggestedActiveSku || '', tier);

  // Nunca permitir mantener un SKU inventado/inexistente en CCW
  if (item.keepOriginalSku && rawSku && !item.isNonExistentSku && !sanitizedSuggested.isNonExistentSku) {
    return {
      targetSku: rawSku,
      wasReplacedFromEol: false,
      eolReason: item.eolReason,
      officialCiscoUrl: item.officialCiscoUrl,
    };
  }

  // 2. Si el SKU original está en el catálogo EOL 2026
  if (rawSku && eolEntry) {
    const isCustomValidAlt =
      suggested &&
      suggested !== rawSku &&
      suggested !== `${rawSku}-HW` &&
      (suggested.startsWith('MS130-SWITCHES:') ||
        suggested.startsWith('MS225-') ||
        suggested.startsWith('C9200') ||
        suggested.startsWith('C9300') ||
        suggested.startsWith('C1200') ||
        suggested.startsWith('C1300') ||
        suggested.startsWith('IE-3') ||
        suggested.startsWith('UCSC-C2') ||
        suggested.startsWith('N9K-') ||
        suggested.startsWith('FPR') ||
        suggested.startsWith('MX') ||
        suggested.startsWith('DP-98') ||
        suggested.startsWith('CS-BAR'));

    const target = isCustomValidAlt
      ? suggested
      : normalizeParentChassisSku(eolEntry.replacementSku, tier);

    return {
      targetSku: target,
      wasReplacedFromEol: true,
      eolReason: sanitizedSuggested.correctionReason || item.eolReason || eolEntry.eolNote,
      officialCiscoUrl: eolEntry.officialCiscoDocUrl || item.officialCiscoUrl,
    };
  }

  if (rawSku && item.isEol2026 && suggested && suggested !== rawSku) {
    return {
      targetSku: suggested,
      wasReplacedFromEol: true,
      eolReason: sanitizedSuggested.correctionReason || item.eolReason || `Reemplazo sugerido 2026 para ${rawSku}`,
      officialCiscoUrl: item.officialCiscoUrl,
    };
  }

  if (suggested) {
    return {
      targetSku: suggested,
      wasReplacedFromEol: Boolean(
        (item.isEol2026 && rawSku && rawSku !== suggested) || sanitizedSuggested.inferredLegacyEolSku
      ),
      eolReason: sanitizedSuggested.correctionReason || item.eolReason,
      officialCiscoUrl: item.officialCiscoUrl,
    };
  }

  if (rawSku && !item.isEol2026 && !EOL_MAPPING[rawSku] && !rawSku.includes(' ')) {
    return {
      targetSku: normalizeParentChassisSku(rawSku, tier),
      wasReplacedFromEol: false,
      officialCiscoUrl: item.officialCiscoUrl,
    };
  }

  if (item.deviceType === 'industrial_switch') {
    return {
      targetSku: item.isPoe === false ? 'IE-3300-8T2S-E' : 'IE-3300-8P2S-E',
      wasReplacedFromEol: false,
      officialCiscoUrl:
        'https://www.cisco.com/c/en/us/products/switches/catalyst-ie3300-rugged-series/index.html',
    };
  }

  if (item.deviceType === 'server_ucs') {
    return {
      targetSku: 'UCSC-C220-M7S',
      wasReplacedFromEol: false,
      officialCiscoUrl:
        'https://www.cisco.com/c/en/us/products/servers-unified-computing/ucs-c220-m7-rack-server/index.html',
    };
  }

  if (item.deviceType === 'nexus_dc') {
    return {
      targetSku: 'N9K-C93180YC-FX3',
      wasReplacedFromEol: false,
      officialCiscoUrl:
        'https://www.cisco.com/c/en/us/products/switches/nexus-9000-series-switches/index.html',
    };
  }

  if (item.deviceType === 'license_only') {
    const rawUpper = (rawSku || suggested || '').toUpperCase();
    let target = suggested || rawSku || 'A-FLEX-3';
    if (rawUpper.includes('WEBEX') || rawUpper.includes('FLEX')) {
      target = 'A-FLEX-3';
    } else if (rawUpper.includes('EA') || rawUpper.includes('ENTERPRISE AGREEMENT')) {
      target = 'E3-ENT-AGMT';
    } else if (rawUpper.includes('UMB') || rawUpper.includes('UMBRELLA')) {
      target = 'UMB-SIG-ESS';
    } else if (rawUpper.includes('DUO')) {
      target = 'DUO-MFA';
    } else if (rawUpper.includes('ANYCONNECT') || rawUpper.includes('SECURE CLIENT') || rawUpper.includes('AC-')) {
      target = 'AC-PLS-P-3Y-S';
    } else if (rawUpper.includes('RENOVACION') || rawUpper.includes('CON-SNT') || rawUpper.includes('SMARTNET')) {
      target = rawUpper.startsWith('CON-SNT') ? rawUpper : 'CON-SNT-C9200L24';
    }
    return {
      targetSku: target,
      wasReplacedFromEol: false,
      officialCiscoUrl: 'https://www.cisco.com/site/us/en/products/collaboration/webex/index.html',
    };
  }

  if (item.deviceType === 'collaboration') {
    return {
      targetSku: 'DP-9851-K9',
      wasReplacedFromEol: false,
      officialCiscoUrl:
        'https://www.cisco.com/c/en/us/products/collaboration-endpoints/desk-phone-9800-series/index.html',
    };
  }

  if (item.deviceType === 'switch') {
    const ports = item.ports === 48 ? '48' : '24';
    const poe =
      item.isPoe === false ? 'T' : item.poeBudget === 'full_poe' && ports === '48' ? 'FP' : 'P';
    const uplink = item.uplinkType === '10G' || item.uplinkType === 'SFP+' ? '4X' : '4G';
    const tierCode = tier === 'Advantage' ? 'A' : 'E';
    return {
      targetSku: `C9200L-${ports}${poe}-${uplink}-${tierCode}`,
      wasReplacedFromEol: false,
      officialCiscoUrl:
        'https://www.cisco.com/c/en/us/products/switches/catalyst-9200-series-switches/index.html',
    };
  }

  if (item.deviceType === 'access_point') {
    return {
      targetSku: 'MR46-HW',
      wasReplacedFromEol: false,
      officialCiscoUrl: 'https://meraki.cisco.com/product/wi-fi/indoor-access-points/mr46/',
    };
  }

  if (item.deviceType === 'router') {
    return {
      targetSku: 'C8200-1N-4T',
      wasReplacedFromEol: false,
      officialCiscoUrl:
        'https://www.cisco.com/c/en/us/products/routers/catalyst-8200-series-edge-platforms/index.html',
    };
  }

  if (item.deviceType === 'firewall') {
    return {
      targetSku: 'FPR1010-NGFW-K9',
      wasReplacedFromEol: false,
    };
  }

  return {
    targetSku: normalizeParentChassisSku(rawSku || 'C9200L-24P-4G-E', tier),
    wasReplacedFromEol: false,
  };
}

/**
 * Garantiza que cualquier equipo Cisco que no esté en CHASSIS_RULES ni Meraki
 * aún tenga sus sub-líneas Hijo (de la IA o de ingeniería por familia) para
 * que NUNCA falle la estructura Madre-Hijo, respetando Norma Chile/Italia (CAB-IT).
 */
function resolveFallbackSubItems(
  targetSku: string,
  item: ExtractedRequirementItem,
  merakiLicenseMode: 'coterm' | 'subscription',
  defaultPowerCordStandard: PowerCordStandard = 'italy_chile'
): SubItemConfig[] {
  if (item.deviceType === 'license_only' || targetSku.startsWith('A-FLEX') || targetSku.startsWith('E3-') || targetSku.startsWith('UMB-') || targetSku.startsWith('DUO-') || targetSku.startsWith('CON-') || targetSku.startsWith('LIC-')) {
    if (Array.isArray(item.aiSubItems) && item.aiSubItems.length > 0) {
      return item.aiSubItems
        .filter((sub) => {
          const p = (sub.partNumber || '').trim().toUpperCase();
          return !p.startsWith('CAB-') && !p.startsWith('PWR-') && !p.startsWith('MA-PWR-CORD-');
        })
        .map((sub) => ({
          partNumber: sub.partNumber,
          qtyMultiplier: Number(sub.qtyMultiplier) > 0 ? Number(sub.qtyMultiplier) : 1,
          durationMonths: sub.durationMonths || (item.termYears ? item.termYears * 12 : 12),
          initialTerm: sub.initialTerm || (item.termYears ? item.termYears * 12 : 12),
          billingModel: sub.billingModel || 'Prepaid Term',
          description: sub.description,
        }));
    }
    return [];
  }
  const effectiveMerakiMode = item.merakiLicenseMode || merakiLicenseMode;
  const cordStd = item.powerCordStandard || defaultPowerCordStandard || 'italy_chile';

  // 1. Verificar si es Meraki (MR, CW-MR, MS, MX)
  const merakiSub = resolveMerakiSubLicense(targetSku, {
    licenseTier: item.licenseTier || 'Essentials',
    termYears: item.termYears || 3,
    merakiLicenseMode: effectiveMerakiMode,
  });
  if (merakiSub) {
    const subs: SubItemConfig[] = [merakiSub];
    if (targetSku.startsWith('MS') || targetSku.startsWith('MX')) {
      subs.push(resolvePowerCordSubItem('meraki_ms', cordStd));
    }
    return subs;
  }

  // 2. Si la IA ya estructuró los aiSubItems (Hijos), ajustarlos dinámicamente al plazo/tier/enchufe seleccionado
  if (Array.isArray(item.aiSubItems) && item.aiSubItems.length > 0) {
    const { skuSuffixYear, months } = normalizeCiscoDnaTermYears(item.termYears);
    const tierCode = item.licenseTier === 'Advantage' ? 'A' : 'E';
    const isC9300 = targetSku.startsWith('C9300');
    const isC1200Or1300 = targetSku.startsWith('C1200') || targetSku.startsWith('C1300');
    const resolvedCord = resolvePowerCordSubItem(
      isC9300 ? 'catalyst9300' : isC1200Or1300 ? 'catalyst1200_1300' : 'catalyst9200',
      cordStd
    );

    const mappedSubs: SubItemConfig[] = item.aiSubItems
      .filter((sub) => sub && sub.partNumber && sub.partNumber.trim().toUpperCase() !== targetSku)
      .map((sub) => {
        let pNum = sub.partNumber.trim().toUpperCase();
        let desc = sub.description || `Sub-componente CCW (${pNum})`;

        // Sincronizar cable de poder según el selector Norma Chile/Italia vs PDU vs Schuko vs NEMA USA vs Argentina
        if (
          /^(?:CAB-ACA|CAB-ACE|CAB-TA-IT|CAB-TA-EU|CAB-TA-NA|CAB-TA-AR|CAB-C13-IT|CAB-C13-CE|CAB-C13-C14-2M|CAB-C15-CBN|CAB-AC|CAB-ACR|MA-PWR-CORD-IT|MA-PWR-CORD-EU|MA-PWR-CORD-US|MA-PWR-CORD-AR)$/i.test(
            pNum
          )
        ) {
          pNum = resolvedCord.partNumber;
          desc = resolvedCord.description;
        }

        const isDnaOrLic =
          pNum.includes('-DNA-') ||
          pNum.startsWith('DNA-') ||
          pNum.startsWith('LIC-') ||
          pNum.startsWith('L-FPR') ||
          pNum.startsWith('DC-') ||
          pNum.startsWith('DCN-') ||
          pNum.startsWith('IE3') ||
          Boolean(sub.durationMonths);

        if (pNum.includes('-DNA-')) {
          pNum = pNum
            .replace(/-DNA-(E|A)-/i, `-DNA-${tierCode}-`)
            .replace(/-(1|3|5|7)Y$/i, `-${skuSuffixYear}Y`);
        } else if (pNum.includes('-NW-')) {
          pNum = pNum.replace(/-NW-(E|A)-/i, `-NW-${tierCode}-`);
        }

        return {
          partNumber: pNum,
          qtyMultiplier: Number(sub.qtyMultiplier) > 0 ? Number(sub.qtyMultiplier) : 1,
          durationMonths: isDnaOrLic ? months : undefined,
          initialTerm: isDnaOrLic ? months : undefined,
          billingModel: isDnaOrLic ? sub.billingModel || 'Prepaid Term' : undefined,
          description: desc,
        };
      });

    if (item.includeSmartNet && !mappedSubs.some((s) => s.partNumber.startsWith('CON-SNT'))) {
      const sntSub = resolveSmartNetSubItem(targetSku, {
        licenseTier: item.licenseTier || 'Essentials',
        termYears: item.termYears || 3,
        includeSmartNet: true,
        smartNetLevel: item.smartNetLevel || '8x5xNBD',
      });
      if (sntSub) mappedSubs.push(sntSub);
    }

    return mappedSubs;
  }

  // 3. Fallback universal por tipo de dispositivo para que siempre exista Madre-Hijo con cable Norma Chile/Italia
  const { skuSuffixYear, months } = normalizeCiscoDnaTermYears(item.termYears);
  const tierCode = item.licenseTier === 'Advantage' ? 'A' : 'E';
  const cordItem = resolvePowerCordSubItem('catalyst9200', cordStd);
  const baseSubs: SubItemConfig[] = [];

  if (targetSku.startsWith('FPR') || item.deviceType === 'firewall') {
    const baseFpr = targetSku.split('-')[0] || 'FPR1010';
    baseSubs.push(
      {
        partNumber: `L-${baseFpr}T-TMC-${skuSuffixYear}Y`,
        qtyMultiplier: 1,
        durationMonths: months,
        initialTerm: months,
        billingModel: 'Prepaid Term',
        description: `Cisco Secure Firewall ${baseFpr} Threat, Malware & URL License (${skuSuffixYear}Y)`,
      },
      cordItem
    );
  } else if (targetSku.startsWith('CW91') || item.deviceType === 'access_point') {
    baseSubs.push(
      {
        partNumber: `DNA-E-${skuSuffixYear}Y`,
        qtyMultiplier: 1,
        durationMonths: months,
        initialTerm: months,
        billingModel: 'Prepaid Term',
        description: `Cisco Wireless DNA ${item.licenseTier || 'Essentials'} Term (${skuSuffixYear}Y)`,
      },
      {
        partNumber: 'AIR-AP-BRACKET-2',
        qtyMultiplier: 1,
        description: 'Cisco AP Universal Mounting Bracket',
      }
    );
  } else if (targetSku.startsWith('ISR') || targetSku.startsWith('C11') || item.deviceType === 'router') {
    baseSubs.push(
      {
        partNumber: `DNA-C-T0-${tierCode}-${skuSuffixYear}Y`,
        qtyMultiplier: 1,
        durationMonths: months,
        initialTerm: months,
        billingModel: 'Prepaid Term',
        description: `Cisco DNA Subscription for Router (${skuSuffixYear}Y)`,
      },
      cordItem
    );
  }

  if (item.includeSmartNet) {
    const sntSub = resolveSmartNetSubItem(targetSku, {
      licenseTier: item.licenseTier || 'Essentials',
      termYears: item.termYears || 3,
      includeSmartNet: true,
      smartNetLevel: item.smartNetLevel || '8x5xNBD',
    });
    if (sntSub) baseSubs.push(sntSub);
  }

  return baseSubs;
}

/**
 * Construye las filas secuenciales de ensamblado CCW (MADRE -> HIJOS) y las cruza con Fast Track DB
 */
export async function buildAssembledCcwRows(
  req: ExtractedRequirementResult,
  merakiLicenseMode: 'coterm' | 'subscription' = 'subscription',
  defaultPowerCordStandard: PowerCordStandard = 'italy_chile'
): Promise<CcwAssembledRow[]> {
  const rows: CcwAssembledRow[] = [];
  const resolvedTargets = (req.items || []).map((item) => resolveTargetSkuForItem(item));
  const targetLookupSkus = resolvedTargets.map(({ targetSku }) =>
    targetSku.includes(':') ? targetSku.split(':')[1] : targetSku
  );
  const ftBatchMap = await checkSkusInFastTrackDbBatch(targetLookupSkus);

  for (let idx = 0; idx < (req.items || []).length; idx++) {
    const item = req.items[idx];
    const qty = item.quantity > 0 ? item.quantity : 1;
    const { targetSku, wasReplacedFromEol, eolReason, officialCiscoUrl } = resolvedTargets[idx];

    const containerChildModel = targetSku.includes(':') ? targetSku.split(':')[1] : undefined;
    const ftMatch = ftBatchMap[containerChildModel || targetSku] || null;
    const rule = resolveChassisRule(targetSku);
    const effectiveCordStd = item.powerCordStandard || defaultPowerCordStandard || 'italy_chile';
    const effectiveMerakiMode = item.merakiLicenseMode || merakiLicenseMode;
    const safePct = (n: number): number => (Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);
    const explicitItemDiscount =
      typeof item.discountPct === 'number' && Number.isFinite(item.discountPct) && item.discountPct >= 0 && item.discountPct <= 100;
    const itemDiscountPct =
      explicitItemDiscount
        ? safePct(item.discountPct!)
        : item.unitListPriceUsd && item.unitNetPriceUsd && item.unitListPriceUsd > 0
          ? safePct(Number(((1 - item.unitNetPriceUsd / item.unitListPriceUsd) * 100).toFixed(2)))
          : 0;
    const hasExplicitItemDiscount =
      explicitItemDiscount || Boolean(item.unitListPriceUsd && item.unitNetPriceUsd && item.unitListPriceUsd > 0);

    if (rule) {
      const subItems = rule.defaultSubItems({
        licenseTier: item.licenseTier || 'Essentials',
        termYears: item.termYears || 3,
        isPoe: item.isPoe ?? true,
        uplinkType: item.uplinkType,
        includeStackingKit: item.includeStacking,
        includeRedundantPsu: item.includeRedundantPsu,
        includeSmartNet: item.includeSmartNet,
        smartNetLevel: item.smartNetLevel || '8x5xNBD',
        powerCordStandard: effectiveCordStd,
        merakiLicenseMode: effectiveMerakiMode,
        selectedModel: containerChildModel,
      });

      const isVirtualContainer =
        rule.parentSku === 'MS130-SWITCHES' || isVirtualSaasContainerParentSku(rule.parentSku);
      const rawChassisGpl = isVirtualContainer
        ? 0
        : (item.unitListPriceUsd && item.unitListPriceUsd > 0 ? item.unitListPriceUsd : undefined) ||
          ftMatch?.listPrice ||
          estimateReferencePriceUsd(containerChildModel ? targetSku : rule.parentSku, true);

      const parentUnitUsd = isVirtualContainer ? 0 : rawChassisGpl;
      const isParentServiceSku = rule.parentSku.trim().toUpperCase().startsWith('CON-');
      const rawEffectiveParentDisc = hasExplicitItemDiscount
        ? itemDiscountPct
        : safePct(ftMatch?.distributorDiscount || 0);
      const effectiveParentDisc = isParentServiceSku
        ? Math.min(rawEffectiveParentDisc, 22.65)
        : rawEffectiveParentDisc;
      const parentUnitNet = Number((parentUnitUsd * (1 - effectiveParentDisc / 100)).toFixed(2));

      let childrenUnitGplSum = 0;
      const builtChildRows: CcwAssembledRow[] = [];

      for (let sIdx = 0; sIdx < subItems.length; sIdx++) {
        const sub = subItems[sIdx];
        const childQty = qty * sub.qtyMultiplier;
        const aiMatchingSub = Array.isArray(item.aiSubItems)
          ? item.aiSubItems.find(
              (a) => (a.partNumber || '').trim().toUpperCase() === sub.partNumber.trim().toUpperCase()
            )
          : undefined;
        const isPhysicalContainerChild =
          isVirtualContainer &&
          Boolean(ftMatch) &&
          (sub.partNumber.trim().toUpperCase() === (containerChildModel || '').trim().toUpperCase() ||
            sub.partNumber.trim().toUpperCase() === targetSku.trim().toUpperCase());
        const childUnitUsd =
          (aiMatchingSub?.unitListPriceUsd !== undefined && aiMatchingSub.unitListPriceUsd >= 0
            ? aiMatchingSub.unitListPriceUsd
            : undefined) ??
          (isPhysicalContainerChild && ftMatch?.listPrice ? ftMatch.listPrice : undefined) ??
          (typeof sub.unitListPriceUsd === 'number' && sub.unitListPriceUsd >= 0
            ? sub.unitListPriceUsd
            : undefined) ??
          estimateReferencePriceUsd(sub.partNumber, false);
        const isServiceSub = sub.partNumber.trim().toUpperCase().startsWith('CON-');
        const rawChildDiscPct = safePct(
          aiMatchingSub?.discountPct !== undefined
            ? aiMatchingSub.discountPct
            : hasExplicitItemDiscount
              ? itemDiscountPct
              : isPhysicalContainerChild && ftMatch
                ? ftMatch.distributorDiscount
                : 0
        );
        const childDiscPct = isServiceSub ? Math.min(rawChildDiscPct, 22.65) : rawChildDiscPct;
        const childUnitNet = Number((childUnitUsd * (1 - childDiscPct / 100)).toFixed(2));

        childrenUnitGplSum += childUnitUsd * sub.qtyMultiplier;

        builtChildRows.push({
          rowId: `row-${idx}-sub-${sIdx}`,
          parentIndex: idx,
          isParent: false,
          partNumber: sub.partNumber,
          quantity: childQty,
          durationMonths: sub.durationMonths || '',
          listPrice: '',
          discountPct: childDiscPct > 0 ? childDiscPct : '',
          initialTerm: sub.initialTerm || '',
          autoRenewTerm: sub.autoRenewTerm || '',
          billingModel: sub.billingModel || '',
          requestedStartDate: '',
          notes: sub.description,
          ...(isPhysicalContainerChild && ftMatch ? { fastTrackInfo: ftMatch } : {}),
          estimatedUnitListUsd: childUnitUsd,
          estimatedTotalListUsd: childUnitUsd * childQty,
          clientDiscountPct:
            aiMatchingSub?.discountPct !== undefined || hasExplicitItemDiscount
              ? childDiscPct
              : undefined,
          estimatedUnitNetUsd: childUnitNet,
          estimatedTotalNetUsd: childUnitNet * childQty,
        });
      }

      const unitSolutionGplUsd = Number((parentUnitUsd + childrenUnitGplSum).toFixed(2));
      const totalSolutionGplUsd = Number((unitSolutionGplUsd * qty).toFixed(2));

      // 1. Fila MADRE (Chasis Principal o Contenedor Oficial CCW como MS130-SWITCHES)
      const isRenewalRow = rule.family === 'service_renewal';
      const renewalMonths = (item.termYears && item.termYears > 0 ? item.termYears : 1) * 12;
      rows.push({
        rowId: `row-${idx}-parent`,
        parentIndex: idx,
        isParent: true,
        partNumber: rule.parentSku,
        quantity: qty,
        durationMonths: isRenewalRow ? renewalMonths : '',
        listPrice: item.unitListPriceUsd && item.unitListPriceUsd > 0 ? item.unitListPriceUsd : '',
        discountPct: hasExplicitItemDiscount ? effectiveParentDisc : '',
        initialTerm: isRenewalRow ? renewalMonths : '',
        autoRenewTerm: '',
        billingModel: isRenewalRow ? 'Prepaid Term' : '',
        requestedStartDate: '',
        notes: item.notes || rule.description,
        rawMentionedSku: item.rawMentionedSku,
        resolvedChildModel: containerChildModel,
        wasReplacedFromEol,
        isNonExistentSku: Boolean(item.isNonExistentSku),
        clientRequestedPowerCord: Boolean(item.clientRequestedPowerCord),
        eolReason,
        officialCiscoUrl: officialCiscoUrl || rule.officialUrl,
        isGoldenTemplate: Boolean(rule.isGoldenTemplate),
        goldenTemplateName: rule.goldenTemplateName,
        goldenTemplateSource: rule.goldenTemplateSource,
        fastTrackInfo: ftMatch,
        estimatedUnitListUsd: parentUnitUsd,
        estimatedTotalListUsd: parentUnitUsd * qty,
        unitChassisGplUsd: rawChassisGpl,
        unitSolutionGplUsd,
        totalSolutionGplUsd,
        clientDiscountPct: hasExplicitItemDiscount ? effectiveParentDisc : undefined,
        estimatedUnitNetUsd: parentUnitNet,
        estimatedTotalNetUsd: parentUnitNet * qty,
      });

      // 2. Filas HIJAS consecutivas
      rows.push(...builtChildRows);
    } else {
      const parentUnitUsd =
        (item.unitListPriceUsd && item.unitListPriceUsd > 0 ? item.unitListPriceUsd : undefined) ||
        ftMatch?.listPrice ||
        estimateReferencePriceUsd(targetSku, true);
      const isFallbackParentService = targetSku.trim().toUpperCase().startsWith('CON-');
      const rawEffectiveParentDisc = hasExplicitItemDiscount
        ? itemDiscountPct
        : safePct(ftMatch?.distributorDiscount || 0);
      const effectiveParentDisc = isFallbackParentService
        ? Math.min(rawEffectiveParentDisc, 22.65)
        : rawEffectiveParentDisc;
      const parentUnitNet = Number((parentUnitUsd * (1 - effectiveParentDisc / 100)).toFixed(2));

      const fallbackSubs = resolveFallbackSubItems(
        targetSku,
        item,
        effectiveMerakiMode,
        effectiveCordStd
      );

      let childrenUnitGplSum = 0;
      const builtFallbackChildRows: CcwAssembledRow[] = [];

      for (let sIdx = 0; sIdx < fallbackSubs.length; sIdx++) {
        const sub = fallbackSubs[sIdx];
        const childQty = qty * sub.qtyMultiplier;
        const childUnitUsd =
          (sub.unitListPriceUsd !== undefined && sub.unitListPriceUsd >= 0
            ? sub.unitListPriceUsd
            : undefined) ?? estimateReferencePriceUsd(sub.partNumber, false);
        const isFallbackServiceSub = sub.partNumber.trim().toUpperCase().startsWith('CON-');
        const rawFallbackChildDisc = safePct(
          sub.discountPct !== undefined
            ? sub.discountPct
            : hasExplicitItemDiscount
              ? itemDiscountPct
              : 0
        );
        const childDiscPct = isFallbackServiceSub
          ? Math.min(rawFallbackChildDisc, 22.65)
          : rawFallbackChildDisc;
        const childUnitNet = Number((childUnitUsd * (1 - childDiscPct / 100)).toFixed(2));

        childrenUnitGplSum += childUnitUsd * sub.qtyMultiplier;

        builtFallbackChildRows.push({
          rowId: `row-${idx}-sub-${sIdx}`,
          parentIndex: idx,
          isParent: false,
          partNumber: sub.partNumber,
          quantity: childQty,
          durationMonths: sub.durationMonths || '',
          listPrice: '',
          discountPct: childDiscPct > 0 ? childDiscPct : '',
          initialTerm: sub.initialTerm || '',
          autoRenewTerm: sub.autoRenewTerm || '',
          billingModel: sub.billingModel || '',
          requestedStartDate: '',
          notes: sub.description,
          estimatedUnitListUsd: childUnitUsd,
          estimatedTotalListUsd: childUnitUsd * childQty,
          clientDiscountPct:
            sub.discountPct !== undefined || hasExplicitItemDiscount ? childDiscPct : undefined,
          estimatedUnitNetUsd: childUnitNet,
          estimatedTotalNetUsd: childUnitNet * childQty,
        });
      }

      const termSuffixMatch = targetSku.match(/-(1|3|5|7|10)Y(?:[A-Z0-9-]*)$/i);
      const inferredTermYears =
        item.termYears && item.termYears > 0
          ? item.termYears
          : termSuffixMatch
            ? Number(termSuffixMatch[1])
            : 0;
      const isFallbackLicense = item.deviceType === 'license_only' && inferredTermYears > 0;
      const fallbackMonths = isFallbackLicense ? inferredTermYears * 12 : '';
      let extraSfpUnitGplSum = 0;
      const builtExtraSfpRows: CcwAssembledRow[] = [];
      if (Array.isArray(item.extraTransceivers) && item.extraTransceivers.length > 0) {
        for (let tIdx = 0; tIdx < item.extraTransceivers.length; tIdx++) {
          const tr = item.extraTransceivers[tIdx];
          if (!tr || !tr.sku) continue;
          const sanitizedTr = sanitizeAndValidateCcwSku(tr.sku).sanitizedSku;
          const perUnitTrQty = tr.qty > 0 ? tr.qty : 2;
          const trQty = perUnitTrQty * qty;
          const trUnitUsd = estimateReferencePriceUsd(sanitizedTr, false);
          const trUnitNet = Number((trUnitUsd * (1 - itemDiscountPct / 100)).toFixed(2));
          extraSfpUnitGplSum += trUnitUsd * perUnitTrQty;
          builtExtraSfpRows.push({
            rowId: `row-${idx}-sfp-${tIdx}`,
            parentIndex: idx,
            isParent: false,
            partNumber: sanitizedTr,
            quantity: trQty,
            durationMonths: '',
            listPrice: '',
            discountPct: hasExplicitItemDiscount ? itemDiscountPct : '',
            initialTerm: '',
            autoRenewTerm: '',
            billingModel: '',
            requestedStartDate: '',
            notes: `${tr.description || 'Cisco Validated Transceiver Module'} (${perUnitTrQty}x por equipo)`,
            estimatedUnitListUsd: trUnitUsd,
            estimatedTotalListUsd: trUnitUsd * trQty,
            clientDiscountPct: hasExplicitItemDiscount ? itemDiscountPct : undefined,
            estimatedUnitNetUsd: trUnitNet,
            estimatedTotalNetUsd: trUnitNet * trQty,
          });
        }
      }

      const unitSolutionGplUsd = Number((parentUnitUsd + childrenUnitGplSum + extraSfpUnitGplSum).toFixed(2));
      const totalSolutionGplUsd = Number((unitSolutionGplUsd * qty).toFixed(2));

      // 1. Fila MADRE (Equipo principal)
      rows.push({
        rowId: `row-${idx}-parent`,
        parentIndex: idx,
        isParent: true,
        partNumber: targetSku,
        quantity: qty,
        durationMonths: fallbackMonths,
        listPrice: item.unitListPriceUsd && item.unitListPriceUsd > 0 ? item.unitListPriceUsd : '',
        discountPct: hasExplicitItemDiscount ? effectiveParentDisc : '',
        initialTerm: fallbackMonths,
        autoRenewTerm: '',
        billingModel: isFallbackLicense ? 'Prepaid Term' : '',
        requestedStartDate: '',
        notes: item.notes || `Cisco Hardware (${targetSku})`,
        rawMentionedSku: item.rawMentionedSku,
        wasReplacedFromEol,
        isNonExistentSku: Boolean(item.isNonExistentSku),
        clientRequestedPowerCord: Boolean(item.clientRequestedPowerCord),
        eolReason,
        officialCiscoUrl,
        fastTrackInfo: ftMatch,
        estimatedUnitListUsd: parentUnitUsd,
        estimatedTotalListUsd: parentUnitUsd * qty,
        unitChassisGplUsd: parentUnitUsd,
        unitSolutionGplUsd,
        totalSolutionGplUsd,
        clientDiscountPct: hasExplicitItemDiscount ? effectiveParentDisc : undefined,
        estimatedUnitNetUsd: parentUnitNet,
        estimatedTotalNetUsd: parentUnitNet * qty,
      });

      // 2. Filas HIJAS
      rows.push(...builtFallbackChildRows);
      rows.push(...builtExtraSfpRows);
    }

    // 3. Si el ingeniero agregó Transceivers SFP / Fibra / DAC en bloque con ChassisRule
    if (rule && Array.isArray(item.extraTransceivers) && item.extraTransceivers.length > 0) {
      let extraSfpUnitGplSum = 0;
      const parentRow = rows.find((r) => r.rowId === `row-${idx}-parent`);
      for (let tIdx = 0; tIdx < item.extraTransceivers.length; tIdx++) {
        const tr = item.extraTransceivers[tIdx];
        if (!tr || !tr.sku) continue;
        const sanitizedTr = sanitizeAndValidateCcwSku(tr.sku).sanitizedSku;
        const perUnitTrQty = tr.qty > 0 ? tr.qty : 2;
        const trQty = perUnitTrQty * qty;
        const trUnitUsd = estimateReferencePriceUsd(sanitizedTr, false);
        const trUnitNet = Number((trUnitUsd * (1 - itemDiscountPct / 100)).toFixed(2));
        extraSfpUnitGplSum += trUnitUsd * perUnitTrQty;
        rows.push({
          rowId: `row-${idx}-sfp-${tIdx}`,
          parentIndex: idx,
          isParent: false,
          partNumber: sanitizedTr,
          quantity: trQty,
          durationMonths: '',
          listPrice: '',
          discountPct: hasExplicitItemDiscount ? itemDiscountPct : '',
          initialTerm: '',
          autoRenewTerm: '',
          billingModel: '',
          requestedStartDate: '',
          notes: `${tr.description || 'Cisco Validated Transceiver Module'} (${perUnitTrQty}x por equipo)`,
          estimatedUnitListUsd: trUnitUsd,
          estimatedTotalListUsd: trUnitUsd * trQty,
          clientDiscountPct: hasExplicitItemDiscount ? itemDiscountPct : undefined,
          estimatedUnitNetUsd: trUnitNet,
          estimatedTotalNetUsd: trUnitNet * trQty,
        });
      }
      if (parentRow && extraSfpUnitGplSum > 0) {
        const nextUnitGpl = Number(((parentRow.unitSolutionGplUsd || 0) + extraSfpUnitGplSum).toFixed(2));
        parentRow.unitSolutionGplUsd = nextUnitGpl;
        parentRow.totalSolutionGplUsd = Number((nextUnitGpl * qty).toFixed(2));
      }
    }
  }

  return rows;
}

/**
 * Genera el Workbook Excel (.xlsx) con las 10 columnas oficiales de UploadExcelTemplate de Cisco CCW
 */
export async function generateCcwUploadWorkbook(
  req: ExtractedRequirementResult,
  precomputedRows?: CcwAssembledRow[]
): Promise<{
  buffer: ArrayBuffer;
  filename: string;
  summaryRows: number;
  assembledRows: CcwAssembledRow[];
}> {
  const assembledRows = precomputedRows || (await buildAssembledCcwRows(req));

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Sheet1');

  worksheet.columns = [
    { header: 'Part Number', key: 'partNumber', width: 28 },
    { header: 'Quantity', key: 'quantity', width: 12 },
    { header: 'Duration (Mnths)', key: 'durationMonths', width: 18 },
    { header: 'List Price', key: 'listPrice', width: 14 },
    { header: 'Discount %', key: 'discountPct', width: 14 },
    { header: 'Initial Term(Months)', key: 'initialTerm', width: 20 },
    { header: 'Auto Renew Term(Months)', key: 'autoRenewTerm', width: 22 },
    { header: 'Billing Model', key: 'billingModel', width: 18 },
    { header: 'Requested Start Date', key: 'requestedStartDate', width: 20 },
    { header: 'Notes', key: 'notes', width: 38 },
  ];

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, size: 10 };

  for (const r of assembledRows) {
    // Dejar la columna Notes vacía en el archivo UploadExcelTemplate (.xlsx) para evitar que
    // Cisco CCW inserte una fila extra de comentario sin precio (Fila 19) al exportar el Estimate.
    worksheet.addRow({
      partNumber: r.partNumber,
      quantity: r.quantity,
      durationMonths: r.durationMonths === '' ? '' : Number(r.durationMonths),
      listPrice: '',
      discountPct: r.discountPct === '' ? '' : Number(r.discountPct),
      initialTerm: r.initialTerm === '' ? '' : Number(r.initialTerm),
      autoRenewTerm: r.autoRenewTerm === '' ? '' : Number(r.autoRenewTerm),
      billingModel: r.billingModel || '',
      requestedStartDate: r.requestedStartDate || '',
      notes: '',
    });
  }

  const clientTag = (req.clientName || 'Cliente')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const filename = `CCW_BOM_Upload_${clientTag || 'Cliente'}.xlsx`;
  const rawBuffer = await workbook.xlsx.writeBuffer();
  const buffer = toExactArrayBuffer(rawBuffer);

  return {
    buffer,
    filename,
    summaryRows: assembledRows.length,
    assembledRows,
  };
}

/**
 * Genera un Workbook Ejecutivo Comparativo de las 3+ Propuestas Homologadas con Valor GPL (Sin Descuentos),
 * % Homologación, Mejor % Descuento, Valor Neto Estimado y desglose Madre-Hijo, además de la hoja "Sheet1" oficial CCW.
 */
export async function generateProposalsComparisonWorkbook(params: {
  req: ExtractedRequirementResult;
  proposalsByItemIdx: Record<number, HomologatedProposal[]>;
  sortMode: ProposalPrioritySortMode;
  assembledRows: CcwAssembledRow[];
  pureGplMode?: boolean;
}): Promise<{
  buffer: ArrayBuffer;
  filename: string;
}> {
  const { req, proposalsByItemIdx, sortMode, assembledRows, pureGplMode } = params;
  const workbook = new ExcelJS.Workbook();

  // Hoja 1: Comparativo Ejecutivo de las 3+ Propuestas Homologadas (Valor GPL Sin Descuento + Prioridad)
  const compSheet = workbook.addWorksheet('Comparativo 3 Propuestas GPL');
  compSheet.columns = [
    { header: 'Prioridad #', key: 'rank', width: 14 },
    { header: 'Equipo Solicitado / EOL', key: 'requestedSku', width: 24 },
    { header: 'Propuesta SKU Madre CCW', key: 'recommendedSku', width: 28 },
    { header: 'Estrategia / Tier', key: 'strategyTag', width: 28 },
    { header: '% Homologación Técnica', key: 'compatibilityPct', width: 22 },
    { header: 'Cant.', key: 'qty', width: 10 },
    { header: 'Valor GPL Chasis Unit. (Sin Dcto USD)', key: 'unitChassisGplUsd', width: 32 },
    { header: 'Valor GPL Solución Madre-Hijo Unit. (Sin Dcto USD)', key: 'unitSolutionGplUsd', width: 42 },
    { header: 'Valor GPL Total Solución (Sin Dcto USD)', key: 'totalSolutionGplUsd', width: 36 },
    { header: '% Mejor Descuento', key: 'bestDiscountPct', width: 18 },
    { header: 'Origen Descuento', key: 'discountSourceLabel', width: 26 },
    { header: 'Valor Neto Estimado Total (USD)', key: 'totalEstimatedNetUsd', width: 28 },
    { header: 'Ahorro Estimado (USD)', key: 'totalSavingsUsd', width: 22 },
    { header: 'Score Prioridad', key: 'priorityScore', width: 16 },
    { header: 'Desglose Sub-SKUs Hijos (Licencia / Fuente / Cable)', key: 'subItemsDetail', width: 58 },
    { header: 'Justificación de Homologación', key: 'description', width: 55 },
  ];

  const headerRow = compSheet.getRow(1);
  headerRow.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };

  (req.items || []).forEach((it, idx) => {
    const qty = it.quantity > 0 ? it.quantity : 1;
    const proposals =
      proposalsByItemIdx[idx] ||
      generateHomologatedProposalsForItem({
        rawMentionedSku: it.rawMentionedSku,
        suggestedActiveSku: it.suggestedActiveSku,
        deviceType: it.deviceType,
        ports: it.ports,
        isPoe: it.isPoe,
        poeBudget: it.poeBudget,
        uplinkType: it.uplinkType,
        licenseTier: it.licenseTier || 'Essentials',
        termYears: it.termYears || 3,
        quantity: qty,
        includeStacking: it.includeStacking,
        includeRedundantPsu: it.includeRedundantPsu,
        includeSmartNet: it.includeSmartNet,
        smartNetLevel: it.smartNetLevel || '8x5xNBD',
        powerCordStandard: it.powerCordStandard || 'italy_chile',
        merakiLicenseMode: it.merakiLicenseMode || 'subscription',
        sortMode,
      });

    proposals.forEach((prop) => {
      const isSmartNetProp = prop.recommendedSku.trim().toUpperCase().startsWith('CON-');
      const rawDisc = Number(prop.bestDiscountPct ?? prop.estimatedDiscountPct) || 0;
      const cappedDisc = isSmartNetProp ? Math.min(rawDisc, 22.65) : rawDisc;
      const effectiveDisc = pureGplMode ? 0 : cappedDisc;
      const gplSolutionTotal = Number(prop.totalSolutionGplUsd) || 0;
      const estNetTotal =
        cappedDisc !== rawDisc
          ? Number((gplSolutionTotal * (1 - cappedDisc / 100)).toFixed(2))
          : Number(prop.totalEstimatedNetUsd ?? prop.estimatedTotalNetUsd) || 0;
      const effectiveNetTotal = pureGplMode ? gplSolutionTotal : estNetTotal;
      const estSavings =
        cappedDisc !== rawDisc
          ? Number(Math.max(0, gplSolutionTotal - estNetTotal).toFixed(2))
          : Number(prop.totalSavingsUsd ?? prop.estimatedSavingsUsd) || 0;
      const effectiveSavings = pureGplMode ? 0 : estSavings;
      const subList = prop.subItemsSummary || prop.subItemsBreakdown || [];

      const subDetail = subList
        .map(
          (s) =>
            `${s.qty}x ${s.partNumber} (GPL: US$${(Number(s.totalGplUsd) || 0).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })})`
        )
        .join(' + ');

      const added = compSheet.addRow({
        rank: `Propuesta #${prop.priorityRank}`,
        requestedSku: it.rawMentionedSku || it.suggestedActiveSku || `Ítem #${idx + 1}`,
        recommendedSku: prop.recommendedSku.replace(':', ' → '),
        strategyTag: `${prop.strategyTag || 'Propuesta Homologada'} — ${prop.title}`,
        compatibilityPct: `${Number(prop.compatibilityPct) || 100}%`,
        qty,
        unitChassisGplUsd: Number(prop.unitChassisGplUsd) || 0,
        unitSolutionGplUsd: Number(prop.unitSolutionGplUsd) || 0,
        totalSolutionGplUsd: gplSolutionTotal,
        bestDiscountPct: `${effectiveDisc.toFixed(1)}%`,
        discountSourceLabel: pureGplMode
          ? 'Valor GPL Puro (0% Descuento)'
          : prop.discountSourceLabel || prop.promoBadge || 'Deal Reg',
        totalEstimatedNetUsd: effectiveNetTotal,
        totalSavingsUsd: effectiveSavings,
        priorityScore: Number(prop.priorityScore) || 0,
        subItemsDetail: subDetail,
        description: prop.description,
      });

      if (prop.priorityRank === 1) {
        added.font = { bold: true };
      }
    });
  });

  // Hoja 2: Sheet1 oficial para carga directa en Cisco CCW
  const ccwSheet = workbook.addWorksheet('Sheet1');
  ccwSheet.columns = [
    { header: 'Part Number', key: 'partNumber', width: 28 },
    { header: 'Quantity', key: 'quantity', width: 12 },
    { header: 'Duration (Mnths)', key: 'durationMonths', width: 18 },
    { header: 'List Price', key: 'listPrice', width: 14 },
    { header: 'Discount %', key: 'discountPct', width: 14 },
    { header: 'Initial Term(Months)', key: 'initialTerm', width: 20 },
    { header: 'Auto Renew Term(Months)', key: 'autoRenewTerm', width: 22 },
    { header: 'Billing Model', key: 'billingModel', width: 18 },
    { header: 'Requested Start Date', key: 'requestedStartDate', width: 20 },
    { header: 'Notes', key: 'notes', width: 38 },
  ];
  ccwSheet.getRow(1).font = { bold: true, size: 10 };

  for (const r of assembledRows) {
    ccwSheet.addRow({
      partNumber: r.partNumber,
      quantity: r.quantity,
      durationMonths: r.durationMonths === '' ? '' : Number(r.durationMonths),
      listPrice: '',
      discountPct: r.discountPct === '' ? '' : Number(r.discountPct),
      initialTerm: r.initialTerm === '' ? '' : Number(r.initialTerm),
      autoRenewTerm: r.autoRenewTerm === '' ? '' : Number(r.autoRenewTerm),
      billingModel: r.billingModel || '',
      requestedStartDate: r.requestedStartDate || '',
      notes: '',
    });
  }

  const clientTag = (req.clientName || 'Cliente')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const filename = `Comparativo_3_Propuestas_GPL_${clientTag || 'Cliente'}.xlsx`;
  const rawBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: toExactArrayBuffer(rawBuffer),
    filename,
  };
}

/**
 * Exporta el BOM en formato compatible con Netformx DesignXpert (.csv).
 * Formato estándar Netformx: Part Number, Quantity, Description, Category, Parent Index
 */
export function generateNetformxCsv(
  req: ExtractedRequirementResult,
  assembledRows: CcwAssembledRow[]
): { content: string; filename: string } {
  const headers = 'Part Number,Quantity,Description,Category,Parent Index\n';
  const lines = assembledRows.map((r) => {
    const pn = sanitizeCsvCell(r.partNumber || '');
    const qty = r.quantity || 1;
    const desc = sanitizeCsvCell(r.notes || r.partNumber || '');
    const cat = r.isParent ? '"Chassis / Parent"' : '"Sub-Item / License"';
    const parentIdx = r.isParent ? '""' : sanitizeCsvCell(r.parentIndex);
    return `${pn},${qty},${desc},${cat},${parentIdx}`;
  });

  const clientTag = (req.clientName || 'Cliente')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const filename = `Netformx_BOM_${clientTag || 'Cliente'}.csv`;
  return {
    content: '\uFEFF' + headers + lines.join('\n'),
    filename,
  };
}

