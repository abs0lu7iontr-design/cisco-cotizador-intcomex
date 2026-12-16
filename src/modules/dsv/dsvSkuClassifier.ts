// ============================================================================
// CISCO AUTOMATED - LIGHTWEIGHT DSV SKU CLASSIFIER (NO EXCELJS / XLSX)
// Pure classifier extracted from dsvEngine.ts so BO / UI services never pull
// ExcelJS (~927 KB) or SheetJS (~488 KB) into the initial boot bundle.
// ============================================================================

import { isCiscoLicenseSku, isCiscoServiceSku } from '../../core/ciscoTaxonomy';
import type { SkuCategoryType } from './types';

function cleanSkuTrim(val: unknown): string {
  return String(val ?? '').trim();
}

/**
 * Clasificación automática de SKUs por defecto:
 * - Servicios: CON-SNT, CON-SNTP, CON-OSP, CON-PRE, CON-ECDN, CON-SAU, CON-SU1..4, etc.
 * - Suscripciones/Licencias: L-DNA-, LIC-, SUB-, S-, etc.
 * - Hardware: Todo lo demás
 */
export function detectSkuCategory(sku: string): SkuCategoryType {
  const upper = cleanSkuTrim(sku).toUpperCase();

  // 1. Detección unificada de servicios Cisco (SmartNet / CX / SVS)
  if (isCiscoServiceSku(upper)) {
    return 'service';
  }

  // 2. Detección unificada de Licencias / Suscripciones (Meraki, Cisco ONE, DNA, Term, etc.)
  if (isCiscoLicenseSku(upper)) {
    return 'subscription';
  }

  return 'hardware';
}
