// ============================================================================
// CISCO AUTOMATED v2.33.3 - ONLINE SAVE, OFFLINE QUEUE HYGIENE & v0 GUARD TESTS
// ============================================================================

import assert from 'node:assert/strict';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

import {
  saveEstimateToCloud,
  saveOriginalV0Estimate,
  saveDsvToCloud,
  putLocalEstimateVersionDetail,
  getLocalEstimateVersionDetail,
  hydrateEstimateVersionsVaultFromIdb,
  hasActiveCloudUploads,
  isPermissionOrAuthError,
  isRetryableAuthOrCloudError,
  sanitizeEstimateRootPayloadForFirestore,
  sanitizeEstimateVersionPayloadForFirestore,
  diagnoseEstimateRulesCompatibility,
  EstimatePersistenceDriver,
} from '../src/modules/cloud/firestoreService';
import { optimizeAndMigrateLocalStorage } from '../src/core/storage/modernStorageEngine';
import {
  enqueueOfflineAction,
  getPendingOfflineActions,
  flushOfflineQueue,
  clearOfflineQueue,
  removeQueuedOfflineActionsByEntity,
} from '../src/core/storage/offlineSyncQueue';
import { checkItemConflict, resolveOfflineConflict, OfflineConflictItem } from '../src/core/storage/offlineConflictDetector';
import {
  setManualOfflineMode,
  isAppOffline,
} from '../src/core/storage/offlineModeManager';
import { CloudEstimateRecord } from '../src/modules/cloud/types';
import { getActiveFirebaseConfig, saveActiveFirebaseConfig } from '../src/modules/cloud/firebaseConfig';

function makeSampleEstimate(overrides: Partial<Omit<CloudEstimateRecord, 'id'>> = {}): Omit<CloudEstimateRecord, 'id'> {
  return {
    dealId: 'DEAL-ONLINE-900',
    estimateId: 'EST-ONLINE-900',
    partnerName: 'Partner Online',
    clientFinalName: 'Codelco',
    originalFileName: 'EST-ONLINE-900.xlsx',
    createdAt: '2026-12-01T12:00:00.000Z',
    creator: {
      username: 'mskill',
      fullName: 'Mauricio Skill',
      role: 'admin',
      email: 'mskill@intcomex.com',
    },
    financialSummary: {
      totalNetCisco: 10000,
      totalCotizadoIntcomex: 11200,
      gananciaIntcomexUsd: 1200,
      margenPct: 5.0,
      currency: 'USD',
      params: { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 },
    },
    headerInfo: {
      customerName: 'Codelco',
      companyName: 'Partner Online',
      estimateId: 'EST-ONLINE-900',
      dealId: 'DEAL-ONLINE-900',
      address: '',
      city: 'Santiago',
      country: 'Chile',
      phone: '',
      priceList: 'Global Price List',
      date: '2026-12-01',
    },
    itemsCount: 1,
    items: [
      {
        rowIdx: 19,
        lineNumber: '1.0',
        partNumber: 'C9200L-24P-4G-E',
        description: 'Catalyst 9200L',
        qty: 1,
        unitListPrice: 20000,
        discPct: 50,
        netCiscoUnit: 10000,
        transformedLeadTime: '3 semanas',
        overrideType: 'equipo',
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 700,
        costoArancel: 0,
        costoTotalUnitario: 10700,
        precioVentaUnitario: 11263.16,
        precioVentaExtendido: 11263.16,
      },
    ],
    customOverrideMap: {},
    ...overrides,
  };
}

