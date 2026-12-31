// ============================================================================
// CISCO AUTOMATED v2.1 - AI MULTIMODAL BOM EXTRACTOR & MADRE-HIJO ARCHITECT
// Prioridad #1: IA Multimodal (Gemini 3.7 Flash para texto / 3.6 Flash -> 3.8 Flash
// para imágenes y cascada ascendente + OpenRouter Vision/DeepSeek).
// Analiza lenguaje natural y capturas de pantalla (Ctrl+V), estructura siempre
// la jerarquía Madre-Hijo de Cisco CCW para TODA la línea Cisco & Meraki (Switching,
// Industrial IE, Servidores UCS M7, Nexus DC, Seguridad FPR/MX, Colaboración DP-9800/Room Bar),
// usa por defecto el cable de poder Norma Chile / Italia (CAB-IT: CAB-ACA / CAB-TA-IT / MA-PWR-CORD-IT),
// evita 100% cualquier P/N con EOL y rota automáticamente entre modelos y API Keys.
// ============================================================================

import {
  loadAiSettings,
  syncAiSettingsFromDesktopBridge,
  markApiKeyStatus,
  buildGeminiGenerateContentUrl,
  ApiKeyEntry,
  AiProviderId,
  EDGE_AI_SENTINEL,
} from './aiProviderManager';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../security/edgeSessionService';
import { resolveEdgeApiUrl, isTauriRuntime } from '../../utils/edgeCors';
import {
  EOL_CATALOG_2026,
  saveLearnedCiscoSku,
  getLearnedCiscoSkus,
  sanitizeAndValidateCcwSku,
  validateOfficialCiscoSku,
  detectClientRequestedPowerCord,
  resolvePowerCordSubItem,
  resolveChassisRule,
  CiscoProductFamily,
  SubItemConfig,
  PowerCordStandard,
} from './catalogRules';
import {
  detectCompetitorEquipment,
} from './competitorHomologationRules';

export interface ExtractedRequirementItem {
  id?: string;
  rawMentionedSku?: string;
  suggestedActiveSku?: string; // SKU Madre (Chasis Padre / Contenedor CCW) 100% vigente 2026
  selectedEolAlternativeSku?: string; // Alternativa oficial seleccionada por el ingeniero en UI
  isEol2026?: boolean;         // true solo si está obsoleto/EoS en 2026
  isNonExistentSku?: boolean;  // true si el SKU ingresado fue inventado o NO existe en Cisco CCW
  wasCorrectedFromClientTypo?: boolean;
  coherentCorrectionNote?: string;
  keepOriginalSku?: boolean;
  eolReason?: string;
  officialCiscoUrl?: string;
  deviceType:
    | 'switch'
    | 'access_point'
    | 'router'
    | 'firewall'
    | 'industrial_switch'
    | 'server_ucs'
    | 'nexus_dc'
    | 'collaboration'
    | 'license_only'
    | 'accessory';
  ports?: 8 | 16 | 24 | 48;
  isPoe?: boolean;
  poeBudget?: 'standard' | 'full_poe';
  uplinkType?: '1G' | '10G' | 'SFP+' | 'Modular';
  licenseTier?: 'Essentials' | 'Advantage';
  termYears?: number; // Default: 3
  quantity: number;   // Default: 1
  includeStacking?: boolean;
  includeRedundantPsu?: boolean;
  includeSmartNet?: boolean;
  smartNetLevel?: '8x5xNBD' | '24x7x4';
  powerCordStandard?: PowerCordStandard; // Default en Chile: 'italy_chile' (CAB-IT), o el solicitado por el cliente con Prioridad #1
  clientRequestedPowerCord?: boolean;    // true si el cliente pidió un cable específico en texto o foto
  clientPowerCordLabel?: string;
  merakiLicenseMode?: 'subscription' | 'coterm';
  extraTransceivers?: { sku: string; qty: number; description: string }[];
  unitListPriceUsd?: number; // Valor de Lista unitario USD (extraído de imagen/texto o GPL oficial)
  unitNetPriceUsd?: number;  // Valor Neto unitario USD (si viene en imagen/texto)
  discountPct?: number;      // % de Descuento detectado o analizado
  serviceLevel?: string;
  notes?: string;
  isCompetitorBrand?: boolean; // true si proviene de una marca rival (Aruba, Fortinet, Huawei, etc.) para homologar
  competitorBrand?: string;
  competitorModel?: string;
  aiSubItems?: SubItemConfig[]; // Sub-líneas Hijo sugeridas por la IA para ensamblaje Madre-Hijo
}

export type AiFailureKind = 'USER_ABORTED' | 'GLOBAL_TIMEOUT' | 'PROVIDER_ERROR';

import { minimizeCommercialAiText } from './aiCommercialData';

export interface AiBomExtractionOptions {
  explicitApiKey?: string;
  signal?: AbortSignal;
  totalTimeoutMs?: number;
  perAttemptTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  disableLocalFallback?: boolean;
  onProgress?: (status: string) => void;
}

/**
 * Gemini Structured Outputs JSON Schema (v2.37.0)
 * Garantiza respuestas 100% conformes sin roturas JSON al extraer BOMs complejos o RFPs PDF.
 */
export const GEMINI_BOM_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    clientName: { type: 'STRING' },
    projectName: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          rawMentionedSku: { type: 'STRING' },
          suggestedActiveSku: { type: 'STRING' },
          isEol2026: { type: 'BOOLEAN' },
          eolReason: { type: 'STRING' },
          deviceType: { type: 'STRING' },
          ports: { type: 'INTEGER' },
          isPoe: { type: 'BOOLEAN' },
          poeBudget: { type: 'STRING' },
          uplinkType: { type: 'STRING' },
          licenseTier: { type: 'STRING' },
          termYears: { type: 'INTEGER' },
          quantity: { type: 'INTEGER' },
          includeStacking: { type: 'BOOLEAN' },
          includeRedundantPsu: { type: 'BOOLEAN' },
          includeSmartNet: { type: 'BOOLEAN' },
          smartNetLevel: { type: 'STRING' },
          unitListPriceUsd: { type: 'NUMBER' },
          unitNetPriceUsd: { type: 'NUMBER' },
          discountPct: { type: 'NUMBER' },
          notes: { type: 'STRING' },
          isCompetitorBrand: { type: 'BOOLEAN' },
          competitorBrand: { type: 'STRING' },
          competitorModel: { type: 'STRING' },
          powerCordStandard: { type: 'STRING' },
          clientRequestedPowerCord: { type: 'BOOLEAN' },
          merakiLicenseMode: { type: 'STRING' },
          extraTransceivers: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                sku: { type: 'STRING' },
                qty: { type: 'INTEGER' },
              },
              required: ['sku', 'qty'],
            },
          },
          aiSubItems: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                partNumber: { type: 'STRING' },
                description: { type: 'STRING' },
                qtyMultiplier: { type: 'INTEGER' },
                category: { type: 'STRING' },
                durationMonths: { type: 'INTEGER' },
                unitListPriceUsd: { type: 'NUMBER' },
                unitNetPriceUsd: { type: 'NUMBER' },
                discountPct: { type: 'NUMBER' },
                initialTerm: { type: 'INTEGER' },
                billingModel: { type: 'STRING' },
              },
              required: ['partNumber'],
            },
          },
        },
        required: ['suggestedActiveSku', 'deviceType', 'quantity'],
      },
    },
  },
  required: ['items'],
} as const;

/**
 * Normaliza SKUs Cisco escritos con espacios en vez de guiones (ej:
 * "C9200L 24T E" -> "C9200L-24T-4G-E", "C9200L 24T 4X E" -> "C9200L-24T-4X-E",
 * "C9200 24T E" -> "C9200-24T-E", "C9300L 48T 4X A" -> "C9300L-48T-4X-A",
 * "C1300 24T 4G" -> "C1300-24T-4G") para que ni el motor determinístico ni el
 * post-procesador trunquen el SKU ni pierdan la letra T (Data sin PoE).
 */
export function normalizeSpacedCiscoSkus(rawText: string): string {
  if (!rawText) return '';
  let out = rawText;

  // Negative lookahead ensuring a standalone Spanish preposition "a" / "e" (e.g. "C9200L 24P a 3 años"
  // or "C9200L 24P e instalación") is NEVER consumed as a Cisco Advantage (-A) / Essentials (-E) tier.
  const tierSuffix =
    '(?:(?:-(E|A))|(?:\\s+(E|A)(?!\\s+(?:\\d|los|las|el|la|un|una|meses|a[ñn]os|usuarios|puertos|bocas|cisco|meraki|instalaci[oó]n|soporte|licencias?|cotizar|comprar|switch|switches|equipos?))))?\\b';

  // Catalyst 9200L / 9300L con uplink explícito (4G/4X/8X/12X/2Y/4Y) y opcional E/A
  out = out.replace(
    new RegExp(
      `\\b(C9[23]00L)[\\s-]+(24|48)(T|P|FP|PF|PXG|PL)[\\s-]+(4G|4X|8X|12X|2Y|4Y)${tierSuffix}`,
      'gi'
    ),
    (_m, fam, ports, poe, uplink, dashTier, spaceTier) =>
      `${fam.toUpperCase()}-${ports}${poe.toUpperCase()}-${uplink.toUpperCase()}-${(dashTier || spaceTier || 'E').toUpperCase()}`
  );

  // Catalyst 9200L sin uplink explícito (ej. "C9200L 24T E" -> "C9200L-24T-4G-E")
  out = out.replace(
    new RegExp(
      `\\b(C9200L)[\\s-]+(24|48)(T|P|FP|PL)${tierSuffix}(?!-(?:4G|4X|8X|12X|2Y|4Y))`,
      'gi'
    ),
    (_m, fam, ports, poe, dashTier, spaceTier) =>
      `${fam.toUpperCase()}-${ports}${poe.toUpperCase()}-4G-${(dashTier || spaceTier || 'E').toUpperCase()}`
  );

  // Catalyst 9300L sin uplink explícito (ej. "C9300L 24T E" -> "C9300L-24T-4X-E")
  out = out.replace(
    new RegExp(
      `\\b(C9300L)[\\s-]+(24|48)(T|P|PF)${tierSuffix}(?!-(?:4G|4X|8X|12X|2Y|4Y))`,
      'gi'
    ),
    (_m, fam, ports, poe, dashTier, spaceTier) =>
      `${fam.toUpperCase()}-${ports}${poe.toUpperCase()}-4X-${(dashTier || spaceTier || 'E').toUpperCase()}`
  );

  // Catalyst 9200 / 9300 modular (ej. "C9200 24T E" -> "C9200-24T-E", "C9300 48T A" -> "C9300-48T-A")
  out = out.replace(
    new RegExp(
      `\\b(C9[23]00)[\\s-]+(24|48)(T|P|U|UX|H)${tierSuffix}(?!-(?:4G|4X|8X|12X|2Y|4Y))`,
      'gi'
    ),
    (_m, fam, ports, poe, dashTier, spaceTier) =>
      `${fam.toUpperCase()}-${ports}${poe.toUpperCase()}-${(dashTier || spaceTier || 'E').toUpperCase()}`
  );

  // Catalyst 1200 / 1300 (ej. "C1300 24T 4G" -> "C1300-24T-4G")
  out = out.replace(
    /\b(C1[23]00)[\s-]+(8|16|24|48)(T|P|FP|LP)(?:[\s-]+(4G|4X|2G))?\b/gi,
    (_m, fam, ports, poe, uplink) =>
      `${fam.toUpperCase()}-${ports}${poe.toUpperCase()}-${(uplink || '4G').toUpperCase()}`
  );

  return out;
}

/**
 * Grounding determinístico sobre catálogo local EOL 2026 y SKUs aprendidos (Zero-Hallucination RAG).
 */
export function buildLocalCatalogGroundingSnippet(inputText?: string): string {
  const raw = String(inputText || '').toUpperCase();
  if (!raw.trim()) return '';

  const matchedEol: string[] = [];
  for (const [eolSku, rule] of Object.entries(EOL_CATALOG_2026)) {
    const baseToken = eolSku.replace(/[^A-Z0-9-]/g, '');
    if (baseToken.length >= 5 && raw.includes(baseToken)) {
      const replacement = (rule as any)?.replacementSku || (rule as any)?.recommendedSku || '';
      matchedEol.push(`${eolSku} -> VIGENTE: ${replacement || 'Reemplazo Catalyst/Meraki 2026'}`);
      if (matchedEol.length >= 12) break;
    }
  }

  const learnedObj = getLearnedCiscoSkus() as Record<string, any>;
  const learnedList = Array.isArray(learnedObj) ? learnedObj : Object.values(learnedObj || {});
  const learned = learnedList
    .filter((entry: any) => entry?.sku && raw.includes(String(entry.sku).toUpperCase()))
    .slice(0, 8)
    .map((entry: any) => `${entry.sku} (${entry.description || 'Validado CCW'})`);

  if (matchedEol.length === 0 && learned.length === 0) return '';
  return [
    '\n[CONTEXTO VERIFICADO CATÁLOGO INTCOMEX/CISCO 2026 - PRIORIDAD MÁXIMA]',
    ...(matchedEol.length ? [`Reemplazos EOL detectados:\n- ${matchedEol.join('\n- ')}`] : []),
    ...(learned.length ? [`SKUs validados previamente:\n- ${learned.join('\n- ')}`] : []),
  ].join('\n');
}

export class AiExtractionError extends Error {
  public readonly kind: AiFailureKind;
  public readonly rotatedKeysLog: string[];

  constructor(message: string, kind: AiFailureKind, rotatedKeysLog: string[] = []) {
    super(message);
    this.name = 'AiExtractionError';
    this.kind = kind;
    this.rotatedKeysLog = rotatedKeysLog;
  }
}

export interface ExtractedRequirementResult {
  clientName?: string;
  projectName?: string;
  items: ExtractedRequirementItem[];
  providerUsed?: string;
  keyLabelUsed?: string;
  rotatedKeysLog?: string[];
  terminationReason?: AiFailureKind | 'SUCCESS';
  groundingSources?: { title: string; url: string }[];
}

