import { expect, it, vi } from 'vitest';
import { onRequestGet, onRequestPost } from '../../functions/api/partner-quote';

const fixtures = vi.hoisted(() => ({
  quote: { creator: { username: 'qa-pm' }, estimateId: 'QA-EST', dealId: 'QA-DEAL', partnerName: 'Partner QA' },
  version: { items: [{ partNumber: 'QA-SKU', qty: 2, precioVentaUnitario: 116, precioVentaExtendido: 232 }] },
  receipts: new Map<string, Record<string, unknown>>(),
  consumedAuthorizations: new Set<string>(),
  patches: [] as Array<{ path: string; fields: Record<string, unknown> }>,
  email: { recipient: '', code: '' },
}));

vi.mock('../../functions/lib/edgeAuth', async (original) => ({
  ...await original<typeof import('../../functions/lib/edgeAuth')>(),
  verifyEdgeSessionToken: async () => ({ valid: true, username: 'qa-pm', role: 'pm' }),
  checkEdgeRateLimit: async () => ({ allowed: true }),
  consumeEdgeAuthorization: async (id: string, expiration: number) => {
    if (!id || expiration <= Math.floor(Date.now() / 1000)) return false;
    if (fixtures.consumedAuthorizations.has(id)) return false;
    fixtures.consumedAuthorizations.add(id);
    return true;
  },
}));
vi.mock('../../functions/lib/readServiceRecord', () => ({
  readServiceRecord: async (_env: unknown, path: string) => {
    if (path === 'estimates/est_QA') return fixtures.quote;
    if (path === 'estimates/est_QA/versions/v1') return fixtures.version;
    if (path === 'governance_partner_contacts/est_QA') return { active: true, emails: ['partner@example.test'] };
    return fixtures.receipts.get(path);
  },
  readServiceRecordDetailed: async (_env: unknown, path: string) => {
    if (path === 'system_security_policy/default') return { status: 'not_found' as const };
    return { status: 'not_found' as const };
  },
  createServiceRecord: async (_env: unknown, collection: string, id: string, receipt: Record<string, unknown>) => {
    const path = `${collection}/${id}`;
    if (fixtures.receipts.has(path)) return 'exists';
    fixtures.receipts.set(path, receipt);
    return 'created';
  },
  patchServiceRecord: async (_env: unknown, path: string, fields: Record<string, unknown>) => {
    fixtures.patches.push({ path, fields });
    return true;
  },
}));
vi.mock('../../functions/api/send-2fa-otp', () => ({
  dispatchEmail: async (address: string, _subject: string, html: string) => {
    fixtures.email.recipient = address;
    fixtures.email.code = html.match(/<strong>(\d{6})<\/strong>/)?.[1] || '';
    return { success: true };
  },
}));

it('publica el importe de la revisión y registra una sola conformidad del destinatario', async () => {
  const kv = new Map();
  const env = {
    FIREBASE_SERVICE_ACCOUNT_JSON: 'mocked', RESEND_API_KEY: 'mocked',
    PARTNER_QUOTE_SECRET: 'qa-partner-signing-placeholder-in-tests',
    EDGE_SECURITY_KV: { get: async (key: string) => kv.get(key), put: async (key: string, data: string) => kv.set(key, data),
      delete: async (key: string) => { kv.delete(key); } },
  };
  const url = 'https://qa.example.test/api/partner-quote';
  const tasks: Promise<unknown>[] = [];
  const send = (body: Record<string, unknown>) => onRequestPost({ env, waitUntil: (task: Promise<unknown>) => tasks.push(task), request: new Request(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }) } as unknown as Parameters<typeof onRequestPost>[0]);
  const created = await send({ sourceId: 'est_QA', versionTag: 'v1', recipientEmail: 'partner@example.test', totalSaleUsd: 999 });
  expect(created.status).toBe(200);
  const { token } = await created.json() as { token: string };
  const get = () => onRequestGet({ env, request: new Request(`${url}?token=${encodeURIComponent(token)}`) } as unknown as Parameters<typeof onRequestGet>[0]);
  expect(await (await get()).json()).toEqual({ success: true, requiresVerification: true });
  expect((await send({ sourceId: 'est_QA', versionTag: 'v1', recipientEmail: 'other@example.test' })).status).toBe(403);
  const codeResponse = await send({ action: 'send-confirmation-code', token });
  expect(codeResponse.status).toBe(200);
  expect(fixtures.email.recipient).toBe('partner@example.test');
  const { challenge } = await codeResponse.json() as { challenge: unknown };
  expect((await send({ action: 'confirm', token })).status).toBe(403);
  const verification = { action: 'verify-view', token, challenge, code: fixtures.email.code };
  const verified = await send(verification);
  expect(verified.status).toBe(200);
  const { access, quote } = await verified.json() as { access: unknown; quote: Record<string, unknown> };
  expect(quote).toMatchObject({ totalSaleUsd: 232 });
  expect(quote).not.toHaveProperty('recipientEmail');
  const acceptance = { action: 'confirm', token, access };
  const result = await send(acceptance);
  expect(result.status).toBe(200);
  const receipt = await result.json() as {
    confirmationReceiptId: string;
    quoteContentHash: string;
    retentionUntil: string;
    legalBasis: string;
  };
  expect(receipt.quoteContentHash).toMatch(/^[a-f0-9]{64}$/);
  expect(receipt.legalBasis).toBe('Ley-19799-FES-OTP');
  expect(Date.parse(receipt.retentionUntil)).toBeGreaterThan(Date.now() + 5 * 365 * 86_400_000);
  expect(fixtures.patches.some((p) => p.path === 'estimates/est_QA' && p.fields.legalHold === true)).toBe(true);
  const storedReceipt = Array.from(fixtures.receipts.entries()).find(([k]) => k.startsWith('partner_quote_receipts/'))?.[1];
  expect(storedReceipt).toMatchObject({
    totalSaleUsd: 232,
    quoteContentHash: receipt.quoteContentHash,
    legalBasis: 'Ley-19799-FES-OTP',
  });
  expect(await (await send(acceptance)).json()).toMatchObject({ confirmationReceiptId: receipt.confirmationReceiptId, alreadyConfirmed: true });
  // Reutilizar el mismo código OTP ya consumido debe rechazarse con 403 (anti-replay)
  expect((await send(verification)).status).toBe(403);
  // Solicitar un nuevo código OTP permite volver a ver el comprobante de conformidad
  const freshCodeRes = await send({ action: 'send-confirmation-code', token });
  expect(freshCodeRes.status).toBe(200);
  const { challenge: freshChallenge } = await freshCodeRes.json() as { challenge: unknown };
  expect(await (await send({ action: 'verify-view', token, challenge: freshChallenge, code: fixtures.email.code })).json()).toMatchObject({
    quote: { totalSaleUsd: 232, confirmationReceiptId: receipt.confirmationReceiptId, quoteContentHash: receipt.quoteContentHash },
  });
  expect((await send({ action: 'revoke', token })).status).toBe(200);
  expect((await get()).status).toBe(403);
  await Promise.all(tasks);
});
