import { collection, deleteDoc, doc, getDocs, limit, query, writeBatch } from './edgeFirestoreClient';
import {
  getFirestoreInstance,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  captureProjectContext,
  isProjectContextCurrent,
} from './firebaseConfig';
import type { SharedSkuOverrideRecord } from './types';
import { sanitizeForFirestore, withTimeout } from './firestoreHelpers';

// ----------------------------------------------------------------------------
const SHARED_SKU_COLLECTION = 'shared_sku_rules';
const LOCAL_SHARED_SKU_BACKUP_KEY = 'cisco_shared_sku_rules_cache_v2';
const LOCAL_SHARED_SKU_VAULT_KEY = 'cisco_shared_sku_permanent_vault_v1';
const LOCAL_SHARED_SKU_LEGACY_KEY = 'cisco_shared_sku_rules_cache_v1';
const LOCAL_SHARED_SKU_DELETED_KEY = 'cisco_shared_sku_deleted_ids_v1';

export function getDeletedSharedSkuIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = readProjectScopedStorage(LOCAL_SHARED_SKU_DELETED_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedSharedSkuId(sku: string): void {
  try {
    if (typeof localStorage === 'undefined' || !sku) return;
    const current = getDeletedSharedSkuIds();
    const clean = sku.trim().toUpperCase();
    current.add(clean);
    writeProjectScopedStorage(LOCAL_SHARED_SKU_DELETED_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export function removeDeletedSharedSkuIds(skus: string[]): void {
  try {
    if (typeof localStorage === 'undefined' || !skus.length) return;
    const current = getDeletedSharedSkuIds();
    let changed = false;
    for (const sku of skus) {
      const clean = sku.trim().toUpperCase();
      if (current.delete(clean)) changed = true;
    }
    if (changed) {
      writeProjectScopedStorage(LOCAL_SHARED_SKU_DELETED_KEY, JSON.stringify(Array.from(current)));
    }
  } catch {}
}

export function getLocalSharedSkuCache(): SharedSkuOverrideRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const deletedIds = getDeletedSharedSkuIds();
    const rawV2 = readProjectScopedStorage(LOCAL_SHARED_SKU_BACKUP_KEY);
    const rawVault = readProjectScopedStorage(LOCAL_SHARED_SKU_VAULT_KEY);
    const rawLegacy = readProjectScopedStorage(LOCAL_SHARED_SKU_LEGACY_KEY);

    const listV2: SharedSkuOverrideRecord[] = rawV2 ? JSON.parse(rawV2) : [];
    const listVault: SharedSkuOverrideRecord[] = rawVault ? JSON.parse(rawVault) : [];
    const listLegacy: SharedSkuOverrideRecord[] = rawLegacy ? JSON.parse(rawLegacy) : [];

    const map = new Map<string, SharedSkuOverrideRecord>();
    for (const r of [...listLegacy, ...listVault, ...listV2]) {
      if (!r || !r.sku) continue;
      const cleanSku = r.sku.trim().toUpperCase();
      if (deletedIds.has(cleanSku)) continue;
      map.set(cleanSku, { ...r, sku: cleanSku });
    }
    return Array.from(map.values());
  } catch {
    return [];
  }
}

export function saveLocalSharedSkuCache(rules: SharedSkuOverrideRecord[]) {
  try {
    if (typeof localStorage === 'undefined') return;
    const deletedIds = getDeletedSharedSkuIds();
    const cleanList = rules.filter((r) => r && r.sku && !deletedIds.has(r.sku.trim().toUpperCase()));
    const serialized = JSON.stringify(cleanList);
    writeProjectScopedStorage(LOCAL_SHARED_SKU_BACKUP_KEY, serialized);
  } catch {}
}

function normalizeRuleValue(rule: any): 'equipo' | 'intangible' | 'arancel' {
  const s = String(rule || '').trim().toLowerCase();
  if (s === 'intangible') return 'intangible';
  if (s === 'arancel') return 'arancel';
  return 'equipo';
}

/**
 * Publishes/Shares SKU rules to Firestore and local backup
 */
export async function publishSharedSkuRules(
  rules: SharedSkuOverrideRecord[],
  author: { username: string; fullName: string; role: string },
  _title?: string
): Promise<{ success: boolean; syncedToCloud?: boolean; error?: string }> {
  try {
    if (String(author?.role || '').trim().toLowerCase() === 'viewer') {
      return { success: false, syncedToCloud: false, error: 'Perfil Solo Lectura (Viewer) no autorizado para modificar reglas SKU.' };
    }
    const cleanRules: SharedSkuOverrideRecord[] = rules.map((r) => ({
      ...r,
      sku: r.sku.trim().toUpperCase(),
      rule: normalizeRuleValue(r.rule),
      previousType: r.previousType || 'Hardware',
      author: {
        username: author.username,
        fullName: author.fullName,
        role: author.role,
      },
      updatedAt: new Date().toISOString(),
      createdAt: r.createdAt || new Date().toISOString(),
    }));

    // Limpiar tombstones previos si el SKU fue republicado explícitamente
    removeDeletedSharedSkuIds(cleanRules.map((r) => r.sku));

    // 1. Update local cache redundantly
    const existingLocal = getLocalSharedSkuCache();
    const cleanSkus = new Set(cleanRules.map((r) => r.sku));
    const mergedLocal = [
      ...cleanRules,
      ...existingLocal.filter((e) => !cleanSkus.has(e.sku)),
    ];
    saveLocalSharedSkuCache(mergedLocal);

    // 2. Persist to Firestore or enqueue offline when disconnected
    const { isAppOffline, isFlushingOfflineQueueNow } = await import('../../core/storage/offlineModeManager');
    const enqueueRulesOffline = async () => {
      if (isFlushingOfflineQueueNow()) return;
      const { enqueueOfflineAction } = await import('../../core/storage/offlineSyncQueue');
      for (const rule of cleanRules) {
        await enqueueOfflineAction('save_sku_override', rule, {
          entityKey: `sku:${rule.sku}`,
          summary: `Regla SKU ${rule.sku} (${rule.rule})`,
        });
      }
    };

    if (isAppOffline()) {
      await enqueueRulesOffline();
      return {
        success: true,
        syncedToCloud: false,
        error: 'Modo offline activo: regla SKU encolada para sincronización en la nube.',
      };
    }

    const { db, isReady, error } = getFirestoreInstance();
    if (isReady && db) {
      try {
        for (let i = 0; i < cleanRules.length; i += 400) {
          const chunk = cleanRules.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const rule of chunk) {
            const safeDocId = encodeURIComponent(rule.sku).replace(/\./g, '%2E');
            batch.set(doc(db, SHARED_SKU_COLLECTION, safeDocId), sanitizeForFirestore(rule), {
              merge: true,
            });
          }
          await withTimeout(batch.commit(), 5000);
        }
      } catch (cloudErr: any) {
        await enqueueRulesOffline();
        return {
          success: true,
          syncedToCloud: false,
          error: `Guardado en almacenamiento local y encolado (${cloudErr?.message || 'Sin conexión'})`,
        };
      }
    } else {
      await enqueueRulesOffline();
      return {
        success: true,
        syncedToCloud: false,
        error: error ? `Guardado localmente y encolado (${error})` : 'Guardado localmente y encolado.',
      };
    }

    return {
      success: true,
      syncedToCloud: true,
    };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - publishSharedSkuRules]:', err);
    return {
      success: true,
      syncedToCloud: false,
      error: `Guardado en almacenamiento local (Aviso Cloud: ${err?.message || 'Offline'})`,
    };
  }
}

