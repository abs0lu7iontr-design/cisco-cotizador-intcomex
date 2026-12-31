// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/cloud-db
// Backend-for-Frontend (BFF) Proxy over Cloud Firestore REST v1
// Eliminates client-side Firebase Auth Custom Tokens & browser permission-denied
// errors by authenticating solely via single Edge Session + Server Service Account.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { validEstimateManifest } from '../../src/modules/cloud/estimateDetailBlocks';
import { canReadCommercialRecord, commercialOwner, MANAGED_PORTFOLIO_COLLECTIONS, PRIVATE_COMMERCIAL_COLLECTIONS } from '../lib/commercialAccess';
import { recordGovernanceEvent, type GovernanceEvent } from '../lib/governanceAudit';
import { getDailyReadQuotaStats, recordCloudDbReads } from '../lib/cloudReadQuota';
import { createServiceRecord } from '../lib/readServiceRecord';
import { computeAnciDeadlines, isUnderLegalHold } from '../../src/core/governance/chileCompliance';
import {
  checkEdgeRateLimit,
  deriveScopedEdgeSecret,
  EdgeEnv,
  getFirebaseAdminAccessToken,
  invalidateEdgeUserStatusCache,
  normalizeRoleName,
  readBoundedJson,
  resolveFirebaseProjectId,
  verifyEdgeSessionToken,
} from '../lib/edgeAuth';
import {
  buildCommitWriteObject,
  buildFirestoreRestErrorMessage,
  buildStructuredQueryPayload,
  decodeFirestoreFields,
  extractDocIdFromResourceName,
  extractRelativePathFromResourceName,
  normalizeSafeFirestorePath,
  SerializedOrderByClause,
  SerializedWhereClause,
  SerializedWriteOp,
} from '../lib/firestoreRest';

const ALLOWED_TOP_COLLECTIONS = new Set([
  'estimates',
  'dsv_records',
  'cisco_pipeline_deals',
  'cisco_forecast_records',
  'bo_order_tracking',
  'cisco_bo_sku_catalog',
  'cisco_fast_track_catalog',
  'partners_xcl',
  'partner_custom_params',
  'shared_sku_rules',
  'app_feedback_tickets',
  'deal_reminders',
  'users',
  'governance_partner_contacts',
  'governance_cases',
  'governance_audit_events',
  'partner_quote_receipts',
]);

const ALLOWED_ESTIMATE_SUBCOLLECTIONS = new Set([
  'versions',
  'detail_blocks',
  'access_requests',
  'presence',
]);

const ADMIN_ONLY_WRITE_COLLECTIONS = new Set([
  'cisco_fast_track_catalog',
  'partners_xcl',
]);
const ADMIN_ONLY_DELETE_COLLECTIONS = new Set([
  'bo_order_tracking', 'cisco_bo_sku_catalog', 'cisco_pipeline_deals', 'cisco_forecast_records',
  'shared_sku_rules', 'partner_custom_params', 'deal_reminders',
]);
const ESTIMATE_GOVERNANCE_FIELDS = new Set([
  'creator', 'createdBy', 'ownerUsername', 'creatorUsername', 'userId', 'uid', 'author',
  'allowedUsers', 'accessRequests', 'isRestricted', 'isLocalOnly', 'storageScope', 'privacyLevel',
  'archivedAt', 'archivedBy', 'lifecycleState', 'baselineV0Amount',
  'legalHold', 'legalHoldReason', 'retentionUntil',
]);
const RETENTION_FIELDS = new Set(['legalHold', 'legalHoldReason', 'retentionUntil']);
const PORTFOLIO_TOMBSTONE_COLLECTIONS = new Set(['cisco_pipeline_deals', 'cisco_forecast_records']);
const TICKET_AUTHOR_UPDATE_FIELDS = new Set(['responses', 'readByAuthor', 'readBySupport', 'updatedAt']);
const SELF_PROFILE_FIELDS = new Set(['full_name', 'last_login', 'updated_at']);
const GOVERNANCE_EVENTS = new Set(['estimate-export', 'dsv-export', 'backup-export', 'backup-restore', 'arcop-export']);
const ADMIN_GOVERNANCE_COLLECTIONS = new Set([
  'governance_partner_contacts',
  'governance_cases',
  'governance_audit_events',
  'partner_quote_receipts',
]);
const SERVER_APPEND_ONLY_COLLECTIONS = new Set([
  'governance_audit_events',
  'partner_quote_receipts',
]);
const RETENTION_PROTECTED_COLLECTIONS = new Set([
  'estimates',
  'dsv_records',
  'bo_order_tracking',
  'cisco_forecast_records',
]);
const denyWrite = (error: string) => ({ ok: false as const, status: 403, code: 'permission-denied', error });
function touchedFields(op: SerializedWriteOp): string[] {
  return [...Object.keys(op.data || {}), ...(op.mergeFields || [])].map((field) => field.split('.')[0]);
}
function touchesProtectedField(op: SerializedWriteOp, fields: Set<string>): boolean {
  return touchedFields(op).some((field) => fields.has(field));
}
const ESTIMATE_MANIFEST_PROTECTED_FIELDS = new Set([
  'detailManifest', 'detailStaging', 'stagingStartedAt', 'lastOperationId', 'activeVersionTag',
  'activeVersion', 'itemsCount', 'items', 'customOverrideMap', 'fastTrackPromoMap',
  'financialSummary', 'headerInfo', 'baselineV0Amount', 'currentAmount', 'versionsCount', 'versionsSummary',
]);
function canonicalEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => canonicalEqual(item, b[idx]));
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined).sort();
  const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key, idx) => key === keysB[idx] && canonicalEqual(objA[key], objB[key]));
}
function sanitizeAnciTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(trimmed);
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() + 1 !== month ||
    checkDate.getUTCDate() !== day
  ) {
    return undefined;
  }
  if (m[4] !== undefined) {
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] !== undefined ? Number(m[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) return undefined;
  }
  if (!Number.isFinite(Date.parse(trimmed))) return undefined;
  return trimmed;
}

interface ActorContext {
  username: string;
  role: string;
  isAdmin: boolean;
  isViewer: boolean;
}

function isAllowedPathSegments(segments: string[]): boolean {
  const top = segments[0];
  if (!ALLOWED_TOP_COLLECTIONS.has(top)) return false;
  if (segments.length <= 2) return true;
  if (top === 'estimates' && segments.length <= 4) {
    return ALLOWED_ESTIMATE_SUBCOLLECTIONS.has(segments[2]);
  }
  return false;
}

function extractOwnerUsernames(data: Record<string, any> | null | undefined): string[] {
  if (!data || typeof data !== 'object') return [];
  const candidates = [
    data.creator?.username,
    data.createdBy,
    data.ownerUsername,
    data.creatorUsername,
    data.userId,
    data.uid,
    data.author?.username,
  ];
  return candidates
    .map((c) => String(c || '').trim().toLowerCase())
    .filter(Boolean);
}

function canReadEstimateHeader(data: Record<string, any>, actor: ActorContext): boolean {
  return canReadCommercialRecord('estimates', data, actor);
}

function canReturnRecord(segments: string[], data: Record<string, any>, actor: ActorContext): boolean {
  return segments.length > 2 || canReadCommercialRecord(segments[0], data, actor);
}

function redactDocForClient(segments: string[], data: Record<string, any> | null): Record<string, any> | null {
  if (!data) return null;
  if (segments[0] === 'users') {
    const clone = { ...data };
    delete clone.password_hash;
    delete clone.passwordHash;
    return clone;
  }
  return data;
}

const HEALTH_PROBE_CACHE_OK_TTL_MS = 60_000;
const HEALTH_PROBE_CACHE_ERR_TTL_MS = 15_000;
const healthProbeMemoryCache = new Map<
  string,
  { latencyMs: number; collections: Record<string, 'ok' | 'denied' | 'error'>; expiresAt: number }
>();

type FetchedFirestoreDoc = {
  exists: boolean;
  data: Record<string, any> | null;
  updateTime?: string;
  error?: { status: number; code: string; message: string };
};

async function batchPrefetchFirestoreDocs(
  projectId: string,
  adminToken: string,
  docPaths: string[],
  cache: Map<string, FetchedFirestoreDoc>,
  transaction?: string,
  env?: EdgeEnv,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<void> {
  const uniquePaths = Array.from(new Set(docPaths.filter((p) => p && !cache.has(p))));
  if (uniquePaths.length === 0) return;

  const baseName = `projects/${projectId}/databases/(default)/documents`;
  const url = `https://firestore.googleapis.com/v1/${baseName}:batchGet`;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < uniquePaths.length; i += CHUNK_SIZE) {
    const chunk = uniquePaths.slice(i, i + CHUNK_SIZE);
    const body: Record<string, unknown> = {
      documents: chunk.map((p) => `${baseName}/${p}`),
    };
    if (transaction) body.transaction = transaction;

    const res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(body),
    }).catch(() => null);

    if (!res || !res.ok) return;
    const rows: any = await res.json().catch(() => null);
    if (!Array.isArray(rows)) return;

    const readsByCollection = new Map<string, number>();
    for (const row of rows) {
      if (row?.found?.name) {
        const rel = extractRelativePathFromResourceName(projectId, String(row.found.name));
        cache.set(rel, {
          exists: true,
          data: row.found.fields ? decodeFirestoreFields(row.found.fields) : {},
          updateTime: typeof row.found.updateTime === 'string' ? row.found.updateTime : undefined,
        });
        const col = rel.split('/')[0] || 'unknown';
        readsByCollection.set(col, (readsByCollection.get(col) || 0) + 1);
      } else if (typeof row?.missing === 'string') {
        const rel = extractRelativePathFromResourceName(projectId, row.missing);
        cache.set(rel, { exists: false, data: null });
        const col = rel.split('/')[0] || 'unknown';
        readsByCollection.set(col, (readsByCollection.get(col) || 0) + 1);
      }
    }
    for (const [col, cnt] of readsByCollection.entries()) {
      recordCloudDbReads(col, cnt, env, waitUntil);
    }
  }
}

