import { describe, expect, it } from 'vitest';
import { detectSkuCategory } from '../../src/modules/dsv/dsvSkuClassifier';
import {
  formatCurrencyAmount,
  solveGoalSeekParameters,
} from '../../src/core/calculations';
import { resolveEdgeApiUrl } from '../../src/utils/edgeCors';
import { onRequestPost as passkeyOnRequestPost } from '../../functions/api/passkey-auth';

describe('Cisco Automated v2.42.0 — Regresiones Bloques 11, 12 & 13', () => {
  it('clasifica SKUs en dsvSkuClassifier sin arrastrar ExcelJS/SheetJS', () => {
    expect(detectSkuCategory('CON-SNT-C9200L24')).toBe('service');
    expect(detectSkuCategory('C9200L-DNA-E-24-3Y')).toBe('subscription');
    expect(detectSkuCategory('C9200L-24T-4G-E')).toBe('hardware');
  });

  it('solveGoalSeekParameters escala newLineCustomParams cuando parameterMode=custom_lines', () => {
    const items = [
      {
        partNumber: 'C9200L-24P-4G-E',
        description: 'Catalyst 9200L 24-port PoE+',
        netCiscoUnit: 1000,
        qty: 2,
        lineNumber: '1.0',
        rowIdx: 1,
      },
      {
        partNumber: 'C9200L-DNA-P-24-3Y',
        description: 'DNA Premier 3Y',
        netCiscoUnit: 500,
        qty: 2,
        lineNumber: '2.0',
        rowIdx: 2,
      },
    ];

    const currentParams = {
      internacionPct: 7.0,
      arancelPct: 6.0,
      margenPct: 5.0,
      parameterMode: 'custom_lines' as const,
      lineCustomParams: {
        '1.0': { internacionPct: 8.0, arancelPct: 6.0, margenPct: 10.0 },
        '2.0': { internacionPct: 0.0, arancelPct: 6.0, margenPct: 10.0 },
      },
    };

    const baseline = solveGoalSeekParameters(items, 3400, 'target_price', currentParams);
    expect(baseline.success).toBe(true);
    expect(baseline.newArancelPct).toBe(6.0);
    expect(baseline.newLineCustomParams).toBeDefined();
    expect(baseline.newLineCustomParams?.['1.0']?.margenPct).toBeLessThan(10.0);
    expect(baseline.newLineCustomParams?.['2.0']?.margenPct).toBeLessThan(10.0);
    expect(Math.abs((baseline.achievedTotal ?? 0) - 3400)).toBeLessThan(25);
  });

  it('formatCurrencyAmount utiliza formateadores Intl cacheados para USD, CLP y UF', () => {
    expect(formatCurrencyAmount(1234.5, 'USD')).toBe('$1.234,50 USD');
    expect(formatCurrencyAmount(950000, 'CLP')).toBe('$950.000 CLP');
    expect(formatCurrencyAmount(25.1234, 'UF')).toBe('25,1234 UF');
    expect(formatCurrencyAmount(Number.NaN, 'UF')).toBe('0,0000 UF');
  });

  it('resolveEdgeApiUrl mantiene rutas relativas en Web y enruta a Pages en runtime Tauri', () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: unknown }).window = {
        location: { protocol: 'https:', hostname: 'cisco-automated.pages.dev' },
      };
      expect(resolveEdgeApiUrl('/api/passkey-auth')).toBe('/api/passkey-auth');

      (globalThis as { window?: unknown }).window = {
        location: { protocol: 'http:', hostname: 'tauri.localhost' },
        __TAURI_INTERNALS__: {},
      };
      expect(resolveEdgeApiUrl('api/passkey-auth')).toBe(
        'https://cisco-automated.pages.dev/api/passkey-auth'
      );
    } finally {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('passkey-auth emite challenge discoverable sin username cuando EDGE_SECURITY_KV está activo', async () => {
    const kvStore = new Map<string, string>();
    const req = new Request('https://cisco-automated.pages.dev/api/passkey-auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://cisco-automated.pages.dev',
      },
      body: JSON.stringify({ action: 'challenge' }),
    });

    const res = await passkeyOnRequestPost({
      request: req,
      env: {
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
      },
    } as any);

    expect(res.status).toBe(200);
    const json: any = await res.json();
    expect(json.success).toBe(true);
    expect(typeof json.challengeToken).toBe('string');
    const parts = json.challengeToken.split('.');
    expect(parts[0]).toBe('pkc1');
    const payloadJson = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(payloadJson.u).toBe('__discoverable__');
  });
});
