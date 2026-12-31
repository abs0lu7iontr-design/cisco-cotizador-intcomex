// ============================================================================
// CISCO AUTOMATED - EDGE FIRESTORE BFF CLIENT
// Drop-in modular Firestore client backed exclusively by /api/cloud-db
// (Cloudflare Pages Functions BFF over Firestore REST v1).
// Eliminates browser Firebase Auth Custom Tokens and client SDK permission drift.
// ============================================================================

import { resolveEdgeApiUrl } from '../../utils/edgeCors';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../security/edgeSessionService';

const EDGE_SENTINEL_KEY = '__edgeType';
const DELETE_FIELD_SENTINEL = Object.freeze({ [EDGE_SENTINEL_KEY]: 'deleteField' });

export class EdgeCloudError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'FirebaseError';
    this.code = code;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class Bytes {
  private readonly _bytes: Uint8Array;
  private constructor(bytes: Uint8Array) {
    this._bytes = Uint8Array.from(bytes);
  }
  static fromUint8Array(array: Uint8Array): Bytes {
    return new Bytes(array);
  }
  static fromBase64String(b64: string): Bytes {
    return new Bytes(base64ToUint8(b64));
  }
  toUint8Array(): Uint8Array {
    return Uint8Array.from(this._bytes);
  }
  toBase64(): string {
    return uint8ToBase64(this._bytes);
  }
  isEqual(other: Bytes): boolean {
    if (!other || this._bytes.length !== other._bytes.length) return false;
    for (let i = 0; i < this._bytes.length; i++) {
      if (this._bytes[i] !== other._bytes[i]) return false;
    }
    return true;
  }
}

export class Timestamp {
  readonly seconds: number;
  readonly nanoseconds: number;
  constructor(seconds: number, nanoseconds: number) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }
  static fromDate(date: Date): Timestamp {
    const ms = date.getTime();
    const secs = Math.floor(ms / 1000);
    const ns = (ms - secs * 1000) * 1_000_000;
    return new Timestamp(secs, ns);
  }
  static fromMillis(ms: number): Timestamp {
    return Timestamp.fromDate(new Date(ms));
  }
  static now(): Timestamp {
    return Timestamp.fromDate(new Date());
  }
  toDate(): Date {
    return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1_000_000));
  }
  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1_000_000);
  }
}

export type DocumentData = Record<string, any>;
export type Unsubscribe = () => void;

export interface Firestore {
  readonly type: string;
  readonly projectId?: string;
  readonly app?: {
    name: string;
    options: { projectId: string };
  };
}

export interface DocumentReference<T = DocumentData> {
  readonly type: 'document';
  readonly firestore: Firestore;
  readonly id: string;
  readonly path: string;
  readonly parent: CollectionReference<T>;
}

export interface CollectionReference<_T = DocumentData> {
  readonly type: 'collection';
  readonly firestore: Firestore;
  readonly id: string;
  readonly path: string;
  readonly parent: DocumentReference<any> | null;
  readonly _filters?: SerializedWhere[];
  readonly _orderBy?: SerializedOrder[];
  readonly _limit?: number;
  readonly _startAfter?: unknown[];
  readonly _startAfterDocPath?: string;
}

export type Query<T = DocumentData> = CollectionReference<T> & {
  readonly _filters: SerializedWhere[];
  readonly _orderBy: SerializedOrder[];
  readonly _limit?: number;
  readonly _startAfter?: unknown[];
  readonly _startAfterDocPath?: string;
};

export interface QueryConstraint {
  readonly kind: 'where' | 'orderBy' | 'limit' | 'startAfter';
  field?: string;
  op?: WhereFilterOp;
  value?: unknown;
  direction?: 'asc' | 'desc';
  limitCount?: number;
  cursorValues?: unknown[];
}

export type WhereFilterOp =
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'in'
  | 'not-in'
  | 'array-contains'
  | 'array-contains-any';

interface SerializedWhere {
  field: string;
  op: WhereFilterOp;
  value: unknown;
}

interface SerializedOrder {
  field: string;
  direction: 'asc' | 'desc';
}

