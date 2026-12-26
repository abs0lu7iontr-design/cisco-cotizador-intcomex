import {
  Bytes, collection, doc, getDocFromServer, getDocsFromServer, runTransaction, writeBatch,
  type DocumentData, type DocumentReference,
} from './edgeFirestoreClient';
import {
  ESTIMATE_BLOCK_MAX_BYTES, estimateDocumentBytes, packEstimateDetail, unpackEstimateDetail,
  validEstimateManifest, type EstimateDetail, type EstimateDetailManifest,
} from './estimateDetailBlocks';

export type CompatDocRef =
  | DocumentReference
  | { readonly id: string; readonly path: string; readonly firestore: any };

type Revision = { operationId: string | null; version: number | null };
export const estimateRevision = (data?: DocumentData): Revision => ({
  operationId: typeof data?.lastOperationId === 'string' ? data.lastOperationId : null,
  version: typeof data?.activeVersion === 'number' ? data.activeVersion : null,
});
const sameRevision = (left: Revision, right: Revision) =>
  left.operationId === right.operationId && left.version === right.version;
const isOriginal = (tag: string) => tag === 'v0' || tag === 'v0_RAW';

function blockRef(root: CompatDocRef, generation: string, index: number) {
  return doc(root as DocumentReference, 'detail_blocks', `${generation}_${index}`);
}

export async function readFirestoreEstimateBlocks(
  root: CompatDocRef,
  version: string,
  manifest: EstimateDetailManifest
): Promise<EstimateDetail> {
  if (!validEstimateManifest(manifest)) throw new Error('Manifiesto de cotización no compatible.');
  const blocks: (Uint8Array<ArrayBuffer> | null)[] = [];
  for (let start = 0; start < manifest.blocks; start += 8) {
    const indexes = Array.from(
      { length: Math.min(8, manifest.blocks - start) }, (_, i) => start + i
    );
    blocks.push(...await Promise.all(indexes.map(async (i) => {
      const snap = await getDocFromServer(blockRef(root, manifest.generation, i));
      const data = snap.data();
      return data?.versionTag === version && data.generation === manifest.generation &&
        data.index === i && data.payload instanceof Bytes
        ? Uint8Array.from(data.payload.toUint8Array())
        : null;
    })));
  }
  return unpackEstimateDetail(manifest, blocks);
}

