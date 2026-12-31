// ============================================================================
// CISCO AUTOMATED - OFFLINE FIRESTORE SYNC QUEUE (v2.11)
// Encola transacciones locales en IndexedDB cuando el usuario trabaja offline
// (por botón manual OFFLINE o caída de red) y permite subirlas bajo confirmación.
// ============================================================================

import { idbSet, idbGet, idbGetAll, idbDelete, STORES } from './indexedDbStorage';
import { getStorageActor } from './storageActor';
import {
  isManualOfflineMode,
  isNavigatorOffline,
  setFlushingOfflineQueueNow,
  notifyOfflineQueueChanged,
  notifyOfflineSyncCompleted,
} from './offlineModeManager';
import {
  getActiveProjectScopeKey,
  isDefaultFirebaseProject,
  captureProjectContext,
  isProjectContextCurrent,
} from '../../modules/cloud/firebaseConfig';

export type OfflineActionType =
  | 'save_estimate'
  | 'save_bo_tracking'
  | 'delete_bo_tracking'
  | 'save_pipeline_deal'
  | 'bulk_save_pipeline'
  | 'delete_pipeline_deal'
  | 'save_forecast_record'
  | 'bulk_save_forecast'
  | 'delete_forecast_record'
  | 'save_dsv_record'
  | 'delete_dsv_record'
  | 'save_ccwr_quote'
  | 'save_deal_reminder'
  | 'delete_deal_reminder'
  | 'save_sku_override'
  | 'save_ticket'
  | 'delete_ticket';

export interface OfflineQueueItem {
  id: string;
  action: OfflineActionType;
  projectScopeKey?: string;
  projectId?: string;
  ownerUsername?: string;
  entityKey?: string;
  moduleLabel?: string;
  summary?: string;
  payload: any;
  createdAt: number;
  updatedAt?: number;
  retryCount: number;
  lastError?: string;
}

export interface OfflineActionMetadata {
  entityKey?: string;
  moduleLabel?: string;
  summary?: string;
}

export function getOfflineModuleLabel(action: OfflineActionType): string {
  switch (action) {
    case 'save_estimate':
      return 'Estimates CCW';
    case 'save_bo_tracking':
    case 'delete_bo_tracking':
      return 'Tracking BO';
    case 'save_pipeline_deal':
    case 'bulk_save_pipeline':
    case 'delete_pipeline_deal':
      return 'Pipeline Comercial';
    case 'save_forecast_record':
    case 'bulk_save_forecast':
    case 'delete_forecast_record':
      return 'Forecast Comercial';
    case 'save_dsv_record':
    case 'delete_dsv_record':
      return 'Generador DSV';
    case 'save_ccwr_quote':
      return 'Cotizador CCW-R';
    case 'save_deal_reminder':
    case 'delete_deal_reminder':
      return 'Recordatorios Deal';
    case 'save_sku_override':
      return 'Reglas SKU';
    case 'save_ticket':
      return 'Feedback & Tickets';
    default:
      return 'Nube';
  }
}

function buildDefaultSummary(action: OfflineActionType, payload: any): string {
  if (!payload) return getOfflineModuleLabel(action);
  if (action === 'save_estimate') {
    const rec = payload?.record || payload;
    return `Estimate ${rec.estimateId || rec.headerInfo?.estimateId || rec.originalFileName || 'CCW'}`;
  }
  if (action === 'save_bo_tracking') {
    const rec = payload?.record || payload;
    return `BO ${rec.endCustomerName || rec.clientPoNumber || rec.id || ''}`.trim();
  }
  if (action === 'delete_bo_tracking') {
    return `Eliminar BO ${payload?.orderId || payload?.id || payload}`;
  }
  if (action === 'save_pipeline_deal') {
    const d = payload?.deal || payload;
    return `Deal ${d.partner || ''} - ${d.endUser || d.id || ''}`.trim();
  }
  if (action === 'bulk_save_pipeline') {
    const len = Array.isArray(payload) ? payload.length : payload?.deals?.length || 0;
    return `Lote Pipeline (${len} registros)`;
  }
  if (action === 'delete_pipeline_deal') {
    return `Eliminar Deal ${payload?.id || payload}`;
  }
  if (action === 'save_forecast_record') {
    const r = payload?.record || payload;
    return `Forecast ${r.partner || ''} - ${r.endUser || r.id || ''}`.trim();
  }
  if (action === 'bulk_save_forecast') {
    const len = Array.isArray(payload) ? payload.length : payload?.records?.length || 0;
    return `Lote Forecast (${len} registros)`;
  }
  if (action === 'delete_forecast_record') {
    return `Eliminar Forecast ${payload?.id || payload}`;
  }
  if (action === 'save_dsv_record') {
    const r = payload?.record || payload;
    return `DSV Deal ${r.dealId || ''} / SO ${r.soNumber || ''}`.trim();
  }
  if (action === 'save_ccwr_quote') {
    return `CCW-R #${payload?.headerInfo?.quoteNumber || 'Quote'}`;
  }
  if (action === 'save_deal_reminder') {
    const r = payload?.deal || payload;
    return `Deal Reminder ${r.dealId || r.endCustomerName || ''}`.trim();
  }
  return getOfflineModuleLabel(action);
}

