// ============================================================================
// CISCO AUTOMATED v2.1 - MASTER DATABASE BACKUP & DISASTER RECOVERY MANAGER
// Blindaje y Protección Integral contra Pérdida de Datos en Todas las Bases de Datos
// Soporta restauración completa (incluidos users y fastTrackMetadata), reporte
// verificable por colección (restoredLocally, synced, pending, failed) y reintentos
// ============================================================================

import { estimateMirrorScope, getDeletedEstimateIds, getEstimatesMirrorSnapshot, hydrateEstimatesMirrorFromIdb, saveEstimatesMirrorSnapshot } from '../../hooks/useEstimatesMirror';
import {
  saveLocalSharedSkuCache,
  saveCloudUser,
  getLocalUsersCache,
  saveLocalUsersCache,
  getLocalDsvCache,
  getDeletedDsvIds,
  saveLocalDsvCache,
  hydrateDsvCacheFromIndexedDb,
  sanitizeForFirestore,
  sanitizeEstimateVersionPayloadForFirestore,
  loadEstimateVersionDetail,
  getLocalEstimateVersionsVault,
  hydrateEstimateVersionsVaultFromIdb,
  putLocalEstimateVersionDetail,
  saveEstimateToCloud,
} from './firestoreService';
import { hasCompleteEstimateDetail } from './estimateDetailBlocks';
import type { CloudEstimateRecord, EstimateVersionDetail } from './types';
import { getLocalBoTrackingCache, saveLocalBoTrackingCache, saveBoTracking } from '../bo/boTrackingService';
import { getLocalDealRemindersCache, saveLocalDealRemindersCache, saveDealReminder } from '../bo/dealReminderService';
import { getLocalProfilesCache, saveLocalProfilesCache, saveParamProfile } from './partnerParamsService';
import { getLocalBoSkuCache, saveLocalBoSkuCache, batchSaveBoSkuMappings } from '../bo/boSkuCatalogService';
import {
  LOCAL_STORAGE_PARTNERS_KEY,
  LOCAL_STORAGE_PARTNERS_VAULT_KEY,
  loadPartnersFromStorage,
  persistPartnersToStorage,
  hydratePartnersFromIndexedDb,
} from '../../hooks/usePartnerDatabase';
import { captureProjectContext, getActiveProjectScopeKey, getFirestoreInstance, isProjectContextCurrent } from './firebaseConfig';
import { doc, getDocFromServer, recordCommercialFileEvent, setDoc } from './edgeFirestoreClient';
import { getActiveEdgeSessionUser } from '../security/edgeSessionService';
import { getStorageActor } from '../../core/storage/storageActor';
import { openBackupEnvelope, sealBackupEnvelope } from './backupEnvelope';
import { estimateRevision, writeFirestoreEstimateBlocks } from './firestoreEstimateBlocks';
import { downloadBlobSafe } from '../../utils/downloadHelper';
import { APP_VERSION } from '../../core/appVersion';
import { idbSet, idbGet, STORES } from '../../core/storage/indexedDbStorage';

export type BackupCollectionName =
  | 'estimates'
  | 'boOrders'
  | 'dealReminders'
  | 'dsvRecords'
  | 'sharedSkuRules'
  | 'partnerProfiles'
  | 'partnersXcl'
  | 'boSkuCatalog'
  | 'users'
  | 'fastTrackMetadata';

export interface CollectionRestoreSummary {
  collection: BackupCollectionName;
  restoredLocally: number;
  synced: number;
  pending: number;
  failed: number;
  scopeNote?: string;
  errors?: string[];
}

export interface FastTrackMetadataSnapshot {
  enabled?: string | null;
  filename?: string | null;
  lastUpdated?: string | null;
  validUntil?: string | null;
  validFrom?: string | null;
  promoCode?: string | null;
  promoTitle?: string | null;
}

export interface CiscoDatabaseMasterBackup {
  version: string;
  timestamp: string;
  generatedBy: string;
  fastTrackScope?: 'metadata_only';
  stats: {
    estimatesCount: number;
    boOrdersCount: number;
    dealRemindersCount: number;
    dsvCount: number;
    sharedSkuRulesCount: number;
    partnerProfilesCount: number;
    partnersXclCount: number;
    boSkuCatalogCount: number;
    usersCount: number;
    fastTrackMetadataKeysCount?: number;
  };
  data: {
    estimates?: any[];
    estimateVersions?: Array<{ docId: string; detail: EstimateVersionDetail }>;
    boOrders?: any[];
    dealReminders?: any[];
    dsvRecords?: any[];
    sharedSkuRules?: any[];
    partnerProfiles?: Record<string, any>;
    partnersXcl?: any[];
    boSkuCatalog?: Record<string, string>;
    users?: any[];
    fastTrackMetadata?: FastTrackMetadataSnapshot;
  };
}

export type CloudSyncItemStatus = 'synced' | 'pending' | 'failed';

export interface CloudSyncCollectionAdapter {
  syncItem: (
    collectionName: BackupCollectionName,
    itemKey: string,
    payload: unknown
  ) => Promise<{ status: CloudSyncItemStatus; error?: string }>;
}

export interface RestoreBackupOptions {
  syncToCloud?: boolean;
  /** 'merge' (default) preserves existing records; 'replace' replaces local collections with the snapshot */
  mode?: 'merge' | 'replace';
  /** Optional custom adapter for cloud sync (used by tests or custom transports) */
  cloudSyncAdapter?: CloudSyncCollectionAdapter;
}

export interface RestoreMasterBackupResult {
  success: boolean;
  hasPartialFailures: boolean;
  hasPendingSync: boolean;
  message: string;
  fastTrackScope: 'metadata_only';
  fastTrackCatalogNotice: string;
  restoredStats: Record<string, number>;
  collectionResults: Record<BackupCollectionName, CollectionRestoreSummary>;
}

interface PendingSyncQueueItem {
  collection: BackupCollectionName;
  key: string;
  payload: unknown;
  queuedAt: string;
  lastError?: string;
}

