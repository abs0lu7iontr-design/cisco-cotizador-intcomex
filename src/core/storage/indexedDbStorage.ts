// ============================================================================
// CISCO AUTOMATED v2.17.0 - UNIFIED STORAGE ADAPTER (SQLITE WASM + OPFS TIER 1)
// Motor Relacional SQLite WASM + OPFS en disco con espejo secundario IndexedDB
// Alta capacidad de almacenamiento en Gigabytes, libre de límites de LocalStorage (5 MB)
// ============================================================================

import {
  sqliteSet,
  sqliteGet,
  sqliteDelete,
  sqliteGetAll,
  sqliteClear,
  SqliteWriteConflict,
  SqlitePersistenceError,
} from './sqliteStorageEngine';

const DB_NAME = 'CiscoAutomatedDB';
const DB_VERSION = 1;

export const STORES = {
  KEYVAL: 'keyval',
  ESTIMATES: 'estimates',
  ROW_NOTES: 'row_notes',
  OFFLINE_QUEUE: 'offline_queue',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase | null> | null = null;
const inMemoryFallback = new Map<string, any>();
const deletedInSqliteKeys = new Set<string>();
const clearedInSqliteStores = new Set<StoreName>();

/**
 * Reinicia el estado en memoria y el handle cacheado de IndexedDB (usado por ANCI `wipeLocalDevice`).
 */
export function resetIndexedDbStorageRuntimeState(): void {
  inMemoryFallback.clear();
  deletedInSqliteKeys.clear();
  clearedInSqliteStores.clear();
  if (dbPromise) {
    const pending = dbPromise;
    dbPromise = null;
    pending
      .then((db) => {
        try {
          db?.close();
        } catch {}
      })
      .catch(() => {});
  }
}

function deletedKeyToken(storeName: StoreName, key: string): string {
  return `${storeName}::${key}`;
}

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

/**
 * Abre o inicializa la base de datos IndexedDB local como respaldo secundario.
 */
export function getIndexedDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) {
    return Promise.resolve(null);
  }

  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORES.KEYVAL)) {
          db.createObjectStore(STORES.KEYVAL);
        }
        if (!db.objectStoreNames.contains(STORES.ESTIMATES)) {
          db.createObjectStore(STORES.ESTIMATES);
        }
        if (!db.objectStoreNames.contains(STORES.ROW_NOTES)) {
          db.createObjectStore(STORES.ROW_NOTES);
        }
        if (!db.objectStoreNames.contains(STORES.OFFLINE_QUEUE)) {
          db.createObjectStore(STORES.OFFLINE_QUEUE, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => {
          try { db.close(); } catch {}
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = (e) => {
        console.warn('[IndexedDB] Error al abrir base de datos, usando fallback:', e);
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('[IndexedDB] Base de datos bloqueada por otra pestaña.');
        dbPromise = null;
        resolve(null);
      };
    } catch (err) {
      console.warn('[IndexedDB] Excepción abriendo IndexedDB:', err);
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

/** Writes a backup directly to IndexedDB and waits for the transaction to commit. */
export async function commitIndexedDbBackup<T>(
  key: string,
  update: (previous: T | undefined) => T,
): Promise<boolean> {
  const db = await getIndexedDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORES.KEYVAL, 'readwrite');
      transaction.oncomplete = () => resolve(true);
      transaction.onabort = () => resolve(false);
      const store = transaction.objectStore(STORES.KEYVAL);
      const previous = store.get(key);
      previous.onsuccess = () => {
        try {
          store.put(update(previous.result as T | undefined), key);
        } catch {
          transaction.abort();
        }
      };
    } catch {
      resolve(false);
    }
  });
}

export async function readIndexedDbBackup<T>(key: string): Promise<T | null> {
  const db = await getIndexedDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORES.KEYVAL, 'readonly').objectStore(STORES.KEYVAL).get(key);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Guarda un valor en el store especificado.
 * Tier 1: SQLite Relacional WASM + OPFS en disco.
 * Tier 2: Respaldo secundario en IndexedDB / Memoria.
 */
export async function idbSet<T>(storeName: StoreName, key: string, value: T, options?: { requireDurable?: boolean }): Promise<boolean> {
  deletedInSqliteKeys.delete(deletedKeyToken(storeName, key));
  clearedInSqliteStores.delete(storeName);

  // 1. Guardar primero en el motor relacional SQLite WASM
  try {
    const sqliteOk = await sqliteSet(storeName, key, value);
    if (sqliteOk) {
      // Await secondary IDB write so it cannot race behind a subsequent delete
      await saveToSecondaryIdb(storeName, key, value).catch(() => {});
      return true;
    }
  } catch (err) {
    if (err instanceof SqliteWriteConflict || err instanceof SqlitePersistenceError) throw err;
    console.warn(`[StorageAdapter] Fallback desde SQLite en set(${storeName}, ${key}):`, err);
  }

  const writeFallback = () => fallbackLocalStorageSet(storeName, key, value, options?.requireDurable);
  // 2. Fallback a IndexedDB
  const db = await getIndexedDb();
  if (db) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        store.put(value, store.keyPath ? undefined : key);

        tx.oncomplete = () => done(true);
        tx.onabort = () => done(writeFallback());
      } catch {
        done(writeFallback());
      }
    });
  }

  return writeFallback();
}

