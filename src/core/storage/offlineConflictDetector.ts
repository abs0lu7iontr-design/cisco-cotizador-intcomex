// ============================================================================
// CISCO AUTOMATED - OFFLINE CONCURRENCY & CONFLICT DETECTOR (v2.22.0)
// Detects multi-user edit conflicts when syncing offline queued actions with the cloud.
// Provides 3-way conflict resolution: Keep Cloud, Overwrite Local, or Fork Version.
// ============================================================================

import { persistOfflineQueueItem, type OfflineQueueItem, type OfflineActionType } from './offlineSyncQueue';
import { notifyOfflineQueueChanged } from './offlineModeManager';
import { idbGet, idbDelete, STORES } from './indexedDbStorage';
import { buildEstimateDocId, getCloudEstimateHeader } from '../../modules/cloud/firestoreService';
import { CloudEstimateRecord } from '../../modules/cloud/types';

export interface ConflictRecordSummary {
  id: string;
  title: string;
  author: string;
  timestamp: string;
  amountUsd?: number;
  itemsCount?: number;
  versionTag?: string;
  stageOrStatus?: string;
}

export interface OfflineConflictItem {
  queueItemId: string;
  action: OfflineActionType;
  entityKey: string;
  entityTitle: string;
  conflictReason: string;
  local: ConflictRecordSummary;
  remote: ConflictRecordSummary;
  rawLocalPayload: any;
  rawRemoteSnapshot: any;
}

export type ConflictResolutionMode = 'keep_cloud' | 'overwrite_local' | 'fork_version';

export interface OfflineConflictCheckResult {
  conflicts: OfflineConflictItem[];
  unverified: Array<{ id: string; label: string; error: string }>;
}

/**
 * Inspecciona un ítem de la cola offline y verifica si existe una colisión concurrente
 * con los datos existentes en la nube o en la caché sincronizada.
 */
