// ============================================================================
// CISCO AUTOMATED v2.1 - BO SKU CATALOG SERVICE (FIRESTORE CLOUD + LOCAL CACHE)
// Auto-fill and persistence for Cisco Part Number <-> Intcomex SKU mappings
// Item 13: Separación de variante exacta vs base/alias sin sobrescritura
// ============================================================================

import {
  collection,
  doc,
  getDocs,
  setDoc,
  writeBatch,
} from '../cloud/edgeFirestoreClient';
import {
  getFirestoreInstance,
  readProjectScopedStorage,
  writeProjectScopedStorage,
  removeProjectScopedStorage,
  registerProjectScopedCleanup,
  captureProjectContext,
  isProjectContextCurrent,
} from '../cloud/firebaseConfig';
import { sanitizeForFirestore, withTimeout } from '../cloud/firestoreService';
import {
  hydrateAndMigrateCollection,
  putCollectionRecordsBatch,
} from '../storage/indexedDbCollectionStore';
import { formatBoPartNumber, normalizeBasePartNumber } from './boTypes';

export type BoSkuMappingProvenance =
  | 'MANUAL'
  | 'EXCEL_IMPORT'
  | 'CLOUD_SYNC'
  | 'DESKTOP_SQLITE'
  | 'LEGACY';

export interface BoSkuCatalogRecord {
  partNumber: string;        // Ej. "C9200L-24P-4G-E-CBN"
  basePartNumber: string;    // Ej. "C9200L-24P-4G-E"
  sku: string;               // Ej. "EN614MKC66" (SKU Intcomex)
  updatedAt: string;         // ISO 8601
  updatedBy?: string;        // Nombre o usuario
  source?: BoSkuMappingProvenance;
  isExactVariant?: boolean;  // true cuando representa una variante explícita y no un alias sintético
}

export type BoSkuResolutionStatus =
  | 'EXACT_MATCH'
  | 'ALIAS_MATCH'
  | 'AMBIGUOUS_ALIAS'
  | 'NOT_FOUND';

export interface BoSkuResolutionResult {
  status: BoSkuResolutionStatus;
  sku: string;
  matchedKey?: string;
  basePartNumber: string;
  candidates: string[];
  variantRecords: BoSkuCatalogRecord[];
}

export interface StructuredBoSkuCatalog {
  exactByPartNumber: Record<string, BoSkuCatalogRecord>;
  variantsByBase: Record<string, Record<string, BoSkuCatalogRecord>>;
}

const BO_SKU_COLLECTION = 'cisco_bo_sku_catalog';
const LOCAL_BO_SKU_CACHE_KEY = 'cisco_bo_sku_catalog_cache_v1';
const LOCAL_BO_SKU_VAULT_KEY = 'cisco_bo_sku_catalog_vault_v1';
const LOCAL_BO_SKU_STRUCTURED_KEY = 'cisco_bo_sku_catalog_structured_v2';
export const AMBIGUOUS_BASE_SENTINEL_PREFIX = '__AMBIGUOUS_SKU_CANDIDATES__:';

let memoryBoSkuCache: Record<string, string> = {};
let memoryStructuredCatalog: StructuredBoSkuCatalog = {
  exactByPartNumber: {},
  variantsByBase: {},
};

export function clearBoSkuCatalogMemoryCache(): void {
  memoryBoSkuCache = {};
  memoryStructuredCatalog = {
    exactByPartNumber: {},
    variantsByBase: {},
  };
}

registerProjectScopedCleanup(clearBoSkuCatalogMemoryCache);

/**
 * Normaliza una clave de Part Number a mayúsculas y sin espacios redundantes
 */
export function normalizePartNumberKey(pn: string): string {
  return (pn || '').trim().toUpperCase();
}

/**
 * Obtiene el catálogo estructurado (variantes exactas + índice por basePartNumber con procedencia).
 */
export function getStructuredBoSkuCatalog(): StructuredBoSkuCatalog {
  try {
    const raw = readProjectScopedStorage(LOCAL_BO_SKU_STRUCTURED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StructuredBoSkuCatalog>;
      if (parsed && typeof parsed === 'object') {
        return {
          exactByPartNumber: {
            ...(parsed.exactByPartNumber || {}),
            ...memoryStructuredCatalog.exactByPartNumber,
          },
          variantsByBase: {
            ...(parsed.variantsByBase || {}),
            ...memoryStructuredCatalog.variantsByBase,
          },
        };
      }
    }
  } catch {}
  return {
    exactByPartNumber: { ...memoryStructuredCatalog.exactByPartNumber },
    variantsByBase: { ...memoryStructuredCatalog.variantsByBase },
  };
}

const LOCAL_BO_SKU_MAX_BYTES = 512_000;