const EMERGENCY_BACKUP_KEY = 'cisco_automated_emergency_vault_backup_v1';
const PENDING_BACKUP_SYNC_QUEUE_KEY = 'cisco_automated_backup_pending_sync_v1';

const FAST_TRACK_STORAGE_KEY_MAP: Record<keyof FastTrackMetadataSnapshot, string> = {
  enabled: 'cisco_fast_track_enabled',
  filename: 'cisco_fast_track_filename',
  lastUpdated: 'cisco_fast_track_last_updated',
  validUntil: 'cisco_fast_track_valid_until',
  validFrom: 'cisco_fast_track_valid_from',
  promoCode: 'cisco_fast_track_promo_code',
  promoTitle: 'cisco_fast_track_promo_title',
};

let inMemoryPendingQueue: PendingSyncQueueItem[] = [];

let inMemorySharedSkuSnapshot: any[] = [];

function getDsvLocalSnapshot(): any[] {
  return getLocalDsvCache();
}

function getPartnersXclSnapshot(): any[] {
  try {
    const loaded = loadPartnersFromStorage();
    if (Array.isArray(loaded) && loaded.length > 0) {
      return loaded;
    }
    if (typeof localStorage === 'undefined') return [];
    const raw =
      localStorage.getItem(LOCAL_STORAGE_PARTNERS_KEY) ||
      localStorage.getItem(LOCAL_STORAGE_PARTNERS_VAULT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getSharedSkuRulesSnapshot(): any[] {
  try {
    if (typeof localStorage === 'undefined') return inMemorySharedSkuSnapshot;
    const raw =
      localStorage.getItem('cisco_shared_sku_rules_cache_v2') ||
      localStorage.getItem('cisco_shared_sku_permanent_vault_v1');
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return inMemorySharedSkuSnapshot;
  } catch {
    return inMemorySharedSkuSnapshot;
  }
}

function getFastTrackMetadataSnapshot(): FastTrackMetadataSnapshot {
  try {
    if (typeof localStorage === 'undefined') return {};
    return {
      enabled: localStorage.getItem('cisco_fast_track_enabled'),
      filename: localStorage.getItem('cisco_fast_track_filename'),
      lastUpdated: localStorage.getItem('cisco_fast_track_last_updated'),
      validUntil: localStorage.getItem('cisco_fast_track_valid_until'),
      validFrom: localStorage.getItem('cisco_fast_track_valid_from'),
      promoCode: localStorage.getItem('cisco_fast_track_promo_code'),
      promoTitle: localStorage.getItem('cisco_fast_track_promo_title'),
    };
  } catch {
    return {};
  }
}

function countPopulatedFastTrackKeys(meta?: FastTrackMetadataSnapshot | null): number {
  if (!meta || typeof meta !== 'object') return 0;
  return Object.values(meta).filter((v) => v !== null && v !== undefined && String(v).trim() !== '').length;
}

export async function getPendingBackupSyncQueueAsync(): Promise<PendingSyncQueueItem[]> {
  const syncItems = getPendingBackupSyncQueue();
  if (syncItems.length > 0) return syncItems;
  try {
    const idbItems = await idbGet<PendingSyncQueueItem[]>(STORES.KEYVAL, PENDING_BACKUP_SYNC_QUEUE_KEY);
    if (Array.isArray(idbItems) && idbItems.length > 0) {
      inMemoryPendingQueue = idbItems;
      return idbItems;
    }
  } catch {
    // Non-fatal fallback
  }
  return [...inMemoryPendingQueue];
}

export function getPendingBackupSyncQueue(): PendingSyncQueueItem[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PENDING_BACKUP_SYNC_QUEUE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          inMemoryPendingQueue = parsed;
          return parsed;
        }
      }
    }
  } catch {
    // Fallback to in-memory queue
  }
  return [...inMemoryPendingQueue];
}

function savePendingBackupSyncQueue(items: PendingSyncQueueItem[]): void {
  // Deduplicate by collection + key
  const dedupMap = new Map<string, PendingSyncQueueItem>();
  for (const item of items) {
    dedupMap.set(`${item.collection}::${item.key}`, item);
  }
  const clean = Array.from(dedupMap.values());
  inMemoryPendingQueue = clean;
  idbSet(STORES.KEYVAL, PENDING_BACKUP_SYNC_QUEUE_KEY, clean).catch(() => {});
  try {
    if (typeof localStorage !== 'undefined') {
      const serialized = JSON.stringify(clean);
      if (serialized.length < 50_000) {
        localStorage.setItem(PENDING_BACKUP_SYNC_QUEUE_KEY, serialized);
      } else {
        localStorage.removeItem(PENDING_BACKUP_SYNC_QUEUE_KEY);
      }
    }
  } catch {
    // Ignore storage quota errors (durable copy persisted in SQLite/IndexedDB)
  }
}

/**
 * Default Firestore sync adapter for each collection.
 */
