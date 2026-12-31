// ============================================================================
// CISCO AUTOMATED v2.13.0 - DEMAND & STOCK INTELLIGENCE SERVICE
// Cross-modular demand aggregation: BO Tracking, Forecast, Pipeline, Estimates & CCW-R
// ============================================================================

import {
  SkuDemandItem,
  SkuCategory,
  StockRecommendation,
  DemandIntelligenceSummary,
  CategoryDemandSummary,
  DemandTimeWindow,
  DemandTrendDirection,
  DemandQuadrant,
  MonthlyDemandPoint,
  SkuQuoteOnlyMetrics,
  InflationAuditEntry,
} from './demandTypes';
import { getBoTrackings } from '../bo/boTrackingService';
import {
  hasConfirmedBoSalesOrder,
  isInactiveCiscoOrderStatus,
  isRealSoNumber,
  getEffectiveSoAddedDate,
  type BoOrderTrackingRecord,
} from '../bo/boTrackingTypes';
import { normalizeBasePartNumber } from '../bo/boTypes';
import { getForecastRecords } from '../forecast/forecastStorage';
import { getPipelineDeals } from '../pipeline/pipelineStorage';
import {
  getEstimatesMirrorSnapshot,
  hydrateEstimateVersionsVaultFromIdb,
  getLocalEstimateVersionDetail,
  buildEstimateDocId,
  loadEstimateVersionDetail,
  getCloudEstimates,
} from '../cloud/firestoreService';
import {
  hydrateEstimatesMirrorFromIdb,
  isValidProcessedEstimateRecord,
} from '../../hooks/useEstimatesMirror';
import { getFirestoreInstance, registerProjectScopedCleanup } from '../cloud/firebaseConfig';
import { hasCompleteEstimateDetail } from '../cloud/estimateDetailBlocks';
import { isAppOffline } from '../../core/storage/offlineModeManager';
import { getCcwrQuoteHistory } from '../ccwrQuote/ccwrStorage';
import { getMotherLineKey, isMainLineItem, roundQuoteAmount } from '../../core/calculations';
import { canUserAccessEstimate, type AccessUserLike } from '../../utils/accessControl';
import { formatPartnerName } from '../../utils/partnerDbUtils';
import { extractYearMonth, parseDateBySource } from '../../utils/dateUtils';
import {
  isCiscoAccessorySku,
  isMainHardwareChassisSku,
  isEolAccessoryOrProductSku,
} from '../../core/ciscoAccessoriesCatalog';

/**
 * Detects the commercial family and broad category of a Cisco Part Number and description.
 */
export function detectSkuFamily(
  partNumber: string,
  description: string = '',
  isIntangibleFlag: boolean = false
): { family: string; category: SkuCategory } {
  const pn = (partNumber || '').toUpperCase().trim();
  const desc = (description || '').toUpperCase().trim();
  const isMainChassis = isMainHardwareChassisSku(pn);

  // 1. Accesorios, Ópticas, Transceivers, Fuentes, Cables y Componentes Internos
  // (Detectar antes de hardware para que accesorios que compartan prefijo no se clasifiquen como chasis)
  const isAccessory =
    isCiscoAccessorySku(pn, desc) ||
    pn.startsWith('GLC-') ||
    pn.startsWith('SFP-') ||
    pn.startsWith('QSFP-') ||
    pn.startsWith('CAB-') ||
    pn.startsWith('PWR-') ||
    pn.startsWith('STACK-') ||
    pn.includes('-STACK-KIT') ||
    pn.includes('-STACK=') ||
    pn.includes('-NM-') ||
    pn.includes('-BLANK') ||
    pn.includes('-RMK') ||
    pn.includes('-RM-') ||
    pn.includes('-RCKMNT') ||
    pn.includes('-ACC-KIT') ||
    pn.includes('-4PT-KIT') ||
    pn.startsWith('C9300-NM') ||
    pn.startsWith('C9200-NM') ||
    pn.startsWith('MA-') ||
    pn.startsWith('ANT-') ||
    pn.startsWith('FAN-') ||
    desc.includes('TRANSCEIVER') ||
    desc.includes('POWER SUPPLY') ||
    desc.includes('POWER CORD') ||
    desc.includes('STACK CABLE') ||
    desc.includes('STACK KIT') ||
    desc.includes('RACK MOUNT') ||
    desc.includes('MOUNTING BRACKET');

  if (isAccessory && !isMainChassis) {
    return { family: 'Transceivers, Óptica & Accesorios', category: 'accessory' };
  }

  // 2. Servicios SmartNet y Contratos de Soporte (sin capturar chasis con garantía estándar en la descripción)
  const isServiceSkuPrefix =
    pn.startsWith('CON-SNT') ||
    pn.startsWith('CON-') ||
    pn.startsWith('SVS-') ||
    pn.startsWith('CX-');
  if (
    isServiceSkuPrefix ||
    (!isMainChassis &&
      (desc.includes('SMARTNET') ||
        desc.includes('SNTC') ||
        desc.includes('TECHNICAL SUPPORT') ||
        desc.includes('SOLN SUPP')))
  ) {
    return { family: 'Servicios SmartNet / CX', category: 'service' };
  }

  // 3. Licencias DNA, Meraki Cloud y Suscripciones SaaS
  // NUNCA clasificar un chasis físico (ej. C9300-48P-A "Network Advantage") como licencia por su descripción.
  const isLicenseSkuPattern =
    pn.startsWith('C1-') ||
    pn.startsWith('C1F') ||
    pn.startsWith('C1A') ||
    pn.includes('-DNA-') ||
    pn.startsWith('DNA-') ||
    pn.startsWith('LIC-') ||
    pn.startsWith('L-') ||
    pn.startsWith('E3S-') ||
    pn.startsWith('E3N-') ||
    pn.includes('-LIC') ||
    pn.includes('-SUB') ||
    pn.includes('-SEC-') ||
    pn.includes('-ENT-') ||
    pn.includes('-NW-') ||
    pn.includes('-NW=');

  const hasLicenseDescription =
    !isMainChassis &&
    (desc.includes('DNA ADVANTAGE') ||
      desc.includes('DNA ESSENTIALS') ||
      desc.includes('ENTERPRISE LICENSE') ||
      desc.includes('NETWORK ESSENTIALS') ||
      desc.includes('NETWORK ADVANTAGE') ||
      desc.includes('SUBSCRIPTION LICENSE') ||
      desc.includes('TERM LICENSE'));

  if (isIntangibleFlag || isLicenseSkuPattern || hasLicenseDescription) {
    return { family: 'Suscripciones DNA & Cloud SaaS', category: 'license' };
  }

  // 4. Switching Campus, Access & Core
  if (pn.startsWith('C9200') || desc.includes('CATALYST 9200')) {
    return { family: 'Catalyst 9200 / 9200L', category: 'hardware' };
  }
  if (pn.startsWith('C9300') || desc.includes('CATALYST 9300')) {
    return { family: 'Catalyst 9300 / 9300X', category: 'hardware' };
  }
  if (
    pn.startsWith('C9400') ||
    pn.startsWith('C9404') ||
    pn.startsWith('C9407') ||
    pn.startsWith('C9410') ||
    pn.startsWith('C9500') ||
    pn.startsWith('C9600') ||
    desc.includes('CATALYST 9400') ||
    desc.includes('CATALYST 9500') ||
    desc.includes('CATALYST 9600')
  ) {
    return { family: 'Catalyst 9400 / 9500 / 9600 (Core)', category: 'hardware' };
  }
  if (
    pn.startsWith('C1000') ||
    pn.startsWith('C1200') ||
    pn.startsWith('C1300') ||
    pn.startsWith('CBS') ||
    desc.includes('CATALYST 1000') ||
    desc.includes('CATALYST 1200') ||
    desc.includes('CATALYST 1300')
  ) {
    return { family: 'Catalyst 1000 / 1200 / 1300', category: 'hardware' };
  }

  // 5. Meraki Cloud Managed Hardware
  if (pn.startsWith('MS') || desc.includes('MERAKI MS')) {
    return { family: 'Meraki Cloud Switching', category: 'hardware' };
  }
  if (pn.startsWith('MR') || desc.includes('MERAKI MR') || desc.includes('ACCESS POINT MR')) {
    return { family: 'Meraki Cloud Wireless', category: 'hardware' };
  }
  if (pn.startsWith('MX') || pn.startsWith('MG') || /^Z[34]/.test(pn) || desc.includes('MERAKI MX') || desc.includes('SECURITY APPLIANCE')) {
    return { family: 'Meraki Security & SD-WAN', category: 'hardware' };
  }
  if (pn.startsWith('MV') || pn.startsWith('MT') || desc.includes('MERAKI CAMERA')) {
    return { family: 'Meraki Smart Cameras & Sensores', category: 'hardware' };
  }

  // 6. Data Center & Nexus
  if (pn.startsWith('N9K') || pn.startsWith('N3K') || pn.startsWith('N2K') || desc.includes('NEXUS')) {
    return { family: 'Nexus Data Center', category: 'hardware' };
  }

  // 7. Routing, WAN & Industrial
  if (
    pn.startsWith('C8200') ||
    pn.startsWith('C8300') ||
    pn.startsWith('C8500') ||
    pn.startsWith('ISR') ||
    pn.startsWith('ASR') ||
    pn.startsWith('IE-') ||
    pn.startsWith('IR') ||
    desc.includes('CATALYST 8200') ||
    desc.includes('CATALYST 8300') ||
    desc.includes('ROUTER')
  ) {
    return { family: 'Cisco Routing & SD-WAN', category: 'hardware' };
  }

  // 8. Wireless Wi-Fi 6, 6E & 7
  if (
    pn.startsWith('CW91') ||
    pn.startsWith('C91') ||
    pn.startsWith('C9800') ||
    pn.startsWith('AIR-') ||
    desc.includes('CATALYST 9100') ||
    desc.includes('WI-FI 6') ||
    desc.includes('WI-FI 7')
  ) {
    return { family: 'Wireless Wi-Fi 6 / 6E', category: 'hardware' };
  }

  // 9. Firewalls y Ciberseguridad
  if (
    pn.startsWith('FPR') ||
    pn.startsWith('CSF') ||
    pn.startsWith('FMC') ||
    pn.startsWith('ASA') ||
    pn.startsWith('SEC-') ||
    desc.includes('FIREPOWER') ||
    desc.includes('SECURE FIREWALL')
  ) {
    return { family: 'Cisco Secure Firewalls', category: 'hardware' };
  }

  // 10. Colaboración y Telefonía IP
  if (
    pn.startsWith('CP-') ||
    pn.startsWith('DP-') ||
    pn.startsWith('CS-') ||
    desc.includes('IP PHONE') ||
    desc.includes('ROOM BAR') ||
    desc.includes('WEBEX')
  ) {
    return { family: 'Colaboración & Teléfonos IP', category: 'hardware' };
  }

  // Fallback genérico
  return {
    family: isIntangibleFlag ? 'Software & Licencias Varias' : 'Otros Equipos Cisco',
    category: isIntangibleFlag ? 'license' : 'hardware',
  };
}