/**
 * Determina si un ítem de la cola offline pertenece al proyecto Firebase activo.
 * Ítems heredados sin `projectScopeKey` se asocian únicamente al proyecto por defecto
 * para evitar contaminación cruzada al cambiar a otro proyecto.
 */
function itemBelongsToProjectScope(item: OfflineQueueItem, targetScopeKey: string): boolean {
  if (!item) return false;
  if (item.projectScopeKey && item.projectScopeKey.trim() !== '') {
    return item.projectScopeKey === targetScopeKey;
  }
  return isDefaultFirebaseProject(targetScopeKey);
}

let enqueueChain: Promise<unknown> = Promise.resolve();

export class OfflineQueuePersistenceError extends Error {
  constructor(cause?: unknown) {
    super('No se pudo guardar la operación pendiente en el almacenamiento de este equipo.', { cause });
    this.name = 'OfflineQueuePersistenceError';
  }
}

export async function persistOfflineQueueItem(item: OfflineQueueItem): Promise<void> {
  try {
    if (await idbSet(STORES.OFFLINE_QUEUE, item.id, item, { requireDurable: true })) return;
  } catch (error) {
    throw new OfflineQueuePersistenceError(error);
  }
  throw new OfflineQueuePersistenceError();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function mergeSaveTicketPayload(prevPayload: any, nextPayload: any): any {
  const prevTicket = isPlainObject(prevPayload?.ticket) ? prevPayload.ticket : undefined;
  const nextTicket = isPlainObject(nextPayload?.ticket) ? nextPayload.ticket : undefined;
  const prevPatch = isPlainObject(prevPayload?.patch) ? prevPayload.patch : undefined;
  const nextPatch = isPlainObject(nextPayload?.patch) ? nextPayload.patch : undefined;
  const nextId =
    nextPayload?.ticketId ||
    nextTicket?.id ||
    nextPayload?.id ||
    prevPayload?.ticketId ||
    prevTicket?.id ||
    prevPayload?.id;

  if (prevTicket && nextPatch) {
    return {
      ...prevPayload,
      ticket: { ...prevTicket, ...nextPatch },
    };
  }
  if (prevPatch && nextPatch) {
    return {
      ticketId: nextId,
      patch: { ...prevPatch, ...nextPatch },
    };
  }
  if (nextTicket) return nextPayload;
  if (!prevPatch && isPlainObject(prevPayload) && prevPayload.id && nextPatch) {
    return {
      ticket: { ...prevPayload, ...nextPatch },
    };
  }
  return nextPayload;
}

function mergeBulkPayload(action: OfflineActionType, prevPayload: any, nextPayload: any): any {
  const isPipeline = action === 'bulk_save_pipeline';
  const listKey = isPipeline ? 'deals' : 'records';
  const prevArr = Array.isArray(prevPayload) ? prevPayload : Array.isArray(prevPayload?.[listKey]) ? prevPayload[listKey] : [];
  const nextArr = Array.isArray(nextPayload) ? nextPayload : Array.isArray(nextPayload?.[listKey]) ? nextPayload[listKey] : [];
  const merged = new Map<string, any>();
  for (const row of prevArr) {
    const id = String(row?.id || '').trim();
    if (id) merged.set(id, row);
  }
  for (const row of nextArr) {
    const id = String(row?.id || '').trim();
    if (id) merged.set(id, row);
  }
  const combined = Array.from(merged.values());
  if (Array.isArray(nextPayload)) return combined;
  return { ...(prevPayload && typeof prevPayload === 'object' ? prevPayload : {}), ...(nextPayload && typeof nextPayload === 'object' ? nextPayload : {}), [listKey]: combined };
}

/**
 * Encola una acción de sincronización con la nube en el almacenamiento local del PC (IndexedDB),
 * aislada estrictamente por proyecto Firebase activo.
 * Serializa escrituras concurrentes y consolida ediciones del mismo `entityKey` (fusionando lotes bulk).
 */
export async function enqueueOfflineAction(
  action: OfflineActionType,
  payload: any,
  meta?: OfflineActionMetadata
): Promise<string> {
  const { projectScopeKey: activeScopeKey, projectId: activeProjectId } = captureProjectContext();
  const ownerUsername = getStorageActor();
  const work = async (): Promise<string> => {
    const existingItems = await getPendingOfflineActions({ projectScopeKey: activeScopeKey });
    const entityKey = meta?.entityKey;
    let effectivePayload = payload;

    const operationId = payload?.options?.operationId;
    const matching = entityKey ? existingItems.filter((item) => item.entityKey === entityKey && (
      action !== 'save_estimate' || (item.action === action && operationId && item.payload?.options?.operationId === operationId)
    )) : [];
    if (action === 'save_estimate' && matching.length > 0) return matching[0].id;
    const isTicketPatch =
      action === 'save_ticket' &&
      Boolean(payload && Object.hasOwn(payload, 'patch') && isPlainObject(payload.patch));
    if (isTicketPatch) {
      const pendingDelete = matching.find((prev) => prev.action === 'delete_ticket');
      if (pendingDelete) return pendingDelete.id;
    }
    let effectiveSummary: string | undefined;
    for (const prev of matching) {
      if ((action === 'bulk_save_pipeline' || action === 'bulk_save_forecast') && prev.action === action) {
        effectivePayload = mergeBulkPayload(action, prev.payload, effectivePayload);
      } else if (action === 'save_ticket' && prev.action === 'save_ticket') {
        const hadFullTicket =
          isPlainObject(prev.payload?.ticket) ||
          (!isPlainObject(prev.payload?.patch) && isPlainObject(prev.payload) && Boolean(prev.payload.id));
        effectivePayload = mergeSaveTicketPayload(prev.payload, effectivePayload);
        if (isTicketPatch && hadFullTicket && prev.summary) {
          effectiveSummary = prev.summary;
        }
      }
    }

    const now = Date.now();
    const lastEstimateTime = action === 'save_estimate' && entityKey
      ? existingItems.filter((item) => item.action === action && item.entityKey === entityKey).at(-1)?.createdAt
      : undefined;
    const id = `sync_${now}_${Math.random().toString(36).substring(2, 9)}`;
    const item: OfflineQueueItem = {
      id,
      action,
      projectScopeKey: activeScopeKey,
      projectId: activeProjectId,
      ...(ownerUsername ? { ownerUsername } : {}),
      entityKey,
      moduleLabel: meta?.moduleLabel || getOfflineModuleLabel(action),
      summary: effectiveSummary || meta?.summary || buildDefaultSummary(action, effectivePayload),
      payload: effectivePayload,
      createdAt: lastEstimateTime === undefined ? now : Math.max(now, lastEstimateTime + 1),
      updatedAt: now,
      retryCount: 0,
    };

    await persistOfflineQueueItem(item);
    for (const prev of matching) await idbDelete(STORES.OFFLINE_QUEUE, prev.id);
    notifyOfflineQueueChanged();
    console.log(`[OfflineQueue] Acción guardada en PC (${action} @ ${activeScopeKey}):`, id);
    return id;
  };
  const withLock = () => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    return locks ? locks.request(`cisco-offline-enqueue:${activeScopeKey}`, work) : work();
  };
  const next = enqueueChain.then(withLock, withLock);
  enqueueChain = next.catch(() => {});
  return next;
}