export interface DocumentSnapshot<T = DocumentData> {
  readonly id: string;
  readonly ref: DocumentReference<T>;
  readonly metadata: { fromCache: boolean; hasPendingWrites: boolean };
  exists(): boolean;
  data(): T;
}

export interface QueryDocumentSnapshot<T = DocumentData> extends DocumentSnapshot<T> {
  exists(): true;
  data(): T;
}

export interface QuerySnapshot<T = DocumentData> {
  readonly docs: Array<QueryDocumentSnapshot<T>>;
  readonly size: number;
  readonly empty: boolean;
  readonly metadata: { fromCache: boolean; hasPendingWrites: boolean };
  readonly nextEstimatePageCursor?: string | null;
  readonly truncated?: boolean;
  forEach(callback: (result: QueryDocumentSnapshot<T>) => void): void;
}

export interface SetOptions {
  merge?: boolean;
  mergeFields?: string[];
}

export interface SerializedWriteOp {
  type: 'set' | 'update' | 'delete';
  path: string;
  data?: Record<string, unknown>;
  merge?: boolean;
  mergeFields?: string[];
}

export function createEdgeFirestore(projectId: string): Firestore {
  const cleanPid = String(projectId || 'cisco-automated').trim();
  return {
    type: 'edge-bff',
    projectId: cleanPid,
    app: {
      name: '[DEFAULT]',
      options: { projectId: cleanPid },
    },
  };
}

export function getFirestore(appOrConfig?: any): Firestore {
  const pid = appOrConfig?.options?.projectId || appOrConfig?.projectId || 'cisco-automated';
  return createEdgeFirestore(pid);
}

export function deleteField(): unknown {
  return DELETE_FIELD_SENTINEL;
}

function normalizeJoinPath(base: string, segments: string[]): string {
  const cleanSegs = [base, ...segments]
    .flatMap((s) => String(s || '').split('/'))
    .map((s) => s.trim())
    .filter(Boolean);
  return cleanSegs.join('/');
}

function buildCollectionRef<T = DocumentData>(
  firestore: Firestore,
  fullPath: string
): CollectionReference<T> {
  const parts = fullPath.split('/').filter(Boolean);
  const parentDocPath = parts.length >= 3 ? parts.slice(0, -1).join('/') : '';
  return {
    type: 'collection',
    firestore,
    id: parts[parts.length - 1] || '',
    path: parts.join('/'),
    parent: parentDocPath ? buildDocRef(firestore, parentDocPath) : null,
  };
}

function buildDocRef<T = DocumentData>(
  firestore: Firestore,
  fullPath: string
): DocumentReference<T> {
  const parts = fullPath.split('/').filter(Boolean);
  const parentPath = parts.slice(0, -1).join('/');
  return {
    type: 'document',
    firestore,
    id: parts[parts.length - 1] || '',
    path: parts.join('/'),
    parent: buildCollectionRef<T>(firestore, parentPath),
  };
}

export function collection<T = DocumentData>(
  parent: Firestore | DocumentReference<any>,
  pathSegment: string,
  ...pathSegments: string[]
): CollectionReference<T> {
  const isDoc = 'path' in parent && parent.type === 'document';
  const firestore = isDoc ? (parent as DocumentReference<any>).firestore : (parent as Firestore);
  const basePath = isDoc ? (parent as DocumentReference<any>).path : '';
  const fullPath = normalizeJoinPath(basePath, [pathSegment, ...pathSegments]);
  return buildCollectionRef<T>(firestore, fullPath);
}

export function doc<T = DocumentData>(
  parent: Firestore | CollectionReference<T> | DocumentReference<any>,
  ...pathSegments: string[]
): DocumentReference<T> {
  const firestore =
    parent.type === 'document' || parent.type === 'collection'
      ? (parent as CollectionReference | DocumentReference).firestore
      : (parent as Firestore);
  const basePath =
    parent.type === 'document' || parent.type === 'collection'
      ? (parent as CollectionReference | DocumentReference).path
      : '';
  const fullPath = normalizeJoinPath(basePath, pathSegments);
  return buildDocRef<T>(firestore, fullPath);
}

export function where(fieldPath: string, opStr: WhereFilterOp, value: unknown): QueryConstraint {
  return { kind: 'where', field: fieldPath, op: opStr, value };
}

