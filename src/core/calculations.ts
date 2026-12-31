// ============================================================================
// CISCO AUTOMATED v2.1 - PURE CALCULATION & CLASSIFICATION ENGINE
// ============================================================================

import { QuoteParameters, OverrideRuleType, ProcessedEstimateResult } from './types';
import { generateQuotationFileName, isPureLicensingQuote, resolveEffectiveQuoteRates } from './exportUtils';
import { isCiscoIntangibleSku } from './ciscoTaxonomy';
import {
  isCiscoAccessorySku,
  isMotherLineFormat,
  normalizeCcwLineNumber,
  isEolAccessoryOrProductSku,
  isMainHardwareChassisSku,
  NON_EOL_CISCO_ACCESSORIES_CATALOG,
  NON_EOL_CISCO_ACCESSORIES_SET,
} from './ciscoAccessoriesCatalog';

export {
  isPureLicensingQuote,
  isCiscoAccessorySku,
  isMotherLineFormat,
  normalizeCcwLineNumber,
  isEolAccessoryOrProductSku,
  isMainHardwareChassisSku,
  NON_EOL_CISCO_ACCESSORIES_CATALOG,
  NON_EOL_CISCO_ACCESSORIES_SET,
};

/**
 * Redondeo financiero estricto Half-Up (2 decimales USD).
 * Delega en `roundQuoteAmount` para garantizar coherencia exacta en todos los módulos.
 */
export function roundFinancial(value: number): number {
  return roundQuoteAmount(value, 'USD');
}

export const MAX_COMMERCIAL_MARGIN_PCT = 99;

export function isValidCommercialMargin(percent: number): boolean {
  return Number.isFinite(percent) && percent >= 0 && percent <= MAX_COMMERCIAL_MARGIN_PCT;
}

export function assertCommercialMargin(percent: number): void {
  if (!isValidCommercialMargin(percent)) {
    throw new RangeError(`Margen comercial inválido (${percent}%): se admite de 0% a 99%.`);
  }
}

const quoteCurrencyPrecision = { USD: 2, CLP: 0, UF: 4 } as const;

export function roundQuoteAmount(amount: number, currency: CurrencyCode = 'USD'): number {
  const factor = 10 ** quoteCurrencyPrecision[currency];
  const scaled = Math.abs(amount) * factor;
  if (!Number.isFinite(scaled) || scaled >= Number.MAX_SAFE_INTEGER) return amount;
  const integer = Math.floor(scaled);
  // Allow binary arithmetic to land one representable step below a decimal tie.
  const tolerance = 2 ** (Math.floor(Math.log2(scaled)) - 52);
  const rounded = scaled - integer >= 0.5 - Math.min(tolerance, 0.125) ? integer + 1 : integer;
  return (amount < 0 && rounded !== 0 ? -rounded : rounded) / factor;
}

/**
 * Utilidad de parseo numérico puro para formatos numéricos europeos, latinos y US.
 * Soporta:
 * - Decimales con coma sin miles: "12,50" -> 12.5, "0,25" -> 0.25, "950,5" -> 950.5, "0,125" -> 0.125
 * - Formato Latino/Europeo con miles y decimales: "1.250,50" -> 1250.5, "1.250.000,75" -> 1250000.75
 * - Formato US con miles y decimales: "1,250.50" -> 1250.5, "1,250" -> 1250, "12,500" -> 12500
 * - Símbolos de moneda y porcentaje: "$1,250.50", "$1.250,50", "$12,50", "58,40%"
 */
export function safeParseFloat(value: any): number {
  if (typeof value === 'number') return isNaN(value) ? 0 : value;
  if (value === null || value === undefined || value === '') return 0;

  let str = String(value).trim();
  if (!str) return 0;

  // Detectar negativos contables entre paréntesis: "(12,50)" -> "-12,50"
  let isNegative = false;
  if (/^\(.*\)$/.test(str)) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  }

  // Limpiar prefijos/sufijos de moneda (US$, $US, USD, CLP, UF), porcentaje (%) y espacios sin dejar residuos
  str = str
    .replace(/^(US\$|\$US|CLP\$|USD|CLP|UF)\s*/i, '')
    .replace(/\s*(US\$|USD|CLP|UF)$/i, '')
    .replace(/[$\s%]/g, '')
    .replace(/^(USD|CLP|UF)/i, '')
    .replace(/(USD|CLP|UF)$/i, '')
    .trim();
  if (!str) return 0;

  if (str.startsWith('-')) {
    isNegative = !isNegative;
    str = str.slice(1).trim();
  } else if (str.startsWith('+')) {
    str = str.slice(1).trim();
  }

  const hasDot = str.includes('.');
  const hasComma = str.includes(',');

  if (hasDot && hasComma) {
    // Ambos separadores presentes: el último determina cuál es el separador decimal
    const lastDot = str.lastIndexOf('.');
    const lastComma = str.lastIndexOf(',');
    if (lastComma > lastDot) {
      // Formato Latino/Europeo: "1.250,50" o "12.345.678,9"
      str = str.replace(/\./g, '').replace(/,/g, '.');
    } else {
      // Formato US: "1,250.50" o "12,345,678.9"
      str = str.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    // Solo comas presentes
    const commaCount = (str.match(/,/g) || []).length;
    if (commaCount > 1) {
      // Múltiples comas -> separador de miles US ("1,250,000")
      str = str.replace(/,/g, '');
    } else {
      // Una sola coma: verificar si es coma decimal ("12,50", "0,25", "950,5", "0,125")
      // vs separador de miles entero US ("1,250", "12,500" -> 1 a 3 dígitos no-cero antes y exactamente 3 dígitos después)
      const [intPart, fracPart] = str.split(',');
      const isUsThousandsInteger =
        /^[1-9]\d{0,2}$/.test(intPart) && /^\d{3}$/.test(fracPart);
      if (isUsThousandsInteger) {
        str = str.replace(',', '');
      } else {
        str = str.replace(',', '.');
      }
    }
  } else if (hasDot && !hasComma) {
    // Solo puntos presentes: si hay múltiples puntos de miles ("1.250.000"), quitarlos
    const dotCount = (str.match(/\./g) || []).length;
    if (dotCount > 1 && /^\d{1,3}(\.\d{3})+$/.test(str)) {
      str = str.replace(/\./g, '');
    }
  }

  const parsed = parseFloat(str);
  if (isNaN(parsed)) return 0;
  return isNegative && parsed !== 0 ? -parsed : parsed;
}

/**
 * Intelligent Multi-Tier Classification for Cisco CCW Line Items:
 * Protects hardware while accurately identifying software licenses,
 * subscriptions, smartnet services, and duty-applicable accessories.
 */
