import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/core/storage/sqliteStorageEngine';",
    resolveDir: process.cwd(),
  },
  write: false, bundle: true, format: 'iife', platform: 'browser', globalName: 'sqliteQa',
  external: ['node:fs', 'node:crypto'],
});
const browser = await chromium.launch({
  channel: process.env.SQLITE_QA_BROWSER_CHANNEL ?? 'chrome',
  headless: true,
});
try {
  for (const backend of ['opfs', 'indexeddb'] as const) {
    const context = await browser.newContext();
    await context.route('http://localhost:4187/**', (route) => route.fulfill({
      body: '<!doctype html><title>SQLite QA</title>', contentType: 'text/html',
    }));
    async function open() {
      const page = await context.newPage();
      await page.goto('http://localhost:4187/');
      if (backend === 'indexeddb') await page.evaluate(() => {
        Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined });
      });
      await page.addScriptTag({ content: outputFiles[0].text });
      return page;
    }
    const a = await open();
    const b = await open();
    await context.setOffline(true);
    const write = (page: typeof a, key: string, value: string) =>
      page.evaluate(([k, v]) => (window as any).sqliteQa.sqliteSet('keyval', k, v), [key, value]);
    const read = (page: typeof a, key: string) =>
      page.evaluate((k) => (window as any).sqliteQa.sqliteGet('keyval', k), key);
    const [wroteA, wroteB] = await Promise.all([write(a, 'only-a', 'A'), write(b, 'only-b', 'B')]);
    assert.equal(wroteA, true);
    assert.equal(wroteB, true);
    await Promise.all([a.close(), b.close()]);
    await context.setOffline(false);
    const c = await open();
    const d = await open();
    await context.setOffline(true);
    assert.equal(await read(c, 'only-a'), 'A');
    assert.equal(await read(c, 'only-b'), 'B');
    assert.equal(await read(d, 'only-a'), 'A');
    assert.equal(await write(c, 'only-a', 'A2'), true);
    await assert.rejects(write(d, 'only-a', 'A3'), /cambió en otra pestaña/);
    assert.equal(await read(d, 'only-a'), 'A2');
    assert.equal(await d.evaluate(() => (window as any).sqliteQa.sqliteDelete('keyval', 'only-a')), true);
    assert.equal(await read(c, 'only-a'), null);
    assert.equal(await c.evaluate(() => (window as any).sqliteQa.sqliteRun(
      'INSERT INTO cisco_kv_store VALUES (?, ?, ?, ?)', ['keyval', 'raw-sql', '123', 'now']
    )), true);
    assert.equal(await read(d, 'raw-sql'), 123);
    const backup = await c.evaluate(() => Array.from((window as any).sqliteQa.exportSqliteBinary() as Uint8Array));
    assert.equal(await write(d, 'added-after-backup', 'temporary'), true);
    assert.equal(await c.evaluate((bytes) => (window as any).sqliteQa.importSqliteDatabase(Uint8Array.from(bytes)), backup), true);
    assert.equal(await read(d, 'added-after-backup'), null);
    assert.equal(await read(d, 'raw-sql'), 123);
    if (backend === 'opfs') {
      await d.evaluate(() => {
        Object.defineProperty(navigator, 'locks', { value: undefined });
      });
      await assert.rejects(write(d, 'unsafe', 'discarded'), /no puede coordinar pestañas/);
      await context.setOffline(false);
      await d.reload();
      await d.addScriptTag({ content: outputFiles[0].text });
      await context.setOffline(true);
    }

    // Close a queued writer before it owns the lock. Its unconfirmed changes must never appear.
    const held = c.evaluate(async () => navigator.locks.request('cisco-sqlite:cisco_automated.sqlite', () => {
      return new Promise<void>((resolve) => { (window as any).releaseSqliteLock = resolve; });
    }));
    await c.waitForFunction(() => typeof (window as any).releaseSqliteLock === 'function');
    const pending = write(d, 'abandoned', 'never confirmed').catch(() => false);
    await d.waitForFunction(async () => (await navigator.locks.query()).pending?.some(
      (lock) => lock.name === 'cisco-sqlite:cisco_automated.sqlite'
    ));
    await d.close();
    await c.evaluate(() => (window as any).releaseSqliteLock());
    await held;
    assert.equal(await pending, false);
    assert.equal(await read(c, 'abandoned'), null);
    assert.equal(await write(c, 'after-close', 'confirmed'), true);
    await c.close();
    await context.setOffline(false);
    const e = await open();
    await context.setOffline(true);
    assert.equal(await read(e, 'after-close'), 'confirmed');
    assert.equal(await read(e, 'only-b'), 'B');
    await context.close();
    console.log(`SQLite en navegador offline: ${backend}, escrituras, conflicto, cierre y reapertura verificados`);
  }
} finally {
  await browser.close();
}
