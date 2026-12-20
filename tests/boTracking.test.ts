// ============================================================================
// CISCO AUTOMATED v2.1 - BO ORDER TRACKING & FULFILLMENT TEST SUITE
// ============================================================================

import assert from 'node:assert';
import {
  getCourierTrackingUrl,
  getOrderHealthStatus,
  ORDERED_BO_STAGES,
  BO_STAGES_METADATA,
  BoOrderTrackingRecord,
} from '../src/modules/bo/boTrackingTypes';
import {
  createBoTrackingRecordFromEstimate,
  getLocalBoTrackingCache,
  saveLocalBoTrackingCache,
  getBoTrackings,
  syncBoOrderFromEstimateModal,
  updateBoTrackingStage,
  updateBoTrackingCourier,
  addBoDailyNote,
} from '../src/modules/bo/boTrackingService';
import { ProcessedEstimateResult } from '../src/core/types';

console.log('🧪 INICIANDO SUITE DE PRUEBAS DE SEGUIMIENTO Y CICLO DE VIDA BO (CISCO AUTOMATED v2.1)...\n');

// ----------------------------------------------------------------------------
// Test 1: Generación de URLs de Seguimiento de Courier (FedEx, UPS, DHL)
// ----------------------------------------------------------------------------
console.log('--- 1. Validación de Generación de URLs de Tracking ---');

const fedexUrl = getCourierTrackingUrl('FedEx', '771234567890');
assert.strictEqual(
  fedexUrl,
  'https://www.fedex.com/fedextrack/?trknbr=771234567890',
  'Debe generar la URL oficial de FedEx con parámetro trknbr'
);

const upsUrl = getCourierTrackingUrl('UPS', '1Z9999999999999999');
assert.strictEqual(
  upsUrl,
  'https://www.ups.com/track?tracknum=1Z9999999999999999',
  'Debe generar la URL oficial de UPS'
);

const dhlUrl = getCourierTrackingUrl('DHL', '1234567890');
assert.strictEqual(
  dhlUrl,
  'https://www.dhl.com/en/express/tracking.html?AWB=1234567890&brand=DHL',
  'Debe generar la URL oficial de DHL'
);

assert.strictEqual(getCourierTrackingUrl('FedEx', ''), '', 'Guía vacía debe retornar string vacío');
assert.strictEqual(getCourierTrackingUrl('FedEx', '   '), '', 'Guía con espacios debe retornar string vacío');
console.log('✅ URLs oficiales de tracking (FedEx, UPS, DHL) validadas correctamente.');

// ----------------------------------------------------------------------------
// Test 2: Secuencia de Etapas del Ciclo de Vida y Metadatos
// ----------------------------------------------------------------------------
console.log('\n--- 2. Validación de Secuencia de Etapas (8 Hitos) ---');

assert.strictEqual(ORDERED_BO_STAGES.length, 8, 'El ciclo debe tener exactamente 8 etapas consecutivas');
assert.strictEqual(ORDERED_BO_STAGES[0], 'OC_RECEIVED', 'Hito 1 debe ser OC_RECEIVED');
assert.strictEqual(ORDERED_BO_STAGES[1], 'CISCO_SO_BOOKED', 'Hito 2 debe ser CISCO_SO_BOOKED');
assert.strictEqual(ORDERED_BO_STAGES[2], 'IN_PRODUCTION', 'Hito 3 debe ser IN_PRODUCTION');
assert.strictEqual(ORDERED_BO_STAGES[3], 'SHIPPED_COURIER', 'Hito 4 debe ser SHIPPED_COURIER');
assert.strictEqual(ORDERED_BO_STAGES[4], 'MIAMI_FORWARDER', 'Hito 5 debe ser MIAMI_FORWARDER');
assert.strictEqual(ORDERED_BO_STAGES[5], 'CUSTOMS_CLEARANCE', 'Hito 6 debe ser CUSTOMS_CLEARANCE');
assert.strictEqual(ORDERED_BO_STAGES[6], 'INTCOMEX_WAREHOUSE', 'Hito 7 debe ser INTCOMEX_WAREHOUSE');
assert.strictEqual(ORDERED_BO_STAGES[7], 'DELIVERED', 'Hito 8 debe ser DELIVERED');

