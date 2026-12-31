// ============================================================================
// CISCO AUTOMATED - FIRESTORE CLOUD PERSISTENCE SERVICE (MODULAR SDK v10+)
// Pure Fetch-on-Demand (NO onSnapshot realtime listeners) with Local Failsafe
// ============================================================================

import { APP_VERSION } from '../../core/appVersion';
import { getStorageActor } from '../../core/storage/storageActor';
import {
  collection,
  setDoc,
  updateDoc,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  type Firestore,
} from './edgeFirestoreClient';
import {
  getFirestoreInstance,
  captureProjectContext,
  isProjectContextCurrent,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  removeProjectScopedStorage,
  getActiveProjectScopeKey,
  registerProjectScopedCleanup,
  ensureFirebaseAuthSession,
  getFirebaseAuthInstance,
  getFirebaseAuthDiagnostics,
} from './firebaseConfig';
import {
  CloudEstimateRecord,
  EstimateAccessRequest,
  deduplicateAccessRequests,
  CloudDsvRecord,
  CloudUserRecord,
  EstimateVersionSummary,
  EstimateVersionDetail,
  EstimateVersionInfo,
} from './types';
import {
  getEstimatesMirrorSnapshot,
  estimateMirrorScope,
  saveEstimatesMirrorSnapshot,
  getMirrorLastSyncTimestamp,
  getDeletedEstimateIds,
  addDeletedEstimateId,
  hydrateEstimatesMirrorFromIdb,
  isValidProcessedEstimateRecord,
} from '../../hooks/useEstimatesMirror';
import {
  normalizeIsoTimestamp,
} from '../../utils/dateUtils';
import {
  isAppOffline,
} from '../../core/storage/offlineModeManager';
import {
  enqueueOfflineAction,
  OfflineQueuePersistenceError,
  getPendingOfflineActions,
  removeQueuedDsvSaves,
  removeQueuedOfflineActionsByEntity,
} from '../../core/storage/offlineSyncQueue';
import { idbSet, idbGet, idbDelete, STORES } from '../../core/storage/indexedDbStorage';
import {
  hydrateAndMigrateCollection,
  putCollectionRecordsBatch,
} from '../storage/indexedDbCollectionStore';
import { SEED_DSV_RECORDS } from '../dsv/dsvSeeds';
import { isRealPoNumber, hasAssignedBoSalesOrder } from '../bo/boTrackingTypes';
import { hasCompleteEstimateDetail, requiresEstimateBlocks } from './estimateDetailBlocks';
import {
  deleteMutableEstimateBlocks, estimateRevision, readFirestoreEstimateBlocks, writeFirestoreEstimateBlocks,
} from './firestoreEstimateBlocks';
import { sanitizeForFirestore, withTimeout } from './firestoreHelpers';
import {
  ESTIMATES_FIRESTORE_INDEX_SPEC,
  compareEstimateRecordsDeterministic,
  paginateAndFilterEstimates,
  type EstimatePaginationCursor,
  type EstimateQueryOptions,
  type EstimatePaginatedResult,
} from './estimatePaginationUtils';
export { sanitizeForFirestore, withTimeout };
export {
  ESTIMATES_FIRESTORE_INDEX_SPEC,
  compareEstimateRecordsDeterministic,
  paginateAndFilterEstimates,
  type EstimatePaginationCursor,
  type EstimateQueryOptions,
  type EstimatePaginatedResult,
};
export {
  getDeletedSharedSkuIds,
  addDeletedSharedSkuId,
  getLocalSharedSkuCache,
  saveLocalSharedSkuCache,
  publishSharedSkuRules,
  getSharedSkuRules,
  deleteSharedSkuRule,
} from './sharedSkuCloudService';

const ESTIMATES_COLLECTION = 'estimates';
const DSV_COLLECTION = 'dsv_records';

export const CANONICAL_V0_TAG = 'v0_RAW';
export const LEGACY_V0_TAG = 'v0';
export const LOCAL_ESTIMATE_VERSIONS_VAULT_KEY = 'cisco_estimate_versions_vault_v1';
export const LOCAL_ESTIMATES_PENDING_DELETE_KEY = 'cisco_estimates_pending_delete_v1';

// Claves de Bóveda Redundante Multi-Capa para Registros DSV
const LOCAL_DSV_BACKUP_KEY = 'cisco_cloud_dsv_cache_v2';
const LOCAL_DSV_VAULT_KEY = 'cisco_dsv_permanent_vault_v1';
const LOCAL_DSV_LEGACY_KEY = 'cisco_dsv_backup_cache_v1';
const LOCAL_DSV_DELETED_KEY = 'cisco_dsv_deleted_ids_v1';
const inMemoryDsvDeletedByScope = new Map<string, Set<string>>();

export function getDeletedDsvIds(): Set<string> {
  const scope = dsvCacheScope();
  const deleted = new Set(inMemoryDsvDeletedByScope.get(scope));
  try {
    const raw = typeof localStorage === 'undefined' ? null : readProjectScopedStorage(LOCAL_DSV_DELETED_KEY, scope);
    if (raw) for (const id of JSON.parse(raw)) deleted.add(id);
  } catch {}
  return deleted;
}

export function addDeletedDsvId(id: string): void {
  if (!id) return;
  const current = getDeletedDsvIds();
  current.add(id.trim());
  const scope = dsvCacheScope();
  inMemoryDsvDeletedByScope.set(scope, current);
  try {
    if (typeof localStorage !== 'undefined') writeProjectScopedStorage(LOCAL_DSV_DELETED_KEY, JSON.stringify(Array.from(current)), scope);
  } catch {}
}

// ----------------------------------------------------------------------------
// Local Storage Cache & Mirror Snapshot Helpers (0ms Instant Load + Failsafe)
// ----------------------------------------------------------------------------
export function getLocalEstimatesCache(): CloudEstimateRecord[] {
  return getEstimatesMirrorSnapshot();
}

export function saveLocalEstimatesCache(list: CloudEstimateRecord[], markSyncedNow: boolean = false) {
  saveEstimatesMirrorSnapshot(list, markSyncedNow);
}

// Re-export mirror snapshot helpers for backwards-compatible consumers
export { getEstimatesMirrorSnapshot, getMirrorLastSyncTimestamp, getDeletedEstimateIds, addDeletedEstimateId };

const dsvCaches = new Map<string, CloudDsvRecord[]>();
const dsvCacheScope = () => estimateMirrorScope();
const getDsvMemory = () => dsvCaches.get(dsvCacheScope()) || [];
const inMemoryVersionsVaultByScope = new Map<string, Record<string, Record<string, EstimateVersionDetail>>>();
const hydratedVersionsVaultScopes = new Set<string>();

registerProjectScopedCleanup(() => {
  dsvCaches.clear();
  inMemoryVersionsVaultByScope.clear();
  hydratedVersionsVaultScopes.clear();
});

function getScopedDsvIdbKey(): string {
  return `${LOCAL_DSV_BACKUP_KEY}::${dsvCacheScope()}`;
}

async function hydrateDsvTombstones(): Promise<void> {
  const scope = dsvCacheScope();
  const stored = await idbGet<string[]>(STORES.KEYVAL, `${LOCAL_DSV_DELETED_KEY}::${scope}`).catch(() => null);
  if (dsvCacheScope() === scope && Array.isArray(stored)) {
    inMemoryDsvDeletedByScope.set(scope, new Set([...getDeletedDsvIds(), ...stored]));
  }
}

/**
 * Hidratación asíncrona de caché DSV desde IndexedDB (`CiscoAppCollectionsDB.dsv_records` + fallback `STORES.KEYVAL`)
 * sin truncamiento artificial de 500 registros.
 */
export async function hydrateDsvCacheFromIndexedDb(): Promise<CloudDsvRecord[]> {
  try {
    const scopeKey = dsvCacheScope();
    await hydrateDsvTombstones();
    if (dsvCacheScope() !== scopeKey) return [];
    const deletedIds = getDeletedDsvIds();
    const mergedMap = new Map<string, CloudDsvRecord>();
    let migratedLegacy = false;

    const normalized = await hydrateAndMigrateCollection<CloudDsvRecord>(
      'dsv_records',
      [],
      (r) => String(r.id || ''),
      scopeKey
    );
    for (const r of normalized.records) {
      if (r && r.id && !deletedIds.has(r.id)) {
        mergedMap.set(r.id, r);
      }
    }

    const scopedIdbRecords = await idbGet<CloudDsvRecord[]>(STORES.KEYVAL, getScopedDsvIdbKey());
    const legacyRecords =
      Array.isArray(scopedIdbRecords) && scopedIdbRecords.length > 0
        ? scopedIdbRecords
        : typeof window === 'undefined' && !getStorageActor()
          ? await idbGet<CloudDsvRecord[]>(STORES.KEYVAL, LOCAL_DSV_BACKUP_KEY)
          : null;

    if (Array.isArray(legacyRecords) && legacyRecords.length > 0) {
      for (const r of legacyRecords) {
        if (r && r.id && !deletedIds.has(r.id) && !mergedMap.has(r.id)) {
          mergedMap.set(r.id, r);
          migratedLegacy = true;
        }
      }
    }

    if (dsvCacheScope() !== scopeKey) return [];
    for (const record of getDsvMemory()) {
      if (record.id) mergedMap.set(record.id, record);
    }
    const currentDeleted = getDeletedDsvIds();
    const clean = Array.from(mergedMap.values()).filter((record) =>
      record.id && !isDsvDeleted(record.id, record, currentDeleted)
    ).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    if (clean.length > 0) {
      if (migratedLegacy) {
        putCollectionRecordsBatch(
          'dsv_records',
          clean.map((r) => ({ id: String(r.id), record: r })),
          { projectScope: scopeKey }
        ).catch(() => {});
      }
      dsvCaches.set(scopeKey, clean);
      return clean;
    }
  } catch {}
  return getDsvMemory();
}

export function getLocalDsvCache(): CloudDsvRecord[] {
  try {
    const deletedIds = getDeletedDsvIds();
    const map = new Map<string, CloudDsvRecord>();

    // 1. Memoria rápida
    for (const r of getDsvMemory()) {
      if (r && r.id && !isDsvDeleted(r.id, r, deletedIds)) {
        map.set(r.id, r);
      }
    }

    // 2. LocalStorage y Bóvedas de Respaldo
    if (typeof localStorage !== 'undefined') {
      const scope = dsvCacheScope();
      const rawV2 = readProjectScopedStorage(LOCAL_DSV_BACKUP_KEY, scope);
      const rawVault = readProjectScopedStorage(LOCAL_DSV_VAULT_KEY, scope);
      const rawLegacy = readProjectScopedStorage(LOCAL_DSV_LEGACY_KEY, scope);

      const listV2: CloudDsvRecord[] = rawV2 ? JSON.parse(rawV2) : [];
      const listVault: CloudDsvRecord[] = rawVault ? JSON.parse(rawVault) : [];
      const listLegacy: CloudDsvRecord[] = rawLegacy ? JSON.parse(rawLegacy) : [];

      for (const r of [...listLegacy, ...listVault, ...listV2]) {
        const rid = r?.id ? String(r.id) : '';
        if (!rid || isDsvDeleted(rid, r, deletedIds)) continue;
        if (!map.has(rid)) {
          map.set(rid, r);
        }
      }
    }

    // 3. Semillas maestras iniciales (si no hay registros y el usuario no los eliminó explícitamente)
    if (map.size === 0 && deletedIds.size === 0) {
      for (const seed of SEED_DSV_RECORDS) {
        if (seed.id) map.set(seed.id, seed);
      }
    }

    const result = Array.from(map.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    if (getDsvMemory().length === 0 && result.length > 0) {
      dsvCaches.set(dsvCacheScope(), result);
    }
    return result;
  } catch {
    return getDsvMemory();
  }
}

const LOCAL_DSV_MAX_BYTES = 20_000;
const DSV_KEYVAL_MAX_ITEMS = 500;

export function saveLocalDsvCache(list: CloudDsvRecord[]) {
  try {
    const scopeKey = dsvCacheScope();
    const deletedIds = getDeletedDsvIds();
    // Preservar el historial completo sin truncamiento en IndexedDB/SQLite por registro
    const cleanList = list.filter((r) => r && r.id && !isDsvDeleted(r.id, r, deletedIds));
    dsvCaches.set(scopeKey, cleanList);

    // 1. Guardar por registro en CiscoAppCollectionsDB (`dsv_records`) y SQLite WASM sin límite de 500 ítems
    const batchResPromise = putCollectionRecordsBatch(
      'dsv_records',
      cleanList.map((r) => ({ id: String(r.id), record: r })),
      { projectScope: scopeKey, replaceAllInScope: true }
    );

    if (cleanList.length <= DSV_KEYVAL_MAX_ITEMS) {
      idbSet(STORES.KEYVAL, getScopedDsvIdbKey(), cleanList).catch(() => {});
    } else {
      batchResPromise
        .then((res) => {
          if (res?.success) {
            idbDelete(STORES.KEYVAL, `${LOCAL_DSV_BACKUP_KEY}::${scopeKey}`).catch(() => {});
          }
        })
        .catch(() => {});
    }

    if (typeof localStorage === 'undefined') return;

    // 2. Preservar LocalStorage ultra-ligero (<= 20 KB): datos pesados DSV viven en SQLite + IndexedDB
    try {
      const serialized = JSON.stringify(cleanList);
      removeProjectScopedStorage(LOCAL_DSV_VAULT_KEY, scopeKey);
      removeProjectScopedStorage(LOCAL_DSV_LEGACY_KEY, scopeKey);
      if (serialized.length <= LOCAL_DSV_MAX_BYTES) {
        writeProjectScopedStorage(LOCAL_DSV_BACKUP_KEY, serialized, scopeKey);
      } else {
        removeProjectScopedStorage(LOCAL_DSV_BACKUP_KEY, scopeKey);
      }
    } catch {}
  } catch {}
}

/**
 * Recursively removes all `undefined` fields from objects and arrays,
 * preventing Firebase Firestore's "Unsupported field value: undefined" error.
 */

// ----------------------------------------------------------------------------
// 1. ESTIMATES (CCW QUOTER) CLOUD SERVICE
// ----------------------------------------------------------------------------

/**
 * Generates a deterministic Firestore Document ID for an Estimate so re-saving
 * or re-downloading the same Estimate updates it cleanly without creating duplicates.
 */
export function buildEstimateDocId(
  estimateId?: string,
  dealId?: string,
  fileName?: string
): string {
  const cleanEst = String(estimateId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (cleanEst && cleanEst.toUpperCase() !== 'NA' && cleanEst.toUpperCase() !== 'ESTIMATE') {
    return `est_${cleanEst}`;
  }
  const cleanDeal = String(dealId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanFile = String(fileName || '')
    .trim()
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  if (cleanDeal && cleanDeal.toUpperCase() !== 'NA') {
    return `est_${cleanDeal}_${cleanFile || 'doc'}`;
  }
  if (cleanFile) {
    return `est_file_${cleanFile}`;
  }
  return 'est_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

export interface EstimateAtomicWritePayload {
  docId: string;
  rootPayload: Record<string, any>;
  versionTag: string;
  versionPayload: Record<string, any>;
  v0Payload?: Record<string, any> | null;
  operationId: string;
}

export interface EstimatePersistenceDriver {
  readRootDoc?: (docId: string) => Promise<{ exists: boolean; data?: Partial<CloudEstimateRecord> }>;
  checkV0Doc?: (
    docId: string
  ) => Promise<{ status: 'EXISTS' | 'CONFIRMED_ABSENT' | 'READ_ERROR'; data?: EstimateVersionDetail; error?: string }>;
  commitAtomicEstimateAndVersion: (payload: EstimateAtomicWritePayload) => Promise<void>;
  listVersionDocIds?: (docId: string) => Promise<string[]>;
  deleteEstimateAndVersionsBatch?: (docId: string, versionIds: string[]) => Promise<void>;
}

const VERSIONS_VAULT_LOCALSTORAGE_MAX_BYTES = 20_000;
const IDB_VERSIONS_VAULT_PREFIX = 'estimate_versions_vault_idb_v1::';

function resolveVersionsVaultScope(projectId?: string): string {
  const scope = (projectId || getActiveProjectScopeKey() || 'default_local').trim();
  return scope || 'default_local';
}

function versionsStorageKey(key: string): string {
  const actor = getStorageActor();
  return actor ? `${key}::user:${actor}` : key;
}

function getIdbVersionsVaultKey(projectId?: string): string {
  return versionsStorageKey(`${IDB_VERSIONS_VAULT_PREFIX}${resolveVersionsVaultScope(projectId)}`);
}

/**
 * Hidrata de forma idempotente la bóveda de versiones (`v0_RAW`, `v1..vN`) desde SQLite WASM / IndexedDB
 * y limpia copias pesadas previas en LocalStorage sin pérdida de datos.
 */
export async function hydrateEstimateVersionsVaultFromIdb(
  projectId?: string,
  forceRefresh: boolean = false
): Promise<Record<string, Record<string, EstimateVersionDetail>>> {
  const scopeKey = versionsStorageKey(resolveVersionsVaultScope(projectId));
  const storageKey = versionsStorageKey(LOCAL_ESTIMATE_VERSIONS_VAULT_KEY);
  const idbKey = getIdbVersionsVaultKey(projectId);
  if (!forceRefresh && hydratedVersionsVaultScopes.has(scopeKey) && inMemoryVersionsVaultByScope.has(scopeKey)) {
    return inMemoryVersionsVaultByScope.get(scopeKey)!;
  }

  const merged: Record<string, Record<string, EstimateVersionDetail>> = {
    ...(inMemoryVersionsVaultByScope.get(scopeKey) || {}),
  };

  try {
    const idbVault = await idbGet<Record<string, Record<string, EstimateVersionDetail>>>(
      STORES.KEYVAL,
      idbKey
    );
    if (idbVault && typeof idbVault === 'object') {
      for (const [docId, vers] of Object.entries(idbVault)) {
        if (vers && typeof vers === 'object') {
          merged[docId] = { ...vers, ...(merged[docId] || {}) };
        }
      }
    }
  } catch {}

  // Migrar cualquier copia heredada en localStorage (incluyendo clave consolidada por modernStorageEngine)
  try {
    if (typeof localStorage !== 'undefined') {
      const legacyLsRaw = readProjectScopedStorage(storageKey, projectId);
      if (legacyLsRaw) {
        const parsed = JSON.parse(legacyLsRaw);
        if (parsed && typeof parsed === 'object') {
          for (const [docId, vers] of Object.entries(parsed)) {
            if (vers && typeof vers === 'object') {
              merged[docId] = { ...(vers as Record<string, EstimateVersionDetail>), ...(merged[docId] || {}) };
            }
          }
        }
        if (legacyLsRaw.length > VERSIONS_VAULT_LOCALSTORAGE_MAX_BYTES) {
          await idbSet(STORES.KEYVAL, idbKey, merged).catch(() => {});
          removeProjectScopedStorage(storageKey, projectId);
        }
      }
    }
  } catch {}

  inMemoryVersionsVaultByScope.set(scopeKey, merged);
  hydratedVersionsVaultScopes.add(scopeKey);
  return merged;
}

/**
 * Reads the project-scoped local versions vault (`docId -> versionTag -> EstimateVersionDetail`).
 * Prioritizes RAM + SQLite/IndexedDB to avoid saturating the 5 MB LocalStorage limit.
 */
export function getLocalEstimateVersionsVault(
  projectId?: string
): Record<string, Record<string, EstimateVersionDetail>> {
  const scopeKey = versionsStorageKey(resolveVersionsVaultScope(projectId));
  const storageKey = versionsStorageKey(LOCAL_ESTIMATE_VERSIONS_VAULT_KEY);
  const inMem = inMemoryVersionsVaultByScope.get(scopeKey);
  if (inMem) {
    return inMem;
  }

  let seeded: Record<string, Record<string, EstimateVersionDetail>> = {};
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = readProjectScopedStorage(storageKey, projectId);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          seeded = parsed;
        }
        if (raw.length > VERSIONS_VAULT_LOCALSTORAGE_MAX_BYTES) {
          idbSet(STORES.KEYVAL, getIdbVersionsVaultKey(projectId), seeded)
            .then((ok) => {
              if (ok) removeProjectScopedStorage(storageKey, projectId);
            })
            .catch(() => {});
        }
      }
    }
  } catch {}

  inMemoryVersionsVaultByScope.set(scopeKey, seeded);
  return seeded;
}

export function saveLocalEstimateVersionsVault(
  vault: Record<string, Record<string, EstimateVersionDetail>>,
  projectId?: string
): void {
  const scopeKey = versionsStorageKey(resolveVersionsVaultScope(projectId));
  const storageKey = versionsStorageKey(LOCAL_ESTIMATE_VERSIONS_VAULT_KEY);
  const safeVault = vault && typeof vault === 'object' ? vault : {};
  inMemoryVersionsVaultByScope.set(scopeKey, safeVault);

  // Persistir SIEMPRE el historial completo en SQLite WASM / IndexedDB (capacidad en Gigabytes)
  idbSet(STORES.KEYVAL, getIdbVersionsVaultKey(projectId), safeVault).catch(() => {});

  // Preservar LocalStorage ultra-ligero (<= 20 KB): evitar saturar cuota de 5 MB con BOMs completos
  try {
    if (typeof localStorage === 'undefined') return;
    const serialized = JSON.stringify(safeVault);
    if (serialized.length <= VERSIONS_VAULT_LOCALSTORAGE_MAX_BYTES) {
      writeProjectScopedStorage(storageKey, serialized, projectId);
    } else {
      removeProjectScopedStorage(storageKey, projectId);
    }
  } catch {
    removeProjectScopedStorage(storageKey, projectId);
  }
}

export function getLocalEstimateVersionDetail(
  docId: string,
  versionTag: string,
  projectId?: string
): EstimateVersionDetail | null {
  const vault = getLocalEstimateVersionsVault(projectId);
  const docVersions = vault[docId];
  if (!docVersions) return null;
  if (versionTag === CANONICAL_V0_TAG || versionTag === LEGACY_V0_TAG) {
    return docVersions[CANONICAL_V0_TAG] || docVersions[LEGACY_V0_TAG] || null;
  }
  return docVersions[versionTag] || null;
}

export function putLocalEstimateVersionDetail(
  docId: string,
  versionTag: string,
  detail: EstimateVersionDetail,
  options?: { immutableIfV0?: boolean; projectId?: string }
): void {
  const vault = getLocalEstimateVersionsVault(options?.projectId);
  if (!vault[docId]) {
    vault[docId] = {};
  }
  const canonicalTag =
    versionTag === LEGACY_V0_TAG || versionTag === CANONICAL_V0_TAG
      ? CANONICAL_V0_TAG
      : versionTag;

  // Never overwrite an existing v0_RAW in local vault when immutableIfV0 is true (default)
  if (
    canonicalTag === CANONICAL_V0_TAG &&
    (options?.immutableIfV0 ?? true) &&
    (vault[docId][CANONICAL_V0_TAG] || vault[docId][LEGACY_V0_TAG])
  ) {
    return;
  }

  vault[docId][canonicalTag] = {
    ...detail,
    id: canonicalTag,
    versionTag: canonicalTag,
  };
  saveLocalEstimateVersionsVault(vault, options?.projectId);
}

/**
 * Verifies whether a candidate payload represents authentic original `v0` data (unmodified CCW BOM)
 * rather than an already-edited `v1+` quote with commercial margins or internación/arancel markups.
 */
export function isAuthenticRawV0Payload(
  record: Omit<CloudEstimateRecord, 'id'>,
  versionNumber: number
): boolean {
  if (versionNumber !== 0 && record.activeVersionTag !== CANONICAL_V0_TAG && record.activeVersionTag !== LEGACY_V0_TAG) {
    return false;
  }
  const marginPct = Number(record.financialSummary?.margenPct ?? 0);
  if (marginPct > 0.0001) {
    return false;
  }
  const items = Array.isArray(record.items) ? record.items : [];
  for (const item of items) {
    const netUnit = Number(item.netCiscoUnit ?? 0);
    const saleUnit = Number(item.precioVentaUnitario ?? netUnit);
    if (netUnit > 0 && saleUnit > netUnit * 1.001) {
      return false;
    }
  }
  return true;
}

let activeCloudUploadsCount = 0;