export function saveStructuredBoSkuCatalog(structured: StructuredBoSkuCatalog): void {
  memoryStructuredCatalog = {
    exactByPartNumber: { ...structured.exactByPartNumber },
    variantsByBase: { ...structured.variantsByBase },
  };
  const entries = Object.entries(memoryStructuredCatalog.exactByPartNumber).map(([id, record]) => ({
    id,
    record,
  }));
  putCollectionRecordsBatch('bo_sku_catalog', entries, { replaceAllInScope: true }).catch(() => {});

  try {
    const serialized = JSON.stringify(memoryStructuredCatalog);
    if (serialized.length <= LOCAL_BO_SKU_MAX_BYTES) {
      writeProjectScopedStorage(LOCAL_BO_SKU_STRUCTURED_KEY, serialized);
    } else {
      removeProjectScopedStorage(LOCAL_BO_SKU_STRUCTURED_KEY);
    }
  } catch {}
}

/**
 * Hidrata el catálogo BO SKU desde IndexedDB (`bo_sku_catalog`) al caché estructurado y plano en memoria.
 */
export async function hydrateBoSkuCatalogFromIndexedDb(): Promise<StructuredBoSkuCatalog> {
  try {
    const hydrated = await hydrateAndMigrateCollection<BoSkuCatalogRecord>(
      'bo_sku_catalog',
      [],
      (r) => normalizePartNumberKey(r.partNumber)
    );
    if (hydrated.records.length > 0) {
      const merged: StructuredBoSkuCatalog = {
        exactByPartNumber: { ...memoryStructuredCatalog.exactByPartNumber },
        variantsByBase: { ...memoryStructuredCatalog.variantsByBase },
      };
      for (const rec of hydrated.records) {
        if (rec && rec.partNumber && rec.sku) {
          registerStructuredSkuRecord(merged, rec);
        }
      }
      memoryStructuredCatalog = merged;
    }
  } catch {}
  return getStructuredBoSkuCatalog();
}

/**
 * Registra un mapeo exacto dentro del catálogo estructurado sin sobrescribir otras variantes
 * de la misma base.
 */
export function registerStructuredSkuRecord(
  structured: StructuredBoSkuCatalog,
  record: BoSkuCatalogRecord
): StructuredBoSkuCatalog {
  const exactKey = normalizePartNumberKey(record.partNumber);
  const cleanSku = (record.sku || '').trim().toUpperCase();
  if (!exactKey || !cleanSku) return structured;

  const baseKey = normalizePartNumberKey(
    record.basePartNumber || normalizeBasePartNumber(record.partNumber)
  );
  const normalizedRecord: BoSkuCatalogRecord = {
    partNumber: record.partNumber.trim(),
    basePartNumber: baseKey,
    sku: cleanSku,
    updatedAt: record.updatedAt || new Date().toISOString(),
    updatedBy: record.updatedBy || 'usuario',
    source: record.source || 'MANUAL',
    isExactVariant: record.isExactVariant ?? true,
  };

  structured.exactByPartNumber[exactKey] = normalizedRecord;
  if (baseKey) {
    if (!structured.variantsByBase[baseKey]) {
      structured.variantsByBase[baseKey] = {};
    }
    structured.variantsByBase[baseKey][exactKey] = normalizedRecord;
  }
  return structured;
}

/**
 * Deriva la vista plana `Record<string, string>` a partir del catálogo estructurado:
 * - Cada variante exacta conserva su `partNumber -> sku` propio sin ser sobrescrita.
 * - Una clave `basePartNumber` solo se rellena en el mapa plano si NO existe un mapeo exacto
 *   propio para esa clave y TODAS las variantes de esa base apuntan a un único SKU unívoco.
 * - Si existen >= 2 SKUs distintos bajo la misma base y la base no tiene mapeo exacto propio,
 *   se marca con `AMBIGUOUS_BASE_SENTINEL_PREFIX` para impedir resoluciones silenciosas erróneas.
 */
