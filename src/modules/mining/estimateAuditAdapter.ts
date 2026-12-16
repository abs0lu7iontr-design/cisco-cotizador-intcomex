// ============================================================================
// CISCO AUTOMATED v2.1 - MINING AUDIT ADAPTER
// ============================================================================

import { runMiningAudit } from './miningAuditor';
import { CustomerMatchInput } from './customerMatcher';
import { AuditReport } from './types';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../security/edgeSessionService';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';

/**
 * Adaptador seguro para aislar errores del motor auditor.
 * Ejecuta análisis local inmediato (cero latencia, soporte 100% offline).
 */
export function executeSafeMiningAudit(parsedEstimate: any): AuditReport | null {
  try {
    if (!parsedEstimate || !Array.isArray(parsedEstimate.items)) {
      return null;
    }

    const customerInput: CustomerMatchInput = {
      customerName: parsedEstimate.headerInfo?.customerName || '',
      companyName: parsedEstimate.headerInfo?.companyName || '',
      dealName: parsedEstimate.headerInfo?.dealName || parsedEstimate.headerInfo?.dealId || '',
      fileName: parsedEstimate.fileName || parsedEstimate.originalFileName || '',
    };

    const totalUsd = parsedEstimate.originalProductTotal || parsedEstimate.calculatedProductTotal || 0;

    return runMiningAudit(customerInput, parsedEstimate.items, totalUsd);
  } catch (error) {
    console.warn("Auditor de minería no pudo evaluar el archivo (continuando flujo normal):", error);
    return null;
  }
}

/**
 * Cliente HTTP para invocar el microservicio edge (/api/mining-audit) en Cloudflare Pages Functions.
 */
export async function auditEstimateViaMicroservice(payload: {
  customerName?: string;
  companyName?: string;
  fileName?: string;
  dealName?: string;
  items: any[];
  bomTotalUsd: number;
}): Promise<AuditReport | null> {
  try {
    const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
    if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_mining_audit === 'function') {
      const data: any = await pyApi.edge_mining_audit(JSON.stringify(payload), getEdgeSessionToken() || '');
      if (!data || (data._httpStatus && data._httpStatus >= 400) || data.success === false) {
        return null;
      }
      return data.report || null;
    }
    const res = await fetch(resolveEdgeApiUrl('/api/mining-audit'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...getEdgeSessionHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    return data?.report || null;
  } catch (err) {
    console.warn('Microservicio /api/mining-audit no disponible:', err);
    return null;
  }
}
