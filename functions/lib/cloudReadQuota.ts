// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: Daily Cloud DB Read Quota Estimator (50K/day)
// Tracks estimated document reads per Pacific Time day (matches Base Cloud
// Spark reset at 00:00 PT = 08:00 UTC / 05:00 CL summer, 07:00 UTC / 03:00 CL winter)
// meter itself never burns Cloud DB reads or KV write quota.
// ============================================================================

import type { EdgeEnv } from './edgeAuth';

export const DAILY_READ_QUOTA_LIMIT = 50_000;
const KV_PREFIX = 'quota:reads:';
const KV_TTL_SECONDS = 172_800; // 48 hours
const FLUSH_MIN_DELTA = 250;
const FLUSH_MIN_INTERVAL_MS = 180_000; // 3 minutes
const MAX_TRACKED_COLLECTIONS = 24;

export interface CloudReadQuotaStats {
  dateKey: string;
  readsUsed: number;
  dailyLimit: number;
  pct: number;
  resetAtUtcIso: string;
  resetAtChileLabel: string;
  byCollection: Record<string, number>;
  scopeNote: string;
}

interface QuotaBucketState {
  dateKey: string;
  pendingReads: number;
  pendingByCollection: Record<string, number>;
  lastFlushMs: number;
  flushing: Promise<void> | null;
}

let state: QuotaBucketState = {
  dateKey: getPacificDateKey(),
  pendingReads: 0,
  pendingByCollection: {},
  lastFlushMs: Date.now(),
  flushing: null,
};

