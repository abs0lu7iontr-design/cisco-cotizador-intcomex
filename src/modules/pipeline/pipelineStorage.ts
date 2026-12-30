// ============================================================================
// CISCO AUTOMATED v2.11 - PIPELINE PERSISTENCE ENGINE (INDEXEDDB + VAULT + FIRESTORE)
// Implements Database Armor Architecture:
// - Durable IndexedDB Primary Store + LocalStorage Fallback Vault + Tombstones
// - Full Bidirectional Firestore Synchronization (Zero 50-item truncation / Zero orderBy drops)
// - Strict firestore.rules Schema Sanitizer + Manual Offline Queue Integration
// ============================================================================

import { estimateMirrorScope as commercialCacheScope } from "../../hooks/useEstimatesMirror";
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
} from '../cloud/edgeFirestoreClient';
import {
  getFirestoreInstance,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  removeProjectScopedStorage,
  registerProjectScopedCleanup,
} from '../cloud/firebaseConfig';
import { sanitizeForFirestore, withTimeout } from '../cloud/firestoreService';
import { PipelineDealRecord } from './pipelineTypes';
// Semillas pipeline cargadas bajo demanda para aliviar el bundle inicial
import { idbGet, idbSet, idbDelete, STORES } from '../../core/storage/indexedDbStorage';
import {
  hydrateAndMigrateCollection,
  putCollectionRecordsBatch,
} from '../storage/indexedDbCollectionStore';
import { isAppOffline } from '../../core/storage/offlineModeManager';
import { enqueueOfflineAction } from '../../core/storage/offlineSyncQueue';

export const PIPELINE_COLLECTION = 'cisco_pipeline_deals';
const LOCAL_PIPELINE_PRIMARY_KEY = 'cisco_pipeline_deals_cache_v1';
const LOCAL_PIPELINE_VAULT_KEY = 'cisco_pipeline_deals_vault_v1';
const LOCAL_PIPELINE_TOMBSTONES_KEY = 'cisco_pipeline_deals_tombstones_v1';
const LOCAL_PIPELINE_SEEDED_KEY = 'cisco_pipeline_seed_initialized_v1';
const IDB_PIPELINE_KEY_PREFIX = 'pipeline_deals_idb_v1::';

const CLOUD_BATCH_CHUNK_SIZE = 40;

let inMemoryPipelineCache: PipelineDealRecord[] = [];
let inMemoryScopeKey = '';
let isHydrated = false;

registerProjectScopedCleanup(() => {
  inMemoryPipelineCache = [];
  inMemoryScopeKey = '';
  isHydrated = false;
});

