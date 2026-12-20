import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, type Download } from 'playwright-core';
import * as XLSX from 'xlsx';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import React, { StrictMode, useState } from 'react';
    import {createRoot} from 'react-dom/client';
    import {MobileMenuDrawer} from './src/components/mobile/MobileMenuDrawer';
    import {TwoFactorModal} from './src/modules/security/TwoFactorModal';
    import {ParameterSidebar} from './src/components/ParameterSidebar';
    import {CiscoAutomatedProvider, useCiscoAutomatedStore} from './src/core/store';
    import {ForecastView} from './src/modules/forecast/ForecastView';
    import {DsvView} from './src/modules/dsv/DsvView';
    import {getForecastRecords} from './src/modules/forecast/forecastStorage';
    import {getLocalDsvCache} from './src/modules/cloud/firestoreService';
    import {FORECAST_36_COLUMNS} from './src/modules/forecast/forecastTypes';
    import {CcwrQuoteView} from './src/modules/ccwrQuote/CcwrQuoteView';
    import {getCcwrQuoteHistory} from './src/modules/ccwrQuote/ccwrStorage';
    import {writeProjectScopedStorage} from './src/modules/cloud/firebaseConfig';
    import {LoginScreen} from './src/components/LoginScreen';
    import {ThemeProvider, useAppTheme} from './src/context/ThemeContext';
    import {setManualOfflineMode} from './src/core/storage/offlineModeManager';
    window.setQaOffline = setManualOfflineMode;
    window.getQaForecast = () => getForecastRecords(true);
    window.getQaCcwr = getCcwrQuoteHistory;
    window.getQaDsv = getLocalDsvCache;
    function Harness() {
      const [drawer, setDrawer] = useState(false);
      const [otp, setOtp] = useState(false);
      const [view, setView] = useState('dashboard');
      const [forecast, setForecast] = useState(false);
      const [ccwr, setCcwr] = useState(false);
      const [dsv, setDsv] = useState(false);
      const [login, setLogin] = useState(false);
      const [params, setParams] = useState({internacionPct:7,arancelPct:6,margenPct:5});
      const {toggleTheme} = useAppTheme();
      const {toggleClientMode, setCurrentUser, setPendingCcwrFile} = useCiscoAutomatedStore();
      window.openRedirectedCcwr = (bytes) => {
        setPendingCcwrFile({buffer: Uint8Array.from(bytes).buffer, fileName: 'ccwr-redirected.xlsx'});
        setCcwr(true);
      };
      const openForecast = () => {
        const date = new Intl.DateTimeFormat('en-GB').format(new Date()).replaceAll('/', '-');
        const record = Object.fromEntries(FORECAST_36_COLUMNS.map(({key, isMoney}) => [key, isMoney ? 0 : '']));
        Object.assign(record, {id:'FC-QA', partner:'Partner sintético QA', deal:'DEAL-QA-001',
          fechaCotizacion:date, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()});
        writeProjectScopedStorage('cisco_forecast_records_cache_v1', JSON.stringify([record]));
        setCurrentUser({username:'qa',full_name:'QA',role:'admin'});
        setForecast(true);
      };
      return <><button onClick={() => setDrawer(true)}>Abrir menú QA</button>
        <button onClick={() => setOtp(true)}>Abrir 2FA QA</button>
        <button onClick={toggleTheme}>Cambiar tema QA</button>
        <button onClick={toggleClientMode}>Cambiar modo cliente QA</button>
        <button onClick={openForecast}>Abrir Forecast QA</button>
        <button onClick={() => setCcwr(true)}>Abrir CCW-R QA</button>
        <button onClick={() => setDsv(true)}>Abrir DSV QA</button>
        <button onClick={() => setLogin(true)}>Abrir inicio de sesión QA</button>
        <output id="view">{view}</output><output id="margin">{params.margenPct}</output>
        <MobileMenuDrawer isOpen={drawer} onClose={() => setDrawer(false)} currentView={view}
          onSelectView={setView} currentUser={{username:'qa',role:'admin'}} onLogout={() => {}} />
        <TwoFactorModal isOpen={otp} username="qa" email="qa@example.invalid"
          geoInfo={{country:'CL',isChile:true,requires2FA:true}} onVerified={() => {}}
          onCancel={() => setOtp(false)} />
        <ParameterSidebar params={params} onChange={setParams} />
        {forecast && <ForecastView />}
        {ccwr && <section id="qa-ccwr"><CcwrQuoteView /></section>}
        {dsv && <section id="qa-dsv"><DsvView /></section>}
        {login && <LoginScreen onLoginSuccess={() => {}} />}
      </>;
    }
    createRoot(document.getElementById('root')).render(<StrictMode><ThemeProvider><CiscoAutomatedProvider><Harness /></CiscoAutomatedProvider></ThemeProvider></StrictMode>);
  ` },
  loader: { '.js': 'jsx' },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"development"' },
  bundle: true, write: false, jsx: 'automatic', format: 'iife', external: ['node:fs', 'node:crypto'],
});

function ccwrFixture(quoteNumber: string): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['Quote Number', quoteNumber], ['Quote Name', 'QA Servicios'], ['Buy Method', 'Distribution'],
    ['Deal ID', '97550000'],
    ['Product Number', 'Product Description', 'PAK/Serial Number', 'Service Level Description',
      'SKU', 'Quantity', 'Unit List Price', 'Extended Net Price'],
    ['C9200-24T-E', 'Equipo QA', 'SERIE-QA', 'SmartNet', 'CON-SNT-C920024E', 2, 800, 600],
  ]), 'CCW-R');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => route.request().url().startsWith('http://localhost:4189/')
    ? route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    : route.abort());
  await page.route('**/api/send-2fa-otp', (route) => route.fulfill({
    status: 503, contentType: 'text/html', body: '<h1>Unavailable</h1>',
  }));
  await page.goto('http://localhost:4189/');
  await page.evaluate(() => {
    const prototype = Storage.prototype;
    const original = prototype.setItem;
    (window as any).themeWrites = 0;
    (window as any).clientModeWrites = 0;
    (window as any).lockWrites = 0;
    (window as any).revokedDownloads = [];
    const revoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url) => {
      (window as any).revokedDownloads.push(url);
      revoke(url);
    };
    prototype.setItem = function (key, value) {
      if (key === 'cisco_app_theme') (window as any).themeWrites++;
      if (key === 'cisco_client_presentation_mode') (window as any).clientModeWrites++;
      if (key === 'cisco_auth_security_state' && JSON.parse(value).lockedUntil === 0) (window as any).lockWrites++;
      original.call(this, key, value);
    };
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const menuButton = page.getByRole('button', { name: 'Abrir menú QA' });
  await menuButton.click();
  const drawer = page.getByRole('dialog', { name: 'Menú de navegación' });
  await drawer.getByRole('button', { name: 'Cerrar menú' }).waitFor({ timeout: 3000 });
  await drawer.getByRole('button', { name: 'Cerrar menú' }).focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await drawer.evaluate((el) => el.contains(document.activeElement)), true);
  await page.keyboard.press('Tab');
  assert.equal(await drawer.getByRole('button', { name: 'Cerrar menú' }).evaluate((el) => el === document.activeElement), true);
  await page.evaluate(() => (window as any).setQaOffline(true));
  await drawer.getByText('OFFLINE', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });
  assert.equal(await menuButton.evaluate((el) => el === document.activeElement), true);
  await menuButton.click();
  await drawer.getByRole('button', { name: /historial/i }).first().click();
  assert.equal(await page.locator('#view').textContent(), 'estimates');

  const otpButton = page.getByRole('button', { name: 'Abrir 2FA QA' });
  await otpButton.click();
  const otp = page.getByRole('textbox', { name: 'Código de verificación' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Código de verificación');
  await page.keyboard.press('Escape');
  assert.equal(await otpButton.evaluate((el) => el === document.activeElement), true);
  await otpButton.click();
  await otp.fill('ABC123');
  await page.getByRole('button', { name: 'Verificar e Ingresar' }).click();
  const otpAlert = page.getByRole('alert').filter({ hasText: 'HTTP 503' });
  assert.match(await otpAlert.ariaSnapshot(), /alert:[\s\S]*HTTP 503/);
  await page.keyboard.press('Escape');

  const margin = page.getByRole('textbox', { name: 'Margen de ganancia' });
  await margin.fill('');
  assert.equal(await page.locator('#margin').textContent(), '5');
  await margin.fill('8,5');
  await margin.press('Enter');
  assert.equal(await page.locator('#margin').textContent(), '8.5');
  await margin.fill('2');
  await margin.press('Escape');
  assert.equal(await margin.inputValue(), '8.5');
  const previousThemeWrites = await page.evaluate(() => (window as any).themeWrites);
  await page.getByRole('button', { name: 'Cambiar tema QA' }).click();
  assert.equal(await page.evaluate(() => (window as any).themeWrites), previousThemeWrites + 1);
  const previousClientModeWrites = await page.evaluate(() => (window as any).clientModeWrites);
  await page.getByRole('button', { name: 'Cambiar modo cliente QA' }).click();
  assert.equal(await page.evaluate(() => (window as any).clientModeWrites), previousClientModeWrites + 1);
  await page.getByRole('button', { name: 'Abrir Forecast QA' }).click();
  await page.getByText('Partner sintético QA', { exact: true }).first().waitFor();
  const exportCsv = page.getByTitle('Exportar las 36 columnas a Excel/CSV');
  const downloads: Download[] = [];
  for (let i = 0; i < 2; i++) {
    const initiated = page.waitForEvent('download');
    await exportCsv.click();
    downloads.push(await initiated);
  }
  const csvContents = await Promise.all(downloads.map(async (download) => {
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }));
  assert.equal(csvContents[0], csvContents[1]);
  assert.equal(csvContents[0].split(/\r?\n/)[0].split(',').length, 36);
  assert.match(csvContents[0], /"DEAL-QA-001"/);
  await page.waitForFunction(() => new Set((window as any).revokedDownloads).size >= 2);

  await page.getByRole('button', { name: 'Importar Excel / Sheets' }).click();
  await page.getByPlaceholder(/o pega texto CSV\/TSV aquí/).fill('Deal\tSO\tObservación\nDEAL-QA-001\tSO-QA-001\t"QA, primera línea\nsegunda línea"');
  await page.getByRole('button', { name: 'Importar Sheets/Texto' }).click();
  await page.getByText(/se enriquecieron 1 registros existentes/).waitFor();
  const forecast = await page.evaluate(() => (window as any).getQaForecast());
  const imported = forecast.filter((record: any) => record.deal === 'DEAL-QA-001');
  assert.equal(imported.length, 1);
  assert.equal(imported[0].id, 'FC-QA');
  assert.equal(imported[0].so, 'SO-QA-001');
  assert.equal(imported[0].observacion, 'QA, primera línea\nsegunda línea');
  await page.getByRole('button', { name: 'Importar Sheets/Texto' }).waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: 'Abrir CCW-R QA' }).click();
  await page.locator('#qa-ccwr input[type=file]').setInputFiles({
    name: 'ccwr-direct.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: ccwrFixture('920000011'),
  });
  await page.getByText(/#920000011 cargada con éxito/).waitFor();
  await page.evaluate((bytes) => (window as any).openRedirectedCcwr(bytes), [...ccwrFixture('920000012')]);
  await page.getByText(/#920000012 cargada con éxito/).waitFor();
  const ccwrHistory = await page.evaluate(() => (window as any).getQaCcwr());
  assert.deepEqual(ccwrHistory.map((quote: any) => [quote.headerInfo.quoteNumber, quote.items.length,
    quote.summary.totalPrecioVenta]), [['920000012', 1, 631.58], ['920000011', 1, 631.58]]);

  await page.getByRole('button', { name: 'Abrir DSV QA' }).click();
  const dsvBook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(dsvBook, XLSX.utils.aoa_to_sheet([
    ['AUTHORIZATION NUMBER', 'RESELLER NAME', 'ENDUSER NAME', 'LINE#', 'CISCO SKU',
      'QUANTITY', 'LIST_PRICE', 'UNIT NET PRICE', 'DISTI DISCOUNT'],
    ['89771504', 'Partner QA', 'Cliente QA', '1.0', 'C9300-48P-A', 2, 100, 58, 42],
    ['89771504', 'Partner QA', 'Cliente QA', '2.0', 'C9200L-24P-4G-E', 4, 200, 116, 42],
  ]), 'Deal BOM');
  const dsv = page.locator('#qa-dsv');
  const bomBuffer = XLSX.write(dsvBook, { type: 'buffer', bookType: 'xlsx' });
  await page.evaluate(String.raw`(() => {
    const bytes = ${JSON.stringify([...bomBuffer])};
    const mail = (body) => 'Subject: DSV QA\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + body + '\r\n';
    const folders = {
      cisco: [
        new File([Uint8Array.from(bytes)], '89771504_QA_BOM.xlsx'),
        new File([mail('Deal ID: 89771504\r\nEnd Customer Address: Avenida QA 123, Santiago')], 'cisco_89771504.eml'),
      ],
      jorge: [new File([mail('Deal ID: 89771504\r\nPO: 300001\r\nSO: 210827191')], 'jorge_89771504.eml')],
    };
    window.showDirectoryPicker = async () => ({
      getDirectoryHandle: async (name) => ({
        async *entries() {
          for (const file of folders[name]) yield [file.name, { kind: 'file', getFile: async () => file }];
        },
      }),
    });
  })()`);
  await dsv.getByRole('button', { name: 'Bandeja OneDrive' }).click();
  await dsv.getByRole('button', { name: 'Escaneo Rápido (Local)' }).click();
  await dsv.getByRole('button', { name: 'Generar DSV', exact: true }).click();
  assert.equal(await dsv.getByPlaceholder('Ej. 120542228').inputValue(), '210827191');
  assert.equal(await dsv.getByPlaceholder('Ej. 327649').inputValue(), '300001');
  await dsv.getByRole('button', { name: 'Cerrar', exact: true }).click();

  const otherBom = XLSX.utils.book_new();
  const otherRows = XLSX.utils.sheet_to_json<unknown[]>(dsvBook.Sheets['Deal BOM'], { header: 1 });
  otherRows.slice(1).forEach((row) => { row[0] = '89771503'; });
  XLSX.utils.book_append_sheet(otherBom, XLSX.utils.aoa_to_sheet(otherRows), 'Deal BOM');
  await dsv.locator('input[type=file]').first().setInputFiles({
    name: '89771503_QA_BOM.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(otherBom, { type: 'buffer', bookType: 'xlsx' }),
  });
  await dsv.getByRole('button', { name: 'Generar DSV Excel (48 Cols)' }).click();
  assert.equal(await dsv.getByPlaceholder('Ej. 120542228').inputValue(), '');
  assert.equal(await dsv.getByPlaceholder('Ej. 327649').inputValue(), '');
  assert.equal(await dsv.getByPlaceholder('85890781').inputValue(), '89771503');
  await dsv.getByRole('button', { name: 'Cerrar', exact: true }).click();

  await dsv.locator('input[type=file]').first().setInputFiles({
    name: '89771504_QA_BOM.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: bomBuffer,
  });
  const excludeDsv = dsv.getByRole('button', { name: 'Excluir línea 1.0 C9300-48P-A de esta compra' });
  const restoreDsv = dsv.getByRole('button', { name: 'Restaurar línea 1.0 C9300-48P-A' });
  await excludeDsv.click();
  await restoreDsv.waitFor();
  assert.equal(await excludeDsv.count(), 0);
  await restoreDsv.click();
  await excludeDsv.waitFor();
  assert.equal(await restoreDsv.count(), 0);
  await excludeDsv.click();
  await dsv.getByRole('button', { name: 'Generar DSV Excel (48 Cols)' }).click();
  await dsv.getByText(/Líneas excluidas para esta compra parcial \(1\)/).waitFor();
  await dsv.getByPlaceholder('Ej. 120542228').fill('210827195');
  await dsv.getByPlaceholder('Ej. 327649').fill('428159');
  await dsv.getByPlaceholder('Ej. XCL007919').fill('XCL007919');
  const dsvDownload = page.waitForEvent('download');
  await dsv.getByRole('button', { name: 'Descargar Plantilla DSV (48 Columnas)' }).click();
  const dsvStream = await (await dsvDownload).createReadStream();
  const dsvChunks: Buffer[] = [];
  for await (const chunk of dsvStream) dsvChunks.push(chunk);
  const exportedDsv = XLSX.read(Buffer.concat(dsvChunks), { type: 'buffer' });
  const dsvRows = XLSX.utils.sheet_to_json<unknown[]>(exportedDsv.Sheets[exportedDsv.SheetNames[0]], { header: 1 });
  assert.equal(dsvRows.length, 2);
  assert.equal(dsvRows[1][4], 'C9200L-24P-4G-E');
  assert.equal(String(dsvRows[1][11]), '89771504');
  await page.waitForFunction(() => (window as any).getQaDsv().some((record) => record.soNumber === '210827195'));
  const archivedDsv = await page.evaluate(() => (window as any).getQaDsv().find((record) => record.soNumber === '210827195'));
  assert.equal(archivedDsv.items.length, 1);
  assert.equal(archivedDsv.financialSummary.totalReportedNetPrice, 464);

  await dsv.getByRole('button', { name: 'Descargar Plantilla DSV (48 Columnas)' }).waitFor();
  await page.evaluate(`(() => {
    window.cancelledDsvSaves = 0;
    window.pywebview = { api: {
      save_estimate_structured: async () => ({ success: false, error: 'QA · destino estructurado no disponible' }),
      save_binary_file: async () => {
        window.cancelledDsvSaves++;
        return { success: false, cancelled: true };
      },
    } };
  })()`);
  await dsv.getByPlaceholder('Ej. 120542228').fill('210827196');
  await dsv.getByRole('button', { name: 'Descargar Plantilla DSV (48 Columnas)' }).click();
  await page.waitForFunction(() => (window as any).cancelledDsvSaves === 1);
  await dsv.getByRole('button', { name: 'Descargar Plantilla DSV (48 Columnas)' }).waitFor();
  assert.equal(await page.evaluate(() => (window as any).getQaDsv().some((record) => record.soNumber === '210827196')), false);
  await page.evaluate(() => { delete (window as any).pywebview; });
  await dsv.getByRole('button', { name: 'Cerrar', exact: true }).click();

  await page.evaluate(() => localStorage.setItem('cisco_auth_security_state',
    JSON.stringify({ failedAttempts: 6, lockedUntil: Date.now() + 850 })));
  await page.getByRole('button', { name: 'Abrir inicio de sesión QA' }).click();
  await page.waitForFunction(() => (window as any).lockWrites >= 1);
  assert.equal(await page.evaluate(() => (window as any).lockWrites), 1);
  assert.deepEqual(errors, []);
  console.log('Chrome Strict Mode: navegación, margen, Forecast, historial CCW-R y exclusión/restauración de compras parciales DSV.');
} finally {
  await browser.close();
}
