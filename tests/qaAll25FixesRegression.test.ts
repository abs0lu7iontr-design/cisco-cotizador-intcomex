import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import ExcelJS from 'exceljs';

import {
  calculateMerakiLicenseCosts,
  solveGoalSeekParameters,
} from '../src/core/calculations';
import { synthesizeOfficialEstimateWorkbook } from '../src/core/excelEngine';
import {
  formatPdfTableAmount,
  generateCommercialPdfBuffer,
} from '../src/modules/estimate/nativeProposalExporter';
import { normalizeSpacedCiscoSkus, healClientTypoString } from '../src/modules/configuriator/aiBomExtractor';
import { pricePreventaBom } from '../src/modules/configuriator/pricePreventaBom';
import { replayWalEntriesIntoDb } from '../src/core/storage/opfsIncrementalWal';
import { extractEdgeTokenFromRequest } from '../functions/lib/edgeAuth';
import { executeMcpTool } from '../functions/api/mcp';
import {
  onRequestPost as passkeyPost,
} from '../functions/api/passkey-auth';
import {
  onRequestPost as partnerQuotePost,
  onRequestGet as partnerQuoteGet,
  signPartnerQuoteToken,
} from '../functions/api/partner-quote';
import { mintEdgeSessionToken } from '../functions/lib/edgeAuth';

const ROOT = process.cwd();
const subtle = webcrypto.subtle;

function toB64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

