// ============================================================================
// CISCO AUTOMATED - CHILEAN DATA GOVERNANCE & LEGAL COMPLIANCE HELPERS
// Marcos aplicables (diciembre 2026):
// - Ley N° 19.628 (vigente hoy) y Ley N° 21.719 (en vigor 15 oct. 2027 según Ley N° 21.855)
// - Ley N° 21.663 (Ley Marco de Ciberseguridad / ANCI: 3h / 72h / 15d)
// - Ley N° 21.459 (Delitos Informáticos) y Ley N° 21.595 (Delitos Económicos / MPD)
// - Ley N° 19.799 (Documentos Electrónicos y Firma Electrónica Simple - FES)
// - Código Tributario y Ley N° 21.713 (Conservación de respaldos: 6 años)
// ============================================================================

export const TAX_RETENTION_YEARS = 6;
export const ARCOP_RESPONSE_DAYS = 30;
export const ARCOP_EXTENDED_DAYS = 60;
export const ANCI_EARLY_WARNING_HOURS = 3;
export const ANCI_TECHNICAL_UPDATE_HOURS = 72;
export const ANCI_FINAL_REPORT_DAYS = 15;

export interface LegalHoldRecord {
  legalHold?: boolean | null;
  retentionUntil?: string | null;
  lifecycleState?: string | null;
}

export interface AnciIncidentDeadlines {
  detectedAt: string;
  earlyWarningAt: string;   // Máximo 3 horas (alerta temprana ANCI)
  technicalUpdateAt: string; // Máximo 72 horas (reporte técnico)
  finalReportAt: string;     // Máximo 15 días corridos (informe final)
}

export interface DataClassificationRow {
  flow: string;
  classification: string;
  legalBasis: string;
  retentionLabel: string;
  internationalTransferNote: string;
}

export const CHILE_DATA_CLASSIFICATION_MATRIX: DataClassificationRow[] = [
  {
    flow: 'Cotizaciones aceptadas, DSV, BO y comprobantes Portal Partner',
    classification: 'Confidencial comercial + Datos de contacto',
    legalBasis: 'Ejecución de contrato y obligación tributaria (Código Tributario / Ley N° 21.713 / Ley N° 19.799)',
    retentionLabel: '6 años desde cierre u otorgamiento (bloqueo legal de borrado)',
    internationalTransferNote: 'Procesamiento cifrado TLS/AES en infraestructura cloud y servicio de correo transaccional con DPA corporativo.',
  },
  {
    flow: 'Cotizaciones en borrador / no aceptadas y registros de prospección',
    classification: 'Confidencial comercial + Datos personales de contacto',
    legalBasis: 'Ejecución de medidas precontractuales / interés legítimo',
    retentionLabel: 'Según vigencia comercial y política de supresión aprobada por Legal',
    internationalTransferNote: 'Almacenamiento cloud corporativo y caché local cifrado del equipo.',
  },
  {
    flow: 'Cuentas de usuario, bitácora de auditoría y eventos 2FA',
    classification: 'Seguridad y trazabilidad MPD (Ley N° 21.595 / Ley N° 21.459)',
    legalBasis: 'Obligación legal de seguridad y debida diligencia',
    retentionLabel: 'Conservación inmutable append-only (mínimo 6 años para evidencia de auditoría)',
    internationalTransferNote: 'Registros minimizados sin contraseñas ni claves en texto plano.',
  },
  {
    flow: 'Extracción técnica asistida (Preventa IA)',
    classification: 'Requerimiento técnico minimizado',
    legalBasis: 'Interés legítimo operacional con minimización previa obligatoria',
    retentionLabel: 'Adjuntos y tickets originales permanecen solo en el equipo local',
    internationalTransferNote: 'Solo modelos aprobados en servidor; filtro previo elimina RUT, correos, teléfonos y texto no técnico.',
  },
  {
    flow: 'Casos ARCOP+ e Incidentes ANCI',
    classification: 'Cumplimiento legal y derechos de titulares',
    legalBasis: 'Ley N° 19.628, Ley N° 21.719 (oct. 2027) y Ley N° 21.663',
    retentionLabel: '6 años como evidencia de cumplimiento y respuesta a autoridad',
    internationalTransferNote: 'Expediente documental detallado bajo custodia corporativa segura.',
  },
];

export const DESKTOP_CUSTODY_CHECKLIST = [
  'Cifrado de volumen completo activo (BitLocker en Windows / FileVault en macOS) en equipos con copias locales.',
  'Cuentas de sistema operativo individuales y bloqueo automático de sesión por inactividad.',
  'Dominio corporativo verificado en el servicio de correo transaccional (reemplazar remitente de pruebas y buzones personales).',
  'Contratos de encargo de tratamiento (DPA) vigentes para infraestructura cloud, correo, seguimiento logístico y proveedores IA.',
  'Rotación periódica de credenciales/API keys y aprobación independiente antes de promover cambios a canales productivos.',
];

/** Calcula fecha de vencimiento de retención tributaria (+6 años) según Código Tributario / Ley N° 21.713. */
export function computeTaxRetentionUntilIso(fromIso?: string, years: number = TAX_RETENTION_YEARS): string {
  const baseMs = fromIso ? Date.parse(fromIso) : Date.now();
  const date = Number.isFinite(baseMs) ? new Date(baseMs) : new Date();
  date.setUTCFullYear(date.getUTCFullYear() + Math.max(1, years));
  return date.toISOString();
}