const defaultFirestoreSyncAdapter: CloudSyncCollectionAdapter = {
  async syncItem(collectionName, itemKey, payload): Promise<{ status: CloudSyncItemStatus; error?: string }> {
    const isBrowserOffline =
      typeof navigator !== 'undefined' && 'onLine' in navigator && navigator.onLine === false;
    if (isBrowserOffline) {
      return { status: 'pending', error: 'Dispositivo sin conexión (offline)' };
    }

    const { db, isReady } = getFirestoreInstance();
    if (!isReady || !db) {
      return { status: 'pending', error: 'Firestore no inicializado o en modo local' };
    }

    try {
      switch (collectionName) {
        case 'estimates': {
          const record = payload as CloudEstimateRecord;
          if (!hasCompleteEstimateDetail(record)) return { status: 'failed', error: 'El respaldo no contiene el detalle completo.' };
          const original = getLocalEstimateVersionsVault()[record.id || itemKey]?.v0_RAW;
          const existing = await getDocFromServer(doc(db, 'estimates', itemKey));
          if (existing.exists() && existing.data().lastOperationId !== record.lastOperationId) {
            return { status: 'failed', error: 'Existe una revisión distinta en Firestore. Se conservó la copia restaurada localmente.' };
          }
          const saved = await saveEstimateToCloud(record, {
            autoIncrementIfExisting: false,
            operationId: record.lastOperationId,
            expectedCloudRevision: estimateRevision(existing.data()),
            rawV0Snapshot: original && hasCompleteEstimateDetail(original)
              ? { items: original.items, totalNetCisco: original.netCiscoTotal, createdAt: original.createdAt }
              : undefined,
          });
          if (saved.success && saved.syncStatus === 'SYNCED' && saved.id) {
            const root = doc(db, 'estimates', saved.id);
            const rootSnapshot = await getDocFromServer(root);
            const cloud = rootSnapshot.data();
            if (cloud?.detailManifest) {
              const historical = getLocalEstimateVersionsVault()[record.id || itemKey] ?? {};
              for (const [tag, detail] of Object.entries(historical)) {
                if (tag === cloud.activeVersionTag || !hasCompleteEstimateDetail(detail)) continue;
                if (tag === 'v0' && (await getDocFromServer(doc(root, 'versions', 'v0_RAW'))).exists()) continue;
                const canonicalTag = tag === 'v0' ? 'v0_RAW' : tag;
                if ((await getDocFromServer(doc(root, 'versions', canonicalTag))).exists()) continue;
                const clean = sanitizeForFirestore({ ...detail, versionTag: canonicalTag });
                await writeFirestoreEstimateBlocks({
                  root, rootData: cloud, version: {
                    tag: canonicalTag, metadata: sanitizeEstimateVersionPayloadForFirestore(clean), detail: clean,
                  },
                  operationId: `restore:${saved.operationId}:${canonicalTag}`,
                  expected: estimateRevision(cloud), publish: false,
                });
              }
            }
          }
          return saved.success && saved.syncStatus === 'SYNCED'
            ? { status: 'synced' }
            : { status: saved.syncStatus === 'PENDING_SYNC' || saved.syncStatus === 'UNCERTAIN_COMMIT' ? 'pending' : 'failed', error: saved.error };
        }
        case 'boOrders': {
          await saveBoTracking(payload as any);
          return { status: 'synced' };
        }
        case 'dealReminders': {
          await saveDealReminder(payload as any);
          return { status: 'synced' };
        }
        case 'dsvRecords': {
          const docRef = doc(db, 'dsv_records', itemKey);
          await setDoc(docRef, sanitizeForFirestore(payload as Record<string, any>), { merge: true });
          return { status: 'synced' };
        }
        case 'sharedSkuRules': {
          const safeId = encodeURIComponent(itemKey.toUpperCase()).replace(/\./g, '%2E');
          const docRef = doc(db, 'shared_sku_rules', safeId);
          await setDoc(docRef, sanitizeForFirestore(payload as Record<string, any>), { merge: true });
          return { status: 'synced' };
        }
        case 'partnerProfiles': {
          const res = await saveParamProfile(payload as any);
          return res.success
            ? { status: 'synced' }
            : { status: 'failed', error: res.error || 'Error guardando perfil de partner' };
        }
        case 'partnersXcl': {
          const rec = payload as Record<string, any>;
          const resellerName = String(rec?.resellerName || itemKey || '').trim();
          const xclCode = String(rec?.xclCode || '').trim();
          const safeId = resellerName
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9]/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_|_$/g, '')
            .toUpperCase()
            .slice(0, 100) || itemKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
          const docRef = doc(db, 'partners_xcl', safeId);
          await setDoc(
            docRef,
            sanitizeForFirestore({
              resellerName,
              xclCode,
              updatedAt: typeof rec?.updatedAt === 'number' ? rec.updatedAt : Date.now(),
            }),
            { merge: true }
          );
          return { status: 'synced' };
        }
        case 'boSkuCatalog': {
          const entry = payload as { partNumber: string; sku: string };
          await batchSaveBoSkuMappings([entry]);
          return { status: 'synced' };
        }
        case 'users': {
          const userPayload = payload as Record<string, any>;
          const uname = String(userPayload?.username || itemKey || '').trim().toLowerCase();
          if (!uname) return { status: 'failed', error: 'Usuario sin username' };
          if (!userPayload?.password_hash) {
            const existingUser = await getDocFromServer(doc(db, 'users', uname)).catch(() => null);
            if (!existingUser || !existingUser.exists()) {
              return { status: 'synced' };
            }
          }
          const res = await saveCloudUser(userPayload as any);
          return res.success
            ? { status: 'synced' }
            : { status: 'failed', error: res.error || 'Error sincronizando usuario' };
        }
        case 'fastTrackMetadata': {
          return { status: 'failed', error: 'Los metadatos Fast Track de este respaldo son locales.' };
        }
        default:
          return { status: 'synced' };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isNetworkOrOfflineError = /offline|unavailable|network|timeout|failed to fetch/i.test(msg);
      return {
        status: isNetworkOrOfflineError ? 'pending' : 'failed',
        error: msg,
      };
    }
  },
};

/**
 * Genera una instantánea completa (snapshot) de TODAS las bases de datos de Cisco Automated.
 * Distingue explícitamente `fastTrackMetadata` (solo metadatos de configuración) del catálogo completo.
 */
export function exportAllDatabasesSnapshot(user: string = 'mskill'): CiscoDatabaseMasterBackup {
  const estimates = getEstimatesMirrorSnapshot();
  const boOrders = getLocalBoTrackingCache();
  const dealReminders = getLocalDealRemindersCache();
  const dsvRecords = getDsvLocalSnapshot();
  const sharedSkuRules = getSharedSkuRulesSnapshot();
  const partnerProfiles = getLocalProfilesCache();
  const partnersXcl = getPartnersXclSnapshot();
  const boSkuCatalog = getLocalBoSkuCache();
  const users = getLocalUsersCache();
  const fastTrackMetadata = getFastTrackMetadataSnapshot();

  return {
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
    generatedBy: user,
    fastTrackScope: 'metadata_only',
    stats: {
      estimatesCount: estimates.length,
      boOrdersCount: boOrders.length,
      dealRemindersCount: dealReminders.length,
      dsvCount: dsvRecords.length,
      sharedSkuRulesCount: sharedSkuRules.length,
      partnerProfilesCount: Object.keys(partnerProfiles).length,
      partnersXclCount: partnersXcl.length,
      boSkuCatalogCount: Object.keys(boSkuCatalog).length,
      usersCount: users.length,
      fastTrackMetadataKeysCount: countPopulatedFastTrackKeys(fastTrackMetadata),
    },
    data: {
      estimates,
      boOrders,
      dealReminders,
      dsvRecords,
      sharedSkuRules,
      partnerProfiles,
      partnersXcl,
      boSkuCatalog,
      users,
      fastTrackMetadata,
    },
  };
}