export function deriveFlatCatalogFromStructured(
  structured: StructuredBoSkuCatalog,
  legacyFlat?: Record<string, string>
): Record<string, string> {
  const flat: Record<string, string> = {};

  if (legacyFlat) {
    for (const [k, v] of Object.entries(legacyFlat)) {
      if (k && v && !String(v).startsWith(AMBIGUOUS_BASE_SENTINEL_PREFIX)) {
        flat[normalizePartNumberKey(k)] = String(v).trim().toUpperCase();
      }
    }
  }

  // 1. Evaluar grupos por basePartNumber primero
  for (const [baseKey, variantsMap] of Object.entries(structured.variantsByBase)) {
    const variantRecords = Object.values(variantsMap || {});
    const distinctSkus = Array.from(
      new Set(variantRecords.map((r) => (r.sku || '').trim().toUpperCase()).filter(Boolean))
    ).sort();

    if (distinctSkus.length === 1) {
      flat[baseKey] = distinctSkus[0];
    } else if (distinctSkus.length > 1) {
      // Base ambigua: no permitir que la última variante guardada pise a las demás
      flat[baseKey] = `${AMBIGUOUS_BASE_SENTINEL_PREFIX}${distinctSkus.join('|')}`;
    }
  }

  // 2. Aplicar todas las variantes exactas (siempre tienen prioridad sobre su propia clave exacta)
  for (const [exactKey, rec] of Object.entries(structured.exactByPartNumber)) {
    const baseEntry = structured.variantsByBase[exactKey];
    if (baseEntry) {
      const distinctForBase = Array.from(
        new Set(Object.values(baseEntry).map((r) => (r.sku || '').trim().toUpperCase()).filter(Boolean))
      );
      // Si exactKey es exactamente igual a la base pero fue creada como alias sintético heredado y hoy hay conflicto,
      // mantener el centinela ambiguo a menos que haya sido guardada explícitamente como variante exacta única.
      if (distinctForBase.length > 1 && rec.isExactVariant === false) {
        continue;
      }
    }
    flat[exactKey] = (rec.sku || '').trim().toUpperCase();
  }

  return flat;
}

/**
 * Obtiene el catálogo de SKUs en memoria desde LocalStorage multi-capa (o fallback en memoria)
 */
export function getLocalBoSkuCache(): Record<string, string> {
  try {
    const raw1 = readProjectScopedStorage(LOCAL_BO_SKU_CACHE_KEY);
    const raw2 = readProjectScopedStorage(LOCAL_BO_SKU_VAULT_KEY);
    const p1 = raw1 ? JSON.parse(raw1) : {};
    const p2 = raw2 ? JSON.parse(raw2) : {};
    const mergedLegacy = { ...p2, ...p1, ...memoryBoSkuCache };
    const structured = getStructuredBoSkuCatalog();
    if (Object.keys(structured.exactByPartNumber).length > 0) {
      return deriveFlatCatalogFromStructured(structured, mergedLegacy);
    }
    if (Object.keys(mergedLegacy).length > 0) return mergedLegacy;
    return memoryBoSkuCache;
  } catch {
    return memoryBoSkuCache;
  }
}

/**
 * Guarda el mapa en LocalStorage redundante si entra en presupuesto seguro (< 512 KB) y en memoria fallback.
 * Los registros completos viven en IndexedDB (`bo_sku_catalog`) vía `saveStructuredBoSkuCatalog`.
 */
export function saveLocalBoSkuCache(map: Record<string, string>) {
  memoryBoSkuCache = { ...map };
  try {
    const serialized = JSON.stringify(map);
    if (serialized.length <= LOCAL_BO_SKU_MAX_BYTES) {
      writeProjectScopedStorage(LOCAL_BO_SKU_CACHE_KEY, serialized);
      writeProjectScopedStorage(LOCAL_BO_SKU_VAULT_KEY, serialized);
    } else {
      removeProjectScopedStorage(LOCAL_BO_SKU_CACHE_KEY);
      removeProjectScopedStorage(LOCAL_BO_SKU_VAULT_KEY);
    }
  } catch {}
}

/**
 * Item 13: Resuelve un Part Number contra el catálogo distinguiendo explícitamente:
 * 1. `EXACT_MATCH`: coincidencia exacta de la variante consultada.
 * 2. `ALIAS_MATCH`: coincidencia unívoca por `basePartNumber` o variante equivalente sin conflicto.
 * 3. `AMBIGUOUS_ALIAS`: existen múltiples variantes de la misma base con SKUs distintos y la variante
 *    consultada no tiene mapeo exacto propio; devuelve `sku: ''` y `candidates` para evitar errores silenciosos.
 * 4. `NOT_FOUND`: sin coincidencias.
 */
