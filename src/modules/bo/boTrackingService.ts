// ============================================================================
// CISCO AUTOMATED v2.1 - BO ORDER TRACKING SERVICE (FIRESTORE + INDEXEDDB + EVENT LOG)
// Implements Item 11 (IndexedDB Collection Store), Item 12 (Idempotent Event Log), Item 15 (Project Scope)
// ============================================================================

import { SEED_BO_ORDERS } from './boTrackingSeeds';
import {
  collection,
  doc,
  getDocs,
  getDocFromServer,
  setDoc,
  deleteDoc,
  writeBatch,
} from '../cloud/edgeFirestoreClient';
import {
  getFirestoreInstance,
  ensureFirebaseAuthSession,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  removeProjectScopedStorage,
  registerProjectScopedCleanup,
} from '../cloud/firebaseConfig';
import {
  BoOrderTrackingRecord,
  BoOrderedLine,
  BoStage,
  CourierProvider,
  getCourierTrackingUrl,
  BoDailyNote,
  isRealPoNumber,
  isRealSoNumber,
  hasAssignedBoSalesOrder,
  getEffectivePoAddedDate,
  getEffectiveSoAddedDate,
} from './boTrackingTypes';
import { ProcessedEstimateResult } from '../../core/types';
import { BoLineItem, normalizeBasePartNumber } from './boTypes';
import { roundQuoteAmount } from '../../core/calculations';
import { sanitizeForFirestore, withTimeout } from '../cloud/firestoreService';
import { detectSkuCategory } from '../dsv/dsvSkuClassifier';
import { isAppOffline } from '../../core/storage/offlineModeManager';
import {
  enqueueOfflineAction,
  removeQueuedOfflineActionsByEntity,
} from '../../core/storage/offlineSyncQueue';
import { estimateMirrorScope as commercialCacheScope, getEstimatesMirrorSnapshot } from '../../hooks/useEstimatesMirror';
import {
  getCollectionRecordsSync,
  hydrateAndMigrateCollection,
  putCollectionRecordsBatch,
  deleteCollectionRecord,
  appendEntityEventAtomic,
  mergeAndQueryEntityEvents,
  EventQueryOptions,
  EntityHistoryEvent,
} from '../storage/indexedDbCollectionStore';

const BO_TRACKING_COLLECTION = 'bo_order_tracking';
const LOCAL_BO_TRACKING_PRIMARY_KEY = 'cisco_bo_order_tracking_cache_v2';
const LOCAL_BO_TRACKING_VAULT_KEY = 'cisco_bo_order_tracking_vault_v1';
const LOCAL_BO_TRACKING_LEGACY_KEY = 'cisco_bo_order_tracking_cache_v1';
const LOCAL_BO_TRACKING_DELETED_KEY = 'cisco_bo_order_tracking_deleted_ids_v1';
const LOCAL_BO_TRACKING_INIT_KEY = 'cisco_bo_order_tracking_initialized_flag_v1';

// ----------------------------------------------------------------------------
// Local Storage Multi-Tier Vault, IndexedDB & Idempotent Event Helpers
// ----------------------------------------------------------------------------
let inMemoryTrackingCache: BoOrderTrackingRecord[] = [];
let inMemoryScopeKey: string = '';

registerProjectScopedCleanup(() => {
  inMemoryTrackingCache = [];
  inMemoryScopeKey = '';
});

export interface DsvBodegaRowInput {
  sku?: string;
  partNumber?: string;
  detectedType?: string;
  overrideType?: string;
  productQuantity?: number;
  soLineNum?: string;
  ciscoStandardPartNumber?: string;
}

/**
 * Determina la bodega correcta a partir de las líneas de un DSV:
 * - Si existe al menos 1 ítem de hardware activo -> 'E1' (Bodega física ENEA)
 * - Si el 100% de las líneas son intangibles (subscription/service) -> 'ED' (Bodega digital)
 */
export function detectBodegaFromDsvRows(rows?: DsvBodegaRowInput[]): 'E1' | 'ED' | undefined {
  if (!Array.isArray(rows) || rows.length === 0) return undefined;
  const activeRows = rows.filter((r) => Number(r.productQuantity ?? 1) > 0);
  const targetRows = activeRows.length > 0 ? activeRows : rows;
  const hasHardware = targetRows.some((r) => {
    const skuCode = String(r.sku || r.partNumber || r.ciscoStandardPartNumber || '').trim();
    const effectiveCategory =
      r.overrideType ||
      r.detectedType ||
      (skuCode ? detectSkuCategory(skuCode) : undefined);
    return effectiveCategory === 'hardware';
  });
  return hasHardware ? 'E1' : 'ED';
}

function findBodegaFromLocalDsvOrEstimateCaches(
  dealId?: string,
  soNumber?: string,
  estimateId?: string,
  poNumber?: string,
  scopeKey?: string
): 'E1' | 'ED' | undefined {
  const cleanDeal = String(dealId || '').trim();
  const cleanSo = String(soNumber || '').trim();
  const cleanEst = String(estimateId || '').trim();
  const cleanPo = String(poNumber || '').trim();

  // 1. Buscar en caché local de DSVs exportados/guardados
  try {
    if (typeof localStorage !== 'undefined') {
      const dsvKeys = ['cisco_cloud_dsv_cache_v2', 'cisco_dsv_permanent_vault_v1'];
      for (const k of dsvKeys) {
        const raw = readProjectScopedStorage(k, scopeKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) continue;
        const matchedDsv = parsed.find((d: any) => {
          if (!d) return false;
          if (cleanDeal && cleanDeal !== 'DEAL-N/A' && d.dealId === cleanDeal) return true;
          if (cleanSo && d.soNumber === cleanSo) return true;
          if (cleanEst && d.dealId === cleanEst) return true;
          if (cleanPo && isRealPoNumber(cleanPo) && d.poNumber === cleanPo) return true;
          return false;
        });
        if (matchedDsv && Array.isArray(matchedDsv.items) && matchedDsv.items.length > 0) {
          const detected = detectBodegaFromDsvRows(matchedDsv.items);
          if (detected) return detected;
        }
      }
    }
  } catch {}

  // 2. Buscar en caché mirror de Estimates guardados
  try {
    const estimates = getEstimatesMirrorSnapshot();
    const matchedEst = estimates.find((e) => {
      if (!e) return false;
      if (cleanEst && e.estimateId === cleanEst) return true;
      if (cleanDeal && cleanDeal !== 'DEAL-N/A' && e.dealId === cleanDeal) return true;
      return false;
    });
    if (matchedEst && Array.isArray(matchedEst.items) && matchedEst.items.length > 0) {
      const activeItems = matchedEst.items.filter((it) => (Number(it.qty) || 0) > 0);
      if (activeItems.length > 0) {
        return activeItems.some((it) => !it.isIntangible) ? 'E1' : 'ED';
      }
    }
  } catch {}

  return undefined;
}

export function autoRepairBoRecordBodega(
  record: BoOrderTrackingRecord,
  scopeKey?: string
): { record: BoOrderTrackingRecord; changed: boolean } {
  if (!record || record.bodegaDestino === 'E1') {
    return { record, changed: false };
  }

  // Si ya tiene guía física FedEx/UPS/DHL o sin bodega, es un despacho físico E1
  const hasPhysicalTracking = Boolean(record.courierTrackingNumber && record.courierTrackingNumber.trim().length >= 5);
  if (hasPhysicalTracking) {
    return {
      record: { ...record, bodegaDestino: 'E1' },
      changed: true,
    };
  }

  // Si fue creado vía DSV o no tiene bodega asignada, contrastar con caché DSV/Estimates
  const isDsvOrMissing = record.estimateVersionTag === 'DSV' || !record.bodegaDestino;
  if (isDsvOrMissing) {
    const detected = findBodegaFromLocalDsvOrEstimateCaches(
      record.dealId,
      record.ciscoSoNumber,
      record.estimateId,
      record.clientPoNumber,
      scopeKey
    );
    if (detected === 'E1' || (!record.bodegaDestino && detected)) {
      return {
        record: { ...record, bodegaDestino: detected || 'E1' },
        changed: true,
      };
    }
  }

  return { record, changed: false };
}