export function hasActiveCloudUploads(): boolean {
  return activeCloudUploadsCount > 0;
}

export function getActiveCloudUploadsCount(): number {
  return activeCloudUploadsCount;
}

async function trackCloudUpload<T>(fn: () => Promise<T>): Promise<T> {
  activeCloudUploadsCount += 1;
  try {
    return await fn();
  } finally {
    activeCloudUploadsCount = Math.max(0, activeCloudUploadsCount - 1);
  }
}

function isTransientConnectivityError(errMsg: string): boolean {
  const lower = String(errMsg || '').toLowerCase();
  if (!lower) return false;
  if (
    lower.includes('permission-denied') ||
    lower.includes('permission') ||
    lower.includes('unauthenticated') ||
    lower.includes('invalid-argument') ||
    lower.includes('failed-precondition') ||
    lower.includes('resource-exhausted') ||
    lower.includes('exceeds the maximum') ||
    lower.includes('document too large')
  ) {
    return false;
  }
  return (
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('unavailable') ||
    lower.includes('deadline-exceeded') ||
    lower.includes('aborted') ||
    lower.includes('cancelled') ||
    lower.includes('internal') ||
    lower.includes('unknown') ||
    lower.includes('failed to fetch') ||
    lower.includes('failed to get document') ||
    lower.includes('networkerror') ||
    lower.includes('connection') ||
    lower.includes('disconnected') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('timeout') ||
    lower.includes('tiempo de espera')
  );
}

export function formatFirestoreErrorText(err: any): string {
  const code = String(err?.code || '').trim();
  const msg = String(err?.message || '').trim();
  return [code, msg].filter(Boolean).join(' ');
}

export function isPermissionOrAuthError(errMsg: string): boolean {
  const lower = String(errMsg || '').toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('permission-denied') ||
    lower.includes('permission_denied') ||
    lower.includes('insufficient permissions') ||
    lower.includes('missing or insufficient') ||
    lower.includes('unauthenticated')
  );
}

export function isRetryableAuthOrCloudError(errMsg: string): boolean {
  const lower = String(errMsg || '').toLowerCase();
  if (!lower) return false;
  if (
    lower.includes('invalid-argument') ||
    lower.includes('exceeds the maximum') ||
    lower.includes('document too large')
  ) {
    return false;
  }
  return (
    isTransientConnectivityError(lower) ||
    isPermissionOrAuthError(lower) ||
    lower.includes('resource-exhausted')
  );
}

/**
 * Distinguishes 3 states for `v0_RAW` (and legacy alias `v0`):
 * - `EXISTS`: `v0_RAW` or `v0` already exists (must NOT be overwritten).
 * - `CONFIRMED_ABSENT`: Confirmed that neither `v0_RAW` nor `v0` exists.
 * - `READ_ERROR`: Read failed (network/timeout/permission); must NOT assume absence or overwrite!
 */
export async function checkV0ExistenceState(
  docId: string,
  options?: {
    driver?: EstimatePersistenceDriver;
    projectId?: string;
    verifyRemoteIfLocal?: boolean;
    expectedUsername?: string;
    firestore?: Firestore;
    metadataOnly?: boolean;
  }
): Promise<{
  status: 'EXISTS' | 'CONFIRMED_ABSENT' | 'READ_ERROR';
  existingV0?: EstimateVersionDetail;
  remoteConfirmed?: boolean;
  error?: string;
}> {
  if (!options?.driver) {
    await hydrateEstimateVersionsVaultFromIdb(options?.projectId).catch(() => null);
  }
  const localV0 = getLocalEstimateVersionDetail(docId, CANONICAL_V0_TAG, options?.projectId);

  if (options?.driver?.checkV0Doc) {
    const remoteRes = await options.driver.checkV0Doc(docId);
    if (remoteRes.status === 'EXISTS') {
      return { status: 'EXISTS', existingV0: remoteRes.data || localV0 || undefined, remoteConfirmed: true };
    }
    if (remoteRes.status === 'READ_ERROR') {
      return localV0
        ? { status: 'EXISTS', existingV0: localV0 }
        : { status: 'READ_ERROR', error: remoteRes.error || 'Error leyendo v0_RAW remoto' };
    }
    return { status: 'CONFIRMED_ABSENT' };
  }

  const { db, isReady } = options?.firestore ? { db: options.firestore, isReady: true } : getFirestoreInstance();
  if (localV0 && (!options?.verifyRemoteIfLocal || !isReady || !db || isAppOffline())) {
    return { status: 'EXISTS', existingV0: localV0 };
  }

  if (!isReady || !db) {
    return { status: 'CONFIRMED_ABSENT' };
  }

  try {
    if (!options?.firestore && !isAppOffline()) {
      await ensureFirebaseAuthSession(
        options?.expectedUsername ? { expectedUsername: options.expectedUsername } : undefined
      ).catch(() => false);
    }

    const canonicalRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', CANONICAL_V0_TAG);
    const legacyRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', LEGACY_V0_TAG);

    const [canonicalResult, legacyResult] = await Promise.allSettled([
      withTimeout(getDoc(canonicalRef), 4500),
      withTimeout(getDoc(legacyRef), 4500),
    ]);

    if (canonicalResult.status === 'fulfilled' && canonicalResult.value.exists()) {
      const data = canonicalResult.value.data();
      const d = {
        ...data,
        ...(data.detailManifest && !options?.metadataOnly
          ? await readFirestoreEstimateBlocks(canonicalRef.parent.parent!, CANONICAL_V0_TAG, data.detailManifest)
          : {}),
      } as EstimateVersionDetail;
      return {
        status: 'EXISTS',
        remoteConfirmed: true,
        existingV0: { ...d, id: CANONICAL_V0_TAG, versionTag: CANONICAL_V0_TAG },
      };
    }

    if (legacyResult.status === 'fulfilled' && legacyResult.value.exists()) {
      const d = legacyResult.value.data() as EstimateVersionDetail;
      return {
        status: 'EXISTS',
        remoteConfirmed: true,
        existingV0: { ...d, id: CANONICAL_V0_TAG, versionTag: CANONICAL_V0_TAG },
      };
    }

    if (canonicalResult.status === 'rejected' || legacyResult.status === 'rejected') {
      if (localV0) {
        return { status: 'EXISTS', existingV0: localV0 };
      }
      const errReason =
        canonicalResult.status === 'rejected'
          ? canonicalResult.reason?.message || canonicalResult.reason
          : legacyResult.status === 'rejected'
          ? legacyResult.reason?.message || legacyResult.reason
          : 'Error leyendo v0_RAW en Firestore';
      return {
        status: 'READ_ERROR',
        error: String(errReason || 'Error leyendo v0_RAW en Firestore'),
      };
    }

    return { status: 'CONFIRMED_ABSENT' };
  } catch (err: any) {
    if (localV0) {
      return { status: 'EXISTS', existingV0: localV0 };
    }
    return {
      status: 'READ_ERROR',
      error: err?.message || 'Error de lectura al verificar v0_RAW en Firestore',
    };
  }
}

const ALLOWED_ESTIMATE_ROOT_FIELDS = new Set([
  'dealId', 'estimateId', 'partnerName', 'clientFinalName', 'modelName',
  'originalFileName', 'createdAt', 'updatedAt', 'creator', 'financialSummary',
  'headerInfo', 'itemsCount', 'items', 'customOverrideMap', 'fastTrackPromoMap',
  'isRestricted', 'isLocalOnly', 'storageScope', 'privacyLevel', 'allowedUsers',
  'accessRequests', 'syncedToCloud', 'syncStatus', 'lastOperationId', 'v0Status',
  'lifecycleState', 'archivedAt', 'archivedBy', 'activeVersion', 'activeVersionTag',
  'baselineV0Amount', 'currentAmount', 'versionsCount', 'versionsSummary',
]);

const ALLOWED_ESTIMATE_VERSION_FIELDS = new Set([
  'id', 'estimateId', 'versionNumber', 'versionTag', 'type', 'totalAmount',
  'netCiscoTotal', 'marginPct', 'internacionPct', 'arancelPct', 'itemsCount',
  'createdAt', 'creatorUsername', 'creatorFullName', 'originalFileName', 'note',
  'items', 'customOverrideMap', 'fastTrackPromoMap', 'headerInfo',
]);

function clampRuleString(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  return String(val).slice(0, maxLen);
}

function clampRuleNonNegNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

function clampRuleAnyNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function clampRuleMap(val: unknown, maxKeys: number): Record<string, any> | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const entries = Object.entries(val as Record<string, any>);
  if (entries.length <= maxKeys) return val as Record<string, any>;
  return Object.fromEntries(entries.slice(0, maxKeys));
}

function pickWhitelistedFields(raw: Record<string, any>, allowedSet: Set<string>): Record<string, any> {
  const picked: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (allowedSet.has(k) && v !== undefined) {
      picked[k] = v;
    }
  }
  return picked;
}

/**
 * Normalizes and whitelists a root `estimates/{docId}` payload to guarantee full conformance
 * with `firestore.rules` (`allowedEstimateFields()` and `isValidEstimate()`).
 */
export function sanitizeEstimateRootPayloadForFirestore(raw: Record<string, any>): Record<string, any> {
  const root = sanitizeForFirestore(pickWhitelistedFields(raw, ALLOWED_ESTIMATE_ROOT_FIELDS));
  const stringBounds: Array<[string, number]> = [
    ['estimateId', 500], ['dealId', 500], ['partnerName', 500], ['clientFinalName', 500],
    ['modelName', 500], ['originalFileName', 1000], ['createdAt', 100], ['updatedAt', 100],
    ['archivedAt', 100], ['archivedBy', 200], ['storageScope', 50], ['privacyLevel', 50],
    ['syncStatus', 50], ['lastOperationId', 300], ['v0Status', 100], ['lifecycleState', 50],
    ['activeVersionTag', 50],
  ];
  for (const [key, maxLen] of stringBounds) {
    if (key in root && root[key] !== null) {
      root[key] = clampRuleString(root[key], maxLen);
    }
  }
  if (!root.estimateId && !root.dealId && !Array.isArray(root.items)) {
    root.estimateId = 'NA';
  }
  if ('itemsCount' in root && root.itemsCount !== null) root.itemsCount = clampRuleNonNegNumber(root.itemsCount, 0);
  if ('activeVersion' in root && root.activeVersion !== null) root.activeVersion = clampRuleNonNegNumber(root.activeVersion, 0);
  if ('versionsCount' in root && root.versionsCount !== null) root.versionsCount = clampRuleNonNegNumber(root.versionsCount, 0);
  if ('baselineV0Amount' in root && root.baselineV0Amount !== null) root.baselineV0Amount = clampRuleAnyNumber(root.baselineV0Amount, 0);
  if ('currentAmount' in root && root.currentAmount !== null) root.currentAmount = clampRuleAnyNumber(root.currentAmount, 0);
  if (Array.isArray(root.allowedUsers) && root.allowedUsers.length > 500) root.allowedUsers = root.allowedUsers.slice(0, 500);
  if (Array.isArray(root.accessRequests) && root.accessRequests.length > 500) root.accessRequests = root.accessRequests.slice(0, 500);
  if (Array.isArray(root.versionsSummary) && root.versionsSummary.length > 500) root.versionsSummary = root.versionsSummary.slice(-500);
  if (root.creator && typeof root.creator === 'object') root.creator = clampRuleMap(root.creator, 25);
  if (root.financialSummary && typeof root.financialSummary === 'object') root.financialSummary = clampRuleMap(root.financialSummary, 40);
  if (root.headerInfo && typeof root.headerInfo === 'object') root.headerInfo = clampRuleMap(root.headerInfo, 60);
  return root;
}

/**
 * Normalizes and whitelists a version subcollection payload (`versions/{versionTag}` / `v0_RAW`)
 * to guarantee full conformance with `firestore.rules` (`allowedEstimateVersionFields()` and `isValidEstimateVersion()`).
 */
export function sanitizeEstimateVersionPayloadForFirestore(raw: Record<string, any>): Record<string, any> {
  const ver = sanitizeForFirestore(pickWhitelistedFields(raw, ALLOWED_ESTIMATE_VERSION_FIELDS));
  ver.versionNumber = clampRuleNonNegNumber(ver.versionNumber, 0);
  ver.versionTag = (clampRuleString(ver.versionTag || (ver.versionNumber === 0 ? CANONICAL_V0_TAG : `v${ver.versionNumber}`), 50) || 'v1').trim() || 'v1';
  const stringBounds: Array<[string, number]> = [
    ['id', 100], ['estimateId', 500], ['type', 50], ['createdAt', 100],
    ['creatorUsername', 200], ['creatorFullName', 200], ['originalFileName', 1000], ['note', 5000],
  ];
  for (const [key, maxLen] of stringBounds) {
    if (key in ver && ver[key] !== null) {
      ver[key] = clampRuleString(ver[key], maxLen);
    }
  }
  for (const numKey of ['totalAmount', 'netCiscoTotal', 'marginPct', 'internacionPct', 'arancelPct']) {
    if (numKey in ver && ver[numKey] !== null) {
      ver[numKey] = clampRuleAnyNumber(ver[numKey], 0);
    }
  }
  if ('itemsCount' in ver && ver.itemsCount !== null) ver.itemsCount = clampRuleNonNegNumber(ver.itemsCount, 0);
  if (ver.headerInfo && typeof ver.headerInfo === 'object') ver.headerInfo = clampRuleMap(ver.headerInfo, 60);
  return ver;
}

/**
 * Checks root and version payloads against `firestore.rules` constraints to surface exact diagnostics
 * if a security rule unexpectedly rejects a write.
 */
export function diagnoseEstimateRulesCompatibility(
  rootPayload: Record<string, any> | null,
  versionPayload: Record<string, any> | null
): string[] {
  const issues: string[] = [];
  const checkOptNullStr = (obj: Record<string, any>, prefix: string, key: string, maxLen: number) => {
    if (!(key in obj) || obj[key] === null) return;
    if (typeof obj[key] !== 'string') issues.push(`${prefix}.${key}:type=${typeof obj[key]}`);
    else if (obj[key].length > maxLen) issues.push(`${prefix}.${key}:len=${obj[key].length}>${maxLen}`);
  };
  const checkOptNullMap = (obj: Record<string, any>, prefix: string, key: string, maxKeys: number) => {
    if (!(key in obj) || obj[key] === null) return;
    if (typeof obj[key] !== 'object' || Array.isArray(obj[key])) {
      issues.push(`${prefix}.${key}:notMap=${Array.isArray(obj[key]) ? 'array' : typeof obj[key]}`);
    } else if (Object.keys(obj[key]).length > maxKeys) {
      issues.push(`${prefix}.${key}:size=${Object.keys(obj[key]).length}>${maxKeys}`);
    }
  };
  const checkOptNullList = (obj: Record<string, any>, prefix: string, key: string, maxItems: number) => {
    if (!(key in obj) || obj[key] === null) return;
    if (!Array.isArray(obj[key])) issues.push(`${prefix}.${key}:notList=${typeof obj[key]}`);
    else if (obj[key].length > maxItems) issues.push(`${prefix}.${key}:len=${obj[key].length}>${maxItems}`);
  };
  const checkOptNullNum = (obj: Record<string, any>, prefix: string, key: string, nonNeg: boolean) => {
    if (!(key in obj) || obj[key] === null) return;
    if (typeof obj[key] !== 'number' || !Number.isFinite(obj[key])) {
      issues.push(`${prefix}.${key}:notNum=${String(obj[key])}`);
    } else if (nonNeg && obj[key] < 0) {
      issues.push(`${prefix}.${key}:neg=${obj[key]}`);
    }
  };
  const checkOptNullBool = (obj: Record<string, any>, prefix: string, key: string) => {
    if (!(key in obj) || obj[key] === null) return;
    if (typeof obj[key] !== 'boolean') issues.push(`${prefix}.${key}:notBool=${typeof obj[key]}`);
  };

  if (rootPayload) {
    const keys = Object.keys(rootPayload);
    if (keys.length === 0 || keys.length >= 120) issues.push(`root.keys=${keys.length}`);
    for (const k of keys) {
      if (!ALLOWED_ESTIMATE_ROOT_FIELDS.has(k)) issues.push(`root.extra=${k}`);
    }
    if (
      typeof rootPayload.estimateId !== 'string' &&
      typeof rootPayload.dealId !== 'string' &&
      !Array.isArray(rootPayload.items)
    ) {
      issues.push('root.missingIdentity');
    }
    for (const [k, max] of [
      ['id', 500], ['estimateId', 500], ['dealId', 500], ['partnerName', 500],
      ['clientFinalName', 500], ['modelName', 500], ['originalFileName', 1000],
      ['createdAt', 100], ['updatedAt', 100], ['archivedAt', 100], ['archivedBy', 200],
      ['storageScope', 50], ['privacyLevel', 50], ['syncStatus', 50],
      ['lastOperationId', 300], ['v0Status', 100], ['lifecycleState', 50], ['activeVersionTag', 50],
    ] as Array<[string, number]>) {
      checkOptNullStr(rootPayload, 'root', k, max);
    }
    checkOptNullMap(rootPayload, 'root', 'creator', 25);
    checkOptNullMap(rootPayload, 'root', 'financialSummary', 40);
    checkOptNullMap(rootPayload, 'root', 'headerInfo', 60);
    checkOptNullMap(rootPayload, 'root', 'customOverrideMap', 2500);
    checkOptNullMap(rootPayload, 'root', 'fastTrackPromoMap', 2500);
    checkOptNullNum(rootPayload, 'root', 'itemsCount', true);
    checkOptNullNum(rootPayload, 'root', 'activeVersion', true);
    checkOptNullNum(rootPayload, 'root', 'versionsCount', true);
    checkOptNullNum(rootPayload, 'root', 'baselineV0Amount', false);
    checkOptNullNum(rootPayload, 'root', 'currentAmount', false);
    checkOptNullBool(rootPayload, 'root', 'isRestricted');
    checkOptNullBool(rootPayload, 'root', 'isLocalOnly');
    checkOptNullBool(rootPayload, 'root', 'syncedToCloud');
    checkOptNullList(rootPayload, 'root', 'items', 2500);
    checkOptNullList(rootPayload, 'root', 'allowedUsers', 500);
    checkOptNullList(rootPayload, 'root', 'accessRequests', 500);
    checkOptNullList(rootPayload, 'root', 'versionsSummary', 500);
  }
  if (versionPayload) {
    const keys = Object.keys(versionPayload);
    if (keys.length === 0 || keys.length >= 120) issues.push(`ver.keys=${keys.length}`);
    for (const k of keys) {
      if (!ALLOWED_ESTIMATE_VERSION_FIELDS.has(k)) issues.push(`ver.extra=${k}`);
    }
    if (typeof versionPayload.versionNumber !== 'number' || !Number.isFinite(versionPayload.versionNumber) || versionPayload.versionNumber < 0) {
      issues.push(`ver.num=${versionPayload.versionNumber}`);
    }
    if (typeof versionPayload.versionTag !== 'string' || versionPayload.versionTag.length < 1 || versionPayload.versionTag.length > 50) {
      issues.push(`ver.tag=${String(versionPayload.versionTag)}`);
    }
    for (const [k, max] of [
      ['id', 100], ['estimateId', 500], ['type', 50], ['createdAt', 100],
      ['creatorUsername', 200], ['creatorFullName', 200], ['originalFileName', 1000], ['note', 5000],
    ] as Array<[string, number]>) {
      checkOptNullStr(versionPayload, 'ver', k, max);
    }
    for (const k of ['totalAmount', 'netCiscoTotal', 'marginPct', 'internacionPct', 'arancelPct']) {
      checkOptNullNum(versionPayload, 'ver', k, false);
    }
    checkOptNullNum(versionPayload, 'ver', 'itemsCount', true);
    checkOptNullList(versionPayload, 'ver', 'items', 2500);
    checkOptNullMap(versionPayload, 'ver', 'customOverrideMap', 2500);
    checkOptNullMap(versionPayload, 'ver', 'fastTrackPromoMap', 2500);
    checkOptNullMap(versionPayload, 'ver', 'headerInfo', 60);
  }
  return issues;
}

/**
 * Saves or updates a completed CCW Estimate record and its active version atomically in Firestore.
 * Guarantees:
 * - Item 1: Root header (`estimates/{docId}`) and version document (`estimates/{docId}/versions/{versionTag}`)
 *   are committed together via `writeBatch` (or injectable atomic driver). Header `activeVersionTag` never points
 *   to an unpersisted version, and `syncedToCloud: true` is set ONLY after full confirmation.
 * - Item 2: `v0_RAW` is conditionally created only from authentic unmodified `v0` data and is strictly immutable.
 *   Read errors never trigger `v0` overwrite, and modified `v1+` lines are never fabricated into a fake `v0`.
 */
