import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const timeoutMs = Number(process.env.QA_TEST_TIMEOUT_MS ?? 120_000);
if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
  throw new Error('QA_TEST_TIMEOUT_MS debe ser un número entero positivo.');
}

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
    const child = spawn(process.execPath, ['--import', 'tsx', '--no-warnings', suite], {
      cwd: root,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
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
      resolve({ suite, code, signal, timedOut, launchError });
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

const failures = [];
for (const [index, suite] of suites.entries()) {
  console.log(`\n[${index + 1}/${suites.length}] ${suite}`);
  const result = await runSuite(suite);
  if (result.code === 0 && !result.timedOut && !result.launchError) continue;

  let reason = result.launchError?.message ?? (result.signal || `código ${result.code}`);
  if (result.timedOut) reason = `tiempo agotado (${timeoutMs} ms)`;
  failures.push(`${suite} (${reason})`);
}

console.log(`\nQA · ${suites.length} suites · ${suites.length - failures.length} correctas · ${failures.length} fallidas`);
for (const failure of failures) console.error(`- ${failure}`);
process.exitCode = failures.length > 0 ? 1 : 0;
