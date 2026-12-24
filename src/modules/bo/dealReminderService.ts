// ============================================================================
// CISCO AUTOMATED v2.1 - DEAL REMINDER SERVICE (FIRESTORE + OFFLINE CACHE)
// Gestión y persistencia de recordatorios de DEALS escalados a AM Cisco y Velocity Hub
// ============================================================================

import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  deleteField,
  query,
  orderBy,
  writeBatch,
} from '../cloud/edgeFirestoreClient';
import {
  getFirestoreInstance,
  ensureFirebaseAuthSession,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  registerProjectScopedCleanup,
  captureProjectContext,
  isProjectContextCurrent,
} from '../cloud/firebaseConfig';
import {
  DealReminderRecord,
  DealEscalationChannel,
  DealReminderStatus,
  DealHistoryNote,
  checkDealPopupDue,
} from './dealReminderTypes';
import { ProcessedEstimateResult } from '../../core/types';
import { getEdgeSessionHeaders } from '../security/edgeSessionService';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';
import { sanitizeForFirestore } from '../cloud/firestoreService';
import {
  isAppOffline,
  isFlushingOfflineQueueNow,
} from '../../core/storage/offlineModeManager';
import {
  enqueueOfflineAction,
  removeQueuedOfflineActionsByEntity,
} from '../../core/storage/offlineSyncQueue';
import {
  putCollectionRecordsBatch,
  deleteCollectionRecord,
  hydrateAndMigrateCollection,
  appendEntityEventAtomic,
  mergeAndQueryEntityEvents,
  EntityHistoryEvent,
} from '../storage/indexedDbCollectionStore';

export const DEAL_REMINDERS_COLLECTION = 'deal_reminders';
const LOCAL_DEAL_REMINDERS_PRIMARY_KEY = 'cisco_deal_reminders_cache_v2';
const LOCAL_DEAL_REMINDERS_VAULT_KEY = 'cisco_deal_reminders_vault_v1';
const LOCAL_DEAL_REMINDERS_LEGACY_KEY = 'cisco_deal_reminders_cache_v1';
const LOCAL_DEAL_REMINDERS_DELETED_KEY = 'cisco_deal_reminders_deleted_ids_v1';
const LOCAL_DEAL_REMINDERS_INIT_KEY = 'cisco_deal_reminders_initialized_flag_v1';

// ----------------------------------------------------------------------------
// Caché Local Multi-Tier Vault + IndexedDB + Tombstones (Blindaje Anti-Pérdida)
// ----------------------------------------------------------------------------
let inMemoryDealRemindersCache: DealReminderRecord[] = [];

registerProjectScopedCleanup(() => {
  inMemoryDealRemindersCache = [];
});

export function getDeletedDealReminderIds(): Set<string> {
  try {
    const raw = readProjectScopedStorage(LOCAL_DEAL_REMINDERS_DELETED_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch {}
  return new Set();
}

export function addDeletedDealReminderId(id: string): void {
  try {
    const deleted = getDeletedDealReminderIds();
    deleted.add(id);
    writeProjectScopedStorage(LOCAL_DEAL_REMINDERS_DELETED_KEY, JSON.stringify(Array.from(deleted)));
  } catch {}
}

/**
 * Normalizes a DealReminderRecord so that historical clipboard copies (REMINDER_COPIED)
 * are never misinterpreted as confirmed email sends (REMINDER_SENT).
 */
export function normalizeLegacyDealReminderRecord(raw: DealReminderRecord): DealReminderRecord {
  if (!raw || typeof raw !== 'object') return raw;
  const history = Array.isArray(raw.history) ? raw.history : [];
  const copyEvents = history.filter((h) => h && h.action === 'REMINDER_COPIED');
  const sentEvents = history.filter((h) => h && h.action === 'REMINDER_SENT');

  // If the record has historical REMINDER_COPIED events, zero REMINDER_SENT events,
  // and was never migrated to lastReminderCopiedAt, reclassify those legacy copies.
  if (
    copyEvents.length > 0 &&
    sentEvents.length === 0 &&
    !raw.lastReminderCopiedAt &&
    !raw.lastSentConfirmationSource
  ) {
    const latestCopyDate = copyEvents.reduce(
      (latest, ev) => (!latest || new Date(ev.date || 0).getTime() > new Date(latest).getTime() ? ev.date : latest),
      ''
    ) || raw.lastReminderSentAt;
    return {
      ...raw,
      lastReminderCopiedAt: latestCopyDate,
      reminderCopyCount: Math.max(raw.reminderCopyCount || 0, copyEvents.length, raw.reminderCount || 0),
      lastReminderSentAt: undefined,
      reminderCount: 0,
    };
  }

  return {
    ...raw,
    reminderCopyCount: raw.reminderCopyCount ?? copyEvents.length,
    reminderCount: typeof raw.reminderCount === 'number' ? raw.reminderCount : sentEvents.length,
  };
}

export function getLocalDealRemindersCache(): DealReminderRecord[] {
  const deletedIds = getDeletedDealReminderIds();
  const map = new Map<string, DealReminderRecord>();

  const keysToRead = [
    LOCAL_DEAL_REMINDERS_LEGACY_KEY,
    LOCAL_DEAL_REMINDERS_VAULT_KEY,
    LOCAL_DEAL_REMINDERS_PRIMARY_KEY,
  ];

  try {
    for (const k of keysToRead) {
      const raw = readProjectScopedStorage(k);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          for (const rawItem of list) {
            if (rawItem && rawItem.id && !deletedIds.has(rawItem.id)) {
              const item = normalizeLegacyDealReminderRecord(rawItem);
              const existing = map.get(item.id);
              if (!existing) {
                map.set(item.id, item);
              } else {
                if (item.status === 'APPROVED' && existing.status !== 'APPROVED') {
                  map.set(item.id, item);
                } else if (existing.status === 'APPROVED' && item.status !== 'APPROVED') {
                  // Keep approved existing
                } else {
                  const existingTs = existing.updatedAt || existing.createdAt || '';
                  const itemTs = item.updatedAt || item.createdAt || '';
                  if (itemTs >= existingTs) {
                    map.set(item.id, item);
                  }
                }
              }
            }
          }
        }
      }
    }
  } catch {}

  // Si hay datos en memoria que no están en localStorage, incluirlos
  for (const rawMem of inMemoryDealRemindersCache) {
    if (rawMem && rawMem.id && !deletedIds.has(rawMem.id)) {
      const normalized = normalizeLegacyDealReminderRecord(rawMem);
      const existing = map.get(normalized.id);
      if (!existing) {
        map.set(normalized.id, normalized);
      } else {
        const existingTs = existing.updatedAt || existing.createdAt || '';
        const itemTs = normalized.updatedAt || normalized.createdAt || '';
        if (itemTs >= existingTs) {
          map.set(normalized.id, normalized);
        }
      }
    }
  }

  const result = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );

  return result.length > 0
    ? result
    : inMemoryDealRemindersCache
        .filter((r) => r && r.id && !deletedIds.has(r.id))
        .map(normalizeLegacyDealReminderRecord);
}