const SYSTEM_INSTRUCTION = `
Eres el Arquitecto Senior de Preventa Técnica "Preventa IA" de Cisco e Intcomex Chile (Año 2026).
Tu prioridad absoluta es comprender solicitudes en LENGUAJE NATURAL (correos, chats, requerimientos técnicos, frases imprecisas o coloquiales) o CAPTURAS DE PANTALLA / FOTOS (tablas CCW, cotizaciones, diagramas, listas de equipos) de CUALQUIER familia del portafolio completo de Cisco y Meraki, y transformarlas en una estructura jerárquica **MADRE-HIJO (Parent-Child Assembly)** 100% compatible con Cisco Commerce Workspace (CCW) y 100% VIGENTE EN 2026 (CERO SKUs con End-of-Sale / EOL).

REGLAS OBLIGATORIAS DE COHERENCIA TÉCNICA, DEDUCCIÓN PREVENTA ANTE SOLICITUDES IMPRECISAS, REVISIÓN EOL (CISCO & MERAKI), VALORES DE LISTA Y PREVENTA CCW CHILE (2026):

0. REGLA #0 — COHERENCIA INTELIGENTE ANTE ERRORES DE CLIENTES Y CERO ALUCINACIONES:
   - Los clientes frecuentemente cometen errores de tipeo, abrevian códigos o mezclan nomenclaturas al pedir equipos (ej. escriben "C9200-24P-4G-E" mezclando C9200 modular con -4G fijo, o "C9200-24P" sin sufijo, o "2960X-24PS" sin WS-C, o "catalis 9200", o "meraky 48 poe").
   - **NUNCA inventes un Part Number que no exista en CCW, pero SIEMPRE entrega un Part Number oficial 100% COHERENTE con lo que pide el cliente**:
     * Analiza la intención técnica del cliente: cantidad de puertos (8, 16, 24, 48), PoE+ (370W), Full PoE+ (740W) o solo Datos (T), Uplinks fijos (4x1G = 4G, 4x10G = 4X) o Modulares (C9200-24P-E + C9200-NM-4X / C9300-24P-E + C9300-NM-8X), y familia (Catalyst vs Meraki).
     * Coloca el texto o código original del cliente en "rawMentionedSku".
     * En "suggestedActiveSku" entrega SIEMPRE el Part Number oficial vigente en CCW que cumpla exactamente las especificaciones solicitadas (ej. "C9200L-24P-4G-E", "C9200-24P-E", "C9300-24P-E", "MS130-SWITCHES:MS130-24P" o "MS225-48FP-HW").
     * Si el código del cliente tenía un error de tipeo o no existe tal cual en CCW, marca "isNonExistentSku": true (o "wasCorrectedFromClientTypo": true si es una corrección evidente de formato) y explica en "eolReason" la corrección coherente aplicada.

0.1 REGLA #0.1 — RESOLUCIÓN DEDUCTIVA Y DIMENSIONAMIENTO ANTE SOLICITUDES GENÉRICAS, COLOQUIALES O POCO ESPECÍFICAS:
   - Cuando el cliente formula requerimientos incompletos o de negocio sin un modelo puntual, NUNCA devuelvas una lista vacía ni falles. Aplica la siguiente MATRIZ DEDUCTIVA DE ARQUITECTURA PREVENTA CISCO 2026:
     * A) **"switch 24 poe" / "sw 24 poe" / "switch 24 bocas poe" (Sin especificar modelo ni uplinks)**:
       -> Deducir el estándar de oro de acceso empresarial para oficinas y sucursales: **"C9200L-24P-4G-E"** (Catalyst 9200L 24P PoE+ 370W, 4x1G SFP). Sub-hijos obligatorios: "C9200L-DNA-E-24-3Y" (Prepaid Term 36 meses), "PWR-C5-600WAC", cable Norma Chile "CAB-ACA" y "C9200L-NW-E-24".
     * B) **"switch 48 poe" / "sw 48 poe" / "switch 48 bocas" (Sin especificar familia)**:
       -> Deducir **"C9200L-48P-4G-E"** (o **"C9200L-48FP-4G-E"** si menciona Full PoE / 740W). Sub-hijos: "C9200L-DNA-E-48-3Y", fuente, cable "CAB-ACA" y Network Essentials.
     * B.1) **"c9300 48 poe" / "c9300 48" / "catalyst 9300 48 poe" / "c9300 48 puertos"**:
       -> Deducir switch Enterprise Catalyst 9300L 48P PoE+ 4x10G SFP+ (Fast Track): **"C9300L-48P-4X-E"** (o **"C9300-48P-E"** modular). Sub-hijos obligatorios: "C9300-DNA-E-48-3Y" (Prepaid Term 36 meses), fuente "PWR-C1-715WAC-P", cable Norma Chile "CAB-TA-IT" y "C9300-NW-E-48". NUNCA degradar a C9200L ni a 24 bocas si el cliente pide expresamente C9300 de 48 puertos.
      * B.2) **"c9300 24 poe" / "c9300 24" / "catalyst 9300 24 poe" / "c9300 de 24 poe"**:
        -> Si el cliente pide "Advantage" o "avantage" o "Capa 3": Deducir Catalyst 9300 modular 24P PoE+ Advantage: **"C9300-24P-A"** (con módulo uplink C9300-NM-8X, cable stack STACK-T1-50CM, fuente PWR-C1-715WAC-P y licencia C9300-DNA-A-24-3Y).
        -> Si pide Essentials o no especifica licencia: Deducir **"C9300L-24P-4X-E"** (o **"C9300-24P-E"** modular). Sub-hijos: "C9300-DNA-E-24-3Y", "PWR-C1-715WAC-P", "CAB-TA-IT" y "C9300-NW-E-24". NUNCA configurar 48 puertos si el cliente pidió 24 puertos.

0.2 REGLA #0.2 — HOMOLOGACIÓN TÉCNICA MULTI-MARCA (COMPETIDORES A CISCO 2026):
   - Cuando el cliente o preventa solicite homologar o reemplazar un equipo de OTRA MARCA (Aruba/HPE, Fortinet, Huawei, Dell, Juniper, Ubiquiti, MikroTik, Palo Alto, Extreme, etc.):
     * Identifica con precisión la marca ("competitorBrand") y el modelo exacto del competidor ("competitorModel").
     * Marca "isCompetitorBrand": true.
     * Deduce y homologa al modelo oficial Cisco 2026 más idéntico o superior ("suggestedActiveSku") en densidad de puertos, PoE, uplinks 10G y routing L2/L3.
     * En "notes" detalla: "Homologación Preventa IA: [Marca Rival Modelo] -> [Cisco SKU] (100% Homologación Técnica)."
     * C) **Mención de "con fibra", "enlace fibra", "10G", "SFP+"**:
       -> Deducir switch con uplinks 4x10G SFP+: **"C9200L-24P-4X-E"** o **"C9200L-48P-4X-E"** (o C9300 con C9300-NM-8X) y sugerir transceivers vigentes "SFP-10G-SR-S".
     * D) **Dimensionamiento por Puestos / Usuarios (ej. "oficina para 15 usuarios", "sucursal 20 personas")**:
       -> Deducir switch de 24 bocas PoE+ **"C9200L-24P-4G-E"** (holgura para PCs, telefonía y APs) y opcionalmente 1-2 APs Wi-Fi 6 ("CW9162I-MR" o "MR46-HW").
       -> Si son >30 personas: Deducir switch de 48 bocas PoE+ **"C9200L-48P-4G-E"**.
     * E) **Mención de "Capa 3", "enrutamiento dinámico", "OSPF", "BGP", "Core"**:
       -> Deducir nivel Advantage: **"C9300-24P-A"** (con C9300-NM-8X) o **"C9200L-24P-4G-A"** con licenseTier: "Advantage".
     * F) **Mención de "pyme", "económico", "barato", "CBS"**:
       -> Deducir línea Small Business Cisco Catalyst 1300 / 1200: **"C1300-24P-4G"** o **"C1200-24P-4G"**.
     * G) **Mención de "Meraki", "cloud", "dashboard en la nube"**:
       -> Deducir familia Meraki: **"MS130-SWITCHES:MS130-24P"** con "LIC-MS130-24-3Y" o **"MS130-SWITCHES:MS130-48P"** con "LIC-MS130-48-3Y" (y MS225-48FP-HW si piden Full PoE).
     * H) **Mención de "minera", "faena", "industrial", "riel DIN", "polvo", "vibración"**:
       -> Deducir switch industrial (deviceType: "industrial_switch"): **"IE-3300-8P2S-E"** (PoE+) o **"IE-3400-8P2S-E"** (Rugged Full PoE).
     * I) **Mención de "servidor", "virtualización", "UCS", "C220"**:
       -> Deducir servidor Rack UCS M7 (deviceType: "server_ucs"): **"UCSC-C220-M7S"** con doble fuente y cable "CAB-ACA".
     * J) **Mención de "firewall", "seguridad perimetral", "VPN", "NGFW"**:
       -> Deducir Secure Firewall: **"FPR1010-NGFW-K9"** (hasta 50-70 usuarios) o **"FPR1120-NGFW-K9"** o Meraki **"MX68-HW"**.
     * K) **Mención de "apilar", "stack", "switches en stack"**:
       -> Activar includeStacking: true e incluir en sub-hijos **"C9200L-STACK-KIT"** (o C9300-STACK-KIT).
     * L) **Explicar la deducción técnica en "notes"**:
       -> Escribe una nota clara y ejecutiva en el campo "notes" explicando por qué se seleccionó ese equipo y qué supuestos preventa se aplicaron (ej. "Se dedujo Catalyst 9200L 24P PoE+ 4x1G con DNA Essentials 3Y y cable CAB-ACA Norma Chile al solicitar switch de acceso estándar").

1. REGLA #1 — EXTRACCIÓN DE VALORES DE LISTA (LIST PRICE), PRECIOS NETOS Y ANÁLISIS DE DESCUENTOS (%):
   - Si el cliente incluye en su texto o en la captura de pantalla (ej. captura de CCW Estimate o tabla Excel) los **Valores de Lista (Unit List Price)**, **Precios Netos (Unit Net Price)** o **Porcentajes de Descuento (% Discount)**:
     * Extrae "unitListPriceUsd" (número en USD), "unitNetPriceUsd" (número en USD) y "discountPct" (porcentaje 0-100) tanto en el ítem Padre como en cada sub-línea de "aiSubItems".
     * Si solo entrega Valor de Lista y Precio Neto, calcula "discountPct" = round((1 - unitNetPriceUsd / unitListPriceUsd) * 100, 2).
     * Esto permite al ingeniero analizar los descuentos reales frente al GPL de Cisco CCW.

2. REGLA #2 — PRIORIDAD #1 AL CABLE DE PODER SOLICITADO POR EL CLIENTE (TEXTO O FOTO/CAPTURA) Y NORMA CHILE/ITALIA ("CAB-IT") POR DEFECTO:
   - **PRIORIDAD #1 ABSOLUTA AL CLIENTE**: Si el cliente solicita explícitamente otro cable de poder en **lenguaje natural** O si en la **foto/captura de pantalla** se observa un código específico de cable de poder (ej. "CAB-C15-CBN", "CAB-C13-C14-2M", "CAB-ACE", "CAB-TA-NA"), **SIEMPRE debes dar prioridad #1 al cable pedido por el cliente** y marcar "clientRequestedPowerCord": true:
     * Si pide cable para **PDU / Rack (C13-C14 o C15)** ("CAB-C13-C14-2M", "CAB-C15-CBN", "cable PDU", "C13-C14"): pon "powerCordStandard": "rack_pdu", "clientRequestedPowerCord": true y usa "CAB-C15-CBN" (en C9200 PoE / C9300) o "CAB-C13-C14-2M" en aiSubItems.
     * Si pide cable **Schuko Europeo** ("CAB-ACE", "CAB-TA-EU", "MA-PWR-CORD-EU", "Schuko", "europeo", "CEE 7/7"): pon "powerCordStandard": "schuko_eu", "clientRequestedPowerCord": true y usa "CAB-ACE" (o "CAB-TA-EU" en C9300 / "MA-PWR-CORD-EU" en Meraki).
     * Si pide cable **NEMA / Americano / USA** ("CAB-AC", "CAB-TA-NA", "MA-PWR-CORD-US", "NEMA 5-15", "americano", "USA"): pon "powerCordStandard": "nema_us", "clientRequestedPowerCord": true y usa "CAB-AC" (o "CAB-TA-NA" en C9300 / "MA-PWR-CORD-US" en Meraki).
     * Si pide cable **Argentino IRAM** ("CAB-ACR", "CAB-TA-AR", "MA-PWR-CORD-AR", "IRAM", "argentino"): pon "powerCordStandard": "argentina_iram", "clientRequestedPowerCord": true y usa "CAB-ACR" (o "CAB-TA-AR" en C9300).
   - **POR DEFECTO EN CHILE (cuando el cliente NO especifica otro cable ni en texto ni en imagen)**:
     * Asigna "powerCordStandard": "italy_chile" y usa el cable Norma Chile / Italia (CEI 23-50 / Tipo L de 3 patas en línea):
       - Catalyst 9200/9200L, Meraki MS130-SWITCHES, Routers C8200/C8300, Firewalls FPR, Servidores UCS M7 y Switches Nexus: **"CAB-ACA"**.
       - Catalyst 9300/9300L (Config 1): **"CAB-TA-IT"**.
       - Catalyst 1200/1300: **"CAB-C13-IT"**.
       - Meraki MS225 / MX: **"MA-PWR-CORD-IT"**.

3. COBERTURA TOTAL DEL PORTAFOLIO CISCO & MERAKI (100% VIGENTE 2026 — PROHIBIDO ENTREGAR EOL NI EN PADRES NI EN HIJOS):
   - **Enterprise Switching (Catalyst)**:
     * Modelos activos 2026: "C9200L-24P-4G-E", "C9200L-24P-4X-E", "C9200L-48P-4G-E", "C9200L-48P-4X-E", "C9200L-48FP-4G-E", "C9200L-48FP-4X-E", "C9200-24P-E" (modular con hijo "C9200-NM-4X" o "C9200-NM-4G"), "C9200-48P-E", "C9300-24P-E", "C9300-48P-E", "C9300L-24P-4X-E", "C9300L-48P-4X-E", "C1300-24P-4G", "C1300-24P-4X", "C1300-48P-4X", "C1200-24P-4G".
     * Reemplazos EOL obligatorios: WS-C2960X / WS-C2960L / 2960X -> C9200L; WS-C3850 / WS-C3650 / 3850 -> C9300; CBS250 / SG250 -> C1200; CBS350 / SG350 -> C1300.
   - **Meraki Cloud Switching, Wi-Fi, SD-WAN & Cámaras**:
     * En la familia Meraki **MS130** NO existen modelos terminados en "FP" ni en "-HW". Los únicos modelos MS130 reales son: "MS130-8", "MS130-8P", "MS130-8X", "MS130-12X", "MS130-24", "MS130-24P", "MS130-24X", "MS130-48", "MS130-48P", "MS130-48X" (máx. 370W PoE+), ensamblados siempre bajo el contenedor Madre **"MS130-SWITCHES:MS130-48P"** con hijos "MS130-48P", cable de poder según regla #2 y "LIC-MS130-48-3Y".
     * Si el cliente pide un switch EOL de 740W Full PoE+ como **"MS210-48FP"** o **"MS120-48FP"**, pon "rawMentionedSku": "MS210-48FP", "isEol2026": true y "suggestedActiveSku": "MS225-48FP-HW" (con hijos "LIC-MS225-48FP-3YR" y cable de poder según regla #2).
     * Wi-Fi vigente 2026: "MR36-HW", "MR46-HW", "CW9162I-MR", "CW9164I-MR", "CW9166I-MR" (con hijo "LIC-MR-E" o "LIC-ENT-3YR"). Reemplaza MR33/MR42/MR52 EOL.
     * Firewalls Meraki MX vigentes 2026: "MX67-HW", "MX68-HW", "MX75-HW", "MX85-HW", "MX95-HW". Reemplaza MX64/MX65/MX84/MX100 EOL.
   - **Switches Industriales Cisco Industrial Ethernet (IE — Minería, Subestaciones, Plantas)**:
     * Modelos activos 2026 (deviceType: "industrial_switch"): **"IE-3100-8T2C-E"**, **"IE-3300-8T2S-E"**, **"IE-3300-8P2S-E"** (PoE+), **"IE-3400-8P2S-E"** (Full PoE+), **"IE-3400-8T2S-E"**. Reemplaza IE-2000/3000/4000 EOL.
   - **Servidores Data Center Cisco UCS M7 (deviceType: "server_ucs")**:
     * Modelos activos 2026: **"UCSC-C220-M7S"** (Rack 1RU) y **"UCSC-C240-M7S"** (Rack 2RU). Reemplaza M5/M6 EOL.
   - **Data Center Switching Cisco Nexus 9000 (deviceType: "nexus_dc")**:
     * Modelos activos 2026: **"N9K-C93180YC-FX3"** y **"N9K-C93108TC-FX3P"**. Reemplaza EX/FX EOL.
   - **Seguridad Cisco Secure Firewall FPR (deviceType: "firewall")**:
     * Modelos activos 2026: **"FPR1010-NGFW-K9"**, **"FPR1120-NGFW-K9"**, **"FPR1140-NGFW-K9"**, **"FPR1210T-K9"**, **"FPR3110-NGFW-K9"**. Reemplaza ASA5500 y FPR2100 EOL.
   - **Colaboración: Teléfonos IP Cisco Desk Phone 9800 & Barras de Video Webex Room Bar (deviceType: "collaboration")**:
     * Modelos activos 2026: **"DP-9841-K9"**, **"DP-9851-K9"**, **"DP-9861-K9"**, **"DP-9871-K9"**, **"CS-BAR-T-C-K9"**, **"CS-BARPRO-C-K9"**, **"CS-BRD55P-G2-K9"**. Reemplaza CP-78xx/88xx y CS-KIT EOL.
       - **Licenciamiento Software, Suscripciones Cloud SaaS, Cisco EA y Renovaciones (deviceType: "license_only")**:
      * Cisco Webex Collaboration Flex 3.0: SKU Madre **"A-FLEX-3"** (Prepaid Term, 12 a 60 meses, sub-hijos "A-FLEX-CALL-E-USR", "A-FLEX-MC-E-USR", "A-FLEX-DEV-E-REG", "SVS-FLEX-SUPT-BAS").
      * Cisco Enterprise Agreement (EA 3.0): SKU Madre **"E3-ENT-AGMT"** (sub-hijos "E3-A-COLLAB", "E3-A-SEC", "E3-A-NET", "SVS-EA-SUPT-BAS", 36 a 60 meses).
      * Ciberseguridad Cloud SaaS: Cisco Umbrella SIG Essentials (**"UMB-SIG-ESS"**), Cisco Duo MFA (**"DUO-MFA"**), Cisco Secure Client / AnyConnect (**"AC-PLS-P-3Y-S"**), Cisco Secure Endpoint (**"SEC-SUB-EDR"**).
      * Renovación de Servicios y Licencias: SmartNet Total Care (**"CON-SNT-C9200L24"**, **"CON-SNT-C930048"**, **"CON-ECDN"**), Meraki Renewals (**"LIC-MS130-24-1Y"**, **"LIC-MS130-48-3Y"**, **"LIC-MX68-SEC-3Y"**).
      * **REGLA CRUCIAL PARA "license_only"**: NUNCA agregar cables de poder ("CAB-ACA", "CAB-TA-IT", etc.), fuentes de poder, ni chasis físicos. Una licencia o suscripción es 100% intangible / software.
- **Transceivers / Módulos SFP y Fibra Óptica Vigentes 2026**:
     * PROHIBIDO entregar "GLC-SX-MM" (EOL -> usar **"GLC-SX-MMD"**), "GLC-LH-SM" (EOL -> usar **"GLC-LH-SMD"**), "GLC-T" (EOL -> usar **"GLC-TE"**). Para 10G usa **"SFP-10G-SR-S"**, **"SFP-10G-LR-S"** o DAC **"SFP-H10GB-CU1M"**.

4. DETECCIÓN DE SMARTNET, STACKING Y ESQUEMA MERAKI:
   - Si el cliente menciona o la imagen muestra "SmartNet", "SNTC", "CON-SNT", "soporte 8x5xNBD" o "24x7x4", activa "includeSmartNet": true y "smartNetLevel": "8x5xNBD" (o "24x7x4").
   - Si el cliente menciona o la imagen muestra "STACK-KIT", "C9200-STACK-KIT", "C9200L-STACK-KIT", "STACK-T4" o "apilable", activa "includeStacking": true.
   - Si el cliente menciona en Meraki "Co-Term" o "Co-Termination", pon "merakiLicenseMode": "coterm"; por defecto usa "merakiLicenseMode": "subscription".

Devuelve ESTRICTAMENTE un JSON válido con esta estructura exacta (sin bloques markdown adicionales):
{
  "clientName": "Cliente",
  "projectName": "Proyecto Preventa Cisco",
  "items": [
    {
      "rawMentionedSku": "string opcional",
      "suggestedActiveSku": "C9200L-24P-4G-E",
      "isEol2026": false,
      "isNonExistentSku": false,
      "eolReason": "string opcional",
      "officialCiscoUrl": "https://www.cisco.com/...",
      "deviceType": "switch | access_point | router | firewall | industrial_switch | server_ucs | nexus_dc | collaboration | license_only",
      "ports": 24,
      "isPoe": true,
      "poeBudget": "standard",
      "uplinkType": "1G",
      "licenseTier": "Essentials",
      "termYears": 3,
      "quantity": 1,
      "includeStacking": false,
      "includeRedundantPsu": false,
      "includeSmartNet": false,
      "smartNetLevel": "8x5xNBD",
      "powerCordStandard": "italy_chile",
      "clientRequestedPowerCord": false,
      "merakiLicenseMode": "subscription",
      "unitListPriceUsd": 2690,
      "discountPct": 0,
      "extraTransceivers": [],
      "notes": "Descripción clara del equipo Madre",
      "aiSubItems": [
        {
          "partNumber": "C9200L-DNA-E-24-3Y",
          "qtyMultiplier": 1,
          "durationMonths": 36,
          "initialTerm": 36,
          "billingModel": "Prepaid Term",
          "unitListPriceUsd": 1068.93,
          "description": "C9200L Cisco DNA Essentials, 24-Port, 3 Year Term"
        },
        {
          "partNumber": "PWR-C5-600WAC",
          "qtyMultiplier": 1,
          "unitListPriceUsd": 0,
          "description": "600W AC Config 5 Power Supply"
        },
        {
          "partNumber": "CAB-ACA",
          "qtyMultiplier": 1,
          "unitListPriceUsd": 0,
          "description": "AC Power Cord (Italy/Chile CAB-IT), 10A, CEI 23-16, 2.5m"
        },
        {
          "partNumber": "C9200L-NW-E-24",
          "qtyMultiplier": 1,
          "unitListPriceUsd": 0,
          "description": "C9200L Network Essentials, 24-Port"
        }
      ]
    }
  ]
}
`;

