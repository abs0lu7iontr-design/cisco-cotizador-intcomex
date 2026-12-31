// ============================================================================
// CISCO AUTOMATED v2.1 - PARTNER & GLOBAL PARAMETER PROFILES SERVICE
// Manages commercial parameters (Internación, Arancel, Margen) with temporal
// validity and dual persistence (Firestore Cloud + LocalStorage Offline Backup)
// ============================================================================

import { doc, setDoc, getDoc, deleteDoc } from './edgeFirestoreClient';
import { QuoteParameters } from '../../core/types';
import { getPartnerDocId } from '../../utils/partnerDbUtils';
import { getFirestoreInstance, readProjectScopedStorage, writeProjectScopedStorage } from './firebaseConfig';
import { sanitizeForFirestore } from './firestoreService';
import { isAppOffline } from '../../core/storage/offlineModeManager';
import { useQuoterActiveStore } from '../../core/stores/quoterActiveStore';

export type ParamProfileScope = 'partner' | 'global';
export type ParamDurationType = 'permanent' | '15_days' | '30_days' | 'end_of_month';

export interface ParamProfileRecord {
  id: string;                      // docId determinista o '__GLOBAL_PARAMS__'
  scope: ParamProfileScope;
  partnerName: string;            // Nombre limpio del partner o 'GLOBAL'
  params: QuoteParameters;
  durationType: ParamDurationType;
  expiresAt: number | null;        // Timestamp en ms (null si es permanente)
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

const LOCAL_STORAGE_PROFILES_KEY = 'cisco_partner_param_profiles_v2';
const LOCAL_STORAGE_PROFILES_VAULT_KEY = 'cisco_partner_param_profiles_vault_v1';
const LOCAL_STORAGE_PROFILES_DELETED_KEY = 'cisco_partner_param_profiles_deleted_ids_v1';
export const GLOBAL_DOC_ID = '__GLOBAL_PARAMS__';

export const DEFAULT_FACTORY_PARAMS: QuoteParameters = {
  internacionPct: 7.0,
  arancelPct: 6.0,
  margenPct: 5.0,
};

export function getDeletedParamProfileIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = readProjectScopedStorage(LOCAL_STORAGE_PROFILES_DELETED_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function addDeletedParamProfileId(id: string): void {
  try {
    if (typeof localStorage === 'undefined' || !id) return;
    const current = getDeletedParamProfileIds();
    current.add(id.trim());
    writeProjectScopedStorage(LOCAL_STORAGE_PROFILES_DELETED_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export function clearDeletedParamProfileId(id: string): void {
  try {
    if (typeof localStorage === 'undefined' || !id) return;
    const current = getDeletedParamProfileIds();
    if (current.delete(id.trim())) {
      writeProjectScopedStorage(LOCAL_STORAGE_PROFILES_DELETED_KEY, JSON.stringify(Array.from(current)));
    }
  } catch {}
}

/**
 * Obtiene la caché local de perfiles con fusión redundante multi-capa
 */
export function getLocalProfilesCache(): Record<string, ParamProfileRecord> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const deletedIds = getDeletedParamProfileIds();
    const rawV2 = readProjectScopedStorage(LOCAL_STORAGE_PROFILES_KEY);
    const rawVault = readProjectScopedStorage(LOCAL_STORAGE_PROFILES_VAULT_KEY);

    const parsedV2: Record<string, ParamProfileRecord> = rawV2 ? JSON.parse(rawV2) : {};
    const parsedVault: Record<string, ParamProfileRecord> = rawVault ? JSON.parse(rawVault) : {};

    const merged = { ...parsedVault, ...parsedV2 };
    for (const k of Object.keys(merged)) {
      if (deletedIds.has(k)) {
        delete merged[k];
      }
    }
    return merged;
  } catch {
    return {};
  }
}

/**
 * Guarda la caché local de perfiles en todas las capas de almacenamiento redundante
 */
export function saveLocalProfilesCache(cache: Record<string, ParamProfileRecord>) {
  try {
    if (typeof localStorage === 'undefined') return;
    const deletedIds = getDeletedParamProfileIds();
    const cleanCache: Record<string, ParamProfileRecord> = {};
    for (const [k, v] of Object.entries(cache)) {
      if (!deletedIds.has(k)) {
        cleanCache[k] = v;
      }
    }

    const raw = JSON.stringify(cleanCache);
    writeProjectScopedStorage(LOCAL_STORAGE_PROFILES_KEY, raw);
    writeProjectScopedStorage(LOCAL_STORAGE_PROFILES_VAULT_KEY, raw);

    const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
    if (pyApi && typeof pyApi.save_partner_profiles === 'function') {
      Promise.resolve(pyApi.save_partner_profiles(raw)).catch(() => {});
    }
  } catch (err) {
    console.warn('[PartnerParamsService] Error en localStorage de perfiles:', err);
  }
}

/**
 * Wrapper de timeout para operaciones de Firestore para evitar cuelgues si la red es lenta
 */
async function withFailsafeTimeout<T>(promise: Promise<T>, ms = 1500): Promise<T | null> {
  let timer: any;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timer);
    return result;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Calcula el timestamp de expiración según la opción seleccionada
 */
export function calculateExpirationTimestamp(durationType: ParamDurationType): number | null {
  const now = new Date();
  if (durationType === 'permanent') return null;

  if (durationType === '15_days') {
    return now.getTime() + 15 * 24 * 60 * 60 * 1000;
  }

  if (durationType === '30_days') {
    return now.getTime() + 30 * 24 * 60 * 60 * 1000;
  }

  if (durationType === 'end_of_month') {
    // Último milisegundo del mes corriente
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    return endOfMonth.getTime();
  }

  return null;
}

/**
 * Formatea una fecha de expiración en texto legible para la UI
 */
export function formatExpirationLabel(expiresAt: number | null): string {
  if (expiresAt === null) return 'Permanente';
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return 'Expirado';

  const d = new Date(expiresAt);
  const dateStr = d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short' });
  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));

  if (daysLeft === 1) return `Vence hoy (${dateStr})`;
  return `Vence en ${daysLeft} días (${dateStr})`;
}

/**
 * Verifica si un perfil es válido y no ha expirado
 */
export function isProfileActive(p?: ParamProfileRecord | null): boolean {
  if (!p) return false;
  if (p.expiresAt === null) return true; // Permanente
  return p.expiresAt > Date.now();       // Aún vigente
}

/**
 * Guarda o actualiza un perfil de parámetros en Firestore y caché local
 */
export async function saveParamProfile(options: {
  scope: ParamProfileScope;
  partnerName?: string;
  params: QuoteParameters;
  durationType: ParamDurationType;
  username?: string;
}): Promise<{ success: boolean; record?: ParamProfileRecord; error?: string }> {
  const { scope, partnerName, params, durationType, username } = options;

  let docId = GLOBAL_DOC_ID;
  let targetPartnerName = 'GLOBAL';

  if (scope === 'partner') {
    if (!partnerName || !partnerName.trim()) {
      throw new Error('Se requiere un nombre de partner válido.');
    }
    targetPartnerName = partnerName.trim();
    docId = getPartnerDocId(targetPartnerName);
  }

  const expiresAt = calculateExpirationTimestamp(durationType);
  const nowIso = new Date().toISOString();

  const rawInt = Number(params.internacionPct);
  const rawAra = Number(params.arancelPct);
  const rawMar = Number(params.margenPct);
  if (!Number.isFinite(rawMar) || rawMar < 0 || rawMar >= 100) {
    return { success: false, error: `Margen comercial inválido (${params.margenPct}%): se admite de 0% a 99.9%.` };
  }

  const normalizedLineCustom: QuoteParameters['lineCustomParams'] = params.lineCustomParams
    ? Object.fromEntries(
        Object.entries(params.lineCustomParams)
          .filter(([, v]) => Boolean(v))
          .map(([k, v]) => [
            k,
            {
              internacionPct: Math.max(0, Number(v?.internacionPct) || 0),
              arancelPct: Math.max(0, Number(v?.arancelPct) || 0),
              margenPct: Math.min(99, Math.max(0, Number(v?.margenPct) || 0)),
            },
          ])
      )
    : undefined;

  const resolvedAuthor =
    (username && username.trim()) ||
    useQuoterActiveStore.getState().currentUser?.username?.trim() ||
    'system';

  const record: ParamProfileRecord = {
    id: docId,
    scope,
    partnerName: targetPartnerName,
    params: {
      internacionPct: Number.isFinite(rawInt) ? Math.max(0, rawInt) : 0,
      arancelPct: Number.isFinite(rawAra) ? Math.max(0, rawAra) : 0,
      margenPct: rawMar,
      ...(params.parameterMode ? { parameterMode: params.parameterMode } : {}),
      ...(normalizedLineCustom ? { lineCustomParams: normalizedLineCustom } : {}),
    },
    durationType,
    expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: resolvedAuthor,
  };

  // 1. Limpiar posible lápida previa y guardar inmediatamente en memoria local
  clearDeletedParamProfileId(docId);
  const cache = getLocalProfilesCache();
  cache[docId] = record;
  saveLocalProfilesCache(cache);

  // 2. Persistir en Firestore de forma segura con sanitización
  try {
    const { ensureFirebaseAuthSession } = await import('./firebaseConfig');
    await ensureFirebaseAuthSession().catch(() => false);
    const { db, isReady, error } = getFirestoreInstance();
    if (isReady && db) {
      const docRef = doc(db, 'partner_custom_params', docId);
      const written = await withFailsafeTimeout(
        setDoc(docRef, sanitizeForFirestore(record), { merge: true }).then(() => true),
        4000
      );
      if (!written) {
        return { success: false, record, error: 'Tiempo de espera agotado guardando perfil en Firestore' };
      }
      return { success: true, record };
    } else {
      return { success: true, record, error: error ? `Guardado local (${error})` : undefined };
    }
  } catch (err: any) {
    console.warn('[PartnerParamsService] Advertencia al sincronizar con Firestore:', err);
    return { success: false, record, error: err?.message || 'Error guardando perfil en Firestore' };
  }
}

/**
 * Elimina o revoca un perfil de parámetros activo con registro de lápida (tombstone)
 */
export async function deleteParamProfile(options: {
  scope: ParamProfileScope;
  partnerName?: string;
}): Promise<{ success: boolean; error?: string }> {
  const { scope, partnerName } = options;
  const docId = scope === 'partner' && partnerName ? getPartnerDocId(partnerName) : GLOBAL_DOC_ID;

  // 1. Confirmar borrado en el servidor ANTES de escribir lápida local (evita estados divergentes ante 403/rechazo)
  const { db, isReady } = getFirestoreInstance();
  if (!isAppOffline() && isReady && db) {
    let timer: any;
    try {
      const { ensureFirebaseAuthSession } = await import('./firebaseConfig');
      await ensureFirebaseAuthSession().catch(() => false);
      const docRef = doc(db, 'partner_custom_params', docId);
      const outcome = await Promise.race([
        deleteDoc(docRef).then(() => 'deleted' as const),
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), 3000);
        }),
      ]);
      clearTimeout(timer);
      if (outcome !== 'deleted') {
        return {
          success: false,
          error: 'No se pudo confirmar la eliminación en el servidor (tiempo de espera agotado).',
        };
      }
    } catch (err: any) {
      clearTimeout(timer);
      console.warn('[PartnerParamsService] Error eliminando perfil en Firestore:', err);
      return {
        success: false,
        error: `El servidor rechazó la eliminación (${err?.message || 'permisos insuficientes'}).`,
      };
    }
  }

  // 2. Registrar lápida local y purgar caché local solo después de confirmar eliminación
  addDeletedParamProfileId(docId);
  const cache = getLocalProfilesCache();
  delete cache[docId];
  saveLocalProfilesCache(cache);
  return { success: true };
}