export function checkIsIntangible(sku: string, description: string): boolean {
  const upperSku = (sku || '').trim().toUpperCase();
  const lowerDesc = (description || '').trim().toLowerCase();

  // Differentiate Cisco ONE software licenses (C1-, C1A, C1F, C1P) from C1 physical hardware switches & routers (C1000, C1100, C1200, C1300)
  const isC1Hardware = /^C1\d{3}/.test(upperSku);
  const isCiscoOneLicenseSku =
    (upperSku.startsWith('C1-') || /^C1[AFP][A-Z0-9]/.test(upperSku)) && !isC1Hardware;

  // Cables, antennas, power cords (CAB-ACI, CAB-C13, CAB-C14, CAB-C15, etc.), power supplies, transceivers, brackets, modules and blanks are strictly physical hardware
  const isPhysicalAccessoryOrCable =
    upperSku.startsWith('CAB-') ||
    upperSku.includes('-CAB-') ||
    upperSku.startsWith('PWR-') ||
    upperSku.startsWith('MA-PWR-') ||
    upperSku.startsWith('STACK-') ||
    upperSku.startsWith('FAN-') ||
    upperSku.startsWith('SFP-') ||
    upperSku.startsWith('QSFP-') ||
    upperSku.startsWith('GLC-') ||
    upperSku.endsWith('-BLANK') ||
    isCiscoAccessorySku(upperSku, lowerDesc);

  // Pure standalone license & subscription SKU patterns
  const isPureStandaloneLicenseSku =
    !isPhysicalAccessoryOrCable &&
    (upperSku.startsWith('CON-') ||
      upperSku.startsWith('L-') ||
      upperSku.startsWith('LIC-') ||
      isCiscoOneLicenseSku ||
      upperSku.startsWith('SVS-') ||
      upperSku.startsWith('CX-') ||
      upperSku.startsWith('CXE-') ||
      upperSku.startsWith('CXS-') ||
      upperSku.startsWith('DCN-') ||
      upperSku.startsWith('NETWORK-') ||
      upperSku.includes('-DNA-') ||
      upperSku.includes('DNA-') ||
      upperSku.includes('-NW-') ||
      upperSku.includes('-SUB') ||
      upperSku.includes('A-FLEX'));

  const hardwareKeywords = [
    'catalyst',
    'switch',
    'router',
    'port poe',
    'port data',
    'blank',
    'module',
    'cable',
    'cord',
    'jumper',
    'rack',
    'power supply',
    'hardware',
    'chassis',
    'access point',
    'transceiver',
    'fan',
    'power cord',
    'stack',
    'antenna',
    'antena',
    'bracket',
    'injector',
  ];

  // Tier 1: Hardware Pre-Filter (Highest Priority: Force Tangible/Equipo)
  // Physical main chassis (switches/routers/APs/firewalls), cables, accessories, and C1 hardware are strictly tangible
  const isMainChassis = !isPureStandaloneLicenseSku && isMainHardwareChassisSku(upperSku);
  if (isMainChassis) {
    return false;
  }

  if (isPhysicalAccessoryOrCable || isC1Hardware || !isPureStandaloneLicenseSku) {
    if (
      isPhysicalAccessoryOrCable ||
      isC1Hardware ||
      hardwareKeywords.some((keyword) => lowerDesc.includes(keyword))
    ) {
      // If SKU is physical accessory or C1 hardware and not an explicit term license, force tangible
      const isExplicitLicenseDesc =
        lowerDesc.includes('term license') ||
        lowerDesc.includes('dna essentials') ||
        lowerDesc.includes('dna advantage') ||
        lowerDesc.includes('subscription');
      if (!isExplicitLicenseDesc) {
        return false; // Physical hardware -> Tangible
      }
    }
  }

  // Tier 2: Customs Duty Pre-Filter (SKUs ending in '=')
  if (upperSku.endsWith('=')) {
    return false; // Tangible accessory with duty
  }

  // Tier 3: Intangibles Rules
  if (isPureStandaloneLicenseSku) {
    return true;
  }

  if (isCiscoIntangibleSku(upperSku, lowerDesc)) {
    return true;
  }

  if (upperSku.startsWith('LIC-') || upperSku.includes('-LIC') || upperSku.includes('LIC-')) {
    return true;
  }

  const intangibleKeywords = [
    'term license',
    'smartnet',
    'subscription',
    'software',
    'deployment',
    'saas',
    'cloud',
    'service',
    'contract',
    'support',
    'sntc',
    'edelivery',
    'e-delivery',
    'paper agreement',
    'license',
    'dna essentials',
    'dna advantage',
    'network essentials',
    'network advantage',
    'networking essentials',
    'networking advantage',
    'essentials term',
    'advantage term',
    'premier term',
    'cisco one',
    'data center networking',
    'dcn',
  ];

  if (intangibleKeywords.some((keyword) => lowerDesc.includes(keyword))) {
    return true;
  }

  return false;
}

/**
 * Detecta de forma estricta si un SKU o descripción corresponde a Servicios y Soporte Técnico Cisco
 * (Smart Net Total Care, Solution Support, Partner Support, Software Support, etc.)
 * para garantizar la correcta separación entre Servicios y Licencias de Software en todas las cotizaciones.
 */
export function isCiscoServiceItem(sku?: string, description?: string): boolean {
  const upperSku = (sku || '').trim().toUpperCase();
  const lowerDesc = (description || '').trim().toLowerCase();

  // 1. Prefijos y códigos de contratos y servicios Cisco
  if (
    upperSku.startsWith('CON-') ||
    upperSku.startsWith('CON ') ||
    upperSku.startsWith('SVS-') ||
    upperSku.includes('-SVS') ||
    upperSku.startsWith('CX-') ||
    upperSku.startsWith('CXE-') ||
    upperSku.startsWith('CXS-') ||
    upperSku.startsWith('CSS-') ||
    upperSku.startsWith('SAS-') ||
    upperSku.includes('SWSS') ||
    upperSku.includes('-SNT')
  ) {
    return true;
  }

  // 2. Términos inequívocos de soporte y mantenimiento técnico (nunca clasificar chasis físicos por menciones de warranty)
  const isLikelyPhysicalChassis =
    /^(C1\d{3}|C9[23456]\d{2}|CBS\d{3}|SG\d{3}|SF\d{3}|MS\d{3}|MR\d{2}|MX\d{2}|MV\d{2}|FPR-?\d|ASA\d|ISR\d|ASR\d|C8[235]\d{2}|WS-C\d|N9K-|IE-\d)/i.test(
      upperSku
    );
  if (
    !isLikelyPhysicalChassis &&
    (lowerDesc.includes('smartnet') ||
      lowerDesc.includes('smart net') ||
      lowerDesc.includes('sntc') ||
      lowerDesc.includes('8x5xnbd') ||
      lowerDesc.includes('8x5x4') ||
      lowerDesc.includes('24x7x4') ||
      lowerDesc.includes('24x7x2') ||
      lowerDesc.includes('support service') ||
      lowerDesc.includes('partner support') ||
      lowerDesc.includes('solution support') ||
      lowerDesc.includes('software support') ||
      lowerDesc.includes('technical support') ||
      lowerDesc.includes('hardware support') ||
      lowerDesc.includes('cisco support') ||
      lowerDesc.includes('tac support') ||
      lowerDesc.includes('warranty') ||
      lowerDesc.includes('garantía') ||
      lowerDesc.includes('garantia'))
  ) {
    return true;
  }

  return false;
}

/**
 * Checks if a line item applies customs duty (Arancel 6% + Internación 7%):
 * 1. When a SKU ends with '=' (spare/repuesto), the probability that it comes in Mother Line format
 *    ("1.0", "2.0", "3.0", "4.0", "5.0", "6.0", etc.) is 100%, and it ALWAYS carries Arancel.
 * 2. Any non-EOL Cisco/Meraki Accessory (Antennas, Cables, SFPs/Transceivers, Power Supplies,
 *    PoE Injectors, Brackets/Mounts, Stacking Kits, Expansion Modules, Fans, Blanks) that appears
 *    in MOTHER LINE format ("1.0", "2.0", "3.0", "4.0", "5.0", "6.0", "7.0", "8.0", "9.0", "10.0", "11.0"... to infinity)
 *    ALWAYS carries Arancel even if it does NOT end with '='.
 * 3. Accessories in CHILD LINE format ("1.1", "1.2", "2.1", "1.0.1", etc.) without '=' do NOT
 *    carry Arancel (they are bundled inside a parent hardware chassis -> EQUIPO / TANGIBLE).
 * 4. Main Equipment (Switches, Routers, APs, Firewalls, Controllers, Cameras, Phones, Servers)
 *    in Mother Line format ("1.0", "2.0", "3.0", "4.0", "5.0", "6.0"...) without '=' do NOT carry Arancel (EQUIPO).
 */
export function checkLlevaArancel(
  sku: string,
  description: string = '',
  lineNumber?: string
): boolean {
  const trimmedSku = (sku || '').trim();
  if (!trimmedSku) return false;

  // Licencias y servicios intangibles nunca llevan arancel por defecto
  if (checkIsIntangible(trimmedSku, description)) {
    return false;
  }

  // Regla 1: Si termina en '=', el 100% de las veces es formato línea madre (1.0, 2.0, 3.0...) y lleva arancel
  if (trimmedSku.endsWith('=')) {
    return true;
  }

  // Regla 2: Si está en formato Línea Madre (1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0... al infinito)
  // y pertenece a la lista/clasificador infinito de Accesorios Cisco/Meraki No-EOL, lleva arancel
  if (isMotherLineFormat(lineNumber) && isCiscoAccessorySku(trimmedSku, description)) {
    return true;
  }

  return false;
}

export const PURE_LICENSING_MAX_LEAD_TIME_LABEL = 'Hasta 5 días (Digital)';

/**
 * Formats lead time in days to business weeks (Intcomex CCW Golden Rule):
 * - If already a formatted string containing 'semana', 'pedido', 'stock', 'digital', 'día', returns as-is (Idempotent protection).
 * - If days <= 2: returns empty string "" (Stock inmediato)
 * - If days > 2: Math.ceil(days / 7) + 2 transit weeks:
 *   - Si el total calculado da 3 semanas: agrega 1 semana más -> "4 semanas a pedido"
 *   - Si el total calculado da 4 semanas: formatear como "4 a 5 semanas a pedido"
 *   - En los demás casos (5, 6, 7... 27...): "X semanas a pedido"
 */