async function saveToSecondaryIdb<T>(storeName: StoreName, key: string, value: T): Promise<void> {
  const db = await getIndexedDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(value, store.keyPath ? undefined : key);
      tx.oncomplete = () => done();
      tx.onerror = () => done();
      tx.onabort = () => done();
    } catch {
      done();
    }
  });
}

/**
 * Recupera un valor del store especificado.
 * Tier 1: Consulta de microsegundos en SQLite WASM.
 * Tier 2: Consulta en IndexedDB con auto-migración controlada a SQLite si existe.
 */
export async function idbGet<T>(storeName: StoreName, key: string): Promise<T | null> {
  // 1. Intentar primero en SQLite
  try {
    const sqliteVal = await sqliteGet<T>(storeName, key);
    if (sqliteVal !== null && sqliteVal !== undefined) {
      return sqliteVal;
    }
  } catch {}

  // Si la clave/store fue eliminada explícitamente en esta sesión, nunca resucitarla desde el espejo secundario IDB
  if (clearedInSqliteStores.has(storeName) || deletedInSqliteKeys.has(deletedKeyToken(storeName, key))) {
    return null;
  }

  // 2. Si no está en SQLite, buscar en IndexedDB heredado
  const db = await getIndexedDb();
  if (db) {
    const legacyVal = await new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);

        req.onsuccess = () => {
          if (req.result !== undefined) {
            resolve(req.result as T);
          } else {
            resolve(fallbackLocalStorageGet<T>(storeName, key));
          }
        };

        req.onerror = () => {
          resolve(fallbackLocalStorageGet<T>(storeName, key));
        };
      } catch {
        resolve(fallbackLocalStorageGet<T>(storeName, key));
      }
    });

    if (legacyVal !== null && legacyVal !== undefined) {
      // Auto-migrar silenciosamente a SQLite para futuras consultas
      sqliteSet(storeName, key, legacyVal).catch(() => {});
      return legacyVal;
    }
  }

  return fallbackLocalStorageGet<T>(storeName, key);
}

/**
 * Elimina una clave del store en SQLite e IndexedDB.
 */
export async function idbDelete(storeName: StoreName, key: string): Promise<boolean> {
  let sqliteDeleted = false;
  try {
    sqliteDeleted = await sqliteDelete(storeName, key);
  } catch (error) {
    if (error instanceof SqliteWriteConflict || error instanceof SqlitePersistenceError) throw error;
    sqliteDeleted = false;
  }

  if (sqliteDeleted) {
    deletedInSqliteKeys.add(deletedKeyToken(storeName, key));
  }

  const db = await getIndexedDb();
  if (db) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (idbOk: boolean) => {
        if (settled) return;
        settled = true;
        if (sqliteDeleted || idbOk) {
          fallbackLocalStorageDelete(storeName, key);
        }
        resolve(sqliteDeleted || idbOk);
      };
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        store.delete(key);

        tx.oncomplete = () => done(true);
        tx.onerror = () => done(false);
        tx.onabort = () => done(false);
      } catch {
        done(false);
      }
    });
  }

  fallbackLocalStorageDelete(storeName, key);
  return true;
}

/**
 * Obtiene todos los registros de un store (SQLite con fallback a IndexedDB).
 */
export async function idbGetAll<T>(storeName: StoreName): Promise<T[]> {
  const mergeQueueRecords = storeName === STORES.OFFLINE_QUEUE;
  let sqliteRecords: T[] = [];
  try {
    sqliteRecords = await sqliteGetAll<T>(storeName);
    if (!mergeQueueRecords && sqliteRecords.length > 0) {
      return sqliteRecords;
    }
  } catch {}

  if (clearedInSqliteStores.has(storeName)) {
    return [];
  }

  const db = await getIndexedDb();
  if (db) {
    const legacyPairs = await new Promise<Array<{ key: string; value: T }>>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const pairs: Array<{ key: string; value: T }> = [];
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            pairs.push({ key: String(cursor.key), value: cursor.value as T });
            cursor.continue();
          } else {
            resolve(pairs);
          }
        };
        cursorReq.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    if (legacyPairs.length > 0) {
      // Filtrar posibles claves eliminadas en sesión antes de migrar usando la clave REAL de IDB
      const filtered = legacyPairs.filter(({ key, value }) => {
        const recKey = key || ((value as any)?.id ? String((value as any).id) : '');
        return !recKey || !deletedInSqliteKeys.has(deletedKeyToken(storeName, recKey));
      });
      if (!mergeQueueRecords && filtered.length > 0) {
        void (async () => {
          for (const { key, value } of filtered) {
            if (!key) continue;
            if (deletedInSqliteKeys.has(deletedKeyToken(storeName, key)) || clearedInSqliteStores.has(storeName)) {
              continue;
            }
            await sqliteSet(storeName, key, value).catch(() => {});
          }
        })();
      }
      if (!mergeQueueRecords) return filtered.map((p) => p.value);
      return mergeOfflineQueueRecords([...fallbackGetAll<T>(storeName), ...filtered.map((p) => p.value), ...sqliteRecords]);
    }
  }

  const fallbackRecords = fallbackGetAll<T>(storeName);
  return mergeQueueRecords ? mergeOfflineQueueRecords([...fallbackRecords, ...sqliteRecords]) : fallbackRecords;
}