export async function saveEstimateToCloud(
  record: Omit<CloudEstimateRecord, 'id'>,
  options?: {
    driver?: EstimatePersistenceDriver;
    operationId?: string;
    isLocalOnly?: boolean;
    storageScope?: 'cloud' | 'local_only';
    autoIncrementIfExisting?: boolean;
    preservePreviousVersions?: boolean;
    replayOfflineVersion?: boolean;
    isBackgroundAutoSave?: boolean;
    expectedCloudRevision?: CloudEstimateRecord['cloudBaseRevision'];
    firestore?: Firestore;
    note?: string;
    rawV0Snapshot?: {
      items: CloudEstimateRecord['items'];
      totalNetCisco: number;
      createdAt?: string;
    };
  }
): Promise<{
  success: boolean;
  id?: string;
  versionNumber?: number;
  versionTag?: string;
  operationId?: string;
  syncStatus?: 'SYNCED' | 'PENDING_SYNC' | 'UNCERTAIN_COMMIT' | 'LOCAL_ONLY';
  v0Status?: 'PRESENT_IMMUTABLE' | 'UNAVAILABLE_ORIGINAL' | 'READ_ERROR_DEFERRED';
  skippedImmutableV0?: boolean;
  error?: string;
}> {
  const capturedCtx = captureProjectContext();
  const docId = buildEstimateDocId(record.estimateId, record.dealId, record.originalFileName);
  const nowIso = new Date().toISOString();

  const isLocalOnly = Boolean(
    options?.isLocalOnly ||
    options?.storageScope === 'local_only' ||
    record.isLocalOnly ||
    record.storageScope === 'local_only' ||
    record.privacyLevel === 'local_only'
  );

  // 1. Check existing local record to preserve permissions, baseline, and versions
  const localList = getLocalEstimatesCache();
  const existingLocal = localList.find(
    (x) =>
      x.id === docId ||
      (record.estimateId &&
        record.estimateId !== 'NA' &&
        x.estimateId === record.estimateId)
  );

  const normalizedCreatedAt = normalizeIsoTimestamp(
    record.createdAt || existingLocal?.createdAt || nowIso,
    nowIso
  );
  const normalizedUpdatedAt = nowIso;

  // Determine active version number & canonical tags
  let versionNumber: number;
  if (record.activeVersion === 0) {
    versionNumber = 0;
  } else if (
    options?.autoIncrementIfExisting !== false &&
    existingLocal &&
    (options?.operationId === undefined || existingLocal.lastOperationId !== options.operationId)
  ) {
    // If the estimate already exists in the system and this is a new modification/save:
    const existingVersions = (existingLocal.versionsSummary || []).map((v) => v.versionNumber);
    const maxExisting = Math.max(
      existingLocal.activeVersion ?? 0,
      ...existingVersions,
      0
    );
    if (record.activeVersion !== undefined && record.activeVersion > maxExisting) {
      versionNumber = record.activeVersion;
    } else {
      // Auto-increment version: v0 -> v1, v1 -> v2 -> v3
      versionNumber = maxExisting <= 0 ? 1 : maxExisting + 1;
    }
  } else if (record.activeVersion !== undefined) {
    versionNumber = record.activeVersion;
  } else if (existingLocal?.activeVersion !== undefined) {
    if (
      options?.operationId &&
      existingLocal.lastOperationId === options.operationId &&
      existingLocal.activeVersion !== undefined
    ) {
      versionNumber = existingLocal.activeVersion;
    } else {
      versionNumber = existingLocal.activeVersion === 0 ? 1 : existingLocal.activeVersion + 1;
    }
  } else {
    versionNumber = 1;
  }

  if (options?.preservePreviousVersions && !options.operationId) {
    while (getLocalEstimateVersionDetail(docId, `v${versionNumber}`, capturedCtx.projectId)) versionNumber++;
  }
  const rawTag =
    (record.activeVersion === versionNumber ? record.activeVersionTag : undefined) ||
    (versionNumber === 0 ? CANONICAL_V0_TAG : `v${versionNumber}`);
  const versionTag =
    rawTag === LEGACY_V0_TAG || versionNumber === 0 ? CANONICAL_V0_TAG : rawTag;

  const operationId = options?.operationId ?? crypto.randomUUID();
  const estimateQueueKey = `estimate:${docId}`;
  const pendingEstimateActions = !isLocalOnly && !options?.driver && !options?.replayOfflineVersion && !isAppOffline()
    ? (await getPendingOfflineActions({ projectScopeKey: capturedCtx.projectScopeKey })).filter((item) =>
        item.action === 'save_estimate' && (item.entityKey === estimateQueueKey ||
          (record.estimateId && record.estimateId !== 'NA' && item.entityKey === `EST:${record.estimateId.trim().toUpperCase()}`)))
    : [];
  const hasEarlierPendingVersion = pendingEstimateActions.some((item) => item.payload?.options?.operationId !== operationId);
  if (options?.isBackgroundAutoSave && pendingEstimateActions.length > 0) {
    return { success: false, id: docId, versionNumber, versionTag, operationId, syncStatus: 'PENDING_SYNC' };
  }
  const expectedCloudRevision = options?.expectedCloudRevision ?? record.cloudBaseRevision ??
    existingLocal?.cloudBaseRevision ?? (existingLocal?.syncedToCloud ? estimateRevision(existingLocal) : undefined);

  // Ensure Firebase Auth is hydrated before reading or writing Firestore when online
  if (!options?.driver && !options?.firestore && !isAppOffline()) {
    await ensureFirebaseAuthSession().catch(() => false);
  }

  // Check v0 state (Item 2: distinguish EXISTS, CONFIRMED_ABSENT, READ_ERROR)
  // Fast-path: if local v0 is already confirmed immutable in cloud for v1+ edits, skip 2 extra remote GETs on every download
  const canTrustLocalImmutableV0 = Boolean(
    versionNumber > 0 &&
    existingLocal?.syncedToCloud &&
    existingLocal?.v0Status === 'PRESENT_IMMUTABLE'
  );
  const v0Check = await checkV0ExistenceState(docId, {
    driver: options?.driver,
    firestore: options?.firestore,
    projectId: capturedCtx.projectId,
    verifyRemoteIfLocal: !options?.driver && !isLocalOnly && !isAppOffline() && !canTrustLocalImmutableV0,
    metadataOnly: true,
  });

  // If caller explicitly asked to save v0_RAW (`versionNumber === 0`):
  if (versionNumber === 0) {
    if (v0Check.status === 'EXISTS' && v0Check.existingV0) {
      // Immutability guarantee: never overwrite an existing v0_RAW!
      putLocalEstimateVersionDetail(docId, CANONICAL_V0_TAG, v0Check.existingV0, {
        immutableIfV0: true,
        projectId: capturedCtx.projectId,
      });
      return {
        success: true,
        id: docId,
        versionTag: CANONICAL_V0_TAG,
        operationId,
        syncStatus: v0Check.remoteConfirmed ? 'SYNCED' : isLocalOnly ? 'LOCAL_ONLY' : 'PENDING_SYNC',
        v0Status: 'PRESENT_IMMUTABLE',
        skippedImmutableV0: true,
      };
    }
    if (v0Check.status === 'READ_ERROR') {
      return {
        success: false,
        id: docId,
        versionTag: CANONICAL_V0_TAG,
        operationId,
        syncStatus: 'PENDING_SYNC',
        v0Status: 'READ_ERROR_DEFERRED',
        error:
          v0Check.error ||
          'Lectura de v0_RAW falló; se bloquea escritura para evitar sobrescribir el original.',
      };
    }
    if (!isAuthenticRawV0Payload(record, 0)) {
      return {
        success: false,
        id: docId,
        versionTag: CANONICAL_V0_TAG,
        operationId,
        syncStatus: 'PENDING_SYNC',
        v0Status: 'UNAVAILABLE_ORIGINAL',
        error:
          'Los datos suministrados para v0_RAW contienen márgenes o modificaciones; no se permite fabricar v0 desde una versión editada.',
      };
    }
  }

  const immutableV0Amount =
    v0Check.status === 'EXISTS' && v0Check.existingV0
      ? Number(v0Check.existingV0.netCiscoTotal || v0Check.existingV0.totalAmount || 0)
      : undefined;

  const baselineV0Amount = Number(
    immutableV0Amount ??
      record.baselineV0Amount ??
      existingLocal?.baselineV0Amount ??
      record.financialSummary?.totalNetCisco ??
      0
  );

  const currentAmount = Number(
    versionNumber === 0
      ? baselineV0Amount
      : record.currentAmount ??
          record.financialSummary?.totalCotizadoIntcomex ??
          baselineV0Amount
  );

  // Build version summary entry
  const versionSummaryEntry: EstimateVersionSummary = {
    versionNumber,
    versionTag,
    type: versionNumber === 0 ? 'ORIGINAL_RAW' : 'EDITED',
    totalAmount: currentAmount,
    netCiscoTotal: Number(record.financialSummary?.totalNetCisco || baselineV0Amount),
    marginPct: Number(record.financialSummary?.margenPct ?? (versionNumber === 0 ? 0 : 5.0)),
    internacionPct:
      versionNumber === 0 ? 0 : record.financialSummary?.params?.internacionPct,
    arancelPct: versionNumber === 0 ? 0 : record.financialSummary?.params?.arancelPct,
    itemsCount: record.itemsCount ?? (record.items || []).length,
    createdAt: versionNumber === 0 ? normalizedCreatedAt : nowIso,
    creatorUsername: record.creator?.username || 'anonymous',
    creatorFullName: record.creator?.fullName || '',
    originalFileName: record.originalFileName || '',
    note: options?.note || (versionNumber === 0 ? 'BOM Original CCW (Sin Márgenes)' : undefined),
    ...(versionNumber === 0 ? { note: 'BOM Original CCW (Sin Márgenes)' } : {}),
  };

  // Determine whether we have authentic v0 data to include in the atomic batch
  let v0PayloadForBatch: EstimateVersionDetail | null = null;
  let v0Status: 'PRESENT_IMMUTABLE' | 'UNAVAILABLE_ORIGINAL' | 'READ_ERROR_DEFERRED' =
    v0Check.status === 'EXISTS'
      ? 'PRESENT_IMMUTABLE'
      : v0Check.status === 'READ_ERROR'
      ? 'READ_ERROR_DEFERRED'
      : 'UNAVAILABLE_ORIGINAL';

  if (v0Check.status === 'CONFIRMED_ABSENT') {
    if (versionNumber === 0 && isAuthenticRawV0Payload(record, 0)) {
      v0Status = 'PRESENT_IMMUTABLE';
    } else if (options?.rawV0Snapshot && Array.isArray(options.rawV0Snapshot.items)) {
      v0PayloadForBatch = {
        id: CANONICAL_V0_TAG,
        estimateId: record.estimateId || 'NA',
        versionNumber: 0,
        versionTag: CANONICAL_V0_TAG,
        type: 'ORIGINAL_RAW',
        totalAmount: Number(options.rawV0Snapshot.totalNetCisco || baselineV0Amount),
        netCiscoTotal: Number(options.rawV0Snapshot.totalNetCisco || baselineV0Amount),
        marginPct: 0,
        internacionPct: 0,
        arancelPct: 0,
        itemsCount: options.rawV0Snapshot.items.length,
        items: options.rawV0Snapshot.items,
        customOverrideMap: {},
        fastTrackPromoMap: {},
        headerInfo: record.headerInfo,
        createdAt: options.rawV0Snapshot.createdAt || normalizedCreatedAt,
        creatorUsername: record.creator?.username || 'system',
        creatorFullName: 'BOM Cisco Original (CCW)',
        originalFileName: record.originalFileName || '',
        note: 'BOM Original CCW (Sin Márgenes)',
      };
      v0Status = 'PRESENT_IMMUTABLE';
    } else {
      const localV0Fallback = getLocalEstimateVersionDetail(
        docId,
        CANONICAL_V0_TAG,
        capturedCtx.projectId
      );
      if (
        localV0Fallback &&
        Array.isArray(localV0Fallback.items) &&
        hasCompleteEstimateDetail(localV0Fallback) &&
        isAuthenticRawV0Payload(
          {
            ...record,
            activeVersion: 0,
            activeVersionTag: CANONICAL_V0_TAG,
            items: localV0Fallback.items,
            financialSummary: {
              ...record.financialSummary,
              margenPct: Number(localV0Fallback.marginPct ?? 0),
            },
          },
          0
        )
      ) {
        v0PayloadForBatch = {
          ...localV0Fallback,
          id: CANONICAL_V0_TAG,
          versionNumber: 0,
          versionTag: CANONICAL_V0_TAG,
          type: 'ORIGINAL_RAW',
        };
        v0Status = 'PRESENT_IMMUTABLE';
      }
    }
  }

  // Compile full versions summary list without fabricating fake v0 if original is unavailable
  const existingSummaries: EstimateVersionSummary[] = existingLocal?.versionsSummary
    ? [...existingLocal.versionsSummary]
    : [];

  if (v0Check.status === 'EXISTS' && v0Check.existingV0) {
    const existingV0Sum: EstimateVersionSummary = {
      versionNumber: 0,
      versionTag: CANONICAL_V0_TAG,
      type: 'ORIGINAL_RAW',
      totalAmount: Number(v0Check.existingV0.totalAmount || baselineV0Amount),
      netCiscoTotal: Number(v0Check.existingV0.netCiscoTotal || baselineV0Amount),
      marginPct: 0,
      internacionPct: 0,
      arancelPct: 0,
      itemsCount: Number(v0Check.existingV0.itemsCount || (v0Check.existingV0.items || []).length),
      createdAt: v0Check.existingV0.createdAt || normalizedCreatedAt,
      creatorUsername: v0Check.existingV0.creatorUsername || 'system',
      creatorFullName: v0Check.existingV0.creatorFullName || 'BOM Cisco Original (CCW)',
      originalFileName: v0Check.existingV0.originalFileName || record.originalFileName || '',
      note: v0Check.existingV0.note || 'BOM Original CCW (Sin Márgenes)',
    };
    const withoutV0 = existingSummaries.filter((v) => v.versionNumber !== 0);
    existingSummaries.length = 0;
    existingSummaries.push(existingV0Sum, ...withoutV0);
  } else if (v0PayloadForBatch) {
    const withoutV0 = existingSummaries.filter((v) => v.versionNumber !== 0);
    existingSummaries.length = 0;
    existingSummaries.push(
      {
        versionNumber: 0,
        versionTag: CANONICAL_V0_TAG,
        type: 'ORIGINAL_RAW',
        totalAmount: v0PayloadForBatch.totalAmount,
        netCiscoTotal: v0PayloadForBatch.netCiscoTotal,
        marginPct: 0,
        internacionPct: 0,
        arancelPct: 0,
        itemsCount: v0PayloadForBatch.itemsCount,
        createdAt: v0PayloadForBatch.createdAt,
        creatorUsername: v0PayloadForBatch.creatorUsername,
        creatorFullName: v0PayloadForBatch.creatorFullName,
        originalFileName: v0PayloadForBatch.originalFileName,
        note: v0PayloadForBatch.note,
      },
      ...withoutV0
    );
  }

  const filteredSummaries = existingSummaries.filter((v) => v.versionNumber !== versionNumber);
  const updatedSummaries = [...filteredSummaries, versionSummaryEntry].sort(
    (a, b) => a.versionNumber - b.versionNumber
  );

  // Preserve previous activeVersionTag on local record until atomic commit succeeds if we want strict consistency,
  // while storing the full pending version in local cache marked as `syncedToCloud: false, syncStatus: 'PENDING_SYNC'`
  // Also preserve original creator if updating an existing cloud estimate so shared updates keep attribution intact.
  const preservedCreator =
    existingLocal?.creator &&
    existingLocal.creator.username &&
    existingLocal.creator.username !== 'anonymous'
      ? existingLocal.creator
      : record.creator;

  const pendingLocalRecord: CloudEstimateRecord = {
    ...record,
    id: docId,
    creator: preservedCreator,
    createdAt: normalizedCreatedAt,
    updatedAt: normalizedUpdatedAt,
    activeVersion: versionNumber,
    activeVersionTag: versionTag,
    baselineV0Amount,
    currentAmount,
    versionsCount: updatedSummaries.length,
    versionsSummary: updatedSummaries,
    isRestricted:
      record.isRestricted !== undefined
        ? Boolean(record.isRestricted)
        : Boolean(existingLocal?.isRestricted ?? false),
    isLocalOnly,
    storageScope: isLocalOnly ? 'local_only' : 'cloud',
    privacyLevel: isLocalOnly ? 'local_only' : record.isRestricted ? 'restricted' : 'public',
    allowedUsers: Array.from(new Set(record.allowedUsers ?? existingLocal?.allowedUsers ?? [])),
    accessRequests: deduplicateAccessRequests(record.accessRequests ?? existingLocal?.accessRequests ?? []),
    syncedToCloud: !isLocalOnly && false,
    syncStatus: isLocalOnly ? 'LOCAL_ONLY' : 'PENDING_SYNC',
    lastOperationId: operationId,
    cloudBaseRevision: expectedCloudRevision,
    v0Status,
    lifecycleState: record.lifecycleState || existingLocal?.lifecycleState || 'ACTIVE',
  };

  const versionDetailObject: EstimateVersionDetail = {
    ...versionSummaryEntry,
    id: versionTag,
    estimateId: record.estimateId || 'NA',
    items:
      versionNumber === 0 && v0Check.status === 'EXISTS' && v0Check.existingV0
        ? v0Check.existingV0.items
        : record.items || [],
    customOverrideMap: versionNumber === 0 ? {} : record.customOverrideMap || {},
    fastTrackPromoMap: versionNumber === 0 ? {} : record.fastTrackPromoMap || {},
    headerInfo: record.headerInfo,
  };

  const isManualOrNetworkOffline = isAppOffline();
  const shouldDeferLocalPreCache = Boolean(
    versionNumber === 0 &&
    options?.isBackgroundAutoSave &&
    !isManualOrNetworkOffline &&
    !options?.driver
  );

  // Guard D2-02: Never let background auto-save or empty headers overwrite full local IDB/versionsVault items
  if (
    !hasCompleteEstimateDetail(versionDetailObject) &&
    (options?.isBackgroundAutoSave || (existingLocal?.items?.length ?? 0) > 0)
  ) {
    return {
      success: false,
      id: docId,
      versionNumber,
      versionTag,
      operationId,
      syncStatus: isLocalOnly ? 'LOCAL_ONLY' : 'PENDING_SYNC',
      v0Status,
      error: 'El detalle local está incompleto. Recupera la versión original antes de subirla.',
    };
  }

  // Persist local version detail and pending estimate in local cache BEFORE remote call
  // (deferred for background online v0_RAW saves so an aborted upload never poisons localV0 or activeVersion)
  if (!shouldDeferLocalPreCache) {
    if (hasCompleteEstimateDetail(versionDetailObject) || !existingLocal?.items?.length) {
      putLocalEstimateVersionDetail(docId, versionTag, versionDetailObject, {
        immutableIfV0: true,
        projectId: capturedCtx.projectId,
      });
    }
    if (v0PayloadForBatch) {
      putLocalEstimateVersionDetail(docId, CANONICAL_V0_TAG, v0PayloadForBatch, {
        immutableIfV0: true,
        projectId: capturedCtx.projectId,
      });
    }

    const filteredLocal = localList.filter(
      (x) =>
        x.id !== docId &&
        !(record.estimateId && record.estimateId !== 'NA' && x.estimateId === record.estimateId)
    );
    if (isProjectContextCurrent(capturedCtx) &&
        !(options?.replayOfflineVersion && Number(existingLocal?.activeVersion ?? 0) > versionNumber)) {
      saveLocalEstimatesCache([pendingLocalRecord, ...filteredLocal]);
    }
  }

  // If user requested strictly local storage on this PC, do NOT upload or enqueue to cloud
  if (isLocalOnly) {
    lastEstimatesCloudFetchAt = 0;
    return {
      success: true,
      id: docId,
      versionNumber,
      versionTag,
      operationId,
      syncStatus: 'LOCAL_ONLY',
      v0Status,
      error: 'Guardado privado únicamente en este PC (no compartido en la nube)',
    };
  }

  let firestoreConfigured = Boolean(options?.driver);
  let diagRootPayload: Record<string, any> | null = null;
  let diagVersionPayload: Record<string, any> | null = null;
  let activeCloudProjectId = capturedCtx.projectId || '';

  try {
    if (!hasCompleteEstimateDetail(versionDetailObject) ||
      (v0PayloadForBatch && !hasCompleteEstimateDetail(v0PayloadForBatch))) {
      throw new Error('El detalle local está incompleto. Recupera la versión original antes de subirla.');
    }
    // Prepare sanitized atomic payloads for root document and version subcollection document(s)
    const { id: _omitId, ...rootPayloadRaw } = {
      ...pendingLocalRecord,
      syncedToCloud: true,
      syncStatus: 'SYNCED' as const,
    };
    const sanitizedRootPayload = sanitizeEstimateRootPayloadForFirestore(rootPayloadRaw);
    const sanitizedVersionPayload = sanitizeEstimateVersionPayloadForFirestore(versionDetailObject);
    const sanitizedV0BatchPayload = v0PayloadForBatch
      ? sanitizeEstimateVersionPayloadForFirestore(v0PayloadForBatch)
      : null;
    const oversized = [sanitizedRootPayload, sanitizedVersionPayload, sanitizedV0BatchPayload]
      .some((payload) => payload && requiresEstimateBlocks(payload));
    diagRootPayload = sanitizedRootPayload;
    diagVersionPayload = sanitizedVersionPayload;

    const actorUsername = String(record.creator?.username || '').trim().toLowerCase();
    const stripGovernanceFieldsForCollaborator = (hasRemoteBaseline: boolean) => {
      for (const govField of [
        'creator',
        'isRestricted',
        'allowedUsers',
        'accessRequests',
        'isLocalOnly',
        'storageScope',
        'privacyLevel',
        'archivedAt',
        'archivedBy',
        'lifecycleState',
      ]) {
        delete sanitizedRootPayload[govField];
      }
      if (hasRemoteBaseline) {
        delete sanitizedRootPayload.baselineV0Amount;
      }
    };

    const mergeRemoteGovernanceMetadata = (remoteData: Partial<CloudEstimateRecord>) => {
      if (record.isRestricted === undefined && remoteData.isRestricted !== undefined) {
        sanitizedRootPayload.isRestricted = Boolean(remoteData.isRestricted);
        pendingLocalRecord.isRestricted = Boolean(remoteData.isRestricted);
      }
      if (
        remoteData.allowedUsers &&
        (!pendingLocalRecord.allowedUsers || pendingLocalRecord.allowedUsers.length === 0)
      ) {
        sanitizedRootPayload.allowedUsers = Array.isArray(remoteData.allowedUsers)
          ? remoteData.allowedUsers.slice(0, 500)
          : [];
        pendingLocalRecord.allowedUsers = remoteData.allowedUsers;
      }
      if (
        remoteData.accessRequests &&
        (!pendingLocalRecord.accessRequests || pendingLocalRecord.accessRequests.length === 0)
      ) {
        sanitizedRootPayload.accessRequests = Array.isArray(remoteData.accessRequests)
          ? remoteData.accessRequests.slice(0, 500)
          : [];
        pendingLocalRecord.accessRequests = remoteData.accessRequests;
      }
      if (remoteData.baselineV0Amount !== undefined) {
        sanitizedRootPayload.baselineV0Amount =
          remoteData.baselineV0Amount === null
            ? null
            : clampRuleAnyNumber(remoteData.baselineV0Amount, 0);
        pendingLocalRecord.baselineV0Amount = remoteData.baselineV0Amount;
      }
      if (remoteData.creator && remoteData.creator.username && remoteData.creator.username !== 'anonymous') {
        sanitizedRootPayload.creator = clampRuleMap(sanitizeForFirestore(remoteData.creator), 25);
        pendingLocalRecord.creator = remoteData.creator;
      }

      const remoteOwner = String(remoteData.creator?.username || '').trim().toLowerCase();
      if (!remoteOwner || !actorUsername || remoteOwner !== actorUsername) {
        if (remoteData.isRestricted !== undefined) {
          pendingLocalRecord.isRestricted = Boolean(remoteData.isRestricted);
        }
        if (remoteData.privacyLevel) {
          pendingLocalRecord.privacyLevel = remoteData.privacyLevel;
        }
        if (remoteData.storageScope) {
          pendingLocalRecord.storageScope = remoteData.storageScope;
        }
        if (remoteData.lifecycleState) {
          pendingLocalRecord.lifecycleState = remoteData.lifecycleState;
        }
        stripGovernanceFieldsForCollaborator(remoteData.baselineV0Amount !== undefined);
      }
    };

    if (existingLocal && existingLocal.syncedToCloud) {
      const localOwner = String(existingLocal.creator?.username || '').trim().toLowerCase();
      if (!localOwner || (actorUsername && localOwner !== actorUsername)) {
        stripGovernanceFieldsForCollaborator(existingLocal.baselineV0Amount !== undefined);
      }
    }

    if (options?.driver) {
      if (oversized) throw new Error('El adaptador no admite cotizaciones por bloques. El detalle se conserva en este PC.');
      if (!existingLocal && options.driver.readRootDoc) {
        try {
          const remoteSnap = await options.driver.readRootDoc(docId);
          if (remoteSnap.exists && remoteSnap.data) {
            mergeRemoteGovernanceMetadata(remoteSnap.data);
          }
        } catch {}
      }

      await options.driver.commitAtomicEstimateAndVersion({
        docId,
        rootPayload: sanitizedRootPayload,
        versionTag,
        versionPayload: sanitizedVersionPayload,
        v0Payload: sanitizedV0BatchPayload,
        operationId,
      });
    } else {
      const { db, isReady, error, projectId } = options?.firestore
        ? {
            db: options.firestore,
            isReady: true,
            error: '',
            projectId: options.firestore.projectId || options.firestore.app?.options?.projectId,
          }
        : getFirestoreInstance();
      if (projectId) activeCloudProjectId = projectId;
      if (isManualOrNetworkOffline || hasEarlierPendingVersion) {
        if (!options?.replayOfflineVersion && !options?.isBackgroundAutoSave && isProjectContextCurrent(capturedCtx)) {
          await enqueueOfflineAction(
            'save_estimate',
            {
              record: { ...record, activeVersion: versionNumber, activeVersionTag: versionTag },
              options: {
                operationId,
                expectedCloudRevision,
                preservePreviousVersions: options?.preservePreviousVersions,
                autoIncrementIfExisting: false,
                rawV0Snapshot: options?.rawV0Snapshot,
              },
            },
            {
              entityKey: estimateQueueKey,
              summary: `Estimate ${record.estimateId || docId} (${versionTag})`,
            }
          );
          return {
            success: true,
            id: docId,
            versionNumber,
            versionTag,
            operationId,
            syncStatus: 'PENDING_SYNC',
            v0Status,
            error: hasEarlierPendingVersion
              ? 'Guardado en este PC. Se sincronizará después de las versiones anteriores.'
              : 'Modo Offline: Guardado en este PC y encolado para subir al volver Online',
          };
        }
        return { success: false, id: docId, versionNumber, versionTag, operationId, syncStatus: 'LOCAL_ONLY', v0Status,
          error: 'La sincronización de la cotización no está disponible en el contexto actual.' };
      }

      if (!isReady || !db) {
        return {
          success: false,
          id: docId,
          versionNumber,
          versionTag,
          operationId,
          syncStatus: 'LOCAL_ONLY',
          v0Status,
          error: error || 'Firebase Cloud no está disponible en este entorno.',
        };
      }

      firestoreConfigured = true;
      const docRef = doc(db, ESTIMATES_COLLECTION, docId);

      await trackCloudUpload(async () => {
        const remote = await withTimeout(getDoc(docRef), 5000);
        const remoteData = remote.data();
        if (remoteData) mergeRemoteGovernanceMetadata(remoteData);
        const useBlocks = oversized || Boolean(record.detailManifest || remoteData?.detailManifest || remoteData?.detailStaging);
        if (useBlocks) {
          if (!remoteData?.detailManifest && !remoteData?.detailStaging &&
            (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_ESTIMATE_BLOCKS_WRITE === 'false') {
            throw new Error('La escritura de bloques para cotizaciones grandes está deshabilitada temporalmente por configuración.');
          }
          const remoteActiveVersion = Number(remoteData?.activeVersion ?? 0);
          const canAutoAdvanceExisting =
            options?.autoIncrementIfExisting !== false && remoteActiveVersion < versionNumber;
          if (!expectedCloudRevision && remote.exists() && !remoteData?.detailStaging &&
            remoteData?.lastOperationId !== operationId && !canAutoAdvanceExisting) {
            throw new Error('Actualiza el historial antes de editar esta cotización desde otro cliente.');
          }
          const resolvedExpectedRevision =
            expectedCloudRevision ?? (remote.exists() ? estimateRevision(remoteData) : estimateRevision());
          await withTimeout(writeFirestoreEstimateBlocks({
            root: docRef,
            rootData: sanitizedRootPayload,
            version: { tag: versionTag, metadata: sanitizedVersionPayload, detail: {
              items: sanitizedVersionPayload.items ?? [],
              customOverrideMap: sanitizedVersionPayload.customOverrideMap,
              fastTrackPromoMap: sanitizedVersionPayload.fastTrackPromoMap,
            } },
            original: sanitizedV0BatchPayload ? { metadata: sanitizedV0BatchPayload, detail: {
              items: sanitizedV0BatchPayload.items ?? [],
              customOverrideMap: sanitizedV0BatchPayload.customOverrideMap,
              fastTrackPromoMap: sanitizedV0BatchPayload.fastTrackPromoMap,
            } } : undefined,
            operationId,
            expected: resolvedExpectedRevision,
          }), 90_000);
          return;
        }
        const commitOnce = async (includeV0: boolean) => {
          const versionDocRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', versionTag);
          if (options?.preservePreviousVersions) {
            const v0DocRef =
              includeV0 && sanitizedV0BatchPayload && versionTag !== CANONICAL_V0_TAG && v0Check.status === 'CONFIRMED_ABSENT'
                ? doc(db, ESTIMATES_COLLECTION, docId, 'versions', CANONICAL_V0_TAG)
                : null;
            await withTimeout(runTransaction(db, async (transaction) => {
              const [currentRoot, currentVersion, currentV0] = await Promise.all([
                transaction.get(docRef),
                transaction.get(versionDocRef),
                v0DocRef ? transaction.get(v0DocRef) : Promise.resolve(null),
              ]);
              const rootData = currentRoot.data();
              if (rootData?.lastOperationId === operationId && currentVersion.exists()) return;
              if (options.replayOfflineVersion && expectedCloudRevision) {
                const currentRevision = estimateRevision(rootData);
                if (currentRevision.operationId !== expectedCloudRevision.operationId || currentRevision.version !== expectedCloudRevision.version) {
                  throw new Error('La cotización cambió en otro cliente. Actualiza el historial antes de guardar.');
                }
              }
              if (currentVersion.exists() || (currentRoot.exists() && Number(rootData?.activeVersion ?? 0) >= versionNumber)) {
                throw new Error('La versión ya existe. Vuelve a abrir el historial antes de guardar el recálculo.');
              }
              transaction.set(docRef, sanitizedRootPayload, { merge: true });
              transaction.set(versionDocRef, sanitizedVersionPayload);
              if (v0DocRef && sanitizedV0BatchPayload && currentV0 && !currentV0.exists()) {
                transaction.set(v0DocRef, sanitizedV0BatchPayload);
              }
            }), 12000);
            return;
          }
          const batch = writeBatch(db);

          batch.set(docRef, sanitizedRootPayload, { merge: true });
          batch.set(versionDocRef, sanitizedVersionPayload, { merge: true });

          if (includeV0 && sanitizedV0BatchPayload && versionTag !== CANONICAL_V0_TAG) {
            const v0DocRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', CANONICAL_V0_TAG);
            batch.set(v0DocRef, sanitizedV0BatchPayload, { merge: true });
          }

          await withTimeout(batch.commit(), 12000);
        };

        const isolateAndMergeRootFields = async (
          baseObj: Record<string, any>,
          fullObj: Record<string, any>,
          isCreate: boolean
        ): Promise<{ ok: boolean; rejectedKeys: string[]; finalErr?: any; probeTag: string }> => {
          try {
            if (isCreate) {
              await withTimeout(setDoc(docRef, baseObj), 6000);
            } else {
              await withTimeout(setDoc(docRef, baseObj, { merge: true }), 6000);
            }
          } catch (baseErr: any) {
            if (!isCreate) {
              return { ok: false, rejectedKeys: [], finalErr: baseErr, probeTag: 'minimal_update_denied' };
            }
            const singleFieldObj = { estimateId: String(fullObj.estimateId || 'NA') };
            try {
              await withTimeout(setDoc(docRef, singleFieldObj), 5000);
              const baseRejected: string[] = [];
              for (const [bk, bv] of Object.entries(baseObj)) {
                if (bk === 'estimateId') continue;
                try {
                  await withTimeout(setDoc(docRef, { [bk]: bv }, { merge: true }), 4500);
                } catch {
                  baseRejected.push(bk);
                }
              }
              if (baseRejected.length === 0) {
                return { ok: true, rejectedKeys: [], probeTag: 'base_merged' };
              }
              await withTimeout(deleteDoc(docRef), 4000).catch(() => {});
              return {
                ok: false,
                rejectedKeys: baseRejected,
                finalErr: baseErr,
                probeTag: `base_rejected:${baseRejected.join('|')}`,
              };
            } catch (singleErr: any) {
              return {
                ok: false,
                rejectedKeys: [],
                finalErr: singleErr || baseErr,
                probeTag: 'even_single_field_denied',
              };
            }
          }

          const remainingEntries = Object.entries(fullObj).filter(([k]) => !(k in baseObj));
          const rejectedKeys: string[] = [];
          const chunkSize = 6;
          for (let i = 0; i < remainingEntries.length; i += chunkSize) {
            const chunk = Object.fromEntries(remainingEntries.slice(i, i + chunkSize));
            try {
              await withTimeout(setDoc(docRef, chunk, { merge: true }), 5000);
            } catch {
              for (const [k, v] of Object.entries(chunk)) {
                try {
                  await withTimeout(setDoc(docRef, { [k]: v }, { merge: true }), 4500);
                } catch {
                  rejectedKeys.push(k);
                }
              }
            }
          }
          return {
            ok: true,
            rejectedKeys,
            probeTag: rejectedKeys.length > 0 ? `rejected:${rejectedKeys.join('|')}` : 'all_merged',
          };
        };

        const commitOrderedFallback = async () => {
          const remoteEstSnap = await withTimeout(getDoc(docRef), 3500).catch(() => null);
          const remoteEstExists = Boolean(remoteEstSnap?.exists());
          const versionDocRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', versionTag);

          if (!remoteEstExists) {
            const stagingRootPayload: Record<string, any> = {
              ...sanitizedRootPayload,
              activeVersion: 0,
              activeVersionTag: CANONICAL_V0_TAG,
              syncedToCloud: false,
              syncStatus: 'PENDING_SYNC',
            };
            let rejectedRootKeys: string[] = [];
            try {
              await withTimeout(setDoc(docRef, stagingRootPayload), 6000);
            } catch (stepErr: any) {
              if (isPermissionOrAuthError(formatFirestoreErrorText(stepErr))) {
                const minimalCore: Record<string, any> = {
                  estimateId: String(sanitizedRootPayload.estimateId || 'NA'),
                  dealId: String(sanitizedRootPayload.dealId || 'NA'),
                  creator: sanitizedRootPayload.creator || {
                    username: 'system',
                    fullName: 'System',
                    role: 'pm',
                    email: '',
                  },
                  activeVersion: 0,
                  activeVersionTag: CANONICAL_V0_TAG,
                  syncedToCloud: false,
                  syncStatus: 'PENDING_SYNC',
                };
                const probe = await isolateAndMergeRootFields(minimalCore, stagingRootPayload, true);
                if (!probe.ok) {
                  const errToThrow = probe.finalErr || stepErr;
                  if (errToThrow && typeof errToThrow === 'object') {
                    errToThrow.__failedStep = 'root_create';
                    errToThrow.__probeTag = probe.probeTag;
                  }
                  throw errToThrow;
                }
                rejectedRootKeys = probe.rejectedKeys;
              } else {
                if (stepErr && typeof stepErr === 'object') stepErr.__failedStep = 'root_create';
                throw stepErr;
              }
            }
            try {
              await withTimeout(setDoc(versionDocRef, sanitizedVersionPayload), 6000);
            } catch (stepErr: any) {
              await withTimeout(deleteDoc(docRef), 4000).catch(() => {});
              if (stepErr && typeof stepErr === 'object') stepErr.__failedStep = 'version_create';
              throw stepErr;
            }
            if (sanitizedV0BatchPayload && versionTag !== CANONICAL_V0_TAG) {
              const v0DocRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', CANONICAL_V0_TAG);
              await withTimeout(setDoc(v0DocRef, sanitizedV0BatchPayload), 4500).catch(() => {});
            }
            const finalizePayload: Record<string, any> = { ...sanitizedRootPayload };
            for (const rk of rejectedRootKeys) {
              delete finalizePayload[rk];
            }
            try {
              await withTimeout(setDoc(docRef, finalizePayload, { merge: true }), 6000);
            } catch (stepErr: any) {
              if (stepErr && typeof stepErr === 'object') stepErr.__failedStep = 'root_finalize';
              throw stepErr;
            }
            return;
          }

          const remoteVerSnap = await withTimeout(getDoc(versionDocRef), 3000).catch(() => null);
          const remoteVerExists = Boolean(remoteVerSnap?.exists());
          try {
            await withTimeout(setDoc(versionDocRef, sanitizedVersionPayload, { merge: true }), 6000);
          } catch (stepErr: any) {
            if (stepErr && typeof stepErr === 'object') {
              stepErr.__failedStep = remoteVerExists ? 'version_update' : 'version_create';
            }
            throw stepErr;
          }
          if (sanitizedV0BatchPayload && versionTag !== CANONICAL_V0_TAG) {
            const v0DocRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', CANONICAL_V0_TAG);
            const v0Snap = await withTimeout(getDoc(v0DocRef), 3000).catch(() => null);
            if (v0Snap && !v0Snap.exists()) {
              await withTimeout(setDoc(v0DocRef, sanitizedV0BatchPayload), 4500).catch(() => {});
            }
          }
          try {
            await withTimeout(setDoc(docRef, sanitizedRootPayload, { merge: true }), 6000);
          } catch (stepErr: any) {
            if (isPermissionOrAuthError(formatFirestoreErrorText(stepErr))) {
              const minimalUpdate: Record<string, any> = {
                activeVersion: sanitizedRootPayload.activeVersion,
                activeVersionTag: sanitizedRootPayload.activeVersionTag,
                updatedAt: sanitizedRootPayload.updatedAt,
                syncedToCloud: true,
                syncStatus: 'SYNCED',
              };
              const probe = await isolateAndMergeRootFields(minimalUpdate, sanitizedRootPayload, false);
              if (!probe.ok) {
                const errToThrow = probe.finalErr || stepErr;
                if (errToThrow && typeof errToThrow === 'object') {
                  errToThrow.__failedStep = 'root_update';
                  const rKeys = Object.keys((remoteEstSnap?.data() as Record<string, any>) || {});
                  const extraRemote = rKeys.filter((k) => !ALLOWED_ESTIMATE_ROOT_FIELDS.has(k));
                  errToThrow.__probeTag = extraRemote.length > 0
                    ? `${probe.probeTag};remoteExtra=${extraRemote.slice(0, 6).join('|')}`
                    : `${probe.probeTag};remoteKeys=${rKeys.length}`;
                }
                throw errToThrow;
              }
              return;
            }
            if (stepErr && typeof stepErr === 'object') stepErr.__failedStep = 'root_update';
            throw stepErr;
          }
        };

        try {
          await commitOnce(Boolean(sanitizedV0BatchPayload));
        } catch (firstErr: any) {
          if (options?.preservePreviousVersions) throw firstErr;
          const firstMsg = formatFirestoreErrorText(firstErr);
          const isEdgeBff = db?.type === 'edge-bff';
          // En modo Edge BFF (/api/cloud-db), los errores 403/401 son deterministas desde servidor:
          // evitar el bucle legacy de reintentos y sondeo campo-por-campo (25+ peticiones secuenciales, 20-60s).
          if (isEdgeBff && isPermissionOrAuthError(firstMsg)) {
            throw firstErr;
          }
          if (!isAppOffline() && isRetryableAuthOrCloudError(firstMsg)) {
            await new Promise((r) => setTimeout(r, 350));
            await ensureFirebaseAuthSession({ forceRefresh: true }).catch(() => false);
            await getFirebaseAuthInstance()?.currentUser?.getIdToken(true).catch(() => {});

            let shouldIncludeV0OnRetry = Boolean(sanitizedV0BatchPayload);
            if (shouldIncludeV0OnRetry && versionTag !== CANONICAL_V0_TAG) {
              try {
                const v0SnapNow = await withTimeout(
                  getDoc(doc(db, ESTIMATES_COLLECTION, docId, 'versions', CANONICAL_V0_TAG)),
                  3000
                );
                if (v0SnapNow.exists()) {
                  shouldIncludeV0OnRetry = false;
                }
              } catch {}
            }

            try {
              await commitOnce(shouldIncludeV0OnRetry);
            } catch (secondErr: any) {
              const secondMsg = formatFirestoreErrorText(secondErr);
              if (isPermissionOrAuthError(secondMsg)) {
                if (shouldIncludeV0OnRetry) {
                  try {
                    await commitOnce(false);
                    return;
                  } catch (thirdErr: any) {
                    if (!isPermissionOrAuthError(formatFirestoreErrorText(thirdErr))) {
                      throw thirdErr;
                    }
                  }
                }
                await commitOrderedFallback();
              } else {
                throw secondErr;
              }
            }
          } else {
            throw firstErr;
          }
        }
      });
    }

    // Mark as synced in local cache ONLY after the atomic commit completes and project context is still current
    if (isProjectContextCurrent(capturedCtx)) {
      if (shouldDeferLocalPreCache) {
        putLocalEstimateVersionDetail(docId, versionTag, versionDetailObject, {
          immutableIfV0: true,
          projectId: capturedCtx.projectId,
        });
        if (v0PayloadForBatch) {
          putLocalEstimateVersionDetail(docId, CANONICAL_V0_TAG, v0PayloadForBatch, {
            immutableIfV0: true,
            projectId: capturedCtx.projectId,
          });
        }
      }
      const syncedRecord: CloudEstimateRecord = {
        ...pendingLocalRecord,
        syncedToCloud: true,
        syncStatus: 'SYNCED',
        lastOperationId: operationId,
        cloudBaseRevision: estimateRevision(pendingLocalRecord),
        v0Status,
      };
      const currentLocal = getLocalEstimatesCache();
      const newerLocal = options?.replayOfflineVersion ? currentLocal.find((item) =>
        item.id === docId && Number(item.activeVersion ?? 0) >= versionNumber && item.lastOperationId !== operationId
      ) : undefined;
      const latestLocal = currentLocal.filter(
        (x) =>
          x.id !== docId &&
          !(record.estimateId && record.estimateId !== 'NA' && x.estimateId === record.estimateId)
      );
      saveLocalEstimatesCache([newerLocal ? { ...newerLocal, cloudBaseRevision: syncedRecord.cloudBaseRevision } : syncedRecord, ...latestLocal]);
    }

    if (!options?.driver && !options?.replayOfflineVersion && isProjectContextCurrent(capturedCtx)) {
      const cleanupKeys = [`estimate:${docId}`];
      if (record.estimateId && record.estimateId !== 'NA') {
        cleanupKeys.push(`EST:${record.estimateId.trim().toUpperCase()}`);
      }
      await removeQueuedOfflineActionsByEntity(cleanupKeys, operationId).catch(() => {});
    }

    lastEstimatesCloudFetchAt = 0;

    return {
      success: true,
      id: docId,
      versionNumber,
      versionTag,
      operationId,
      syncStatus: 'SYNCED',
      v0Status,
    };
  } catch (err: any) {
    const errMsg = String(err?.message || 'Error al guardar en Firestore');
    const errFull = formatFirestoreErrorText(err) || errMsg;
    const isTimeout =
      errFull.toLowerCase().includes('timeout') ||
      errFull.toLowerCase().includes('tiempo de espera') ||
      errFull.toLowerCase().includes('deadline-exceeded');
    const isPermissionIssue = isPermissionOrAuthError(errFull);
    const authDiag = isPermissionIssue
      ? await getFirebaseAuthDiagnostics().catch(() => ({
          uid: '',
          role: '',
          admin: false,
          hasClaims: false,
          matchesExpected: false,
        }))
      : { uid: '', role: '', admin: false, hasClaims: true, matchesExpected: true };
    const hasFirebaseUser = Boolean(authDiag.uid && authDiag.hasClaims);
    let permDiagExtra = '';
    if (isPermissionIssue) {
      const schemaIssues = diagnoseEstimateRulesCompatibility(diagRootPayload, diagVersionPayload);
      const parts: string[] = [`app=${APP_VERSION}`];
      const failedStep = String((err as any)?.__failedStep || '').trim();
      const probeTag = String((err as any)?.__probeTag || '').trim();
      if (failedStep) parts.push(`step=${failedStep}`);
      if (probeTag) parts.push(`probe=${probeTag}`);
      if (activeCloudProjectId) parts.push(`proj=${activeCloudProjectId}`);
      if (schemaIssues.length > 0) parts.push(`schema=${schemaIssues.join('|')}`);
      if (!options?.driver && !isAppOffline()) {
        try {
          const { db } = getFirestoreInstance();
          if (db) {
            const [rootSnap, verSnap] = await Promise.all([
              withTimeout(getDoc(doc(db, ESTIMATES_COLLECTION, docId)), 3000).catch(() => null),
              withTimeout(getDoc(doc(db, ESTIMATES_COLLECTION, docId, 'versions', versionTag)), 3000).catch(() => null),
            ]);
            if (rootSnap) {
              parts.push(`est=${rootSnap.exists() ? 'exists' : 'new'}`);
              if (rootSnap.exists()) {
                const rData = rootSnap.data() as Record<string, any>;
                const rOwner = String(rData?.creator?.username || '').trim();
                if (rOwner) parts.push(`owner=${rOwner}`);
                if (rData?.isRestricted) parts.push('restricted=true');
                const isFirestoreTimestampObj = (v: unknown): boolean =>
                  Boolean(v && typeof v === 'object' && typeof (v as any).toDate === 'function');
                const rIssues = diagnoseEstimateRulesCompatibility(rData, null).filter(
                  (msg) =>
                    !(
                      (msg.startsWith('root.createdAt:type=object') && isFirestoreTimestampObj(rData?.createdAt)) ||
                      (msg.startsWith('root.updatedAt:type=object') && isFirestoreTimestampObj(rData?.updatedAt)) ||
                      (msg.startsWith('root.archivedAt:type=object') && isFirestoreTimestampObj(rData?.archivedAt))
                    ) &&
                    !((msg.startsWith('root.id:type=') || msg.startsWith('root.estimateId:type=') || msg.startsWith('root.dealId:type=')) && msg.endsWith('number'))
                );
                if (rIssues.length > 0) {
                  parts.push(`rSchema=${rIssues.slice(0, 6).join('|')}`);
                }
              }
            } else {
              parts.push('est=readErr');
            }
            if (verSnap) {
              parts.push(`ver=${verSnap.exists() ? 'exists' : 'new'}`);
            }
          }
        } catch {}
      }
      if (parts.length > 0) {
        permDiagExtra = `, ${parts.join(', ')}`;
      }
    }
    const isDriverCall = Boolean(options?.driver);
    let queueError = err instanceof OfflineQueuePersistenceError ? err : undefined;
    let queued =
      !isDriverCall &&
      !queueError &&
      !options?.isBackgroundAutoSave &&
      !options?.replayOfflineVersion &&
      isProjectContextCurrent(capturedCtx) &&
      firestoreConfigured &&
      (isAppOffline() ||
        isTransientConnectivityError(errFull) ||
        (isPermissionIssue && !hasFirebaseUser) ||
        errFull.toLowerCase().includes('resource-exhausted'));

    if (queued) {
      try {
        await enqueueOfflineAction('save_estimate', {
          record: { ...record, activeVersion: versionNumber, activeVersionTag: versionTag },
          options: { operationId, expectedCloudRevision, preservePreviousVersions: options?.preservePreviousVersions,
            autoIncrementIfExisting: false, rawV0Snapshot: options?.rawV0Snapshot, note: options?.note },
        }, { entityKey: estimateQueueKey, summary: `Estimate ${record.estimateId || docId} (${versionTag})` });
      } catch (error) {
        queued = false;
        queueError = error instanceof OfflineQueuePersistenceError ? error : new OfflineQueuePersistenceError(error);
      }
    }
    const fallbackStatus: 'PENDING_SYNC' | 'UNCERTAIN_COMMIT' | 'LOCAL_ONLY' = isDriverCall
      ? isTimeout
        ? 'UNCERTAIN_COMMIT'
        : 'PENDING_SYNC'
      : queued
      ? isTimeout
        ? 'UNCERTAIN_COMMIT'
        : 'PENDING_SYNC'
      : 'LOCAL_ONLY';

    const localAfterFailure = isProjectContextCurrent(capturedCtx) ? getLocalEstimatesCache() : undefined;
    if (localAfterFailure && !shouldDeferLocalPreCache && !(options?.replayOfflineVersion &&
        localAfterFailure.some((item) => item.id === docId && Number(item.activeVersion ?? 0) > versionNumber))) {
      // If atomic commit failed (non-timeout), revert header activeVersionTag to previous persisted version if one existed
      const revertedLocal: CloudEstimateRecord =
        !isTimeout && existingLocal && existingLocal.syncedToCloud
          ? {
              ...pendingLocalRecord,
              activeVersion: existingLocal.activeVersion,
              activeVersionTag: existingLocal.activeVersionTag,
              syncedToCloud: false,
              syncStatus: fallbackStatus,
              lastOperationId: operationId,
            }
          : {
              ...pendingLocalRecord,
              syncedToCloud: false,
              syncStatus: fallbackStatus,
              lastOperationId: operationId,
            };

      const latestLocal = localAfterFailure.filter(
        (x) =>
          x.id !== docId &&
          !(record.estimateId && record.estimateId !== 'NA' && x.estimateId === record.estimateId)
      );
      saveLocalEstimatesCache([revertedLocal, ...latestLocal]);
    }

    console.warn('[Firestore Cloud Warning - saveEstimate]:', err);
    if (isDriverCall) {
      return {
        success: true,
        id: docId,
        versionTag,
        operationId,
        syncStatus: fallbackStatus,
        v0Status,
        error: `Guardado en almacenamiento local (Aviso Cloud: ${errMsg})`,
      };
    }

    return {
      success: false,
      id: docId,
      versionNumber,
      versionTag,
      operationId,
      syncStatus: fallbackStatus,
      v0Status,
      error: queueError?.message ?? (queued
        ? isPermissionIssue && !hasFirebaseUser
          ? `Sesión Firebase expirada o sin credenciales activas (UID=${authDiag.uid || 'ninguno'}, role=${authDiag.role || 'ninguno'}); cierra sesión e inicia sesión nuevamente. Respaldado en PC y encolado en "pendientes".`
          : `Respaldado en PC y encolado en "pendientes" para reintentar subida (${errMsg})`
        : isPermissionIssue
        ? `Permisos insuficientes en Firestore (${errMsg}) [UID=${authDiag.uid || 'none'}, role=${authDiag.role || 'none'}, admin=${authDiag.admin}, v=${versionTag}${permDiagExtra}]. Verifica tu sesión o si el Estimate es privado de otro usuario.`
        : `No se pudo subir a la Nube (${errMsg}). Respaldo conservado solo en este PC.`),
    };
  }
}

/**
 * Saves the immutable original v0 raw BOM directly from Cisco CCW (0% margins).
 * Guarantees that v0 is stored permanently under canonical ID `v0_RAW`, is never overwritten
 * by subsequent or concurrent calls, and rejects modified (`v1+`) items or read-error states.
 */
export async function saveOriginalV0Estimate(
  record: Omit<CloudEstimateRecord, 'id'>,
  options?: {
    driver?: EstimatePersistenceDriver;
    operationId?: string;
    isBackgroundAutoSave?: boolean;
  }
): Promise<{
  success: boolean;
  id?: string;
  versionTag?: string;
  skippedImmutableV0?: boolean;
  v0Status?: 'PRESENT_IMMUTABLE' | 'UNAVAILABLE_ORIGINAL' | 'READ_ERROR_DEFERRED';
  error?: string;
}> {
  const netCisco = Number(record.financialSummary?.totalNetCisco || 0);
  return await saveEstimateToCloud(
    {
      ...record,
      activeVersion: 0,
      activeVersionTag: CANONICAL_V0_TAG,
      baselineV0Amount: netCisco,
      currentAmount: netCisco,
    },
    options
  );
}

/**
 * Saves an edited version (v1, v2, v3...) with updated margins, custom overrides, and pricing.
 */
export async function saveModifiedEstimateVersion(
  record: Omit<CloudEstimateRecord, 'id'>,
  customVersionNum?: number,
  options?: {
    driver?: EstimatePersistenceDriver;
    operationId?: string;
    rawV0Snapshot?: {
      items: CloudEstimateRecord['items'];
      totalNetCisco: number;
      createdAt?: string;
    };
  }
): Promise<{
  success: boolean;
  id?: string;
  versionTag?: string;
  syncStatus?: 'SYNCED' | 'PENDING_SYNC' | 'UNCERTAIN_COMMIT' | 'LOCAL_ONLY';
  v0Status?: 'PRESENT_IMMUTABLE' | 'UNAVAILABLE_ORIGINAL' | 'READ_ERROR_DEFERRED';
  error?: string;
}> {
  const versionNum = customVersionNum !== undefined ? customVersionNum : undefined;
  return await saveEstimateToCloud(
    {
      ...record,
      activeVersion: versionNum,
    },
    options
  );
}

/**
 * Inspects whether an Estimate ID already exists in Cloud / Local Cache,
 * returning version status, active version, next version number, and baseline amount.
 */
export async function getCloudEstimateHeader(
  docId: string,
  options?: { bypassOfflineGate?: boolean }
): Promise<CloudEstimateRecord | null> {
  const { db, isReady } = getFirestoreInstance();
  if (!isReady || !db) {
    if (options?.bypassOfflineGate) throw new Error('Cloud DB no está disponible para verificar la cotización.');
    return null;
  }
  if (!options?.bypassOfflineGate && isAppOffline()) return null;
  await ensureFirebaseAuthSession().catch(() => false);
  const snapshot = await withTimeout(getDoc(doc(db, ESTIMATES_COLLECTION, docId)), 4500);
  return snapshot.exists() ? { ...(snapshot.data() as Omit<CloudEstimateRecord, 'id'>), id: docId } : null;
}

export async function getEstimateVersionInfo(
  estimateId?: string,
  dealId?: string,
  fileName?: string
): Promise<EstimateVersionInfo> {
  const docId = buildEstimateDocId(estimateId, dealId, fileName);
  const localList = getLocalEstimatesCache();
  const existingLocal = localList.find(
    (x) =>
      x.id === docId ||
      (estimateId &&
        estimateId !== 'NA' &&
        x.estimateId?.trim().toUpperCase() === estimateId.trim().toUpperCase())
  );

  const remoteData = await getCloudEstimateHeader(docId).catch(() => null);

  const existing = remoteData || existingLocal;
  if (!existing) {
    return {
      exists: false,
      activeVersion: 0,
      activeVersionTag: CANONICAL_V0_TAG,
      nextVersionNumber: 1,
      nextVersionTag: 'v1',
      baselineV0Amount: 0,
      currentAmount: 0,
      versionsCount: 0,
      versionsSummary: [],
      docId,
    };
  }

  const activeVer = existing.activeVersion ?? 1;
  const maxSummaryVer = (existing.versionsSummary || []).reduce(
    (max, v) => Math.max(max, Number(v?.versionNumber) || 0),
    0
  );
  const nextVer = Math.max(activeVer, maxSummaryVer) + 1;

  return {
    exists: true,
    activeVersion: activeVer,
    activeVersionTag:
      existing.activeVersionTag || (activeVer === 0 ? CANONICAL_V0_TAG : `v${activeVer}`),
    nextVersionNumber: nextVer,
    nextVersionTag: `v${nextVer}`,
    baselineV0Amount:
      existing.baselineV0Amount ?? existing.financialSummary?.totalNetCisco ?? 0,
    currentAmount:
      existing.currentAmount ?? existing.financialSummary?.totalCotizadoIntcomex ?? 0,
    versionsCount:
      existing.versionsCount ??
      (existing.versionsSummary?.length || (activeVer > 0 ? activeVer : 1)),
    versionsSummary: existing.versionsSummary || [],
    docId,
  };
}

/**
 * Retrieves all versions of a specific estimate (v0_RAW, v1, v2...) from subcollection, local vault, or root summary.
 */
export async function getEstimateVersions(
  docIdOrEstimateId: string
): Promise<{ success: boolean; data: EstimateVersionSummary[]; error?: string }> {
  const docId = docIdOrEstimateId.startsWith('est_')
    ? docIdOrEstimateId
    : buildEstimateDocId(docIdOrEstimateId);

  const localList = getLocalEstimatesCache();
  const existingLocal = localList.find((x) => x.id === docId || x.estimateId === docIdOrEstimateId);
  const localSummaries = existingLocal?.versionsSummary || [];

  try {
    const { db, isReady } = getFirestoreInstance();
    if (!isReady || !db) {
      return { success: true, data: localSummaries };
    }

    const versionsColRef = collection(db, ESTIMATES_COLLECTION, docId, 'versions');
    const snap = await withTimeout(getDocs(versionsColRef), 5000);
    if (!snap.empty) {
      const byVersionNum = new Map<number, EstimateVersionSummary>();
      snap.forEach((d) => {
        const data = d.data();
        const vNum =
          data.versionNumber ??
          (d.id === LEGACY_V0_TAG || d.id === CANONICAL_V0_TAG
            ? 0
            : parseInt(d.id.replace('v', ''), 10) || 1);
        const canonicalTag = vNum === 0 ? CANONICAL_V0_TAG : data.versionTag || `v${vNum}`;
        // Prefer canonical v0_RAW if both v0 and v0_RAW exist
        if (vNum === 0 && byVersionNum.has(0) && d.id === LEGACY_V0_TAG) {
          return;
        }
        byVersionNum.set(vNum, {
          versionNumber: vNum,
          versionTag: canonicalTag,
          type: data.type || (vNum === 0 ? 'ORIGINAL_RAW' : 'EDITED'),
          totalAmount: Number(data.totalAmount) || 0,
          netCiscoTotal: Number(data.netCiscoTotal) || 0,
          marginPct: Number(data.marginPct) || 0,
          internacionPct: data.internacionPct,
          arancelPct: data.arancelPct,
          itemsCount: Number(data.itemsCount) || (data.items || []).length || 0,
          createdAt: normalizeIsoTimestamp(data.createdAt),
          creatorUsername: data.creatorUsername,
          creatorFullName: data.creatorFullName,
          originalFileName: data.originalFileName,
          note: data.note,
        });
      });
      const versions = Array.from(byVersionNum.values()).sort(
        (a, b) => a.versionNumber - b.versionNumber
      );
      return { success: true, data: versions };
    }

    return { success: true, data: localSummaries };
  } catch (err: any) {
    return { success: true, data: localSummaries, error: err?.message };
  }
}

/**
 * Loads the full detail (including items and overrides) of a specific version from the subcollection
 * or local versions vault. Supports both canonical `v0_RAW` and legacy alias `v0`.
 */
export async function loadEstimateVersionDetail(
  docIdOrEstimateId: string,
  versionId: string,
  firestore?: Firestore | { type: string; [key: string]: any }
): Promise<{ success: boolean; data?: EstimateVersionDetail; error?: string }> {
  const docId = docIdOrEstimateId.startsWith('est_')
    ? docIdOrEstimateId
    : buildEstimateDocId(docIdOrEstimateId);

  const isV0Query = versionId === CANONICAL_V0_TAG || versionId === LEGACY_V0_TAG;
  const candidateIds = isV0Query ? [CANONICAL_V0_TAG, LEGACY_V0_TAG] : [versionId];
  let remoteFailure: string | undefined;

  try {
    const { db, isReady } = firestore ? { db: firestore as Firestore, isReady: true } : getFirestoreInstance();
    if (isReady && db) {
      for (const candidateId of candidateIds) {
        const vRef = doc(db, ESTIMATES_COLLECTION, docId, 'versions', candidateId);
        const snap = await withTimeout(getDoc(vRef), 5000);
        if (snap.exists()) {
          const d = snap.data();
          const payload = d.detailManifest
            ? await withTimeout(readFirestoreEstimateBlocks(vRef.parent.parent!, candidateId, d.detailManifest), 20_000)
            : { items: d.items || [], customOverrideMap: d.customOverrideMap || {}, fastTrackPromoMap: d.fastTrackPromoMap || {} };
          if (!hasCompleteEstimateDetail({ items: payload.items, itemsCount: d.itemsCount })) {
            remoteFailure = 'El detalle histórico en la nube está incompleto.';
            break;
          }
          const vNum =
            d.versionNumber ??
            (candidateId === LEGACY_V0_TAG || candidateId === CANONICAL_V0_TAG
              ? 0
              : parseInt(candidateId.replace('v', ''), 10) || 1);
          const canonicalTag = vNum === 0 ? CANONICAL_V0_TAG : d.versionTag || candidateId;
          const detail: EstimateVersionDetail = {
            id: canonicalTag,
            estimateId: docIdOrEstimateId,
            versionNumber: vNum,
            versionTag: canonicalTag,
            type: d.type || (vNum === 0 ? 'ORIGINAL_RAW' : 'EDITED'),
            totalAmount: Number(d.totalAmount) || 0,
            netCiscoTotal: Number(d.netCiscoTotal) || 0,
            marginPct: Number(d.marginPct) || 0,
            internacionPct: d.internacionPct,
            arancelPct: d.arancelPct,
            itemsCount: Number(d.itemsCount) || (d.items || []).length || 0,
            ...payload,
            ...(d.detailManifest ? { detailGeneration: d.detailManifest.generation } : {}),
            headerInfo: d.headerInfo,
            createdAt: normalizeIsoTimestamp(d.createdAt),
            creatorUsername: d.creatorUsername,
            creatorFullName: d.creatorFullName,
            originalFileName: d.originalFileName,
            note: d.note,
          };
          await hydrateEstimateVersionsVaultFromIdb().catch(() => null);
          putLocalEstimateVersionDetail(docId, canonicalTag, detail, { immutableIfV0: true });
          return {
            success: true,
            data: detail,
          };
        }
      }
    }

  } catch (err: any) {
    if (err?.code === 'permission-denied') {
      return { success: false, error: 'No tienes acceso al detalle de esta cotización.' };
    }
    remoteFailure = err?.message || 'Error cargando detalle de versión';
  }

  try {
    // Fallback 1: check local versions vault (supports offline v0_RAW and v1..vN hydrated from SQLite/IDB)
    await hydrateEstimateVersionsVaultFromIdb().catch(() => null);
    const vaultVersion = getLocalEstimateVersionDetail(docId, versionId);
    if (vaultVersion && hasCompleteEstimateDetail(vaultVersion)) {
      return {
        success: true,
        data: vaultVersion,
      };
    }

    // Fallback 2: check local root doc ONLY if the requested version matches its activeVersionTag
    const localList = getLocalEstimatesCache();
    const existing = localList.find((x) => x.id === docId || x.estimateId === docIdOrEstimateId);
    if (existing) {
      const existingTag =
        existing.activeVersionTag ||
        (existing.activeVersion === 0 ? CANONICAL_V0_TAG : `v${existing.activeVersion ?? 1}`);
      if (!existing.detailManifest && candidateIds.includes(existingTag) && hasCompleteEstimateDetail(existing)) {
        return {
          success: true,
          data: {
            id: isV0Query ? CANONICAL_V0_TAG : versionId,
            estimateId: existing.estimateId || docId,
            versionNumber: existing.activeVersion ?? 1,
            versionTag: existingTag,
            type: existing.activeVersion === 0 ? 'ORIGINAL_RAW' : 'EDITED',
            totalAmount:
              existing.currentAmount ?? existing.financialSummary?.totalCotizadoIntcomex ?? 0,
            netCiscoTotal:
              existing.baselineV0Amount ?? existing.financialSummary?.totalNetCisco ?? 0,
            marginPct: existing.financialSummary?.margenPct ?? 5.0,
            itemsCount: existing.itemsCount ?? (existing.items || []).length,
            items: existing.items || [],
            customOverrideMap: existing.customOverrideMap,
            fastTrackPromoMap: existing.fastTrackPromoMap,
            headerInfo: existing.headerInfo,
            createdAt: existing.createdAt || new Date().toISOString(),
            creatorUsername: existing.creator?.username,
            creatorFullName: existing.creator?.fullName,
          },
        };
      }
      return {
        success: false,
        error: remoteFailure ?? 'El detalle completo de esta versión no está disponible en este PC.',
      };
    }

    return { success: false, error: remoteFailure ?? 'Versión no encontrada' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error cargando detalle de versión' };
  }
}

// ----------------------------------------------------------------------------
// VERSION REQUEST CONCURRENCY CONTROLLER (ITEM 2)
// ----------------------------------------------------------------------------
export interface VersionRequestTicket {
  estimateId: string;
  versionTag: string;
  requestId: number;
}

export interface VersionSelectionController {
  beginRequest: (estimateId: string, versionTag: string) => VersionRequestTicket;
  isCurrentRequest: (ticket: VersionRequestTicket) => boolean;
  invalidate: () => void;
  getActiveRequest: () => VersionRequestTicket | null;
}

/**
 * Creates a concurrency controller for version detail requests.
 * Associates every request with `{ estimateId, versionTag, requestId }` and ensures
 * stale out-of-order responses never overwrite a newer selection, closed panel, or unmounted view.
 */
export function createVersionSelectionController(): VersionSelectionController {
  let seq = 0;
  let activeTicket: VersionRequestTicket | null = null;

  return {
    beginRequest(estimateId: string, versionTag: string): VersionRequestTicket {
      seq += 1;
      const ticket: VersionRequestTicket = {
        estimateId: String(estimateId || '').trim(),
        versionTag: String(versionTag || '').trim(),
        requestId: seq,
      };
      activeTicket = ticket;
      return ticket;
    },
    isCurrentRequest(ticket: VersionRequestTicket): boolean {
      if (!activeTicket || !ticket) return false;
      return (
        activeTicket.requestId === ticket.requestId &&
        activeTicket.estimateId === ticket.estimateId &&
        activeTicket.versionTag === ticket.versionTag
      );
    },
    invalidate(): void {
      seq += 1;
      activeTicket = null;
    },
    getActiveRequest(): VersionRequestTicket | null {
      return activeTicket ? { ...activeTicket } : null;
    },
  };
}

// ----------------------------------------------------------------------------
// CURSOR PAGINATION, DETERMINISTIC ORDERING & FULL-HISTORY SEARCH (ITEM 3)
// ----------------------------------------------------------------------------
/**
/**
 * Fetches CCW Estimates from Firestore on-demand using cursor-capable batch retrieval.
 * Orders by createdAt descending with deterministic ID tie-breaker, deduplicates by Estimate ID,
 * and supports >300 historical records without silent truncation.
 */
const ESTIMATES_CLOUD_FETCH_TTL_MS = 15_000;
let estimatesCloudFetchInFlight: Promise<{
  success: boolean;
  data: CloudEstimateRecord[];
  fromCacheOnly?: boolean;
  error?: string;
}> | null = null;
let lastEstimatesCloudFetchAt = 0;
let lastEstimatesCloudFetchScope = '';
const reconciledSessionAttemptedKeys = new Set<string>();

export async function getCloudEstimates(
  limitCount: number = 1000,
  _sinceIso?: string,
  forceRefresh: boolean = false
): Promise<{
  success: boolean;
  data: CloudEstimateRecord[];
  fromCacheOnly?: boolean;
  error?: string;
}> {
  const capturedCtx = captureProjectContext();
  const currentScope = `${capturedCtx.projectScopeKey}:${capturedCtx.actorEpoch}`;
  if (!forceRefresh && estimatesCloudFetchInFlight && lastEstimatesCloudFetchScope === currentScope) {
    return estimatesCloudFetchInFlight;
  }

  const run = (async () => {
    try {
      await Promise.all([
        hydrateEstimatesMirrorFromIdb().catch(() => {}),
        hydrateEstimateVersionsVaultFromIdb().catch(() => {}),
      ]);
      if (!isProjectContextCurrent(capturedCtx)) return { success: false, data: [], fromCacheOnly: true };

      const localCache = getLocalEstimatesCache();
      if (
        !forceRefresh &&
        lastEstimatesCloudFetchScope === currentScope &&
        Date.now() - lastEstimatesCloudFetchAt < ESTIMATES_CLOUD_FETCH_TTL_MS &&
        localCache.length > 0 &&
        !isAppOffline()
      ) {
        return {
          success: true,
          data: localCache.filter((est) => isValidProcessedEstimateRecord(est)),
          fromCacheOnly: false,
        };
      }

      const { db, isReady, error } = getFirestoreInstance();
      const isOfflineNow = isAppOffline();

    const dedupMap = new Map<string, CloudEstimateRecord>();
    const deletedIds = new Set(getDeletedEstimateIds(capturedCtx.projectScopeKey));
    // Seed with localCache first so full-item BOMs & version summaries are never overwritten by 0-item PyWebView stubs
    for (const l of localCache) {
      if ((l.id && deletedIds.has(l.id)) || (l.estimateId && l.estimateId !== 'NA' && deletedIds.has(l.estimateId))) {
        continue;
      }
      const key =
        l.estimateId && l.estimateId !== 'NA'
          ? `EST:${l.estimateId.trim().toUpperCase()}`
          : `ID:${l.id}`;
      if (!dedupMap.has(key)) {
        const actVer = l.activeVersion !== undefined ? l.activeVersion : 1;
        const actVerTag = l.activeVersionTag || (actVer === 0 ? 'v0_RAW' : `v${actVer}`);
        const baseV0 = Number(
          l.baselineV0Amount ??
            l.financialSummary?.totalNetCisco ??
            l.financialSummary?.totalCotizadoIntcomex ??
            0
        );
        const curAmt = Number(
          l.currentAmount ??
            l.financialSummary?.totalCotizadoIntcomex ??
            baseV0
        );
        dedupMap.set(key, {
          ...l,
          activeVersion: actVer,
          activeVersionTag: actVerTag,
          baselineV0Amount: baseV0,
          currentAmount: curAmt,
          versionsCount:
            l.versionsCount ??
            (l.versionsSummary?.length || (actVer > 0 ? actVer : 1)),
        });
      }
    }

    // 1. Ingest Desktop SQLite estimates if running within PyWebView desktop app (only when not already in localCache)
    if (typeof window !== 'undefined' && (window as any).pywebview?.api?.get_estimates_list) {
      try {
        const desktopEsts = await (window as any).pywebview.api.get_estimates_list();
        if (!isProjectContextCurrent(capturedCtx)) return { success: false, data: [], fromCacheOnly: true };
        if (Array.isArray(desktopEsts)) {
          for (const d of desktopEsts) {
            const owner = String(d.username || '').trim().toLowerCase();
            if (!owner || owner !== getStorageActor()) continue;
            const estId = String(d.estimate_id_cisco || d.estimate_id || '').trim();
            const fName = String(d.original_filename || d.filename || '').trim();
            if (
              estId === '011682708571Z' ||
              estId === '011682994012A' ||
              fName === 'Intcomex_BancoDeChile_Estimate_2026.xlsx'
            ) {
              continue;
            }
            const stubId = `est_${(estId || fName || Date.now().toString()).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`;
            if (deletedIds.has(stubId) || (estId && deletedIds.has(estId))) {
              continue;
            }
            const key =
              estId && estId.toUpperCase() !== 'NA'
                ? `EST:${estId.toUpperCase()}`
                : `FILE:${fName.toLowerCase()}`;
            if (!dedupMap.has(key)) {
              const dCreatedAt = normalizeIsoTimestamp(d.created_at);
              dedupMap.set(key, {
                id: stubId,
                dealId: String(d.deal_id || 'NA'),
                estimateId: estId || 'NA',
                partnerName: String(d.partner_name || d.company_name || 'Intcomex Partner'),
                clientFinalName: String(d.client_final_name || d.customer_name || 'Cliente Final'),
                originalFileName: fName || `${estId || 'Estimate'}.xlsx`,
                createdAt: dCreatedAt,
                updatedAt: dCreatedAt,
                creator: {
                  username: String(d.username || 'mskill'),
                  fullName: String(d.full_name || d.username || 'Usuario Intcomex'),
                  role: 'pm',
                },
                financialSummary: {
                  totalNetCisco: Number(d.net_cisco_total) || 0,
                  totalCotizadoIntcomex: Number(d.total_cotizado_intcomex) || 0,
                  gananciaIntcomexUsd: Number(d.ganancia_intcomex_usd) || 0,
                  margenPct: 5.0,
                  currency: 'USD',
                  params: { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 },
                },
                headerInfo: {
                  customerName: String(d.client_final_name || d.customer_name || 'Cliente Final'),
                  companyName: String(d.partner_name || d.company_name || 'Intcomex Partner'),
                  address: '',
                  city: 'Santiago',
                  country: 'Chile',
                  phone: '',
                  estimateId: estId || 'NA',
                  dealId: String(d.deal_id || 'NA'),
                  priceList: 'Global Price List',
                  date: dCreatedAt ? dCreatedAt.slice(0, 10) : '',
                },
                itemsCount: Number(d.items_count) || 0,
                items: [],
                customOverrideMap: {},
                isRestricted: false,
                syncedToCloud: false,
              });
            }
          }
        }
      } catch (desktopErr) {
        console.warn('[Desktop Bridge Warning - get_estimates_list]:', desktopErr);
      }
    }

    if (!isReady || !db || isOfflineNow) {
      const mergedLocal = Array.from(dedupMap.values()).sort(
        compareEstimateRecordsDeterministic
      );
      saveLocalEstimatesCache(mergedLocal);
      return {
        success: true,
        data: mergedLocal,
        fromCacheOnly: true,
        error: isOfflineNow
          ? 'Modo sin conexión activo (mostrando caché local)'
          : error
          ? `Modo local activo (${error})`
          : undefined,
      };
    }

    await ensureFirebaseAuthSession().catch(() => false);
    const authDiag = await getFirebaseAuthDiagnostics().catch(() => ({
      uid: '',
      role: '',
      admin: false,
      hasClaims: false,
      matchesExpected: true,
    }));

    const colRef = collection(db, ESTIMATES_COLLECTION);
    const targetMax = Math.max(limitCount || 1000, 300);
    const batchSize = 250;
    const remoteList: CloudEstimateRecord[] = [];

    const runPagedAdminQuery = async () => {
      let lastDocSnap: any = null;
      let estimatePageCursor: string | undefined;
      const seenCursors = new Set<string>();
      const useEdgeCursor = db.type === 'edge-bff';
      let keepPaging = true;

      while (keepPaging && remoteList.length < targetMax) {
        const remaining = targetMax - remoteList.length;
        const pageLimit = Math.min(batchSize, remaining);
        const q = lastDocSnap
          ? query(
              colRef,
              orderBy('createdAt', 'desc'),
              startAfter(lastDocSnap),
              limit(pageLimit)
            )
          : query(colRef, orderBy('createdAt', 'desc'), limit(pageLimit));

        const snapshot = await withTimeout(getDocs(q, useEdgeCursor && !lastDocSnap
          ? { estimatePage: { cursor: estimatePageCursor } }
          : undefined), 8000);

        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Omit<CloudEstimateRecord, 'id'>;
          if ((data as { detailStaging?: boolean }).detailStaging) return;
          const normalizedCreatedAt = normalizeIsoTimestamp(data.createdAt);
          const normalizedUpdatedAt = normalizeIsoTimestamp(
            data.updatedAt || data.createdAt
          );

          const activeVersion =
            data.activeVersion !== undefined ? data.activeVersion : 1;
          const activeVersionTag =
            data.activeVersionTag ||
            (activeVersion === 0 ? 'v0_RAW' : `v${activeVersion}`);
          const baselineV0Amount = Number(
            data.baselineV0Amount ??
              data.financialSummary?.totalNetCisco ??
              data.financialSummary?.totalCotizadoIntcomex ??
              0
          );
          const currentAmount = Number(
            data.currentAmount ??
              data.financialSummary?.totalCotizadoIntcomex ??
              baselineV0Amount
          );
          const versionsCount =
            data.versionsCount ??
            (data.versionsSummary?.length ||
              (activeVersion > 0 ? activeVersion : 1));

          remoteList.push({
            ...data,
            id: docSnap.id,
            createdAt: normalizedCreatedAt,
            updatedAt: normalizedUpdatedAt,
            activeVersion,
            activeVersionTag,
            baselineV0Amount,
            currentAmount,
            versionsCount,
            versionsSummary: data.versionsSummary || [],
            isRestricted: Boolean(data.isRestricted),
            allowedUsers: Array.from(new Set(Array.isArray(data.allowedUsers) ? data.allowedUsers : [])),
            accessRequests: deduplicateAccessRequests(data.accessRequests),
            syncedToCloud: true,
            cloudBaseRevision: estimateRevision(data),
          });
        });

        if (snapshot.nextEstimatePageCursor !== undefined) {
          const nextCursor = snapshot.nextEstimatePageCursor;
          if (nextCursor && seenCursors.has(nextCursor)) throw new Error('El cursor de historial no avanzó.');
          if (nextCursor) seenCursors.add(nextCursor);
          estimatePageCursor = nextCursor ?? undefined;
          keepPaging = Boolean(nextCursor);
        } else {
          // Older deployments still return only the visible rows.
          lastDocSnap = snapshot.docs.at(-1);
          keepPaging = snapshot.docs.length === pageLimit;
        }
      }
    };

    const runScopedQueries = async () => {
      // Fallback queries compliant with Firestore Security Rules (avoids 1 restricted doc blocking non-admin list)
      const rawSignedUid = (getFirebaseAuthInstance()?.currentUser?.uid || authDiag.uid || '').trim();
      const signedUid = rawSignedUid.toLowerCase();
      const seenIds = new Set<string>();
      const pushDoc = (docSnap: any) => {
        if (!docSnap || seenIds.has(docSnap.id)) return;
        seenIds.add(docSnap.id);
        const data = docSnap.data() as Omit<CloudEstimateRecord, 'id'>;
        if ((data as { detailStaging?: boolean }).detailStaging) return;
        const normalizedCreatedAt = normalizeIsoTimestamp(data.createdAt);
        const normalizedUpdatedAt = normalizeIsoTimestamp(
          data.updatedAt || data.createdAt
        );
        const activeVersion =
          data.activeVersion !== undefined ? data.activeVersion : 1;
        const activeVersionTag =
          data.activeVersionTag ||
          (activeVersion === 0 ? 'v0_RAW' : `v${activeVersion}`);
        const baselineV0Amount = Number(
          data.baselineV0Amount ??
            data.financialSummary?.totalNetCisco ??
            data.financialSummary?.totalCotizadoIntcomex ??
            0
        );
        const currentAmount = Number(
          data.currentAmount ??
            data.financialSummary?.totalCotizadoIntcomex ??
            baselineV0Amount
        );
        const versionsCount =
          data.versionsCount ??
          (data.versionsSummary?.length ||
            (activeVersion > 0 ? activeVersion : 1));

        remoteList.push({
          ...data,
          id: docSnap.id,
          createdAt: normalizedCreatedAt,
          updatedAt: normalizedUpdatedAt,
          activeVersion,
          activeVersionTag,
          baselineV0Amount,
          currentAmount,
          versionsCount,
          versionsSummary: data.versionsSummary || [],
          isRestricted: Boolean(data.isRestricted),
          allowedUsers: Array.from(new Set(Array.isArray(data.allowedUsers) ? data.allowedUsers : [])),
          accessRequests: deduplicateAccessRequests(data.accessRequests),
          syncedToCloud: true,
          cloudBaseRevision: estimateRevision(data),
        });
      };

      const scopedQueries = [
        query(colRef, where('isRestricted', '==', false), limit(targetMax)),
        ...(signedUid
          ? [
              query(colRef, where('creator.username', '==', signedUid), limit(targetMax)),
              ...(rawSignedUid && rawSignedUid !== signedUid
                ? [query(colRef, where('creator.username', '==', rawSignedUid), limit(targetMax))]
                : []),
              query(colRef, where('allowedUsers', 'array-contains', signedUid), limit(targetMax)),
            ]
          : []),
      ];
      const settled = await Promise.allSettled(scopedQueries.map((sq) => withTimeout(getDocs(sq), 8000)));
      for (const s of settled) {
        if (s.status === 'fulfilled') {
          s.value.forEach(pushDoc);
        }
      }
    };

    // En modo Edge BFF (/api/cloud-db), el servidor ya filtra estimates restringidos por actor (canReadEstimateHeader),
    // por lo que PM/Preventa pueden usar la consulta paginada rápida (250/página) en vez de 3 queries paralelas de 1500 docs.
    if (authDiag.admin || db?.type === 'edge-bff') {
      try {
        await runPagedAdminQuery();
      } catch {
        await runScopedQueries();
      }
    } else {
      await runScopedQueries();
    }

    // Mapa separado con los documentos realmente devueltos por Firestore (para reconciliación precisa)
    const remoteMap = new Map<string, CloudEstimateRecord>();
    for (const r of remoteList) {
      const key =
        r.estimateId && r.estimateId !== 'NA'
          ? `EST:${r.estimateId.trim().toUpperCase()}`
          : `ID:${r.id}`;
      const prevRemote = remoteMap.get(key);
      if (!prevRemote) {
        remoteMap.set(key, r);
      } else {
        const prevVer = prevRemote.activeVersion ?? 1;
        const candVer = r.activeVersion ?? 1;
        const prevTime = prevRemote.updatedAt || prevRemote.createdAt || '';
        const candTime = r.updatedAt || r.createdAt || '';
        if (candVer > prevVer || (candVer === prevVer && candTime > prevTime)) {
          remoteMap.set(key, r);
        }
      }
      const existing = dedupMap.get(key);
      if (!existing) {
        dedupMap.set(key, r);
      } else {
        const existingTime = existing.updatedAt || existing.createdAt || '';
        const candidateTime = r.updatedAt || r.createdAt || '';
        const mergedRequests = deduplicateAccessRequests([
          ...(r.accessRequests || []),
          ...(existing.accessRequests || []),
        ]);
        const existingVersion = existing.activeVersion ?? 1;
        const candidateVersion = r.activeVersion ?? 1;
        const winner = candidateVersion > existingVersion ||
          (candidateVersion === existingVersion && candidateTime > existingTime) ? r : existing;
        const loser = winner === r ? existing : r;
        const winnerVersion = winner.activeVersion ?? 1;
        const resolvedBaseline =
          existing.baselineV0Amount || r.baselineV0Amount || winner.baselineV0Amount;
        const resolvedCurrent = winner.currentAmount ?? winner.financialSummary?.totalCotizadoIntcomex ?? 0;
        const winnerHasItems = Array.isArray(winner.items) && winner.items.length > 0;
        const loserHasItems = Array.isArray(loser.items) && loser.items.length > 0;
        const sameVersionDetail = winnerVersion === (loser.activeVersion ?? 1) &&
          (!winner.activeVersionTag || !loser.activeVersionTag || winner.activeVersionTag === loser.activeVersionTag) &&
          winner.detailManifest?.generation === loser.detailManifest?.generation &&
          winner.lastOperationId === loser.lastOperationId &&
          hasCompleteEstimateDetail({ items: loser.items, itemsCount: winner.itemsCount ?? loser.itemsCount });
        const preservedItems =
          !winnerHasItems && loserHasItems && sameVersionDetail && !winner.detailManifest
            ? loser.items
            : winner.items;
        const preservedOverrides =
          !winnerHasItems && loserHasItems && sameVersionDetail && (!winner.customOverrideMap || Object.keys(winner.customOverrideMap).length === 0)
            ? loser.customOverrideMap
            : winner.customOverrideMap;
        const preservedPromos =
          !winnerHasItems && loserHasItems && sameVersionDetail && (!winner.fastTrackPromoMap || Object.keys(winner.fastTrackPromoMap).length === 0)
            ? loser.fastTrackPromoMap
            : winner.fastTrackPromoMap;

        // Merge versions summary lists if present
        const sumMap = new Map<number, EstimateVersionSummary>();
        (existing.versionsSummary || []).forEach((v) => sumMap.set(v.versionNumber, v));
        (r.versionsSummary || []).forEach((v) => sumMap.set(v.versionNumber, v));
        const mergedSummaries = Array.from(sumMap.values()).sort(
          (a, b) => a.versionNumber - b.versionNumber
        );

        dedupMap.set(key, {
          ...winner,
          items: preservedItems,
          itemsCount: winner.itemsCount ?? (sameVersionDetail ? loser.itemsCount : undefined) ?? preservedItems?.length ?? 0,
          customOverrideMap: preservedOverrides,
          fastTrackPromoMap: preservedPromos,
          id: winner.id || loser.id,
          activeVersion: winnerVersion,
          activeVersionTag: winner.activeVersionTag || (winnerVersion === 0 ? CANONICAL_V0_TAG : `v${winnerVersion}`),
          baselineV0Amount: resolvedBaseline,
          currentAmount: resolvedCurrent,
          versionsCount: Math.max(
            mergedSummaries.length,
            existing.versionsCount || 1,
            r.versionsCount || 1
          ),
          versionsSummary: mergedSummaries,
          isRestricted: Boolean(winner.isRestricted),
          allowedUsers: r.allowedUsers,
          accessRequests: mergedRequests,
        });
      }
    }

    // Check local cache for any unsynced cloud-intended records (missing remotely or newer locally)
    // Never optimistically flip `syncedToCloud: true` until atomic saveEstimateToCloud confirms!
    const pendingReconciliation: CloudEstimateRecord[] = [];
    for (const l of localCache) {
      const key =
        l.estimateId && l.estimateId !== 'NA'
          ? `EST:${l.estimateId.trim().toUpperCase()}`
          : `ID:${l.id}`;
      const isStrictlyLocal = Boolean(
        l.isLocalOnly || l.storageScope === 'local_only' || l.privacyLevel === 'local_only'
      );
      const remoteExisting = remoteMap.get(key);

      if (!remoteExisting) {
        if (isStrictlyLocal) {
          dedupMap.set(key, l);
          continue;
        }
        const targetId = buildEstimateDocId(l.estimateId, l.dealId, l.originalFileName);
        const unconfirmedRecord: CloudEstimateRecord = {
          ...l,
          id: targetId,
          isRestricted: Boolean(l.isRestricted),
          allowedUsers: Array.isArray(l.allowedUsers) ? l.allowedUsers : [],
          accessRequests: Array.isArray(l.accessRequests) ? l.accessRequests : [],
          syncedToCloud: false,
          syncStatus: l.syncStatus === 'UNCERTAIN_COMMIT' ? 'UNCERTAIN_COMMIT' : 'PENDING_SYNC',
        };
        dedupMap.set(key, unconfirmedRecord);
        if (
          !l.syncedToCloud &&
          !reconciledSessionAttemptedKeys.has(key) &&
          isValidProcessedEstimateRecord(unconfirmedRecord) &&
          hasCompleteEstimateDetail(unconfirmedRecord)
        ) {
          reconciledSessionAttemptedKeys.add(key);
          pendingReconciliation.push(unconfirmedRecord);
        }
      } else if (!isStrictlyLocal && !l.syncedToCloud) {
        const localTime = l.updatedAt || l.createdAt || '';
        const remoteTime = remoteExisting.updatedAt || remoteExisting.createdAt || '';
        const localVer = l.activeVersion ?? 0;
        const remoteVer = remoteExisting.activeVersion ?? 0;
        if (localVer > remoteVer || (localTime > remoteTime && localVer >= remoteVer)) {
          const targetId = remoteExisting.id || buildEstimateDocId(l.estimateId, l.dealId, l.originalFileName);
          const newerLocal: CloudEstimateRecord = {
            ...l,
            id: targetId,
            allowedUsers: remoteExisting.allowedUsers,
            syncedToCloud: false,
            syncStatus: l.syncStatus === 'UNCERTAIN_COMMIT' ? 'UNCERTAIN_COMMIT' : 'PENDING_SYNC',
          };
          dedupMap.set(key, newerLocal);
          if (
            !reconciledSessionAttemptedKeys.has(key) &&
            isValidProcessedEstimateRecord(newerLocal) &&
            hasCompleteEstimateDetail(newerLocal)
          ) {
            reconciledSessionAttemptedKeys.add(key);
            pendingReconciliation.push(newerLocal);
          }
        }
      }
    }

    if (pendingReconciliation.length > 0) {
      // Atomic backfill in background (writes BOTH root doc + version subcollection)
      void (async () => {
        for (const rec of pendingReconciliation.slice(0, 10)) {
          if (!isProjectContextCurrent(capturedCtx)) break;
          const { id: _omitId, ...payload } = rec;
          await saveEstimateToCloud(payload, {
            operationId: rec.lastOperationId,
            autoIncrementIfExisting: false,
            isBackgroundAutoSave: true,
          }).catch(() => {});
        }
      })();
    }

    const deletedEstimateIds = getDeletedEstimateIds();
    const merged = Array.from(dedupMap.values())
      .filter((est) => {
        if (!isValidProcessedEstimateRecord(est)) return false;
        const estKey = (est.estimateId || '').trim().toUpperCase();
        const docKey = (est.id || '').trim().toUpperCase();
        return !deletedEstimateIds.has(estKey) && !deletedEstimateIds.has(docKey) && !deletedEstimateIds.has(est.id || '');
      })
      .sort(compareEstimateRecordsDeterministic);

    // Hydrate isolated access_requests subcollections ONLY for restricted estimates owned or admin-managed
    const currentAuthUid = (getFirebaseAuthInstance()?.currentUser?.uid || authDiag.uid || '').trim().toLowerCase();
    if (currentAuthUid) {
      const restrictedOwned = merged.filter(
        (est) =>
          est.isRestricted &&
          est.id &&
          !est.id.startsWith('local_') &&
          !est.id.startsWith('cloud-est-') &&
          (authDiag.admin || (est.creator?.username || '').trim().toLowerCase() === currentAuthUid)
      );
      if (restrictedOwned.length > 0 && restrictedOwned.length <= 25) {
        await Promise.allSettled(
          restrictedOwned.map(async (est) => {
            try {
              const reqSnap = await withTimeout(
                getDocs(collection(db, ESTIMATES_COLLECTION, est.id!, 'access_requests')),
                2500
              );
              if (!reqSnap.empty) {
                const subReqs: EstimateAccessRequest[] = [];
                reqSnap.forEach((d) => {
                  const rd: any = d.data();
                  const uname = String(rd?.requester_username || rd?.username || d.id || '').trim();
                  if (uname) {
                    subReqs.push({
                      username: uname,
                      fullName: String(rd?.requester_name || rd?.fullName || uname),
                      role: rd?.role || 'pm',
                      requestedAt: String(rd?.requested_at || rd?.requestedAt || est.updatedAt || est.createdAt),
                      status: (rd?.status || 'pending') as any,
                      resolvedAt: rd?.resolved_at || rd?.resolvedAt,
                      resolvedBy: rd?.resolved_by || rd?.resolvedBy,
                    });
                  }
                });
                est.accessRequests = deduplicateAccessRequests([
                  ...(est.accessRequests || []),
                  ...subReqs,
                ]);
              }
            } catch {}
          })
        );
      }
    }

    // Update multi-tier local mirror snapshot cache and timestamp without 300-record truncation
    if (!isProjectContextCurrent(capturedCtx)) return { success: false, data: [], fromCacheOnly: true };
    saveLocalEstimatesCache(merged, true);
    lastEstimatesCloudFetchAt = Date.now();
    lastEstimatesCloudFetchScope = currentScope;

    return { success: true, data: merged, fromCacheOnly: false };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - getEstimates]:', err);
    return {
      success: true,
      data: isProjectContextCurrent(capturedCtx) ? getLocalEstimatesCache() : [],
      fromCacheOnly: true,
      error: `Mostrando registros locales (Aviso Cloud: ${err?.message || 'Sin conexión'})`,
    };
  }
  })();

  lastEstimatesCloudFetchScope = currentScope;
  estimatesCloudFetchInFlight = run;
  try {
    return await run;
  } finally {
    if (estimatesCloudFetchInFlight === run) {
      estimatesCloudFetchInFlight = null;
    }
  }
}

