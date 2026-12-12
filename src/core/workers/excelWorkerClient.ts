// ============================================================================
// CISCO AUTOMATED v2.37.0 - EXCEL WORKER CLIENT BRIDGE (COMLINK + FALLBACK)
// Usa Web Worker dedicado en entorno Web HTTP(S) para mantener la UI a 60 FPS
// al procesar BOMs .xlsx y .xls grandes; cae limpiamente a hilo principal en
// entorno file:// (Desktop portable single-file) o Node tests.
// ============================================================================

import * as Comlink from 'comlink';
import {
  parseEstimateWorkbook,
  generateOptimizedWorkbook,
  type EstimateExportGroupingOptions,
} from '../excelEngine';
import type { OverrideRuleType, ProcessedEstimateResult, QuoteParameters } from '../types';
import type { ExcelWorkerApi } from './excelWorker';
import { useUiCommandStore } from '../stores/uiCommandStore';
import { logTelemetry } from '../telemetryLogger';

let workerInstance: Worker | null = null;
let workerProxy: Comlink.Remote<ExcelWorkerApi> | null = null;
let workerDisabled = false;

export function canUseExcelWebWorker(): boolean {
  if (workerDisabled) return false;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  // En desktop_build.html single-file (file://) no existen módulos de worker externos
  if (window.location?.protocol === 'file:') return false;
  return true;
}

function getExcelWorkerProxy(): Comlink.Remote<ExcelWorkerApi> | null {
  if (!canUseExcelWebWorker()) return null;
  if (workerProxy) return workerProxy;
  try {
    workerInstance = new Worker(new URL('./excelWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onerror = (err) => {
      logTelemetry('warn', 'ExcelWorker', 'Worker error; switching to main-thread fallback', err?.message);
      terminateExcelWorker();
      workerDisabled = true;
    };
    workerProxy = Comlink.wrap<ExcelWorkerApi>(workerInstance);
    return workerProxy;
  } catch (err) {
    logTelemetry('warn', 'ExcelWorker', 'Unable to spawn Excel Web Worker; using main-thread fallback', err);
    workerDisabled = true;
    return null;
  }
}

export function terminateExcelWorker(): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
  }
  workerInstance = null;
  workerProxy = null;
}

export async function parseEstimateOffThread(
  arrayBuffer: ArrayBuffer,
  params: QuoteParameters,
  fileName: string,
  overrides?: Record<number, OverrideRuleType>,
  promoNetPrices?: Record<number, number>,
  options?: { forceParams?: boolean }
): Promise<{ result: ProcessedEstimateResult; engine: 'worker' | 'main-thread' }> {
  const store = useUiCommandStore.getState();
  const proxy = getExcelWorkerProxy();

  if (proxy) {
    try {
      store.setExcelWorkerProgress({
        active: true,
        label: `Procesando ${fileName} en segundo plano...`,
        percent: 35,
        engine: 'worker',
      });
      const copyForWorker = arrayBuffer.slice(0);
      const res = await proxy.parseEstimate(
        Comlink.transfer(copyForWorker, [copyForWorker]),
        params,
        fileName,
        overrides,
        promoNetPrices,
        options
      );
      // Preservar copia del workbook original para descargas posteriores
      res.result.workbookBuffer = arrayBuffer.slice(0);
      store.resetExcelWorkerProgress();
      return { ...res, engine: 'worker' };
    } catch (err) {
      logTelemetry('warn', 'ExcelWorker', 'Worker parse failed; falling back to main thread', err);
      terminateExcelWorker();
      workerDisabled = true;
    }
  }

  store.setExcelWorkerProgress({
    active: true,
    label: `Procesando ${fileName}...`,
    percent: 50,
    engine: 'main-thread',
  });
  try {
    const res = await parseEstimateWorkbook(arrayBuffer, params, fileName, overrides, promoNetPrices, options);
    return { ...res, engine: 'main-thread' };
  } finally {
    store.resetExcelWorkerProgress();
  }
}

export async function generateOptimizedOffThread(
  arrayBuffer: ArrayBuffer,
  params: QuoteParameters,
  fileName: string,
  overrides?: Record<number, OverrideRuleType>,
  promoNetPrices?: Record<number, number>,
  preCalculatedResult?: ProcessedEstimateResult,
  exportOptions?: EstimateExportGroupingOptions
) {
  const store = useUiCommandStore.getState();
  const proxy = getExcelWorkerProxy();

  if (proxy) {
    try {
      store.setExcelWorkerProgress({
        active: true,
        label: `Generando Excel optimizado (${fileName})...`,
        percent: 45,
        engine: 'worker',
      });
      const copyForWorker = arrayBuffer.slice(0);
      // Strip workbookBuffer before structured-clone transfer to avoid doubling memory
      const slimPreCalc = preCalculatedResult
        ? { ...preCalculatedResult, workbookBuffer: undefined }
        : undefined;
      const out = await proxy.generateOptimized(
        Comlink.transfer(copyForWorker, [copyForWorker]),
        params,
        fileName,
        overrides,
        promoNetPrices,
        slimPreCalc,
        exportOptions
      );
      store.resetExcelWorkerProgress();
      return out;
    } catch (err) {
      logTelemetry('warn', 'ExcelWorker', 'Worker export failed; falling back to main thread', err);
      terminateExcelWorker();
      workerDisabled = true;
    }
  }

  try {
    return await generateOptimizedWorkbook(
      arrayBuffer,
      params,
      fileName,
      overrides,
      promoNetPrices,
      preCalculatedResult,
      exportOptions
    );
  } finally {
    store.resetExcelWorkerProgress();
  }
}