/** Calcula la fecha límite (YYYY-MM-DD) para responder una solicitud ARCOP+ (Art. 11 Ley N° 21.719: 30 días corridos). */
export function computeArcopDueDate(fromIso?: string, extended: boolean = false): string {
  const baseMs = fromIso ? Date.parse(fromIso) : Date.now();
  const date = Number.isFinite(baseMs) ? new Date(baseMs) : new Date();
  const days = extended ? ARCOP_EXTENDED_DAYS : ARCOP_RESPONSE_DAYS;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Calcula los 3 hitos obligatorios de notificación ANCI (Ley N° 21.663): 3h, 72h y 15 días corridos. */
export function computeAnciDeadlines(detectedAtIso?: string): AnciIncidentDeadlines {
  const baseMs = detectedAtIso ? Date.parse(detectedAtIso) : Date.now();
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return {
    detectedAt: new Date(safeBaseMs).toISOString(),
    earlyWarningAt: new Date(safeBaseMs + ANCI_EARLY_WARNING_HOURS * 3_600_000).toISOString(),
    technicalUpdateAt: new Date(safeBaseMs + ANCI_TECHNICAL_UPDATE_HOURS * 3_600_000).toISOString(),
    finalReportAt: new Date(safeBaseMs + ANCI_FINAL_REPORT_DAYS * 86_400_000).toISOString(),
  };
}

/** Determina si un registro está protegido contra borrado físico por retención legal o tributaria vigente. */
export function isUnderLegalHold(
  record: LegalHoldRecord | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!record || typeof record !== 'object') return false;
  if (record.legalHold === true) return true;
  if (typeof record.retentionUntil === 'string' && record.retentionUntil.trim()) {
    const untilMs = Date.parse(record.retentionUntil);
    // Fail-closed: si retentionUntil existe pero no es una fecha ISO válida, se protege el registro
    if (!Number.isFinite(untilMs) || untilMs >= nowMs) {
      return true;
    }
  }
  return false;
}

/**
 * Defensa en profundidad previa al envío de texto a modelos IA externos:
 * remueve explícitamente RUTs chilenos, correos electrónicos, teléfonos y posibles referencias nominales.
 * Debe combinarse siempre con `minimizeCommercialAiText(...)`.
 */
export function redactChileanPiiForAi(rawText: string): string {
  if (!rawText) return '';
  return rawText
    // Etiquetas explícitas de identificador/contacto (procesa formatos completos antes de los regex sueltos para evitar fugas parciales)
    .replace(
      /\b(?:rut|correo|email|e-mail|telefono|teléfono|fono|celular)[ \t]*[:=-][ \t]*(?:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\d{1,2}\.\d{3}\.\d{3}-?[\dkK]\b|\d{1,2}[ \t]\d{3}[ \t]\d{3}[ \t-][\dkK]\b|\d{7,8}-[\dkK]\b|\d{7,8}[kK]\b|(?:\([ \t]*\+?56[ \t]*\)|\+?56)[ \t.-]*(?:9|22|2|[3-7]\d)(?:[ \t.-]*\d{3,4}){1,2}\b|\b(?:9|22|2|[3-7]\d)(?:[ \t.-]+\d{4}[ \t.-]?\d{4}|[ \t.-]+\d{3}[ \t.-]+\d{4})\b|\d{8,11}\b)/gi,
      ' '
    )
    // Limpia etiquetas vacías o correos malformados sin borrar códigos de producto Cisco
    .replace(
      /\b(?:correo|email|e-mail)[ \t]*[:=-][ \t]*(?!(?:c[189]\d{3}|ws-c|mr\d|ms\d|mx\d|cw9|isr|asr|fpr|n[39]k|ie-|glc-|sfp|qsfp|con-|lic-|cp-))[^\s\n,;]+/gi,
      ' '
    )
    .replace(/\b(?:rut|telefono|teléfono|fono|celular)[ \t]*[:=-][ \t]*(?=[,;\n]|$)/gi, ' ')
    // RUT chileno: exige formato con puntos, espacios, guion o dígito verificador K/k (evita borrar Deal IDs / SOs numéricos)
    .replace(/\b\d{1,2}\.\d{3}\.\d{3}-?[\dkK]\b/g, ' ')
    .replace(/\b\d{7,8}-[\dkK]\b/g, ' ')
    .replace(/\b\d{1,2}[ \t]\d{3}[ \t]\d{3}[ \t-][\dkK]\b/g, ' ')
    .replace(/\b\d{7,8}[kK]\b/g, ' ')
    // Correos electrónicos
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
    // Teléfonos chilenos/internacionales: usa [ \t.-] para nunca cruzar saltos de línea ni borrar Deal IDs/SOs planos
    .replace(/(?:\([ \t]*\+?56[ \t]*\)|\+56)[ \t.-]*(?:9|22|2|[3-7]\d)(?:[ \t.-]*\d{3,4}){1,2}\b/g, ' ')
    .replace(/\b(?:9|22|2|[3-7]\d)[ \t.-]+\d{4}[ \t.-]?\d{4}\b/g, ' ')
    .replace(/\b(?:9|22|2|[3-7]\d)[ \t.-]+\d{3}[ \t.-]+\d{4}\b/g, ' ')
    .replace(
      /\b(?:contacto|atencion|atención)\s*[:=-]\s*[^\n,;]+?(?=\s+(?:c[189]\d{3}|isr\d|asr\d|n[39]k|ws-c|mr\d|ms\d|mx\d|cw9|fpr|ie-|glc-|sfp|qsfp|con-|lic-|cp-|ma-pwr|cab-|air-|dna-|fmc|asa|csf)\b|\s+\d+x\s+|[\n,;]|$)/gi,
      ' '
    )
    .replace(/\b(?:direccion|dirección|domicilio)\s*[:=-]\s*[^\n,;]+/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