export async function checkItemConflict(
  item: OfflineQueueItem,
  prefetchedCloudEstimates?: CloudEstimateRecord[],
  prefetchedBoTrackings?: any[],
  options?: { bypassOfflineGate?: boolean }
): Promise<OfflineConflictItem | null> {
  if (item.payload?._forceOverwrite) {
    return null; // El usuario ya autorizó explícitamente forzar la sobrescritura
  }

  const itemCreatedTs = item.createdAt || Date.now();

  // 1. Conflicto en Cotizaciones (save_estimate)
  if (item.action === 'save_estimate') {
    const localRec = item.payload?.record || item.payload;
    const estId = localRec?.estimateId || localRec?.headerInfo?.estimateId || localRec?.id;
    if (!estId || localRec?.isLocalOnly) return null;

    try {
      const docId = buildEstimateDocId(localRec.estimateId, localRec.dealId, localRec.originalFileName);
      const remoteRec = prefetchedCloudEstimates
        ? prefetchedCloudEstimates.find((record) => record.id === docId || (estId !== 'NA' && record.estimateId === estId))
        : await getCloudEstimateHeader(docId, { bypassOfflineGate: Boolean(options?.bypassOfflineGate) });

      if (remoteRec) {
        const remoteCreatedTs = remoteRec.createdAt ? new Date(remoteRec.createdAt).getTime() : 0;
        const remoteUpdatedTs = (remoteRec as any).updatedAt
          ? new Date((remoteRec as any).updatedAt).getTime()
          : remoteCreatedTs;

        // Se considera conflicto real cuando difiere versión/monto/ítems o otro usuario actualizó después
        const remoteIsNewer = remoteUpdatedTs > itemCreatedTs + 2000;
        const versionsDiffer =
          remoteRec.activeVersion !== undefined &&
          localRec.activeVersion !== undefined &&
          remoteRec.activeVersion > localRec.activeVersion;

        const amountDiffers =
          Math.abs((remoteRec.currentAmount || 0) - (localRec.currentAmount || 0)) > 0.05;
        const localItemsCount = localRec.itemsCount || (localRec.items || []).length;
        const remoteItemsCount = remoteRec.itemsCount || (remoteRec.items || []).length;
        const itemsCountDiffers = localItemsCount !== remoteItemsCount;

        const localAuthor = String(localRec.creator?.username || '').trim().toLowerCase();
        const remoteAuthor = String(remoteRec.creator?.username || '').trim().toLowerCase();
        const differentAuthor = Boolean(localAuthor && remoteAuthor && localAuthor !== remoteAuthor);

        const localCreatedRaw = (localRec as any).createdAt;
        const localCreatedTs =
          typeof localCreatedRaw === 'number'
            ? localCreatedRaw
            : localCreatedRaw
            ? new Date(localCreatedRaw).getTime()
            : 0;
        const safeLocalCreatedTs = Number.isFinite(localCreatedTs) ? localCreatedTs : 0;

        const hasMaterialDiff = versionsDiffer || amountDiffers || itemsCountDiffers || differentAuthor;
        const expected = item.payload?.options?.expectedCloudRevision || localRec.cloudBaseRevision;
        const matchesExpected = expected && (remoteRec.lastOperationId ?? null) === expected.operationId &&
          (remoteRec.activeVersion ?? null) === expected.version;
        const sameOperation = Boolean(remoteRec.lastOperationId && remoteRec.lastOperationId === item.payload?.options?.operationId);
        if (sameOperation || (matchesExpected && !versionsDiffer)) return null;
        if (
          (expected && !matchesExpected) ||
          versionsDiffer ||
          (remoteIsNewer && hasMaterialDiff) ||
          (amountDiffers && remoteCreatedTs > safeLocalCreatedTs)
        ) {
          return {
            queueItemId: item.id,
            action: item.action,
            entityKey: estId,
            entityTitle: `Cotización CCW #${estId} (${localRec.clientFinalName || 'Cliente'})`,
            conflictReason: versionsDiffer
              ? `La nube tiene una versión más avanzada (v${remoteRec.activeVersion}) que tu versión local (v${localRec.activeVersion}).`
              : `La nube fue actualizada después de que guardaste tu copia local offline.`,
            local: {
              id: estId,
              title: localRec.clientFinalName || 'Cliente Local',
              author: localRec.creator?.fullName || localRec.creator?.username || 'Tú (Offline)',
              timestamp: new Date(itemCreatedTs).toLocaleString('es-CL'),
              amountUsd: localRec.currentAmount || 0,
              itemsCount: localItemsCount,
              versionTag: localRec.activeVersionTag || `v${localRec.activeVersion ?? 1}`,
            },
            remote: {
              id: estId,
              title: remoteRec.clientFinalName || 'Cliente Remoto',
              author: remoteRec.creator?.fullName || remoteRec.creator?.username || 'Usuario en Nube',
              timestamp: new Date(remoteUpdatedTs || remoteCreatedTs).toLocaleString('es-CL'),
              amountUsd: remoteRec.currentAmount || 0,
              itemsCount: remoteItemsCount,
              versionTag: remoteRec.activeVersionTag || `v${remoteRec.activeVersion ?? 1}`,
            },
            rawLocalPayload: localRec,
            rawRemoteSnapshot: remoteRec,
          };
        }
      }
    } catch (e) {
      if (options?.bypassOfflineGate) throw e;
      // Si falla la consulta a la nube (sin red), no se puede determinar conflicto
      console.warn('[ConflictDetector] No se pudo verificar versión remota para', estId, e);
    }
  }

  // 2. Conflicto en Tracking de Back Order (save_bo_tracking)
  if (item.action === 'save_bo_tracking') {
    const localOrder = item.payload?.record || item.payload;
    const orderId = localOrder?.id;
    if (!orderId) return null;

    try {
      const tracking = await import('../../modules/bo/boTrackingService');
      const existing = prefetchedBoTrackings
        ? prefetchedBoTrackings.find((order) => order.id === orderId)
        : options?.bypassOfflineGate ? await tracking.getCloudBoTrackingForConflict(orderId)
          : (await tracking.getBoTrackings()).find((order) => order.id === orderId);
      if (existing) {
        const existingTs = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
        if (existingTs > itemCreatedTs + 3000 && existing.currentStage !== localOrder.currentStage) {
          return {
            queueItemId: item.id,
            action: item.action,
            entityKey: orderId,
            entityTitle: `Orden Back Order ${localOrder.endCustomerName || orderId}`,
            conflictReason: `La etapa logística en la nube (${existing.currentStage}) es diferente a la guardada offline (${localOrder.currentStage}).`,
            local: {
              id: orderId,
              title: localOrder.endCustomerName || 'Cliente',
              author: 'Tú (Offline)',
              timestamp: new Date(itemCreatedTs).toLocaleString('es-CL'),
              stageOrStatus: localOrder.currentStage,
            },
            remote: {
              id: orderId,
              title: existing.endCustomerName || 'Cliente',
              author: 'Logística / Nube',
              timestamp: new Date(existingTs).toLocaleString('es-CL'),
              stageOrStatus: existing.currentStage,
            },
            rawLocalPayload: localOrder,
            rawRemoteSnapshot: existing,
          };
        }
      }
    } catch (error) {
      if (options?.bypassOfflineGate) throw error;
    }
  }

  return null;
}