function mergeDealHistoryNotes(a?: DealHistoryNote[], b?: DealHistoryNote[]): DealHistoryNote[] {
  const byKey = new Map<string, DealHistoryNote>();
  for (const h of [...(a || []), ...(b || [])]) {
    if (!h) continue;
    const key = h.id ? `id:${h.id}` : `${h.date || ''}|${h.author || ''}|${h.action || ''}|${h.comment || ''}`;
    if (!byKey.has(key)) byKey.set(key, h);
  }
  return Array.from(byKey.values()).sort(
    (x, y) => new Date(y.date || 0).getTime() - new Date(x.date || 0).getTime()
  );
}

export function saveLocalDealRemindersCache(records: DealReminderRecord[]): void {
  const deletedIds = getDeletedDealReminderIds();
  const cleanRecords = records
    .filter((r) => r && r.id && !deletedIds.has(r.id))
    .map(normalizeLegacyDealReminderRecord);
  inMemoryDealRemindersCache = [...cleanRecords];

  try {
    const json = JSON.stringify(cleanRecords);
    writeProjectScopedStorage(LOCAL_DEAL_REMINDERS_PRIMARY_KEY, json);
    writeProjectScopedStorage(LOCAL_DEAL_REMINDERS_INIT_KEY, 'true');
  } catch {
    // Item 11: Si localStorage excede cuota, persiste en memoria + IndexedDB
  }

  // Item 11: Persistir en IndexedDB de forma asíncrona
  putCollectionRecordsBatch(
    'deal_reminders',
    cleanRecords.map((r) => ({ id: r.id, record: r })),
    { replaceAllInScope: true }
  ).catch(() => {});
}

