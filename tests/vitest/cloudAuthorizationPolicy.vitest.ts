import { afterEach, expect, it, vi } from 'vitest';
import { onRequestPost } from '../../functions/api/cloud-db';
import { decodeFirestoreFields, encodeFirestoreFields } from '../../functions/lib/firestoreRest';
import { readBoundedJson } from '../../functions/lib/edgeAuth';

vi.mock('../../functions/lib/edgeAuth', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../functions/lib/edgeAuth')>(),
  verifyEdgeSessionToken: async (request: Request) => ({
    valid: true, username: request.headers.get('X-QA-User'), role: request.headers.get('X-QA-User') === 'qa-admin' ? 'admin' : 'pm',
  }),
  getFirebaseAdminAccessToken: async () => 'qa-service',
  checkEdgeRateLimit: async () => ({ allowed: true }),
}));

afterEach(() => vi.unstubAllGlobals());

function setupFirestore() {
  const writes: Array<Record<string, any>> = [];
  const records = new Map<string, Record<string, unknown>>([
    ['estimates/e1', { creator: { username: 'owner' }, isRestricted: true, allowedUsers: ['collaborator'] }],
    ['estimates/e1/versions/v0_RAW', { versionTag: 'v0_RAW', items: [] }],
    ['estimates/e2', { creator: { username: 'owner' }, isRestricted: false }],
    ['dsv_records/d1', { creator: { username: 'owner' }, allowedUsers: ['collaborator'] }],
    ['bo_order_tracking/b1', { governanceOwner: 'owner', governanceReaders: ['collaborator'] }],
    ['cisco_pipeline_deals/p1', { pmResponsable: 'collaborator' }],
    ['cisco_forecast_records/f1', { governanceOwner: 'owner' }],
  ]);
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    if (address.endsWith('documents:commit')) {
      for (const write of JSON.parse(String(init?.body)).writes) {
        writes.push(write);
        if (write.update?.name) records.set(write.update.name.split('/documents/')[1], decodeFirestoreFields(write.update.fields));
      }
      return Response.json({ writeResults: [] });
    }
    const path = new URL(address).pathname.split('/documents/')[1];
    const record = records.get(path);
    return record
      ? Response.json({ name: path, fields: encodeFirestoreFields(record), updateTime: '2026-12-24T00:00:00Z' })
      : new Response(null, { status: 404 });
  });
  const dispatch = (username: string, body: Record<string, unknown>) => onRequestPost({
    request: new Request('https://qa.example.test/api/cloud-db', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-QA-User': username },
      body: JSON.stringify(body),
    }),
    env: { FIREBASE_PROJECT_ID: 'qa' },
  } as Parameters<typeof onRequestPost>[0]);
  return { writes, dispatch };
}

it('permite al colaborador leer el detalle autorizado y publicar una revisión comercial', async () => {
  const { dispatch, writes } = setupFirestore();
  expect((await dispatch('collaborator', { action: 'get_doc', path: 'estimates/e1/versions/v0_RAW' })).status).toBe(200);
  expect((await dispatch('collaborator', {
    action: 'commit_ops', ops: [
      { type: 'set', path: 'estimates/e1', merge: true, data: { activeVersion: 1 } },
      { type: 'set', path: 'estimates/e1/versions/v1', data: { versionTag: 'v1', items: [] } },
    ],
  })).status).toBe(200);
  expect(writes).toHaveLength(2);
  expect(writes[1].currentDocument).toEqual({ exists: false });
});

it('mantiene un marcador remoto y bloquea la restauración por una escritura pendiente', async () => {
  const { dispatch, writes } = setupFirestore();
  for (const path of ['cisco_pipeline_deals/p1', 'cisco_forecast_records/f1']) {
    expect((await dispatch('owner', { action: 'delete_doc', path })).status).toBe(403);
    expect((await dispatch('qa-admin', { action: 'delete_doc', path })).status).toBe(200);
    expect(writes.at(-1)?.update.fields).toEqual({ commercialDeletedAt: { stringValue: expect.any(String) } });
    expect(await (await dispatch('qa-admin', { action: 'get_doc', path })).json()).toMatchObject({ exists: false });
    expect((await dispatch('owner', { action: 'set_doc', path, merge: true, data: { id: 'old' } })).status).toBe(409);
  }
});

it('conserva la privacidad y la versión original cuando se edita el historial', async () => {
  const { dispatch, writes } = setupFirestore();
  expect((await dispatch('owner', { action: 'set_doc', path: 'estimates/e1/versions/v0_RAW', data: { versionTag: 'v0_RAW' } })).status).toBe(403);
  expect((await dispatch('collaborator', { action: 'update_doc', path: 'estimates/e1', data: { allowedUsers: [] } })).status).toBe(403);
  expect((await dispatch('other', { action: 'get_doc', path: 'estimates/e1/versions/v0_RAW' })).status).toBe(403);
  expect(writes).toHaveLength(0);
});

it('admite JSON UTF-8 dentro del presupuesto y detiene una lectura que lo excede', async () => {
  const request = (text: string) => new Request('https://qa.example.test', { method: 'POST', body: text });
  expect(await readBoundedJson(request('{"nombre":"Ñ"}'), 16)).toEqual({ ok: true, data: { nombre: 'Ñ' } });
  expect(await readBoundedJson(request('{"nombre":"Ñ"}'), 12)).toMatchObject({ ok: false, status: 413 });
});

it('aísla carteras, protege registros sin responsable y asigna los nuevos al actor autenticado', async () => {
  const { dispatch, writes } = setupFirestore();
  for (const path of ['estimates/e2', 'dsv_records/d1', 'bo_order_tracking/b1', 'cisco_pipeline_deals/p1', 'cisco_forecast_records/f1']) {
    expect((await dispatch('other', { action: 'get_doc', path })).status).toBe(403);
  }
  expect((await dispatch('collaborator', { action: 'get_doc', path: 'bo_order_tracking/b1' })).status).toBe(200);
  expect((await dispatch('collaborator', { action: 'update_doc', path: 'bo_order_tracking/b1', data: { archived: true } })).status).toBe(403);
  expect((await dispatch('owner', { action: 'update_doc', path: 'bo_order_tracking/b1', data: { governanceReaders: ['other'] } })).status).toBe(403);
  expect((await dispatch('owner', { action: 'set_doc', path: 'cisco_forecast_records/f2', merge: true, data: { id: 'f2' } })).status).toBe(200);
  expect(writes[0].update.fields.governanceOwner.stringValue).toBe('owner');
  expect(writes[0].currentDocument).toEqual({ exists: false });
});
