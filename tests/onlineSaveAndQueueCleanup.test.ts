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
} from '../src/modules/cloud/firestoreService';
import {
  enqueueOfflineAction,
  getPendingOfflineActions,
  clearOfflineQueue,
  removeQueuedOfflineActionsByEntity,
} from '../src/core/storage/offlineSyncQueue';
import {
  setManualOfflineMode,
  isAppOffline,
} from '../src/core/storage/offlineModeManager';
import { CloudEstimateRecord } from '../src/modules/cloud/types';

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

  await clearOfflineQueue();
  setManualOfflineMode(false);
  console.log('✅ TODAS LAS PRUEBAS DE ONLINE SAVE & QUEUE CLEANUP PASARON AL 100%!');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ Error en suite onlineSaveAndQueueCleanup:', err);
  process.exit(1);
});