ORDERED_BO_STAGES.forEach((stage, idx) => {
  const meta = BO_STAGES_METADATA[stage];
  assert.ok(meta, `Etapa ${stage} debe tener metadatos definidos`);
  assert.strictEqual(meta.stepNumber, idx + 1, `Etapa ${stage} debe tener el número de paso correlativo ${idx + 1}`);
  assert.ok(meta.shortLabel.length > 0, `Etapa ${stage} debe tener shortLabel`);
});
console.log('✅ Secuencia de 8 etapas y metadatos verificados al 100%.');

// ----------------------------------------------------------------------------
// Test 3: Semáforo de Salud y Alerta de Actualización Diaria (> 24h)
// ----------------------------------------------------------------------------
console.log('\n--- 3. Validación de Indicador de Salud y Revisión Diaria ---');

const baseMockOrder: BoOrderTrackingRecord = {
  id: 'BO-OC100-TEST',
  estimateId: 'OE169047114NP',
  estimateVersionTag: 'v1',
  dealId: 'DEAL-1122',
  partnerName: 'Sonda',
  endCustomerName: 'Banco Santander',
  clientPoNumber: 'OC-100',
  courier: 'FedEx',
  currentStage: 'SHIPPED_COURIER',
  createdAt: '2026-10-05T00:00:00.000Z',
  updatedAt: '2026-10-05T00:00:00.000Z',
  totalSaleUsd: 10000,
  grossProfitUsd: 1500,
  itemsCount: 5,
  notes: [],
};

// 3.1 Orden actualizada hace 2 horas -> Al día (up_to_date)
const nowRef = new Date('2026-10-05T12:00:00.000Z');
const recentOrder: BoOrderTrackingRecord = {
  ...baseMockOrder,
  lastDailyReviewAt: '2026-10-05T10:00:00.000Z', // Hace 2 horas
};
const healthRecent = getOrderHealthStatus(recentOrder, nowRef);
assert.strictEqual(healthRecent.status, 'up_to_date', 'Debe estar al día si se actualizó hace menos de 24h');

// 3.2 Orden sin actualizar por 30 horas -> Requiere actualización diaria (needs_review)
const staleOrder: BoOrderTrackingRecord = {
  ...baseMockOrder,
  lastDailyReviewAt: '2026-10-04T05:00:00.000Z', // Hace 31 horas
};
const healthStale = getOrderHealthStatus(staleOrder, nowRef);
assert.strictEqual(healthStale.status, 'needs_review', 'Debe marcar needs_review si pasaron más de 24h');

// 3.3 Orden con fecha de embarque (ESD) vencida en etapa previa a courier -> delayed
const delayedOrder: BoOrderTrackingRecord = {
  ...baseMockOrder,
  currentStage: 'IN_PRODUCTION',
  estimatedShipDate: '2026-10-01', // Venció hace 4 días y sigue en producción
  lastDailyReviewAt: '2026-10-05T11:00:00.000Z',
};
const healthDelayed = getOrderHealthStatus(delayedOrder, nowRef);
assert.strictEqual(healthDelayed.status, 'delayed', 'Debe marcar delayed si la fecha ESD ya venció');

// 3.4 Orden entregada -> siempre completada
const deliveredOrder: BoOrderTrackingRecord = {
  ...baseMockOrder,
  currentStage: 'DELIVERED',
  lastDailyReviewAt: '2026-09-01T00:00:00.000Z',
};
const healthDelivered = getOrderHealthStatus(deliveredOrder, nowRef);
assert.strictEqual(healthDelivered.status, 'up_to_date', 'Orden entregada debe estar al día / completada');
console.log('✅ Semáforo de salud (Al día, Revisión Diaria > 24h, Retrasada) verificado.');

// ----------------------------------------------------------------------------
// Test 4: Creación de Seguimiento a partir de un Estimate Procesado
// ----------------------------------------------------------------------------
console.log('\n--- 4. Validación de Creación de Orden a partir de Estimate ---');