/**
 * Estampa y preserva las fechas de ingreso real de OC y SO Cisco en un registro BO.
 */
export function applyPoAndSoTimestamps(
  record: BoOrderTrackingRecord,
  previous?: BoOrderTrackingRecord,
  nowIso: string = new Date().toISOString()
): BoOrderTrackingRecord {
  const next: BoOrderTrackingRecord = { ...record };

  const prevPo = String(previous?.clientPoNumber || '').trim();
  const currPo = String(next.clientPoNumber || '').trim();
  if (isRealPoNumber(currPo)) {
    const poChanged = Boolean(previous) && prevPo !== currPo;
    const explicitCustomPoDate =
      Boolean(next.clientPoAddedAt) && next.clientPoAddedAt !== previous?.clientPoAddedAt;
    if (!explicitCustomPoDate) {
      if (next.clientPoAddedAt && !poChanged) {
        // Mantiene timestamp previo
      } else if (previous && !poChanged) {
        next.clientPoAddedAt = previous.clientPoAddedAt || getEffectivePoAddedDate(previous) || nowIso;
      } else {
        next.clientPoAddedAt = nowIso;
      }
    }
  }

  const prevSo = String(previous?.ciscoSoNumber || '').trim();
  const currSo = String(next.ciscoSoNumber || '').trim();
  if (isRealSoNumber(currSo)) {
    const soChanged = Boolean(previous) && prevSo !== currSo;
    const explicitCustomSoDate =
      Boolean(next.ciscoSoAddedAt) && next.ciscoSoAddedAt !== previous?.ciscoSoAddedAt;
    if (!explicitCustomSoDate) {
      if (next.ciscoSoAddedAt && !soChanged) {
        // Mantiene timestamp previo
      } else if (previous && !soChanged) {
        next.ciscoSoAddedAt = previous.ciscoSoAddedAt || getEffectiveSoAddedDate(previous) || nowIso;
      } else {
        next.ciscoSoAddedAt = nowIso;
      }
    }
  }

  return next;
}

/**
 * Merges a BO order's inline `notes` array with the idempotent event store so concurrent
 * additions never overwrite each other and duplicate retries are deduplicated (Item 12).
 */
export function reconcileBoOrderNotesWithEventStore(
  record: BoOrderTrackingRecord,
  projectScope?: string
): BoOrderTrackingRecord {
  if (!record || !record.id) return record;
  const mergedEvents = mergeAndQueryEntityEvents(
    'BO_TRACKING',
    record.id,
    (record.notes || []).map((n) => ({
      id: n.id,
      date: n.date,
      author: n.author,
      stage: n.stage,
      comment: n.comment,
    })),
    { direction: 'asc', projectScope }
  );

  const notes: BoDailyNote[] = mergedEvents.map((evt) => ({
    id: evt.id,
    date: evt.createdAt,
    author: evt.author,
    stage: (evt.actionOrStage as BoStage) || record.currentStage,
    comment: evt.comment,
  }));

  return {
    ...record,
    notes,
  };
}

export function getBoOrderEventsPaginated(
  orderId: string,
  options?: EventQueryOptions
): EntityHistoryEvent[] {
  const existing = getLocalBoTrackingCache().find((r) => r.id === orderId);
  return mergeAndQueryEntityEvents(
    'BO_TRACKING',
    orderId,
    (existing?.notes || []).map((n) => ({
      id: n.id,
      date: n.date,
      author: n.author,
      stage: n.stage,
      comment: n.comment,
    })),
    options
  );
}

export function getDeletedBoTrackingIds(projectId?: string): Set<string> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = readProjectScopedStorage(LOCAL_BO_TRACKING_DELETED_KEY, commercialCacheScope(projectId));
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr);
      }
    }
  } catch {}
  return new Set();
}

export function addDeletedBoTrackingId(id: string, projectId?: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const deleted = getDeletedBoTrackingIds(projectId);
      deleted.add(id);
      writeProjectScopedStorage(
        LOCAL_BO_TRACKING_DELETED_KEY,
        JSON.stringify(Array.from(deleted)),
        commercialCacheScope(projectId)
      );
    }
  } catch {}
}

export function getLocalBoTrackingCache(projectId?: string): BoOrderTrackingRecord[] {
  const scopeKey = commercialCacheScope(projectId);
  const deletedIds = getDeletedBoTrackingIds(scopeKey);
  const map = new Map<string, BoOrderTrackingRecord>();

  // 1. Read from IndexedDB collection mirror (Item 11)
  const idbRecords = getCollectionRecordsSync<BoOrderTrackingRecord>('bo_trackings', scopeKey);
  for (const item of idbRecords) {
    if (item && item.id && !deletedIds.has(item.id)) {
      map.set(item.id, reconcileBoOrderNotesWithEventStore(item, scopeKey));
    }
  }

  const keysToRead = [
    LOCAL_BO_TRACKING_LEGACY_KEY,
    LOCAL_BO_TRACKING_VAULT_KEY,
    LOCAL_BO_TRACKING_PRIMARY_KEY,
  ];

  try {
    if (typeof localStorage !== 'undefined') {
      for (const k of keysToRead) {
        const raw = readProjectScopedStorage(k, scopeKey);
        if (raw) {
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            for (const item of list) {
              if (item && item.id && !deletedIds.has(item.id)) {
                const reconciledItem = reconcileBoOrderNotesWithEventStore(item, scopeKey);
                const existing = map.get(reconciledItem.id);
                if (!existing) {
                  map.set(reconciledItem.id, reconciledItem);
                } else {
                  const existingTs = existing.updatedAt || existing.createdAt || '';
                  const itemTs = reconciledItem.updatedAt || reconciledItem.createdAt || '';
                  const combinedNotes = reconcileBoOrderNotesWithEventStore(
                    {
                      ...(itemTs >= existingTs ? reconciledItem : existing),
                      notes: [...(existing.notes || []), ...(reconciledItem.notes || [])],
                    },
                    scopeKey
                  );
                  map.set(reconciledItem.id, combinedNotes);
                }
              }
            }
          }
        }
      }
    }
  } catch {}

  // Si hay datos en memoria del mismo scope que no están en localStorage, incluirlos
  if (inMemoryScopeKey === scopeKey) {
    for (const mem of inMemoryTrackingCache) {
      if (mem && mem.id && !deletedIds.has(mem.id) && !map.has(mem.id)) {
        map.set(mem.id, reconcileBoOrderNotesWithEventStore(mem, scopeKey));
      }
    }
  }

  const result = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );

  return result.length > 0 ? result : inMemoryScopeKey === scopeKey ? inMemoryTrackingCache : [];
}

const LOCAL_BO_TRACKING_MAX_BYTES = 20_000;

export function saveLocalBoTrackingCache(
  records: BoOrderTrackingRecord[],
  projectId?: string
): void {
  const scopeKey = commercialCacheScope(projectId);
  const deletedIds = getDeletedBoTrackingIds(scopeKey);
  const cleanRecords = records
    .filter((r) => r && r.id && !deletedIds.has(r.id))
    .map((r) => reconcileBoOrderNotesWithEventStore(r, scopeKey));
  inMemoryTrackingCache = [...cleanRecords];
  inMemoryScopeKey = scopeKey;

  // Persist per-record in IndexedDB collection store + SQLite (Item 11)
  putCollectionRecordsBatch(
    'bo_trackings',
    cleanRecords.map((r) => ({ id: r.id, record: r })),
    { projectScope: scopeKey, replaceAllInScope: true }
  ).catch(() => {});

  try {
    if (typeof localStorage !== 'undefined') {
      const json = JSON.stringify(cleanRecords);
      removeProjectScopedStorage(LOCAL_BO_TRACKING_VAULT_KEY, scopeKey);
      removeProjectScopedStorage(LOCAL_BO_TRACKING_LEGACY_KEY, scopeKey);
      if (json.length <= LOCAL_BO_TRACKING_MAX_BYTES) {
        writeProjectScopedStorage(LOCAL_BO_TRACKING_PRIMARY_KEY, json, scopeKey);
      } else {
        removeProjectScopedStorage(LOCAL_BO_TRACKING_PRIMARY_KEY, scopeKey);
      }
      writeProjectScopedStorage(LOCAL_BO_TRACKING_INIT_KEY, 'true', scopeKey);
    }
  } catch {}
}

