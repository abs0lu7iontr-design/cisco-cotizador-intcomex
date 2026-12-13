// ============================================================================
// CISCO AUTOMATED v2.37.0 - DEDICATED EXCEL WEB WORKER (COMLINK)
// Procesa archivos .xlsx y .xls (BIFF8/XML) fuera del hilo principal de React
// preservando 100% la Política Comercial Opción A y el motor oficial excelEngine.
// ============================================================================

import * as Comlink from 'comlink';
import {
  parseEstimateWorkbook,
  generateOptimizedWorkbook,
  type EstimateExportGroupingOptions,
} from '../excelEngine';
import type { OverrideRuleType, ProcessedEstimateResult, QuoteParameters } from '../types';

const excelWorkerApi = {
  async parseEstimate(
    arrayBuffer: ArrayBuffer,
    params: QuoteParameters,
    fileName: string,
    overrides?: Record<number, OverrideRuleType>,
    promoNetPrices?: Record<number, number>,
    options?: { forceParams?: boolean }
  ): Promise<{ result: ProcessedEstimateResult }> {
    const res = await parseEstimateWorkbook(arrayBuffer, params, fileName, overrides, promoNetPrices, options);
    // Avoid cloning multi-MB workbookBuffer back across worker thread boundary; client keeps its own copy
    return {
      result: {
        ...res.result,
        workbookBuffer: undefined,
      },
    };
  },

  async generateOptimized(
    arrayBuffer: ArrayBuffer,
    params: QuoteParameters,
    fileName: string,
    overrides?: Record<number, OverrideRuleType>,
    promoNetPrices?: Record<number, number>,
    preCalculatedResult?: ProcessedEstimateResult,
    exportOptions?: EstimateExportGroupingOptions
  ) {
    const out = await generateOptimizedWorkbook(
      arrayBuffer,
      params,
      fileName,
      overrides,
      promoNetPrices,
      preCalculatedResult,
      exportOptions
    );
    return Comlink.transfer(out, [out.modifiedBuffer]);
  },
};

export type ExcelWorkerApi = typeof excelWorkerApi;

Comlink.expose(excelWorkerApi);
