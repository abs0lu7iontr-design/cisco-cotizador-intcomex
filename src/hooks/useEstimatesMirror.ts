// ============================================================================
// CISCO AUTOMATED v2.1 - REACT 19 CONCURRENT EXTERNAL STORE FOR ESTIMATES MIRROR
// Multi-Tier Redundant Local Vault with Self-Healing, Zero Tearing & Race Protection
// ============================================================================

import { useSyncExternalStore } from 'react';
import { type CloudEstimateRecord, deduplicateAccessRequests } from '../modules/cloud/types';
import { normalizeIsoTimestamp, compareDatesUnknownLast } from '../utils/dateUtils';
import { formatShortUserFirstName } from '../utils/userNameUtils';
import {
  getActiveProjectScopeKey,
  getScopedStorageKey,
  isDefaultFirebaseProject,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  removeProjectScopedStorage,
} from '../modules/cloud/firebaseConfig';
import {
  getCollectionRecordsSync,
  putCollectionRecordsBatch,
  hydrateAndMigrateCollection,
} from '../modules/storage/indexedDbCollectionStore';
import { idbGet, readIndexedDbBackup, STORES } from '../core/storage/indexedDbStorage';
import { ESTIMATES_HISTORY_BACKUP_KEY } from '../core/storage/modernStorageEngine';
import { hasCompleteEstimateDetail } from '../modules/cloud/estimateDetailBlocks';
import { getStorageActor } from '../core/storage/storageActor';
import { getActiveEdgeSessionUser } from '../modules/security/edgeSessionService';
import { useQuoterActiveStore } from '../core/stores/quoterActiveStore';
import { canUserAccessEstimate } from '../utils/accessControl';

// ----------------------------------------------------------------------------
// Redundant Multi-Tier Storage Keys ("Blindaje de Persistencia Local")
// ----------------------------------------------------------------------------
export const LOCAL_ESTIMATES_PRIMARY_KEY = 'cisco_cloud_estimates_cache_v2';
export const LOCAL_ESTIMATES_VAULT_KEY = 'cisco_estimates_permanent_vault_v1';
export const LOCAL_ESTIMATES_MIRROR_KEY = 'cisco_cloud_estimates_local_mirror_v1';
export const LOCAL_ESTIMATES_LEGACY_KEY = 'cisco_estimates_history_v2';
export const LOCAL_ESTIMATES_DELETED_KEY = 'cisco_estimates_deleted_ids_v1';
export const LOCAL_MIRROR_SYNC_TS_KEY = 'cisco_cloud_estimates_mirror_sync_ts';