export function resolveSkuFromCatalog(
  partNumber: string,
  catalogOverride?: Record<string, string>
): BoSkuResolutionResult {
  const key = normalizePartNumberKey(partNumber);
  const baseKey = normalizePartNumberKey(normalizeBasePartNumber(partNumber));
  if (!key) {
    return {
      status: 'NOT_FOUND',
      sku: '',
      basePartNumber: '',
      candidates: [],
      variantRecords: [],
    };
  }

  const structured = getStructuredBoSkuCatalog();
  const flatCatalog = catalogOverride || getLocalBoSkuCache();
  const baseVariantsMap = structured.variantsByBase[baseKey] || {};
  const variantRecords = Object.values(baseVariantsMap);

  // 1. Verificar coincidencia exacta en el catálogo estructurado (siempre que no sea un alias base sintético ambiguo)
  const exactStructured = structured.exactByPartNumber[key];
  const rawFlatExact = flatCatalog[key];

  if (exactStructured && exactStructured.isExactVariant !== false) {
    // Si el usuario consulta exactamente la clave base desnuda (key === baseKey) y existen múltiples variantes
    // distintas registradas bajo esa misma base, verificamos si hay ambigüedad.
    const distinctBaseSkus = Array.from(
      new Set(variantRecords.map((r) => (r.sku || '').trim().toUpperCase()).filter(Boolean))
    ).sort();
    if (key === baseKey && distinctBaseSkus.length > 1) {
      return {
        status: 'AMBIGUOUS_ALIAS',
        sku: '',
        matchedKey: baseKey,
        basePartNumber: baseKey,
        candidates: distinctBaseSkus,
        variantRecords,
      };
    }
    return {
      status: 'EXACT_MATCH',
      sku: exactStructured.sku,
      matchedKey: key,
      basePartNumber: baseKey,
      candidates: [exactStructured.sku],
      variantRecords: variantRecords.length > 0 ? variantRecords : [exactStructured],
    };
  }

  if (
    rawFlatExact &&
    !rawFlatExact.startsWith(AMBIGUOUS_BASE_SENTINEL_PREFIX) &&
    variantRecords.length === 0
  ) {
    // Verificar si en el mapa plano pasado por parámetro existen variantes hermanas con distinto SKU
    if (key === baseKey) {
      const siblingSkus = new Set<string>();
      for (const [k, v] of Object.entries(flatCatalog)) {
        if (!v || v.startsWith(AMBIGUOUS_BASE_SENTINEL_PREFIX)) continue;
        if (normalizePartNumberKey(normalizeBasePartNumber(k)) === baseKey && k !== baseKey) {
          siblingSkus.add(v.trim().toUpperCase());
        }
      }
      if (siblingSkus.size > 1) {
        const candidates = Array.from(siblingSkus).sort();
        return {
          status: 'AMBIGUOUS_ALIAS',
          sku: '',
          matchedKey: baseKey,
          basePartNumber: baseKey,
          candidates,
          variantRecords,
        };
      }
    }

    return {
      status: 'EXACT_MATCH',
      sku: rawFlatExact,
      matchedKey: key,
      basePartNumber: baseKey,
      candidates: [rawFlatExact],
      variantRecords,
    };
  }

  // 2. Evaluar resolución por base / alias
  const candidateSkuSet = new Set<string>();
  for (const rec of variantRecords) {
    if (rec.sku) candidateSkuSet.add(rec.sku.trim().toUpperCase());
  }

  // También inspeccionar el catálogo plano en caso de que provenga de un test o caché plana
  for (const [flatKey, flatVal] of Object.entries(flatCatalog)) {
    if (!flatVal) continue;
    if (flatVal.startsWith(AMBIGUOUS_BASE_SENTINEL_PREFIX)) {
      if (normalizePartNumberKey(flatKey) === baseKey) {
        const embedded = flatVal
          .slice(AMBIGUOUS_BASE_SENTINEL_PREFIX.length)
          .split('|')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        for (const s of embedded) candidateSkuSet.add(s);
      }
      continue;
    }
    const flatKeyBase = normalizePartNumberKey(normalizeBasePartNumber(flatKey));
    if (flatKeyBase === baseKey) {
      candidateSkuSet.add(flatVal.trim().toUpperCase());
    }
  }

  const candidates = Array.from(candidateSkuSet).sort();
  if (candidates.length === 1) {
    return {
      status: 'ALIAS_MATCH',
      sku: candidates[0],
      matchedKey: baseKey,
      basePartNumber: baseKey,
      candidates,
      variantRecords,
    };
  }

  if (candidates.length > 1) {
    return {
      status: 'AMBIGUOUS_ALIAS',
      sku: '',
      matchedKey: baseKey,
      basePartNumber: baseKey,
      candidates,
      variantRecords,
    };
  }

  return {
    status: 'NOT_FOUND',
    sku: '',
    basePartNumber: baseKey,
    candidates: [],
    variantRecords: [],
  };
}

/**
 * Busca el SKU de Intcomex para un Part Number en el catálogo disponible.
 * Respeta la prioridad de Item 13:
 * - Coincidencia exacta primero.
 * - Alias unívoco por base cuando hay un único SKU candidato.
 * - Devuelve `''` si el alias base es ambiguo (>= 2 SKUs distintos para la misma base).
 */
export function findSkuInCatalog(partNumber: string, catalog: Record<string, string>): string {
  if (!partNumber || !catalog) return '';
  const resolution = resolveSkuFromCatalog(partNumber, catalog);
  if (resolution.status === 'EXACT_MATCH' || resolution.status === 'ALIAS_MATCH') {
    return resolution.sku;
  }
  return '';
}