async function fetchExistingFirestoreDoc(
  projectId: string,
  adminToken: string,
  docPath: string,
  transaction?: string,
  cache?: Map<string, FetchedFirestoreDoc>
): Promise<FetchedFirestoreDoc> {
  if (cache && cache.has(docPath)) {
    return cache.get(docPath)!;
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${docPath.split('/').map(encodeURIComponent).join('/')}${
    transaction ? `?transaction=${encodeURIComponent(transaction)}` : ''
  }`;
  const res = await fetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(12000),
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
  });
  if (res.status === 404) {
    const result: FetchedFirestoreDoc = { exists: false, data: null };
    if (cache) cache.set(docPath, result);
    return result;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const parsed = buildFirestoreRestErrorMessage(res.status, text);
    return { exists: false, data: null, error: { status: res.status, ...parsed } };
  }
  const docJson: any = await res.json().catch(() => null);
  const result: FetchedFirestoreDoc = {
    exists: Boolean(docJson?.name),
    data: docJson?.fields ? decodeFirestoreFields(docJson.fields) : {},
    updateTime: typeof docJson?.updateTime === 'string' ? docJson.updateTime : undefined,
  };
  if (cache) cache.set(docPath, result);
  return result;
}

async function authorizeCollectionRead(
  segments: string[],
  actor: ActorContext,
  projectId: string,
  adminToken: string,
  transaction?: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!isAllowedPathSegments(segments)) {
    return { ok: false, status: 403, error: `Colección no autorizada: ${segments.join('/')}` };
  }
  if (ADMIN_GOVERNANCE_COLLECTIONS.has(segments[0]) && !actor.isAdmin) {
    return { ok: false, status: 403, error: 'Colección administrativa.' };
  }
  if (segments[0] === 'estimates' && segments.length > 2) {
    const parent = await fetchExistingFirestoreDoc(projectId, adminToken, `estimates/${segments[1]}`, transaction);
    if (parent.error) return { ok: false, status: 503, error: 'No se pudieron comprobar los permisos de la cotización.' };
    if (!parent.exists) return { ok: false, status: 404, error: 'Cotización no encontrada.' };
    const owner = actor.isAdmin || commercialOwner('estimates', parent.data) === actor.username;
    const allowed = segments[2] === 'access_requests'
      ? owner || (segments.length === 4 && segments[3].toLowerCase() === actor.username)
      : canReadEstimateHeader(parent.data || {}, actor);
    if (!allowed) return { ok: false, status: 403, error: 'No tienes acceso a este detalle de cotización.' };
  }
  if (segments[0] === 'users' && !actor.isAdmin) {
    // Non-admins cannot list the entire user directory; they may still read their own profile via get_doc
    if (segments.length === 1) {
      return { ok: false, status: 403, error: 'Solo los administradores pueden listar el directorio de usuarios.' };
    }
    const targetUser = String(segments[1] || '').trim().toLowerCase();
    if (targetUser && targetUser !== actor.username) {
      return { ok: false, status: 403, error: 'No autorizado para leer perfiles de otros usuarios.' };
    }
  }
  return { ok: true };
}

async function authorizeWriteOp(
  op: SerializedWriteOp,
  actor: ActorContext,
  projectId: string,
  adminToken: string,
  transaction?: string,
  newEstimateRoots = new Set<string>(),
  allOps: SerializedWriteOp[] = [],
  docCache?: Map<string, FetchedFirestoreDoc>,
): Promise<{ ok: true; normalizedPath: string } | { ok: false; status: number; code: string; error: string }> {
  const pathRes = normalizeSafeFirestorePath(op.path, 'document');
  if (!pathRes.ok) {
    return { ok: false, status: 400, code: 'invalid-argument', error: pathRes.error };
  }
  const segments = pathRes.segments;
  if (!isAllowedPathSegments(segments)) {
    return { ok: false, status: 403, code: 'permission-denied', error: `Ruta no autorizada: ${op.path}` };
  }
  if (actor.isViewer) {
    return {
      ok: false,
      status: 403,
      code: 'permission-denied',
      error: 'Perfil Solo Lectura (Viewer) no tiene permisos de escritura en la nube.',
    };
  }
  if (!['set', 'update', 'delete'].includes(op.type) ||
      (op.type !== 'delete' && (!op.data || typeof op.data !== 'object' || Array.isArray(op.data))) ||
      (op.mergeFields !== undefined && (!Array.isArray(op.mergeFields) ||
        op.mergeFields.some((field) => typeof field !== 'string' || !field.trim())))) {
    return denyWrite('Operación de escritura inválida.');
  }
  delete op.createOnly;

  const top = segments[0];
  if (SERVER_APPEND_ONLY_COLLECTIONS.has(top)) {
    return denyWrite('Esta colección de evidencia legal y auditoría es inmutable (solo lectura administrativa).');
  }
  if (PORTFOLIO_TOMBSTONE_COLLECTIONS.has(top)) {
    if (touchedFields(op).includes('commercialDeletedAt')) return denyWrite('El marcador de eliminación se escribe en el servidor.');
    if (op.type === 'delete' && !actor.isAdmin) return denyWrite('Solo administradores pueden eliminar estos registros.');
    const saved = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (saved.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo verificar el historial de eliminación.' };
    if (op.type !== 'delete' && saved.data?.commercialDeletedAt) {
      return { ok: false, status: 409, code: 'failed-precondition', error: 'El registro comercial fue eliminado y no se puede sincronizar nuevamente.' };
    }
    if (op.type === 'delete') {
      if (isUnderLegalHold(saved.data)) return denyWrite('Registro con retención vigente.');
      // Keep only the ID and marker. The same document guards against a concurrent or stale upsert.
      op.type = 'set';
      op.data = { commercialDeletedAt: saved.data?.commercialDeletedAt || new Date().toISOString() };
      op.merge = false;
      op.mergeFields = undefined;
      op.updateTime = saved.updateTime;
      op.createOnly = !saved.exists;
      return { ok: true, normalizedPath: pathRes.path };
    }
    if (saved.updateTime) op.updateTime = saved.updateTime;
    if (!saved.exists && op.type === 'set') op.createOnly = true;
  }
  if (actor.isAdmin && PRIVATE_COMMERCIAL_COLLECTIONS.has(top) && segments.length === 2 && op.type !== 'delete') {
    const grantsField = MANAGED_PORTFOLIO_COLLECTIONS.has(top) ? 'governanceReaders' : 'allowedUsers';
    if (Object.hasOwn(op.data || {}, grantsField)) {
      const grants = op.data![grantsField];
      if (grants !== null && (!Array.isArray(grants) || grants.length > (top === 'estimates' ? 500 : 100) ||
          grants.some((value) => typeof value !== 'string' || !value.trim() || value.length > 100))) {
        return denyWrite('La lista de lectores autorizados no es válida.');
      }
      if (Array.isArray(grants)) {
        op.data = { ...op.data, [grantsField]: [...new Set(grants.map((value: string) => value.trim().toLowerCase()))] };
      }
    }
    if (MANAGED_PORTFOLIO_COLLECTIONS.has(top) &&
        (Object.hasOwn(op.data || {}, 'governanceOwner') || (op.mergeFields || []).map((f) => f.split('.')[0]).includes('governanceOwner')) &&
        (typeof op.data?.governanceOwner !== 'string' || !op.data.governanceOwner.trim() || op.data.governanceOwner.length > 100)) {
      return denyWrite('El responsable de cartera no es válido.');
    }
    if (MANAGED_PORTFOLIO_COLLECTIONS.has(top) && typeof op.data?.governanceOwner === 'string') {
      op.data = { ...op.data, governanceOwner: op.data.governanceOwner.trim().toLowerCase() };
    }
  }
  if (top === 'governance_cases') {
    if (!actor.isAdmin || op.type === 'delete') return denyWrite('Solo administración puede gestionar casos sin borrado físico.');
    const {
      type,
      status,
      owner,
      dueAt,
      extended,
      detectedAt,
      earlyWarningAt,
      technicalUpdateAt,
      finalReportAt,
      summary,
    } = op.data || {};
    if (typeof type !== 'string' || !['rights', 'incident'].includes(type) ||
        typeof status !== 'string' || !['open', 'investigating', 'closed'].includes(status) ||
        typeof owner !== 'string' || !/^[a-z0-9_.@-]{1,100}$/.test(owner) ||
        typeof dueAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueAt) ||
        !Number.isFinite(Date.parse(dueAt)) || new Date(dueAt).toISOString().slice(0, 10) !== dueAt) {
      return denyWrite('Indica categoría, responsable, estado y fecha de seguimiento válidos.');
    }
    const saved = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (saved.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo verificar el caso.' };
    if (saved.exists && saved.data?.type !== type) return denyWrite('Conserva la categoría del caso registrado.');
    const now = new Date().toISOString();
    const hasSummaryField = Object.hasOwn(op.data || {}, 'summary');
    const safeSummary = hasSummaryField
      ? (typeof summary === 'string' ? summary.trim().slice(0, 300) : '')
      : (typeof saved.data?.summary === 'string' ? saved.data.summary : '');
    const hasProvidedDetectedAt = detectedAt !== undefined && detectedAt !== null && detectedAt !== '';
    const validDetectedAt = sanitizeAnciTimestamp(detectedAt);
    if (type === 'incident' && hasProvidedDetectedAt && !validDetectedAt) {
      return denyWrite('Fecha de detección ANCI inválida.');
    }
    const hasProvidedEarly = earlyWarningAt !== undefined && earlyWarningAt !== null && earlyWarningAt !== '';
    const hasProvidedTech = technicalUpdateAt !== undefined && technicalUpdateAt !== null && technicalUpdateAt !== '';
    const hasProvidedFinal = finalReportAt !== undefined && finalReportAt !== null && finalReportAt !== '';
    const validEarlyWarningAt = sanitizeAnciTimestamp(earlyWarningAt);
    const validTechnicalUpdateAt = sanitizeAnciTimestamp(technicalUpdateAt);
    const validFinalReportAt = sanitizeAnciTimestamp(finalReportAt);
    if (
      type === 'incident' &&
      ((hasProvidedEarly && !validEarlyWarningAt) ||
        (hasProvidedTech && !validTechnicalUpdateAt) ||
        (hasProvidedFinal && !validFinalReportAt))
    ) {
      return denyWrite('Uno o más hitos temporales ANCI son inválidos.');
    }
    const existingDetectedAt = saved.exists ? sanitizeAnciTimestamp(saved.data?.detectedAt) : undefined;
    const resolvedDetectedAt = validDetectedAt || existingDetectedAt || now;
    const detectedAtChanged = Boolean(
      validDetectedAt &&
      saved.exists &&
      existingDetectedAt &&
      validDetectedAt !== existingDetectedAt
    );
    const recomputedAnci = type === 'incident' ? computeAnciDeadlines(resolvedDetectedAt) : null;
    const resolvedEarlyWarningAt =
      validEarlyWarningAt ||
      (detectedAtChanged ? recomputedAnci!.earlyWarningAt : sanitizeAnciTimestamp(saved.data?.earlyWarningAt)) ||
      recomputedAnci?.earlyWarningAt;
    const resolvedTechnicalUpdateAt =
      validTechnicalUpdateAt ||
      (detectedAtChanged ? recomputedAnci!.technicalUpdateAt : sanitizeAnciTimestamp(saved.data?.technicalUpdateAt)) ||
      recomputedAnci?.technicalUpdateAt;
    const resolvedFinalReportAt =
      validFinalReportAt ||
      (detectedAtChanged ? recomputedAnci!.finalReportAt : sanitizeAnciTimestamp(saved.data?.finalReportAt)) ||
      recomputedAnci?.finalReportAt;
    const extraAnci = type === 'incident'
      ? {
          ...(saved.data?.reporter ? { reporter: saved.data.reporter } : {}),
          ...(saved.data?.category ? { category: saved.data.category } : {}),
          ...(saved.data?.source ? { source: saved.data.source } : {}),
          detectedAt: resolvedDetectedAt,
          ...(resolvedEarlyWarningAt ? { earlyWarningAt: resolvedEarlyWarningAt } : {}),
          ...(resolvedTechnicalUpdateAt ? { technicalUpdateAt: resolvedTechnicalUpdateAt } : {}),
          ...(resolvedFinalReportAt ? { finalReportAt: resolvedFinalReportAt } : {}),
        }
      : { extended: typeof extended === 'boolean' ? extended : Boolean(saved.data?.extended) };
    op.data = {
      type, status, owner, dueAt, updatedAt: now, updatedBy: actor.username,
      openedAt: saved.data?.openedAt || now, openedBy: saved.data?.openedBy || actor.username,
      ...(hasSummaryField ? { summary: safeSummary } : safeSummary ? { summary: safeSummary } : {}),
      ...extraAnci,
    };
    op.mergeFields = undefined;
    if (op.type === 'set') op.merge = false;
    if (saved.updateTime) op.updateTime = saved.updateTime;
    if (!saved.exists && op.type === 'set') op.createOnly = true;
    return { ok: true, normalizedPath: pathRes.path };
  }
  if (top === 'governance_partner_contacts') {
    if (!actor.isAdmin) return denyWrite('La autorización de contactos es administrativa.');
    if (op.type !== 'delete') {
      const emails = op.data?.emails;
      if (typeof op.data?.active !== 'boolean' || !Array.isArray(emails) || emails.length > 50 ||
          emails.some((email) => typeof email !== 'string' || email.length > 120 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))) {
        return denyWrite('Indica el estado y los correos autorizados para la cotización.');
      }
      op.data = { active: op.data.active, emails: [...new Set(emails.map((email) => email.toLowerCase()))],
        approvedBy: actor.username, approvedAt: new Date().toISOString() };
      op.mergeFields = undefined;
      if (op.type === 'set') op.merge = false;
    }
    return { ok: true, normalizedPath: pathRes.path };
  }

  // Physical deletion of canonical users is prohibited; admins may purge strictly duplicate non-canonical user docs
  if (top === 'users') {
    if (op.type === 'delete') {
      const targetDocId = String(segments[1] || '').trim();
      if (actor.isAdmin && targetDocId) {
        const targetDoc = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
        const canonicalUsername = String(targetDoc.data?.username || '').trim().toLowerCase();
        if (targetDoc.exists && canonicalUsername && targetDocId !== canonicalUsername) {
          const canonicalDoc = await fetchExistingFirestoreDoc(
            projectId,
            adminToken,
            `users/${canonicalUsername}`,
            transaction,
            docCache
          );
          if (canonicalDoc.exists) {
            return { ok: true, normalizedPath: pathRes.path };
          }
        }
      }
      return {
        ok: false,
        status: 403,
        code: 'permission-denied',
        error: 'El borrado físico de cuentas de usuario está prohibido (solo se permite purgar duplicados no canónicos).',
      };
    }
    const targetUsername = String(segments[1] || '').trim().toLowerCase();
    if (!actor.isAdmin) {
      if (targetUsername !== actor.username) {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'Solo un administrador puede modificar otros usuarios.',
        };
      }
      if (op.type !== 'update' && (op.type !== 'set' || op.merge !== true)) {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'Solo puedes actualizar campos individuales de tu perfil mediante update o merge.',
        };
      }
      if (touchedFields(op).some((field) => !SELF_PROFILE_FIELDS.has(field))) {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'Campos protegidos de cuenta solo modificables por administrador.',
        };
      }
    } else {
      // Protección estricta de cuentas root (mskill y admin) y validación de valores RBAC
      const isRootAccount = targetUsername === 'mskill' || targetUsername === 'admin';
      const touched = touchedFields(op);
      const isFullOverwrite = op.type === 'set' && !op.merge && !op.mergeFields?.length;
      const isDeleteFieldSentinel = (v: unknown) =>
        Boolean(v && typeof v === 'object' && (v as any).__edgeType === 'deleteField');
      const isDeletingField = (field: string) =>
        touched.includes(field) &&
        (!Object.hasOwn(op.data || {}, field) ||
          op.data?.[field] === undefined ||
          isDeleteFieldSentinel(op.data?.[field]));

      if (isRootAccount) {
        if (
          isFullOverwrite &&
          (!Object.hasOwn(op.data || {}, 'role') ||
            !Object.hasOwn(op.data || {}, 'is_active') ||
            op.data?.role === undefined ||
            op.data?.is_active === undefined ||
            isDeleteFieldSentinel(op.data?.role) ||
            isDeleteFieldSentinel(op.data?.is_active))
        ) {
          return {
            ok: false,
            status: 403,
            code: 'permission-denied',
            error: 'Las cuentas raíz requieren role e is_active explícitos en operaciones de sobrescritura completa.',
          };
        }
        if (isDeletingField('role')) {
          return { ok: false, status: 403, code: 'permission-denied', error: 'No se puede eliminar el rol de una cuenta raíz del sistema.' };
        }
        if (isDeletingField('is_active')) {
          return { ok: false, status: 403, code: 'permission-denied', error: 'No se puede eliminar is_active de una cuenta raíz del sistema.' };
        }
      }
      if (isDeletingField('role')) {
        return { ok: false, status: 400, code: 'invalid-argument', error: 'No se puede eliminar el campo obligatorio role.' };
      }
      if (isDeletingField('is_active')) {
        return { ok: false, status: 400, code: 'invalid-argument', error: 'No se puede eliminar el campo obligatorio is_active.' };
      }
      if (touched.includes('role')) {
        if (typeof op.data?.role !== 'string') {
          return { ok: false, status: 400, code: 'invalid-argument', error: 'Rol de usuario inválido (debe ser texto).' };
        }
        const nextRole = op.data.role.trim().toLowerCase();
        const allowedRoles = new Set(['admin', 'administrador', 'pm', 'standard', 'user', 'preventa', 'viewer']);
        if (!allowedRoles.has(nextRole)) {
          return { ok: false, status: 400, code: 'invalid-argument', error: 'Rol de usuario no válido.' };
        }
        if (isRootAccount && nextRole !== 'admin' && nextRole !== 'administrador') {
          return { ok: false, status: 403, code: 'permission-denied', error: 'No se puede degradar el rol de las cuentas raíz del sistema.' };
        }
      }
      if (touched.includes('is_active')) {
        if (typeof op.data?.is_active !== 'number' || (op.data.is_active !== 0 && op.data.is_active !== 1)) {
          return { ok: false, status: 400, code: 'invalid-argument', error: 'Estado is_active inválido (solo número 0 o 1).' };
        }
        if (isRootAccount && op.data.is_active !== 1) {
          return { ok: false, status: 403, code: 'permission-denied', error: 'No se puede desactivar una cuenta raíz del sistema.' };
        }
      }
    }
    return { ok: true, normalizedPath: pathRes.path };
  }

  if (op.type === 'delete' && ADMIN_ONLY_DELETE_COLLECTIONS.has(top) && !actor.isAdmin) {
    return denyWrite('Solo administradores pueden eliminar estos registros.');
  }
  // Retención legal y tributaria de 6 años (Código Tributario / Ley N° 21.713)
  if (op.type === 'delete' && RETENTION_PROTECTED_COLLECTIONS.has(top) && top !== 'estimates' && segments.length === 2) {
    const heldDoc = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (heldDoc.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo verificar la retención legal.' };
    if (heldDoc.exists && isUnderLegalHold(heldDoc.data)) {
      return denyWrite('Registro protegido por retención legal/tributaria vigente (6 años — Código Tributario / Ley N° 21.713).');
    }
  }
  if (MANAGED_PORTFOLIO_COLLECTIONS.has(top) && !actor.isAdmin) {
    if (touchesProtectedField(op, new Set(['governanceOwner', 'governanceReaders', 'legalHold', 'legalHoldReason', 'retentionUntil']))) {
      return denyWrite('La asignación de cartera o retención legal requiere un administrador.');
    }
    if (op.type !== 'update' && (op.type !== 'set' || (!op.merge && !op.mergeFields?.length))) {
      return denyWrite('Usa una actualización parcial para los registros de cartera.');
    }
    const portfolio = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (portfolio.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo comprobar la cartera.' };
    if (portfolio.exists && commercialOwner(top, portfolio.data) !== actor.username) {
      return denyWrite('Solo el responsable de la cartera puede modificar este registro.');
    }
    if (!portfolio.exists && op.type === 'set') {
      op.data = { ...op.data, governanceOwner: actor.username };
      if (op.mergeFields) op.mergeFields = [...new Set([...op.mergeFields, 'governanceOwner'])];
      op.createOnly = true;
    }
    if (portfolio.updateTime) op.updateTime = portfolio.updateTime;
  }
  if (top === 'dsv_records' && !actor.isAdmin) {
    const dsv = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (dsv.error || (dsv.exists && commercialOwner(top, dsv.data) !== actor.username)) {
      return denyWrite('Solo el propietario puede modificar este registro DSV.');
    }
    if (op.type !== 'delete') {
      if (touchesProtectedField(op, new Set(['allowedUsers', 'legalHold', 'legalHoldReason', 'retentionUntil'])) ||
          (op.mergeFields || []).some((field) => field.startsWith('creator.')) ||
          (dsv.exists && op.type === 'set' && !op.merge && !op.mergeFields?.length)) {
        return denyWrite('La asignación de lectores DSV o retención legal requiere un administrador.');
      }
      const creator = { ...(dsv.data?.creator || op.data?.creator || {}), username: actor.username };
      op.data = { ...op.data, creator };
      if (op.mergeFields && !op.mergeFields.includes('creator')) op.mergeFields.push('creator');
      if (!dsv.exists && op.type === 'set') op.createOnly = true;
    }
    if (dsv.updateTime) op.updateTime = dsv.updateTime;
  }
  if (top === 'deal_reminders' && !actor.isAdmin && op.type !== 'delete') {
    const reminder = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (
      reminder.error ||
      (reminder.exists && String(reminder.data?.createdBy || '').trim().toLowerCase() !== actor.username)
    ) {
      return denyWrite('Solo el responsable del Deal puede modificar el recordatorio.');
    }
    op.data = { ...op.data, createdBy: actor.username };
    if (op.mergeFields && !op.mergeFields.includes('createdBy')) op.mergeFields.push('createdBy');
    if (!reminder.exists && op.type === 'set') op.createOnly = true;
    if (reminder.updateTime) op.updateTime = reminder.updateTime;
  }

  // Admin-only collections
  if (ADMIN_ONLY_WRITE_COLLECTIONS.has(top) && !actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      code: 'permission-denied',
      error: `Solo administradores pueden modificar ${top}.`,
    };
  }

  // Global partner params restricted to admin (by doc ID or scope: 'global')
  if (top === 'partner_custom_params' && !actor.isAdmin) {
    if (segments[1] === '__GLOBAL_PARAMS__' || String(op.data?.scope || '').trim().toLowerCase() === 'global') {
      return {
        ok: false,
        status: 403,
        code: 'permission-denied',
        error: 'Solo administradores pueden modificar parámetros globales.',
      };
    }
    const existingParam = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction, docCache);
    if (existingParam.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo verificar el parámetro.' };
    if (existingParam.exists && String(existingParam.data?.scope || '').trim().toLowerCase() === 'global') {
      return {
        ok: false,
        status: 403,
        code: 'permission-denied',
        error: 'Solo administradores pueden modificar parámetros globales.',
      };
    }
  }

  // Authorization is evaluated here because the Firestore credential belongs to the service.
  if (top === 'estimates') {
    const docId = segments[1];
    const parentPath = `estimates/${docId}`;
    const savedRoot = await fetchExistingFirestoreDoc(projectId, adminToken, parentPath, transaction, docCache);
    if (savedRoot.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudieron comprobar los permisos de la cotización.' };
    const owner = actor.isAdmin || commercialOwner('estimates', savedRoot.data) === actor.username;
    if (!savedRoot.exists && !newEstimateRoots.has(parentPath) && segments.length > 2) {
      return denyWrite('La cotización de origen no existe.');
    }

    if (segments.length === 2) {
      if (op.data?.detailManifest && !validEstimateManifest(op.data.detailManifest)) return denyWrite('Manifiesto inválido.');
      if (op.type === 'delete') {
        if (savedRoot.exists && !owner) return denyWrite('Solo el propietario o un administrador puede eliminar la cotización.');
        if (savedRoot.exists && isUnderLegalHold(savedRoot.data)) {
          return denyWrite('Cotización protegida por retención legal/tributaria vigente (6 años — Código Tributario / Ley N° 21.713).');
        }
        const originals = await Promise.all(['v0_RAW', 'v0'].map((tag) =>
          fetchExistingFirestoreDoc(projectId, adminToken, `${parentPath}/versions/${tag}`, transaction)));
        if (originals.some((record) => record.error)) return denyWrite('No se pudo verificar la versión original.');
        if (originals.some((record) => record.exists)) return denyWrite('La cotización tiene una versión original inmutable.');
      } else if (!savedRoot.exists) {
        if (op.type !== 'set') return denyWrite('La cotización de origen no existe.');
        if (!actor.isAdmin && touchesProtectedField(op, RETENTION_FIELDS)) {
          return denyWrite('Solo un administrador puede establecer retención legal o tributaria.');
        }
        if (!actor.isAdmin) {
          const currentCreator = op.data?.creator;
          op.data = { ...op.data, creator: {
            ...(currentCreator && typeof currentCreator === 'object' ? currentCreator : {}),
            username: actor.username, role: actor.role,
          } };
          if (op.mergeFields && !op.mergeFields.includes('creator')) op.mergeFields.push('creator');
          const claimedOwners = extractOwnerUsernames(op.data);
          if (claimedOwners.some((name) => name !== actor.username)) return denyWrite('Propietario de cotización inválido.');
        }
        op.createOnly = true;
        newEstimateRoots.add(parentPath);
      } else {
        if (!canReadEstimateHeader(savedRoot.data || {}, actor)) return denyWrite('Cotización restringida.');
        if (!actor.isAdmin && touchesProtectedField(op, RETENTION_FIELDS)) {
          return denyWrite('Solo un administrador puede modificar la retención legal o tributaria.');
        }
        if (!actor.isAdmin && op.type === 'set' && !op.merge && !op.mergeFields?.length) {
          return denyWrite('Usa una actualización parcial para modificar la cotización.');
        }
        if (!owner && touchesProtectedField(op, ESTIMATE_GOVERNANCE_FIELDS)) {
          return denyWrite('Solo el propietario o un administrador puede cambiar la gobernanza de la cotización.');
        }
        const touchesDetailManifest = touchedFields(op).includes('detailManifest');
        const touchesDetailStaging = touchedFields(op).includes('detailStaging');
        const previousStaging = savedRoot.data?.detailStaging === true;
        const hasExistingManifest = savedRoot.data?.detailManifest !== undefined && savedRoot.data?.detailManifest !== null;
        if (!owner && previousStaging) {
          return denyWrite('Solo el propietario o un administrador puede modificar una cotización en staging.');
        }
        if (touchesDetailManifest && op.data?.detailManifest !== undefined && !validEstimateManifest(op.data.detailManifest)) {
          return denyWrite('Manifiesto de cotización inválido.');
        }
        if (!owner && op.data?.detailStaging === true && !previousStaging) {
          return denyWrite('Solo el propietario o un administrador puede iniciar el staging de la cotización.');
        }
        const opTouchedFields = touchedFields(op);
        const isOwnerRecoveringStaleStaging =
          owner &&
          previousStaging &&
          !hasExistingManifest &&
          !touchesDetailManifest &&
          !touchesDetailStaging &&
          opTouchedFields.length > 0 &&
          opTouchedFields.every((field) => field === 'lastOperationId' || field === 'stagingStartedAt') &&
          typeof op.data?.lastOperationId === 'string' &&
          op.data.lastOperationId.length > 0 &&
          op.data.lastOperationId.length <= 128 &&
          (op.data?.stagingStartedAt === undefined ||
            (typeof op.data.stagingStartedAt === 'string' &&
              op.data.stagingStartedAt.length > 0 &&
              op.data.stagingStartedAt.length <= 64));
        const changesProtectedManifestField = opTouchedFields.some((field) => {
          if (!ESTIMATE_MANIFEST_PROTECTED_FIELDS.has(field)) return false;
          if (!Object.hasOwn(op.data || {}, field)) {
            return savedRoot.data?.[field] !== undefined;
          }
          return !canonicalEqual((op.data as Record<string, unknown>)[field], savedRoot.data?.[field]);
        });
        if (
          !touchesDetailManifest &&
          !touchesDetailStaging &&
          (hasExistingManifest || previousStaging) &&
          changesProtectedManifestField &&
          !isOwnerRecoveringStaleStaging
        ) {
          return denyWrite('Actualiza el manifiesto de bloques junto con los campos protegidos de la cotización.');
        }
        if (touchesDetailManifest || touchesDetailStaging) {
          const activeTag = typeof op.data?.activeVersionTag === 'string' ? op.data.activeVersionTag : '';
          const opId = op.data?.lastOperationId;
          const validTag = Boolean(activeTag && /^v(?:[0-9]+|0_RAW)$/.test(activeTag));
          const versionPath = `${parentPath}/versions/${activeTag}`;
          const versionOps = validTag
            ? allOps.filter((candidate) => {
                const candPath = normalizeSafeFirestorePath(candidate.path, 'document');
                return candPath.ok && candPath.path === versionPath;
              })
            : [];
          let versionData: Record<string, any> | null = null;
          if (validTag) {
            const firstOp = versionOps[0];
            const needsBaseDoc =
              versionOps.length === 0 ||
              (firstOp.type !== 'delete' &&
                (firstOp.type !== 'set' || Boolean(firstOp.merge) || Boolean(firstOp.mergeFields?.length)));
            if (needsBaseDoc) {
              const versionDocRes = await fetchExistingFirestoreDoc(projectId, adminToken, versionPath, transaction);
              if (versionDocRes.error) {
                return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo verificar la versión destino.' };
              }
              versionData = versionDocRes.data ? { ...versionDocRes.data } : null;
            }
            for (const vOp of versionOps) {
              if (vOp.type === 'delete') {
                versionData = null;
              } else if (vOp.type === 'set' && !vOp.merge && !vOp.mergeFields?.length) {
                versionData = vOp.data ? { ...vOp.data } : {};
              } else if (vOp.data) {
                versionData = { ...(versionData || {}), ...vOp.data };
              }
            }
          }
          const matchesTargetVersion = Boolean(
            op.data?.detailStaging === false &&
              validEstimateManifest(op.data?.detailManifest) &&
              validTag &&
              versionData &&
              canonicalEqual(versionData.detailManifest, op.data.detailManifest) &&
              typeof opId === 'string' &&
              opId.length > 0 &&
              versionData.detailOperationId === opId
          );
          if (!matchesTargetVersion) {
            return denyWrite('Solo se permite actualizar el manifiesto si coincide con la versión publicada.');
          }
        }
      }
      if (savedRoot.updateTime) op.updateTime = savedRoot.updateTime;
      return { ok: true, normalizedPath: pathRes.path };
    }

    if (segments[2] === 'access_requests') {
      const requester = segments[3].toLowerCase() === actor.username;
      if (!owner && (!requester || (op.type !== 'delete' &&
          (op.data?.status !== 'pending' ||
           ['username', 'requester_username', 'requester_uid'].some((field) =>
             op.data?.[field] && String(op.data[field]).toLowerCase() !== actor.username))))) {
        return denyWrite('La solicitud debe corresponder a la sesión y permanecer pendiente.');
      }
      return { ok: true, normalizedPath: pathRes.path };
    }

    if (savedRoot.exists && !canReadEstimateHeader(savedRoot.data || {}, actor)) return denyWrite('Cotización restringida.');
    if (savedRoot.data?.detailStaging === true && !owner) return denyWrite('Solo el propietario puede publicar el detalle inicial.');
    const canManageChangelog = owner || newEstimateRoots.has(parentPath);
    if (segments[2] === 'presence') {
      const presence = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction);
      if (presence.error || (!actor.isAdmin &&
          ((presence.exists && String(presence.data?.username || '').trim().toLowerCase() !== actor.username) ||
           (op.type !== 'delete' && String(op.data?.username || '').trim().toLowerCase() !== actor.username)))) {
        return denyWrite('Presencia reservada a la sesión.');
      }
      if (presence.updateTime) op.updateTime = presence.updateTime;
      if (!presence.exists && op.type === 'set') op.createOnly = true;
      return { ok: true, normalizedPath: pathRes.path };
    }

    const document = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction);
    if (document.error) return { ok: false, status: 503, code: 'unavailable', error: 'No se pudo comprobar el estado del historial.' };
    const tag = segments[2] === 'versions' ? segments[3] : String(document.data?.versionTag || op.data?.versionTag || '');
    const isOriginal = tag === 'v0' || tag === 'v0_RAW';
    if (segments[2] === 'versions' && op.type !== 'delete' &&
        (!/^v(?:[0-9]+|0_RAW)$/.test(tag) || (op.data?.versionTag !== undefined && op.data.versionTag !== tag))) {
      return denyWrite('La versión no coincide con la cotización.');
    }
    if (segments[2] === 'versions' && op.data?.detailManifest && !validEstimateManifest(op.data.detailManifest)) {
      return denyWrite('Manifiesto de versión inválido.');
    }
    if (segments[2] === 'versions' && document.exists && document.data?.detailManifest && op.type !== 'delete') {
      return denyWrite('La revisión publicada con bloques es inmutable.');
    }
    if (isOriginal && (!canManageChangelog || op.type !== 'set' || document.exists)) {
      return denyWrite('La versión original y sus bloques son inmutables.');
    }
    if (op.type === 'delete' && !canManageChangelog) return denyWrite('Solo el propietario o un administrador puede eliminar el historial.');
    if (op.type === 'delete' && savedRoot.exists && isUnderLegalHold(savedRoot.data)) {
      return denyWrite('No se pueden eliminar revisiones ni bloques de una cotización bajo retención legal de 6 años.');
    }
    if (segments[2] === 'detail_blocks' && op.type !== 'delete') {
      const data = op.data;
      const index = Number(data?.index);
      const generation = String(data?.generation || '');
      const bytes = data?.payload as { __edgeType?: string; b64?: string } | undefined;
      if (document.exists || op.type !== 'set' || !/^v(?:[0-9]+|0_RAW)$/.test(tag) ||
          !/^[a-f0-9]{64}$/.test(generation) || !Number.isInteger(index) || index < 0 || index >= 160 ||
          segments[3] !== `${generation}_${index}` || bytes?.__edgeType !== 'bytes' ||
          typeof bytes.b64 !== 'string' || bytes.b64.length > 819200) {
        return denyWrite('Bloque de cotización inválido o previamente publicado.');
      }
    }
    if (!document.exists && op.type === 'set') op.createOnly = true;
    if (document.updateTime) op.updateTime = document.updateTime;
    return { ok: true, normalizedPath: pathRes.path };
  }

  // Feedback tickets create/update/delete authorization
  if (top === 'app_feedback_tickets' && (op.type === 'delete' || op.type === 'update' || op.type === 'set')) {
    const existing = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction);
    if (existing.error) return denyWrite('No se pudo verificar el propietario del ticket.');
    if (!actor.isAdmin) {
      if (!existing.exists) {
        if (op.type === 'delete') return denyWrite('Ticket no encontrado.');
        const claimedOwners = extractOwnerUsernames(op.data);
        if (claimedOwners.some((name) => name !== actor.username)) {
          return denyWrite('No puedes registrar un ticket a nombre de otro usuario.');
        }
        const currentAuthor = op.data?.author;
        op.data = {
          ...op.data,
          author: {
            ...(currentAuthor && typeof currentAuthor === 'object' ? currentAuthor : {}),
            username: actor.username,
          },
        };
        if (op.mergeFields && !op.mergeFields.includes('author')) op.mergeFields.push('author');
        if (op.type === 'set') op.createOnly = true;
      } else if (existing.data) {
        const owners = extractOwnerUsernames(existing.data);
        const isAuthor = owners.includes(actor.username);
        if (!isAuthor) {
          return {
            ok: false,
            status: 403,
            code: 'permission-denied',
            error: 'Solo el autor o un Administrador puede modificar o eliminar este ticket.',
          };
        }
        if (op.type !== 'delete') {
          if (op.type === 'set' && !op.merge && !op.mergeFields?.length) {
            return denyWrite('Usa una actualización parcial para modificar tu ticket.');
          }
          const fields = touchedFields(op);
          const allowInitialAi = existing.data.aiDiagnosis == null;
          const isUnchangedExisting = (field: string) => {
            if (!Object.hasOwn(op.data || {}, field)) return false;
            return canonicalEqual((op.data as Record<string, unknown>)[field], existing.data?.[field]);
          };
          const unauthorizedField = fields.find(
            (field) =>
              !TICKET_AUTHOR_UPDATE_FIELDS.has(field) &&
              !(allowInitialAi && field === 'aiDiagnosis') &&
              !isUnchangedExisting(field)
          );
          if (unauthorizedField) {
            return denyWrite('Solo un Administrador puede modificar el estado o metadatos protegidos del ticket.');
          }
        }
      }
    }
  }

  return { ok: true, normalizedPath: pathRes.path };
}

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

type EstimatePageBoundary = { documentName: string; createdAt: Record<string, unknown> };

async function estimateCursorCipher(env: EdgeEnv) {
  const secret = await deriveScopedEdgeSecret(env, 'estimate-history-cursor-v1', 'EDGE_SESSION_SECRET');
  if (!secret) throw new Error('No se pudo preparar el cursor del historial.');
  const key = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encodeEstimateCursor(key: CryptoKey, context: Uint8Array<ArrayBuffer>, boundary: EstimatePageBoundary) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context }, key,
    new TextEncoder().encode(JSON.stringify(boundary)));
  const bytes = new Uint8Array(iv.length + encrypted.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(encrypted), iv.length);
  return btoa(String.fromCharCode(...bytes));
}

async function decodeEstimateCursor(key: CryptoKey, context: Uint8Array<ArrayBuffer>, token: string): Promise<EstimatePageBoundary> {
  const bytes = Uint8Array.from(atob(token), (char) => char.charCodeAt(0));
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: context }, key, bytes.subarray(12));
  return JSON.parse(new TextDecoder().decode(decrypted));
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'POST, OPTIONS'),
  });
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'POST, OPTIONS');

  try {
    const csrf = verifyEdgeCsrfOrigin(context.request);
    if (!csrf.ok) {
      return jsonResponse({ success: false, code: 'permission-denied', error: csrf.error || 'Solicitud rechazada (CSRF).' }, 403, corsHeaders);
    }

    const session = await verifyEdgeSessionToken(context.request, context.env);
    if (!session.valid || !session.username) {
      const isBackendError = Boolean(session.backendError);
      return jsonResponse(
        {
          success: false,
          code: isBackendError ? 'unavailable' : 'unauthenticated',
          error: session.error || 'Sesión Edge requerida para acceder a Cloud DB.',
        },
        isBackendError ? 503 : 401,
        corsHeaders
      );
    }

    const role = normalizeRoleName(session.role);
    const actor: ActorContext = {
      username: session.username.trim().toLowerCase(),
      role,
      isAdmin: role === 'admin',
      isViewer: role === 'viewer',
    };

    const rl = await checkEdgeRateLimit(`cloud-db:${actor.username}`, 1200, 60, context.env, { useKv: false });
    if (!rl.allowed) {
      return jsonResponse(
        { success: false, code: 'resource-exhausted', error: 'Límite de operaciones Cloud alcanzado. Espera un momento.' },
        429,
        corsHeaders
      );
    }

    const parsedBody = await readBoundedJson(context.request, 4 * 1024 * 1024);
    if (!parsedBody.ok) {
      return jsonResponse({ success: false, code: 'invalid-argument', error: parsedBody.error }, parsedBody.status, corsHeaders);
    }

    const body: any = parsedBody.data || {};
    const action = String(body.action || '').trim();
    if (action === 'record_governance_event') {
      const event = String(body.event || '');
      if (!GOVERNANCE_EVENTS.has(event) || actor.isViewer || ((event.startsWith('backup-') || event === 'arcop-export') && !actor.isAdmin)) {
        return jsonResponse({ success: false, error: 'Operación de auditoría no autorizada.' }, 403, corsHeaders);
      }
      const resource = event.startsWith('backup-') ? 'database-backups' : event === 'dsv-export' ? 'dsv_records' : 'estimates';
      const count = Number.isSafeInteger(body.count) && body.count >= 0 && body.count <= 50_000 ? body.count : undefined;
      const recorded = await recordGovernanceEvent(context.env, { actor: actor.username, action: event, resource, result: 'completed',
        ...(count === undefined ? {} : { count }) });
      return jsonResponse({ success: recorded }, recorded ? 200 : 503, corsHeaders);
    }

    if (action === 'report_security_incident') {
      // Habilitado para todo usuario autenticado (incl. viewer) según deber de reporte temprano Ley N° 21.663 (ANCI)
      const incidentRate = await checkEdgeRateLimit(`incident-report:${actor.username}`, 10, 3600, context.env, { useKv: true });
      if (incidentRate.unavailable) {
        return jsonResponse({ success: false, error: 'Servicio de control temporalmente no disponible. Reintenta en unos segundos.' }, 503, corsHeaders);
      }
      if (!incidentRate.allowed) {
        return jsonResponse({ success: false, error: 'Demasiados reportes enviados en la última hora.' }, 429, corsHeaders);
      }
      const ALLOWED_CATEGORIES = new Set([
        'lost_device',
        'unauthorized_access',
        'data_exposure',
        'phishing_malware',
        'other',
      ]);
      const category = ALLOWED_CATEGORIES.has(String(body.category || ''))
        ? String(body.category)
        : 'other';
      const rawDetectedMs = body.detectedAt ? Date.parse(String(body.detectedAt)) : Date.now();
      const nowMs = Date.now();
      const safeDetectedMs = Number.isFinite(rawDetectedMs)
        ? Math.min(nowMs, Math.max(nowMs - 365 * 86_400_000, rawDetectedMs))
        : nowMs;
      const anci = computeAnciDeadlines(new Date(safeDetectedMs).toISOString());
      const summaryClean = Array.from(String(body.summary || ''))
        .map((ch) => {
          const code = ch.charCodeAt(0);
          return code < 32 || code === 127 ? ' ' : ch;
        })
        .join('')
        .trim()
        .slice(0, 300);
      if (!summaryClean || summaryClean.length < 10) {
        return jsonResponse(
          { success: false, error: 'Describe brevemente el incidente (mínimo 10 caracteres).' },
          400,
          corsHeaders
        );
      }
      const caseId = `anci-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
      const created = await createServiceRecord(context.env, 'governance_cases', caseId, {
        type: 'incident',
        status: 'open',
        owner: 'seguridad',
        reporter: actor.username,
        category,
        detectedAt: anci.detectedAt,
        dueAt: anci.finalReportAt.slice(0, 10),
        earlyWarningAt: anci.earlyWarningAt,
        technicalUpdateAt: anci.technicalUpdateAt,
        finalReportAt: anci.finalReportAt,
        summary: summaryClean,
        source: 'self_report',
      });
      context.waitUntil?.(
        recordGovernanceEvent(context.env, {
          actor: actor.username,
          action: 'security-incident-reported',
          resource: `governance_cases/${caseId}`,
          result: created === 'created' ? 'completed' : 'denied',
          category: 'incident',
          severity: 'critical',
          detail: `category=${category};earlyWarningAt=${anci.earlyWarningAt}`,
        })
      );
      if (created !== 'created') {
        return jsonResponse(
          { success: false, error: 'No se pudo registrar el incidente en el servidor. Contacta directamente a Seguridad TI.' },
          503,
          corsHeaders
        );
      }
      return jsonResponse(
        {
          success: true,
          caseId,
          detectedAt: anci.detectedAt,
          earlyWarningAt: anci.earlyWarningAt,
          technicalUpdateAt: anci.technicalUpdateAt,
          finalReportAt: anci.finalReportAt,
        },
        200,
        corsHeaders
      );
    }
    const audit = (resource: string, result: GovernanceEvent['result'], count?: number) => {
      const collection = resource.split('/')[0];
      if (!PRIVATE_COMMERCIAL_COLLECTIONS.has(collection) && !ADMIN_GOVERNANCE_COLLECTIONS.has(collection)) return;
      context.waitUntil?.(recordGovernanceEvent(context.env, { actor: actor.username, action, resource, result, ...(count === undefined ? {} : { count }) }));
    };
    const projectId = resolveFirebaseProjectId(context.env);
    if (body.projectId && String(body.projectId).trim() && String(body.projectId).trim() !== projectId) {
      return jsonResponse(
        {
          success: false,
          code: 'failed-precondition',
          error: `El modo BFF está vinculado al proyecto '${projectId}'. No se admite acceso directo a '${body.projectId}'.`,
        },
        400,
        corsHeaders
      );
    }

    const adminToken = await getFirebaseAdminAccessToken(context.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    if (!adminToken) {
      return jsonResponse(
        {
          success: false,
          code: 'unavailable',
          error: 'Credenciales de servicio Cloud (FIREBASE_SERVICE_ACCOUNT_JSON) no configuradas en Cloudflare Pages.',
        },
        503,
        corsHeaders
      );
    }

    // ------------------------------------------------------------------
    // 1. HEALTH PROBE (cached 60s server-side to prevent redundant reads)
    // ------------------------------------------------------------------
    if (action === 'health_probe') {
      const waitUntilFn = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
      const nowMs = Date.now();
      const cacheUrl = `https://edge-health-probe.internal/${encodeURIComponent(projectId)}`;
      const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
      let cachedProbe = healthProbeMemoryCache.get(projectId);
      if (!cachedProbe || nowMs >= cachedProbe.expiresAt) {
        cachedProbe = undefined;
        if (cacheStorage) {
          try {
            const cacheHit = await cacheStorage.match(cacheUrl);
            if (cacheHit) {
              const parsed = (await cacheHit.json()) as {
                latencyMs?: number;
                collections?: Record<string, 'ok' | 'denied' | 'error'>;
                expiresAt?: number;
              };
              if (parsed?.collections && Number(parsed.expiresAt) > nowMs) {
                cachedProbe = {
                  latencyMs: Number(parsed.latencyMs) || 0,
                  collections: parsed.collections,
                  expiresAt: Number(parsed.expiresAt),
                };
                healthProbeMemoryCache.set(projectId, cachedProbe);
              }
            }
          } catch {}
        }
      }

      if (cachedProbe) {
        const readQuota = actor.isAdmin
          ? await getDailyReadQuotaStats(context.env, { flushIfPositive: true })
          : undefined;
        return jsonResponse(
          {
            success: true,
            projectId,
            latencyMs: cachedProbe.latencyMs,
            collections: cachedProbe.collections,
            cached: true,
            ...(readQuota ? { readQuota } : {}),
            actor: { username: actor.username, role: actor.role },
          },
          200,
          corsHeaders
        );
      }

      const start = Date.now();
      const cols = ['cisco_pipeline_deals', 'cisco_forecast_records', 'estimates', 'bo_order_tracking'];
      const results: Record<string, 'ok' | 'denied' | 'error'> = {};
      await Promise.all(
        cols.map(async (colName) => {
          try {
            const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
              projectId
            )}/databases/(default)/documents/${encodeURIComponent(colName)}?pageSize=1`;
            const res = await fetch(url, {
              method: 'GET',
              signal: AbortSignal.timeout(8000),
              headers: { Accept: 'application/json', Authorization: `Bearer ${adminToken}` },
            });
            results[colName] = res.ok ? 'ok' : res.status === 403 ? 'denied' : 'error';
          } catch {
            results[colName] = 'error';
          }
        })
      );
      recordCloudDbReads('health_probe', cols.length, context.env, waitUntilFn);
      const latencyMs = Date.now() - start;
      const allOk = cols.every((c) => results[c] === 'ok');
      const ttlMs = allOk ? HEALTH_PROBE_CACHE_OK_TTL_MS : HEALTH_PROBE_CACHE_ERR_TTL_MS;
      const entry = { latencyMs, collections: results, expiresAt: Date.now() + ttlMs };
      healthProbeMemoryCache.set(projectId, entry);
      if (cacheStorage) {
        try {
          await cacheStorage.put(
            cacheUrl,
            new Response(JSON.stringify(entry), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${Math.ceil(ttlMs / 1000)}` },
            })
          );
        } catch {}
      }
      const readQuota = actor.isAdmin
        ? await getDailyReadQuotaStats(context.env, { flushIfPositive: true })
        : undefined;
      return jsonResponse(
        {
          success: true,
          projectId,
          latencyMs,
          collections: results,
          cached: false,
          ...(readQuota ? { readQuota } : {}),
          actor: { username: actor.username, role: actor.role },
        },
        200,
        corsHeaders
      );
    }

    // ------------------------------------------------------------------
    // 2. GET SINGLE DOCUMENT
    // ------------------------------------------------------------------
    if (action === 'get_doc') {
      const pathCheck = normalizeSafeFirestorePath(body.path, 'document');
      if (!pathCheck.ok) {
        return jsonResponse({ success: false, code: 'invalid-argument', error: pathCheck.error }, 400, corsHeaders);
      }
      const txId = typeof body.transaction === 'string' && body.transaction.trim() ? body.transaction.trim() : undefined;
      const authz = await authorizeCollectionRead(pathCheck.segments, actor, projectId, adminToken, txId);
      if (!authz.ok) {
        audit(pathCheck.path, 'denied');
        if (authz.status === 404 && pathCheck.segments[0] === 'estimates') {
          return jsonResponse({ success: true, exists: false, data: null }, 200, corsHeaders);
        }
        return jsonResponse({ success: false, code: 'permission-denied', error: authz.error }, authz.status, corsHeaders);
      }

      const fetched = await fetchExistingFirestoreDoc(projectId, adminToken, pathCheck.path, txId);
      recordCloudDbReads(
        pathCheck.segments[0],
        1,
        context.env,
        typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined
      );
      if (fetched.error) {
        return jsonResponse(
          { success: false, code: fetched.error.code, error: fetched.error.message },
          fetched.error.status,
          corsHeaders
        );
      }
      if (PORTFOLIO_TOMBSTONE_COLLECTIONS.has(pathCheck.segments[0]) && fetched.data?.commercialDeletedAt) {
        return jsonResponse({ success: true, exists: false, data: null }, 200, corsHeaders);
      }

      if (fetched.exists && !canReturnRecord(pathCheck.segments, fetched.data || {}, actor)) {
        audit(pathCheck.path, 'denied');
        return jsonResponse({ success: false, code: 'permission-denied', error: 'No tienes acceso a este registro comercial.' }, 403, corsHeaders);
      }
      if (fetched.exists) audit(pathCheck.path, 'allowed');

      return jsonResponse(
        {
          success: true,
          exists: fetched.exists,
          id: pathCheck.segments[pathCheck.segments.length - 1],
          path: pathCheck.path,
          data: redactDocForClient(pathCheck.segments, fetched.data),
          updateTime: fetched.updateTime,
        },
        200,
        corsHeaders
      );
    }

    // ------------------------------------------------------------------
    // 3. QUERY / LIST COLLECTION
    // ------------------------------------------------------------------
    if (action === 'query_docs') {
      const pathCheck = normalizeSafeFirestorePath(body.collectionPath, 'collection');
      if (!pathCheck.ok) {
        return jsonResponse({ success: false, code: 'invalid-argument', error: pathCheck.error }, 400, corsHeaders);
      }
      const authz = await authorizeCollectionRead(pathCheck.segments, actor, projectId, adminToken);
      if (!authz.ok) {
        audit(pathCheck.path, 'denied');
        return jsonResponse({ success: false, code: 'permission-denied', error: authz.error }, authz.status, corsHeaders);
      }

      const filters: SerializedWhereClause[] = Array.isArray(body.filters) ? body.filters : [];
      const orderByClauses: SerializedOrderByClause[] = Array.isArray(body.orderBy) ? body.orderBy : [];
      const limitVal = typeof body.limit === 'number' && Number.isFinite(body.limit) ? body.limit : undefined;
      const startAfterVals: unknown[] = Array.isArray(body.startAfter) ? body.startAfter : [];
      const startAfterDocPath =
        typeof body.startAfterDocPath === 'string' && body.startAfterDocPath.trim()
          ? body.startAfterDocPath.trim()
          : undefined;
      const trackEstimatePage = body.trackEstimatePage === true;
      const isDsvPage = trackEstimatePage && pathCheck.path === 'dsv_records';
      const cursorToken = body.estimatePageCursor;
      if (trackEstimatePage && ((!isDsvPage && pathCheck.path !== 'estimates') || filters.length || orderByClauses.length !== 1 ||
          orderByClauses[0].field !== 'createdAt' || orderByClauses[0].direction !== 'desc' ||
          !Number.isInteger(limitVal) || limitVal! < 1 || limitVal! > 250 || startAfterVals.length || startAfterDocPath ||
          (cursorToken !== undefined && (typeof cursorToken !== 'string' || cursorToken.length > 4096)))) {
        return jsonResponse({ success: false, code: 'invalid-argument', error: 'Paginación de historial inválida.' }, 400, corsHeaders);
      }
      const cursorKey = trackEstimatePage ? await estimateCursorCipher(context.env) : null;
      if (isDsvPage && !cursorKey) {
        return jsonResponse({ success: false, code: 'unavailable', error: 'Paginación DSV temporalmente no disponible.' }, 503, corsHeaders);
      }
      const cursorContext = new TextEncoder().encode(JSON.stringify(isDsvPage ? [projectId, actor.username, pathCheck.path] : [projectId, actor.username]));
      let pageBoundary: EstimatePageBoundary | undefined;
      if (cursorKey && cursorToken !== undefined) {
        try {
          pageBoundary = await decodeEstimateCursor(cursorKey, cursorContext, cursorToken);
        } catch {
          return jsonResponse({ success: false, code: 'invalid-argument', error: 'Cursor de historial inválido. Vuelve a cargar el historial.' }, 400, corsHeaders);
        }
      }
      let nextEstimatePageCursor: string | null = null;

      const useSimplePaginatedList =
        !trackEstimatePage && filters.length === 0 &&
        orderByClauses.length === 0 &&
        startAfterVals.length === 0 &&
        !startAfterDocPath &&
        (!limitVal || limitVal > 300);

      const docsOut: Array<{ id: string; path: string; data: Record<string, any>; updateTime?: string }> = [];
      let rawScannedCount = 0;
      let truncated = false;

      if (useSimplePaginatedList) {
        const colUrlBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          projectId
        )}/databases/(default)/documents/${pathCheck.segments.map(encodeURIComponent).join('/')}`;
        let pageToken = '';
        const maxDocs = limitVal ? Math.min(limitVal, 5000) : 5000;
        for (let page = 0; page < 20; page++) {
          const remaining = maxDocs - docsOut.length;
          if (remaining <= 0) break;
          const pageSize = Math.min(300, remaining);
          const url = `${colUrlBase}?pageSize=${pageSize}${
            pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
          }`;
          const res = await fetch(url, {
            method: 'GET',
            signal: AbortSignal.timeout(15000),
            headers: { Accept: 'application/json', Authorization: `Bearer ${adminToken}` },
          });
          if (!res.ok) {
            const text = await res.text().catch(() => '');
            const errInfo = buildFirestoreRestErrorMessage(res.status, text);
            return jsonResponse({ success: false, code: errInfo.code, error: errInfo.message }, res.status, corsHeaders);
          }
          const pageJson: any = await res.json().catch(() => ({}));
          const rawDocs = Array.isArray(pageJson.documents) ? pageJson.documents : [];
          rawScannedCount += rawDocs.length;
          for (const d of rawDocs) {
            const relPath = extractRelativePathFromResourceName(projectId, String(d.name || ''));
            const docId = extractDocIdFromResourceName(String(d.name || ''));
            const decoded = d.fields ? decodeFirestoreFields(d.fields) : {};
            if ((PORTFOLIO_TOMBSTONE_COLLECTIONS.has(pathCheck.segments[0]) && decoded.commercialDeletedAt) ||
                !canReturnRecord(pathCheck.segments, decoded, actor)) continue;
            const redacted = redactDocForClient(pathCheck.segments, decoded);
            if (redacted) {
              docsOut.push({
                id: docId,
                path: relPath,
                data: redacted,
                updateTime: typeof d.updateTime === 'string' ? d.updateTime : undefined,
              });
            }
          }
          if (!pageJson.nextPageToken) { pageToken = ''; break; }
          pageToken = String(pageJson.nextPageToken);
        }
        truncated = Boolean(pageToken);
      } else {
        const parentRel =
          pathCheck.segments.length > 1 ? pathCheck.segments.slice(0, -1).map(encodeURIComponent).join('/') : '';
        const collectionId = pathCheck.segments[pathCheck.segments.length - 1];
        const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          projectId
        )}/databases/(default)/documents${parentRel ? `/${parentRel}` : ''}:runQuery`;

        const structuredQuery = buildStructuredQueryPayload({
          projectId,
          collectionId,
          filters,
          orderBy: trackEstimatePage ? [...orderByClauses, { field: '__name__', direction: 'desc' }] : orderByClauses,
          limit: limitVal,
          startAfter: startAfterVals,
          startAfterDocPath,
        });
        if (pageBoundary) {
          structuredQuery.startAt = { before: false, values: [pageBoundary.createdAt, { referenceValue: pageBoundary.documentName }] };
        }

        const res = await fetch(queryUrl, {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ structuredQuery }),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const errInfo = buildFirestoreRestErrorMessage(res.status, text);
          return jsonResponse({ success: false, code: errInfo.code, error: errInfo.message }, res.status, corsHeaders);
        }

        const rawRows = await res.json().catch(() => []);
        const rows: any[] = Array.isArray(rawRows) ? rawRows : [];
        if (cursorKey) {
          const scanned = rows.filter((row) => row?.document?.name);
          const last = scanned.at(-1)?.document;
          if (scanned.length >= limitVal! && last?.fields?.createdAt) {
            nextEstimatePageCursor = await encodeEstimateCursor(cursorKey, cursorContext, { documentName: last.name, createdAt: last.fields.createdAt });
          }
        }
        for (const entry of rows) {
          const d = entry?.document;
          if (!d?.name) continue;
          rawScannedCount += 1;
          const relPath = extractRelativePathFromResourceName(projectId, String(d.name));
          const docId = extractDocIdFromResourceName(String(d.name));
          const decoded = d.fields ? decodeFirestoreFields(d.fields) : {};
          if ((PORTFOLIO_TOMBSTONE_COLLECTIONS.has(pathCheck.segments[0]) && decoded.commercialDeletedAt) ||
              !canReturnRecord(pathCheck.segments, decoded, actor)) continue;
          const redacted = redactDocForClient(pathCheck.segments, decoded);
          if (redacted) {
            docsOut.push({
              id: docId,
              path: relPath,
              data: redacted,
              updateTime: typeof d.updateTime === 'string' ? d.updateTime : undefined,
            });
          }
        }
      }

      recordCloudDbReads(
        pathCheck.segments[0],
        Math.max(1, rawScannedCount),
        context.env,
        typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined
      );
      audit(pathCheck.path, 'allowed', docsOut.length);
      return jsonResponse({ success: true, docs: docsOut, ...(truncated ? { truncated } : {}),
        ...(trackEstimatePage ? { nextEstimatePageCursor } : {}) }, 200, corsHeaders);
    }

    // ------------------------------------------------------------------
    // 4. BEGIN / ROLLBACK TRANSACTION
    // ------------------------------------------------------------------
    if (action === 'begin_tx') {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/(default)/documents:beginTransaction`;
      const res = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ options: { readWrite: {} } }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const errInfo = buildFirestoreRestErrorMessage(res.status, text);
        return jsonResponse({ success: false, code: errInfo.code, error: errInfo.message }, res.status, corsHeaders);
      }
      const data: any = await res.json().catch(() => null);
      return jsonResponse({ success: true, transaction: data?.transaction }, 200, corsHeaders);
    }

    if (action === 'rollback_tx') {
      const txId = String(body.transaction || '').trim();
      if (!txId) return jsonResponse({ success: true }, 200, corsHeaders);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/(default)/documents:rollback`;
      await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ transaction: txId }),
      }).catch(() => {});
      return jsonResponse({ success: true }, 200, corsHeaders);
    }

    // ------------------------------------------------------------------
    // 5. SINGLE WRITE / BATCH / TRANSACTION COMMIT
    // ------------------------------------------------------------------
    if (action === 'set_doc' || action === 'update_doc' || action === 'delete_doc' || action === 'commit_ops') {
      if (actor.isViewer) {
        return jsonResponse(
          {
            success: false,
            code: 'permission-denied',
            error: 'Perfil Solo Lectura (Viewer) no tiene permisos de escritura en la nube.',
          },
          403,
          corsHeaders
        );
      }

      const ops: SerializedWriteOp[] =
        action === 'commit_ops'
          ? Array.isArray(body.ops)
            ? body.ops
            : []
          : [
              {
                type: action === 'set_doc' ? 'set' : action === 'update_doc' ? 'update' : 'delete',
                path: String(body.path || ''),
                data: body.data,
                merge: Boolean(body.merge),
                mergeFields: Array.isArray(body.mergeFields) ? body.mergeFields : undefined,
              },
            ];

      if (ops.length > 500) {
        return jsonResponse(
          { success: false, code: 'invalid-argument', error: 'Lote de escritura excede el máximo de 500 operaciones.' },
          400,
          corsHeaders
        );
      }

      if (ops.length === 0) {
        // Empty commit (still commit tx if transaction handle exists)
        if (body.transaction) {
          const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            projectId
          )}/databases/(default)/documents:commit`;
          await fetch(commitUrl, {
            method: 'POST',
            signal: AbortSignal.timeout(10000),
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ writes: [], transaction: body.transaction }),
          });
        }
        return jsonResponse({ success: true }, 200, corsHeaders);
      }

      const txId = typeof body.transaction === 'string' && body.transaction.trim() ? body.transaction.trim() : undefined;
      const docCache = new Map<string, FetchedFirestoreDoc>();
      if (ops.length > 1) {
        const userSecurityFields = ['role', 'is_active', 'email', 'password_hash'];
        const prefetchPaths: string[] = [];
        for (const op of ops) {
          if (!op || typeof op !== 'object') continue;
          const parsed = normalizeSafeFirestorePath(String(op.path || ''), 'document');
          if (!parsed.ok) continue;
          const segs = parsed.segments;
          if (!isAllowedPathSegments(segs)) continue;
          const topCol = segs[0];
          if (topCol === 'estimates' && segs.length >= 2) {
            prefetchPaths.push(`estimates/${segs[1]}`);
            continue;
          }
          if (segs.length !== 2) continue;
          if (PORTFOLIO_TOMBSTONE_COLLECTIONS.has(topCol)) {
            prefetchPaths.push(parsed.path);
          } else if (topCol === 'governance_cases') {
            if (actor.isAdmin && op.type !== 'delete') prefetchPaths.push(parsed.path);
          } else if (op.type === 'delete' && RETENTION_PROTECTED_COLLECTIONS.has(topCol)) {
            if (actor.isAdmin || !ADMIN_ONLY_DELETE_COLLECTIONS.has(topCol)) {
              prefetchPaths.push(parsed.path);
            }
          } else if (topCol === 'users') {
            if (actor.isAdmin) {
              const isFullOverwrite = op.type === 'set' && !op.merge && !op.mergeFields?.length;
              const touchesSecurity = touchedFields(op).some((field) => userSecurityFields.includes(field));
              if (op.type === 'delete' || ((touchesSecurity || isFullOverwrite) && op.data?.password_hash === undefined)) {
                prefetchPaths.push(parsed.path);
              }
            }
          } else if (!actor.isAdmin) {
            if (
              (MANAGED_PORTFOLIO_COLLECTIONS.has(topCol) && op.type !== 'delete') ||
              topCol === 'dsv_records' ||
              (topCol === 'deal_reminders' && op.type !== 'delete') ||
              (topCol === 'partner_custom_params' && op.type !== 'delete' && segs[1] !== '__GLOBAL_PARAMS__')
            ) {
              prefetchPaths.push(parsed.path);
            }
          }
        }
        await batchPrefetchFirestoreDocs(
          projectId,
          adminToken,
          prefetchPaths,
          docCache,
          txId,
          context.env,
          typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined
        );
      }

      const newEstimateRoots = new Set<string>();
      const pathDepth = (op: SerializedWriteOp) => String(op?.path || '').split('/').length;
      for (const op of [...ops].sort((a, b) => pathDepth(a) - pathDepth(b))) {
        if (!op || typeof op !== 'object') return jsonResponse({ success: false, error: 'Operación inválida.' }, 400, corsHeaders);
        const authz = await authorizeWriteOp(op, actor, projectId, adminToken, txId, newEstimateRoots, ops, docCache);
        if (!authz.ok) {
          const requested = normalizeSafeFirestorePath(op.path, 'document');
          if (requested.ok) audit(requested.path, 'denied');
          return jsonResponse({ success: false, code: authz.code, error: authz.error }, authz.status, corsHeaders);
        }
        op.path = authz.normalizedPath;
      }

      const accountSecrets: SerializedWriteOp[] = [];
      for (const op of ops) {
        if (!op.path.startsWith('users/') || op.type === 'delete') continue;
        const hash = op.data?.password_hash;
        const securityFields = ['role', 'is_active', 'email', 'password_hash'];
        const isFullOverwrite = op.type === 'set' && !op.merge && !op.mergeFields?.length;
        const touchesSecurity = touchedFields(op).some((field) => securityFields.includes(field));
        if (touchesSecurity || isFullOverwrite) {
          let shouldRotateEpoch = hash !== undefined;
          let existingUserDoc: FetchedFirestoreDoc | null = null;
          if (!shouldRotateEpoch) {
            existingUserDoc = await fetchExistingFirestoreDoc(projectId, adminToken, op.path, txId, docCache);
            if (existingUserDoc.error) {
              return jsonResponse(
                {
                  success: false,
                  code: 'unavailable',
                  error: 'No se pudo verificar el estado de seguridad de la cuenta de usuario.',
                },
                503,
                corsHeaders
              );
            }
            if (!existingUserDoc.exists) {
              shouldRotateEpoch = true;
            } else if (touchesSecurity || isFullOverwrite) {
              const prev = existingUserDoc.data || {};
              const isDeleteSentinel = (v: unknown) =>
                Boolean(v && typeof v === 'object' && (v as any).__edgeType === 'deleteField');
              const mergeSet = new Set((op.mergeFields || []).map((field) => field.split('.')[0]));
              const isFieldDeleted = (field: string) =>
                (mergeSet.has(field) && (!Object.hasOwn(op.data || {}, field) || op.data?.[field] === undefined)) ||
                isDeleteSentinel(op.data?.[field]) ||
                (isFullOverwrite && prev[field] !== undefined && !Object.hasOwn(op.data || {}, field));

              const roleDeleted = isFieldDeleted('role');
              const emailDeleted = isFieldDeleted('email');
              const activeDeleted = isFieldDeleted('is_active');

              const nextRole = !roleDeleted && op.data?.role !== undefined ? normalizeRoleName(String(op.data.role)) : undefined;
              const prevRole = prev.role !== undefined ? normalizeRoleName(String(prev.role)) : undefined;
              const nextEmail = !emailDeleted && op.data?.email !== undefined ? String(op.data.email).trim().toLowerCase() : undefined;
              const prevEmail = prev.email !== undefined ? String(prev.email).trim().toLowerCase() : undefined;
              const nextActive = !activeDeleted && op.data?.is_active !== undefined ? Number(op.data.is_active) : undefined;
              const prevActive = prev.is_active !== undefined ? Number(prev.is_active) : undefined;
              shouldRotateEpoch =
                roleDeleted ||
                emailDeleted ||
                activeDeleted ||
                (nextRole !== undefined && nextRole !== prevRole) ||
                (nextEmail !== undefined && nextEmail !== prevEmail) ||
                (nextActive !== undefined && nextActive !== prevActive);
            }
          }
          if (shouldRotateEpoch) {
            op.data = { ...op.data, sessionEpoch: crypto.randomUUID() };
            if (op.mergeFields && !op.mergeFields.includes('sessionEpoch')) op.mergeFields.push('sessionEpoch');
          } else if (
            isFullOverwrite &&
            existingUserDoc?.exists &&
            existingUserDoc.data?.sessionEpoch &&
            op.data?.sessionEpoch === undefined
          ) {
            op.data = { ...op.data, sessionEpoch: existingUserDoc.data.sessionEpoch };
          }
        }
        if (hash === undefined) continue;
        if (typeof hash !== 'string' || !/^(?:[a-f0-9]{64}|pbkdf2\$(?:[1-9][0-9]{3,6}\$)?[a-f0-9]{32,128}\$[a-f0-9]{64,128})$/i.test(hash)) {
          return jsonResponse({ success: false, error: 'Verificador de cuenta inválido.' }, 400, corsHeaders);
        }
        const userId = String(op.path.split('/')[1] || '').trim().toLowerCase();
        accountSecrets.push({ type: 'set', path: `user_credentials/${userId}`,
          data: { password_hash: hash }, merge: true });
        op.data = { ...op.data, password_hash: { __edgeType: 'deleteField' }, passwordHash: { __edgeType: 'deleteField' } };
        if (op.mergeFields) op.mergeFields = [...new Set([...op.mergeFields, 'password_hash', 'passwordHash'])];
      }
      if (ops.length + accountSecrets.length > 500) {
        return jsonResponse({ success: false, error: 'El lote excede el tamaño de escritura.' }, 400, corsHeaders);
      }
      const writes = [...ops, ...accountSecrets].map((op) => buildCommitWriteObject(projectId, op));
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/(default)/documents:commit`;

      const commitBody: Record<string, unknown> = { writes };
      if (typeof body.transaction === 'string' && body.transaction.trim()) {
        commitBody.transaction = body.transaction.trim();
      }

      const res = await fetch(commitUrl, {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(commitBody),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const errInfo = buildFirestoreRestErrorMessage(res.status, text);
        return jsonResponse({ success: false, code: errInfo.code, error: errInfo.message }, res.status, corsHeaders);
      }

      const commitJson: any = await res.json().catch(() => ({}));
      const audited = new Set(ops.map((op) => op.path.split('/').slice(0, 2).join('/')));
      for (const resource of audited) {
        audit(resource, 'completed');
        if (resource.startsWith('users/')) {
          const targetUser = resource.split('/')[1];
          if (targetUser) await invalidateEdgeUserStatusCache(targetUser, projectId);
        }
      }
      return jsonResponse({ success: true, writeResults: commitJson?.writeResults || [] }, 200, corsHeaders);
    }

    return jsonResponse(
      { success: false, code: 'invalid-argument', error: `Acción Cloud DB no soportada: ${action}` },
      400,
      corsHeaders
    );
  } catch {
    return jsonResponse(
      {
        success: false,
        code: 'internal',
        error: 'Error interno al procesar la operación de datos.',
      },
      500,
      corsHeaders
    );
  }
};
