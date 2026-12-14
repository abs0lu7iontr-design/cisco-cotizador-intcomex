// ============================================================================
// CISCO AUTOMATED - CATALOGO EOL/EOS 2026 Y MAPEO CANONICO DE ALTERNATIVAS
// Submodulo puro extraido de catalogRules.ts para modularidad y bundle splitting.
// ============================================================================
import { MODULAR_EOL_CATALOG_2026 } from '../rules';

export type EolLifecycleStatus = 'eos_eol_active' | 'active_with_newer_gen' | 'current_2026';

export interface EolAlternative {
  recommendedSku: string;
  title: string;
  description: string;
  type: 'direct_equivalent' | 'cost_effective' | 'catalyst_alternative';
  compatibilityPct?: number;
  homologationLabel?: string;
  matchedSpecs?: string[];
  defaultDiscountPct?: number;
  isFastTrackPromo?: boolean;
}

export interface EolMappingEntry {
  legacySku: string;
  replacementSku: string;
  status: EolLifecycleStatus;
  eosYear?: number;
  eolNote: string;
  canKeepOriginal: boolean;
  officialCiscoDocUrl?: string;
}

// ============================================================================
// 1. DICCIONARIO DE CICLO DE VIDA (EOL / EOS 2026 vs VIGENTE)
// Distingue entre equipos estrictamente End-of-Sale (no ordenables en CCW)
// y equipos de generación anterior que pueden tener reemplazo sugerido.
// ============================================================================
const BASE_EOL_CATALOG_2026: Record<string, EolMappingEntry> = {
  // --- Catalyst 2960X / 2960XR / 2960S / 2960L (End-of-Sale -> Catalyst 9200L / 9200 / 1200) ---
  'WS-C2960X-24PS-L': {
    legacySku: 'WS-C2960X-24PS-L',
    replacementSku: 'C9200L-24P-4G-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 24P PoE+ 4x1G.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-9200-series-switches/index.html',
  },
  'WS-C2960X-48FPS-L': {
    legacySku: 'WS-C2960X-48FPS-L',
    replacementSku: 'C9200L-48FP-4G-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 48P Full PoE+ (740W) 4x1G.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-9200-series-switches/index.html',
  },
  'WS-C2960X-48LPS-L': {
    legacySku: 'WS-C2960X-48LPS-L',
    replacementSku: 'C9200L-48P-4G-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 48P PoE+ 4x1G.',
    canKeepOriginal: false,
  },
  'WS-C2960X-24TS-L': {
    legacySku: 'WS-C2960X-24TS-L',
    replacementSku: 'C9200L-24T-4G-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 24T Data 4x1G.',
    canKeepOriginal: false,
  },
  'WS-C2960X-48TS-L': {
    legacySku: 'WS-C2960X-48TS-L',
    replacementSku: 'C9200L-48T-4G-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 48T Data 4x1G.',
    canKeepOriginal: false,
  },
  'WS-C2960X-24PD-L': {
    legacySku: 'WS-C2960X-24PD-L',
    replacementSku: 'C9200L-24P-4X-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 24P PoE+ 4x10G SFP+.',
    canKeepOriginal: false,
  },
  'WS-C2960X-48FPD-L': {
    legacySku: 'WS-C2960X-48FPD-L',
    replacementSku: 'C9200L-48FP-4X-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 48P Full PoE+ (740W) 4x10G SFP+.',
    canKeepOriginal: false,
  },
  'WS-C2960X-48TD-L': {
    legacySku: 'WS-C2960X-48TD-L',
    replacementSku: 'C9200L-48T-4X-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo directo: Catalyst 9200L 48T Data 4x10G SFP+.',
    canKeepOriginal: false,
  },
  'WS-C2960XR-24PS-I': {
    legacySku: 'WS-C2960XR-24PS-I',
    replacementSku: 'C9200-24P-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo modular: Catalyst 9200 24P.',
    canKeepOriginal: false,
  },
  'WS-C2960XR-48FPS-I': {
    legacySku: 'WS-C2960XR-48FPS-I',
    replacementSku: 'C9200-48P-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo modular: Catalyst 9200 48P.',
    canKeepOriginal: false,
  },

  // --- Catalyst 3850 / 3650 -> Catalyst 9300 / 9300L ---
  'WS-C3850-24P-S': {
    legacySku: 'WS-C3850-24P-S',
    replacementSku: 'C9300-24P-E',
    status: 'eos_eol_active',
    eosYear: 2020,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo: Catalyst 9300 24-port PoE+.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-9300-series-switches/index.html',
  },
  'WS-C3850-48P-S': {
    legacySku: 'WS-C3850-48P-S',
    replacementSku: 'C9300-48P-E',
    status: 'eos_eol_active',
    eosYear: 2020,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo: Catalyst 9300 48-port PoE+.',
    canKeepOriginal: false,
  },
  'WS-C3850-24T-S': {
    legacySku: 'WS-C3850-24T-S',
    replacementSku: 'C9300-24T-E',
    status: 'eos_eol_active',
    eosYear: 2020,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo: Catalyst 9300 24-port Data.',
    canKeepOriginal: false,
  },
  'WS-C3850-48T-S': {
    legacySku: 'WS-C3850-48T-S',
    replacementSku: 'C9300-48T-E',
    status: 'eos_eol_active',
    eosYear: 2020,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo: Catalyst 9300 48-port Data.',
    canKeepOriginal: false,
  },
  'WS-C3650-24PD-S': {
    legacySku: 'WS-C3650-24PD-S',
    replacementSku: 'C9300L-24P-4X-E',
    status: 'eos_eol_active',
    eosYear: 2020,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo: Catalyst 9300L 24P 4x10G Uplinks.',
    canKeepOriginal: false,
  },
  'WS-C3650-48FD-S': {
    legacySku: 'WS-C3650-48FD-S',
    replacementSku: 'C9300L-48PF-4X-E',
    status: 'eos_eol_active',
    eosYear: 2020,
    eolNote: 'End-of-Sale oficial Cisco. Reemplazo: Catalyst 9300L 48P Full PoE 4x10G.',
    canKeepOriginal: false,
  },

  // --- Small Business CBS250 / CBS350 / SG350 / C1000 -> Catalyst 1200 / 1300 (EOL 2024-2026) ---
  'CBS250-24P-4G': {
    legacySku: 'CBS250-24P-4G',
    replacementSku: 'C1200-24P-4G',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'CBS250 End-of-Sale. Reemplazo vigente 2026: Cisco Catalyst 1200 24P PoE 4x1G.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-1200-series-switches/index.html',
  },
  'CBS250-48P-4G': {
    legacySku: 'CBS250-48P-4G',
    replacementSku: 'C1200-48P-4G',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'CBS250 End-of-Sale. Reemplazo vigente 2026: Cisco Catalyst 1200 48P PoE 4x1G.',
    canKeepOriginal: false,
  },
  'CBS350-24P-4G': {
    legacySku: 'CBS350-24P-4G',
    replacementSku: 'C1300-24P-4G',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'CBS350 End-of-Sale. Reemplazo vigente 2026: Cisco Catalyst 1300 24P PoE 4x1G.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-1300-series-switches/index.html',
  },
  'CBS350-48P-4G': {
    legacySku: 'CBS350-48P-4G',
    replacementSku: 'C1300-48P-4G',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'CBS350 End-of-Sale. Reemplazo vigente 2026: Cisco Catalyst 1300 48P PoE 4x1G.',
    canKeepOriginal: false,
  },
  'C1000-24P-4G-L': {
    legacySku: 'C1000-24P-4G-L',
    replacementSku: 'C1300-24P-4G',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'Catalyst 1000 en transición hacia Catalyst 1300 (C1300-24P-4G). Puedes mantener C1000 si hay stock o migrar a C1300.',
    canKeepOriginal: true,
  },
  'C1000-48P-4G-L': {
    legacySku: 'C1000-48P-4G-L',
    replacementSku: 'C1300-48P-4G',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'Catalyst 1000 en transición hacia Catalyst 1300 (C1300-48P-4G). Puedes mantener C1000 o migrar a C1300.',
    canKeepOriginal: true,
  },

  // --- Routers ISR 4000 -> Catalyst 8200 / 8300 (EoS 2023) ---
  'ISR4321/K9': {
    legacySku: 'ISR4321/K9',
    replacementSku: 'C8200L-1N-4T',
    status: 'eos_eol_active',
    eosYear: 2023,
    eolNote: 'ISR 4321 End-of-Sale. Reemplazo oficial: Catalyst 8200L (C8200L-1N-4T) o C8200-1N-4T.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/routers/catalyst-8200-series-edge-platforms/index.html',
  },
  'ISR4331/K9': {
    legacySku: 'ISR4331/K9',
    replacementSku: 'C8200-1N-4T',
    status: 'eos_eol_active',
    eosYear: 2023,
    eolNote: 'ISR 4331 End-of-Sale. Reemplazo oficial: Catalyst 8200 (C8200-1N-4T).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/routers/catalyst-8200-series-edge-platforms/index.html',
  },
  'ISR4351/K9': {
    legacySku: 'ISR4351/K9',
    replacementSku: 'C8300-1N1S-4T2X',
    status: 'eos_eol_active',
    eosYear: 2023,
    eolNote: 'ISR 4351 End-of-Sale. Reemplazo oficial: Catalyst 8300 (C8300-1N1S-4T2X).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/routers/catalyst-8300-series-edge-platforms/index.html',
  },
  'ISR4431/K9': {
    legacySku: 'ISR4431/K9',
    replacementSku: 'C8300-1N1S-6T',
    status: 'eos_eol_active',
    eosYear: 2023,
    eolNote: 'ISR 4431 End-of-Sale. Reemplazo oficial: Catalyst 8300 (C8300-1N1S-6T).',
    canKeepOriginal: false,
  },

  // --- Meraki Wi-Fi 5 (EoS) y Wi-Fi 6 (Vigentes / Evolución Wi-Fi 6E) ---
  'MR33': {
    legacySku: 'MR33',
    replacementSku: 'MR36-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MR33 End-of-Sale. Reemplazo directo Wi-Fi 6: MR36-HW (o CW9162I-MR Wi-Fi 6E).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://meraki.cisco.com/product/wi-fi/indoor-access-points/mr36/',
  },
  'MR33-HW': {
    legacySku: 'MR33-HW',
    replacementSku: 'MR36-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MR33-HW End-of-Sale. Reemplazo directo Wi-Fi 6: MR36-HW.',
    canKeepOriginal: false,
  },
  'MR42': {
    legacySku: 'MR42',
    replacementSku: 'MR46-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MR42 End-of-Sale. Reemplazo directo Wi-Fi 6: MR46-HW (o CW9164I-MR Wi-Fi 6E).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://meraki.cisco.com/product/wi-fi/indoor-access-points/mr46/',
  },
  'MR42-HW': {
    legacySku: 'MR42-HW',
    replacementSku: 'MR46-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MR42-HW End-of-Sale. Reemplazo directo Wi-Fi 6: MR46-HW.',
    canKeepOriginal: false,
  },
  'MR52': {
    legacySku: 'MR52',
    replacementSku: 'MR56-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MR52 End-of-Sale. Reemplazo directo Wi-Fi 6: MR56-HW (o CW9166I-MR Wi-Fi 6E).',
    canKeepOriginal: false,
  },
  'MR52-HW': {
    legacySku: 'MR52-HW',
    replacementSku: 'MR56-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MR52-HW End-of-Sale. Reemplazo directo Wi-Fi 6: MR56-HW.',
    canKeepOriginal: false,
  },
  // --- Switches Meraki MS120 / MS210 / MS220 (End-of-Sale -> MS225 / MS130-SWITCHES / Catalyst 9200L) ---
  'MS210-48FP': {
    legacySku: 'MS210-48FP',
    replacementSku: 'MS225-48FP-HW',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-48FP (740W PoE+) End-of-Sale. Reemplazo equivalente 740W: MS225-48FP-HW | Opción Cloud 370W: MS130-48P (bajo MS130-SWITCHES) | Alternativa Catalyst: C9200L-48FP-4G-E.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://documentation.meraki.com/MS/MS_Overview_and_Specifications/MS130_Datasheet',
  },
  'MS210-48FP-HW': {
    legacySku: 'MS210-48FP-HW',
    replacementSku: 'MS225-48FP-HW',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-48FP-HW (740W PoE+) End-of-Sale. Reemplazo equivalente 740W: MS225-48FP-HW | Opción Cloud 370W: MS130-48P (bajo MS130-SWITCHES) | Alternativa Catalyst: C9200L-48FP-4G-E.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://documentation.meraki.com/MS/MS_Overview_and_Specifications/MS130_Datasheet',
  },
  'MS210-48LP': {
    legacySku: 'MS210-48LP',
    replacementSku: 'MS130-SWITCHES:MS130-48P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-48LP (370W PoE+) End-of-Sale. Reemplazo Cloud: MS130-48P (Madre MS130-SWITCHES) o MS225-48LP-HW con Stacking físico.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://documentation.meraki.com/MS/MS_Overview_and_Specifications/MS130_Datasheet',
  },
  'MS210-48LP-HW': {
    legacySku: 'MS210-48LP-HW',
    replacementSku: 'MS130-SWITCHES:MS130-48P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-48LP-HW (370W PoE+) End-of-Sale. Reemplazo Cloud: MS130-48P (Madre MS130-SWITCHES) o MS225-48LP-HW.',
    canKeepOriginal: false,
  },
  'MS210-48': {
    legacySku: 'MS210-48',
    replacementSku: 'MS130-SWITCHES:MS130-48',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-48 End-of-Sale. Reemplazo Cloud: MS130-48 (Madre MS130-SWITCHES) o MS225-48-HW.',
    canKeepOriginal: false,
  },
  'MS210-48-HW': {
    legacySku: 'MS210-48-HW',
    replacementSku: 'MS130-SWITCHES:MS130-48',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-48-HW End-of-Sale. Reemplazo Cloud: MS130-48 (Madre MS130-SWITCHES) o MS225-48-HW.',
    canKeepOriginal: false,
  },
  'MS210-24P': {
    legacySku: 'MS210-24P',
    replacementSku: 'MS130-SWITCHES:MS130-24P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-24P End-of-Sale. Reemplazo Cloud: MS130-24P (Madre MS130-SWITCHES) o MS225-24P-HW con Stacking físico.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://documentation.meraki.com/MS/MS_Overview_and_Specifications/MS130_Datasheet',
  },
  'MS210-24P-HW': {
    legacySku: 'MS210-24P-HW',
    replacementSku: 'MS130-SWITCHES:MS130-24P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-24P-HW End-of-Sale. Reemplazo Cloud: MS130-24P (Madre MS130-SWITCHES) o MS225-24P-HW.',
    canKeepOriginal: false,
  },
  'MS210-24': {
    legacySku: 'MS210-24',
    replacementSku: 'MS130-SWITCHES:MS130-24',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-24 End-of-Sale. Reemplazo Cloud: MS130-24 (Madre MS130-SWITCHES) o MS225-24-HW.',
    canKeepOriginal: false,
  },
  'MS210-24-HW': {
    legacySku: 'MS210-24-HW',
    replacementSku: 'MS130-SWITCHES:MS130-24',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS210-24-HW End-of-Sale. Reemplazo Cloud: MS130-24 (Madre MS130-SWITCHES) o MS225-24-HW.',
    canKeepOriginal: false,
  },
  'MS120-48FP': {
    legacySku: 'MS120-48FP',
    replacementSku: 'MS225-48FP-HW',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-48FP (740W PoE+) End-of-Sale. En MS130 el tope es 370W (MS130-48P); para 740W Full PoE usar MS225-48FP-HW o C9200L-48FP-4G-E.',
    canKeepOriginal: false,
  },
  'MS120-48FP-HW': {
    legacySku: 'MS120-48FP-HW',
    replacementSku: 'MS225-48FP-HW',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-48FP-HW (740W PoE+) End-of-Sale. Para 740W usar MS225-48FP-HW o C9200L-48FP-4G-E; para 370W usar MS130-48P.',
    canKeepOriginal: false,
  },
  'MS120-48LP': {
    legacySku: 'MS120-48LP',
    replacementSku: 'MS130-SWITCHES:MS130-48P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-48LP End-of-Sale. Reemplazo directo: MS130-48P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-48LP-HW': {
    legacySku: 'MS120-48LP-HW',
    replacementSku: 'MS130-SWITCHES:MS130-48P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-48LP-HW End-of-Sale. Reemplazo directo: MS130-48P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-48': {
    legacySku: 'MS120-48',
    replacementSku: 'MS130-SWITCHES:MS130-48',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-48 End-of-Sale. Reemplazo directo: MS130-48 (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-48-HW': {
    legacySku: 'MS120-48-HW',
    replacementSku: 'MS130-SWITCHES:MS130-48',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-48-HW End-of-Sale. Reemplazo directo: MS130-48 (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-24P': {
    legacySku: 'MS120-24P',
    replacementSku: 'MS130-SWITCHES:MS130-24P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-24P End-of-Sale. Reemplazo directo: MS130-24P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-24P-HW': {
    legacySku: 'MS120-24P-HW',
    replacementSku: 'MS130-SWITCHES:MS130-24P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-24P-HW End-of-Sale. Reemplazo directo: MS130-24P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-24': {
    legacySku: 'MS120-24',
    replacementSku: 'MS130-SWITCHES:MS130-24',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-24 End-of-Sale. Reemplazo directo: MS130-24 (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-24-HW': {
    legacySku: 'MS120-24-HW',
    replacementSku: 'MS130-SWITCHES:MS130-24',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-24-HW End-of-Sale. Reemplazo directo: MS130-24 (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-8FP': {
    legacySku: 'MS120-8FP',
    replacementSku: 'MS130-SWITCHES:MS130-8X',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-8FP (124W PoE+) End-of-Sale. Reemplazo 120W PoE+: MS130-8X o MS130-8P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-8FP-HW': {
    legacySku: 'MS120-8FP-HW',
    replacementSku: 'MS130-SWITCHES:MS130-8X',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-8FP-HW End-of-Sale. Reemplazo 120W PoE+: MS130-8X o MS130-8P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-8LP': {
    legacySku: 'MS120-8LP',
    replacementSku: 'MS130-SWITCHES:MS130-8P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-8LP (67W PoE) End-of-Sale. Reemplazo directo: MS130-8P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-8LP-HW': {
    legacySku: 'MS120-8LP-HW',
    replacementSku: 'MS130-SWITCHES:MS130-8P',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-8LP-HW End-of-Sale. Reemplazo directo: MS130-8P (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-8': {
    legacySku: 'MS120-8',
    replacementSku: 'MS130-SWITCHES:MS130-8',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-8 End-of-Sale. Reemplazo directo: MS130-8 (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },
  'MS120-8-HW': {
    legacySku: 'MS120-8-HW',
    replacementSku: 'MS130-SWITCHES:MS130-8',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Meraki MS120-8-HW End-of-Sale. Reemplazo directo: MS130-8 (Madre MS130-SWITCHES).',
    canKeepOriginal: false,
  },

  // --- Firewalls Meraki MX64 / MX65 / MX84 / ASA -> MX67 / MX68 / MX85 / Secure Firewall ---
  'MX64': {
    legacySku: 'MX64',
    replacementSku: 'MX67-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MX64 End-of-Sale. Reemplazo directo: MX67-HW.',
    canKeepOriginal: false,
  },
  'MX64-HW': {
    legacySku: 'MX64-HW',
    replacementSku: 'MX67-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MX64-HW End-of-Sale. Reemplazo directo: MX67-HW.',
    canKeepOriginal: false,
  },
  'MX65': {
    legacySku: 'MX65',
    replacementSku: 'MX68-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MX65 (con puertos PoE+) End-of-Sale. Reemplazo directo: MX68-HW.',
    canKeepOriginal: false,
  },
  'MX65-HW': {
    legacySku: 'MX65-HW',
    replacementSku: 'MX68-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MX65-HW End-of-Sale. Reemplazo directo: MX68-HW.',
    canKeepOriginal: false,
  },
  'MX84': {
    legacySku: 'MX84',
    replacementSku: 'MX85-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MX84 End-of-Sale. Reemplazo directo: MX85-HW.',
    canKeepOriginal: false,
  },
  'MX84-HW': {
    legacySku: 'MX84-HW',
    replacementSku: 'MX85-HW',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Meraki MX84-HW End-of-Sale. Reemplazo directo: MX85-HW.',
    canKeepOriginal: false,
  },
  'ASA5506-K9': {
    legacySku: 'ASA5506-K9',
    replacementSku: 'FPR1010-NGFW-K9',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'ASA 5506-X End-of-Sale. Reemplazo vigente: Cisco Secure Firewall 1010 (FPR1010-NGFW-K9) o FPR1210T-K9.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/security/firewalls/index.html',
  },
  'ASA5508-K9': {
    legacySku: 'ASA5508-K9',
    replacementSku: 'FPR1120-NGFW-K9',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'ASA 5508-X End-of-Sale. Reemplazo vigente: Cisco Secure Firewall 1120 (FPR1120-NGFW-K9) o FPR1220T-K9.',
    canKeepOriginal: false,
  },
  'ASA5516-K9': {
    legacySku: 'ASA5516-K9',
    replacementSku: 'FPR1120-NGFW-K9',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'ASA 5516-X End-of-Sale. Reemplazo vigente: Cisco Secure Firewall 1120 (FPR1120-NGFW-K9) o FPR1220T-K9.',
    canKeepOriginal: false,
  },
  'FPR2110-NGFW-K9': {
    legacySku: 'FPR2110-NGFW-K9',
    replacementSku: 'FPR3110-NGFW-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Firepower 2110 End-of-Sale. Reemplazo oficial vigente 2026: Cisco Secure Firewall 3110 (FPR3110-NGFW-K9).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/security/firewalls/secure-firewall-3100-series/index.html',
  },
  'FPR2120-NGFW-K9': {
    legacySku: 'FPR2120-NGFW-K9',
    replacementSku: 'FPR3120-NGFW-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Firepower 2120 End-of-Sale. Reemplazo oficial vigente 2026: Cisco Secure Firewall 3120 (FPR3120-NGFW-K9).',
    canKeepOriginal: false,
  },

  // --- Switches Industriales Cisco IE-2000 / IE-3000 / IE-4000 -> Catalyst IE3100 / IE3300 / IE3400 ---
  'IE-2000-8TC-B': {
    legacySku: 'IE-2000-8TC-B',
    replacementSku: 'IE-3100-8T2C-E',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Cisco IE-2000 End-of-Sale. Reemplazo industrial vigente 2026: Catalyst IE3100 Rugged (IE-3100-8T2C-E) o IE-3300-8T2S-E.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-ie3100-rugged-series/index.html',
  },
  'IE-2000-8TC-G-B': {
    legacySku: 'IE-2000-8TC-G-B',
    replacementSku: 'IE-3100-8T2C-E',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Cisco IE-2000 End-of-Sale. Reemplazo industrial vigente 2026: Catalyst IE3100 Rugged (IE-3100-8T2C-E) o IE-3300-8T2S-E.',
    canKeepOriginal: false,
  },
  'IE-2000-16TC-G-E': {
    legacySku: 'IE-2000-16TC-G-E',
    replacementSku: 'IE-3300-8T2S-E',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Cisco IE-2000 16P End-of-Sale. Reemplazo modular industrial: Catalyst IE3300 Rugged (IE-3300-8T2S-E).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-ie3300-rugged-series/index.html',
  },
  'IE-3000-8TC': {
    legacySku: 'IE-3000-8TC',
    replacementSku: 'IE-3300-8T2S-E',
    status: 'eos_eol_active',
    eosYear: 2021,
    eolNote: 'Cisco IE-3000 End-of-Sale. Reemplazo oficial: Catalyst IE3300 Rugged (IE-3300-8T2S-E).',
    canKeepOriginal: false,
  },
  'IE-4000-8GT4G-E': {
    legacySku: 'IE-4000-8GT4G-E',
    replacementSku: 'IE-3400-8T2S-E',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Cisco IE-4000 End-of-Sale. Reemplazo oficial vigente 2026: Catalyst IE3400 Heavy Duty (IE-3400-8T2S-E).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/catalyst-ie3400-rugged-series/index.html',
  },
  'IE-4000-8GS4G-E': {
    legacySku: 'IE-4000-8GS4G-E',
    replacementSku: 'IE-3400-8P2S-E',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Cisco IE-4000 PoE End-of-Sale. Reemplazo oficial vigente 2026: Catalyst IE3400 PoE+ (IE-3400-8P2S-E).',
    canKeepOriginal: false,
  },

  // --- Servidores Cisco UCS M5 / M6 -> UCS M7 Vigentes 2026 & Switches Nexus ---
  'UCSC-C220-M5SX': {
    legacySku: 'UCSC-C220-M5SX',
    replacementSku: 'UCSC-C220-M7S',
    status: 'eos_eol_active',
    eosYear: 2023,
    eolNote: 'Servidor UCS C220 M5 End-of-Sale. Reemplazo vigente 2026: Cisco UCS C220 M7 SFF (UCSC-C220-M7S).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/servers-unified-computing/ucs-c220-m7-rack-server/index.html',
  },
  'UCSC-C240-M5SX': {
    legacySku: 'UCSC-C240-M5SX',
    replacementSku: 'UCSC-C240-M7S',
    status: 'eos_eol_active',
    eosYear: 2023,
    eolNote: 'Servidor UCS C240 M5 End-of-Sale. Reemplazo vigente 2026: Cisco UCS C240 M7 SFF (UCSC-C240-M7S).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/servers-unified-computing/ucs-c240-m7-rack-server/index.html',
  },
  'UCSC-C220-M6S': {
    legacySku: 'UCSC-C220-M6S',
    replacementSku: 'UCSC-C220-M7S',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'UCS C220 M6 en transición a generación DDR5 PCIe 5.0. Reemplazo recomendado 2026: Cisco UCS C220 M7 (UCSC-C220-M7S).',
    canKeepOriginal: true,
  },
  'UCSC-C240-M6S': {
    legacySku: 'UCSC-C240-M6S',
    replacementSku: 'UCSC-C240-M7S',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'UCS C240 M6 en transición a generación M7. Reemplazo recomendado 2026: Cisco UCS C240 M7 (UCSC-C240-M7S).',
    canKeepOriginal: true,
  },
  'N9K-C93180YC-EX': {
    legacySku: 'N9K-C93180YC-EX',
    replacementSku: 'N9K-C93180YC-FX3',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Nexus 93180YC-EX End-of-Sale. Reemplazo Data Center vigente 2026: Nexus N9K-C93180YC-FX3.',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/switches/nexus-9000-series-switches/index.html',
  },
  'N9K-C93180YC-FX': {
    legacySku: 'N9K-C93180YC-FX',
    replacementSku: 'N9K-C93180YC-FX3',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Nexus 93180YC-FX End-of-Sale. Reemplazo Data Center vigente 2026: Nexus N9K-C93180YC-FX3.',
    canKeepOriginal: false,
  },
  'N9K-C93108TC-EX': {
    legacySku: 'N9K-C93108TC-EX',
    replacementSku: 'N9K-C93108TC-FX3P',
    status: 'eos_eol_active',
    eosYear: 2022,
    eolNote: 'Nexus 93108TC-EX End-of-Sale. Reemplazo 10GBASE-T vigente 2026: Nexus N9K-C93108TC-FX3P.',
    canKeepOriginal: false,
  },

  // --- Colaboración: Teléfonos IP 7800/8800 & Video Webex Room Kit -> Serie DP-9800 & Room Bar ---
  'CP-7821-K9=': {
    legacySku: 'CP-7821-K9=',
    replacementSku: 'DP-9841-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Teléfono IP 7821 en End-of-Sale. Reemplazo oficial vigente 2026: Cisco Desk Phone 9841 (DP-9841-K9).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/collaboration-endpoints/desk-phone-9800-series/index.html',
  },
  'CP-7841-K9=': {
    legacySku: 'CP-7841-K9=',
    replacementSku: 'DP-9851-K9',
    status: 'eos_eol_active',
    eosYear: 2025,
    eolNote: 'Teléfono IP 7841 en transición EOL. Reemplazo oficial vigente 2026: Cisco Desk Phone 9851 (DP-9851-K9).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/collaboration-endpoints/desk-phone-9800-series/index.html',
  },
  'CP-8841-K9=': {
    legacySku: 'CP-8841-K9=',
    replacementSku: 'DP-9861-K9',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'Teléfono IP 8841 reemplazado por la nueva serie Cisco Desk Phone 9861 (DP-9861-K9).',
    canKeepOriginal: true,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/collaboration-endpoints/desk-phone-9800-series/index.html',
  },
  'CP-8865-K9=': {
    legacySku: 'CP-8865-K9=',
    replacementSku: 'DP-9871-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Teléfono IP 8865 End-of-Sale. Reemplazo oficial con cámara y Wi-Fi: Cisco Desk Phone 9871 (DP-9871-K9).',
    canKeepOriginal: false,
  },
  'CS-KIT-K9': {
    legacySku: 'CS-KIT-K9',
    replacementSku: 'CS-BAR-T-C-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Webex Room Kit End-of-Sale. Reemplazo oficial vigente 2026: Cisco Room Bar (CS-BAR-T-C-K9).',
    canKeepOriginal: false,
    officialCiscoDocUrl: 'https://www.cisco.com/c/en/us/products/collaboration-endpoints/webex-room-series/index.html',
  },
  'CS-KITMINI-K9': {
    legacySku: 'CS-KITMINI-K9',
    replacementSku: 'CS-BAR-T-C-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Webex Room Kit Mini End-of-Sale. Reemplazo oficial vigente 2026: Cisco Room Bar (CS-BAR-T-C-K9).',
    canKeepOriginal: false,
  },
  'CS-KITPLUS-K9': {
    legacySku: 'CS-KITPLUS-K9',
    replacementSku: 'CS-BARPRO-C-K9',
    status: 'eos_eol_active',
    eosYear: 2024,
    eolNote: 'Webex Room Kit Plus End-of-Sale. Reemplazo oficial vigente 2026: Cisco Room Bar Pro (CS-BARPRO-C-K9).',
    canKeepOriginal: false,
  },

  // --- Transceivers / SFP Obsoletos -> Vigentes 2026 ---
  'GLC-SX-MM': {
    legacySku: 'GLC-SX-MM',
    replacementSku: 'GLC-SX-MMD',
    status: 'eos_eol_active',
    eosYear: 2018,
    eolNote: 'Transceiver GLC-SX-MM End-of-Sale. Reemplazo oficial con DOM vigente: GLC-SX-MMD.',
    canKeepOriginal: false,
  },
  'GLC-LH-SM': {
    legacySku: 'GLC-LH-SM',
    replacementSku: 'GLC-LH-SMD',
    status: 'eos_eol_active',
    eosYear: 2018,
    eolNote: 'Transceiver GLC-LH-SM End-of-Sale. Reemplazo oficial con DOM vigente: GLC-LH-SMD.',
    canKeepOriginal: false,
  },
  'GLC-T': {
    legacySku: 'GLC-T',
    replacementSku: 'GLC-TE',
    status: 'eos_eol_active',
    eosYear: 2019,
    eolNote: 'Transceiver GLC-T End-of-Sale. Reemplazo oficial temperatura extendida vigente: GLC-TE.',
    canKeepOriginal: false,
  },
  'SFP-10G-SR': {
    legacySku: 'SFP-10G-SR',
    replacementSku: 'SFP-10G-SR-S',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'Se recomienda versión S-Class costo-efectiva vigente en CCW: SFP-10G-SR-S.',
    canKeepOriginal: true,
  },
  'SFP-10G-LR': {
    legacySku: 'SFP-10G-LR',
    replacementSku: 'SFP-10G-LR-S',
    status: 'active_with_newer_gen',
    eosYear: 2025,
    eolNote: 'Se recomienda versión S-Class costo-efectiva vigente en CCW: SFP-10G-LR-S.',
    canKeepOriginal: true,
  },
};

/**
 * Catálogo consolidado de transiciones EOL/EOS 2026 (Base histórica + 8 Dominios Modulares)
 */
export const EOL_CATALOG_2026: Record<string, EolMappingEntry> = {
  ...BASE_EOL_CATALOG_2026,
  ...MODULAR_EOL_CATALOG_2026,
};

// Compatibilidad directa clave-valor requerida por código externo
export const EOL_MAPPING: Record<string, string> = Object.fromEntries(
  Object.entries(EOL_CATALOG_2026).map(([k, v]) => [k, v.replacementSku])
);

// ============================================================================
// 1.1 MATRIZ CANÓNICA DE ALTERNATIVAS EOL SELECCIONABLES EN UI (CCW VALIDATED)
// ============================================================================
export const ALT_MS_48FP: EolAlternative[] = [
  {
    recommendedSku: 'MS225-48FP-HW',
    title: 'Meraki MS225-48FP (Reemplazo Directo 740W + Stack)',
    description: 'Switch L2 Cloud Managed, 48x GigE Full PoE+ (740W budget) con Stacking físico y 4x 10G SFP+.',
    type: 'direct_equivalent',
  },
  {
    recommendedSku: 'MS130-SWITCHES:MS130-48P',
    title: 'Meraki MS130-48P (Opción Acceso Cloud 370W)',
    description: 'Contenedor Madre MS130-SWITCHES + Hijo MS130-48P (370W PoE+ budget), 4x 10G SFP+. Sin stacking físico.',
    type: 'cost_effective',
  },
  {
    recommendedSku: 'C9200L-48FP-4G-E',
    title: 'Cisco Catalyst 9200L-48FP (Enterprise Full PoE 740W)',
    description: '48 puertos Full PoE+ (740W con fuente 1KW), 4x1G uplinks con Cisco DNA Essentials.',
    type: 'catalyst_alternative',
  },
];

export const ALT_MS_48LP: EolAlternative[] = [
  {
    recommendedSku: 'MS130-SWITCHES:MS130-48P',
    title: 'Meraki MS130-48P (Reemplazo Directo Cloud 370W)',
    description: 'Contenedor Madre MS130-SWITCHES + Hijo MS130-48P, 48x GigE PoE+ (370W), 4x 10G SFP+.',
    type: 'direct_equivalent',
  },
  {
    recommendedSku: 'MS225-48LP-HW',
    title: 'Meraki MS225-48LP (Con Stacking Físico 370W)',
    description: 'Switch L2 Cloud Managed 48x GigE PoE+ (370W) con Stacking físico dedicado.',
    type: 'direct_equivalent',
  },
  {
    recommendedSku: 'C9200L-48P-4G-E',
    title: 'Cisco Catalyst 9200L-48P (Enterprise PoE+ 370W)',
    description: '48 puertos PoE+ (370W), 4x1G uplinks con Cisco DNA Essentials.',
    type: 'catalyst_alternative',
  },
];

export const ALT_MS_24P: EolAlternative[] = [
  {
    recommendedSku: 'MS130-SWITCHES:MS130-24P',
    title: 'Meraki MS130-24P (Reemplazo Cloud 370W)',
    description: 'Contenedor Madre MS130-SWITCHES + Hijo MS130-24P, 24x GigE PoE+ (370W), 4x 10G SFP+.',
    type: 'direct_equivalent',
  },
  {
    recommendedSku: 'MS225-24P-HW',
    title: 'Meraki MS225-24P (Con Stacking Físico 370W)',
    description: 'Switch L2 Cloud Managed 24x GigE PoE+ (370W) con Stacking físico dedicado.',
    type: 'direct_equivalent',
  },
  {
    recommendedSku: 'C9200L-24P-4G-E',
    title: 'Cisco Catalyst 9200L-24P (Enterprise PoE+ 370W)',
    description: '24 puertos PoE+ (370W), 4x1G uplinks con Cisco DNA Essentials.',
    type: 'catalyst_alternative',
  },
];

export const EOL_CANONICAL_MAPPING: Record<string, EolAlternative[]> = {
  'MS210-48FP': ALT_MS_48FP,
  'MS210-48FP-HW': ALT_MS_48FP,
  'MS120-48FP': ALT_MS_48FP,
  'MS120-48FP-HW': ALT_MS_48FP,
  'MS220-48FP': ALT_MS_48FP,
  'MS220-48FP-HW': ALT_MS_48FP,

  'MS210-48LP': ALT_MS_48LP,
  'MS210-48LP-HW': ALT_MS_48LP,
  'MS120-48LP': ALT_MS_48LP,
  'MS120-48LP-HW': ALT_MS_48LP,

  'MS210-24P': ALT_MS_24P,
  'MS210-24P-HW': ALT_MS_24P,
  'MS120-24P': ALT_MS_24P,
  'MS120-24P-HW': ALT_MS_24P,
  'MS220-24P': ALT_MS_24P,
  'MS220-24P-HW': ALT_MS_24P,

  'WS-C2960X-24PS-L': [
    {
      recommendedSku: 'C9200L-24P-4G-E',
      title: 'Catalyst 9200L 24P PoE+ (370W • 4x1G)',
      description: '24 puertos PoE+, 4x1G uplinks con Network & DNA Essentials.',
      type: 'direct_equivalent',
    },
    {
      recommendedSku: 'C9200L-24P-4X-E',
      title: 'Catalyst 9200L 24P PoE+ (370W • 4x10G SFP+)',
      description: '24 puertos PoE+, 4x10G SFP+ uplinks con Network & DNA Essentials.',
      type: 'direct_equivalent',
    },
    {
      recommendedSku: 'MS130-SWITCHES:MS130-24P',
      title: 'Meraki MS130-24P (Alternativa Cloud 370W)',
      description: '24 puertos PoE+ (370W), 4x10G SFP+ uplinks administrado en nube Meraki.',
      type: 'cost_effective',
    },
  ],
  'WS-C2960X-48FPS-L': [
    {
      recommendedSku: 'C9200L-48FP-4G-E',
      title: 'Catalyst 9200L 48P Full PoE+ (740W • 4x1G)',
      description: '48 puertos Full PoE+ (740W con fuente 1KW), 4x1G uplinks con Network & DNA Essentials.',
      type: 'direct_equivalent',
    },
    {
      recommendedSku: 'C9200L-48P-4G-E',
      title: 'Catalyst 9200L 48P Standard PoE+ (370W • 4x1G)',
      description: '48 puertos PoE+ (370W), 4x1G uplinks costo-efectivo.',
      type: 'cost_effective',
    },
    {
      recommendedSku: 'MS225-48FP-HW',
      title: 'Meraki MS225-48FP (Alternativa Cloud 740W)',
      description: '48 puertos Full PoE+ (740W) con Stacking físico y gestión Meraki Cloud.',
      type: 'catalyst_alternative',
    },
  ],
  'IE-2000-8TC-B': [
    {
      recommendedSku: 'IE-3100-8T2C-E',
      title: 'Catalyst IE3100 Rugged (8x GE + 2x Combo)',
      description: 'Switch Industrial DIN-Rail compacto de última generación con Network Essentials.',
      type: 'direct_equivalent',
    },
    {
      recommendedSku: 'IE-3300-8T2S-E',
      title: 'Catalyst IE3300 Rugged Modular (8x GE + 2x SFP)',
      description: 'Switch Industrial DIN-Rail modular expandible con Cisco DNA Essentials.',
      type: 'catalyst_alternative',
    },
    {
      recommendedSku: 'IE-3300-8P2S-E',
      title: 'Catalyst IE3300 Rugged PoE+ (8x PoE+ + 2x SFP)',
      description: 'Switch Industrial con PoE+ para cámaras/APs en planta industrial.',
      type: 'cost_effective',
    },
  ],
  'UCSC-C220-M5SX': [
    {
      recommendedSku: 'UCSC-C220-M7S',
      title: 'Cisco UCS C220 M7 SFF 1U Rack Server (Vigente)',
      description: 'Servidor 1U Intel Xeon Scalable 4ta/5ta Gen, DDR5, PCIe 5.0 con Intersight.',
      type: 'direct_equivalent',
    },
    {
      recommendedSku: 'UCSC-C240-M7S',
      title: 'Cisco UCS C240 M7 SFF 2U Rack Server (Alta Capacidad)',
      description: 'Servidor 2U de alta densidad de discos y expansión GPU/PCIe.',
      type: 'catalyst_alternative',
    },
  ],
  'ASA5506-K9': [
    {
      recommendedSku: 'FPR1010-NGFW-K9',
      title: 'Cisco Secure Firewall 1010 (Desktop NGFW)',
      description: 'Firewall NGFW compacto silencioso con puertos PoE integrados y suscripción TMC.',
      type: 'direct_equivalent',
    },
    {
      recommendedSku: 'FPR1210T-K9',
      title: 'Cisco Secure Firewall 1210CE (Nueva Serie 1200)',
      description: 'Nuevo Firewall de alto rendimiento SD-WAN / NGFW serie 1200.',
      type: 'catalyst_alternative',
    },
    {
      recommendedSku: 'MX67-HW',
      title: 'Meraki MX67 Cloud Security & SD-WAN',
      description: 'Firewall/SD-WAN 100% administrado en la nube Meraki.',
      type: 'cost_effective',
    },
  ],
};

// Patrones oficiales estrictos de familias reales en Cisco Commerce Workspace (CCW)
export const OFFICIAL_CISCO_SKU_PATTERNS: RegExp[] = [
  // Catalyst 9200 / 9200L / 9200CX
  /^C9200L-(?:24|48)(?:T|P|FP|PL|PXG)-(?:4G|4X|2Y|8X|12X)(?:-(?:E|A))?$/i,
  /^C9200-(?:24|48)(?:T|P|PB|PXG)(?:-(?:E|A))?$/i,
  /^C9200CX-(?:8|12)(?:P|T|UXG)-(?:2X|2G2X|2X2G)(?:-(?:E|A))?$/i,
  // Catalyst 9300 / 9300L / 9300X / 9300LM
  /^C9300-(?:24|48)(?:T|P|U|UX|UXM|S|H|B)(?:-(?:E|A))?$/i,
  /^C9300L-(?:24|48)(?:T|P|PF|UXG)-(?:4G|4X)(?:-(?:E|A))?$/i,
  /^C9300X-(?:12|24|48)(?:Y|HX|TX)(?:-(?:E|A))?$/i,
  /^C9300LM-(?:24|48)(?:U|UX|T)-4Y(?:-(?:E|A))?$/i,
  // Catalyst 9400 / 9500 / 9600 Core (Solo modelos reales de fibra/chasis; NO existe C9580 ni C9500-24P-4G)
  /^C94(?:04|07|10)R$/i,
  /^C9500-(?:12Q|16X|24Q|24Y4C|32C|32QC|40X|48Y4C)(?:-(?:E|A))?$/i,
  /^C9606R$/i,
  // MDS SAN / Catalyst Center / Industrial Router / Meraki Sensors
  /^DS-C91(?:24|48)[A-Z0-9-]*$/i,
  /^IR11(?:01|00)[A-Z0-9-]*$/i,
  /^DN2-HW-APL(?:-[A-Z0-9]+)?$/i,
  /^MT(?:10|11|12|14|15|20|30|40)(?:-HW)?$/i,
  // Catalyst 1000 / 1200 / 1300 SMB
  /^C1000-(?:8|16|24|48)(?:T|P|FP)-(?:2G|4G|4X)-L$/i,
  /^C1[23]00-(?:8|16|24|48)(?:T|P|FP|MGP|X)-(?:2G|4G|4X)$/i,
  // Meraki MS Switches
  /^(?:MS130-SWITCHES:)?MS130R?-(?:8|8P|8X|12X|24|24P|24X|48|48P|48X)$/i,
  /^MS130-SWITCHES$/i,
  /^MS(?:120|125|150|210|220|225|250|350|355|390)-(?:8|8P|8LP|8FP|24|24P|24X|24U|24UX|48|48LP|48FP|48P|48U|48UX|48X)(?:-HW)?$/i,
  /^MS(?:410|425|450)-(?:12|16|32)(?:-HW)?$/i,
  // Meraki MR / Catalyst Wireless CW Access Points
  /^MR(?:28|30H|33|36|36H|42|44|45|46|46E|52|53|55|56|57|70|74|76|78|84|86)(?:-HW)?$/i,
  /^CW91(?:62|63|64|66|72|76|78)[A-Z]*-(?:MR|ROW|B|A|E|Z)$/i,
  /^C91(?:05|15|20|24|30|36)AX[IEW]-[A-Z0-9]+$/i,
  // Meraki MX / MV
  /^MX(?:64|64W|65|65W|67|67C|67W|68|68W|68CW|75|84|85|95|100|105|250|450)(?:-HW)?$/i,
  /^MV(?:2|12|13|22|23|32|33|52|63|72|73|93)[A-Z0-9-]*(?:-HW)?$/i,
  // Routers Catalyst 8200 / 8300 / 8500 & ISR 1100 / 4000
  /^C8200L?-1N-4T$/i,
  /^C8300-(?:1N1S|2N2S)-(?:4T2X|6T)$/i,
  /^C8500L?-(?:12X|12X4QC|20X6C|4C8X)$/i,
  /^C11(?:11|21|61)X?-(?:4P|8P)$/i,
  /^ISR4(?:221|321|331|351|431|451)(?:\/K9|-K9)?$/i,
  // Industrial Ethernet IE-3100 / IE-3200 / IE-3300 / IE-3400 (y EOL IE-2000/3000/4000)
  /^IE-(?:2000|3000|3100|3200|3300|3400|4000)-[A-Z0-9-]+$/i,
  // Servidores Cisco UCS C220 / C240 / C225 / C245 / UCSX
  /^UCSC-C(?:220|240|225|245)-M(?:5|6|7|8)[A-Z0-9-]*$/i,
  /^UCSX-(?:210C|410C|9508)-[A-Z0-9-]+$/i,
  // Switches Data Center Nexus 9000
  /^N9K-C9[235][0-9]{2,3}[A-Z0-9-]+$/i,
  // Firewalls Cisco Secure Firewall FPR & ASA
  /^FPR(?:1010|1120|1140|1150|2110|2120|2130|2140|3105|3110|3120|3130|3140|4110|4115|4125|4145)(?:-NGFW-K9|-ASA-K9)?$/i,
  /^FPR(?:1210|1220)T-K9$/i,
  /^ASA55(?:06|08|16|25|45|55)-[A-Z0-9-]+$/i,
  // Colaboración Teléfonos IP, Adaptadores & Video Salas
  /^DP-98(?:41|51|61|71)-K9$/i,
  /^CP-(?:7811|7821|7832|7841|7861|8811|8832|8841|8845|8851|8861|8865)-[A-Z0-9-]+$/i,
  /^ATA19[12]-K9$/i,
  /^CS-(?:BAR-T-C-K9|BARPRO-C-K9|BRD55P-G2-K9|BRD75P-G2-K9|DESKPRO-K9|KIT-K9|KITMINI-K9|KITPLUS-K9|ROOM-KIT-K9|BAR-K9)$/i,
  // Colaboración Cloud SaaS (Webex Calling, Meetings, Flex Plan 3.0)
  /^(?:A-FLEX|A-FLEX-3|A-FLEX-C-EA|A-SPK-[A-Z0-9-]+)(?::[A-Z0-9-]+)?$/i,
  /^A-FLEX-(?:CALL|MTG|DEV|FILE|SVS|MSG|SUITE|EA)[A-Z0-9-]*$/i,
  /^L-WBX-[A-Z0-9-]+$/i,
  // Cisco Enterprise Agreement 3.0 (EA)
  /^(?:EA-ENT-AGMT|E3-ENT-AGMT|E3-A-(?:COLLAB|SEC|NET|OBS)|EA-[A-Z0-9-]+)$/i,
  // Ciberseguridad & SASE (Umbrella, Duo, Secure Endpoint, Secure Client AnyConnect, ISE)
  /^(?:UMB-[A-Z0-9-]+|DUO-[A-Z0-9-]+|SEC-[A-Z0-9-]+|CMD-[A-Z0-9-]+|AMP-[A-Z0-9-]+|AC-[A-Z0-9-]+|L-AC-[A-Z0-9-=]+|ISE-[A-Z0-9-]+|L-ISE-[A-Z0-9-]+)$/i,
  // Transceivers / DAC / AOC / Fuentes / Cables / Licencias oficiales
  /^(?:SFP-10G-(?:SR|LR|ER|ZR|BX[A-Z0-9]*|AOC[12357]M)(?:-S)?|SFP-25G-(?:SR|LR|AOC[1235]M)(?:-S)?|SFP-H10GB-(?:CU[1235]M|ACU[0-9]+M)|SFP-H25G-CU[1235]M|QSFP-H40G-(?:CU[1235]M|ACU[0-9]+M)|QSFP-4SFP10G-CU[1235]M|QSFP-100G-(?:CU[1235]M|AOC[1235]M|SR4-S|LR4-S)|QSFP-4SFP25G-CU[1235]M|GLC-(?:SX-MMD|LH-SMD|TE|SX-MM|LH-SM|T|EX-SMD|ZX-SMD|BX-[UD])|MA-SFP-(?:10GB-SR|10GB-LR|1GB-SX|1GB-LX10|1GB-TX)|MA-CBL-TA-[13]M)$/i,
  /^(?:CAB-ACA|CAB-ACE|CAB-TA-IT|CAB-TA-EU|CAB-TA-NA|CAB-TA-AR|CAB-C13-IT|CAB-C13-CE|CAB-C13-CBN|CAB-C13-C14-2M|CAB-C15-CBN|CAB-AC|CAB-ACR|MA-PWR-CORD-IT|MA-PWR-CORD-EU|MA-PWR-CORD-US|MA-PWR-CORD-AR)$/i,
  /^(?:PWR-C[156]-[A-Z0-9/-]+|PWR-IE[A-Z0-9=-]+|SD-IE-[A-Z0-9=-]+|C9[23]00L?-STACK-KIT|STACK-T[14]-[A-Z0-9]+|C9[23]00-NM-[A-Z0-9]+|CP-PWR-CUBE-[34])$/i,
  // Renovaciones de Servicios y Licencias Autónomas (SmartNet SNTC, Meraki LIC, Cisco DNA)
  /^(?:C9[23]00L?-DNA-[EA]-(?:24|48)-[1357]Y|C9[23]00L?-NW-[EA]-(?:24|48)|LIC-[A-Z0-9-]+|L-FPR[A-Z0-9-]+|DNA-[A-Z0-9-]+|CON-SNT[A-Z0-9-]*|CON-SNTP[A-Z0-9-]*|CON-ECDN[A-Z0-9-]*|CON-SSSNT[A-Z0-9-]*|SVS-[A-Z0-9-]+)$/i,
];

/**
 * Mapa de corrección coherente para errores de tipeo frecuentes, SKUs incompletos o nomenclatura cruzada del cliente.
 * Convierte la solicitud con error del cliente en el Part Number oficial vigente en CCW manteniendo 100% coherencia técnica.
 */
export const CLIENT_TYPO_COHERENT_MAP: Record<
  string,
  {
    targetSku: string;
    inferredEolSku?: string;
    reason: string;
    alternatives?: EolAlternative[];
  }
> = {
  // Solicitudes directas de Licencias Webex y Colaboración Cloud
  'LICENCIA WEBEX': {
    targetSku: 'A-FLEX-3',
    reason: 'Suscripción oficial cloud Cisco Collaboration Flex Plan 3.0 (Webex Calling & Meetings).',
  },
  'LICENCIA WEBEX 1 AÑO': {
    targetSku: 'A-FLEX-3',
    reason: 'Suscripción oficial cloud Cisco Collaboration Flex Plan 3.0 (Webex Calling & Meetings) 1 Año.',
  },
  'LICENCIA WEBEX 1 ANO': {
    targetSku: 'A-FLEX-3',
    reason: 'Suscripción oficial cloud Cisco Collaboration Flex Plan 3.0 (Webex Calling & Meetings) 1 Año.',
  },
  'WEBEX': {
    targetSku: 'A-FLEX-3',
    reason: 'Plan oficial Cisco Collaboration Flex Plan 3.0.',
  },
  'WEBEX CALLING': {
    targetSku: 'A-FLEX-3',
    reason: 'Plan oficial de telefonía en la nube Cisco Webex Calling (A-FLEX-3).',
  },
  'WEBEX MEETINGS': {
    targetSku: 'A-FLEX-3',
    reason: 'Plan oficial de videoconferencia Cisco Webex Meetings (A-FLEX-3).',
  },
  'WEBEX SUITE': {
    targetSku: 'A-FLEX-3',
    reason: 'Plan integral Webex Suite (Calling + Meetings + Messaging).',
  },
  // Enterprise Agreement (EA 3.0)
  'CISCO EA': {
    targetSku: 'E3-ENT-AGMT',
    reason: 'Contrato corporativo Cisco Enterprise Agreement (EA 3.0).',
  },
  'ENTERPRISE AGREEMENT': {
    targetSku: 'E3-ENT-AGMT',
    reason: 'Contrato corporativo Cisco Enterprise Agreement (EA 3.0).',
  },
  'EA COLLABORATION': {
    targetSku: 'E3-A-COLLAB',
    reason: 'Suite de Colaboración Cisco Enterprise Agreement (E3-A-COLLAB).',
  },
  'EA SECURITY': {
    targetSku: 'E3-A-SEC',
    reason: 'Suite de Seguridad Cisco Enterprise Agreement (E3-A-SEC).',
  },
  'EA NETWORKING': {
    targetSku: 'E3-A-NET',
    reason: 'Suite de Redes Cisco Enterprise Agreement (E3-A-NET).',
  },
  // Renovaciones de Servicios y Licencias
  'RENOVACION SMARTNET': {
    targetSku: 'CON-SNT',
    reason: 'Renovación oficial de contrato de servicio y soporte técnico Cisco SmartNet (SNTC).',
  },
  'RENOVACION DE LICENCIA': {
    targetSku: 'CON-SNT',
    reason: 'Renovación de soporte y suscripción de software Cisco.',
  },
  'RENOVACION LICENCIA': {
    targetSku: 'CON-SNT',
    reason: 'Renovación de soporte y suscripción de software Cisco.',
  },
  'RENOVACION MERAKI': {
    targetSku: 'LIC-MS130-24-3Y',
    reason: 'Renovación de licencias cloud Meraki (Co-Term / Subscription).',
  },
  // Ciberseguridad SaaS
  'UMBRELLA': {
    targetSku: 'UMB-SIG-ESS',
    reason: 'Cisco Umbrella Secure Internet Gateway (SIG) Essentials.',
  },
  'DUO': {
    targetSku: 'DUO-MFA',
    reason: 'Cisco Duo Multi-Factor Authentication (MFA).',
  },
  'ANYCONNECT': {
    targetSku: 'AC-PLS-P-3Y-S',
    reason: 'Cisco Secure Client / AnyConnect Plus Subscription.',
  },
  'SECURE CLIENT': {
    targetSku: 'AC-PLS-P-3Y-S',
    reason: 'Cisco Secure Client / AnyConnect Plus Subscription.',
  },
  // Teléfonos IP sin sufijo -K9
  'CP-8841': {
    targetSku: 'CP-8841-K9',
    reason: 'Teléfono IP Cisco 8841 normalizado a modelo oficial CP-8841-K9.',
  },
  'CP-8851': {
    targetSku: 'CP-8851-K9',
    reason: 'Teléfono IP Ejecutivo Cisco 8851 normalizado a CP-8851-K9.',
  },
  'CP-7841': {
    targetSku: 'CP-7841-K9',
    reason: 'Teléfono IP Cisco 7841 normalizado a CP-7841-K9.',
  },
  'DP-9841': {
    targetSku: 'DP-9841-K9',
    reason: 'Teléfono IP Cisco Desk Phone 9841 normalizado a DP-9841-K9.',
  },
  'DP-9851': {
    targetSku: 'DP-9851-K9',
    reason: 'Teléfono IP Ejecutivo Cisco Desk Phone 9851 normalizado a DP-9851-K9.',
  },
  // Nomenclatura cruzada C9200 (modular) escrito con uplinks fijos -4G / -4X de C9200L
  'C9200-24P-4G-E': {
    targetSku: 'C9200L-24P-4G-E',
    reason: 'Corrección coherente CCW: Los uplinks fijos 4x1G corresponden a C9200L-24P-4G-E (o C9200-24P-E modular con C9200-NM-4G).',
    alternatives: [
      {
        recommendedSku: 'C9200L-24P-4G-E',
        title: 'Catalyst 9200L-24P-4G-E (Uplinks Fijos 4x1G)',
        description: 'Switch 24P PoE+ (370W) con 4x1G SFP fijos y DNA Essentials.',
        type: 'direct_equivalent',
      },
      {
        recommendedSku: 'C9200-24P-E',
        title: 'Catalyst 9200-24P-E (Chasis Modular + C9200-NM-4X/4G)',
        description: 'Switch 24P PoE+ modular con ranura de uplink intercambiable.',
        type: 'catalyst_alternative',
      },
    ],
  },
  'C9200-24P-4X-E': {
    targetSku: 'C9200L-24P-4X-E',
    reason: 'Corrección coherente CCW: Los uplinks fijos 4x10G corresponden a C9200L-24P-4X-E (o C9200-24P-E modular con C9200-NM-4X).',
    alternatives: [
      {
        recommendedSku: 'C9200L-24P-4X-E',
        title: 'Catalyst 9200L-24P-4X-E (Uplinks Fijos 4x10G)',
        description: 'Switch 24P PoE+ (370W) con 4x10G SFP+ fijos y DNA Essentials.',
        type: 'direct_equivalent',
      },
      {
        recommendedSku: 'C9200-24P-E',
        title: 'Catalyst 9200-24P-E (Modular + C9200-NM-4X)',
        description: 'Switch 24P PoE+ modular con módulo C9200-NM-4X incluido.',
        type: 'catalyst_alternative',
      },
    ],
  },
  'C9200-48P-4G-E': {
    targetSku: 'C9200L-48P-4G-E',
    reason: 'Corrección coherente CCW: Los uplinks fijos 4x1G en 48P corresponden a C9200L-48P-4G-E (o C9200-48P-E modular).',
  },
  'C9200-48P-4X-E': {
    targetSku: 'C9200L-48P-4X-E',
    reason: 'Corrección coherente CCW: Los uplinks fijos 4x10G en 48P corresponden a C9200L-48P-4X-E (o C9200-48P-E modular).',
  },
  'C9200-48FP-4G-E': {
    targetSku: 'C9200L-48FP-4G-E',
    reason: 'Corrección coherente CCW: El modelo 48 puertas Full PoE 740W con 4x1G es C9200L-48FP-4G-E.',
  },
  'C9200-48FP-4X-E': {
    targetSku: 'C9200L-48FP-4X-E',
    reason: 'Corrección coherente CCW: El modelo 48 puertas Full PoE 740W con 4x10G es C9200L-48FP-4X-E.',
  },
  // SKUs incompletos de clientes sin sufijo de licencia o uplink
  'C9200-24P': {
    targetSku: 'C9200-24P-E',
    reason: 'SKU completado con licencia oficial Network Essentials: C9200-24P-E (incluye módulo C9200-NM-4X).',
  },
  'C9200-48P': {
    targetSku: 'C9200-48P-E',
    reason: 'SKU completado con licencia oficial Network Essentials: C9200-48P-E (incluye módulo C9200-NM-4X).',
  },
  'C9200-24T': {
    targetSku: 'C9200-24T-E',
    reason: 'SKU completado con licencia oficial Network Essentials: C9200-24T-E.',
  },
  'C9200-48T': {
    targetSku: 'C9200-48T-E',
    reason: 'SKU completado con licencia oficial Network Essentials: C9200-48T-E.',
  },
  'C9200L-24P': {
    targetSku: 'C9200L-24P-4G-E',
    reason: 'SKU incompleto normalizado a C9200L-24P-4G-E (disponible también en 10G: C9200L-24P-4X-E).',
  },
  'C9200L-48P': {
    targetSku: 'C9200L-48P-4G-E',
    reason: 'SKU incompleto normalizado a C9200L-48P-4G-E (disponible también en 10G: C9200L-48P-4X-E).',
  },
  'C9200L-48FP': {
    targetSku: 'C9200L-48FP-4G-E',
    reason: 'SKU incompleto normalizado a C9200L-48FP-4G-E (740W Full PoE+).',
  },
  'C9200L-24T': {
    targetSku: 'C9200L-24T-4G-E',
    reason: 'SKU incompleto normalizado a C9200L-24T-4G-E.',
  },
  'C9200L-48T': {
    targetSku: 'C9200L-48T-4G-E',
    reason: 'SKU incompleto normalizado a C9200L-48T-4G-E.',
  },
  // Resoluciones de SKUs específicos de familia C9300 y C9200 (sin sobreescribir la familia genérica)
  'C9300-48': {
    targetSku: 'C9300L-48P-4X-E',
    reason: 'SKU C9300-48 normalizado a Catalyst C9300L-48P-4X-E.',
  },
  'C9300-24': {
    targetSku: 'C9300L-24P-4X-E',
    reason: 'SKU C9300-24 normalizado a Catalyst C9300L-24P-4X-E.',
  },
  'C9300L-48': {
    targetSku: 'C9300L-48P-4X-E',
    reason: 'SKU C9300L-48 normalizado a Catalyst C9300L-48P-4X-E.',
  },
  'C9300L-24': {
    targetSku: 'C9300L-24P-4X-E',
    reason: 'SKU C9300L-24 normalizado a Catalyst C9300L-24P-4X-E.',
  },
  'C9300-48POE': {
    targetSku: 'C9300L-48P-4X-E',
    reason: 'Solicitud C9300 48 PoE resuelta a Catalyst C9300L-48P-4X-E.',
  },
  'C9300-24POE': {
    targetSku: 'C9300L-24P-4X-E',
    reason: 'Solicitud C9300 24 PoE resuelta a Catalyst C9300L-24P-4X-E.',
  },
  'C9300L-48POE': {
    targetSku: 'C9300L-48P-4X-E',
    reason: 'Solicitud C9300L 48 PoE resuelta a Catalyst C9300L-48P-4X-E.',
  },
  'C9300L-24POE': {
    targetSku: 'C9300L-24P-4X-E',
    reason: 'Solicitud C9300L 24 PoE resuelta a Catalyst C9300L-24P-4X-E.',
  },
  'C9200-48': {
    targetSku: 'C9200L-48P-4G-E',
    reason: 'SKU C9200-48 normalizado a Catalyst C9200L-48P-4G-E.',
  },
  'C9200-24': {
    targetSku: 'C9200L-24P-4G-E',
    reason: 'SKU C9200-24 normalizado a Catalyst C9200L-24P-4G-E.',
  },
  'C9300-24P': {
    targetSku: 'C9300-24P-E',
    reason: 'SKU incompleto normalizado a C9300-24P-E.',
  },
  'C9300-48P': {
    targetSku: 'C9300-48P-E',
    reason: 'SKU incompleto normalizado a C9300-48P-E.',
  },
  'C9300L-24P': {
    targetSku: 'C9300L-24P-4X-E',
    reason: 'SKU incompleto normalizado a C9300L-24P-4X-E.',
  },
  'C9300L-48P': {
    targetSku: 'C9300L-48P-4X-E',
    reason: 'SKU incompleto normalizado a C9300L-48P-4X-E.',
  },
  'C9300-24P-4X-E': {
    targetSku: 'C9300L-24P-4X-E',
    reason: 'Corrección coherente CCW: El modelo 9300 con uplinks fijos 4x10G es C9300L-24P-4X-E (o C9300-24P-E con C9300-NM-8X).',
  },
  'C9300-48P-4X-E': {
    targetSku: 'C9300L-48P-4X-E',
    reason: 'Corrección coherente CCW: El modelo 9300 con uplinks fijos 4x10G es C9300L-48P-4X-E (o C9300-48P-E con C9300-NM-8X).',
  },
  // Abreviaciones EOL frecuentes de clientes (sin prefijo WS-C)
  '2960X-24PS-L': {
    targetSku: 'C9200L-24P-4G-E',
    inferredEolSku: 'WS-C2960X-24PS-L',
    reason: 'Catalyst 2960-X (WS-C2960X-24PS-L) está en End-of-Life. Migrado coherentemente a Catalyst C9200L-24P-4G-E.',
  },
  'C2960X-24PS-L': {
    targetSku: 'C9200L-24P-4G-E',
    inferredEolSku: 'WS-C2960X-24PS-L',
    reason: 'Catalyst 2960-X (WS-C2960X-24PS-L) está en End-of-Life. Migrado coherentemente a Catalyst C9200L-24P-4G-E.',
  },
  '2960X-48FPS-L': {
    targetSku: 'C9200L-48FP-4G-E',
    inferredEolSku: 'WS-C2960X-48FPS-L',
    reason: 'Catalyst 2960-X (WS-C2960X-48FPS-L) está en End-of-Life. Migrado coherentemente a Catalyst C9200L-48FP-4G-E (740W).',
  },
  '2960X-48LPS-L': {
    targetSku: 'C9200L-48P-4G-E',
    inferredEolSku: 'WS-C2960X-48LPS-L',
    reason: 'Catalyst 2960-X (WS-C2960X-48LPS-L) está en End-of-Life. Migrado coherentemente a Catalyst C9200L-48P-4G-E (370W).',
  },
  '3850-24P': {
    targetSku: 'C9300-24P-E',
    inferredEolSku: 'WS-C3850-24P-S',
    reason: 'Catalyst 3850 24P está en End-of-Life. Migrado coherentemente a su reemplazo oficial C9300-24P-E.',
  },
  '3850-48P': {
    targetSku: 'C9300-48P-E',
    inferredEolSku: 'WS-C3850-48P-S',
    reason: 'Catalyst 3850 48P está en End-of-Life. Migrado coherentemente a su reemplazo oficial C9300-48P-E.',
  },
};