// ----------------------------------------------------------------------------
// Semillas de Demostración Iniciales (Deals Reales Cisco Intcomex Chile)
// ----------------------------------------------------------------------------
const SEED_DEAL_REMINDERS: DealReminderRecord[] = [
  {
    id: 'DEAL-REM-9912048',
    dealId: 'DEAL-9912048',
    partnerName: 'Sonda Chile',
    endCustomerName: 'Banco de Chile',
    escalationChannel: 'AM_CISCO',
    amContactName: 'Rodrigo Alarcón',
    amContactEmail: 'ralarcon@cisco.com',
    targetDiscountPct: 68.5,
    estimatedTotalUsd: 142500.0,
    estimateId: 'OE169047114NP',
    notes: 'Solicitud de DART especial para renovación de core Nexus 9300. Deal competido con Arista.',
    status: 'APPROVED',
    discountsApprovedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
    escalatedAt: new Date(Date.now() - 32 * 3600 * 1000).toISOString(),
    lastReminderSentAt: new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
    reminderCount: 1,
    createdAt: new Date(Date.now() - 32 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
    createdBy: 'pm_cisco',
    history: [
      {
        id: 'hist-1',
        date: new Date(Date.now() - 32 * 3600 * 1000).toISOString(),
        author: 'pm_cisco',
        action: 'CREATED',
        comment: 'Deal escalado a AM Cisco Rodrigo Alarcón solicitando 68.5% de descuento.',
      },
      {
        id: 'hist-2',
        date: new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
        author: 'pm_cisco',
        action: 'STATUS_CHANGED',
        comment: 'Descuentos aprobados formalmente por Cisco.',
      },
    ],
  },
  {
    id: 'DEAL-REM-8841029',
    dealId: 'DEAL-8841029',
    partnerName: 'Telefónica Tech SpA',
    endCustomerName: 'Falabella Retail',
    escalationChannel: 'VELOCITY_HUB',
    vfTicketNumber: 'VF-782910',
    targetDiscountPct: 64.0,
    estimatedTotalUsd: 78900.0,
    estimateId: 'UE169044537CM',
    notes: 'Escalamiento express por Fast Track Switches Catalyst 9200L y APs Wi-Fi 6 Catalyst 9100.',
    status: 'APPROVED',
    discountsApprovedAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    escalatedAt: new Date(Date.now() - 14 * 3600 * 1000).toISOString(),
    reminderCount: 0,
    createdAt: new Date(Date.now() - 14 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    createdBy: 'preventa_cisco',
    history: [
      {
        id: 'hist-3',
        date: new Date(Date.now() - 14 * 3600 * 1000).toISOString(),
        author: 'preventa_cisco',
        action: 'CREATED',
        comment: 'Ingresado caso en Cisco Velocity Hub con ticket VF-782910.',
      },
      {
        id: 'hist-3b',
        date: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
        author: 'preventa_cisco',
        action: 'STATUS_CHANGED',
        comment: 'Descuentos confirmados en CCW.',
      },
    ],
  },
  {
    id: 'DEAL-REM-7731940',
    dealId: 'DEAL-7731940',
    partnerName: 'Adexus',
    endCustomerName: 'Codelco Chile - División El Teniente',
    escalationChannel: 'AM_CISCO',
    amContactName: 'Carolina Morales',
    amContactEmail: 'cmorales@cisco.com',
    targetDiscountPct: 71.0,
    estimatedTotalUsd: 215400.0,
    notes: 'Licitación pública de Switches Industriales Rugged IE-3300 y Routers Catalyst IR1101.',
    status: 'CONVERTED_TO_BO',
    discountsApprovedAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    escalatedAt: new Date(Date.now() - 76 * 3600 * 1000).toISOString(),
    lastReminderSentAt: new Date(Date.now() - 28 * 3600 * 1000).toISOString(),
    reminderCount: 2,
    createdAt: new Date(Date.now() - 76 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    createdBy: 'pm_cisco',
    history: [
      {
        id: 'hist-4',
        date: new Date(Date.now() - 76 * 3600 * 1000).toISOString(),
        author: 'pm_cisco',
        action: 'CREATED',
        comment: 'Escalamiento inicial a AM Carolina Morales para licitación Codelco.',
      },
      {
        id: 'hist-5',
        date: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
        author: 'pm_cisco',
        action: 'STATUS_CHANGED',
        comment: 'OC recibida y convertida a seguimiento logístico Back Order (BO).',
      },
    ],
  },
];

// ----------------------------------------------------------------------------
// Operaciones CRUD de Recordatorios de Deals
// ----------------------------------------------------------------------------

/**
 * Obtiene todos los recordatorios de Deals con fusión bidireccional inteligente
 * (Garantiza que ningún Deal ingresado recientemente se pierda y sincroniza con Cloud Firestore)
 */
export async function getDealReminders(): Promise<DealReminderRecord[]> {
  const projectCtx = captureProjectContext();
  const deletedIds = getDeletedDealReminderIds();

  // Item 11: Hidratar desde IndexedDB + migrar datos heredados de localStorage
  let localRecords = getLocalDealRemindersCache();
  try {
    const hydrated = await hydrateAndMigrateCollection<DealReminderRecord>(
      'deal_reminders',
      [
        LOCAL_DEAL_REMINDERS_PRIMARY_KEY,
        LOCAL_DEAL_REMINDERS_VAULT_KEY,
        LOCAL_DEAL_REMINDERS_LEGACY_KEY,
      ],
      (r) => r.id
    );
    if (hydrated.records.length > 0 && isProjectContextCurrent(projectCtx)) {
      const idbMap = new Map<string, DealReminderRecord>();
      for (const r of localRecords) idbMap.set(r.id, r);
      for (const r of hydrated.records) {
        if (r && r.id && !deletedIds.has(r.id)) {
          const normalized = normalizeLegacyDealReminderRecord(r);
          const existing = idbMap.get(normalized.id);
          const exTs = existing?.updatedAt || existing?.createdAt || '';
          const rTs = normalized.updatedAt || normalized.createdAt || '';
          if (!existing || rTs >= exTs) {
            idbMap.set(normalized.id, normalized);
          }
        }
      }
      localRecords = Array.from(idbMap.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      inMemoryDealRemindersCache = [...localRecords];
    }
  } catch {}

  // En modo Offline (manual o sin red), retornar caché local del PC sin consultar Firestore
  if (isAppOffline()) {
    if (localRecords.length > 0) {
      return localRecords;
    }
    const isInitializedOffline =
      typeof localStorage !== 'undefined' && readProjectScopedStorage(LOCAL_DEAL_REMINDERS_INIT_KEY);
    if (!isInitializedOffline) {
      saveLocalDealRemindersCache(SEED_DEAL_REMINDERS);
      return SEED_DEAL_REMINDERS;
    }
    return [];
  }

  try {
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      await ensureFirebaseAuthSession().catch(() => false);
      const q = query(collection(db, DEAL_REMINDERS_COLLECTION), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(q);

      if (!isProjectContextCurrent(projectCtx)) {
        return getLocalDealRemindersCache();
      }

      const cloudRecords: DealReminderRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as DealReminderRecord;
        if (data && data.id && !deletedIds.has(data.id)) {
          cloudRecords.push(normalizeLegacyDealReminderRecord(data));
        } else if (data && data.id && deletedIds.has(data.id)) {
          // Si el Deal fue eliminado por el usuario, purgarlo de Firestore en segundo plano
          deleteDoc(doc(db, DEAL_REMINDERS_COLLECTION, data.id)).catch(() => {});
        }
      });

      // SMART BIDIRECTIONAL MERGE:
      // Combinamos nube con caché local para que ningún registro se pierda ni se reviertan estados listos
      const mergedMap = new Map<string, DealReminderRecord>();

      // 1. Incorporar registros de Firestore
      for (const cr of cloudRecords) {
        mergedMap.set(cr.id, cr);
      }

      // 2. Fusionar con registros locales (preservando aprobados y deals recientes no sincronizados)
      const dealSeedIds = new Set(SEED_DEAL_REMINDERS.map((s) => s.id));
      let pendingDealIds = new Set<string>();
      try {
        const { getPendingOfflineActions } = await import('../../core/storage/offlineSyncQueue');
        const queued = await getPendingOfflineActions();
        pendingDealIds = new Set(
          queued
            .filter(
              (q) =>
                typeof q.entityKey === 'string' &&
                (q.entityKey.startsWith('deal_reminder:') || q.entityKey.startsWith('deal:'))
            )
            .map((q) => String(q.entityKey).split(':').slice(1).join(':'))
        );
      } catch {}
      const pendingSyncToCloud: DealReminderRecord[] = [];
      for (const lr of localRecords) {
        if (deletedIds.has(lr.id)) continue;

        const existingCloud = mergedMap.get(lr.id);
        if (!existingCloud) {
          // Solo preservar/re-subir si tiene escritura offline pendiente (evita resucitar registros borrados por otro usuario)
          if (!dealSeedIds.has(lr.id) && pendingDealIds.has(lr.id)) {
            mergedMap.set(lr.id, lr);
            pendingSyncToCloud.push(lr);
          }
        } else {
          // Si la versión local ya fue aprobada (APPROVED) y la nube sigue pendiente, GANA APPROVED
          const mergedHistory = mergeDealHistoryNotes(existingCloud.history, lr.history);
          if (lr.status === 'APPROVED' && existingCloud.status !== 'APPROVED') {
            const nextRec: DealReminderRecord = {
              ...lr,
              notes: lr.notes || existingCloud.notes,
              history: mergedHistory,
            };
            mergedMap.set(lr.id, nextRec);
            pendingSyncToCloud.push(nextRec);
          } else if (lr.status === 'CONVERTED_TO_BO' && existingCloud.status !== 'CONVERTED_TO_BO') {
            const nextRec: DealReminderRecord = {
              ...lr,
              notes: lr.notes || existingCloud.notes,
              history: mergedHistory,
            };
            mergedMap.set(lr.id, nextRec);
            pendingSyncToCloud.push(nextRec);
          } else {
            const localTs = lr.updatedAt || lr.createdAt || '';
            const cloudTs = existingCloud.updatedAt || existingCloud.createdAt || '';
            if (localTs >= cloudTs) {
              const nextRec: DealReminderRecord = {
                ...lr,
                notes: lr.notes || existingCloud.notes,
                history: mergedHistory,
              };
              mergedMap.set(lr.id, nextRec);
              if (localTs > cloudTs || mergedHistory.length !== (existingCloud.history?.length || 0)) {
                pendingSyncToCloud.push(nextRec);
              }
            } else {
              const mergedRec: DealReminderRecord = {
                ...existingCloud,
                notes: existingCloud.notes || lr.notes,
                history: mergedHistory,
              };
              mergedMap.set(lr.id, mergedRec);
              if (mergedHistory.length > (existingCloud.history?.length || 0)) {
                pendingSyncToCloud.push(mergedRec);
              }
            }
          }
        }
      }

      const mergedList = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );

      // Auto-reparación / Auto-sincronización con la nube para Deals locales pendientes
      if (pendingSyncToCloud.length > 0 && isProjectContextCurrent(projectCtx)) {
        for (let i = 0; i < pendingSyncToCloud.length; i += 400) {
          const chunk = pendingSyncToCloud.slice(i, i + 400);
          try {
            const batch = writeBatch(db);
            for (const item of chunk) {
              batch.set(doc(db, DEAL_REMINDERS_COLLECTION, item.id), sanitizeForFirestore(item), {
                merge: true,
              });
            }
            batch.commit().catch((errCloud) => {
              console.warn('[DealReminderService] Auto-sincronización pendiente:', errCloud);
            });
          } catch {}
        }
      }

      if (mergedList.length > 0 && isProjectContextCurrent(projectCtx)) {
        saveLocalDealRemindersCache(mergedList);
        return mergedList;
      }
      // Firestore respondió OK con 0 documentos y no hay caché local -> respetar colección vacía sin inyectar semillas
      return [];
    }
  } catch (err) {
    console.warn('[DealReminderService] Modo offline o Firestore no disponible. Usando caché local blindada.', err);
  }

  // Fallback: leer de caché local blindada
  if (localRecords.length > 0) {
    return localRecords;
  }

  // Inicializar con semillas SOLO si es primera ejecución absoluta y no hay flag de inicio
  const isInitialized = readProjectScopedStorage(LOCAL_DEAL_REMINDERS_INIT_KEY);
  if (!isInitialized && localRecords.length === 0) {
    saveLocalDealRemindersCache(SEED_DEAL_REMINDERS);
    return SEED_DEAL_REMINDERS;
  }

  return [];
}

/**
 * Guarda o actualiza un recordatorio de Deal con sanitización estricta
 */
export async function saveDealReminder(deal: DealReminderRecord): Promise<void> {
  const projectCtx = captureProjectContext();
  // 1. Actualizar caché local inmediatamente en todos los almacenes redundantes
  const current = getLocalDealRemindersCache();
  const existingIndex = current.findIndex((d) => d.id === deal.id);
  const updatedDeal: DealReminderRecord = {
    ...deal,
    updatedAt: deal.updatedAt || new Date().toISOString(),
  };
  let updatedList: DealReminderRecord[];

  if (existingIndex >= 0) {
    updatedList = [...current];
    updatedList[existingIndex] = updatedDeal;
  } else {
    updatedList = [updatedDeal, ...current];
  }

  saveLocalDealRemindersCache(updatedList);

  if (isAppOffline()) {
    if (!isFlushingOfflineQueueNow()) {
      await enqueueOfflineAction('save_deal_reminder', updatedDeal, {
        entityKey: `deal_reminder:${updatedDeal.id}`,
      });
    }
    return;
  }

  // 2. Sincronizar en Cloud Firestore con sanitización para evitar errores de undefined
  if (isProjectContextCurrent(projectCtx)) {
    const cloudRes = await pushDealReminderToCloud(updatedDeal);
    if (cloudRes.success) {
      await removeQueuedOfflineActionsByEntity([`deal_reminder:${updatedDeal.id}`]).catch(() => {});
    } else if (!isFlushingOfflineQueueNow()) {
      console.warn('[DealReminderService] Error sincronizando con Firestore (encolado offline):', cloudRes.error);
      await enqueueOfflineAction('save_deal_reminder', updatedDeal, {
        entityKey: `deal_reminder:${updatedDeal.id}`,
      });
    }
  }
}

/**
 * Envía directamente un recordatorio de Deal a Firestore (usado online y durante flush offline).
 */
export async function pushDealReminderToCloud(
  deal: DealReminderRecord
): Promise<{ success: boolean; error?: string }> {
  try {
    const { db, isReady, error } = getFirestoreInstance();
    if (!isReady || !db) {
      return { success: false, error: error || 'Firestore no disponible' };
    }
    await ensureFirebaseAuthSession().catch(() => false);
    const docRef = doc(db, DEAL_REMINDERS_COLLECTION, deal.id);
    const sanitized = sanitizeForFirestore(deal) as Record<string, any>;
    if (deal.snoozedUntil === undefined) {
      sanitized.snoozedUntil = deleteField();
    }
    if (deal.lastReminderSentAt === undefined) {
      sanitized.lastReminderSentAt = deleteField();
    }
    await setDoc(docRef, sanitized, { merge: true });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al subir Deal Reminder a Firestore' };
  }
}

/**
 * Envía directamente la eliminación de un recordatorio de Deal a Firestore.
 */
export async function pushDealReminderDeleteToCloud(
  dealId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { db, isReady, error } = getFirestoreInstance();
    if (!isReady || !db) {
      return { success: false, error: error || 'Firestore no disponible' };
    }
    await ensureFirebaseAuthSession().catch(() => false);
    await deleteDoc(doc(db, DEAL_REMINDERS_COLLECTION, dealId));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al eliminar Deal Reminder en Firestore' };
  }
}

