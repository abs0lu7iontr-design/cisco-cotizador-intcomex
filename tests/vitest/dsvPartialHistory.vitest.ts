import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setManualOfflineMode } from '../../src/core/storage/offlineModeManager';
import { enqueueOfflineAction, flushOfflineQueue, getPendingOfflineActions } from '../../src/core/storage/offlineSyncQueue';
import { getActiveFirebaseConfig, saveActiveFirebaseConfig } from '../../src/modules/cloud/firebaseConfig';
import { deleteCloudDsv, getCloudDsvs, getLocalDsvCache, saveDsvToCloud, saveLocalDsvCache } from '../../src/modules/cloud/firestoreService';
import type { CloudDsvRecord } from '../../src/modules/cloud/types';
import { syncBoOrderFromDsvRecord } from '../../src/modules/bo/boTrackingService';

let previousConfig: ReturnType<typeof getActiveFirebaseConfig>;
const drafts = new Map<string, Omit<CloudDsvRecord, 'id'>>();
const remoteWrites: string[] = [];

beforeEach(() => {
  drafts.clear();
  remoteWrites.length = 0;
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  previousConfig = getActiveFirebaseConfig();
  saveActiveFirebaseConfig({ projectId: `qa-dsv-${crypto.randomUUID()}`, apiKey: 'qa-test' });
  setManualOfflineMode(true);
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const rpc = JSON.parse(String(init.body));
    const id = rpc.path?.split('/').at(-1);
    if (rpc.path?.startsWith('bo_order_tracking/')) return Response.json({ success: true });
    if (rpc.action === 'get_doc') return Response.json({ success: true, exists: drafts.has(id), data: drafts.get(id) });
    if (rpc.action === 'query_docs') return Response.json({ success: true, docs: [...drafts].map(([id, data]) => ({ id, path: `dsv_records/${id}`, data })) });
    if (rpc.action === 'set_doc') {
      remoteWrites.push(id);
      drafts.set(id, rpc.data);
      return Response.json({ success: true });
    }
    if (rpc.action === 'delete_doc') {
      drafts.delete(id);
      return Response.json({ success: true });
    }
    throw new Error(`Operación inesperada ${rpc.action}`);
  });
});

afterEach(() => {
  setManualOfflineMode(false);
  saveActiveFirebaseConfig(previousConfig);
  vi.unstubAllGlobals();
});

function purchase(poNumber: string, total: number, soNumber = 'SO-PENDING'): Omit<CloudDsvRecord, 'id'> {
  return {
    dealId: '99141001', soNumber, poNumber, partnerId: 'XCL000001', resellerName: 'Partner QA',
    endCustomerName: 'Cliente QA', endCustomerAddress: 'Chile', originalFileName: 'parcial.xlsx',
    createdAt: new Date().toISOString(), creator: { username: 'qa', fullName: 'QA', role: 'admin' },
    financialSummary: { totalReportedNetPrice: total, totalItems: 1, discardedZeroItems: 0 },
    items: [], overrides: {},
  };
}

it('conserva dos OC parciales del mismo Deal y promueve solamente la OC que recibe una SO', async () => {
  const first = await saveDsvToCloud(purchase('300001', 58));
  const second = await saveDsvToCloud(purchase('300002', 116));
  expect(first.id).toBeTruthy();
  expect(second.id).not.toBe(first.id);
  const bo1 = await syncBoOrderFromDsvRecord({ sourceDsvId: first.id, dealId: '99141001', poNumber: '300001' });
  const bo2 = await syncBoOrderFromDsvRecord({ sourceDsvId: second.id, dealId: '99141001', poNumber: '300002' });
  expect(bo1.record?.id).toBeTruthy();
  expect(bo2.record?.id).not.toBe(bo1.record?.id);

  const confirmed = await saveDsvToCloud(purchase('300001', 59, '210827193'));
  expect(confirmed.id).toBe(first.id);
  expect((await getPendingOfflineActions()).filter(({ action }) => action === 'save_dsv_record')).toHaveLength(2);
  setManualOfflineMode(false);
  expect(await flushOfflineQueue({ hasUserConsent: true })).toMatchObject({ failedCount: 0, remainingCount: 0 });
  expect(drafts.get(first.id!)).toMatchObject({ soNumber: '210827193', poNumber: '300001', financialSummary: { totalReportedNetPrice: 59 } });
  expect(drafts.get(second.id!)).toMatchObject({ soNumber: 'SO-PENDING', poNumber: '300002', financialSummary: { totalReportedNetPrice: 116 } });
  expect((await getCloudDsvs()).data.filter(({ dealId }) => dealId === '99141001')).toHaveLength(2);
  expect((await saveDsvToCloud(purchase('300001', 35, '210827194'))).id).not.toBe(first.id);
  expect(drafts.get(first.id!)?.soNumber).toBe('210827193');
});

it('elimina un pendiente nuevo y uno legado sin resucitarlos tras sincronizar', async () => {
  const gone = await saveDsvToCloud(purchase('300003', 52));
  const kept = await saveDsvToCloud(purchase('300004', 71));
  const old = purchase('300005', 80);
  const legacy = { ...old, id: 'cloud-dsv-legacy-qa' };
  saveLocalDsvCache([legacy, ...getLocalDsvCache()]);
  await enqueueOfflineAction('save_dsv_record', old, { entityKey: 'dsv:99141001:SO-PENDING' });
  expect((await deleteCloudDsv(legacy.id)).success).toBe(true);
  expect((await deleteCloudDsv(gone.id!)).success).toBe(true);
  // Simula un envío legado que sobrevivió a la limpieza en otro proceso.
  await enqueueOfflineAction('save_dsv_record', old, { entityKey: 'dsv:99141001:SO-PENDING' });
  setManualOfflineMode(false);
  expect(await flushOfflineQueue({ hasUserConsent: true })).toMatchObject({ failedCount: 0, remainingCount: 0 });
  expect(remoteWrites).toEqual([kept.id]);
  expect((await getCloudDsvs()).data.filter(({ dealId }) => dealId === old.dealId).map(({ id }) => id)).toEqual([kept.id]);
});