/**
 * Obtiene las acciones pendientes en la cola offline ordenadas cronológicamente,
 * filtradas por defecto al proyecto Firebase activo para evitar pérdida o mezcla entre BDs.
 */
export async function getPendingOfflineActions(options?: {
  allProjects?: boolean;
  projectScopeKey?: string;
}): Promise<OfflineQueueItem[]> {
  const scope = options?.projectScopeKey ?? getActiveProjectScopeKey();
  const items = await idbGetAll<OfflineQueueItem>(STORES.OFFLINE_QUEUE);
  const filtered = options?.allProjects
    ? items
    : items.filter((item) => itemBelongsToProjectScope(item, scope) &&
      String(item.ownerUsername || '') === getStorageActor());
  return filtered.sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Resumen agrupado por módulo para mostrar en el modal de confirmación al volver Online.
 */
export async function getOfflineQueueSummary(): Promise<{
  total: number;
  byModule: Record<string, number>;
  items: OfflineQueueItem[];
}> {
  const items = await getPendingOfflineActions();
  const byModule: Record<string, number> = {};
  for (const item of items) {
    const label = item.moduleLabel || getOfflineModuleLabel(item.action);
    byModule[label] = (byModule[label] || 0) + 1;
  }
  return {
    total: items.length,
    byModule,
    items,
  };
}

/**
 * Limpia manualmente solo la cola offline perteneciente al proyecto Firebase activo
 * (preserva colas pendientes de otros proyectos aislados).
 */
export async function clearOfflineQueue(): Promise<void> {
  const pending = await getPendingOfflineActions();
  for (const item of pending) {
    await idbDelete(STORES.OFFLINE_QUEUE, item.id);
  }
  notifyOfflineQueueChanged();
}

/**
 * Elimina de la cola offline cualquier elemento pendiente cuyo `entityKey` coincida
 * con alguna de las claves provistas (por ejemplo cuando el registro se subió con éxito en Modo Online).
 */
export async function removeQueuedOfflineActionsByEntity(entityKeys: string[], operationId?: string): Promise<number> {
  const normalizedTargets = new Set(
    entityKeys
      .map((k) => String(k || '').trim())
      .filter((k) => k.length > 0)
  );
  if (normalizedTargets.size === 0) return 0;

  const pending = await getPendingOfflineActions();
  let removedCount = 0;
  for (const item of pending) {
    if (item.entityKey && normalizedTargets.has(item.entityKey.trim()) &&
        (operationId === undefined || (item.action === 'save_estimate' && item.payload?.options?.operationId === operationId))) {
      await idbDelete(STORES.OFFLINE_QUEUE, item.id);
      removedCount += 1;
    }
  }
  if (removedCount > 0) {
    notifyOfflineQueueChanged();
  }
  return removedCount;
}

export async function removeQueuedActionsById(itemIds: string[]): Promise<void> {
  if (itemIds.length === 0) return;
  await Promise.all(itemIds.map((id) => idbDelete(STORES.OFFLINE_QUEUE, id)));
  notifyOfflineQueueChanged();
}

export { removeQueuedActionsById as removeQueuedDsvSaves };

type QueueResult = { ok: boolean; error?: string; updatedPayload?: any; estimateRevision?: { operationId: string; version: number } };

async function executeQueuedItem(item: OfflineQueueItem): Promise<QueueResult> {
  switch (item.action) {
    case 'save_estimate': {
      const rawRecord = item.payload?.record || item.payload;
      if (rawRecord?.isLocalOnly || rawRecord?.storageScope === 'local_only') {
        return { ok: true };
      }
      const { note: strayRecordNote, ...cleanRecord } = rawRecord || {};
      const { saveEstimateToCloud } = await import('../../modules/cloud/firestoreService');
      const baseOptions = item.payload?.options || {};
      const resolvedOptions = {
        ...baseOptions,
        preservePreviousVersions: true,
        replayOfflineVersion: true,
        ...(strayRecordNote && !baseOptions.note ? { note: String(strayRecordNote) } : {}),
        ...(item.payload?._forceOverwrite ? { autoIncrementIfExisting: false } : {}),
      };
      const res = await saveEstimateToCloud(cleanRecord, resolvedOptions);
      if (!res.success || res.syncStatus !== 'SYNCED') {
        return { ok: false, error: res.error || 'Firestore aún no disponible para Estimate' };
      }
      return {
        ok: true,
        ...(res.operationId && res.versionNumber !== undefined
          ? { estimateRevision: { operationId: res.operationId, version: res.versionNumber } }
          : {}),
      };
    }

    case 'save_bo_tracking': {
      const { pushBoTrackingToCloud } = await import('../../modules/bo/boTrackingService');
      const record = item.payload?.record || item.payload;
      const res = await pushBoTrackingToCloud(record);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'delete_bo_tracking': {
      const { pushBoTrackingDeleteToCloud } = await import('../../modules/bo/boTrackingService');
      const id =
        typeof item.payload === 'string'
          ? item.payload
          : item.payload?.orderId || item.payload?.id;
      if (!id) return { ok: true };
      const res = await pushBoTrackingDeleteToCloud(id);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'save_pipeline_deal': {
      const { pushPipelineDealToCloud } = await import('../../modules/pipeline/pipelineStorage');
      const deal = item.payload?.deal || item.payload;
      const res = await pushPipelineDealToCloud(deal);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'bulk_save_pipeline': {
      const { pushPipelineDealsBatchToCloud } = await import('../../modules/pipeline/pipelineStorage');
      const deals = Array.isArray(item.payload) ? item.payload : item.payload?.deals || [];
      const res = await pushPipelineDealsBatchToCloud(deals);
      if (res.success) return { ok: true };
      const updatedPayload =
        Array.isArray(res.failedDeals) && res.failedDeals.length > 0
          ? Array.isArray(item.payload)
            ? res.failedDeals
            : { ...item.payload, deals: res.failedDeals }
          : undefined;
      return { ok: false, error: res.error, updatedPayload };
    }

    case 'delete_pipeline_deal': {
      const { pushPipelineDeleteToCloud } = await import('../../modules/pipeline/pipelineStorage');
      const id = typeof item.payload === 'string' ? item.payload : item.payload?.id;
      if (!id) return { ok: true };
      const res = await pushPipelineDeleteToCloud(id);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'save_forecast_record': {
      const { pushForecastRecordToCloud } = await import('../../modules/forecast/forecastStorage');
      const rec = item.payload?.record || item.payload;
      const res = await pushForecastRecordToCloud(rec);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'bulk_save_forecast': {
      const { pushForecastRecordsBatchToCloud } = await import('../../modules/forecast/forecastStorage');
      const recs = Array.isArray(item.payload) ? item.payload : item.payload?.records || [];
      const res = await pushForecastRecordsBatchToCloud(recs);
      if (res.success) return { ok: true };
      const updatedPayload =
        Array.isArray(res.failedRecords) && res.failedRecords.length > 0
          ? Array.isArray(item.payload)
            ? res.failedRecords
            : { ...item.payload, records: res.failedRecords }
          : undefined;
      return { ok: false, error: res.error, updatedPayload };
    }

    case 'delete_forecast_record': {
      const { pushForecastDeleteToCloud } = await import('../../modules/forecast/forecastStorage');
      const id = typeof item.payload === 'string' ? item.payload : item.payload?.id;
      if (!id) return { ok: true };
      const res = await pushForecastDeleteToCloud(id);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'save_dsv_record': {
      const { saveDsvToCloud } = await import('../../modules/cloud/firestoreService');
      const rec = item.payload?.record || item.payload;
      const res = await saveDsvToCloud(rec, { queuedId: item.payload?.dsvRecordId, replay: true });
      if (res.offlineQueued) {
        return { ok: false, error: res.error || 'DSV pendiente de red' };
      }
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'delete_dsv_record': {
      const { deleteCloudDsv } = await import('../../modules/cloud/firestoreService');
      const res = await deleteCloudDsv(item.payload.id, { replay: true });
      return { ok: res.success, error: res.error };
    }

    case 'save_deal_reminder': {
      const { pushDealReminderToCloud } = await import('../../modules/bo/dealReminderService');
      const rec = item.payload?.deal || item.payload;
      const res = await pushDealReminderToCloud(rec);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'delete_deal_reminder': {
      const { pushDealReminderDeleteToCloud } = await import('../../modules/bo/dealReminderService');
      const id =
        typeof item.payload === 'string'
          ? item.payload
          : item.payload?.dealId || item.payload?.id;
      if (!id) return { ok: true };
      const res = await pushDealReminderDeleteToCloud(id);
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'save_sku_override': {
      const ruleRec = item.payload?.record || item.payload;
      if (!ruleRec || !ruleRec.sku) {
        return { ok: false, error: 'Payload inválido para regla SKU en cola offline' };
      }
      const { getFirestoreInstance } = await import('../../modules/cloud/firebaseConfig');
      const { db, isReady } = getFirestoreInstance();
      if (!isReady || !db) {
        return { ok: false, error: 'Firestore aún no disponible para Reglas SKU' };
      }
      const { publishSharedSkuRules } = await import('../../modules/cloud/firestoreService');
      const author = ruleRec.author || {
        username: 'offline_sync',
        fullName: 'Sincronización Offline',
        role: 'pm',
      };
      const res = await publishSharedSkuRules([ruleRec], author);
      if (res.syncedToCloud === false) {
        return { ok: false, error: res.error || 'No se pudo confirmar la regla SKU en la nube' };
      }
      if (res.error && res.error.includes('almacenamiento local')) {
        return { ok: false, error: res.error };
      }
      return res.success ? { ok: true } : { ok: false, error: res.error };
    }

    case 'delete_ticket': {
      const ticketId = typeof item.payload === 'string' ? item.payload : item.payload?.ticketId || item.payload?.id;
      if (!ticketId) return { ok: true };
      const { getFirestoreInstance } = await import('../../modules/cloud/firebaseConfig');
      const { db, isReady } = getFirestoreInstance();
      if (!isReady || !db) {
        return { ok: false, error: 'Firestore aún no disponible para eliminar ticket' };
      }
      const { doc, deleteDoc } = await import('../../modules/cloud/edgeFirestoreClient');
      await deleteDoc(doc(db, 'app_feedback_tickets', String(ticketId)));
      return { ok: true };
    }

    case 'save_ticket': {
      const hasPatchProp = Boolean(item.payload && Object.hasOwn(item.payload, 'patch') && item.payload.patch !== undefined);
      if (hasPatchProp && !isPlainObject(item.payload.patch)) {
        return { ok: false, error: 'Parche inválido para ticket en cola offline' };
      }
      const ticketObj = isPlainObject(item.payload?.ticket)
        ? item.payload.ticket
        : (!hasPatchProp && isPlainObject(item.payload) ? item.payload : null);
      const patchObj = hasPatchProp ? item.payload.patch : null;
      const ticketId = item.payload?.ticketId || ticketObj?.id || (!hasPatchProp ? item.payload?.id : undefined);
      if (!ticketId || (!patchObj && (!ticketObj || !ticketObj.id))) {
        return { ok: false, error: 'Payload inválido para ticket en cola offline' };
      }
      if (patchObj && Object.keys(patchObj).length === 0) {
        return { ok: true };
      }
      const { getFirestoreInstance } = await import('../../modules/cloud/firebaseConfig');
      const { db, isReady } = getFirestoreInstance();
      if (!isReady || !db) {
        return { ok: false, error: 'Firestore aún no disponible para Feedback/Tickets' };
      }
      const { doc, setDoc } = await import('../../modules/cloud/edgeFirestoreClient');
      const { sanitizeForFirestore } = await import('../../modules/cloud/firestoreService');
      const docPayload = patchObj ?? ticketObj!;
      await setDoc(doc(db, 'app_feedback_tickets', String(ticketId)), sanitizeForFirestore(docPayload), {
        merge: true,
      });
      return { ok: true };
    }

    case 'save_ccwr_quote': {
      const quote = item.payload?.quote || item.payload;
      if (quote?.headerInfo?.quoteNumber) {
        const { saveCcwrQuoteHistory } = await import('../../modules/ccwrQuote/ccwrStorage');
        await saveCcwrQuoteHistory(quote);
      }
      return { ok: true };
    }

    default:
      return {
        ok: false,
        error: `Acción offline no soportada para sincronización cloud: ${String(item.action)}`,
      };
  }
}

const MAX_OFFLINE_RETRIES = 5;
let activeFlushPromise: Promise<{
  successCount: number;
  failedCount: number;
  remainingCount: number;
  errors: string[];
}> | null = null;

/**
 * Procesa y envía a Firestore todos los registros encolados en IndexedDB.
 * Requiere consentimiento explícito del usuario (`hasUserConsent: true`).
 * NUNCA sube datos automáticamente sin autorización.
 */
export async function flushOfflineQueue(options?: {
  forceEvenIfManualOffline?: boolean;
  hasUserConsent?: boolean;
  resetRetries?: boolean;
  onProgress?: (processed: number, total: number, currentItem?: OfflineQueueItem) => void;
}): Promise<{
  successCount: number;
  failedCount: number;
  remainingCount: number;
  errors: string[];
}> {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    // Blindaje Estricto de Consentimiento del Usuario
    if (!options?.hasUserConsent) {
      const pending = await getPendingOfflineActions();
      console.warn(
        '[OfflineQueue] Subida bloqueada: Se requiere consentimiento explícito del usuario para enviar datos a la nube.'
      );
      return {
        successCount: 0,
        failedCount: 0,
        remainingCount: pending.length,
        errors: ['Se requiere confirmación o consentimiento explícito del usuario para sincronizar con la nube.'],
      };
    }

    if (isNavigatorOffline()) {
      const pending = await getPendingOfflineActions();
      return {
        successCount: 0,
        failedCount: 0,
        remainingCount: pending.length,
        errors: ['Sin conexión a internet en el equipo.'],
      };
    }

    if (!options?.forceEvenIfManualOffline && isManualOfflineMode()) {
      const pending = await getPendingOfflineActions();
      return {
        successCount: 0,
        failedCount: 0,
        remainingCount: pending.length,
        errors: ['Modo Offline manual activo. Cambia a Online para autorizar la subida.'],
      };
    }

    const flushProjectCtx = captureProjectContext();
    const flushActor = getStorageActor();
    const initialPending = await getPendingOfflineActions();
    if (initialPending.length === 0) {
      return { successCount: 0, failedCount: 0, remainingCount: 0, errors: [] };
    }

    let successCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    const runLockedFlush = async () => {
      // Leer cola fresca ya dentro del lock exclusivo para evitar carreras multi-pestaña
      const items = await getPendingOfflineActions();
      if (items.length === 0) {
        return;
      }
      console.log(`[OfflineQueue] Procesando ${items.length} acciones pendientes hacia la nube (${flushProjectCtx.projectScopeKey})...`);

      // Asegurar sesión Firebase Auth fresca antes de iniciar el envío del lote
      try {
        const { ensureFirebaseAuthSession } = await import('../../modules/cloud/firebaseConfig');
        await ensureFirebaseAuthSession({ forceRefresh: true }).catch(() => false);
      } catch {}

      setFlushingOfflineQueueNow(true);
      const blockedEstimates = new Set<string>();
      try {
        for (let idx = 0; idx < items.length; idx++) {
          if (!isProjectContextCurrent(flushProjectCtx) || flushActor !== getStorageActor()) {
            errors.push('Cambio de proyecto Firebase detectado durante la sincronización: envío detenido para evitar cruce de datos.');
            break;
          }
          const queued = items[idx];
          const item = await idbGet<OfflineQueueItem>(STORES.OFFLINE_QUEUE, queued.id).catch(() => null);
          const estimateKey = item?.action === 'save_estimate' ? item.entityKey : undefined;
          if (!item || String(item.ownerUsername || '') !== flushActor || (estimateKey && blockedEstimates.has(estimateKey))) {
            options?.onProgress?.(idx + 1, items.length, queued);
            continue;
          }
          const itemVersionTs = item.updatedAt || item.createdAt || 0;
          options?.onProgress?.(idx, items.length, item);
          if (options?.resetRetries) {
            item.retryCount = 0;
          }
          if (!options?.resetRetries && (item.retryCount || 0) >= MAX_OFFLINE_RETRIES) {
            if (estimateKey) blockedEstimates.add(estimateKey);
            failedCount++;
            errors.push(
              `${item.summary || item.action}: Máximo de reintentos (${MAX_OFFLINE_RETRIES}) alcanzado (${item.lastError || 'error persistente'}).`
            );
            options?.onProgress?.(idx + 1, items.length, item);
            continue;
          }
          try {
            const res = await executeQueuedItem(item);
            if (res.ok) {
              if (estimateKey && res.estimateRevision) {
                const currentQueue = await getPendingOfflineActions({ projectScopeKey: flushProjectCtx.projectScopeKey });
                const pending = currentQueue.find((candidate) => candidate.id !== item.id &&
                  candidate.action === 'save_estimate' && candidate.entityKey === estimateKey);
                if (pending) {
                  const record = pending.payload?.record || pending.payload;
                  const nextVersion = Math.max(Number(record.activeVersion) || 0, res.estimateRevision.version + 1);
                  const nextRecord = nextVersion === record.activeVersion ? record : {
                    ...record, activeVersion: nextVersion, activeVersionTag: `v${nextVersion}`,
                  };
                  await persistOfflineQueueItem({
                    ...pending,
                    payload: {
                      ...(pending.payload?.record ? pending.payload : {}),
                      record: nextRecord,
                      options: { ...pending.payload?.options, expectedCloudRevision: res.estimateRevision },
                    },
                  });
                }
              }
              // Verificar si la entidad recibió una edición concurrente mientras se subía
              const latestQueued = await idbGet<OfflineQueueItem>(STORES.OFFLINE_QUEUE, item.id).catch(() => null);
              if (!latestQueued || (latestQueued.updatedAt || latestQueued.createdAt || 0) <= itemVersionTs) {
                await idbDelete(STORES.OFFLINE_QUEUE, item.id);
              }
              successCount++;
            } else {
              if (estimateKey) blockedEstimates.add(estimateKey);
              const errMsg = res.error || 'Fallo desconocido al subir cambio offline';
              const isNonRetryableAuth = /permission-denied|permisos insuficientes|missing or insufficient permissions/i.test(errMsg);
              const latestQueued = await idbGet<OfflineQueueItem>(STORES.OFFLINE_QUEUE, item.id).catch(() => null);
              if (latestQueued && (latestQueued.updatedAt || latestQueued.createdAt || 0) <= itemVersionTs) {
                if (res.updatedPayload !== undefined) {
                  item.payload = res.updatedPayload;
                }
                item.retryCount = isNonRetryableAuth ? MAX_OFFLINE_RETRIES : item.retryCount + 1;
                item.lastError = errMsg;
                item.updatedAt = Date.now();
                await persistOfflineQueueItem(item);
              }
              failedCount++;
              errors.push(`${item.summary || item.action}: ${errMsg}`);
            }
          } catch (err: any) {
            if (estimateKey) blockedEstimates.add(estimateKey);
            const errMsg = err?.message || String(err);
            const isNonRetryableAuth = /permission-denied|permisos insuficientes|missing or insufficient permissions/i.test(errMsg);
            const latestQueued = await idbGet<OfflineQueueItem>(STORES.OFFLINE_QUEUE, item.id).catch(() => null);
            if (latestQueued && (latestQueued.updatedAt || latestQueued.createdAt || 0) <= itemVersionTs) {
              item.retryCount = isNonRetryableAuth ? MAX_OFFLINE_RETRIES : item.retryCount + 1;
              item.lastError = errMsg;
              item.updatedAt = Date.now();
              await persistOfflineQueueItem(item).catch((error) => errors.push(error.message));
            }
            failedCount++;
            errors.push(`${item.summary || item.action}: ${errMsg}`);
          }
          options?.onProgress?.(idx + 1, items.length, item);
        }
      } finally {
        setFlushingOfflineQueueNow(false);
        notifyOfflineQueueChanged();
      }
    };

    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks && typeof locks.request === 'function') {
      await locks.request(`cisco-offline-flush:${flushProjectCtx.projectScopeKey}`, { mode: 'exclusive' }, runLockedFlush);
    } else {
      await runLockedFlush();
    }

    const remaining = (await getPendingOfflineActions()).length;
    notifyOfflineSyncCompleted({ uploadedCount: successCount, failedCount });
    console.log(
      `[OfflineQueue] Flush completado: ${successCount} exitosas, ${failedCount} fallidas, ${remaining} restantes.`
    );
    return { successCount, failedCount, remainingCount: remaining, errors };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}

/**
 * Inicializa los listeners nativos de online/offline.
 * NUNCA sube cambios automáticamente a la nube.
 * Al reconectar o cambiar de red, únicamente notifica al frontend para actualizar insignias
 * y preservar todos los datos localmente en el PC hasta que el usuario decida subirlos con su consentimiento.
 */
export function initOfflineSyncListeners(_onSyncSuccess?: (count: number) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleOnline = async () => {
    console.log(
      '[OfflineQueue] Conexión de red detectada. Cola offline se mantiene local protegida a la espera de consentimiento explícito del usuario.'
    );
    notifyOfflineQueueChanged();
  };

  window.addEventListener('online', handleOnline);

  return () => {
    window.removeEventListener('online', handleOnline);
  };
}
