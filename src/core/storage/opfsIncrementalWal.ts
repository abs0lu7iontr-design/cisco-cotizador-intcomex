// ============================================================================
// CISCO AUTOMATED v2.37.0 - OPFS INCREMENTAL WRITE-AHEAD LOG (WAL)
// Complementa sqliteStorageEngine.ts con registros incrementales O(1) en disco
// OPFS (NDJSON append) para evitar re-exportaciones completas innecesarias en
// escrituras frecuentes de metadatos, con compactación automática y fallback.
// ============================================================================

export interface WalEntry {
  seq: number;
  ts: string;
  op: 'put' | 'delete';
  store: string;
  key: string;
  payload?: unknown;
}

const WAL_FILENAME = 'cisco_automated_incremental.wal.ndjson';
const MAX_WAL_BYTES = 4 * 1024 * 1024; // Soft upper guard against unbounded WAL growth
let walSeq = 0;
let walChain: Promise<void> = Promise.resolve();

export function isOpfsWalSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage) &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

function enqueueWalOp<T>(op: () => Promise<T>): Promise<T> {
  let result!: T;
  const run = async () => {
    result = await op();
  };
  const next = walChain.then(run, run);
  walChain = next.then(() => {}, () => {});
  return next.then(() => result);
}

export async function appendOpfsWalEntry(
  op: 'put' | 'delete',
  store: string,
  key: string,
  payload?: unknown
): Promise<boolean> {
  if (!isOpfsWalSupported()) return false;
  return enqueueWalOp(async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(WAL_FILENAME, { create: true });
      const file = await handle.getFile();
      // Never silently wipe uncheckpointed entries on size limit; caller compacts after snapshot confirmation
      if (file.size >= MAX_WAL_BYTES) {
        return false;
      }
      const entry: WalEntry = {
        seq: ++walSeq,
        ts: new Date().toISOString(),
        op,
        store,
        key,
        ...(op === 'put' ? { payload } : {}),
      };
      const line = `${JSON.stringify(entry)}\n`;
      // @ts-ignore - keepExistingData is standard in OPFS FileSystemFileHandle.createWritable
      const writable = await handle.createWritable({ keepExistingData: true });
      try {
        await writable.seek(file.size);
        await writable.write(line);
        await writable.close();
      } catch (writeErr) {
        await writable.abort().catch(() => {});
        throw writeErr;
      }
      return true;
    } catch {
      return false;
    }
  });
}

export async function readOpfsWalEntries(): Promise<WalEntry[]> {
  if (!isOpfsWalSupported()) return [];
  return enqueueWalOp(async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(WAL_FILENAME);
      const file = await handle.getFile();
      if (file.size === 0) return [];
      const text = await file.text();
      const entries: WalEntry[] = [];
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as WalEntry;
          if (parsed && typeof parsed.store === 'string' && typeof parsed.key === 'string') {
            entries.push(parsed);
          }
        } catch {
          // Ignore truncated trailing line after abrupt power loss
        }
      }
      return entries;
    } catch {
      return [];
    }
  });
}

export async function compactOpfsWal(): Promise<boolean> {
  if (!isOpfsWalSupported()) return false;
  return enqueueWalOp(async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(WAL_FILENAME, { create: true });
      // @ts-ignore
      const writable = await handle.createWritable({ keepExistingData: false });
      try {
        await writable.write('');
        await writable.close();
      } catch (writeErr) {
        await writable.abort().catch(() => {});
        throw writeErr;
      }
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * Reaplica entradas WAL no compactadas dentro de una instancia SQLite abierta
 * para garantizar recuperación tras cierres abruptos antes de completar el snapshot OPFS.
 */
export function replayWalEntriesIntoDb(
  db: { run: (sql: string, params?: any[]) => any },
  entries: WalEntry[]
): number {
  if (!entries || entries.length === 0) return 0;
  let replayed = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.store !== 'string' || typeof entry.key !== 'string') continue;
    try {
      if (entry.op === 'delete') {
        db.run(`DELETE FROM cisco_kv_store WHERE store_name = ? AND key = ?`, [entry.store, entry.key]);
        if (entry.store === 'estimates') {
          db.run(`DELETE FROM cisco_estimates WHERE id = ?`, [entry.key]);
        } else if (entry.store === 'offline_queue') {
          db.run(`DELETE FROM cisco_offline_queue WHERE id = ?`, [entry.key]);
        }
        replayed++;
      } else if (entry.op === 'put' && entry.payload && typeof entry.payload === 'object') {
        const payloadObj = entry.payload as Record<string, unknown>;
        if (!('value' in payloadObj)) continue;
        const val = payloadObj.value;
        const jsonStr = JSON.stringify(val);
        const ts = typeof payloadObj.updatedAt === 'string' ? payloadObj.updatedAt : entry.ts || new Date().toISOString();
        db.run(
          `INSERT OR REPLACE INTO cisco_kv_store (store_name, key, value_json, updated_at) VALUES (?, ?, ?, ?)`,
          [entry.store, entry.key, jsonStr, ts]
        );
        if (entry.store === 'estimates' && val && typeof val === 'object') {
          const r = val as any;
          db.run(
            `INSERT OR REPLACE INTO cisco_estimates (id, estimate_id, deal_id, partner_name, client_final_name, total_net_usd, is_private, sync_status, version_num, creator, data_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              entry.key,
              r.estimateId || r.id || entry.key,
              r.dealId || null,
              r.partnerName || null,
              r.clientFinalName || null,
              Number(r.totalNetCisco ?? r.financialSummary?.totalNet ?? r.currentAmount) || 0,
              (r.isPrivate || r.isRestricted || r.isLocalOnly) ? 1 : 0,
              r.syncStatus || 'SYNCED',
              Number(r.activeVersion ?? r.versionNum) || 1,
              typeof r.creator === 'string' ? r.creator : r.creator?.username || null,
              jsonStr,
              r.createdAt || ts,
              ts,
            ]
          );
        } else if (entry.store === 'offline_queue' && val && typeof val === 'object') {
          const q = val as any;
          db.run(
            `INSERT OR REPLACE INTO cisco_offline_queue (id, action_type, entity_key, payload_json, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              entry.key,
              q.action || q.actionType || 'unknown',
              q.entityKey || null,
              jsonStr,
              q.status || (Number(q.retryCount) >= 5 ? 'FAILED' : 'PENDING'),
              typeof q.createdAt === 'number' ? new Date(q.createdAt).toISOString() : q.createdAt || ts,
            ]
          );
        }
        replayed++;
      }
    } catch {
      // Skip malformed entry during crash recovery without aborting DB boot
    }
  }
  return replayed;
}
