// ============================================================================
// CISCO AUTOMATED v2.37.0 - EXCEL WORKER CLIENT BRIDGE (COMLINK + FALLBACK)
// Usa Web Worker dedicado en entorno Web HTTP(S) para mantener la UI a 60 FPS
// al procesar BOMs .xlsx y .xls grandes; cae limpiamente a hilo principal en
// entorno file:// (Desktop portable single-file) o Node tests.
// ============================================================================

import * as Comlink from 'comlink';
import type { EstimateExportGroupingOptions } from '../excelEngine';
import type { CiscoFileDetectionResult } from '../fileTypeDetector';
import type { RawBomParsedResult } from '../../modules/dsv/dsvBomParser';
import type { Dsv48LineItem } from '../../modules/dsv/types';
import type {
  CcwrHeaderInfo,
  CcwrLineItem,
  CcwrQuoteParameters,
  CcwrFinancialSummary,
} from '../../modules/ccwrQuote/ccwrTypes';
import type { ProposalExportMetadata } from '../../modules/estimate/nativeProposalExporter';
import type { HomologatedProposal, ProposalPrioritySortMode } from '../../modules/configuriator/catalogRules';
import type { CcwAssembledRow } from '../../modules/configuriator/ccwExcelGenerator';
import type { ExtractedRequirementResult } from '../../modules/configuriator/aiBomExtractor';
import type {
  EstimateHeaderInfo,
  EstimateLineItem,
  OverrideRuleType,
  ProcessedEstimateResult,
  QuoteParameters,
} from '../types';
import type { ExcelWorkerApi } from './excelWorker';
import type { BuildWorkbookMeta, EndCustomerReportRow } from '../../modules/cloud/endCustomerReportExporter';
import { useUiCommandStore } from '../stores/uiCommandStore';
import { logTelemetry } from '../telemetryLogger';

declare const __IS_SINGLE_FILE__: boolean | undefined;

const WORKER_STARTUP_TIMEOUT_MS = 4_000;
const WORKER_OPERATION_TIMEOUT_MS = 45_000;

let workerInstance: Worker | null = null;
let workerProxy: Comlink.Remote<ExcelWorkerApi> | null = null;
let workerReadyPromise: Promise<boolean> | null = null;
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

function runWithWorkerGuards<T>(
  promise: Promise<T>,
  label: string,
  timeoutMs: number = WORKER_OPERATION_TIMEOUT_MS
): Promise<T> {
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
      onFail(new Error(`Excel Web Worker timeout (${timeoutMs}ms) during ${label}`));
    }, timeoutMs);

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

async function getReadyExcelWorkerProxy(): Promise<Comlink.Remote<ExcelWorkerApi> | null> {
  const proxy = getExcelWorkerProxy();
  if (!proxy) return null;
  if (!workerReadyPromise) {
    workerReadyPromise = runWithWorkerGuards(proxy.ping(), 'ping', WORKER_STARTUP_TIMEOUT_MS)
      .then(() => true)
      .catch((err) => {
        logTelemetry('warn', 'ExcelWorker', 'Worker startup handshake failed; using main-thread fallback', err);
        workerDisabled = true;
        terminateExcelWorker('Excel Web Worker startup failed');
        return false;
      });
  }
  const ready = await workerReadyPromise;
  return ready && workerProxy ? workerProxy : null;
}

function isWorkerTransportError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '');
  const name = err instanceof Error ? err.name : '';
  if (name === 'RangeError' || name === 'SyntaxError') return false;
  if (/ccw-r|no contiene ninguna hoja|central directory|margen comercial inv[aá]lido|dsv|bom|encabezado/i.test(msg)) {
    return false;
  }
  return /worker|messageerror|datacloneerror|clone|postmessage|network|import|script|terminated|mime|failed to fetch|ping/i.test(msg);
}