/**
 * Retrieves all shared SKU overrides from Firestore & local backup with auto-sync
 */
export async function getSharedSkuRules(): Promise<{
  success: boolean;
  data: SharedSkuOverrideRecord[];
  error?: string;
}> {
  const ctx = captureProjectContext();
  try {
    const localCache = getLocalSharedSkuCache();
    const deletedIds = getDeletedSharedSkuIds();
    const { isAppOffline } = await import('../../core/storage/offlineModeManager');
    if (isAppOffline()) {
      return { success: true, data: localCache };
    }
    const { db, isReady, error } = getFirestoreInstance();

    if (!isReady || !db) {
      return { success: true, data: localCache, error: error ? `Modo local activo (${error})` : undefined };
    }

    const colRef = collection(db, SHARED_SKU_COLLECTION);
    const snapshot = await withTimeout(getDocs(query(colRef, limit(500))), 4000);
    if (!isProjectContextCurrent(ctx)) {
      return { success: true, data: getLocalSharedSkuCache() };
    }

    const remoteList: SharedSkuOverrideRecord[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as SharedSkuOverrideRecord;
      let rawSku = data.sku;
      try {
        if (!rawSku || rawSku.includes('%')) {
          rawSku = decodeURIComponent(docSnap.id);
        }
      } catch {
        rawSku = docSnap.id;
      }

      const finalSku = (rawSku || docSnap.id).toUpperCase();
      if (deletedIds.has(finalSku)) {
        // Lectura segura: no ejecutar deleteDoc destructivo desde una función GET
        // (evita borrar reglas recién republicadas por otros PMs).
        return;
      }

      remoteList.push({
        ...data,
        id: docSnap.id,
        sku: finalSku,
        rule: normalizeRuleValue(data.rule),
        previousType: data.previousType || 'Hardware',
      });
    });

    const remoteSkus = new Set(remoteList.map((r) => r.sku));
    const nonDuplicatedLocal = localCache.filter((l) => !remoteSkus.has(l.sku) && !deletedIds.has(l.sku));

    // Lectura estrictamente de solo lectura: nunca re-subir reglas locales eliminadas por otros usuarios
    const merged = [...remoteList, ...nonDuplicatedLocal];
    saveLocalSharedSkuCache(merged);

    return { success: true, data: merged };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - getSharedSkuRules]:', err);
    return {
      success: true,
      data: getLocalSharedSkuCache(),
      error: `Mostrando reglas locales (${err?.message || 'Sin conexión'})`,
    };
  }
}

