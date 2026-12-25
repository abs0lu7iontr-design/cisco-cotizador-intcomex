import { afterEach, expect, it, vi } from 'vitest';
import { onRequestPost } from '../../functions/api/cloud-db';
import { collection, createEdgeFirestore, getDocs, limit, orderBy, query } from '../../src/modules/cloud/edgeFirestoreClient';

vi.mock('../../functions/lib/edgeAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../functions/lib/edgeAuth')>(),
  verifyEdgeSessionToken: async () => ({ valid: true, username: 'qa-pm', role: 'standard' }),
  getFirebaseAdminAccessToken: async () => 'qa-token',
}));

afterEach(() => vi.unstubAllGlobals());

it('continúa desde el último registro leído aunque la página no tenga cotizaciones visibles', async () => {
  const projectId = 'qa-estimate-pages';
  const timestamp = { timestampValue: '2026-12-17T10:00:00.000007Z' };
  const root = `projects/${projectId}/databases/(default)/documents/estimates`;
  const row = (id: string, restricted: boolean) => ({ document: {
    name: `${root}/${id}`,
    fields: { createdAt: timestamp, isRestricted: { booleanValue: restricted },
      creator: { mapValue: { fields: { username: { stringValue: restricted ? 'other' : 'qa-pm' } } } } },
  } });
  const requestsToFirestore: Record<string, unknown>[] = [];
  const incoming = { FIREBASE_PROJECT_ID: projectId, EDGE_SESSION_SECRET: 'qa-estimate-pagination-local-test-key' };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('firestore.googleapis.com')) {
      const { structuredQuery } = JSON.parse(String(init.body));
      requestsToFirestore.push(structuredQuery);
      return Response.json(structuredQuery.startAt
        ? [row('a_visible', false)]
        : [row('z_hidden', true), row('b_hidden', true)]);
    }
    const request = new Request(new URL(url, 'https://qa.example.test'), init);
    return onRequestPost({ request, env: incoming } as Parameters<typeof onRequestPost>[0]);
  });

  const firestore = createEdgeFirestore(projectId);
  const history = query(collection(firestore, 'estimates'), orderBy('createdAt', 'desc'), limit(2));
  const first = await getDocs(history, { estimatePage: {} });
  expect(first.empty).toBe(true);
  expect(first.nextEstimatePageCursor).toEqual(expect.any(String));
  const next = await getDocs(history, { estimatePage: { cursor: first.nextEstimatePageCursor! } });
  expect(next.docs.map((doc) => doc.id)).toEqual(['a_visible']);
  expect(next.nextEstimatePageCursor).toBeNull();
  expect(requestsToFirestore[1].startAt).toEqual({ before: false, values: [timestamp, { referenceValue: `${root}/b_hidden` }] });
  expect(requestsToFirestore[1].orderBy).toEqual([
    { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
    { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
  ]);
  await expect(getDocs(history, { estimatePage: { cursor: 'invalid' } })).rejects.toMatchObject({ code: 'invalid-argument' });
});
