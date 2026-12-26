// ============================================================================
// CISCO AUTOMATED - FEDEX LIVE TRACKING & AUTO-SYNC SERVICE
// Conecta Tracking BO contra FedEx Track API v1 vía /api/fedex-track (Edge Proxy)
// Mapea hitos reales de FedEx (Tránsito, Hub Miami, Aduana Chile, Bodega ENEA)
// y registra novedades sin duplicar notas en Firestore/IndexedDB.
// ============================================================================

import { getEdgeSessionHeaders, getEdgeSessionToken } from '../security/edgeSessionService';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';
import {
  BO_STAGES_METADATA,
  BoDailyNote,
  BoOrderTrackingRecord,
  BoStage,
} from './boTrackingTypes';
import { saveBoTracking } from './boTrackingService';

export type FedExEnvironment = 'PROD' | 'SANDBOX';

export interface FedExApiClientConfig {
  apiKey: string;
  secretKey: string;
  environment: FedExEnvironment;
  autoSyncEnabled: boolean;
}

export interface FedExScanEvent {
  timestamp: string;
  eventType: string;
  description: string;
  location: string;
}

export interface FedExTrackResult {
  trackingNumber: string;
  found: boolean;
  statusCode: string;
  statusDescription: string;
  locationLabel: string;
  city: string;
  stateOrProvince: string;
  countryCode: string;
  estimatedDeliveryDate?: string;
  actualDeliveryDate?: string;
  shipDate?: string;
  lastScanTimestamp?: string;
  events: FedExScanEvent[];
  error?: string;
}

export interface FedExCachedLiveStatus extends FedExTrackResult {
  syncedAt: string;
  lastEventKey: string;
  mappedStage: BoStage;
}

const FEDEX_PREFS_STORAGE_KEY = 'cisco_fedex_track_prefs_v1';
const FEDEX_SECRETS_SESSION_KEY = 'cisco_fedex_track_session_secrets_v1';
const FEDEX_PERSISTENT_VAULT_KEY = 'cisco_fedex_track_client_vault_v1';
const FEDEX_LIVE_CACHE_STORAGE_KEY = 'cisco_fedex_live_cache_v1';

let memoryFedExLiveCache: Record<string, FedExCachedLiveStatus> = {};

function getFedExVaultStorageKey(): string {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const host = window.location?.host || 'desktop';
      return `${FEDEX_PERSISTENT_VAULT_KEY}::${host}`;
    }
  } catch {}
  return FEDEX_PERSISTENT_VAULT_KEY;
}

/**
 * Descarta valores inyectados por el gestor de contraseñas del navegador
 * (ej. el nombre de usuario de sesión como `mskill` en lugar de un Client ID real de FedEx `l7...`).
 */
export function isAutofilledUsernamePollutingFedEx(
  candidateKey: string,
  activeUsername?: string | null
): boolean {
  const clean = String(candidateKey || '').trim();
  if (!clean) return false;
  const normalizedUser = String(activeUsername || '').trim().toLowerCase();
  if (normalizedUser && clean.toLowerCase() === normalizedUser) {
    return true;
  }
  // Los Client IDs reales de FedEx Track API son cadenas alfanuméricas/hex largas (>= 20 caracteres, ej. l7xx...)
  // Si es idéntico a un alias corto sin dígitos como "mskill", es autofill de navegador.
  if (clean.length < 14 && /^[a-z._-]+$/i.test(clean)) {
    return true;
  }
  return false;
}

function getFedExEndpointUrl(): string {
  if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
    return resolveEdgeApiUrl('/api/fedex-track');
  }
  return 'https://cisco-automated.pages.dev/api/fedex-track';
}