export interface DealEventMutationOptions {
  idempotencyKey?: string;
  timestampIso?: string;
}

/**
 * Item 12: Consulta la bitácora completa de un DealReminder combinando eventos
 * embebidos heredados y el almacén normalizado `entity_events`, ordenado cronológicamente.
 */
export async function getDealReminderHistoryEvents(dealId: string): Promise<EntityHistoryEvent[]> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  return mergeAndQueryEntityEvents('DEAL_REMINDER', dealId, deal?.history || []);
}

/**
 * Actualiza el estado de un Deal (Aprobado, Rechazado, Requiere Info, etc.) y añade una nota a la bitácora
 * de forma atómica e idempotente (Item 12).
 */
export async function updateDealReminderStatus(
  dealId: string,
  newStatus: DealReminderStatus,
  author: string,
  comment?: string,
  options?: DealEventMutationOptions
): Promise<void> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  if (!deal) return;

  const nowIso = options?.timestampIso || new Date().toISOString();
  const idempKey =
    options?.idempotencyKey ||
    `deal_status_${dealId}_${newStatus}_${author || 'Usuario'}_${comment || ''}_${nowIso.slice(0, 19)}`;

  const existingNote = (deal.history || []).find((h) => h.id === idempKey);
  if (existingNote && deal.status === newStatus) {
    return;
  }

  const newNote: DealHistoryNote = {
    id: idempKey,
    date: nowIso,
    author: author || 'Usuario',
    action: 'STATUS_CHANGED',
    comment: comment || `Estado actualizado a: ${newStatus}`,
  };

  const updatedDeal: DealReminderRecord = {
    ...deal,
    status: newStatus,
    updatedAt: nowIso,
    history: [newNote, ...(deal.history || [])],
  };

  const atomicRes = await appendEntityEventAtomic({
    entityType: 'DEAL_REMINDER',
    entityId: dealId,
    actionOrStage: 'STATUS_CHANGED',
    author: author || 'Usuario',
    comment: newNote.comment,
    createdAt: nowIso,
    eventId: idempKey,
    idempotencyKey: idempKey,
    metadata: { previousStatus: deal.status, newStatus },
    collectionName: 'deal_reminders',
    updatedEntity: updatedDeal,
  });

  if (!atomicRes.success) {
    throw new Error(atomicRes.error || 'No se pudo confirmar el cambio de estado atómico del Deal.');
  }

  if (!atomicRes.wasDuplicate) {
    await saveDealReminder(updatedDeal);
  }
}