/**
 * Escanea la totalidad de la cola offline y devuelve los conflictos encontrados,
 * pre-cargando snapshots en lote para evitar latencia O(N) en la UI.
 */
export async function detectAllOfflineConflicts(
  queueItems: OfflineQueueItem[],
  options?: { bypassOfflineGate?: boolean }
): Promise<OfflineConflictCheckResult> {
  const conflicts: OfflineConflictItem[] = [];
  const unverified: OfflineConflictCheckResult['unverified'] = [];
  let prefetchedTrackings: any[] | undefined;
  const seenEstimates = new Set<string>();

  if (!options?.bypassOfflineGate && queueItems.some((i) => i.action === 'save_bo_tracking' && !i.payload?._forceOverwrite)) {
    try {
      const { getBoTrackings } = await import('../../modules/bo/boTrackingService');
      prefetchedTrackings = await getBoTrackings(Boolean(options?.bypassOfflineGate), {
        bypassOfflineGate: Boolean(options?.bypassOfflineGate),
      });
    } catch {}
  }

  for (const item of queueItems) {
    try {
      if (item.action === 'save_estimate') {
        const record = item.payload?.record || item.payload;
        const docId = buildEstimateDocId(record?.estimateId, record?.dealId, record?.originalFileName);
        // La primera revisión pendiente es la única que se compara con la versión actual de la nube.
        if (seenEstimates.has(docId)) continue;
        seenEstimates.add(docId);
      }
      const conflict = await checkItemConflict(item, undefined, prefetchedTrackings, options);
      if (conflict) {
        conflicts.push(conflict);
      }
    } catch (err) {
      unverified.push({ id: item.id, label: item.summary || item.moduleLabel || item.id,
        error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { conflicts, unverified };
}

/**
 * Aplica la resolución de un conflicto detectado:
 * 1. 'keep_cloud': Descarta el cambio offline conflictivo de la cola.
 * 2. 'overwrite_local': Marca el ítem para sobrescribir forzadamente en la nube.
 * 3. 'fork_version': Duplica o incrementa la versión para preservar ambos sin pérdida de datos.
 */
export async function resolveOfflineConflict(
  conflict: OfflineConflictItem,
  resolution: ConflictResolutionMode
): Promise<{ success: boolean; message: string }> {
  try {
    const existingItem = await idbGet<OfflineQueueItem>(STORES.OFFLINE_QUEUE, conflict.queueItemId);
    if (!existingItem) {
      return { success: false, message: 'El elemento ya no se encuentra en la cola offline.' };
    }

    if (resolution === 'keep_cloud') {
      // 1. Conservar versión de la nube: descartar ítem local de la cola
      await idbDelete(STORES.OFFLINE_QUEUE, conflict.queueItemId);
      notifyOfflineQueueChanged();
      return {
        success: true,
        message: `Se conservó la versión de la nube. El cambio offline de "${conflict.entityTitle}" fue descartado con seguridad.`,
      };
    }

    if (resolution === 'overwrite_local') {
      // 2. Sobrescribir con versión local: alinear revisión remota y avanzar versión si la actual ya existe en detailManifest
      const remoteExpectedRevision = conflict.rawRemoteSnapshot
        ? {
            operationId:
              typeof conflict.rawRemoteSnapshot.lastOperationId === 'string'
                ? conflict.rawRemoteSnapshot.lastOperationId
                : null,
            version:
              typeof conflict.rawRemoteSnapshot.activeVersion === 'number'
                ? conflict.rawRemoteSnapshot.activeVersion
                : null,
          }
        : undefined;
      const cleanRecord = existingItem.payload?.record
        ? (() => {
            const { note: _dropNote, ...rest } = existingItem.payload.record;
            if (conflict.action === 'save_estimate' && conflict.rawRemoteSnapshot) {
              const remoteVer = Number(conflict.rawRemoteSnapshot.activeVersion ?? 0);
              const localVer = Number(rest.activeVersion ?? 1);
              if (remoteVer >= localVer) {
                const nextVer = remoteVer + 1;
                return {
                  ...rest,
                  activeVersion: nextVer,
                  activeVersionTag: `v${nextVer}`,
                };
              }
            }
            return rest;
          })()
        : undefined;
      const updatedItem: OfflineQueueItem = {
        ...existingItem,
        retryCount: 0,
        lastError: undefined,
        updatedAt: Date.now(),
        payload: {
          ...existingItem.payload,
          ...(cleanRecord ? { record: cleanRecord } : {}),
          options: {
            ...(existingItem.payload?.options || {}),
            autoIncrementIfExisting: false,
            ...(remoteExpectedRevision ? { expectedCloudRevision: remoteExpectedRevision } : {}),
          },
          _forceOverwrite: true,
        },
        summary: existingItem.summary?.startsWith('[Sobrescritura Forzada]')
          ? existingItem.summary
          : `[Sobrescritura Forzada] ${existingItem.summary || conflict.entityTitle}`,
      };
      await persistOfflineQueueItem(updatedItem);
      notifyOfflineQueueChanged();
      return {
        success: true,
        message: `Se configuró la versión local para sobrescribir con prioridad en la nube.`,
      };
    }

    if (resolution === 'fork_version') {
      // 3. Crear nueva versión derivada (Cero Pérdida)
      if (conflict.action === 'save_estimate') {
        const localRec = existingItem.payload?.record || existingItem.payload;
        const { note: _omitRootNote, id: _omitRootId, ...safeLocalRec } = localRec || {};
        const nextVersionNum =
          Math.max(
            Number(conflict.rawRemoteSnapshot?.activeVersion ?? 1),
            Number(localRec?.activeVersion ?? 1)
          ) + 1;
        const forkTag = `v${nextVersionNum}`;
        const forkNote = `Versión bifurcada automáticamente tras sincronización offline (${new Date().toLocaleDateString('es-CL')})`;
        const forkedRecord = {
          ...safeLocalRec,
          activeVersion: nextVersionNum,
          activeVersionTag: forkTag,
        };

        const remoteExpectedRevision = conflict.rawRemoteSnapshot
          ? {
              operationId:
                typeof conflict.rawRemoteSnapshot.lastOperationId === 'string'
                  ? conflict.rawRemoteSnapshot.lastOperationId
                  : null,
              version:
                typeof conflict.rawRemoteSnapshot.activeVersion === 'number'
                  ? conflict.rawRemoteSnapshot.activeVersion
                  : null,
            }
          : undefined;
        const updatedItem: OfflineQueueItem = {
          ...existingItem,
          retryCount: 0,
          lastError: undefined,
          updatedAt: Date.now(),
          payload: {
            ...existingItem.payload,
            record: forkedRecord,
            options: {
              ...(existingItem.payload?.options || {}),
              autoIncrementIfExisting: false,
              ...(remoteExpectedRevision ? { expectedCloudRevision: remoteExpectedRevision } : {}),
              note: forkNote,
            },
            _forceOverwrite: true,
          },
          summary: `[Nueva Versión ${forkTag}] ${existingItem.summary || conflict.entityTitle}`,
        };
        await persistOfflineQueueItem(updatedItem);
        notifyOfflineQueueChanged();
        return {
          success: true,
          message: `Se generó una nueva versión (${forkTag}) para preservar tanto los cambios de la nube como los locales.`,
        };
      }

      // Para otros módulos (BO, Pipeline, etc.), crear copia nombrada
      const payloadObj = existingItem.payload?.record || existingItem.payload?.deal || existingItem.payload;
      const forkedId = `${payloadObj.id || Date.now()}_offline_copy`;
      const forkedPayload = {
        ...payloadObj,
        id: forkedId,
        endCustomerName: payloadObj.endCustomerName ? `${payloadObj.endCustomerName} (Copia Offline)` : undefined,
        partner: payloadObj.partner ? `${payloadObj.partner} (Copia Offline)` : undefined,
      };

      const updatedItem: OfflineQueueItem = {
        ...existingItem,
        retryCount: 0,
        lastError: undefined,
        updatedAt: Date.now(),
        payload: {
          ...existingItem.payload,
          record: forkedPayload,
          deal: forkedPayload,
          _forceOverwrite: true,
        },
        summary: `[Copia Bifurcada] ${existingItem.summary || conflict.entityTitle}`,
      };
      await persistOfflineQueueItem(updatedItem);
      notifyOfflineQueueChanged();
      return {
        success: true,
        message: `Se creó una copia separada para conservar ambos registros en paralelo sin colisión.`,
      };
    }

    return { success: false, message: 'Modo de resolución no reconocido.' };
  } catch (err: any) {
    return { success: false, message: `Error al aplicar resolución: ${err?.message || err}` };
  }
}
