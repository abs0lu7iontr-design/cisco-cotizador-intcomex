import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  generateCommercialPdfBuffer,
  generateExecutivePptxBuffer,
} from '../src/modules/estimate/nativeProposalExporter';
import {
  canUseExcelWebWorker,
  parseEstimateOffThread,
} from '../src/core/workers/excelWorkerClient';
import {
  clearTelemetryEvents,
  getTelemetryEvents,
  getTelemetrySummary,
  logTelemetry,
} from '../src/core/telemetryLogger';
import { useUiCommandStore } from '../src/core/stores/uiCommandStore';
import {
  buildLocalCatalogGroundingSnippet,
  GEMINI_BOM_RESPONSE_SCHEMA,
} from '../src/modules/configuriator/aiBomExtractor';
import {
  buildCiscoCcwDraftPayload,
  parseCiscoEoXApiRecords,
} from '../src/modules/ciscoApi/ciscoApiService';
import {
  sanitizePartnerQuotePayload,
  signPartnerQuoteToken,
  verifyPartnerQuoteToken,
} from '../functions/api/partner-quote';
import { executeMcpTool, MCP_TOOLS } from '../functions/api/mcp';
import type { ProcessedEstimateResult, QuoteParameters } from '../src/core/types';

const DEFAULT_PARAMS: QuoteParameters = {
  internacionPct: 7,
  arancelPct: 6,
  margenPct: 5,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function makeSampleResult(): ProcessedEstimateResult {
  return {
    fileName: 'Test_Partner_Cliente_Estimate_AB12345678CD.xlsx',
    headerInfo: {
      companyName: 'Partner Demo SpA',
      customerName: 'Minera Demo S.A.',
      address: 'Rosario Norte 615',
      city: 'Santiago',
      country: 'Chile',
      phone: '+56 2 2363 7100',
      estimateId: 'AB12345678CD',
      dealId: '98765432',
      priceList: 'Global Price List Latin America Availability (USD)',
      date: '2026-12-11',
    },
    items: [
      {
        rowIdx: 13,
        lineNumber: '1.0',
        partNumber: 'C9200L-24P-4X-E',
        smartAccountMandatory: 'No',
        description: 'Catalyst 9200L 24-port PoE+, 4 x 10G, Network Essentials',
        serviceDurationMonths: '',
        originalLeadTimeDays: 14,
        transformedLeadTime: '4 semanas a pedido',
        unitListPrice: 2000,
        pricingTerm: '',
        qty: 2,
        netCiscoUnit: 1000,
        discPct: 50,
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 70,
        costoArancel: 0,
        costoTotalUnitario: 1070,
        precioVentaUnitario: 1126.32,
        precioVentaExtendido: 2252.64,
      },
      {
        rowIdx: 14,
        lineNumber: '1.1',
        partNumber: 'C9200L-DNA-E-24-3Y',
        smartAccountMandatory: 'Yes',
        description: 'C9200L Cisco DNA Essentials, 24-port, 3 Year Term License',
        serviceDurationMonths: '36',
        originalLeadTimeDays: 0,
        transformedLeadTime: 'Digital',
        unitListPrice: 400,
        pricingTerm: '36 Months',
        qty: 2,
        netCiscoUnit: 200,
        discPct: 50,
        isIntangible: true,
        llevaArancel: false,
        costoInternacion: 0,
        costoArancel: 0,
        costoTotalUnitario: 200,
        precioVentaUnitario: 210.53,
        precioVentaExtendido: 421.06,
      },
    ],
    originalProductTotal: 2400,
    calculatedProductTotal: 2673.7,
    serviceTotal: 0,
    subscriptionTotal: 0,
    finalTotalPrice: 2673.7,
    headerRowIndex: 12,
  };
}

test('Improvement #5: Native Vector PDF (pdf-lib) & Editable PPTX (pptxgenjs) generate valid binary headers', async () => {
  const sample = makeSampleResult();

  const pdf = await generateCommercialPdfBuffer(sample, DEFAULT_PARAMS, {
    partnerName: 'Partner Demo SpA',
    clientName: 'Minera Demo S.A.',
    currency: 'USD',
  });
  assert.ok(pdf.bytes.byteLength > 1000, 'PDF buffer must be non-trivial');
  assert.equal(
    new TextDecoder().decode(pdf.bytes.slice(0, 5)),
    '%PDF-',
    'PDF must begin with %PDF- magic header'
  );
  assert.ok(pdf.pageCount >= 1);

  const pptx = await generateExecutivePptxBuffer(sample, DEFAULT_PARAMS, {
    partnerName: 'Partner Demo SpA',
    clientName: 'Minera Demo S.A.',
    currency: 'UF',
  });
  assert.ok(pptx.buffer.byteLength > 2000, 'PPTX buffer must be non-trivial');
  const pkHeader = new Uint8Array(pptx.buffer.slice(0, 2));
  assert.equal(pkHeader[0], 0x50); // 'P'
  assert.equal(pkHeader[1], 0x4b); // 'K' (ZIP container)
  assert.equal(pptx.slideCount, 4);
});

test('Improvement #1: Gemini Structured Outputs schema & local 2026 catalog RAG grounding work', () => {
  assert.equal(GEMINI_BOM_RESPONSE_SCHEMA.type, 'OBJECT');
  assert.ok(GEMINI_BOM_RESPONSE_SCHEMA.required.includes('items'));
  const grounding = buildLocalCatalogGroundingSnippet('Necesito reemplazar 4 switches WS-C2960X-24PS-L');
  assert.ok(
    grounding.includes('WS-C2960X-24PS-L') && grounding.includes('VIGENTE'),
    'Local RAG grounding must inject verified EOL replacement context'
  );
});

test('Improvement #2 & #7: Excel Worker gracefully falls back in Node/file:// & Zustand UI store isolates state', async () => {
  assert.equal(canUseExcelWebWorker(), false, 'Node runtime must use main-thread fallback');
  assert.equal(typeof parseEstimateOffThread, 'function');

  const store = useUiCommandStore.getState();
  store.setCommandPaletteOpen(true);
  assert.equal(useUiCommandStore.getState().isCommandPaletteOpen, true);
  store.setCommandPaletteOpen(false);
  store.setActivePeers([
    {
      sessionId: 'sess_1',
      username: 'pm_test',
      fullName: 'PM Test',
      estimateId: 'AB12345678CD',
      mode: 'editing',
      updatedAt: Date.now(),
    },
  ]);
  assert.equal(useUiCommandStore.getState().activePeers.length, 1);
  store.setActivePeers([]);
});

test('Improvement #10: Cisco EoX v5 API parser & CCW Draft payload builder', () => {
  const parsed = parseCiscoEoXApiRecords(
    {
      EOXRecord: [
        {
          EOLProductID: 'WS-C2960X-24PS-L',
          EndOfSaleDate: { value: '2021-10-31' },
          LastDateOfSupport: { value: '2027-10-31' },
          EOXMigrationDetails: { MigrationProductId: 'C9200L-24P-4G-E' },
          LinkToProductBulletinURL: 'https://www.cisco.com/c/en/us/products/eos-eol-notice.html',
        },
      ],
    },
    '2026-12-11T00:00:00.000Z'
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].isEol, true);
  assert.equal(parsed[0].migrationProductId, 'C9200L-24P-4G-E');
  assert.equal(parsed[0].source, 'cisco_eox_v5_live');

  const draft = buildCiscoCcwDraftPayload(
    [{ partNumber: 'c9200l-24p-4x-e', qty: 3 }],
    { estimateName: 'Proyecto Minera', dealId: '12345' }
  );
  assert.equal(draft.lines[0].sku, 'C9200L-24P-4X-E');
  assert.equal(draft.lines[0].quantity, 3);
});