function mergeOfflineQueueRecords<T>(records: T[]): T[] {
  const byId = new Map<string, T>();
  for (const record of records) {
    const id = (record as { id?: string } | null)?.id;
    if (id && !deletedInSqliteKeys.has(deletedKeyToken(STORES.OFFLINE_QUEUE, id))) byId.set(id, record);
  }
  return [...byId.values()];
}

/**
 * Limpia por completo un store en SQLite e IndexedDB.
 */
export async function idbClear(storeName: StoreName): Promise<boolean> {
  let sqliteCleared = false;
  try {
    sqliteCleared = await sqliteClear(storeName);
  } catch (error) {
    if (error instanceof SqlitePersistenceError) throw error;
    sqliteCleared = false;
  }

  if (sqliteCleared) {
    clearedInSqliteStores.add(storeName);
  }

  const clearFallbackCopies = () => {
    const fbPrefix = `idb_fallback_${storeName}_`;
    for (const k of Array.from(inMemoryFallback.keys())) {
      if (k.startsWith(fbPrefix)) inMemoryFallback.delete(k);
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(fbPrefix)) toRemove.push(k);
        }
        for (const k of toRemove) localStorage.removeItem(k);
      }
    } catch {}
  };

  const db = await getIndexedDb();
  if (db) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (idbOk: boolean) => {
        if (settled) return;
        settled = true;
        if (sqliteCleared || idbOk) {
          clearFallbackCopies();
        }
        resolve(sqliteCleared || idbOk);
      };
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        store.clear();

        tx.oncomplete = () => done(true);
        tx.onerror = () => done(false);
        tx.onabort = () => done(false);
      } catch {
        done(false);
      }
    });
  }

  clearFallbackCopies();
  return true;
}

// ============================================================================
// HELPERS DE FALLBACK LOCALSTORAGE & MEMORY
// ============================================================================

function getFallbackKey(storeName: string, key: string): string {
  return `idb_fallback_${storeName}_${key}`;
}

function fallbackLocalStorageSet<T>(storeName: string, key: string, value: T, requireDurable = false): boolean {
  const fbKey = getFallbackKey(storeName, key);
  try {
    const serialized = JSON.stringify(value);
    // Preservar LocalStorage ultra-ligero (< 25 KB) para evitar saturación del límite de 5 MB
    if (typeof localStorage !== 'undefined' && serialized.length < 25_000) {
      localStorage.setItem(fbKey, serialized);
      return true;
    }
  } catch {}
  if (requireDurable) return false;
  inMemoryFallback.set(fbKey, JSON.parse(JSON.stringify(value)));
  return true;
}

function fallbackLocalStorageGet<T>(storeName: string, key: string): T | null {
  const fbKey = getFallbackKey(storeName, key);
  try {
    if (typeof localStorage !== 'undefined') {
      const item = localStorage.getItem(fbKey);
      if (item !== null) {
        return JSON.parse(item) as T;
      }
      const legacyItem = localStorage.getItem(key);
      if (legacyItem !== null) {
        try {
          return JSON.parse(legacyItem) as T;
        } catch {
          return legacyItem as unknown as T;
        }
      }
    }
  } catch {}
  return inMemoryFallback.has(fbKey) ? (inMemoryFallback.get(fbKey) as T) : null;
}

function fallbackLocalStorageDelete(storeName: string, key: string): void {
  const fbKey = getFallbackKey(storeName, key);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(fbKey);
      localStorage.removeItem(key);
    }
  } catch {}
  inMemoryFallback.delete(fbKey);
}

function fallbackGetAll<T>(storeName: string): T[] {
  const prefix = `idb_fallback_${storeName}_`;
  const results: T[] = [];

  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) {
          const val = localStorage.getItem(k);
          if (val) results.push(JSON.parse(val));
        }
      }
      if (results.length > 0) return results;
    }
  } catch {}

  for (const [k, v] of inMemoryFallback.entries()) {
    if (k.startsWith(prefix)) {
      results.push(v);
    }
  }
  return results;
}