/**
 * Registra únicamente que el recordatorio fue COPIADO al portapapeles (`lastReminderCopiedAt`).
 * NO incrementa `reminderCount` (envíos confirmados) ni modifica `lastReminderSentAt`.
 */
export async function recordDealReminderCopied(
  dealId: string,
  author: string,
  options?: DealEventMutationOptions
): Promise<DealReminderRecord | null> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  if (!deal) return null;

  const nowIso = options?.timestampIso || new Date().toISOString();
  const idempKey =
    options?.idempotencyKey || `hist-copy-${dealId}-${author || 'Usuario'}-${nowIso}`;

  if ((deal.history || []).some((h) => h.id === idempKey)) {
    return deal;
  }

  const copyNumber = (deal.reminderCopyCount || 0) + 1;

  const newNote: DealHistoryNote = {
    id: idempKey,
    date: nowIso,
    author: author || 'Usuario',
    action: 'REMINDER_COPIED',
    comment: `Borrador de recordatorio (copia #${copyNumber}) copiado al portapapeles para ${
      deal.escalationChannel === 'VELOCITY_HUB' ? 'Cisco Velocity Hub' : deal.amContactName || 'AM Cisco'
    }. Pendiente confirmación de envío.`,
  };

  const updatedDeal: DealReminderRecord = {
    ...deal,
    reminderCopyCount: copyNumber,
    lastReminderCopiedAt: nowIso,
    updatedAt: nowIso,
    history: [newNote, ...(deal.history || [])],
  };

  const atomicRes = await appendEntityEventAtomic({
    entityType: 'DEAL_REMINDER',
    entityId: dealId,
    actionOrStage: 'REMINDER_COPIED',
    author: author || 'Usuario',
    comment: newNote.comment,
    createdAt: nowIso,
    eventId: idempKey,
    idempotencyKey: idempKey,
    metadata: { copyNumber },
    collectionName: 'deal_reminders',
    updatedEntity: updatedDeal,
  });

  if (!atomicRes.success) {
    throw new Error(atomicRes.error || 'Fallo al registrar evento REMINDER_COPIED.');
  }

  if (!atomicRes.wasDuplicate) {
    await saveDealReminder(updatedDeal);
  }
  return updatedDeal;
}

