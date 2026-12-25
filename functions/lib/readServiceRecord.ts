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

export async function readServiceRecord(env: EdgeEnv, path: string): Promise<Record<string, any> | null> {
  const normalized = normalizeSafeFirestorePath(path, 'document');
  if (!normalized.ok) return null;
  const token = await getFirebaseAdminAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!token) return null;
  const project = encodeURIComponent(resolveFirebaseProjectId(env));
  const encoded = normalized.segments.map(encodeURIComponent).join('/');
  const response = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${encoded}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const data = await response.json() as { fields?: Record<string, any> };
  return data.fields ? decodeFirestoreFields(data.fields) : null;
}

/** Updates only the specified fields of a Firestore document using Server Service Account credentials. */
export async function patchServiceRecord(
  env: EdgeEnv,
  path: string,
  fields: Record<string, unknown>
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
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${encoded}?${maskQuery}`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: encodeFirestoreFields(fields) }),
      signal: AbortSignal.timeout(8000),
    }
  ).catch(() => null);
  return Boolean(response?.ok);
}