export function loadFedExConfig(activeUsername?: string | null): FedExApiClientConfig {
  let environment: FedExEnvironment = 'PROD';
  let autoSyncEnabled = true;
  let apiKey = '';
  let secretKey = '';

  try {
    if (typeof localStorage !== 'undefined') {
      const rawPrefs = localStorage.getItem(FEDEX_PREFS_STORAGE_KEY);
      if (rawPrefs) {
        const parsed = JSON.parse(rawPrefs);
        if (parsed.environment === 'SANDBOX' || parsed.environment === 'PROD') {
          environment = parsed.environment;
        }
        if (typeof parsed.autoSyncEnabled === 'boolean') {
          autoSyncEnabled = parsed.autoSyncEnabled;
        }
      }

      const rawVault =
        localStorage.getItem(getFedExVaultStorageKey()) ||
        localStorage.getItem(FEDEX_PERSISTENT_VAULT_KEY);
      if (rawVault) {
        const parsed = JSON.parse(rawVault);
        const candidateKey = String(parsed.apiKey || '').trim();
        const candidateSecret = String(parsed.secretKey || '').trim();
        if (!isAutofilledUsernamePollutingFedEx(candidateKey, activeUsername)) {
          apiKey = candidateKey;
          secretKey = candidateSecret;
        }
      }
    }
  } catch {}

  if (!apiKey && !secretKey) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const rawSec = sessionStorage.getItem(FEDEX_SECRETS_SESSION_KEY);
        if (rawSec) {
          const parsed = JSON.parse(rawSec);
          const candidateKey = String(parsed.apiKey || '').trim();
          const candidateSecret = String(parsed.secretKey || '').trim();
          if (!isAutofilledUsernamePollutingFedEx(candidateKey, activeUsername)) {
            apiKey = candidateKey;
            secretKey = candidateSecret;
          }
        }
      }
    } catch {}
  }

  return { apiKey, secretKey, environment, autoSyncEnabled };
}

export function saveFedExConfig(
  partial: Partial<FedExApiClientConfig>,
  activeUsername?: string | null
): FedExApiClientConfig {
  const current = loadFedExConfig(activeUsername);
  const nextApiKey = partial.apiKey !== undefined ? String(partial.apiKey || '').trim() : current.apiKey;
  const nextSecretKey = partial.secretKey !== undefined ? String(partial.secretKey || '').trim() : current.secretKey;

  const isPolluted = isAutofilledUsernamePollutingFedEx(nextApiKey, activeUsername);
  const next: FedExApiClientConfig = {
    ...current,
    ...partial,
    apiKey: isPolluted ? '' : nextApiKey,
    secretKey: isPolluted ? '' : nextSecretKey,
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        FEDEX_PREFS_STORAGE_KEY,
        JSON.stringify({
          environment: next.environment,
          autoSyncEnabled: next.autoSyncEnabled,
        })
      );
      if (next.apiKey || next.secretKey) {
        localStorage.setItem(
          getFedExVaultStorageKey(),
          JSON.stringify({
            apiKey: next.apiKey,
            secretKey: next.secretKey,
            updatedAt: new Date().toISOString(),
          })
        );
      } else {
        localStorage.removeItem(getFedExVaultStorageKey());
        localStorage.removeItem(FEDEX_PERSISTENT_VAULT_KEY);
      }
    }
  } catch {}

  try {
    if (typeof sessionStorage !== 'undefined') {
      if (next.apiKey || next.secretKey) {
        sessionStorage.setItem(
          FEDEX_SECRETS_SESSION_KEY,
          JSON.stringify({
            apiKey: next.apiKey,
            secretKey: next.secretKey,
          })
        );
      } else {
        sessionStorage.removeItem(FEDEX_SECRETS_SESSION_KEY);
      }
    }
  } catch {}

  return next;
}

export function clearFedExClientCredentials(): void {
  saveFedExConfig({ apiKey: '', secretKey: '' });
}

export function getCachedFedExStatuses(): Record<string, FedExCachedLiveStatus> {
  if (Object.keys(memoryFedExLiveCache).length > 0) {
    return memoryFedExLiveCache;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FEDEX_LIVE_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memoryFedExLiveCache = parsed;
          return memoryFedExLiveCache;
        }
      }
    }
  } catch {}
  return memoryFedExLiveCache;
}

function saveCachedFedExStatuses(map: Record<string, FedExCachedLiveStatus>): void {
  memoryFedExLiveCache = { ...map };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FEDEX_LIVE_CACHE_STORAGE_KEY, JSON.stringify(memoryFedExLiveCache));
    }
  } catch {}
}

/**
 * Normaliza un número de guía FedEx para comparación uniforme y caché.
 */
export function normalizeFedExTrackingNumber(trackingNumber?: string): string {
  return String(trackingNumber || '').replace(/[^a-zA-Z0-9]/g, '').trim().toUpperCase();
}

