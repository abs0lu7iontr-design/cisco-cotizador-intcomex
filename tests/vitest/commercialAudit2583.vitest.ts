import { afterEach, expect, it, vi } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { calculateLineItemCosts, estimateHasMainHardware, solveGoalSeekParameters } from '../../src/core/calculations';
import type { EstimateLineItem, ProcessedEstimateResult } from '../../src/core/types';
import { detectAllOfflineConflicts } from '../../src/core/storage/offlineConflictDetector';
import { convertCiscoEstimateToProcessedResult } from '../../src/modules/ciscoApi/ciscoCommerceService';
import type { CiscoGraphQLEstimate } from '../../src/modules/ciscoApi/types';
import { getActiveFirebaseConfig, saveActiveFirebaseConfig } from '../../src/modules/cloud/firebaseConfig';
import { generateCommercialPdfBuffer } from '../../src/modules/estimate/nativeProposalExporter';

const hardware = { partNumber: 'C9200L-24P-4X-E', description: 'Catalyst hardware', lineNumber: '1.0' };
const accessory = { partNumber: 'SFP-10G-SR=', description: 'Transceiver', lineNumber: '2.0' };
const params = { internacionPct: 7, arancelPct: 6, margenPct: 5 };

function fromCisco(entries: Array<{ sku: string; description: string; qty?: number; days?: number; unit?: string }>) {
  return convertCiscoEstimateToProcessedResult({ id: 'QA-2583', lines: entries.map((entry) => ({ line: {
    item: { sku: entry.sku, description: entry.description,
      ...(entry.days === undefined ? {} : { leadTime: { measurement: entry.days, unitOfMeasure: entry.unit || 'Day(s)' } }) },
    quantity: { measurement: entry.qty ?? 1 }, financialDetails: { unitNetPrice: { amount: 100 } },
  } })) } as CiscoGraphQLEstimate, { quoterParams: params });
}

afterEach(() => vi.unstubAllGlobals());

it('hardware con cantidad cero no elimina arancel en el motor, API y Goal Seek', () => {
  const rows = [{ ...hardware, qty: 0 }, { ...accessory, qty: 1 }];
  expect(estimateHasMainHardware(rows)).toBe(false);
  expect(estimateHasMainHardware([{ ...rows[0], qty: 1 }, rows[1]])).toBe(true);
  const conversion = fromCisco(rows.map((row) => ({ sku: row.partNumber, description: row.description, qty: row.qty })));
  expect(conversion.result.items[1].costoArancel).toBe(6);
  const price = calculateLineItemCosts(100, 1, accessory.partNumber, accessory.description, params, undefined, accessory.lineNumber).precioVentaExtendido;
  expect(solveGoalSeekParameters(rows.map((row) => ({ ...row, netCiscoUnit: 100 })), price, 'target_price', params).currentTotal).toBe(price);
});

it('normaliza unidades y conserva entrega digital únicamente en intangibles', () => {
  const physical = { sku: hardware.partNumber, description: hardware.description };
  expect(fromCisco([{ ...physical, days: 3, unit: 'Week(s)' }]).maxLeadTimeDays).toBe(21);
  expect(fromCisco([{ ...physical, days: 21 }]).maxLeadTimeFormatted).toBe('5 semanas a pedido');
  expect(fromCisco([physical]).maxLeadTimeFormatted).toBe('Plazo por confirmar');
  const license = { sku: 'LIC-CW-E', description: 'Meraki subscription', days: 21 };
  expect(fromCisco([license]).maxLeadTimeFormatted).toBe('Inmediato (Digital)');
  expect(fromCisco([physical, license]).result.items[1].transformedLeadTime).toBe('Entrega Digital (ED)');
});

it('el PDF imprime tres subtotales independientes cuando se repite una línea madre', async () => {
  const item = (lineNumber: string, cost: number) => ({ lineNumber, qty: 1, partNumber: 'QA-SKU', description: 'QA',
    precioVentaUnitario: cost, precioVentaExtendido: cost }) as EstimateLineItem;
  const { bytes } = await generateCommercialPdfBuffer({ items: [item('1.0', 100), item('2.0', 30), item('1.0', 50)],
    calculatedProductTotal: 180, fileName: 'qa.xlsx', headerInfo: { estimateId: 'QA', dealId: 'QA' } } as ProcessedEstimateResult,
    params, { groupByLine: true });
  const pdf = await PDFDocument.load(bytes);
  const contents = pdf.getPages().flatMap((page) => {
    const stream = page.node.Contents();
    return stream instanceof PDFArray ? stream.asArray().map((entry) => pdf.context.lookup(entry)) : [stream];
  }).filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map((stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode())).join('\n');
  const labels = [...contents.matchAll(/<([a-f0-9]+)> Tj/gi)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'));
  expect(labels.filter((label) => label.startsWith('Subtotal:'))).toEqual(['Subtotal: $100,00', 'Subtotal: $30,00', 'Subtotal: $50,00']);
});

it('conserva pendiente la verificación offline si no responde Cloud DB', async () => {
  const original = getActiveFirebaseConfig();
  const cache = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => cache.get(key) ?? null, setItem: (key: string, value: string) => cache.set(key, value),
    removeItem: (key: string) => cache.delete(key) });
  saveActiveFirebaseConfig({ projectId: 'qa-2583-offline', apiKey: 'fixture' });
  vi.stubGlobal('fetch', async () => Response.json({ success: false, error: 'Servicio temporalmente no disponible' }, { status: 503 }));
  try {
    const result = await detectAllOfflineConflicts([{ id: 'qa-estimate', action: 'save_estimate', createdAt: 1, retryCount: 0,
      payload: { record: { estimateId: 'QA-EST', dealId: 'NA', originalFileName: 'qa.xlsx' } } }], { bypassOfflineGate: true });
    expect(result.conflicts).toEqual([]);
    expect(result.unverified).toMatchObject([{ id: 'qa-estimate' }]);
  } finally { saveActiveFirebaseConfig(original); }
});