// ----------------------------------------------------------------------------
// Semillas de Demostración Iniciales (Realistic Intcomex Chile BO Tracking)
// ----------------------------------------------------------------------------


function mergeBoDailyNotes(a?: BoDailyNote[], b?: BoDailyNote[]): BoDailyNote[] {
  const byKey = new Map<string, BoDailyNote>();
  for (const note of [...(a || []), ...(b || [])]) {
    if (!note) continue;
    const key = note.id
      ? `id:${note.id}`
      : `${note.date || ''}|${note.author || ''}|${note.stage || ''}|${note.comment || ''}`;
    if (!byKey.has(key)) byKey.set(key, note);
  }
  return Array.from(byKey.values()).sort(
    (x, y) => new Date(x.date || 0).getTime() - new Date(y.date || 0).getTime()
  );
}

// ----------------------------------------------------------------------------
// Operaciones CRUD Principales
// ----------------------------------------------------------------------------

/**
 * Obtiene todas las órdenes de seguimiento BO con fusión bidireccional inteligente,
 * soporte completo para Modo Offline y auto-reparación de bodegas DSV mal clasificadas.
 */
const BO_CLOUD_SYNC_TTL_MS = 30_000;
let boTrackingsInFlight: Promise<BoOrderTrackingRecord[]> | null = null;
let lastBoCloudSyncAt = 0;
let lastBoCloudSyncScope = '';

/** Commercial reports read BO snapshots without repair, seed creation or cloud writes. */
export async function readBoTrackingsForReport(): Promise<{
  orders: BoOrderTrackingRecord[];
  source: 'cloud' | 'local' | 'unavailable';
  truncated?: boolean;
}> {
  const scope = commercialCacheScope();
  const seeds = new Set(SEED_BO_ORDERS.map(({ id }) => id));
  const deleted = getDeletedBoTrackingIds(scope);
  const eligible = (order: BoOrderTrackingRecord) => order.id && !seeds.has(order.id) && !deleted.has(order.id);
  const { db, isReady } = getFirestoreInstance();
  if (!isAppOffline() && isReady && db) {
    try {
      await ensureFirebaseAuthSession().catch(() => false);
      const snapshot = await getDocs(collection(db, BO_TRACKING_COLLECTION));
      if (scope !== commercialCacheScope()) return { orders: [], source: 'unavailable' };
      const orders = snapshot.docs.map((entry) => {
        const order = entry.data() as BoOrderTrackingRecord;
        return { ...order, id: order.id || entry.id };
      }).filter(eligible);
      return { orders, source: 'cloud', truncated: snapshot.truncated };
    } catch {
      // The report labels local coverage explicitly when the current cloud snapshot is unavailable.
    }
  }
  if (scope !== commercialCacheScope()) return { orders: [], source: 'unavailable' };
  const orders = getLocalBoTrackingCache(scope).filter(eligible);
  return { orders, source: orders.length ? 'local' : 'unavailable' };
}

