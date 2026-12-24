// ============================================================================
// CISCO AUTOMATED - MASTER PARTNER DIRECTORY, CREDIT SEMAPHORE & RELATED GROUPS
// Canonical Intcomex Chile XCL Master (67 unique partners deduplicated),
// credit limits (CLP), Cr Term prepayment flags, KAM/Inside & corporate clusters.
// ============================================================================

import { getSimilarityScore } from '../utils/fuzzyMatch';

export type PartnerCreditFlag =
  | 'ACTIVE'
  | 'CASH_ONLY'
  | 'PREPAY_RESTRICTED'
  | 'SOLO_DEBE'
  | 'UNPROVISIONED';

export type CreditSemaphoreLevel = 'green' | 'amber' | 'red' | 'neutral';

export interface MasterPartnerEntry {
  xclCode: string;
  resellerName: string;
  aliases?: string[];
  organization: string;
  kamId: string;
  crTermId: string;
  creditLimitClp: number | null;
  city: string;
  insideSales: string;
  kam: string;
  relatedGroup?: string;
  relatedGroupLabel?: string;
  branchLabel?: string;
  creditFlag: PartnerCreditFlag;
  creditNote?: string;
}

export interface CreditEvaluationResult {
  level: CreditSemaphoreLevel;
  partner: MasterPartnerEntry | null;
  title: string;
  detail: string;
  amountClp: number;
  creditLimitClp: number | null;
  utilizationPct: number | null;
  crTermId: string;
  requiresPrepay: boolean;
  exceedsLimit: boolean;
  hasRelatedAlternatives: boolean;
  alternativeMembers: MasterPartnerEntry[];
}

export const MASTER_PARTNER_SEED_TIMESTAMP = 1798000000000;

/**
 * 67 unique Intcomex Chile partners (deduplicated XCL002703 PRISA & XCL005000 DIMERC;
 * comments stripped cleanly into relatedGroup / aliases / creditFlag).
 */
