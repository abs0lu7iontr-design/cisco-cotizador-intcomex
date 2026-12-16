// ============================================================================
// CISCO AUTOMATED v2.17.0 - RELATIONAL SQLITE WASM + OPFS ENGINE
// Motor Relacional de Base de Datos SQLite Oficial compilado a WebAssembly
// Persistencia física en disco mediante OPFS (Origin Private File System)
// Capacidad masiva en Gigabytes, libre de limitaciones de LocalStorage (5 MB)
// ============================================================================

import type { Database } from 'sql.js';
import {
  appendOpfsWalEntry,
  compactOpfsWal,
  readOpfsWalEntries,
  replayWalEntriesIntoDb,
} from './opfsIncrementalWal';
let sqliteModule: Promise<{ Database: new (bytes?: Uint8Array) => Database }> | undefined;

async function loadSqlJs() {
  const mod = await import('sql.js/dist/sql-wasm-inline.js');
  return (mod.default ?? mod) as () => Promise<any>;
}

function getSqliteModule() {
  return sqliteModule ??= loadSqlJs().then((initialize) => initialize()).catch((error) => {
    sqliteModule = undefined;
    throw error;
  });
}

export const SQLITE_DB_FILENAME = 'cisco_automated.sqlite';
const FALLBACK_IDB_DB_NAME = 'CiscoSqliteFallbackDB';
const FALLBACK_IDB_STORE = 'sqlite_snapshot';
const FALLBACK_IDB_KEY = 'master_database_binary';
/** Evita duplicar snapshots binarios gigantes (>32 MB) en IndexedDB cuando OPFS ya está activo */
export const SQLITE_FALLBACK_SNAPSHOT_MAX_BYTES = 32 * 1024 * 1024;
/** Umbral recomendado en RAM para exportaciones sql.js antes de preferir stores por registro en IndexedDB */
export const SQLITE_WASM_RECOMMENDED_MAX_BYTES = 512 * 1024 * 1024;

export interface SqliteMetrics {
  isSupported: boolean;
  isReady: boolean;
  engine: 'SQLite v3 (WASM / OPFS)' | 'SQLite v3 (WASM / In-Memory)' | 'Inicializando...';
  databaseBytes: number;
  databaseFormatted: string;
  isOpfsActive: boolean;
  snapshotRedundancySkipped?: boolean;
  lastPersistWarning?: string | null;
  tables: {
    kv_store: number;
    estimates: number;
    pipeline_deals: number;
    forecast_records: number;
    offline_queue: number;
  };
}

let dbInstance: Database | null = null;
let dbInitPromise: Promise<Database | null> | null = null;
let isOpfsActive = false;
let lastKnownBytes = 0;
let snapshotRedundancySkipped = false;
let lastPersistWarning: string | null = null;
let sqliteRevisionDirty = true;
let lastOpfsMetaSignature = '';
let sqliteSyncChannel: BroadcastChannel | null = null;

function ensureSqliteSyncChannel(): BroadcastChannel | null {
  if (sqliteSyncChannel || typeof BroadcastChannel === 'undefined') return sqliteSyncChannel;
  try {
    sqliteSyncChannel = new BroadcastChannel('cisco_sqlite_rev_v1');
    sqliteSyncChannel.onmessage = () => {
      sqliteRevisionDirty = true;
    };
  } catch {
    sqliteSyncChannel = null;
  }
  return sqliteSyncChannel;
}

function broadcastSqliteChanged(): void {
  try {
    ensureSqliteSyncChannel()?.postMessage({ ts: Date.now() });
  } catch {}
}

function bytesEqualFast(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function readOpfsMetaSignature(): Promise<string> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    return '';
  }
  try {
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(SQLITE_DB_FILENAME);
    const file = await fileHandle.getFile();
    return `${file.size}:${file.lastModified}`;
  } catch {
    return '';
  }
}

/**
 * Helper para formatear bytes en unidades humanas (KB, MB, GB).
 */
export function formatSqliteBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}

// ============================================================================
// OPFS (ORIGIN PRIVATE FILE SYSTEM) PERSISTENCE LAYER
// ============================================================================