/**
 * Resuelve los parámetros comerciales activos evaluando vigencia y jerarquía:
 * 1. Perfil específico del Partner (Local -> Firestore).
 * 2. Perfil Global personalizado (Local -> Firestore).
 * 3. Parámetros de Fábrica estándar (7/6/5).
 */
export async function resolveActiveParams(
  partnerName?: string,
  secondaryPartnerName?: string
): Promise<{
  params: QuoteParameters;
  appliedProfile: ParamProfileRecord | null;
  source: 'partner_custom' | 'global_custom' | 'factory_default';
}> {
  const deletedIds = getDeletedParamProfileIds();
  const cache = getLocalProfilesCache();

  // Si estamos en Desktop App, sincronizar perfiles desde disco nativo respetando lápidas de borrado
  try {
    const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
    if (pyApi && typeof pyApi.get_partner_profiles === 'function') {
      const diskRes = await pyApi.get_partner_profiles();
      if (diskRes && diskRes.success && diskRes.profiles && typeof diskRes.profiles === 'object') {
        for (const [profileId, profileRecord] of Object.entries(
          diskRes.profiles as Record<string, ParamProfileRecord>
        )) {
          if (!deletedIds.has(profileId)) {
            cache[profileId] = profileRecord;
          }
        }
      }
    }
  } catch {}

  // 1. Buscar perfil del Partner específico (primero por nombre detectado y luego por companyName del BOM)
  const candidateNames = [partnerName, secondaryPartnerName]
    .map((n) => (n || '').trim())
    .filter((n) => n && n.toUpperCase() !== 'INTCOMEX' && n.toUpperCase() !== 'CISCO');
  const candidateDocIds = Array.from(
    new Set(candidateNames.map((n) => getPartnerDocId(n)).filter(Boolean))
  );

  for (const partnerDocId of candidateDocIds) {
    if (deletedIds.has(partnerDocId)) {
      continue;
    }

    if (isProfileActive(cache[partnerDocId])) {
      return {
        params: {
          ...cache[partnerDocId].params,
          parameterMode: cache[partnerDocId].params.parameterMode || 'standard',
          lineCustomParams: cache[partnerDocId].params.lineCustomParams || {},
        },
        appliedProfile: cache[partnerDocId],
        source: 'partner_custom',
      };
    }

    // Si no está en caché local y no estamos en modo offline, intentar lectura rápida a Firestore
    if (!isAppOffline()) {
      try {
        const { db, isReady } = getFirestoreInstance();
        if (isReady && db) {
          const docRef = doc(db, 'partner_custom_params', partnerDocId);
          const snap = await withFailsafeTimeout(getDoc(docRef), 3500);

          if (snap && snap.exists() && !deletedIds.has(partnerDocId)) {
            const cloudData = snap.data() as ParamProfileRecord;
            if (isProfileActive(cloudData)) {
              cache[partnerDocId] = cloudData;
              saveLocalProfilesCache(cache);
              return {
                params: {
                  ...cloudData.params,
                  parameterMode: cloudData.params.parameterMode || 'standard',
                  lineCustomParams: cloudData.params.lineCustomParams || {},
                },
                appliedProfile: cloudData,
                source: 'partner_custom',
              };
            }
          }
        }
      } catch {}
    }
  }

  // 2. Buscar perfil Global en local (respetando lápida de borrado)
  if (!deletedIds.has(GLOBAL_DOC_ID) && isProfileActive(cache[GLOBAL_DOC_ID])) {
    return {
      params: {
        ...cache[GLOBAL_DOC_ID].params,
        parameterMode: cache[GLOBAL_DOC_ID].params.parameterMode || 'standard',
        lineCustomParams: cache[GLOBAL_DOC_ID].params.lineCustomParams || {},
      },
      appliedProfile: cache[GLOBAL_DOC_ID],
      source: 'global_custom',
    };
  }

  // Si no está en local y no estamos en modo offline, intentar buscar perfil Global en Firestore
  if (!isAppOffline() && !deletedIds.has(GLOBAL_DOC_ID)) {
    try {
      const { db, isReady } = getFirestoreInstance();
      if (isReady && db) {
        const globalDocRef = doc(db, 'partner_custom_params', GLOBAL_DOC_ID);
        const globalSnap = await withFailsafeTimeout(getDoc(globalDocRef), 3500);

        if (globalSnap && globalSnap.exists() && !deletedIds.has(GLOBAL_DOC_ID)) {
          const globalCloudData = globalSnap.data() as ParamProfileRecord;
          if (isProfileActive(globalCloudData)) {
            cache[GLOBAL_DOC_ID] = globalCloudData;
            saveLocalProfilesCache(cache);
            return {
              params: {
                ...globalCloudData.params,
                parameterMode: globalCloudData.params.parameterMode || 'standard',
                lineCustomParams: globalCloudData.params.lineCustomParams || {},
              },
              appliedProfile: globalCloudData,
              source: 'global_custom',
            };
          }
        }
      }
    } catch {}
  }

  // 3. Regla Corporativa Inmutable por Defecto: Todo Estimate nuevo parte en 7% Internación / 6% Arancel / 5% Margen
  return {
    params: {
      internacionPct: DEFAULT_FACTORY_PARAMS.internacionPct,
      arancelPct: DEFAULT_FACTORY_PARAMS.arancelPct,
      margenPct: DEFAULT_FACTORY_PARAMS.margenPct,
      parameterMode: 'standard',
      lineCustomParams: {},
    },
    appliedProfile: null,
    source: 'factory_default',
  };
}

/**
 * Extrae el nombre del partner a partir del nombre del archivo o del header
 */
export function extractPartnerFromFilenameOrHeader(
  filename?: string,
  companyName?: string
): string {
  if (filename) {
    const clean = filename.replace(/\.[^/.]+$/, '').trim();
    const parts = clean.split(/[_.\s-]+/);
    if (
      parts.length >= 1 &&
      parts[0] &&
      !parts[0].match(/^(estimate|cotizacion|cisco|deal|bom|\d+)$/i)
    ) {
      return parts[0].trim();
    }
  }

  if (
    companyName &&
    !companyName.toUpperCase().includes('INTCOMEX') &&
    !companyName.toUpperCase().includes('CISCO')
  ) {
    return companyName.trim();
  }

  return 'Partner General';
}