export async function getBoTrackings(
  forceRefresh = false,
  options?: { bypassOfflineGate?: boolean }
): Promise<BoOrderTrackingRecord[]> {
  const scopeKey = commercialCacheScope();
  if (!forceRefresh && !options?.bypassOfflineGate && boTrackingsInFlight && lastBoCloudSyncScope === scopeKey) {
    return boTrackingsInFlight;
  }

  const run = (async (): Promise<BoOrderTrackingRecord[]> => {
    await hydrateAndMigrateCollection<BoOrderTrackingRecord>(
      'bo_trackings',
      [LOCAL_BO_TRACKING_PRIMARY_KEY, LOCAL_BO_TRACKING_VAULT_KEY, LOCAL_BO_TRACKING_LEGACY_KEY],
      (r) => String(r?.id || ''),
      scopeKey
    ).catch(() => null);
    const rawLocalRecords = getLocalBoTrackingCache(scopeKey);
    const deletedIds = getDeletedBoTrackingIds(scopeKey);

    let localRepairedAny = false;
    const localRecords = rawLocalRecords.map((lr) => {
      const repaired = autoRepairBoRecordBodega(lr, scopeKey);
      if (repaired.changed) localRepairedAny = true;
      return repaired.record;
    });

    if (localRepairedAny && localRecords.length > 0) {
      saveLocalBoTrackingCache(localRecords, scopeKey);
    }

    // En modo Offline (manual o sin red), operar exclusivamente con la bóveda local del PC
    if (!options?.bypassOfflineGate && isAppOffline()) {
      if (localRecords.length > 0) {
        return localRecords;
      }
      // Protección anti-pérdida de BD: si la caché está vacía pero no hay eliminaciones totales, auto-hidratar con semillas maestras
      const hasUserDeletedAllSeedsOffline = SEED_BO_ORDERS.length > 0 && SEED_BO_ORDERS.every((s) => deletedIds.has(s.id));
      if (!hasUserDeletedAllSeedsOffline) {
        saveLocalBoTrackingCache(SEED_BO_ORDERS, scopeKey);
        return SEED_BO_ORDERS;
      }
      return [];
    }

    if (
      !forceRefresh &&
      lastBoCloudSyncScope === scopeKey &&
      Date.now() - lastBoCloudSyncAt < BO_CLOUD_SYNC_TTL_MS &&
      localRecords.length > 0
    ) {
      return localRecords;
    }

    try {
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        await ensureFirebaseAuthSession().catch(() => false);
        // Consultar colección completa sin orderBy para no omitir documentos sin campo createdAt indexado
        const snapshot = await getDocs(collection(db, BO_TRACKING_COLLECTION));
        if (scopeKey !== commercialCacheScope()) return [];

        const cloudRecords: BoOrderTrackingRecord[] = [];
        const pendingSyncToCloudMap = new Map<string, BoOrderTrackingRecord>();

        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as BoOrderTrackingRecord;
          const docId = data?.id || docSnap.id;
          if (!docId) return;
          if (deletedIds.has(docId)) {
            deleteDoc(doc(db, BO_TRACKING_COLLECTION, docId)).catch(() => {});
            return;
          }
          const normalizedCloud: BoOrderTrackingRecord = { ...data, id: docId };
          const repairedCloud = autoRepairBoRecordBodega(normalizedCloud, scopeKey);
          if (repairedCloud.changed) {
            pendingSyncToCloudMap.set(docId, repairedCloud.record);
          }
          cloudRecords.push(repairedCloud.record);
        });

        const mergedMap = new Map<string, BoOrderTrackingRecord>();
        for (const cr of cloudRecords) {
          mergedMap.set(cr.id, cr);
        }

        const boSeedIds = new Set(SEED_BO_ORDERS.map((s) => s.id));
        let pendingBoIds = new Set<string>();
        try {
          const { getPendingOfflineActions } = await import('../../core/storage/offlineSyncQueue');
          const queued = await getPendingOfflineActions();
          pendingBoIds = new Set(
            queued
              .filter(
                (q) =>
                  typeof q.entityKey === 'string' &&
                  (q.entityKey.startsWith('bo:') || q.entityKey.startsWith('bo_order:'))
              )
              .map((q) => {
                const key = String(q.entityKey);
                return key.startsWith('bo_order:')
                  ? key.slice('bo_order:'.length)
                  : key.slice('bo:'.length);
              })
          );
        } catch {}
        for (const lr of localRecords) {
          if (deletedIds.has(lr.id)) continue;

          const existingCloud = mergedMap.get(lr.id);
          if (!existingCloud) {
            // Solo preservar/re-subir si tiene escritura offline pendiente (evita resucitar registros borrados por otro usuario)
            if (!boSeedIds.has(lr.id) && pendingBoIds.has(lr.id)) {
              mergedMap.set(lr.id, lr);
              pendingSyncToCloudMap.set(lr.id, lr);
            }
          } else {
            const preferE1 =
              lr.bodegaDestino === 'E1' && existingCloud.bodegaDestino === 'ED';

            const mergedNotes = mergeBoDailyNotes(existingCloud.notes, lr.notes);
            if (lr.currentStage === 'DELIVERED' && existingCloud.currentStage !== 'DELIVERED') {
              const nextRec = preferE1
                ? { ...lr, bodegaDestino: 'E1' as const, notes: mergedNotes }
                : { ...lr, notes: mergedNotes };
              mergedMap.set(lr.id, nextRec);
              pendingSyncToCloudMap.set(lr.id, nextRec);
            } else {
              const localTs = lr.updatedAt || lr.createdAt || '';
              const cloudTs = existingCloud.updatedAt || existingCloud.createdAt || '';
              if (localTs >= cloudTs) {
                const nextRec: BoOrderTrackingRecord = {
                  ...lr,
                  notes: mergedNotes,
                  bodegaDestino: preferE1 ? 'E1' : (lr.bodegaDestino || existingCloud.bodegaDestino),
                  clientPoAddedAt: lr.clientPoAddedAt || existingCloud.clientPoAddedAt,
                  ciscoSoAddedAt: lr.ciscoSoAddedAt || existingCloud.ciscoSoAddedAt,
                };
                mergedMap.set(lr.id, nextRec);
                if (localTs > cloudTs || preferE1 || mergedNotes.length !== (existingCloud.notes?.length || 0)) {
                  pendingSyncToCloudMap.set(lr.id, nextRec);
                }
              } else {
                const needsSync = preferE1 || mergedNotes.length > (existingCloud.notes?.length || 0);
                const repairedMerge: BoOrderTrackingRecord = {
                  ...existingCloud,
                  notes: mergedNotes,
                  bodegaDestino: preferE1 ? 'E1' : existingCloud.bodegaDestino,
                  clientPoAddedAt: existingCloud.clientPoAddedAt || lr.clientPoAddedAt,
                  ciscoSoAddedAt: existingCloud.ciscoSoAddedAt || lr.ciscoSoAddedAt,
                };
                mergedMap.set(lr.id, repairedMerge);
                if (needsSync) {
                  pendingSyncToCloudMap.set(lr.id, repairedMerge);
                }
              }
            }
          }
        }

        const mergedList = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );

        if (pendingSyncToCloudMap.size > 0) {
          const pendingItems = Array.from(pendingSyncToCloudMap.values());
          for (let i = 0; i < pendingItems.length; i += 400) {
            const chunk = pendingItems.slice(i, i + 400);
            try {
              const batch = writeBatch(db);
              for (const item of chunk) {
                batch.set(doc(db, BO_TRACKING_COLLECTION, item.id), sanitizeForFirestore(item), {
                  merge: true,
                });
              }
              batch.commit().catch((errCloud) => {
                console.warn('[BoTrackingService] Auto-sincronización pendiente:', errCloud);
              });
            } catch {}
          }
        }

        lastBoCloudSyncAt = Date.now();
        lastBoCloudSyncScope = scopeKey;

        if (mergedList.length > 0) {
          saveLocalBoTrackingCache(mergedList, scopeKey);
          return mergedList;
        }
        // Firestore respondió OK con 0 documentos y no hay caché local -> respetar colección vacía sin inyectar semillas
        return [];
      }
    } catch (err) {
      console.warn('[BoTrackingService] Firestore no disponible o sin conexión. Usando caché local blindada:', err);
    }

    if (localRecords.length > 0) {
      return localRecords;
    }

    // Protección anti-pérdida de BD: si la base local está vacía pero no hay borrado explícito de todas las órdenes, restaurar
    const hasUserDeletedAllSeeds = SEED_BO_ORDERS.length > 0 && SEED_BO_ORDERS.every((s) => deletedIds.has(s.id));
    if (!hasUserDeletedAllSeeds && localRecords.length === 0) {
      saveLocalBoTrackingCache(SEED_BO_ORDERS, scopeKey);
      return SEED_BO_ORDERS;
    }

    return [];
  })();

  lastBoCloudSyncScope = scopeKey;
  boTrackingsInFlight = run;
  try {
    return await run;
  } finally {
    if (boTrackingsInFlight === run) {
      boTrackingsInFlight = null;
    }
  }
}

export async function getCloudBoTrackingForConflict(orderId: string): Promise<BoOrderTrackingRecord | null> {
  const { db, isReady } = getFirestoreInstance();
  if (!db || !isReady) throw new Error('Cloud DB no está disponible para verificar la orden BO.');
  const snapshot = await withTimeout(getDocFromServer(doc(db, BO_TRACKING_COLLECTION, orderId)), 4500);
  return snapshot.exists() ? { ...snapshot.data() as BoOrderTrackingRecord, id: snapshot.id } : null;
}

/**
 * Obtiene el historial individual completo y ordenado cronológicamente de todas las órdenes BO registradas.
 */
export async function getBoIndividualHistory(): Promise<BoOrderTrackingRecord[]> {
  const records = await getBoTrackings();
  return [...records].sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}

/**
 * Envía directamente un registro BO a Cloud Firestore (usado en modo online y en el flush de cola offline).
 */
export async function pushBoTrackingToCloud(
  record: BoOrderTrackingRecord
): Promise<{ success: boolean; error?: string }> {
  try {
    const { db, isReady, error } = getFirestoreInstance();
    if (!isReady || !db) {
      return { success: false, error: error || 'Firestore no disponible' };
    }
    await ensureFirebaseAuthSession().catch(() => false);
    const docRef = doc(db, BO_TRACKING_COLLECTION, record.id);
    const sanitized = sanitizeForFirestore(record);
    await setDoc(docRef, sanitized, { merge: true });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al subir seguimiento BO a Firestore' };
  }
}

/**
 * Envía directamente la eliminación de un registro BO a Cloud Firestore.
 */
export async function pushBoTrackingDeleteToCloud(
  orderId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { db, isReady, error } = getFirestoreInstance();
    if (!isReady || !db) {
      return { success: false, error: error || 'Firestore no disponible' };
    }
    await ensureFirebaseAuthSession().catch(() => false);
    await deleteDoc(doc(db, BO_TRACKING_COLLECTION, orderId));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al eliminar seguimiento BO en Firestore' };
  }
}

/**
 * Guarda o actualiza un registro completo de seguimiento BO con sanitización estricta,
 * sellado automático de fechas de ingreso OC/SO, cola offline y reconciliación idempotente.
 */