test('Improvement #11: Partner Quote Portal HMAC signing & strict zero-cost-leakage sanitization', async () => {
  const sanitized = sanitizePartnerQuotePayload(
    {
      estimateId: 'AB12345678CD',
      dealId: '98765432',
      partnerName: 'Partner Demo',
      clientName: 'Cliente Final',
      items: [
        {
          lineNumber: '1.0',
          partNumber: 'C9200L-24P-4X-E',
          description: 'Switch',
          qty: 2,
          unitNetPrice: 1000, // confidential cost!
          costoFinal: 1070, // confidential cost!
          margenPct: 5, // confidential margin!
          precioVentaUnitario: 1126.32,
          precioVentaExtendido: 2252.64,
        },
      ],
    },
    'mskill',
    7
  );

  const serialized = JSON.stringify(sanitized);
  assert.ok(!serialized.includes('costoFinal'), 'Partner payload must NEVER contain costoFinal');
  assert.ok(!serialized.includes('unitNetPrice'), 'Partner payload must NEVER contain unitNetPrice');
  assert.ok(!serialized.includes('margenPct'), 'Partner payload must NEVER contain margenPct');

  const secret = 'test-partner-quote-secret-32-chars!!';
  const token = await signPartnerQuoteToken(sanitized, secret);
  const ok = await verifyPartnerQuoteToken(token, secret);
  assert.equal(ok.valid, true);
  assert.equal(ok.payload?.estimateId, 'AB12345678CD');

  const lastChar = token.slice(-1);
  const tampered = `${token.slice(0, -1)}${lastChar === '0' ? '1' : '0'}`;
  const bad = await verifyPartnerQuoteToken(tampered, secret);
  assert.equal(bad.valid, false);
});