/**
 * Mapea un resultado oficial de FedEx Track API v1 a la etapa logística
 * correspondiente en Intcomex Chile (`BoStage`).
 * Nunca cierra automáticamente a `DELIVERED` (cierre comercial al partner),
 * sino hasta `INTCOMEX_WAREHOUSE` al entregarse físicamente en Chile.
 */
export function mapFedExTrackResultToBoStage(track: FedExTrackResult): BoStage {
  const code = String(track.statusCode || '').trim().toUpperCase();
  const desc = String(track.statusDescription || '').trim().toUpperCase();
  const loc = String(track.locationLabel || '').trim().toUpperCase();
  const city = String(track.city || '').trim().toUpperCase();
  const state = String(track.stateOrProvince || '').trim().toUpperCase();
  const country = String(track.countryCode || '').trim().toUpperCase();

  const isInChile =
    country === 'CL' ||
    loc.includes('SANTIAGO') ||
    loc.includes('PUDAHUEL') ||
    loc.includes('CHILE') ||
    loc.includes('ENEA') ||
    loc.includes('SCL');

  const isInMiamiHub =
    (country === 'US' || !country) &&
    (city.includes('MIAMI') ||
      city.includes('DORAL') ||
      city.includes('MEDLEY') ||
      city.includes('HIALEAH') ||
      state === 'FL' ||
      loc.includes('MIAMI'));

  const isDelivered = code === 'DL' || desc.includes('DELIVERED') || desc.includes('ENTREGADO');
  const isCustoms =
    code === 'CD' ||
    code === 'CC' ||
    desc.includes('CUSTOMS') ||
    desc.includes('ADUANA') ||
    desc.includes('CLEARANCE') ||
    desc.includes('DESADUAN');

  if (isDelivered) {
    return isInChile ? 'INTCOMEX_WAREHOUSE' : 'MIAMI_FORWARDER';
  }
  if (isInChile || isCustoms) {
    return 'CUSTOMS_CLEARANCE';
  }
  if (isInMiamiHub) {
    return 'MIAMI_FORWARDER';
  }
  return 'SHIPPED_COURIER';
}

export function buildFedExEventKey(track: FedExTrackResult): string {
  const code = String(track.statusCode || 'TRK').trim().toUpperCase();
  const ts = String(track.lastScanTimestamp || '').trim();
  const desc = String(track.statusDescription || '').trim().slice(0, 60);
  const loc = String(track.locationLabel || '').trim();
  return `${code}|${ts || desc}|${loc}`;
}

/**
 * Aplica una actualización oficial de FedEx sobre una orden BO sin retroceder etapas
 * ni duplicar registros de bitácora si el evento ya fue procesado anteriormente.
 */