/**
 * Executes a cursor-paginated and filtered query over the full Estimates history.
 * Avoids re-downloading Firestore on every keystroke by operating over the synchronized
 * dataset when provided, or fetching from Cloud when initial load is requested.
 */
export async function queryCloudEstimatesPaginated(
  options: EstimateQueryOptions & { cachedRecords?: CloudEstimateRecord[] } = {}
): Promise<EstimatePaginatedResult> {
  if (Array.isArray(options.cachedRecords)) {
    const isOffline = isAppOffline();
    const paged = paginateAndFilterEstimates(options.cachedRecords, options);
    return {
      ...paged,
      fromCacheOnly: isOffline,
    };
  }

  const res = await getCloudEstimates(1500);
  const paged = paginateAndFilterEstimates(res.data || [], options);
  return {
    ...paged,
    fromCacheOnly: Boolean(res.fromCacheOnly),
    error: res.error,
  };
}

/**
 * Publica una cotización que estaba guardada únicamente en el PC local a la nube de Firestore.
 * Permite al PM elegir si publicarla como Pública o Restringida (con datos sensibles bloqueados).
 */
export async function publishLocalEstimateToCloud(
  docId: string,
  options?: { isRestricted?: boolean; note?: string }
): ReturnType<typeof saveEstimateToCloud> {
  const localList = getLocalEstimatesCache();
  const target = localList.find((x) => x.id === docId);
  if (!target) {
    return { success: false, error: 'Cotización no encontrada en el almacenamiento local de este PC.' };
  }

  const { id: _omitId, ...payloadWithoutId } = target;
  const isRestricted =
    options?.isRestricted !== undefined ? options.isRestricted : Boolean(target.isRestricted);

  const updatedPayload: Omit<CloudEstimateRecord, 'id'> = {
    ...payloadWithoutId,
    isLocalOnly: false,
    storageScope: 'cloud',
    privacyLevel: isRestricted ? 'restricted' : 'public',
    isRestricted,
  };

  return saveEstimateToCloud(updatedPayload, {
    autoIncrementIfExisting: false,
    note: options?.note || 'Publicado desde almacenamiento local del PC a la nube',
  });

}