/**
 * Amortigua cantidades masivas o desproporcionadas en cotizaciones individuales (Estimates, Licitaciones, Mega-deals)
 * para evitar que distorsionen las oportunidades de inventario o las sugerencias de Stock Crítico en Bodega E1 Santiago.
 * 
 * - Para pedidos y cotizaciones normales (<= maxLinearThreshold, por defecto 8 unidades): comportamiento 100% lineal.
 * - Para cantidades excedentes (> 8 unidades, ej. 20, 50, 100, 300 unidades): compresión sublineal cóncava
 *   que reconoce la presencia del negocio sin inflar artificialmente el inventario físico ni castigar el Hit Rate.
 */
export function dampQuotationQuantity(rawQty: number, maxLinearThreshold: number = 8): number {
  if (rawQty <= 0) return 0;
  if (rawQty <= maxLinearThreshold) return Math.round(rawQty);
  const excess = rawQty - maxLinearThreshold;
  return maxLinearThreshold + Math.round(Math.sqrt(excess * 2));
}

/**
 * Tope de Winsorización por operación según familia Cisco.
 * Impide que una sola cotización o un solo proyecto masivo infle la rotación o el stock E1.
 */
export function getFamilyWinsorCap(family: string): number {
  switch (family) {
    case 'Wireless Wi-Fi 6 / 6E':
    case 'Meraki Cloud Wireless':
      return 12;
    case 'Colaboración & Teléfonos IP':
      return 10;
    case 'Catalyst 9200 / 9200L':
    case 'Catalyst 1000 / 1200 / 1300':
    case 'Meraki Cloud Switching':
      return 8;
    case 'Catalyst 9300 / 9300X':
      return 6;
    case 'Cisco Secure Firewalls':
    case 'Meraki Security & SD-WAN':
    case 'Cisco Routing & SD-WAN':
    case 'Catalyst 9400 / 9500 / 9600 (Core)':
    case 'Nexus Data Center':
      return 4;
    default:
      return 8;
  }
}

/**
 * Tope máximo de unidades en Bodega E1 según familia comercial (evita meseta artificial en 20 u.).
 */
export function getFamilyStockCap(family: string): number {
  switch (family) {
    case 'Wireless Wi-Fi 6 / 6E':
    case 'Meraki Cloud Wireless':
      return 24;
    case 'Catalyst 9200 / 9200L':
    case 'Catalyst 1000 / 1200 / 1300':
    case 'Meraki Cloud Switching':
      return 16;
    case 'Colaboración & Teléfonos IP':
    case 'Catalyst 9300 / 9300X':
      return 12;
    case 'Cisco Secure Firewalls':
    case 'Meraki Security & SD-WAN':
    case 'Cisco Routing & SD-WAN':
      return 6;
    default:
      return 12;
  }
}

/** Mediana estadística robusta (P50) inmune a valores extremos. */
export function computeMedian(values: number[]): number {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = valid.length >> 1;
  return valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

/**
 * Índice Herfindahl-Hirschman (HHI) y número efectivo de operaciones/partners independientes (N_eff = 1/HHI).
 * Si 1 sola operación concentra el 100%, HHI = 1.0 y N_eff = 1.0.
 * Si 5 operaciones iguales reparten la demanda, HHI = 0.20 y N_eff = 5.0.
 */
export function computeHerfindahlAndEffectiveN(quantitiesByGroup: number[]): { hhi: number; effectiveN: number } {
  const positives = quantitiesByGroup.filter((q) => Number.isFinite(q) && q > 0);
  if (positives.length === 0) return { hhi: 0, effectiveN: 0 };
  const total = positives.reduce((acc, q) => acc + q, 0);
  if (total <= 0) return { hhi: 0, effectiveN: 0 };
  const hhi = positives.reduce((acc, q) => {
    const share = q / total;
    return acc + share * share;
  }, 0);
  const roundedHhi = Math.min(1, Math.max(0, Math.round(hhi * 1000) / 1000));
  const effectiveN = hhi > 0 ? Math.round((1 / hhi) * 100) / 100 : 0;
  return { hhi: roundedHhi, effectiveN };
}

/** Momentum comparando volumen acotado de últimos 90 días vs 90 días previos. */
export function computeTrendDirection(recent90d: number, prev90d: number): DemandTrendDirection {
  if (recent90d <= 0 && prev90d <= 0) return 'flat';
  if (prev90d <= 0 && recent90d > 0) return 'new';
  const ratio = recent90d / prev90d;
  if (ratio >= 1.2) return 'up';
  if (ratio <= 0.8) return 'down';
  return 'flat';
}

export interface RobustStockMetrics {
  winsorizedSoldUnits?: number;
  winsorizedQuotedUnits?: number;
  effectiveOrders?: number;
  distinctDeals?: number;
  distinctPartners?: number;
  hasAnyPartnerLabel?: boolean;
  elapsedMonths?: number;
  family?: string;
  medianUnitPriceUsd?: number;
}

/**
 * Determina si un SKU pertenece a familias End-of-Sale / Legacy que NO deben sugerirse
 * para compra de nuevo inventario en Bodega E1 Santiago.
 */
export function isLegacyOrEolStockSku(partNumber: string): boolean {
  const pn = (partNumber || '').toUpperCase().trim().replace(/=$/, '');
  if (!pn) return false;
  if (isEolAccessoryOrProductSku(pn)) return true;
  return /^(C1000-|WS-C\d+|CBS(110|220|250|350)-|MS120-|MX(64|65|84)\b|MR(33|42|52|53)\b|ASA55\d\d|AIR-AP(18|28|38|48)\d\d)/i.test(
    pn
  );
}

/**
 * Determina si un SKU corresponde a equipamiento Data Center, Core modular, industrial a pedido o
 * alto ticket que en distribución Cisco se gestiona Back-to-Back (DSA), no en inventario especulativo E1.
 */
export function isProjectOnlyBackToBackSku(partNumber: string, avgUnitPriceUsd: number): boolean {
  const pn = (partNumber || '').toUpperCase().trim();
  if (
    /^(N9K-|N3K-|N2K-|C9400|C9404|C9407|C9410|C9500|C9600|C9800-|FPR[349]\d{3}|FMC\d{4}|CSF4\d{3}|UCS[BCX]?-|ASR\d+|C8500|IE-\d+|IR\d+|DN2-HW)/i.test(
      pn
    )
  ) {
    return true;
  }
  if (/-CFG$/i.test(pn) && avgUnitPriceUsd >= 1500) {
    return true;
  }
  const isStandardCampusAccess = /^(C9200|C9300|C1200|C1300|MS\d|MR\d|CW91|C91\d|MX[678]\d|FPR1\d{3})/i.test(pn);
  return !isStandardCampusAccess && avgUnitPriceUsd >= 4500;
}

/**
 * Extrae Part Numbers Cisco/Meraki reales y sus cantidades explícitas desde textos libres
 * (Forecast `detalleProductos`, notas BO), rechazando IDs de Estimate, Deal, PO, SO o números planos
 * y sin inventar jamás SKUs alternativos ni cantidades fijas falsas.
 */
export function extractSkusAndQuantitiesFromText(
  text?: string | null
): Array<{ partNumber: string; qty: number }> {
  if (!text || typeof text !== 'string') return [];

  const results = new Map<string, number>();
  const segments = text.split(/[,;\n\r|]+/);

  const isRejectedNonSkuToken = (token: string): boolean => {
    if (!token || token.length < 3) return true;
    if (/^\d+([-/.]\d+)*$/.test(token)) return true; // Solo dígitos o fechas
    if (/^(ORD|CMG|PO|SO|OC|DEAL|XCL[N]?|PP|BO|EST|QUOTE|CASE|SR|REF|WR|TRACK)[-_A-Z0-9]*$/i.test(token)) {
      return true;
    }
    if (/^[A-Z]{2}\d{7,10}[A-Z]{2}$/i.test(token)) {
      return true; // Cisco Estimate ID (ej. PK169990070MV)
    }
    return false;
  };

  const isLikelyCiscoSku = (token: string): boolean => {
    if (isRejectedNonSkuToken(token)) return false;
    const clean = token.replace(/=$/, '');
    if (/^(MX\d{2,3}W?|MR\d{2}[A-Z0-9]*|MS\d{3}[A-Z0-9]*|MG\d{2}[A-Z0-9]*|Z[34]C?|C9[46]\d{2}R)$/i.test(clean)) {
      return true;
    }
    // Requiere guion y combinación letra+dígito (o prefijo Cisco oficial) para evitar palabras comunes
    return (
      clean.includes('-') &&
      /[A-Z]/.test(clean) &&
      (/\d/.test(clean) || /^(GLC|CAB|CON|LIC|PWR|STACK|AIR)-/i.test(clean)) &&
      clean.length >= 5
    );
  };

  for (const rawSeg of segments) {
    const seg = rawSeg.trim().toUpperCase();
    if (!seg) continue;

    // Formato "<qty> <SKU>" o "<qty>x <SKU>"
    const qtyPrefixMatch = seg.match(/^(\d{1,4})(?:\s+|\s*[X×*]\s*)([A-Z][A-Z0-9+/=-]{2,})$/);
    if (qtyPrefixMatch) {
      const qty = Number(qtyPrefixMatch[1]);
      const sku = qtyPrefixMatch[2];
      if (Number.isFinite(qty) && qty > 0 && isLikelyCiscoSku(sku)) {
        results.set(sku, (results.get(sku) || 0) + qty);
        continue;
      }
    }

    // Buscar tokens individuales en caso de venir separados por espacios
    const tokens = seg.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i].replace(/^[([]|[)\].:]+$/g, '');
      if (isLikelyCiscoSku(tok)) {
        const prev = i > 0 ? tokens[i - 1] : '';
        const prevQtyMatch = prev.match(/^(\d{1,4})[X×*]?$/);
        const qty = prevQtyMatch ? Number(prevQtyMatch[1]) : 1;
        results.set(tok, (results.get(tok) || 0) + (Number.isFinite(qty) && qty > 0 ? qty : 1));
      }
    }
  }

  return Array.from(results.entries()).map(([partNumber, qty]) => ({ partNumber, qty }));
}

const SEED_BO_ORDER_IDS = new Set([
  'BO-OC99102-OE169047114NP',
  'BO-OC4412-UE169044537CM',
  'BO-OC1109-OE168772091KL',
]);

const sessionMissingDetailKeys = new Map<string, number>();
const DEMAND_DETAIL_RETRY_MS = 60_000;
registerProjectScopedCleanup(() => {
  sessionMissingDetailKeys.clear();
});

/**
 * Calculates stock recommendation for Bodega E1 Santiago based on real sales vs quoted demand.
 * Incorporates EOL protection, Core/Data Center Back-to-Back rules, and confirmed sales velocity checks.
 */
