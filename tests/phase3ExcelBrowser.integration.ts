import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import * as XLSX from 'xlsx';
import fixture from './fixtures/excel-compatibility.json';

const webRoot = path.resolve(process.env.QA_WEB_ROOT || 'dist');
const web = new URL('http://localhost:4199/');
const portable = pathToFileURL(path.resolve(process.env.QA_PORTABLE_HTML || 'dist-portable/index.html'));
const mimeTypes: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
};
const headers = ['Line Number', 'Part Number', 'Smart Account Mandatory', 'Description',
  'Service Duration (Months)', 'Lead Time (Days)', 'Unit List Price', 'Pricing Term', 'Qty',
  'Unit Net Price', 'Disc (%)', 'Extended Net Price'];
const rows = [[], ['Price Estimate'], ['QA Partner'], ['QA Cliente'], [], [], [], [], [], [], [],
  ['08-Dec-2026', '', '', '', '', '', '', '', '', '', '', fixture.estimateId],
  ['', '', '', '', '', '', '', '', '', '', '', fixture.dealId], [], [], [], headers,
  ['1.0', fixture.sku, 'No', 'Equipo QA', '-', 175, fixture.list, '', fixture.qty, fixture.net, 50, fixture.net * fixture.qty]];
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Price Estimate');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const { label, url, offline } of [
    { label: 'Web', url: web, offline: false }, { label: 'Portable offline', url: portable, offline: true },
  ]) {
    for (const { format, extension } of [{ format: 'xlsx', extension: 'xlsx' }, { format: 'biff8', extension: 'xls' }] as const) {
      const context = await browser.newContext({ offline, serviceWorkers: 'block', locale: 'es-CL' });
      try {
        await context.route(/^https?:\/\//, async (route) => {
          const request = new URL(route.request().url());
          if (request.origin !== web.origin) return route.abort();
          const pathname = request.pathname === '/' ? '/index.html' : request.pathname;
          const file = path.resolve(webRoot, `.${pathname}`);
          if (!file.startsWith(webRoot + path.sep)) return route.abort();
          try {
            const body = await readFile(file);
            return await route.fulfill({ body, contentType: mimeTypes[path.extname(file)] });
          } catch {
            return route.fulfill({ status: 404, body: '' });
          }
        });
        await context.addInitScript({ content: `
          localStorage.setItem('cisco_manual_offline_mode_v1', 'true');
          window.pywebview = { api: { get_current_user: async () => ({ username: 'qa_local', full_name: 'QA Local', role: 'admin' }) } };
        ` });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const entry = new URL(url);
        entry.searchParams.set('view', 'upload');
        await page.goto(entry.href, { waitUntil: 'domcontentloaded' });
        try {
          await page.getByText('Subir y Clasificar Estimate Cisco CCW').waitFor({ timeout: 18000 });
        } catch (error) {
          throw new Error(`${label} .${extension}: ${errors.join('; ')} ${(await page.locator('body').innerText()).slice(0, 500)}`, { cause: error });
        }
        await page.locator('input[type=file]').first().setInputFiles({
          name: `QA_Estimate.${extension}`,
          mimeType: 'application/octet-stream',
          buffer: XLSX.write(workbook, { bookType: format, type: 'buffer' }),
        });
        await page.getByText(fixture.sku, { exact: true }).first().waitFor({ timeout: 15000 });
        const formattedTotal = fixture.expectedTotal.toLocaleString('en-US');
        const totalFormats = [formattedTotal, formattedTotal.replace(/[.,]/g, (separator) => separator === ',' ? '.' : ',')];
        const exactAmount = new RegExp(`(?:${totalFormats.map((amount) => amount.replace(/[.,]/g, '\\$&')).join('|')})`);
        await page.getByText(exactAmount).first().waitFor({ state: 'attached', timeout: 10000 });
        assert.deepEqual(errors, []);
        console.log(`${label} .${extension}: SKU y total de USD ${fixture.expectedTotal}.`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
