// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/cloud-db
// Backend-for-Frontend (BFF) Proxy over Cloud Firestore REST v1
// Eliminates client-side Firebase Auth Custom Tokens & browser permission-denied
// errors by authenticating solely via single Edge Session + Server Service Account.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import {
  checkEdgeRateLimit,
  deriveScopedEdgeSecret,
  EdgeEnv,
  getFirebaseAdminAccessToken,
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
  if (actor.isAdmin) return true;
  const owners = extractOwnerUsernames(data);
  const isOwner = owners.includes(actor.username);
  if (data.isLocalOnly === true) {
    return isOwner;
  }
  if (data.isRestricted === true) {
    const allowed = Array.isArray(data.allowedUsers)
      ? data.allowedUsers.map((u: unknown) => String(u || '').trim().toLowerCase())
      : [];
    return isOwner || allowed.includes(actor.username);
  }
  return true;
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

async function fetchExistingFirestoreDoc(
  projectId: string,
  adminToken: string,
  docPath: string,
  transaction?: string
): Promise<{ exists: boolean; data: Record<string, any> | null; updateTime?: string; error?: { status: number; code: string; message: string } }> {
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
    return { exists: false, data: null };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const parsed = buildFirestoreRestErrorMessage(res.status, text);
    return { exists: false, data: null, error: { status: res.status, ...parsed } };
  }
  const docJson: any = await res.json().catch(() => null);
  return {
    exists: Boolean(docJson?.name),
    data: docJson?.fields ? decodeFirestoreFields(docJson.fields) : {},
    updateTime: typeof docJson?.updateTime === 'string' ? docJson.updateTime : undefined,
  };
}