export const MASTER_PARTNER_DIRECTORY: MasterPartnerEntry[] = [
  {
    xclCode: 'XCL000748',
    resellerName: 'I.I.A. LTDA',
    aliases: ['IIA LTDA', 'IIA'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 1500000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL006541',
    resellerName: 'SOCIEDAD COMERCIAL ALCA LIMITADA',
    aliases: ['ALCA', 'COMERCIAL ALCA'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 1000000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Cristian Astudillo',
    relatedGroup: 'ALCA',
    relatedGroupLabel: 'Grupo ALCA',
    branchLabel: 'ALCA Ltda.',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN16567',
    resellerName: 'SOCIEDAD COMERCIAL ALCAPLUS LIMITADA',
    aliases: ['ALCAPLUS', 'COMERCIAL ALCAPLUS'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N45',
    creditLimitClp: 600000001,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Cristian Astudillo',
    relatedGroup: 'ALCA',
    relatedGroupLabel: 'Grupo ALCA',
    branchLabel: 'ALCAPLUS Ltda.',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005996',
    resellerName: 'PC EXPRESS LTDA.',
    aliases: ['PC EXPRESS'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N45',
    creditLimitClp: 380000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN16976',
    resellerName: 'BOOKCOMPUTER COMERCIALIZADORA SPA',
    aliases: ['BOOKCOMPUTER', 'BOOK COMPUTER'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'XCASH',
    creditLimitClp: 55555555,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'CASH_ONLY',
    creditNote: 'Condición XCASH (Contado)',
  },
  {
    xclCode: 'XCL006096',
    resellerName: 'REPARACIONES BBCC LTDA.',
    aliases: ['REPARACIONES BBCC', 'BBCC'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'XCASH',
    creditLimitClp: 120000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'CASH_ONLY',
    creditNote: 'Condición XCASH (Contado)',
  },
  {
    xclCode: 'XCL002703',
    resellerName: 'PRISA S.A.',
    aliases: ['PRISA'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 1000000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005466',
    resellerName: 'SURTI VENTAS S.A.',
    aliases: ['SURTI VENTAS', 'SURTIVENTAS'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 75000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL006724',
    resellerName: 'PROVEEDORES INTEGRALES DEL SUR S.A.',
    aliases: ['PROVEEDORES INTEGRALES DEL SUR'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 50000000,
    city: 'CAUTIN',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005000',
    resellerName: 'DIMERC S.A.',
    aliases: ['DIMERC'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 500000000,
    city: 'SANTIAGO',
    insideSales: 'Camila Navarro',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL004316',
    resellerName: 'COMERCIAL ECHAVE TURRI LTDA',
    aliases: ['ECHAVE TURRI', 'COMERCIAL ECHAVE TURRI'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P60N3',
    creditLimitClp: 140000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL004477',
    resellerName: 'SILL LTDA.',
    aliases: ['SILL'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P60N3',
    creditLimitClp: 450000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN20933',
    resellerName: 'COMERCIALIZADORA SANTA CATALINA SPA',
    aliases: ['SANTA CATALINA'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'P45N3',
    creditLimitClp: 300000000,
    city: 'DIGUILLIN',
    insideSales: 'Johana Miranda',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL002183',
    resellerName: 'LECHNER S.A.',
    aliases: ['LECHNER'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 1500000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL003430',
    resellerName: 'PRODATA S.P.A.',
    aliases: ['PRODATA'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'P60N3',
    creditLimitClp: 400000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005858',
    resellerName: 'ENACOM CHILE',
    aliases: ['ENACOM'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 300000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL008577',
    resellerName: 'AREA PARTNER XOLUTIONS LTDA',
    aliases: ['AREA PARTNER XOLUTIONS', 'APX'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 250000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL000336',
    resellerName: 'TECHNOSYSTEMS CHILE SPA',
    aliases: ['TECHNOSYSTEMS'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 1500000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL009300',
    resellerName: 'ARTEC INVERSIONES LTDA',
    aliases: ['ARTEC INVERSIONES'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 250000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Cristian Astudillo',
    relatedGroup: 'ARTEC',
    relatedGroupLabel: 'Grupo ARTEC',
    branchLabel: 'ARTEC Inversiones',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL009709',
    resellerName: 'ARTEC SpA',
    aliases: ['ARTEC SPA'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'P45N3',
    creditLimitClp: 20000000,
    city: 'SANTIAGO',
    insideSales: 'Johana Miranda',
    kam: 'Cristian Astudillo',
    relatedGroup: 'ARTEC',
    relatedGroupLabel: 'Grupo ARTEC',
    branchLabel: 'ARTEC SpA',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL001124',
    resellerName: 'COMP INTEGRAL S.A.',
    aliases: ['COMP INTEGRAL', 'COMPUTACION INTEGRAL'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 800000000,
    city: 'VALPARAISO',
    insideSales: 'Johana Miranda',
    kam: 'Nicolas Sanchez',
    relatedGroup: 'COMP_INTEGRAL',
    relatedGroupLabel: 'Grupo COMP INTEGRAL',
    branchLabel: 'Comp Integral S.A.',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL008135',
    resellerName: 'CINTEGRAL SISTEMAS S.A.',
    aliases: ['CINTEGRAL', 'CINTEGRAL SISTEMAS'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'P45N3',
    creditLimitClp: 150000000,
    city: 'VALPARAISO',
    insideSales: 'Johana Miranda',
    kam: 'Nicolas Sanchez',
    relatedGroup: 'COMP_INTEGRAL',
    relatedGroupLabel: 'Grupo COMP INTEGRAL',
    branchLabel: 'Cintegral Sistemas',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL000966',
    resellerName: 'GLOBAL S.A.',
    aliases: ['GLOBAL'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 450000000,
    city: 'VALPARAISO',
    insideSales: 'Johana Miranda',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005123',
    resellerName: 'STUEDEMANN S.A.',
    aliases: ['STUEDEMANN'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N60',
    creditLimitClp: 250000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN23852',
    resellerName: 'LATAMLITE SPA',
    aliases: ['LATAMLITE'],
    organization: 'Standard',
    kamId: 'V1CL',
    crTermId: 'X',
    creditLimitClp: null,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    creditFlag: 'CASH_ONLY',
    creditNote: 'Condición X (Contado / Sin cupo de crédito)',
  },
  {
    xclCode: 'XCLN17633',
    resellerName: 'DREAMTEC',
    aliases: ['DREAMTEC SPA', 'DREAMTEC (SOLO DEBE)'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P45N3',
    creditLimitClp: null,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    creditFlag: 'SOLO_DEBE',
    creditNote: 'Marcada "(solo debe)" en maestro Intcomex — confirmar pago previo',
  },
  {
    xclCode: 'XCL007257',
    resellerName: 'COMERCIALIZADORA TECNOWORLD CHILE LIMITADA',
    aliases: ['TECNOWORLD', 'TECNOWORLD CHILE'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P45N3',
    creditLimitClp: 120000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL001254',
    resellerName: 'SICOT LTDA',
    aliases: ['SICOT'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N45',
    creditLimitClp: 150000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    relatedGroup: 'SICOT',
    relatedGroupLabel: 'Grupo SICOT',
    branchLabel: 'SICOT Ltda.',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL008383',
    resellerName: 'NUOVO INTERACTIVO SPA',
    aliases: ['NUOVO INTERACTIVO'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N45',
    creditLimitClp: 100000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    relatedGroup: 'SICOT',
    relatedGroupLabel: 'Grupo SICOT',
    branchLabel: 'Nuovo Interactivo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL011537',
    resellerName: 'COM. DE HARDWARE Y SOFTWARE RECURSOS DIGITAL',
    aliases: ['RECURSOS DIGITAL', 'COM DE HARDWARE Y SOFTWARE RECURSOS DIGITAL'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N45',
    creditLimitClp: 35000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    relatedGroup: 'SICOT',
    relatedGroupLabel: 'Grupo SICOT',
    branchLabel: 'Recursos Digital',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL008745',
    resellerName: 'SERVICIOS INTEGRALES DE APLICACIONES TECNOLOGICAS LTDA',
    aliases: ['SINATEX', 'SINATEX LTDA', 'APLICACIONES TECNOLOGICAS'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N45',
    creditLimitClp: 180000000,
    city: 'CONCEPCION',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    relatedGroup: 'SINATEX',
    relatedGroupLabel: 'Grupo SINATEX',
    branchLabel: 'SINATEX Matriz',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN15127',
    resellerName: 'COMERCIAL GOFFICE SPA',
    aliases: ['GOFFICE', 'COMERCIAL GOFFICE'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'XP30',
    creditLimitClp: 5000000,
    city: 'CONCEPCION',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    relatedGroup: 'SINATEX',
    relatedGroupLabel: 'Grupo SINATEX',
    branchLabel: 'Goffice SpA',
    creditFlag: 'PREPAY_RESTRICTED',
    creditNote: 'Condición XP30 con cupo acotado ($5M CLP)',
  },
  {
    xclCode: 'XCL005020',
    resellerName: 'SIGLO XXI LTDA.',
    aliases: ['SIGLO XXI'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 350000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL000026',
    resellerName: 'INFO WORLD S.A.',
    aliases: ['INFO WORLD', 'INFOWORLD'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N45',
    creditLimitClp: 300000001,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL001855',
    resellerName: 'OASIS T.A. LTDA.',
    aliases: ['OASIS', 'OASIS TA'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N45',
    creditLimitClp: 120000000,
    city: 'VALPARAISO',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL003236',
    resellerName: 'COMENTA COMP.',
    aliases: ['COMENTA', 'COMENTA COMP'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 350000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL007972',
    resellerName: 'SERVICIOS INTEGRALES SELLE.COM LIMITADA',
    aliases: ['SELLE.COM', 'SELLECOM', 'SELLE'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'P60N3',
    creditLimitClp: 300000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL007368',
    resellerName: 'INFOSTORE LIMITADA',
    aliases: ['INFOSTORE'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 500000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN14370',
    resellerName: 'SOCIEDAD COMERCIAL SOLUTE LIMITADA',
    aliases: ['SOLUTE', 'COMERCIAL SOLUTE'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P45N3',
    creditLimitClp: 130000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN13882',
    resellerName: 'OPCIONES SA SISTEMAS DE INFORMACION',
    aliases: ['OPCIONES SANTIAGO', 'OPCIONES SA', 'OPCIONES'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 50000000,
    city: 'SANTIAGO',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    relatedGroup: 'OPCIONES',
    relatedGroupLabel: 'Grupo OPCIONES (Sucursales)',
    branchLabel: 'Santiago',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL002164',
    resellerName: 'OPCIONES P MONTT',
    aliases: ['OPCIONES PUERTO MONTT'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 1500000000,
    city: 'LLANQUIHUE',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    relatedGroup: 'OPCIONES',
    relatedGroupLabel: 'Grupo OPCIONES (Sucursales)',
    branchLabel: 'Puerto Montt',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005387',
    resellerName: 'OPCIONES TEMUCO',
    aliases: ['OPCIONES CAUTIN'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 150000000,
    city: 'CAUTIN',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    relatedGroup: 'OPCIONES',
    relatedGroupLabel: 'Grupo OPCIONES (Sucursales)',
    branchLabel: 'Temuco',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005388',
    resellerName: 'OPCIONES CONCEP.',
    aliases: ['OPCIONES CONCEPCION'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 3200000000,
    city: 'CONCEPCION',
    insideSales: 'Leyla Muñoz',
    kam: 'Cristian Astudillo',
    relatedGroup: 'OPCIONES',
    relatedGroupLabel: 'Grupo OPCIONES (Sucursales)',
    branchLabel: 'Concepción',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL000535',
    resellerName: 'R Y C SERVICIOS',
    aliases: ['RYC SERVICIOS', 'R Y C', 'RYC'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 1500000000,
    city: 'SANTIAGO',
    insideSales: 'Matias Aranguiz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL007543',
    resellerName: 'ATEM INTEGRACION TECNOLOGICA LIMITADA',
    aliases: ['ATEM', 'ATEM INTEGRACION'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 200000000,
    city: 'SANTIAGO',
    insideSales: 'Matias Aranguiz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN23141',
    resellerName: 'CHIPSET INGENIERIA Y SERVICIOS LTDA',
    aliases: ['CHIPSET', 'CHIPSET INGENIERIA'],
    organization: 'Breadth',
    kamId: '',
    crTermId: 'N60',
    creditLimitClp: 150000000,
    city: 'SANTIAGO',
    insideSales: 'Matias Aranguiz',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN21403',
    resellerName: 'LINCORP SPA',
    aliases: ['LINCORP'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'CP45',
    creditLimitClp: 120000000,
    city: 'SANTIAGO',
    insideSales: 'Matias Aranguiz',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL004060',
    resellerName: 'TELENET LTDA.',
    aliases: ['TELENET'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'P45N3',
    creditLimitClp: 150000000,
    city: 'SANTIAGO',
    insideSales: 'Matias Aranguiz',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL000421',
    resellerName: 'BUSINESS INFORMATION PROCESSING S.A.',
    aliases: ['BIP', 'BUSINESS INFORMATION PROCESSING'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'N60',
    creditLimitClp: 700000000,
    city: 'SANTIAGO',
    insideSales: 'Matias Aranguiz',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN13712',
    resellerName: 'VIREC SPA',
    aliases: ['VIREC'],
    organization: 'Top Volume',
    kamId: 'V3CL',
    crTermId: 'P60N3',
    creditLimitClp: 140000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL001483',
    resellerName: 'RICARDO RODRIGUEZ',
    aliases: ['RRODRIGUEZ'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'P75N3',
    creditLimitClp: 500000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL006087',
    resellerName: 'COMERCIALIZADORA SP DIGITAL SPA.',
    aliases: ['SP DIGITAL', 'SPDIGITAL'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P60N3',
    creditLimitClp: 1500000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL009947',
    resellerName: 'BLUETEC SPA',
    aliases: ['BLUETEC'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P45N3',
    creditLimitClp: 30000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    relatedGroup: 'SUMATEC',
    relatedGroupLabel: 'Grupo SUMATEC',
    branchLabel: 'Bluetec SpA',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005273',
    resellerName: 'SUMATEC LTDA.',
    aliases: ['SUMATEC'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N60',
    creditLimitClp: 200000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    relatedGroup: 'SUMATEC',
    relatedGroupLabel: 'Grupo SUMATEC',
    branchLabel: 'Sumatec Ltda.',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL005850',
    resellerName: 'MUNDOTEC LIMITADA',
    aliases: ['MUNDOTEC'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N45',
    creditLimitClp: 250000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL000718',
    resellerName: 'WEI CHILE S.A.',
    aliases: ['WEI', 'WEI CHILE'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N60',
    creditLimitClp: 150000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL002558',
    resellerName: 'DIGIPLOT LTDA.',
    aliases: ['DIGIPLOT'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'N60',
    creditLimitClp: 320000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL004534',
    resellerName: 'COMPUTACION CONSTANZA SOFIA LTDA',
    aliases: ['CONSTANZA SOFIA', 'COMPUTACION CONSTANZA SOFIA'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P60N3',
    creditLimitClp: 75000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL006205',
    resellerName: 'WINPY SPA',
    aliases: ['WINPY'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P60N3',
    creditLimitClp: 800000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Nicolas Sanchez',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL010291',
    resellerName: 'COMERCIALIZADORA TODOTABLET SpA',
    aliases: ['TODOTABLET', 'COMERCIALIZADORA TODOTABLET'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 200000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Cristian Astudillo',
    relatedGroup: 'TODOCLICK',
    relatedGroupLabel: 'Grupo TODOCLICK',
    branchLabel: 'TodoTablet SpA',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN14469',
    resellerName: 'COMERCIALIZADORA TODOCLICK SPA',
    aliases: ['TODOCLICK', 'COMERCIALIZADORA TODOCLICK'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 600000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Cristian Astudillo',
    relatedGroup: 'TODOCLICK',
    relatedGroupLabel: 'Grupo TODOCLICK',
    branchLabel: 'TodoClick SpA',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN23518',
    resellerName: 'MAPUE SPA',
    aliases: ['MAPUE'],
    organization: 'Top Volume',
    kamId: '',
    crTermId: '',
    creditLimitClp: null,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Cristian Astudillo',
    relatedGroup: 'TODOCLICK',
    relatedGroupLabel: 'Grupo TODOCLICK',
    branchLabel: 'Mapue SpA',
    creditFlag: 'UNPROVISIONED',
    creditNote: 'Sin plazo ni cupo informado en maestro; revisar respaldo en Grupo TODOCLICK',
  },
  {
    xclCode: 'XCLN15213',
    resellerName: 'MKL SPA',
    aliases: ['MKL'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N45',
    creditLimitClp: 150000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Cristian Astudillo',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL008382',
    resellerName: 'INTEGRACION DE SOLUCIONES LIMITADA',
    aliases: ['INTEGRACION DE SOLUCIONES'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 210000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN21687',
    resellerName: 'COMPRA AGIL SPA',
    aliases: ['COMPRA AGIL', 'COMPRAGIL'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'N60',
    creditLimitClp: 60000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCL010261',
    resellerName: 'COMERCIALIZADORA GABRIEL EDUARDO ZAVALA VILLEGAS E.I.R.L.',
    aliases: ['GABRIEL ZAVALA', 'GABRIEL EDUARDO ZAVALA', 'ZAVALA VILLEGAS'],
    organization: 'Top Volume',
    kamId: 'V2CL',
    crTermId: 'CP30',
    creditLimitClp: 150000000,
    city: 'SANTIAGO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
  {
    xclCode: 'XCLN18213',
    resellerName: 'JASALTEC SPA',
    aliases: ['JASALTEC'],
    organization: 'Top Volume',
    kamId: 'V1CL',
    crTermId: 'P45N3',
    creditLimitClp: 160000000,
    city: 'CHACABUCO',
    insideSales: 'Romina Morales',
    kam: 'Macarena Lara',
    creditFlag: 'ACTIVE',
  },
];

const MASTER_BY_XCL = new Map<string, MasterPartnerEntry>(
  MASTER_PARTNER_DIRECTORY.map((p) => [p.xclCode.trim().toUpperCase(), p])
);

const GROUPS_MAP = new Map<string, MasterPartnerEntry[]>();
for (const entry of MASTER_PARTNER_DIRECTORY) {
  if (!entry.relatedGroup) continue;
  const current = GROUPS_MAP.get(entry.relatedGroup) || [];
  current.push(entry);
  GROUPS_MAP.set(entry.relatedGroup, current);
}
for (const [groupKey, members] of GROUPS_MAP.entries()) {
  GROUPS_MAP.set(
    groupKey,
    [...members].sort((a, b) => (b.creditLimitClp ?? -1) - (a.creditLimitClp ?? -1))
  );
}

/** Normalizes a business name stripping accents, punctuation and legal suffixes for reliable lookup. */
export function normalizePartnerLookupKey(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(S\.?A\.?|LTDA\.?|LIMITADA|SPA|E\.?I\.?R\.?L\.?|SOCIEDAD|COMERCIAL|COMERCIALIZADORA|CHILE)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeExactText(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatClpCurrency(amountClp?: number | null): string {
  if (amountClp === null || amountClp === undefined || !Number.isFinite(amountClp)) {
    return 'Sin cupo';
  }
  return `$${Math.round(amountClp).toLocaleString('es-CL')} CLP`;
}

export function getMasterPartnerByXcl(xclCode?: string | null): MasterPartnerEntry | null {
  if (!xclCode) return null;
  return MASTER_BY_XCL.get(xclCode.trim().toUpperCase()) || null;
}

export function getRelatedGroupMembers(
  partnerOrGroup?: MasterPartnerEntry | string | null
): MasterPartnerEntry[] {
  if (!partnerOrGroup) return [];
  const groupKey =
    typeof partnerOrGroup === 'string'
      ? partnerOrGroup.trim().toUpperCase()
      : partnerOrGroup.relatedGroup || '';
  if (!groupKey) return [];
  return [...(GROUPS_MAP.get(groupKey) || [])];
}

/**
 * Resolves a MasterPartnerEntry using XCL code first, then exact name/alias,
 * then normalized corporate stem and fuzzy matching.
 */
export function resolveMasterPartner(
  nameOrQuery?: string | null,
  preferredXcl?: string | null
): MasterPartnerEntry | null {
  const byPreferredXcl = getMasterPartnerByXcl(preferredXcl);
  if (byPreferredXcl) return byPreferredXcl;

  const cleanInput = (nameOrQuery || '').trim();
  if (!cleanInput) return null;

  const byDirectXcl = getMasterPartnerByXcl(cleanInput);
  if (byDirectXcl) return byDirectXcl;

  const exactUpper = normalizeExactText(cleanInput);
  for (const entry of MASTER_PARTNER_DIRECTORY) {
    if (normalizeExactText(entry.resellerName) === exactUpper) return entry;
    if (entry.aliases?.some((al) => normalizeExactText(al) === exactUpper)) return entry;
  }

  const strippedInput = normalizePartnerLookupKey(cleanInput);
  if (!strippedInput || strippedInput.length < 2) return null;

  for (const entry of MASTER_PARTNER_DIRECTORY) {
    const core = normalizePartnerLookupKey(entry.resellerName);
    if (core && core === strippedInput) return entry;
    if (entry.aliases?.some((al) => normalizePartnerLookupKey(al) === strippedInput)) {
      return entry;
    }
  }

  // Containment check when query includes a full alias token (e.g. "SINATEX CHILE" -> XCL008745)
  let bestCandidate: MasterPartnerEntry | null = null;
  let bestScore = 0;

  for (const entry of MASTER_PARTNER_DIRECTORY) {
    const candidates = [entry.resellerName, ...(entry.aliases || [])];
    for (const candidate of candidates) {
      const score = getSimilarityScore(cleanInput, candidate);
      const normCandidate = normalizePartnerLookupKey(candidate);
      const tokenBonus =
        normCandidate.length >= 4 &&
        (strippedInput.includes(normCandidate) || normCandidate.includes(strippedInput))
          ? Math.max(score, 88)
          : score;
      if (tokenBonus > bestScore) {
        bestScore = tokenBonus;
        bestCandidate = entry;
      }
    }
  }

  return bestScore >= 82 ? bestCandidate : null;
}

/**
 * Evaluates a quote amount (USD) against the partner's Intcomex CLP credit limit,
 * Cr Term prepayment status, and related corporate alternatives.
 */
export function evaluatePartnerCreditStatus(
  partner: MasterPartnerEntry | null,
  quoteAmountUsd: number,
  usdToClpRate: number
): CreditEvaluationResult {
  const safeUsd = Number.isFinite(quoteAmountUsd) && quoteAmountUsd > 0 ? quoteAmountUsd : 0;
  const safeRate = Number.isFinite(usdToClpRate) && usdToClpRate > 0 ? usdToClpRate : 981.61;
  const amountClp = Math.round(safeUsd * safeRate);

  if (!partner) {
    return {
      level: 'neutral',
      partner: null,
      title: 'Partner fuera del maestro XCL',
      detail:
        'Sin coincidencia exacta en el catálogo maestro de crédito Intcomex. Puedes buscar o seleccionar un partner manualmente.',
      amountClp,
      creditLimitClp: null,
      utilizationPct: null,
      crTermId: '',
      requiresPrepay: false,
      exceedsLimit: false,
      hasRelatedAlternatives: false,
      alternativeMembers: [],
    };
  }

  const limitClp = partner.creditLimitClp;
  const utilizationPct =
    limitClp !== null && limitClp > 0 && amountClp > 0
      ? Math.round((amountClp / limitClp) * 1000) / 10
      : limitClp !== null && limitClp > 0
        ? 0
        : null;
  const exceedsLimit = limitClp !== null && limitClp > 0 && amountClp > limitClp;

  const groupMembers = getRelatedGroupMembers(partner);
  const alternativeMembers = groupMembers.filter(
    (m) =>
      m.xclCode !== partner.xclCode &&
      m.creditFlag === 'ACTIVE' &&
      m.creditLimitClp !== null &&
      m.creditLimitClp >= amountClp
  );

  if (partner.creditFlag === 'SOLO_DEBE') {
    return {
      level: 'red',
      partner,
      title: `Bloqueo Preventivo: Solo Debe (${partner.crTermId || 'P45N3'})`,
      detail:
        'Cuenta registrada "(solo debe)" y sin cupo disponible en maestro Intcomex. Confirmar pago previo o prepago antes de cursar OC a Cisco.',
      amountClp,
      creditLimitClp: limitClp,
      utilizationPct: null,
      crTermId: partner.crTermId,
      requiresPrepay: true,
      exceedsLimit: true,
      hasRelatedAlternatives: alternativeMembers.length > 0,
      alternativeMembers,
    };
  }

  if (partner.creditFlag === 'CASH_ONLY') {
    const overRef = limitClp !== null && limitClp > 0 && amountClp > limitClp;
    return {
      level: 'red',
      partner,
      title: `Condición Contado / Prepago Obligatorio (${partner.crTermId})`,
      detail: overRef
        ? `Término ${partner.crTermId} (Contado) y monto ${formatClpCurrency(amountClp)} supera referencia ${formatClpCurrency(limitClp)}. Exigir abono/prepago antes de emitir OC.`
        : `Término ${partner.crTermId} (Contado / Cash). Confirmar prepago o abono antes de cursar orden hacia Cisco.`,
      amountClp,
      creditLimitClp: limitClp,
      utilizationPct,
      crTermId: partner.crTermId,
      requiresPrepay: true,
      exceedsLimit: overRef || limitClp === null,
      hasRelatedAlternatives: alternativeMembers.length > 0,
      alternativeMembers,
    };
  }

  if (exceedsLimit) {
    return {
      level: 'red',
      partner,
      title: `Excede Límite de Crédito (${utilizationPct?.toFixed(1)}% del cupo)`,
      detail: `Cotización ${formatClpCurrency(amountClp)} supera el cupo de ${formatClpCurrency(limitClp)} (${partner.crTermId}). Requiere evaluación financiera, prepago o cursar por sociedad relacionada.`,
      amountClp,
      creditLimitClp: limitClp,
      utilizationPct,
      crTermId: partner.crTermId,
      requiresPrepay: true,
      exceedsLimit: true,
      hasRelatedAlternatives: alternativeMembers.length > 0,
      alternativeMembers,
    };
  }

  if (partner.creditFlag === 'PREPAY_RESTRICTED') {
    return {
      level: 'amber',
      partner,
      title: `Condición Especial ${partner.crTermId} · Cupo ${formatClpCurrency(limitClp)}`,
      detail:
        alternativeMembers.length > 0
          ? `Término restringido ${partner.crTermId} (${utilizationPct ?? 0}% de uso). Considera respaldo en ${alternativeMembers[0].resellerName} (${formatClpCurrency(alternativeMembers[0].creditLimitClp)}).`
          : `Término restringido ${partner.crTermId}. Confirmar condiciones con Crédito y Cobranza antes de cursar OC.`,
      amountClp,
      creditLimitClp: limitClp,
      utilizationPct,
      crTermId: partner.crTermId,
      requiresPrepay: true,
      exceedsLimit: false,
      hasRelatedAlternatives: alternativeMembers.length > 0,
      alternativeMembers,
    };
  }

  if (partner.creditFlag === 'UNPROVISIONED' || limitClp === null) {
    return {
      level: 'amber',
      partner,
      title: 'Sin Cupo ni Plazo Definido en Maestro',
      detail:
        alternativeMembers.length > 0
          ? `Sin línea aprobada en maestro (${partner.relatedGroupLabel || 'grupo'}). Evaluar operación vía ${alternativeMembers[0].resellerName} (${formatClpCurrency(alternativeMembers[0].creditLimitClp)}).`
          : 'Sin cupo ni término crediticio informado en el maestro Intcomex. Validar con Finanzas antes de aceptar OC.',
      amountClp,
      creditLimitClp: null,
      utilizationPct: null,
      crTermId: partner.crTermId || 'N/D',
      requiresPrepay: true,
      exceedsLimit: false,
      hasRelatedAlternatives: alternativeMembers.length > 0,
      alternativeMembers,
    };
  }

  if (utilizationPct !== null && utilizationPct >= 80) {
    return {
      level: 'amber',
      partner,
      title: `Uso Elevado de Cupo (${utilizationPct.toFixed(1)}% · ${partner.crTermId})`,
      detail: `Operación por ${formatClpCurrency(amountClp)} consume ${utilizationPct.toFixed(1)}% del cupo (${formatClpCurrency(limitClp)}). Verificar saldo libre o facturación parcial.`,
      amountClp,
      creditLimitClp: limitClp,
      utilizationPct,
      crTermId: partner.crTermId,
      requiresPrepay: false,
      exceedsLimit: false,
      hasRelatedAlternatives: alternativeMembers.length > 0,
      alternativeMembers,
    };
  }

  return {
    level: 'green',
    partner,
    title: `Línea Habilitada · Cupo ${formatClpCurrency(limitClp)} (${partner.crTermId})`,
    detail:
      amountClp > 0 && utilizationPct !== null
        ? `Cotización ${formatClpCurrency(amountClp)} representa ${utilizationPct.toFixed(1)}% del cupo aprobado.`
        : `Plazo ${partner.crTermId} activo · KAM ${partner.kam} · Inside ${partner.insideSales}.`,
    amountClp,
    creditLimitClp: limitClp,
    utilizationPct,
    crTermId: partner.crTermId,
    requiresPrepay: false,
    exceedsLimit: false,
    hasRelatedAlternatives: alternativeMembers.length > 0,
    alternativeMembers,
  };
}

/**
 * Generates baseline PartnerRecord seeds for matching inside usePartnerDatabase hook
 * (including official aliases so DSV fuzzy match resolves SINATEX, SICOT, OPCIONES, etc.).
 */
export function getMasterPartnerSeedRecords(): Array<{
  resellerName: string;
  xclCode: string;
  updatedAt: number;
}> {
  const seeds: Array<{ resellerName: string; xclCode: string; updatedAt: number }> = [];
  for (const entry of MASTER_PARTNER_DIRECTORY) {
    seeds.push({
      resellerName: entry.resellerName,
      xclCode: entry.xclCode,
      updatedAt: MASTER_PARTNER_SEED_TIMESTAMP,
    });
    if (entry.aliases) {
      for (const alias of entry.aliases) {
        if (alias.trim().length >= 3) {
          seeds.push({
            resellerName: alias.trim(),
            xclCode: entry.xclCode,
            updatedAt: MASTER_PARTNER_SEED_TIMESTAMP,
          });
        }
      }
    }
  }
  return seeds;
}