export function computeStockRecommendation(
  partNumber: string,
  category: SkuCategory,
  realSoldUnits: number,
  quotedUnits: number,
  totalDemandUnits: number,
  avgUnitPriceUsd: number,
  ordersCount: number = 1,
  effectiveQuotedUnits?: number,
  isMegadealOutlier?: boolean,
  robustMetrics?: RobustStockMetrics
): StockRecommendation {
  const effectiveUnitPrice =
    robustMetrics?.medianUnitPriceUsd && robustMetrics.medianUnitPriceUsd > 0
      ? robustMetrics.medianUnitPriceUsd
      : avgUnitPriceUsd;
  const avgCostUsd = Math.round(effectiveUnitPrice * 0.88); // Costo aproximado base

  // Exclusión estricta: Licencias, Servicios e Ítems clasificados como Accesorios
  // Las sugerencias para Bodega E1 Santiago se concentran exclusivamente en Equipos Principales (Switches, APs, Routers, Firewalls)
  if (category === 'license' || category === 'service' || category === 'accessory') {
    const isDigital = category === 'license' || category === 'service';
    return {
      priority: 'NOT_APPLICABLE',
      priorityLabel: isDigital ? 'No Aplica Bodega (Digital)' : 'No Aplica Stock Principal (Accesorio)',
      suggestedUnits: 0,
      rationale: isDigital
        ? 'Suscripción o servicio digital (Bodega ED). Se provisiona electrónicamente en Cisco CCW sin requerir espacio físico ni flete.'
        : 'Accesorio o componente. El plan de inventario para Bodega E1 Santiago se focaliza exclusivamente en Equipos Principales (Switches, Routers, APs y Firewalls).',
      estimatedUnitCostUsd: 0,
      estimatedTotalInvestmentUsd: 0,
      targetBodega: isDigital ? 'ED' : 'E1',
    };
  }

  // 0. REGLA EOL / LEGACY: Nunca sugerir compra de stock en Bodega E1 para equipos discontinuados/reemplazados
  if (isLegacyOrEolStockSku(partNumber)) {
    return {
      priority: 'MADE_TO_ORDER',
      priorityLabel: 'Modelo Legacy / EOL (No Stockear)',
      suggestedUnits: 0,
      rationale: `${partNumber} corresponde a una familia End-of-Sale / Legacy. Gestionar solo bajo pedido puntual o migrar cotizaciones a su reemplazo vigente (ej. Catalyst 1200/1300/9200L/MS130/CW91xx) antes de invertir en Bodega E1.`,
      estimatedUnitCostUsd: avgCostUsd,
      estimatedTotalInvestmentUsd: 0,
      targetBodega: 'E1',
    };
  }

  const effectiveQuoted = typeof effectiveQuotedUnits === 'number'
    ? effectiveQuotedUnits
    : dampQuotationQuantity(quotedUnits, 8);

  const isOutlier = typeof isMegadealOutlier === 'boolean'
    ? isMegadealOutlier
    : (ordersCount <= 2 && quotedUnits >= 20 && realSoldUnits === 0);

  const isProjectOnly = isProjectOnlyBackToBackSku(partNumber, effectiveUnitPrice);

  // 1. REGLA DE PROTECCIÓN DE MEGADISPAROS, DATA CENTER / CORE Y COTIZACIONES SIN VENTAS CONFIRMADAS:
  // En Cisco Intcomex Santiago NO se inmoviliza capital en Bodega E1 para equipos con 0 ventas reales
  // ni para equipamiento Core / Data Center / CTO (-CFG) / Alto Ticket sin rotación sostenida.
  if (isOutlier || (isProjectOnly && (realSoldUnits < 6 || ordersCount < 3))) {
    return {
      priority: 'MADE_TO_ORDER',
      priorityLabel: quotedUnits >= 10 || isProjectOnly ? 'Proyecto Especial (Bajo Pedido)' : 'Bajo Pedido (Back-to-Back)',
      suggestedUnits: 0,
      rationale: isProjectOnly
        ? `Equipo Core / Data Center o alto ticket (${quotedUnits} cotizadas, ${realSoldUnits} vendidas). Gestionar Back-to-Back directo de fábrica (DSA) sin inmovilizar stock en Bodega E1.`
        : `Demanda concentrada o puntual (${totalDemandUnits} unds en ${ordersCount} transacción${ordersCount > 1 ? 'es' : ''}). Gestionar Back-to-Back directo de fábrica.`,
      estimatedUnitCostUsd: avgCostUsd,
      estimatedTotalInvestmentUsd: 0,
      targetBodega: 'E1',
    };
  }

  if (realSoldUnits === 0) {
    return {
      priority: 'MADE_TO_ORDER',
      priorityLabel: 'Bajo Pedido (Sin Venta Confirmada)',
      suggestedUnits: 0,
      rationale: `Solo registra demanda cotizada (${quotedUnits} unds, Hit Rate 0%). Requiere al menos 1 orden confirmada (SO/Adjudicado) antes de sugerir reposición en Bodega E1.`,
      estimatedUnitCostUsd: avgCostUsd,
      estimatedTotalInvestmentUsd: 0,
      targetBodega: 'E1',
    };
  }

  // Modo robusto anti-inflación (usado por generateDemandIntelligenceReport):
  // Exige recurrencia real entre deals/partners (N_eff >= 2.0) y calcula velocidad mensual winsorizada
  // con topes diferenciados por familia para eliminar la meseta artificial de "Pedir 20 u.".
  if (robustMetrics) {
    const family = robustMetrics.family || detectSkuFamily(partNumber).family;
    const famWinsorCap = getFamilyWinsorCap(family);
    const famStockCap = getFamilyStockCap(family);
    const wSold = Math.max(0, robustMetrics.winsorizedSoldUnits ?? Math.min(realSoldUnits, famWinsorCap * Math.max(1, ordersCount)));
    const wQuoted = Math.max(0, robustMetrics.winsorizedQuotedUnits ?? effectiveQuoted);
    const effN = Math.max(0, robustMetrics.effectiveOrders ?? ordersCount);
    const distinctDeals = robustMetrics.distinctDeals ?? ordersCount;
    const distinctPartners = robustMetrics.distinctPartners ?? 0;
    const partnerGateOk = distinctPartners >= 2;
    const elapsedMonths = Math.max(1, robustMetrics.elapsedMonths ?? 3);

    if (distinctDeals < 3 || effN < 2.0 || !partnerGateOk) {
      return {
        priority: 'MADE_TO_ORDER',
        priorityLabel: realSoldUnits >= 15 || quotedUnits >= 15 ? 'Proyecto Especial (Bajo Pedido)' : 'Bajo Pedido (Baja Recurrencia)',
        suggestedUnits: 0,
        rationale: `Demanda concentrada (${distinctDeals} deal${distinctDeals === 1 ? '' : 's'}, ${distinctPartners || 1} partner${distinctPartners === 1 ? '' : 's'}, N_eff=${effN.toFixed(2)}). Para stock E1 se exige >= 3 deals, >= 2 partners y N_eff >= 2.0. Gestionar Back-to-Back.`,
        estimatedUnitCostUsd: avgCostUsd,
        estimatedTotalInvestmentUsd: 0,
        targetBodega: 'E1',
      };
    }

    const diversityFactor = effN / (effN + 1);
    const monthlyVelocity = (wSold + Math.min(wQuoted, wSold * 2 + famWinsorCap) * 0.25) / elapsedMonths;

    if (wSold >= 6) {
      const suggested = Math.min(
        famStockCap,
        Math.max(3, Math.round(monthlyVelocity * 1.5 * diversityFactor))
      );
      return {
        priority: 'CRITICAL_STOCK',
        priorityLabel: 'Alta Prioridad (Stock Crítico)',
        suggestedUnits: suggested,
        rationale: `Alta rotación recurrente (${distinctDeals} deals, ${distinctPartners || 'n/d'} partners, N_eff=${effN.toFixed(2)}, vel. ${monthlyVelocity.toFixed(1)} u/mes acotada). Mantener stock en Bodega E1 asegura entrega 24-48h sin riesgo de mega-proyectos aislados.`,
        estimatedUnitCostUsd: avgCostUsd,
        estimatedTotalInvestmentUsd: suggested * avgCostUsd,
        targetBodega: 'E1',
      };
    }

    if (wSold >= 2) {
      const oppCap = Math.max(3, Math.round(famStockCap * 0.6));
      const suggested = Math.min(
        oppCap,
        Math.max(2, Math.round(monthlyVelocity * 1.0 * diversityFactor))
      );
      return {
        priority: 'GROWTH_OPPORTUNITY',
        priorityLabel: 'Oportunidad de Stock',
        suggestedUnits: suggested,
        rationale: `Venta recurrente confirmada (${distinctDeals} deals, ${distinctPartners || 'n/d'} partners, N_eff=${effN.toFixed(2)}). Stock preventivo acotado en Bodega E1.`,
        estimatedUnitCostUsd: avgCostUsd,
        estimatedTotalInvestmentUsd: suggested * avgCostUsd,
        targetBodega: 'E1',
      };
    }

    return {
      priority: 'MADE_TO_ORDER',
      priorityLabel: 'Bajo Pedido (Back-to-Back)',
      suggestedUnits: 0,
      rationale: 'Volumen vendido acotado insuficiente para inmovilizar capital en Bodega E1. Adquirir bajo orden de compra confirmada.',
      estimatedUnitCostUsd: avgCostUsd,
      estimatedTotalInvestmentUsd: 0,
      targetBodega: 'E1',
    };
  }

  // 2. STOCK CRÍTICO (ALTA ROTACIÓN - Compatibilidad para llamadas directas sin métricas robustas):
  const isHighTurnover =
    realSoldUnits >= 6 ||
    (realSoldUnits >= 3 && ordersCount >= 2 && effectiveQuoted >= 6);

  if (isHighTurnover) {
    const suggested = Math.min(
      20,
      Math.max(4, Math.round(realSoldUnits * 0.70 + Math.min(effectiveQuoted, 12) * 0.15))
    );
    return {
      priority: 'CRITICAL_STOCK',
      priorityLabel: 'Alta Prioridad (Stock Crítico)',
      suggestedUnits: suggested,
      rationale: 'Alta rotación confirmada con SOs reales y cotizaciones recurrentes. Mantener stock en Bodega E1 Santiago permite cerrar negocios inmediatos con entrega 24-48h.',
      estimatedUnitCostUsd: avgCostUsd,
      estimatedTotalInvestmentUsd: suggested * avgCostUsd,
      targetBodega: 'E1',
    };
  }

  // 3. OPORTUNIDAD DE STOCK (DEMANDA MODERADA CON VENTA REAL):
  const isGrowthOpportunity =
    realSoldUnits >= 2 ||
    (realSoldUnits >= 1 && ordersCount >= 2 && effectiveQuoted >= 5);

  if (isGrowthOpportunity) {
    const suggested = Math.min(
      8,
      Math.max(2, Math.round(realSoldUnits * 0.40 + Math.min(effectiveQuoted, 8) * 0.20))
    );
    return {
      priority: 'GROWTH_OPPORTUNITY',
      priorityLabel: 'Oportunidad de Stock',
      suggestedUnits: suggested,
      rationale: 'Venta confirmada + demanda recurrente en cotizaciones. Stock preventivo recomendado en Bodega E1 para acortar Lead Time.',
      estimatedUnitCostUsd: avgCostUsd,
      estimatedTotalInvestmentUsd: suggested * avgCostUsd,
      targetBodega: 'E1',
    };
  }

  // 4. BAJO PEDIDO (BACK-TO-BACK):
  return {
    priority: 'MADE_TO_ORDER',
    priorityLabel: 'Bajo Pedido (Back-to-Back)',
    suggestedUnits: 0,
    rationale: 'Equipo de baja rotación o configuración a medida. Adquirir a fábrica bajo orden de compra confirmada del cliente.',
    estimatedUnitCostUsd: avgCostUsd,
    estimatedTotalInvestmentUsd: 0,
    targetBodega: 'E1',
  };
}

/**
 * Main Aggregator: Cross-examines all 5 modules and produces the complete Demand Intelligence summary.
 */
function normalizePartnerCanonicalKey(raw?: string | null): string {
  const formatted = formatPartnerName(raw || '');
  return formatted ? formatted.toLowerCase() : '';
}