export async function saveBoTracking(
  record: BoOrderTrackingRecord
): Promise<{ success: boolean; offlineQueued?: boolean; error?: string }> {
  lastBoCloudSyncAt = 0;
  try {
    const scopeKey = commercialCacheScope();
    const nowIso = new Date().toISOString();
    const current = getLocalBoTrackingCache(scopeKey);
    const existingIdx = current.findIndex((r) => r.id === record.id);
    const existingRecord = existingIdx >= 0 ? current[existingIdx] : undefined;

    const mergedNotesBase = existingRecord
      ? {
          ...record,
          notes: [...(existingRecord.notes || []), ...(record.notes || [])],
        }
      : record;

    const reconciled = reconcileBoOrderNotesWithEventStore(mergedNotesBase, scopeKey);
    const stamped = applyPoAndSoTimestamps(reconciled, existingRecord, nowIso);
    const finalRecord: BoOrderTrackingRecord = {
      ...stamped,
      courierTrackingUrl: getCourierTrackingUrl(stamped.courier, stamped.courierTrackingNumber),
      updatedAt: nowIso,
    };

    let nextList: BoOrderTrackingRecord[];
    if (existingIdx >= 0) {
      nextList = [...current];
      nextList[existingIdx] = finalRecord;
    } else {
      nextList = [finalRecord, ...current];
    }
    saveLocalBoTrackingCache(nextList, scopeKey);

    if (isAppOffline()) {
      await enqueueOfflineAction('save_bo_tracking', finalRecord, {
        entityKey: `bo:${finalRecord.id}`,
      });
      return { success: true, offlineQueued: true };
    }

    const cloudRes = await pushBoTrackingToCloud(finalRecord);
    if (cloudRes.success) {
      await removeQueuedOfflineActionsByEntity([`bo:${finalRecord.id}`]).catch(() => {});
    } else {
      console.warn('[BoTrackingService] Sincronización nube pendiente, encolando para reintento:', cloudRes.error);
      await enqueueOfflineAction('save_bo_tracking', finalRecord, {
        entityKey: `bo:${finalRecord.id}`,
      });
    }

    return { success: true };
  } catch (err: any) {
    console.error('[BoTrackingService] Error al guardar seguimiento:', err);
    return { success: false, error: err?.message || 'Error desconocido al guardar' };
  }
}

/**
 * Avanza o cambia la etapa de una orden registrando la transición y nota como un evento idempotente (Item 12).
 */
export async function updateBoTrackingStage(
  orderId: string,
  newStage: BoStage,
  author: string,
  noteText?: string,
  options?: { eventId?: string; idempotencyKey?: string; createdAt?: string }
): Promise<{ success: boolean; wasDuplicateEvent?: boolean; error?: string }> {
  try {
    const records = await getBoTrackings();
    const order = records.find((r) => r.id === orderId);
    if (!order) {
      return { success: false, error: `Orden ${orderId} no encontrada` };
    }

    const nowIso = options?.createdAt || new Date().toISOString();
    let wasDuplicateEvent = false;

    if (noteText && noteText.trim()) {
      const evtRes = await appendEntityEventAtomic({
        entityType: 'BO_TRACKING',
        entityId: orderId,
        actionOrStage: newStage,
        author: author || 'Usuario',
        comment: noteText.trim(),
        createdAt: nowIso,
        eventId: options?.eventId,
        idempotencyKey: options?.idempotencyKey,
      });
      if (!evtRes.success) {
        return { success: false, error: evtRes.error || 'Error registrando evento de cambio de etapa' };
      }
      wasDuplicateEvent = evtRes.wasDuplicate;
    }

    const reconciledOrder = reconcileBoOrderNotesWithEventStore(order);
    const updatedOrder: BoOrderTrackingRecord = {
      ...reconciledOrder,
      currentStage: newStage,
      updatedAt: nowIso,
      lastDailyReviewAt: nowIso,
    };

    if (newStage === 'DELIVERED' && !updatedOrder.actualDeliveryDate) {
      updatedOrder.actualDeliveryDate = nowIso.slice(0, 10);
    }

    const saveRes = await saveBoTracking(updatedOrder);
    return { ...saveRes, wasDuplicateEvent };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al actualizar etapa' };
  }
}

/**
 * Actualiza los datos de Courier y Tracking registrando un evento idempotente en la bitácora (Item 12).
 */
export async function updateBoTrackingCourier(
  orderId: string,
  courier: CourierProvider,
  trackingNumber: string,
  author: string,
  options?: { eventId?: string; idempotencyKey?: string; createdAt?: string }
): Promise<{ success: boolean; wasDuplicateEvent?: boolean; error?: string }> {
  try {
    const records = await getBoTrackings();
    const order = records.find((r) => r.id === orderId);
    if (!order) {
      return { success: false, error: `Orden ${orderId} no encontrada` };
    }

    const nowIso = options?.createdAt || new Date().toISOString();
    let wasDuplicateEvent = false;

    if (trackingNumber.trim() && trackingNumber !== order.courierTrackingNumber) {
      const evtRes = await appendEntityEventAtomic({
        entityType: 'BO_TRACKING',
        entityId: orderId,
        actionOrStage: order.currentStage,
        author: author || 'Usuario',
        comment: `Guía ${courier} registrada / actualizada: ${trackingNumber.trim()}`,
        createdAt: nowIso,
        eventId: options?.eventId,
        idempotencyKey: options?.idempotencyKey,
      });
      if (!evtRes.success) {
        return { success: false, error: evtRes.error || 'Error registrando evento de guía courier' };
      }
      wasDuplicateEvent = evtRes.wasDuplicate;
    }

    const reconciledOrder = reconcileBoOrderNotesWithEventStore(order);
    const updatedOrder: BoOrderTrackingRecord = {
      ...reconciledOrder,
      courier,
      courierTrackingNumber: trackingNumber.trim(),
      courierTrackingUrl: getCourierTrackingUrl(courier, trackingNumber.trim()),
      updatedAt: nowIso,
      lastDailyReviewAt: nowIso,
    };

    const saveRes = await saveBoTracking(updatedOrder);
    return { ...saveRes, wasDuplicateEvent };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al actualizar tracking' };
  }
}

/**
 * Agrega un comentario o nota de seguimiento diario como evento idempotente (Item 12).
 * Si se reintenta la misma nota o dos usuarios agregan notas concurrentemente, ninguna nota se pierde ni se duplica.
 */
export async function addBoDailyNote(
  orderId: string,
  author: string,
  comment: string,
  options?: { eventId?: string; idempotencyKey?: string; createdAt?: string }
): Promise<{ success: boolean; wasDuplicateEvent?: boolean; error?: string }> {
  if (!comment || !comment.trim()) {
    return { success: false, error: 'El comentario no puede estar vacío' };
  }

  try {
    const records = await getBoTrackings();
    const order = records.find((r) => r.id === orderId);
    if (!order) {
      return { success: false, error: `Orden ${orderId} no encontrada` };
    }

    const nowIso = options?.createdAt || new Date().toISOString();
    const evtRes = await appendEntityEventAtomic({
      entityType: 'BO_TRACKING',
      entityId: orderId,
      actionOrStage: order.currentStage,
      author: author || 'Usuario',
      comment: comment.trim(),
      createdAt: nowIso,
      eventId: options?.eventId,
      idempotencyKey: options?.idempotencyKey,
    });

    if (!evtRes.success) {
      return { success: false, error: evtRes.error || 'Error registrando evento de nota BO' };
    }

    const reconciledOrder = reconcileBoOrderNotesWithEventStore(order);
    const updatedOrder: BoOrderTrackingRecord = {
      ...reconciledOrder,
      updatedAt: nowIso,
      lastDailyReviewAt: nowIso,
    };

    const saveRes = await saveBoTracking(updatedOrder);
    return { ...saveRes, wasDuplicateEvent: evtRes.wasDuplicate };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al agregar nota' };
  }
}

/**
 * Elimina o archiva un registro de seguimiento con registro de tombstone, soporte offline y limpieza en IndexedDB.
 */