/**
 * Toggles manual privacy/restriction on an Estimate (`isRestricted: true | false`).
 * Even when restricted, the Estimate remains visible in search/history table, requiring permission to open.
 */
export async function toggleEstimateRestriction(
  docId: string,
  estimateId: string,
  isRestricted: boolean
): Promise<{ success: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const previousLocalList = getLocalEstimatesCache();
  try {
    if (isAppOffline()) {
      return { success: false, error: 'Se requiere conexión activa para modificar la visibilidad de la cotización.' };
    }
    // 1. Update Firestore first (avoid stale local state on rejection)
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      const targetDocId = docId.startsWith('cloud-est-')
        ? buildEstimateDocId(estimateId)
        : docId;
      const docRef = doc(db, ESTIMATES_COLLECTION, targetDocId);
      await withTimeout(
        setDoc(
          docRef,
          sanitizeForFirestore({
            estimateId: estimateId || 'NA',
            isRestricted,
            updatedAt: nowIso,
          }),
          { merge: true }
        ),
        6000
      );
    }

    // 2. Update local cache after confirmation
    const localList = previousLocalList.map((item) => {
      if (item.id === docId || (estimateId && estimateId !== 'NA' && item.estimateId === estimateId)) {
        return { ...item, isRestricted, updatedAt: nowIso };
      }
      return item;
    });
    saveLocalEstimatesCache(localList);

    return { success: true };
  } catch (err: any) {
    saveLocalEstimatesCache(previousLocalList);
    console.warn('[Firestore Cloud Warning - toggleEstimateRestriction]:', err);
    return { success: false, error: err?.message || 'Error actualizando visibilidad' };
  }
}

