// ============================================================================
// CISCO AUTOMATED v2.1 - PARSER JERÁRQUICO DE ESTIMATES (MULTI-BLOQUE)
// ============================================================================

import { safeParseFloat } from '../../core/calculations';

export interface ProcessedEstimateLine {
  lineNumber: string;
  partNumber: string;
  description: string;
  qty: number;
  unitListPrice: number;
  unitNetPriceCcw: number;
  extendedNetPriceCcw: number;
  parentGroup: string;             // Prefijo del grupo padre (ej: "1", "2", "4")
  detectedDurationMonths: number;  // 12, 24, 36, 60, etc.
  realUnitCost: number;            // Costo unitario real por el plazo completo
  isPeriodicSubscription: boolean; // True si el Unit Net de CCW venía en base mensual
}

function parseSafeNum(val: any): number {
  if (val && typeof val === 'object' && 'result' in val && val.result !== undefined) {
    return safeParseFloat(val.result);
  }
  return safeParseFloat(val);
}

function normalizeLineNumber(value: any): string {
  // Excel/CCW Mother Lines are ALWAYS "1.0", "2.0", "3.0", "4.0", "5.0", "6.0"... never "1", "2", "3".
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return `${value}.0`;
  const clean = String(value || '').trim().replace(/,/g, '.');
  if (/^\d+$/.test(clean)) return `${clean}.0`;
  return clean;
}

export function reconcileCcwContractAmounts({ partNumber, description, qty, unitNetCcw, extNetCcw, inheritedTerm = 1, isMotherLine = true }: {
  partNumber: string;
  description: string;
  qty: number;
  unitNetCcw: number;
  extNetCcw: number;
  inheritedTerm?: number;
  isMotherLine?: boolean;
}): Pick<ProcessedEstimateLine, 'realUnitCost' | 'detectedDurationMonths' | 'isPeriodicSubscription'> {
  const sku = partNumber.trim().toUpperCase();
  const isPrepaid = /^(CON|SVS-|CX-|CXE-|CXS-|DCN-)/.test(sku) ||
    ((sku.startsWith('C1-') || /^C1[AFP]/.test(sku)) && !/^C1\d{3}/.test(sku)) ||
    /smartnet|sntc|prepaid/i.test(description);
  const unitTimesQuantity = unitNetCcw * qty;
  const ratio = extNetCcw > 0 && unitTimesQuantity > 0 ? extNetCcw / unitTimesQuantity : 0;
  if (ratio > 1.05) {
    return { realUnitCost: extNetCcw / qty, detectedDurationMonths: Math.round(ratio), isPeriodicSubscription: !isPrepaid };
  }
  if (extNetCcw === 0 && unitNetCcw === 0) {
    return { realUnitCost: 0, detectedDurationMonths: inheritedTerm, isPeriodicSubscription: !isPrepaid && inheritedTerm > 1 };
  }
  return { realUnitCost: unitNetCcw, detectedDurationMonths: ratio > 0 && !isMotherLine ? inheritedTerm : 1,
    isPeriodicSubscription: false };
}

export function parseEstimateWithHierarchy(rawRows: any[][]): ProcessedEstimateLine[] {
  // Mapa de plazos por grupo mayor: "1" -> 36, "4" -> 12, etc.
  const parentGroupTerms = new Map<string, number>();
  let currentParentGroup = '1';

  // Paso 1: Mapear cabeceras y detectar términos por grupo padre
  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row) continue;
    const lineNum = normalizeLineNumber(row[0]);
    const col1Text = String(row[1] || '').trim();
    const col3Text = String(row[3] || '').trim();
    const fullText = `${col1Text} ${col3Text}`;

    // Detectar línea mayor como "1.0", "2.0", "3.0"
    const majorMatch = lineNum.match(/^(\d+)\.0$/);
    if (majorMatch) {
      currentParentGroup = majorMatch[1];
    }

    // Detectar fila descriptiva de Initial Term asociada al grupo actual
    const termMatch = fullText.match(/Initial\s+Term\s*[-:]\s*([\d.]+)\s*Months?/i);
    if (termMatch) {
      const termMonths = Math.round(parseFloat(termMatch[1]));
      if (termMonths > 0) {
        parentGroupTerms.set(currentParentGroup, termMonths);
      }
    }
  }

  // Paso 2: Procesar cada línea y conciliar costos
  const processedLines: ProcessedEstimateLine[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row) continue;
    const lineNum = normalizeLineNumber(row[0]);
    const partNumber = String(row[1] || '').trim();
    const description = String(row[3] || '').trim();

    // Omitir filas de encabezado, notas, vacías o de metadata informativa
    if (!lineNum || !partNumber || lineNum.toLowerCase().includes('line')) continue;
    if (/Initial\s+Term\s*[-:]/i.test(description) || /Initial\s+Term\s*[-:]/i.test(partNumber)) continue;

    const parsedQty = parseSafeNum(row[8]);
    const qty = parsedQty || (lineNum.endsWith('.0') ? 1 : 0);
    const unitList = parseSafeNum(row[6]);
    const unitNetCcw = parseSafeNum(row[9]);
    const extNetCcw = parseSafeNum(row[11]);

    // Determinar a qué grupo padre pertenece esta línea (ej. "1.23" pertenece a "1")
    const groupMatch = lineNum.match(/^(\d+)/);
    const parentGroup = groupMatch ? groupMatch[1] : '1';
    const inheritedParentTerm = parentGroupTerms.get(parentGroup) || 1;

    // Contenedores padre como MERAKI-SUB con precio 0 se registran sin alterar totales
    if (lineNum.endsWith('.0') && extNetCcw === 0 && unitNetCcw === 0) {
      processedLines.push({
        lineNumber: lineNum,
        partNumber,
        description,
        qty: 1,
        unitListPrice: unitList,
        unitNetPriceCcw: 0,
        extendedNetPriceCcw: 0,
        parentGroup,
        detectedDurationMonths: inheritedParentTerm,
        realUnitCost: 0,
        isPeriodicSubscription: false
      });
      continue;
    }

    const { realUnitCost, detectedDurationMonths, isPeriodicSubscription } = reconcileCcwContractAmounts({
      partNumber, description, qty, unitNetCcw, extNetCcw, inheritedTerm: inheritedParentTerm, isMotherLine: lineNum.endsWith('.0'),
    });

    processedLines.push({
      lineNumber: lineNum,
      partNumber,
      description,
      qty,
      unitListPrice: unitList,
      unitNetPriceCcw: unitNetCcw,
      extendedNetPriceCcw: extNetCcw,
      parentGroup,
      detectedDurationMonths,
      realUnitCost,
      isPeriodicSubscription
    });
  }

  return processedLines;
}