async function runTests() {
  console.log('🧪 Iniciando Suite: Guardado Online sin contaminación de Pendientes (v2.33.3)...');

  localStorage.clear();
  setManualOfflineMode(false);
  await clearOfflineQueue();
  assert.equal(isAppOffline(), false, 'La suite debe iniciar en Modo Online');

  // 1. Online mode with unavailable Firebase must NOT enqueue into offline pendientes
  const onlineNoDbRes = await saveEstimateToCloud(makeSampleEstimate(), {
    autoIncrementIfExisting: true,
  });
  assert.equal(onlineNoDbRes.success, false, 'En Online sin Firestore listo no debe fingir subida exitosa');
  assert.equal(onlineNoDbRes.syncStatus, 'LOCAL_ONLY', 'No debe marcar PENDING_SYNC cuando está Online');
  assert.equal(
    (await getPendingOfflineActions()).length,
    0,
    'Crear/guardar un estimate en Online NO debe aumentar la cola de pendientes offline'
  );

  // 2. Background v0 auto-save on file load never pollutes offline queue even in offline mode
  setManualOfflineMode(true);
  await saveOriginalV0Estimate(
    makeSampleEstimate({
      estimateId: 'EST-BG-V0',
      dealId: 'DEAL-BG-V0',
      activeVersion: 0,
      activeVersionTag: 'v0_RAW',
      financialSummary: {
        totalNetCisco: 10000,
        totalCotizadoIntcomex: 10000,
        gananciaIntcomexUsd: 0,
        margenPct: 0,
        currency: 'USD',
        params: { internacionPct: 0, arancelPct: 0, margenPct: 0 },
      },
    }),
    { isBackgroundAutoSave: true }
  );
  assert.equal(
    (await getPendingOfflineActions()).length,
    0,
    'Auto-guardado en segundo plano de v0_RAW no debe crear pendientes fantasma'
  );

  // 3. Explicit Offline save DOES queue into pendientes (preserves real Offline Mode)
  const offlineRes = await saveEstimateToCloud(makeSampleEstimate({ estimateId: 'EST-REAL-OFF' }), {
    autoIncrementIfExisting: true,
  });
  assert.equal(offlineRes.success, true);
  assert.equal(offlineRes.syncStatus, 'PENDING_SYNC');
  const queuedWhileOffline = await getPendingOfflineActions();
  assert.equal(queuedWhileOffline.length, 1, 'Guardar explícitamente en Modo Offline debe encolar 1 pendiente');

  // 4. Online DSV save when Firebase unavailable does NOT increment pendientes
  setManualOfflineMode(false);
  const dsvOnlineNoDb = await saveDsvToCloud({
    dealId: 'DEAL-DSV-ONLINE',
    soNumber: 'SO-900',
    poNumber: 'PO-900',
    partnerId: '123',
    resellerName: 'Partner Online',
    endCustomerName: 'Codelco',
    endCustomerAddress: 'Santiago',
    originalFileName: 'dsv.xlsx',
    createdAt: '2026-12-01T12:00:00.000Z',
    creator: { username: 'mskill', fullName: 'Mauricio Skill', role: 'admin' },
    financialSummary: {
      totalReportedNetPrice: 1000,
      totalItems: 0,
      discardedZeroItems: 0,
    },
    items: [],
    overrides: {},
  });
  assert.equal(dsvOnlineNoDb.offlineQueued, false, 'DSV en Online no debe encolarse como offline');
  assert.equal((await getPendingOfflineActions()).length, 1, 'Cola offline conserva solo el ítem realmente offline');

  // 5. removeQueuedOfflineActionsByEntity cleans canonical + legacy keys cleanly
  await enqueueOfflineAction(
    'save_estimate',
    { estimateId: 'EST-LEGACY-KEY' },
    { entityKey: 'EST:EST-LEGACY-KEY', summary: 'Legacy EST key' }
  );
  assert.equal((await getPendingOfflineActions()).length, 2);

  const removed = await removeQueuedOfflineActionsByEntity([
    queuedWhileOffline[0].entityKey!,
    'EST:EST-LEGACY-KEY',
  ]);
  assert.equal(removed, 2, 'Debe limpiar ambas entradas pendientes al sincronizarse');
  assert.equal((await getPendingOfflineActions()).length, 0, 'Cola debe quedar en 0 pendientes');

  const revisionEstimate = makeSampleEstimate({ estimateId: 'EST-OFFLINE-ORDER' });
  const firstOperation = { operationId: 'qa-offline-v1' };
  const secondOperation = { operationId: 'qa-offline-v2' };
  setManualOfflineMode(true);
  const firstOffline = await saveEstimateToCloud({ ...revisionEstimate, activeVersion: 1 }, firstOperation);
  assert.equal(firstOffline.syncStatus, 'PENDING_SYNC');
  setManualOfflineMode(false);
  const secondOffline = await saveEstimateToCloud({ ...revisionEstimate, activeVersion: 2 }, secondOperation);
  assert.equal(secondOffline.syncStatus, 'PENDING_SYNC');
  const versions = await getPendingOfflineActions();
  assert.deepEqual(versions.map((entry) => entry.payload.record.activeVersion), [1, 2]);
  assert.equal(await enqueueOfflineAction('save_estimate', versions[0].payload, { entityKey: versions[0].entityKey }), versions[0].id);
  assert.equal(await removeQueuedOfflineActionsByEntity([versions[0].entityKey!], firstOperation.operationId), 1);
  assert.deepEqual((await getPendingOfflineActions()).map((entry) => entry.payload.options.operationId), [secondOperation.operationId]);
  await clearOfflineQueue();

  const prevConfig = getActiveFirebaseConfig();
  const realFetch = globalThis.fetch;
  const documents = new Map<string, Record<string, unknown>>();
  const committed: string[] = [];
  let rejectCommit = true;
  try {
    saveActiveFirebaseConfig({ projectId: 'qa-offline-versions', apiKey: 'qa-only' });
    globalThis.fetch = async (_input, init) => {
      const rpc = JSON.parse(String(init?.body));
      if (rpc.action === 'get_doc') {
        const data = documents.get(rpc.path);
        return Response.json({ success: true, exists: Boolean(data), data });
      }
      if (rpc.action === 'begin_tx') return Response.json({ success: true, transaction: 'qa-tx' });
      if (rpc.action === 'rollback_tx') return Response.json({ success: true });
      assert.equal(rpc.action, 'commit_ops');
      if (rejectCommit) return Response.json({ success: false, code: 'unavailable', error: 'Sin conexión QA' }, { status: 503 });
      for (const op of rpc.ops) {
        documents.set(op.path, { ...documents.get(op.path), ...op.data });
        if (op.path.includes('/versions/')) committed.push(op.path.split('/').at(-1)!);
      }
      return Response.json({ success: true });
    };
    setManualOfflineMode(true);
    const record = makeSampleEstimate({ estimateId: 'EST-REPLAY-ORDER' });
    await saveEstimateToCloud({ ...record, activeVersion: 1 }, { operationId: 'qa-replay-1' });
    await saveEstimateToCloud({ ...record, activeVersion: 2 }, { operationId: 'qa-replay-2' });
    setManualOfflineMode(false);
    const failed = await flushOfflineQueue({ hasUserConsent: true });
    assert.equal(failed.failedCount, 1);
    assert.equal(failed.remainingCount, 2);
    assert.deepEqual(committed, []);
    const [oldest, newer] = await getPendingOfflineActions();
    assert.deepEqual([oldest.retryCount, newer.retryCount], [1, 0]);
    const otherWriter = { ...record, id: 'remote-qa', activeVersion: 1, lastOperationId: 'another-client' };
    assert.ok(await checkItemConflict({ ...oldest, payload: { ...oldest.payload, options: {
      ...oldest.payload.options, expectedCloudRevision: { version: 1, operationId: 'prior-revision' },
    } } }, [otherWriter]));
    rejectCommit = false;
    const synced = await flushOfflineQueue({ hasUserConsent: true });
    assert.equal(synced.successCount, 2, synced.errors.join('\n'));
    assert.equal(synced.remainingCount, 0);
    assert.deepEqual(committed, ['v1', 'v2']);
  } finally {
    globalThis.fetch = realFetch;
    saveActiveFirebaseConfig(prevConfig);
    setManualOfflineMode(false);
  }

  // 6. Heavy versions vault (>20 KB) must offload to SQLite/IDB without bloating 5 MB LocalStorage
  localStorage.clear();
  const heavyItems = Array.from({ length: 120 }, (_, i) => ({
    rowIdx: 19 + i,
    lineNumber: String(i + 1),
    partNumber: `C9300-48P-${i}`,
    description: 'Catalyst Switch Heavy Payload Test ' + 'X'.repeat(160),
    qty: 2,
    unitListPrice: 5000,
    netCiscoUnit: 2500,
    discPct: 50,
    transformedLeadTime: '4 semanas',
    overrideType: 'equipo' as const,
    isIntangible: false,
    llevaArancel: false,
    costoInternacion: 175,
    costoArancel: 0,
    costoTotalUnitario: 2675,
    precioVentaUnitario: 2815.79,
    precioVentaExtendido: 5631.58,
  }));
  putLocalEstimateVersionDetail('est_HEAVY_TEST', 'v1', {
    id: 'v1',
    estimateId: 'EST-HEAVY-TEST',
    versionNumber: 1,
    versionTag: 'v1',
    type: 'EDITED',
    totalAmount: 100000,
    netCiscoTotal: 80000,
    marginPct: 5,
    itemsCount: heavyItems.length,
    items: heavyItems,
    createdAt: '2026-12-01T12:00:00.000Z',
  });
  assert.equal(
    localStorage.getItem('cisco_estimate_versions_vault_v1'),
    null,
    'Versiones pesadas >20 KB no deben ocupar LocalStorage (5 MB)'
  );
  const loadedDetail = getLocalEstimateVersionDetail('est_HEAVY_TEST', 'v1');
  assert.equal(loadedDetail?.items.length, 120, 'El detalle completo debe seguir accesible desde RAM/SQLite/IDB');

  // 7. Legacy oversized versions vault in LocalStorage migrates cleanly out of LocalStorage
  localStorage.setItem(
    'cisco_estimate_versions_vault_v1',
    JSON.stringify({
      est_LEGACY_HEAVY: {
        v0_RAW: {
          id: 'v0_RAW',
          estimateId: 'EST-LEGACY-HEAVY',
          versionNumber: 0,
          versionTag: 'v0_RAW',
          type: 'ORIGINAL_RAW',
          totalAmount: 50000,
          netCiscoTotal: 50000,
          marginPct: 0,
          itemsCount: heavyItems.length,
          items: heavyItems,
          createdAt: '2026-12-01T12:00:00.000Z',
        },
      },
    })
  );
  await optimizeAndMigrateLocalStorage();
  assert.equal(
    localStorage.getItem('cisco_estimate_versions_vault_v1'),
    null,
    'optimizeAndMigrateLocalStorage debe liberar bóveda pesada de versiones en LocalStorage'
  );
  const migratedVault = await hydrateEstimateVersionsVaultFromIdb(undefined, true);
  assert.ok(migratedVault['est_LEGACY_HEAVY']?.['v0_RAW'], 'La bóveda migrada debe seguir íntegra en IDB/SQLite');

  // 8. Saving after v0_RAW must create v1 (never skip to v2) and atomically persist both v0_RAW + v1
  assert.equal(hasActiveCloudUploads(), false, 'Sin uploads en curso inicialmente');
  localStorage.clear();
  setManualOfflineMode(false);
  const remoteV0Docs = new Map<string, any>();
  const remoteVersionsByEst = new Map<string, Map<string, any>>();
  const mockAtomicDriver: EstimatePersistenceDriver = {
    async readRootDoc(docId) {
      const data = remoteV0Docs.get(docId);
      return data ? { exists: true, data } : { exists: false };
    },
    async checkV0Doc(docId) {
      const vers = remoteVersionsByEst.get(docId);
      const v0 = vers?.get('v0_RAW');
      return v0 ? { status: 'EXISTS', data: v0 } : { status: 'CONFIRMED_ABSENT' };
    },
    async commitAtomicEstimateAndVersion({ docId, rootPayload, versionTag, versionPayload, v0Payload }) {
      remoteV0Docs.set(docId, rootPayload);
      if (!remoteVersionsByEst.has(docId)) {
        remoteVersionsByEst.set(docId, new Map());
      }
      const versMap = remoteVersionsByEst.get(docId)!;
      versMap.set(versionTag, versionPayload);
      if (v0Payload) {
        versMap.set('v0_RAW', v0Payload);
      }
    },
  };

  const v0Sample = makeSampleEstimate({
    estimateId: 'EST-V0-TO-V1',
    dealId: 'DEAL-V0-TO-V1',
    activeVersion: 0,
    activeVersionTag: 'v0_RAW',
    financialSummary: {
      totalNetCisco: 10000,
      totalCotizadoIntcomex: 10000,
      gananciaIntcomexUsd: 0,
      margenPct: 0,
      currency: 'USD',
      params: { internacionPct: 0, arancelPct: 0, margenPct: 0 },
    },
    items: [
      {
        ...makeSampleEstimate().items[0],
        costoInternacion: 0,
        costoTotalUnitario: 10000,
        precioVentaUnitario: 10000,
        precioVentaExtendido: 10000,
      },
    ],
  });
  const savedV0 = await saveOriginalV0Estimate(v0Sample, { driver: mockAtomicDriver });
  assert.equal(savedV0.success, true);

  const firstEditedSave = await saveEstimateToCloud(
    makeSampleEstimate({
      estimateId: 'EST-V0-TO-V1',
      dealId: 'DEAL-V0-TO-V1',
    }),
    { driver: mockAtomicDriver, autoIncrementIfExisting: true }
  );
  assert.equal(firstEditedSave.success, true);
  assert.equal(firstEditedSave.versionNumber, 1, 'Después de v0_RAW, la primera descarga debe ser v1 (no v2)');
  assert.equal(firstEditedSave.versionTag, 'v1');
  assert.equal(remoteVersionsByEst.get(firstEditedSave.id!)?.has('v0_RAW'), true);
  assert.equal(remoteVersionsByEst.get(firstEditedSave.id!)?.has('v1'), true);

  const secondEditedSave = await saveEstimateToCloud(
    makeSampleEstimate({
      estimateId: 'EST-V0-TO-V1',
      dealId: 'DEAL-V0-TO-V1',
    }),
    { driver: mockAtomicDriver, autoIncrementIfExisting: true }
  );
  assert.equal(secondEditedSave.versionNumber, 2, 'La segunda modificación después de v1 debe ser v2');
  assert.equal(secondEditedSave.versionTag, 'v2');

  // 9. Non-owner collaborator update omits immutable governance keys so firestore.rules allow v4 updates cleanly
  assert.equal(isPermissionOrAuthError('Missing or insufficient permissions.'), true);
  assert.equal(isRetryableAuthOrCloudError('Missing or insufficient permissions.'), true);

  let capturedCollaboratorPayload: Record<string, any> = {};
  const collaboratorDriver: EstimatePersistenceDriver = {
    async readRootDoc(docId) {
      return {
        exists: true,
        data: {
          id: docId,
          estimateId: 'EST-V0-TO-V1',
          creator: { username: 'mskill', fullName: 'Mauricio Skill', role: 'admin' },
          isRestricted: false,
          privacyLevel: 'public',
          storageScope: 'cloud',
          baselineV0Amount: 10000,
          activeVersion: 3,
          activeVersionTag: 'v3',
        },
      };
    },
    async checkV0Doc() {
      return { status: 'EXISTS' };
    },
    async commitAtomicEstimateAndVersion({ rootPayload }) {
      capturedCollaboratorPayload = rootPayload;
    },
  };

  localStorage.clear();
  const collabSave = await saveEstimateToCloud(
    makeSampleEstimate({
      estimateId: 'EST-V0-TO-V1',
      dealId: 'DEAL-V0-TO-V1',
      activeVersion: 4,
      activeVersionTag: 'v4',
      creator: { username: 'pm_teammate', fullName: 'PM Teammate', role: 'pm' },
    }),
    { driver: collaboratorDriver, autoIncrementIfExisting: false }
  );
  assert.equal(collabSave.success, true);
  assert.equal('creator' in capturedCollaboratorPayload, false, 'Colaborador no debe mutar creator');
  assert.equal('isRestricted' in capturedCollaboratorPayload, false, 'Colaborador no debe mutar isRestricted');
  assert.equal('privacyLevel' in capturedCollaboratorPayload, false, 'Colaborador no debe mutar privacyLevel');
  assert.equal('baselineV0Amount' in capturedCollaboratorPayload, false, 'Colaborador no debe mutar baselineV0Amount');
  assert.equal(capturedCollaboratorPayload.activeVersionTag, 'v4');

  // 10. Root payload whitelist strips stray `note` field while preserving version note; fork_version resets retries and keeps root clean
  let capturedRootWithStray: Record<string, any> = {};
  let capturedVersionWithStray: Record<string, any> = {};
  const strayFieldDriver: EstimatePersistenceDriver = {
    async readRootDoc() {
      return { exists: false };
    },
    async checkV0Doc() {
      return { status: 'EXISTS' };
    },
    async commitAtomicEstimateAndVersion({ rootPayload, versionPayload }) {
      capturedRootWithStray = rootPayload;
      capturedVersionWithStray = versionPayload;
    },
  };
  await saveEstimateToCloud(
    {
      ...makeSampleEstimate({ estimateId: 'EST-STRAY-NOTE' }),
      note: 'nota suelta prohibida en raiz',
    } as any,
    { driver: strayFieldDriver, note: 'nota valida de version' }
  );
  assert.equal('note' in capturedRootWithStray, false, 'note NO debe incluirse en documento raiz estimates/{id}');
  assert.equal(capturedVersionWithStray.note, 'nota valida de version', 'note sí se preserva en subcolección versions/{tag}');

  await clearOfflineQueue();
  const forkQueueId = await enqueueOfflineAction(
    'save_estimate',
    { record: makeSampleEstimate({ estimateId: 'EST-FORK-1', activeVersion: 1, activeVersionTag: 'v1' }) },
    { entityKey: 'estimate:est_EST-FORK-1', summary: 'Estimate EST-FORK-1 (v1)' }
  );
  const forkConflict: OfflineConflictItem = {
    queueItemId: forkQueueId,
    action: 'save_estimate',
    entityKey: 'EST-FORK-1',
    entityTitle: 'Cotización CCW #EST-FORK-1',
    conflictReason: 'Test fork',
    local: { id: 'EST-FORK-1', title: 'C', author: 'mskill', timestamp: '' },
    remote: { id: 'EST-FORK-1', title: 'C', author: 'mskill', timestamp: '', amountUsd: 11200 },
    rawLocalPayload: makeSampleEstimate({ estimateId: 'EST-FORK-1' }),
    rawRemoteSnapshot: { activeVersion: 1 },
  };
  const forkRes = await resolveOfflineConflict(forkConflict, 'fork_version');
  assert.equal(forkRes.success, true);
  const forkedItems = await getPendingOfflineActions();
  assert.equal(forkedItems.length, 1);
  assert.equal(forkedItems[0].retryCount, 0);
  assert.equal('note' in (forkedItems[0].payload?.record || {}), false, 'fork_version no debe guardar note en record raíz');
  assert.ok(forkedItems[0].payload?.options?.note, 'fork_version debe colocar note en options.note');

  // 11. Sanitization and rules compatibility checks strip stray keys and clamp oversized fields for root & version docs
  const dirtyRoot = sanitizeEstimateRootPayloadForFirestore({
    estimateId: 'EST-SCHEMA-1',
    dealId: 'D'.repeat(700),
    originalFileName: 'F'.repeat(1300),
    itemsCount: -4,
    activeVersion: -1,
    strayFieldNotAllowed: 'should_drop',
    syncedToCloud: true,
    syncStatus: 'SYNCED',
  });
  const dirtyVer = sanitizeEstimateVersionPayloadForFirestore({
    id: 'v1',
    estimateId: 'EST-SCHEMA-1',
    versionNumber: 1,
    versionTag: 'v1',
    originalFileName: 'F'.repeat(1300),
    note: 'N'.repeat(6000),
    itemsCount: -3,
    syncedToCloud: true,
    strayVerField: 123,
  });
  assert.equal('strayFieldNotAllowed' in dirtyRoot, false);
  assert.equal('syncedToCloud' in dirtyVer, false);
  assert.equal('strayVerField' in dirtyVer, false);
  assert.equal(dirtyRoot.dealId.length, 500);
  assert.equal(dirtyRoot.originalFileName.length, 1000);
  assert.equal(dirtyRoot.itemsCount, 0);
  assert.equal(dirtyVer.note.length, 5000);
  assert.equal(dirtyVer.itemsCount, 0);
  assert.deepEqual(diagnoseEstimateRulesCompatibility(dirtyRoot, dirtyVer), []);
  const invalidDiag = diagnoseEstimateRulesCompatibility(
    { ...dirtyRoot, isRestricted: 'nope', creator: [] } as any,
    { ...dirtyVer, headerInfo: 'bad' } as any
  );
  assert.ok(invalidDiag.some((s) => s.includes('root.isRestricted')));
  assert.ok(invalidDiag.some((s) => s.includes('root.creator')));
  assert.ok(invalidDiag.some((s) => s.includes('ver.headerInfo')));

  await clearOfflineQueue();
  setManualOfflineMode(false);
  console.log('✅ TODAS LAS PRUEBAS DE ONLINE SAVE & QUEUE CLEANUP PASARON AL 100%!');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ Error en suite onlineSaveAndQueueCleanup:', err);
  process.exit(1);
});
