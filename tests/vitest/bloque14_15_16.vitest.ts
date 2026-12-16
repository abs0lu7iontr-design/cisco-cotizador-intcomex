import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { mintEdgeSessionToken, sha256Hex } from '../../functions/lib/edgeAuth';
import { verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { onRequestPost as passkeyOnRequestPost } from '../../functions/api/passkey-auth';
import { onRequestPost as sessionAuthOnRequestPost } from '../../functions/api/session-auth';
import { onRequestPost as mcpOnRequestPost } from '../../functions/api/mcp';
import { calculateDsvPrices } from '../../src/modules/dsv/dsvEngine';
import { recalculateCcwrQuote } from '../../src/modules/ccwrQuote/ccwrPricingEngine';
import { DEFAULT_CCWR_PARAMS, type CcwrLineItem } from '../../src/modules/ccwrQuote/ccwrTypes';
import { useQuoterActiveStore } from '../../src/core/stores/quoterActiveStore';

describe('Cisco Automated v2.43.0 — Regresiones Bloques 14, 15 & 16', () => {
  it('passkey-auth bloquea revocación IDOR de credenciales ajenas con HTTP 403', async () => {
    const kvStore = new Map<string, string>();
    const env: any = {
      EDGE_SESSION_SECRET: 'test-edge-session-secret-0123456789abcdef',
      EDGE_SECURITY_KV: {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvStore.set(k, v);
        },
        delete: async (k: string) => {
          kvStore.delete(k);
        },
      },
    };

    const foreignCredId = 'cred-owned-by-alice-123456789';
    const credHash = await sha256Hex(foreignCredId);
    kvStore.set(`passkey:alice:${credHash}`, JSON.stringify({ credentialId: foreignCredId }));
    kvStore.set(`passkey-cid:${credHash}`, JSON.stringify({ username: 'alice' }));

    const bobSession = await mintEdgeSessionToken('bob', 'user', env);
    expect(bobSession).not.toBeNull();

    const req = new Request('https://cisco-automated.pages.dev/api/passkey-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://cisco-automated.pages.dev',
        Authorization: `Bearer ${bobSession!.token}`,
      },
      body: JSON.stringify({ action: 'revoke', credentialId: foreignCredId }),
    });

    const res = await passkeyOnRequestPost({ request: req, env } as any);
    expect(res.status).toBe(403);
    expect(kvStore.has(`passkey:alice:${credHash}`)).toBe(true);
    expect(kvStore.has(`passkey-cid:${credHash}`)).toBe(true);
  });

  it('session-auth rechaza desktopClient falso en host estricto sin DESKTOP_BRIDGE_SECRET', async () => {
    const req = new Request('https://cisco-automated.pages.dev/api/session-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'CiscoAutomatedDesktop/2.43.0',
      },
      body: JSON.stringify({
        username: 'mskill',
        password: 'wrong-password',
        desktopClient: true,
      }),
    });

    const res = await sessionAuthOnRequestPost({
      request: req,
      env: {
        EDGE_SESSION_SECRET: 'test-edge-session-secret-0123456789abcdef',
        TURNSTILE_SECRET_KEY: 'test-turnstile-secret-0123456789abcdef',
      },
    } as any);

    expect(res.status).toBe(403);
    const json: any = await res.json();
    expect(json.success).toBe(false);
  });

  it('mcp cumple JSON-RPC 2.0 (rechaza batch con 400 y método inexistente con 200/-32601)', async () => {
    const env: any = {
      EDGE_SESSION_SECRET: 'test-edge-session-secret-0123456789abcdef',
      MCP_API_KEY: 'mcp-secret-token-for-vitest',
    };

    const batchReq = new Request('https://cisco-automated.pages.dev/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mcp-secret-token-for-vitest',
      },
      body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }]),
    });
    const batchRes = await mcpOnRequestPost({ request: batchReq, env } as any);
    expect(batchRes.status).toBe(400);

    const unknownReq = new Request('https://cisco-automated.pages.dev/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mcp-secret-token-for-vitest',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'non_existent_method' }),
    });
    const unknownRes = await mcpOnRequestPost({ request: unknownReq, env } as any);
    expect(unknownRes.status).toBe(200);
    const unknownJson: any = await unknownRes.json();
    expect(unknownJson.error?.code).toBe(-32601);
  });

  it('dsvEngine calcula años reales (< 12 meses) y usa unitNetPrice/extendedNetPrice si falta durationNetPrice', () => {
    const serviceResult = calculateDsvPrices('CON-SNT-C9200L24', 1200, 0, 1, 'service', {
      partNumber: 'CON-SNT-C9200L24',
      qty: 1,
    });
    expect(serviceResult.effectiveCategory).toBe('service');
    expect(serviceResult.reportedProductUnitPrice).toBeCloseTo(756, 2);
    expect(serviceResult.reportedNetPrice).toBeCloseTo(100, 2);
    expect(serviceResult.durationDisplay).toBe('1m');

    const fallbackHardware = calculateDsvPrices('C9200L-24P-4G-E', 0, 0, 12, 'hardware', {
      partNumber: 'C9200L-24P-4G-E',
      qty: 2,
      unitNetPrice: 1250,
    });
    expect(fallbackHardware.reportedNetPrice).toBeCloseTo(1250, 2);
  });

  it('ccwrPricingEngine mantiene consistencia entre componentes redondeados y margen bruto', () => {
    const rawItems: CcwrLineItem[] = [
      {
        id: 'ccwr_1',
        lineNumber: 1,
        productNumber: 'C9200L-24P-4G-E',
        productDescription: 'Switch 24P',
        serialNumber: 'FOC1234',
        serviceLevel: 'SNT',
        serviceLevelDescription: 'BAS 8X5XNBD',
        serviceSku: 'CON-SNT-C9200L24',
        startDate: '01-ene-2026',
        endDate: '01-ene-2027',
        quantity: 3,
        unitListPrice: 1500,
        proratedListPrice: 1500,
        totalDiscounts: 0,
        extendedNetPrice: 1000,
        unitNetPrice: 333.33,
        endCustomerId: 'CUST-1',
        endCustomerName: 'Cliente Prueba',
        endCustomerAddress: 'Santiago',
        isServiceOrLicense: true,
        costoNetoUnitario: 333.33,
        costoArancel: 0,
        costoInternacion: 0,
        costoTotalUnitario: 333.33,
        precioVentaUnitario: 0,
        precioVentaExtendido: 0,
      },
    ];
    const quote = recalculateCcwrQuote(rawItems, {
      ...DEFAULT_CCWR_PARAMS,
      internacionPct: 0,
      arancelPct: 0,
      margenPct: 5,
    });
    expect(quote.summary.margenBrutoUsd).toBeCloseTo(
      quote.summary.totalPrecioVenta - quote.summary.totalCostoGeneral,
      2
    );
  });

  it('quoterActiveStore sincroniza currentUser sin romper selectores previos', () => {
    useQuoterActiveStore.getState().syncQuoterSnapshot({
      isClientMode: false,
      isProcessing: false,
      currentUser: {
        username: 'mskill',
        full_name: 'Mauricio Skill',
        role: 'admin',
      },
      activeTotals: {
        estimateId: 'EST-1',
        dealId: 'DEAL-1',
        itemsCount: 1,
        originalProductTotal: 100,
        finalTotalPrice: 120,
        preserveSavedPrices: false,
      },
    });
    expect(useQuoterActiveStore.getState().currentUser?.username).toBe('mskill');
  });

  it('verifyEdgeCsrfOrigin permite Tauri v2 con Sec-Fetch-Site: cross-site y bloquea cross-site externo o sin Origin', () => {
    const tauriReq = new Request('https://cisco-automated.pages.dev/api/session-auth', {
      method: 'POST',
      headers: {
        Origin: 'http://tauri.localhost',
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    expect(verifyEdgeCsrfOrigin(tauriReq).ok).toBe(true);

    const evilReq = new Request('https://cisco-automated.pages.dev/api/session-auth', {
      method: 'POST',
      headers: {
        Origin: 'https://evil-attacker.example',
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    expect(verifyEdgeCsrfOrigin(evilReq).ok).toBe(false);

    const originlessCrossSiteReq = new Request('https://cisco-automated.pages.dev/api/session-auth', {
      method: 'POST',
      headers: {
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    expect(verifyEdgeCsrfOrigin(originlessCrossSiteReq).ok).toBe(false);
  });

  it('session-auth incluye code DESKTOP_SECRET_REQUIRED cuando falta secret en desktopClient estricto', async () => {
    const req = new Request('https://cisco-automated.pages.dev/api/session-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'CiscoAutomatedDesktop/2.43.1',
      },
      body: JSON.stringify({
        username: 'mskill',
        password: 'wrong-password',
        desktopClient: true,
      }),
    });

    const res = await sessionAuthOnRequestPost({
      request: req,
      env: {
        EDGE_SESSION_SECRET: 'test-edge-session-secret-0123456789abcdef',
        TURNSTILE_SECRET_KEY: 'test-turnstile-secret-0123456789abcdef',
      },
    } as any);
    expect(res.status).toBe(403);
    const json: any = await res.json();
    expect(json.code).toBe('DESKTOP_SECRET_REQUIRED');
  });

  it('desktop_window.py y firestoreService/store exponen puentes Edge y auto-avance detail_blocks v2+', () => {
    const desktopPy = fs.readFileSync(path.resolve('desktop_app/desktop_window.py'), 'utf8');
    expect(desktopPy).toContain('def edge_partner_quote(');
    expect(desktopPy).toContain('def edge_ai_proxy(');
    expect(desktopPy).toContain('def edge_mining_audit(');

    const fsCode = fs.readFileSync(path.resolve('src/modules/cloud/firestoreService.ts'), 'utf8');
    expect(fsCode).toContain('canAutoAdvanceExisting');
    const storeCode = fs.readFileSync(path.resolve('src/core/store.tsx'), 'utf8');
    expect(storeCode).toContain('loadedCloudRevisionRef');
  });
});
