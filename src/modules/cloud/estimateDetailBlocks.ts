import type { CloudEstimateItem, EstimateVersionDetail } from './types';

export const ESTIMATE_INLINE_MAX_ENTRIES = 2500;
// Each block stores a single UTF-8 Bytes field. Leave room for the document path and metadata.
export const ESTIMATE_BLOCK_MAX_BYTES = 600 * 1024;
export const ESTIMATE_MAX_BLOCKS = 160;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export type EstimateDetail = Pick<EstimateVersionDetail, 'items' | 'customOverrideMap' | 'fastTrackPromoMap'>;
export interface EstimateDetailManifest {
  format: 1;
  generation: string;
  checksum: string;
  blocks: number;
  lines: number;
}

type Override = NonNullable<EstimateDetail['customOverrideMap']>[number];
type DetailEntry = ['item', CloudEstimateItem] | ['override', string, Override] | ['promo', string, number];

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

export function estimateDocumentBytes(payload: Record<string, unknown>): number {
  // JSON covers string bytes. Reserve eight extra bytes per node for Firestore field/array overhead.
  const overhead = (value: unknown): number => {
    if (!value || typeof value !== 'object') return 8;
    return 8 + Object.values(value).reduce<number>((sum, child) => sum + overhead(child), 0);
  };
  return encoder.encode(JSON.stringify(payload)).length + overhead(payload);
}

export function requiresEstimateBlocks(payload: Record<string, unknown>): boolean {
  return (Array.isArray(payload.items) && payload.items.length > ESTIMATE_INLINE_MAX_ENTRIES) ||
    [payload.customOverrideMap, payload.fastTrackPromoMap].some(
      (map) => map && Object.keys(map).length > ESTIMATE_INLINE_MAX_ENTRIES
    ) || estimateDocumentBytes(payload) > ESTIMATE_BLOCK_MAX_BYTES;
}

export function hasCompleteEstimateDetail(payload: { items?: unknown[]; itemsCount?: number }): boolean {
  if (!Array.isArray(payload.items)) return false;
  if (payload.itemsCount == null) return true;
  if (payload.itemsCount === payload.items.length) return true;
  // Cotizaciones con filas informativas (`isInfoRow: true`, ej. "Initial Term: 36 Months"):
  // `itemsCount` cuenta líneas de producto mientras `items` conserva el detalle completo (producto + informativas).
  if (payload.items.length > payload.itemsCount) {
    const nonInfoCount = payload.items.filter(
      (item) => !(item && typeof item === 'object' && (item as { isInfoRow?: boolean }).isInfoRow)
    ).length;
    if (nonInfoCount === payload.itemsCount) return true;
  }
  return false;
}

export async function packEstimateDetail(
  detail: EstimateDetail,
  operationId: string
): Promise<{ manifest: EstimateDetailManifest; blocks: Uint8Array<ArrayBuffer>[] }> {
  const entries: DetailEntry[] = detail.items.map((item) => ['item', item]);
  for (const [key, value] of Object.entries(detail.customOverrideMap ?? {})) entries.push(['override', key, value]);
  for (const [key, value] of Object.entries(detail.fastTrackPromoMap ?? {})) entries.push(['promo', key, value]);

  const blocks: Uint8Array<ArrayBuffer>[] = [];
  const digests: string[] = [];
  let lines: string[] = [];
  let byteCount = 0;
  async function flush() {
    const bytes = encoder.encode(lines.join(''));
    blocks.push(bytes);
    digests.push(await sha256(bytes));
    lines = [];
    byteCount = 0;
  }
  for (const entry of entries) {
    const line = JSON.stringify(entry) + '\n';
    const length = encoder.encode(line).byteLength;
    if (length > ESTIMATE_BLOCK_MAX_BYTES) {
      throw new Error('Una entrada de la cotización excede el tamaño de un bloque Firestore. Se conserva en este PC.');
    }
    if (byteCount + length > ESTIMATE_BLOCK_MAX_BYTES) await flush();
    lines.push(line);
    byteCount += length;
  }
  if (lines.length || blocks.length === 0) await flush();
  if (blocks.length > ESTIMATE_MAX_BLOCKS) {
    throw new Error('La cotización excede la capacidad de la carga por bloques. Se conserva en este PC.');
  }
  const checksum = await sha256(encoder.encode(digests.join('')));
  const generation = await sha256(encoder.encode(JSON.stringify([operationId, checksum])));
  return { manifest: { format: 1, generation, checksum, blocks: blocks.length, lines: detail.items.length }, blocks };
}

export function validEstimateManifest(value: unknown): value is EstimateDetailManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as EstimateDetailManifest;
  return m.format === 1 && /^[a-f0-9]{64}$/.test(m.generation) && /^[a-f0-9]{64}$/.test(m.checksum) &&
    Number.isInteger(m.blocks) && m.blocks >= 1 && m.blocks <= ESTIMATE_MAX_BLOCKS &&
    Number.isInteger(m.lines) && m.lines >= 0;
}

export async function unpackEstimateDetail(
  manifest: EstimateDetailManifest,
  blocks: (Uint8Array<ArrayBuffer> | null)[]
): Promise<EstimateDetail> {
  if (!validEstimateManifest(manifest) || blocks.length !== manifest.blocks || blocks.some((block) => !block)) {
    throw new Error('La versión no tiene todos los bloques de detalle.');
  }
  const buffers = blocks as Uint8Array<ArrayBuffer>[];
  const hashes = await Promise.all(buffers.map(sha256));
  if (await sha256(encoder.encode(hashes.join(''))) !== manifest.checksum) {
    throw new Error('El detalle de la cotización no coincide con su suma de comprobación.');
  }
  const items: CloudEstimateItem[] = [];
  const overrides = new Map<string, Override>();
  const promos = new Map<string, number>();
  for (const block of buffers) {
    for (const line of decoder.decode(block).split('\n')) {
      if (!line) continue;
      const entry: DetailEntry = JSON.parse(line);
      if (entry[0] === 'item') items.push(entry[1]);
      else if (entry[0] === 'override' && typeof entry[1] === 'string') overrides.set(entry[1], entry[2]);
      else if (entry[0] === 'promo' && typeof entry[1] === 'string' && Number.isFinite(entry[2])) promos.set(entry[1], entry[2]);
      else throw new Error('Tipo de entrada desconocido en el detalle de la cotización.');
    }
  }
  if (items.length !== manifest.lines || items.some((item) => !item || typeof item !== 'object')) {
    throw new Error('El número de líneas del detalle no coincide con el manifiesto.');
  }
  return {
    items,
    customOverrideMap: Object.fromEntries(overrides),
    fastTrackPromoMap: Object.fromEntries(promos),
  };
}