export function orderBy(fieldPath: string, directionStr: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { kind: 'orderBy', field: fieldPath, direction: directionStr };
}

export function limit(n: number): QueryConstraint {
  return { kind: 'limit', limitCount: n };
}

export function startAfter(...fieldValues: unknown[]): QueryConstraint {
  return { kind: 'startAfter', cursorValues: fieldValues };
}

export function query<T = DocumentData>(
  base: CollectionReference<T> | Query<T>,
  ...constraints: QueryConstraint[]
): Query<T> {
  const filters: SerializedWhere[] = [...(base._filters || [])];
  const orderClauses: SerializedOrder[] = [...(base._orderBy || [])];
  let limitNum: number | undefined = base._limit;
  let startAfterDocRef: any = null;
  let explicitStartAfterValues: unknown[] | undefined = base._startAfter ? [...base._startAfter] : undefined;
  let startAfterDocPath: string | undefined = base._startAfterDocPath;

  for (const c of constraints) {
    if (!c) continue;
    if (c.kind === 'where' && c.field && c.op) {
      filters.push({ field: c.field, op: c.op, value: c.value });
    } else if (c.kind === 'orderBy' && c.field) {
      orderClauses.push({ field: c.field, direction: c.direction || 'asc' });
    } else if (c.kind === 'limit' && typeof c.limitCount === 'number') {
      limitNum = c.limitCount;
    } else if (c.kind === 'startAfter' && Array.isArray(c.cursorValues) && c.cursorValues.length > 0) {
      const first = c.cursorValues[0] as any;
      if (first && typeof first === 'object' && first.ref?.path && typeof first.data === 'function') {
        startAfterDocRef = first;
        explicitStartAfterValues = undefined;
      } else {
        startAfterDocRef = null;
        explicitStartAfterValues = c.cursorValues;
        startAfterDocPath = undefined;
      }
    }
  }

  let startAfterVals: unknown[] | undefined = explicitStartAfterValues;
  if (startAfterDocRef) {
    const snapData = startAfterDocRef.data() || {};
    startAfterVals = orderClauses.map((o) => {
      if (o.field === '__name__') {
        return { [EDGE_SENTINEL_KEY]: 'reference', path: String(startAfterDocRef.ref.path) };
      }
      const segments = o.field.split('.');
      let cur: any = snapData;
      for (const seg of segments) {
        if (cur === null || cur === undefined || typeof cur !== 'object') {
          cur = undefined;
          break;
        }
        cur = cur[seg];
      }
      return cur !== undefined ? cur : null;
    });
    startAfterDocPath = String(startAfterDocRef.ref.path);
  }

  return {
    type: 'collection',
    firestore: base.firestore,
    id: base.id,
    path: base.path,
    parent: base.parent ?? null,
    _filters: filters,
    _orderBy: orderClauses,
    _limit: limitNum,
    _startAfter: startAfterVals,
    _startAfterDocPath: startAfterDocPath,
  };
}

function serializeForEdge(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (val === DELETE_FIELD_SENTINEL) return DELETE_FIELD_SENTINEL;
  if (val instanceof Bytes) {
    return { [EDGE_SENTINEL_KEY]: 'bytes', b64: val.toBase64() };
  }
  if (val instanceof Timestamp) {
    return { [EDGE_SENTINEL_KEY]: 'timestamp', iso: val.toDate().toISOString() };
  }
  if (val instanceof Date) {
    return { [EDGE_SENTINEL_KEY]: 'timestamp', iso: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return val.map(serializeForEdge).filter((x) => x !== undefined);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const encoded = serializeForEdge(v);
      if (encoded !== undefined) out[k] = encoded;
    }
    return out;
  }
  return val;
}

function deserializeFromEdge(val: unknown): any {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(deserializeFromEdge);
  const rec = val as Record<string, any>;
  if (rec[EDGE_SENTINEL_KEY] === 'bytes' && typeof rec.b64 === 'string') {
    return Bytes.fromBase64String(rec.b64);
  }
  if (rec[EDGE_SENTINEL_KEY] === 'timestamp' && typeof rec.iso === 'string') {
    return rec.iso;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(rec)) {
    out[k] = deserializeFromEdge(v);
  }
  return out;
}

