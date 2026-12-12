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
const MAX_WAL_BYTES = 2 * 1024 * 1024; // Compact at 2 MB
let walSeq = 0;
let walChain: Promise<void> = Promise.resolve();

export function isOpfsWalSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.storage) &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

export async function appendOpfsWalEntry(
  op: 'put' | 'delete',
  store: string,
  key: string,
  payload?: unknown
): Promise<boolean> {
  if (!isOpfsWalSupported()) return false;
  let ok = false;
  const run = async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(WAL_FILENAME, { create: true });
      const file = await handle.getFile();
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
      const writable = await handle.createWritable({ keepExistingData: file.size < MAX_WAL_BYTES });
      if (file.size < MAX_WAL_BYTES) {
        await writable.seek(file.size);
      }
      await writable.write(line);
      await writable.close();
      ok = true;
    } catch {
      ok = false;
    }
  };
  walChain = walChain.then(run, run);
  await walChain;
  return ok;
}

export async function readOpfsWalEntries(): Promise<WalEntry[]> {
  if (!isOpfsWalSupported()) return [];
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
}

export async function compactOpfsWal(): Promise<boolean> {
  if (!isOpfsWalSupported()) return false;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(WAL_FILENAME, { create: true });
    // @ts-ignore
    const writable = await handle.createWritable({ keepExistingData: false });
    await writable.write('');
    await writable.close();
    return true;
  } catch {
    return false;
  }
}
