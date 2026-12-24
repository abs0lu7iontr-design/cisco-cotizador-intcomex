// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS - FIRESTORE REST v1 TRANSLATION & ENGINE
// Bidirectional serialization between JSON/sentinels and Firestore REST v1 API
// ============================================================================

export const EDGE_SENTINEL_KEY = '__edgeType';

export interface EdgeBytesSentinel {
  __edgeType: 'bytes';
  b64: string;
}

export interface EdgeTimestampSentinel {
  __edgeType: 'timestamp';
  iso: string;
}

export interface EdgeDeleteFieldSentinel {
  __edgeType: 'deleteField';
}

export interface EdgeReferenceSentinel {
  __edgeType: 'reference';
  path: string;
}

export interface SerializedWhereClause {
  field: string;
  op:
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
  value: unknown;
}

export interface SerializedOrderByClause {
  field: string;
  direction?: 'asc' | 'desc';
}

export interface SerializedWriteOp {
  type: 'set' | 'update' | 'delete';
  path: string;
  data?: Record<string, unknown>;
  merge?: boolean;
  mergeFields?: string[];
  updateTime?: string;
  createOnly?: boolean;
}

const FIRESTORE_OP_MAP: Record<SerializedWhereClause['op'], string> = {
  '==': 'EQUAL',
  '!=': 'NOT_EQUAL',
  '<': 'LESS_THAN',
  '<=': 'LESS_THAN_OR_EQUAL',
  '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_OR_EQUAL',
  in: 'IN',
  'not-in': 'NOT_IN',
  'array-contains': 'ARRAY_CONTAINS',
  'array-contains-any': 'ARRAY_CONTAINS_ANY',
};

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function isDeleteFieldSentinel(v: unknown): v is EdgeDeleteFieldSentinel {
  return Boolean(v && typeof v === 'object' && (v as any)[EDGE_SENTINEL_KEY] === 'deleteField');
}

export function isBytesSentinel(v: unknown): v is EdgeBytesSentinel {
  return Boolean(
    v &&
      typeof v === 'object' &&
      (v as any)[EDGE_SENTINEL_KEY] === 'bytes' &&
      typeof (v as any).b64 === 'string'
  );
}

export function isTimestampSentinel(v: unknown): v is EdgeTimestampSentinel {
  return Boolean(
    v &&
      typeof v === 'object' &&
      (v as any)[EDGE_SENTINEL_KEY] === 'timestamp' &&
      typeof (v as any).iso === 'string'
  );
}

export function isReferenceSentinel(v: unknown): v is EdgeReferenceSentinel {
  return Boolean(
    v &&
      typeof v === 'object' &&
      (v as any)[EDGE_SENTINEL_KEY] === 'reference' &&
      typeof (v as any).path === 'string'
  );
}

export function encodeFirestoreValue(val: unknown, projectId?: string): Record<string, unknown> {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (isBytesSentinel(val)) {
    return { bytesValue: val.b64 };
  }
  if (isTimestampSentinel(val)) {
    return { timestampValue: val.iso };
  }
  if (isReferenceSentinel(val)) {
    const cleanRel = String(val.path || '').replace(/^\/+|\/+$/g, '');
    return {
      referenceValue: projectId ? docResourceName(projectId, cleanRel) : cleanRel,
    };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER && !Object.is(val, -0)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val
          .filter((item) => item !== undefined && !isDeleteFieldSentinel(item))
          .map((item) => encodeFirestoreValue(item, projectId)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined || isDeleteFieldSentinel(v)) continue;
      fields[k] = encodeFirestoreValue(v, projectId);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>,
  projectId?: string
): Record<string, Record<string, unknown>> {
  const fields: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || isDeleteFieldSentinel(v)) continue;
    fields[k] = encodeFirestoreValue(v, projectId);
  }
  return fields;
}

export function decodeFirestoreValue(fv: any): unknown {
  if (!fv || typeof fv !== 'object') return undefined;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('stringValue' in fv) return String(fv.stringValue);
  if ('timestampValue' in fv) return String(fv.timestampValue);
  if ('bytesValue' in fv) {
    return { __edgeType: 'bytes', b64: String(fv.bytesValue || '') } satisfies EdgeBytesSentinel;
  }
  if ('referenceValue' in fv) return String(fv.referenceValue);
  if ('geoPointValue' in fv) return fv.geoPointValue;
  if ('arrayValue' in fv) {
    const arr = Array.isArray(fv.arrayValue?.values) ? fv.arrayValue.values : [];
    return arr.map(decodeFirestoreValue);
  }
  if ('mapValue' in fv) {
    return decodeFirestoreFields(fv.mapValue?.fields || {});
  }
  return null;
}