/**
 * Obtiene el catálogo completo de SKUs consultando Firestore Cloud y fusionándolo
 * con la caché local de alta velocidad sin sobrescribir variantes entre sí.
 */
const BO_SKU_SYNC_TTL_MS = 30_000;
let boSkuFetchInFlight: Promise<{ catalog: Record<string, string>; isCloudConnected: boolean; error?: string }> | null = null;
let lastBoSkuSyncAt = 0;
let lastBoSkuSyncScope = '';

export async function fetchBoSkuCatalog(forceRefresh = false): Promise<{
  catalog: Record<string, string>;
  isCloudConnected: boolean;
  error?: string;
}> {
  const projectCtx = captureProjectContext();
  if (!forceRefresh && boSkuFetchInFlight && lastBoSkuSyncScope === projectCtx.projectScopeKey) {
    return boSkuFetchInFlight;
  }

  const run = (async (): Promise<{ catalog: Record<string, string>; isCloudConnected: boolean; error?: string }> => {
    await hydrateBoSkuCatalogFromIndexedDb();
    const localCache = getLocalBoSkuCache();
    const structured = getStructuredBoSkuCatalog();

    if (
      !forceRefresh &&
      lastBoSkuSyncScope === projectCtx.projectScopeKey &&
      Date.now() - lastBoSkuSyncAt < BO_SKU_SYNC_TTL_MS &&
      Object.keys(localCache).length > 0
    ) {
      return {
        catalog: deriveFlatCatalogFromStructured(structured, localCache),
        isCloudConnected: true,
      };
    }

    // 1. Integración opcional con aplicación de escritorio nativa (SQLite pywebview)
    try {
      const pyApi = (window as any).pywebview?.api;
      if (pyApi && typeof pyApi.get_bo_skus === 'function') {
        const desktopSkus = await pyApi.get_bo_skus();
        if (desktopSkus && typeof desktopSkus === 'object') {
          for (const [pnKey, skuVal] of Object.entries(desktopSkus)) {
            if (pnKey && typeof skuVal === 'string' && skuVal.trim()) {
              registerStructuredSkuRecord(structured, {
                partNumber: pnKey,
                basePartNumber: normalizeBasePartNumber(pnKey),
                sku: skuVal.trim().toUpperCase(),
                updatedAt: new Date().toISOString(),
                updatedBy: 'desktop_sqlite',
                source: 'DESKTOP_SQLITE',
                isExactVariant: true,
              });
            }
          }
        }
      }
    } catch {}

    // 2. Consulta a Firebase Firestore
    try {
      const { db, isReady, error } = getFirestoreInstance();
      if (isReady && db) {
        const colRef = collection(db, BO_SKU_COLLECTION);
        const snapshot = await withTimeout(getDocs(colRef), 8000);

        if (!isProjectContextCurrent(projectCtx)) {
          return { catalog: getLocalBoSkuCache(), isCloudConnected: false };
        }

        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Partial<BoSkuCatalogRecord>;
          const sku = (data.sku || '').trim().toUpperCase();
          if (sku && data.partNumber) {
            registerStructuredSkuRecord(structured, {
              partNumber: data.partNumber,
              basePartNumber: data.basePartNumber || normalizeBasePartNumber(data.partNumber),
              sku,
              updatedAt: data.updatedAt || new Date().toISOString(),
              updatedBy: data.updatedBy || 'cloud',
              source: data.source || 'CLOUD_SYNC',
              isExactVariant: data.isExactVariant ?? true,
            });
          }
        });

        saveStructuredBoSkuCatalog(structured);
        const derived = deriveFlatCatalogFromStructured(structured, localCache);
        saveLocalBoSkuCache(derived);
        lastBoSkuSyncAt = Date.now();
        lastBoSkuSyncScope = projectCtx.projectScopeKey;
        return { catalog: derived, isCloudConnected: true };
      } else {
        const derived = deriveFlatCatalogFromStructured(structured, localCache);
        return {
          catalog: derived,
          isCloudConnected: false,
          error: error ? `Modo local activo (${error})` : undefined,
        };
      }
    } catch (err: any) {
      console.warn('[BoSkuCatalog - fetchBoSkuCatalog error]:', err);
      const derived = deriveFlatCatalogFromStructured(structured, localCache);
      return {
        catalog: derived,
        isCloudConnected: false,
        error: `Mostrando catálogo local (${err?.message || 'Sin conexión'})`,
      };
    }
  })();

  lastBoSkuSyncScope = projectCtx.projectScopeKey;
  boSkuFetchInFlight = run;
  try {
    return await run;
  } finally {
    if (boSkuFetchInFlight === run) {
      boSkuFetchInFlight = null;
    }
  }
}