async function callCloudDbRpc(firestore: Firestore, payload: Record<string, unknown>): Promise<any> {
  const fullPayload = {
    projectId: firestore?.projectId || undefined,
    ...payload,
  };

  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http')) {
    const pyApi = (window as any).pywebview?.api;
    if (pyApi && typeof pyApi.edge_cloud_db === 'function') {
      const tok = getEdgeSessionToken() || '';
      const res: any = await pyApi.edge_cloud_db(JSON.stringify(fullPayload), tok);
      if (!res || res.success === false) {
        const code = String(res?.code || (res?.status === 401 ? 'unauthenticated' : res?.status === 403 ? 'permission-denied' : 'unavailable'));
        throw new EdgeCloudError(code, String(res?.error || 'Error en puente Desktop Cloud DB.'));
      }
      return res;
    }
  }

  if (typeof fetch !== 'function') {
    throw new EdgeCloudError('unavailable', 'fetch no está disponible para Cloud DB.');
  }

  const res = await fetch(resolveEdgeApiUrl('/api/cloud-db'), {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getEdgeSessionHeaders(),
    },
    body: JSON.stringify(fullPayload),
  });

  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const fallbackCode =
      res.status === 401
        ? 'unauthenticated'
        : res.status === 403
          ? 'permission-denied'
          : res.status === 409
            ? 'aborted'
            : res.status === 429
              ? 'resource-exhausted'
              : 'unavailable';
    const code = String(data?.code || fallbackCode);
    const errMsg = String(data?.error || `Cloud DB HTTP ${res.status}`);
    throw new EdgeCloudError(code, errMsg);
  }

  return data;
}

export async function recordCommercialFileEvent(
  event: 'estimate-export' | 'dsv-export' | 'backup-export' | 'backup-restore', count?: number,
): Promise<boolean> {
  try {
    await callCloudDbRpc(createEdgeFirestore(''), { action: 'record_governance_event', event, count });
    return true;
  } catch {
    return false;
  }
}

function makeDocSnapshot<T = DocumentData>(
  ref: DocumentReference<T>,
  exists: boolean,
  rawData: Record<string, any> | null
): DocumentSnapshot<T> {
  const decoded = exists && rawData ? (deserializeFromEdge(rawData) as T) : (undefined as unknown as T);
  return {
    id: ref.id,
    ref,
    metadata: { fromCache: false, hasPendingWrites: false },
    exists: () => Boolean(exists),
    data: () => decoded,
  };
}

export async function getDoc<T = DocumentData>(
  ref: DocumentReference<T>,
  options?: { transaction?: string }
): Promise<DocumentSnapshot<T>> {
  const res = await callCloudDbRpc(ref.firestore, {
    action: 'get_doc',
    path: ref.path,
    ...(options?.transaction ? { transaction: options.transaction } : {}),
  });
  return makeDocSnapshot(ref, Boolean(res.exists), res.data || null);
}

export async function getDocFromServer<T = DocumentData>(
  ref: DocumentReference<T>
): Promise<DocumentSnapshot<T>> {
  return getDoc(ref);
}

export async function getDocs<T = DocumentData>(
  target: CollectionReference<T> | Query<T>,
  options?: { estimatePage: { cursor?: string } }
): Promise<QuerySnapshot<T>> {
  const q = target as Query<T>;
  const res = await callCloudDbRpc(target.firestore, {
    action: 'query_docs',
    collectionPath: target.path,
    filters: Array.isArray(q._filters) ? serializeForEdge(q._filters) : [],
    orderBy: Array.isArray(q._orderBy) ? q._orderBy : [],
    ...(typeof q._limit === 'number' ? { limit: q._limit } : {}),
    ...(Array.isArray(q._startAfter) ? { startAfter: serializeForEdge(q._startAfter) } : {}),
    ...(q._startAfterDocPath ? { startAfterDocPath: q._startAfterDocPath } : {}),
    ...(options ? { trackEstimatePage: true, estimatePageCursor: options.estimatePage.cursor } : {}),
  });

  const rawDocs: Array<{ id: string; path: string; data: Record<string, any> }> = Array.isArray(res.docs) ? res.docs : [];
  const docSnaps: Array<QueryDocumentSnapshot<T>> = rawDocs.map((item) => {
    const docRef = doc<T>(target.firestore, item.path);
    const decoded = deserializeFromEdge(item.data || {}) as T;
    return {
      id: item.id || docRef.id,
      ref: docRef,
      metadata: { fromCache: false, hasPendingWrites: false },
      exists: () => true as const,
      data: () => decoded,
    };
  });

  return {
    docs: docSnaps,
    size: docSnaps.length,
    empty: docSnaps.length === 0,
    metadata: { fromCache: false, hasPendingWrites: false },
    nextEstimatePageCursor: typeof res.nextEstimatePageCursor === 'string' ? res.nextEstimatePageCursor :
      res.nextEstimatePageCursor === null ? null : undefined,
    truncated: res.truncated === true,
    forEach: (cb) => docSnaps.forEach(cb),
  };
}

