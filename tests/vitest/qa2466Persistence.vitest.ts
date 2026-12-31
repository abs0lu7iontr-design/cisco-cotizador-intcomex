import { afterEach, expect, it, vi } from 'vitest';
import { idbSet, STORES } from '../../src/core/storage/indexedDbStorage';
import { enqueueOfflineAction } from '../../src/core/storage/offlineSyncQueue';
import { persistProcessedEstimateHistory } from '../../src/core/storePersistence';
import type { ProcessedEstimateResult } from '../../src/core/types';
import { getActiveFirebaseConfig, saveActiveFirebaseConfig } from '../../src/modules/cloud/firebaseConfig';
import { getPipelineDeals, savePipelineDeal, syncPipelineWithCloud } from '../../src/modules/pipeline/pipelineStorage';

vi.mock('../../src/core/storage/sqliteStorageEngine', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/core/storage/sqliteStorageEngine')>(),
  sqliteSet: async () => false,
  sqliteGetAll: async () => [],
}));

afterEach(() => vi.unstubAllGlobals());

it('la cola exige almacenamiento persistente y un fallo no borra el pendiente previo', async () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index],
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  const previous = await enqueueOfflineAction('save_forecast_record', { id: 'qa' }, { entityKey: 'forecast:qa' });
  const key = `idb_fallback_offline_queue_${previous}`;
  expect(data.has(key)).toBe(true);
  await expect(enqueueOfflineAction('save_forecast_record', { id: 'qa', note: 'x'.repeat(26_000) },
    { entityKey: 'forecast:qa' })).rejects.toThrow(/almacenamiento/);
  expect(data.has(key)).toBe(true);
  expect(await idbSet(STORES.KEYVAL, 'qa-large', 'x'.repeat(26_000), { requireDurable: true })).toBe(false);
});

it('envía el ID ausente y la versión al puente y propaga la respuesta fallida', async () => {
  const save = vi.fn(async (_payload: string) => ({ success: false, error: 'Disco no disponible' }));
  vi.stubGlobal('window', { pywebview: { api: { save_processed_estimate: save } } });
  const estimate = {
    headerInfo: { estimateId: '', companyName: 'Partner QA', customerName: 'Cliente QA' },
    items: [], originalProductTotal: 100, calculatedProductTotal: 120,
  } as unknown as ProcessedEstimateResult;
  await expect(persistProcessedEstimateHistory(estimate, 'recalculo.xlsx', null, 'v3')).rejects.toThrow('Disco no disponible');
  expect(JSON.parse(save.mock.calls[0][0])).toMatchObject({ estimate_id_cisco: 'N/A', version_tag: 'v3', version_number: 3 });
});

it('Pipeline informa el rechazo parcial y el siguiente intento sube solo lo pendiente', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return storage.size; },
    key: (index: number) => [...storage.keys()][index],
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const oldConfig = getActiveFirebaseConfig();
  saveActiveFirebaseConfig({ projectId: 'qa-pipeline-partial', apiKey: 'qa-test' });
  const remote = new Map<string, Record<string, unknown>>();
  const uploaded: string[] = [];
  let rejectOne = true;
  let reconciling = false;
  const unavailable = () => Response.json({ success: false, code: 'unavailable', error: 'Transporte temporalmente no disponible' }, { status: 503 });
  try {
    const [example] = await getPipelineDeals();
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const rpc = JSON.parse(String(init.body));
      if (rpc.action === 'query_docs') return Response.json({ success: true, docs: [...remote].map(([id, data]) => ({ id, path: `cisco_pipeline_deals/${id}`, data })) });
      if (rpc.action === 'set_doc') {
        const id = rpc.path.split('/').at(-1);
        if (rejectOne && (!reconciling || id === 'qa-no')) return unavailable();
        remote.set(id, rpc.data);
        uploaded.push(id);
        return Response.json({ success: true });
      }
      if (rpc.action === 'commit_ops') {
        if (rejectOne && rpc.ops.some((op: { path: string }) => op.path.endsWith('/qa-no'))) return unavailable();
        for (const op of rpc.ops) {
          const id = op.path.split('/').at(-1);
          remote.set(id, op.data);
          uploaded.push(id);
        }
        return Response.json({ success: true });
      }
      throw new Error(`Operación inesperada ${rpc.action}`);
    });
    await savePipelineDeal({ ...example, id: 'qa-yes', isSeed: false });
    await savePipelineDeal({ ...example, id: 'qa-no', isSeed: false });
    // La consulta ya trae una copia remota, por lo que se prueba la reconciliación de una colección existente.
    remote.set('qa-remote', { ...example, id: 'qa-remote' });
    reconciling = true;
    const first = await syncPipelineWithCloud(true);
    expect(first).toMatchObject({ uploadedCount: 1, failedCount: 1 });
    expect(uploaded).toEqual(['qa-yes']);
    rejectOne = false;
    const retry = await syncPipelineWithCloud(true);
    expect(retry).toMatchObject({ uploadedCount: 1, failedCount: 0 });
    expect(uploaded.sort()).toEqual(['qa-no', 'qa-yes']);
    remote.delete('qa-yes');
    expect(await syncPipelineWithCloud(true)).toMatchObject({ uploadedCount: 0, failedCount: 0 });
    expect((await getPipelineDeals()).some(({ id }) => id === 'qa-yes')).toBe(false);
  } finally {
    saveActiveFirebaseConfig(oldConfig);
  }
});