/**
 * Guarda o actualiza un mapeo de Part Number a SKU Intcomex en la nube y localmente.
 * Item 13: Nunca sobrescribe el SKU de otra variante que comparta el mismo `basePartNumber`.
 * Sincroniza bidireccionalmente la clave exacta y su contraparte base o -CBN para que
 * las búsquedas tanto en el Cotizador (P/N CCW base) como en el BO (P/N con sufijo -CBN)
 * resuelvan el SKU de forma instantánea y permanente.
 */
export async function saveBoSkuMapping(
  partNumber: string,
  sku: string,
  user?: string,
  source: BoSkuMappingProvenance = 'MANUAL'
): Promise<{
  success: boolean;
  isCloud: boolean;
  error?: string;
  resolution?: BoSkuResolutionResult;
}> {
  lastBoSkuSyncAt = 0;
  const projectCtx = captureProjectContext();
  const cleanPn = (partNumber || '').trim();
  const cleanSku = (sku || '').trim().toUpperCase();
  if (!cleanPn) return { success: false, isCloud: false, error: 'Part Number requerido' };

  const basePn = normalizeBasePartNumber(cleanPn);
  const boFormattedPn = formatBoPartNumber(cleanPn);
  const now = new Date().toISOString();

  // 1. Actualizar catálogo estructurado + vista plana local sin pisar variantes hermanas
  const structured = getStructuredBoSkuCatalog();
  const record: BoSkuCatalogRecord = {
    partNumber: cleanPn,
    basePartNumber: basePn,
    sku: cleanSku,
    updatedAt: now,
    updatedBy: user || 'usuario',
    source,
    isExactVariant: true,
  };
  registerStructuredSkuRecord(structured, record);

  // Registrar contraparte base únicamente si no tiene SKU registrado aún (nunca sobrescribir base existente con una variante)
  const normalizedBaseKey = basePn ? normalizePartNumberKey(basePn) : '';
  const shouldWriteBaseAlias =
    Boolean(basePn) &&
    basePn.toUpperCase() !== cleanPn.toUpperCase() &&
    !structured.exactByPartNumber[normalizedBaseKey];

  if (shouldWriteBaseAlias) {
    registerStructuredSkuRecord(structured, {
      partNumber: basePn,
      basePartNumber: basePn,
      sku: cleanSku,
      updatedAt: now,
      updatedBy: user || 'usuario',
      source,
      isExactVariant: false,
    });
  }

  // Registrar contraparte formateada con -CBN si difiere
  if (boFormattedPn && boFormattedPn.toUpperCase() !== cleanPn.toUpperCase()) {
    registerStructuredSkuRecord(structured, {
      partNumber: boFormattedPn,
      basePartNumber: basePn,
      sku: cleanSku,
      updatedAt: now,
      updatedBy: user || 'usuario',
      source,
      isExactVariant: true,
    });
  }

  saveStructuredBoSkuCatalog(structured);

  const currentLocal = deriveFlatCatalogFromStructured(structured, getLocalBoSkuCache());
  saveLocalBoSkuCache(currentLocal);

  // 2. Notificar a app de escritorio SQLite si está presente
  try {
    const pyApi = (window as any).pywebview?.api;
    if (pyApi && typeof pyApi.save_bo_sku === 'function') {
      pyApi.save_bo_sku(cleanPn, cleanSku, basePn);
      if (shouldWriteBaseAlias) {
        pyApi.save_bo_sku(basePn, cleanSku, basePn);
      }
      if (boFormattedPn && boFormattedPn.toUpperCase() !== cleanPn.toUpperCase()) {
        pyApi.save_bo_sku(boFormattedPn, cleanSku, basePn);
      }
    }
  } catch {}

  // 3. Persistir en Firestore Cloud
  try {
    const { db, isReady, error } = getFirestoreInstance();
    if (isReady && db && isProjectContextCurrent(projectCtx)) {
      const safeDocId = encodeURIComponent(cleanPn.toUpperCase()).replace(/\./g, '%2E');
      const docRef = doc(db, BO_SKU_COLLECTION, safeDocId);

      await withTimeout(setDoc(docRef, sanitizeForFirestore(record), { merge: true }), 8000);

      // Persistir contraparte base solo si no existía previamente
      if (shouldWriteBaseAlias) {
        const safeBaseDocId = encodeURIComponent(basePn.toUpperCase()).replace(/\./g, '%2E');
        const baseDocRef = doc(db, BO_SKU_COLLECTION, safeBaseDocId);
        const baseRecord: BoSkuCatalogRecord = {
          partNumber: basePn,
          basePartNumber: basePn,
          sku: cleanSku,
          updatedAt: now,
          updatedBy: user || 'usuario',
          source,
          isExactVariant: false,
        };
        setDoc(baseDocRef, sanitizeForFirestore(baseRecord), { merge: true }).catch(() => {});
      }

      if (boFormattedPn && boFormattedPn.toUpperCase() !== cleanPn.toUpperCase()) {
        const safeBoDocId = encodeURIComponent(boFormattedPn.toUpperCase()).replace(/\./g, '%2E');
        const boDocRef = doc(db, BO_SKU_COLLECTION, safeBoDocId);
        const boRecord: BoSkuCatalogRecord = {
          partNumber: boFormattedPn,
          basePartNumber: basePn,
          sku: cleanSku,
          updatedAt: now,
          updatedBy: user || 'usuario',
          source,
          isExactVariant: true,
        };
        setDoc(boDocRef, sanitizeForFirestore(boRecord), { merge: true }).catch(() => {});
      }

      return {
        success: true,
        isCloud: true,
        resolution: resolveSkuFromCatalog(cleanPn, currentLocal),
      };
    }

    return {
      success: true,
      isCloud: false,
      error: error ? `Guardado localmente (${error})` : undefined,
      resolution: resolveSkuFromCatalog(cleanPn, currentLocal),
    };
  } catch (err: any) {
    console.warn('[BoSkuCatalog - saveBoSkuMapping error]:', err);
    return {
      success: true,
      isCloud: false,
      error: `Guardado en almacenamiento local (${err?.message || 'Offline'})`,
      resolution: resolveSkuFromCatalog(cleanPn, currentLocal),
    };
  }
}

