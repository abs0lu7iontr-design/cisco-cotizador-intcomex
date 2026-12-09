import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { upgradeFirestoreUserLoginMetadata } from '../functions/lib/edgeAuth';
import { estimateSaveFeedback } from '../src/modules/cloud/estimateSaveFeedback';
import { extractBOMRequirementsFromInput, validateAiBomResult } from '../src/modules/configuriator/aiBomExtractor';
import { requestAdminUnlock, verifyTwoFactorOtp } from '../src/modules/security/twoFactorService';

const options = { version: 'v2' };
const local = estimateSaveFeedback({ success: true, syncStatus: 'LOCAL_ONLY' }, { ...options, privateLocal: true });
assert.equal(local.kind, 'local');
assert.match(local.message, /este PC/);
assert.equal(estimateSaveFeedback({ success: true, syncStatus: 'LOCAL_ONLY' }, options).kind, 'error');
assert.equal(estimateSaveFeedback({ success: false }, options).kind, 'error');
assert.match(estimateSaveFeedback({ success: false }, options).message, /confirmar dónde/);
assert.equal(estimateSaveFeedback({ success: false, syncStatus: 'PENDING_SYNC' }, options).kind, 'queued');
assert.match(estimateSaveFeedback({ success: false, syncStatus: 'UNCERTAIN_COMMIT' }, options).message, /aún no confirmó/);
assert.equal(estimateSaveFeedback({ success: true, syncStatus: 'SYNCED' }, options).kind, 'synced');
assert.equal(validateAiBomResult([{ suggestedActiveSku: 'C9300-24T', quantity: 2, termYears: 3, unitListPriceUsd: 100 }]).items.length, 1);
for (const invalid of [{ rawMentionedSku: 123 }, { quantity: -2 }, { termYears: '3 años' },
  { unitListPriceUsd: 'CLP 3000' }, { aiSubItems: [{ partNumber: '', qtyMultiplier: 2 }] }]) {
  assert.throws(() => validateAiBomResult({ items: [invalid] }), /IA devolvió/);
}

const input = { text: 'Cotizar 2 equipos C9300-24T' };
const aiAttempts: string[] = [];
const started = performance.now();
const retried = await extractBOMRequirementsFromInput(input, {
  explicitApiKey: 'synthetic-qa-key',
  totalTimeoutMs: 3000,
  disableLocalFallback: true,
  fetchImpl: async (url) => {
    aiAttempts.push(new URL(String(url)).pathname);
    if (aiAttempts.length === 1) return Response.json({ error: 'Temporalmente no disponible' }, { status: 503 });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      clientName: 'QA', items: [{ suggestedActiveSku: 'C9300-24T', quantity: 2 }],
    }) }] } }] });
  },
});
assert.equal(retried.terminationReason, 'SUCCESS');
assert.equal(aiAttempts.length, 2);
assert.notEqual(aiAttempts[0], aiAttempts[1]);
console.log(`IA simulada: ${aiAttempts.length} intentos y éxito en ${Math.round(performance.now() - started)} ms.`);

const abort = new AbortController();
const cancelled = extractBOMRequirementsFromInput(input, {
  explicitApiKey: 'synthetic-qa-key',
  signal: abort.signal,
  fetchImpl: (_url, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    abort.abort();
  }),
});
await assert.rejects(cancelled, { kind: 'USER_ABORTED' });

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = JSON.stringify({
  client_email: 'phase3@example.invalid',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const originalFetch = globalThis.fetch;
const originalWarn = console.warn;
const logs: unknown[][] = [];
try {
  assert.equal(await upgradeFirestoreUserLoginMetadata('test-project', 'tester'), 'skipped');
  console.warn = (...args) => { logs.push(args); };
  let outcome: 'success' | 'http-error' | 'offline' = 'success';
  globalThis.fetch = async (_input, init) => {
    if (init?.method === 'POST') return Response.json({ access_token: 'mock', expires_in: 3600 });
    assert.equal(init?.method, 'PATCH');
    assert.ok(init?.signal);
    if (outcome === 'offline') throw new TypeError('network off');
    return Response.json({}, { status: outcome === 'success' ? 200 : 503 });
  };
  assert.equal(await upgradeFirestoreUserLoginMetadata('test-project', 'tester', undefined, config), 'saved');
  outcome = 'http-error';
  assert.equal(await upgradeFirestoreUserLoginMetadata('test-project', 'tester', undefined, config), 'failed');
  outcome = 'offline';
  assert.equal(await upgradeFirestoreUserLoginMetadata('test-project', 'tester', undefined, config), 'failed');
  assert.deepEqual(logs.map((entry) => entry[1]), [{ status: 503 }, { type: 'TypeError' }]);
  globalThis.fetch = async () => new Response('<h1>Unavailable</h1>', { status: 503 });
  const otp = await verifyTwoFactorOtp('tester', '000000');
  assert.equal(otp.success, false);
  assert.match(otp.error ?? '', /HTTP 503/);
  const unlock = await requestAdminUnlock('tester', 'phase3@example.invalid', {
    country: 'CL', city: 'Santiago', region: 'RM', ip: '127.0.0.1', isChile: true, requires2FA: true,
  });
  assert.equal(unlock.success, false);
  assert.match(unlock.message, /HTTP 503/);
} finally {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
}
console.log('Fase 3: detalle de guardado, HTTP 503 y pérdida de red observables.');
