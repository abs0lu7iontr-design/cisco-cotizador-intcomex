import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { Bytes, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getFirestore, setDoc } from 'firebase/firestore';
import { packEstimateDetail } from '../src/modules/cloud/estimateDetailBlocks';
import {
  deleteMutableEstimateBlocks, estimateRevision, readFirestoreEstimateBlocks, writeFirestoreEstimateBlocks,
} from '../src/modules/cloud/firestoreEstimateBlocks';
import type { CloudEstimateItem } from '../src/modules/cloud/types';
import { loadEstimateVersionDetail } from '../src/modules/cloud/firestoreService';

const projectId = 'demo-cisco-phase2';
const apps = ['phase2-a', 'phase2-b'].map((name) => initializeApp({ projectId, apiKey: 'fake-api-key' }, name));
try {
  const [a, b] = await Promise.all(apps.map(async (app) => {
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    const { user } = await signInAnonymously(auth);
    return { db, uid: user.uid };
  }));
  const id = `est_integration_${Date.now()}`;
  const root = doc(a.db, 'estimates', id);
  const rootB = doc(b.db, 'estimates', id);
  const detail = {
    items: Array.from({ length: 2501 }, (_, i) => ({
      rowIdx: i + 19, lineNumber: `1.0.${i + 1}`, partNumber: 'C9200L-24P-4G-E',
      description: 'á'.repeat(120), qty: 2, precioVentaExtendido: 1126.32,
    }) as CloudEstimateItem),
    customOverrideMap: { 19: 'equipo' as const, 20: 'intangible' as const },
    fastTrackPromoMap: { 20: 33.33 },
  };
  const base = {
    estimateId: 'QA-PHASE2', creator: { username: a.uid }, isRestricted: false,
    allowedUsers: [b.uid], accessRequests: [], createdAt: '2026-12-08T00:00:00Z',
  };
  // Simulate a disconnect with a staging header and only the first immutable block.
  await setDoc(root, { ...base, detailStaging: true, lastOperationId: 'op-one' });
  const staged = await packEstimateDetail(detail, JSON.stringify(['op-one', 'v1']));
  assert.ok(staged.blocks.length > 1);
  await setDoc(doc(root, 'detail_blocks', `${staged.manifest.generation}_0`), {
    versionTag: 'v1', generation: staged.manifest.generation, index: 0, payload: Bytes.fromUint8Array(staged.blocks[0]),
  });
  assert.equal((await getDocFromServer(doc(rootB, 'versions', 'v1'))).exists(), false);
  const version = { tag: 'v1', detail, metadata: { versionNumber: 1, versionTag: 'v1' } };
  const rootData = { ...base, activeVersionTag: 'v1', activeVersion: 1, lastOperationId: 'op-one' };
  const upload = { root, rootData, version, operationId: 'op-one', expected: estimateRevision() };
  await writeFirestoreEstimateBlocks(upload);
  await writeFirestoreEstimateBlocks(upload);
  await writeFirestoreEstimateBlocks(upload);
  const header = (await getDocFromServer(rootB)).data()!;
  assert.equal(header.detailStaging, false);
  assert.equal(header.itemsCount, 2501);
  assert.deepEqual(await readFirestoreEstimateBlocks(rootB, 'v1', header.detailManifest), detail);
  const loaded = await loadEstimateVersionDetail(id, 'v1', b.db);
  assert.deepEqual(loaded.data?.items, detail.items);
  const change = async (target: typeof root, op: string) => writeFirestoreEstimateBlocks({
    root: target, rootData: { ...rootData, activeVersion: 2, activeVersionTag: 'v2', lastOperationId: op },
    version: { ...version, tag: 'v2', metadata: { versionNumber: 2, versionTag: 'v2' } },
    operationId: op, expected: estimateRevision(header),
  });
  const race = await Promise.allSettled([change(root, 'op-two'), change(rootB, 'op-three')]);
  assert.equal(race.filter((result) => result.status === 'fulfilled').length, 1);
  const active = (await getDocFromServer(rootB)).data()!;
  assert.equal(active.activeVersionTag, 'v2');
  assert.deepEqual(await readFirestoreEstimateBlocks(rootB, 'v2', active.detailManifest), detail);
  await writeFirestoreEstimateBlocks({
    root, rootData: active, operationId: 'backup-original', expected: estimateRevision(active), publish: false,
    version: { tag: 'v0_RAW', detail, metadata: { versionNumber: 0, versionTag: 'v0_RAW', totalAmount: 1126.32 } },
  });
  const original = (await getDocFromServer(doc(rootB, 'versions', 'v0_RAW'))).data()!;
  assert.deepEqual(await readFirestoreEstimateBlocks(rootB, 'v0_RAW', original.detailManifest), detail);
  assert.equal((await getDocFromServer(rootB)).data()?.activeVersionTag, 'v2');
  await assert.rejects(deleteDoc(doc(root, 'versions', 'v0_RAW')), /permission/i);
  await assert.rejects(setDoc(root, { items: [{ partNumber: 'LEGACY' }], lastOperationId: 'old-app' }, { merge: true }), /permission/i);
  await deleteDoc(doc(root, 'versions', 'v1'));
  await deleteDoc(doc(root, 'versions', 'v2'));
  await deleteMutableEstimateBlocks(root);
  console.log('Firestore emulado: interrupción, reintentos, dos clientes, concurrencia, lectura, compatibilidad y borrado.');
} finally {
  await Promise.all(apps.map((app) => deleteApp(app)));
}