export function applyFedExUpdateToOrder(
  order: BoOrderTrackingRecord,
  track: FedExTrackResult,
  nowIso: string = new Date().toISOString()
): {
  updatedOrder: BoOrderTrackingRecord;
  changed: boolean;
  stageAdvanced: boolean;
  noteAdded: boolean;
  mappedStage: BoStage;
  eventKey: string;
} {
  const mappedStage = mapFedExTrackResultToBoStage(track);
  const eventKey = buildFedExEventKey(track);

  const currentStep = BO_STAGES_METADATA[order.currentStage]?.stepNumber || 1;
  const nextStep = BO_STAGES_METADATA[mappedStage]?.stepNumber || 1;
  const stageAdvanced = nextStep > currentStep;
  const nextStage: BoStage = stageAdvanced ? mappedStage : order.currentStage;

  const nextShipDate = track.shipDate || order.estimatedShipDate;
  const nextEtaDate = track.estimatedDeliveryDate || order.estimatedArrivalDate;
  const nextActualDelivery =
    mappedStage === 'INTCOMEX_WAREHOUSE' && track.actualDeliveryDate
      ? track.actualDeliveryDate
      : order.actualDeliveryDate;

  const existingNotes = Array.isArray(order.notes) ? order.notes : [];
  const alreadyLogged = existingNotes.some(
    (n) => typeof n?.comment === 'string' && n.comment.includes(`[FedEx:${eventKey}]`)
  );

  let noteAdded = false;
  let nextNotes = existingNotes;
  if (!alreadyLogged && track.found && (track.statusDescription || track.locationLabel)) {
    const locTxt = track.locationLabel ? ` • Ubicación: ${track.locationLabel}` : '';
    const etaTxt = nextEtaDate ? ` • ETA: ${nextEtaDate}` : '';
    const stageTxt = stageAdvanced
      ? ` • Etapa -> ${BO_STAGES_METADATA[nextStage].shortLabel}`
      : '';
    const newNote: BoDailyNote = {
      id: `fedex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: nowIso,
      author: 'FedEx Auto-Sync',
      stage: nextStage,
      comment: `[FedEx Auto-Sync] ${track.statusDescription}${locTxt}${etaTxt}${stageTxt} [FedEx:${eventKey}]`,
    };
    nextNotes = [...existingNotes, newNote];
    noteAdded = true;
  }

  const datesChanged =
    nextShipDate !== order.estimatedShipDate ||
    nextEtaDate !== order.estimatedArrivalDate ||
    nextActualDelivery !== order.actualDeliveryDate;

  const changed = stageAdvanced || noteAdded || datesChanged;

  const updatedOrder: BoOrderTrackingRecord = changed
    ? {
        ...order,
        currentStage: nextStage,
        estimatedShipDate: nextShipDate,
        estimatedArrivalDate: nextEtaDate,
        actualDeliveryDate: nextActualDelivery,
        notes: nextNotes,
        updatedAt: nowIso,
        lastDailyReviewAt: noteAdded ? nowIso : order.lastDailyReviewAt,
      }
    : order;

  return {
    updatedOrder,
    changed,
    stageAdvanced,
    noteAdded,
    mappedStage,
    eventKey,
  };
}

async function postFedExEndpoint(payload: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  const pyApi = typeof window !== 'undefined' ? (window as any).pywebview?.api : null;
  if (typeof window !== 'undefined' && !window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_fedex_track === 'function') {
    const res = await pyApi.edge_fedex_track(JSON.stringify(payload), getEdgeSessionToken() || '');
    const httpStatus = Number(res?._httpStatus ?? res?.status ?? (res?.success ? 200 : 400));
    const isNeedsCredsPayload = res?.needsCredentials === true || res?.configured === false;
    return {
      ok: Boolean(res?.success) || (httpStatus >= 200 && httpStatus < 300 && isNeedsCredsPayload),
      status: httpStatus,
      data: res || {},
    };
  }
  const res = await fetch(getFedExEndpointUrl(), {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getEdgeSessionHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data: any = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export async function checkFedExEdgeStatus(): Promise<{
  success: boolean;
  configured: boolean;
  hasServerSecrets?: boolean;
  environment?: FedExEnvironment;
  error?: string;
}> {
  const cfg = loadFedExConfig();
  try {
    const { ok, status, data } = await postFedExEndpoint({
      action: 'status',
      environment: cfg.environment,
      ...(cfg.apiKey && cfg.secretKey ? { apiKey: cfg.apiKey, secretKey: cfg.secretKey } : {}),
    });
    if (!ok) {
      return { success: false, configured: false, error: data?.error || `HTTP ${status}` };
    }
    return data;
  } catch (err: any) {
    return {
      success: false,
      configured: false,
      error: err?.message || 'Sin conexión con servicio Edge FedEx.',
    };
  }
}

export async function testFedExConnection(
  override?: Partial<FedExApiClientConfig>
): Promise<{ success: boolean; message: string }> {
  const cfg = { ...loadFedExConfig(), ...override };
  try {
    const { status, data } = await postFedExEndpoint({
      action: 'test',
      environment: cfg.environment,
      ...(cfg.apiKey && cfg.secretKey ? { apiKey: cfg.apiKey, secretKey: cfg.secretKey } : {}),
    });
    if (data?.success) {
      return {
        success: true,
        message: data.message || 'Conexión con FedEx Track API verificada.',
      };
    }
    return {
      success: false,
      message: data?.error || `No se pudo validar conexión FedEx (HTTP ${status}).`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error de red probando conexión con FedEx API.',
    };
  }
}

export async function syncFedExTrackingsForOrders(
  orders: BoOrderTrackingRecord[],
  options?: { onlyOrderId?: string }
): Promise<{
  success: boolean;
  configured: boolean;
  needsCredentials?: boolean;
  checkedCount: number;
  updatedCount: number;
  stageAdvancedCount: number;
  updatedOrders: BoOrderTrackingRecord[];
  liveStatuses: Record<string, FedExCachedLiveStatus>;
  error?: string;
}> {
  const cfg = loadFedExConfig();
  const targetOrders = orders.filter((o) => {
    if (!o || o.archived || o.currentStage === 'DELIVERED') return false;
    if (options?.onlyOrderId && o.id !== options.onlyOrderId) return false;
    return (o.courier || 'FedEx') === 'FedEx' && normalizeFedExTrackingNumber(o.courierTrackingNumber).length >= 8;
  });

  const liveCache = { ...getCachedFedExStatuses() };
  if (targetOrders.length === 0) {
    return {
      success: true,
      configured: true,
      checkedCount: 0,
      updatedCount: 0,
      stageAdvancedCount: 0,
      updatedOrders: [],
      liveStatuses: liveCache,
    };
  }

  const uniqueTrackNumbers = Array.from(
    new Set(targetOrders.map((o) => normalizeFedExTrackingNumber(o.courierTrackingNumber)))
  );

  const trackMap = new Map<string, FedExTrackResult>();
  for (let i = 0; i < uniqueTrackNumbers.length; i += 30) {
    const chunk = uniqueTrackNumbers.slice(i, i + 30);
    const { ok, status, data: payload } = await postFedExEndpoint({
      action: 'track',
      trackingNumbers: chunk,
      orderIds: chunk.map((number) => targetOrders.find((order) =>
        normalizeFedExTrackingNumber(order.courierTrackingNumber) === number)?.id),
      environment: cfg.environment,
      ...(cfg.apiKey && cfg.secretKey ? { apiKey: cfg.apiKey, secretKey: cfg.secretKey } : {}),
    });

    if (payload?.needsCredentials || payload?.configured === false) {
      return {
        success: false,
        configured: false,
        needsCredentials: true,
        checkedCount: targetOrders.length,
        updatedCount: 0,
        stageAdvancedCount: 0,
        updatedOrders: [],
        liveStatuses: liveCache,
        error: payload?.error,
      };
    }

    if (!ok) {
      return {
        success: false,
        configured: false,
        checkedCount: targetOrders.length,
        updatedCount: 0,
        stageAdvancedCount: 0,
        updatedOrders: [],
        liveStatuses: liveCache,
        error: payload?.error || `HTTP ${status} al consultar /api/fedex-track`,
      };
    }

    if (!payload?.success) {
      return {
        success: false,
        configured: true,
        checkedCount: targetOrders.length,
        updatedCount: 0,
        stageAdvancedCount: 0,
        updatedOrders: [],
        liveStatuses: liveCache,
        error: payload?.error || 'Error consultando FedEx Track API.',
      };
    }

    const results: FedExTrackResult[] = Array.isArray(payload.results) ? payload.results : [];
    for (const r of results) {
      const key = normalizeFedExTrackingNumber(r.trackingNumber);
      if (key) trackMap.set(key, r);
    }
  }

  const nowIso = new Date().toISOString();
  const updatedOrders: BoOrderTrackingRecord[] = [];
  let stageAdvancedCount = 0;

  for (const order of targetOrders) {
    const key = normalizeFedExTrackingNumber(order.courierTrackingNumber);
    const track = trackMap.get(key);
    if (!track) continue;

    const applied = applyFedExUpdateToOrder(order, track, nowIso);
    liveCache[key] = {
      ...track,
      syncedAt: nowIso,
      lastEventKey: applied.eventKey,
      mappedStage: applied.mappedStage,
    };

    if (applied.changed) {
      await saveBoTracking(applied.updatedOrder);
      updatedOrders.push(applied.updatedOrder);
      if (applied.stageAdvanced) stageAdvancedCount += 1;
    }
  }

  saveCachedFedExStatuses(liveCache);

  return {
    success: true,
    configured: true,
    checkedCount: targetOrders.length,
    updatedCount: updatedOrders.length,
    stageAdvancedCount,
    updatedOrders,
    liveStatuses: liveCache,
  };
}