/**
 * Registra la confirmación explícita de que el correo de recordatorio fue ENVIADO.
 * Actualiza `lastReminderSentAt`, incrementa `reminderCount` y añade un evento `REMINDER_SENT`.
 */
export async function confirmDealReminderSent(
  dealId: string,
  author: string,
  source: 'MANUAL_CONFIRMATION' | 'CLOUDFLARE_EMAIL' = 'MANUAL_CONFIRMATION',
  options?: DealEventMutationOptions
): Promise<DealReminderRecord | null> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  if (!deal) return null;

  const nowIso = options?.timestampIso || new Date().toISOString();
  const idempKey =
    options?.idempotencyKey || `hist-sent-${dealId}-${source}-${author || 'Usuario'}-${nowIso}`;

  if ((deal.history || []).some((h) => h.id === idempKey)) {
    return deal;
  }

  const reminderNumber = (deal.reminderCount || 0) + 1;

  const newNote: DealHistoryNote = {
    id: idempKey,
    date: nowIso,
    author: author || 'Usuario',
    action: 'REMINDER_SENT',
    comment: `Envío de recordatorio #${reminderNumber} confirmado (${
      source === 'CLOUDFLARE_EMAIL' ? 'Despacho directo Cloudflare Email' : 'Confirmación manual de envío'
    }) a ${
      deal.escalationChannel === 'VELOCITY_HUB' ? 'Cisco Velocity Hub' : deal.amContactName || 'AM Cisco'
    }.`,
  };

  const updatedDeal: DealReminderRecord = {
    ...deal,
    reminderCount: reminderNumber,
    lastReminderSentAt: nowIso,
    lastSentConfirmationSource: source,
    updatedAt: nowIso,
    history: [newNote, ...(deal.history || [])],
  };

  const atomicRes = await appendEntityEventAtomic({
    entityType: 'DEAL_REMINDER',
    entityId: dealId,
    actionOrStage: 'REMINDER_SENT',
    author: author || 'Usuario',
    comment: newNote.comment,
    createdAt: nowIso,
    eventId: idempKey,
    idempotencyKey: idempKey,
    metadata: { reminderNumber, source },
    collectionName: 'deal_reminders',
    updatedEntity: updatedDeal,
  });

  if (!atomicRes.success) {
    throw new Error(atomicRes.error || 'Fallo al registrar confirmación de envío de recordatorio.');
  }

  if (!atomicRes.wasDuplicate) {
    await saveDealReminder(updatedDeal);
  }
  return updatedDeal;
}

/**
 * Alias de compatibilidad para confirmación explícita de envío de recordatorio.
 */
export async function recordDealReminderSent(dealId: string, author: string): Promise<void> {
  await confirmDealReminderSent(dealId, author, 'MANUAL_CONFIRMATION');
}

/**
 * Pospone (Snooze) un recordatorio de Deal hasta una fecha/hora específica.
 * Si el usuario presiona "Recordar más tarde" o la "X", se pospone automáticamente.
 */
