// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/fedex-track
// Proxy Edge autenticado para FedEx Track API v1 (OAuth2 Client Credentials).
// Permite consultar hasta 30 guías FedEx por lote en segundo plano sin abrir fedex.com.
// Credenciales desde Cloudflare Secrets (FEDEX_API_KEY / FEDEX_SECRET_KEY) o
// credenciales corporativas suministradas en sesión autenticada.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { checkEdgeRateLimit, EdgeEnv, normalizeRoleName, readBoundedJson, sha256Hex, verifyEdgeSessionToken } from '../lib/edgeAuth';
import { readServiceRecord } from '../lib/readServiceRecord';
import { canReadCommercialRecord } from '../lib/commercialAccess';

const FEDEX_BASE_URLS = {
  PROD: 'https://apis.fedex.com',
  SANDBOX: 'https://apis-sandbox.fedex.com',
} as const;

interface FedExTrackBatchItem {
  trackingNumber?: string;
  orderId?: string;
  orderIds?: string[];
}

interface FedExRequestPayload {
  action?: 'status' | 'test' | 'track';
  trackingNumbers?: string[];
  orderId?: string;
  orderIds?: Array<string | string[]>;
  items?: FedExTrackBatchItem[];
  environment?: 'PROD' | 'SANDBOX';
  apiKey?: string;
  secretKey?: string;
  forceRefresh?: boolean;
}

interface FedExScanEventItem {
  timestamp: string;
  eventType: string;
  description: string;
  location: string;
}

export interface NormalizedFedExTrackResult {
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
  events: FedExScanEventItem[];
  error?: string;
}

function formatFedExLocation(loc?: any): {
  city: string;
  stateOrProvince: string;
  countryCode: string;
  label: string;
} {
  if (!loc || typeof loc !== 'object') {
    return { city: '', stateOrProvince: '', countryCode: '', label: '' };
  }
  const city = String(loc.city || '').trim();
  const stateOrProvince = String(loc.stateOrProvinceCode || '').trim();
  const countryCode = String(loc.countryCode || '').trim().toUpperCase();
  const parts = [city, stateOrProvince, countryCode].filter(Boolean);
  return {
    city,
    stateOrProvince,
    countryCode,
    label: parts.join(', '),
  };
}

function extractIsoDate(raw?: unknown): string | undefined {
  if (!raw) return undefined;
  const str = String(raw).trim();
  const match = str.match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : undefined;
}

const fedexTokenMemoryCache = new Map<string, { accessToken: string; expiresAtMs: number }>();

async function mintFedExOAuthToken(
  baseUrl: string,
  apiKey: string,
  secretKey: string,
  forceRefresh = false,
  kv?: EdgeEnv['EDGE_SECURITY_KV']
): Promise<
  | { ok: true; token: string }
  | { ok: false; status: number; error: string }
