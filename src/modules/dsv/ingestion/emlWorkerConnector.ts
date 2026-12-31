// ============================================================================
// CISCO AUTOMATED v2.1 - EML WORKER CONNECTOR (MOTOR V2 AVANZADO)
// Uses Shared DSV Ingestion Pipeline + Comlink Web Worker & Zod Validation
// ============================================================================

import * as Comlink from 'comlink';
import {
  classifyIngestionFolder,
  DsvIngestionPipelineOptions,
  DsvVirtualFileEntry,
  executeDsvIngestionPipeline,
} from './dsvIngestionPipeline';
import { ConsolidatedDealRecord, DsvIngestionPipelineResult } from './types';
import { parseCiscoEml, parseJorgeEml } from './emlParser';
import { ParsedCiscoEmlSchema, ParsedJorgeEmlSchema } from './schemas';
import type { DsvEmlWorkerType } from './emlWorker';

declare const __IS_SINGLE_FILE__: boolean | undefined;

const EML_WORKER_TIMEOUT_MS = 20_000;
let emlWorkerApi: Comlink.Remote<DsvEmlWorkerType> | null = null;
let emlWorkerInstance: Worker | null = null;
let emlWorkerDisabled = false;
const pendingEmlRejectors = new Set<(err: Error) => void>();

function rejectPendingEmlCalls(reason: string): void {
  const err = new Error(reason);
  for (const rej of Array.from(pendingEmlRejectors)) {
    try { rej(err); } catch {}
  }
  pendingEmlRejectors.clear();
}

function canUseEmlWorker(): boolean {
  if (emlWorkerDisabled) return false;
  if (typeof __IS_SINGLE_FILE__ !== 'undefined' && __IS_SINGLE_FILE__) return false;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  const proto = window.location?.protocol || '';
  if (proto === 'file:' || proto === 'tauri:' || proto === 'about:') return false;
  return true;
}

/**
 * Obtiene o inicializa la instancia remota de Comlink con el Web Worker.
 * Si el navegador o entorno no soporta Workers, retorna null para fallback síncrono.
 */
function getWorkerApi(): Comlink.Remote<DsvEmlWorkerType> | null {
  if (!canUseEmlWorker()) return null;
  if (!emlWorkerApi) {
    try {
      emlWorkerInstance = new Worker(new URL('./emlWorker.ts', import.meta.url), {
        type: 'module',
      });
      emlWorkerInstance.onerror = () => {
        emlWorkerDisabled = true;
        terminateEmlWorker('EML Worker runtime error');
      };
      emlWorkerInstance.onmessageerror = () => {
        emlWorkerDisabled = true;
        terminateEmlWorker('EML Worker messageerror');
      };
      emlWorkerApi = Comlink.wrap<DsvEmlWorkerType>(emlWorkerInstance);
    } catch (e) {
      console.warn('No se pudo inicializar Web Worker, usando procesamiento síncrono fallback:', e);
      emlWorkerDisabled = true;
      emlWorkerApi = null;
      emlWorkerInstance = null;
    }
  }
  return emlWorkerApi;
}

/**
 * Termina la instancia activa del Web Worker (útil al cancelar un escaneo pesado).
 */
export function terminateEmlWorker(reason: string = 'EML Worker terminated'): void {
  if (emlWorkerInstance) {
    try {
      emlWorkerInstance.terminate();
    } catch {}
    emlWorkerInstance = null;
    emlWorkerApi = null;
  }
  rejectPendingEmlCalls(reason);
}

function raceWorkerCall<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Operación cancelada'));
      return;
    }
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      pendingEmlRejectors.delete(onFail);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const onFail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onAbort = () => onFail(new Error('Operación cancelada'));
    pendingEmlRejectors.add(onFail);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => onFail(new Error('EML Worker timeout')), EML_WORKER_TIMEOUT_MS);

    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      (err) => onFail(err instanceof Error ? err : new Error(String(err)))
    );
  });
}

function isEmlWorkerTimeoutError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '');
  return /timeout/i.test(msg);
}

function isEmlWorkerTransportError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '');
  if (/timeout/i.test(msg)) return false;
  return /worker|messageerror|datacloneerror|postmessage|terminated|failed to fetch|script|mime/i.test(msg);
}

