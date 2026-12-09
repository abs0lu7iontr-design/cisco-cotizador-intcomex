import assert from 'node:assert/strict';
import {
  ESTIMATE_BLOCK_MAX_BYTES, hasCompleteEstimateDetail, packEstimateDetail, requiresEstimateBlocks, unpackEstimateDetail,
} from '../src/modules/cloud/estimateDetailBlocks';
import {
  sanitizeEstimateRootPayloadForFirestore, sanitizeEstimateVersionPayloadForFirestore,
} from '../src/modules/cloud/firestoreService';
import type { CloudEstimateItem } from '../src/modules/cloud/types';

const row = (i: number, description = 'Línea QA') => ({
  rowIdx: i + 19, lineNumber: `1.0.${i + 1}`, partNumber: 'C9200L-24P-4G-E', description,
  qty: 2, precioVentaExtendido: 1126.32,
}) as CloudEstimateItem;

for (const count of [2499, 2500, 2501]) {
  const detail = {
    items: Array.from({ length: count }, (_, i) => row(i)),
    customOverrideMap: { 19: 'equipo' as const, 20: 'intangible' as const },
    fastTrackPromoMap: { 20: 33.33 },
  };
  const raw = { ...detail, itemsCount: count, versionNumber: 1, versionTag: 'v1' };
  assert.equal(sanitizeEstimateRootPayloadForFirestore(raw).items.length, count);
  assert.equal(sanitizeEstimateVersionPayloadForFirestore(raw).items.length, count);
  if (count === 2501) assert.equal(requiresEstimateBlocks(raw), true);
  const { manifest, blocks } = await packEstimateDetail(detail, 'qa-same-operation');
  assert.deepEqual(await unpackEstimateDetail(manifest, blocks), detail);
  assert.deepEqual((await packEstimateDetail(detail, 'qa-same-operation')).manifest, manifest);
  await assert.rejects(unpackEstimateDetail(manifest, [null, ...blocks.slice(1)]), /todos los bloques/);
}

const large = { items: [row(0, 'ó'.repeat(240_000)), row(1, 'á'.repeat(240_000))] };
assert.equal(requiresEstimateBlocks(large), true);
const packed = await packEstimateDetail(large, 'qa-bytes');
assert.ok(packed.blocks.length > 1);
assert.ok(packed.blocks.every((block) => block.byteLength <= ESTIMATE_BLOCK_MAX_BYTES));
assert.deepEqual((await unpackEstimateDetail(packed.manifest, packed.blocks)).items, large.items);
await assert.rejects(unpackEstimateDetail(packed.manifest, [...packed.blocks].reverse()), /suma de comprobación/);
await assert.rejects(packEstimateDetail({ items: [row(0, 'ó'.repeat(330_000))] }, 'qa-large-line'), /este PC/);

// Cotización de suscripción con filas informativas (`isInfoRow: true`, ej. Initial Term 36 Months):
// `store.tsx` registra `itemsCount` = líneas de producto (2) y `items` conserva todas las filas (4).
const infoRow = {
  rowIdx: 21, lineNumber: '', partNumber: '', description: 'Initial Term: 36.00 Months | Billing Model: Prepaid',
  qty: 0, precioVentaExtendido: 0, isInfoRow: true,
} as CloudEstimateItem;
assert.equal(hasCompleteEstimateDetail({ items: [row(0), row(1), infoRow, infoRow], itemsCount: 2 }), true);
assert.equal(hasCompleteEstimateDetail({ items: [row(0), row(1), infoRow, infoRow], itemsCount: 4 }), true);
// Truncamiento real o caché sin detalle debe seguir siendo rechazado:
assert.equal(hasCompleteEstimateDetail({ items: [row(0), row(1)], itemsCount: 3 }), false);
assert.equal(hasCompleteEstimateDetail({ items: [], itemsCount: 2 }), false);
assert.equal(hasCompleteEstimateDetail({ items: [row(0), infoRow], itemsCount: 3 }), false);
assert.equal(hasCompleteEstimateDetail({ items: [row(0), row(1), infoRow], itemsCount: 1 }), false);

console.log('Bloques de cotizaciones: orden, UTF-8, promociones, ajustes, filas informativas, reintentos y límites verificados.');