test('Improvement #12: MCP Server tools execute Option A pricing & EOL catalog checks, Telemetry redacts secrets', () => {
  assert.equal(MCP_TOOLS.length, 3);
  const priceRes = executeMcpTool('calculate_cisco_price_option_a', {
    partNumber: 'CAB-ACA=',
    qty: 1,
    unitNetPriceUsd: 100,
    internacionPct: 7,
    arancelPct: 6,
    margenPct: 5,
    currency: 'USD',
  });
  assert.ok(!priceRes.isError);
  const pricedJson = JSON.parse(priceRes.content[0].text);
  // 100 * (1 + 0.07 + 0.06) = 113; 113 / 0.95 = 118.9473... -> 118.95
  assert.equal(pricedJson.unitCostFinalUsd, 113);
  assert.equal(pricedJson.unitSalePriceUsd, 118.95);

  const eolRes = executeMcpTool('validate_cisco_sku_eol', { sku: 'WS-C2960X-24PS-L' });
  const eolJson = JSON.parse(eolRes.content[0].text);
  assert.equal(eolJson.isEol, true);

  clearTelemetryEvents();
  logTelemetry('warn', 'TestMod', 'Error with key AIzaSySecretKeyValue1234567890', 'Bearer superSecretToken123456');
  const events = getTelemetryEvents();
  assert.equal(events.length, 1);
  assert.ok(!events[0].message.includes('AIzaSySecretKeyValue'));
  assert.ok(events[0].message.includes('[REDACTED]'));
  assert.ok(events[0].detail?.includes('[REDACTED]'));
  assert.equal(getTelemetrySummary().warnings, 1);
  clearTelemetryEvents();
});

test('Improvement #4, #6, #9: Cloudflare Workflows, Tauri v2 scaffold, Passkey Edge function & ESLint config exist', () => {
  for (const rel of [
    'cloudflare-workflows/src/index.ts',
    'cloudflare-workflows/wrangler.jsonc',
    'functions/api/passkey-auth.ts',
    'functions/api/partner-quote.ts',
    'functions/api/mcp.ts',
    'src-tauri/Cargo.toml',
    'src-tauri/tauri.conf.json',
    'src-tauri/src/lib.rs',
    'eslint.config.mjs',
    'vitest.config.ts',
  ]) {
    assert.ok(fs.existsSync(path.join(rootDir, rel)), `Expected file to exist: ${rel}`);
  }
  const ciscoProxySrc = fs.readFileSync(path.join(rootDir, 'functions/api/cisco-proxy.ts'), 'utf8');
  assert.ok(
    ciscoProxySrc.includes('`${authUrl}:${clientId}:${clientSecret}`'),
    'cisco-proxy OAuth token cache key must include clientSecret'
  );
});