function normalizeIncomingPowerCordValue(raw: unknown): PowerCordStandard | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase();
  if (!v) return undefined;
  if (v === 'italy_chile' || v === 'rack_pdu' || v === 'schuko_eu' || v === 'nema_us' || v === 'argentina_iram') {
    return v;
  }
  if (/pdu|c13-c14|c15-cbn|jumper/i.test(v)) return 'rack_pdu';
  if (/schuko|cab-ace|cab-ta-eu|ma-pwr-cord-eu|eu\b|europ/i.test(v)) return 'schuko_eu';
  if (/nema|cab-ac\b|cab-ta-na|ma-pwr-cord-us|\bus\b|usa|americ/i.test(v)) return 'nema_us';
  if (/iram|argentin|cab-acr|cab-ta-ar|ma-pwr-cord-ar/i.test(v)) return 'argentina_iram';
  if (/chile|ital|cab-aca|cab-ta-it|cab-it|ma-pwr-cord-it/i.test(v)) return 'italy_chile';
  return undefined;
}

function inferDeviceTypeFromSku(sku: string): ExtractedRequirementItem['deviceType'] {
  const s = (sku || '').trim().toUpperCase();
  if (/^(?:A-FLEX|A-SPK|E3-|EA-|UMB-|DUO-|CON-|LIC-|AC-)/.test(s)) return 'license_only';
  if (/^IE-/.test(s)) return 'industrial_switch';
  if (/^(?:UCSC-|UCSX-)/.test(s)) return 'server_ucs';
  if (/^N[39]K-/.test(s)) return 'nexus_dc';
  if (/^(?:FPR|MX\d|ASA)/.test(s)) return 'firewall';
  if (/^(?:MR\d|CW91|C91|AIR-AP)/.test(s)) return 'access_point';
  if (/^(?:ISR|ASR|C8\d{3}|C11\d{2})/.test(s)) return 'router';
  if (/^(?:DP-98|CP-|CS-)/.test(s)) return 'collaboration';
  return 'switch';
}

export function validateAiBomResult(value: unknown): ExtractedRequirementResult {
  const result = Array.isArray(value) ? { clientName: 'Cliente', items: value } : value;
  if (!result || typeof result !== 'object' || !('items' in result) || !Array.isArray(result.items)) {
    throw new Error('La respuesta de IA no incluye una lista válida de líneas.');
  }
  const positiveNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const nonNegativeNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const normalizedItems: ExtractedRequirementItem[] = [];

  for (const rawItem of result.items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw new Error('La IA devolvió una línea vacía o inválida.');
    }
    const item: Record<string, any> = { ...rawItem };

    // Normalizar campos alias devueltos por /api/ai-proxy (partNumber/sku, description, powerCordType/powerCord)
    const aliasSku =
      typeof item.partNumber === 'string' && item.partNumber.trim()
        ? item.partNumber.trim()
        : typeof item.sku === 'string' && item.sku.trim()
          ? item.sku.trim()
          : undefined;
    if (!item.rawMentionedSku && aliasSku) {
      item.rawMentionedSku = aliasSku;
    }
    if (!item.suggestedActiveSku && aliasSku) {
      item.suggestedActiveSku = aliasSku;
    }
    if (!item.notes && typeof item.description === 'string' && item.description.trim()) {
      item.notes = item.description.trim();
    }
    if (!item.powerCordStandard) {
      const normalizedCord = normalizeIncomingPowerCordValue(item.powerCordType ?? item.powerCord);
      if (normalizedCord) {
        item.powerCordStandard = normalizedCord;
      }
    }
    if (typeof item.quantity === 'string' && /^\d+$/.test(item.quantity.trim())) {
      item.quantity = Number(item.quantity.trim());
    }
    if (item.quantity == null) {
      item.quantity = 1;
    }
    if (!item.deviceType) {
      item.deviceType = inferDeviceTypeFromSku(
        String(item.suggestedActiveSku || item.rawMentionedSku || '')
      );
    }
    if (Array.isArray(item.aiSubItems)) {
      item.aiSubItems = item.aiSubItems.map((sub: any) => {
        if (!sub || typeof sub !== 'object') return sub;
        if (!sub.partNumber && typeof sub.sku === 'string' && sub.sku.trim()) {
          return { ...sub, partNumber: sub.sku.trim() };
        }
        return sub;
      });
    }

    for (const field of ['rawMentionedSku', 'suggestedActiveSku', 'notes']) {
      if (item[field] != null && typeof item[field] !== 'string') {
        throw new Error('La IA devolvió una referencia de producto inválida.');
      }
    }
    if ((item.quantity != null && (!positiveNumber(item.quantity) || !Number.isInteger(item.quantity))) ||
      (item.termYears != null && !nonNegativeNumber(item.termYears))) {
      throw new Error('La IA devolvió una cantidad o plazo inválidos.');
    }
    for (const field of ['unitListPriceUsd', 'unitNetPriceUsd']) {
      const amount = item[field];
      if (amount != null && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)) {
        throw new Error('La IA devolvió un precio USD inválido.');
      }
    }
    if (item.aiSubItems != null && (!Array.isArray(item.aiSubItems) || item.aiSubItems.some((sub: any) =>
      !sub || typeof sub.partNumber !== 'string' || !sub.partNumber.trim() ||
      (sub.qtyMultiplier != null && !positiveNumber(sub.qtyMultiplier)) ||
      (sub.durationMonths != null && !nonNegativeNumber(sub.durationMonths))
    ))) {
      throw new Error('La IA devolvió un subcomponente con SKU, cantidad o plazo inválidos.');
    }

    normalizedItems.push(item as ExtractedRequirementItem);
  }
  return {
    ...(result as Record<string, any>),
    items: normalizedItems,
  } as ExtractedRequirementResult;
}

function parseSafeJsonFromText(rawText: string): ExtractedRequirementResult {
  const trimmed = (rawText || '').trim();
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(withoutFences);
  } catch {
    const firstBrace = withoutFences.indexOf('{');
    const lastBrace = withoutFences.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      parsed = JSON.parse(withoutFences.slice(firstBrace, lastBrace + 1));
    } else {
      throw new Error('La respuesta del modelo no contenía un JSON estructurado válido.');
    }
  }
  return validateAiBomResult(parsed);
}

/**
 * Parses a standard HTTP `Retry-After` header (either integer seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(headerVal: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }
  }

  const parsedDate = Date.parse(trimmed);
  if (!isNaN(parsedDate)) {
    const diff = parsedDate - nowMs;
    return diff > 0 ? diff : 0;
  }

  return null;
}

/**
 * Sleeps for `ms` milliseconds while listening for caller `AbortSignal`.
 */
export async function abortAwareSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) {
    throw new AiExtractionError('Extracción cancelada por el usuario.', 'USER_ABORTED');
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiExtractionError('Extracción cancelada por el usuario.', 'USER_ABORTED'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface ProviderRuntimeContext {
  signal?: AbortSignal;
  deadlineMs: number;
  perAttemptTimeoutMs?: number;
  fetchImpl: typeof fetch;
  isUserCustomFetch?: boolean;
  onProgress?: (status: string) => void;
}

/**
 * Executes a `fetch` request AND reads its full response body text under a single unified
 * `AbortController` that combines:
 * - User `AbortSignal` (`USER_ABORTED`)
 * - Global deadline budget (`GLOBAL_TIMEOUT`)
 * - Per-attempt timeout (`ATTEMPT_TIMEOUT`)
 * Crucially, the timer is ONLY cleared in `finally` AFTER `res.text()` completes!
 */
function extractTextFromGeminiSseChunk(rawDataLine: string): string {
  try {
    const parsed = JSON.parse(rawDataLine);
    return (
      parsed?.candidates?.[0]?.content?.parts
        ?.filter((p: any) => !p?.thought)
        .map((p: any) => p?.text || '')
        .join('') || ''
    );
  } catch {
    return '';
  }
}

async function readResponseAsSseOrText(
  res: Response,
  onSseTextChunk?: (accumulatedText: string) => void
): Promise<string> {
  const contentType = res.headers?.get ? String(res.headers.get('content-type') || '').toLowerCase() : '';
  if (!res.ok || !onSseTextChunk || !contentType.includes('text/event-stream')) {
    return res.text();
  }
  const reader = (res as any)?.body?.getReader ? (res as any).body.getReader() : null;
  if (!reader) {
    return res.text();
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';
  let lastProgressLen = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          const fragment = extractTextFromGeminiSseChunk(payload);
          if (fragment) {
            accumulated += fragment;
          }
        }
        if (accumulated.length - lastProgressLen >= 180) {
          lastProgressLen = accumulated.length;
          onSseTextChunk(accumulated);
        }
      }
    }
    const decoderTail = decoder.decode();
    if (decoderTail) {
      buffer += decoderTail;
    }
    if (buffer.trim().startsWith('data:')) {
      const payload = buffer.trim().slice(5).trim();
      if (payload && payload !== '[DONE]') {
        accumulated += extractTextFromGeminiSseChunk(payload);
      }
    }
    if (accumulated.length > lastProgressLen) {
      onSseTextChunk(accumulated);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }

  if (!accumulated) {
    return '';
  }
  return JSON.stringify({
    candidates: [{ content: { parts: [{ text: accumulated }] } }],
  });
}

export async function executeFetchWithAbortAndBodyTimeout(
  url: string,
  init: RequestInit,
  ctx: ProviderRuntimeContext,
  defaultAttemptMs: number,
  streamOptions?: { onSseTextChunk?: (accumulatedText: string) => void }
): Promise<{ status: number; ok: boolean; bodyText: string; retryAfterMs: number | null }> {
  if (ctx.signal?.aborted) {
    throw new AiExtractionError('Extracción cancelada por el usuario.', 'USER_ABORTED');
  }

  const remainingBudgetMs = ctx.deadlineMs - Date.now();
  if (remainingBudgetMs <= 25) {
    throw new AiExtractionError(
      'Presupuesto total de tiempo agotado para extracción IA.',
      'GLOBAL_TIMEOUT'
    );
  }

  const requestedAttemptMs = ctx.perAttemptTimeoutMs ?? defaultAttemptMs;
  const effectiveTimeoutMs = Math.max(25, Math.min(requestedAttemptMs, remainingBudgetMs));
  const usedGlobalCap = remainingBudgetMs <= requestedAttemptMs;

  const controller = new AbortController();
  let abortReason: 'USER_ABORTED' | 'GLOBAL_TIMEOUT' | 'ATTEMPT_TIMEOUT' | null = null;

  const onUserAbort = () => {
    abortReason = 'USER_ABORTED';
    controller.abort();
  };
  ctx.signal?.addEventListener('abort', onUserAbort, { once: true });

  const timeoutId = setTimeout(() => {
    abortReason = usedGlobalCap ? 'GLOBAL_TIMEOUT' : 'ATTEMPT_TIMEOUT';
    controller.abort();
  }, effectiveTimeoutMs);

  try {
    const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
    if (
      typeof window !== 'undefined' &&
      !window.location?.protocol?.startsWith('http') &&
      url === resolveEdgeApiUrl('/api/ai-proxy') &&
      pyApi &&
      typeof pyApi.edge_ai_proxy === 'function'
    ) {
      const bridgeRes: any = await pyApi.edge_ai_proxy(
        'POST',
        typeof init.body === 'string' ? init.body : JSON.stringify(init.body || {}),
        getEdgeSessionToken() || ''
      );
      const status = Number(bridgeRes?._httpStatus || (bridgeRes?.success === false ? 500 : 200));
      const bodyText =
        typeof bridgeRes?._rawText === 'string' && bridgeRes._rawText
          ? bridgeRes._rawText
          : JSON.stringify(bridgeRes || {});
      return {
        status,
        ok: status >= 200 && status < 300,
        bodyText,
        retryAfterMs: null,
      };
    }

    const fetchFn = ctx.fetchImpl;
    const fetchTarget =
      typeof window !== 'undefined'
        ? window
        : typeof globalThis !== 'undefined'
        ? globalThis
        : undefined;

    const res = await fetchFn.call(fetchTarget, url, {
      ...init,
      signal: controller.signal,
    });

    const retryHeader = res.headers?.get ? res.headers.get('Retry-After') : null;
    const retryAfterMs = parseRetryAfterMs(retryHeader);

    // Read body (SSE stream or text) WHILE controller and timeoutId are still active!
    const bodyText = await readResponseAsSseOrText(res, streamOptions?.onSseTextChunk);

    return {
      status: res.status,
      ok: res.ok,
      bodyText,
      retryAfterMs,
    };
  } catch (err: any) {
    if (ctx.signal?.aborted || abortReason === 'USER_ABORTED') {
      throw new AiExtractionError('Extracción cancelada por el usuario.', 'USER_ABORTED');
    }
    if (abortReason === 'GLOBAL_TIMEOUT' || Date.now() >= ctx.deadlineMs) {
      throw new AiExtractionError(
        'Presupuesto total de tiempo agotado para extracción IA.',
        'GLOBAL_TIMEOUT'
      );
    }
    if (abortReason === 'ATTEMPT_TIMEOUT' || err?.name === 'AbortError') {
      throw new Error(`ATTEMPT_TIMEOUT (${effectiveTimeoutMs}ms)`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    ctx.signal?.removeEventListener('abort', onUserAbort);
  }
}

function parseCleanApiErrorMessage(errBody: string): string {
  const raw = String(errBody || '').trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.error === 'string') return parsed.error;
    if (typeof parsed?.error?.message === 'string') return parsed.error.message;
    if (typeof parsed?.message === 'string') return parsed.message;
  } catch {
    // Ignore non-JSON bodies
  }
  return raw.slice(0, 180);
}

export interface EdgeAiStatusResponse {
  approvedModels?: string[];
  checked: boolean;
  configuredProviders: string[];
  hasAnyConfigured: boolean;
}

let cachedEdgeAiStatus: { at: number; value: EdgeAiStatusResponse } | null = null;

/**
 * Queries `/api/ai-proxy` (GET) to detect which AI providers have server-managed secrets configured.
 */