/**
 * Submits a permission request from a user to view/load a restricted Estimate.
 */
export async function requestEstimateAccess(
  docId: string,
  estimateId: string,
  requester: { username: string; fullName: string; role?: string }
): Promise<{ success: boolean; updatedRequests?: EstimateAccessRequest[]; error?: string }> {
  const nowIso = new Date().toISOString();
  const normUsername = (requester.username || '').trim().toLowerCase();
  if (!normUsername) {
    return { success: false, error: 'Usuario inválido para solicitar permiso.' };
  }

  try {
    const localList = getLocalEstimatesCache();
    const targetRecord = localList.find(
      (x) => x.id === docId || (estimateId && estimateId !== 'NA' && x.estimateId === estimateId)
    );

    const existingRequests: EstimateAccessRequest[] = deduplicateAccessRequests(
      targetRecord?.accessRequests || []
    );

    const newReq: EstimateAccessRequest = {
      username: requester.username,
      fullName: requester.fullName || requester.username,
      role: requester.role || 'pm',
      requestedAt: nowIso,
      status: 'pending',
    };

    // Filter out any prior request for this user to guarantee at most 1 active request
    const cleanedRequests = existingRequests.filter(
      (r) => (r.username || '').trim().toLowerCase() !== normUsername
    );
    cleanedRequests.push(newReq);
    const finalRequests = deduplicateAccessRequests(cleanedRequests);

    // Update local cache
    let foundInLocal = false;
    const updatedLocal = localList.map((item) => {
      if (item.id === docId || (estimateId && estimateId !== 'NA' && item.estimateId === estimateId)) {
        foundInLocal = true;
        return { ...item, accessRequests: finalRequests, updatedAt: nowIso };
      }
      return item;
    });
    if (!foundInLocal) {
      updatedLocal.push({
        id: docId,
        estimateId: estimateId || 'NA',
        dealId: 'NA',
        partnerName: 'Partner',
        clientFinalName: 'Cliente Final',
        originalFileName: `${estimateId}.xlsx`,
        createdAt: nowIso,
        creator: { username: 'autor', fullName: 'Autor', role: 'pm' },
        accessRequests: finalRequests,
        itemsCount: 0,
        items: [],
        customOverrideMap: {},
        financialSummary: {
          totalNetCisco: 0,
          totalCotizadoIntcomex: 0,
          gananciaIntcomexUsd: 0,
          margenPct: 0,
          currency: 'USD',
          params: { internacionPct: 7, arancelPct: 6, margenPct: 5 },
        },
        headerInfo: {
          customerName: 'Cliente Final',
          companyName: 'Partner',
          address: '',
          city: 'Santiago',
          country: 'Chile',
          phone: '',
          estimateId: estimateId || 'NA',
          dealId: 'NA',
          priceList: 'Global Price List',
          date: nowIso.slice(0, 10),
        },
      });
    }
    saveLocalEstimatesCache(updatedLocal);

    // Update Firestore via isolated access_requests subcollection (per Firestore rules)
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db && !docId.startsWith('local_')) {
      const targetDocId = docId.startsWith('cloud-est-')
        ? buildEstimateDocId(estimateId)
        : docId;
      const authUid = getFirebaseAuthInstance()?.currentUser?.uid;
      const requesterId = (authUid || normUsername).trim();
      const accessReqRef = doc(db, ESTIMATES_COLLECTION, targetDocId, 'access_requests', requesterId);
      await withTimeout(
        setDoc(
          accessReqRef,
          sanitizeForFirestore({
            requester_uid: authUid || normUsername,
            requester_username: normUsername,
            username: normUsername,
            requester_name: requester.fullName || requester.username,
            role: requester.role || 'pm',
            requested_at: nowIso,
            status: 'pending',
          }),
          { merge: true }
        ),
        6000
      );
    }

    return { success: true, updatedRequests: finalRequests };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - requestEstimateAccess]:', err);
    return { success: false, error: err?.message || 'Error enviando solicitud de permiso' };
  }
}