/**
 * Deletes a shared SKU rule from Firestore & local cache with permanent tombstone tracking
 */
export async function deleteSharedSkuRule(
  sku: string,
  actor?: { role?: string; is_admin?: boolean } | null
): Promise<{ success: boolean; error?: string }> {
  try {
    if (actor && String(actor.role || '').trim().toLowerCase() === 'viewer') {
      return { success: false, error: 'Perfil Solo Lectura (Viewer) no autorizado para eliminar reglas SKU.' };
    }
    const cleanSku = sku.trim().toUpperCase();
    // 1. Registrar lápida (tombstone)
    addDeletedSharedSkuId(cleanSku);

    // 2. Eliminar de caché local redundante
    const localList = getLocalSharedSkuCache().filter((r) => r.sku !== cleanSku);
    saveLocalSharedSkuCache(localList);

    // 3. Eliminar de overrides en memoria y vault
    try {
      if (typeof localStorage !== 'undefined') {
        const rawOverrides = localStorage.getItem('cisco_sku_overrides_v2');
        if (rawOverrides) {
          const parsed = JSON.parse(rawOverrides);
          delete parsed[cleanSku];
          localStorage.setItem('cisco_sku_overrides_v2', JSON.stringify(parsed));
          localStorage.setItem('cisco_sku_overrides_vault_v1', JSON.stringify(parsed));
        }
      }
    } catch {}

    // 4. Eliminar de Firestore con docId codificado correcto
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db) {
      const safeDocId = encodeURIComponent(cleanSku).replace(/\./g, '%2E');
      await withTimeout(deleteDoc(doc(db, SHARED_SKU_COLLECTION, safeDocId)), 3000);
      if (safeDocId !== cleanSku) {
        deleteDoc(doc(db, SHARED_SKU_COLLECTION, cleanSku)).catch(() => {});
      }
    }

    return { success: true };
  } catch (err: any) {
    console.warn('[Firestore Cloud Warning - deleteSharedSkuRule]:', err);
    return { success: false, error: err?.message || 'Error eliminando regla' };
  }
}