async function parseCiscoWithWorkerAndZod(content: string, fileName: string, signal?: AbortSignal): Promise<any> {
  if (signal?.aborted) throw new Error('Operación cancelada');
  const workerApi = getWorkerApi();
  if (workerApi) {
    try {
      return await raceWorkerCall(workerApi.processCiscoEmail(content, fileName), signal);
    } catch (workerErr) {
      if (signal?.aborted) throw workerErr;
      if (isEmlWorkerTimeoutError(workerErr)) {
        // Un archivo puntual excedió el timeout: reiniciar el worker limpio sin deshabilitarlo permanentemente
        terminateEmlWorker('EML Worker Cisco timeout respawn');
      } else if (isEmlWorkerTransportError(workerErr)) {
        emlWorkerDisabled = true;
        terminateEmlWorker('EML Worker Cisco fallback');
      }
      console.warn('Fallo en worker para Cisco eml, usando fallback síncrono:', workerErr);
    }
  }
  const raw = parseCiscoEml(content, fileName);
  const v = ParsedCiscoEmlSchema.safeParse(raw);
  return v.success ? v.data : raw;
}

async function parseJorgeWithWorkerAndZod(content: string, fileName: string, signal?: AbortSignal): Promise<any> {
  if (signal?.aborted) throw new Error('Operación cancelada');
  const workerApi = getWorkerApi();
  if (workerApi) {
    try {
      return await raceWorkerCall(workerApi.processJorgeEmail(content, fileName), signal);
    } catch (workerErr) {
      if (signal?.aborted) throw workerErr;
      if (isEmlWorkerTimeoutError(workerErr)) {
        // Un archivo puntual excedió el timeout: reiniciar el worker limpio sin deshabilitarlo permanentemente
        terminateEmlWorker('EML Worker Jorge timeout respawn');
      } else if (isEmlWorkerTransportError(workerErr)) {
        emlWorkerDisabled = true;
        terminateEmlWorker('EML Worker Jorge fallback');
      }
      console.warn('Fallo en worker para Jorge eml, usando fallback síncrono:', workerErr);
    }
  }
  const raw = parseJorgeEml(content, fileName);
  const v = ParsedJorgeEmlSchema.safeParse(raw);
  return v.success ? v.data : raw;
}

/**
 * Procesa archivos seleccionados mediante input HTML usando el pipeline compartido + Web Worker (Comlink) y validación Zod.
 * Devuelve el resultado detallado incluyendo errores aislados por archivo y estado de cancelación.
 */
export async function processFilesFromInputDetailed(
  files: FileList | File[],
  options: DsvIngestionPipelineOptions = {}
): Promise<DsvIngestionPipelineResult> {
  const fileArray = Array.from(files as ArrayLike<File>);
  const entries: DsvVirtualFileEntry[] = fileArray.map((file) => ({
    name: file.name,
    folder: classifyIngestionFolder(file.webkitRelativePath || file.name),
    lastModified: file.lastModified,
    readText: () => file.text(),
    readArrayBuffer: () => file.arrayBuffer(),
  }));

  const onAbort = () => {
    terminateEmlWorker();
  };
  if (options.signal) {
    options.signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    return await executeDsvIngestionPipeline(entries, {
      ...options,
      parseCiscoEmailFn: options.parseCiscoEmailFn ?? ((c, f) => parseCiscoWithWorkerAndZod(c, f, options.signal)),
      parseJorgeEmailFn: options.parseJorgeEmailFn ?? ((c, f) => parseJorgeWithWorkerAndZod(c, f, options.signal)),
    });
  } finally {
    if (options.signal) {
      options.signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * Procesa archivos seleccionados mediante input HTML usando Web Worker (Comlink) y validación Zod.
 * Compatible con Windows y POSIX tanto para archivos en subcarpetas cisco/ y jorge/.
 */
export async function processFilesFromInput(
  files: FileList | File[],
  options: DsvIngestionPipelineOptions = {}
): Promise<ConsolidatedDealRecord[]> {
  const result = await processFilesFromInputDetailed(files, options);
  return result.records;
}