function parseRecordTimestampMs(rawDate: unknown): number | null {
  if (!rawDate) return null;
  const parsed = parseDateBySource(rawDate);
  if (!parsed.isValid || !parsed.iso) return null;
  const ms = Date.parse(parsed.iso);
  return Number.isFinite(ms) ? ms : null;
}

function extractSafeMonthKey(rawDate: unknown): string {
  if (!rawDate) return '';
  return extractYearMonth(rawDate);
}

function isWithinTimeWindow(
  tsMs: number | null,
  timeWindow: DemandTimeWindow,
  nowMs: number
): boolean {
  if (timeWindow === 'all') return true;
  if (tsMs === null) return false;
  const days = timeWindow === '90d' ? 90 : timeWindow === '180d' ? 180 : 365;
  return tsMs >= nowMs - days * 86_400_000;
}

function isRealDealIdentifier(raw?: string): boolean {
  const norm = (raw || '').trim().toUpperCase();
  if (!norm) return false;
  return !/^(?:NA|N\/A|-|API-CCW|DEAL-N\/A|SIN DEAL|PENDIENTE)$/.test(norm);
}

export interface DemandReportOptions {
  retryFailedDetails?: boolean;
  timeWindow?: DemandTimeWindow;
  nowMs?: number;
}

export async function generateDemandIntelligenceReport(
  currentUser?: AccessUserLike | null,
  options?: DemandReportOptions
): Promise<DemandIntelligenceSummary> {
  const timeWindow: DemandTimeWindow = options?.timeWindow || 'all';
  const nowMs = options?.nowMs ?? Date.now();
  const recent90CutoffMs = nowMs - 90 * 86_400_000;
  const prev90CutoffMs = nowMs - 180 * 86_400_000;

  const [boOrders, forecastRecords, pipelineDeals, ccwrQuotes] = await Promise.all([
    getBoTrackings().catch(() => []),
    getForecastRecords().catch(() => []),
    getPipelineDeals().catch(() => []),
    getCcwrQuoteHistory().catch(() => []),
    hydrateEstimatesMirrorFromIdb().catch(() => {}),
    hydrateEstimateVersionsVaultFromIdb().catch(() => {}),
  ]);

  let rawEstimatesList = getEstimatesMirrorSnapshot();
  const isOnlineWithDb = !isAppOffline() && Boolean(getFirestoreInstance().isReady);
  if (rawEstimatesList.length === 0 && isOnlineWithDb) {
    await getCloudEstimates(1500).catch(() => null);
    rawEstimatesList = getEstimatesMirrorSnapshot();
  }

  const estimatesList = rawEstimatesList.filter(
    (est) =>
      canUserAccessEstimate(est as any, currentUser) &&
      est.lifecycleState !== 'ARCHIVED' &&
      est.lifecycleState !== 'PENDING_DELETE' &&
      isValidProcessedEstimateRecord(est)
  );

  // Keyed map for dual-metric SKU demand aggregation (Crossed + Quotes-Only)
  type MonthlyBucketAcc = {
    quotedRaw: number;
    quotedWinsorized: number;
    soldRaw: number;
    soldWinsorized: number;
  };
  type SkuAcc = {
    partNumber: string;
    description: string;
    category: SkuCategory;
    family: string;
    winsorCap: number;
    realSoldUnits: number;
    realSoldUsd: number;
    quotedUnits: number;
    quotedUsd: number;
    dampedQuotedUnits: number;
    hasOutlierQuantities: boolean;
    ordersSet: Set<string>;
    dealsSet: Set<string>;
    partnersSet: Set<string>;
    estimateUnitPrices: number[];
    fallbackUnitPrices: number[];
    // Per-(partner+deal/order) group accumulators for exact HHI/N_eff & winsorization
    groupQtyMap: Map<string, number>;
    groupSoldQtyMap: Map<string, number>;
    groupQuotedQtyMap: Map<string, number>;
    // Measurement 1: Quotes-Only (Estimates exclusively; CCW-R only for non-hardware)
    quoteOnlyRawUnits: number;
    quoteOnlyRawUsd: number;
    quoteOnlyGroupQtyMap: Map<string, number>;
    quoteOnlyPartnersSet: Set<string>;
    quoteOnlyRecent90: number;
    quoteOnlyPrev90: number;
    // Time series & momentum
    recent90WinsorTotal: number;
    prev90WinsorTotal: number;
    monthlyBuckets: Map<string, MonthlyBucketAcc>;
  };

  const skuMap = new Map<string, SkuAcc>();
  const globalMonthlyBuckets = new Map<string, MonthlyBucketAcc>();
  let minObservedTsMs = Infinity;
  let maxObservedTsMs = -Infinity;

  const trackObservedTs = (tsMs: number | null) => {
    if (tsMs === null || !Number.isFinite(tsMs)) return;
    if (tsMs < minObservedTsMs) minObservedTsMs = tsMs;
    if (tsMs > maxObservedTsMs) maxObservedTsMs = tsMs;
  };

  const addMonthlyPoint = (
    target: Map<string, MonthlyBucketAcc>,
    monthKey: string,
    delta: Partial<MonthlyBucketAcc>
  ) => {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    let bucket = target.get(monthKey);
    if (!bucket) {
      bucket = { quotedRaw: 0, quotedWinsorized: 0, soldRaw: 0, soldWinsorized: 0 };
      target.set(monthKey, bucket);
    }
    bucket.quotedRaw += delta.quotedRaw || 0;
    bucket.quotedWinsorized += delta.quotedWinsorized || 0;
    bucket.soldRaw += delta.soldRaw || 0;
    bucket.soldWinsorized += delta.soldWinsorized || 0;
  };

  const getOrCreateEntry = (
    pnRaw: string,
    descRaw: string = '',
    isIntangible: boolean = false
  ): SkuAcc | null => {
    const pn = pnRaw.trim().toUpperCase();
    if (!pn || pn === 'N/A' || pn === '-' || pn === 'PENDIENTE') return null;

    let entry = skuMap.get(pn);
    if (!entry) {
      const { family, category } = detectSkuFamily(pn, descRaw, isIntangible);
      entry = {
        partNumber: pn,
        description: descRaw || pn,
        category,
        family,
        winsorCap: getFamilyWinsorCap(family),
        realSoldUnits: 0,
        realSoldUsd: 0,
        quotedUnits: 0,
        quotedUsd: 0,
        dampedQuotedUnits: 0,
        hasOutlierQuantities: false,
        ordersSet: new Set<string>(),
        dealsSet: new Set<string>(),
        partnersSet: new Set<string>(),
        estimateUnitPrices: [],
        fallbackUnitPrices: [],
        groupQtyMap: new Map<string, number>(),
        groupSoldQtyMap: new Map<string, number>(),
        groupQuotedQtyMap: new Map<string, number>(),
        quoteOnlyRawUnits: 0,
        quoteOnlyRawUsd: 0,
        quoteOnlyGroupQtyMap: new Map<string, number>(),
        quoteOnlyPartnersSet: new Set<string>(),
        quoteOnlyRecent90: 0,
        quoteOnlyPrev90: 0,
        recent90WinsorTotal: 0,
        prev90WinsorTotal: 0,
        monthlyBuckets: new Map<string, MonthlyBucketAcc>(),
      };
      skuMap.set(pn, entry);
    } else if (descRaw && (!entry.description || entry.description === entry.partNumber)) {
      entry.description = descRaw;
    }
    return entry;
  };

  const recordGroupContribution = (
    entry: SkuAcc,
    groupKey: string,
    partnerKey: string,
    soldQty: number,
    quotedQty: number,
    tsMs: number | null,
    monthKey: string
  ) => {
    const cap = entry.winsorCap;
    const prevSold = entry.groupSoldQtyMap.get(groupKey) || 0;
    const prevQuoted = entry.groupQuotedQtyMap.get(groupKey) || 0;
    const prevWinsorSold = Math.min(prevSold, cap);
    const prevWinsorQuoted = Math.min(prevQuoted, Math.max(0, cap - prevWinsorSold));

    entry.dealsSet.add(groupKey);
    if (partnerKey) entry.partnersSet.add(partnerKey);
    const nextSold = soldQty > 0 ? prevSold + soldQty : prevSold;
    const nextQuoted = quotedQty > 0 ? prevQuoted + quotedQty : prevQuoted;
    if (soldQty > 0) {
      entry.groupSoldQtyMap.set(groupKey, nextSold);
    }
    if (quotedQty > 0) {
      entry.groupQuotedQtyMap.set(groupKey, nextQuoted);
    }
    const totalDelta = soldQty + quotedQty;
    if (totalDelta > 0) {
      entry.groupQtyMap.set(groupKey, (entry.groupQtyMap.get(groupKey) || 0) + totalDelta);
    }

    // Incremento neto winsorizado a nivel de grupo (impide que múltiples líneas del mismo deal/mes superen `cap`)
    const nextWinsorSold = Math.min(nextSold, cap);
    const nextWinsorQuoted = Math.min(nextQuoted, Math.max(0, cap - nextWinsorSold));
    const deltaWinsorSold = Math.max(0, nextWinsorSold - prevWinsorSold);
    const deltaWinsorQuoted = Math.max(0, nextWinsorQuoted - prevWinsorQuoted);

    if (tsMs !== null) {
      if (tsMs >= recent90CutoffMs) {
        entry.recent90WinsorTotal += deltaWinsorSold + deltaWinsorQuoted;
      } else if (tsMs >= prev90CutoffMs) {
        entry.prev90WinsorTotal += deltaWinsorSold + deltaWinsorQuoted;
      }
    }
    if (monthKey) {
      addMonthlyPoint(entry.monthlyBuckets, monthKey, {
        quotedRaw: quotedQty,
        quotedWinsorized: deltaWinsorQuoted,
        soldRaw: soldQty,
        soldWinsorized: deltaWinsorSold,
      });
      if (entry.category === 'hardware') {
        addMonthlyPoint(globalMonthlyBuckets, monthKey, {
          quotedRaw: quotedQty,
          quotedWinsorized: deltaWinsorQuoted,
          soldRaw: soldQty,
          soldWinsorized: deltaWinsorSold,
        });
      }
    }
  };

  // 1. Process Estimates History (Detailed BOM Line Items)
  const normalizeEstimateId = (value?: string) => {
    const id = (value || '').trim().toUpperCase();
    return /^(?:NA|N\/A|-)$/.test(id) ? '' : id;
  };
  const estimatesWithDetails = new Set<string>();
  const consumedBoIds = new Set<string>();

  // Deduplicar estimates por commercialId conservando la revisión más reciente
  const latestEstimatesMap = new Map<string, (typeof estimatesList)[number]>();
  for (const est of estimatesList) {
    const estTs =
      parseRecordTimestampMs(est.headerInfo?.date) ??
      parseRecordTimestampMs(est.createdAt) ??
      parseRecordTimestampMs(est.updatedAt);
    if (!isWithinTimeWindow(estTs, timeWindow, nowMs)) continue;

    const cId = normalizeEstimateId(est.estimateId || '');
    const key = cId || est.id || '';
    const prev = latestEstimatesMap.get(key);
    if (!prev) {
      latestEstimatesMap.set(key, est);
    } else {
      const prevVer = prev.activeVersion ?? 0;
      const curVer = est.activeVersion ?? 0;
      const prevTs = String(prev.updatedAt || prev.createdAt || '');
      const curTs = String(est.updatedAt || est.createdAt || '');
      if (curVer > prevVer || (curVer === prevVer && curTs > prevTs)) {
        latestEstimatesMap.set(key, est);
      }
    }
  }

  // Deduplicación adicional para Medición 1 (Solo Cotizaciones):
  // Si el mismo partner+dealId tiene múltiples Estimates distintos (re-cotizaciones),
  // conservar el más reciente para no inflar frecuencia ni volumen de cotizaciones.
  const latestQuoteOnlyEstKeys = new Set<string>();
  const bestQuoteByPartnerDeal = new Map<string, { mapKey: string; ver: number; ts: string }>();
  for (const [mapKey, est] of latestEstimatesMap.entries()) {
    const partnerKey = normalizePartnerCanonicalKey(est.partnerName || est.headerInfo?.companyName);
    const dealNorm = isRealDealIdentifier(est.dealId) ? normalizeEstimateId(est.dealId) : '';
    const groupKey = dealNorm ? `PD:${partnerKey || 'anon'}:${dealNorm}` : `EST:${mapKey}`;
    const ver = est.activeVersion ?? 0;
    const ts = String(est.updatedAt || est.createdAt || '');
    const existing = bestQuoteByPartnerDeal.get(groupKey);
    if (!existing || ts > existing.ts || (ts === existing.ts && ver > existing.ver)) {
      bestQuoteByPartnerDeal.set(groupKey, { mapKey, ver, ts });
    }
  }
  for (const v of bestQuoteByPartnerDeal.values()) latestQuoteOnlyEstKeys.add(v.mapKey);

  const estimateKeysByDeal = new Map<string, string[]>();
  for (const [key, estimate] of latestEstimatesMap) {
    const deal = normalizeEstimateId(estimate.dealId);
    if (!deal || deal === 'API-CCW' || deal === 'DEAL-N/A') continue;
    const keys = estimateKeysByDeal.get(deal) ?? [];
    keys.push(key);
    estimateKeysByDeal.set(deal, keys);
  }
  const ordersByEstimate = new Map<string, BoOrderTrackingRecord[]>();
  for (const order of boOrders) {
    if (SEED_BO_ORDER_IDS.has(order.id) || !hasConfirmedBoSalesOrder(order)) continue;
    const estimateId = normalizeEstimateId(order.estimateId);
    const dealKeys = order.estimateVersionTag === 'DSV' && order.orderedLines?.length
      ? estimateKeysByDeal.get(normalizeEstimateId(order.dealId)) : undefined;
    const key = latestEstimatesMap.has(estimateId) ? estimateId : dealKeys?.length === 1 ? dealKeys[0] : undefined;
    if (!key) continue;
    const orders = ordersByEstimate.get(key) ?? [];
    orders.push(order);
    ordersByEstimate.set(key, orders);
  }

  // Resolver ítems de cada Estimate (desde caché root, versionsVault o subcolecciones/bloques en Firestore)
  const resolvedItemsByEstimateKey = new Map<string, (typeof estimatesList)[number]['items']>();
  const missingDetailCandidates: Array<{
    mapKey: string;
    docId: string;
    versionTag: string;
    est: (typeof estimatesList)[number];
    priorityScore: number;
    lastAttempt: number;
  }> = [];

  for (const [mapKey, est] of latestEstimatesMap.entries()) {
    if (!est.detailManifest && est.items?.length && hasCompleteEstimateDetail(est)) {
      resolvedItemsByEstimateKey.set(mapKey, est.items);
      continue;
    }

    const docId =
      est.id && est.id.startsWith('est_')
        ? est.id
        : buildEstimateDocId(est.estimateId, est.dealId, est.originalFileName);
    const activeVerNum = est.activeVersion ?? 1;
    const activeTag = est.activeVersionTag || (activeVerNum === 0 ? 'v0_RAW' : `v${activeVerNum}`);

    const vaultDetail = getLocalEstimateVersionDetail(docId, activeTag);

    if (vaultDetail?.items.length && hasCompleteEstimateDetail(vaultDetail) &&
        (!est.detailManifest || vaultDetail.detailGeneration === est.detailManifest.generation)) {
      resolvedItemsByEstimateKey.set(mapKey, vaultDetail.items);
      continue;
    }

    const expectedCount = Number(est.itemsCount || 0);
    const hasBlocks = Boolean((est as { detailManifest?: unknown }).detailManifest);
    const detailCacheKey = `${docId}@${activeTag}@${est.detailManifest?.generation || ''}`;
    const lastAttempt = sessionMissingDetailKeys.get(detailCacheKey) ?? 0;
    if (isOnlineWithDb && (expectedCount > 0 || hasBlocks) &&
        (options?.retryFailedDetails || Date.now() - lastAttempt >= DEMAND_DETAIL_RETRY_MS)) {
      const isBoLinked = ordersByEstimate.has(mapKey);
      const ts = Date.parse(String(est.updatedAt || est.createdAt || '')) || 0;
      missingDetailCandidates.push({
        mapKey,
        docId,
        versionTag: activeTag,
        est,
        priorityScore: (isBoLinked ? 1e15 : 0) + ts,
        lastAttempt,
      });
    }
  }

  if (missingDetailCandidates.length > 0) {
    missingDetailCandidates.sort((a, b) => a.lastAttempt - b.lastAttempt || b.priorityScore - a.priorityScore);
    const batchTargets = missingDetailCandidates.slice(0, 60);

    for (let i = 0; i < batchTargets.length; i += 6) {
      const slice = batchTargets.slice(i, i + 6);
      await Promise.allSettled(
        slice.map(async (target) => {
          const detailCacheKey = `${target.docId}@${target.versionTag}@${target.est.detailManifest?.generation || ''}`;
          const loaded = await loadEstimateVersionDetail(target.docId, target.versionTag).catch(() => null);
          const generation = target.est.detailManifest?.generation;
          if (loaded?.success && loaded.data?.items.length &&
              (!generation || loaded.data.detailGeneration === generation)) {
            resolvedItemsByEstimateKey.set(target.mapKey, loaded.data.items);
            sessionMissingDetailKeys.delete(detailCacheKey);
          } else {
            sessionMissingDetailKeys.set(detailCacheKey, Date.now());
          }
        })
      );
    }

  }

  let estimatesAnalyzedCount = 0;
  let estimatesMissingDetailCount = 0;

  for (const [mapKey, est] of latestEstimatesMap.entries()) {
    const commercialId = normalizeEstimateId(est.estimateId || '');
    const estId = commercialId || est.id || '';
    const estPartnerKey = normalizePartnerCanonicalKey(est.partnerName || est.headerInfo?.companyName);
    const estDealNorm = isRealDealIdentifier(est.dealId) ? normalizeEstimateId(est.dealId) : '';
    const estGroupKey = estDealNorm ? `PD:${estPartnerKey || 'anon'}:${estDealNorm}` : `EST:${estId}`;
    const estRawDate = est.headerInfo?.date || est.createdAt || est.updatedAt;
    const estTsMs = parseRecordTimestampMs(estRawDate);
    const estMonthKey = extractSafeMonthKey(estRawDate);
    const isLatestForQuoteOnly = latestQuoteOnlyEstKeys.has(mapKey);
    const confirmedOrders = ordersByEstimate.get(mapKey) ?? [];
    const estItems = resolvedItemsByEstimateKey.get(mapKey) || [];

    if (estItems.length === 0) {
      if (est.detailManifest || (est.itemsCount ?? 0) > 0) {
        estimatesMissingDetailCount += 1;
      }
      continue;
    }

    trackObservedTs(estTsMs);
    let contributedAnyItem = false;
    for (const item of estItems) {
      if (!item.partNumber || item.isInfoRow) continue;
      const qty = Number(item.qty ?? 1);
      if (!Number.isFinite(qty) || qty <= 0) continue;

      // FILTRO ESTRICTO DE LÍNEAS HIJAS ("HIJOS") Y ACCESORIOS QUE YA VIENEN DENTRO DEL EQUIPO:
      // Conservar Líneas Madre (1.0, 2.0...), intangibles y chasis principales (aunque vengan en sub-línea de bundle).
      const isMain = isMainLineItem(item.lineNumber);
      const isChassis = isMainHardwareChassisSku(item.partNumber);
      if (!isMain && !item.isIntangible && !isChassis) {
        continue;
      }

      const entry = getOrCreateEntry(item.partNumber, item.description, item.isIntangible);
      if (!entry) continue;

      // Excluir cualquier SKU clasificado como accesorio: solo queremos equipos principales en el ranking
      if (entry.category === 'accessory') {
        continue;
      }

      contributedAnyItem = true;
      const unitPrice = Number(item.precioVentaUnitario ?? item.netCiscoUnit) || 0;
      const extPrice = Number(item.precioVentaExtendido ?? unitPrice * qty) || 0;
      if (commercialId) estimatesWithDetails.add(commercialId);

      entry.ordersSet.add(`EST:${estId}`);
      if (unitPrice > 0) entry.estimateUnitPrices.push(unitPrice);

      // Medición 1: Solo Cotizaciones (incluye también las que se vendieron, sin duplicar re-cotizaciones del mismo partner+deal)
      if (isLatestForQuoteOnly) {
        entry.quoteOnlyRawUnits += qty;
        entry.quoteOnlyRawUsd += extPrice;
        entry.quoteOnlyGroupQtyMap.set(
          estGroupKey,
          (entry.quoteOnlyGroupQtyMap.get(estGroupKey) || 0) + qty
        );
        if (estPartnerKey) entry.quoteOnlyPartnersSet.add(estPartnerKey);
        if (estTsMs !== null) {
          if (estTsMs >= recent90CutoffMs) entry.quoteOnlyRecent90 += Math.min(qty, entry.winsorCap);
          else if (estTsMs >= prev90CutoffMs) entry.quoteOnlyPrev90 += Math.min(qty, entry.winsorCap);
        }
      }

      const lineKey = normalizeEstimateId(item.lineNumber).replace(/^(\d+)$/, '$1.0');
      const partNumber = normalizeBasePartNumber(item.partNumber).toUpperCase();
      const quantitiesBySo = new Map<string, { quantity: number; specificity: number }>();
      for (const order of confirmedOrders) {
        const soKey = order.ciscoSoNumber!.trim().toUpperCase();
        const orderBlock = order.estimateMotherLine;
        const ordered = order.orderedLines;
        const specificity = ordered?.length ? 2 : orderBlock ? 1 : 0;
        const quantity = ordered?.length
          ? ordered.reduce((sum, line) => sum + (normalizeBasePartNumber(line.partNumber).toUpperCase() === partNumber &&
            normalizeEstimateId(line.lineNumber).replace(/^(\d+)$/, '$1.0') === lineKey &&
            Number.isFinite(line.quantity) && line.quantity > 0 ? line.quantity : 0), 0)
          : orderBlock ? (getMotherLineKey(orderBlock) === getMotherLineKey(lineKey) ? qty : 0)
          : order.estimateVersionTag === 'DSV' ? 0 : qty;
        const previous = quantitiesBySo.get(soKey);
        if (!previous || specificity > previous.specificity ||
            (specificity === previous.specificity && quantity > previous.quantity)) {
          quantitiesBySo.set(soKey, { quantity, specificity });
        }
      }
      const soldQty = Math.min(qty, [...quantitiesBySo.values()].reduce((sum, sale) => sum + sale.quantity, 0));
      const soldUsd = roundQuoteAmount(extPrice * soldQty / qty);
      entry.realSoldUnits += soldQty;
      entry.realSoldUsd += soldUsd;
      // En Medición 2 (cruce), solo acumular remanente cotizado de la última cotización vigente del partner+deal
      // (evita que re-cotizaciones obsoletas del mismo deal dupliquen unidades cotizadas sin SO).
      const remainingQty = isLatestForQuoteOnly ? qty - soldQty : 0;
      if (remainingQty > 0) {
        entry.quotedUnits += remainingQty;
        entry.quotedUsd += extPrice - soldUsd;
        entry.dampedQuotedUnits += dampQuotationQuantity(remainingQty, 8);
        if (remainingQty >= 15) {
          entry.hasOutlierQuantities = true;
        }
      }
      if (soldQty > 0 || remainingQty > 0) {
        recordGroupContribution(entry, estGroupKey, estPartnerKey, soldQty, remainingQty, estTsMs, estMonthKey);
      }
    }
    if (contributedAnyItem) {
      estimatesAnalyzedCount += 1;
      for (const order of confirmedOrders) consumedBoIds.add(order.id);
    }
  }

  const inactiveBoIds = new Set<string>();
  const inactiveSoNumbers = new Set<string>();
  const activeBoIds = new Set<string>();
  const activeBoSoNumbers = new Set<string>();

  // 2. Process Tracking BO Orders (Real confirmed hardware & software)
  for (let boIdx = 0; boIdx < boOrders.length; boIdx++) {
    const bo = boOrders[boIdx];
    if (bo.id && SEED_BO_ORDER_IDS.has(bo.id)) continue;
    if (isInactiveCiscoOrderStatus(bo.ciscoOrderStatus)) {
      if (bo.id) inactiveBoIds.add(bo.id);
      if (isRealSoNumber(bo.ciscoSoNumber)) inactiveSoNumbers.add(normalizeEstimateId(bo.ciscoSoNumber));
      continue;
    }
    if (consumedBoIds.has(bo.id) || estimatesWithDetails.has(normalizeEstimateId(bo.estimateId))) {
      // Suprimir Forecast vinculado cuando el BO ya está cubierto por un Estimate
      if (bo.id) activeBoIds.add(bo.id);
      if (isRealSoNumber(bo.ciscoSoNumber)) activeBoSoNumbers.add(normalizeEstimateId(bo.ciscoSoNumber));
      continue;
    }
    // Extraer únicamente SKUs Cisco/Meraki reales mencionados en notas BO (sin listas fijas ni C1000 inventados)
    const boNotesText = (bo.notes || []).map((n) => n.comment).join('\n');
    const extractedBoSkus = bo.orderedLines?.length
      ? bo.orderedLines.map((line) => ({ partNumber: line.partNumber, qty: line.quantity }))
      : extractSkusAndQuantitiesFromText(boNotesText);
    if (extractedBoSkus.length === 0) continue;

    // Registrar como BO activo (incluso fuera de ventana) solo cuando efectivamente aporta SKUs
    if (bo.id) activeBoIds.add(bo.id);
    if (isRealSoNumber(bo.ciscoSoNumber)) activeBoSoNumbers.add(normalizeEstimateId(bo.ciscoSoNumber));
    const boRawDate = getEffectiveSoAddedDate(bo) || bo.createdAt || bo.updatedAt;
    const boTsMs = parseRecordTimestampMs(boRawDate);
    if (!isWithinTimeWindow(boTsMs, timeWindow, nowMs)) continue;
    const boMonthKey = extractSafeMonthKey(boRawDate);
    const boId = bo.id || `${bo.clientPoNumber || bo.ciscoSoNumber || 'BO'}-${boIdx}`;
    const boPartnerKey = normalizePartnerCanonicalKey(bo.partnerName);
    const boDealNorm = isRealDealIdentifier(bo.dealId) ? normalizeEstimateId(bo.dealId) : '';
    const boGroupKey = boDealNorm
      ? `PD:${boPartnerKey || 'anon'}:${boDealNorm}`
      : `BO:${bo.ciscoSoNumber || boId}`;
    const isConfirmedSo = hasConfirmedBoSalesOrder(bo);

    trackObservedTs(boTsMs);
    const totalUnitsBo = extractedBoSkus.reduce((acc, s) => acc + s.qty, 0) || 1;
    for (const { partNumber: pn, qty } of extractedBoSkus) {
      const entry = getOrCreateEntry(pn, '', false);
      if (!entry || entry.category === 'accessory') continue;

      const usdAlloc = bo.totalSaleUsd ? Math.round((bo.totalSaleUsd * qty) / totalUnitsBo) : 0;
      entry.ordersSet.add(`BO:${boId}`);
      if (usdAlloc > 0) entry.fallbackUnitPrices.push(Math.round(usdAlloc / qty));
      if (isConfirmedSo) {
        entry.realSoldUnits += qty;
        entry.realSoldUsd += usdAlloc;
        recordGroupContribution(entry, boGroupKey, boPartnerKey, qty, 0, boTsMs, boMonthKey);
      } else {
        entry.quotedUnits += qty;
        entry.quotedUsd += usdAlloc;
        entry.dampedQuotedUnits += dampQuotationQuantity(qty, 8);
        recordGroupContribution(entry, boGroupKey, boPartnerKey, 0, qty, boTsMs, boMonthKey);
      }
    }
  }

  // 3. Process Forecast Records (extrae SKUs reales y cantidades explícitas de detalleProductos)
  for (let fcIdx = 0; fcIdx < forecastRecords.length; fcIdx++) {
    const fc = forecastRecords[fcIdx];
    const fcSoNorm = normalizeEstimateId(fc.so);
    const fcDealNorm = isRealDealIdentifier(fc.deal) ? normalizeEstimateId(fc.deal) : '';
    if (
      inactiveBoIds.has(fc.sourceBoTrackingId || '') ||
      inactiveSoNumbers.has(fcSoNorm) ||
      (fc.sourceBoTrackingId && activeBoIds.has(fc.sourceBoTrackingId)) ||
      (isRealSoNumber(fc.so) && activeBoSoNumbers.has(fcSoNorm))
    ) {
      continue;
    }
    const fcEstId = normalizeEstimateId(fc.sourceEstimateId);
    if (fcEstId && (estimatesWithDetails.has(fcEstId) || ordersByEstimate.has(fcEstId))) continue;
    const fcRawDate = fc.fechaCotizacion || fc.submittedDate || fc.fechaLevantamiento || fc.createdAt || fc.updatedAt;
    const fcTsMs = parseRecordTimestampMs(fcRawDate);
    if (!isWithinTimeWindow(fcTsMs, timeWindow, nowMs)) continue;
    const fcMonthKey = extractSafeMonthKey(fcRawDate);
    const fcId = fc.id || `${fc.deal || 'FC'}-${fcIdx}`;
    const fcPartnerKey = normalizePartnerCanonicalKey(fc.partner);
    const fcGroupKey = fcDealNorm ? `PD:${fcPartnerKey || 'anon'}:${fcDealNorm}` : `FC:${fcId}`;
    const hasSo = isRealSoNumber(fc.so) && normalizeEstimateId(fc.so) !== normalizeEstimateId(fc.deal);
    const isWon =
      hasSo ||
      ['ADJUDICADO', 'FACTURADO', 'CERRADO', 'OK'].includes((fc.observacion || '').toUpperCase().trim());

    const extractedSkus = extractSkusAndQuantitiesFromText(fc.detalleProductos);
    if (extractedSkus.length === 0) continue;

    // Filtrar accesorios para repartir el monto USD del deal solo entre equipos/licencias/servicios principales
    const validEntries = extractedSkus
      .map((item) => {
        const entry = getOrCreateEntry(item.partNumber, '', false);
        return entry && entry.category !== 'accessory' ? { entry, qty: item.qty } : null;
      })
      .filter((x): x is { entry: SkuAcc; qty: number } => Boolean(x));

    if (validEntries.length === 0) continue;
    trackObservedTs(fcTsMs);
    const totalFcUnits = validEntries.reduce((acc, cur) => acc + cur.qty, 0) || 1;

    for (const { entry, qty } of validEntries) {
      const usdShare = fc.usdIntcomex ? Math.round((fc.usdIntcomex * qty) / totalFcUnits) : 0;
      entry.ordersSet.add(`FC:${fcId}`);
      if (usdShare > 0 && entry.category === 'hardware') {
        entry.fallbackUnitPrices.push(Math.round(usdShare / qty));
      }
      if (isWon) {
        entry.realSoldUnits += qty;
        entry.realSoldUsd += usdShare;
        recordGroupContribution(entry, fcGroupKey, fcPartnerKey, qty, 0, fcTsMs, fcMonthKey);
      } else {
        entry.quotedUnits += qty;
        entry.quotedUsd += usdShare;
        entry.dampedQuotedUnits += dampQuotationQuantity(qty, 8);
        if (qty >= 15) {
          entry.hasOutlierQuantities = true;
        }
        recordGroupContribution(entry, fcGroupKey, fcPartnerKey, 0, qty, fcTsMs, fcMonthKey);
      }
    }
  }

  // 4. Process CCW-R Quotes (SmartNet & Subscription lines)
  for (let qIdx = 0; qIdx < ccwrQuotes.length; qIdx++) {
    const q = ccwrQuotes[qIdx];
    const qRawDate =
      q.processedAt ||
      (q as { createdAt?: string; updatedAt?: string }).createdAt ||
      q.headerInfo?.quoteDate;
    const qTsMs =
      parseRecordTimestampMs(q.processedAt) ??
      parseRecordTimestampMs((q as { createdAt?: string; updatedAt?: string }).createdAt) ??
      parseRecordTimestampMs(q.headerInfo?.quoteDate);
    if (!isWithinTimeWindow(qTsMs, timeWindow, nowMs)) continue;
    const qMonthKey = extractSafeMonthKey(qRawDate);
    const qId = q.headerInfo?.quoteNumber || `CCWR-${qIdx}`;
    const qPartnerKey = normalizePartnerCanonicalKey(q.headerInfo?.shipToName || q.headerInfo?.endCustomerName);
    const qGroupKey = `CCWR:${qId}`;
    if (Array.isArray(q.items)) {
      for (const item of q.items) {
        if (!item.serviceSku) continue;
        const qty = item.quantity ?? 1;
        if (!Number.isFinite(qty) || qty <= 0) continue;
        const entry = getOrCreateEntry(item.serviceSku, item.serviceLevelDescription || item.productDescription, true);
        if (!entry) continue;

        const price = item.precioVentaExtendido ?? item.extendedNetPrice ?? 0;
        entry.ordersSet.add(qGroupKey);
        entry.quotedUnits += qty;
        entry.quotedUsd += price;
        entry.dampedQuotedUnits += dampQuotationQuantity(qty, 8);
        if (qty >= 15) entry.hasOutlierQuantities = true;
        if (price > 0) entry.estimateUnitPrices.push(Math.round(price / qty));
        // Medición 1 para licencias/servicios CCW-R
        if (entry.category !== 'hardware') {
          entry.quoteOnlyRawUnits += qty;
          entry.quoteOnlyRawUsd += price;
          entry.quoteOnlyGroupQtyMap.set(qGroupKey, (entry.quoteOnlyGroupQtyMap.get(qGroupKey) || 0) + qty);
          if (qPartnerKey) entry.quoteOnlyPartnersSet.add(qPartnerKey);
        }
        recordGroupContribution(entry, qGroupKey, qPartnerKey, 0, qty, qTsMs, qMonthKey);
      }
    }
  }

  // Horizonte temporal efectivo (en meses) para velocidad mensual realista de Bodega E1
  const elapsedMonths =
    timeWindow === '90d'
      ? 3
      : timeWindow === '180d'
      ? 6
      : timeWindow === '12m'
      ? 12
      : Number.isFinite(minObservedTsMs) && Number.isFinite(maxObservedTsMs) && maxObservedTsMs > minObservedTsMs
      ? Math.max(3, Math.round((maxObservedTsMs - minObservedTsMs) / (30.4375 * 86_400_000)))
      : 6;

  // Compile final array of SkuDemandItem (Dual Measurement: Quotes-Only + Crossed Stock E1)
  const allItems: SkuDemandItem[] = [];
  const quadrantCounts: Record<DemandQuadrant, number> = {
    HIGH_CONV_STOCK: 0,
    HIGH_QUOTE_LOW_WIN: 0,
    DIRECT_RECURRING_SALE: 0,
    MEGA_OUTLIER: 0,
    LOW_VOLUME: 0,
  };
  let totalInflatedQuotedUnits = 0;
  let totalInflatedSoldUnits = 0;

  for (const entry of Array.from(skuMap.values())) {
    const totalDemandUnits = entry.realSoldUnits + entry.quotedUnits;
    if (totalDemandUnits === 0) continue;

    const totalDemandUsd = entry.realSoldUsd + entry.quotedUsd;
    const ordersCount = entry.ordersSet.size;
    const cap = entry.winsorCap;

    // Winsorización uniforme por grupo (partner + deal): sold + quoted comparten el mismo tope `cap`
    const combinedGroupValues = Array.from(entry.groupQtyMap.values());
    let winsorizedSoldUnits = 0;
    let winsorizedQuotedUnits = 0;
    for (const [gKey, gTotal] of entry.groupQtyMap.entries()) {
      const gSold = entry.groupSoldQtyMap.get(gKey) || 0;
      const gQuoted = entry.groupQuotedQtyMap.get(gKey) || 0;
      const cappedSold = Math.min(gSold, cap);
      const remainingCap = Math.max(0, cap - cappedSold);
      const cappedQuoted = Math.min(gQuoted, remainingCap);
      winsorizedSoldUnits += cappedSold;
      winsorizedQuotedUnits += Math.min(cappedQuoted, Math.max(0, gTotal - cappedSold));
    }
    const inflatedSoldUnits = Math.max(0, entry.realSoldUnits - winsorizedSoldUnits);
    const inflatedQuotedUnits = Math.max(0, entry.quotedUnits - winsorizedQuotedUnits);

    if (entry.category === 'hardware') {
      totalInflatedQuotedUnits += inflatedQuotedUnits;
      totalInflatedSoldUnits += inflatedSoldUnits;
    }

    const { hhi, effectiveN } = computeHerfindahlAndEffectiveN(combinedGroupValues);
    const medianQtyPerOrder = Math.round(computeMedian(combinedGroupValues) * 10) / 10;
    const distinctDeals = entry.dealsSet.size || ordersCount;
    const distinctPartners = entry.partnersSet.size;

    // Demanda cotizada efectiva amortiguada (winsorizada por deal/partner — preservar 0 legítimo cuando ventas copan el tope)
    const effectiveQuotedUnits =
      entry.groupQtyMap.size > 0
        ? winsorizedQuotedUnits
        : Math.round(entry.dampedQuotedUnits) || entry.quotedUnits;
    const effectiveTotalUnits = winsorizedSoldUnits + effectiveQuotedUnits;

    // Detección de megadisparos aislados (tanto cotizados como vendidos sin recurrencia!)
    const isMegadealOutlier =
      (effectiveN < 2.0 && totalDemandUnits >= 15) ||
      (distinctDeals <= 2 && totalDemandUnits >= 20 && effectiveN < 1.8) ||
      (entry.hasOutlierQuantities && entry.realSoldUnits === 0);

    // Hit Rate (Tasa de Conversión) sobre base winsorizada para evitar que una mega-cotización o mega-venta distorsione el %
    const conversionRatePct =
      effectiveTotalUnits > 0
        ? Math.min(100, Math.round((winsorizedSoldUnits / effectiveTotalUnits) * 100))
        : 0;

    // Mediana de precio unitario priorizando Estimates sobre montos divididos de BO/Forecast
    // (evita que líneas incompletas como CW9171I-CFG=$11.65/u salten el filtro Back-to-Back!)
    const pricePool = entry.estimateUnitPrices.length > 0 ? entry.estimateUnitPrices : entry.fallbackUnitPrices;
    const medianUnitPriceUsd =
      pricePool.length > 0
        ? Math.round(computeMedian(pricePool))
        : totalDemandUnits > 0
        ? Math.round(totalDemandUsd / totalDemandUnits)
        : 500;
    const avgPrice = medianUnitPriceUsd;

    const trendDirection = computeTrendDirection(entry.recent90WinsorTotal, entry.prev90WinsorTotal);

    // Medición 1: Solo Cotizaciones (Pulso de Mercado independiente de BO/Forecast)
    const quoteGroupValues = Array.from(entry.quoteOnlyGroupQtyMap.values());
    const qWinsor = quoteGroupValues.reduce((acc, q) => acc + Math.min(q, cap), 0);
    const qInflated = Math.max(0, entry.quoteOnlyRawUnits - qWinsor);
    const qMedian = Math.round(computeMedian(quoteGroupValues) * 10) / 10;
    const { hhi: qHhi, effectiveN: qEffN } = computeHerfindahlAndEffectiveN(quoteGroupValues);
    const qPopularityScore = Math.round(qEffN * Math.log1p(qMedian) * 100) / 100;
    const quotesOnly: SkuQuoteOnlyMetrics = {
      rawQuotedUnits: entry.quoteOnlyRawUnits,
      rawQuotedUsd: entry.quoteOnlyRawUsd,
      winsorizedQuotedUnits: qWinsor,
      inflatedUnits: qInflated,
      medianQtyPerQuote: qMedian,
      distinctQuotes: quoteGroupValues.length,
      distinctPartners: entry.quoteOnlyPartnersSet.size,
      hhi: qHhi,
      effectiveOrders: qEffN,
      popularityScore: qPopularityScore,
      winsorCapPerOrder: cap,
      trendDirection: computeTrendDirection(entry.quoteOnlyRecent90, entry.quoteOnlyPrev90),
    };

    const stockRec = computeStockRecommendation(
      entry.partNumber,
      entry.category,
      entry.realSoldUnits,
      entry.quotedUnits,
      totalDemandUnits,
      avgPrice,
      ordersCount,
      effectiveQuotedUnits,
      isMegadealOutlier,
      {
        winsorizedSoldUnits,
        winsorizedQuotedUnits,
        effectiveOrders: effectiveN,
        distinctDeals,
        distinctPartners,
        hasAnyPartnerLabel: distinctPartners > 0,
        elapsedMonths,
        family: entry.family,
        medianUnitPriceUsd,
      }
    );

    let quadrant: DemandQuadrant = 'LOW_VOLUME';
    if (entry.category === 'hardware') {
      if (isMegadealOutlier) {
        quadrant = 'MEGA_OUTLIER';
      } else if (
        stockRec.priority === 'CRITICAL_STOCK' ||
        (effectiveN >= 2.0 && winsorizedSoldUnits >= 3 && conversionRatePct >= 30)
      ) {
        quadrant = 'HIGH_CONV_STOCK';
      } else if (
        quotesOnly.distinctQuotes >= 3 &&
        (quotesOnly.effectiveOrders >= 2.0 || quotesOnly.winsorizedQuotedUnits >= 10) &&
        conversionRatePct < 25
      ) {
        quadrant = 'HIGH_QUOTE_LOW_WIN';
      } else if (winsorizedSoldUnits >= 3 && effectiveN >= 2.0 && quotesOnly.distinctQuotes <= 1) {
        quadrant = 'DIRECT_RECURRING_SALE';
      }
      quadrantCounts[quadrant] += 1;
    }

    const monthlySeries: MonthlyDemandPoint[] = Array.from(entry.monthlyBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, b]) => ({
        month,
        quotedRaw: b.quotedRaw,
        quotedWinsorized: b.quotedWinsorized,
        soldRaw: b.soldRaw,
        soldWinsorized: b.soldWinsorized,
      }));

    allItems.push({
      partNumber: entry.partNumber,
      description: entry.description,
      category: entry.category,
      family: entry.family,
      realSoldUnits: entry.realSoldUnits,
      realSoldUsd: entry.realSoldUsd,
      quotedUnits: entry.quotedUnits,
      quotedUsd: entry.quotedUsd,
      effectiveQuotedUnits,
      totalDemandUnits,
      totalDemandUsd,
      effectiveTotalUnits,
      winsorizedSoldUnits,
      winsorizedQuotedUnits,
      inflatedSoldUnits,
      inflatedQuotedUnits,
      hhi,
      effectiveOrders: effectiveN,
      distinctPartners,
      distinctDeals,
      medianQtyPerOrder,
      medianUnitPriceUsd,
      winsorCapPerOrder: cap,
      trendDirection,
      quadrant,
      quotesOnly,
      monthlySeries,
      conversionRatePct,
      ordersCount,
      avgUnitPriceUsd: avgPrice,
      isMegadealOutlier,
      isEolOrLegacy: isLegacyOrEolStockSku(entry.partNumber),
      stockRecommendation: stockRec,
    });
  }

  // Ranking Anti-Inflación (Medición 2 - Cruce Hardware):
  // Ordena por rotación recurrente acotada (priorizando SKUs con venta real recurrente sobre 1 solo mega-deal).
  const robustRotationScore = (item: SkuDemandItem) => {
    const effN = item.effectiveOrders ?? 1;
    const med = item.medianQtyPerOrder ?? 1;
    return effN * Math.log1p(med);
  };

  const topHardwareItems = allItems
    .filter((x) => x.category === 'hardware')
    .sort((a, b) => {
      const aEligible = a.stockRecommendation.suggestedUnits > 0 ? 1 : 0;
      const bEligible = b.stockRecommendation.suggestedUnits > 0 ? 1 : 0;
      if (bEligible !== aEligible) return bEligible - aEligible;
      const aHasSale = a.realSoldUnits > 0 ? 1 : 0;
      const bHasSale = b.realSoldUnits > 0 ? 1 : 0;
      if (bHasSale !== aHasSale) return bHasSale - aHasSale;
      const scoreDiff = robustRotationScore(b) - robustRotationScore(a);
      if (Math.abs(scoreDiff) > 0.01) return scoreDiff;
      return (b.effectiveTotalUnits || b.totalDemandUnits) - (a.effectiveTotalUnits || a.totalDemandUnits) ||
        b.totalDemandUsd - a.totalDemandUsd;
    });

  // Ranking Medición 1 (Solo Cotizaciones - Pulso de Mercado puro)
  const topQuotedOnlyItems = allItems
    .filter((x) => x.category === 'hardware' && (x.quotesOnly?.distinctQuotes || 0) > 0)
    .sort(
      (a, b) =>
        (b.quotesOnly?.popularityScore || 0) - (a.quotesOnly?.popularityScore || 0) ||
        (b.quotesOnly?.distinctPartners || 0) - (a.quotesOnly?.distinctPartners || 0) ||
        (b.quotesOnly?.winsorizedQuotedUnits || 0) - (a.quotesOnly?.winsorizedQuotedUnits || 0)
    );

  // Licencias & Servicios también ordenadas por demanda efectiva acotada (sin inflación cruda)
  const topLicenseItems = allItems
    .filter((x) => x.category === 'license' || x.category === 'service')
    .sort(
      (a, b) =>
        (b.effectiveTotalUnits || b.totalDemandUnits) - (a.effectiveTotalUnits || a.totalDemandUnits) ||
        (b.effectiveOrders || 0) - (a.effectiveOrders || 0) ||
        b.totalDemandUsd - a.totalDemandUsd
    );

  const stockPlanItems = topHardwareItems
    .filter((x) => x.stockRecommendation.suggestedUnits > 0)
    .sort((a, b) => {
      const aCrit = a.stockRecommendation.priority === 'CRITICAL_STOCK' ? 1 : 0;
      const bCrit = b.stockRecommendation.priority === 'CRITICAL_STOCK' ? 1 : 0;
      if (bCrit !== aCrit) return bCrit - aCrit;
      return (
        b.stockRecommendation.suggestedUnits - a.stockRecommendation.suggestedUnits ||
        (b.effectiveOrders || 0) - (a.effectiveOrders || 0)
      );
    });

  const monthlyTrend: MonthlyDemandPoint[] = Array.from(globalMonthlyBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, b]) => ({
      month,
      quotedRaw: b.quotedRaw,
      quotedWinsorized: b.quotedWinsorized,
      soldRaw: b.soldRaw,
      soldWinsorized: b.soldWinsorized,
    }));

  const inflationSummaryTop: InflationAuditEntry[] = topHardwareItems
    .map((item) => {
      const rawTotal = item.totalDemandUnits;
      const winsorizedTotal = (item.winsorizedSoldUnits ?? item.realSoldUnits) + (item.winsorizedQuotedUnits ?? item.quotedUnits);
      const inflatedTotal = Math.max(0, rawTotal - winsorizedTotal);
      return {
        partNumber: item.partNumber,
        family: item.family,
        rawTotal,
        winsorizedTotal,
        inflatedTotal,
        effectiveOrders: item.effectiveOrders ?? item.ordersCount,
      };
    })
    .filter((row) => row.inflatedTotal > 0)
    .sort((a, b) => b.inflatedTotal - a.inflatedTotal)
    .slice(0, 10);

  // Category Breakdown
  const categories: SkuCategory[] = ['hardware', 'accessory', 'license', 'service'];
  const categoryLabels: Record<SkuCategory, string> = {
    hardware: 'Equipos Hardware',
    accessory: 'Transceivers & Accesorios',
    license: 'Licencias & Suscripciones',
    service: 'Servicios SmartNet / CX',
  };

  const categoryBreakdown: CategoryDemandSummary[] = categories.map((cat) => {
    const catItems = allItems.filter((i) => i.category === cat);
    const realSoldUnits = catItems.reduce((acc, cur) => acc + cur.realSoldUnits, 0);
    const realSoldUsd = catItems.reduce((acc, cur) => acc + cur.realSoldUsd, 0);
    const quotedUnits = catItems.reduce((acc, cur) => acc + cur.quotedUnits, 0);
    const quotedUsd = catItems.reduce((acc, cur) => acc + cur.quotedUsd, 0);
    const totalUnits = realSoldUnits + quotedUnits;
    const totalUsd = realSoldUsd + quotedUsd;
    const wSoldCat = catItems.reduce((acc, cur) => acc + (cur.winsorizedSoldUnits ?? cur.realSoldUnits), 0);
    const wTotalCat = catItems.reduce(
      (acc, cur) =>
        acc +
        (cur.winsorizedSoldUnits ?? cur.realSoldUnits) +
        (cur.winsorizedQuotedUnits ?? cur.effectiveQuotedUnits ?? cur.quotedUnits),
      0
    );

    return {
      category: cat,
      categoryLabel: categoryLabels[cat],
      realSoldUnits,
      realSoldUsd,
      quotedUnits,
      quotedUsd,
      totalDemandUnits: totalUnits,
      totalDemandUsd: totalUsd,
      conversionRatePct: wTotalCat > 0 ? Math.min(100, Math.round((wSoldCat / wTotalCat) * 100)) : 0,
    };
  }).filter((entry) => entry.category !== 'accessory' || entry.totalDemandUnits > 0);

  const totalHardwareSoldUsd = topHardwareItems.reduce((acc, cur) => acc + cur.realSoldUsd, 0);
  const totalHardwareQuotedUsd = topHardwareItems.reduce((acc, cur) => acc + cur.quotedUsd, 0);
  const totalLicensesSoldUsd = topLicenseItems.reduce((acc, cur) => acc + cur.realSoldUsd, 0);
  const totalLicensesQuotedUsd = topLicenseItems.reduce((acc, cur) => acc + cur.quotedUsd, 0);

  const totalAllWinsorSoldUnits = allItems.reduce((acc, cur) => acc + (cur.winsorizedSoldUnits ?? cur.realSoldUnits), 0);
  const totalAllWinsorUnits = allItems.reduce(
    (acc, cur) =>
      acc +
      (cur.winsorizedSoldUnits ?? cur.realSoldUnits) +
      (cur.winsorizedQuotedUnits ?? cur.effectiveQuotedUnits ?? cur.quotedUnits),
    0
  );
  const overallConversionPct =
    totalAllWinsorUnits > 0 ? Math.min(100, Math.round((totalAllWinsorSoldUnits / totalAllWinsorUnits) * 100)) : 0;

  const totalSuggestedUnitsToStock = stockPlanItems.reduce(
    (acc, cur) => acc + cur.stockRecommendation.suggestedUnits,
    0
  );
  const totalSuggestedInvestmentUsd = stockPlanItems.reduce(
    (acc, cur) => acc + cur.stockRecommendation.estimatedTotalInvestmentUsd,
    0
  );

  return {
    totalHardwareSoldUsd,
    totalHardwareQuotedUsd,
    totalLicensesSoldUsd,
    totalLicensesQuotedUsd,
    overallConversionPct,
    totalSuggestedInvestmentUsd,
    totalSuggestedUnitsToStock,
    timeWindow,
    elapsedMonths,
    totalInflatedQuotedUnits,
    totalInflatedSoldUnits,
    quadrantCounts,
    monthlyTrend,
    inflationSummaryTop,
    topHardwareItems,
    topQuotedOnlyItems,
    topLicenseItems,
    stockPlanItems,
    categoryBreakdown,
    sourcesStats: {
      boOrdersCount: boOrders.length,
      forecastRecordsCount: forecastRecords.length,
      pipelineDealsCount: pipelineDeals.length,
      estimatesCount: latestEstimatesMap.size,
      estimatesAnalyzedCount,
      estimatesMissingDetailCount,
      ccwrQuotesCount: ccwrQuotes.length,
    },
    lastAnalyzedAt: new Date().toISOString(),
  };
}