/**
 * Approves or rejects a user's permission request on a restricted Estimate.
 */
export async function resolveEstimateAccessRequest(
  docId: string,
  estimateId: string,
  targetUsername: string,
  approve: boolean,
  resolverUsername: string
): Promise<{
  success: boolean;
  allowedUsers?: string[];
  accessRequests?: EstimateAccessRequest[];
  error?: string;
}> {
  const nowIso = new Date().toISOString();
  const normTarget = (targetUsername || '').trim().toLowerCase();

  try {
    const localList = getLocalEstimatesCache();
    const targetRecord = localList.find(
      (x) => x.id === docId || (estimateId && estimateId !== 'NA' && x.estimateId === estimateId)
    );

    const currentAllowed = new Set<string>(
      (targetRecord?.allowedUsers || []).map((u) => u.trim().toLowerCase())
    );
    if (approve) {
      currentAllowed.add(normTarget);
    } else {
      currentAllowed.delete(normTarget);
    }
    const updatedAllowed = Array.from(currentAllowed);

    const updatedRequests: EstimateAccessRequest[] = deduplicateAccessRequests(targetRecord?.accessRequests || []).map((req): EstimateAccessRequest => {
      if (req.username.trim().toLowerCase() === normTarget) {
        return {
          ...req,
          status: approve ? ('approved' as const) : ('rejected' as const),
          resolvedAt: nowIso,
          resolvedBy: resolverUsername,
        };
      }
      return req;
    });
    const finalRequests = deduplicateAccessRequests(updatedRequests);

    // Update local cache
    let foundInLocal = false;
    const updatedLocal = localList.map((item) => {
      if (item.id === docId || (estimateId && estimateId !== 'NA' && item.estimateId === estimateId)) {
        foundInLocal = true;
        return {
          ...item,
          allowedUsers: updatedAllowed,
          accessRequests: finalRequests,
          updatedAt: nowIso,
        };
      }
      return item;
    });
    if (!foundInLocal) {
      updatedLocal.push({
        id: docId,
        estimateId: estimateId || 'NA',
        dealId: 'NA',
        partnerName: 'Partner',
        clientFinalName: 'Cliente Final',
        originalFileName: `${estimateId}.xlsx`,
        createdAt: nowIso,
        creator: { username: resolverUsername, fullName: resolverUsername, role: 'pm' },
        allowedUsers: updatedAllowed,
        accessRequests: finalRequests,
        itemsCount: 0,
        items: [],
        customOverrideMap: {},
        financialSummary: {
          totalNetCisco: 0,
          totalCotizadoIntcomex: 0,
          gananciaIntcomexUsd: 0,
          margenPct: 0,
          currency: 'USD',
          params: { internacionPct: 7, arancelPct: 6, margenPct: 5 },
        },
        headerInfo: {
          customerName: 'Cliente Final',
          companyName: 'Partner',
          address: '',
          city: 'Santiago',
          country: 'Chile',
          phone: '',
          estimateId: estimateId || 'NA',
          dealId: 'NA',
          priceList: 'Global Price List',
          date: nowIso.slice(0, 10),
        },
      });
    }
    saveLocalEstimatesCache(updatedLocal);

    // Update Firestore
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      const targetDocId = docId.startsWith('cloud-est-')
        ? buildEstimateDocId(estimateId)
        : docId;
      const docRef = doc(db, ESTIMATES_COLLECTION, targetDocId);
      await withTimeout(
        setDoc(
          docRef,
          sanitizeForFirestore({
            estimateId: estimateId || 'NA',
            allowedUsers: updatedAllowed,
            accessRequests: finalRequests,
            updatedAt: nowIso,
          }),
          { merge: true }
        ),
        6000
      );

      // Mirror resolution to subcollection document if present
      try {
        const accessReqCol = collection(db, ESTIMATES_COLLECTION, targetDocId, 'access_requests');
        const reqSnap = await withTimeout(getDocs(accessReqCol), 3000);
        for (const rDoc of reqSnap.docs) {
          const rd: any = rDoc.data();
          const u = String(rd?.requester_username || rd?.username || rDoc.id || '').trim().toLowerCase();
          if (u === normTarget) {
            await withTimeout(
              setDoc(
                doc(db, ESTIMATES_COLLECTION, targetDocId, 'access_requests', rDoc.id),
                sanitizeForFirestore({
                  status: approve ? 'approved' : 'rejected',
                  resolved_at: nowIso,
                  resolved_by: resolverUsername,
                }),
                { merge: true }
              ),
              3000
            );
          }
        }
      } catch {}
    }

    return {
      success: true,
      allowedUsers: updatedAllowed,
      accessRequests: finalRequests,
    };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - resolveEstimateAccessRequest]:', err);
    return { success: false, error: err?.message || 'Error resolviendo solicitud de permiso' };
  }
}

export interface PendingEstimateDeletionEntry {
  docId: string;
  estimateId?: string;
  knownVersionIds: string[];
  startedAt: string;
  lastError?: string;
}

function getPendingDeleteStorageKey(): string {
  const actor = getStorageActor();
  return actor ? `${LOCAL_ESTIMATES_PENDING_DELETE_KEY}::${actor}` : LOCAL_ESTIMATES_PENDING_DELETE_KEY;
}

export function getPendingEstimateDeletions(
  projectId?: string
): Record<string, PendingEstimateDeletionEntry> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw =
      readProjectScopedStorage(getPendingDeleteStorageKey(), projectId) ||
      readProjectScopedStorage(LOCAL_ESTIMATES_PENDING_DELETE_KEY, projectId);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePendingEstimateDeletions(
  map: Record<string, PendingEstimateDeletionEntry>,
  projectId?: string
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    writeProjectScopedStorage(getPendingDeleteStorageKey(), JSON.stringify(map), projectId);
  } catch {}
}

/**
 * Archives an estimate logically (`lifecycleState: 'ARCHIVED'`) without destroying historical versions.
 */
export async function archiveCloudEstimate(
  docId: string,
  estimateId?: string,
  archivedBy: string = 'system'
): Promise<{ success: boolean; lifecycleState: 'ARCHIVED'; error?: string }> {
  lastEstimatesCloudFetchAt = 0;
  const nowIso = new Date().toISOString();
  try {
    const localList = getLocalEstimatesCache().map((item) => {
      if (
        item.id === docId ||
        (estimateId && estimateId !== 'NA' && item.estimateId === estimateId)
      ) {
        return {
          ...item,
          lifecycleState: 'ARCHIVED' as const,
          archivedAt: nowIso,
          archivedBy,
          updatedAt: nowIso,
        };
      }
      return item;
    });
    saveLocalEstimatesCache(localList);

    const { db, isReady } = getFirestoreInstance();
    if (isReady && db && !docId.startsWith('cloud-est-')) {
      const docRef = doc(db, ESTIMATES_COLLECTION, docId);
      const snap = await withTimeout(getDoc(docRef), 3000).catch(() => null);
      if (snap && snap.exists()) {
        await withTimeout(
          setDoc(
            docRef,
            sanitizeForFirestore({
              lifecycleState: 'ARCHIVED',
              archivedAt: nowIso,
              archivedBy,
              updatedAt: nowIso,
            }),
            { merge: true }
          ),
          4000
        );
      } else {
        const localRecord = localList.find(
          (item) => item.id === docId || (estimateId && estimateId !== 'NA' && item.estimateId === estimateId)
        );
        if (localRecord && localRecord.creator?.username && localRecord.createdAt) {
          const { id: _omitId, ...fullPayload } = localRecord;
          await withTimeout(
            setDoc(
              docRef,
              sanitizeEstimateRootPayloadForFirestore(
                sanitizeForFirestore({ ...fullPayload, lifecycleState: 'ARCHIVED' }) as Record<string, any>
              ),
              { merge: true }
            ),
            4000
          );
        }
      }
      const archKeys = [`estimate:${docId}`];
      if (estimateId && estimateId !== 'NA') archKeys.push(`estimate:${estimateId}`);
      await removeQueuedOfflineActionsByEntity(archKeys).catch(() => {});
    }

    return { success: true, lifecycleState: 'ARCHIVED' };
  } catch (err: any) {
    return {
      success: false,
      lifecycleState: 'ARCHIVED',
      error: err?.message || 'Error archivando cotización',
    };
  }
}

/**
 * Deletes an estimate document AND all of its `versions/*` subcollection documents from Firestore
 * and local cache with multi-step `PENDING_DELETE` tracking and idempotent retry (Item 8).
 * Also supports `options.mode === 'archive'` for logical archiving when preserving history.
 */
export async function deleteCloudEstimate(
  docId: string,
  estimateId?: string,
  options?: {
    mode?: 'archive' | 'hard_delete';
    archivedBy?: string;
    driver?: EstimatePersistenceDriver;
  }
): Promise<{
  success: boolean;
  completed?: boolean;
  partialDeletePending?: boolean;
  deletedVersionsCount?: number;
  lifecycleState?: 'ARCHIVED' | 'PENDING_DELETE' | 'DELETED';
  error?: string;
}> {
  if (options?.mode === 'archive') {
    lastEstimatesCloudFetchAt = 0;
    const archRes = await archiveCloudEstimate(docId, estimateId, options.archivedBy);
    return {
      success: archRes.success,
      completed: archRes.success,
      lifecycleState: 'ARCHIVED',
      error: archRes.error,
    };
  }

  const capturedCtx = captureProjectContext();
  const targetDocIds = new Set<string>([docId]);
  if (estimateId && estimateId !== 'NA') {
    targetDocIds.add(buildEstimateDocId(estimateId));
  }

  // 1. Collect known version IDs from local cache, local versions vault, and any prior pending delete entry
  const localList = getLocalEstimatesCache();
  const targetLocalRecord = localList.find(
    (x) => x.id === docId || (estimateId && estimateId !== 'NA' && x.estimateId === estimateId)
  );
  const versionsVault = getLocalEstimateVersionsVault(capturedCtx.projectId);
  const pendingDeletes = getPendingEstimateDeletions(capturedCtx.projectId);

  const knownVersionIdsSet = new Set<string>([CANONICAL_V0_TAG, LEGACY_V0_TAG]);
  if (targetLocalRecord?.versionsSummary) {
    for (const vs of targetLocalRecord.versionsSummary) {
      if (vs.versionTag) knownVersionIdsSet.add(vs.versionTag);
      if (vs.versionNumber !== undefined) {
        knownVersionIdsSet.add(vs.versionNumber === 0 ? CANONICAL_V0_TAG : `v${vs.versionNumber}`);
      }
    }
  }
  if (targetLocalRecord?.activeVersionTag) {
    knownVersionIdsSet.add(targetLocalRecord.activeVersionTag);
  }
  for (const tDocId of targetDocIds) {
    if (versionsVault[tDocId]) {
      for (const vKey of Object.keys(versionsVault[tDocId])) {
        knownVersionIdsSet.add(vKey);
      }
    }
    if (pendingDeletes[tDocId]?.knownVersionIds) {
      for (const vKey of pendingDeletes[tDocId].knownVersionIds) {
        knownVersionIdsSet.add(vKey);
      }
    }
  }

  // 2. Mark as PENDING_DELETE before starting remote subcollection + root purge
  pendingDeletes[docId] = {
    docId,
    estimateId,
    knownVersionIds: Array.from(knownVersionIdsSet),
    startedAt: pendingDeletes[docId]?.startedAt || new Date().toISOString(),
  };
  savePendingEstimateDeletions(pendingDeletes, capturedCtx.projectId);

  try {
    let deletedVersionsCount = 0;
    let anyArchived = false;

    if (options?.driver) {
      let remoteVerIds: string[] = [];
      if (options.driver.listVersionDocIds) {
        remoteVerIds = await options.driver.listVersionDocIds(docId);
      }
      const allVerIds = Array.from(new Set([...knownVersionIdsSet, ...remoteVerIds]));
      if (options.driver.deleteEstimateAndVersionsBatch) {
        await options.driver.deleteEstimateAndVersionsBatch(docId, allVerIds);
      }
      deletedVersionsCount = allVerIds.length;
    } else {
      const { db, isReady } = getFirestoreInstance();
      if (isAppOffline() || !isReady || !db) {
        return {
          success: false,
          completed: false,
          partialDeletePending: true,
          lifecycleState: 'PENDING_DELETE',
          error: isAppOffline()
            ? 'Modo Offline: eliminación pendiente de confirmar en la nube.'
            : 'Cloud DB no disponible: eliminación pendiente de reintento.',
        };
      }
      if (isReady && db) {
        for (const tDocId of targetDocIds) {
          if (tDocId.startsWith('cloud-est-')) continue;

          // Enumerate remote subcollection versions so no orphan version docs remain
          const remoteVerIds = new Set<string>(knownVersionIdsSet);
          const rootRef = doc(db, ESTIMATES_COLLECTION, tDocId);
          const header = await withTimeout(getDoc(rootRef), 4000);
          if (!header.exists()) continue;
          if (header.data().detailManifest || header.data().detailStaging) {
            await withTimeout(updateDoc(rootRef, { lifecycleState: 'PENDING_DELETE' }), 4000);
          }
          const verColRef = collection(rootRef, 'versions');
          const verSnap = await withTimeout(getDocs(verColRef), 4000);
          const actualRemoteVerIds = new Set<string>();
          verSnap.forEach((vDoc) => {
            remoteVerIds.add(vDoc.id);
            actualRemoteVerIds.add(vDoc.id);
          });

          const allVerIds = Array.from(remoteVerIds);
          const hasImmutableV0 =
            actualRemoteVerIds.has(CANONICAL_V0_TAG) || actualRemoteVerIds.has(LEGACY_V0_TAG);
          const mutableVerIds = allVerIds.filter(
            (vId) => vId !== CANONICAL_V0_TAG && vId !== LEGACY_V0_TAG
          );

          // Delete only mutable versions in writeBatch; v0_RAW/v0 are immutable in firestore.rules
          const batchSize = 400;
          for (let i = 0; i < mutableVerIds.length; i += batchSize) {
            const slice = mutableVerIds.slice(i, i + batchSize);
            const batch = writeBatch(db);
            for (const vId of slice) {
              batch.delete(doc(db, ESTIMATES_COLLECTION, tDocId, 'versions', vId));
            }
            await withTimeout(batch.commit(), 5000);
          }
          await withTimeout(deleteMutableEstimateBlocks(doc(db, ESTIMATES_COLLECTION, tDocId)), 20_000);

          if (!hasImmutableV0) {
            await withTimeout(deleteDoc(doc(db, ESTIMATES_COLLECTION, tDocId)), 4000);
          } else {
            const archived = await archiveCloudEstimate(tDocId, estimateId, 'hard_delete_protected_v0');
            if (!archived.success) throw new Error(archived.error ?? 'No se pudo archivar la cotización.');
            anyArchived = true;
          }
          deletedVersionsCount += mutableVerIds.length;
        }
      }
    }

    // 3. Only AFTER all version subcollection docs and root doc are confirmed deleted:
    //    - Register permanent tombstone
    //    - Remove from local estimates cache and local versions vault
    //    - Clear from pending deletions queue
    addDeletedEstimateId(docId, capturedCtx.projectId);
    if (estimateId && estimateId !== 'NA') {
      addDeletedEstimateId(estimateId, capturedCtx.projectId);
    }

    const updatedLocal = getLocalEstimatesCache().filter(
      (x) => x.id !== docId && !(estimateId && estimateId !== 'NA' && x.estimateId === estimateId)
    );
    saveLocalEstimatesCache(updatedLocal);

    const updatedVault = getLocalEstimateVersionsVault(capturedCtx.projectId);
    for (const tDocId of targetDocIds) {
      delete updatedVault[tDocId];
      delete pendingDeletes[tDocId];
    }
    delete pendingDeletes[docId];
    saveLocalEstimateVersionsVault(updatedVault, capturedCtx.projectId);
    savePendingEstimateDeletions(pendingDeletes, capturedCtx.projectId);

    const estQueueKeys = Array.from(
      new Set([
        `estimate:${docId}`,
        ...Array.from(targetDocIds).map((t) => `estimate:${t}`),
        ...(estimateId && estimateId !== 'NA' ? [`estimate:${estimateId}`] : []),
      ])
    );
    await removeQueuedOfflineActionsByEntity(estQueueKeys).catch(() => {});

    return {
      success: true,
      completed: true,
      partialDeletePending: false,
      deletedVersionsCount,
      lifecycleState: anyArchived ? 'ARCHIVED' : 'DELETED',
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Error eliminando cotización y sus versiones';
    const isRejectedByServer =
      /permission-denied|insufficient permissions|permisos insuficientes|retención legal|administrador|inmutable|solo el propietario/i.test(
        String(errMsg)
      );
    if (!isRejectedByServer) {
      pendingDeletes[docId] = {
        ...pendingDeletes[docId],
        lastError: errMsg,
      };
      savePendingEstimateDeletions(pendingDeletes, capturedCtx.projectId);

      // Mark record in local cache as PENDING_DELETE so UI/Sync knows deletion is incomplete
      const markedLocal = getLocalEstimatesCache().map((x) => {
        if (x.id === docId || (estimateId && estimateId !== 'NA' && x.estimateId === estimateId)) {
          return { ...x, lifecycleState: 'PENDING_DELETE' as const };
        }
        return x;
      });
      saveLocalEstimatesCache(markedLocal);
    } else {
      delete pendingDeletes[docId];
      savePendingEstimateDeletions(pendingDeletes, capturedCtx.projectId);
    }

    console.warn('[Firestore Cloud Warning - deleteEstimate]:', err);
    return {
      success: false,
      completed: false,
      partialDeletePending: true,
      lifecycleState: 'PENDING_DELETE',
      error: errMsg,
    };
  }
}

/**
 * Resumes any interrupted `PENDING_DELETE` estimate purges idempotently.
 */
export async function resumePendingEstimateDeletions(options?: {
  driver?: EstimatePersistenceDriver;
}): Promise<{ completed: number; remaining: number }> {
  const pendingMap = getPendingEstimateDeletions();
  const entries = Object.values(pendingMap);
  let completed = 0;
  for (const entry of entries) {
    const res = await deleteCloudEstimate(entry.docId, entry.estimateId, {
      mode: 'hard_delete',
      driver: options?.driver,
    });
    if (res.success && res.completed) {
      completed += 1;
    }
  }
  const remaining = Object.keys(getPendingEstimateDeletions()).length;
  return { completed, remaining };
}

// ----------------------------------------------------------------------------
// 2. DSV (DIRECT SHIP VENDOR) CLOUD SERVICE (WITH MULTI-TIER VAULT & AUTO-SYNC)
// ----------------------------------------------------------------------------

type DsvWriteRecord = Omit<CloudDsvRecord, 'id'>;
type DsvSaveOptions = { draftId?: string; queuedId?: string; replay?: boolean };

const normalizeDsvNumber = (value?: string) => (value || '').trim().toUpperCase();
const dsvDraftKey = (deal: string, po: string) => `dsv_draft_${encodeURIComponent(deal)}_${encodeURIComponent(po)}`;
const hasDsvSo = (record: DsvWriteRecord) => hasAssignedBoSalesOrder({
  dealId: record.dealId,
  ciscoSoNumber: record.soNumber,
});

function legacyDsvOperation(record: DsvWriteRecord): string | undefined {
  return record.createdAt
    ? 'legacy:' + JSON.stringify([record.createdAt, record.dealId, record.soNumber, record.poNumber])
    : undefined;
}

function isDsvDeleted(id: string, record: DsvWriteRecord, deleted = getDeletedDsvIds()): boolean {
  const legacyOperation = legacyDsvOperation(record);
  return deleted.has(id) || Boolean(legacyOperation && deleted.has(legacyOperation));
}

function getDsvDocumentId(record: DsvWriteRecord, local: CloudDsvRecord[], draftId?: string): string {
  const deal = normalizeDsvNumber(record.dealId);
  const so = normalizeDsvNumber(record.soNumber);
  const po = normalizeDsvNumber(record.poNumber);
  const sameDeal = local.filter((entry) => normalizeDsvNumber(entry.dealId) === deal);
  if (hasDsvSo(record)) {
    const existing = sameDeal.find((entry) => hasDsvSo(entry) && normalizeDsvNumber(entry.soNumber) === so);
    if (existing?.id) return existing.id;
  }

  const openDrafts = sameDeal.filter((entry) => !hasDsvSo(entry));
  if (isRealPoNumber(po)) {
    const matchingPo = openDrafts.filter((entry) => normalizeDsvNumber(entry.poNumber) === po);
    if (matchingPo.length === 1 && matchingPo[0].id) return matchingPo[0].id;
  }
  const selectedDraft = openDrafts.find((entry) => entry.id === draftId && !isRealPoNumber(entry.poNumber));
  if (selectedDraft?.id) return selectedDraft.id;

  const id = hasDsvSo(record)
    ? 'dsv_' + (deal + '_' + so).replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 96)
    : isRealPoNumber(po) && deal && deal !== 'NA'
      ? dsvDraftKey(deal, po)
      : undefined;
  if (id && !getDeletedDsvIds().has(id) && !local.some((entry) => entry.id === id)) return id;
  return 'dsv_draft_' + (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

async function removePendingDsvWrites(id: string, record?: DsvWriteRecord, before?: string): Promise<void> {
  const legacyOperation = record && legacyDsvOperation(record);
  const pending = await getPendingOfflineActions();
  await removeQueuedDsvSaves(pending.filter((item) => {
    if (item.action !== 'save_dsv_record') return false;
    const payload = item.payload?.record || item.payload;
    if (before && (payload.updatedAt || payload.createdAt) > before) return false;
    return item.payload?.dsvRecordId === id ||
      (!item.payload?.dsvRecordId && legacyOperation && legacyDsvOperation(payload) === legacyOperation);
  }).map((item) => item.id));
}

/**
 * Persiste la misma identidad en el historial local, en la cola y en la nube.
 */
export async function saveDsvToCloud(
  record: DsvWriteRecord,
  options: DsvSaveOptions = {}
): Promise<{ success: boolean; id?: string; offlineQueued?: boolean; error?: string }> {
  const ctx = captureProjectContext();
  if (getDsvMemory().length === 0) await hydrateDsvCacheFromIndexedDb();
  if (!isProjectContextCurrent(ctx)) return { success: false, error: 'Cambió el proyecto durante el guardado DSV.' };

  const local = getLocalDsvCache();
  const legacy = options.replay && !options.queuedId
    ? local.find((entry) => entry.id?.startsWith('cloud-dsv-') && legacyDsvOperation(entry) === legacyDsvOperation(record))
    : undefined;
  let id = options.queuedId || legacy?.id || getDsvDocumentId(record, local, options.draftId);
  const { db, isReady, error } = getFirestoreInstance();
  const matchingLocal = local.find((entry) => entry.id === id);
  if (options.replay && isDsvDeleted(id, record)) return { success: true, id };
  if (!options.queuedId && !legacy && isRealPoNumber(record.poNumber) &&
      !matchingLocal && !isAppOffline() && isReady && db) {
    // Si se guarda desde otro equipo, comprobar si la OC ya tiene un borrador o un SO.
    const draftKey = dsvDraftKey(normalizeDsvNumber(record.dealId), normalizeDsvNumber(record.poNumber));
    if (!getDeletedDsvIds().has(draftKey)) {
      try {
        const draft = await withTimeout(getDoc(doc(db, DSV_COLLECTION, draftKey)), 3000);
        const data = draft.data() as DsvWriteRecord | undefined;
        if (data && (!hasDsvSo(data) || normalizeDsvNumber(data.soNumber) === normalizeDsvNumber(record.soNumber))) {
          id = draftKey;
        } else if (data && id === draftKey) {
          const withoutOccupiedId = [...local, { ...data, id: draftKey }];
          id = getDsvDocumentId(record, withoutOccupiedId, options.draftId);
        }
      } catch (err) {
        // Una lectura fallida no debe confirmar otro documento con el mismo alcance.
        if (!isTransientConnectivityError(String((err as Error)?.message || err))) {
          return { success: false, error: String((err as Error)?.message || err) };
        }
        return { success: false, error: 'No se pudo verificar el borrador DSV en la nube. Reintenta o usa el modo offline.' };
      }
    }
  }
  if (!isProjectContextCurrent(ctx)) return { success: false, error: 'Cambió el proyecto durante el guardado DSV.' };
  if (options.replay && isDsvDeleted(id, record)) return { success: true, id };

  const latest = getLocalDsvCache();
  let previous = latest.find((entry) => entry.id === id);
  if (previous && hasDsvSo(previous) &&
      normalizeDsvNumber(previous.soNumber) !== normalizeDsvNumber(record.soNumber)) {
    if (options.replay) return { success: true, id };
    id = getDsvDocumentId(record, latest, options.draftId);
    previous = latest.find((entry) => entry.id === id);
  }
  const now = new Date().toISOString();
  const { id: _previousId, ...recordWithoutId } = record as CloudDsvRecord;
  const payload: DsvWriteRecord = {
    ...recordWithoutId,
    createdAt: previous?.createdAt || record.createdAt || now,
    updatedAt: options.replay ? record.updatedAt || record.createdAt || now : now,
  };
  if (options.replay && previous?.updatedAt && previous.updatedAt > payload.updatedAt!) return { success: true, id };
  // Un borrador sin SO encolado antes de la confirmación no revierte una compra confirmada.
  saveLocalDsvCache([{ ...payload, id }, ...latest.filter((entry) => entry.id !== id)]);

  const queue = async (message: string) => {
    if (options.replay || !isProjectContextCurrent(ctx) || isDsvDeleted(id, payload)) {
      return { success: false, id, error: message };
    }
    await enqueueOfflineAction('save_dsv_record', { record: payload, dsvRecordId: id }, { entityKey: `dsv:${id}` });
    return { success: true, id, offlineQueued: true, error: message };
  };

  if (isAppOffline()) return queue('DSV guardado localmente y pendiente de sincronización.');
  if (!isReady || !db) return { success: false, id, offlineQueued: false, error: error || 'Firebase Cloud no está disponible en este entorno.' };

  try {
    await ensureFirebaseAuthSession().catch(() => false);
    if (!isProjectContextCurrent(ctx)) return { success: false, id, error: 'Cambió el proyecto durante el guardado DSV.' };
    if (isDsvDeleted(id, payload)) return { success: true, id };
    const docRef = doc(db, DSV_COLLECTION, id);
    if (options.replay && id.startsWith('dsv_draft_')) {
      const remote = (await withTimeout(getDoc(docRef), 3000)).data() as DsvWriteRecord | undefined;
      if (!isProjectContextCurrent(ctx)) return { success: false, id, error: 'Cambió el proyecto durante la sincronización DSV.' };
      if (isDsvDeleted(id, payload)) return { success: true, id };
      if (remote && hasDsvSo(remote) && normalizeDsvNumber(remote.soNumber) !== normalizeDsvNumber(payload.soNumber)) {
        if (hasDsvSo(payload)) return { success: false, id, error: 'Esta OC ya tiene otra SO confirmada en la nube. Revisa el historial DSV.' };
        saveLocalDsvCache([{ ...remote, id }, ...getLocalDsvCache().filter((entry) => entry.id !== id)]);
        return { success: true, id };
      }
    }
    await withTimeout(setDoc(docRef, sanitizeForFirestore(payload), { merge: true }), 10000);
    if (isProjectContextCurrent(ctx)) {
      if (isDsvDeleted(id, payload)) {
        return deleteCloudDsv(id);
      }
      if (!options.replay) await removePendingDsvWrites(id, previous || record, payload.updatedAt).catch(() => {});
    }
    return { success: true, id };
  } catch (err) {
    const message = String((err as Error)?.message || 'Error al guardar DSV en Firestore');
    if (isAppOffline() || isTransientConnectivityError(message)) return queue(message);
    return { success: false, id, error: message };
  }
}

export async function getCloudDsvs(
  limitCount: number = 200
): Promise<{ success: boolean; data: CloudDsvRecord[]; fromCacheOnly?: boolean; error?: string }> {
  const ctx = captureProjectContext();
  try {
    if (getDsvMemory().length === 0) await hydrateDsvCacheFromIndexedDb();
    if (!isProjectContextCurrent(ctx)) return { success: true, data: [], fromCacheOnly: true };
    const { db, isReady, error } = getFirestoreInstance();
    if (isAppOffline() || !isReady || !db) {
      return { success: true, data: getLocalDsvCache(), fromCacheOnly: true, error: error || undefined };
    }

    const deleted = getDeletedDsvIds();
    const merged = new Map<string, CloudDsvRecord>();
    const nextTarget = Number.isSafeInteger(limitCount) && limitCount > 0 ? limitCount : 200;
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 24 && merged.size < nextTarget; page++) {
      const useCursor = db.type === 'edge-bff';
      const pageSize = useCursor ? Math.min(250, Math.max(100, nextTarget - merged.size)) : nextTarget;
      const q = query(collection(db, DSV_COLLECTION), orderBy('createdAt', 'desc'), limit(pageSize));
      const snapshot = await withTimeout(getDocs(q, useCursor ? { estimatePage: { cursor } } : undefined), 6000);
      if (!isProjectContextCurrent(ctx)) return { success: true, data: [], fromCacheOnly: true };
      snapshot.forEach((entry) => {
        const data = entry.data() as DsvWriteRecord;
        if (!isDsvDeleted(entry.id, data, deleted)) merged.set(entry.id, { ...data, id: entry.id });
      });
      const next = snapshot.nextEstimatePageCursor;
      if (!next) { cursor = undefined; break; }
      if (seenCursors.has(next)) throw new Error('El historial DSV devolvió un cursor repetido.');
      seenCursors.add(next);
      cursor = next;
    }
    const remoteOperations = new Set(Array.from(merged.values(), legacyDsvOperation));
    for (const local of getLocalDsvCache()) {
      if (!local.id || isDsvDeleted(local.id, local, deleted)) continue;
      const remote = merged.get(local.id);
      if (!remote && local.id.startsWith('cloud-dsv-') && remoteOperations.has(legacyDsvOperation(local))) continue;
      if (!remote || (local.updatedAt || local.createdAt) > (remote.updatedAt || remote.createdAt)) {
        merged.set(local.id, local);
      }
    }
    const data = [...merged.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    saveLocalDsvCache(data);
    return { success: true, data: data.slice(0, nextTarget),
      ...(cursor && merged.size < nextTarget ? { error: 'Historial DSV parcial. No se alcanzó el límite de registros visibles.' } : {}) };
  } catch (err) {
    return {
      success: true,
      data: isProjectContextCurrent(ctx) ? getLocalDsvCache() : [],
      fromCacheOnly: true,
      error: `Mostrando registros locales (Aviso Cloud: ${(err as Error)?.message || 'Sin conexión'})`,
    };
  }
}

/** Elimina el registro local y deja la eliminación remota pendiente si no hay conexión. */
export async function deleteCloudDsv(
  docId: string,
  options: { replay?: boolean } = {}
): Promise<{ success: boolean; error?: string }> {
  const ctx = captureProjectContext();
  if (getDsvMemory().length === 0) await hydrateDsvCacheFromIndexedDb();
  if (!isProjectContextCurrent(ctx)) return { success: false, error: 'Cambió el proyecto durante la eliminación DSV.' };
  const existing = getLocalDsvCache().find((entry) => entry.id === docId);
  const legacyOperation = existing && legacyDsvOperation(existing);
  const removeLocally = async () => {
    addDeletedDsvId(docId);
    if (legacyOperation) addDeletedDsvId(legacyOperation);
    saveLocalDsvCache(getLocalDsvCache().filter((entry) => entry.id !== docId));
    await idbSet(STORES.KEYVAL, `${LOCAL_DSV_DELETED_KEY}::${dsvCacheScope()}`, [...getDeletedDsvIds()]);
    await removePendingDsvWrites(docId, existing);
  };
  const enqueueDelete = async (message: string) => {
    if (options.replay || !isProjectContextCurrent(ctx)) return { success: false, error: message };
    await removeLocally();
    await enqueueOfflineAction('delete_dsv_record', { id: docId }, { entityKey: `dsv:${docId}`, summary: `Eliminar DSV ${docId}` });
    return { success: true };
  };

  try {
    const { db, isReady } = getFirestoreInstance();
    if (!isProjectContextCurrent(ctx)) return { success: false, error: 'Cambió el proyecto durante la eliminación DSV.' };
    if (isAppOffline() || !isReady || !db) return await enqueueDelete('Eliminación DSV pendiente de sincronización.');
    await withTimeout(deleteDoc(doc(db, DSV_COLLECTION, docId)), 5000);
    await removeLocally();
    return { success: true };
  } catch (err) {
    const message = String((err as Error)?.message || 'Error eliminando registro DSV');
    if (isAppOffline() || isTransientConnectivityError(message)) return enqueueDelete(message);
    return { success: false, error: message };
  }
}

// ----------------------------------------------------------------------------
// 3. RBAC USERS & AUTHENTICATION CLOUD SERVICE (WITH OFFLINE FALLBACK)
// ----------------------------------------------------------------------------
const USERS_COLLECTION = 'users';
const LOCAL_USERS_BACKUP_KEY = 'cisco_users_cloud_cache_v2';
const GLOBAL_AUTH_SALT = 'Cisco_Automated_Intcomex_Salt_2026!';
// Compatible con el techo nativo de 100,000 iteraciones de Cloudflare Workers (workerd)
const PBKDF2_CLIENT_ITERATIONS = 100000;

export async function hashPasswordSecure(password: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PBKDF2_CLIENT_ITERATIONS },
    keyMaterial,
    256
  );
  const saltHex = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2$${PBKDF2_CLIENT_ITERATIONS}$${saltHex}$${hashHex}`;
}

export async function verifyPasswordHash(
  password: string,
  storedHash: string,
  usernameSalt?: string
): Promise<boolean> {
  const cleanStored = String(storedHash || '').trim();
  if (!cleanStored) return false;
  if (cleanStored.startsWith('pbkdf2$')) {
    const parts = cleanStored.split('$');
    if (parts.length !== 4) return false;
    const iterations = parseInt(parts[1], 10);
    const saltHex = parts[2];
    const expectedHex = parts[3].toLowerCase();
    if (!Number.isFinite(iterations) || iterations < 10000 || !/^[0-9a-f]{16,64}$/i.test(saltHex) || !/^[0-9a-f]{64}$/.test(expectedHex)) {
      return false;
    }
    const saltBytes = new Uint8Array(saltHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
      keyMaterial,
      256
    );
    const actualHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, '0')).join('');
    return timingSafeHexEquals(actualHex, expectedHex);
  }
  if (cleanStored.length === 64) {
    const perUserHash = await sha256Salted(password, usernameSalt);
    const legacyHash = await sha256Salted(password);
    return timingSafeHexEquals(cleanStored, perUserHash) || timingSafeHexEquals(cleanStored, legacyHash);
  }
  return false;
}

export async function sha256Salted(password: string, usernameSalt?: string): Promise<string> {
  const normalizedUser = (usernameSalt || '').trim().toLowerCase();
  const payload = normalizedUser
    ? `${normalizedUser}:${password}:${GLOBAL_AUTH_SALT}`
    : `${password}${GLOBAL_AUTH_SALT}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(payload);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeHexEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export const DEFAULT_BASE_USERS: CloudUserRecord[] = [
  {
    username: 'admin',
    full_name: 'Administrador del Sistema',
    email: 'admin@cotizador.local',
    role: 'admin',
    is_active: 1,
    created_at: '2026-08-01T10:00:00.000Z',
  },
  {
    username: 'pm_cisco',
    full_name: 'Product Manager Cisco',
    email: 'pm@cotizador.local',
    role: 'pm',
    is_active: 1,
    created_at: '2026-08-01T10:00:00.000Z',
  },
];

export function getLocalUsersCache(): CloudUserRecord[] {
  try {
    if (typeof localStorage !== 'undefined') {
      // Purgar de forma definitiva cualquier clave legacy con hashes locales
      localStorage.removeItem('cisco_users_local');
      const raw = localStorage.getItem(LOCAL_USERS_BACKUP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Asegurar que ningún registro devuelto contenga password_hash en local
          return parsed.map(({ password_hash: _omit, ...rest }) => rest);
        }
      }
    }
  } catch {}
  return DEFAULT_BASE_USERS.map(({ password_hash: _omit, ...rest }) => rest);
}