describe('QA Audit v2.37.2 — Regression Suite for All 25 Critical/High/Medium Fixes', () => {
  // C1 + A2: Passkey WebAuthn spoofing & origin/rpIdHash hardening
  it('C1/A2: passkey-auth rejects caller-supplied publicKeySpki when KV is unbound or credential unregistered', async () => {
    const keyPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const spki = new Uint8Array(await subtle.exportKey('spki', keyPair.publicKey));
    const spkiB64 = Buffer.from(spki).toString('base64');

    const req = new Request('https://develop.cisco-automated.pages.dev/api/passkey-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://develop.cisco-automated.pages.dev',
      },
      body: JSON.stringify({
        action: 'verify',
        username: 'mskill',
        credentialId: 'spoofed-cred-id',
        publicKeySpki: spkiB64,
        challengeToken: 'fake.token',
        clientDataJSON: toB64Url(new TextEncoder().encode(JSON.stringify({
          type: 'webauthn.get',
          challenge: 'abc',
          origin: 'https://develop.cisco-automated.pages.dev',
        }))),
        authenticatorData: toB64Url(new Uint8Array(37)),
        signature: toB64Url(new Uint8Array(64)),
      }),
    });

    // Without EDGE_SECURITY_KV bound -> must return 503 (never fall back to caller publicKeySpki)
    const resNoKv = await passkeyPost({
      request: req.clone(),
      env: { EDGE_SESSION_SECRET: 'test-secret-0123456789abcdef0123456789abcdef' } as any,
    } as any);
    assert.equal(resNoKv.status, 503);

    // With KV bound + valid challenge, credential NOT registered in KV -> must return 404 (never trust caller publicKeySpki)
    const kvMap = new Map<string, string>();
    const mockKv = {
      get: async (k: string) => kvMap.get(k) ?? null,
      put: async (k: string, v: string) => { kvMap.set(k, v); },
      delete: async (k: string) => { kvMap.delete(k); },
    };
    const envWithKv: any = {
      EDGE_SESSION_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
      EDGE_SECURITY_KV: mockKv,
    };
    const chalReq = new Request('https://develop.cisco-automated.pages.dev/api/passkey-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://develop.cisco-automated.pages.dev',
      },
      body: JSON.stringify({ action: 'challenge', username: 'mskill' }),
    });
    const chalRes = await passkeyPost({ request: chalReq, env: envWithKv } as any);
    assert.equal(chalRes.status, 200);
    const chalData: any = await chalRes.json();

    const verifyReq = new Request('https://develop.cisco-automated.pages.dev/api/passkey-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://develop.cisco-automated.pages.dev',
      },
      body: JSON.stringify({
        action: 'verify',
        username: 'mskill',
        credentialId: 'spoofed-cred-id',
        publicKeySpki: spkiB64,
        challengeToken: chalData.challengeToken,
        clientDataJSON: toB64Url(new TextEncoder().encode(JSON.stringify({
          type: 'webauthn.get',
          challenge: chalData.challenge,
          origin: 'https://develop.cisco-automated.pages.dev',
        }))),
        authenticatorData: toB64Url(new Uint8Array(37)),
        signature: toB64Url(new Uint8Array(64)),
      }),
    });
    const resUnregistered = await passkeyPost({
      request: verifyReq,
      env: envWithKv,
    } as any);
    assert.equal(resUnregistered.status, 404);
  });

  // C2 + A1 + M6: session-auth single-use 2FA proof reused (never double-consumed) + malformed cookie safe
  it('C2/A1/M6: session-auth reuses verified twoFactorProof without double consumption and extractEdgeTokenFromRequest never throws URIError', () => {
    const src = fs.readFileSync(path.join(ROOT, 'functions/api/session-auth.ts'), 'utf8');
    assert.ok(
      src.includes('!hasVerifiedTwoFactorProof && twoFactorProof && verifiedUser.username !== username'),
      'Secondary proof check must only run when primary proof was not already verified for a different email/username alias'
    );
    assert.ok(src.includes('revokeEdgeSessionJti(current.jti, current.exp, context.env)'));

    // Malformed percent-encoding in Cookie must not throw URIError
    const badCookieReq = new Request('https://develop.cisco-automated.pages.dev/api/session-auth', {
      headers: { Cookie: 'cisco_edge_session=%E0%A4%A' },
    });
    assert.doesNotThrow(() => extractEdgeTokenFromRequest(badCookieReq));
    assert.equal(extractEdgeTokenFromRequest(badCookieReq), '');
  });

  // A4: Partner Quote blocks viewer, recomputes total from included items, persists confirmation receipt
  it('A4: partner-quote blocks viewer role, recomputes totalSaleUsd, and persists confirmation receipt', async () => {
    const envSecret = 'partner-test-secret-0123456789abcdef0123456789';
    const kvMap = new Map<string, string>();
    const env: any = {
      EDGE_SESSION_SECRET: envSecret,
      EDGE_SECURITY_KV: {
        get: async (k: string) => kvMap.get(k) ?? null,
        put: async (k: string, v: string) => { kvMap.set(k, v); },
        delete: async (k: string) => { kvMap.delete(k); },
      },
    };

    // 1. Viewer cannot mint share link
    const viewerTok = await mintEdgeSessionToken('viewer1', 'viewer', env);
    assert.ok(viewerTok, 'viewerTok must be minted');
    const viewerReq = new Request('https://develop.cisco-automated.pages.dev/api/partner-quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://develop.cisco-automated.pages.dev',
        'X-Session-Token': viewerTok.token,
      },
      body: JSON.stringify({
        estimateId: 'EST-VIEWER',
        partnerName: 'Partner X',
        clientName: 'Client Y',
        items: [{ partNumber: 'C9200L-24T-4G-E', qty: 1, unitSalePriceUsd: 1000, extendedSalePriceUsd: 1000 }],
      }),
    });
    const viewerRes = await partnerQuotePost({ request: viewerReq, env } as any);
    assert.equal(viewerRes.status, 403);

    // 2. PM mints link with wrong claimed totalSaleUsd -> server recomputes real sum and issues short pqk1 token
    const pmTok = await mintEdgeSessionToken('mskill', 'admin', env);
    assert.ok(pmTok, 'pmTok must be minted');
    const pmReq = new Request('https://develop.cisco-automated.pages.dev/api/partner-quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://develop.cisco-automated.pages.dev',
        'X-Session-Token': pmTok.token,
      },
      body: JSON.stringify({
        estimateId: 'EST-RECOMP',
        partnerName: 'Partner X',
        clientName: 'Client Y',
        totalSaleUsd: 999999,
        items: [{ partNumber: 'C9200L-24T-4G-E', qty: 2, unitSalePriceUsd: 1000, extendedSalePriceUsd: 2000 }],
      }),
    });
    const pmRes = await partnerQuotePost({ request: pmReq, env } as any);
    assert.equal(pmRes.status, 200);
    const pmData: any = await pmRes.json();
    assert.ok(pmData.token.startsWith('pqk1.'), 'KV-backed short token should start with pqk1.');
    assert.ok(pmData.token.length < 120, 'KV-backed token should stay compact for Outlook/Teams');

    // 3. Confirm quote via POST action: confirm and verify GET returns persisted confirmation
    const confirmReq = new Request('https://develop.cisco-automated.pages.dev/api/partner-quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://develop.cisco-automated.pages.dev',
      },
      body: JSON.stringify({ action: 'confirm', token: pmData.token }),
    });
    const confirmRes = await partnerQuotePost({ request: confirmReq, env } as any);
    assert.equal(confirmRes.status, 200);
    const confirmData: any = await confirmRes.json();
    assert.equal(confirmData.success, true);
    assert.ok(confirmData.confirmationReceiptId?.startsWith('OC-CONF-'));

    const getRes = await partnerQuoteGet({
      request: new Request(`https://develop.cisco-automated.pages.dev/api/partner-quote?token=${encodeURIComponent(pmData.token)}`),
      env,
    } as any);
    assert.equal(getRes.status, 200);
    const getData: any = await getRes.json();
    assert.equal(getData.quote.totalSaleUsd, 2000, 'Server must recompute totalSaleUsd from items');
    assert.equal(getData.quote.confirmationReceiptId, confirmData.confirmationReceiptId);

    // 4. Stateless token still signs cleanly for short payloads
    const stateless = await signPartnerQuoteToken(getData.quote, envSecret);
    assert.ok(stateless.startsWith('pq1.'));

    const partialResponse = await partnerQuotePost({ request: new Request(pmReq.url, {
      method: 'POST', headers: pmReq.headers,
      body: JSON.stringify({ estimateId: 'EST-PARTIAL', items: Array.from({ length: 121 }, (_, index) => ({
        partNumber: `QA-${index}`, qty: 1, unitSalePriceUsd: 100,
      })) }),
    }), env } as any);
    assert.equal(partialResponse.status, 200);
    const partial = await partialResponse.json() as { token: string };
    const blocked = await partnerQuotePost({ request: new Request(confirmReq.url, {
      method: 'POST', headers: confirmReq.headers,
      body: JSON.stringify({ action: 'confirm', token: partial.token }),
    }), env } as any);
    assert.equal(blocked.status, 409);
  });

  // A7: MCP validation & EOL prefix boundary
  it('A7: MCP rejects margenPct >= 100 cleanly and avoids false-positive EOL match on "C" or "WS"', () => {
    const invalidMargin = executeMcpTool('calculate_cisco_price_option_a', {
      partNumber: 'C9200L-24T-4G-E',
      unitNetPriceUsd: 1000,
      qty: 1,
      margenPct: 100,
    });
    assert.equal((invalidMargin as any).isError, true);

    const shortSkuEol = executeMcpTool('validate_cisco_sku_eol', { sku: 'C' });
    assert.equal((shortSkuEol as any).isError, true, '1-char SKU must be rejected cleanly');

    const wsEol = executeMcpTool('validate_cisco_sku_eol', { sku: 'WS-C2' });
    const parsedWs = JSON.parse(wsEol.content[0].text);
    assert.equal(parsedWs.isEol, false, 'Short prefix "WS-C2" (< 6 chars) must never falsely match WS-C2960X');

    // Valid cable with "=" still applies 6% arancel
    const cable = executeMcpTool('calculate_cisco_price_option_a', {
      partNumber: 'CAB-ACA=',
      unitNetPriceUsd: 100,
      qty: 1,
      internacionPct: 7,
      arancelPct: 6,
      margenPct: 5,
    });
    const parsedCable = JSON.parse(cable.content[0].text);
    assert.equal(parsedCable.ruleType, 'ACCESSORY_ARANCEL');
    assert.equal(parsedCable.unitSalePriceUsd, 118.95);
  });

  // C6: Native PDF never truncates high-value CLP/USD digits and never duplicates currency suffix
  it('C6: nativeProposalExporter preserves all CLP digits and has no duplicate currency codes', async () => {
    const formatted = formatPdfTableAmount(125000000, 'CLP');
    assert.ok(formatted.includes('125.000.000'), `All CLP digits must remain intact, got: ${formatted}`);
    assert.ok(!formatted.includes('...'), 'Monetary table values must never be truncated with ellipsis');

    const pdf = await generateCommercialPdfBuffer(
      {
        headerInfo: { estimateId: 'EST-BIG-CLP', dealId: '998877', companyName: 'Partner', customerName: 'Cliente' },
        originalProductTotal: 120000,
        calculatedProductTotal: 135000,
        items: [
          {
            rowIdx: 14,
            lineNumber: '1.0',
            partNumber: 'C9500-48Y4C-A',
            description: 'Catalyst 9500 Core Switch',
            qty: 1,
            unitListPrice: 200000,
            netCiscoUnit: 120000,
            discPct: 40,
            isIntangible: false,
            llevaArancel: false,
            costoInternacion: 8400,
            costoArancel: 0,
            costoTotalUnitario: 128400,
            precioVentaUnitario: 135000,
            precioVentaExtendido: 135000,
            transformedLeadTime: '4 semanas',
            originalLeadTimeDays: 28,
            smartAccountMandatory: '',
            serviceDurationMonths: '',
            pricingTerm: '',
          },
        ],
      } as any,
      { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      { currency: 'CLP', rates: { USD: 1, CLP: 980, UF: 41000 } }
    );
    assert.ok(pdf.bytes.length > 1000);
    assert.equal(pdf.pageCount, 1);
  });

  // C8: WAL replay restores uncompacted puts & deletes
  it('C8: replayWalEntriesIntoDb restores put/delete entries cleanly', () => {
    const executed: Array<{ sql: string; params?: any[] }> = [];
    const mockDb = {
      run: (sql: string, params?: any[]) => {
        executed.push({ sql, params });
      },
    };
    const count = replayWalEntriesIntoDb(mockDb, [
      { seq: 1, ts: '2026-12-13T00:00:00.000Z', op: 'put', store: 'settings', key: 'k1', payload: { value: { a: 1 }, updatedAt: '2026-12-13T00:00:00.000Z' } },
      { seq: 2, ts: '2026-12-13T00:00:01.000Z', op: 'delete', store: 'settings', key: 'k2' },
    ]);
    assert.equal(count, 2);
    assert.ok(executed[0].sql.includes('INSERT OR REPLACE INTO cisco_kv_store'));
    assert.ok(executed[1].sql.includes('DELETE FROM cisco_kv_store'));
  });

  // A8 + M1: Meraki fallback net & qty=0, Goal Seek 0% margin & custom arancel, Excel 0-row & locale-safe CLP
  it('A8/M1: Meraki qty=0 & unitListPrice=0 fallback, GoalSeek preserves 0% margin and custom arancel, Excel uses locale-safe CLP', async () => {
    const merakiZeroQty = calculateMerakiLicenseCosts(100, 50, 0, 36, { internacionPct: 7, arancelPct: 6, margenPct: 5 });
    assert.equal(merakiZeroQty.precioVentaExtendido, 0, 'qty=0 must yield $0 extended price');

    const merakiFallback = calculateMerakiLicenseCosts(0, 0, 2, 36, { internacionPct: 7, arancelPct: 6, margenPct: 5 }, undefined, 1800);
    assert.equal(merakiFallback.netCiscoUnitCalculated, 1800);
    assert.ok(merakiFallback.precioVentaExtendido > 3600);

    const gsEmpty = solveGoalSeekParameters([], 100, 'target_price', { internacionPct: 7, arancelPct: 4.5, margenPct: 0 });
    assert.equal(gsEmpty.newArancelPct, 4.5, 'GoalSeek must preserve custom arancelPct instead of hardcoding 6.0');

    const gsZeroMargin = solveGoalSeekParameters(
      [{ netCiscoUnit: 1000, qty: 1, partNumber: 'C9200L-24T-4G-E', description: 'Switch' }],
      1030,
      'target_price',
      { internacionPct: 7, arancelPct: 6, margenPct: 0 }
    );
    assert.equal(gsZeroMargin.success, true);
    assert.equal(gsZeroMargin.newMargenPct, 0, 'GoalSeek must keep strictly 0% margin at 0%');

    // Excel 0-active-items must not produce circular =SUM(G14:G13), and CLP row uses locale-safe ROUND(G*rate,0)
    const emptyBuf = await synthesizeOfficialEstimateWorkbook(
      {
        headerInfo: { estimateId: 'EST-EMPTY', dealId: 'NA', companyName: 'Intcomex', customerName: 'Test' },
        originalProductTotal: 0,
        calculatedProductTotal: 0,
        items: [],
      } as any,
      { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      {},
      { groupByLine: false, selectedLine: 'ALL', showExecutiveSummary: false, enableClp: true, clpExchangeRate: 980 }
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(emptyBuf);
    const ws = wb.worksheets[0];
    let foundClpFormula = '';
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        const val = cell.value as any;
        if (val && typeof val === 'object' && typeof val.formula === 'string') {
          assert.ok(!val.formula.includes('SUMPRODUCT'), 'Must not emit non-CSE SUMPRODUCT');
          assert.ok(!val.formula.includes('TEXT('), 'Must not emit locale-fragile TEXT()');
          const sumMatch = val.formula.match(/^SUM\(G(\d+):G(\d+)\)$/);
          if (sumMatch) {
            assert.ok(Number(sumMatch[2]) >= Number(sumMatch[1]), `Circular/inverted SUM range: ${val.formula}`);
          }
          if (val.formula.startsWith('ROUND(G')) {
            foundClpFormula = val.formula;
          }
        }
      });
    });
    assert.ok(foundClpFormula.startsWith('ROUND(G'), 'CLP row should use locale-safe ROUND(G<total>*rate,0)');
  });

  // C7 + A5 + M3: Preventa IA SKU corruption, Spanish preposition safety, SmartNet 22.65% cap & MS130 Fast Track
  it('C7/A5/M3: normalizeSpacedCiscoSkus & healClientTypoString preserve valid SKUs and Spanish prepositions; pricePreventaBom enforces SmartNet cap & MS130 FT', () => {
    assert.equal(healClientTypoString('C9300-48P-A'), 'C9300-48P-A');
    assert.equal(healClientTypoString('C9300L-48P-4X-A'), 'C9300L-48P-4X-A');
    assert.equal(healClientTypoString('C9200-24P-E'), 'C9200-24P-E');
    assert.equal(healClientTypoString('WS-C3850-48P-S'), 'WS-C3850-48P-S');

    assert.equal(normalizeSpacedCiscoSkus('C9200L-24P-8X-E'), 'C9200L-24P-8X-E');
    assert.equal(normalizeSpacedCiscoSkus('C9300L 48P 4Y A'), 'C9300L-48P-4Y-A');
    assert.equal(normalizeSpacedCiscoSkus('C9200L 24T E'), 'C9200L-24T-4G-E');
    const spanishPrompt = normalizeSpacedCiscoSkus('Cotizar C9200L 24P a 3 años');
    assert.ok(spanishPrompt.includes('C9200L-24P-4G-E a 3 años'), `Spanish preposition "a" must not be swallowed, got: ${spanishPrompt}`);

    const priced = pricePreventaBom(
      [
        {
          rowId: 'r1',
          parentIndex: 0,
          isParent: true,
          partNumber: 'MS130-SWITCHES',
          quantity: 1,
          durationMonths: '',
          listPrice: '',
          discountPct: '',
          initialTerm: '',
          autoRenewTerm: '',
          billingModel: '',
          requestedStartDate: '',
          notes: 'Meraki MS130 Virtual Container',
          estimatedUnitListUsd: 0,
        },
        {
          rowId: 'r2',
          parentIndex: 0,
          isParent: false,
          partNumber: 'MS130-24P-HW',
          quantity: 1,
          durationMonths: '',
          listPrice: '',
          discountPct: '',
          initialTerm: '',
          autoRenewTerm: '',
          billingModel: '',
          requestedStartDate: '',
          notes: 'Meraki MS130-24P Physical Switch',
          estimatedUnitListUsd: 2000,
          fastTrackInfo: { sku: 'MS130-24P-HW', distributorDiscount: 65, listPrice: 2000 } as any,
        },
        {
          rowId: 'r3',
          parentIndex: 0,
          isParent: false,
          partNumber: 'CON-SNT-C9200L24',
          quantity: 1,
          durationMonths: 36,
          listPrice: '',
          discountPct: 50,
          initialTerm: '',
          autoRenewTerm: '',
          billingModel: '',
          requestedStartDate: '',
          notes: 'SmartNet 8x5xNBD',
          estimatedUnitListUsd: 500,
        },
      ],
      { internacionPct: 7, arancelPct: 6, margenPct: 5 },
      43,
      false
    );
    assert.equal(priced[1].discPct, 65, 'Physical MS130 child row must apply Fast Track discount');
    assert.equal(priced[2].discPct, 22.65, 'CON-SNT SmartNet must remain capped at 22.65% under globalDiscountPct');
  });

  // C3 + C4: Static structural verification of Dashboard BI & Command Palette fixes
  it('C3/C4: CommandPalette uses valid AppView IDs and InteractiveBiCharts has no fabricated funnel floors', () => {
    const paletteSrc = fs.readFileSync(path.join(ROOT, 'src/components/CommandPaletteModal.tsx'), 'utf8');
    assert.ok(paletteSrc.includes("onNavigate('estimates')"));
    assert.ok(paletteSrc.includes("onNavigate('ccwr_quote')"));
    assert.ok(paletteSrc.includes("onNavigate('stock_intelligence')"));
    assert.ok(!paletteSrc.includes("onNavigate('history')"));
    assert.ok(!paletteSrc.includes("onNavigate('ccwr')"));
    assert.ok(!paletteSrc.includes("onNavigate('demand')"));

    const biSrc = fs.readFileSync(path.join(ROOT, 'src/components/charts/InteractiveBiCharts.tsx'), 'utf8');
    assert.ok(!biSrc.includes('* 0.35'), 'No fabricated 35% sales funnel floor');
    assert.ok(!biSrc.includes('* 0.45'), 'No fabricated 45% qualified funnel floor');
    assert.ok(biSrc.includes('est.currentAmount'));
    assert.ok(biSrc.includes('est.baselineV0Amount'));
  });
});