function isWorkerTimeoutError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '');
  return /timeout/i.test(msg);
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
  workerReadyPromise = null;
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
  options?: { forceParams?: boolean; skipTypeCheck?: boolean }
): Promise<{ result: ProcessedEstimateResult; engine: 'worker' | 'main-thread' }> {
  const store = useUiCommandStore.getState();
  const proxy = await getReadyExcelWorkerProxy();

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
      if (isWorkerTimeoutError(err)) {
        logTelemetry('warn', 'ExcelWorker', 'Worker parse timed out; respawning worker instead of freezing main thread', err);
        terminateExcelWorker('Excel Web Worker operation timeout');
        store.resetExcelWorkerProgress();
        throw err;
      }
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

async function runOffThreadWithFallback<T>(
  label: string,
  progressText: string,
  workerCall: (proxy: Comlink.Remote<ExcelWorkerApi>) => Promise<T>,
  fallbackCall: () => Promise<T>
): Promise<T> {
  const store = useUiCommandStore.getState();
  const proxy = await getReadyExcelWorkerProxy();
  if (proxy) {
    try {
      store.setExcelWorkerProgress({
        active: true,
        label: progressText,
        percent: 45,
        engine: 'worker',
      });
      const out = await runWithWorkerGuards(workerCall(proxy), label);
      store.resetExcelWorkerProgress();
      return out;
    } catch (err) {
      if (isWorkerTimeoutError(err)) {
        logTelemetry('warn', 'ExcelWorker', `Worker ${label} timed out; respawning worker`, err);
        terminateExcelWorker(`Excel Web Worker ${label} timeout`);
        store.resetExcelWorkerProgress();
        throw err;
      }
      if (!isWorkerTransportError(err)) {
        store.resetExcelWorkerProgress();
        throw err;
      }
      logTelemetry('warn', 'ExcelWorker', `Worker ${label} failed; falling back to main thread`, err);
      workerDisabled = true;
      terminateExcelWorker(`Excel Web Worker ${label} fallback`);
    }
  }

  store.setExcelWorkerProgress({
    active: true,
    label: progressText,
    percent: 55,
    engine: 'main-thread',
  });
  try {
    return await fallbackCall();
  } finally {
    store.resetExcelWorkerProgress();
  }
}

export async function generateExecutiveWorkbookOffThread(rows: EndCustomerReportRow[], meta: BuildWorkbookMeta): Promise<Uint8Array> {
  return runOffThreadWithFallback(
    'informe ejecutivo',
    'Preparando informe ejecutivo en Excel…',
    async (proxy) => new Uint8Array(await proxy.generateExecutiveWorkbook(rows, meta)),
    async () => (await import('../../modules/cloud/endCustomerReportExporter')).buildEndCustomerReportWorkbook(rows, meta),
  );
}

export async function synthesizeOfficialWorkbookOffThread(
  result: ProcessedEstimateResult,
  params: QuoteParameters,
  overrides?: Record<number, OverrideRuleType>,
  exportOptions?: EstimateExportGroupingOptions
): Promise<ArrayBuffer> {
  const slimResult = { ...result, workbookBuffer: undefined };
  return runOffThreadWithFallback(
    'synthesizeOfficialWorkbook',
    'Generando Excel oficial CCW...',
    (proxy) => proxy.synthesizeOfficialWorkbook(slimResult, params, overrides, exportOptions),
    async () => {
      const { synthesizeOfficialEstimateWorkbook } = await import('../excelEngine');
      return synthesizeOfficialEstimateWorkbook(result, params, overrides, exportOptions);
    }
  );
}

export async function generateErpTemplateOffThread(
  items: readonly EstimateLineItem[],
  headerInfo?: EstimateHeaderInfo,
  partnerName?: string,
  clientName?: string
): Promise<ArrayBuffer> {
  return runOffThreadWithFallback(
    'generateErpTemplate',
    'Generando plantilla ERP Intcomex...',
    (proxy) => proxy.generateErpTemplate(items, headerInfo, partnerName, clientName),
    async () => {
      const { generateErpTemplateWorkbook } = await import('../erpExportHelper');
      return generateErpTemplateWorkbook(items, headerInfo, partnerName, clientName);
    }
  );
}

export async function generateCommercialPdfOffThread(
  result: ProcessedEstimateResult,
  params: QuoteParameters,
  meta?: ProposalExportMetadata
): Promise<{ bytes: Uint8Array; filename: string; pageCount: number }> {
  const slimResult = { ...result, workbookBuffer: undefined };
  return runOffThreadWithFallback(
    'generateCommercialPdf',
    'Generando PDF comercial vectorial...',
    (proxy) => proxy.generateCommercialPdf(slimResult, params, meta),
    async () => {
      const { generateCommercialPdfBuffer } = await import('../../modules/estimate/nativeProposalExporter');
      return generateCommercialPdfBuffer(result, params, meta);
    }
  );
}

export async function detectCiscoFileTypeOffThread(
  buffer: ArrayBuffer
): Promise<CiscoFileDetectionResult> {
  const copy = buffer.slice(0);
  return runOffThreadWithFallback(
    'detectFileType',
    'Inspeccionando formato de archivo...',
    (proxy) => proxy.detectFileType(Comlink.transfer(copy, [copy])),
    async () => {
      const { detectCiscoFileType } = await import('../fileTypeDetector');
      return detectCiscoFileType(buffer);
    }
  );
}

export async function parseDsvBomOffThread(
  buffer: ArrayBuffer,
  fileName: string
): Promise<RawBomParsedResult> {
  const copy = buffer.slice(0);
  return runOffThreadWithFallback(
    'parseDsvBom',
    `Procesando BOM DSV (${fileName})...`,
    (proxy) => proxy.parseDsvBom(Comlink.transfer(copy, [copy]), fileName),
    async () => {
      const { parseRawDealBom } = await import('../../modules/dsv/dsvBomParser');
      return parseRawDealBom(buffer, fileName);
    }
  );
}

export async function generateCleanDsvWorkbookOffThread(
  dsvRows: Dsv48LineItem[],
  customFilename?: string
): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  return runOffThreadWithFallback(
    'generateCleanDsvWorkbook',
    'Generando Excel DSV (48 columnas)...',
    (proxy) => proxy.generateCleanDsvWorkbook(dsvRows, customFilename),
    async () => {
      const { generateCleanDsvWorkbook } = await import('../../modules/dsv/dsvEngine');
      return generateCleanDsvWorkbook(dsvRows, customFilename);
    }
  );
}

