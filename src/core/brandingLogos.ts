// Official High-Performance Branding Assets for Cisco Automated v2.24.0
// Uses lightweight asset paths to ensure instant zero-latency page loading

export const CISCO_AUTOMATED_SEAL_DATA_URI = './cisco-seal.png';
export const CISCO_AUTOMATED_SEAL_BASE64 = '';
export const INTCOMEX_LOGO_DATA_URI = './intcomex-logo.png';
export const CISCO_LOGO_DATA_URI = './icon-192.svg';
export const CISCO_HALLOWEEN_ANIMATED_LOGO_DATA_URI = './logo-halloween-animado.gif';
export const CISCO_SUMMER_LOGO_DATA_URI = CISCO_AUTOMATED_SEAL_DATA_URI;
export const CISCO_AUTOMATED_ANIMATED_LOGO_DATA_URI = CISCO_HALLOWEEN_ANIMATED_LOGO_DATA_URI;

export type SeasonalThemeId = 'default' | 'summer' | 'christmas' | 'halloween';

export type SummerContinentId =
  | 'america'
  | 'europe'
  | 'asia'
  | 'africa'
  | 'oceania'
  | 'antarctica';

export const SUMMER_CONTINENT_IDS: readonly SummerContinentId[] = [
  'america',
  'europe',
  'asia',
  'africa',
  'oceania',
  'antarctica',
] as const;

export interface SummerContinentMeta {
  id: SummerContinentId;
  name: string;
  regionLabel: string;
  badgeLabel: string;
}

export const SUMMER_CONTINENT_CATALOG: Record<SummerContinentId, SummerContinentMeta> = {
  america: {
    id: 'america',
    name: 'América',
    regionLabel: 'Caribe & Pacífico',
    badgeLabel: 'Verano en América • Caribe & Pacífico',
  },
  europe: {
    id: 'europe',
    name: 'Europa',
    regionLabel: 'Costa Mediterránea',
    badgeLabel: 'Verano en Europa • Mediterráneo',
  },
  asia: {
    id: 'asia',
    name: 'Asia',
    regionLabel: 'Sol Naciente & Índico',
    badgeLabel: 'Verano en Asia • Sol Naciente',
  },
  africa: {
    id: 'africa',
    name: 'África',
    regionLabel: 'Sabana Dorada',
    badgeLabel: 'Verano en África • Sabana Dorada',
  },
  oceania: {
    id: 'oceania',
    name: 'Oceanía',
    regionLabel: 'Gran Barrera & Polinesia',
    badgeLabel: 'Verano en Oceanía • Gran Barrera',
  },
  antarctica: {
    id: 'antarctica',
    name: 'Antártida',
    regionLabel: 'Sol de Medianoche',
    badgeLabel: 'Verano Austral • Antártida',
  },
};

const LAST_SUMMER_CONTINENT_STORAGE_KEY = 'cisco_login_last_summer_continent_v1';

function parseContinentParam(raw: string | null): SummerContinentId | null {
  if (!raw) return null;
  const clean = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (clean === 'america' || clean === 'latam' || clean === 'caribe' || clean === 'chile') return 'america';
  if (clean === 'europa' || clean === 'europe' || clean === 'mediterraneo') return 'europe';
  if (clean === 'asia' || clean === 'japon' || clean === 'oriente') return 'asia';
  if (clean === 'africa' || clean === 'sabana' || clean === 'safari') return 'africa';
  if (clean === 'oceania' || clean === 'polinesia' || clean === 'australia') return 'oceania';
  if (clean === 'antartida' || clean === 'antarctica' || clean === 'austral' || clean === 'polar') return 'antarctica';
  return null;
}

function secureRandomIndex(length: number): number {
  if (length <= 1) return 0;
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] % length;
    }
  } catch {}
  return Math.floor(Math.random() * length);
}

/**
 * Elige un continente de verano al azar en cada carga de página.
 * Evita repetir inmediatamente el mismo continente de la carga anterior cuando es posible
 * y soporta override opcional por URL (?continent=america|europa|asia|africa|oceania|antartida).
 */
export function resolveSummerContinentOnLoad(): SummerContinentId {
  try {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const forced = parseContinentParam(params.get('continent') || params.get('continente'));
      if (forced) return forced;
    }
  } catch {}

  let previous: SummerContinentId | null = null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const saved = sessionStorage.getItem(LAST_SUMMER_CONTINENT_STORAGE_KEY);
      if (saved && (SUMMER_CONTINENT_IDS as readonly string[]).includes(saved)) {
        previous = saved as SummerContinentId;
      }
    }
  } catch {}

  const pool = previous
    ? SUMMER_CONTINENT_IDS.filter((id) => id !== previous)
    : SUMMER_CONTINENT_IDS;
  const picked = pool[secureRandomIndex(pool.length)] || 'america';

  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(LAST_SUMMER_CONTINENT_STORAGE_KEY, picked);
    }
  } catch {}

  return picked;
}

export function getNextSummerContinent(current: SummerContinentId): SummerContinentId {
  const idx = SUMMER_CONTINENT_IDS.indexOf(current);
  const next = SUMMER_CONTINENT_IDS[(idx + 1) % SUMMER_CONTINENT_IDS.length] || 'america';
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(LAST_SUMMER_CONTINENT_STORAGE_KEY, next);
    }
  } catch {}
  return next;
}

/**
 * Resuelve la temporada visual activa (soporta ?theme=verano|summer|navidad|christmas|halloween|default o fecha automática).
 */
export function getSeasonalTheme(): SeasonalThemeId {
  try {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const forced = (params.get('theme') || params.get('logo') || '').toLowerCase();
      if (forced === 'verano' || forced === 'summer' || forced === 'veraniego' || forced === 'sol') {
        return 'summer';
      }
      if (forced === 'navidad' || forced === 'christmas' || forced === 'navideño') {
        return 'christmas';
      }
      if (forced === 'halloween') {
        return 'halloween';
      }
      if (forced === 'default' || forced === 'clasico' || forced === 'corporativo') {
        return 'default';
      }
    }
  } catch {}

  const now = new Date();
  const month = now.getMonth(); // 0 = Enero ... 11 = Diciembre
  const day = now.getDate();

  // Calendario estacional Chile (Hemisferio Sur):
  // - Octubre (mes 9): Halloween
  // - 1 al 26 de diciembre: Navidad
  // - 27 de diciembre al último día de febrero (meses 11 >=27, 0 y 1): Verano
  // - Resto del año: Sello corporativo oficial Cisco Automated
  if (month === 9) {
    return 'halloween';
  }
  if (month === 11 && day <= 26) {
    return 'christmas';
  }
  if ((month === 11 && day >= 27) || month === 0 || month === 1) {
    return 'summer';
  }

  return 'default';
}

export function getSeasonalLoginLogo(): string {
  const theme = getSeasonalTheme();
  if (theme === 'summer') {
    return CISCO_SUMMER_LOGO_DATA_URI;
  }
  if (theme === 'christmas') {
    return './logo-navidad-nieve.gif';
  }
  if (theme === 'halloween') {
    return './logo-halloween-animado.gif';
  }
  return CISCO_AUTOMATED_SEAL_DATA_URI;
}
