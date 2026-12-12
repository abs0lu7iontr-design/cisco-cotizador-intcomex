import { describe, expect, it } from 'vitest';
import {
  generateCommercialPdfBuffer,
  generateExecutivePptxBuffer,
} from '../../src/modules/estimate/nativeProposalExporter';
import {
  clearTelemetryEvents,
  getTelemetryEvents,
  logTelemetry,
} from '../../src/core/telemetryLogger';
import { executeMcpTool } from '../../functions/api/mcp';
import {
  sanitizePartnerQuotePayload,
  signPartnerQuoteToken,
  verifyPartnerQuoteToken,
} from '../../functions/api/partner-quote';
import type { QuoteParameters } from '../../src/core/types';

const DEFAULT_PARAMS: QuoteParameters = {
  internacionPct: 7,
  arancelPct: 6,
  margenPct: 5,
};

describe('Cisco Automated v2.37.0 — 12 Technological Improvements (Vitest)', () => {
  it('generates native vector PDF and editable PPTX buffers cleanly', async () => {
    const sample: any = {
      fileName: 'Estimate_Test.xlsx',
      headerInfo: {
        companyName: 'Partner Test',
        customerName: 'Cliente Test',
        estimateId: 'VT12345678AA',
        dealId: '555123',
      },
      items: [
        {
          rowIndex: 13,
          lineNumber: '1.0',
          partNumber: 'C9200L-24P-4X-E',
          description: 'Catalyst 9200L 24P PoE+',
          qty: 1,
          unitNetPrice: 1000,
          extendedNetPrice: 1000,
          ruleType: 'HARDWARE_STANDARD',
          internacionAplicadaPct: 7,
          arancelAplicadoPct: 0,
          costoFinal: 1070,
          precioVentaUnitario: 1126.32,
          precioVentaExtendido: 1126.32,
        },
      ],
      originalProductTotal: 1000,
      calculatedProductTotal: 1126.32,
      params: DEFAULT_PARAMS,
    };

    const pdf = await generateCommercialPdfBuffer(sample, DEFAULT_PARAMS, { currency: 'USD' });
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe('%PDF-');
    expect(pdf.pageCount).toBeGreaterThanOrEqual(1);

    const pptx = await generateExecutivePptxBuffer(sample, DEFAULT_PARAMS, { currency: 'CLP' });
    expect(pptx.slideCount).toBe(4);
    expect(pptx.buffer.byteLength).toBeGreaterThan(2000);
  });

  it('enforces Option A ROS pricing via MCP tool and redacts secrets in Telemetry', () => {
    const res = executeMcpTool('calculate_cisco_price_option_a', {
      partNumber: 'C9200L-24P-4X-E',
      qty: 2,
      unitNetPriceUsd: 1000,
      internacionPct: 7,
      arancelPct: 6,
      margenPct: 5,
    });
    const parsed = JSON.parse(res.content[0].text);
    expect(parsed.unitCostFinalUsd).toBe(1070);
    expect(parsed.unitSalePriceUsd).toBe(1126.32);

    clearTelemetryEvents();
    logTelemetry('error', 'Vitest', 'Failed with token AIzaSyFakeKey9999999999999');
    expect(getTelemetryEvents()[0].message).toContain('[REDACTED]');
    clearTelemetryEvents();
  });

  it('signs and verifies Partner Quote tokens without leaking cost fields', async () => {
    const payload = sanitizePartnerQuotePayload(
      {
        estimateId: 'EST999',
        dealId: 'DL999',
        items: [
          {
            lineNumber: '1.0',
            partNumber: 'C9300-24P-E',
            description: 'Catalyst 9300',
            qty: 1,
            costoFinal: 5000,
            precioVentaUnitario: 5631.58,
            precioVentaExtendido: 5631.58,
          },
        ],
      },
      'mskill',
      7
    );
    expect(JSON.stringify(payload)).not.toContain('costoFinal');
    const token = await signPartnerQuoteToken(payload, 'vitest-hmac-secret-key');
    const verified = await verifyPartnerQuoteToken(token, 'vitest-hmac-secret-key');
    expect(verified.valid).toBe(true);
    expect(verified.payload?.estimateId).toBe('EST999');
  });
});