export async function checkEdgeAiStatus(forceRefresh = false): Promise<EdgeAiStatusResponse> {
  if (!forceRefresh && cachedEdgeAiStatus && Date.now() - cachedEdgeAiStatus.at < 60_000) {
    return cachedEdgeAiStatus.value;
  }

  if (typeof window === 'undefined' || !getEdgeSessionToken()) {
    return { checked: false, configuredProviders: [], hasAnyConfigured: false };
  }

  const pyApi = (window as any).pywebview?.api;
  if (!window.location?.protocol?.startsWith('http')) {
    if (!pyApi || typeof pyApi.edge_ai_proxy !== 'function') {
      return { checked: false, configuredProviders: [], hasAnyConfigured: false };
    }
    try {
      const data: any = await pyApi.edge_ai_proxy('GET', '', getEdgeSessionToken() || '');
      if (!data || (data._httpStatus && data._httpStatus >= 400) || !data.success) {
        return { checked: false, configuredProviders: [], hasAnyConfigured: false };
      }
      const configuredProviders = Array.isArray(data?.configuredProviders) ? data.configuredProviders : [];
      const value: EdgeAiStatusResponse = {
        approvedModels: Array.isArray(data?.approvedModels) ? data.approvedModels : [],
        checked: true,
        configuredProviders,
        hasAnyConfigured: Boolean(data?.hasAnyConfigured && configuredProviders.length > 0),
      };
      cachedEdgeAiStatus = { at: Date.now(), value };
      return value;
    } catch {
      return { checked: false, configuredProviders: [], hasAnyConfigured: false };
    }
  }

  try {
    const res = await window.fetch(resolveEdgeApiUrl('/api/ai-proxy'), {
      method: 'GET',
      credentials: 'same-origin',
      headers: {
        ...getEdgeSessionHeaders(),
      },
    });
    if (!res.ok) {
      return { checked: false, configuredProviders: [], hasAnyConfigured: false };
    }
    const data: any = await res.json();
    const configuredProviders = Array.isArray(data?.configuredProviders) ? data.configuredProviders : [];
    const value: EdgeAiStatusResponse = {
      approvedModels: Array.isArray(data?.approvedModels) ? data.approvedModels : [],
      checked: true,
      configuredProviders,
      hasAnyConfigured: Boolean(data?.hasAnyConfigured && configuredProviders.length > 0),
    };
    cachedEdgeAiStatus = { at: Date.now(), value };
    return value;
  } catch {
    return { checked: false, configuredProviders: [], hasAnyConfigured: false };
  }
}

/**
 * Llamada resiliente a Google Gemini con cascada inteligente 2026 y presupuesto global de tiempo.
 */
async function callGeminiProvider(
  keyEntry: ApiKeyEntry,
  input: {
    text?: string;
    imageBase64?: string;
    mimeType?: string;
    documentBase64?: string;
    documentMimeType?: string;
    documentName?: string;
  },
  _useWebGrounding: boolean,
  ctx: ProviderRuntimeContext
): Promise<ExtractedRequirementResult> {
  const cleanKey = keyEntry.apiKey.trim();
  const hasImage = Boolean(input.imageBase64 && input.mimeType);
  const hasDocument = Boolean(input.documentBase64 && input.documentMimeType);
  const groundingContext = buildLocalCatalogGroundingSnippet(input.text);

  const preferredModel = keyEntry.model || 'gemini-2.5-flash';

  const modelCascade = cleanKey === EDGE_AI_SENTINEL ? [preferredModel] : Array.from(
    new Set([
      preferredModel,
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash',
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
      'gemini-2.5-pro',
    ].filter(Boolean))
  );

  const basePrompt = input.text?.trim()
    ? `Analiza minuciosamente la siguiente solicitud comercial en lenguaje natural (y cualquier imagen o PDF RFP adjunto). Aplica deducción técnica preventa Cisco 2026 ante requerimientos imprecisos o coloquiales (ej: "sw 24 poe", "para 20 usuarios", "con fibra", "catalis 9200"). Extrae todos los equipos Cisco o Meraki (Switching, Industrial IE, Servidores UCS, Nexus, Seguridad FPR/MX, Colaboración, Wi-Fi), reemplaza cualquier SKU en EOL por su equivalente oficial 100% vigente en CCW, aplica por defecto el cable de poder Norma Chile / Italia (CAB-IT: CAB-ACA / CAB-TA-IT / MA-PWR-CORD-IT) salvo que pidan otro, y genera su estructura completa Madre-Hijo (suggestedActiveSku + aiSubItems) en JSON explicando el razonamiento en "notes":\n\n"${input.text.trim()}"`
    : hasDocument
    ? `Analiza minuciosamente este documento RFP/licitación adjunto (${input.documentName || 'documento.pdf'}). Extrae cada equipo, cantidad, licenciamiento, soporte SmartNet y requerimiento de red/seguridad/datacenter para homologarlo a SKUs Cisco/Meraki 100% vigentes 2026 con cable de poder Norma Chile (CAB-IT) y estructura Madre-Hijo en JSON.`
    : `Analiza minuciosamente esta captura de pantalla / imagen. Extrae todos los equipos, SKUs o requerimientos Cisco/Meraki que aparezcan en la imagen, reemplaza cualquier SKU con EOL por su equivalente 100% vigente, aplica por defecto el cable de poder Norma Chile / Italia (CAB-IT: CAB-ACA / CAB-TA-IT) y genera su estructura completa Madre-Hijo (suggestedActiveSku + aiSubItems) en JSON.`;
  const userPrompt = groundingContext ? `${basePrompt}\n${groundingContext}` : basePrompt;

  const parts: any[] = [];
  if (hasImage && input.imageBase64 && input.mimeType) {
    parts.push({
      inlineData: {
        mimeType: input.mimeType,
        data: input.imageBase64,
      },
    });
  }
  if (hasDocument && input.documentBase64 && input.documentMimeType) {
    parts.push({
      inlineData: {
        mimeType: input.documentMimeType,
        data: input.documentBase64,
      },
    });
  }
  parts.push({ text: userPrompt });

  let lastModelError = '';

  for (const modelName of modelCascade) {
    if (ctx.signal?.aborted) {
      throw new AiExtractionError('Extracción cancelada por el usuario.', 'USER_ABORTED');
    }
    if (Date.now() >= ctx.deadlineMs - 25) {
      throw new AiExtractionError(
        'Presupuesto total de tiempo agotado para extracción IA.',
        'GLOBAL_TIMEOUT'
      );
    }

    const defaultAttemptMs = hasDocument
      ? 25000
      : modelName.includes('pro')
        ? 15000
        : 9500;

    try {
      ctx.onProgress?.(`Consultando ${modelName} con Structured Outputs + Streaming SSE...`);
      const usingEdgeProxy = cleanKey === EDGE_AI_SENTINEL;
      const usingDesktopBridge =
        usingEdgeProxy &&
        typeof window !== 'undefined' &&
        !window.location?.protocol?.startsWith('http') &&
        Boolean((window as any).pywebview?.api?.edge_ai_proxy);
      const canStream =
        typeof ctx.onProgress === 'function' &&
        typeof ReadableStream !== 'undefined' &&
        !ctx.isUserCustomFetch &&
        !usingDesktopBridge;
      const buildPayload = (includeSchema: boolean) => ({
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: 'user',
            parts,
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          ...(includeSchema ? { responseSchema: GEMINI_BOM_RESPONSE_SCHEMA } : {}),
          temperature: 0.05,
          maxOutputTokens: 8192,
        },
      });
      const sendGemini = (includeSchema: boolean, useStream: boolean) => {
        const geminiPayload = buildPayload(includeSchema);
        const url = usingEdgeProxy
          ? resolveEdgeApiUrl('/api/ai-proxy')
          : buildGeminiGenerateContentUrl(modelName, cleanKey, { omitQueryKey: true, stream: useStream });
        return executeFetchWithAbortAndBodyTimeout(
          url,
          {
            method: 'POST',
            ...(usingEdgeProxy ? { credentials: 'same-origin' as RequestCredentials } : {}),
            headers: {
              'Content-Type': 'application/json',
              ...(usingEdgeProxy ? getEdgeSessionHeaders() : { 'x-goog-api-key': cleanKey }),
            },
            body: JSON.stringify(
              usingEdgeProxy
                ? { purpose: 'bom-extraction', provider: 'gemini', model: modelName, stream: useStream, technicalText: input.text }
                : geminiPayload
            ),
          },
          ctx,
          defaultAttemptMs,
          useStream
            ? {
                onSseTextChunk: (partial) => {
                  const skusSeen = (partial.match(/"partNumber"\s*:/g) || []).length;
                  ctx.onProgress?.(
                    `⚡ Streaming ${modelName}: ${partial.length} chars recibidos${skusSeen > 0 ? ` • ~${skusSeen} SKU(s) en curso` : ''}...`
                  );
                },
              }
            : undefined
        );
      };

      let res = await sendGemini(true, canStream);
      // Si el modelo o Vertex Express rechaza `responseSchema` o SSE stream con 400/404, reintentar estándar
      // (sin duplicar petición si la API Key ya fue rechazada como inválida).
      if (
        !res.ok &&
        !(res.bodyText || '').includes('API_KEY_INVALID') &&
        (res.status === 400 || (canStream && res.status === 404))
      ) {
        res = await sendGemini(false, false);
      }

      if (!res.ok) {
        const errBody = res.bodyText || '';
        const cleanMsg = parseCleanApiErrorMessage(errBody);
        const isNotConfigured =
          res.status === 503 &&
          (errBody.includes('"notConfigured":true') || errBody.includes('sin clave configurada'));

        if (isNotConfigured) {
          throw new Error(
            cleanMsg ||
              "Sin credenciales IA configuradas en el servidor ni API Key en 'IA Keys'."
          );
        }

        lastModelError = `HTTP ${res.status} (${modelName}): ${cleanMsg || errBody.slice(0, 160)}`;
        if (
          res.status === 401 ||
          res.status === 403 ||
          res.status === 413 ||
          errBody.includes('API_KEY_INVALID')
        ) {
          throw new Error(lastModelError);
        }
        // Respect Retry-After on 429 if within remaining budget
        if (res.status === 429 && res.retryAfterMs !== null) {
          const remaining = ctx.deadlineMs - Date.now();
          if (res.retryAfterMs > 0 && res.retryAfterMs <= Math.min(4000, remaining - 250)) {
            await abortAwareSleep(res.retryAfterMs, ctx.signal);
          }
        }
        continue;
      }

      const data: any = JSON.parse(res.bodyText || '{}');
      const rawText =
        data?.candidates?.[0]?.content?.parts
          ?.filter((p: any) => !p?.thought)
          .map((p: any) => p.text || '')
          .join('') || '';

      if (rawText) {
        const parsed = parseSafeJsonFromText(rawText);
        if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
          parsed.providerUsed = `Google Gemini (${modelName})`;
          return parsed;
        }
      }
    } catch (err: any) {
      if (err instanceof AiExtractionError) {
        throw err;
      }
      const msg = String(err?.message || err);
      lastModelError = msg.startsWith('ATTEMPT_TIMEOUT')
        ? `Timeout en ${modelName} -> saltando al siguiente modelo`
        : msg;
      if (
        lastModelError.includes('API_KEY_INVALID') ||
        lastModelError.includes('HTTP 401') ||
        lastModelError.includes('HTTP 403') ||
        lastModelError.includes('GEMINI_API_KEY') ||
        lastModelError.includes('sin clave configurada')
      ) {
        throw err;
      }
    }
  }

  throw new Error(lastModelError || 'No se obtuvo respuesta válida de los modelos Gemini.');
}

async function callOpenAiCompatibleProvider(
  keyEntry: ApiKeyEntry,
  input: { text?: string; imageBase64?: string; mimeType?: string },
  ctx: ProviderRuntimeContext
): Promise<ExtractedRequirementResult> {
  const usingEdgeProxy = keyEntry.apiKey.trim() === EDGE_AI_SENTINEL;
  const endpointMap: Record<string, string> = {
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/chat/completions',
  };

  const url = usingEdgeProxy ? resolveEdgeApiUrl('/api/ai-proxy') : endpointMap[keyEntry.provider];
  if (!url) throw new Error(`Proveedor ${keyEntry.provider} no soportado.`);

  const groundingContext = buildLocalCatalogGroundingSnippet(input.text);
  const basePromptText = input.text?.trim()
    ? `Analiza la siguiente solicitud comercial de preventa Cisco/Meraki para el año 2026 y devuelve ÚNICAMENTE el objeto JSON con la estructura Madre-Hijo (suggestedActiveSku + aiSubItems) usando por defecto el cable Norma Chile/Italia (CAB-IT: CAB-ACA / CAB-TA-IT):\n\n${input.text.trim()}`
    : `Analiza minuciosamente esta imagen/captura de pantalla, extrae todos los equipos o SKUs Cisco/Meraki que aparecen y devuelve ÚNICAMENTE el objeto JSON con la estructura Madre-Hijo (suggestedActiveSku + aiSubItems).`;
  const promptText = groundingContext ? `${basePromptText}\n${groundingContext}` : basePromptText;

  let userContent: any = promptText;
  if (input.imageBase64 && input.mimeType) {
    userContent = [
      { type: 'text', text: promptText },
      {
        type: 'image_url',
        image_url: {
          url: `data:${input.mimeType};base64,${input.imageBase64}`,
        },
      },
    ];
  }

  const effectiveModel =
    keyEntry.provider === 'openrouter' && input.imageBase64 && keyEntry.model.includes('deepseek')
      ? 'openrouter/auto'
      : keyEntry.model || 'openrouter/auto';

  const executeRequest = async (token: string) => {
    const isEdge = token.trim() === EDGE_AI_SENTINEL;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(isEdge ? getEdgeSessionHeaders() : { Authorization: `Bearer ${token.trim()}` }),
    };

    if (!isEdge && keyEntry.provider === 'openrouter') {
      headers['HTTP-Referer'] =
        typeof window !== 'undefined' ? window.location.origin : 'https://cisco-automated.pages.dev';
      headers['X-Title'] = 'Cisco Automated ConfigurIAtor';
    }

    const openaiPayload = {
      model: effectiveModel,
      temperature: 0.1,
      max_tokens: 3500,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_INSTRUCTION },
        { role: 'user', content: userContent },
      ],
    };

    return executeFetchWithAbortAndBodyTimeout(
      url,
      {
        method: 'POST',
        ...(isEdge ? { credentials: 'same-origin' as RequestCredentials } : {}),
        headers,
        body: JSON.stringify(
          isEdge
            ? { purpose: 'bom-extraction', provider: keyEntry.provider, model: effectiveModel, technicalText: input.text }
            : openaiPayload
        ),
      },
      ctx,
      35000
    );
  };

  const res = await executeRequest(keyEntry.apiKey);

  // Seguridad: no provisionar ni rotar silenciosamente llaves OpenRouter en cuenta externa ante HTTP 401.

  if (!res.ok) {
    if (res.status === 429 && res.retryAfterMs !== null) {
      const remaining = ctx.deadlineMs - Date.now();
      if (res.retryAfterMs > 0 && res.retryAfterMs <= Math.min(4000, remaining - 250)) {
        await abortAwareSleep(res.retryAfterMs, ctx.signal);
      }
    }
    const cleanErr = parseCleanApiErrorMessage(res.bodyText || '');
    throw new Error(`HTTP ${res.status}: ${cleanErr || (res.bodyText || '').slice(0, 200)}`);
  }

  const data: any = JSON.parse(res.bodyText || '{}');
  const content = data?.choices?.[0]?.message?.content || '{}';
  const parsed = parseSafeJsonFromText(content);
  parsed.providerUsed = `${keyEntry.provider.toUpperCase()} (${data?.model || effectiveModel})`;
  return parsed;
}

