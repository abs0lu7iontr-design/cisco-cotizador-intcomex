// ============================================================================
// CISCO AUTOMATED v2.37.0 - EXCEL WORKER CLIENT BRIDGE (COMLINK + FALLBACK)
// Usa Web Worker dedicado en entorno Web HTTP(S) para mantener la UI a 60 FPS
// al procesar BOMs .xlsx y .xls grandes; cae limpiamente a hilo principal en
// entorno file:// (Desktop portable single-file) o Node tests.
// ============================================================================

import * as Comlink from 'comlink';
import type { EstimateExportGroupingOptions } from '../excelEngine';
import type { OverrideRuleType, ProcessedEstimateResult, QuoteParameters } from '../types';
import type { ExcelWorkerApi } from './excelWorker';
import { useUiCommandStore } from '../stores/uiCommandStore';
import { logTelemetry } from '../telemetryLogger';

declare const __IS_SINGLE_FILE__: boolean | undefined;

const WORKER_OPERATION_TIMEOUT_MS = 45_000;

let workerInstance: Worker | null = null;
let workerProxy: Comlink.Remote<ExcelWorkerApi> | null = null;
let workerDisabled = false;
const activeRejectors = new Set<(err: Error) => void>();

function rejectAllPendingWorkerCalls(reason: string): void {
  const error = new Error(reason);
  for (const reject of Array.from(activeRejectors)) {
    try {
      reject(error);
    } catch {
      // ignore
    }
  }
  activeRejectors.clear();
}

function runWithWorkerGuards<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onFail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeRejectors.delete(onFail);
      reject(err);
    };
    activeRejectors.add(onFail);

    const timer = setTimeout(() => {
      onFail(new Error(`Excel Web Worker timeout (${WORKER_OPERATION_TIMEOUT_MS}ms) during ${label}`));
    }, WORKER_OPERATION_TIMEOUT_MS);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeRejectors.delete(onFail);
        resolve(value);
      },
      (err) => {
        onFail(err instanceof Error ? err : new Error(String(err || 'Excel Web Worker error')));
      }
    );
  });
}

export function canUseExcelWebWorker(): boolean {
  if (workerDisabled) return false;
  if (typeof __IS_SINGLE_FILE__ !== 'undefined' && __IS_SINGLE_FILE__) return false;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  // En desktop_build.html single-file (file:// / tauri:) no existen módulos de worker externos
  const proto = window.location?.protocol || '';
  if (proto === 'file:' || proto === 'tauri:' || proto === 'about:') return false;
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
      const msg = (err as ErrorEvent)?.message || 'Worker script load or runtime failure';
      logTelemetry('warn', 'ExcelWorker', 'Worker error; switching to main-thread fallback', msg);
      workerDisabled = true;
      terminateExcelWorker();
      rejectAllPendingWorkerCalls(`Excel Web Worker error: ${msg}`);
    };
    workerInstance.onmessageerror = () => {
      logTelemetry('warn', 'ExcelWorker', 'Worker message deserialization error; switching to main-thread fallback');
      workerDisabled = true;
      terminateExcelWorker();
      rejectAllPendingWorkerCalls('Excel Web Worker messageerror');
    };
    workerProxy = Comlink.wrap<ExcelWorkerApi>(workerInstance);
    return workerProxy;
  } catch (err) {
    logTelemetry('warn', 'ExcelWorker', 'Unable to spawn Excel Web Worker; using main-thread fallback', err);
    workerDisabled = true;
    return null;
  }
}

function isWorkerTransportError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '');
  const name = err instanceof Error ? err.name : '';
  if (name === 'RangeError') return false;
  if (/ccw-r|no contiene ninguna hoja|central directory|margen comercial inv[aá]lido/i.test(msg)) {
    return false;
  }
  return /worker|timeout|messageerror|datacloneerror|network|import|script|terminated/i.test(msg);
}

export function terminateExcelWorker(reason?: string): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // ignore
    }
  }
  workerInstance = null;
  workerProxy = null;
  if (reason) {
    rejectAllPendingWorkerCalls(reason);
  }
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
      const res = await runWithWorkerGuards(
        proxy.parseEstimate(
          Comlink.transfer(copyForWorker, [copyForWorker]),
          params,
          fileName,
          overrides,
          promoNetPrices,
          options
        ),
        'parseEstimate'
      );
      // Preservar copia del workbook original para descargas posteriores
      res.result.workbookBuffer = arrayBuffer.slice(0);
      store.resetExcelWorkerProgress();
      return { ...res, engine: 'worker' };
    } catch (err) {
      if (!isWorkerTransportError(err)) {
        store.resetExcelWorkerProgress();
        throw err;
      }
      logTelemetry('warn', 'ExcelWorker', 'Worker parse failed; falling back to main thread', err);
      workerDisabled = true;
      terminateExcelWorker('Excel Web Worker parse fallback');
    }
  }

  store.setExcelWorkerProgress({
    active: true,
    label: `Procesando ${fileName}...`,
    percent: 50,
    engine: 'main-thread',
  });
  try {
    const { parseEstimateWorkbook } = await import('../excelEngine');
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
      const out = await runWithWorkerGuards(
        proxy.generateOptimized(
          Comlink.transfer(copyForWorker, [copyForWorker]),
          params,
          fileName,
          overrides,
          promoNetPrices,
          slimPreCalc,
          exportOptions
        ),
        'generateOptimized'
      );
      store.resetExcelWorkerProgress();
      return out;
    } catch (err) {
      if (!isWorkerTransportError(err)) {
        store.resetExcelWorkerProgress();
        throw err;
      }
      logTelemetry('warn', 'ExcelWorker', 'Worker export failed; falling back to main thread', err);
      workerDisabled = true;
      terminateExcelWorker('Excel Web Worker export fallback');
    }
  }

  try {
    const { generateOptimizedWorkbook } = await import('../excelEngine');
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