function getTimeZoneDateParts(nowMs: number, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(nowMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value) || 0;
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

function pacificOffsetMsAt(utcMs: number): number {
  const p = getTimeZoneDateParts(utcMs, 'America/Los_Angeles');
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - utcMs;
}

export function getPacificDateKey(nowMs = Date.now()): string {
  try {
    const p = getTimeZoneDateParts(nowMs, 'America/Los_Angeles');
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function getNextPacificResetInfo(nowMs = Date.now()): { resetAtUtcIso: string; resetAtChileLabel: string } {
  let nextMidnightUtcMs = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate() + 1,
    8,
    0,
    0,
    0
  );
  try {
    const p = getTimeZoneDateParts(nowMs, 'America/Los_Angeles');
    const approxUtc = Date.UTC(p.year, p.month - 1, p.day + 1, 0, 0, 0, 0);
    const offset1 = pacificOffsetMsAt(approxUtc);
    const candidate = approxUtc - offset1;
    const offset2 = pacificOffsetMsAt(candidate);
    nextMidnightUtcMs = approxUtc - offset2;
  } catch {}
  const nextMidnight = new Date(nextMidnightUtcMs);
  let chileHour = '05:00';
  try {
    chileHour = new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(nextMidnight);
  } catch {}
  return {
    resetAtUtcIso: nextMidnight.toISOString(),
    resetAtChileLabel: `${chileHour} CL (00:00 PT)`,
  };
}

function ensureCurrentDay(nowMs = Date.now()): string {
  const today = getPacificDateKey(nowMs);
  if (state.dateKey !== today) {
    state = {
      dateKey: today,
      pendingReads: 0,
      pendingByCollection: {},
      lastFlushMs: nowMs,
      flushing: null,
    };
  }
  return today;
}

function sanitizeCollectionKey(rawCollection: string): string {
  const clean = String(rawCollection || 'otros').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? clean.slice(0, 48) : 'otros';
}

function addIntoMap(target: Record<string, number>, key: string, count: number): void {
  if (count <= 0) return;
  if (!(key in target) && Object.keys(target).length >= MAX_TRACKED_COLLECTIONS) {
    target.otros = (target.otros || 0) + count;
    return;
  }
  target[key] = (target[key] || 0) + count;
}

export function resetDailyReadQuotaStateForTests(): void {
  state = {
    dateKey: getPacificDateKey(),
    pendingReads: 0,
    pendingByCollection: {},
    lastFlushMs: Date.now(),
    flushing: null,
  };
}

async function flushPendingToKv(env: EdgeEnv | undefined, targetDateKey: string): Promise<void> {
  if (!env?.EDGE_SECURITY_KV) return;
  if (state.flushing) {
    await state.flushing.catch(() => {});
    return;
  }
  if (state.dateKey !== targetDateKey || state.pendingReads <= 0) return;

  const deltaTotal = state.pendingReads;
  const deltaCols = { ...state.pendingByCollection };
  state.pendingReads = 0;
  state.pendingByCollection = {};
  state.lastFlushMs = Date.now();

  const task = (async () => {
    const kvKey = `${KV_PREFIX}${targetDateKey}`;
    try {
      const existingRaw = await env.EDGE_SECURITY_KV!.get(kvKey);
      const existing = existingRaw
        ? (JSON.parse(existingRaw) as { total?: number; byCollection?: Record<string, number> })
        : null;
      const mergedTotal = Math.max(0, Number(existing?.total) || 0) + deltaTotal;
      const mergedCols: Record<string, number> = {};
      if (existing?.byCollection && typeof existing.byCollection === 'object') {
        for (const [k, v] of Object.entries(existing.byCollection)) {
          addIntoMap(mergedCols, sanitizeCollectionKey(k), Math.max(0, Number(v) || 0));
        }
      }
      for (const [k, v] of Object.entries(deltaCols)) {
        addIntoMap(mergedCols, sanitizeCollectionKey(k), Math.max(0, Number(v) || 0));
      }
      await env.EDGE_SECURITY_KV!.put(
        kvKey,
        JSON.stringify({ total: mergedTotal, byCollection: mergedCols, updatedAt: new Date().toISOString() }),
        { expirationTtl: KV_TTL_SECONDS }
      );
    } catch {
      // Restore unsaved delta if KV is momentarily unavailable (only if still same UTC day)
      if (state.dateKey === targetDateKey) {
        state.pendingReads += deltaTotal;
        for (const [k, v] of Object.entries(deltaCols)) {
          addIntoMap(state.pendingByCollection, k, v);
        }
      }
    }
  })();

  state.flushing = task;
  try {
    await task;
  } finally {
    if (state.flushing === task) state.flushing = null;
  }
}

/**
 * Records estimated document reads for the current UTC day in memory and flushes
 * to EDGE_SECURITY_KV infrequently (every >= 250 reads or >= 3 min).
 */
export function recordCloudDbReads(
  collectionName: string,
  count: number,
  env?: EdgeEnv,
  waitUntil?: (promise: Promise<unknown>) => void
): void {
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  if (safeCount <= 0) return;
  const nowMs = Date.now();
  const today = ensureCurrentDay(nowMs);
  state.pendingReads += safeCount;
  addIntoMap(state.pendingByCollection, sanitizeCollectionKey(collectionName), safeCount);

  if (
    env?.EDGE_SECURITY_KV &&
    (state.pendingReads >= FLUSH_MIN_DELTA || nowMs - state.lastFlushMs >= FLUSH_MIN_INTERVAL_MS)
  ) {
    const flushPromise = flushPendingToKv(env, today).catch(() => {});
    if (typeof waitUntil === 'function') {
      waitUntil(flushPromise);
    }
  }
}

/**
 * Returns the daily Cloud DB read estimate snapshot (Admin only).
 * Optionally flushes pending in-isolate delta when called during an Admin health probe.
 */
export async function getDailyReadQuotaStats(
  env?: EdgeEnv,
  options?: { flushIfPositive?: boolean }
): Promise<CloudReadQuotaStats> {
  const nowMs = Date.now();
  const today = ensureCurrentDay(nowMs);
  const kv = env?.EDGE_SECURITY_KV;

  if (state.flushing) {
    await state.flushing.catch(() => {});
  }
  if (options?.flushIfPositive && kv && state.pendingReads > 0) {
    await flushPendingToKv(env, today);
  }

  let kvTotal = 0;
  const combinedCols: Record<string, number> = {};
  if (kv) {
    try {
      const existingRaw = await kv.get(`${KV_PREFIX}${today}`);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw) as { total?: number; byCollection?: Record<string, number> };
        kvTotal = Math.max(0, Number(parsed?.total) || 0);
        if (parsed?.byCollection && typeof parsed.byCollection === 'object') {
          for (const [k, v] of Object.entries(parsed.byCollection)) {
            addIntoMap(combinedCols, sanitizeCollectionKey(k), Math.max(0, Number(v) || 0));
          }
        }
      }
    } catch {}
  }

  const readsUsed = kvTotal + state.pendingReads;
  for (const [k, v] of Object.entries(state.pendingByCollection)) {
    addIntoMap(combinedCols, sanitizeCollectionKey(k), Math.max(0, Number(v) || 0));
  }

  const pct = Math.min(999, Math.round((readsUsed / DAILY_READ_QUOTA_LIMIT) * 1000) / 10);
  const { resetAtUtcIso, resetAtChileLabel } = getNextPacificResetInfo(nowMs);

  // Keep only top 8 collections sorted descending to keep payload compact
  const topEntries = Object.entries(combinedCols)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const byCollection: Record<string, number> = {};
  for (const [k, v] of topEntries) byCollection[k] = v;

  return {
    dateKey: today,
    readsUsed,
    dailyLimit: DAILY_READ_QUOTA_LIMIT,
    pct,
    resetAtUtcIso,
    resetAtChileLabel,
    byCollection,
    scopeNote: `Estimación operativa diaria PT (reinicio ${resetAtChileLabel}).`,
  };
}