export function healClientTypoString(raw: string): string {
  let t = (raw || '').trim();
  t = t
    .replace(/\bcatalis\b/gi, 'Catalyst')
    .replace(/\bcat\s*9200\b/gi, 'Catalyst 9200')
    .replace(/\bcat\s*9300\b/gi, 'Catalyst 9300')
    .replace(/\bmeraky\b/gi, 'Meraki')
    .replace(/\b(?:avantage|advanatage|advatage)\b/gi, 'advantage')
    // C9300 con Advantage
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:de\s+)?48\s*(?:p|poe|\+)?\s*(?:advantage|advanatage|avantage)\b/gi, 'C9300-48P-A')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:de\s+)?24\s*(?:p|poe|\+)?\s*(?:advantage|advanatage|avantage)\b/gi, 'C9300-24P-A')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*de\s*24\s*(?:p|poe|\+)?\b/gi, 'C9300L-24P-4X-E')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*de\s*48\s*(?:p|poe|\+)?\b/gi, 'C9300L-48P-4X-E')
    // C9300 / Catalyst 9300 resoluciones deterministas (con lookahead (?![-\w]) para jamás corromper SKUs válidos completos como C9300-48P-A o C9300L-48P-4X-A)
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:-|_\s*)?48\s*(?:fp|full\s*poe)\b(?![-\w])/gi, 'C9300L-48PF-4X-E')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:-|_\s*)?48\s*(?:p|poe|\+)?\b(?![-\w])/gi, 'C9300L-48P-4X-E')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:-|_\s*)?48\s*(?:t|datos?)\b(?![-\w])/gi, 'C9300L-48T-4X-E')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:-|_\s*)?24\s*(?:p|poe|\+)?\b(?![-\w])/gi, 'C9300L-24P-4X-E')
    .replace(/\b(?:c9300l?|catalyst\s*9300|cat\s*9300)\s*(?:-|_\s*)?24\s*(?:t|datos?)\b(?![-\w])/gi, 'C9300L-24T-4X-E')
    .replace(/\bc9300-48p\b(?![-\w])/gi, 'C9300L-48P-4X-E')
    .replace(/\bc9300-24p\b(?![-\w])/gi, 'C9300L-24P-4X-E')
    .replace(/\bc9300l-48p\b(?![-\w])/gi, 'C9300L-48P-4X-E')
    .replace(/\bc9300l-24p\b(?![-\w])/gi, 'C9300L-24P-4X-E')
    // C9200 resoluciones
    .replace(/\bsw\s*24\b/gi, 'switch 24 puertos')
    .replace(/\bsw\s*48\b/gi, 'switch 48 puertos')
    .replace(/\bsw\s*8\b/gi, 'switch 8 puertos')
    .replace(/\bbocas\b/gi, 'puertos')
    .replace(/\bc9200-24p-4g-e\b(?![-\w])/gi, 'C9200L-24P-4G-E')
    .replace(/\bc9200-48p-4g-e\b(?![-\w])/gi, 'C9200L-48P-4G-E')
    .replace(/\bc9200-24p\b(?![-\w])/gi, 'C9200L-24P-4G-E')
    .replace(/\bc9200-48p\b(?![-\w])/gi, 'C9200L-48P-4G-E')
    .replace(/\b2960\s*con\s*fibra\b/gi, 'WS-C2960X-24PS-L 10G')
    .replace(/\b2960\b(?![-\w])/gi, 'WS-C2960X-24PS-L')
    .replace(/\b3850\b(?![-\w])/gi, 'WS-C3850-24P-S')
    .replace(/\b3650\b(?![-\w])/gi, 'WS-C3650-24PS-S');
  return t;
}

