// ============================================================================
// DETECTOR DE ESQUEMA DE PLANILLAS COMERCIALES (PIPELINE vs FORECAST)
// Identifica si el usuario subió una planilla del módulo equivocado y emite
// un error tipado con mensaje claro y acción de navegación sugerida.
// ============================================================================

export type CommercialSheetKind = 'pipeline' | 'forecast' | 'unknown';

export interface SheetSchemaDetection {
  kind: CommercialSheetKind;
  headerRowIdx: number;
  forecastSignals: number;
  pipelineSignals: number;
  detectedHeaders: string[];
}

export class WrongSpreadsheetModuleError extends Error {
  readonly expectedModule: 'pipeline' | 'forecast';
  readonly detectedModule: 'pipeline' | 'forecast';
  readonly detectedHeaders: string[];

  constructor(
    expectedModule: 'pipeline' | 'forecast',
    detectedModule: 'pipeline' | 'forecast',
    message: string,
    detectedHeaders: string[] = []
  ) {
    super(message);
    this.name = 'WrongSpreadsheetModuleError';
    this.expectedModule = expectedModule;
    this.detectedModule = detectedModule;
    this.detectedHeaders = detectedHeaders;
  }
}

export function normalizeSheetHeader(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export const COMMERCIAL_SHEET_HEADER_SCAN_ROWS = 8;

const FORECAST_DISTINCTIVE_MATCHERS: ReadonlyArray<(h: string) => boolean> = [
  (h) => h.includes('dsv sumission') || h.includes('dsv submission') || h === 'dsv',
  (h) => h.includes('submitted date'),
  (h) => h.includes('detalle productos'),
  (h) => h.includes('numero de venta'),
  (h) => h === 'bodega',
  (h) => h.includes('promotion authorization'),
  (h) => h.includes('end customer address'),
  (h) => h.includes('confirmacion credito') || h.includes('confirmacion de credito'),
  (h) => h.includes('nuevo caso'),
  (h) => h.includes('e-mail ejecutivo') || h.includes('email ejecutivo'),
  (h) => h.includes('e-mail cliente') || h.includes('email cliente'),
  (h) => h === '# cliente' || h === 'cliente cisco',
  (h) => h === 'oc',
  (h) => h === 'po',
  (h) => h === 'so',
  (h) => h.includes('usd intcomex'),
];

const PIPELINE_STRONG_MATCHERS: ReadonlyArray<(h: string) => boolean> = [
  (h) => h.includes('porcentaje de avance') || h.includes('% avance') || h === 'avance',
  (h) => h.includes('mes de cierre'),
  (h) => h.includes('registro oportunidad') || h.includes('#registro') || h.includes('# registro'),
  (h) => h.includes('productos + suscrip') || h.includes('productos+suscrip'),
  (h) => h.includes('partner/reseller'),
];

const PIPELINE_DISTINCTIVE_MATCHERS: ReadonlyArray<(h: string) => boolean> = [
  ...PIPELINE_STRONG_MATCHERS,
  (h) => h === 'notas',
];

const BO_TRACKING_MATCHERS: ReadonlyArray<(h: string) => boolean> = [
  (h) => h.includes('bodega destino'),
  (h) => h.includes('etapa actual') || h.includes('currentstage'),
  (h) => h.includes('guia courier') || h.includes('tracking number'),
  (h) => h.includes('cisco order status') || h.includes('estado cisco'),
];

export function detectCommercialSheetKind(rawRows: unknown[][]): SheetSchemaDetection {
  let best: SheetSchemaDetection = {
    kind: 'unknown',
    headerRowIdx: 0,
    forecastSignals: 0,
    pipelineSignals: 0,
    detectedHeaders: [],
  };
  let bestStrongPipeline = 0;
  let bestBoSignals = 0;
  let anyStrongBoRow = false;
  let bestScore = -1;
  let bestCellCount = -1;

  const maxScan = Math.min(rawRows.length, COMMERCIAL_SHEET_HEADER_SCAN_ROWS);
  for (let r = 0; r < maxScan; r++) {
    const row = rawRows[r];
    if (!Array.isArray(row)) continue;
    const normalized = row.map(normalizeSheetHeader).filter(Boolean);
    if (normalized.length === 0) continue;

    const forecastSignals = FORECAST_DISTINCTIVE_MATCHERS.filter((match) =>
      normalized.some(match)
    ).length;
    const strongPipeline = PIPELINE_STRONG_MATCHERS.filter((match) =>
      normalized.some(match)
    ).length;
    const pipelineSignals = PIPELINE_DISTINCTIVE_MATCHERS.filter((match) =>
      normalized.some(match)
    ).length;
    const boSignals = BO_TRACKING_MATCHERS.filter((match) =>
      normalized.some(match)
    ).length;
    if (boSignals >= 2 && forecastSignals < 6) {
      anyStrongBoRow = true;
    }
    const totalScore = forecastSignals + pipelineSignals + boSignals;

    if (totalScore > bestScore || (totalScore === bestScore && normalized.length > bestCellCount)) {
      bestScore = totalScore;
      bestCellCount = normalized.length;
      bestStrongPipeline = strongPipeline;
      bestBoSignals = boSignals;
      best = {
        kind: 'unknown',
        headerRowIdx: r,
        forecastSignals,
        pipelineSignals,
        detectedHeaders: normalized,
      };
    }
  }

  // Evitar clasificar erróneamente una exportación de Tracking BO como Forecast
  if ((bestBoSignals >= 2 || anyStrongBoRow) && best.forecastSignals < 6) {
    return best;
  }

  if (best.forecastSignals >= 3 && best.forecastSignals > best.pipelineSignals) {
    best.kind = 'forecast';
  } else if (
    best.pipelineSignals >= 2 &&
    bestStrongPipeline >= 1 &&
    best.pipelineSignals > best.forecastSignals
  ) {
    best.kind = 'pipeline';
  }

  return best;
}

export function createWrongModuleError(
  expectedModule: 'pipeline' | 'forecast',
  detectedModule: 'pipeline' | 'forecast',
  detectedHeaders: string[] = []
): WrongSpreadsheetModuleError {
  if (expectedModule === 'pipeline' && detectedModule === 'forecast') {
    return new WrongSpreadsheetModuleError(
      expectedModule,
      detectedModule,
      'Archivo no corresponde a este módulo: subiste una planilla de Forecast Comercial en Pipeline Comercial. Cárgala en el módulo «Forecast Comercial» (o utiliza la plantilla de 19 columnas de Pipeline).',
      detectedHeaders
    );
  }
  return new WrongSpreadsheetModuleError(
    expectedModule,
    detectedModule,
    'Archivo no corresponde a este módulo: subiste una planilla de Pipeline Comercial en Forecast Comercial. Cárgala en el módulo «Pipeline Comercial» (o utiliza la plantilla de 36 columnas de Forecast).',
    detectedHeaders
  );
}