export function estimateMirrorScope(projectId = getActiveProjectScopeKey(), actor = getStorageActor()): string {
  if (/__estimate_(?:no_session|user_[a-f0-9]+)$/.test(projectId)) return projectId;
  if (!actor) return typeof window === 'undefined' ? projectId : `${projectId}__estimate_no_session`;
  const identity = Array.from(new TextEncoder().encode(actor), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${projectId}__estimate_user_${identity}`;
}

export function getDeletedEstimateIds(projectId?: string): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = readProjectScopedStorage(LOCAL_ESTIMATES_DELETED_KEY, estimateMirrorScope(projectId));
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedEstimateId(idOrEstimateId: string, projectId?: string): void {
  try {
    if (typeof localStorage === 'undefined' || !idOrEstimateId) return;
    const current = getDeletedEstimateIds(projectId);
    const clean = idOrEstimateId.trim();
    current.add(clean);
    current.add(clean.toUpperCase());
    writeProjectScopedStorage(
      LOCAL_ESTIMATES_DELETED_KEY,
      JSON.stringify(Array.from(current)),
      estimateMirrorScope(projectId)
    );
  } catch {}
}

let cachedHash: string | null = null;
let cachedSnapshot: CloudEstimateRecord[] = [];
export function resetEstimateMirrorForAccountChange(): void {
  cachedHash = null;
  cachedSnapshot = [];
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cisco-estimates-mirror-updated'));
    if (getStorageActor()) {
      void hydrateEstimatesMirrorFromIdb().catch(() => {});
    }
  }
}

function accountEstimateRecords(records: CloudEstimateRecord[]): CloudEstimateRecord[] {
  const username = getStorageActor();
  return records.filter((record) => {
    if (!username) return typeof window === 'undefined';
    if (record.isLocalOnly || record.storageScope === 'local_only' || record.privacyLevel === 'local_only') {
      return record.creator?.username?.toLowerCase() === username;
    }
    const edgeUser = getActiveEdgeSessionUser();
    const localSession = useQuoterActiveStore.getState().currentUser;
    const effectiveRole =
      edgeUser?.username === username
        ? edgeUser.role
        : localSession?.username?.trim().toLowerCase() === username && localSession.role
          ? localSession.role
          : 'standard';
    return canUserAccessEstimate({ ...record, isRestricted: true }, { username, role: effectiveRole });
  });
}
let lastMirrorStorageWarning: string | null = null;

export function getLastEstimatesMirrorWarning(): string | null {
  return lastMirrorStorageWarning;
}

/**
 * Deduplicates and merges multiple estimate arrays by Estimate ID, Deal ID, or document ID.
 * Prefers records that have more metadata or newer update timestamps.
 */
export function mergeAndDeduplicateEstimates(records: CloudEstimateRecord[]): CloudEstimateRecord[] {
  const map = new Map<string, CloudEstimateRecord>();
  const deletedIds = getDeletedEstimateIds();

  for (const r of records) {
    if (!r || typeof r !== 'object') continue;

    const estId = String(r.estimateId || '').trim();
    const dealId = String(r.dealId || '').trim();
    const fName = String(r.originalFileName || '').trim();
    const docId = String(r.id || '').trim();

    // Skip tombstoned (deleted) records to prevent unwanted resurrection
    if (
      (docId && (deletedIds.has(docId) || deletedIds.has(docId.toUpperCase()))) ||
      (estId && estId.toUpperCase() !== 'NA' && (deletedIds.has(estId) || deletedIds.has(estId.toUpperCase())))
    ) {
      continue;
    }

    // Skip sample / demo placeholders
    if (
      estId === '011682708571Z' ||
      estId === '011682994012A' ||
      fName === 'Intcomex_BancoDeChile_Estimate_2026.xlsx' ||
      fName === 'Logicalis_Cencosud_Switching_CCW.xlsx'
    ) {
      continue;
    }

    const key =
      estId && estId.toUpperCase() !== 'NA'
        ? `EST:${estId.toUpperCase()}`
        : docId.startsWith('est_')
        ? `DOC:${docId}`
        : dealId && dealId.toUpperCase() !== 'NA'
        ? `DEAL:${dealId.toUpperCase()}_${fName.toLowerCase()}`
        : `FILE:${fName.toLowerCase()}`;

    const existing = map.get(key);
    const normalizedCreatedAt = normalizeIsoTimestamp(r.createdAt);
    const normalizedUpdatedAt = normalizeIsoTimestamp(r.updatedAt || r.createdAt);

    const cleanRecord: CloudEstimateRecord = {
      ...r,
      createdAt: normalizedCreatedAt,
      updatedAt: normalizedUpdatedAt,
      isRestricted: Boolean(r.isRestricted),
      allowedUsers: Array.from(new Set(Array.isArray(r.allowedUsers) ? r.allowedUsers : [])),
      accessRequests: deduplicateAccessRequests(r.accessRequests),
    };

    if (!existing) {
      map.set(key, cleanRecord);
    } else {
      // Merge: prefer one with items array or newer update time
      const existingTime = existing.updatedAt || existing.createdAt || '';
      const candidateTime = cleanRecord.updatedAt || cleanRecord.createdAt || '';
      const candidateHasItems = (cleanRecord.items?.length || 0) > 0;
      const existingHasItems = (existing.items?.length || 0) > 0;

      const currentAccess = candidateTime > existingTime ? cleanRecord : existing;

      const mergedRequests = deduplicateAccessRequests([
        ...(existing.accessRequests || []),
        ...(cleanRecord.accessRequests || []),
      ]);

      const winner =
        candidateHasItems && !existingHasItems
          ? cleanRecord
          : !candidateHasItems && existingHasItems
          ? existing
          : candidateTime > existingTime
          ? cleanRecord
          : existing;

      map.set(key, {
        ...winner,
        id: existing.id?.startsWith('est_') ? existing.id : winner.id,
        isRestricted: Boolean(currentAccess.isRestricted),
        allowedUsers: currentAccess.allowedUsers,
        accessRequests: mergedRequests,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = compareDatesUnknownLast(a.createdAt, b.createdAt, 'desc');
    if (dateCmp !== 0) return dateCmp;
    const idA = String(a.id || a.estimateId || '');
    const idB = String(b.id || b.estimateId || '');
    return idB.localeCompare(idA);
  });
}

function buildIdbRecordsFingerprint(records: CloudEstimateRecord[]): string {
  if (!records || records.length === 0) return '0';
  let sumTs = 0;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const marker = String(r.updatedAt || r.createdAt || r.activeVersionTag || '');
    sumTs = (sumTs * 31 + marker.length + (r.activeVersion || 0) + (r.currentAmount || 0)) | 0;
  }
  return `${records.length}:${sumTs}`;
}

function buildMirrorFingerprint(
  scopeKey: string,
  idbFingerprint: string,
  rawPrimary: string,
  rawVault: string,
  rawMirror: string,
  rawLegacy: string
): string {
  return `${scopeKey}:::${idbFingerprint}:::${rawPrimary.length}:::${rawVault.length}:::${rawMirror.length}:::${rawLegacy.length}:::${rawPrimary.slice(0, 32)}:::${rawPrimary.slice(-32)}`;
}

/**
 * Returns instantaneous local snapshot. Reads across IndexedDB collection store and redundant vaults,
 * self-heals any missing keys, and ensures referential equality when data is unchanged.
 */
export function getEstimatesMirrorSnapshot(): CloudEstimateRecord[] {
  try {
    const scopeKey = estimateMirrorScope();
    const idbRecords = getCollectionRecordsSync<CloudEstimateRecord>('estimates', scopeKey);

    const idbFingerprint = buildIdbRecordsFingerprint(idbRecords);

    if (typeof localStorage === 'undefined') {
      const noLsFingerprint = `${scopeKey}:::no_ls:::${idbFingerprint}`;
      if (cachedHash === noLsFingerprint) {
        return cachedSnapshot;
      }
      if (idbRecords.length > 0) {
        cachedSnapshot = accountEstimateRecords(mergeAndDeduplicateEstimates(idbRecords));
        cachedHash = noLsFingerprint;
      }
      return cachedSnapshot;
    }

    // Read from all tiers of project-scoped redundant local storage
    const rawPrimary = readProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, scopeKey) || '';
    const rawVault = readProjectScopedStorage(LOCAL_ESTIMATES_VAULT_KEY, scopeKey) || '';
    const rawMirror = readProjectScopedStorage(LOCAL_ESTIMATES_MIRROR_KEY, scopeKey) || '';
    const rawLegacy = readProjectScopedStorage(LOCAL_ESTIMATES_LEGACY_KEY, scopeKey) || '';

    // Fast path: O(1) fingerprint check prevents creating 10-20 MB strings on every render pass
    const currentFingerprint = buildMirrorFingerprint(
      scopeKey,
      idbFingerprint,
      rawPrimary,
      rawVault,
      rawMirror,
      rawLegacy
    );
    if (cachedHash !== null && currentFingerprint === cachedHash) {
      return cachedSnapshot;
    }

    const primaryList: CloudEstimateRecord[] = rawPrimary ? JSON.parse(rawPrimary) : [];
    const vaultList: CloudEstimateRecord[] = rawVault ? JSON.parse(rawVault) : [];
    const mirrorList: CloudEstimateRecord[] = rawMirror ? JSON.parse(rawMirror) : [];

    // Also inspect legacy quoter history
    let legacyList: any[] = [];
    try {
      if (rawLegacy) {
        legacyList = JSON.parse(rawLegacy);
      }
    } catch {}

    const legacyMapped: CloudEstimateRecord[] = legacyList
      .filter((leg) => leg && typeof leg === 'object')
      .map((leg) => {
        const estId = String(leg.estimate_id_cisco || '').trim();
        const fName = String(leg.original_filename || '').trim();
        const createdAt = normalizeIsoTimestamp(leg.created_at);
        return {
          id: `est_${(estId || fName || Date.now().toString()).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`,
          dealId: String(leg.deal_id || 'NA'),
          estimateId: estId || 'NA',
          partnerName: String(leg.partner_name || 'Intcomex Partner'),
          clientFinalName: String(leg.client_final_name || 'Cliente Final'),
          originalFileName: fName || `${estId || 'Estimate'}.xlsx`,
          createdAt,
          creator: {
            username: String(leg.username || 'mskill'),
            fullName: formatShortUserFirstName(String(leg.username || 'Mauricio')),
            role: 'pm',
          },
          financialSummary: {
            totalNetCisco: Number(leg.net_cisco_total) || 0,
            totalCotizadoIntcomex: Number(leg.total_cotizado_intcomex) || 0,
            gananciaIntcomexUsd: Number(leg.ganancia_intcomex_usd) || 0,
            margenPct: 5.0,
            currency: 'USD',
            params: { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 },
          },
          headerInfo: {
            customerName: String(leg.client_final_name || 'Cliente Final'),
            companyName: String(leg.partner_name || 'Intcomex Partner'),
            address: '',
            city: 'Santiago',
            country: 'Chile',
            phone: '',
            estimateId: estId || 'NA',
            dealId: String(leg.deal_id || 'NA'),
            priceList: 'Global Price List',
            date: createdAt.slice(0, 10),
          },
          itemsCount: Number(leg.items_count) || 0,
          items: [],
          customOverrideMap: {},
          isRestricted: false,
          syncedToCloud: false,
        };
      });

    // Merge all available tiers (including full-item records from IndexedDB collection store)
    const merged = mergeAndDeduplicateEstimates([
      ...idbRecords,
      ...primaryList,
      ...vaultList,
      ...mirrorList,
      ...legacyMapped,
    ]);

    cachedHash = currentFingerprint;
    cachedSnapshot = accountEstimateRecords(merged);
    return cachedSnapshot;
  } catch {
    return cachedSnapshot;
  }
}

/**
 * Self-healing routine for redundant local storage tiers.
 * Safely invoked outside React render lifecycle to prevent infinite render loops.
 */
export function healEstimatesMirrorVaults(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const scopeKey = estimateMirrorScope();
    const rawPrimary = readProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, scopeKey) || '';
    const rawVault = readProjectScopedStorage(LOCAL_ESTIMATES_VAULT_KEY, scopeKey) || '';
    const rawMirror = readProjectScopedStorage(LOCAL_ESTIMATES_MIRROR_KEY, scopeKey) || '';

    const best = [rawPrimary, rawVault, rawMirror].reduce(
      (max, cur) => (cur.length > max.length ? cur : max),
      ''
    );
    if (!best || best.length <= 2) return;

    // Si el payload es grande (> 30 KB), purgar las copias duplicadas de LocalStorage
    // porque el dataset completo ya se preserva en el store de IndexedDB
    if (best.length > 30_000) {
      try {
        removeProjectScopedStorage(LOCAL_ESTIMATES_VAULT_KEY, scopeKey);
        removeProjectScopedStorage(LOCAL_ESTIMATES_MIRROR_KEY, scopeKey);
      } catch {}
      return;
    }

    if (!rawPrimary || rawPrimary.length < best.length) {
      try {
        writeProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, best, scopeKey);
      } catch {}
    }
    if (!rawVault || rawVault.length < best.length) {
      try {
        writeProjectScopedStorage(LOCAL_ESTIMATES_VAULT_KEY, best, scopeKey);
      } catch {}
    }
    if (!rawMirror || rawMirror.length < best.length) {
      try {
        writeProjectScopedStorage(LOCAL_ESTIMATES_MIRROR_KEY, best, scopeKey);
      } catch {}
    }
  } catch {}
}

const SERVER_SNAPSHOT: CloudEstimateRecord[] = [];
function getServerSnapshot(): CloudEstimateRecord[] {
  return SERVER_SNAPSHOT;
}

/**
 * Saves a list of CloudEstimateRecords to the IndexedDB per-record collection store (Item 11)
 * and project-scoped local storage tiers (Item 15), notifying active components with zero UI tearing.
 */
export function saveEstimatesMirrorSnapshot(
  list: CloudEstimateRecord[],
  markSyncedNow: boolean = false
): void {
  try {
    const scopeKey = estimateMirrorScope();
    const cleanList = accountEstimateRecords(mergeAndDeduplicateEstimates(list));

    // 1. Persist individual records into IndexedDB collection store (handles large line item payloads)
    const idbEntries = cleanList.map((rec, idx) => ({
      id: String(rec.id || rec.estimateId || `est_${idx}`),
      record: rec,
    }));
    putCollectionRecordsBatch('estimates', idbEntries, {
      projectScope: scopeKey,
      replaceAllInScope: true,
    }).catch(() => {});

    if (typeof localStorage === 'undefined') {
      cachedSnapshot = accountEstimateRecords(cleanList);
      return;
    }

    const serialized = JSON.stringify(cleanList);
    // Preserva LocalStorage ultra-ligero (<= 30 KB o máx. 15 cabeceras) mientras el historial completo vive en SQLite + IndexedDB (Tier 1)
    let payloadForLocalStorage = serialized;
    if (serialized.length > 30_000) {
      const compactList = cleanList.map((rec) => ({
        ...rec,
        items: [],
      }));
      const compactSerialized = JSON.stringify(compactList);
      payloadForLocalStorage =
        compactSerialized.length > 30_000
          ? JSON.stringify(compactList.slice(0, 15))
          : compactSerialized;
      lastMirrorStorageWarning =
        'Colección grande detectada: líneas completas almacenadas en IndexedDB/SQLite y cabeceras compactas en localStorage.';
    } else {
      lastMirrorStorageWarning = null;
    }

    try {
      if (payloadForLocalStorage.length <= 45_000) {
        writeProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, payloadForLocalStorage, scopeKey);
      } else {
        removeProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, scopeKey);
      }
      removeProjectScopedStorage(LOCAL_ESTIMATES_VAULT_KEY, scopeKey);
      removeProjectScopedStorage(LOCAL_ESTIMATES_LEGACY_KEY, scopeKey);
    } catch (quotaErr: any) {
      removeProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, scopeKey);
      lastMirrorStorageWarning = `QuotaExceededError en localStorage (${quotaErr?.message || 'cuota llena'}): respaldado en IndexedDB.`;
    }

    if (markSyncedNow) {
      const nowIso = new Date().toISOString();
      writeProjectScopedStorage(LOCAL_MIRROR_SYNC_TS_KEY, nowIso, scopeKey);
    }

    cachedSnapshot = accountEstimateRecords(cleanList);
    const postPrimary = readProjectScopedStorage(LOCAL_ESTIMATES_PRIMARY_KEY, scopeKey) || payloadForLocalStorage;
    const postVault = readProjectScopedStorage(LOCAL_ESTIMATES_VAULT_KEY, scopeKey) || '';
    const postMirror = readProjectScopedStorage(LOCAL_ESTIMATES_MIRROR_KEY, scopeKey) || '';
    const postLegacy = readProjectScopedStorage(LOCAL_ESTIMATES_LEGACY_KEY, scopeKey) || '';
    cachedHash = buildMirrorFingerprint(
      scopeKey,
      buildIdbRecordsFingerprint(cleanList),
      postPrimary,
      postVault,
      postMirror,
      postLegacy
    );

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cisco-estimates-mirror-updated'));
    }
  } catch (err: any) {
    lastMirrorStorageWarning = err?.message || 'Error guardando espejo de cotizaciones';
  }
}

const hydratedScopes = new Set<string>();
const hydratingPromises = new Map<string, Promise<void>>();

/**
 * Hidrata de forma idempotente `CiscoAppCollectionsDB.estimates` desde IndexedDB
 * (incluyendo respaldo `cisco_estimates_full_history_backup` de modernStorageEngine)
 * para conservar todos los `items` y el historial >15 registros en recargas offline.
 */
export async function hydrateEstimatesMirrorFromIdb(projectId?: string): Promise<void> {
  const projectScope = projectId || getActiveProjectScopeKey();
  const actor = getStorageActor();
  const scopeKey = estimateMirrorScope(projectScope, actor);
  if (hydratedScopes.has(scopeKey)) return;
  const existing = hydratingPromises.get(scopeKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const scopedBackup = await readIndexedDbBackup<CloudEstimateRecord[]>(
        getScopedStorageKey(ESTIMATES_HISTORY_BACKUP_KEY, scopeKey, true)
      );
      const defaultBackup = isDefaultFirebaseProject(scopeKey)
        ? await readIndexedDbBackup<CloudEstimateRecord[]>(ESTIMATES_HISTORY_BACKUP_KEY)
          ?? await idbGet<CloudEstimateRecord[]>(STORES.KEYVAL, ESTIMATES_HISTORY_BACKUP_KEY).catch(() => null)
        : null;
      const backup = [...(defaultBackup ?? []), ...(scopedBackup ?? [])];

      const res = await hydrateAndMigrateCollection<CloudEstimateRecord>(
        'estimates',
        [
          LOCAL_ESTIMATES_PRIMARY_KEY,
          LOCAL_ESTIMATES_VAULT_KEY,
          LOCAL_ESTIMATES_MIRROR_KEY,
          LOCAL_ESTIMATES_LEGACY_KEY,
        ],
        (r) => String(r?.id || r?.estimateId || '').trim(),
        scopeKey
      );

      // Import historical records only for their original owner. Other legacy records stay preserved for supervised recovery.
      if (actor && scopeKey === estimateMirrorScope()) {
        const legacy = await hydrateAndMigrateCollection<CloudEstimateRecord>('estimates',
          [LOCAL_ESTIMATES_PRIMARY_KEY, LOCAL_ESTIMATES_VAULT_KEY, LOCAL_ESTIMATES_MIRROR_KEY],
          (r) => String(r?.id || r?.estimateId || '').trim(), projectScope);
        const own = (record: CloudEstimateRecord) => record.creator?.username?.trim().toLowerCase() === actor;
        const oldBackup = await readIndexedDbBackup<CloudEstimateRecord[]>(getScopedStorageKey(ESTIMATES_HISTORY_BACKUP_KEY, projectScope, true));
        const oldDefaultBackup = isDefaultFirebaseProject(projectScope)
          ? await readIndexedDbBackup<CloudEstimateRecord[]>(ESTIMATES_HISTORY_BACKUP_KEY)
            ?? await idbGet<CloudEstimateRecord[]>(STORES.KEYVAL, ESTIMATES_HISTORY_BACKUP_KEY).catch(() => null)
          : null;
        const oldTombstones = new Set<string>();
        try {
          for (const id of JSON.parse(readProjectScopedStorage(LOCAL_ESTIMATES_DELETED_KEY, projectScope) || '[]')) oldTombstones.add(id);
        } catch {}
        backup.push(...[...legacy.records, ...(oldBackup ?? []), ...(oldDefaultBackup ?? [])].filter((record) =>
          own(record) && !oldTombstones.has(String(record.id || '').toUpperCase()) &&
          !oldTombstones.has(String(record.estimateId || '').toUpperCase())));
      }
      if (backup.length > 0 && scopeKey === estimateMirrorScope()) {
        const deletedIds = getDeletedEstimateIds(projectScope);
        const latest = new Map(res.records.map((record) => [String(record.id || record.estimateId), record]));
        const recovered = new Map<string, CloudEstimateRecord>();
        for (const record of backup) {
          const id = String(record.id || record.estimateId || '').trim();
          const current = latest.get(id);
          const sameVersion = current && (
            current.activeVersionTag === record.activeVersionTag &&
            current.activeVersion === record.activeVersion &&
            !current.detailManifest && !record.detailManifest &&
            current.lastOperationId === record.lastOperationId &&
            current.updatedAt === record.updatedAt &&
            hasCompleteEstimateDetail({ items: record.items, itemsCount: current.itemsCount })
          );
          if (id && (!current || (sameVersion && !current.items?.length))) {
            recovered.set(id, current ? { ...record, ...current, items: record.items } : record);
          }
        }
        const entries = [...recovered.values()]
          .filter((r) => {
            const id = String(r?.id || '').trim();
            const eid = String(r?.estimateId || '').trim();
            return (
              Boolean(id || eid) &&
              !deletedIds.has(id) &&
              !deletedIds.has(eid.toUpperCase()) &&
              isValidProcessedEstimateRecord(r)
            );
          })
          .map((r) => ({ id: String(r.id || r.estimateId), record: r }));
        if (entries.length > 0) {
          await putCollectionRecordsBatch('estimates', entries, {
            projectScope: scopeKey,
            replaceAllInScope: false,
          });
        }
      }

      hydratedScopes.add(scopeKey);
      cachedHash = null;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cisco-estimates-mirror-updated'));
      }
    } catch {
      // Silencioso en entornos sin IndexedDB
    } finally {
      hydratingPromises.delete(scopeKey);
    }
  })();

  hydratingPromises.set(scopeKey, task);
  return task;
}

/**
 * Subscribes to local mirror updates dispatched within the app window,
 * project switches, or across browser tabs via 'storage' events.
 */
export function subscribeEstimatesMirror(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  hydrateEstimatesMirrorFromIdb().catch(() => {});

  const handler = () => {
    cachedHash = null; // force re-evaluation on next getSnapshot call
    onStoreChange();
  };

  const projectSwitchHandler = () => {
    cachedHash = null;
    hydrateEstimatesMirrorFromIdb().catch(() => {});
    onStoreChange();
  };

  window.addEventListener('cisco-estimates-mirror-updated', handler);
  window.addEventListener('cisco-firebase-project-switched', projectSwitchHandler);
  window.addEventListener('storage', handler);

  return () => {
    window.removeEventListener('cisco-estimates-mirror-updated', handler);
    window.removeEventListener('cisco-firebase-project-switched', projectSwitchHandler);
    window.removeEventListener('storage', handler);
  };
}

/**
 * Validates that a mirror estimate record represents a real processed estimate
 * (not an archived/pending-delete entry, staging doc, or corrupt 0-item/$0 stub).
 */
export function isValidProcessedEstimateRecord(
  est: Partial<CloudEstimateRecord> | null | undefined
): boolean {
  if (!est || typeof est !== 'object') return false;
  if (est.lifecycleState === 'ARCHIVED' || est.lifecycleState === 'PENDING_DELETE') return false;
  if ((est as { detailStaging?: boolean }).detailStaging) return false;

  const itemsCount = Number(est.itemsCount || est.items?.length) || 0;
  const rev = Number(est.currentAmount ?? est.financialSummary?.totalCotizadoIntcomex) || 0;
  const net = Number(est.baselineV0Amount ?? est.financialSummary?.totalNetCisco) || 0;
  return itemsCount > 0 || rev > 0 || net > 0;
}

/**
 * React 19 Concurrent Hook to read Cloud Estimates Mirror instantly (0ms)
 * with automatic reactive synchronization upon changes.
 */
export function useEstimatesMirror(): CloudEstimateRecord[] {
  return useSyncExternalStore(
    subscribeEstimatesMirror,
    getEstimatesMirrorSnapshot,
    getServerSnapshot
  );
}

/**
 * Returns ISO timestamp of the last successful mirror sync with Firebase.
 */
export function getMirrorLastSyncTimestamp(projectId?: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return readProjectScopedStorage(LOCAL_MIRROR_SYNC_TS_KEY, estimateMirrorScope(projectId));
  } catch {
    return null;
  }
}

/**
 * Direct accessor to the local estimates cache
 */
export const getLocalEstimatesCache = getEstimatesMirrorSnapshot;