async function authorizeCollectionRead(
  segments: string[],
  actor: ActorContext
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!isAllowedPathSegments(segments)) {
    return { ok: false, status: 403, error: `Colección no autorizada: ${segments.join('/')}` };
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
  transaction?: string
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

  const top = segments[0];

  // Physical deletion of canonical users is prohibited; admins may purge strictly duplicate non-canonical user docs
  if (top === 'users') {
    if (op.type === 'delete') {
      const targetDocId = String(segments[1] || '').trim();
      if (actor.isAdmin && targetDocId) {
        const targetDoc = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction);
        const canonicalUsername = String(targetDoc.data?.username || '').trim().toLowerCase();
        if (targetDoc.exists && canonicalUsername && targetDocId !== canonicalUsername) {
          const canonicalDoc = await fetchExistingFirestoreDoc(
            projectId,
            adminToken,
            `users/${canonicalUsername}`,
            transaction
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
      const touched = Object.keys(op.data || {});
      const mergeFields = Array.isArray(op.mergeFields) ? op.mergeFields.map((f) => String(f || '').trim()) : [];
      const restrictedUserKeys = ['role', 'is_active', 'username', 'created_at', 'password_hash', 'passwordHash'];
      if (
        touched.some((k) => restrictedUserKeys.includes(k)) ||
        mergeFields.some((f) => restrictedUserKeys.includes(f) || restrictedUserKeys.some((rk) => f.startsWith(`${rk}.`)))
      ) {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'Campos protegidos de cuenta solo modificables por administrador.',
        };
      }
    }
    return { ok: true, normalizedPath: pathRes.path };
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

  // Global partner params restricted to admin
  if (top === 'partner_custom_params' && segments[1] === '__GLOBAL_PARAMS__' && !actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      code: 'permission-denied',
      error: 'Solo administradores pueden modificar parámetros globales.',
    };
  }

  // Estimates & Subcollections governance & immutability
  if (top === 'estimates') {
    const docId = segments[1];
    // Root delete
    if (segments.length === 2 && op.type === 'delete') {
      const existing = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path);
      if (existing.exists && existing.data) {
        const owners = extractOwnerUsernames(existing.data);
        if (!actor.isAdmin && !owners.includes(actor.username)) {
          return {
            ok: false,
            status: 403,
            code: 'permission-denied',
            error: 'Solo el creador o un administrador puede eliminar esta cotización.',
          };
        }
        // Check if v0_RAW / v0 exists before allowing physical delete
        const [v0Raw, v0Legacy] = await Promise.all([
          fetchExistingFirestoreDoc(projectId, adminToken, `estimates/${docId}/versions/v0_RAW`),
          fetchExistingFirestoreDoc(projectId, adminToken, `estimates/${docId}/versions/v0`),
        ]);
        if (v0Raw.exists || v0Legacy.exists) {
          return {
            ok: false,
            status: 403,
            code: 'permission-denied',
            error: 'No se puede eliminar físicamente un Estimate que posee versión original inmutable (v0/v0_RAW).',
          };
        }
      }
      return { ok: true, normalizedPath: pathRes.path };
    }

    // Root confidential write guard when updating existing restricted/localOnly docs
    if (segments.length === 2 && (op.type === 'set' || op.type === 'update')) {
      if (actor.isAdmin) {
        return { ok: true, normalizedPath: pathRes.path };
      }
      const existing = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction);
      if (existing.exists && existing.data && !canReadEstimateHeader(existing.data, actor)) {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'Estimate confidencial o restringido perteneciente a otro usuario.',
        };
      }
      return { ok: true, normalizedPath: pathRes.path };
    }

    // Subcollection: versions
    if (segments.length === 4 && segments[2] === 'versions') {
      const versionTag = segments[3];
      if ((versionTag === 'v0' || versionTag === 'v0_RAW') && op.type === 'delete') {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'La versión original v0/v0_RAW es inmutable y no puede eliminarse.',
        };
      }
      return { ok: true, normalizedPath: pathRes.path };
    }

    // Subcollection: detail_blocks
    if (segments.length === 4 && segments[2] === 'detail_blocks' && op.type === 'delete') {
      const existingBlock = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path);
      if (existingBlock.exists) {
        const tag = String(existingBlock.data?.versionTag || '');
        if (tag === 'v0' || tag === 'v0_RAW') {
          return {
            ok: false,
            status: 403,
            code: 'permission-denied',
            error: 'Los bloques originales v0/v0_RAW son inmutables y no pueden eliminarse.',
          };
        }
      }
      return { ok: true, normalizedPath: pathRes.path };
    }

    // Subcollection: access_requests
    if (segments.length === 4 && segments[2] === 'access_requests') {
      const reqId = String(segments[3] || '').trim().toLowerCase();
      if (!actor.isAdmin && op.type !== 'delete' && reqId !== actor.username) {
        const parentEst = await fetchExistingFirestoreDoc(projectId, adminToken, `estimates/${docId}`);
        const parentOwners = extractOwnerUsernames(parentEst.data);
        if (!parentOwners.includes(actor.username)) {
          return {
            ok: false,
            status: 403,
            code: 'permission-denied',
            error: 'Solo el solicitante, dueño del Estimate o administrador puede gestionar esta solicitud.',
          };
        }
      }
      return { ok: true, normalizedPath: pathRes.path };
    }
  }

  // Feedback tickets delete/update authorization
  if (top === 'app_feedback_tickets' && (op.type === 'delete' || op.type === 'update' || op.type === 'set')) {
    const existing = await fetchExistingFirestoreDoc(projectId, adminToken, pathRes.path, transaction);
    if (existing.exists && existing.data) {
      const owners = extractOwnerUsernames(existing.data);
      const isAuthor = owners.includes(actor.username);
      if (!actor.isAdmin && !isAuthor) {
        return {
          ok: false,
          status: 403,
          code: 'permission-denied',
          error: 'Solo el autor o un Administrador puede modificar o eliminar este ticket.',
        };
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
      return jsonResponse(
        {
          success: false,
          code: 'unauthenticated',
          error: session.error || 'Sesión Edge requerida para acceder a Cloud DB.',
        },
        401,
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
    // 1. HEALTH PROBE
    // ------------------------------------------------------------------
    if (action === 'health_probe') {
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
      return jsonResponse(
        {
          success: true,
          projectId,
          latencyMs: Date.now() - start,
          collections: results,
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
      const authz = await authorizeCollectionRead(pathCheck.segments, actor);
      if (!authz.ok) {
        return jsonResponse({ success: false, code: 'permission-denied', error: authz.error }, authz.status, corsHeaders);
      }

      const txId = typeof body.transaction === 'string' && body.transaction.trim() ? body.transaction.trim() : undefined;
      const fetched = await fetchExistingFirestoreDoc(projectId, adminToken, pathCheck.path, txId);
      if (fetched.error) {
        return jsonResponse(
          { success: false, code: fetched.error.code, error: fetched.error.message },
          fetched.error.status,
          corsHeaders
        );
      }

      if (fetched.exists && pathCheck.segments[0] === 'estimates' && pathCheck.segments.length === 2) {
        if (!canReadEstimateHeader(fetched.data || {}, actor)) {
          return jsonResponse(
            { success: false, code: 'permission-denied', error: 'No tienes acceso a este Estimate confidencial.' },
            403,
            corsHeaders
          );
        }
      }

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
      const authz = await authorizeCollectionRead(pathCheck.segments, actor);
      if (!authz.ok) {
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
      const cursorToken = body.estimatePageCursor;
      if (trackEstimatePage && (pathCheck.path !== 'estimates' || filters.length || orderByClauses.length !== 1 ||
          orderByClauses[0].field !== 'createdAt' || orderByClauses[0].direction !== 'desc' ||
          !Number.isInteger(limitVal) || limitVal! < 1 || limitVal! > 250 || startAfterVals.length || startAfterDocPath ||
          (cursorToken !== undefined && (typeof cursorToken !== 'string' || cursorToken.length > 4096)))) {
        return jsonResponse({ success: false, code: 'invalid-argument', error: 'Paginación de historial inválida.' }, 400, corsHeaders);
      }
      const cursorKey = trackEstimatePage ? await estimateCursorCipher(context.env) : null;
      const cursorContext = new TextEncoder().encode(JSON.stringify([projectId, actor.username]));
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
          for (const d of rawDocs) {
            const relPath = extractRelativePathFromResourceName(projectId, String(d.name || ''));
            const docId = extractDocIdFromResourceName(String(d.name || ''));
            const decoded = d.fields ? decodeFirestoreFields(d.fields) : {};
            if (pathCheck.segments[0] === 'estimates' && pathCheck.segments.length === 1) {
              if (!canReadEstimateHeader(decoded, actor)) continue;
            }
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
          if (!pageJson.nextPageToken) break;
          pageToken = String(pageJson.nextPageToken);
        }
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
          const relPath = extractRelativePathFromResourceName(projectId, String(d.name));
          const docId = extractDocIdFromResourceName(String(d.name));
          const decoded = d.fields ? decodeFirestoreFields(d.fields) : {};
          if (pathCheck.segments[0] === 'estimates' && pathCheck.segments.length === 1) {
            if (!canReadEstimateHeader(decoded, actor)) continue;
          }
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

      return jsonResponse({ success: true, docs: docsOut, ...(trackEstimatePage ? { nextEstimatePageCursor } : {}) }, 200, corsHeaders);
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
      for (const op of ops) {
        const authz = await authorizeWriteOp(op, actor, projectId, adminToken, txId);
        if (!authz.ok) {
          return jsonResponse({ success: false, code: authz.code, error: authz.error }, authz.status, corsHeaders);
        }
        op.path = authz.normalizedPath;
      }

      const writes = ops.map((op) => buildCommitWriteObject(projectId, op));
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
      return jsonResponse({ success: true, writeResults: commitJson?.writeResults || [] }, 200, corsHeaders);
    }

    return jsonResponse(
      { success: false, code: 'invalid-argument', error: `Acción Cloud DB no soportada: ${action}` },
      400,
      corsHeaders
    );
  } catch (err: any) {
    return jsonResponse(
      {
        success: false,
        code: 'internal',
        error: err?.message || 'Error interno en Cloud DB BFF.',
      },
      500,
      corsHeaders
    );
  }
};