async function readOpfsBinary(): Promise<Uint8Array | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(SQLITE_DB_FILENAME);
    const file = await fileHandle.getFile();
    if (file.size === 0) return null;
    lastOpfsMetaSignature = `${file.size}:${file.lastModified}`;
    const buffer = await file.arrayBuffer();
    isOpfsActive = true;
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

let opfsWriteChain: Promise<boolean> = Promise.resolve(true);

async function writeOpfsBinary(bytes: Uint8Array): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    return false;
  }
  const runWrite = async (): Promise<boolean> => {
    try {
      const root = await navigator.storage.getDirectory();
      const fileHandle = await root.getFileHandle(SQLITE_DB_FILENAME, { create: true });
      const writable = await fileHandle.createWritable();
      try {
        await writable.write(new Uint8Array(bytes));
        await writable.close();
        try {
          const savedFile = await fileHandle.getFile();
          lastOpfsMetaSignature = `${savedFile.size}:${savedFile.lastModified}`;
        } catch {}
      } catch (error) {
        await writable.abort().catch(() => {});
        throw error;
      }
      isOpfsActive = true;
      return true;
    } catch (err) {
      console.warn('[SQLite-OPFS] Error escribiendo binario SQLite en OPFS:', err);
      return false;
    }
  };
  const nextWrite = opfsWriteChain.then(runWrite, runWrite);
  opfsWriteChain = nextWrite;
  return nextWrite;
}

// ============================================================================
// SECONDARY BINARY SNAPSHOT (INDEXEDDB FALLBACK)
// ============================================================================

function openFallbackIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(FALLBACK_IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FALLBACK_IDB_STORE)) {
          db.createObjectStore(FALLBACK_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readSnapshotFallback(): Promise<Uint8Array | null> {
  const db = await openFallbackIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: Uint8Array | null) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch {}
      resolve(value);
    };
    try {
      const tx = db.transaction(FALLBACK_IDB_STORE, 'readonly');
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
      const store = tx.objectStore(FALLBACK_IDB_STORE);
      const req = store.get(FALLBACK_IDB_KEY);
      req.onsuccess = () => {
        if (req.result instanceof Uint8Array) {
          finish(req.result);
        } else if (req.result instanceof ArrayBuffer) {
          finish(new Uint8Array(req.result));
        } else {
          finish(null);
        }
      };
      req.onerror = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function writeSnapshotFallback(bytes: Uint8Array): Promise<boolean> {
  const db = await openFallbackIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch {}
      resolve(ok);
    };
    try {
      const tx = db.transaction(FALLBACK_IDB_STORE, 'readwrite');
      const store = tx.objectStore(FALLBACK_IDB_STORE);
      store.put(bytes, FALLBACK_IDB_KEY);
      tx.oncomplete = () => finish(true);
      tx.onabort = () => finish(false);
      tx.onerror = () => finish(false);
    } catch {
      finish(false);
    }
  });
}

async function deleteSnapshotFallback(): Promise<void> {
  const db = await openFallbackIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch {}
      resolve();
    };
    try {
      const tx = db.transaction(FALLBACK_IDB_STORE, 'readwrite');
      const store = tx.objectStore(FALLBACK_IDB_STORE);
      store.delete(FALLBACK_IDB_KEY);
      tx.oncomplete = () => finish();
      tx.onabort = () => finish();
      tx.onerror = () => finish();
    } catch {
      finish();
    }
  });
}

// ============================================================================
// SCHEMAS & INITIALIZATION
// ============================================================================

