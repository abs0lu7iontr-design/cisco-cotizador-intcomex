import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

import { canUserAccessEstimate, canWrite, isAdminRole } from '../src/utils/accessControl';
import { sanitizeExcelText, sanitizeCsvCell, sanitizeSafeMailtoUrl } from '../src/utils/exportSanitizers';
import { checkIsIntangible, solveGoalSeekParameters, recalculateEstimateResult } from '../src/core/calculations';
import { calculateCcwrGoalSeekMargin, recalculateCcwrQuote } from '../src/modules/ccwrQuote/ccwrPricingEngine';
import { generateCcwrQuoteExcel } from '../src/modules/ccwrQuote/ccwrExcelExporter';
import { sanitizeAndMigrateSettings, buildGeminiGenerateContentUrl } from '../src/modules/configuriator/aiProviderManager';
import { normalizeSpacedCiscoSkus, extractWithLocalDeterministicEngine } from '../src/modules/configuriator/aiBomExtractor';
import { findGoldenTemplate } from '../src/modules/configuriator/goldenTemplates';
import { resolveChassisRule } from '../src/modules/configuriator/catalogRules';
import { parseCiscoEoXApiRecords } from '../src/modules/ciscoApi/ciscoApiService';
import { mapCiscoStatusToBoStage } from '../src/modules/ciscoApi/ciscoOrdersService';
import { parseFastTrackDateRange } from '../src/modules/fasttrack/fastTrackParser';
import { extractDecodedEmailBody, parseJorgeEml } from '../src/modules/dsv/ingestion/emlParser';
import { buildEdgeCorsHeaders } from '../src/utils/edgeCors';
import type { CcwrHeaderInfo, CcwrLineItem, CcwrQuoteParameters } from '../src/modules/ccwrQuote/ccwrTypes';

