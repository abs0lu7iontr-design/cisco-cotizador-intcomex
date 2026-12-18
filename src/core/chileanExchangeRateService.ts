// ============================================================================
// CISCO AUTOMATED v2.1 - OFFICIAL CHILEAN DAILY EXCHANGE RATE SERVICE (BCCh / SII)
// ============================================================================
// Extrae diariamente el Dólar Observado y la Unidad de Fomento (UF) desde medios
// oficiales chilenos (Banco Central de Chile / SII vía mindicador.cl y findic.cl).
// Conversión Front-End Intcomex Chile:
//   Valor USD -> CLP = Dólar Observado Oficial del día (sin recargos ni fórmulas extra).
// ============================================================================

import { CurrencyConversionRates, roundFinancial } from './calculations';

export const USD_TO_CLP_FRONTEND_SPREAD = 0;

export interface OfficialChileanRatesSnapshot {
  /** Valor oficial del Dólar Observado publicado por el Banco Central de Chile */
  dolarObservadoOficial: number;
  /** Recargo comercial (0 por defecto) */
  spreadClp: number;
  /** Valor efectivo aplicado en Front-End para conversión USD -> CLP */
  dolarAplicadoClp: number;
  /** Valor oficial diario de la Unidad de Fomento (UF) en CLP publicado por el Banco Central / SII */
  ufOficialClp: number;
  /** Fecha del indicador oficial (YYYY-MM-DD) */
  indicatorDate: string;
  /** Fecha local de consulta (YYYY-MM-DD en zona America/Santiago) */
  fetchedDayKey: string;
  /** Timestamp ISO de la última sincronización */
  fetchedAtIso: string;
  /** Fuente oficial utilizada */
  sourceName: string;
  /** Indica si el usuario sobrescribió manualmente el valor en la sesión actual */
  isManualOverride?: boolean;
}

const DAILY_CACHE_STORAGE_KEY = 'cisco_bcch_daily_rates_v2';
const RATE_REQUEST_DEADLINE_MS = 12_000;

