// ============================================================================
// CISCO AUTOMATED v2.1 - AI FEEDBACK & TICKET ADVISOR (GEMINI & DETERMINISTIC)
// Evaluates feasibility, diagnoses root causes, and proposes solutions WITHOUT modifying code
// ============================================================================

import { FeedbackTicket } from './types';

export interface AiTicketDiagnosis {
  isFeasible: 'YES' | 'CONDITIONAL' | 'NO';
  feasibilityVerdict: string;
  rootCauseAnalysis: string;
  proposedSolution: string;
  technicalImpact: string;
  affectedModules: string[];
  estimatedEffort: 'Bajo (1 - 2 horas)' | 'Medio (Medio día)' | 'Alto (1 - 2 días)' | 'Complejo / Requiere Arquitectura';
  recommendedResponseToUser: string;
  analyzedAt: string;
  analyzedByModel: string;
}

function generateDeterministicDiagnosis(ticket: FeedbackTicket): AiTicketDiagnosis {
  const text = `${ticket.title} ${ticket.description}`.toLowerCase();
  const mod = ticket.module;

  const isFeasible: 'YES' | 'CONDITIONAL' | 'NO' = 'YES';
  let feasibilityVerdict = '✅ Totalmente Viable en la arquitectura actual';
  let rootCause = 'La funcionalidad o reporte solicitado encaja de forma natural en los flujos actuales de la aplicación.';
  let proposedSolution: string;
  let technicalImpact = 'Bajo riesgo. No altera las fórmulas maestras de cálculo comercial.';
  const affectedModules: string[] = [];
  let estimatedEffort: AiTicketDiagnosis['estimatedEffort'];

  if (text.includes('margen') || text.includes('arancel') || text.includes('precio') || text.includes('cálculo')) {
    rootCause = 'Relacionado con la lógica de costeo en cascada (List Price -> Descuento -> Costo Neto -> Internación 7% -> Arancel 6% -> Margen 5% -> Venta).';
    proposedSolution = 'Revisar la función calculateLineItemCosts() en src/core/calculations.ts. Validar si el SKU está catalogado como Intangible/Software para evitar sobrecargo de internación/arancel.';
    affectedModules.push('src/core/calculations.ts', 'src/core/types.ts');
    technicalImpact = 'Requiere verificar consistencia con los totales del Excel oficial de Cisco CCW.';
    estimatedEffort = 'Bajo (1 - 2 horas)';
  } else if (text.includes('dsv') || mod === 'DSV') {
    rootCause = 'Relacionado con el módulo generador de plantillas DSV y códigos XCL de partners.';
    proposedSolution = 'Ajustar el mapeo de columnas y suscripciones en src/modules/dsv/dsvEngine.ts o enriquecer la base de partners en src/hooks/usePartnerDatabase.ts.';
    affectedModules.push('src/modules/dsv/DsvView.tsx', 'src/modules/dsv/dsvEngine.ts');
    estimatedEffort = 'Bajo (1 - 2 horas)';
  } else if (text.includes('bo') || text.includes('bodega') || mod === 'BO_TRACKING') {
    rootCause = 'Asociado al ciclo de vida de Back Orders, asignación de bodegas E1/ED o sincronización con Firestore.';
    proposedSolution = 'Intervenir boTrackingService.ts para ajustar la máquina de estados de etapas logísticas o boSkuCatalogService.ts para la persistencia del catálogo de números de parte.';
    affectedModules.push('src/modules/bo/boTrackingService.ts', 'src/modules/bo/BoRequestModal.tsx');
    estimatedEffort = 'Medio (Medio día)';
  } else if (text.includes('excel') || text.includes('exportar') || text.includes('columna')) {
    rootCause = 'Procesamiento de libro binario Excel y mapping de encabezados CCW.';
    proposedSolution = 'Modificar excelEngine.ts agregando la columna o formato solicitado en generateOptimizedWorkbook().';
    affectedModules.push('src/core/excelEngine.ts');
    estimatedEffort = 'Bajo (1 - 2 horas)';
  } else if (ticket.type === 'FEATURE_REQUEST') {
    feasibilityVerdict = '✅ Viable como nuevo componente o vista';
    rootCause = 'Solicitud de nueva característica para ampliar la productividad de los equipos de preventa y PM.';
    proposedSolution = `Diseñar un componente modular específico dentro de src/modules/${mod.toLowerCase()} e integrarlo en la navegación principal.`;
    affectedModules.push(`src/modules/${mod.toLowerCase()}`);
    estimatedEffort = 'Alto (1 - 2 días)';
  } else {
    proposedSolution = 'Revisar componentes visuales y validaciones de estado en la vista correspondiente.';
    affectedModules.push(`src/modules/${mod.toLowerCase()}`);
    estimatedEffort = 'Bajo (1 - 2 horas)';
  }

  const responseGreeting = `Hola ${ticket.author.fullName}, hemos analizado tu reporte con el equipo de arquitectura de Cisco Automated.`;
  const responseBody = `${feasibilityVerdict}. ${rootCause} Solución técnica recomendada: ${proposedSolution}`;

  return {
    isFeasible,
    feasibilityVerdict,
    rootCauseAnalysis: rootCause,
    proposedSolution,
    technicalImpact,
    affectedModules,
    estimatedEffort,
    recommendedResponseToUser: `${responseGreeting}\n\n${responseBody}\n\nQuedamos atentos a tus comentarios mientras programamos su atención.`,
    analyzedAt: new Date().toISOString(),
    analyzedByModel: 'Cisco Automated AI Engine (Deterministic + Heuristic)',
  };
}

/** Analyze support data on the device. Tickets can contain personal or commercial data. */
export async function analyzeTicketWithAi(ticket: FeedbackTicket): Promise<AiTicketDiagnosis> {
  return generateDeterministicDiagnosis(ticket);
}
