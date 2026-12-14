import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const timeoutMs = Number(process.env.QA_TEST_TIMEOUT_MS ?? 120_000);
if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
  throw new Error('QA_TEST_TIMEOUT_MS debe ser un número entero positivo.');
}

const defaultConcurrency = Math.max(2, Math.min(6, os.cpus().length || 4));
const requestedConcurrency = Number(process.env.QA_TEST_CONCURRENCY ?? defaultConcurrency);
const concurrency = Number.isSafeInteger(requestedConcurrency) && requestedConcurrency > 0
  ? requestedConcurrency
  : defaultConcurrency;

async function discoverSuites(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const suites = [];
  for (const entry of entries) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      suites.push(...await discoverSuites(filename));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      suites.push(path.relative(root, filename));
    }
  }
  return suites;
}

function runSuite(suite) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(process.execPath, ['--import', 'tsx', '--no-warnings', suite], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const outChunks = [];
    const errChunks = [];
    child.stdout?.on('data', (chunk) => outChunks.push(chunk));
    child.stderr?.on('data', (chunk) => errChunks.push(chunk));

    let timedOut = false;
    let launchError;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.once('error', (error) => {
      launchError = error;
    });
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      resolve({
        suite,
        code,
        signal,
        timedOut,
        launchError,
        durationMs: Date.now() - start,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });
  });
}

const discoveredSuites = (await discoverSuites(path.join(root, 'tests'))).sort();
const requestedSuites = process.argv.slice(2).map((suite) => path.normalize(suite));
for (const suite of requestedSuites) {
  if (!discoveredSuites.includes(suite)) throw new Error(`Suite no encontrada: ${suite}`);
}
const suites = requestedSuites.length > 0 ? [...new Set(requestedSuites)] : discoveredSuites;
if (suites.length === 0) throw new Error('No se encontraron suites en tests/.');

const wallStart = Date.now();
const failures = [];
const results = new Array(suites.length);
let nextIndex = 0;
let completed = 0;

async function worker() {
  while (true) {
    const idx = nextIndex++;
    if (idx >= suites.length) return;
    const suite = suites[idx];
    const result = await runSuite(suite);
    results[idx] = result;
    completed++;
    const ok = result.code === 0 && !result.timedOut && !result.launchError;
    const sec = (result.durationMs / 1000).toFixed(1);
    if (ok) {
      console.log(`✔ [${completed}/${suites.length}] ${suite} (${sec}s)`);
    } else {
      console.log(`✖ [${completed}/${suites.length}] ${suite} (${sec}s)`);
    }
  }
}

await Promise.all(
  Array.from({ length: Math.min(concurrency, suites.length) }, () => worker())
);

for (const result of results) {
  if (!result) continue;
  const ok = result.code === 0 && !result.timedOut && !result.launchError;
  if (ok) {
    if (requestedSuites.length > 0 && result.stdout.trim()) {
      process.stdout.write(result.stdout);
    }
    continue;
  }

  console.error(`\n=== FALLO: ${result.suite} ===`);
  if (result.stdout.trim()) process.stdout.write(result.stdout);
  if (result.stderr.trim()) process.stderr.write(result.stderr);
  let reason = result.launchError?.message ?? (result.signal || `código ${result.code}`);
  if (result.timedOut) reason = `tiempo agotado (${timeoutMs} ms)`;
  failures.push(`${result.suite} (${reason})`);
}

const totalSec = ((Date.now() - wallStart) / 1000).toFixed(1);
console.log(`\nQA · ${suites.length} suites (x${concurrency} paralelo en ${totalSec}s) · ${suites.length - failures.length} correctas · ${failures.length} fallidas`);
for (const failure of failures) console.error(`- ${failure}`);
process.exitCode = failures.length > 0 ? 1 : 0;