/**
 * Generates an executive Excel workbook (.xlsx) with stock procurement suggestions for Bodega E1 Santiago.
 */
export async function exportStockProposalToExcel(items: SkuDemandItem[]): Promise<Uint8Array> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Cisco Automated Intcomex';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Propuesta Stock Bodega E1', {
    views: [{ showGridLines: true }],
  });

  // Header Title
  worksheet.mergeCells('A1:N1');
  const titleCell = worksheet.getCell('A1');
  titleCell.value = 'INTCOMEX CHILE - PROPUESTA DE COMPRA Y REPOSICIÓN DE STOCK CISCO (BODEGA E1)';
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  worksheet.getRow(1).height = 30;

  // Metadata
  worksheet.mergeCells('A2:N2');
  const subCell = worksheet.getCell('A2');
  subCell.value = `Generado el ${new Date().toLocaleDateString('es-CL')} | Modelo Anti-Inflación: Winsorización por Familia + Diversidad N_eff (1/HHI)`;
  subCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  worksheet.getRow(2).height = 18;

  // Table Columns
  const headers = [
    'Part Number (BOM)',
    'Descripción del Equipo',
    'Familia Comercial',
    'Ventas Reales (Und)',
    'Demanda Cotizada Bruta (Und)',
    'Cotizado Acotado (Und)',
    'Mediana / Orden',
    'Partners',
    'N_eff (Diversidad)',
    'Tendencia',
    'Hit Rate (%)',
    'Prioridad de Stock',
    'Stock Sugerido (Und)',
    'Inversión Total (USD)',
  ];

  const headerRow = worksheet.getRow(4);
  headerRow.values = headers;
  headerRow.height = 24;
  headerRow.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

  for (let c = 1; c <= headers.length; c++) {
    const cell = headerRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF334155' } },
      bottom: { style: 'medium', color: { argb: 'FF334155' } },
    };
  }

  const trendLabel = (dir?: DemandTrendDirection) => {
    switch (dir) {
      case 'up': return 'Subiendo';
      case 'down': return 'Bajando';
      case 'new': return 'Nuevo';
      default: return 'Estable';
    }
  };

  // Populate Rows
  let rIndex = 5;
  for (const item of items) {
    const row = worksheet.getRow(rIndex);
    row.values = [
      item.partNumber,
      item.description,
      item.family,
      item.realSoldUnits,
      item.quotedUnits,
      item.winsorizedQuotedUnits ?? item.effectiveQuotedUnits ?? item.quotedUnits,
      item.medianQtyPerOrder ?? 0,
      item.distinctPartners ?? 0,
      item.effectiveOrders ?? item.ordersCount,
      trendLabel(item.trendDirection),
      `${item.conversionRatePct}%`,
      item.stockRecommendation.priorityLabel,
      item.stockRecommendation.suggestedUnits,
      item.stockRecommendation.estimatedTotalInvestmentUsd,
    ];

    row.height = 20;
    row.font = { name: 'Calibri', size: 9 };

    // Alignments
    row.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
    row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
    row.getCell(3).alignment = { horizontal: 'left', vertical: 'middle' };
    for (let c = 4; c <= 13; c++) {
      row.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' };
    }
    row.getCell(14).alignment = { horizontal: 'right', vertical: 'middle' };

    // Format currency
    row.getCell(14).numFmt = '"$"#,##0.00';

    // Zebra striping
    const isEven = rIndex % 2 === 0;
    const bgArgb = isEven ? 'FFF8FAFC' : 'FFFFFFFF';
    for (let c = 1; c <= headers.length; c++) {
      const cell = row.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }

    // Highlight critical stock
    if (item.stockRecommendation.priority === 'CRITICAL_STOCK') {
      row.getCell(12).font = { bold: true, color: { argb: 'FF059669' } };
      row.getCell(13).font = { bold: true, color: { argb: 'FF059669' } };
    }

    rIndex++;
  }

  // Auto-fit column widths
  worksheet.columns = [
    { width: 24 }, // Part Number
    { width: 38 }, // Descripción
    { width: 28 }, // Familia
    { width: 16 }, // Ventas Reales
    { width: 20 }, // Demanda Cotizada Bruta
    { width: 18 }, // Cotizado Acotado
    { width: 14 }, // Mediana / Orden
    { width: 10 }, // Partners
    { width: 16 }, // N_eff
    { width: 12 }, // Tendencia
    { width: 12 }, // Hit Rate
    { width: 28 }, // Prioridad
    { width: 18 }, // Stock Sugerido
    { width: 22 }, // Inversión Total
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