/**
 * Versión asíncrona completa de snapshot que hidrata DSV, Partners XCL y reglas SKU desde IndexedDB/SQLite
 * antes de construir el respaldo maestro (evita respaldos vacíos cuando superan los 20 KB).
 */
export async function exportAllDatabasesSnapshotAsync(user: string = 'mskill'): Promise<CiscoDatabaseMasterBackup> {
  const [hydratedDsv, hydratedPartners, idbSharedSku] = await Promise.all([
    hydrateDsvCacheFromIndexedDb().catch(() => []),
    hydratePartnersFromIndexedDb().catch(() => []),
    idbGet<any[]>(STORES.KEYVAL, 'cisco_shared_sku_rules_cache_v2').catch(() => null),
    hydrateEstimatesMirrorFromIdb(),
    hydrateEstimateVersionsVaultFromIdb(),
  ]);

  if (Array.isArray(idbSharedSku) && idbSharedSku.length > 0) {
    inMemorySharedSkuSnapshot = idbSharedSku;
  }

  const baseSnapshot = exportAllDatabasesSnapshot(user);
  const versionsVault = getLocalEstimateVersionsVault();
  const estimates: CloudEstimateRecord[] = [];
  const estimateVersions: NonNullable<CiscoDatabaseMasterBackup['data']['estimateVersions']> = [];
  for (const record of (baseSnapshot.data.estimates ?? []) as CloudEstimateRecord[]) {
    const docId = record.id || record.estimateId;
    const activeTag = record.activeVersionTag ?? (record.activeVersion === 0 ? 'v0_RAW' : `v${record.activeVersion ?? 1}`);
    const versions = new Map(Object.entries(versionsVault[docId] ?? {}));
    if (record.detailManifest) {
      const tags = new Set([activeTag, ...(record.versionsSummary ?? []).map((summary) => summary.versionTag)]);
      for (const tag of tags) {
        if (versions.has(tag) && hasCompleteEstimateDetail(versions.get(tag)!)) continue;
        const loaded = await loadEstimateVersionDetail(docId, tag);
        if (!loaded.success || !loaded.data) {
          throw new Error(`Respaldo incompleto de ${docId}, versión ${tag}: ${loaded.error ?? 'sin detalle'}`);
        }
        versions.set(tag, loaded.data);
      }
    }
    const detail = versions.get(activeTag);
    estimates.push(!hasCompleteEstimateDetail(record) && detail ? {
      ...record, items: detail.items, itemsCount: detail.items.length,
      customOverrideMap: detail.customOverrideMap ?? {}, fastTrackPromoMap: detail.fastTrackPromoMap ?? {},
    } : record);
    for (const version of versions.values()) {
      if (hasCompleteEstimateDetail(version)) estimateVersions.push({ docId, detail: version });
    }
  }
  const dsvRecords =
    baseSnapshot.data.dsvRecords && baseSnapshot.data.dsvRecords.length > 0
      ? baseSnapshot.data.dsvRecords
      : hydratedDsv;
  const partnersXcl =
    baseSnapshot.data.partnersXcl && baseSnapshot.data.partnersXcl.length > 0
      ? baseSnapshot.data.partnersXcl
      : hydratedPartners;
  const sharedSkuRules =
    baseSnapshot.data.sharedSkuRules && baseSnapshot.data.sharedSkuRules.length > 0
      ? baseSnapshot.data.sharedSkuRules
      : Array.isArray(idbSharedSku)
      ? idbSharedSku
      : [];

  return {
    ...baseSnapshot,
    stats: {
      ...baseSnapshot.stats,
      dsvCount: dsvRecords.length,
      partnersXclCount: partnersXcl.length,
      sharedSkuRulesCount: sharedSkuRules.length,
    },
    data: {
      ...baseSnapshot.data,
      estimates,
      estimateVersions,
      dsvRecords,
      partnersXcl,
      sharedSkuRules,
    },
  };
}

/**
 * Guarda una copia de seguridad rodante (rolling emergency backup) en el motor moderno IndexedDB de alta capacidad.
 * Elimina la necesidad de almacenar el snapshot masivo en LocalStorage (evitando saturar el límite de 5 MB).
 */
export function saveRollingEmergencyBackup(): void {
  try {
    if (typeof window !== 'undefined' && !getStorageActor()) return;
    const scope = estimateMirrorScope();
    const key = `cisco_emergency_vault_backup_v2::${scope}`;
    // Guardar copia inmediata y actualizar asíncronamente con hidratación IDB completa
    const immediateSnapshot = exportAllDatabasesSnapshot('auto_scheduler');
    idbSet(STORES.KEYVAL, key, immediateSnapshot).catch(() => {});
    exportAllDatabasesSnapshotAsync('auto_scheduler')
      .then((fullSnapshot) => scope === estimateMirrorScope() ? idbSet(STORES.KEYVAL, key, fullSnapshot) : undefined)
      .catch(() => {});

    // Limpiar snapshot pesado de LocalStorage para liberar espacio
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(EMERGENCY_BACKUP_KEY);
    }
  } catch {}
}

/**
 * Restaura la copia de seguridad rodante si la base de datos se encuentra vacía o comprometida.
 */
