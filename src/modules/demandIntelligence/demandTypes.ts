// ============================================================================
// CISCO AUTOMATED v2.13.0 - DEMAND & STOCK INTELLIGENCE TYPES
// Cross-modular demand aggregation: BO Tracking, Forecast, Pipeline, Estimates & CCW-R
// ============================================================================

export type SkuCategory = 'hardware' | 'license' | 'service' | 'accessory';

export type StockPriority = 'CRITICAL_STOCK' | 'GROWTH_OPPORTUNITY' | 'MADE_TO_ORDER' | 'NOT_APPLICABLE';

export type DemandTimeWindow = '90d' | '180d' | '12m' | 'all';

export type DemandTrendDirection = 'up' | 'flat' | 'down' | 'new';

export type DemandQuadrant =
  | 'HIGH_CONV_STOCK'
  | 'HIGH_QUOTE_LOW_WIN'
  | 'DIRECT_RECURRING_SALE'
  | 'MEGA_OUTLIER'
  | 'LOW_VOLUME';

export interface MonthlyDemandPoint {
  month: string; // YYYY-MM
  quotedRaw: number;
  quotedWinsorized: number;
  soldRaw: number;
  soldWinsorized: number;
}

export interface SkuQuoteOnlyMetrics {
  rawQuotedUnits: number;
  rawQuotedUsd: number;
  winsorizedQuotedUnits: number;
  inflatedUnits: number;
  medianQtyPerQuote: number;
  distinctQuotes: number;
  distinctPartners: number;
  hhi: number;
  effectiveOrders: number; // N_eff = 1 / HHI
  popularityScore: number; // N_eff * ln(1 + medianQtyPerQuote)
  winsorCapPerOrder: number;
  trendDirection: DemandTrendDirection;
}

export interface StockRecommendation {
  priority: StockPriority;
  priorityLabel: string;
  suggestedUnits: number;
  rationale: string;
  estimatedUnitCostUsd: number;
  estimatedTotalInvestmentUsd: number;
  targetBodega: 'E1' | 'ED';
}

export interface SkuDemandItem {
  partNumber: string;
  description: string;
  category: SkuCategory;
  family: string;
  
  // Real Sales (Confirmed SO Cisco / Booked BO / Forecast Won)
  realSoldUnits: number;
  realSoldUsd: number;

  // Quoted Demand (Estimates History / Pipeline Open / CCW-R Active)
  quotedUnits: number;
  quotedUsd: number;
  effectiveQuotedUnits?: number; // Damped units to prevent megadeals/outliers from distorting stock planning

  // Aggregated Totals
  totalDemandUnits: number;
  totalDemandUsd: number;
  effectiveTotalUnits?: number;  // realSoldUnits + effectiveQuotedUnits

  // Robust Anti-Inflation Metrics (Crossed Measurement 2)
  winsorizedSoldUnits?: number;
  winsorizedQuotedUnits?: number;
  inflatedSoldUnits?: number;
  inflatedQuotedUnits?: number;
  hhi?: number;
  effectiveOrders?: number; // N_eff = 1 / HHI
  distinctPartners?: number;
  distinctDeals?: number;
  medianQtyPerOrder?: number;
  medianUnitPriceUsd?: number;
  winsorCapPerOrder?: number;
  trendDirection?: DemandTrendDirection;
  quadrant?: DemandQuadrant;

  // Measurement 1 Snapshot (Quotes-Only Market Pulse)
  quotesOnly?: SkuQuoteOnlyMetrics;

  // Per-SKU monthly time series for interactive ECharts drill-down
  monthlySeries?: MonthlyDemandPoint[];

  // Metrics
  conversionRatePct: number; // Hit Rate calculado sobre demanda efectiva acotada
  ordersCount: number;       // Distinct transactions / estimates featuring this SKU
  avgUnitPriceUsd: number;
  isMegadealOutlier?: boolean; // True si la demanda proviene de cotizaciones desproporcionadas sin recurrencia real
  isEolOrLegacy?: boolean; // True si el modelo es End-of-Sale / Legacy (no recomendar compra de stock E1)

  // Procurement & Bodega E1 Advice
  stockRecommendation: StockRecommendation;
}

export interface CategoryDemandSummary {
  category: SkuCategory;
  categoryLabel: string;
  realSoldUnits: number;
  realSoldUsd: number;
  quotedUnits: number;
  quotedUsd: number;
  totalDemandUnits: number;
  totalDemandUsd: number;
  conversionRatePct: number;
}

export interface InflationAuditEntry {
  partNumber: string;
  family: string;
  rawTotal: number;
  winsorizedTotal: number;
  inflatedTotal: number;
  effectiveOrders: number;
}

export interface DemandIntelligenceSummary {
  totalHardwareSoldUsd: number;
  totalHardwareQuotedUsd: number;
  totalLicensesSoldUsd: number;
  totalLicensesQuotedUsd: number;
  overallConversionPct: number;
  totalSuggestedInvestmentUsd: number;
  totalSuggestedUnitsToStock: number;

  // Dual-measurement & anti-inflation summary
  timeWindow?: DemandTimeWindow;
  elapsedMonths?: number;
  totalInflatedQuotedUnits?: number;
  totalInflatedSoldUnits?: number;
  quadrantCounts?: Record<DemandQuadrant, number>;
  monthlyTrend?: MonthlyDemandPoint[];
  inflationSummaryTop?: InflationAuditEntry[];

  topHardwareItems: SkuDemandItem[];
  topQuotedOnlyItems?: SkuDemandItem[];
  topLicenseItems: SkuDemandItem[];
  stockPlanItems: SkuDemandItem[];
  categoryBreakdown: CategoryDemandSummary[];

  sourcesStats: {
    boOrdersCount: number;
    forecastRecordsCount: number;
    pipelineDealsCount: number;
    estimatesCount: number;
    estimatesAnalyzedCount?: number;
    estimatesMissingDetailCount?: number;
    ccwrQuotesCount: number;
  };

  lastAnalyzedAt: string;
}