export function formatLeadTime(leadTimeDays: number | string): string {
  if (typeof leadTimeDays === 'string') {
    const trimmed = leadTimeDays.trim();
    if (
      /semana/i.test(trimmed) ||
      /pedido/i.test(trimmed) ||
      /stock/i.test(trimmed) ||
      /digital/i.test(trimmed) ||
      /d[ií]a/i.test(trimmed) ||
      /inmediato/i.test(trimmed)
    ) {
      return trimmed;
    }
  }

  const days = typeof leadTimeDays === 'number' ? leadTimeDays : safeParseFloat(leadTimeDays);
  if (isNaN(days) || days <= 2) {
    return '';
  }
  const semanas = Math.ceil(days / 7) + 2;
  if (semanas === 3) {
    return '4 semanas a pedido';
  }
  if (semanas === 4) {
    return '4 a 5 semanas a pedido';
  }
  return `${semanas} semanas a pedido`;
}

/**
 * Resuelve el plazo por línea. El tránsito físico corresponde solo al hardware.
 * Mantiene la política comercial de entrega digital y el plazo de fábrica para un cambio de clasificación.
 */
export function resolveEstimateItemsLeadTimes<
  T extends {
    isInfoRow?: boolean;
    isIntangible?: boolean;
    originalLeadTimeDays?: number | string;
    transformedLeadTime: string;
  }
>(items: T[]): T[] {
  if (!items || items.length === 0) return items;
  let changed = false;
  const next = items.map((item) => {
    const transformedLeadTime = resolveEstimateItemLeadTime(item);
    if (transformedLeadTime === item.transformedLeadTime) return item;
    changed = true;
    return { ...item, transformedLeadTime };
  });
  return changed ? next : items;
}

export function resolveEstimateItemLeadTime(item: {
  isInfoRow?: boolean;
  isIntangible?: boolean;
  partNumber?: string;
  description?: string;
  originalLeadTimeDays?: number | string;
  transformedLeadTime: string;
}): string {
  if (item.isInfoRow) return item.transformedLeadTime;
  const rawDays = typeof item.originalLeadTimeDays === 'number'
    ? (Number.isFinite(item.originalLeadTimeDays) ? item.originalLeadTimeDays : 0)
    : safeParseFloat(String(item.originalLeadTimeDays ?? ''));
  const curText = String(item.transformedLeadTime || '').trim();

  // Software components can carry a legacy hardware cost classification in saved Excel files.
  const softwareComponent = /[_-]SW$/i.test(item.partNumber || '') && /^software\b/i.test(item.description?.trim() || '');
  if (item.isIntangible || softwareComponent) {
    if (/digital/i.test(curText)) return curText;
    if (rawDays > 2 || /semana|pedido/i.test(curText)) return PURE_LICENSING_MAX_LEAD_TIME_LABEL;
    return item.transformedLeadTime;
  }

  if (/digital/i.test(curText) && item.isIntangible === false) return formatLeadTime(rawDays);
  return item.transformedLeadTime;
}

export function normalizeOverrideRule(rule?: string): OverrideRuleType | undefined {
  if (!rule) return undefined;
  const lower = String(rule).trim().toLowerCase();
  if (lower === 'intangible') return 'intangible';
  if (lower === 'accesorio' || lower === 'accessory' || lower === 'acc') return 'accesorio';
  if (lower === 'arancel') return 'arancel';
  if (lower === 'equipo' || lower === 'hw' || lower === 'hardware') return 'equipo';
  return undefined;
}

/**
 * Determina si el Estimate contiene al menos una línea de Hardware principal (chasis/equipo físico,
 * no intangible ni accesorio de arancel). Se usa para la regla comercial que deja el arancel en 0%
 * para accesorios cuando coexisten con Hardware en cualquier combinación de líneas del Estimate.
 *
 * - Estimate con Hardware + Accesorio (en cualquier orden de líneas) => true (arancel accesorios = 0%)
 * - Estimate con SOLO Accesorios => false (se cobra arancel configurado, ej. 6%)
 * - Estimate con SOLO Licencias/Servicios + Accesorios => false (se cobra arancel configurado, ej. 6%)
 */
export function estimateHasMainHardware(
  items: Array<{
    isInfoRow?: boolean;
    qty?: number;
    partNumber?: string;
    description?: string;
    lineNumber?: string;
    rowIdx?: number;
    appliedRule?: OverrideRuleType | string;
  }>,
  overrides?: Record<number, OverrideRuleType>
): boolean {
  if (!items || items.length === 0) return false;

  for (const item of items) {
    if (item.isInfoRow || (item.qty !== undefined && (!Number.isFinite(item.qty) || item.qty <= 0))) continue;
    const sku = (item.partNumber || '').trim();
    const desc = (item.description || '').trim();
    if (!sku && !desc) continue;

    const cleanSkuKey = sku.toUpperCase();
    const rawOverride = overrides
      ? (item.rowIdx !== undefined ? overrides[item.rowIdx] : undefined) ??
        (cleanSkuKey ? (overrides as any)[cleanSkuKey] : undefined)
      : undefined;
    const normRule = normalizeOverrideRule(rawOverride ?? item.appliedRule);

    if (normRule === 'equipo') return true;
    if (normRule === 'intangible' || normRule === 'arancel' || normRule === 'accesorio') continue;

    if (checkIsIntangible(sku, desc)) continue;
    if (cleanSkuKey.endsWith('=')) continue;

    const normalizedLine = normalizeCcwLineNumber(item.lineNumber) || item.lineNumber;
    if (checkLlevaArancel(sku, desc, normalizedLine)) continue;

    // Si es chasis principal Cisco/Meraki, siempre cuenta como Hardware
    if (isMainHardwareChassisSku(cleanSkuKey)) return true;

    // Excluir cables/fuentes/accesorios secundarios (ej. sub-línea 1.1 bajo un accesorio) para no disparar falso positivo
    if (isCiscoAccessorySku(cleanSkuKey, desc)) continue;

    // Cualquier otro ítem tangible no-accesorio es Hardware
    return true;
  }

  return false;
}

/**
 * Calculates item costs and prices according to Intcomex rules and active overrides:
 */
export function calculateLineItemCosts(
  netCiscoUnit: number,
  qty: number,
  sku: string,
  description: string,
  params: QuoteParameters,
  override?: OverrideRuleType | string,
  lineNumber?: string,
  options?: { suppressAutoArancel?: boolean }
) {
  let isIntangible = checkIsIntangible(sku, description);
  const autoLlevaArancel = checkLlevaArancel(sku, description, lineNumber);
  let llevaArancel = autoLlevaArancel;
  let arancelExemptedByHardware = false;

  // Apply normalized manual 3/4-state override if present
  const normOverride = normalizeOverrideRule(override);
  if (normOverride === 'equipo') {
    isIntangible = false;
    llevaArancel = false;
  } else if (normOverride === 'intangible') {
    isIntangible = true;
    llevaArancel = false;
  } else if (normOverride === 'accesorio') {
    // Accesorio declarado manualmente: obedece la regla vigente de arancel
    // (0% con Hardware si la regla nueva está activa; 6% si está solo / con licencias o en config. anterior)
    isIntangible = false;
    if (options?.suppressAutoArancel) {
      llevaArancel = false;
      arancelExemptedByHardware = true;
    } else {
      llevaArancel = true;
    }
  } else if (normOverride === 'arancel') {
    isIntangible = false;
    llevaArancel = true;
  } else if (options?.suppressAutoArancel && autoLlevaArancel) {
    // Exención por presencia de Hardware en el Estimate: arancel pasa a 0% (mantiene internación de hardware tangible)
    llevaArancel = false;
    arancelExemptedByHardware = true;
  }

  // Factor calculation
  const internacionRate = isIntangible ? 0.0 : params.internacionPct / 100;
  const arancelRate = llevaArancel ? params.arancelPct / 100 : 0.0;
  const marginRate = params.margenPct / 100;

  assertCommercialMargin(params.margenPct);

  const costoInternacion = roundQuoteAmount(netCiscoUnit * internacionRate);
  const costoArancel = roundQuoteAmount(netCiscoUnit * arancelRate);
  const costoTotalUnitario = roundQuoteAmount(netCiscoUnit + costoInternacion + costoArancel);

  // Standard Commercial Margin on Sales Price: PV = Costo / (1 - Margen)
  const rawUnitPrice = costoTotalUnitario / (1 - marginRate);
  const roundedUnitPrice = roundQuoteAmount(rawUnitPrice);
  const roundedExtPrice = roundQuoteAmount(roundedUnitPrice * qty);

  return {
    isIntangible,
    llevaArancel,
    arancelExemptedByHardware,
    costoInternacion,
    costoArancel,
    costoTotalUnitario,
    precioVentaUnitario: roundedUnitPrice,
    precioVentaExtendido: roundedExtPrice,
  };
}