export async function parseCcwrQuoteOffThread(buffer: ArrayBuffer, fileName: string) {
  const copy = buffer.slice(0);
  return runOffThreadWithFallback(
    'parseCcwrQuote',
    `Analizando CCW-R (${fileName})...`,
    (proxy) => proxy.parseCcwrQuote(Comlink.transfer(copy, [copy]), fileName),
    async () => {
      const { parseCcwrWorkbook } = await import('../../modules/ccwrQuote/ccwrParser');
      return parseCcwrWorkbook(buffer, fileName);
    }
  );
}

export async function generateCcwrExcelOffThread(
  items: CcwrLineItem[],
  headerInfo: CcwrHeaderInfo,
  params: CcwrQuoteParameters,
  summary: CcwrFinancialSummary,
  onlyServicesWithCost: boolean
): Promise<ArrayBuffer> {
  return runOffThreadWithFallback(
    'generateCcwrExcel',
    'Exportando Excel oficial CCW-R...',
    (proxy) => proxy.generateCcwrExcel(items, headerInfo, params, summary, onlyServicesWithCost),
    async () => {
      const { generateCcwrQuoteExcel } = await import('../../modules/ccwrQuote/ccwrExcelExporter');
      return generateCcwrQuoteExcel(items, headerInfo, params, summary, onlyServicesWithCost);
    }
  );
}

export async function generateProposalsComparisonOffThread(payload: {
  req: ExtractedRequirementResult;
  proposalsByItemIdx: Record<number, HomologatedProposal[]>;
  sortMode: ProposalPrioritySortMode;
  assembledRows: CcwAssembledRow[];
  pureGplMode?: boolean;
}): Promise<{ buffer: ArrayBuffer; filename: string }> {
  return runOffThreadWithFallback(
    'generateProposalsComparison',
    'Generando comparativo GPL en Excel...',
    (proxy) => proxy.generateProposalsComparison(payload),
    async () => {
      const { generateProposalsComparisonWorkbook } = await import(
        '../../modules/configuriator/ccwExcelGenerator'
      );
      return generateProposalsComparisonWorkbook(payload);
    }
  );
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
  const proxy = await getReadyExcelWorkerProxy();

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
      if (isWorkerTimeoutError(err)) {
        logTelemetry('warn', 'ExcelWorker', 'Worker export timed out; respawning worker instead of freezing main thread', err);
        terminateExcelWorker('Excel Web Worker export timeout');
        store.resetExcelWorkerProgress();
        throw err;
      }
      if (!isWorkerTransportError(err)) {
        store.resetExcelWorkerProgress();
        throw err;
      }
      logTelemetry('warn', 'ExcelWorker', 'Worker export failed; falling back to main thread', err);
      workerDisabled = true;
      terminateExcelWorker('Excel Web Worker export fallback');
    }
  }

  store.setExcelWorkerProgress({
    active: true,
    label: `Generando Excel optimizado (${fileName})...`,
    percent: 55,
    engine: 'main-thread',
  });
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