export async function writeFirestoreEstimateBlocks(options: {
  root: CompatDocRef;
  rootData: DocumentData;
  version: { tag: string; metadata: DocumentData; detail: EstimateDetail };
  original?: { metadata: DocumentData; detail: EstimateDetail };
  operationId: string;
  expected: Revision;
  publish?: boolean;
}): Promise<void> {
  const { root: rawRoot, rootData, version, original, operationId, expected, publish = true } = options;
  const root = rawRoot as DocumentReference;
  const db = root.firestore;
  const versionRef = doc(root, 'versions', version.tag);
  const v0Ref = doc(root, 'versions', 'v0_RAW');
  const oldV0Ref = doc(root, 'versions', 'v0');
  const packed = await packEstimateDetail(version.detail, JSON.stringify([operationId, version.tag]));
  const raw = original
    ? await packEstimateDetail(original.detail, JSON.stringify([operationId, 'v0_RAW']))
    : null;
  const manifestData = (metadata: DocumentData, manifest: EstimateDetailManifest) => ({
    ...metadata, items: [], customOverrideMap: {}, fastTrackPromoMap: {},
    itemsCount: manifest.lines, detailManifest: manifest, detailOperationId: operationId, detailHistorical: !publish,
  });
  const versionData = manifestData(version.metadata, packed.manifest);
  const originalData = raw && original ? manifestData(original.metadata, raw.manifest) : null;
  const finalRoot = {
    ...rootData, items: [], customOverrideMap: {}, fastTrackPromoMap: {},
    itemsCount: packed.manifest.lines, detailManifest: packed.manifest, detailStaging: false,
  };
  if ([finalRoot, versionData, originalData].some((data) => data && estimateDocumentBytes(data) > ESTIMATE_BLOCK_MAX_BYTES)) {
    throw new Error('La cabecera de la cotización excede el tamaño admitido. Se conserva en este PC.');
  }

  const alreadyCommitted = (data?: DocumentData) =>
    data?.detailOperationId === operationId && data?.detailManifest?.generation === packed.manifest.generation;
  const initialVersion = await getDocFromServer(versionRef);
  if (alreadyCommitted(initialVersion.data())) return;
  if (initialVersion.exists()) throw new Error('La versión ya existe. Actualiza el historial antes de guardar.');

  await runTransaction(db, async (transaction) => {
    const rootSnap = await transaction.get(root);
    if (rootSnap.exists()) {
      if (rootSnap.data().detailStaging === true) {
        const stagingOwner = rootSnap.data().lastOperationId === operationId;
        const stagedAtMs = Date.parse(String(rootSnap.data().stagingStartedAt || rootSnap.data().createdAt || ''));
        const isStaleStaging = Number.isFinite(stagedAtMs) && Date.now() - stagedAtMs > 5 * 60 * 1000;
        if (!stagingOwner && !isStaleStaging) {
          throw new Error('Otra carga de la cotización sigue pendiente.');
        }
        if (isStaleStaging && !stagingOwner) {
          transaction.set(
            root,
            { lastOperationId: operationId, stagingStartedAt: new Date().toISOString() },
            { mergeFields: ['lastOperationId', 'stagingStartedAt'] }
          );
        }
      } else if (!sameRevision(estimateRevision(rootSnap.data()), expected)) {
        throw new Error('La cotización cambió en otro cliente. Actualiza el historial antes de guardar.');
      }
    } else {
      if (!publish) throw new Error('Guarda primero la versión activa de la cotización.');
      if (!sameRevision(expected, estimateRevision())) throw new Error('La cotización de origen ya no está disponible.');
      const { creator, isRestricted, allowedUsers, accessRequests, estimateId, dealId, createdAt } = rootData;
      transaction.set(root, Object.fromEntries(Object.entries({
        creator, isRestricted, allowedUsers, accessRequests, estimateId: estimateId || 'NA',
        dealId: dealId || 'NA', createdAt, stagingStartedAt: new Date().toISOString(), detailStaging: true, lastOperationId: operationId,
      }).filter(([, value]) => value !== undefined)));
    }
  });

  async function stage(tag: string, payload: Awaited<ReturnType<typeof packEstimateDetail>>) {
    for (let start = 0; start < payload.blocks.length; start += 8) {
      const portion = payload.blocks.slice(start, start + 8);
      const refs = portion.map((_, i) => blockRef(root, payload.manifest.generation, start + i));
      const previous = await Promise.all(refs.map(getDocFromServer));
      const batch = writeBatch(db);
      let writes = 0;
      previous.forEach((snap, i) => {
        if (snap.exists()) return;
        batch.set(refs[i], {
          versionTag: tag, generation: payload.manifest.generation, index: start + i,
          payload: Bytes.fromUint8Array(portion[i]),
        });
        writes++;
      });
      if (writes) {
        try {
          await batch.commit();
        } catch (error) {
          // A concurrent retry may have staged exactly these immutable documents.
          if (!(await Promise.all(refs.map(getDocFromServer))).every((snap) => snap.exists())) throw error;
        }
      }
    }
    await readFirestoreEstimateBlocks(root, tag, payload.manifest);
  }

  await stage(version.tag, packed);
  let stageOriginal = Boolean(raw && !(await getDocFromServer(v0Ref)).exists() && !(await getDocFromServer(oldV0Ref)).exists());
  if (stageOriginal && raw) {
    try {
      await stage('v0_RAW', raw);
    } catch (stageV0Err: any) {
      const msg = String(stageV0Err?.code || stageV0Err?.message || '');
      if (/permission-denied|insufficient permissions/i.test(msg)) {
        // Non-owner collaborator on legacy estimate without v0_RAW: skip creating v0_RAW so version save proceeds
        stageOriginal = false;
      } else {
        throw stageV0Err;
      }
    }
  }
  const commitVersionTx = async (includeOriginal: boolean) => {
    await runTransaction(db, async (transaction) => {
      const rootSnap = await transaction.get(root);
      const current = await transaction.get(versionRef);
      const v0 = isOriginal(version.tag) || (includeOriginal && raw) ? await transaction.get(v0Ref) : null;
      const legacy = isOriginal(version.tag) || (includeOriginal && raw) ? await transaction.get(oldV0Ref) : null;
      if (alreadyCommitted(current.data())) return;
      if (current.exists() || (isOriginal(version.tag) && (v0?.exists() || legacy?.exists()))) {
        throw new Error('La versión ya existe. Actualiza el historial antes de guardar.');
      }
      const rootBefore = rootSnap.data();
      const stagedAtMs = Date.parse(String(rootBefore?.stagingStartedAt || rootBefore?.createdAt || ''));
      const isStaleStaging = Number.isFinite(stagedAtMs) && Date.now() - stagedAtMs > 5 * 60 * 1000;
      const ownsStage =
        rootBefore?.detailStaging === true &&
        (rootBefore?.lastOperationId === operationId || isStaleStaging);
      if (rootBefore?.lifecycleState === 'PENDING_DELETE' || rootBefore?.lifecycleState === 'ARCHIVED') {
        throw new Error('La cotización está archivada o pendiente de eliminación.');
      }
      if (!rootBefore || (!ownsStage && !sameRevision(estimateRevision(rootBefore), expected))) {
        throw new Error('La cotización cambió en otro cliente. Actualiza el historial antes de guardar.');
      }
      transaction.set(versionRef, versionData);
      if (includeOriginal && originalData && !v0?.exists() && !legacy?.exists()) transaction.set(v0Ref, originalData);
      if (publish) transaction.set(root, finalRoot, { mergeFields: Object.keys(finalRoot) });
    });
  };
  try {
    await commitVersionTx(stageOriginal);
  } catch (txErr: any) {
    const msg = String(txErr?.code || txErr?.message || '');
    if (stageOriginal && /permission-denied|insufficient permissions/i.test(msg)) {
      await commitVersionTx(false);
    } else {
      throw txErr;
    }
  }
}

export async function deleteMutableEstimateBlocks(rawRoot: CompatDocRef): Promise<void> {
  const root = rawRoot as DocumentReference;
  const listed = await getDocsFromServer(collection(root, 'detail_blocks'));
  const hasOriginal = (await Promise.all(['v0_RAW', 'v0'].map((tag) =>
    getDocFromServer(doc(root, 'versions', tag))
  ))).some((snapshot) => snapshot.exists());
  const mutable = listed.docs.filter((entry) => !hasOriginal || !isOriginal(entry.data().versionTag));
  // Rules read the corresponding version, so keep each request under the rule access budget.
  for (let start = 0; start < mutable.length; start += 8) {
    const batch = writeBatch(root.firestore);
    for (const entry of mutable.slice(start, start + 8)) batch.delete(entry.ref);
    await batch.commit();
  }
}
