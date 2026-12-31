// ============================================================================
// CISCO AUTOMATED v2.1 - CORE DOMAIN TYPES
// ============================================================================

export type Role = 'admin' | 'pm' | 'preventa' | 'standard' | 'viewer';

export type OverrideRuleType = 'equipo' | 'intangible' | 'accesorio' | 'arancel';

export type PricingParameterMode = 'standard' | 'custom_lines';

export interface LineCustomParameters {
  internacionPct?: number;
  arancelPct?: number;
  margenPct?: number;
}

export type LineParametersMap = Record<string, LineCustomParameters>;

export interface QuoteParameters {
  internacionPct: number; // e.g. 7.0 -> 0.07
  arancelPct: number;      // e.g. 6.0 -> 0.06
  margenPct: number;       // e.g. 5.0 -> 0.05
  targetMargin?: number;
  parameterMode?: PricingParameterMode;
  lineCustomParams?: LineParametersMap;
  /**
   * Regla comercial de arancel aduanero:
   * - true (por defecto): Si el Estimate contiene al menos 1 línea de Hardware principal
   *   (en cualquier combinación de líneas), los accesorios con arancel quedan en 0%.
   *   Solo se cobra arancel (6%) si el Estimate tiene únicamente accesorios o licencias + accesorios.
   * - false (configuración anterior): Cobra arancel (6%) siempre en accesorios línea madre / '='.
   */
  exemptAccessoryArancelWithHardware?: boolean;
}

export interface EstimateHeaderInfo {
  customerName: string;
  companyName: string;
  address: string;
  city: string;
  country: string;
  phone: string;
  estimateId: string;
  dealId: string;
  priceList: string;
  date: string;
  endUser?: string;
  quoteName?: string;
}

export interface EstimateLineItem {
  rowIdx: number;
  lineNumber: string;
  partNumber: string;
  smartAccountMandatory: string;
  description: string;
  serviceDurationMonths: string;
  originalLeadTimeDays: string | number;
  transformedLeadTime: string;
  unitListPrice: number;
  pricingTerm: string;
  qty: number;
  netCiscoUnit: number;
  discPct: number;

  // Intcomex Calculated Fields
  isIntangible: boolean;
  llevaArancel: boolean;
  arancelExemptedByHardware?: boolean;
  costoInternacion: number;
  costoArancel: number;
  costoTotalUnitario: number;
  precioVentaUnitario: number;
  precioVentaExtendido: number;

  // Descriptive / Informational Row Flag (e.g. Initial Term)
  isInfoRow?: boolean;
  appliedRule?: OverrideRuleType;

  // Fast Track Audit Promo Fields
  isFastTrackPromo?: boolean;
  isFastTrackApplied?: boolean;
  originalNetCiscoUnit?: number;
  originalUnitCost?: number;
  fastTrackDiscountPct?: number;
  fastTrackSavings?: number;
  months?: number;

  // Hierarchical & Subscription Fields
  parentGroup?: string;
  detectedDurationMonths?: number;
  realUnitCost?: number;
  isPeriodicSubscription?: boolean;
  unitNetPriceCcw?: number;
  extendedNetPriceCcw?: number;
  effectiveInternacionPct?: number;
  effectiveArancelPct?: number;
  effectiveMargenPct?: number;
  isCustomParamApplied?: boolean;
  inheritedFromMotherLine?: string;
}

export interface DetectedAuditInfo {
  previousMarginPct: number;
  previousInternacionPct: number;
  previousArancelPct?: number;
  processedAt: string;
  isRecalculated: boolean;
  parameterMode?: PricingParameterMode;
  lineCustomParams?: LineParametersMap;
  hasCustomLineParams?: boolean;
}

export interface ProcessedEstimateResult {
  fileName: string;
  headerInfo: EstimateHeaderInfo;
  items: EstimateLineItem[];
  originalProductTotal: number;
  calculatedProductTotal: number;
  serviceTotal: number;
  subscriptionTotal: number;
  finalTotalPrice: number;
  headerRowIndex: number;
  workbookBuffer?: ArrayBuffer;
  detectedAudit?: DetectedAuditInfo | null;
  isPreviouslyProcessed?: boolean;
  preserveSavedPrices?: boolean;
  versionTag?: string;
  financialSummary?: any;
  priorParameters?: {
    margin?: number;
    internacion?: number;
    arancel?: number;
    timestamp?: string;
  };
  shadowSnapshot?: ProcessedEstimateResult | null;
}

export interface UserSession {
  username: string;
  full_name: string;
  role: Role;
  email?: string;
}

export interface UserRecord {
  id?: string;
  username: string;
  full_name: string;
  email: string;
  role: Role;
  is_active: number | boolean;
  created_at?: string;
  last_login?: string;
  duplicateDocIds?: string[];
}

export interface DashboardMetrics {
  kpis: {
    total_estimates: number;
    total_revenue: number;
    total_profit: number;
    total_recargo: number;
    avg_margin_pct: number;
  };
  partner_breakdown: Record<string, { count: number; revenue: number; profit: number }>;
  client_breakdown: Record<string, { count: number; revenue: number; profit: number }>;
  recent_estimates: EstimateRecord[];
}

export interface EstimateRecord {
  id?: string;
  user_id?: string;
  username?: string;
  full_name?: string;
  estimate_id_cisco: string;
  deal_id?: string;
  partner_name: string;
  client_final_name: string;
  original_filename: string;
  stored_filepath?: string;
  net_cisco_total: number;
  total_cotizado_intcomex: number;
  recargo_reglas_usd?: number;
  ganancia_intcomex_usd: number;
  items_count?: number;
  created_at: string;
}

export interface AuditLog {
  id: string;
  username: string;
  action: string;
  details: string;
  created_at: string;
}