export async function getDocsFromServer<T = DocumentData>(
  target: CollectionReference<T> | Query<T>
): Promise<QuerySnapshot<T>> {
  return getDocs(target);
}

export async function setDoc<T = DocumentData>(
  ref: DocumentReference<T>,
  data: T,
  options?: SetOptions
): Promise<void> {
  await callCloudDbRpc(ref.firestore, {
    action: 'set_doc',
    path: ref.path,
    data: serializeForEdge(data) as Record<string, unknown>,
    merge: Boolean(options?.merge),
    ...(Array.isArray(options?.mergeFields) ? { mergeFields: options.mergeFields } : {}),
  });
}

export async function updateDoc<T = DocumentData>(
  ref: DocumentReference<T>,
  data: Record<string, unknown>
): Promise<void> {
  await callCloudDbRpc(ref.firestore, {
    action: 'update_doc',
    path: ref.path,
    data: serializeForEdge(data) as Record<string, unknown>,
  });
}

export async function deleteDoc<T = DocumentData>(ref: DocumentReference<T>): Promise<void> {
  await callCloudDbRpc(ref.firestore, {
    action: 'delete_doc',
    path: ref.path,
  });
}

export class WriteBatch {
  private readonly firestore: Firestore;
  private readonly ops: SerializedWriteOp[] = [];

  constructor(firestore: Firestore) {
    this.firestore = firestore;
  }

  set<T = DocumentData>(ref: DocumentReference<T>, data: T, options?: SetOptions): this {
    this.ops.push({
      type: 'set',
      path: ref.path,
      data: serializeForEdge(data) as Record<string, unknown>,
      merge: Boolean(options?.merge),
      ...(Array.isArray(options?.mergeFields) ? { mergeFields: options.mergeFields } : {}),
    });
    return this;
  }

  update<T = DocumentData>(ref: DocumentReference<T>, data: Record<string, unknown>): this {
    this.ops.push({
      type: 'update',
      path: ref.path,
      data: serializeForEdge(data) as Record<string, unknown>,
    });
    return this;
  }

  delete<T = DocumentData>(ref: DocumentReference<T>): this {
    this.ops.push({
      type: 'delete',
      path: ref.path,
    });
    return this;
  }

  async commit(): Promise<void> {
    if (this.ops.length === 0) return;
    await callCloudDbRpc(this.firestore, {
      action: 'commit_ops',
      ops: this.ops,
    });
  }
}

export function writeBatch(firestore: Firestore): WriteBatch {
  return new WriteBatch(firestore);
}

export class Transaction {
  private readonly firestore: Firestore;
  private readonly transactionId: string;
  private readonly ops: SerializedWriteOp[] = [];

  constructor(firestore: Firestore, transactionId: string) {
    this.firestore = firestore;
    this.transactionId = transactionId;
  }

  get<T = DocumentData>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> {
    return getDoc(ref, { transaction: this.transactionId });
  }

  set<T = DocumentData>(ref: DocumentReference<T>, data: T, options?: SetOptions): this {
    this.ops.push({
      type: 'set',
      path: ref.path,
      data: serializeForEdge(data) as Record<string, unknown>,
      merge: Boolean(options?.merge),
      ...(Array.isArray(options?.mergeFields) ? { mergeFields: options.mergeFields } : {}),
    });
    return this;
  }