// ============================================================================
// MOTOR DETERMINISTA LOCAL DE PREVENTA CISCO (RESPALDO INTEGRAL)
// ============================================================================
export function extractWithLocalDeterministicEngine(text: string): ExtractedRequirementResult {
  const cleanText = (text || '').trim();
  if (!cleanText) {
    return {
      clientName: 'Cliente',
      items: [
        {
          id: `item-${Date.now()}-1`,
          suggestedActiveSku: 'C9200L-24P-4G-E',
          isEol2026: false,
          deviceType: 'switch',
          ports: 24,
          isPoe: true,
          uplinkType: '1G',
          licenseTier: 'Essentials',
          termYears: 3,
          quantity: 1,
          powerCordStandard: 'italy_chile',
          notes: 'Configuración base Catalyst 9200L 24P PoE+ (Norma Chile/Italia CAB-ACA)',
        },
      ],
      providerUsed: 'Motor Local Determinista Cisco',
    };
  }

  // Normalizar SKUs espaciados primero (ej: "C9200L 24T E" -> "C9200L-24T-4G-E") para evitar que healClientTypoString los reescriba a PoE
  const healedText = healClientTypoString(normalizeSpacedCiscoSkus(cleanText));
  const segments = healedText
    .split(
      /\r?\n|;|(?:\s+y\s+(?=\d+\s*(?:switch|ap|access|router|firewall|servidor|server|ucs|nexus|ie-|industrial|tel[eé]fono|phone|room|webex|licencia|c9|ws-|mr|mx|ms|isr|cbs|dp-|cp-|cs-)))/i
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 2);

  const extractedItems: ExtractedRequirementItem[] = [];
  const learnedSkus = getLearnedCiscoSkus();
  const skuRegex =
    /\b(WS-C[A-Z0-9-]+|(?:C2960X|2960X|C3850|3850|C3650|3650)-[A-Z0-9-]+|C[189]\d{3}[A-Z0-9-]*|CBS[23]50-[A-Z0-9-]+|ISR4[0-9]{3}[A-Z0-9/-]*|MR\d{2,3}[A-Z0-9-]*|CW91[0-9]{2}[A-Z0-9-]*|MS\d{3}-[A-Z0-9-]+|MX\d{2,3}[A-Z0-9-]*|FPR\d{4}[A-Z0-9-]*|ASA55[0-9]{2}-[A-Z0-9-]+|IE-\d{4}-[A-Z0-9-]+|UCSC-C\d{3}-M\d[A-Z0-9-]*|N9K-C[A-Z0-9-]+|CP-[78][80-9]{3}-[A-Z0-9-]+|DP-98\d{2}-K9|CS-(?:KIT|BAR|BRD)[A-Z0-9-]*|GLC-[A-Z0-9-]+|SFP-[A-Z0-9-]+|A-FLEX[A-Z0-9-]*|A-SPK[A-Z0-9-]*|E3-[A-Z0-9-]+|EA-[A-Z0-9-]+|UMB-[A-Z0-9-]+|DUO-[A-Z0-9-]+|SEC-[A-Z0-9-]+|CON-SNT[A-Z0-9-]*|CON-ECDN[A-Z0-9-]*|LIC-[A-Z0-9-]+|AC-PLS-[A-Z0-9-]+)\b/gi;

  const inferDeviceTypeFromSku = (sku: string): ExtractedRequirementItem['deviceType'] => {
    const s = sku.toUpperCase();
    if (s.startsWith('IE-')) return 'industrial_switch';
    if (s.startsWith('UCSC-')) return 'server_ucs';
    if (s.startsWith('N9K-')) return 'nexus_dc';
    if (s.startsWith('DP-') || s.startsWith('CP-') || s.startsWith('CS-') || s.startsWith('ATA19')) return 'collaboration';
    if (s.startsWith('MR') || s.startsWith('CW')) return 'access_point';
    if (s.startsWith('C8') || s.startsWith('ISR')) return 'router';
    if (s.startsWith('FPR') || s.startsWith('ASA') || s.startsWith('MX')) return 'firewall';
    if (
      s.startsWith('A-FLEX') ||
      s.startsWith('A-SPK') ||
      s.startsWith('E3-') ||
      s.startsWith('EA-') ||
      s.startsWith('UMB-') ||
      s.startsWith('DUO-') ||
      s.startsWith('SEC-') ||
      s.startsWith('CON-SNT') ||
      s.startsWith('CON-ECDN') ||
      s.startsWith('LIC-') ||
      s.startsWith('AC-')
    ) {
      return 'license_only';
    }
    return 'switch';
  };

  const processSegment = (seg: string, idx: number) => {
    const upper = seg.toUpperCase();
    let termYears = 3;
    const yearsMatch = seg.match(/(\d+)\s*(?:años?|year|yr|y\b)/i);
    const monthsMatch = seg.match(/(\d+)\s*(?:meses|months|m\b)/i);
    if (yearsMatch) {
      termYears = Number(yearsMatch[1]) || 3;
    } else if (monthsMatch) {
      const m = Number(monthsMatch[1]);
      if (m >= 12) termYears = Math.round(m / 12);
    }

    // Detectar Valores de Lista (List Price / GPL) y Descuentos (%) si el cliente los entrega en su solicitud
    let unitListPriceUsd: number | undefined;
    const listPriceMatch = seg.match(
      /(?:lista|list\s*price|gpl|valor\s+lista|precio\s+lista|usd|\$)\s*:?\s*\$?\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]{3,6}(?:\.[0-9]{1,2})?)/i
    );
    if (listPriceMatch) {
      const parsedPrice = Number(listPriceMatch[1].replace(/,/g, ''));
      if (parsedPrice > 20 && parsedPrice < 500000) {
        unitListPriceUsd = parsedPrice;
      }
    }

    let discountPct: number | undefined;
    const discountMatch = seg.match(
      /(?:desc(?:uento)?|disc(?:ount)?|dcto)\s*(?:de\s*)?:?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%|(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:de\s*)?(?:desc(?:uento)?|disc(?:ount)?|dcto)/i
    );
    if (discountMatch) {
      const parsedDisc = Number(discountMatch[1] || discountMatch[2]);
      if (parsedDisc >= 0 && parsedDisc <= 99) {
        discountPct = parsedDisc;
      }
    }

    const licenseTier: 'Essentials' | 'Advantage' =
      /\badvantage\b|\bdna-a\b|\bnw-a\b/i.test(seg) ? 'Advantage' : 'Essentials';
    const includeStacking = /\bstack(?:ing|eable|s|-kit)?\b|\bapilad[oa]s?\b/i.test(seg);
    const includeRedundantPsu = /\bredundante\b|\bdoble\s+fuente\b/i.test(seg);
    const includeSmartNet = /\bsmartnet\b|\bsntc\b|\bcon-snt\b|\b8x5xnbd\b|\b24x7x4\b/i.test(seg);
    const smartNetLevel: '8x5xNBD' | '24x7x4' = /\b24x7/i.test(seg) ? '24x7x4' : '8x5xNBD';
    const cordDetection = detectClientRequestedPowerCord(seg);
    const powerCordStandard: PowerCordStandard = cordDetection.standard;
    const clientRequestedPowerCord = cordDetection.explicitlyRequestedByClient;
    const clientPowerCordLabel = cordDetection.detectedLabel;
    const merakiLicenseMode: 'subscription' | 'coterm' = /\bco-?term/i.test(seg)
      ? 'coterm'
      : 'subscription';

    let quantity = 1;
    const qtyBeforeKeyword = seg.match(
      /(?:^|\bcot[ií]zame\s+|\bcotizar\s+|\bnecesito\s+|\brequiero\s+|\bson\s+)(\d{1,3})\s+(?:switch|equipo|ap\b|access|router|firewall|servidor|server|ucs|nexus|tel[eé]fono|barra|unidad|chasis|ws-|c9|mr|mx|ms|isr|cbs|ie-|dp-|cp-)/i
    );
    const qtyLeading = seg.match(/^\s*(?:[-*•]\s*)?(\d{1,3})\s*(?:x\b|unid(?:ades)?|equipos?|pcs?)?\s+/i);
    if (qtyBeforeKeyword) {
      quantity = Number(qtyBeforeKeyword[1]) || 1;
    } else if (qtyLeading && ![8, 16, 24, 48].includes(Number(qtyLeading[1]))) {
      quantity = Number(qtyLeading[1]) || 1;
    }

    const segHas48 = /\b48\b|48\s*(?:puertos|bocas|p\b|t\b|fp\b|pf\b|poe)|-48[PTF]/i.test(seg);
    const segHas24 = /\b24\b|24\s*(?:puertos|bocas|p\b|t\b|poe)|-24[PT]/i.test(seg);
    const segHas8 = /\b8\b|8\s*(?:puertos|bocas|p\b|t\b|poe)|-8[PT]/i.test(seg);
    const contextPorts = segHas48 ? 48 : segHas24 ? 24 : segHas8 ? 8 : undefined;
    const segExplicitDataOnly =
      /(?:^|[\s-])(?:8|16|24|48)T(?=$|[\s-])|\bsin\s+poe\b|\bsolo\s+datos\b|\bdata\s+only\b|\bdatos\b/i.test(seg) &&
      !/\bpoe\b|\bpoe\+\b/i.test(seg);
    const segIsPoe = !segExplicitDataOnly;

    const mentionsWebexLicense =
      /\b(?:licencia(?:s)?\s+(?:de\s+)?webex|webex\s+calling|webex\s+meetings|webex\s+flex|flex\s*3(?:\.0)?|a-flex|licenciamiento\s+webex)\b/i.test(seg) ||
      (/\bwebex\b/i.test(seg) && /\b(?:licencia(?:s)?|suscripci[oó]n|subscription|1\s*a[ñn]o|3\s*a[ñn]os|5\s*a[ñn]os)\b/i.test(seg));
    const mentionsEa = /\b(?:enterprise\s+agreement|cisco\s+ea|ea\s*3(?:\.0)?|acuerdo\s+empresarial|e3-ent-agmt)\b/i.test(seg);
    const mentionsCybersecurity = /\b(?:umbrella|duo(?:\s+mfa)?|secure\s+endpoint|amp\s+for\s+endpoints|secure\s+client|anyconnect|ciberseguridad)\b/i.test(seg);
    const mentionsRenewal =
      /\b(?:renovaci[oó]n|renovar|renew(?:al)?)\s+(?:de\s+)?(?:licencia(?:s)?|smartnet|sntc|soporte|meraki)\b/i.test(seg) ||
      /\b(?:con-snt|sntc)\b/i.test(seg);

    if (mentionsWebexLicense) {
      const is1Year = /\b(?:1\s*a[ñn]o|1y|12\s*m(?:eses)?)\b/i.test(seg);
      const is5Years = /\b(?:5\s*a[ñn]os|5y|60\s*m(?:eses)?)\b/i.test(seg);
      const termY = is1Year ? 1 : is5Years ? 5 : termYears || 1;
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-flex`,
        rawMentionedSku: seg.trim(),
        suggestedActiveSku: 'A-FLEX-3',
        isEol2026: false,
        officialCiscoUrl: 'https://www.cisco.com/site/us/en/products/collaboration/webex/index.html',
        deviceType: 'license_only',
        licenseTier,
        termYears: termY,
        quantity,
        isPoe: false,
        unitListPriceUsd: 0,
        notes: `Suscripción Cloud Webex Collaboration Flex Plan 3.0 (${termY} año${termY > 1 ? 's' : ''}, Prepaid Term) con Webex Calling, Meetings y Basic Support. 100% Software / Cero cables de poder.`,
      });
      return;
    }

    if (mentionsEa) {
      const termY = /\b(?:5\s*a[ñn]os|5y|60\s*m(?:eses)?)\b/i.test(seg) ? 5 : 3;
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-ea`,
        rawMentionedSku: seg.trim(),
        suggestedActiveSku: 'E3-ENT-AGMT',
        isEol2026: false,
        officialCiscoUrl: 'https://www.cisco.com/c/en/us/buy/enterprise-agreement.html',
        deviceType: 'license_only',
        licenseTier: 'Advantage',
        termYears: termY,
        quantity,
        isPoe: false,
        unitListPriceUsd: 15000,
        notes: `Cisco Enterprise Agreement 3.0 (EA 3.0) Multi-Suite (${termY} años) con Suites de Colaboración, Seguridad y Redes.`,
      });
      return;
    }

    if (mentionsCybersecurity) {
      let activeSku = 'UMB-SIG-ESS';
      let desc = 'Cisco Umbrella SIG Essentials (Protección Cloud DNS, SWG, DLP)';
      let refList = 45;
      if (/\bduo\b/i.test(seg)) {
        activeSku = 'DUO-MFA';
        desc = 'Cisco Duo Multi-Factor Authentication (MFA) & Zero Trust Access';
        refList = 36;
      } else if (/\banyconnect|secure\s*client\b/i.test(seg)) {
        activeSku = 'AC-PLS-P-3Y-S';
        desc = 'Cisco Secure Client (AnyConnect) Plus Subscription (3 Años)';
        refList = 48;
      }
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-sec`,
        rawMentionedSku: seg.trim(),
        suggestedActiveSku: activeSku,
        isEol2026: false,
        officialCiscoUrl: 'https://www.cisco.com/site/us/en/products/security/index.html',
        deviceType: 'license_only',
        licenseTier,
        termYears: termYears || 3,
        quantity,
        isPoe: false,
        unitListPriceUsd: refList,
        notes: `${desc} - 100% Cloud SaaS / Cero cables de poder.`,
      });
      return;
    }

    if (mentionsRenewal) {
      let activeSku = 'CON-SNT-C9200L24';
      if (/9300|c9300/i.test(seg)) activeSku = 'CON-SNT-C930048';
      else if (/meraki|ms130|mx/i.test(seg)) activeSku = 'LIC-MS130-24-1Y';
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-ren`,
        rawMentionedSku: seg.trim(),
        suggestedActiveSku: activeSku,
        isEol2026: false,
        officialCiscoUrl: 'https://www.cisco.com/c/en/us/services/technical/smart-net-total-care.html',
        deviceType: 'license_only',
        licenseTier,
        termYears: termYears || 1,
        quantity,
        isPoe: false,
        notes: `Renovación de Soporte y Licencias Cisco SmartNet / Meraki (${activeSku}).`,
      });
      return;
    }

    // Detección de Marcas Competidoras para Homologación Técnica Preventa IA
    const compDetection = detectCompetitorEquipment(seg);
    if (compDetection.isCompetitor) {
      const suggestedSku = compDetection.suggestedCiscoSku || 'C9200L-24P-4X-E';
      const ports: 8 | 16 | 24 | 48 = contextPorts || (suggestedSku.includes('48') ? 48 : 24);
      const isPoe = !/\bsin\s+poe\b|\bsolo\s+datos\b/i.test(seg);

      extractedItems.push({
        id: `item-${Date.now()}-${idx}-comp`,
        rawMentionedSku: compDetection.detectedModel || seg.trim(),
        suggestedActiveSku: suggestedSku,
        isEol2026: false,
        deviceType: compDetection.detectedBrand === 'Fortinet' && /firewall|fg/i.test(seg) ? 'firewall' : 'switch',
        ports,
        isPoe,
        uplinkType: suggestedSku.includes('4X') ? '10G' : '1G',
        licenseTier,
        termYears,
        quantity,
        includeStacking,
        includeRedundantPsu,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        merakiLicenseMode,
        unitListPriceUsd,
        discountPct,
        isCompetitorBrand: true,
        competitorBrand: compDetection.detectedBrand,
        competitorModel: compDetection.detectedModel,
        notes: `Homologación Multi-Marca Preventa IA: ${compDetection.detectedBrand} (${compDetection.detectedModel}) homologado a Cisco ${suggestedSku} (100% Homologación Técnica).`,
      });
      return;
    }

    const skuMatches = Array.from(seg.matchAll(skuRegex));
    if (skuMatches.length > 0) {
      for (const m of skuMatches) {
        const rawSku = m[1].toUpperCase().trim();
        const officialValidation = validateOfficialCiscoSku(rawSku, { ports: contextPorts, isPoe: segIsPoe });
        const eolInfo =
          EOL_CATALOG_2026[rawSku] ||
          EOL_CATALOG_2026[rawSku.replace(/-HW$/i, '')] ||
          (officialValidation.cleanSku ? EOL_CATALOG_2026[officialValidation.cleanSku] : undefined);
        const learned = !officialValidation.isNonExistentSku ? learnedSkus[rawSku] : undefined;
        const isEol =
          officialValidation.isKnownEolSku ||
          (eolInfo ? eolInfo.status === 'eos_eol_active' : learned ? learned.isEol : false);
        const rawSuggested =
          officialValidation.isNonExistentSku || officialValidation.isKnownEolSku
            ? officialValidation.recommendedValidSku
            : eolInfo
              ? eolInfo.replacementSku
              : learned?.replacementSku || officialValidation.recommendedValidSku || rawSku;
        const sanitized = sanitizeAndValidateCcwSku(rawSuggested);
        let suggestedSku = sanitized.sanitizedSku;

        // Protección contra degradación de familia: Si pidieron C9300 / 9300, jamás debe degradar a C9200
        const is9300Request = /\b(?:c9300l?|catalyst\s*9300|cat\s*9300|9300)\b/i.test(seg) || /^C93/i.test(rawSku);
        if (is9300Request && (suggestedSku.startsWith('C9200L-') || suggestedSku.startsWith('C9200-'))) {
          const p = (contextPorts === 48 || segHas48) ? '48' : '24';
          suggestedSku = `C9300L-${p}P-4X-E`;
        }
        if ((contextPorts === 48 || segHas48) && (suggestedSku.includes('-24') || suggestedSku.includes('24P') || suggestedSku.includes('24T'))) {
          suggestedSku = suggestedSku.replace(/24([PTF])/g, '48$1');
        }
        if ((contextPorts === 24 || segHas24) && (suggestedSku.includes('-48') || suggestedSku.includes('48P') || suggestedSku.includes('48T') || suggestedSku.includes('48PF') || suggestedSku.includes('48FP'))) {
          suggestedSku = suggestedSku.replace(/48(?:PF|FP)/g, '24P').replace(/48([PT])/g, '24$1');
        }
        if (licenseTier === 'Advantage' && /-(?:E)$/i.test(suggestedSku)) {
          suggestedSku = suggestedSku.replace(/-E$/i, '-A');
        }

        const isNonExistentSku = Boolean(
          officialValidation.isNonExistentSku || sanitized.isNonExistentSku
        );
        const isPoe = /P|FP|POE/i.test(suggestedSku) && !/24T|48T|8T/i.test(suggestedSku);
        const ports: 8 | 16 | 24 | 48 | undefined = suggestedSku.includes('48')
          ? 48
          : suggestedSku.includes('24')
            ? 24
            : suggestedSku.includes('8')
              ? 8
              : undefined;

        extractedItems.push({
          id: `item-${Date.now()}-${idx}-${rawSku}`,
          rawMentionedSku: sanitized.inferredLegacyEolSku || officialValidation.cleanSku || rawSku,
          suggestedActiveSku: suggestedSku,
          isEol2026: isEol || Boolean(sanitized.inferredLegacyEolSku),
          isNonExistentSku,
          eolReason:
            officialValidation.reason ||
            eolInfo?.eolNote ||
            sanitized.correctionReason ||
            learned?.eolNote,
          officialCiscoUrl: eolInfo?.officialCiscoDocUrl || learned?.officialUrl,
          deviceType: inferDeviceTypeFromSku(suggestedSku),
          ports,
          isPoe,
          uplinkType: suggestedSku.includes('4X') ? '10G' : '1G',
          licenseTier,
          termYears,
          quantity,
          includeStacking,
          includeRedundantPsu,
          includeSmartNet,
          smartNetLevel,
          powerCordStandard,
          clientRequestedPowerCord,
          clientPowerCordLabel,
          merakiLicenseMode,
          unitListPriceUsd,
          discountPct,
          notes: seg.slice(0, 120),
        });
      }
      return;
    }



    const mentionsIndustrial = /\bindustrial(?:es)?\b|\bdin-?rail\b|\brie?l\s+din\b|\bminera\b|\bsubestaci[oó]n\b|\bie-?3[0134]00\b/i.test(seg);
    const mentionsServer = /\bservidor(?:es)?\b|\bserver\b|\bucs\b|\bm7\b|\bc220\b|\bc240\b/i.test(seg);
    const mentionsNexus = /\bnexus\b|\bn9k\b|\bdata\s*center\s+switch\b|\btor\s+switch\b/i.test(seg);
    const mentionsCollab = /\btel[eé]fono(?:s)?\b|\bip\s*phone\b|\bvideoconferencia\b|\broom\s*bar\b|\bcs-bar\b|\bdp-98\b/i.test(seg);
    const capacityMatch = seg.match(/\b(\d{1,3})\s*(?:usuarios?|personas?|puestos?|empleados?)\b/i);
    const mentionsCapacity = Boolean(capacityMatch);
    const mentionsSwitch = /\bswitch(?:es)?\b|\bbocas\b|\bpuertos\b|\bcatalyst\b|\bmeraki\s+ms\b/i.test(seg);
    const mentionsAp = /\b(?:ap|aps|access\s*points?|wifi|wi-fi|inal[aá]mbric[oa]|meraki\s+mr)\b/i.test(seg);
    const mentionsRouter = /\brouter(?:s)?\b|\bisr\b|\bwan\b|\bsucursal\b/i.test(seg);
    const mentionsFirewall = /\bfirewall(?:s)?\b|\bfirepower\b|\bngfw\b|\bmeraki\s+mx\b|\bseguridad\b/i.test(seg);

    if (mentionsIndustrial) {
      const isPoe = !/\bsin\s+poe\b|\bsolo\s+datos\b/i.test(seg);
      const isRugged3400 = /\b3400\b|\bfull\s*poe\b/i.test(seg);
      const suggestedSku = isRugged3400
        ? 'IE-3400-8P2S-E'
        : isPoe
          ? 'IE-3300-8P2S-E'
          : 'IE-3300-8T2S-E';
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-ie`,
        suggestedActiveSku: suggestedSku,
        isEol2026: false,
        deviceType: 'industrial_switch',
        ports: 8,
        isPoe,
        licenseTier,
        termYears,
        quantity,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        notes: `Switch Industrial Rugged IE (${isPoe ? 'PoE+' : 'Datos'}) para riel DIN / ambiente rudo`,
      });
    } else if (mentionsServer) {
      const is2Ru = /\b2ru\b|\b2u\b|\bc240\b|\balto\s+almacenamiento\b/i.test(seg);
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-ucs`,
        suggestedActiveSku: is2Ru ? 'UCSC-C240-M7S' : 'UCSC-C220-M7S',
        isEol2026: false,
        deviceType: 'server_ucs',
        licenseTier,
        termYears,
        quantity,
        includeRedundantPsu: true,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        notes: `Servidor Cisco UCS M7 (${is2Ru ? 'C240 2RU' : 'C220 1RU'}) con fuentes redundantes`,
      });
    } else if (mentionsNexus) {
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-n9k`,
        suggestedActiveSku: 'N9K-C93180YC-FX3',
        isEol2026: false,
        deviceType: 'nexus_dc',
        ports: 48,
        licenseTier,
        termYears,
        quantity,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        notes: 'Switch Data Center Cisco Nexus 9300 FX3 (48x 10/25G + 6x 100G)',
      });
    } else if (mentionsCollab) {
      const isVideoBar = /\bvideo\b|\bsala\b|\broom\b|\bbar\b|\bkit\b/i.test(seg);
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-collab`,
        suggestedActiveSku: isVideoBar ? 'CS-BAR-T-C-K9' : 'DP-9851-K9',
        isEol2026: false,
        deviceType: 'collaboration',
        isPoe: !isVideoBar,
        licenseTier,
        termYears,
        quantity,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        notes: isVideoBar ? 'Cisco Webex Room Bar para sala de reuniones' : 'Teléfono IP Cisco Desk Phone 9851',
      });
    } else if (mentionsSwitch || mentionsCapacity) {
      const userCount = capacityMatch ? Number(capacityMatch[1]) : 0;
      const ports: 8 | 16 | 24 | 48 =
        userCount > 24
          ? 48
          : /\b48\s*(?:bocas|puertos|ports|p\b|t\b)/i.test(seg)
            ? 48
            : /\b8\s*(?:bocas|puertos|ports|p\b|t\b)/i.test(seg)
              ? 8
              : 24;
      const explicitlyNoPoe =
        /(?:^|[\s-])(?:8|16|24|48)T(?=$|[\s-])|\bsin\s+poe\b|\bdata\s+only\b|\bsolo\s+datos\b/i.test(seg) &&
        !/\bpoe\b|\bpoe\+\b/i.test(seg);
      const isPoe = explicitlyNoPoe ? false : true;
      const isFullPoe = /\bfull\s*poe\b|\b740w\b|\bfp\b/i.test(seg);
      const is10G = /\b10\s*g\b|\bsfp\+\b|\b4x\b|\bfibra\b/i.test(seg);
      const is9300 = /\b9300\b|\bcore\b/i.test(seg);
      const isSmb = /\bsmb\b|\becon[oó]mico\b|\bc1200\b|\bc1300\b|\bcbs\b/i.test(seg);
      const isMerakiSwitch = /\bmeraki\b|\bms130\b|\bms225\b/i.test(seg);

      const tierCode = licenseTier === 'Advantage' ? 'A' : 'E';
      let suggestedSku: string;
      if (isMerakiSwitch) {
        if (isFullPoe && ports === 48) {
          suggestedSku = 'MS225-48FP-HW';
        } else {
          suggestedSku = `MS130-SWITCHES:MS130-${ports}${isPoe ? (is10G ? 'X' : 'P') : ''}`;
        }
      } else if (isSmb) {
        suggestedSku = `C1300-${ports}${isPoe ? 'P' : 'T'}-${is10G ? '4X' : '4G'}`;
      } else if (is9300) {
        suggestedSku = `C9300-${ports}${isPoe ? 'P' : 'T'}-${tierCode}`;
      } else {
        const poeCode = !isPoe ? 'T' : isFullPoe && ports === 48 ? 'FP' : 'P';
        const uplinkCode = is10G ? '4X' : '4G';
        suggestedSku = `C9200L-${ports}${poeCode}-${uplinkCode}-${tierCode}`;
      }

      const noteText = capacityMatch
        ? `Dimensionamiento para ${userCount} usuarios con Catalyst 9200L ${ports}P PoE+ y cable CAB-ACA Norma Chile.`
        : `Deducción preventa Cisco 2026: Catalyst 9200L ${ports}P ${isPoe ? 'PoE+' : 'Data'} (${is10G ? '10G SFP+' : '1G SFP'}) con DNA Essentials 3Y.`;

      extractedItems.push({
        id: `item-${Date.now()}-${idx}-sw`,
        suggestedActiveSku: suggestedSku,
        isEol2026: false,
        officialCiscoUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-9200-series-switches/index.html',
        deviceType: 'switch',
        ports,
        isPoe,
        poeBudget: isFullPoe ? 'full_poe' : 'standard',
        uplinkType: is10G ? '10G' : '1G',
        licenseTier,
        termYears,
        quantity,
        includeStacking,
        includeRedundantPsu,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        merakiLicenseMode,
        notes: noteText,
      });
    } else if (mentionsAp) {
      const isWifi6E = /\b6e\b|\b9164\b|\b9166\b/i.test(seg);
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-ap`,
        suggestedActiveSku: isWifi6E ? 'CW9164I-MR' : 'MR46-HW',
        isEol2026: false,
        officialCiscoUrl: 'https://meraki.cisco.com/product/wi-fi/indoor-access-points/mr46/',
        deviceType: 'access_point',
        isPoe: true,
        licenseTier,
        termYears,
        quantity,
        merakiLicenseMode,
        notes: isWifi6E ? 'Access Point Catalyst Wi-Fi 6E (CW9164I)' : 'Access Point Meraki Wi-Fi 6 (MR46-HW)',
      });
    } else if (mentionsRouter) {
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-rt`,
        suggestedActiveSku: 'C8200-1N-4T',
        isEol2026: false,
        officialCiscoUrl: 'https://www.cisco.com/c/en/us/products/routers/catalyst-8200-series-edge-platforms/index.html',
        deviceType: 'router',
        licenseTier,
        termYears,
        quantity,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        notes: 'Router Catalyst Edge C8200 con cable CAB-ACA Norma Chile',
      });
    } else if (mentionsFirewall) {
      const isMerakiMx = /\bmeraki\b|\bmx\b/i.test(upper);
      extractedItems.push({
        id: `item-${Date.now()}-${idx}-fw`,
        suggestedActiveSku: isMerakiMx ? 'MX68-HW' : 'FPR1010-NGFW-K9',
        isEol2026: false,
        deviceType: 'firewall',
        licenseTier,
        termYears,
        quantity,
        includeSmartNet,
        smartNetLevel,
        powerCordStandard,
        clientRequestedPowerCord,
        clientPowerCordLabel,
        merakiLicenseMode,
        notes: isMerakiMx ? 'Firewall Meraki MX68 Cloud Security' : 'Cisco Secure Firewall FPR1010 NGFW',
      });
    }
  };

  segments.forEach((seg, idx) => processSegment(seg, idx));
  if (extractedItems.length === 0) processSegment(healedText, 0);

  // Sintetizar sub-líneas Hijo oficiales para todos los ítems generados localmente
  for (const it of extractedItems) {
    if (!it.aiSubItems || it.aiSubItems.length === 0) {
      const chassisRule = resolveChassisRule(it.suggestedActiveSku || '');
      if (chassisRule) {
        it.aiSubItems = chassisRule.defaultSubItems({
          licenseTier: it.licenseTier,
          termYears: it.termYears || 3,
          includeStackingKit: it.includeStacking,
          includeRedundantPsu: it.includeRedundantPsu,
          includeSmartNet: it.includeSmartNet,
          smartNetLevel: it.smartNetLevel || '8x5xNBD',
          powerCordStandard: it.powerCordStandard,
          merakiLicenseMode: it.merakiLicenseMode || 'subscription',
        });
      }
    }
  }

  return {
    clientName: 'Cliente',
    items: extractedItems,
    providerUsed: 'Motor Local Determinista Cisco',
  };
}

/**
 * Normaliza SKUs de chasis Cisco devueltos por la IA para garantizar que calcen
 * con el catálogo oficial de Cisco CCW y activen sus sub-líneas Madre-Hijo.
 * NUNCA agrega "-HW" a Meraki MS130 ni a Catalyst Wireless CW916x.
 */
export function normalizeParentChassisSku(
  sku: string,
  tier: 'Essentials' | 'Advantage' = 'Essentials'
): string {
  const rawClean = (sku || '').trim().toUpperCase();
  if (!rawClean) return '';

  const sanitized = sanitizeAndValidateCcwSku(rawClean);
  const clean = sanitized.sanitizedSku;

  if (clean.startsWith('MS130-SWITCHES:') || clean === 'MS130-SWITCHES') {
    return clean;
  }

  const tierCode = tier === 'Advantage' ? 'A' : 'E';

  if (/^C9200L?-\d{2}(?:FP|P|T|PXG)-(?:4G|4X|2Y|8X|12X)$/i.test(clean)) {
    return `${clean}-${tierCode}`;
  }
  if (/^C9[23]00-\d{2}(?:FP|P|T|U|UXM|PF)$/i.test(clean)) {
    return `${clean}-${tierCode}`;
  }
  if (/^C9300L-\d{2}(?:PF|P|T)-(?:4G|4X)$/i.test(clean)) {
    return `${clean}-${tierCode}`;
  }
  if (
    /^(?:MR[3456]\d|MX[6789]\d|MX10\d|MS(?:210|220|225|250|350|390|410|425)-[0-9A-Z]+)$/i.test(clean) &&
    !clean.endsWith('-HW')
  ) {
    return `${clean}-HW`;
  }
  if (/^FPR(?:1010|1120|1140|1150|2110|2120|2130|2140|3110)$/i.test(clean)) {
    return `${clean}-NGFW-K9`;
  }

  return clean;
}