function ensureSqliteSchemas(db: Database): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS cisco_storage_revision (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO cisco_storage_revision (id, revision) VALUES (1, 0);

    CREATE TABLE IF NOT EXISTS cisco_kv_store (
      store_name TEXT NOT NULL,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (store_name, key)
    );

    CREATE TABLE IF NOT EXISTS cisco_estimates (
      id TEXT PRIMARY KEY,
      estimate_id TEXT,
      deal_id TEXT,
      partner_name TEXT,
      client_final_name TEXT,
      total_net_usd REAL DEFAULT 0,
      is_private INTEGER DEFAULT 0,
      sync_status TEXT,
      version_num INTEGER DEFAULT 1,
      creator TEXT,
      data_json TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS cisco_pipeline_deals (
      id TEXT PRIMARY KEY,
      deal_id TEXT,
      partner TEXT,
      end_user TEXT,
      pm_responsable TEXT,
      monto_usd REAL DEFAULT 0,
      stage TEXT,
      data_json TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS cisco_forecast_records (
      id TEXT PRIMARY KEY,
      deal_id TEXT,
      partner TEXT,
      pm_responsable TEXT,
      total_usd REAL DEFAULT 0,
      data_json TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS cisco_offline_queue (
      id TEXT PRIMARY KEY,
      action_type TEXT NOT NULL,
      entity_key TEXT,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cisco_system_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_kv_store ON cisco_kv_store (store_name);
    CREATE INDEX IF NOT EXISTS idx_estimates_deal ON cisco_estimates (deal_id);
    CREATE INDEX IF NOT EXISTS idx_pipeline_pm ON cisco_pipeline_deals (pm_responsable);
    CREATE INDEX IF NOT EXISTS idx_forecast_pm ON cisco_forecast_records (pm_responsable);
  `);
}

/**
 * Inicializa y devuelve la instancia activa de la base de datos SQLite WASM.
 */
export async function getSqliteDb(): Promise<Database | null> {
  if (dbInstance) {
    return dbInstance;
  }

  if (dbInitPromise) {
    return dbInitPromise;
  }

  dbInitPromise = (async () => {
    try {
      let initializedDb: Database;
      if (browserHasPersistence()) {
        const { database } = await readLatestSqlite();
        initializedDb = database;
      } else {
        const SQL = await getSqliteModule();
        initializedDb = new SQL.Database();
        ensureSqliteSchemas(initializedDb);
      }

      dbInstance = initializedDb;

      // Calcular tamaño actual
      const initialBytes = initializedDb.export();
      lastKnownBytes = initialBytes.length;

      return dbInstance;
    } catch (err) {
      console.warn('[SQLite] Error fatal inicializando SQLite WASM:', err);
      return null;
    } finally {
      dbInitPromise = null;
    }
  })();

  return dbInitPromise;
}

/** Espera a que terminen las operaciones locales ya enviadas. */
export async function flushSqlitePersist(): Promise<boolean> {
  await localOperations;
  return !!dbInstance && lastWriteConfirmed;
}

/**
 * Persiste la base de datos SQLite en disco físico (OPFS) evitando duplicar binarios pesados
 * (> 32 MB) dentro de IndexedDB cuando OPFS ya confirmó la escritura.
 */
async function persistSqliteToDisk(database: Database, requireOpfs: boolean): Promise<boolean> {
  try {
    const bytes = database.export();
    const opfsDone = await writeOpfsBinary(bytes);
    if (!opfsDone && requireOpfs) return false;
    let fallbackDone = false;
    if (opfsDone && bytes.length > SQLITE_FALLBACK_SNAPSHOT_MAX_BYTES) {
      snapshotRedundancySkipped = true;
      await deleteSnapshotFallback().catch(() => {});
    } else {
      snapshotRedundancySkipped = false;
      fallbackDone = await writeSnapshotFallback(bytes);
    }
    if (!opfsDone && !fallbackDone) return false;
    lastKnownBytes = bytes.length;
    lastPersistWarning = bytes.length > SQLITE_WASM_RECOMMENDED_MAX_BYTES
      ? `Base SQLite WASM (${formatSqliteBytes(bytes.length)}) supera el umbral recomendado en RAM.`
      : null;
    if (opfsDone) {
      await compactOpfsWal().catch(() => {});
    }
    return true;
  } catch (err: any) {
    lastPersistWarning = err?.message || 'Error exportando snapshot SQLite WASM';
    console.warn('[SQLite] Error persistiendo SQLite a disco:', err);
    return false;
  }
}

// Holding this lock across read, mutation and confirmed write prevents stale snapshots
// from overwriting other tabs. Local sequencing also covers callers in the same tab.
let localOperations: Promise<unknown> = Promise.resolve();
let lastWriteConfirmed = true;
const observedKeys = new Map<string, string | null>();
const entityKey = (store: string, key: string) => JSON.stringify([store, key]);

function fingerprintEntityValue(value: string | null): string | null {
  if (value === null) return null;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${value.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

export class SqliteWriteConflict extends Error {
  constructor() {
    super('El registro SQLite cambió en otra pestaña. Vuelve a cargarlo antes de editar.');
    this.name = 'SqliteWriteConflict';
  }
}

export class SqlitePersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlitePersistenceError';
  }
}

const browserHasPersistence = () => (typeof document !== 'undefined' && typeof document.createElement === 'function') ||
  (typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory);
const isDesktopSingleWindowProtocol = () => {
  if (typeof window === 'undefined') return false;
  const proto = window.location?.protocol || '';
  return proto === 'file:' || proto === 'tauri:';
};
const sqliteLocks = () => typeof navigator !== 'undefined' ? navigator.locks : undefined;

async function readLatestSqlite(): Promise<{ database: Database; fromOpfs: boolean }> {
  ensureSqliteSyncChannel();
  const SQL = await getSqliteModule();
  const [opfs, fallback] = await Promise.all([readOpfsBinary(), readSnapshotFallback()]);
  if (!opfs && isOpfsActive) {
    throw new SqlitePersistenceError('La base principal de SQLite está temporalmente inaccesible.');
  }
  const sources: Array<readonly [Uint8Array | null, boolean]> =
    opfs && fallback && bytesEqualFast(opfs, fallback)
      ? [[opfs, true]]
      : [[opfs, true], [fallback, false]];

  let latest: Database | null = null;
  let highestRevision = -1;
  let fromOpfs = false;
  for (const [bytes, physical] of sources) {
    if (!bytes) continue;
    let candidate: Database | undefined;
    try {
      candidate = new SQL.Database(bytes) as Database;
      ensureSqliteSchemas(candidate);
      const version = Number(candidate.exec('SELECT revision FROM cisco_storage_revision')[0]?.values[0]?.[0] ?? 0);
      if (version <= highestRevision) {
        candidate.close();
        continue;
      }
      latest?.close();
      latest = candidate;
      highestRevision = version;
      fromOpfs = physical;
    } catch (error) {
      candidate?.close();
      console.warn('[SQLite] Snapshot ilegible:', error);
    }
  }
  if (!latest && (opfs || fallback)) throw new SqlitePersistenceError('Los snapshots SQLite existentes son ilegibles.');
  const database = latest ?? new SQL.Database() as Database;
  if (!latest) ensureSqliteSchemas(database);

  // Crash recovery: reaplicar cualquier entrada WAL OPFS aún no compactada
  const pendingWal = await readOpfsWalEntries().catch(() => []);
  if (pendingWal.length > 0) {
    replayWalEntriesIntoDb(database, pendingWal);
  }
  sqliteRevisionDirty = false;
  return { database, fromOpfs };
}

function setActiveDatabase(database: Database): void {
  if (dbInstance && dbInstance !== database) dbInstance.close();
  dbInstance = database;
}

function withSqliteLock<T>(mode: 'shared' | 'exclusive', work: () => Promise<T>): Promise<T> {
  const locks = sqliteLocks();
  const result = localOperations.then(() =>
    locks ? locks.request(`cisco-sqlite:${SQLITE_DB_FILENAME}`, { mode }, work) : work()
  );
  localOperations = result.catch(() => {});
  return result;
}

function entityValue(database: Database, store: string, key: string): string | null {
  const statement = database.prepare('SELECT value_json FROM cisco_kv_store WHERE store_name = ? AND key = ?');
  try {
    statement.bind([store, key]);
    return statement.step() ? String(statement.get()[0]) : null;
  } finally {
    statement.free();
  }
}

async function mutateSqlite(
  mutation: (database: Database) => Database | void,
  entity?: { store: string; key: string },
  walOp?: { op: 'put' | 'delete'; store: string; key: string; payload?: unknown },
): Promise<void> {
  const persistent = browserHasPersistence();
  const locks = sqliteLocks();
  if (persistent && !locks && !isDesktopSingleWindowProtocol()) {
    lastWriteConfirmed = false;
    lastPersistWarning = 'No se confirmó la escritura SQLite. Este entorno no puede coordinar pestañas.';
    if (await readOpfsBinary() || await readSnapshotFallback() || isOpfsActive) {
      throw new SqlitePersistenceError(lastPersistWarning);
    }
    throw new Error(lastPersistWarning);
  }
  const identity = entity && entityKey(entity.store, entity.key);
  await withSqliteLock('exclusive', async () => {
    lastWriteConfirmed = false;
    if (!persistent) {
      const database = await getSqliteDb();
      if (!database) throw new Error('SQLite no está disponible.');
      const replacement = mutation(database);
      if (replacement) setActiveDatabase(replacement);
      lastKnownBytes = dbInstance?.export().length ?? 0;
      lastWriteConfirmed = true;
      return;
    }
    const canReuseMemory =
      !sqliteRevisionDirty &&
      Boolean(dbInstance) &&
      (isDesktopSingleWindowProtocol() ||
        (lastOpfsMetaSignature !== '' && (await readOpfsMetaSignature()) === lastOpfsMetaSignature));

    const loaded = canReuseMemory && dbInstance
      ? { database: dbInstance, fromOpfs: isOpfsActive }
      : await readLatestSqlite();
    const { database, fromOpfs } = loaded;
    let target = database;
    let inSavepoint = false;
    let walAppended = false;
    try {
      const revision = Number(database.exec('SELECT revision FROM cisco_storage_revision')[0].values[0][0]);
      if (entity && identity && observedKeys.has(identity) &&
        observedKeys.get(identity) !== fingerprintEntityValue(entityValue(database, entity.store, entity.key))) {
        throw new SqliteWriteConflict();
      }
      // Aislar la mutación en SAVEPOINT para garantizar rollback limpio en RAM si falla la mutación o persistencia
      database.run('SAVEPOINT sp_mutate_sqlite');
      inSavepoint = true;
      const replacement = mutation(database);
      if (replacement) {
        database.run('RELEASE SAVEPOINT sp_mutate_sqlite');
        inSavepoint = false;
        target = replacement;
      }
      target.run('UPDATE cisco_storage_revision SET revision = ? WHERE id = 1', [revision + 1]);
      if (inSavepoint && target === database) {
        database.run('RELEASE SAVEPOINT sp_mutate_sqlite');
        inSavepoint = false;
      }
      // Write-Ahead Log ONLY after in-memory mutation & revision check succeed cleanly
      if (walOp) {
        walAppended = await appendOpfsWalEntry(walOp.op, walOp.store, walOp.key, walOp.payload).catch(() => false);
      }
      if (!await persistSqliteToDisk(target, fromOpfs || isOpfsActive)) {
        if (walAppended) {
          await compactOpfsWal().catch(() => {});
        }
        sqliteRevisionDirty = true;
        lastPersistWarning = 'No se confirmó la escritura SQLite. Vuelve a intentar cuando el almacenamiento esté disponible.';
        if (revision > 0 || fromOpfs) throw new SqlitePersistenceError(lastPersistWarning);
        throw new Error(lastPersistWarning);
      }
      if (entity && identity) {
        observedKeys.set(identity, fingerprintEntityValue(entityValue(target, entity.store, entity.key)));
      }
      setActiveDatabase(target);
      sqliteRevisionDirty = false;
      broadcastSqliteChanged();
      lastWriteConfirmed = true;
    } catch (err) {
      if (inSavepoint) {
        try {
          database.run('ROLLBACK TO SAVEPOINT sp_mutate_sqlite');
          database.run('RELEASE SAVEPOINT sp_mutate_sqlite');
        } catch {}
      }
      if (database === dbInstance) {
        sqliteRevisionDirty = true;
      }
      throw err;
    } finally {
      if (database !== dbInstance) database.close();
      if (target !== database && target !== dbInstance) target.close();
    }
  });
}

async function readSqlite<T>(query: (database: Database) => T): Promise<T | undefined> {
  return withSqliteLock('shared', async () => {
    if (sqliteLocks() && browserHasPersistence()) {
      ensureSqliteSyncChannel();
      const canUseCached =
        !sqliteRevisionDirty &&
        Boolean(dbInstance) &&
        (isDesktopSingleWindowProtocol() ||
          (lastOpfsMetaSignature !== '' && (await readOpfsMetaSignature()) === lastOpfsMetaSignature));
      if (!canUseCached) {
        const { database } = await readLatestSqlite();
        setActiveDatabase(database);
      }
    }
    const database = await getSqliteDb();
    return database ? query(database) : undefined;
  });
}

// ============================================================================
// OPERACIONES SQLITE UNIVERSALES (COMPATIBILIDAD CON STORES)
// ============================================================================

/**
 * Guarda o actualiza un valor serializado en la tabla `cisco_kv_store` de SQLite.
 */
export async function sqliteSet<T>(storeName: string, key: string, value: T): Promise<boolean> {
  try {
    const updatedAt = new Date().toISOString();
    await mutateSqlite((db) => {
      const jsonStr = JSON.stringify(value);
      const now = updatedAt;

      db.run(
        `INSERT OR REPLACE INTO cisco_kv_store (store_name, key, value_json, updated_at) VALUES (?, ?, ?, ?)`,
        [storeName, key, jsonStr, now]
      );

      // Si es una entidad especializada, reflejar en su tabla relacional para consultas de alto rendimiento
      if (storeName === 'estimates' && typeof value === 'object' && value !== null) {
        const r = value as any;
        db.run(
          `INSERT OR REPLACE INTO cisco_estimates (id, estimate_id, deal_id, partner_name, client_final_name, total_net_usd, is_private, sync_status, version_num, creator, data_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            key,
            r.estimateId || r.id || key,
            r.dealId || null,
            r.partnerName || null,
            r.clientFinalName || null,
            Number(r.totalNetCisco ?? r.financialSummary?.totalNet ?? r.currentAmount) || 0,
            (r.isPrivate || r.isRestricted || r.isLocalOnly) ? 1 : 0,
            r.syncStatus || 'SYNCED',
            Number(r.activeVersion ?? r.versionNum) || 1,
            typeof r.creator === 'string' ? r.creator : r.creator?.username || null,
            jsonStr,
            r.createdAt || now,
            now,
          ]
        );
      } else if (storeName === 'offline_queue' && typeof value === 'object' && value !== null) {
        const q = value as any;
        db.run(
          `INSERT OR REPLACE INTO cisco_offline_queue (id, action_type, entity_key, payload_json, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            key,
            q.action || q.actionType || 'unknown',
            q.entityKey || null,
            jsonStr,
            q.status || (Number(q.retryCount) >= 5 ? 'FAILED' : 'PENDING'),
            typeof q.createdAt === 'number' ? new Date(q.createdAt).toISOString() : q.createdAt || now,
          ]
        );
      }
    }, { store: storeName, key }, { op: 'put', store: storeName, key, payload: { value, updatedAt } });
    return true;
  } catch (err) {
    if (err instanceof SqliteWriteConflict || err instanceof SqlitePersistenceError) throw err;
    console.warn(`[SQLite] Error en sqliteSet(${storeName}, ${key}):`, err);
    return false;
  }
}

/**
 * Recupera un valor desde la tabla `cisco_kv_store` de SQLite.
 */
export async function sqliteGet<T>(storeName: string, key: string): Promise<T | null> {
  try {
    return await readSqlite((db) => {
      const value = entityValue(db, storeName, key);
      observedKeys.set(entityKey(storeName, key), fingerprintEntityValue(value));
      return value === null ? null : JSON.parse(value) as T;
    }) ?? null;
  } catch (err) {
    console.warn(`[SQLite] Error en sqliteGet(${storeName}, ${key}):`, err);
    return null;
  }
}

/**
 * Elimina una clave de la tabla `cisco_kv_store` de SQLite.
 */
export async function sqliteDelete(storeName: string, key: string): Promise<boolean> {
  try {
    await mutateSqlite((db) => {
      db.run(`DELETE FROM cisco_kv_store WHERE store_name = ? AND key = ?`, [storeName, key]);
      if (storeName === 'estimates') {
        db.run(`DELETE FROM cisco_estimates WHERE id = ?`, [key]);
      } else if (storeName === 'offline_queue') {
        db.run(`DELETE FROM cisco_offline_queue WHERE id = ?`, [key]);
      }
    }, { store: storeName, key }, { op: 'delete', store: storeName, key });
    return true;
  } catch (err) {
    if (err instanceof SqliteWriteConflict || err instanceof SqlitePersistenceError) throw err;
    console.warn(`[SQLite] Error en sqliteDelete(${storeName}, ${key}):`, err);
    return false;
  }
}

/**
 * Obtiene todos los registros de un store en SQLite.
 */
export async function sqliteGetAll<T>(storeName: string): Promise<T[]> {
  try {
    return await readSqlite((db) => {
      const results: T[] = [];
      const stmt = db.prepare(`SELECT key, value_json FROM cisco_kv_store WHERE store_name = ?`);
      try {
        for (const key of observedKeys.keys()) {
          if (key.startsWith(`[${JSON.stringify(storeName)},`)) observedKeys.delete(key);
        }
        stmt.bind([storeName]);

        while (stmt.step()) {
          const row = stmt.getAsObject();
          if (row.value_json) {
            try {
              const rawJson = String(row.value_json);
              results.push(JSON.parse(rawJson));
              observedKeys.set(entityKey(storeName, String(row.key)), fingerprintEntityValue(rawJson));
            } catch {}
          }
        }
      } finally {
        stmt.free();
      }
      return results;
    }) ?? [];
  } catch (err) {
    console.warn(`[SQLite] Error en sqliteGetAll(${storeName}):`, err);
    return [];
  }
}

/**
 * Limpia todos los registros de un store específico en SQLite.
 */
export async function sqliteClear(storeName: string): Promise<boolean> {
  try {
    await mutateSqlite((db) => {
      db.run(`DELETE FROM cisco_kv_store WHERE store_name = ?`, [storeName]);
      if (storeName === 'estimates') {
        db.run(`DELETE FROM cisco_estimates`);
      } else if (storeName === 'offline_queue') {
        db.run(`DELETE FROM cisco_offline_queue`);
      }
    });
    for (const key of observedKeys.keys()) {
      if (key.startsWith(`[${JSON.stringify(storeName)},`)) observedKeys.delete(key);
    }
    return true;
  } catch (err) {
    if (err instanceof SqlitePersistenceError) throw err;
    console.warn(`[SQLite] Error en sqliteClear(${storeName}):`, err);
    return false;
  }
}

/**
 * Ejecuta una sentencia SQL arbitraria en la base de datos.
 */
export async function sqliteRun(sql: string, params: any[] = []): Promise<boolean> {
  try {
    await mutateSqlite((db) => { db.run(sql, params); });
    return true;
  } catch (err) {
    console.warn(`[SQLite] Error ejecutando SQL "${sql}":`, err);
    return false;
  }
}

/**
 * Ejecuta una consulta SQL SELECT arbitraria y devuelve filas tipadas como objetos.
 */
export async function sqliteQuery<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const rows: T[] = [];
  try {
    return await readSqlite((db) => {
      const stmt = db.prepare(sql);
      try {
        stmt.bind(params);
        while (stmt.step()) {
          rows.push(stmt.getAsObject() as unknown as T);
        }
      } finally {
        stmt.free();
      }
      return rows;
    }) ?? [];
  } catch (err) {
    console.warn(`[SQLite] Error en consulta SQL "${sql}":`, err);
    return [];
  }
}

/**
 * Ejecuta VACUUM en SQLite para compactar, desfragmentar y optimizar el tamaño en disco.
 */
export async function sqliteVacuum(): Promise<{ success: boolean; freedBytes: number }> {
  try {
    const beforeBytes = lastKnownBytes;
    await mutateSqlite((db) => { db.run('VACUUM;'); });
    const afterBytes = lastKnownBytes;
    const freed = Math.max(0, beforeBytes - afterBytes);
    return { success: true, freedBytes: freed };
  } catch (err) {
    console.warn('[SQLite] Error ejecutando VACUUM:', err);
    return { success: false, freedBytes: 0 };
  }
}

/**
 * Exporta el archivo binario completo .sqlite de la base de datos activa.
 */
export function exportSqliteBinary(): Uint8Array | null {
  if (!dbInstance) return null;
  try {
    return dbInstance.export();
  } catch {
    return null;
  }
}

export async function exportSqliteBinaryAsync(): Promise<Uint8Array | null> {
  try {
    return (await readSqlite((db) => db.export())) ?? null;
  } catch {
    return null;
  }
}

/**
 * Genera la descarga en el navegador del archivo binario .sqlite de la base de datos local.
 */
export async function downloadSqliteDatabase(): Promise<boolean> {
  try {
    const bytes = await readSqlite((db) => db.export());
    if (!bytes) return false;
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/x-sqlite3' });
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const filename = `cisco_automated_${dateStr}_${timeStr}.sqlite`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
    return true;
  } catch (err) {
    console.warn('[SQLite] Error descargando base de datos SQLite:', err);
    return false;
  }
}

/**
 * Importa y restaura la base de datos a partir de un archivo binario .sqlite.
 */
export async function importSqliteDatabase(bytes: Uint8Array): Promise<boolean> {
  try {
    const SQL = await getSqliteModule();
    await mutateSqlite(() => {
      const replacement = new SQL.Database(bytes) as Database;
      try {
        if (replacement.exec('PRAGMA quick_check')[0]?.values[0]?.[0] !== 'ok') {
          throw new Error('La base seleccionada no pasó la comprobación de integridad.');
        }
        ensureSqliteSchemas(replacement);
        return replacement;
      } catch (error) {
        replacement.close();
        throw error;
      }
    });
    observedKeys.clear();
    return true;
  } catch (err) {
    console.warn('[SQLite] Error importando archivo SQLite:', err);
    return false;
  }
}

/**
 * Obtiene métricas y conteo de tablas para el Monitor de Salud & Diagnóstico.
 */
export async function getSqliteMetrics(): Promise<SqliteMetrics> {
  const isSupported = true;
  let isReady = false;

  let counts = {
    kv_store: 0,
    estimates: 0,
    pipeline_deals: 0,
    forecast_records: 0,
    offline_queue: 0,
  };

  try {
    const queried = await readSqlite((db) => {
      const getCount = (table: string) => {
        try {
          const res = db.exec(`SELECT COUNT(*) AS c FROM ${table}`);
          if (res.length > 0 && res[0].values.length > 0) {
            return Number(res[0].values[0][0]) || 0;
          }
        } catch {}
        return 0;
      };
      return {
        kv_store: getCount('cisco_kv_store'),
        estimates: getCount('cisco_estimates'),
        pipeline_deals: getCount('cisco_pipeline_deals'),
        forecast_records: getCount('cisco_forecast_records'),
        offline_queue: getCount('cisco_offline_queue'),
      };
    });
    if (queried) {
      counts = queried;
      isReady = true;
    }
  } catch {
    isReady = !!dbInstance;
  }

  return {
    isSupported,
    isReady,
    engine: isReady
      ? isOpfsActive
        ? 'SQLite v3 (WASM / OPFS)'
        : 'SQLite v3 (WASM / In-Memory)'
      : 'Inicializando...',
    databaseBytes: lastKnownBytes,
    databaseFormatted: formatSqliteBytes(lastKnownBytes),
    isOpfsActive,
    snapshotRedundancySkipped,
    lastPersistWarning,
    tables: counts,
  };
}