export async function deleteBoTracking(orderId: string): Promise<{ success: boolean; error?: string }> {
  lastBoCloudSyncAt = 0;
  try {
    // 1. Si estamos online, confirmar primero eliminación en servidor para no borrar caché local ante rechazo 403/retención
    if (isAppOffline()) {
      addDeletedBoTrackingId(orderId);
      await deleteCollectionRecord('bo_trackings', orderId);
      const current = getLocalBoTrackingCache();
      saveLocalBoTrackingCache(current.filter((r) => r.id !== orderId));
      await enqueueOfflineAction('delete_bo_tracking', { id: orderId }, {
        entityKey: `bo:${orderId}`,
      });
      return { success: true };
    }

    const cloudRes = await pushBoTrackingDeleteToCloud(orderId);
    const errText = String(cloudRes.error || '');
    const isRejectedByServer =
      !cloudRes.success &&
      /permission-denied|insufficient permissions|permisos insuficientes|retención legal|administrador/i.test(errText);
    if (isRejectedByServer) {
      return { success: false, error: errText || 'No tienes permisos para eliminar esta orden BO.' };
    }

    addDeletedBoTrackingId(orderId);
    await deleteCollectionRecord('bo_trackings', orderId);
    const current = getLocalBoTrackingCache();
    saveLocalBoTrackingCache(current.filter((r) => r.id !== orderId));

    if (cloudRes.success) {
      await removeQueuedOfflineActionsByEntity([`bo:${orderId}`]).catch(() => {});
    } else {
      console.warn('[BoTrackingService] Eliminación en nube pendiente, encolando para reintento:', cloudRes.error);
      await enqueueOfflineAction('delete_bo_tracking', { id: orderId }, {
        entityKey: `bo:${orderId}`,
      });
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al eliminar seguimiento' };
  }
}

export function calculateEstimateBoProfit(items: readonly { costoTotalUnitario: number; qty: number }[], totalSale: number): number {
  return roundQuoteAmount(totalSale - items.reduce((sum, item) => sum + item.costoTotalUnitario * item.qty, 0));
}

/** Genera un registro de seguimiento prellenado a partir del Estimate actual. */
export function createBoTrackingRecordFromEstimate(
  estimate: ProcessedEstimateResult,
  clientPoNumber: string,
  ciscoSoNumber?: string,
  detectedPartner?: string,
  author: string = 'Usuario'
): BoOrderTrackingRecord {
  const header = estimate.headerInfo || ({} as any);
  const partner = detectedPartner || header.companyName || 'Partner Intcomex';
  const client = header.customerName || header.endUser || 'Cliente Final';
  const estimateId = header.estimateId || header.quoteName || 'OE-SIN-ID';
  const dealId = header.dealId || 'DEAL-N/A';
  const versionTag = estimate.versionTag || 'v1';

  const cleanPo = (clientPoNumber || 'OC-PENDIENTE').trim();
  const cleanSo = (ciscoSoNumber || '').trim() || undefined;
  const trackingId = `BO-${cleanPo.replace(/[^A-Za-z0-9_-]/g, '')}-${estimateId}`;

  const validItems = (estimate.items || []).filter((it) => !it.isInfoRow && it.qty > 0);
  const totalSale = estimate.calculatedProductTotal || estimate.finalTotalPrice || 0;
  const grossProfit = calculateEstimateBoProfit(validItems, totalSale);

  const hasHardware = validItems.some((it) => !it.isIntangible);
  const bodegaDestino = hasHardware ? 'E1' : 'ED';

  const nowIso = new Date().toISOString();

  return {
    id: trackingId,
    estimateId,
    estimateVersionTag: versionTag,
    dealId,
    partnerName: partner,
    endCustomerName: client,
    clientPoNumber: cleanPo,
    ciscoSoNumber: cleanSo,
    clientPoAddedAt: isRealPoNumber(cleanPo) ? nowIso : undefined,
    ciscoSoAddedAt: isRealSoNumber(cleanSo) ? nowIso : undefined,
    courier: 'FedEx',
    currentStage: 'OC_RECEIVED',
    createdAt: nowIso,
    updatedAt: nowIso,
    lastDailyReviewAt: nowIso,
    totalSaleUsd: totalSale,
    grossProfitUsd: grossProfit,
    marginPct: totalSale > 0 ? Number(((grossProfit / totalSale) * 100).toFixed(1)) : 0,
    itemsCount: validItems.length,
    bodegaDestino,
    notes: [
      {
        id: `note-${Date.now()}`,
        date: nowIso,
        author,
        stage: 'OC_RECEIVED',
        comment: `Seguimiento de orden BO iniciado para Estimate ${estimateId} (${versionTag}) con OC ${cleanPo}.`,
      },
    ],
  };
}

export interface SyncBoOrderFromEstimateParams {
  estimate?: ProcessedEstimateResult | null;
  clientName: string;
  lines: BoLineItem[];
  bodega: 'E1' | 'ED';
  author?: string;
  partnerName?: string;
  motherLine?: string;
  clientPoNumber?: string;
  actionSource?: 'COPY_HTML' | 'OPEN_OUTLOOK' | 'MODAL_ACTION';
}

/**
 * Registra o actualiza de forma automática e idempotente la transición de un Estimate a BO (Etapa 1: OC_RECEIVED)
 * en la base de datos de seguimiento logístico (Firestore + IndexedDB + LocalStorage).
 */
export async function syncBoOrderFromEstimateModal(
  params: SyncBoOrderFromEstimateParams
): Promise<{ success: boolean; record?: BoOrderTrackingRecord; error?: string }> {
  try {
    const {
      estimate,
      clientName,
      lines,
      bodega,
      author = 'Usuario',
      partnerName,
      motherLine,
      clientPoNumber,
      actionSource = 'MODAL_ACTION',
    } = params;

    const header = estimate?.headerInfo || ({} as any);
    const resolvedPartner = partnerName || header.companyName || 'Partner Intcomex';
    const resolvedClient = (clientName || header.customerName || header.endUser || 'Cliente Final').trim();
    const estimateId = [header.estimateId, header.quoteName].find((value) => value && !/^(?:NA|N\/A|-)$/i.test(value.trim()))?.trim() ||
      estimate?.fileName || `EST-${Date.now().toString(36).toUpperCase()}`;
    const dealId = header.dealId || '';
    const versionTag = estimate?.versionTag || 'v1';

    const activeLines = lines.filter((l) => (Number(l.qty) || 0) > 0);
    const orderedLines = activeLines.filter((line) => line.lineNumber && line.partNumber).map((line) => ({
      lineNumber: line.lineNumber!, partNumber: normalizeBasePartNumber(line.partNumber), quantity: Number(line.qty),
      ...(Number.isFinite(line.extendedNetPrice) ? { unitSaleUsd: Number(line.extendedNetPrice) / Number(line.qty) } : {}),
    }));
    const totalSale = activeLines.reduce((acc, l) => acc + (Number(l.extendedNetPrice) || 0), 0);
    const costsByLine = new Map(estimate?.items.filter((item) => !item.isInfoRow)
      .map((item) => [item.lineNumber, item.costoTotalUnitario]));
    let totalCost = 0;
    let hasCompleteCosts = true;
    for (const line of activeLines) {
      const cost = line.unitLandedCost ?? costsByLine.get(line.lineNumber ?? '');
      if (cost === undefined || !Number.isFinite(cost)) hasCompleteCosts = false;
      else totalCost += cost * line.qty;
    }
    const grossProfit = hasCompleteCosts ? roundQuoteAmount(totalSale - totalCost) : 0;
    const marginPct =
      totalSale > 0 ? Number(((grossProfit / totalSale) * 100).toFixed(1)) : 0;

    const existingRecords = await getBoTrackings();
    const isRealDealId = Boolean(dealId && !/^(?:N\/?A|DEAL-N\/?A|-)$/i.test(dealId.trim()));
    const estimateMatches = (r: BoOrderTrackingRecord) => r.estimateId?.trim().toUpperCase() === estimateId.toUpperCase();
    const block = motherLine?.trim();
    const po = clientPoNumber?.trim();
    const existingOrder = block
      ? existingRecords.find((r) => estimateMatches(r) && r.estimateMotherLine === block)
      : existingRecords.find((r) => !r.estimateMotherLine && (estimateMatches(r) || (isRealDealId && r.dealId === dealId)));

    const nowIso = new Date().toISOString();
    const sourceLabel =
      actionSource === 'OPEN_OUTLOOK'
        ? 'Solicitud abierta en Outlook'
        : actionSource === 'COPY_HTML'
        ? 'Tabla HTML copiada para Outlook'
        : 'Confirmación BO en Cotizador';

    const e1Count = activeLines.filter((l) => l.bodega !== 'ED').length;
    const edCount = activeLines.filter((l) => l.bodega === 'ED').length;
    const bodegaSummary =
      e1Count > 0 && edCount > 0
        ? `Mixta (${e1Count} E1 Física + ${edCount} ED Licencias/SaaS excluidas DSV)`
        : bodega;

    const noteComment = `Cotización confirmada por el cliente (${resolvedClient}). BO generado para compras (${sourceLabel}). Bodega: ${bodegaSummary}, Total Venta: US$ ${totalSale.toLocaleString(
      'en-US',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    )} (${activeLines.length} líneas).`;

    let orderRecord: BoOrderTrackingRecord;

    if (existingOrder) {
      // Reconciliar con bitácora existente sin perder notas
      const reconciled = reconcileBoOrderNotesWithEventStore(existingOrder);
      const assignedSo = hasAssignedBoSalesOrder(reconciled);
      orderRecord = {
        ...reconciled,
        ...(!assignedSo ? {
          partnerName: resolvedPartner,
          endCustomerName: resolvedClient,
          estimateVersionTag: versionTag,
          ...(orderedLines.length ? { orderedLines } : {}),
          ...(isRealPoNumber(po) ? { clientPoNumber: po! } : {}),
          totalSaleUsd: totalSale,
          salePending: false,
          grossProfitUsd: grossProfit,
          marginPct,
          itemsCount: activeLines.length > 0 ? activeLines.length : reconciled.itemsCount,
          bodegaDestino: bodega,
        } : {}),
        updatedAt: nowIso,
        lastDailyReviewAt: nowIso,
        notes: [
          ...(reconciled.notes || []),
          {
            id: `note-${Date.now()}`,
            date: nowIso,
            author,
            stage: reconciled.currentStage || 'OC_RECEIVED',
            comment: assignedSo
              ? `${sourceLabel}. Recopia de Estimate ${estimateId} (${versionTag}). Se conservó el alcance de la SO ${reconciled.ciscoSoNumber}.`
              : noteComment,
          },
        ],
      };
    } else {
      const cleanEstimate = estimateId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30);
      const blockDigest = block && await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([estimateId.toUpperCase(), block])));
      const trackingId = blockDigest
        ? `BO-${cleanEstimate}-${Array.from(new Uint8Array(blockDigest).slice(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
        : `BO-${cleanEstimate}-${Date.now().toString(36).toUpperCase()}`;

      orderRecord = {
        id: trackingId,
        estimateId,
        estimateVersionTag: versionTag,
        ...(block ? { estimateMotherLine: block } : {}),
        ...(orderedLines.length ? { orderedLines } : {}),
        dealId: dealId || 'DEAL-N/A',
        partnerName: resolvedPartner,
        endCustomerName: resolvedClient,
        clientPoNumber: isRealPoNumber(po) ? po! : 'OC-PENDIENTE',
        ...(isRealPoNumber(po) ? { clientPoAddedAt: nowIso } : {}),
        courier: 'FedEx',
        currentStage: 'OC_RECEIVED',
        createdAt: nowIso,
        updatedAt: nowIso,
        lastDailyReviewAt: nowIso,
        totalSaleUsd: totalSale,
        grossProfitUsd: grossProfit,
        marginPct,
        itemsCount: activeLines.length,
        bodegaDestino: bodega,
        notes: [
          {
            id: `note-${Date.now()}`,
            date: nowIso,
            author,
            stage: 'OC_RECEIVED',
            comment: noteComment,
          },
        ],
      };
    }

    const saveResult = await saveBoTracking(orderRecord);
    if (!saveResult.success) {
      return { success: false, error: saveResult.error };
    }

    return { success: true, record: orderRecord };
  } catch (err: any) {
    console.error('[BoTrackingService] Error en syncBoOrderFromEstimateModal:', err);
    return { success: false, error: err?.message || 'Error al sincronizar orden BO' };
  }
}

export interface SyncBoOrderFromDsvParams {
  sourceDsvId?: string;
  dealId?: string;
  soNumber?: string;
  poNumber?: string;
  partnerName?: string;
  endCustomerName?: string;
  totalSaleUsd?: number;
  dsvCiscoCostUsd?: number;
  itemsCount?: number;
  bodegaDestino?: 'E1' | 'ED';
  dsvRows?: DsvBodegaRowInput[];
  author?: string;
  notesComment?: string;
}

/**
 * Sincroniza una orden procesada o exportada en el módulo DSV con la base de datos de seguimiento
 * de Back Orders (bo_order_tracking), vinculando SO Cisco y PO Cliente, determinando correctamente
 * si requiere bodega física E1 (hardware) o digital ED (sólo licencias/servicios).
 */
export async function syncBoOrderFromDsvRecord(
  params: SyncBoOrderFromDsvParams
): Promise<{ success: boolean; record?: BoOrderTrackingRecord; offlineQueued?: boolean; error?: string }> {
  try {
    const {
      dealId = '',
      soNumber = '',
      poNumber = '',
      partnerName,
      endCustomerName,
      totalSaleUsd,
      dsvCiscoCostUsd,
      itemsCount = 0,
      bodegaDestino,
      dsvRows,
      author = 'Usuario Intcomex',
      notesComment,
      sourceDsvId,
    } = params;

    const cleanDeal = (dealId || '').trim();
    const submittedSo = (soNumber || '').trim();
    const cleanSo = /^\d{9}$/.test(submittedSo) && submittedSo !== cleanDeal ? submittedSo : '';
    const submittedPo = (poNumber || '').trim();
    const cleanPo = isRealPoNumber(submittedPo) ? submittedPo : '';
    const orderedLines = dsvRows?.flatMap<BoOrderedLine>((row) => {
      const quantity = Number(row.productQuantity);
      const partNumber = row.ciscoStandardPartNumber || row.partNumber || row.sku;
      return row.soLineNum && partNumber && Number.isFinite(quantity) && quantity > 0
        ? [{ lineNumber: row.soLineNum, partNumber: normalizeBasePartNumber(partNumber), quantity }]
        : [];
    });

    if (!cleanSo && !cleanDeal && !cleanPo) {
      return { success: false, error: 'Se requiere al menos Deal ID, SO o PO para sincronizar el DSV' };
    }

    const existingRecords = await getBoTrackings();
    const exactSo = isRealSoNumber(cleanSo) ? existingRecords.filter((r) => r.ciscoSoNumber === cleanSo) : [];
    const exactPo = cleanPo ? existingRecords.filter((r) => r.clientPoNumber === cleanPo &&
      (!cleanDeal || r.dealId === cleanDeal || r.estimateId === cleanDeal) &&
      (!hasAssignedBoSalesOrder(r) || r.ciscoSoNumber === cleanSo)) : [];
    const exactDsv = sourceDsvId ? existingRecords.filter((r) => r.sourceDsvId === sourceDsvId &&
      (!hasAssignedBoSalesOrder(r) || r.ciscoSoNumber === cleanSo)) : [];
    const pendingForDeal = existingRecords.filter((r) => !r.estimateMotherLine && cleanDeal &&
      !hasAssignedBoSalesOrder(r) && (r.dealId === cleanDeal || r.estimateId === cleanDeal) &&
      (!sourceDsvId || !r.sourceDsvId) &&
      (!cleanPo || !isRealPoNumber(r.clientPoNumber) || r.clientPoNumber === cleanPo));
    const existingOrder = exactSo.length === 1 ? exactSo[0] : exactDsv.length === 1 ? exactDsv[0] : exactPo.length === 1 ? exactPo[0] :
      pendingForDeal.length === 1 ? pendingForDeal[0] : undefined;

    const resolvedDsvBodega =
      bodegaDestino ||
      detectBodegaFromDsvRows(dsvRows) ||
      findBodegaFromLocalDsvOrEstimateCaches(cleanDeal, cleanSo, cleanDeal, cleanPo);

    const nowIso = new Date().toISOString();
    const comment =
      notesComment ||
      `DSV ${cleanSo ? 'con SO confirmada' : 'pendiente de SO'}. SO Cisco: ${cleanSo || 'Pendiente'}, PO Cliente: ${cleanPo || 'Pendiente'}.`;

    let orderRecord: BoOrderTrackingRecord;

    if (existingOrder) {
      const reconciled = reconcileBoOrderNotesWithEventStore(existingOrder);
      const confirmedSo = cleanSo || (hasAssignedBoSalesOrder(reconciled) ? reconciled.ciscoSoNumber : undefined);
      const nextStage: BoStage =
        reconciled.currentStage === 'OC_RECEIVED' && confirmedSo ? 'CISCO_SO_BOOKED'
          : reconciled.currentStage === 'CISCO_SO_BOOKED' && !confirmedSo ? 'OC_RECEIVED' : reconciled.currentStage;
      const mergedBodega = (cleanSo && orderedLines?.length ? resolvedDsvBodega : undefined) ||
        (resolvedDsvBodega === 'E1' || reconciled.bodegaDestino === 'E1' ? 'E1' : resolvedDsvBodega || reconciled.bodegaDestino || 'ED');

      const cleanIncomingPartner = (partnerName || '').trim();
      const cleanIncomingCustomer = (endCustomerName || '').trim();
      const isPlaceholderPartner = (val?: string) =>
        !val || /^(?:intcomex\s+partner|partner\s+intcomex|partner\s+general|n\/a|na|-)$/i.test(val.trim());
      const isPlaceholderCustomer = (val?: string) =>
        !val || /^(?:cliente\s+final|end\s+customer|n\/a|na|-)$/i.test(val.trim());
      const resolvedPartnerName = !isPlaceholderPartner(cleanIncomingPartner)
        ? cleanIncomingPartner
        : !isPlaceholderPartner(reconciled.partnerName)
          ? reconciled.partnerName
          : cleanIncomingPartner || reconciled.partnerName || 'Intcomex Partner';
      const resolvedCustomerName = !isPlaceholderCustomer(cleanIncomingCustomer)
        ? cleanIncomingCustomer
        : !isPlaceholderCustomer(reconciled.endCustomerName)
          ? reconciled.endCustomerName
          : cleanIncomingCustomer || reconciled.endCustomerName || 'Cliente Final';

      const isEstimateOrigin = reconciled.estimateVersionTag?.toUpperCase() !== 'DSV';
      const shouldReplaceLines = Boolean(orderedLines?.length && (cleanSo || !confirmedSo));
      const scope = shouldReplaceLines ? orderedLines! : [];
      const quotedLines = reconciled.quotedLines || reconciled.orderedLines || [];
      const key = (line: BoOrderedLine) => `${line.lineNumber}:${line.partNumber}`;
      const source = new Map(quotedLines.map((line) => [key(line), line]));
      const distinctScope = new Set(scope.map(key)).size === scope.length;
      const priced = distinctScope && source.size === quotedLines.length && scope.length > 0 && scope.every((line) => {
        const original = source.get(key(line));
        return original && Number.isFinite(original.unitSaleUsd) && line.quantity <= original.quantity;
      });
      const sameScope = distinctScope && scope.length === quotedLines.length && scope.every((line) =>
        source.get(key(line))?.quantity === line.quantity);
      const scopeChanged = scope.length > 0 && !sameScope;
      const revisedLines: BoOrderedLine[] = priced ? scope.map((line) => ({ ...line, unitSaleUsd: source.get(key(line))!.unitSaleUsd })) : scope;
      const scopedSale = priced ? roundQuoteAmount(revisedLines.reduce((sum, line) =>
        sum + roundQuoteAmount(line.quantity * (line.unitSaleUsd ?? 0)), 0)) : undefined;
      const explicitSale = typeof totalSaleUsd === 'number' && Number.isFinite(totalSaleUsd) && totalSaleUsd >= 0 ? totalSaleUsd : undefined;
      const keepExistingSale = reconciled.salePending !== true && !scopeChanged &&
        (isEstimateOrigin || reconciled.salePending === false || dsvCiscoCostUsd === undefined);
      const resolvedSale = explicitSale ?? scopedSale ?? (keepExistingSale ? reconciled.totalSaleUsd : undefined);

      orderRecord = {
        ...reconciled,
        ...(sourceDsvId ? { sourceDsvId } : {}),
        ...(shouldReplaceLines ? { orderedLines: revisedLines } : {}),
        ciscoSoNumber: confirmedSo || '',
        ciscoSoAddedAt: confirmedSo ? reconciled.ciscoSoAddedAt : '',
        clientPoNumber: cleanPo || reconciled.clientPoNumber,
        currentStage: nextStage,
        bodegaDestino: mergedBodega,
        partnerName: resolvedPartnerName,
        endCustomerName: resolvedCustomerName,
        totalSaleUsd: resolvedSale ?? 0,
        salePending: resolvedSale === undefined,
        ...(Number.isFinite(dsvCiscoCostUsd) && dsvCiscoCostUsd! >= 0 ? { dsvCiscoCostUsd } : {}),
        ...(scopeChanged && isEstimateOrigin ? { quotedSaleUsd: reconciled.quotedSaleUsd ?? reconciled.totalSaleUsd,
          ...(quotedLines.length ? { quotedLines } : {}), grossProfitUsd: 0, marginPct: 0 } : {}),
        itemsCount: itemsCount > 0 ? itemsCount : reconciled.itemsCount,
        updatedAt: nowIso,
        lastDailyReviewAt: nowIso,
        notes: [
          ...(reconciled.notes || []),
          {
            id: `note-${Date.now()}`,
            date: nowIso,
            author,
            stage: nextStage,
            comment,
          },
        ],
      };
    } else {
      const initialStage: BoStage = cleanSo ? 'CISCO_SO_BOOKED' : 'OC_RECEIVED';
      const idSeed = (cleanSo || cleanDeal || 'DSV').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30);
      const trackingId = sourceDsvId
        ? `BO-DSV-${sourceDsvId}`
        : `BO-DSV-${idSeed}-${Date.now().toString(36).toUpperCase()}`;

      orderRecord = {
        id: trackingId,
        estimateId: cleanDeal || cleanSo || 'DSV-ORDEN',
        estimateVersionTag: 'DSV',
        ...(sourceDsvId ? { sourceDsvId } : {}),
        ...(orderedLines?.length ? { orderedLines } : {}),
        dealId: cleanDeal || 'DEAL-N/A',
        partnerName: (partnerName || '').trim() || 'Intcomex Partner',
        endCustomerName: (endCustomerName || '').trim() || 'Cliente Final',
        clientPoNumber: cleanPo || 'OC-DSV',
        ciscoSoNumber: cleanSo || undefined,
        clientPoAddedAt: isRealPoNumber(cleanPo) ? nowIso : undefined,
        ciscoSoAddedAt: isRealSoNumber(cleanSo) ? nowIso : undefined,
        courier: 'FedEx',
        currentStage: initialStage,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastDailyReviewAt: nowIso,
        totalSaleUsd: Number.isFinite(totalSaleUsd) && totalSaleUsd! >= 0 ? totalSaleUsd! : 0,
        salePending: totalSaleUsd === undefined || !Number.isFinite(totalSaleUsd) || totalSaleUsd < 0,
        ...(Number.isFinite(dsvCiscoCostUsd) && dsvCiscoCostUsd! >= 0 ? { dsvCiscoCostUsd } : {}),
        grossProfitUsd: 0,
        itemsCount,
        bodegaDestino: resolvedDsvBodega || 'ED',
        notes: [
          {
            id: `note-${Date.now()}`,
            date: nowIso,
            author,
            stage: initialStage,
            comment,
          },
        ],
      };
    }

    const saveResult = await saveBoTracking(orderRecord);
    if (!saveResult.success) {
      return { success: false, error: saveResult.error };
    }

    return { success: true, record: orderRecord, offlineQueued: saveResult.offlineQueued };
  } catch (err: any) {
    console.error('[BoTrackingService] Error en syncBoOrderFromDsvRecord:', err);
    return { success: false, error: err?.message || 'Error al sincronizar DSV en tracking' };
  }
}