const mockEstimate: ProcessedEstimateResult = {
  fileName: 'Sonda_Santander_Catalyst_Estimate_OE169047114NP_I7M5_v1.xlsx',
  headerInfo: {
    customerName: 'Sonda Chile',
    companyName: 'Banco Santander',
    address: 'Av. Libertador 1234',
    city: 'Santiago',
    country: 'Chile',
    phone: '+56 2 2345 6789',
    estimateId: 'OE169047114NP',
    dealId: 'DEAL-998877',
    priceList: 'Global Price List',
    date: '05/10/2026',
    endUser: 'Banco Santander',
    quoteName: 'OE169047114NP',
  },
  versionTag: 'v1',
  calculatedProductTotal: 120,
  originalProductTotal: 100,
  serviceTotal: 0,
  subscriptionTotal: 0,
  finalTotalPrice: 120,
  headerRowIndex: 5,
  items: [
    {
      rowIdx: 1,
      lineNumber: '1',
      partNumber: 'C9300-48P-A',
      smartAccountMandatory: 'No',
      description: 'Catalyst 9300 48-port PoE+',
      serviceDurationMonths: '',
      originalLeadTimeDays: 14,
      transformedLeadTime: '14 días',
      unitListPrice: 5000,
      pricingTerm: '1',
      qty: 1,
      netCiscoUnit: 100,
      discPct: 60,
      isIntangible: false,
      llevaArancel: true,
      costoInternacion: 7,
      costoArancel: 0,
      costoTotalUnitario: 107,
      precioVentaUnitario: 120,
      precioVentaExtendido: 120,
      isInfoRow: false,
    },
  ],
};

const createdOrder = createBoTrackingRecordFromEstimate(
  mockEstimate,
  'OC-45892',
  'SO-99201',
  'Sonda Chile',
  'carlos_pm'
);

assert.strictEqual(createdOrder.estimateId, 'OE169047114NP', 'Estimate ID debe coincidir');
assert.strictEqual(createdOrder.estimateVersionTag, 'v1', 'Debe preservar la versión comercial del estimate');
assert.strictEqual(createdOrder.clientPoNumber, 'OC-45892', 'OC del cliente debe coincidir');
assert.strictEqual(createdOrder.ciscoSoNumber, 'SO-99201', 'SO de Cisco debe coincidir');
assert.strictEqual(createdOrder.bodegaDestino, 'E1', 'Hardware debe asignar bodega E1');
assert.strictEqual(createdOrder.currentStage, 'OC_RECEIVED', 'Etapa inicial debe ser OC_RECEIVED');
assert.strictEqual(createdOrder.totalSaleUsd, 120);
assert.strictEqual(createdOrder.grossProfitUsd, 13, 'La ganancia debe descontar la internación incluida en el costo');
assert.strictEqual(createdOrder.marginPct, 10.8);
assert.strictEqual(createdOrder.notes.length, 1, 'Debe incluir nota de registro inicial');
assert.strictEqual(createdOrder.notes[0].author, 'carlos_pm', 'Autor de la nota inicial debe coincidir');
console.log('✅ Creación de registro BO desde Estimate verificado al 100%.');

// ----------------------------------------------------------------------------
// Test 5: Simulación de Transición de Etapas y Adición de Guía FedEx
// ----------------------------------------------------------------------------
console.log('\n--- 5. Simulación de Transición de Etapa y Guía FedEx ---');