function isLooksLikeRealCiscoSku(str: string): boolean {
  const s = (str || '').trim().toUpperCase();
  if (!s || s.includes(' ')) return false;
  return /^(?:WS-C|C9[23456]00|C1[0123]00|C8[235]00|ISR\d|ASR\d|FPR\d|ASA\d|MR\d|MS\d|MX\d|CW\d|CBS\d|IE-\d|UCSC-|N9K-|DP-98|CP-[78]|CS-|SFP-|GLC-|PWR-|CAB-|A-FLEX|A-SPK|E3-|EA-|UMB-|DUO-|SEC-|CON-SNT|CON-ECDN|LIC-|AC-)/i.test(s);
}

function extractClientPricingFromText(text: string): {
  unitListPriceUsd?: number;
  discountPct?: number;
} {
  if (!text) return {};
  let unitListPriceUsd: number | undefined;
  const listPriceMatch = text.match(
    /(?:lista|list\s*price|gpl|valor\s+lista|precio\s+lista|usd|\$)\s*:?\s*\$?\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]{3,6}(?:\.[0-9]{1,2})?)/i
  );
  if (listPriceMatch) {
    const parsedPrice = Number(listPriceMatch[1].replace(/,/g, ''));
    if (parsedPrice > 20 && parsedPrice < 500000) {
      unitListPriceUsd = parsedPrice;
    }
  }

  let discountPct: number | undefined;
  const discountMatch = text.match(
    /(?:desc(?:uento)?|disc(?:ount)?|dcto)\s*(?:de\s*)?:?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%?|(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:de\s*)?(?:desc(?:uento)?|disc(?:ount)?|dcto)/i
  );
  if (discountMatch) {
    const parsedDisc = Number(discountMatch[1] || discountMatch[2]);
    if (parsedDisc >= 0 && parsedDisc <= 99) {
      discountPct = parsedDisc;
    }
  }
  return { unitListPriceUsd, discountPct };
}