export function saveLocalUsersCache(list: CloudUserRecord[]) {
  try {
    if (typeof localStorage === 'undefined') return;
    // Mandato de seguridad estricto: Las contraseñas NUNCA se almacenan en BD locales ni LocalStorage
    const sanitized = list.map(({ password_hash: _omit, ...rest }) => rest);
    localStorage.setItem(LOCAL_USERS_BACKUP_KEY, JSON.stringify(sanitized));
    localStorage.removeItem('cisco_users_local');
  } catch {}
}

export interface CloudAuthResult {
  success: boolean;
  user?: CloudUserRecord;
  error?: string;
  isOfflineBlocked?: boolean;
}

/**
 * Autenticación de usuario directamente contra Firestore Cloud.
 * Las contraseñas nunca residen en almacenamiento local ni se validan offline.
 */
export async function authenticateCloudUser(
  usernameInput: string,
  passwordPlain: string
): Promise<CloudAuthResult> {
  const cleanUser = usernameInput.trim().toLowerCase();
  const cleanPass = passwordPlain.trim();

  if (!cleanUser || !cleanPass) {
    return { success: false, error: 'Por favor complete el usuario y la contraseña.' };
  }

  // Por política de seguridad, respetar Modo Offline explícito y falta de conexión física.
  if (isAppOffline() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return {
      success: false,
      isOfflineBlocked: true,
      error: 'Se requiere conexión a Internet (y salir de Modo Offline) para autenticarse en la nube.',
    };
  }

  const { db, isReady, error } = getFirestoreInstance();
  if (!isReady || !db) {
    return {
      success: false,
      error: error || 'No se pudo conectar con el servidor de autenticación en la nube. Verifique su conexión.',
    };
  }

  try {
    // 1. Consultar documento del usuario en Firestore por su identificador único
    const userDocRef = doc(db, USERS_COLLECTION, cleanUser);
    const docSnap = await withTimeout(getDoc(userDocRef), 4500);

    let userData: CloudUserRecord | null = null;
    if (docSnap.exists()) {
      userData = docSnap.data() as CloudUserRecord;
    } else {
      // Consulta de respaldo por el campo 'username'
      const colRef = collection(db, USERS_COLLECTION);
      const q = query(colRef, where('username', '==', cleanUser), limit(1));
      const qSnap = await withTimeout(getDocs(q), 4500);
      if (!qSnap.empty) {
        userData = qSnap.docs[0].data() as CloudUserRecord;
      }
    }

    if (!userData) {
      return { success: false, error: 'Usuario o contraseña incorrectos.' };
    }

    if (userData.is_active === 0) {
      return {
        success: false,
        error: '⚠️ Esta cuenta se encuentra deshabilitada o suspendida. Contacte al Administrador.',
      };
    }

    // Validar estrictamente hash criptográfico (PBKDF2 310k iteraciones o legacy 64-hex con auto-upgrade)
    const storedHash = String(userData.password_hash || '').trim();
    const isValid = await verifyPasswordHash(cleanPass, storedHash, cleanUser);

    if (!isValid) {
      return { success: false, error: 'Usuario o contraseña incorrectos.' };
    }

    // Auto-upgrade transparente a PBKDF2 cuando el usuario entra con hash SHA-256 legacy
    if (!storedHash.startsWith('pbkdf2$')) {
      hashPasswordSecure(cleanPass)
        .then((upgradedHash) =>
          withTimeout(setDoc(doc(db, USERS_COLLECTION, cleanUser), { password_hash: upgradedHash }, { merge: true }), 2500)
        )
        .catch(() => {});
    }

    // Retornar perfil seguro SIN password_hash
    const safeUser: CloudUserRecord = {
      username: (userData.username || cleanUser).toLowerCase(),
      full_name: userData.full_name,
      role: userData.role,
      email: userData.email,
      is_active: userData.is_active,
      last_login: new Date().toISOString(),
      created_at: userData.created_at,
    };

    return { success: true, user: safeUser };
  } catch (err: any) {
    console.error('[authenticateCloudUser] Error:', err);
    return {
      success: false,
      error: `Error al validar credenciales en la nube: ${err?.message || 'Tiempo de espera agotado'}`,
    };
  }
}

export async function getCloudUsers(): Promise<{ success: boolean; data: CloudUserRecord[]; error?: string }> {
  try {
    const localUsers = getLocalUsersCache();
    if (isAppOffline()) {
      return { success: true, data: localUsers, error: 'Modo Offline activo (autenticación local)' };
    }

    const { db, isReady, error } = getFirestoreInstance();

    if (!isReady || !db) {
      return { success: true, data: localUsers, error: error ? `Modo local (${error})` : undefined };
    }

    const authDiag = await getFirebaseAuthDiagnostics().catch(() => ({
      uid: '',
      role: '',
      admin: false,
      hasClaims: false,
      matchesExpected: true,
    }));
    if (!authDiag.admin) {
      return {
        success: true,
        data: localUsers,
        error: 'Listado global de usuarios restringido a administradores.',
      };
    }

    const colRef = collection(db, USERS_COLLECTION);
    const snapshot = await withTimeout(getDocs(query(colRef, limit(500))), 2000);

    if (snapshot.empty) {
      return { success: true, data: localUsers };
    }

    const byUsername = new Map<string, CloudUserRecord>();
    const dupIdsByUsername = new Map<string, string[]>();
    snapshot.forEach((docSnap) => {
      const { password_hash: _omitHash, ...data } = docSnap.data() as CloudUserRecord;
      const cleanUsername = String(data.username || docSnap.id).trim().toLowerCase();
      if (!cleanUsername) return;
      const candidate: CloudUserRecord = {
        ...data,
        id: docSnap.id,
        username: cleanUsername,
      };
      const existing = byUsername.get(cleanUsername);
      if (!existing) {
        byUsername.set(cleanUsername, candidate);
        return;
      }
      const existingIsCanonical = existing.id === cleanUsername;
      const candidateIsCanonical = candidate.id === cleanUsername;
      let winner = existing;
      let loser = candidate;
      if (!existingIsCanonical && candidateIsCanonical) {
        winner = candidate;
        loser = existing;
      } else if (existingIsCanonical === candidateIsCanonical) {
        const existingTs = String(existing.updated_at || existing.created_at || '');
        const candidateTs = String(candidate.updated_at || candidate.created_at || '');
        if (candidateTs > existingTs) {
          winner = candidate;
          loser = existing;
        }
      }
      byUsername.set(cleanUsername, winner);
      const list = dupIdsByUsername.get(cleanUsername) || [];
      if (loser.id && loser.id !== cleanUsername && !list.includes(loser.id)) {
        list.push(loser.id);
      }
      dupIdsByUsername.set(cleanUsername, list);
    });

    const remoteUsers: CloudUserRecord[] = Array.from(byUsername.values()).map((u) => {
      const dups = dupIdsByUsername.get(u.username);
      return dups && dups.length > 0 ? { ...u, duplicateDocIds: dups } : u;
    });

    saveLocalUsersCache(remoteUsers);
    return { success: true, data: remoteUsers };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - getCloudUsers]:', err);
    return {
      success: true,
      data: getLocalUsersCache(),
      error: `Modo local activo (${err?.message || 'Sin conexión'})`,
    };
  }
}

export async function saveCloudUser(
  user: CloudUserRecord,
  options?: { createOnly?: boolean }
): Promise<{ success: boolean; error?: string }> {
  try {
    const rawRole = String(user.role || 'pm').trim().toLowerCase();
    const normalizedRole = (rawRole === 'administrador' ? 'admin' : rawRole) as CloudUserRecord['role'];
    const cleanUser: CloudUserRecord = {
      ...user,
      username: user.username.trim().toLowerCase(),
      role: normalizedRole,
      updated_at: new Date().toISOString(),
    };

    if (!cleanUser.username) {
      return { success: false, error: 'Nombre de usuario inválido.' };
    }

    const localList = getLocalUsersCache();
    if (
      options?.createOnly &&
      localList.some((u) => String(u.username || '').trim().toLowerCase() === cleanUser.username)
    ) {
      return {
        success: false,
        error: `El usuario '@${cleanUser.username}' ya existe en el sistema.`,
      };
    }

    if (isAppOffline()) {
      return {
        success: false,
        error: 'Se requiere conexión Online para crear o modificar usuarios RBAC.',
      };
    }

    // 1. Update Cloud DB (verificar duplicado si createOnly)
    await ensureFirebaseAuthSession().catch(() => false);
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      const userDocRef = doc(db, USERS_COLLECTION, cleanUser.username);
      const existingSnap = await withTimeout(getDoc(userDocRef), 2500).catch(() => null);
      if (options?.createOnly && existingSnap?.exists()) {
        return {
          success: false,
          error: `El usuario '@${cleanUser.username}' ya existe en el sistema. Usa Editar para modificarlo.`,
        };
      }
      const payloadToWrite: Record<string, any> = { ...cleanUser };
      if (existingSnap?.exists()) {
        // Nunca sobrescribir created_at en updates si difiere o no viene definido
        if (!user.created_at) {
          delete payloadToWrite.created_at;
        }
      } else if (!payloadToWrite.created_at) {
        payloadToWrite.created_at = new Date().toISOString();
      }
      await withTimeout(setDoc(userDocRef, sanitizeForFirestore(payloadToWrite), { merge: true }), 2500);
    }

    // 2. Update local cache after existence check & cloud write succeed
    const filtered = localList.filter((u) => u.username.toLowerCase() !== cleanUser.username);
    const updatedLocal = [cleanUser, ...filtered];
    saveLocalUsersCache(updatedLocal);

    return { success: true };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - saveCloudUser]:', err);
    return { success: false, error: err?.message || 'Error guardando usuario' };
  }
}

export async function purgeDuplicateCloudUserDoc(
  duplicateDocId: string,
  canonicalUsername: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const cleanDocId = String(duplicateDocId || '').trim();
    const cleanUser = String(canonicalUsername || '').trim().toLowerCase();
    if (!cleanDocId || !cleanUser || cleanDocId === cleanUser) {
      return {
        success: false,
        error: 'Solo se permite eliminar documentos duplicados cuyo ID sea distinto al usuario canónico.',
      };
    }
    if (isAppOffline()) {
      return { success: false, error: 'Se requiere conexión Online para limpiar usuarios duplicados.' };
    }
    await ensureFirebaseAuthSession().catch(() => false);
    const { db, isReady } = getFirestoreInstance();
    if (!isReady || !db) {
      return { success: false, error: 'Servicio Cloud DB no disponible.' };
    }
    await withTimeout(deleteDoc(doc(db, USERS_COLLECTION, cleanDocId)), 4000);
    return { success: true };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - purgeDuplicateCloudUserDoc]:', err);
    return { success: false, error: err?.message || 'Error eliminando documento duplicado.' };
  }
}

export async function deleteCloudUser(
  username: string
): Promise<{ success: boolean; error?: string }> {
  const previousUsers = getLocalUsersCache();
  try {
    if (isAppOffline()) {
      return { success: false, error: 'Se requiere conexión activa para desactivar una cuenta de usuario.' };
    }
    const clean = username.trim().toLowerCase();
    await ensureFirebaseAuthSession().catch(() => false);
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      // Las reglas de Firestore prohíben borrado físico de users (`allow delete: if false;`),
      // por lo que la baja en la nube desactiva la cuenta de forma consistente.
      const userDocRef = doc(db, USERS_COLLECTION, clean);
      await withTimeout(
        updateDoc(userDocRef, {
          is_active: 0,
          updated_at: new Date().toISOString(),
        }),
        4000
      );
    }
    const localList = previousUsers.filter((u) => u.username.toLowerCase() !== clean);
    saveLocalUsersCache(localList);

    return { success: true };
  } catch (err: any) {
    saveLocalUsersCache(previousUsers);
    console.warn('[Firestore Cloud Warning - deleteCloudUser]:', err);
    return { success: false, error: err?.message || 'Error eliminando usuario' };
  }
}

// ----------------------------------------------------------------------------
// 4. SHARED SKU OVERRIDES & COMMUNITY RULES (CLOUD & LOCAL SYNC)