/**
 * Guarda un lote de Part Numbers y SKUs en una sola operación (O(N) local + writeBatch Firestore)
 */
export async function batchSaveBoSkuMappings(
  items: Array<{ partNumber: string; sku: string }>,
  user?: string,
  source: BoSkuMappingProvenance = 'MANUAL'
): Promise<{ success: boolean; count: number }> {
  const validItems = items.filter((it) => it.partNumber?.trim() && it.sku?.trim());
  if (validItems.length === 0) return { success: true, count: 0 };

  lastBoSkuSyncAt = 0;
  const projectCtx = captureProjectContext();
  const structured = getStructuredBoSkuCatalog();
  const now = new Date().toISOString();
  const pendingDocs = new Map<string, BoSkuCatalogRecord>();
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;

  for (const item of validItems) {
    const cleanPn = item.partNumber.trim();
    const cleanSku = item.sku.trim().toUpperCase();
    const basePn = normalizeBasePartNumber(cleanPn);
    const boFormattedPn = formatBoPartNumber(cleanPn);

    const exactRecord: BoSkuCatalogRecord = {
      partNumber: cleanPn,
      basePartNumber: basePn,
      sku: cleanSku,
      updatedAt: now,
      updatedBy: user || 'usuario',
      source,
      isExactVariant: true,
    };
    registerStructuredSkuRecord(structured, exactRecord);
    pendingDocs.set(cleanPn.toUpperCase(), exactRecord);

    const normalizedBaseKey = basePn ? normalizePartNumberKey(basePn) : '';
    if (
      basePn &&
      basePn.toUpperCase() !== cleanPn.toUpperCase() &&
      !structured.exactByPartNumber[normalizedBaseKey] &&
      !pendingDocs.has(basePn.toUpperCase())
    ) {
      const baseRecord: BoSkuCatalogRecord = {
        partNumber: basePn,
        basePartNumber: basePn,
        sku: cleanSku,
        updatedAt: now,
        updatedBy: user || 'usuario',
        source,
        isExactVariant: false,
      };
      registerStructuredSkuRecord(structured, baseRecord);
      pendingDocs.set(basePn.toUpperCase(), baseRecord);
    }

    if (boFormattedPn && boFormattedPn.toUpperCase() !== cleanPn.toUpperCase()) {
      const boRecord: BoSkuCatalogRecord = {
        partNumber: boFormattedPn,
        basePartNumber: basePn,
        sku: cleanSku,
        updatedAt: now,
        updatedBy: user || 'usuario',
        source,
        isExactVariant: true,
      };
      registerStructuredSkuRecord(structured, boRecord);
      pendingDocs.set(boFormattedPn.toUpperCase(), boRecord);
    }

    if (pyApi && typeof pyApi.save_bo_sku === 'function') {
      try {
        pyApi.save_bo_sku(cleanPn, cleanSku, basePn);
      } catch {}
    }
  }

  saveStructuredBoSkuCatalog(structured);
  const currentLocal = deriveFlatCatalogFromStructured(structured, getLocalBoSkuCache());
  saveLocalBoSkuCache(currentLocal);

  try {
    const { db, isReady } = getFirestoreInstance();
    if (isReady && db && isProjectContextCurrent(projectCtx)) {
      const docEntries = Array.from(pendingDocs.entries());
      for (let i = 0; i < docEntries.length; i += 400) {
        const chunk = docEntries.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const [pnUpper, rec] of chunk) {
          const safeDocId = encodeURIComponent(pnUpper).replace(/\./g, '%2E');
          batch.set(doc(db, BO_SKU_COLLECTION, safeDocId), sanitizeForFirestore(rec), {
            merge: true,
          });
        }
        await withTimeout(batch.commit(), 8000);
      }
    }
  } catch (err) {
    console.warn('[BoSkuCatalog - batchSaveBoSkuMappings error]:', err);
  }

  return { success: true, count: validItems.length };
}