export function postProcessExtractedResult(
  result: ExtractedRequirementResult,
  rawInputText?: string
): ExtractedRequirementResult {
  // Dividir el texto original por líneas para asociar contexto específico a cada ítem
  const inputLines = (rawInputText || '')
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Detectar si el usuario escribió algún SKU inventado/inexistente directamente en el texto original
  const rawInputFakeSkus: string[] = [];
  if (rawInputText) {
    const tokenRegex =
      /\b(WS-C[A-Z0-9-]+|C[189]\d{3}L?-[A-Z0-9-]+|MS\d{3}-[A-Z0-9-]+|MR\d{2,3}[A-Z0-9-]*|MX\d{2,3}[A-Z0-9-]*|FPR\d{4}[A-Z0-9-]*|IE-\d{4}-[A-Z0-9-]+|UCSC-C\d{3}-[A-Z0-9-]+|N9K-C[A-Z0-9-]+)\b/gi;
    for (const m of rawInputText.matchAll(tokenRegex)) {
      const candidate = m[1].toUpperCase().trim();
      const check = validateOfficialCiscoSku(candidate);
      if (check.isNonExistentSku) {
        rawInputFakeSkus.push(candidate);
      }
    }
  }

  const findMatchingInputLine = (
    item: ExtractedRequirementItem,
    idx: number,
    totalItemsCount: number
  ): string => {
    if (inputLines.length === 0) return '';
    const rawSkuUpper = (item.rawMentionedSku || '').trim().toUpperCase();
    if (rawSkuUpper.length >= 3) {
      const hit = inputLines.find((l) => l.toUpperCase().includes(rawSkuUpper));
      if (hit) return hit;
    }
    if (inputLines.length === totalItemsCount) {
      return inputLines[idx] || '';
    }
    return '';
  };

  const processedItems = (result.items || []).map((item, idx, allItems) => {
    const lineContext = findMatchingInputLine(item, idx, allItems.length);
    const itemContext = `${lineContext} ${item.rawMentionedSku || ''} ${item.notes || ''}`;

    // Detección de marcas competidoras para homologación multi-marca Preventa IA
    const compCheck = detectCompetitorEquipment(item.rawMentionedSku || lineContext || itemContext || '');
    if (compCheck.isCompetitor) {
      item.isCompetitorBrand = true;
      item.competitorBrand = item.competitorBrand || compCheck.detectedBrand;
      item.competitorModel = item.competitorModel || compCheck.detectedModel;
      if (!item.suggestedActiveSku && compCheck.suggestedCiscoSku) {
        item.suggestedActiveSku = compCheck.suggestedCiscoSku;
      }
    }
    const contextHasAdvantage = /\b(?:advantage|avantage|advanatage|capa\s*3|bgp|ospf)\b/i.test(itemContext);
    const tier: 'Essentials' | 'Advantage' =
      (item.licenseTier === 'Advantage' || contextHasAdvantage) ? 'Advantage' : 'Essentials';
    const tierSuffix = tier === 'Advantage' ? 'A' : 'E';
    item.licenseTier = tier;

    // Limpiar rawMentionedSku si el LLM incluyó texto descriptivo junto al código (normalizando espacios primero!)
    let rawSku = normalizeSpacedCiscoSkus((item.rawMentionedSku || '').trim()).toUpperCase();
    if (item.deviceType !== 'license_only' && rawSku.includes(' ')) {
      const tokenMatch = rawSku.match(
        /\b(WS-C[A-Z0-9-]+|C[189]\d{3}L?-[A-Z0-9-]+|C[189]\d{3}L?|MS\d{3}-[A-Z0-9-]+|MR\d{2,3}[A-Z0-9-]*|MX\d{2,3}[A-Z0-9-]*|FPR\d{4}[A-Z0-9-]*|IE-\d{4}-[A-Z0-9-]+|UCSC-C\d{3}-[A-Z0-9-]+|N9K-C[A-Z0-9-]+)\b/i
      );
      if (tokenMatch) {
        rawSku = tokenMatch[1].toUpperCase();
      }
    }

    if (item.deviceType !== 'license_only') {
      if (!rawSku && rawInputFakeSkus[idx]) {
        rawSku = rawInputFakeSkus[idx];
      } else if (!rawSku && rawInputFakeSkus.length === 1 && idx === 0) {
        rawSku = rawInputFakeSkus[0];
      }
    }

    // Extraer puertos y características de red desde el contexto si no vinieron explícitos en el ítem
    const normalizedItemContext = normalizeSpacedCiscoSkus(itemContext);
    const contextHas48 = /\b48\b|48\s*(?:puertos|bocas|p\b|t\b|fp\b|poe)|-48[PTF]/i.test(normalizedItemContext);
    const contextHas24 = /\b24\b|24\s*(?:puertos|bocas|p\b|t\b|poe)|-24[PT]/i.test(normalizedItemContext);
    const contextHas8 = /\b8\b|8\s*(?:puertos|bocas|p\b|t\b|poe)|-8[PT]/i.test(normalizedItemContext);
    const contextPorts = contextHas48 ? 48 : contextHas24 ? 24 : contextHas8 ? 8 : undefined;
    if (!item.ports && contextPorts) {
      item.ports = contextPorts;
    }
    const contextHasPoe =
      /\bpoe\b|\bpoe\+\b|\bpower\s*over\s*ethernet\b|(?:^|[\s-])(?:8|16|24|48)(?:P|FP|PF|LP)(?=$|[\s-])/i.test(
        normalizedItemContext
      );
    const contextHasDataOnly =
      /(?:^|[\s-])(?:8|16|24|48)T(?=$|[\s-])|\bsin\s+poe\b|\bsolo\s+datos\b|\bdata\s+only\b/i.test(
        normalizedItemContext
      ) && !contextHasPoe;
    if (contextHasDataOnly) {
      item.isPoe = false;
    } else if (item.isPoe === undefined && contextHasPoe) {
      item.isPoe = true;
    }
    const isModularContext = /\bmodular\b/i.test(itemContext) || /^c9[23]00-(?:24|48)/i.test(rawSku || item.suggestedActiveSku || '');
    const contextHint = {
      ports: item.ports || contextPorts,
      isPoe: item.isPoe,
      tier,
      isModular: isModularContext,
    };

    const rawCheck = rawSku ? validateOfficialCiscoSku(rawSku, contextHint) : null;
    const suggestedCheck = item.suggestedActiveSku
      ? validateOfficialCiscoSku(item.suggestedActiveSku, contextHint)
      : null;

    const rawSanitized = sanitizeAndValidateCcwSku(
      rawCheck?.wasCorrectedFromClientTypo
        ? rawCheck.recommendedValidSku
        : item.suggestedActiveSku || rawSku
    );

    if (!rawSku && rawSanitized.inferredLegacyEolSku) {
      rawSku = rawSanitized.inferredLegacyEolSku;
    }
    if (/^MS130-(?:48|24)FP(?:-HW)?$/i.test(rawSku) && rawSanitized.inferredLegacyEolSku) {
      rawSku = rawSanitized.inferredLegacyEolSku;
    }

    let wasCorrectedFromClientTypo = Boolean(
      item.wasCorrectedFromClientTypo ||
        rawCheck?.wasCorrectedFromClientTypo ||
        rawSanitized.wasCorrectedFromClientTypo ||
        suggestedCheck?.wasCorrectedFromClientTypo
    );

    // Si fue reconciliado coherentemente desde un error/typo de cliente, NO es una alucinación bloqueada
    let isNonExistentSku = wasCorrectedFromClientTypo
      ? false
      : Boolean(
          rawCheck?.isNonExistentSku ||
            rawSanitized.isNonExistentSku ||
            suggestedCheck?.isNonExistentSku
        );

    const isAiSuggestedValidOfficial = Boolean(
      suggestedCheck?.isValidOfficialSku &&
        !suggestedCheck?.isKnownEolSku &&
        !suggestedCheck?.isNonExistentSku
    );

    let suggested: string;
    if (item.deviceType === 'license_only' && item.suggestedActiveSku) {
      suggested = item.suggestedActiveSku;
      isNonExistentSku = false;
      wasCorrectedFromClientTypo = true;
    } else if (isAiSuggestedValidOfficial && item.suggestedActiveSku) {
      // Prioridad a la IA: Si la IA ya dedujo un SKU oficial válido, vigente y no EOL, respetarlo
      suggested = normalizeParentChassisSku(item.suggestedActiveSku, tier);
    } else if (rawCheck?.wasCorrectedFromClientTypo) {
      suggested = normalizeParentChassisSku(rawCheck.recommendedValidSku, tier);
    } else {
      suggested = normalizeParentChassisSku(
        rawSanitized.sanitizedSku || item.suggestedActiveSku || '',
        tier
      );
    }

    if (tier === 'Advantage' && /-(?:E)$/i.test(suggested)) {
      suggested = suggested.replace(/-E$/i, '-A');
      item.suggestedActiveSku = suggested;
    }

    // Si el contexto del cliente en esa línea pide explícitamente C9200 modular (sin -4G/-4X o diciendo "modular" / "NM-4X")
    if (
      (/\bmodular\b|nm-4x|nm-4g/i.test(lineContext) || /^c9200-(?:24|48)[pt](?:-[ea])?$/i.test(rawSku)) &&
      suggested.startsWith('C9200L-')
    ) {
      const portsNum = suggested.includes('48') ? '48' : '24';
      const poeChar = suggested.includes(`${portsNum}P`) ? 'P' : 'T';
      suggested = `C9200-${portsNum}${poeChar}-${tierSuffix}`;
    }

    // Protección de Familia: Si el cliente solicitó C9300 / Catalyst 9300, jamás debe degradar a C9200L
    const is9300Request = /\b(?:c9300l?|catalyst\s*9300|cat\s*9300|9300)\b/i.test(itemContext) || /^C93/i.test(rawSku);
    if (is9300Request && (suggested.startsWith('C9200L-') || suggested.startsWith('C9200-'))) {
      const pNum = (item.ports === 48 || contextHas48 || suggested.includes('48')) ? '48' : '24';
      const poeCode = item.isPoe === false || suggested.includes('T') ? 'T' : (item.poeBudget === 'full_poe' && pNum === '48') ? 'PF' : 'P';
      suggested = `C9300L-${pNum}${poeCode}-4X-${tierSuffix}`;
      item.ports = Number(pNum) as 24 | 48;
      item.isPoe = poeCode !== 'T';
      item.suggestedActiveSku = suggested;
    }

    // Protección de Puertos 48: Si el cliente solicitó 48 puertos, jamás debe configurarse con 24 puertos
    if ((item.ports === 48 || contextHas48) && /(?:^|[\s-])24(?:[PTF]|-HW|$)|MS(?:120|130|210|225)-24\b/i.test(suggested)) {
      suggested = suggested
        .replace(/24([PTF])/g, '48$1')
        .replace(/(MS(?:120|130|210|225)-)24\b/gi, '$148');
      item.ports = 48;
      item.suggestedActiveSku = suggested;
    }
    // Protección de Puertos 24: Si el cliente solicitó 24 puertos, jamás debe configurarse con 48 puertos
    if ((item.ports === 24 || contextHas24) && /(?:^|[\s-])48(?:PF|FP|[PT]|-HW|$)|MS(?:120|130|210|225)-48\b/i.test(suggested)) {
      suggested = suggested
        .replace(/48(?:PF|FP)/g, '24P')
        .replace(/48([PT])/g, '24$1')
        .replace(/(MS(?:120|130|210|225)-)48\b/gi, '$124');
      item.ports = 24;
      item.suggestedActiveSku = suggested;
    }
    // Protección Data-Only (T): Si el cliente pidió modelo T / Data-only / sin PoE (ej. "C9200L 24T E"), jamás cambiar a P (PoE)
    if (contextHasDataOnly && /(?:24|48)(?:PF|FP|P)(?=-|$)/i.test(suggested)) {
      suggested = suggested.replace(/(24|48)(?:PF|FP|P)(?=-|$)/gi, '$1T');
      item.isPoe = false;
      item.suggestedActiveSku = suggested;
    }

    const coherentCorrectionNote =
      item.coherentCorrectionNote ||
      (wasCorrectedFromClientTypo
        ? rawCheck?.reason || rawSanitized.correctionReason
        : undefined);

    if (isNonExistentSku && item.deviceType !== 'license_only') {
      const badSku =
        (rawCheck?.isNonExistentSku ? rawSku : undefined) ||
        (suggestedCheck?.isNonExistentSku ? item.suggestedActiveSku?.toUpperCase() : undefined) ||
        rawSku;
      const valInfo = validateOfficialCiscoSku(badSku || 'C9580-24P-4G-E', contextHint);
      rawSku = badSku || rawSku;
      suggested = normalizeParentChassisSku(valInfo.recommendedValidSku, tier);
      item.isEol2026 = true;
      item.isNonExistentSku = true;
      item.eolReason = valInfo.reason;
    } else {
      const eolLookup = EOL_CATALOG_2026[rawSku] || EOL_CATALOG_2026[rawSku.replace(/-HW$/i, '')];
      if (rawSku && eolLookup) {
        const isValidAlternative =
          suggested.startsWith('MS130-SWITCHES:') ||
          suggested.startsWith('MS225-') ||
          suggested.startsWith('C9200') ||
          suggested.startsWith('C9300') ||
          suggested.startsWith('C1200') ||
          suggested.startsWith('C1300') ||
          suggested.startsWith('IE-3') ||
          suggested.startsWith('UCSC-C2') ||
          suggested.startsWith('N9K-') ||
          suggested.startsWith('FPR') ||
          suggested.startsWith('MX') ||
          suggested.startsWith('DP-98') ||
          suggested.startsWith('CS-BAR') ||
          suggested.startsWith('A-FLEX') ||
          suggested.startsWith('A-SPK') ||
          suggested.startsWith('E3-') ||
          suggested.startsWith('EA-') ||
          suggested.startsWith('UMB-') ||
          suggested.startsWith('DUO-') ||
          suggested.startsWith('SEC-') ||
          suggested.startsWith('CON-SNT') ||
          suggested.startsWith('CON-ECDN') ||
          suggested.startsWith('LIC-') ||
          suggested.startsWith('AC-');
        if (!isValidAlternative || suggested === rawSku || suggested === `${rawSku}-HW`) {
          suggested = normalizeParentChassisSku(eolLookup.replacementSku, tier);
        }
        item.isEol2026 = eolLookup.status === 'eos_eol_active';
        item.eolReason = rawSanitized.correctionReason || eolLookup.eolNote;
        item.officialCiscoUrl = item.officialCiscoUrl || eolLookup.officialCiscoDocUrl;
      } else if (wasCorrectedFromClientTypo) {
        item.isEol2026 = false;
        item.eolReason = coherentCorrectionNote;
      } else if (rawSanitized.correctionReason) {
        item.isEol2026 = Boolean(rawSanitized.inferredLegacyEolSku) || item.isEol2026;
        item.eolReason = rawSanitized.correctionReason;
      } else if (!suggested && isLooksLikeRealCiscoSku(rawSku)) {
        suggested = normalizeParentChassisSku(rawSku, tier);
      }
    }

    const targetToLearn = suggested || rawSku;
    const familyGuess: CiscoProductFamily =
      targetToLearn.startsWith('C9200')
        ? 'catalyst9200'
        : targetToLearn.startsWith('C9300')
          ? 'catalyst9300'
          : targetToLearn.startsWith('C1200') || targetToLearn.startsWith('C1300')
            ? 'catalyst1200_1300'
            : targetToLearn.startsWith('C8')
              ? 'catalyst8000'
              : targetToLearn.startsWith('IE-')
                ? 'industrial_ie'
                : targetToLearn.startsWith('UCSC-')
                  ? 'ucs_server'
                  : targetToLearn.startsWith('N9K-')
                    ? 'nexus_dc'
                    : targetToLearn.startsWith('DP-98') || targetToLearn.startsWith('CS-') || targetToLearn.startsWith('A-FLEX') || targetToLearn.startsWith('A-SPK')
                      ? 'collaboration'
                      : targetToLearn.startsWith('E3-') || targetToLearn.startsWith('EA-')
                        ? 'cisco_ea'
                        : targetToLearn.startsWith('CON-SNT') || targetToLearn.startsWith('CON-ECDN') || targetToLearn.startsWith('LIC-')
                          ? 'service_renewal'
                          : targetToLearn.startsWith('MR')
                        ? 'meraki_mr'
                        : targetToLearn.startsWith('MS130')
                          ? 'meraki_ms130'
                          : targetToLearn.startsWith('MS225')
                            ? 'meraki_ms225'
                            : targetToLearn.startsWith('MS')
                              ? 'meraki_ms'
                              : targetToLearn.startsWith('MX')
                                ? 'meraki_mx'
                                : 'generic';

    // Prioridad #1 al cable de poder solicitado por el cliente en su línea específica
    const cordDetection = detectClientRequestedPowerCord(
      lineContext || `${item.notes || ''}`,
      item.aiSubItems,
      lineContext ? undefined : item.powerCordStandard
    );
    const powerCordStandard: PowerCordStandard = cordDetection.standard;
    const clientRequestedPowerCord = Boolean(cordDetection.explicitlyRequestedByClient);
    const clientPowerCordLabel = cordDetection.detectedLabel;

    // Detectar uplink 10G, stacking, SmartNet y precios de lista/descuento desde el contexto de la línea si el LLM los omitió
    const uplinkType: '1G' | '10G' | 'SFP+' | 'Modular' | undefined =
      /10g|4x|sfp\+|nm-4x/i.test(itemContext)
        ? '10G'
        : item.uplinkType || (/modular/i.test(itemContext) ? 'Modular' : undefined);
    const includeStacking = Boolean(
      item.includeStacking || /stack|apilamiento|apilable/i.test(itemContext)
    );
    const includeSmartNet = Boolean(
      item.includeSmartNet || /smartnet|con-snt|soporte cisco|8x5xnbd|24x7/i.test(itemContext)
    );
    const parsedPricing = extractClientPricingFromText(lineContext);
    const unitListPriceUsd =
      typeof item.unitListPriceUsd === 'number' && item.unitListPriceUsd > 0
        ? item.unitListPriceUsd
        : parsedPricing.unitListPriceUsd;
    const rawDiscountPct =
      typeof item.discountPct === 'number' && Number.isFinite(item.discountPct) && item.discountPct >= 0
        ? item.discountPct
        : parsedPricing.discountPct;
    const discountPct =
      typeof rawDiscountPct === 'number' && Number.isFinite(rawDiscountPct)
        ? Math.min(99, Math.max(0, rawDiscountPct))
        : undefined;

    // Normalizar cualquier sub-item de cable de poder o transceiver obsoleto devuelto por la IA
    const normalizedAiSubs = Array.isArray(item.aiSubItems)
      ? item.aiSubItems.map((sub) => {
          let pNum = (sub.partNumber || '').trim().toUpperCase();
          let desc = sub.description || '';
          const isPowerCordSub =
            pNum.startsWith('CAB-') || pNum.startsWith('MA-PWR-CORD-') || sub.category === 'power_cord';

          if (isPowerCordSub) {
            const resolvedCord = resolvePowerCordSubItem(
              familyGuess,
              powerCordStandard,
              sub.qtyMultiplier || 1
            );
            pNum = resolvedCord.partNumber;
            desc = resolvedCord.description;
          } else {
            // Reemplazar transceivers EOL si la IA los incluyó como sub-item
            const subSanitized = sanitizeAndValidateCcwSku(pNum);
            if (subSanitized.sanitizedSku !== pNum && !subSanitized.isNonExistentSku) {
              pNum = subSanitized.sanitizedSku;
            }
          }
          return {
            ...sub,
            partNumber: pNum,
            description: desc || sub.description,
          };
        })
      : undefined;

    let finalSubs = normalizedAiSubs;
    if ((!finalSubs || finalSubs.length === 0) && suggested) {
      const chassisRule = resolveChassisRule(suggested);
      if (chassisRule) {
        finalSubs = chassisRule.defaultSubItems({
          licenseTier: tier,
          termYears:
        typeof item.termYears === 'number' && Number.isFinite(item.termYears) && item.termYears >= 0
          ? item.termYears
          : 3,
          includeStackingKit: includeStacking,
          includeRedundantPsu: item.includeRedundantPsu,
          includeSmartNet,
          smartNetLevel: item.smartNetLevel || '8x5xNBD',
          powerCordStandard,
          merakiLicenseMode: item.merakiLicenseMode || 'subscription',
        });
      }
    }

    if (targetToLearn && !isNonExistentSku) {
      saveLearnedCiscoSku({
        sku: targetToLearn,
        description: item.notes || `${targetToLearn} (${item.deviceType})`,
        family: familyGuess,
        isEol: false,
        officialUrl: item.officialCiscoUrl,
        defaultSubSkus: finalSubs && finalSubs.length > 0 ? finalSubs : undefined,
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      ...item,
      id: item.id || `item-${Date.now()}-${idx}`,
      rawMentionedSku: rawSku || item.rawMentionedSku,
      suggestedActiveSku: suggested,
      isNonExistentSku,
      wasCorrectedFromClientTypo,
      coherentCorrectionNote,
      quantity: item.quantity && item.quantity > 0 ? item.quantity : 1,
      uplinkType,
      includeStacking,
      includeSmartNet,
      unitListPriceUsd,
      discountPct,
      licenseTier: tier,
      termYears:
        typeof item.termYears === 'number' && Number.isFinite(item.termYears) && item.termYears >= 0
          ? item.termYears
          : 3,
      powerCordStandard,
      clientRequestedPowerCord,
      clientPowerCordLabel,
      merakiLicenseMode: item.merakiLicenseMode || 'subscription',
      aiSubItems: finalSubs,
    };
  });

  return {
    ...result,
    items: processedItems,
  };
}

export function isCorporateManagedAiRuntime(): boolean {
  return typeof window !== 'undefined';
}

export async function extractBOMRequirementsFromInput(
  input: {
    text?: string;
    imageBase64?: string;
    mimeType?: string;
    documentBase64?: string;
    documentMimeType?: string;
    documentName?: string;
  },
  explicitApiKeyOrOptions?: string | AiBomExtractionOptions
): Promise<ExtractedRequirementResult> {
  const opts: AiBomExtractionOptions =
    typeof explicitApiKeyOrOptions === 'string'
      ? { explicitApiKey: explicitApiKeyOrOptions }
      : explicitApiKeyOrOptions || {};

  const totalTimeoutMs = Math.max(100, opts.totalTimeoutMs ?? 75000);
  const deadlineMs = Date.now() + totalTimeoutMs;
  const rawFetch =
    opts.fetchImpl ??
    (typeof window !== 'undefined' && window.fetch
      ? window.fetch
      : typeof globalThis !== 'undefined' && globalThis.fetch
      ? globalThis.fetch
      : fetch);

  const safeBoundFetch: typeof fetch = (
    inputInfo: RequestInfo | URL,
    initConfig?: RequestInit
  ) => {
    const target =
      typeof window !== 'undefined'
        ? window
        : typeof globalThis !== 'undefined'
        ? globalThis
        : undefined;
    return rawFetch.call(target, inputInfo, initConfig);
  };

  const ctx: ProviderRuntimeContext = {
    signal: opts.signal,
    deadlineMs,
    perAttemptTimeoutMs: opts.perAttemptTimeoutMs,
    fetchImpl: safeBoundFetch,
    isUserCustomFetch: Boolean(opts.fetchImpl),
    onProgress: opts.onProgress,
  };

  if (ctx.signal?.aborted) {
    throw new AiExtractionError('Extracción cancelada por el usuario.', 'USER_ABORTED', []);
  }

  let settings = loadAiSettings();
  if (settings.keys.length === 0 && !opts.explicitApiKey) {
    settings = await syncAiSettingsFromDesktopBridge().catch(() => settings);
  }
  const rotatedKeysLog: string[] = [];
  const corporateRuntime = isCorporateManagedAiRuntime() && !opts.fetchImpl;
  const outboundInput = corporateRuntime ? { text: minimizeCommercialAiText(input.text) } : input;
  if (corporateRuntime && (input.imageBase64 || input.documentBase64)) {
    rotatedKeysLog.push('Los adjuntos originales se mantienen en el equipo. Usa texto técnico o ingresa los SKU manualmente.');
  }

  const candidateKeys: ApiKeyEntry[] = [];
  if (!corporateRuntime && opts.explicitApiKey && opts.explicitApiKey.trim()) {
    candidateKeys.push({
      id: 'explicit-runtime-key',
      provider: 'gemini',
      label: 'API Key Directa',
      apiKey: opts.explicitApiKey.trim(),
      model: 'gemini-2.5-flash',
      enabled: true,
    });
  }

  for (const k of settings.keys) {
    if (!corporateRuntime && k.enabled && k.apiKey && k.apiKey.trim()) {
      candidateKeys.push(k);
    }
  }

  // Si no hay BYOK configurada y hay sesión Edge activa, consultar proveedores disponibles en Cloudflare Pages
  if (
    candidateKeys.length === 0 &&
    Boolean(outboundInput.text) &&
    typeof window !== 'undefined' &&
    (window.location?.protocol?.startsWith('http') ||
      isTauriRuntime() ||
      Boolean((window as any).pywebview?.api?.edge_ai_proxy)) &&
    getEdgeSessionToken()
  ) {
    const edgeStatus = opts.fetchImpl
      ? { checked: false, configuredProviders: ['gemini'], hasAnyConfigured: true, approvedModels: [] }
      : await checkEdgeAiStatus();

    const edgeProviderOrder: Array<{
      provider: Exclude<AiProviderId, 'local_deterministic'>;
      label: string;
      model: string;
    }> = [
      { provider: 'gemini', label: 'Proxy Corporativo IA (Gemini)', model: 'gemini-2.5-flash' },
      { provider: 'openrouter', label: 'Proxy Corporativo IA (OpenRouter)', model: 'openrouter/auto' },
      { provider: 'groq', label: 'Proxy Corporativo IA (Groq)', model: 'meta-llama/llama-4-scout-17b-16e-instruct' },
      { provider: 'deepseek', label: 'Proxy Corporativo IA (DeepSeek)', model: 'deepseek-chat' },
    ];

    if (edgeStatus.checked && !edgeStatus.hasAnyConfigured) {
      rotatedKeysLog.push(
        '[Proxy Corporativo IA]: No hay un modelo externo aprobado. El texto se puede analizar en el equipo.'
      );
    } else {
      const enabledSet = new Set(
        edgeStatus.configuredProviders.length > 0 ? edgeStatus.configuredProviders : ['gemini']
      );
      for (const item of edgeProviderOrder) {
        const models = corporateRuntime ? (edgeStatus.approvedModels || []).filter((entry) => entry.startsWith(`${item.provider}:`))
          .map((entry) => entry.slice(item.provider.length + 1)) : [item.model];
        for (const model of enabledSet.has(item.provider) ? models : []) {
          candidateKeys.push({
            id: `edge-managed-${item.provider}`,
            provider: item.provider,
            label: item.label,
            apiKey: EDGE_AI_SENTINEL,
            model,
            enabled: true,
          });
        }
      }
    }
  }

  let globalTimedOut = false;

  for (const keyEntry of candidateKeys) {
    if (ctx.signal?.aborted) {
      throw new AiExtractionError(
        'Extracción cancelada por el usuario.',
        'USER_ABORTED',
        rotatedKeysLog
      );
    }
    if (Date.now() >= deadlineMs - 25) {
      globalTimedOut = true;
      rotatedKeysLog.push(
        `[Presupuesto Global]: Tiempo total agotado (${totalTimeoutMs}ms) antes de probar ${keyEntry.label}.`
      );
      break;
    }

    try {
      let result: ExtractedRequirementResult;
      if (keyEntry.provider === 'gemini') {
        result = await callGeminiProvider(
          keyEntry,
          outboundInput,
          settings.useCiscoOfficialGrounding,
          ctx
        );
      } else {
        if (input.documentBase64) {
          rotatedKeysLog.push(
            `[${keyEntry.label} - ${keyEntry.provider}]: Aviso — los adjuntos PDF binarios requieren Google Gemini; este proveedor de respaldo solo analizará el texto ingresado.`
          );
          if (!input.text?.trim() && !input.imageBase64) {
            continue;
          }
        }
        result = await callOpenAiCompatibleProvider(keyEntry, outboundInput, ctx);
      }

      if (result && Array.isArray(result.items) && result.items.length > 0) {
        markApiKeyStatus(keyEntry.id, 'ok');
        const finalResult = postProcessExtractedResult(result, input.text);
        finalResult.providerUsed =
          result.providerUsed || `${keyEntry.provider.toUpperCase()} (${keyEntry.model})`;
        finalResult.keyLabelUsed = keyEntry.label;
        finalResult.rotatedKeysLog = rotatedKeysLog;
        finalResult.terminationReason = 'SUCCESS';
        return finalResult;
      }
    } catch (err: any) {
      if (err instanceof AiExtractionError) {
        if (err.kind === 'USER_ABORTED') {
          throw new AiExtractionError(err.message, 'USER_ABORTED', rotatedKeysLog);
        }
        if (err.kind === 'GLOBAL_TIMEOUT') {
          globalTimedOut = true;
          rotatedKeysLog.push(
            `[${keyEntry.label} - ${keyEntry.provider}]: Presupuesto global de tiempo agotado (${totalTimeoutMs}ms).`
          );
          break;
        }
      }

      const errMsg = String(err?.message || err || 'Error desconocido');
      const isQuota =
        errMsg.includes('429') ||
        errMsg.toUpperCase().includes('QUOTA') ||
        errMsg.toUpperCase().includes('RESOURCE_EXHAUSTED') ||
        errMsg.toUpperCase().includes('RATE_LIMIT');

      markApiKeyStatus(
        keyEntry.id,
        isQuota ? 'quota_exceeded' : 'invalid',
        errMsg.slice(0, 180)
      );
      rotatedKeysLog.push(
        `[${keyEntry.label} - ${keyEntry.provider}]: ${
          isQuota
            ? 'Tokens agotados (429) -> Rotando a siguiente API...'
            : errMsg.slice(0, 200)
        }`
      );
    }
  }

  if (
    !opts.disableLocalFallback &&
    settings.autoFallbackToLocal !== false &&
    input.text &&
    input.text.trim()
  ) {
    const localRes = postProcessExtractedResult(
      extractWithLocalDeterministicEngine(input.text),
      input.text
    );
    const missingEdgeConfig = rotatedKeysLog.some(
      (l) => l.includes('GEMINI_API_KEY') || l.includes('Secrets') || l.includes('sin clave')
    );
    localRes.rotatedKeysLog = [
      ...rotatedKeysLog,
      missingEdgeConfig
        ? 'Aviso: Activado motor determinístico local Cisco CCW 2026 porque no hay un modelo corporativo aprobado configurado en el servidor.'
        : 'Aviso: Activado motor determinístico local Cisco CCW 2026 ante saturación temporal de APIs remotas.',
    ];
    localRes.providerUsed = 'Motor Local Determinístico Cisco CCW 2026 (Resiliencia Activa)';
    localRes.terminationReason = globalTimedOut ? 'GLOBAL_TIMEOUT' : 'PROVIDER_ERROR';
    return localRes;
  }

  const failureKind: AiFailureKind = globalTimedOut ? 'GLOBAL_TIMEOUT' : 'PROVIDER_ERROR';
  throw new AiExtractionError(
    rotatedKeysLog.length > 0
      ? `No se pudo completar el análisis con las APIs configuradas:\n${rotatedKeysLog.join('\n')}`
      : 'Ingresa texto técnico para el análisis local o solicita habilitar un modelo externo aprobado.',
    failureKind,
    rotatedKeysLog
  );
}