/**
 * Identifies informational/descriptive rows that should not have mathematical calculations
 * (e.g. empty part number, "Initial Term", descriptive notes)
 */
export function isInformationalRow(partNumber: string, description: string): boolean {
  const p = (partNumber || '').trim().toLowerCase();
  const d = (description || '').trim().toLowerCase();

  if (p.includes('initial term') || d.includes('initial term')) {
    return true;
  }

  if (!p || p === '-' || p === 'none' || p === 'n/a' || p === 'null') {
    return true;
  }

  return false;
}

/**
 * Extracts the duration in months from text like "Initial Term - 36.00 Months" using regex look-ahead.
 * Fallback is 1 if not found.
 */
export function extractInitialTermMonths(...textCandidates: Array<string | undefined | null>): number {
  for (const text of textCandidates) {
    if (!text) continue;
    const match =
      text.match(/Initial\s*Term\s*[-:]\s*(\d+(?:\.\d+)?)\s*Month/i) ||
      text.match(/(\d+(?:\.\d+)?)\s*Months?/i);
    if (match && match[1]) {
      const parsed = parseInt(match[1], 10);
      if (!isNaN(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }
  return 1;
}

/**
 * Strict Mathematical Calculation for Meraki Licences (e.g. LIC-CW-E):
 * a) Costo Neto Mensual = Unit List Price * (1 - (Disc / 100))
 * b) Precio Venta Mensual (Margen) = Costo Neto Mensual / (1 - (Margen / 100))
 * c) Redondear Precio Venta Mensual a 2 decimales: roundFinancial(val)
 * d) Nuevo 'Unit Net Price' final = Precio Venta Mensual * Meses
 * e) Nuevo 'Extended Net Price' = Nuevo 'Unit Net Price' * Qty
 */
export function calculateMerakiLicenseCosts(
  unitListPrice: number,
  discPct: number,
  qty: number,
  months: number,
  params: QuoteParameters,
  override?: OverrideRuleType | string,
  fallbackNetCiscoUnit?: number,
  options?: { suppressAutoArancel?: boolean }
) {
  const safeMonths = Math.max(1, months);
  const safeQty = Math.max(0, Number.isFinite(qty) ? qty : 0);

  // a) Costo Neto Mensual (respaldo seguro con netCiscoUnit cuando el archivo CCW trae unitListPrice = 0)
  const useFallbackNet =
    (!Number.isFinite(unitListPrice) || unitListPrice <= 0) &&
    Number.isFinite(fallbackNetCiscoUnit) &&
    (fallbackNetCiscoUnit as number) > 0;
  const costoNetoMensual = useFallbackNet
    ? (fallbackNetCiscoUnit as number) / safeMonths
    : unitListPrice * (1 - discPct / 100);

  // Costo Total Unitario Base (Net Cisco Unit Total for Contract)
  const netCiscoUnitTotal =
    Number.isFinite(fallbackNetCiscoUnit) && (fallbackNetCiscoUnit as number) > 0 && useFallbackNet
      ? roundQuoteAmount(fallbackNetCiscoUnit as number)
      : Number.isFinite(fallbackNetCiscoUnit) && (fallbackNetCiscoUnit as number) > 0 && Math.abs((fallbackNetCiscoUnit as number) - costoNetoMensual * safeMonths) < 0.05
        ? roundQuoteAmount(fallbackNetCiscoUnit as number)
        : roundQuoteAmount(costoNetoMensual * safeMonths);

  // Aplicación estricta de regla manual (4-state override)
  const normOverride = normalizeOverrideRule(override);
  let isIntangible: boolean;
  let llevaArancel: boolean;
  let arancelExemptedByHardware = false;
  let costoInternacion: number;
  let costoArancel = 0;

  if (normOverride === 'equipo') {
    isIntangible = false;
    llevaArancel = false;
    costoInternacion = roundQuoteAmount(netCiscoUnitTotal * (params.internacionPct / 100));
  } else if (normOverride === 'accesorio') {
    isIntangible = false;
    costoInternacion = roundQuoteAmount(netCiscoUnitTotal * (params.internacionPct / 100));
    if (options?.suppressAutoArancel) {
      llevaArancel = false;
      arancelExemptedByHardware = true;
      costoArancel = 0;
    } else {
      llevaArancel = true;
      costoArancel = roundQuoteAmount(netCiscoUnitTotal * (params.arancelPct / 100));
    }
  } else if (normOverride === 'arancel') {
    isIntangible = false;
    llevaArancel = true;
    costoInternacion = roundQuoteAmount(netCiscoUnitTotal * (params.internacionPct / 100));
    costoArancel = roundQuoteAmount(netCiscoUnitTotal * (params.arancelPct / 100));
  } else {
    // Defecto: Intangible puro (0% Internación, 0% Arancel)
    isIntangible = true;
    llevaArancel = false;
    costoInternacion = 0;
    costoArancel = 0;
  }

  const costoTotalUnitario = roundQuoteAmount(netCiscoUnitTotal + costoInternacion + costoArancel);

  // b) Precio Venta Total y Mensual (Margen Comercial: PV = Costo / (1 - Margen))
  const marginRate = params.margenPct / 100;
  assertCommercialMargin(params.margenPct);
  const rawPrecioVentaUnitario = costoTotalUnitario / (1 - marginRate);
  const precioVentaUnitario = roundQuoteAmount(rawPrecioVentaUnitario);
  const precioVentaExtendido = roundQuoteAmount(precioVentaUnitario * safeQty);
  const precioVentaMensual = roundQuoteAmount(precioVentaUnitario / safeMonths);

  return {
    isIntangible,
    llevaArancel,
    arancelExemptedByHardware,
    costoInternacion,
    costoArancel,
    costoTotalUnitario,
    precioVentaUnitario,
    precioVentaExtendido,
    netCiscoUnitCalculated: netCiscoUnitTotal,
    months: safeMonths,
    precioVentaMensual,
  };
}

/**
 * Determines if a line item is a Main / Mother Item ("1.0", "2.0", "3.0", "4.0", "5.0", "6.0", "10.0"... to infinity)
 * vs Sub-item ("1.0.1", "1.1", "2.1").
 */
export function isMainLineItem(lineNumber: string): boolean {
  if (!lineNumber) return true;
  const normalized = normalizeCcwLineNumber(lineNumber);
  return /^\d+\.0$/.test(normalized);
}

/**
 * Extrae la clave de la Línea Madre asociada a cualquier número de línea de CCW.
 * Ejemplos: "1.0" -> "1.0", "1.1" -> "1.0", "1.0.1" -> "1.0", "2.0" -> "2.0", "2.3" -> "2.0", "10.4" -> "10.0"
 */
export function getMotherLineKey(lineNumber?: string | number): string {
  if (lineNumber === undefined || lineNumber === null) return '1.0';
  const clean = normalizeCcwLineNumber(lineNumber);
  if (!clean) return '1.0';
  const match = clean.match(/^(\d+)/);
  if (match) {
    return `${match[1]}.0`;
  }
  return clean;
}

export interface GoalSeekResult {
  success: boolean;
  alreadyAtTarget?: boolean;
  currentTotal?: number;
  targetTotal?: number;
  achievedTotal?: number;
  difference?: number;
  discountAmount?: number;
  newInternacionPct?: number;
  newArancelPct?: number; // Strictly fixed at 6.0% (INTOCABLE)
  newMargenPct?: number;
  newLineCustomParams?: QuoteParameters['lineCustomParams'];
  minPossibleTotal?: number;
  isBelowMinimumCost?: boolean;
  error?: string;
}

/**
 * REQUERIMIENTO: Lógica de Cálculo Inverso Equitativo (Goal Seek)
 * Recalcula automáticamente hacia atrás los porcentajes de Internación y Margen
 * para cuadrar el Total Cotizado Intcomex con el Descuento o Precio Objetivo solicitado por el cliente.
 * 
 * REGLA ESTRICTA: El Arancel Aduanero (6.0%) es INTOCABLE.
 * Solo se reducen proporcional y equitativamente Internación (base 7.0%) y Margen (base 5.0%).
 * FILAS INFORMATIVAS (isInfoRow) quedan estrictamente prohibidas y excluidas de este cálculo.
 */
export function solveGoalSeekParameters(
  items: Array<{ 
    netCiscoUnit: number; 
    qty: number; 
    partNumber: string; 
    description: string; 
    lineNumber?: string;
    rowIdx?: number; 
    isInfoRow?: boolean;
    unitListPrice?: number;
    discPct?: number;
    months?: number;
    precioVentaMensual?: number;
  }>,
  targetPriceOrDiscount: number,
  mode: 'target_price' | 'discount_amount',
  currentParams: QuoteParameters = { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 },
  overrides?: Record<number, OverrideRuleType>
): GoalSeekResult {
  if (!isValidCommercialMargin(currentParams.margenPct)) {
    return { success: false, error: 'Margen inalcanzable. El límite máximo permitido es 99%.' };
  }
  if (currentParams.parameterMode === 'custom_lines' && currentParams.lineCustomParams) {
    for (const lp of Object.values(currentParams.lineCustomParams)) {
      if (lp && lp.margenPct !== undefined && !isValidCommercialMargin(lp.margenPct)) {
        return { success: false, error: 'Margen de línea personalizada inalcanzable. El límite máximo permitido es 99%.' };
      }
    }
  }

  const fixedArancel = currentParams.arancelPct ?? 6.0;

  if (!items || items.length === 0) {
    return {
      success: false,
      currentTotal: 0,
      targetTotal: 0,
      achievedTotal: 0,
      difference: 0,
      discountAmount: 0,
      newInternacionPct: currentParams.internacionPct,
      newArancelPct: fixedArancel,
      newMargenPct: currentParams.margenPct,
    };
  }

  const hasMainHardware = estimateHasMainHardware(items, overrides);

  // Calculate quote total for any test parameter set, strictly skipping isInfoRow
  const computeTotal = (p: QuoteParameters): number => {
    const suppressAutoArancel =
      (p.exemptAccessoryArancelWithHardware ?? currentParams.exemptAccessoryArancelWithHardware ?? true) &&
      hasMainHardware;
    let sum = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.isInfoRow) continue;
      const motherKey = getMotherLineKey(item.lineNumber);
      const lineCustom =
        p.parameterMode === 'custom_lines' && p.lineCustomParams
          ? p.lineCustomParams[motherKey]
          : undefined;
      const lineEffective: QuoteParameters = lineCustom
        ? {
            ...p,
            internacionPct: lineCustom.internacionPct ?? p.internacionPct,
            arancelPct: lineCustom.arancelPct ?? p.arancelPct,
            margenPct: lineCustom.margenPct ?? p.margenPct,
          }
        : p;

      const cleanSkuKey = (item.partNumber || '').trim().toUpperCase();
      const rowOverride = overrides
        ? (item.rowIdx !== undefined ? overrides[item.rowIdx] : undefined) ??
          (cleanSkuKey ? (overrides as any)[cleanSkuKey] : undefined)
        : undefined;

      if (item.precioVentaMensual !== undefined && item.unitListPrice !== undefined && item.discPct !== undefined && item.months !== undefined) {
        const res = calculateMerakiLicenseCosts(
          item.unitListPrice,
          item.discPct,
          item.qty,
          item.months,
          lineEffective,
          rowOverride,
          item.netCiscoUnit,
          { suppressAutoArancel }
        );
        sum += res.precioVentaExtendido;
      } else {
        const res = calculateLineItemCosts(
          item.netCiscoUnit,
          item.qty,
          item.partNumber,
          item.description,
          lineEffective,
          rowOverride,
          item.lineNumber,
          { suppressAutoArancel }
        );
        sum += res.precioVentaExtendido;
      }
    }
    return roundFinancial(sum);
  };

  const currentTotal = computeTotal(currentParams);

  if (!Number.isFinite(targetPriceOrDiscount)) {
    return {
      success: false,
      currentTotal,
      targetTotal: currentTotal,
      achievedTotal: currentTotal,
      difference: 0,
      discountAmount: 0,
      newInternacionPct: currentParams.internacionPct,
      newArancelPct: fixedArancel,
      newMargenPct: currentParams.margenPct,
      error: 'El monto objetivo o descuento ingresado no es un número válido.',
    };
  }

  let targetTotal: number;
  let requestedDiscount: number;

  if (mode === 'discount_amount') {
    requestedDiscount = Math.max(0, targetPriceOrDiscount);
    targetTotal = Math.max(0, roundFinancial(currentTotal - requestedDiscount));
  } else {
    targetTotal = Math.max(0, roundFinancial(targetPriceOrDiscount));
    requestedDiscount = Math.max(0, roundFinancial(currentTotal - targetTotal));
  }

  // Reject target_price explicitly higher than currentTotal instead of claiming false success
  if (mode === 'target_price' && targetTotal > currentTotal + 0.01) {
    return {
      success: false,
      currentTotal,
      targetTotal,
      achievedTotal: currentTotal,
      difference: roundFinancial(targetTotal - currentTotal),
      discountAmount: 0,
      newInternacionPct: currentParams.internacionPct,
      newArancelPct: fixedArancel,
      newMargenPct: currentParams.margenPct,
      error: `El precio objetivo ($${targetTotal.toFixed(2)} USD) supera el total actual ($${currentTotal.toFixed(2)} USD). Goal Seek está diseñado para ajustar descuentos hacia abajo.`,
    };
  }

  // If no discount or target matches current total within 1 cent, return current params
  if (requestedDiscount <= 0.01 && targetTotal >= currentTotal - 0.01) {
    return {
      success: true,
      alreadyAtTarget: true,
      currentTotal,
      targetTotal: currentTotal,
      achievedTotal: currentTotal,
      difference: 0,
      discountAmount: 0,
      newInternacionPct: currentParams.internacionPct,
      newArancelPct: fixedArancel,
      newMargenPct: currentParams.margenPct,
    };
  }

  // Base parameters to scale from (respetando explícitamente 0% en internación o margen)
  const isCustomLines =
    currentParams.parameterMode === 'custom_lines' &&
    Boolean(currentParams.lineCustomParams) &&
    Object.keys(currentParams.lineCustomParams || {}).length > 0;
  const round1 = (val: number) => Math.round(val * 10) / 10;

  const customEntries = isCustomLines ? Object.values(currentParams.lineCustomParams || {}).filter(Boolean) : [];
  const isGlobalInternacionZero = currentParams.internacionPct === 0;
  const isGlobalMargenZero = currentParams.margenPct === 0;
  const isInternacionStrictlyZero = isCustomLines
    ? isGlobalInternacionZero && customEntries.every((lp) => (lp?.internacionPct ?? currentParams.internacionPct) === 0)
    : isGlobalInternacionZero;
  const isMargenStrictlyZero = isCustomLines
    ? isGlobalMargenZero && customEntries.every((lp) => (lp?.margenPct ?? currentParams.margenPct) === 0)
    : isGlobalMargenZero;
  const baseInternacion = isGlobalInternacionZero
    ? 0
    : (currentParams.internacionPct > 0 ? currentParams.internacionPct : 7.0);
  const baseMargen = isGlobalMargenZero
    ? 0
    : (currentParams.margenPct > 0 ? currentParams.margenPct : 5.0);

  const buildScaledCustomLines = (
    scaleFactor: number,
    deltaInt = 0,
    deltaMar = 0
  ): QuoteParameters['lineCustomParams'] => {
    if (!isCustomLines || !currentParams.lineCustomParams) return undefined;
    const next: NonNullable<QuoteParameters['lineCustomParams']> = {};
    for (const [k, lp] of Object.entries(currentParams.lineCustomParams)) {
      if (!lp) continue;
      const lpInt = lp.internacionPct ?? currentParams.internacionPct;
      const lpMar = lp.margenPct ?? currentParams.margenPct;
      next[k] = {
        internacionPct:
          lpInt === 0
            ? 0
            : Math.max(0, round1(scaleFactor * lpInt + deltaInt)),
        arancelPct: lp.arancelPct ?? fixedArancel,
        margenPct:
          lpMar === 0
            ? 0
            : Math.min(99, Math.max(0, round1(scaleFactor * lpMar + deltaMar))),
      };
    }
    return next;
  };

  // Floor validation: minimum possible total at 0% Internación and 0% Margen (preserving fixed Arancel)
  const zeroCustomLines = isCustomLines
    ? Object.fromEntries(
        Object.entries(currentParams.lineCustomParams || {}).map(([k, lp]) => [
          k,
          { internacionPct: 0, arancelPct: lp?.arancelPct ?? fixedArancel, margenPct: 0 },
        ])
      )
    : undefined;

  const minPossibleTotal = computeTotal({
    internacionPct: 0,
    arancelPct: fixedArancel,
    margenPct: 0,
    ...(isCustomLines ? { parameterMode: 'custom_lines', lineCustomParams: zeroCustomLines } : {}),
  });

  if (targetTotal < minPossibleTotal - 0.01) {
    return {
      success: false,
      isBelowMinimumCost: true,
      minPossibleTotal,
      currentTotal,
      targetTotal,
      achievedTotal: minPossibleTotal,
      difference: roundFinancial(Math.abs(minPossibleTotal - targetTotal)),
      discountAmount: roundFinancial(currentTotal - minPossibleTotal),
      newInternacionPct: 0,
      newArancelPct: fixedArancel,
      newMargenPct: 0,
      ...(isCustomLines ? { newLineCustomParams: zeroCustomLines } : {}),
      error: `Objetivo inalcanzable: $${targetTotal.toFixed(2)} USD está por debajo del costo piso mínimo de $${minPossibleTotal.toFixed(2)} USD (0% Internación y 0% Margen).`,
    };
  }

  // Binary search for equitable scaling factor k in [0.0, 1.5]
  let low = 0.0;
  let high = 1.5;
  let bestK = 1.0;
  let bestDiff = Infinity;

  for (let iter = 0; iter < 45; iter++) {
    const mid = (low + high) / 2;
    const testParams: QuoteParameters = {
      internacionPct: isGlobalInternacionZero ? 0 : Math.max(0, mid * baseInternacion),
      arancelPct: fixedArancel,
      margenPct: isGlobalMargenZero ? 0 : Math.min(99, Math.max(0, mid * baseMargen)),
      ...(isCustomLines
        ? { parameterMode: 'custom_lines', lineCustomParams: buildScaledCustomLines(mid) }
        : {}),
    };

    const simulatedTotal = computeTotal(testParams);
    const diff = Math.abs(simulatedTotal - targetTotal);

    if (diff < bestDiff) {
      bestDiff = diff;
      bestK = mid;
    }

    if (simulatedTotal < targetTotal) {
      low = mid;
    } else {
      high = mid;
    }
  }

  // Candidate percentages rounded to 1 decimal place (e.g. 5.2%, 3.7%)
  let bestInt = isGlobalInternacionZero ? 0 : Math.max(0, round1(bestK * baseInternacion));
  let bestMar = isGlobalMargenZero ? 0 : Math.min(99, Math.max(0, round1(bestK * baseMargen)));
  let bestCustomLines = buildScaledCustomLines(bestK);
  let bestAchieved = computeTotal({
    internacionPct: bestInt,
    arancelPct: fixedArancel,
    margenPct: bestMar,
    ...(isCustomLines ? { parameterMode: 'custom_lines', lineCustomParams: bestCustomLines } : {}),
  });
  let minDistance = Math.abs(bestAchieved - targetTotal);

  // Micro fine-tuning pass over +/- 0.3% in steps of 0.1% to find the exact closest discrete match
  const dIntRange = isInternacionStrictlyZero ? [0] : [-3, -2, -1, 0, 1, 2, 3];
  const dMarRange = isMargenStrictlyZero ? [0] : [-3, -2, -1, 0, 1, 2, 3];
  const centerInt = bestInt;
  const centerMar = bestMar;
  for (const dInt of dIntRange) {
    for (const dMar of dMarRange) {
      const stepInt = dInt * 0.1;
      const stepMar = dMar * 0.1;
      const candInt = isGlobalInternacionZero ? 0 : Math.max(0, round1(centerInt + stepInt));
      const candMar = isGlobalMargenZero ? 0 : Math.min(99, Math.max(0, round1(centerMar + stepMar)));
      const candCustomLines = buildScaledCustomLines(bestK, stepInt, stepMar);
      const candTotal = computeTotal({
        internacionPct: candInt,
        arancelPct: fixedArancel,
        margenPct: candMar,
        ...(isCustomLines ? { parameterMode: 'custom_lines', lineCustomParams: candCustomLines } : {}),
      });
      const dist = Math.abs(candTotal - targetTotal);
      if (dist < minDistance) {
        minDistance = dist;
        bestInt = candInt;
        bestMar = candMar;
        bestCustomLines = candCustomLines;
        bestAchieved = candTotal;
      }
    }
  }

  return {
    success: true,
    minPossibleTotal,
    currentTotal,
    targetTotal,
    achievedTotal: bestAchieved,
    difference: roundFinancial(Math.abs(bestAchieved - targetTotal)),
    discountAmount: roundFinancial(currentTotal - bestAchieved),
    newInternacionPct: bestInt,
    newArancelPct: fixedArancel,
    newMargenPct: bestMar,
    ...(isCustomLines ? { newLineCustomParams: bestCustomLines } : {}),
  };
}

/**
 * Generates formatted timestamp with hour/minute first, followed by day/month/year:
 * Formato exacto requerido: HH-MM_DD-MM-YY (e.g. 14-30_01-09-26)
 */
export function getCcwTimestamp(dateObj: Date = new Date()): string {
  const hours = String(dateObj.getHours()).padStart(2, '0');
  const mins = String(dateObj.getMinutes()).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const year = String(dateObj.getFullYear()).slice(-2);
  return `${hours}-${mins}_${day}-${month}-${year}`;
}

/**
 * Extracts clean base file name without extension or previous calc tags:
 */
export function getBaseFileNameWithoutExt(fileName: string): string {
  const name = fileName || 'Cotizacion_Cisco';
  const baseName = name.split(/[\\/]/).pop() || name;
  const withoutExt = baseName.replace(/\.xlsx?$/i, '');
  const cleanBase = withoutExt.replace(/_(CALC|ORIGINAL|RECALC|v[0-9]+(_RAW)?|V[0-9]+)(_[0-9\-_]+)?$/i, '');
  return cleanBase || 'Cotizacion_Cisco';
}

/**
 * Generates output filename with dynamic timestamp:
 * Formato requerido: [NombreOriginalArchivo]_[suffix]_[HH-MM_DD-MM-YY].xlsx
 */
export function suggestFileName(fileName: string, suffix: string = 'v1'): string {
  const base = getBaseFileNameWithoutExt(fileName);
  const timestamp = getCcwTimestamp();
  return `${base}_${suffix}_${timestamp}.xlsx`;
}

/**
 * Universal SaaS/Cloud Subscription Classifier
 * Detecta si un SKU corresponde a una suscripción en la nube SaaS (como Meraki LIC-*)
 * cuyo precio unitario en CCW representa un valor mensual que requiere multiplicarse por el plazo.
 *
 * REGLAS DE SEGURIDAD ESTRICTAS:
 * 1. Suscripciones Prepago (Prepaid Term / Lump-Sum): Si la fila adyacente o descripción indica "Prepaid Term",
 *    el Unit Net Price de CCW YA ES el costo total por todo el período. JAMÁS debe multiplicarse por meses.
 * 2. Licencias Cisco ONE (C1*), Data Center (DCN*), DNA, Servicios (CON*, SVS*, CX*) y software perpetuo (L-*, =):
 *    NUNCA deben multiplicarse por meses.
 * 3. Solo familias Meraki Cloud (LIC-*) con modalidad periódica mensual aplican para multiplicación.
 */
export function isCloudSubscriptionSku(sku: string, descriptionRowAhead?: string): boolean {
  const cleanSku = (sku || '').trim().toUpperCase();
  if (!cleanSku) return false;

  // 1. REGLA PREPAGO EXPLICITA: Si la descripción indica "Prepaid Term" o "Prepaid",
  // el precio en CCW YA ES POR EL PLAZO COMPLETO.
  if (descriptionRowAhead) {
    if (
      /Billing\s*Model\s*[-:]\s*Prepaid/i.test(descriptionRowAhead) ||
      /Prepaid\s*Term/i.test(descriptionRowAhead) ||
      /\bPrepaid\b/i.test(descriptionRowAhead)
    ) {
      return false;
    }
  }

  // 2. BLACKLIST ESTRICTA: Ignorar servicios, Cisco ONE, DNA, DCN, perpetuos y repuestos
  if (
    cleanSku.startsWith('CON-') || 
    cleanSku.startsWith('SVS-') || 
    cleanSku.startsWith('CX-') || 
    cleanSku.startsWith('CXE-') || 
    cleanSku.startsWith('CXS-') || 
    cleanSku.startsWith('L-') || 
    ((cleanSku.startsWith('C1-') || /^C1[AFP]/.test(cleanSku)) && !/^C1\d{3}/.test(cleanSku)) || 
    cleanSku.startsWith('DCN-') || 
    cleanSku.includes('-DNA') || 
    cleanSku.startsWith('DNA-') ||
    cleanSku.endsWith('=')
  ) {
    return false; 
  }

  // 3. WHITELIST: Familias de suscripción en la nube conocidas (Meraki LIC-*)
  const isMerakiFamily = /^LIC-(MS|MR|CW|MX|MV|MT|MG|Z|SM|CS|SPACES|CSR|VMX|ENT|SEC|SDW|D2C|ACCSMGR|CT)-/i.test(cleanSku);

  return isMerakiFamily;
}

/**
 * Ultra-fast In-Memory Recalculation Engine:
 * Recomputes all line items, subtotals, margins, and dynamic filename
 * in < 0.1ms without touching disk or reparsing ExcelJS DOM.
 * Eliminates dropped slider events and race conditions.
 */
export function recalculateEstimateResult(
  currentResult: ProcessedEstimateResult,
  params: QuoteParameters,
  overrides?: Record<number, OverrideRuleType>,
  promoPrices?: Record<number, number>
): ProcessedEstimateResult {
  assertCommercialMargin(params.margenPct);
  let originalProductTotal = 0;
  let calculatedProductTotal = 0;

  const suppressAutoArancel =
    (params.exemptAccessoryArancelWithHardware ?? true) &&
    estimateHasMainHardware(currentResult.items, overrides);

  const computedItems = currentResult.items.map((item) => {
    if (item.isInfoRow) {
      return { ...item };
    }

    const rowIdx = item.rowIdx;
    const normalizedLineNumber = normalizeCcwLineNumber(item.lineNumber) || item.lineNumber;
    const cleanSkuKey = (item.partNumber || '').trim().toUpperCase();
    const hasPromo = Boolean(promoPrices && promoPrices[rowIdx] !== undefined);
    const baseNetCiscoUnit = item.originalNetCiscoUnit ?? item.netCiscoUnit;
    const netCiscoUnit = hasPromo ? promoPrices![rowIdx] : baseNetCiscoUnit;
    const override = overrides ? (overrides[rowIdx] ?? (cleanSkuKey ? (overrides as any)[cleanSkuKey] : undefined)) : undefined;

    // SaaS / Meraki Cloud Subscription with multi-month duration
    const isExplicitPrepaid =
      /Billing\s*Model\s*[-:]\s*Prepaid/i.test(item.description || '') ||
      /Prepaid\s*Term/i.test(item.description || '') ||
      /\bPrepaid\b/i.test(item.description || '') ||
      /smartnet/i.test(item.description || '') ||
      /\bsntc\b/i.test(item.description || '') ||
      ((cleanSkuKey.startsWith('C1-') || /^C1[AFP]/.test(cleanSkuKey)) && !/^C1\d{3}/.test(cleanSkuKey)) ||
      cleanSkuKey.startsWith('SVS-') ||
      cleanSkuKey.startsWith('CON-') ||
      cleanSkuKey.startsWith('CON') ||
      cleanSkuKey.startsWith('CX-') ||
      cleanSkuKey.startsWith('CXE-') ||
      cleanSkuKey.startsWith('CXS-') ||
      cleanSkuKey.startsWith('DCN-');

    const isPeriodic =
      !isExplicitPrepaid &&
      (item.isPeriodicSubscription !== undefined
        ? Boolean(item.isPeriodicSubscription)
        : Boolean(item.months && item.months > 1 && isCloudSubscriptionSku(cleanSkuKey)));
    const durationMonths = isPeriodic ? (item.detectedDurationMonths ?? item.months ?? 1) : 1;

    // Resolución de Parámetros Jerárquicos / Custom por Línea Madre (Bloque N.0)
    const motherKey = getMotherLineKey(normalizedLineNumber);
    const hasCustomLineParams = Boolean(
      params.parameterMode === 'custom_lines' &&
      params.lineCustomParams &&
      params.lineCustomParams[motherKey]
    );

    const lineCustom = hasCustomLineParams ? params.lineCustomParams![motherKey] : undefined;

    const effectiveInternacionPct = lineCustom?.internacionPct !== undefined
      ? lineCustom.internacionPct
      : params.internacionPct;

    const effectiveArancelPct = lineCustom?.arancelPct !== undefined
      ? lineCustom.arancelPct
      : params.arancelPct;

    const effectiveMargenPct = lineCustom?.margenPct !== undefined
      ? lineCustom.margenPct
      : params.margenPct;
    assertCommercialMargin(effectiveMargenPct);

    const effectiveParams: QuoteParameters = {
      ...params,
      internacionPct: effectiveInternacionPct,
      arancelPct: effectiveArancelPct,
      margenPct: effectiveMargenPct,
    };

    if (!hasPromo && item.realUnitCost === 0 && (item.unitListPrice === 0 || netCiscoUnit === 0)) {
      // Sub-línea a costo $0.00 (ej. cables incluidos CAB-ACI, fuentes PWR-*, sub-licencias LIC-MT-E-INCL)
      const normRule = normalizeOverrideRule(override);
      const defaultIsIntangible = checkIsIntangible(item.partNumber, item.description);
      const defaultLlevaArancel = checkLlevaArancel(item.partNumber, item.description, normalizedLineNumber);
      const isIntangible =
        normRule === 'intangible'
          ? true
          : normRule === 'arancel' || normRule === 'accesorio' || normRule === 'equipo'
          ? false
          : defaultIsIntangible;
      const isAccessoryRule = normRule === 'accesorio' || (!normRule && defaultLlevaArancel);
      const exempted = Boolean(isAccessoryRule && suppressAutoArancel);
      const llevaArancel =
        normRule === 'arancel'
          ? true
          : normRule === 'intangible' || normRule === 'equipo'
          ? false
          : exempted
          ? false
          : isAccessoryRule;
      return {
        ...item,
        lineNumber: normalizedLineNumber,
        isIntangible,
        llevaArancel,
        arancelExemptedByHardware: exempted,
        appliedRule: normRule,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 0,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
        effectiveInternacionPct,
        effectiveArancelPct,
        effectiveMargenPct,
        isCustomParamApplied: hasCustomLineParams,
        inheritedFromMotherLine: motherKey,
      };
    } else if (isPeriodic && durationMonths > 1 && (item.unitListPrice > 0 || netCiscoUnit > 0)) {
      const effectiveUnitNetForDisc = hasPromo
        ? netCiscoUnit
        : (item.isFastTrackPromo && item.originalNetCiscoUnit !== undefined
            ? item.originalNetCiscoUnit / durationMonths
            : undefined);
      const effectiveDisc =
        (hasPromo || item.isFastTrackPromo) && effectiveUnitNetForDisc !== undefined && item.unitListPrice > 0
          ? Number((((item.unitListPrice - effectiveUnitNetForDisc) / item.unitListPrice) * 100).toFixed(4))
          : item.discPct;
      const fallbackContractNet = hasPromo
        ? netCiscoUnit * durationMonths
        : baseNetCiscoUnit;

      const meraki = calculateMerakiLicenseCosts(
        item.unitListPrice,
        effectiveDisc,
        item.qty,
        durationMonths,
        effectiveParams,
        override,
        fallbackContractNet,
        { suppressAutoArancel }
      );

      originalProductTotal += meraki.netCiscoUnitCalculated * item.qty;
      calculatedProductTotal += meraki.precioVentaExtendido;

      return {
        ...item,
        lineNumber: normalizedLineNumber,
        netCiscoUnit: meraki.netCiscoUnitCalculated,
        realUnitCost: meraki.netCiscoUnitCalculated,
        discPct: effectiveDisc,
        ...meraki,
        appliedRule: normalizeOverrideRule(override),
        isFastTrackPromo: hasPromo,
        originalNetCiscoUnit: hasPromo ? (item.originalNetCiscoUnit ?? baseNetCiscoUnit) : undefined,
        fastTrackDiscountPct: hasPromo ? effectiveDisc : undefined,
        fastTrackSavings: hasPromo
          ? Number(((baseNetCiscoUnit - meraki.netCiscoUnitCalculated) * item.qty).toFixed(2))
          : undefined,
        effectiveInternacionPct,
        effectiveArancelPct,
        effectiveMargenPct,
        isCustomParamApplied: hasCustomLineParams,
        inheritedFromMotherLine: motherKey,
      };
    } else {
      const calculated = calculateLineItemCosts(
        netCiscoUnit,
        item.qty,
        item.partNumber,
        item.description,
        effectiveParams,
        override,
        normalizedLineNumber,
        { suppressAutoArancel }
      );

      originalProductTotal += netCiscoUnit * item.qty;
      calculatedProductTotal += calculated.precioVentaExtendido;

      const effectiveDisc = item.unitListPrice > 0 && (hasPromo || item.isFastTrackPromo)
        ? Number((((item.unitListPrice - netCiscoUnit) / item.unitListPrice) * 100).toFixed(2))
        : item.discPct;

      return {
        ...item,
        lineNumber: normalizedLineNumber,
        netCiscoUnit,
        realUnitCost: netCiscoUnit,
        discPct: effectiveDisc,
        isFastTrackPromo: hasPromo,
        originalNetCiscoUnit: hasPromo ? baseNetCiscoUnit : undefined,
        fastTrackDiscountPct: hasPromo ? effectiveDisc : undefined,
        fastTrackSavings: hasPromo
          ? Number(((baseNetCiscoUnit - netCiscoUnit) * item.qty).toFixed(2))
          : undefined,
        ...calculated,
        appliedRule: normalizeOverrideRule(override),
        effectiveInternacionPct,
        effectiveArancelPct,
        effectiveMargenPct,
        isCustomParamApplied: hasCustomLineParams,
        inheritedFromMotherLine: motherKey,
      };
    }
  });

  const newItems = resolveEstimateItemsLeadTimes(computedItems);

  const roundedCalculatedTotal = roundFinancial(calculatedProductTotal);
  const roundedOriginalTotal = roundFinancial(originalProductTotal);

  // Unified rounding policy: total must strictly match the sum of rounded line items (precioVentaExtendido)
  const finalCalculatedTotal = roundedCalculatedTotal;

  const isOnlyLicensing = isPureLicensingQuote(newItems);

  const hasActiveCustomLines = Boolean(
    params.parameterMode === 'custom_lines' &&
    params.lineCustomParams &&
    Object.keys(params.lineCustomParams).length > 0
  );

  const isRecalc = Boolean(
    hasActiveCustomLines ||
    (params && ((!isOnlyLicensing && params.internacionPct !== 7.0) || params.margenPct !== 5.0)) ||
    (overrides && Object.keys(overrides).length > 0)
  );

  const cleanBase = currentResult.fileName.replace(/\.[^/.]+$/, '');
  const parts = cleanBase.split(/[_.\s-]+/);
  const partnerFromName = parts[0] && !parts[0].match(/^(estimate|\d+)$/i) ? parts[0] : 'Intcomex';
  const clientFromName = parts[1] && !parts[1].match(/^(estimate|\d+)$/i) ? parts[1] : 'Cliente';
  const techFromName = parts.length >= 3 && !parts[2].match(/^(estimate|calc|recalc|int\d+|ma\d+|i\d+|m\d+|i\d+m\d+|\d+)$/i) ? parts[2] : 'Cisco';

  const effectiveRates = resolveEffectiveQuoteRates(params, newItems);

  const newFileName = generateQuotationFileName({
    partner: currentResult.headerInfo?.companyName || partnerFromName,
    customerName: currentResult.headerInfo?.customerName || clientFromName,
    technologyOrFamily: techFromName,
    dealId: currentResult.headerInfo?.dealId,
    estimateId: currentResult.headerInfo?.estimateId || 'ESTIMATE',
    internacionPct: effectiveRates.internacionPct,
    marginPct: effectiveRates.marginPct,
    arancelPct: effectiveRates.arancelPct,
    isRecalculated: isRecalc,
    isOnlyLicensing,
    params,
    items: newItems,
  });

  return {
    ...currentResult,
    preserveSavedPrices: false,
    fileName: newFileName,
    items: newItems,
    originalProductTotal: roundedOriginalTotal,
    calculatedProductTotal: finalCalculatedTotal,
    finalTotalPrice: finalCalculatedTotal,
  };
}

// ============================================================================
// MULTI-CURRENCY CONVERSION UTILITIES (USD / CLP / UF)
// ============================================================================

export type CurrencyCode = 'USD' | 'CLP' | 'UF';

export interface CurrencyConversionRates {
  USD: number;
  CLP: number;
  UF: number;
}

export const DEFAULT_CURRENCY_RATES: CurrencyConversionRates = {
  USD: 1,
  CLP: 950,
  UF: 38500,
};

/**
 * Convierte un monto en USD a la divisa seleccionada (USD, CLP o UF).
 * Nota: Para CLP y UF en el Front-End, rates.CLP ya incluye el recargo de +$10 CLP
 * sobre el Dólar Observado oficial del Banco Central de Chile (ej: 970 -> 980 CLP).
 */
export function convertUsdToCurrency(
  amountUsd: number,
  currency: CurrencyCode,
  rates: CurrencyConversionRates = DEFAULT_CURRENCY_RATES
): number {
  if (!amountUsd || isNaN(amountUsd)) return 0;
  if (currency === 'USD') return roundQuoteAmount(amountUsd, currency);
  if (currency === 'CLP') {
    const clpRate = rates.CLP || DEFAULT_CURRENCY_RATES.CLP;
    return roundQuoteAmount(amountUsd * clpRate, currency);
  }
  if (currency === 'UF') {
    const clpRate = rates.CLP || DEFAULT_CURRENCY_RATES.CLP;
    const ufRate = rates.UF || DEFAULT_CURRENCY_RATES.UF;
    const totalClp = amountUsd * clpRate;
    return roundQuoteAmount(totalClp / ufRate, currency);
  }
  return roundQuoteAmount(amountUsd);
}

export function convertQuoteLineTotal(
  item: Pick<ProcessedEstimateResult['items'][number], 'precioVentaUnitario' | 'precioVentaExtendido' | 'qty'>,
  currency: CurrencyCode,
  rates: CurrencyConversionRates,
  preserveSavedPrices = false
): number {
  if (currency === 'USD' || preserveSavedPrices) {
    return convertUsdToCurrency(item.precioVentaExtendido, currency, rates);
  }
  return roundQuoteAmount(convertUsdToCurrency(item.precioVentaUnitario, currency, rates) * item.qty, currency);
}

export function convertQuoteTotal(
  data: Pick<ProcessedEstimateResult, 'items' | 'calculatedProductTotal' | 'preserveSavedPrices'>,
  currency: CurrencyCode,
  rates: CurrencyConversionRates,
): number {
  if (currency === 'USD' || data.preserveSavedPrices) {
    return convertUsdToCurrency(data.calculatedProductTotal, currency, rates);
  }
  return roundQuoteAmount(data.items.reduce((total, item) =>
    total + (item.isInfoRow ? 0 : convertQuoteLineTotal(item, currency, rates)), 0), currency);
}

const USD_FORMATTER = new Intl.NumberFormat('es-CL', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const CLP_FORMATTER = new Intl.NumberFormat('es-CL', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const UF_FORMATTER = new Intl.NumberFormat('es-CL', {
  minimumFractionDigits: quoteCurrencyPrecision.UF,
  maximumFractionDigits: quoteCurrencyPrecision.UF,
});

/**
 * Da formato con símbolo según la divisa seleccionada.
 */
export function formatCurrencyAmount(
  amount: number,
  currency: CurrencyCode
): string {
  if (amount === undefined || amount === null || isNaN(amount)) {
    return currency === 'UF' ? '0,0000 UF' : '$0';
  }
  if (currency === 'USD') {
    return `$${USD_FORMATTER.format(amount)} USD`;
  }
  if (currency === 'CLP') {
    return `$${CLP_FORMATTER.format(Math.round(amount))} CLP`;
  }
  if (currency === 'UF') {
    return `${UF_FORMATTER.format(amount)} UF`;
  }
  return String(amount);
}