(async () => {
  // Inicializar caché con orden de prueba
  saveLocalBoTrackingCache([createdOrder]);

  const allBefore = await getBoTrackings();
  assert.strictEqual(allBefore.length, 1, 'Debe haber 1 orden en caché');

  // Avanzar a etapa SHIPPED_COURIER con guía FedEx
  const stageRes = await updateBoTrackingStage(
    createdOrder.id,
    'SHIPPED_COURIER',
    'operaciones_cisco',
    'Cisco confirmó despacho de fábrica'
  );
  assert.strictEqual(stageRes.success, true, 'Transición de etapa debe ser exitosa');

  const courierRes = await updateBoTrackingCourier(
    createdOrder.id,
    'FedEx',
    '779988112233',
    'operaciones_cisco'
  );
  assert.strictEqual(courierRes.success, true, 'Asignación de courier debe ser exitosa');

  // Agregar nota diaria
  const noteRes = await addBoDailyNote(
    createdOrder.id,
    'pm_cisco',
    'Paquete en tránsito entre Memphis y Miami'
  );
  assert.strictEqual(noteRes.success, true, 'Adición de nota debe ser exitosa');

  const allAfter = await getBoTrackings();
  const updated = allAfter.find((o) => o.id === createdOrder.id);
  assert.ok(updated, 'La orden debe existir');
  assert.strictEqual(updated.currentStage, 'SHIPPED_COURIER', 'Etapa debe ser SHIPPED_COURIER');
  assert.strictEqual(updated.courier, 'FedEx', 'Courier debe ser FedEx');
  assert.strictEqual(updated.courierTrackingNumber, '779988112233', 'Guía debe coincidir');
  assert.ok(
    updated.courierTrackingUrl?.includes('779988112233'),
    'URL de FedEx debe contener el número de guía'
  );
  assert.ok(updated.notes.length >= 3, 'Debe tener al menos 3 notas en bitácora');
  const copied = await syncBoOrderFromEstimateModal({
    estimate: { ...mockEstimate, versionTag: 'v2' }, clientName: 'Sonda Chile', bodega: 'ED', clientPoNumber: 'OC-CAMBIADA',
    lines: [{ sku: '', partNumber: 'C9300-48P-A-CBN', bodega: 'E1', qty: 1,
      unitNetPrice: 107, extendedNetPrice: 107, isHardware: true, lineNumber: '1' }],
  });
  assert.equal(copied.record?.totalSaleUsd, createdOrder.totalSaleUsd);
  assert.equal(copied.record?.grossProfitUsd, createdOrder.grossProfitUsd);
  assert.equal(copied.record?.marginPct, createdOrder.marginPct);
  assert.equal(copied.record?.bodegaDestino, createdOrder.bodegaDestino);
  assert.equal(copied.record?.estimateVersionTag, createdOrder.estimateVersionTag);
  assert.equal(copied.record?.clientPoNumber, createdOrder.clientPoNumber);
  assert.deepStrictEqual(copied.record?.orderedLines, createdOrder.orderedLines);
  assert.match(copied.record?.notes.at(-1)?.comment || '', /Recopia de Estimate/);
  const pendingEstimate = { ...mockEstimate, headerInfo: { ...mockEstimate.headerInfo, estimateId: 'EST-SIN-SO', dealId: 'DEAL-SIN-SO' } };
  const breakEven = await syncBoOrderFromEstimateModal({
    estimate: pendingEstimate, clientName: 'Sonda Chile', bodega: 'E1',
    lines: [{ sku: '', partNumber: 'C9300-48P-A-CBN', bodega: 'E1', qty: 1,
      unitNetPrice: 107, extendedNetPrice: 107, isHardware: true, lineNumber: '1' }],
  });
  assert.equal(breakEven.record?.grossProfitUsd, 0);
  assert.equal(breakEven.record?.marginPct, 0);
  const blockInput = (motherLine: string, clientPoNumber: string, total: number) => ({
    estimate: mockEstimate, clientName: 'Sonda Chile', bodega: 'E1' as const, motherLine, clientPoNumber,
    lines: [{ sku: '', partNumber: 'C9300-48P-A-CBN', bodega: 'E1' as const, qty: 1,
      unitNetPrice: total, extendedNetPrice: total, isHardware: true, lineNumber: motherLine, unitLandedCost: 107 }],
  });
  const first = await syncBoOrderFromEstimateModal(blockInput('1.0', 'OC-111', 130));
  const second = await syncBoOrderFromEstimateModal(blockInput('2.0', 'OC-222', 140));
  const retried = await syncBoOrderFromEstimateModal(blockInput('1.0', 'OC-111', 135));
  assert.equal(first.success && second.success && retried.success, true);
  assert.notEqual(first.record?.id, second.record?.id);
  assert.equal(first.record?.id, retried.record?.id);
  const blockOrders = (await getBoTrackings()).filter((order) => order.estimateMotherLine).sort((a, b) => a.clientPoNumber.localeCompare(b.clientPoNumber));
  assert.deepEqual(blockOrders.map((order) => [order.clientPoNumber, order.totalSaleUsd]), [['OC-111', 135], ['OC-222', 140]]);

  console.log('✅ Transiciones de etapa, actualización de FedEx y bitácora validadas exitosamente.');
  console.log('\n🎉 ¡TODAS LAS PRUEBAS DE SEGUIMIENTO Y CICLO DE VIDA BO PASARON AL 100%!\n');
  process.exit(0);
})();