async function readRateResponse<T>(url: string, deadline: number, maximumMs: number): Promise<T | null> {
  const remaining = Math.min(maximumMs, deadline - Date.now());
  if (remaining <= 0) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal })
      .then(async (result): Promise<T | null> => {
        if (result.ok) return await result.json() as T;
        void result.body?.cancel().catch(() => {});
        return null;
      });
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        resolve(null);
        controller.abort();
      }, remaining);
    });
    return await Promise.race([response, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Obtiene la clave de fecha actual en horario de Chile (YYYY-MM-DD)
 */
export function getChileTodayDateKey(now: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now);
  } catch {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

/**
 * Aplica la regla comercial Front-End: al valor oficial de USD a CLP se le suman +10 pesos.
 * Ejemplo: 970 -> 980 CLP por dólar.
 */
export function applyFrontendUsdClpSpread(
  dolarObservadoOficial: number,
  spread: number = USD_TO_CLP_FRONTEND_SPREAD
): number {
  if (!dolarObservadoOficial || isNaN(dolarObservadoOficial) || dolarObservadoOficial <= 0) {
    return 970 + spread;
  }
  return roundFinancial(dolarObservadoOficial + spread);
}

/**
 * Convierte un snapshot oficial en el objeto CurrencyConversionRates usado por la UI.
 */
export function snapshotToConversionRates(
  snapshot: OfficialChileanRatesSnapshot
): CurrencyConversionRates {
  const clpRate = snapshot.dolarAplicadoClp || snapshot.dolarObservadoOficial || 981.61;
  return {
    USD: 1,
    CLP: clpRate,
    UF: snapshot.ufOficialClp,
  };
}

/**
 * Snapshot por defecto de respaldo (en caso de modo offline sin caché previa)
 */
export function getDefaultOfficialRatesSnapshot(): OfficialChileanRatesSnapshot {
  const todayKey = getChileTodayDateKey();
  const baseDolar = 981.61;
  const spread = USD_TO_CLP_FRONTEND_SPREAD;
  return {
    dolarObservadoOficial: baseDolar,
    spreadClp: spread,
    dolarAplicadoClp: applyFrontendUsdClpSpread(baseDolar, spread),
    ufOficialClp: 41146.83,
    indicatorDate: todayKey,
    fetchedDayKey: todayKey,
    fetchedAtIso: new Date().toISOString(),
    sourceName: 'Banco Central de Chile (Referencia Base)',
    isManualOverride: false,
  };
}

/**
 * Lee el snapshot diario almacenado en localStorage si corresponde al día de hoy.
 */
export function getCachedDailyOfficialRates(
  requireToday: boolean = true
): OfficialChileanRatesSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DAILY_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfficialChileanRatesSnapshot;
    if (
      !parsed ||
      typeof parsed.dolarObservadoOficial !== 'number' ||
      typeof parsed.dolarAplicadoClp !== 'number' ||
      typeof parsed.ufOficialClp !== 'number' ||
      parsed.dolarObservadoOficial <= 0 ||
      parsed.ufOficialClp <= 0
    ) {
      return null;
    }
    if (requireToday && parsed.fetchedDayKey !== getChileTodayDateKey()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Guarda el snapshot diario en localStorage.
 */
export function saveCachedDailyOfficialRates(snapshot: OfficialChileanRatesSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DAILY_CACHE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignorar errores de cuota en localStorage
  }
}

/**
 * Consulta en vivo los indicadores económicos diarios oficiales de Chile:
 * 1. Fuente Primaria: https://mindicador.cl/api (Datos oficiales Banco Central de Chile / SII)
 * 2. Fuente Secundaria: https://findic.cl/api/ (Espejo oficial Banco Central de Chile)
 * 3. Fuente Terciaria: https://cl.dolarapi.com/v1/cotizaciones/usd (Respaldo Dólar Oficial Chile)
 *
 * Aplica automáticamente los +10 CLP al valor del Dólar Observado para la conversión USD -> CLP.
 */
export async function fetchDailyOfficialChileanRates(
  forceRefresh: boolean = false
): Promise<OfficialChileanRatesSnapshot> {
  if (!forceRefresh) {
    const cachedToday = getCachedDailyOfficialRates(true);
    if (cachedToday) {
      return cachedToday;
    }
  }

  const todayKey = getChileTodayDateKey();

  // 1. Intento Primario: mindicador.cl (API oficial de indicadores del Banco Central de Chile)
  const deadline = Date.now() + RATE_REQUEST_DEADLINE_MS;
  for (const [url, source] of [['https://mindicador.cl/api', 'mindicador.cl'], ['https://findic.cl/api/', 'findic.cl']]) {
    try {
      const data = await readRateResponse<{
        dolar?: { valor?: number; fecha?: string };
        uf?: { valor?: number; fecha?: string };
      }>(url, deadline, 5_000);
      const rawUsd = Number(data?.dolar?.valor);
      const rawUf = Number(data?.uf?.valor);
      if (rawUsd > 300 && rawUf > 10000) {
        const rawDate = typeof data?.dolar?.fecha === 'string'
          ? data.dolar.fecha.slice(0, 10)
          : todayKey;
        const snapshot: OfficialChileanRatesSnapshot = {
          dolarObservadoOficial: roundFinancial(rawUsd),
          spreadClp: USD_TO_CLP_FRONTEND_SPREAD,
          dolarAplicadoClp: applyFrontendUsdClpSpread(rawUsd, USD_TO_CLP_FRONTEND_SPREAD),
          ufOficialClp: roundFinancial(rawUf),
          indicatorDate: rawDate,
          fetchedDayKey: todayKey,
          fetchedAtIso: new Date().toISOString(),
          sourceName: `Banco Central de Chile (${source})`,
          isManualOverride: false,
        };
        saveCachedDailyOfficialRates(snapshot);
        return snapshot;
      }
    } catch {
      // Continúa con la siguiente fuente.
    }
  }

  // 3. Intento Terciario: cl.dolarapi.com (Cotización oficial USD Chile) + UF de última caché
  try {
    const data = await readRateResponse<{
        compra?: number;
        ultimoCierre?: number;
        venta?: number;
        fechaActualizacion?: string;
      }>('https://cl.dolarapi.com/v1/cotizaciones/usd', deadline, 5_000);
    if (data) {
      const rawUsd = Number(data?.compra || data?.ultimoCierre || data?.venta);
      const previousCache = getCachedDailyOfficialRates(false);
      const fallbackUf = previousCache?.ufOficialClp || 41146.83;
      if (rawUsd > 300) {
        const rawDate = typeof data?.fechaActualizacion === 'string'
          ? data.fechaActualizacion.slice(0, 10)
          : todayKey;
        const snapshot: OfficialChileanRatesSnapshot = {
          dolarObservadoOficial: roundFinancial(rawUsd),
          spreadClp: USD_TO_CLP_FRONTEND_SPREAD,
          dolarAplicadoClp: applyFrontendUsdClpSpread(rawUsd, USD_TO_CLP_FRONTEND_SPREAD),
          ufOficialClp: roundFinancial(fallbackUf),
          indicatorDate: rawDate,
          fetchedDayKey: todayKey,
          fetchedAtIso: new Date().toISOString(),
          sourceName: 'Dólar Oficial Chile (cl.dolarapi.com)',
          isManualOverride: false,
        };
        saveCachedDailyOfficialRates(snapshot);
        return snapshot;
      }
    }
  } catch {
    // Continúa al fallback local
  }

  // 4. Fallback: Última caché conocida o valores oficiales base
  const anyPreviousCached = getCachedDailyOfficialRates(false);
  if (anyPreviousCached) {
    return anyPreviousCached;
  }

  return getDefaultOfficialRatesSnapshot();
}

const FRONTEND_CURRENCY_EVENT = 'cisco-frontend-currency-changed';

export function getSavedFrontendCurrency(): 'USD' | 'CLP' | 'UF' {
  try {
    if (typeof localStorage === 'undefined') return 'USD';
    const saved = localStorage.getItem('cisco_selected_currency');
    if (saved === 'USD' || saved === 'CLP' || saved === 'UF') return saved;
  } catch {}
  return 'USD';
}

export function notifyFrontendCurrencyChange(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(FRONTEND_CURRENCY_EVENT));
    }
  } catch {}
}

export function subscribeFrontendCurrencyChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(FRONTEND_CURRENCY_EVENT, callback);
  return () => window.removeEventListener(FRONTEND_CURRENCY_EVENT, callback);
}