/**
 * Importación masiva de relaciones Part Number -> SKU Intcomex desde archivo Excel (.xlsx / .xls)
 */
export async function importBoSkuMappingsFromExcel(
  buffer: ArrayBuffer,
  user?: string
): Promise<{ success: boolean; importedCount: number; error?: string }> {
  const extractCellText = (val: any): string => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      return String(val).trim();
    }
    if (typeof val === 'object') {
      if (Array.isArray(val.richText)) {
        return val.richText.map((part: any) => String(part?.text || '')).join('').trim();
      }
      if (val.result !== undefined && val.result !== null) return extractCellText(val.result);
      if (typeof val.text === 'string') return val.text.trim();
      if (typeof val.hyperlink === 'string') return val.hyperlink.trim();
    }
    return '';
  };

  try {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    let rawBytes = new Uint8Array(buffer);
    // Detectar archivos binarios legacy .xls (BIFF8 OLE2) y convertir a .xlsx en memoria vía SheetJS
    const isOle2Xls =
      rawBytes.length >= 4 &&
      rawBytes[0] === 0xd0 &&
      rawBytes[1] === 0xcf &&
      rawBytes[2] === 0x11 &&
      rawBytes[3] === 0xe0;
    if (isOle2Xls) {
      const XLSX = await import('xlsx');
      const legacyWb = XLSX.read(rawBytes, { type: 'array' });
      const converted = XLSX.write(legacyWb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
      rawBytes = new Uint8Array(converted);
    }
    const loadPayload =
      typeof Buffer !== 'undefined' ? Buffer.from(rawBytes) : rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength);
    await workbook.xlsx.load(loadPayload as any);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      return { success: false, importedCount: 0, error: 'Planilla vacía o sin hojas válidas' };
    }

    let pnCol = -1;
    let skuCol = -1;
    let headerRow = 0;

    for (let r = 1; r <= Math.min(worksheet.rowCount, 10); r++) {
      let rowPnCol = -1;
      let rowSkuCol = -1;
      const row = worksheet.getRow(r);
      row.eachCell((cell, colNumber) => {
        const val = extractCellText(cell.value).toLowerCase();
        const isPnHeader =
          val.includes('part number') ||
          val.includes('partnumber') ||
          val === 'pn' ||
          val === 'p/n' ||
          val === 'part #';
        const isSkuHeader =
          val.includes('sku') ||
          val.includes('intcomex') ||
          val === 'código' ||
          val === 'codigo';

        if (isPnHeader && !isSkuHeader && rowPnCol === -1) {
          rowPnCol = colNumber;
        } else if (isSkuHeader && !isPnHeader && rowSkuCol === -1) {
          rowSkuCol = colNumber;
        } else if (isPnHeader && rowPnCol === -1 && colNumber !== rowSkuCol) {
          rowPnCol = colNumber;
        } else if (isSkuHeader && rowSkuCol === -1 && colNumber !== rowPnCol) {
          rowSkuCol = colNumber;
        }
      });
      if (rowPnCol >= 0 && rowSkuCol >= 0 && rowPnCol !== rowSkuCol) {
        pnCol = rowPnCol;
        skuCol = rowSkuCol;
        headerRow = r;
        break;
      }
    }

    // Fallback si no hay cabeceras explícitas: Col 1 = PN, Col 2 = SKU (comenzando desde fila 1)
    if (pnCol < 0 || skuCol < 0 || pnCol === skuCol) {
      pnCol = 1;
      skuCol = 2;
      headerRow = 0;
    }

    const itemsToSave: Array<{ partNumber: string; sku: string }> = [];
    for (let r = headerRow + 1; r <= worksheet.rowCount; r++) {
      const pn = extractCellText(worksheet.getCell(r, pnCol).value);
      const sku = extractCellText(worksheet.getCell(r, skuCol).value);
      if (pn && sku && pn.length <= 50 && sku.length <= 35) {
        itemsToSave.push({ partNumber: pn, sku });
      }
    }

    if (itemsToSave.length === 0) {
      return { success: false, importedCount: 0, error: 'No se encontraron filas con Part Number y SKU válidos' };
    }

    const res = await batchSaveBoSkuMappings(itemsToSave, user, 'EXCEL_IMPORT');
    return { success: true, importedCount: res.count };
  } catch (err: any) {
    return { success: false, importedCount: 0, error: err?.message || 'Error importando archivo' };
  }
}