  update<T = DocumentData>(ref: DocumentReference<T>, data: Record<string, unknown>): this {
    this.ops.push({
      type: 'update',
      path: ref.path,
      data: serializeForEdge(data) as Record<string, unknown>,
    });
    return this;
  }

  delete<T = DocumentData>(ref: DocumentReference<T>): this {
    this.ops.push({
      type: 'delete',
      path: ref.path,
    });
    return this;
  }

  getQueuedOps(): SerializedWriteOp[] {
    return this.ops;
  }
}

export async function runTransaction<TResult>(
  firestore: Firestore,
  updateFunction: (transaction: Transaction) => Promise<TResult>
): Promise<TResult> {
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const beginRes = await callCloudDbRpc(firestore, { action: 'begin_tx' });
    const txId = String(beginRes.transaction || '');
    if (!txId) {
      throw new EdgeCloudError('unavailable', 'No fue posible iniciar transacción en Cloud DB.');
    }
    const tx = new Transaction(firestore, txId);
    try {
      const result = await updateFunction(tx);
      await callCloudDbRpc(firestore, {
        action: 'commit_ops',
        ops: tx.getQueuedOps(),
        transaction: txId,
      });
      return result;
    } catch (err: any) {
      await callCloudDbRpc(firestore, { action: 'rollback_tx', transaction: txId }).catch(() => {});
      if (attempt === 0 && (err?.code === 'aborted' || /ABORTED|contention/i.test(String(err?.message || '')))) {
        continue;
      }
      throw err;
    }
  }
  throw new EdgeCloudError('aborted', 'Transacción Cloud DB abortada tras reintento.');
}

export function onSnapshot<T = DocumentData>(
  target: CollectionReference<T> | Query<T> | DocumentReference<T>,
  onNext: (snapshot: any) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  let active = true;
  let inFlight = false;
  let seq = 0;
  let lastPolledAt = 0;
  const pollMs = target.path.includes('/presence')
    ? 15000
    : target.path === 'partners_xcl'
      ? 3600000
      : 120000;

  const pollOnce = async (isBackgroundTick = false) => {
    if (!active || inFlight) return;
    if (isBackgroundTick && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    inFlight = true;
    const currentSeq = ++seq;
    try {
      const snap =
        target.type === 'document'
          ? await getDoc(target as DocumentReference<T>)
          : await getDocs(target as CollectionReference<T> | Query<T>);
      lastPolledAt = Date.now();
      if (active && currentSeq === seq) {
        onNext(snap);
      }
    } catch (err: any) {
      if (active && currentSeq === seq && onError) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      inFlight = false;
    }
  };

  void pollOnce(false);
  const timer =
    typeof setInterval !== 'undefined' ? setInterval(() => void pollOnce(true), pollMs) : null;
  const onVisibilityChange = () => {
    if (
      active &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      Date.now() - lastPolledAt >= pollMs
    ) {
      void pollOnce(false);
    }
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    active = false;
    if (timer !== null && typeof clearInterval !== 'undefined') {
      clearInterval(timer);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

export interface CloudReadQuotaSnapshot {
  dateKey: string;
  readsUsed: number;
  dailyLimit: number;
  pct: number;
  resetAtUtcIso: string;
  resetAtChileLabel: string;
  byCollection: Record<string, number>;
  scopeNote: string;
}

export async function probeCloudDbHealth(firestore: Firestore): Promise<{
  success: boolean;
  latencyMs: number;
  collections: Record<string, 'ok' | 'denied' | 'error'>;
  cached?: boolean;
  readQuota?: CloudReadQuotaSnapshot;
}> {
  const res = await callCloudDbRpc(firestore, { action: 'health_probe' });
  return {
    success: Boolean(res?.success),
    latencyMs: Number(res?.latencyMs) || 0,
    collections: (res?.collections || {}) as Record<string, 'ok' | 'denied' | 'error'>,
    ...(typeof res?.cached === 'boolean' ? { cached: res.cached } : {}),
    ...(res?.readQuota && typeof res.readQuota === 'object' ? { readQuota: res.readQuota as CloudReadQuotaSnapshot } : {}),
  };
}