export function decodeFirestoreFields(fields: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export function quoteFieldPathSegment(seg: string): string {
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(seg)) return seg;
  return `\`${seg.replace(/\\/g, '\\\\').replace(/`/g, '\\`')}\``;
}

export function formatFirestoreFieldPath(dotPath: string): string {
  return dotPath
    .split('.')
    .filter((s) => s.length > 0)
    .map(quoteFieldPathSegment)
    .join('.');
}

function formatFirestoreFieldSegments(segments: string[]): string {
  return segments.filter((s) => s.length > 0).map(quoteFieldPathSegment).join('.');
}

export function collectUpdateMaskPaths(obj: Record<string, unknown>, prefixSegments: string[] = []): string[] {
  const paths: string[] = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined) continue;
    const nextSegments = [...prefixSegments, k];
    if (
      isDeleteFieldSentinel(v) ||
      v === null ||
      typeof v !== 'object' ||
      Array.isArray(v) ||
      isBytesSentinel(v) ||
      isTimestampSentinel(v) ||
      isReferenceSentinel(v)
    ) {
      paths.push(formatFirestoreFieldSegments(nextSegments));
    } else if (isPlainObject(v)) {
      const childKeys = Object.keys(v).filter((ck) => v[ck] !== undefined);
      if (childKeys.length === 0) {
        paths.push(formatFirestoreFieldSegments(nextSegments));
      } else {
        paths.push(...collectUpdateMaskPaths(v, nextSegments));
      }
    } else {
      paths.push(formatFirestoreFieldSegments(nextSegments));
    }
  }
  return paths;
}

export function docResourceName(projectId: string, docPath: string): string {
  return `projects/${projectId}/databases/(default)/documents/${docPath}`;
}

export function extractDocIdFromResourceName(name: string): string {
  const parts = String(name || '').split('/');
  return parts[parts.length - 1] || '';
}

export function extractRelativePathFromResourceName(projectId: string, name: string): string {
  const prefix = `projects/${projectId}/databases/(default)/documents/`;
  if (name.startsWith(prefix)) return name.slice(prefix.length);
  const idx = name.indexOf('/documents/');
  return idx >= 0 ? name.slice(idx + '/documents/'.length) : name;
}

export function normalizeSafeFirestorePath(
  rawPath: unknown,
  expectedParity: 'document' | 'collection'
): { ok: true; path: string; segments: string[] } | { ok: false; error: string } {
  if (typeof rawPath !== 'string') {
    return { ok: false, error: 'Ruta Firestore inválida.' };
  }
  const clean = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (!clean || clean.length > 512 || clean.includes('..') || clean.includes('?') || clean.includes('#')) {
    return { ok: false, error: 'Formato de ruta Firestore inválido.' };
  }
  const segments = clean.split('/').map((s) => s.trim());
  if (segments.some((s) => !s || s.length > 200)) {
    return { ok: false, error: 'Segmento de ruta vacío o demasiado largo.' };
  }
  const isDoc = segments.length % 2 === 0;
  if (expectedParity === 'document' && !isDoc) {
    return { ok: false, error: `Se esperaba ruta de documento (pares), recibido: ${clean}` };
  }
  if (expectedParity === 'collection' && isDoc) {
    return { ok: false, error: `Se esperaba ruta de colección (impares), recibido: ${clean}` };
  }
  if (segments.length > 6) {
    return { ok: false, error: 'Profundidad de subcolección no permitida.' };
  }
  return { ok: true, path: segments.join('/'), segments };
}

export function buildFirestoreRestErrorMessage(status: number, bodyText: string): {
  code: string;
  message: string;
} {
  try {
    const parsed = JSON.parse(bodyText);
    const err = parsed?.error;
    const rawStatus = String(err?.status || '').toUpperCase();
    const msg = String(err?.message || bodyText || `HTTP ${status}`);
    if (status === 403 || rawStatus === 'PERMISSION_DENIED') {
      return { code: 'permission-denied', message: msg };
    }
    if (status === 404 || rawStatus === 'NOT_FOUND') {
      return { code: 'not-found', message: msg };
    }
    if (status === 409 || rawStatus === 'ABORTED' || rawStatus === 'ALREADY_EXISTS') {
      return { code: 'aborted', message: msg };
    }
    return { code: rawStatus.toLowerCase() || `http_${status}`, message: msg };
  } catch {
    return { code: status === 403 ? 'permission-denied' : `http_${status}`, message: bodyText || `HTTP ${status}` };
  }
}

