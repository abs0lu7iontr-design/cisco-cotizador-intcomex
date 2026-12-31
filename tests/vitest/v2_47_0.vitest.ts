import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isCiscoServiceItem,
  recalculateEstimateResult,
  solveGoalSeekParameters,
} from '../../src/core/calculations';
import { encodeFirestoreFields, collectUpdateMaskPaths } from '../../functions/lib/firestoreRest';
import { mapFedExTrackResultToBoStage } from '../../src/modules/bo/fedexTrackingService';

const rootDir = path.resolve(__dirname, '..', '..');

describe('Cisco Automated v2.47.0 — Auditoría Integral (#5-#58)', () => {
  it('recalculateEstimateResult no atrapa ítems con promo en el cortocircuito de $0.00 (#8) y Goal Seek valida custom_lines (#51)', () => {
    const res = recalculateEstimateResult(
      {
        fileName: 'promo.xlsx',
        headerRowIndex: 10,
        headerInfo: {
          customerName: 'Cliente',
          companyName: 'Partner',
          address: '',
          city: 'Santiago',
          country: 'Chile',
          phone: '',
          estimateId: 'EST-1',
          dealId: 'NA',
          priceList: 'GPL',
          date: '2026-12-19',
        },
        items: [
          {
            rowIdx: 1,
            lineNumber: '1.0',
            partNumber: 'C9200L-24P-4G-E',
            smartAccountMandatory: '-',
            description: 'Switch',
            serviceDurationMonths: '',
            originalLeadTimeDays: 14,
            transformedLeadTime: '2 semanas a pedido',
            unitListPrice: 0,
            pricingTerm: '',
            qty: 2,
            netCiscoUnit: 0,
            discPct: 0,
            realUnitCost: 0,
            isIntangible: false,
            llevaArancel: false,
            costoInternacion: 0,
            costoArancel: 0,
            costoTotalUnitario: 0,
            precioVentaUnitario: 0,
            precioVentaExtendido: 0,
          },
        ],
        originalProductTotal: 0,
        calculatedProductTotal: 0,
        serviceTotal: 0,
        subscriptionTotal: 0,
        finalTotalPrice: 0,
      },
      { internacionPct: 0, arancelPct: 0, margenPct: 10 },
      undefined,
      { 1: 90 }
    );
    expect(res.items[0].precioVentaUnitario).toBe(100);
    expect(res.finalTotalPrice).toBe(200);

    const gsErr = solveGoalSeekParameters(
      res.items,
      150,
      'target_price',
      {
        internacionPct: 7,
        arancelPct: 6,
        margenPct: 5,
        parameterMode: 'custom_lines',
        lineCustomParams: { '1': { internacionPct: 7, arancelPct: 6, margenPct: 100 } },
      }
    );
    expect(gsErr.success).toBe(false);
    expect(gsErr.error).toContain('99%');
  });

  it('isCiscoServiceItem no clasifica chasis físicos con "Limited Lifetime Warranty" como SmartNet (#27)', () => {
    expect(isCiscoServiceItem('C1300-24P-4G', 'Catalyst 1300 24-port GE, PoE, Limited Lifetime Warranty')).toBe(false);
    expect(isCiscoServiceItem('CON-SNT-C9200L24', 'SNTC-8X5XNBD Catalyst 9200L')).toBe(true);
  });

  it('firestoreRest codifica referenceValue con projectId y respeta claves con puntos o backslashes en updateMask (#17, #18)', () => {
    const encoded = encodeFirestoreFields(
      { refField: { __edgeType: 'reference', path: 'estimates/est_1' } },
      'cisco-automated'
    );
    expect(encoded.refField).toEqual({
      referenceValue: 'projects/cisco-automated/databases/(default)/documents/estimates/est_1',
    });

    const paths = collectUpdateMaskPaths({
      meta: {
        'user@intcomex.com': 1,
        'path\\with`dot.xlsx': true,
      },
      refField: { __edgeType: 'reference', path: 'estimates/est_1' },
    });
    expect(paths).toContain('meta.`user@intcomex.com`');
    expect(paths).toContain('meta.`path\\\\with\\`dot.xlsx`');
    expect(paths).toContain('refField');
  });

  it('FedEx DELIVERED fuera de Chile no marca INTCOMEX_WAREHOUSE (#35)', () => {
    const stageTx = mapFedExTrackResultToBoStage({
      trackingNumber: '123',
      statusCode: 'DL',
      statusDescription: 'Delivered',
      city: 'Laredo',
      stateOrProvince: 'TX',
      countryCode: 'US',
      locationLabel: 'Laredo, TX, US',
    } as any);
    expect(stageTx).toBe('MIAMI_FORWARDER');

    const stageCl = mapFedExTrackResultToBoStage({
      trackingNumber: '123',
      statusCode: 'DL',
      statusDescription: 'Delivered',
      city: 'Santiago',
      stateOrProvince: 'RM',
      countryCode: 'CL',
      locationLabel: 'Santiago, RM, CL',
    } as any);
    expect(stageCl).toBe('INTCOMEX_WAREHOUSE');
  });

  it('verifica guardias de seguridad, presencia, desktop logout y privacidad en código fuente (#5-#58)', () => {
    const presenceConfig = fs.readFileSync(path.join(rootDir, 'src', 'modules', 'cloud', 'firebaseConfig.ts'), 'utf8');
    const forecastStorage = fs.readFileSync(path.join(rootDir, 'src', 'modules', 'forecast', 'forecastStorage.ts'), 'utf8');
    const dashboardCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'DashboardView.tsx'), 'utf8');
    const desktopPy = fs.readFileSync(path.join(rootDir, 'desktop_app', 'desktop_window.py'), 'utf8');
    const cloudDb = fs.readFileSync(path.join(rootDir, 'functions', 'api', 'cloud-db.ts'), 'utf8');

    expect(presenceConfig).toContain('wrappedUnsubscribe()');
    expect(forecastStorage).toContain('reconcilePortfolioQueue(remote, localRecords, !snap.truncated');
    expect(dashboardCode).toContain('isClientMode = false');
    expect(dashboardCode).toContain('isStrictlyLocal && !evaluateAccess(e).hasAccess');
    expect(desktopPy).toContain('logout_after_update=False');
    expect(desktopPy).toContain('_get_persistent_bundle_dir(), "version.json"');
    expect(cloudDb).toContain('op.path = authz.normalizedPath');
  });
});
