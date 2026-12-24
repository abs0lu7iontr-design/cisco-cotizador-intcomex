import { expect, it, vi } from 'vitest';
import { onRequestGet, onRequestPost } from '../../functions/api/partner-quote';

const fixtures = vi.hoisted(() => ({
  quote: { creator: { username: 'qa-pm' }, estimateId: 'QA-EST', dealId: 'QA-DEAL', partnerName: 'Partner QA' },
  version: { items: [{ partNumber: 'QA-SKU', qty: 2, precioVentaUnitario: 116, precioVentaExtendido: 232 }] },
  receipts: new Map<string, unknown>(),
  email: { recipient: '', code: '' },
}));

vi.mock('../../functions/lib/edgeAuth', async (original) => ({
  ...await original<typeof import('../../functions/lib/edgeAuth')>(),
  verifyEdgeSessionToken: async () => ({ valid: true, username: 'qa-pm', role: 'pm' }),
  checkEdgeRateLimit: async () => ({ allowed: true }),
}));
vi.mock('../../functions/lib/readServiceRecord', () => ({
  readServiceRecord: async (_env: unknown, path: string) => {
    if (path === 'estimates/est_QA') return fixtures.quote;
    if (path === 'estimates/est_QA/versions/v1') return fixtures.version;
    return fixtures.receipts.get(path);
  },
  createServiceRecord: async (_env: unknown, collection: string, id: string, receipt: unknown) => {
    const path = `${collection}/${id}`;
    if (fixtures.receipts.has(path)) return 'exists';
    fixtures.receipts.set(path, receipt);
    return 'created';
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
    EDGE_SECURITY_KV: { get: async (key: string) => kv.get(key), put: async (key: string, data: string) => kv.set(key, data) },
  };
  const url = 'https://qa.example.test/api/partner-quote';
  const send = (body: Record<string, unknown>) => onRequestPost({ env, request: new Request(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }) } as unknown as Parameters<typeof onRequestPost>[0]);
  const created = await send({ sourceId: 'est_QA', versionTag: 'v1', recipientEmail: 'partner@example.test', totalSaleUsd: 999 });
  expect(created.status).toBe(200);
  const { token } = await created.json() as { token: string };
  const codeResponse = await send({ action: 'send-confirmation-code', token });
  expect(codeResponse.status).toBe(200);
  expect(fixtures.email.recipient).toBe('partner@example.test');
  const { challenge } = await codeResponse.json() as { challenge: unknown };
  const acceptance = { action: 'confirm', token, challenge, code: fixtures.email.code };
  const result = await send(acceptance);
  expect(result.status).toBe(200);
  const receipt = await result.json() as { confirmationReceiptId: string };
  expect(await (await send(acceptance)).json()).toMatchObject({ confirmationReceiptId: receipt.confirmationReceiptId, alreadyConfirmed: true });
  const shared = await onRequestGet({ env,
    request: new Request(`${url}?token=${encodeURIComponent(token)}`),
  } as unknown as Parameters<typeof onRequestGet>[0]);
  const { quote } = await shared.json() as { quote: Record<string, unknown> };
  expect(quote).toMatchObject({ totalSaleUsd: 232, confirmationReceiptId: receipt.confirmationReceiptId });
  expect(quote).not.toHaveProperty('recipientEmail');
});
