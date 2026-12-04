import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  normalizeEstimateHeaderInfo,
  parseEstimateWorkbook,
  createSampleEstimateWorkbook,
  synthesizeOfficialEstimateWorkbook,
} from '../src/core/excelEngine';
import { QuoteParameters, ProcessedEstimateResult } from '../src/core/types';

const TEST_PARAMS: QuoteParameters = {
  internacionPct: 7,
  arancelPct: 6,
  margenPct: 5,
};

async function runHeaderNormalizationTests() {
  console.log('🧪 Iniciando Pruebas de Normalización y No-Duplicación de Cabecera Excel...\n');

  // 1. Caso exacto reportado: registro con cabecera desplazada / contaminada
  const contaminated = normalizeEstimateHeaderInfo({
    customerName: 'Mauricio Skill | INTCOMEX CHILE SA',
    companyName: 'ROSARIO NORTE 615,PISO 6, SANTIAGO, CHILE',
    address: 'Ph no:+56 223637100',
    city: 'SANTIAGO, 0-0',
    country: 'Price Estimate for planning and information purposes only and is not a binding offer from Cisco.',
    phone: 'Date: 04-Sep-2026',
    estimateId: 'SH168647588EP',
    dealId: 'NA',
    priceList: 'Global Price List Latin America Availability (USD)',
    date: '',
  });

  assert.strictEqual(contaminated.customerName, 'Mauricio Skill');
  assert.strictEqual(contaminated.companyName, 'INTCOMEX CHILE SA');
  assert.strictEqual(contaminated.address, 'ROSARIO NORTE 615,PISO 6, SANTIAGO, CHILE');
  assert.strictEqual(contaminated.city, '');
  assert.strictEqual(contaminated.country, '');
  assert.strictEqual(contaminated.phone, 'Ph no:+56 223637100');
  assert.strictEqual(contaminated.date, 'Date: 04-Sep-2026');

  // También si ya venía concatenado "SANTIAGO, Price Estimate..." en address
  const doubleContaminated = normalizeEstimateHeaderInfo({
    customerName: 'Mauricio Skill | INTCOMEX CHILE SA | ROSARIO NORTE 615,PISO 6, SANTIAGO, CHILE',
    companyName: '',
    address:
      'Ph no:+56 223637100, SANTIAGO, Price Estimate for planning and information purposes only and is not a binding offer from Cisco.',
    city: 'SANTIAGO',
    country: 'Price Estimate for planning and information purposes only and is not a binding offer from Cisco.',
    phone: 'Date: 04-Sep-2026',
    estimateId: 'SH168647588EP',
    dealId: 'NA',
    priceList: 'Global Price List Latin America Availability (USD)',
    date: 'Date: 04-Sep-2026',
  });

  assert.strictEqual(doubleContaminated.customerName, 'Mauricio Skill');
  assert.strictEqual(doubleContaminated.companyName, 'INTCOMEX CHILE SA');
  assert.strictEqual(doubleContaminated.address, 'ROSARIO NORTE 615,PISO 6, SANTIAGO, CHILE');
  assert.ok(!doubleContaminated.address.includes('Price Estimate for planning'));
  assert.strictEqual(doubleContaminated.phone, 'Ph no:+56 223637100');

  // 2. Síntesis directa de Excel con header contaminado
  const fakeResult: ProcessedEstimateResult = {
    fileName: 'Estimate_SH168647588EP.xlsx',
    headerInfo: {
      customerName: 'Mauricio Skill | INTCOMEX CHILE SA',
      companyName: 'ROSARIO NORTE 615,PISO 6, SANTIAGO, CHILE',
      address: 'Ph no:+56 223637100',
      city: 'SANTIAGO, 0-0',
      country: 'Price Estimate for planning and information purposes only and is not a binding offer from Cisco.',
      phone: 'Date: 04-Sep-2026',
      estimateId: 'SH168647588EP',
      dealId: 'NA',
      priceList: 'Global Price List Latin America Availability (USD)',
      date: '',
    },
    items: [
      {
        rowIdx: 14,
        lineNumber: '1.0',
        partNumber: 'MS130R-8P',
        smartAccountMandatory: 'Optional',
        description: 'Meraki MS130R-8P Cloud Mgd Ruggedized 8GE 240W PoE Switch',
        serviceDurationMonths: '---',
        qty: 1,
        unitListPrice: 4000,
        pricingTerm: '',
        netCiscoUnit: 2788.78,
        discPct: 30,
        originalLeadTimeDays: 182,
        transformedLeadTime: '26 semanas a pedido',
        isIntangible: false,
        llevaArancel: false,
        costoInternacion: 100,
        costoArancel: 0,
        costoTotalUnitario: 2888.78,
        precioVentaUnitario: 2962.81,
        precioVentaExtendido: 2962.81,
      },
    ],
    originalProductTotal: 2788.78,
    calculatedProductTotal: 2962.81,
    serviceTotal: 0,
    subscriptionTotal: 0,
    finalTotalPrice: 2962.81,
    headerRowIndex: 13,
  };

  const synthBuf = await synthesizeOfficialEstimateWorkbook(fakeResult, TEST_PARAMS);
  const wb1 = new ExcelJS.Workbook();
  await wb1.xlsx.load(synthBuf as any);
  const ws1 = wb1.worksheets[0];

  assert.strictEqual(String(ws1.getCell('A3').value), 'Mauricio Skill | INTCOMEX CHILE SA');
  assert.strictEqual(String(ws1.getCell('A4').value), 'ROSARIO NORTE 615,PISO 6, SANTIAGO, CHILE');
  assert.strictEqual(String(ws1.getCell('A5').value), 'Ph no:+56 223637100');
  assert.strictEqual(
    String(ws1.getCell('A7').value),
    'Price Estimate for planning and information purposes only and is not a binding offer from Cisco.'
  );
  assert.strictEqual(String(ws1.getCell('A8').value), 'Date: 04-Sep-2026');
  assert.ok(!String(ws1.getCell('A4').value).includes('Price Estimate for planning'));

  // 3. Round-trip completo: Export -> Parse -> Export (2ª y 3ª generación)
  const sample = await createSampleEstimateWorkbook();
  const parsed1 = await parseEstimateWorkbook(sample.arrayBuffer, TEST_PARAMS, 'Sample.xlsx');
  const export1 = await synthesizeOfficialEstimateWorkbook(parsed1.result, TEST_PARAMS);
  const parsed2 = await parseEstimateWorkbook(export1, TEST_PARAMS, 'Export1.xlsx');
  const export2 = await synthesizeOfficialEstimateWorkbook(parsed2.result, TEST_PARAMS);

  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(export2 as any);
  const ws2 = wb2.worksheets[0];

  assert.strictEqual(String(ws2.getCell('A3').value), 'Mauricio Skill | INTCOMEX CHILE SA');
  assert.ok(
    !String(ws2.getCell('A4').value).includes('Price Estimate for planning') &&
      !String(ws2.getCell('A4').value).includes('Ph no:'),
    `A4 tras round-trip no debe contaminarse: ${String(ws2.getCell('A4').value)}`
  );
  assert.strictEqual(String(ws2.getCell('A5').value), 'Ph no:+56 223637100');
  assert.strictEqual(
    String(ws2.getCell('A7').value),
    'Price Estimate for planning and information purposes only and is not a binding offer from Cisco.'
  );
  assert.strictEqual(String(ws2.getCell('A8').value), 'Date: 09-Aug-2026');

  console.log('🎉 TODAS LAS PRUEBAS DE CABECERA EXCEL Y ROUND-TRIP PASARON AL 100%!');
}

runHeaderNormalizationTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Error en excelHeaderNormalization:', err);
    process.exit(1);
  });
