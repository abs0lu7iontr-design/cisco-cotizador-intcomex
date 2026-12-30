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