export function buildCommitWriteObject(projectId: string, op: SerializedWriteOp): Record<string, unknown> {
  const fullName = docResourceName(projectId, op.path);
  if (op.type === 'delete') {
    const out: Record<string, unknown> = { delete: fullName };
    if (op.updateTime) {
      out.currentDocument = { updateTime: op.updateTime };
    }
    return out;
  }

  const data = op.data || {};
  const fields = encodeFirestoreFields(data, projectId);
  const writeObj: Record<string, unknown> = {
    update: {
      name: fullName,
      fields,
    },
  };

  if (op.type === 'update') {
    writeObj.currentDocument = op.updateTime ? { updateTime: op.updateTime } : { exists: true };
    const maskPaths = collectUpdateMaskPaths(data);
    writeObj.updateMask = { fieldPaths: maskPaths };
  } else if (Array.isArray(op.mergeFields) && op.mergeFields.length > 0) {
    writeObj.updateMask = {
      fieldPaths: op.mergeFields.map((f) => formatFirestoreFieldPath(String(f))),
    };
  } else if (op.merge) {
    const maskPaths = collectUpdateMaskPaths(data);
    writeObj.updateMask = { fieldPaths: maskPaths };
  }

  if (op.type === 'set') {
    if (op.createOnly) writeObj.currentDocument = { exists: false };
    else if (op.updateTime) writeObj.currentDocument = { updateTime: op.updateTime };
  }

  return writeObj;
}

export function buildStructuredQueryPayload(options: {
  projectId: string;
  collectionId: string;
  filters?: SerializedWhereClause[];
  orderBy?: SerializedOrderByClause[];
  limit?: number;
  startAfter?: unknown[];
  startAfterDocPath?: string;
}): Record<string, unknown> {
  const sq: Record<string, unknown> = {
    from: [{ collectionId: options.collectionId }],
  };

  const validFilters = (options.filters || []).filter((f) => f && f.field && FIRESTORE_OP_MAP[f.op]);
  if (validFilters.length === 1) {
    const f = validFilters[0];
    sq.where = {
      fieldFilter: {
        field: { fieldPath: f.field === '__name__' ? '__name__' : formatFirestoreFieldPath(f.field) },
        op: FIRESTORE_OP_MAP[f.op],
        value: encodeFirestoreValue(
          f.field === '__name__' && typeof f.value === 'string'
            ? { __edgeType: 'reference', path: f.value }
            : f.value,
          options.projectId
        ),
      },
    };
  } else if (validFilters.length > 1) {
    sq.where = {
      compositeFilter: {
        op: 'AND',
        filters: validFilters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field === '__name__' ? '__name__' : formatFirestoreFieldPath(f.field) },
            op: FIRESTORE_OP_MAP[f.op],
            value: encodeFirestoreValue(
              f.field === '__name__' && typeof f.value === 'string'
                ? { __edgeType: 'reference', path: f.value }
                : f.value,
              options.projectId
            ),
          },
        })),
      },
    };
  }

  const orderClauses: Array<{ field: { fieldPath: string }; direction: string }> = Array.isArray(options.orderBy)
    ? options.orderBy.map((o) => ({
        field: { fieldPath: o.field === '__name__' ? '__name__' : formatFirestoreFieldPath(o.field) },
        direction: o.direction === 'desc' ? 'DESCENDING' : 'ASCENDING',
      }))
    : [];

  const hasNameOrder = orderClauses.some((o) => o.field.fieldPath === '__name__');
  if (options.startAfterDocPath && !hasNameOrder) {
    const lastDir = orderClauses[orderClauses.length - 1]?.direction || 'ASCENDING';
    orderClauses.push({ field: { fieldPath: '__name__' }, direction: lastDir });
  }
  if (orderClauses.length > 0) {
    sq.orderBy = orderClauses;
  }

  if (typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0) {
    sq.limit = Math.min(2000, Math.floor(options.limit));
  }

  const startValues: Record<string, unknown>[] = Array.isArray(options.startAfter)
    ? options.startAfter.map((v) => encodeFirestoreValue(v, options.projectId))
    : [];
  if (options.startAfterDocPath && !hasNameOrder) {
    startValues.push(encodeFirestoreValue({ __edgeType: 'reference', path: options.startAfterDocPath }, options.projectId));
  }
  if (startValues.length > 0) {
    sq.startAt = {
      values: startValues,
      before: false,
    };
  }

  return sq;
}