export async function snoozeDealReminder(
  dealId: string,
  snoozeUntilIso: string,
  author: string,
  reason: string = 'Recordatorio pospuesto',
  options?: DealEventMutationOptions
): Promise<void> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  if (!deal) return;

  const nowIso = options?.timestampIso || new Date().toISOString();
  const idempKey =
    options?.idempotencyKey || `hist-snooze-${dealId}-${snoozeUntilIso}-${author || 'Usuario'}`;

  if ((deal.history || []).some((h) => h.id === idempKey) && deal.snoozedUntil === snoozeUntilIso) {
    return;
  }

  const snoozeFormatted = new Date(snoozeUntilIso).toLocaleTimeString('es-CL', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const newNote: DealHistoryNote = {
    id: idempKey,
    date: nowIso,
    author: author || 'Usuario',
    action: 'NOTE_ADDED',
    comment: `${reason} hasta las ${snoozeFormatted} (${new Date(snoozeUntilIso).toLocaleDateString('es-CL')}).`,
  };

  const updatedDeal: DealReminderRecord = {
    ...deal,
    snoozedUntil: snoozeUntilIso,
    lastPopupDismissedAt: nowIso,
    updatedAt: nowIso,
    history: [newNote, ...(deal.history || [])],
  };

  const atomicRes = await appendEntityEventAtomic({
    entityType: 'DEAL_REMINDER',
    entityId: dealId,
    actionOrStage: 'SNOOZED',
    author: author || 'Usuario',
    comment: newNote.comment,
    createdAt: nowIso,
    eventId: idempKey,
    idempotencyKey: idempKey,
    metadata: { snoozedUntil: snoozeUntilIso, reason },
    collectionName: 'deal_reminders',
    updatedEntity: updatedDeal,
  });

  if (!atomicRes.success) {
    throw new Error(atomicRes.error || 'Fallo al posponer recordatorio de Deal.');
  }

  if (!atomicRes.wasDuplicate) {
    await saveDealReminder(updatedDeal);
  }
}

/**
 * Marca los descuentos del Deal como formalmente aprobados por Cisco.
 * Esta acción DETIENE definitivamente los pop-ups para este Deal ("parar los pop up").
 */
export async function markDealDiscountsApproved(
  dealId: string,
  author: string,
  note: string = 'Descuentos aprobados por Cisco',
  options?: DealEventMutationOptions
): Promise<void> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  if (!deal) return;

  const nowIso = options?.timestampIso || new Date().toISOString();
  const idempKey =
    options?.idempotencyKey || `hist-approved-${dealId}-${author || 'Usuario'}-${note}`;

  if ((deal.history || []).some((h) => h.id === idempKey) && deal.status === 'APPROVED') {
    return;
  }

  const newNote: DealHistoryNote = {
    id: idempKey,
    date: nowIso,
    author: author || 'Usuario',
    action: 'STATUS_CHANGED',
    comment: `✅ ${note}. Pop-ups de recordatorio finalizados.`,
  };

  const updatedDeal: DealReminderRecord = {
    ...deal,
    status: 'APPROVED',
    discountsApprovedAt: nowIso,
    snoozedUntil: undefined,
    updatedAt: nowIso,
    history: [newNote, ...(deal.history || [])],
  };

  const atomicRes = await appendEntityEventAtomic({
    entityType: 'DEAL_REMINDER',
    entityId: dealId,
    actionOrStage: 'STATUS_CHANGED',
    author: author || 'Usuario',
    comment: newNote.comment,
    createdAt: nowIso,
    eventId: idempKey,
    idempotencyKey: idempKey,
    metadata: { status: 'APPROVED', discountsApprovedAt: nowIso },
    collectionName: 'deal_reminders',
    updatedEntity: updatedDeal,
  });

  if (!atomicRes.success) {
    throw new Error(atomicRes.error || 'Fallo al aprobar descuentos del Deal.');
  }

  if (!atomicRes.wasDuplicate) {
    await saveDealReminder(updatedDeal);
  }
}

/**
 * Retorna todos los Deals que actualmente requieren mostrar un Pop-up en Cisco Automated
 */
export async function getDealsDueForPopup(now: Date = new Date()): Promise<DealReminderRecord[]> {
  const allDeals = await getDealReminders();
  return allDeals.filter((d) => checkDealPopupDue(d, now).isDue);
}

/**
 * Dispara la notificación offline por correo a través del endpoint de Cloudflare Pages
 * Destinatario por defecto: mauricio.skill@intcomex.com
 */
export async function triggerOfflineEmailNotification(
  deal: DealReminderRecord,
  recipientEmail: string = 'mauricio.skill@intcomex.com'
): Promise<{ success: boolean; message: string }> {
  try {
    const payloadObj = {
      reminderId: deal.id,
      dealId: deal.dealId,
      recipientEmail: recipientEmail.trim() || deal.notificationEmail || 'mauricio.skill@intcomex.com',
      partnerName: deal.partnerName,
      endCustomerName: deal.endCustomerName,
      escalationChannel: deal.escalationChannel,
      amContactName: deal.amContactName,
      vfTicketNumber: deal.vfTicketNumber,
      notes: deal.notes,
      estimatedTotalUsd: deal.estimatedTotalUsd,
    };

    const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : undefined;
    if (pyApi?.edge_deal_reminder) {
      const headers = getEdgeSessionHeaders() as Record<string, string>;
      const desktopRes = await pyApi.edge_deal_reminder(
        JSON.stringify(payloadObj),
        headers['X-Session-Token'] || ''
      );
      if (desktopRes?.success) {
        return { success: true, message: desktopRes.message || 'Correo offline despachado exitosamente.' };
      }
      if (desktopRes?.error) {
        return { success: false, message: desktopRes.error };
      }
    }

    const res = await fetch(resolveEdgeApiUrl('/api/deal-reminder-cron'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
      body: JSON.stringify(payloadObj),
    });

    if (res.ok) {
      const data = (await res.json()) as any;
      return { success: true, message: data.message || 'Correo offline despachado exitosamente.' };
    }

    const errData = (await res.json().catch(() => ({}))) as any;
    return {
      success: false,
      message: errData.error || `Error HTTP ${res.status} despachando correo offline.`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error de red contactando servicio de correo Cloudflare.',
    };
  }
}