> {
  const tokenHash = await sha256Hex(`${baseUrl}:${apiKey}:${secretKey}`);
  const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheUrl = `https://fedex-token-cache.internal/${tokenHash}`;
  const kvKey = `fedex_oauth:${tokenHash}`;

  if (forceRefresh) {
    fedexTokenMemoryCache.delete(tokenHash);
    if (kv?.delete) {
      await kv.delete(kvKey).catch(() => {});
    }
    if (cacheStorage) {
      await cacheStorage.delete(cacheUrl).catch(() => {});
    }
  }

  if (!forceRefresh) {
    const memHit = fedexTokenMemoryCache.get(tokenHash);
    if (memHit && memHit.expiresAtMs - Date.now() > 30_000) {
      return { ok: true, token: memHit.accessToken };
    }
    if (kv) {
      try {
        const kvRaw = await kv.get(kvKey);
        if (kvRaw) {
          const kvData: any = JSON.parse(kvRaw);
          if (kvData?.access_token && Number(kvData.__expires_at_ms || 0) - Date.now() > 30_000) {
            fedexTokenMemoryCache.set(tokenHash, {
              accessToken: String(kvData.access_token),
              expiresAtMs: Number(kvData.__expires_at_ms),
            });
            return { ok: true, token: String(kvData.access_token) };
          }
        }
      } catch {}
    }
    if (cacheStorage) {
      try {
        const cached = await cacheStorage.match(cacheUrl);
        if (cached) {
          const cachedData: any = await cached.json();
          const remainingSec = cachedData?.__expires_at_ms
            ? Math.floor((Number(cachedData.__expires_at_ms) - Date.now()) / 1000)
            : 60;
          if (cachedData?.access_token && remainingSec > 30) {
            fedexTokenMemoryCache.set(tokenHash, {
              accessToken: String(cachedData.access_token),
              expiresAtMs: Number(cachedData.__expires_at_ms || Date.now() + remainingSec * 1000),
            });
            return { ok: true, token: cachedData.access_token };
          }
        }
      } catch {}
    }
  }

  const form = new URLSearchParams();
  form.append('grant_type', 'client_credentials');
  form.append('client_id', apiKey);
  form.append('client_secret', secretKey);

  const tokenRes = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(10000)
      : undefined,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  const rawText = await tokenRes.text();
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = { raw: rawText };
  }

  if (!tokenRes.ok || !parsed?.access_token) {
    const errMsg =
      parsed?.errors?.[0]?.message ||
      parsed?.error_description ||
      parsed?.error ||
      `Error autenticando con FedEx OAuth (${tokenRes.status})`;
    return {
      ok: false,
      status: tokenRes.status || 502,
      error: errMsg,
    };
  }

  const ttl = Math.max(60, Math.min(3500, (Number(parsed.expires_in) || 3600) - 90));
  const expiresAtMs = Date.now() + ttl * 1000;
  fedexTokenMemoryCache.set(tokenHash, { accessToken: String(parsed.access_token), expiresAtMs });
  if (kv) {
    await kv
      .put(kvKey, JSON.stringify({ access_token: parsed.access_token, __expires_at_ms: expiresAtMs }), {
        expirationTtl: ttl,
      })
      .catch(() => {});
  }
  if (cacheStorage) {
    try {
      const payloadToCache = { ...parsed, __expires_at_ms: expiresAtMs };
      await cacheStorage.put(
        cacheUrl,
        new Response(JSON.stringify(payloadToCache), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${ttl}`,
          },
        })
      );
    } catch {}
  }

  return { ok: true, token: parsed.access_token };
}

function normalizeFedExTrackResponse(rawData: any): NormalizedFedExTrackResult[] {
  const completeResults = Array.isArray(rawData?.output?.completeTrackResults)
    ? rawData.output.completeTrackResults
    : [];

  return completeResults.map((entry: any) => {
    const tn = String(entry?.trackingNumber || '').trim();
    const firstResult = Array.isArray(entry?.trackResults) ? entry.trackResults[0] : null;
    if (!firstResult) {
      return {
        trackingNumber: tn,
        found: false,
        statusCode: '',
        statusDescription: 'Sin resultados en FedEx',
        locationLabel: '',
        city: '',
        stateOrProvince: '',
        countryCode: '',
        events: [],
        error: 'Número de guía no encontrado en FedEx.',
      };
    }

    if (firstResult.error?.message) {
      return {
        trackingNumber: tn,
        found: false,
        statusCode: String(firstResult.error.code || 'ERROR'),
        statusDescription: firstResult.error.message,
        locationLabel: '',
        city: '',
        stateOrProvince: '',
        countryCode: '',
        events: [],
        error: firstResult.error.message,
      };
    }

    const latest = firstResult.latestStatusDetail || {};
    const statusCode = String(latest.code || latest.derivedCode || '').trim().toUpperCase();
    const statusDescription = String(
      latest.description || latest.statusByLocale || 'En tránsito FedEx'
    ).trim();
    const latestLoc = formatFedExLocation(latest.scanLocation);

    const dateAndTimes: any[] = Array.isArray(firstResult.dateAndTimes) ? firstResult.dateAndTimes : [];
    const findDateByType = (types: string[]) => {
      const hit = dateAndTimes.find((d) => types.includes(String(d?.type || '').toUpperCase()));
      return extractIsoDate(hit?.dateTime);
    };

    const estWin = firstResult.estimatedDeliveryTimeWindow?.window;
    const estimatedDeliveryDate =
      extractIsoDate(estWin?.ends || estWin?.begins) ||
      findDateByType(['ESTIMATED_DELIVERY', 'ESTIMATED_ARRIVAL', 'APPOINTMENT_DELIVERY']);
    const actualDeliveryDate = findDateByType(['ACTUAL_DELIVERY']);
    const shipDate = findDateByType(['ACTUAL_PICKUP', 'SHIP', 'ACTUAL_TENDER']);

    const rawEvents: any[] = Array.isArray(firstResult.scanEvents) ? firstResult.scanEvents : [];
    const events: FedExScanEventItem[] = rawEvents.slice(0, 10).map((ev) => {
      const evLoc = formatFedExLocation(ev?.scanLocation);
      return {
        timestamp: String(ev?.date || '').trim(),
        eventType: String(ev?.eventType || ev?.derivedStatusCode || '').trim().toUpperCase(),
        description: String(ev?.eventDescription || ev?.derivedStatus || '').trim(),
        location: evLoc.label,
      };
    });

    const latestEventLoc = events[0]?.location ? formatFedExLocation(rawEvents[0]?.scanLocation) : null;
    const finalLoc = latestLoc.label ? latestLoc : latestEventLoc || latestLoc;

    return {
      trackingNumber: tn,
      found: true,
      statusCode,
      statusDescription,
      locationLabel: finalLoc.label,
      city: finalLoc.city,
      stateOrProvince: finalLoc.stateOrProvince,
      countryCode: finalLoc.countryCode,
      estimatedDeliveryDate,
      actualDeliveryDate,
      shipDate,
      lastScanTimestamp: events[0]?.timestamp || findDateByType(['ACTUAL_DELIVERY', 'ACTUAL_PICKUP']),
      events,
    };
  });
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'POST, OPTIONS'),
  });
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const { request, env } = context;
  const corsHeaders = buildEdgeCorsHeaders(request, 'POST, OPTIONS');
  const jsonHeaders = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...corsHeaders,
  };

  try {
    const csrf = verifyEdgeCsrfOrigin(request);
    if (!csrf.ok) {
      return new Response(
        JSON.stringify({ success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const session = await verifyEdgeSessionToken(request, env);
    if (!session.valid) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Sesión Edge no válida o expirada. Inicia sesión nuevamente.',
        }),
        { status: 401, headers: jsonHeaders }
      );
    }
    if (session.role === 'viewer') {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'El rol viewer no tiene permisos para consultar la API corporativa de FedEx.',
        }),
        { status: 403, headers: jsonHeaders }
      );
    }

    const clientIp = request.headers.get('CF-Connecting-IP') || session.username || 'unknown';
    const rl = await checkEdgeRateLimit(`fedex:${clientIp}`, 40, 60, env);
    if (!rl.allowed) {
      const retrySec = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
      return new Response(
        JSON.stringify({
          success: false,
          error: `Límite de consultas FedEx excedido. Reintenta en ${retrySec}s.`,
        }),
        { status: 429, headers: jsonHeaders }
      );
    }

    const bodyRes = await readBoundedJson(request, 64 * 1024);
    if (bodyRes.ok === false) {
      return new Response(
        JSON.stringify({ success: false, error: bodyRes.error }),
        { status: bodyRes.status, headers: jsonHeaders }
      );
    }
    const body = (bodyRes.data || {}) as FedExRequestPayload;
    const action = body.action || 'track';

    const bodyApiKey = String(body.apiKey || '').trim();
    const bodySecretKey = String(body.secretKey || '').trim();
    const hasServerSecrets = Boolean(env.FEDEX_API_KEY && env.FEDEX_SECRET_KEY);
    const hasCompleteClientCreds = Boolean(bodyApiKey && bodySecretKey);
    const usingServerCreds = hasServerSecrets && !hasCompleteClientCreds;

    // Never mix partial client credentials with server secrets, and never let client override env with server secrets
    const serverEnvPref = String(env.FEDEX_ENV || '').toUpperCase() === 'SANDBOX' ? 'SANDBOX' : 'PROD';
    const envPreference = usingServerCreds
      ? serverEnvPref
      : body.environment === 'SANDBOX' || body.environment === 'PROD'
        ? body.environment
        : serverEnvPref;
    const baseUrl = FEDEX_BASE_URLS[envPreference] || FEDEX_BASE_URLS.PROD;

    const apiKey = usingServerCreds ? String(env.FEDEX_API_KEY || '').trim() : hasCompleteClientCreds ? bodyApiKey : '';
    const secretKey = usingServerCreds ? String(env.FEDEX_SECRET_KEY || '').trim() : hasCompleteClientCreds ? bodySecretKey : '';
    const configured = Boolean(apiKey && secretKey);

    if (action === 'status') {
      return new Response(
        JSON.stringify({
          success: true,
          configured,
          hasServerSecrets,
          environment: envPreference,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    if (!configured) {
      return new Response(
        JSON.stringify({
          success: false,
          configured: false,
          needsCredentials: true,
          error:
            'FedEx API no está configurada aún. Agrega tus credenciales gratuitas de FedEx Developer Portal (Client ID y Secret Key) o define FEDEX_API_KEY y FEDEX_SECRET_KEY en Cloudflare.',
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const authResult = await mintFedExOAuthToken(
      baseUrl,
      apiKey,
      secretKey,
      Boolean(usingServerCreds && body.forceRefresh),
      usingServerCreds ? env.EDGE_SECURITY_KV : undefined
    );
    if (!authResult.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          configured: true,
          error: authResult.error,
          httpStatus: authResult.status,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    if (action === 'test') {
      return new Response(
        JSON.stringify({
          success: true,
          configured: true,
          environment: envPreference,
          message: `Conexión OAuth2 FedEx (${envPreference}) verificada correctamente.`,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const normalizeTracking = (n: unknown) =>
      String(n || '').replace(/[^a-zA-Z0-9]/g, '').trim().toUpperCase();
    const batchItems = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
    const rawTrackingInputs: unknown[] = [
      ...(Array.isArray(body.trackingNumbers) ? body.trackingNumbers : []),
      ...batchItems.map((item) => item?.trackingNumber),
    ];
    let cleanNumbers = Array.from(
      new Set(
        rawTrackingInputs
          .map(normalizeTracking)
          .filter((n) => n.length >= 8 && n.length <= 34)
      )
    ).slice(0, 30);
    if (usingServerCreds && cleanNumbers.length > 0) {
      const safeOrderIdRe = /^[A-Za-z0-9_%.:-]{1,180}$/;
      const extractIds = (raw: unknown): string[] => {
        if (typeof raw === 'string') return safeOrderIdRe.test(raw) ? [raw] : [];
        if (Array.isArray(raw)) {
          return raw.flatMap((entry) => extractIds(entry));
        }
        return [];
      };
      const allCandidateOrderIds = Array.from(
        new Set([
          ...extractIds(body.orderId),
          ...extractIds(body.orderIds),
          ...batchItems.flatMap((item) => [
            ...extractIds(item?.orderId),
            ...extractIds(item?.orderIds),
          ]),
        ])
      ).slice(0, 90);

      const fetchedEntries = await Promise.all(
        allCandidateOrderIds.map(async (id) => [id, await readServiceRecord(env, `bo_order_tracking/${id}`)] as const)
      );
      const orderById = new Map<string, Record<string, any> | null>(fetchedEntries);
      const actor = {
        username: String(session.username || '').trim().toLowerCase(),
        role: normalizeRoleName(session.role),
        isAdmin: normalizeRoleName(session.role) === 'admin',
      };
      const isAuthorizedMatch = (order: Record<string, any> | null | undefined, trackingNumber: string): boolean => {
        if (!order || order.archived || !order.courierTrackingNumber) return false;
        if (!canReadCommercialRecord('bo_order_tracking', order, actor)) return false;
        return normalizeTracking(order.courierTrackingNumber) === trackingNumber;
      };

      const itemCandidateMap = new Map<string, Set<string>>();
      for (const item of batchItems) {
        const tn = normalizeTracking(item?.trackingNumber);
        if (tn.length < 8 || tn.length > 34) continue;
        const ids = [...extractIds(item?.orderId), ...extractIds(item?.orderIds)];
        if (ids.length > 0) {
          const set = itemCandidateMap.get(tn) || new Set<string>();
          for (const id of ids) set.add(id);
          itemCandidateMap.set(tn, set);
        }
      }
      const topLevelIds = [...extractIds(body.orderId), ...extractIds(body.orderIds)];

      const allowed = new Set<string>();
      for (const number of cleanNumbers) {
        const specificIds = itemCandidateMap.get(number);
        const candidates = specificIds && specificIds.size > 0
          ? Array.from(new Set([...specificIds, ...topLevelIds]))
          : allCandidateOrderIds;
        if (candidates.some((id) => isAuthorizedMatch(orderById.get(id), number))) {
          allowed.add(number);
        }
      }
      if (cleanNumbers.some((number) => !allowed.has(number))) {
        return Response.json({ success: false, error: 'La guía no está vinculada a una orden BO activa autorizada.' }, { status: 403, headers: jsonHeaders });
      }
      cleanNumbers = cleanNumbers.filter((number) => allowed.has(number));
    }

    if (cleanNumbers.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          configured: true,
          results: [],
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const requestFedExTrack = (bearerToken: string) =>
      fetch(`${baseUrl}/track/v1/trackingnumbers`, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(15000)
          : undefined,
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'Content-Type': 'application/json',
          'X-locale': 'es_CL',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          includeDetailedScans: true,
          trackingInfo: cleanNumbers.map((tn) => ({
            trackingNumberInfo: { trackingNumber: tn },
          })),
        }),
      });

    let trackRes = await requestFedExTrack(authResult.token);
    if (trackRes.status === 401) {
      const refreshedAuth = await mintFedExOAuthToken(baseUrl, apiKey, secretKey, true, usingServerCreds ? env.EDGE_SECURITY_KV : undefined);
      if (refreshedAuth.ok) {
        trackRes = await requestFedExTrack(refreshedAuth.token);
      }
    }

    const trackRawText = await trackRes.text();
    let trackJson: any = null;
    try {
      trackJson = JSON.parse(trackRawText);
    } catch {
      trackJson = { raw: trackRawText };
    }

    if (!trackRes.ok) {
      const apiErr =
        trackJson?.errors?.[0]?.message ||
        `FedEx Track API respondió HTTP ${trackRes.status}`;
      return new Response(
        JSON.stringify({
          success: false,
          configured: true,
          httpStatus: trackRes.status,
          error: apiErr,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const normalized = normalizeFedExTrackResponse(trackJson);
    return new Response(
      JSON.stringify({
        success: true,
        configured: true,
        environment: envPreference,
        results: normalized,
      }),
      { status: 200, headers: jsonHeaders }
    );
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Error interno en proxy FedEx Edge.',
      }),
      { status: 500, headers: jsonHeaders }
    );
  }
};
