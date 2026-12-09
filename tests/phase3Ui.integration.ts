import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, type Download } from 'playwright-core';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import React, { StrictMode, useState } from 'react';
    import {createRoot} from 'react-dom/client';
    import {MobileMenuDrawer} from './src/components/mobile/MobileMenuDrawer';
    import {TwoFactorModal} from './src/modules/security/TwoFactorModal';
    import {ParameterSidebar} from './src/components/ParameterSidebar';
    import {CiscoAutomatedProvider, useCiscoAutomatedStore} from './src/core/store';
    import {ForecastView} from './src/modules/forecast/ForecastView';
    import {FORECAST_36_COLUMNS} from './src/modules/forecast/forecastTypes';
    import {writeProjectScopedStorage} from './src/modules/cloud/firebaseConfig';
    import {LoginScreen} from './src/components/LoginScreen';
    import {ThemeProvider, useAppTheme} from './src/context/ThemeContext';
    import {setManualOfflineMode} from './src/core/storage/offlineModeManager';
    window.setQaOffline = setManualOfflineMode;
    function Harness() {
      const [drawer, setDrawer] = useState(false);
      const [otp, setOtp] = useState(false);
      const [view, setView] = useState('dashboard');
      const [forecast, setForecast] = useState(false);
      const [login, setLogin] = useState(false);
      const [params, setParams] = useState({internacionPct:7,arancelPct:6,margenPct:5});
      const {toggleTheme} = useAppTheme();
      const {toggleClientMode} = useCiscoAutomatedStore();
      const openForecast = () => {
        const date = new Intl.DateTimeFormat('en-GB').format(new Date()).replaceAll('/', '-');
        const record = Object.fromEntries(FORECAST_36_COLUMNS.map(({key, isMoney}) => [key, isMoney ? 0 : '']));
        Object.assign(record, {id:'FC-QA', partner:'Partner sintético QA', deal:'DEAL-QA-001',
          fechaCotizacion:date, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()});
        writeProjectScopedStorage('cisco_forecast_records_cache_v1', JSON.stringify([record]));
        setForecast(true);
      };
      return <><button onClick={() => setDrawer(true)}>Abrir menú QA</button>
        <button onClick={() => setOtp(true)}>Abrir 2FA QA</button>
        <button onClick={toggleTheme}>Cambiar tema QA</button>
        <button onClick={toggleClientMode}>Cambiar modo cliente QA</button>
        <button onClick={openForecast}>Abrir Forecast QA</button>
        <button onClick={() => setLogin(true)}>Abrir inicio de sesión QA</button>
        <output id="view">{view}</output><output id="margin">{params.margenPct}</output>
        <MobileMenuDrawer isOpen={drawer} onClose={() => setDrawer(false)} currentView={view}
          onSelectView={setView} currentUser={{username:'qa',role:'admin'}} onLogout={() => {}} />
        <TwoFactorModal isOpen={otp} username="qa" email="qa@example.invalid"
          geoInfo={{country:'CL',isChile:true,requires2FA:true}} onVerified={() => {}}
          onCancel={() => setOtp(false)} />
        <ParameterSidebar params={params} onChange={setParams} />
        {forecast && <ForecastView />}
        {login && <LoginScreen onLoginSuccess={() => {}} />}
      </>;
    }
    createRoot(document.getElementById('root')).render(<StrictMode><ThemeProvider><CiscoAutomatedProvider><Harness /></CiscoAutomatedProvider></ThemeProvider></StrictMode>);
  ` },
  loader: { '.js': 'jsx' },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"development"' },
  bundle: true, write: false, jsx: 'automatic', format: 'iife', external: ['node:fs', 'node:crypto'],
});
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
  await page.evaluate(() => localStorage.setItem('cisco_auth_security_state',
    JSON.stringify({ failedAttempts: 6, lockedUntil: Date.now() + 850 })));
  await page.getByRole('button', { name: 'Abrir inicio de sesión QA' }).click();
  await page.waitForFunction(() => (window as any).lockWrites >= 1);
  assert.equal(await page.evaluate(() => (window as any).lockWrites), 1);
  assert.deepEqual(errors, []);
  console.log('Chrome Strict Mode: menú, offline, foco, reapertura 2FA, margen, tema, modo cliente, dos CSV y vencimiento del bloqueo.');
} finally {
  await browser.close();
}