async function runTests() {
  console.log('🧪 Iniciando Suite de Regresión Auditoría Forense v2.37.3 (6 Streams)...\n');

  // 1. Stream 1 — CORS, Secrets & Edge Security
  const previewToProdHeaders = buildEdgeCorsHeaders(
    new Request('https://cisco-automated.pages.dev/api/session-auth', {
      headers: { Origin: 'https://develop.cisco-automated.pages.dev' },
    })
  );
  assert.strictEqual(
    previewToProdHeaders['Access-Control-Allow-Credentials'],
    undefined,
    'Subdominio preview no debe recibir Access-Control-Allow-Credentials hacia producción'
  );
  const sameOriginHeaders = buildEdgeCorsHeaders(
    new Request('https://develop.cisco-automated.pages.dev/api/session-auth', {
      headers: { Origin: 'https://develop.cisco-automated.pages.dev' },
    })
  );
  assert.strictEqual(sameOriginHeaders['Access-Control-Allow-Credentials'], 'true');
  assert.strictEqual(
    buildEdgeCorsHeaders(
      new Request('https://develop.cisco-automated.pages.dev/api/session-auth', {
        headers: { Origin: 'https://foo.cloudfront.net.evil.com' },
      })
    )['Access-Control-Allow-Origin'],
    undefined
  );

  // 2. Stream 2 — Firestore Rules & Storage
  const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('isNotViewer'), 'firestore.rules debe bloquear escritura a rol viewer');
  const syncQueueCode = fs.readFileSync(path.join(rootDir, 'src/core/storage/offlineSyncQueue.ts'), 'utf8');
  assert.ok(syncQueueCode.includes('enqueueChain'), 'offlineSyncQueue debe serializar encolados');
  const conflictCode = fs.readFileSync(path.join(rootDir, 'src/core/storage/offlineConflictDetector.ts'), 'utf8');
  assert.ok(!conflictCode.includes('_OFFLINE_SYNC'), 'Version tags offline no deben contener _OFFLINE_SYNC rechazado por reglas');

  // 3. Stream 3 — Core Pricing, Excel, CSV & Sanitization
  assert.strictEqual(sanitizeExcelText('=CMD()'), "'=CMD()");
  assert.strictEqual(sanitizeExcelText('\t=1+1'), "'\t=1+1");
  assert.strictEqual(sanitizeExcelText('-125.50'), '-125.50');
  assert.strictEqual(sanitizeCsvCell('\t+2+2'), '"\'\t+2+2"');
  assert.strictEqual(sanitizeCsvCell('\r@SUM(A1)'), '"\'\r@SUM(A1)"');
  assert.strictEqual(sanitizeSafeMailtoUrl('mailto:%E0%A4%A@cisco.com'), '#');
  assert.strictEqual(sanitizeSafeMailtoUrl('mailto:user@cisco.com?subject=Hola%0aBcc:evil@x.com'), '#');
  assert.strictEqual(
    sanitizeSafeMailtoUrl('mailto:partner@cisco.com?subject=Cotizacion%20CCW'),
    'mailto:partner@cisco.com?subject=Cotizacion%20CCW'
  );

  // Hardware chassis mentioning DNA Essentials in description must remain tangible (NOT intangible)
  assert.strictEqual(
    checkIsIntangible('C9200L-24P-4G-E', 'Catalyst 9200L 24P PoE+ Switch with DNA Essentials'),
    false,
    'Chasis físico C9200L con mención DNA en descripción debe ser Hardware Tangible'
  );

  // Goal Seek: rechazar target_price > currentTotal y cuadrar target_price < currentTotal incluso con rowIdx === 0
  const itemsForGs = [
    {
      rowIdx: 0,
      lineNumber: '1.0',
      partNumber: 'C9200L-24T-4G-E',
      smartAccountMandatory: 'No',
      description: 'Switch 24T',
      serviceDurationMonths: '',
      originalLeadTimeDays: 20,
      transformedLeadTime: '4 semanas',
      unitListPrice: 2000,
      pricingTerm: '1',
      qty: 1,
      netCiscoUnit: 1000,
      discPct: 50,
      isIntangible: false,
      llevaArancel: false,
      costoInternacion: 70,
      costoArancel: 0,
      costoTotalUnitario: 1070,
      precioVentaUnitario: 1126.32,
      precioVentaExtendido: 1126.32,
    },
  ];
  const baseParams = { internacionPct: 7, arancelPct: 6, margenPct: 5 };
  const gsAbove = solveGoalSeekParameters(itemsForGs, 1500, 'target_price', baseParams);
  assert.strictEqual(gsAbove.success, false, 'Goal Seek debe rechazar target_price > currentTotal');

  const gsDown = solveGoalSeekParameters(itemsForGs, 1080, 'target_price', baseParams);
  assert.ok(gsDown.success && (gsDown.newMargenPct ?? 5) < 5, 'Goal Seek debe reducir margen/internación hacia $1080');
  const dummyResult = {
    fileName: 'test.xlsx',
    headerInfo: {
      customerName: 'Cliente',
      companyName: 'Partner',
      address: '',
      city: 'Santiago',
      country: 'Chile',
      phone: '',
      estimateId: 'EST1',
      dealId: 'NA',
      priceList: 'GLUS',
      date: '2026-12-13',
    },
    items: itemsForGs,
    originalProductTotal: 1000,
    calculatedProductTotal: 1126.32,
    serviceTotal: 0,
    subscriptionTotal: 0,
    totalItemsCount: 1,
    intangiblesCount: 0,
    arancelCount: 0,
    finalTotalPrice: 1126.32,
    headerRowIndex: 13,
  };
  const gsRecalc = recalculateEstimateResult(dummyResult, {
    internacionPct: gsDown.newInternacionPct ?? 7,
    arancelPct: gsDown.newArancelPct ?? 6,
    margenPct: gsDown.newMargenPct ?? 5,
  });
  assert.ok(Math.abs(gsRecalc.calculatedProductTotal - (gsDown.achievedTotal ?? 0)) < 0.05);

  // Stream 4 — CCW-R Worksheet 'S/N' safety & Cap 99% & Zero Qty
  const ccwrBaseItem: CcwrLineItem = {
    id: '1',
    lineNumber: 1.0,
    productNumber: 'C9200L-24P-4G-E',
    productDescription: 'Switch 24P',
    serialNumber: 'SN123',
    serviceLevel: 'SNT',
    serviceLevelDescription: 'SmartNet 8x5xNBD',
    serviceSku: 'CON-SNT-C9200L2P',
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    durationMonths: 12,
    quantity: 0,
    unitListPrice: 100,
    proratedListPrice: 100,
    totalDiscounts: 0,
    extendedNetPrice: 0,
    unitNetPrice: 100,
    endCustomerId: 'CUST1',
    endCustomerName: 'Cliente',
    endCustomerAddress: 'Santiago',
    isServiceOrLicense: true,
    costoNetoUnitario: 100,
    costoArancel: 0,
    costoInternacion: 0,
    costoTotalUnitario: 100,
    precioVentaUnitario: 0,
    precioVentaExtendido: 0,
  };
  const ccwrParams: CcwrQuoteParameters = {
    margenPct: 5,
    internacionPct: 0,
    arancelPct: 0,
    sellerName: 'Mauricio Skill',
    companyName: 'INTCOMEX SA',
    companyAddress: 'Rosario Norte 615, SANTIAGO',
    sellerPhone: '+56 9 88226530',
  };
  const ccwrZero = recalculateCcwrQuote([ccwrBaseItem], ccwrParams);
  assert.strictEqual(ccwrZero.summary.totalPrecioVenta, 0, 'Qty=0 en CCW-R debe producir venta $0');

  const ccwrOneItem: CcwrLineItem = {
    ...ccwrBaseItem,
    id: '2',
    quantity: 1,
    extendedNetPrice: 100,
    unitNetPrice: 100,
  };
  const ccwrOneRecalc = recalculateCcwrQuote([ccwrOneItem], ccwrParams);
  const ccwrHeader: CcwrHeaderInfo = { quoteNumber: 'S/N', quoteName: 'Test CCW-R' };
  const ccwrXlsxBuf = await generateCcwrQuoteExcel(
    ccwrOneRecalc.calculatedItems,
    ccwrHeader,
    ccwrParams,
    ccwrOneRecalc.summary
  );
  const wbVerify = new ExcelJS.Workbook();
  await wbVerify.xlsx.load(ccwrXlsxBuf);
  assert.ok(wbVerify.worksheets.length === 1 && !wbVerify.worksheets[0].name.includes('/'), 'Nombre hoja CCW-R debe sanitizar "/"');

  const ccwrGs = calculateCcwrGoalSeekMargin([ccwrOneItem], 5000, ccwrParams);
  assert.ok(ccwrGs.targetMarginPct <= 99, 'CCW-R Goal Seek soporta hasta 99% sin dispararse ni desalinearse');

  // Stream 4 — EML MIME split with nested LF-only body
  const emlBody = extractDecodedEmailBody(
    'Subject: Deal 123\r\nFrom: test@cisco.com\r\n\r\nFirst line\n\nBody paragraph\nDeal ID: 99887766'
  );
  assert.ok(emlBody.includes('First line') && emlBody.includes('Body paragraph'));
  const emlJorge = parseJorgeEml(
    'Subject: Deal 123\r\nFrom: test@cisco.com\r\n\r\nFirst line\n\nBody paragraph\nDeal ID: 99887766'
  );
  assert.strictEqual(emlJorge.dealId, '99887766');

  // 5. Stream 5 — Preventa IA, Fast Track & Cisco APIs
  const migratedAi = sanitizeAndMigrateSettings({
    preferredOrder: ['gemini'],
    useCiscoOfficialGrounding: true,
    autoFallbackToLocal: true,
    keys: [{ id: '1', provider: 'gemini', label: 'G', apiKey: 'AIzaTest123456', model: 'gemini-3.8-flash', enabled: true }],
  });
  assert.strictEqual(migratedAi.keys[0].model, 'gemini-2.5-flash');
  assert.strictEqual(
    buildGeminiGenerateContentUrl('gemini-2.5-flash', 'AIzaTest', { omitQueryKey: true }),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
  );

  assert.strictEqual(normalizeSpacedCiscoSkus('C9200L 24T E'), 'C9200L-24T-4G-E');
  const localDataOnly = extractWithLocalDeterministicEngine('Cotizar 2 unidades de C9200L 24T E');
  assert.strictEqual(localDataOnly.items[0].suggestedActiveSku, 'C9200L-24T-4G-E');
  assert.strictEqual(localDataOnly.items[0].isPoe, false);

  // Golden Template & Catalog rules must NOT hijack C9300-24P-E -> C9300-24P-A
  assert.notStrictEqual(findGoldenTemplate('C9300-24P-E')?.parentSku, 'C9300-24P-A');
  assert.strictEqual(resolveChassisRule('C9300-24P-E')?.parentSku, 'C9300-24P-E');

  // EoX API error handling (no false "Live Active" on API error) & Future EoS not expired yet
  const eoxErrParsed = parseCiscoEoXApiRecords({
    EOXRecord: [{ EOXInputValue: 'C9200L-24P-4G-E', EOXError: { ErrorID: 'API_ERR_500' } }],
  });
  assert.strictEqual(eoxErrParsed.length, 0, 'Errores EOXError transitorios no deben cachearse como activos');
  const futureEox = parseCiscoEoXApiRecords({
    EOXRecord: [{ EOLProductID: 'C9200L-24P-4G-E', EndOfSaleDate: { value: '2099-12-31' } }],
  });
  assert.strictEqual(futureEox[0]?.isEol, false, 'Fecha EndOfSale futura no debe marcarse como ya EOL');

  // Cisco Orders CANCELLED should map to OC_RECEIVED (never BOOKED)
  assert.strictEqual(mapCiscoStatusToBoStage('CANCELLED'), 'OC_RECEIVED');
  assert.strictEqual(mapCiscoStatusToBoStage('DELIVERED'), 'SHIPPED_COURIER');

  // FastTrack date parsing (ISO & US MM/DD/YYYY)
  const ftRange = parseFastTrackDateRange('04/15/2026 - 2027-03-31');
  assert.ok(ftRange && typeof ftRange.validFrom === 'number' && typeof ftRange.validUntil === 'number');
  const fromDate = new Date(ftRange!.validFrom);
  const untilDate = new Date(ftRange!.validUntil);
  assert.strictEqual(fromDate.getFullYear(), 2026);
  assert.strictEqual(fromDate.getMonth(), 3); // Abril (0-indexed)
  assert.strictEqual(fromDate.getDate(), 15);
  assert.strictEqual(untilDate.getFullYear(), 2027);
  assert.strictEqual(untilDate.getMonth(), 2); // Marzo
  assert.strictEqual(untilDate.getDate(), 31);

  // 6. Stream 6 — RBAC & Privacy & Desktop & Build
  const adminUser = { username: 'mskill', role: 'admin' };
  const viewerUser = { username: 'lectura', role: 'viewer' };
  const pmUser = { username: 'pm1', role: 'pm' };
  assert.strictEqual(isAdminRole(adminUser), true);
  assert.strictEqual(canWrite(viewerUser), false);
  assert.strictEqual(canWrite(pmUser), true);

  const localOnlyEst = { creator: { username: 'pm1' }, isLocalOnly: true, isRestricted: true };
  assert.strictEqual(canUserAccessEstimate(localOnlyEst, pmUser), true);
  assert.strictEqual(
    canUserAccessEstimate(localOnlyEst, adminUser),
    false,
    'isLocalOnly pertenece estrictamente al propietario incluso frente a otros usuarios'
  );
  const restrictedEst = { creator: { username: 'pm1' }, isRestricted: true, allowedUsers: ['pm2'] };
  assert.strictEqual(canUserAccessEstimate(restrictedEst, { username: 'pm2', role: 'pm' }), true);
  assert.strictEqual(canUserAccessEstimate(restrictedEst, { username: 'pm3', role: 'pm' }), false);

  const desktopPy = fs.readFileSync(path.join(rootDir, 'desktop_app/desktop_window.py'), 'utf8');
  assert.ok(desktopPy.includes('def save_estimate_structured('), 'desktop_window.py debe definir save_estimate_structured');
  const prepDeploy = fs.readFileSync(path.join(rootDir, 'scripts/prepare_deploy.js'), 'utf8');
  assert.ok(prepDeploy.includes('wrangler.json'), 'prepare_deploy.js debe excluir wrangler.json de dist-pages');
  const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
  assert.ok(readme.includes('v2.37.3') && readme.includes('Opción A'), 'README.md debe estar actualizado a v2.37.3');

  console.log('\n🎉 Todas las verificaciones de regresión v2.37.3 pasaron exitosamente.');
}

runTests().catch((err) => {
  console.error('❌ Error en suite de regresión v2.37.3:', err);
  process.exit(1);
});