export function checkAndAutoHealFromEmergencyBackup(): boolean {
  try {
    if (typeof window !== 'undefined' && !getStorageActor()) return false;
    const scope = estimateMirrorScope();
    let backup: CiscoDatabaseMasterBackup | null = null;

    if (typeof window === 'undefined' && typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(EMERGENCY_BACKUP_KEY);
      if (raw) {
        try {
          backup = JSON.parse(raw);
        } catch {}
      }
    }

    // Si aún no se lee sincrónicamente y existe en IndexedDB, se agenda la restauración asíncrona
    if (!backup) {
      idbGet<CiscoDatabaseMasterBackup>(STORES.KEYVAL, `cisco_emergency_vault_backup_v2::${scope}`).then((idbBackup) => {
        if (scope === estimateMirrorScope() && idbBackup && idbBackup.data) {
          const currentBo = getLocalBoTrackingCache();
          if (currentBo.length === 0 && (idbBackup.data.boOrders?.length || 0) > 0) {
            saveLocalBoTrackingCache(idbBackup.data.boOrders!);
          }
          const currentDeals = getLocalDealRemindersCache();
          if (currentDeals.length === 0 && (idbBackup.data.dealReminders?.length || 0) > 0) {
            saveLocalDealRemindersCache(idbBackup.data.dealReminders!);
          }
          const currentEsts = getEstimatesMirrorSnapshot();
          if (currentEsts.length === 0 && (idbBackup.data.estimates?.length || 0) > 0) {
            saveEstimatesMirrorSnapshot(idbBackup.data.estimates!.filter(canRestoreEstimate));
          }
        }
      }).catch(() => {});
      return false;
    }

    if (!backup || !backup.data) return false;

    const currentBo = getLocalBoTrackingCache();
    if (currentBo.length === 0 && (backup.data.boOrders?.length || 0) > 0) {
      saveLocalBoTrackingCache(backup.data.boOrders!);
    }

    const currentDeals = getLocalDealRemindersCache();
    if (currentDeals.length === 0 && (backup.data.dealReminders?.length || 0) > 0) {
      saveLocalDealRemindersCache(backup.data.dealReminders!);
    }

    const currentEsts = getEstimatesMirrorSnapshot();
    if (currentEsts.length === 0 && (backup.data.estimates?.length || 0) > 0) {
      saveEstimatesMirrorSnapshot(backup.data.estimates!);
    }

    const currentUsers = getLocalUsersCache();
    if (currentUsers.length === 0 && (backup.data.users?.length || 0) > 0) {
      saveLocalUsersCache(backup.data.users!);
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Descarga el archivo de respaldo maestro en formato JSON utilizando liberación segura de recursos.
 */
export async function downloadDatabaseBackupFile(passphrase: string): Promise<void> {
  const context = captureProjectContext();
  const user = getActiveEdgeSessionUser();
  if (user?.role !== 'admin' || !await recordCommercialFileEvent('backup-export')) {
    throw new Error('La exportación de respaldos requiere una sesión administrativa y auditoría en línea.');
  }
  const snapshot = await exportAllDatabasesSnapshotAsync(user.username);
  if (!isProjectContextCurrent(context)) throw new Error('Cambió la cuenta o el proyecto durante la exportación.');
  const jsonStr = await sealBackupEnvelope({ project: context.projectScopeKey, snapshot }, passphrase);
  if (!isProjectContextCurrent(context)) throw new Error('Cambió la cuenta o el proyecto durante la exportación.');
  const blob = new Blob([jsonStr], { type: 'application/json' });

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const fileName = `Cisco_Automated_Backup_${dateStr}_${timeStr}.encrypted.json`;

  const download = downloadBlobSafe(blob, fileName);
  if (!download.success) throw new Error(download.error || 'No se pudo descargar el respaldo.');
}

function canRestoreEstimate(record: { id?: string; estimateId?: string }): boolean {
  const deleted = getDeletedEstimateIds();
  return !deleted.has(String(record.id || '')) && !deleted.has(String(record.estimateId || '').toUpperCase());
}

export async function restoreEncryptedDatabaseBackup(contents: string, passphrase: string): Promise<RestoreMasterBackupResult> {
  const context = captureProjectContext();
  if (getActiveEdgeSessionUser()?.role !== 'admin') throw new Error('La restauración requiere una sesión administrativa.');
  const { project, snapshot } = await openBackupEnvelope<{ project: string; snapshot: CiscoDatabaseMasterBackup }>(contents, passphrase);
  if (!isProjectContextCurrent(context)) throw new Error('Cambió la cuenta o el proyecto durante la restauración.');
  if (project !== getActiveProjectScopeKey()) throw new Error('El respaldo pertenece a otro proyecto.');
  return restoreAllDatabasesFromSnapshot(snapshot, { syncToCloud: false, mode: 'merge' });
}

/**
 * Restaura e importa una instantánea completa en todas las bases de datos, incluyendo
 * `users` y `fastTrackMetadata` (con distinción explícita respecto al catálogo Fast Track completo),
 * esperando las operaciones de sincronización y reportando por colección:
 * `restoredLocally`, `synced`, `pending` y `failed`.
 */
export async function restoreAllDatabasesFromSnapshot(
  backup: CiscoDatabaseMasterBackup,
  syncOrOptions: boolean | RestoreBackupOptions = true
): Promise<RestoreMasterBackupResult> {
  if (!backup || typeof backup !== 'object' || !backup.data || typeof backup.data !== 'object') {
    throw new Error('El archivo de respaldo no tiene una estructura de datos válida.');
  }
  const customAdapter = typeof syncOrOptions === 'object' && syncOrOptions.cloudSyncAdapter;
  if (typeof window !== 'undefined' && !customAdapter &&
      (getActiveEdgeSessionUser()?.role !== 'admin' || !await recordCommercialFileEvent('backup-restore'))) {
    throw new Error('La restauración requiere una sesión administrativa y auditoría en línea.');
  }

  const options: RestoreBackupOptions =
    typeof syncOrOptions === 'boolean'
      ? { syncToCloud: syncOrOptions, mode: 'merge' }
      : {
          syncToCloud: syncOrOptions.syncToCloud ?? true,
          mode: syncOrOptions.mode ?? 'merge',
          cloudSyncAdapter: syncOrOptions.cloudSyncAdapter,
        };

  const syncToCloud = Boolean(options.syncToCloud);
  const isReplace = options.mode === 'replace';
  const adapter = options.cloudSyncAdapter || defaultFirestoreSyncAdapter;

  const collectionNames: BackupCollectionName[] = [
    'estimates',
    'boOrders',
    'dealReminders',
    'dsvRecords',
    'sharedSkuRules',
    'partnerProfiles',
    'partnersXcl',
    'boSkuCatalog',
    'users',
    'fastTrackMetadata',
  ];

  const collectionResults = {} as Record<BackupCollectionName, CollectionRestoreSummary>;
  for (const name of collectionNames) {
    collectionResults[name] = {
      collection: name,
      restoredLocally: 0,
      synced: 0,
      pending: 0,
      failed: 0,
    };
  }

  const restoredStats: Record<string, number> = {
    estimates: 0,
    boOrders: 0,
    dealReminders: 0,
    dsvRecords: 0,
    sharedSkuRules: 0,
    partnerProfiles: 0,
    partnersXcl: 0,
    boSkuCatalog: 0,
    users: 0,
    fastTrackMetadata: 0,
  };

  const pendingQueueMap = new Map<string, PendingSyncQueueItem>();
  for (const existingPending of getPendingBackupSyncQueue()) {
    pendingQueueMap.set(`${existingPending.collection}::${existingPending.key}`, existingPending);
  }

  async function syncCollectionItems(
    collectionName: BackupCollectionName,
    entries: Array<{ key: string; payload: unknown }>
  ): Promise<void> {
    const summary = collectionResults[collectionName];
    if (!syncToCloud) {
      summary.pending = entries.length;
      for (const entry of entries) {
        pendingQueueMap.set(`${collectionName}::${entry.key}`, {
          collection: collectionName,
          key: entry.key,
          payload: entry.payload,
          queuedAt: new Date().toISOString(),
        });
      }
      return;
    }

    const errors: string[] = [];
    for (const entry of entries) {
      const queueId = `${collectionName}::${entry.key}`;
      const res = await adapter.syncItem(collectionName, entry.key, entry.payload);
      if (res.status === 'synced') {
        summary.synced += 1;
        pendingQueueMap.delete(queueId);
      } else if (res.status === 'pending') {
        summary.pending += 1;
        pendingQueueMap.set(queueId, {
          collection: collectionName,
          key: entry.key,
          payload: entry.payload,
          queuedAt: new Date().toISOString(),
          lastError: res.error,
        });
      } else {
        summary.failed += 1;
        if (res.error) errors.push(`${entry.key}: ${res.error}`);
        pendingQueueMap.set(queueId, {
          collection: collectionName,
          key: entry.key,
          payload: entry.payload,
          queuedAt: new Date().toISOString(),
          lastError: res.error,
        });
      }
    }
    if (errors.length > 0) {
      summary.errors = errors;
    }
  }

  // 1. Restaurar Estimates
  if (Array.isArray(backup.data.estimateVersions)) {
    await hydrateEstimateVersionsVaultFromIdb().catch(() => null);
    for (const entry of backup.data.estimateVersions) {
      if (entry?.docId && canRestoreEstimate({ id: entry.docId }) && entry.detail?.versionTag && hasCompleteEstimateDetail(entry.detail)) {
        putLocalEstimateVersionDetail(entry.docId, entry.detail.versionTag, entry.detail, { immutableIfV0: true });
      }
    }
  }
  if (Array.isArray(backup.data.estimates)) {
    const current = isReplace ? [] : getEstimatesMirrorSnapshot();
    const map = new Map<string, any>();
    current.forEach((e) => {
      const k = e?.id || e?.estimateId;
      if (k) map.set(String(k), e);
    });
    const restorable = backup.data.estimates.filter((estimate) => estimate && canRestoreEstimate(estimate));
    restorable.forEach((e) => {
      const k = e?.id || e?.estimateId;
      if (k) map.set(String(k), e);
    });
    const merged = Array.from(map.values());
    if (merged.length > 0 || isReplace) {
      saveEstimatesMirrorSnapshot(merged);
    }
    restoredStats.estimates = merged.length;
    collectionResults.estimates.restoredLocally = merged.length;

    const toSync = restorable
      .filter((e) => e && (e.id || e.estimateId))
      .map((e) => ({ key: String(e.id || e.estimateId), payload: e }));
    await syncCollectionItems('estimates', toSync);
  }

  // 2. Restaurar BO Orders
  if (Array.isArray(backup.data.boOrders)) {
    const current = isReplace ? [] : getLocalBoTrackingCache();
    const map = new Map<string, any>();
    current.forEach((o) => {
      if (o?.id) map.set(String(o.id), o);
    });
    backup.data.boOrders.forEach((o) => {
      if (o?.id) map.set(String(o.id), o);
    });
    const merged = Array.from(map.values());
    if (merged.length > 0 || isReplace) {
      saveLocalBoTrackingCache(merged);
    }
    restoredStats.boOrders = merged.length;
    collectionResults.boOrders.restoredLocally = merged.length;

    const toSync = backup.data.boOrders
      .filter((o) => o && o.id)
      .map((o) => ({ key: String(o.id), payload: o }));
    await syncCollectionItems('boOrders', toSync);
  }

  // 3. Restaurar Deal Reminders
  if (Array.isArray(backup.data.dealReminders)) {
    const current = isReplace ? [] : getLocalDealRemindersCache();
    const map = new Map<string, any>();
    current.forEach((d) => {
      if (d?.id) map.set(String(d.id), d);
    });
    backup.data.dealReminders.forEach((d) => {
      if (d?.id) map.set(String(d.id), d);
    });
    const merged = Array.from(map.values());
    if (merged.length > 0 || isReplace) {
      saveLocalDealRemindersCache(merged);
    }
    restoredStats.dealReminders = merged.length;
    collectionResults.dealReminders.restoredLocally = merged.length;

    const toSync = backup.data.dealReminders
      .filter((d) => d && d.id)
      .map((d) => ({ key: String(d.id), payload: d }));
    await syncCollectionItems('dealReminders', toSync);
  }

  // 4. Restaurar DSV Records (hidratando primero desde IDB si no está en localStorage)
  if (Array.isArray(backup.data.dsvRecords)) {
    const deleted = getDeletedDsvIds();
    const restorable = backup.data.dsvRecords.filter((record) => record && !deleted.has(String(record.id || '')));
    const existingDsv = isReplace ? [] : await hydrateDsvCacheFromIndexedDb().catch(() => []);
    const current = isReplace ? [] : existingDsv.length > 0 ? existingDsv : getDsvLocalSnapshot();
    const map = new Map<string, any>();
    current.forEach((d) => {
      const k = d?.id || d?.soNumber || d?.dealId;
      if (k) map.set(String(k), d);
    });
    restorable.forEach((d) => {
      const k = d?.id || d?.soNumber || d?.dealId;
      if (k) map.set(String(k), d);
    });
    const merged = Array.from(map.values());
    try {
      saveLocalDsvCache(merged);
    } catch {}
    restoredStats.dsvRecords = merged.length;
    collectionResults.dsvRecords.restoredLocally = merged.length;

    const toSync = restorable
      .filter((d) => d && (d.id || d.soNumber || d.dealId))
      .map((d) => ({ key: String(d.id || d.soNumber || d.dealId), payload: d }));
    await syncCollectionItems('dsvRecords', toSync);
  }

  // 5. Restaurar Reglas de SKU Compartidas
  if (Array.isArray(backup.data.sharedSkuRules)) {
    const current = isReplace ? [] : getSharedSkuRulesSnapshot();
    const map = new Map<string, any>();
    current.forEach((r) => {
      if (r?.sku) map.set(String(r.sku).toUpperCase(), r);
    });
    backup.data.sharedSkuRules.forEach((r) => {
      if (r?.sku) map.set(String(r.sku).toUpperCase(), r);
    });
    const merged = Array.from(map.values());
    if (merged.length > 0 || isReplace) {
      saveLocalSharedSkuCache(merged);
    }
    restoredStats.sharedSkuRules = merged.length;
    collectionResults.sharedSkuRules.restoredLocally = merged.length;

    const toSync = backup.data.sharedSkuRules
      .filter((r) => r && r.sku)
      .map((r) => ({ key: String(r.sku).toUpperCase(), payload: r }));
    await syncCollectionItems('sharedSkuRules', toSync);
  }

  // 6. Restaurar Perfiles de Parámetros de Partners
  if (backup.data.partnerProfiles && typeof backup.data.partnerProfiles === 'object') {
    const current = isReplace ? {} : getLocalProfilesCache();
    const merged = { ...current, ...backup.data.partnerProfiles };
    saveLocalProfilesCache(merged);
    const totalProfiles = Object.keys(merged).length;
    restoredStats.partnerProfiles = totalProfiles;
    collectionResults.partnerProfiles.restoredLocally = totalProfiles;

    const toSync = Object.entries(backup.data.partnerProfiles)
      .filter(([k, v]) => k && v && typeof v === 'object')
      .map(([k, v]) => ({ key: k, payload: v }));
    await syncCollectionItems('partnerProfiles', toSync);
  }

  // 7. Restaurar Partners XCL (hidratando primero desde IDB cuando supera 20 KB)
  if (Array.isArray(backup.data.partnersXcl)) {
    const existingPartners = isReplace ? [] : await hydratePartnersFromIndexedDb().catch(() => []);
    const current = isReplace ? [] : existingPartners.length > 0 ? existingPartners : getPartnersXclSnapshot();
    const map = new Map<string, any>();
    current.forEach((p) => {
      if (p?.resellerName) map.set(String(p.resellerName).toUpperCase(), p);
    });
    backup.data.partnersXcl.forEach((p) => {
      if (p?.resellerName) map.set(String(p.resellerName).toUpperCase(), p);
    });
    const merged = Array.from(map.values());
    try {
      persistPartnersToStorage(merged);
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LOCAL_STORAGE_PARTNERS_VAULT_KEY);
      }
    } catch {}
    restoredStats.partnersXcl = merged.length;
    collectionResults.partnersXcl.restoredLocally = merged.length;

    const toSync = backup.data.partnersXcl
      .filter((p) => p && p.resellerName)
      .map((p) => ({ key: String(p.resellerName).toUpperCase(), payload: p }));
    await syncCollectionItems('partnersXcl', toSync);
  }

  // 8. Restaurar Catálogo BO SKU
  if (backup.data.boSkuCatalog && typeof backup.data.boSkuCatalog === 'object') {
    const current = isReplace ? {} : getLocalBoSkuCache();
    const merged = { ...current, ...backup.data.boSkuCatalog };
    saveLocalBoSkuCache(merged);
    const totalSkuCount = Object.keys(merged).length;
    restoredStats.boSkuCatalog = totalSkuCount;
    collectionResults.boSkuCatalog.restoredLocally = totalSkuCount;

    const toSync = Object.entries(backup.data.boSkuCatalog)
      .filter(([pn, sku]) => pn && sku)
      .map(([partNumber, sku]) => ({
        key: partNumber.toUpperCase(),
        payload: { partNumber, sku },
      }));
    await syncCollectionItems('boSkuCatalog', toSync);
  }

  // 9. Restaurar Usuarios (Users RBAC) - Previamente omitido
  if (Array.isArray(backup.data.users) && (typeof window === 'undefined' || customAdapter)) {
    const current = isReplace ? [] : getLocalUsersCache();
    const map = new Map<string, any>();
    current.forEach((u) => {
      if (u?.username) map.set(String(u.username).toLowerCase(), u);
    });
    backup.data.users.forEach((u) => {
      if (u?.username) {
        const key = String(u.username).toLowerCase();
        const existing = map.get(key);
        if (!existing || isReplace) {
          map.set(key, u);
        } else {
          const existingTs = existing.updated_at || existing.created_at || '';
          const incomingTs = u.updated_at || u.created_at || '';
          if (incomingTs >= existingTs) {
            map.set(key, { ...existing, ...u });
          }
        }
      }
    });
    const mergedUsers = Array.from(map.values());
    if (mergedUsers.length > 0 || isReplace) {
      saveLocalUsersCache(mergedUsers);
    }
    restoredStats.users = mergedUsers.length;
    collectionResults.users.restoredLocally = mergedUsers.length;

    const toSync = backup.data.users
      .filter((u) => {
        if (!u || !u.username) return false;
        const hash = String(u.password_hash || '').trim();
        return /^([0-9a-f]{64}|pbkdf2\$(?:[0-9]+\$)?[0-9a-f]+\$[0-9a-f]+)$/i.test(hash);
      })
      .map((u) => ({ key: String(u.username).toLowerCase(), payload: u }));
    if (toSync.length > 0) {
      await syncCollectionItems('users', toSync);
    }
  }

  // 10. Restaurar Metadatos Fast Track (sin anunciar recuperación del catálogo completo de SKUs)
  const ftMeta = backup.data.fastTrackMetadata;
  let restoredFtKeys = 0;
  let failedFtKeys = 0;
  if (ftMeta && typeof ftMeta === 'object') {
    for (const metaKey of Object.keys(FAST_TRACK_STORAGE_KEY_MAP) as Array<keyof FastTrackMetadataSnapshot>) {
      const value = ftMeta[metaKey];
      const hasValue = value !== null && value !== undefined && String(value).trim() !== '';
      const storageKey = FAST_TRACK_STORAGE_KEY_MAP[metaKey];
      try {
        if (hasValue) {
          localStorage.setItem(storageKey, String(value));
          restoredFtKeys++;
        } else if (isReplace) {
          localStorage.removeItem(storageKey);
        }
      } catch {
        failedFtKeys++;
      }
    }
  }
  restoredStats.fastTrackMetadata = restoredFtKeys;
  collectionResults.fastTrackMetadata = {
    collection: 'fastTrackMetadata',
    restoredLocally: restoredFtKeys,
    synced: 0,
    pending: 0,
    failed: failedFtKeys,
    scopeNote:
      'Los metadatos Fast Track (vigencia, nombre de archivo y código promocional) se restauran en este equipo. El catálogo se gestiona por separado.',
  };

  savePendingBackupSyncQueue(Array.from(pendingQueueMap.values()));
  saveRollingEmergencyBackup();

  const totalFailed = Object.values(collectionResults).reduce((acc, c) => acc + c.failed, 0);
  const totalPending = Object.values(collectionResults).reduce((acc, c) => acc + c.pending, 0);

  const fastTrackCatalogNotice =
    'Nota Fast Track: El respaldo contiene únicamente los metadatos de configuración Fast Track (el catálogo completo de productos se gestiona por separado en IndexedDB/Cloud).';

  const cloudFailures = totalFailed - failedFtKeys;
  const statusSuffix = [
    failedFtKeys > 0 ? `No se pudieron restaurar ${failedFtKeys} claves Fast Track en este equipo.` : '',
    cloudFailures > 0 ? `Se detectaron ${cloudFailures} fallo(s) de sincronización en la nube.` : '',
    totalPending > 0 ? `${totalPending} registro(s) quedaron pendientes de sincronización cloud.` : '',
  ].filter(Boolean).join(' ');

  return {
    success: totalFailed === 0,
    hasPartialFailures: totalFailed > 0,
    hasPendingSync: totalPending > 0,
    message: [failedFtKeys > 0 ? 'La restauración local terminó con errores.' : 'Base de datos restaurada localmente con éxito.', statusSuffix, fastTrackCatalogNotice].filter(Boolean).join(' '),
    fastTrackScope: 'metadata_only',
    fastTrackCatalogNotice,
    restoredStats,
    collectionResults,
  };
}

/**
 * Reintenta sincronizar hacia la nube los registros que quedaron en estado `pending` o `failed`
 * sin duplicar registros locales ni remotos.
 */
export async function retryPendingBackupSync(options?: {
  cloudSyncAdapter?: CloudSyncCollectionAdapter;
}): Promise<{
  retried: number;
  synced: number;
  stillPending: number;
  failed: number;
  collectionResults: Record<BackupCollectionName, CollectionRestoreSummary>;
}> {
  const adapter = options?.cloudSyncAdapter || defaultFirestoreSyncAdapter;
  const queue = await getPendingBackupSyncQueueAsync();

  const collectionNames: BackupCollectionName[] = [
    'estimates',
    'boOrders',
    'dealReminders',
    'dsvRecords',
    'sharedSkuRules',
    'partnerProfiles',
    'partnersXcl',
    'boSkuCatalog',
    'users',
    'fastTrackMetadata',
  ];

  const collectionResults = {} as Record<BackupCollectionName, CollectionRestoreSummary>;
  for (const name of collectionNames) {
    collectionResults[name] = {
      collection: name,
      restoredLocally: 0,
      synced: 0,
      pending: 0,
      failed: 0,
    };
  }

  const remaining: PendingSyncQueueItem[] = [];
  let synced = 0;
  let stillPending = 0;
  let failed = 0;

  for (const item of queue) {
    const summary = collectionResults[item.collection];
    const res = await adapter.syncItem(item.collection, item.key, item.payload);
    if (res.status === 'synced') {
      synced += 1;
      summary.synced += 1;
    } else if (res.status === 'pending') {
      stillPending += 1;
      summary.pending += 1;
      remaining.push({ ...item, lastError: res.error });
    } else {
      failed += 1;
      summary.failed += 1;
      if (res.error) {
        summary.errors = [...(summary.errors || []), `${item.key}: ${res.error}`];
      }
      remaining.push({ ...item, lastError: res.error });
    }
  }

  savePendingBackupSyncQueue(remaining);

  return {
    retried: queue.length,
    synced,
    stillPending,
    failed,
    collectionResults,
  };
}