function truncateStr(val: unknown, maxLen: number): string {
  const s = String(val ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampNonNegative(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function clampProgressPct(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

function sanitizeOptionalStr(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const trimmed = String(val).trim();
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

// ----------------------------------------------------------------------------
// Tombstones & Durable Multi-Tier Storage Helpers (IndexedDB + LocalStorage)
// ----------------------------------------------------------------------------

function getTombstones(projectScope?: string): Set<string> {
  const raw = readProjectScopedStorage(LOCAL_PIPELINE_TOMBSTONES_KEY, projectScope);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function recordTombstone(id: string, projectScope?: string): void {
  const stones = getTombstones(projectScope);
  stones.add(id);
  try {
    writeProjectScopedStorage(
      LOCAL_PIPELINE_TOMBSTONES_KEY,
      JSON.stringify(Array.from(stones)),
      projectScope
    );
  } catch {}
}

function clearTombstone(id: string, projectScope?: string): void {
  const stones = getTombstones(projectScope);
  if (stones.delete(id)) {
    try {
      writeProjectScopedStorage(
        LOCAL_PIPELINE_TOMBSTONES_KEY,
        JSON.stringify(Array.from(stones)),
        projectScope
      );
    } catch {}
  }
}

function readLocalStorageDeals(projectScope: string, stones: Set<string>): PipelineDealRecord[] {
  let raw = readProjectScopedStorage(LOCAL_PIPELINE_PRIMARY_KEY, projectScope);
  if (!raw) {
    raw = readProjectScopedStorage(LOCAL_PIPELINE_VAULT_KEY, projectScope);
  }
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((d: PipelineDealRecord) => d && d.id && !stones.has(d.id));
  } catch {
    return [];
  }
}

async function readDurableDeals(projectScope: string): Promise<PipelineDealRecord[]> {
  const stones = getTombstones(projectScope);
  const map = new Map<string, PipelineDealRecord>();
  let migratedFromLegacy = false;

  // 0. Leer desde store por registro en IndexedDB (`CiscoAppCollectionsDB.pipeline_deals`)
  try {
    const idbNormalized = await hydrateAndMigrateCollection<PipelineDealRecord>(
      'pipeline_deals',
      [],
      (d) => d.id,
      projectScope
    );
    for (const item of idbNormalized.records) {
      if (item && item.id && !stones.has(item.id)) {
        map.set(item.id, item);
      }
    }
  } catch (err) {
    console.warn('[PipelineStorage] Error leyendo colección pipeline_deals:', err);
  }

  // 1. Reconciliar con IndexedDB heredado (STORES.KEYVAL) y migrar sin pérdida si hay registros faltantes o más nuevos
  try {
    const idbList = await idbGet<PipelineDealRecord[]>(
      STORES.KEYVAL,
      `${IDB_PIPELINE_KEY_PREFIX}${projectScope}`
    );
    if (Array.isArray(idbList) && idbList.length > 0) {
      for (const item of idbList) {
        if (item && item.id && !stones.has(item.id)) {
          const existing = map.get(item.id);
          const existingTs = existing ? new Date(existing.updatedAt || existing.createdAt || 0).getTime() : -1;
          const itemTs = new Date(item.updatedAt || item.createdAt || 0).getTime();
          if (!existing || itemTs > existingTs) {
            map.set(item.id, item);
            migratedFromLegacy = true;
          }
        }
      }
    }

    // 1b. Si la clave con scope está vacía, buscar en claves alternativas de IndexedDB migrada
    if (map.size === 0) {
      const fallbackKeys = [
        `${IDB_PIPELINE_KEY_PREFIX}default_local`,
        `${IDB_PIPELINE_KEY_PREFIX}cisco_automated`,
        LOCAL_PIPELINE_PRIMARY_KEY,
        LOCAL_PIPELINE_VAULT_KEY,
        'cisco_pipeline_deals_cache_v2',
      ];
      for (const fbKey of fallbackKeys) {
        try {
          const fallbackData = await idbGet<PipelineDealRecord[]>(STORES.KEYVAL, fbKey);
          if (Array.isArray(fallbackData) && fallbackData.length > 0) {
            for (const item of fallbackData) {
              if (item && item.id && !stones.has(item.id)) {
                map.set(item.id, item);
              }
            }
            if (map.size > 0) {
              migratedFromLegacy = true;
              break;
            }
          }
        } catch {}
      }
    }
  } catch (err) {
    console.warn('[PipelineStorage] Error leyendo IndexedDB:', err);
  }

  // 2. Reconciliar con localStorage por si existe un registro más reciente o pendiente
  const lsList = readLocalStorageDeals(projectScope, stones);
  for (const item of lsList) {
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      migratedFromLegacy = true;
    } else {
      const existingTs = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const lsTs = new Date(item.updatedAt || item.createdAt || 0).getTime();
      if (lsTs > existingTs) {
        map.set(item.id, item);
        migratedFromLegacy = true;
      }
    }
  }

  const result = Array.from(map.values());
  if (migratedFromLegacy && result.length > 0) {
    putCollectionRecordsBatch(
      'pipeline_deals',
      result.map((d) => ({ id: d.id, record: d })),
      { projectScope }
    ).catch(() => {});
  }

  return result;
}

const LOCAL_PIPELINE_MAX_BYTES = 20_000;
const KEYVAL_ARRAY_MAX_ITEMS = 500;

async function persistDurableDeals(
  deals: PipelineDealRecord[],
  projectScope: string
): Promise<void> {
  inMemoryPipelineCache = [...deals];
  inMemoryScopeKey = projectScope;

  const perRecordRes = await putCollectionRecordsBatch(
    'pipeline_deals',
    deals.map((d) => ({ id: d.id, record: d })),
    { projectScope, replaceAllInScope: true }
  ).catch(() => ({ success: false }));

  try {
    if (deals.length <= KEYVAL_ARRAY_MAX_ITEMS) {
      await idbSet(STORES.KEYVAL, `${IDB_PIPELINE_KEY_PREFIX}${projectScope}`, deals);
    } else if (perRecordRes?.success) {
      // Una vez confirmada la migración por registro en IndexedDB, evitar inflar un array único en KEYVAL/SQLite
      await idbDelete(STORES.KEYVAL, `${IDB_PIPELINE_KEY_PREFIX}${projectScope}`).catch(() => {});
    }
  } catch (err) {
    console.warn('[PipelineStorage] Error persistiendo en IndexedDB:', err);
  }

  try {
    const serialized = JSON.stringify(deals);
    removeProjectScopedStorage(LOCAL_PIPELINE_VAULT_KEY, projectScope);
    if (serialized.length <= LOCAL_PIPELINE_MAX_BYTES) {
      writeProjectScopedStorage(LOCAL_PIPELINE_PRIMARY_KEY, serialized, projectScope);
    } else {
      // Preservar cuota de 5 MB en LocalStorage: los deals completos viven en SQLite + IndexedDB
      removeProjectScopedStorage(LOCAL_PIPELINE_PRIMARY_KEY, projectScope);
    }
  } catch {
    // QuotaExceededError en localStorage no afecta la durabilidad en IndexedDB
  }
}

// ----------------------------------------------------------------------------
// Cloud Sanitizers & Batch Push Helpers (firestore.rules Compliant)
// ----------------------------------------------------------------------------

export function sanitizePipelineDealForCloud(deal: PipelineDealRecord): PipelineDealRecord {
  const safeId = truncateStr(deal.id, 100) || `deal_${Date.now().toString(36)}`;
  const sanitized: PipelineDealRecord = {
    id: safeId,
    fechaLevantamiento: truncateStr(deal.fechaLevantamiento, 100),
    fechaCotizacion: truncateStr(deal.fechaCotizacion, 100),
    marca: truncateStr(deal.marca || 'CISCO', 100),
    pmResponsable: truncateStr(deal.pmResponsable, 200),
    partner: truncateStr(deal.partner, 200) || '-',
    ejecutivoPartner: truncateStr(deal.ejecutivoPartner, 200),
    endUser: truncateStr(deal.endUser, 200) || '-',
    usd: clampNonNegative(deal.usd),
    mesCierre: truncateStr(deal.mesCierre, 100),
    mesFacturacion: truncateStr(deal.mesFacturacion, 100),
    porcentajeAvance: clampProgressPct(deal.porcentajeAvance),
    dealId: truncateStr(deal.dealId, 100),
    productosSuscripciones: clampNonNegative(deal.productosSuscripciones),
    servicios: clampNonNegative(deal.servicios),
    meraki: clampNonNegative(deal.meraki),
    am: truncateStr(deal.am, 200),
    grupoVentas: truncateStr(deal.grupoVentas, 100),
    notas: truncateStr(deal.notas, 5000),
    priceProtectionExpiryDate: truncateStr(deal.priceProtectionExpiryDate, 100),
    createdAt: truncateStr(deal.createdAt || new Date().toISOString(), 100),
    updatedAt: truncateStr(deal.updatedAt || new Date().toISOString(), 100),
  };

  const srcEst = sanitizeOptionalStr(deal.sourceEstimateId, 100);
  if (srcEst !== undefined) sanitized.sourceEstimateId = srcEst;

  const srcVer = sanitizeOptionalStr(deal.sourceEstimateVersion, 100);
  if (srcVer !== undefined) sanitized.sourceEstimateVersion = srcVer;

  const boId = sanitizeOptionalStr(deal.boTrackingId, 100);
  if (boId !== undefined) sanitized.boTrackingId = boId;

  if (typeof deal.isSeed === 'boolean') {
    sanitized.isSeed = deal.isSeed;
  }

  return sanitized;
}

export async function pushPipelineDealToCloud(
  deal: PipelineDealRecord
): Promise<{ success: boolean; error?: string }> {
  try {
    const instance = getFirestoreInstance();
    const firestoreDb = instance && instance.isReady ? instance.db : null;
    if (!firestoreDb) {
      return { success: false, error: instance?.error || 'Firestore no disponible' };
    }
    const clean = sanitizeForFirestore(sanitizePipelineDealForCloud(deal));
    await withTimeout(
      setDoc(doc(firestoreDb, PIPELINE_COLLECTION, clean.id), clean, { merge: true }),
      5000
    );
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error subiendo oportunidad a Firestore' };
  }
}

export async function pushPipelineDealsBatchToCloud(
  deals: PipelineDealRecord[]
): Promise<{ success: boolean; uploaded: number; failedDeals?: PipelineDealRecord[]; error?: string }> {
  if (!Array.isArray(deals) || deals.length === 0) {
    return { success: true, uploaded: 0 };
  }

  const instance = getFirestoreInstance();
  const firestoreDb = instance && instance.isReady ? instance.db : null;
  if (!firestoreDb) {
    return { success: false, uploaded: 0, failedDeals: deals, error: instance?.error || 'Firestore no disponible' };
  }

  let uploaded = 0;
  const failedDeals: PipelineDealRecord[] = [];
  let lastError: string | undefined;

  for (let i = 0; i < deals.length; i += CLOUD_BATCH_CHUNK_SIZE) {
    const chunk = deals.slice(i, i + CLOUD_BATCH_CHUNK_SIZE);
    try {
      const batch = writeBatch(firestoreDb);
      for (const deal of chunk) {
        const clean = sanitizeForFirestore(sanitizePipelineDealForCloud(deal));
        batch.set(doc(firestoreDb, PIPELINE_COLLECTION, clean.id), clean, { merge: true });
      }
      await withTimeout(batch.commit(), 15000);
      uploaded += chunk.length;
    } catch (batchErr: any) {
      lastError = batchErr?.message || 'Error en lote batch de pipeline';
      // Fallback individual por si algún documento puntual falló validación
      for (const deal of chunk) {
        const res = await pushPipelineDealToCloud(deal);
        if (res.success) uploaded += 1;
        else {
          failedDeals.push(deal);
          if (res.error) lastError = res.error;
        }
      }
    }
  }

  return {
    success: failedDeals.length === 0 && uploaded === deals.length,
    uploaded,
    ...(failedDeals.length > 0 ? { failedDeals } : {}),
    error: uploaded === deals.length ? undefined : lastError,
  };
}

export async function pushPipelineDeleteToCloud(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const instance = getFirestoreInstance();
    const firestoreDb = instance && instance.isReady ? instance.db : null;
    if (!firestoreDb) {
      return { success: false, error: instance?.error || 'Firestore no disponible' };
    }
    await withTimeout(deleteDoc(doc(firestoreDb, PIPELINE_COLLECTION, id)), 4000);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error eliminando deal en Firestore' };
  }
}

// ----------------------------------------------------------------------------
// Public Storage API
// ----------------------------------------------------------------------------

/**
 * Obtiene todas las oportunidades del pipeline desde IndexedDB o almacenamiento local blindado.
 * Si es la primera vez que se ejecuta, auto-hidrata con las 70 oportunidades oficiales iniciales.
 */
export async function getPipelineDeals(forceRefresh = false): Promise<PipelineDealRecord[]> {
  const projectScope = commercialCacheScope();

  if (
    !forceRefresh &&
    isHydrated &&
    inMemoryScopeKey === projectScope &&
    inMemoryPipelineCache.length > 0
  ) {
    return inMemoryPipelineCache;
  }

  let deals = await readDurableDeals(projectScope);
  const stones = getTombstones(projectScope);

  // BLINDAJE ABSOLUTO:
  // Si no hay deals y los tombstones no cubren todas las semillas (o son 0),
  // NUNCA DEJAR LA VISTA EN 0. Auto-hidratar inmediatamente con las 70 oportunidades oficiales Intcomex.
  if (deals.length === 0) {
    const { PIPELINE_INITIAL_SEEDS } = await import('./pipelineSeeds');
    if (stones.size < PIPELINE_INITIAL_SEEDS.length) {
      console.info('[PipelineStorage] Auto-hidratando pipeline con catálogo maestro oficial de 70 oportunidades.');
      deals = PIPELINE_INITIAL_SEEDS.filter((d) => !stones.has(d.id));
      await persistDurableDeals(deals, projectScope);
      writeProjectScopedStorage(LOCAL_PIPELINE_SEEDED_KEY, 'true', projectScope);
    }
  }

  inMemoryPipelineCache = deals;
  inMemoryScopeKey = projectScope;
  isHydrated = true;
  return deals;
}

/**
 * Guarda o actualiza una oportunidad en el pipeline local y sincroniza con Firestore (o encola offline).
 */
export async function savePipelineDeal(deal: PipelineDealRecord): Promise<PipelineDealRecord> {
  lastPipelineSyncAt = 0;
  const projectScope = commercialCacheScope();
  const existing = await getPipelineDeals();

  clearTombstone(deal.id, projectScope);

  const updatedDeal: PipelineDealRecord = {
    ...deal,
    updatedAt: new Date().toISOString(),
  };

  const idx = existing.findIndex((d) => d.id === deal.id);
  let updatedList: PipelineDealRecord[];
  if (idx >= 0) {
    updatedList = [...existing];
    updatedList[idx] = updatedDeal;
  } else {
    updatedList = [updatedDeal, ...existing];
  }

  await persistDurableDeals(updatedList, projectScope);
  writeProjectScopedStorage(LOCAL_PIPELINE_SEEDED_KEY, 'true', projectScope);

  if (isAppOffline()) {
    await enqueueOfflineAction('save_pipeline_deal', updatedDeal, {
      entityKey: `pipeline:${updatedDeal.id}`,
    });
    return updatedDeal;
  }

  const pushRes = await pushPipelineDealToCloud(updatedDeal);
  if (!pushRes.success && !/permission-denied|insufficient permissions|permisos insuficientes/i.test(String(pushRes.error || ''))) {
    console.warn('[PipelineStorage] Sincronización pendiente, encolando deal:', pushRes.error);
    await enqueueOfflineAction('save_pipeline_deal', updatedDeal, {
      entityKey: `pipeline:${updatedDeal.id}`,
    });
  }

  return updatedDeal;
}

/**
 * Guarda o actualiza múltiples oportunidades en bloque (usado en importación Excel masiva),
 * persistiendo en IndexedDB y sincronizando TODOS los registros sin límite de 50 ítems.
 */
export async function bulkSavePipelineDeals(
  newOrUpdated: PipelineDealRecord[]
): Promise<PipelineDealRecord[]> {
  const projectScope = commercialCacheScope();
  const existing = await getPipelineDeals();
  const map = new Map<string, PipelineDealRecord>();
  const nowIso = new Date().toISOString();

  existing.forEach((d) => map.set(d.id, d));
  const stampedBatch: PipelineDealRecord[] = newOrUpdated.map((d) => {
    clearTombstone(d.id, projectScope);
    const stamped: PipelineDealRecord = {
      ...d,
      updatedAt: nowIso,
    };
    map.set(stamped.id, stamped);
    return stamped;
  });

  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
  );

  await persistDurableDeals(merged, projectScope);
  lastPipelineSyncAt = 0;
  writeProjectScopedStorage(LOCAL_PIPELINE_SEEDED_KEY, 'true', projectScope);

  if (stampedBatch.length > 0) {
    const bulkEntityKey = `pipeline:bulk:${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (isAppOffline()) {
      await enqueueOfflineAction('bulk_save_pipeline', stampedBatch, {
        entityKey: bulkEntityKey,
      });
    } else {
      const pushRes = await pushPipelineDealsBatchToCloud(stampedBatch);
      if (!pushRes.success && !/permission-denied|insufficient permissions|permisos insuficientes/i.test(String(pushRes.error || ''))) {
        const toEnqueue =
          Array.isArray(pushRes.failedDeals) && pushRes.failedDeals.length > 0
            ? pushRes.failedDeals
            : stampedBatch;
        await enqueueOfflineAction('bulk_save_pipeline', toEnqueue, {
          entityKey: bulkEntityKey,
        });
      }
    }
  }

  return merged;
}

/**
 * Elimina una oportunidad del pipeline registrando un tombstone para evitar resurrección.
 */
export async function deletePipelineDeal(id: string): Promise<boolean> {
  lastPipelineSyncAt = 0;
  const projectScope = commercialCacheScope();
  const existing = await getPipelineDeals();

  recordTombstone(id, projectScope);

  const updatedList = existing.filter((d) => d.id !== id);
  await persistDurableDeals(updatedList, projectScope);

  if (isAppOffline()) {
    await enqueueOfflineAction('delete_pipeline_deal', { id }, {
      entityKey: `pipeline:${id}`,
    });
    return true;
  }

  const cloudRes = await pushPipelineDeleteToCloud(id);
  if (!cloudRes.success && !/permission-denied|insufficient permissions|permisos insuficientes/i.test(String(cloudRes.error || ''))) {
    console.warn('[PipelineStorage] Error eliminando en nube, encolado tombstone:', cloudRes.error);
    await enqueueOfflineAction('delete_pipeline_deal', { id }, {
      entityKey: `pipeline:${id}`,
    });
  }

  return true;
}

const PIPELINE_SYNC_TTL_MS = 30_000;
type PipelineSyncResult = {
  count: number;
  source: 'cloud' | 'local';
  uploadedCount?: number;
  failedCount?: number;
  error?: string;
};
let pipelineSyncInFlight: Promise<PipelineSyncResult> | null = null;
let lastPipelineSyncAt = 0;
let lastPipelineSyncScope = '';

/**
 * Sincroniza bidireccionalmente el pipeline con Firestore Cloud sin truncamiento ni orderBy restrictivo.
 */
export async function syncPipelineWithCloud(forceRefresh = false): Promise<PipelineSyncResult> {
  const projectScope = commercialCacheScope();
  if (pipelineSyncInFlight && lastPipelineSyncScope === projectScope) {
    return pipelineSyncInFlight;
  }

  const run = (async (): Promise<PipelineSyncResult> => {
    const localDeals = await getPipelineDeals(true);
    const stones = getTombstones(projectScope);

    if (isAppOffline()) {
      return { count: localDeals.length, source: 'local' };
    }

    if (
      !forceRefresh &&
      lastPipelineSyncScope === projectScope &&
      Date.now() - lastPipelineSyncAt < PIPELINE_SYNC_TTL_MS &&
      localDeals.length > 0
    ) {
      return { count: localDeals.length, source: 'cloud' };
    }

    const instance = getFirestoreInstance();
    const firestoreDb = instance && instance.isReady ? instance.db : null;
    if (!firestoreDb) {
      return { count: localDeals.length, source: 'local' };
    }

    try {
      // Consultar colección completa sin orderBy para no omitir registros sin updatedAt indexado
      const snap = await withTimeout(getDocs(collection(firestoreDb, PIPELINE_COLLECTION)), 8000);
      if (projectScope !== commercialCacheScope()) return { count: 0, source: 'local' };

      const { PIPELINE_INITIAL_SEEDS } = await import('./pipelineSeeds');
      const seedIds = new Set(PIPELINE_INITIAL_SEEDS.map((s) => s.id));

      if (snap.empty) {
        // Nunca auto-empujar semillas de demostración hacia una colección Firestore vacía;
        // solo subir registros reales creados por usuarios.
        const userCreatedDeals = localDeals.filter((d) => !d.isSeed && !seedIds.has(d.id));
        if (userCreatedDeals.length > 0) {
          const pushRes = await pushPipelineDealsBatchToCloud(userCreatedDeals);
          lastPipelineSyncAt = pushRes.success ? Date.now() : 0;
          lastPipelineSyncScope = projectScope;
          return {
            count: localDeals.length,
            source: pushRes.uploaded > 0 ? 'cloud' : 'local',
            uploadedCount: pushRes.uploaded,
            failedCount: userCreatedDeals.length - pushRes.uploaded,
            error: pushRes.error,
          };
        }
        lastPipelineSyncAt = Date.now();
        lastPipelineSyncScope = projectScope;
        return { count: localDeals.length, source: 'cloud', uploadedCount: 0, failedCount: 0 };
      }

      const cloudDealsMap = new Map<string, PipelineDealRecord>();
      snap.forEach((d) => {
        const data = d.data() as PipelineDealRecord;
        const docId = data?.id || d.id;
        if (docId && !stones.has(docId)) {
          cloudDealsMap.set(docId, { ...data, id: docId });
        } else if (docId && stones.has(docId)) {
          deleteDoc(doc(firestoreDb, PIPELINE_COLLECTION, docId)).catch(() => {});
        }
      });

      const mergedMap = new Map<string, PipelineDealRecord>(cloudDealsMap);
      const pendingToPush: PipelineDealRecord[] = [];

      for (const local of localDeals) {
        if (stones.has(local.id)) continue;
        const cloud = mergedMap.get(local.id);
        if (!cloud) {
          // Nunca subir semillas demo auto-hidratadas hacia una colección Firestore activa (!snap.empty)
          if (!local.isSeed && !seedIds.has(local.id)) {
            mergedMap.set(local.id, local);
            pendingToPush.push(local);
          }
        } else {
          const localTime = new Date(local.updatedAt || local.createdAt || 0).getTime();
          const cloudTime = new Date(cloud.updatedAt || cloud.createdAt || 0).getTime();
          if (localTime > cloudTime) {
            mergedMap.set(local.id, local);
            pendingToPush.push(local);
          }
        }
      }

      const mergedList = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
      );

      const pushRes = await pushPipelineDealsBatchToCloud(pendingToPush);

      if (mergedList.length > 0) {
        writeProjectScopedStorage(LOCAL_PIPELINE_SEEDED_KEY, 'true', projectScope);
      }
      await persistDurableDeals(mergedList, projectScope);
      isHydrated = true;
      lastPipelineSyncAt = pushRes.success ? Date.now() : 0;
      lastPipelineSyncScope = projectScope;

      return { count: mergedList.length, source: 'cloud', uploadedCount: pushRes.uploaded,
        failedCount: pendingToPush.length - pushRes.uploaded, error: pushRes.error };
    } catch (err) {
      console.warn('[PipelineStorage] Fallback a datos locales tras error de sincronización nube:', err);
      lastPipelineSyncAt = 0;
      return { count: localDeals.length, source: 'local', error: err instanceof Error ? err.message : String(err) };
    }
  })();

  lastPipelineSyncScope = projectScope;
  pipelineSyncInFlight = run;
  try {
    return await run;
  } finally {
    if (pipelineSyncInFlight === run) {
      pipelineSyncInFlight = null;
    }
  }
}

/**
 * Restablece las oportunidades al catálogo maestro inicial de 70 deals.
 */
export async function resetPipelineToInitialSeeds(): Promise<number> {
  const { PIPELINE_INITIAL_SEEDS } = await import('./pipelineSeeds');
  const projectScope = commercialCacheScope();
  writeProjectScopedStorage(LOCAL_PIPELINE_TOMBSTONES_KEY, '[]', projectScope);
  writeProjectScopedStorage(LOCAL_PIPELINE_SEEDED_KEY, 'true', projectScope);
  await persistDurableDeals([...PIPELINE_INITIAL_SEEDS], projectScope);
  isHydrated = true;
  return PIPELINE_INITIAL_SEEDS.length;
}
