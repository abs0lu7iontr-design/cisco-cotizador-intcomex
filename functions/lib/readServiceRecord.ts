import { getFirebaseAdminAccessToken, resolveFirebaseProjectId, type EdgeEnv } from './edgeAuth';
import { decodeFirestoreFields, encodeFirestoreFields, normalizeSafeFirestorePath } from './firestoreRest';

export async function createServiceRecord(env: EdgeEnv, collection: string, id: string, data: Record<string, unknown>): Promise<'created' | 'exists' | 'unavailable'> {
  const token = await getFirebaseAdminAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!token) return 'unavailable';
  const project = encodeURIComponent(resolveFirebaseProjectId(env));
  const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${encodeURIComponent(collection)}?documentId=${encodeURIComponent(id)}`;
  const response = await fetch(url, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  return response?.ok ? 'created' : response?.status === 409 ? 'exists' : 'unavailable';
}

export type ServiceRecordReadResult =
  | { status: 'ok'; data: Record<string, any> }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export async function readServiceRecordDetailed(env: EdgeEnv, path: string): Promise<ServiceRecordReadResult> {
  const normalized = normalizeSafeFirestorePath(path, 'document');
  if (!normalized.ok) return { status: 'not_found' };
  const token = await getFirebaseAdminAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!token) return { status: 'unavailable' };
  const project = encodeURIComponent(resolveFirebaseProjectId(env));
  const encoded = normalized.segments.map(encodeURIComponent).join('/');
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${encoded}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response) return { status: 'unavailable' };
  if (response.status === 404) return { status: 'not_found' };
  if (!response.ok) return { status: 'unavailable' };
  const data = await response.json().catch(() => null) as { fields?: Record<string, any> } | null;
  if (!data?.fields) return { status: 'not_found' };
  return { status: 'ok', data: decodeFirestoreFields(data.fields) };
}

export async function readServiceRecord(env: EdgeEnv, path: string): Promise<Record<string, any> | null> {
  const result = await readServiceRecordDetailed(env, path);
  return result.status === 'ok' ? result.data : null;
}

/** Updates only the specified fields of an existing Firestore document using Server Service Account credentials. */
export async function patchServiceRecord(
  env: EdgeEnv,
  path: string,
  fields: Record<string, unknown>,
  options?: { requireExists?: boolean }
): Promise<boolean> {
  const normalized = normalizeSafeFirestorePath(path, 'document');
  if (!normalized.ok) return false;
  const fieldNames = Object.keys(fields);
  if (fieldNames.length === 0) return true;
  const token = await getFirebaseAdminAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!token) return false;
  const project = encodeURIComponent(resolveFirebaseProjectId(env));
  const encoded = normalized.segments.map(encodeURIComponent).join('/');
  const maskQuery = fieldNames
    .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
    .join('&');
  const requireExists = options?.requireExists !== false;
  const existsParam = requireExists ? '&currentDocument.exists=true' : '';
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${encoded}?${maskQuery}${existsParam}`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: encodeFirestoreFields(fields) }),
      signal: AbortSignal.timeout(8000),
    }
  ).catch(() => null);
  return Boolean(response?.ok);
}