/**
 * Agrega una nota de seguimiento personalizada a la bitácora del Deal
 */
export async function addDealHistoryNote(
  dealId: string,
  author: string,
  comment: string,
  options?: DealEventMutationOptions
): Promise<void> {
  const allDeals = getLocalDealRemindersCache();
  const deal = allDeals.find((d) => d.id === dealId);
  if (!deal) return;

  const nowIso = options?.timestampIso || new Date().toISOString();
  const idempKey =
    options?.idempotencyKey || `hist-note-${dealId}-${author || 'Usuario'}-${comment.trim()}-${nowIso.slice(0, 19)}`;

  if ((deal.history || []).some((h) => h.id === idempKey)) {
    return;
  }

  const newNote: DealHistoryNote = {
    id: idempKey,
    date: nowIso,
    author: author || 'Usuario',
    action: 'NOTE_ADDED',
    comment: comment.trim(),
  };

  const updatedDeal: DealReminderRecord = {
    ...deal,
    updatedAt: nowIso,
    history: [newNote, ...(deal.history || [])],
  };

  const atomicRes = await appendEntityEventAtomic({
    entityType: 'DEAL_REMINDER',
    entityId: dealId,
    actionOrStage: 'NOTE_ADDED',
    author: author || 'Usuario',
    comment: newNote.comment,
    createdAt: nowIso,
    eventId: idempKey,
    idempotencyKey: idempKey,
    collectionName: 'deal_reminders',
    updatedEntity: updatedDeal,
  });

  if (!atomicRes.success) {
    throw new Error(atomicRes.error || 'Fallo al agregar nota al historial del Deal.');
  }

  if (!atomicRes.wasDuplicate) {
    await saveDealReminder(updatedDeal);
  }
}

/**
 * Elimina un recordatorio de Deal
 */
export async function deleteDealReminder(dealId: string): Promise<void> {
  // Registrar lápida (tombstone) para que no resucite en sincronizaciones cloud o recargas
  addDeletedDealReminderId(dealId);

  const current = getLocalDealRemindersCache();
  const updatedList = current.filter((d) => d.id !== dealId);
  saveLocalDealRemindersCache(updatedList);
  deleteCollectionRecord('deal_reminders', dealId).catch(() => {});

  if (isAppOffline()) {
    if (!isFlushingOfflineQueueNow()) {
      await enqueueOfflineAction('delete_deal_reminder', { id: dealId }, {
        entityKey: `deal_reminder:${dealId}`,
      });
    }
    return;
  }

  const cloudRes = await pushDealReminderDeleteToCloud(dealId);
  if (cloudRes.success) {
    await removeQueuedOfflineActionsByEntity([`deal_reminder:${dealId}`]).catch(() => {});
  } else if (
    !isFlushingOfflineQueueNow() &&
    !/permission-denied|insufficient permissions|permisos insuficientes/i.test(String(cloudRes.error || ''))
  ) {
    console.warn('[DealReminderService] Error eliminando en Firestore, encolado tombstone:', cloudRes.error);
    await enqueueOfflineAction('delete_deal_reminder', { id: dealId }, {
      entityKey: `deal_reminder:${dealId}`,
    });
  }
}

/**
 * Helper para crear un DealReminderRecord a partir del Estimate actualmente procesado
 */
export function createDealReminderFromEstimate(
  estimate: ProcessedEstimateResult,
  escalationChannel: DealEscalationChannel,
  author: string,
  options?: {
    amContactName?: string;
    amContactEmail?: string;
    vfTicketNumber?: string;
    notes?: string;
    targetDiscountPct?: number;
  }
): DealReminderRecord {
  const header = estimate.headerInfo || ({} as any);
  const cleanDealId = (header.dealId || 'DEAL-MANUAL').trim();
  const partnerName = (header.companyName || 'Partner Intcomex').trim();
  const endCustomerName = (header.customerName || header.endUser || 'Cliente Final').trim();
  const nowIso = new Date().toISOString();
  const id = `DEAL-REM-${cleanDealId.replace(/[^A-Za-z0-9_-]/g, '')}-${Date.now().toString().slice(-4)}`;

  return {
    id,
    dealId: cleanDealId,
    partnerName,
    endCustomerName,
    escalationChannel,
    amContactName: options?.amContactName,
    amContactEmail: options?.amContactEmail,
    vfTicketNumber: options?.vfTicketNumber,
    targetDiscountPct: options?.targetDiscountPct,
    estimatedTotalUsd: estimate.calculatedProductTotal || estimate.originalProductTotal || 0,
    estimateId: header.estimateId || header.quoteName || '',
    notes: options?.notes,
    status: 'PENDING_APPROVAL',
    escalatedAt: nowIso,
    reminderCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: author || 'Usuario',
    history: [
      {
        id: `hist-${Date.now()}`,
        date: nowIso,
        author: author || 'Usuario',
        action: 'CREATED',
        comment: `Recordatorio creado desde el Estimate ${header.estimateId || ''} escalado a ${
          escalationChannel === 'VELOCITY_HUB' ? 'Cisco Velocity Hub' : 'AM Cisco'
        }.`,
      },
    ],
  };
}
