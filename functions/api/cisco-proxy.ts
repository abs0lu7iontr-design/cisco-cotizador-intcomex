// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/cisco-proxy
// Authenticated Server-to-Server (Edge) Proxy para Cisco OAuth2 M2M & APIX.
// Requiere token de sesión Edge firmado, elimina secretos hardcodeados en repo,
// restringe métodos HTTP y mantiene el token de servidor aislado del navegador.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { checkEdgeRateLimit, EdgeEnv, readBoundedJson, sha256Hex, verifyEdgeSessionToken } from '../lib/edgeAuth';
import { CISCO_ESTIMATE_QUERY, CISCO_ORDER_QUERY } from '../../src/modules/ciscoApi/ciscoReadQueries';

function allowedCorporateRead(target: URL, method: string, raw: unknown): boolean {
  if (target.port || target.hash) return false;
  if (method === 'GET' && target.hostname === 'apix.cisco.com') {
    if (/[\r\n\0\\?#;]/.test(target.pathname)) return false;
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(target.pathname);
    } catch {
      return false;
    }
    const lowerRaw = target.pathname.toLowerCase();
    const lowerDecoded = decodedPath.toLowerCase();
    if (
      lowerRaw.includes('%25') ||
      lowerRaw.includes('%2e') ||
      lowerRaw.includes('%5c') ||
      lowerRaw.includes('%00') ||
      lowerDecoded.includes('%') ||
      lowerDecoded.includes('..') ||
      lowerDecoded.includes('\\') ||
      lowerDecoded.includes('://') ||
      /[\r\n\0?#;]/.test(decodedPath)
    ) {
      return false;
    }
    const eoxMatch = /^\/supporttools\/eox\/rest\/5\/EOXByProductID\/([1-9][0-9]{0,3})\/([^/]+)$/.exec(target.pathname);
    if (eoxMatch) {
      const rest = eoxMatch[2];
      // Permite %2F únicamente dentro del segmento de Product ID de EoX (ej. ISR4331%2FK9),
      // bloqueando traversal, doble codificación, barras iniciales/finales o consecutivas.
      if (!/^(?:[A-Za-z0-9._,+-]|%(?:20|2B|2C|2F|3D))+$/i.test(rest)) return false;
      if (/^%2f|%2f$|%2f%2f/i.test(rest)) return false;
      let decodedRest: string;
      try {
        decodedRest = decodeURIComponent(rest);
      } catch {
        return false;
      }
      const productIds = decodedRest.split(',');
      if (productIds.length === 0 || productIds.length > 50) return false;
      return productIds.every((pid) => {
        const trimmed = pid.trim();
        if (!trimmed || trimmed.length > 100) return false;
        const slashParts = trimmed.split('/');
        return slashParts.length <= 3 && slashParts.every((part) => part.length > 0 && part !== '.' && part !== '..');
      });
    }
    if (
      lowerRaw.includes('%2f') ||
      decodedPath.split('/').length !== target.pathname.split('/').length
    ) {
      return false;
    }
    return /^\/(?:security\/advisories\/v2\/(?:latest\/[0-9]+|product)|hellocommerce\/v1\/?|cs\/api\/v2\/(?:inventory\/hardware|contracts\/contract-details|product-alerts\/hardware-eol|customer-info\/customer-details))$/.test(target.pathname);
  }
  if (method !== 'POST' || !['capi.cisco.com', 'capitest.cisco.com'].includes(target.hostname) ||
      target.pathname !== '/commerce/graphql' || target.search) return false;
  const payload = typeof raw === 'string' ? JSON.parse(raw) : raw as Record<string, unknown> | undefined;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some((key) => !['query', 'variables'].includes(key))) return false;
  const field = payload.query === CISCO_ESTIMATE_QUERY ? 'estimateId' : payload.query === CISCO_ORDER_QUERY ? 'orderNumber' : '';
  const vars = payload.variables as Record<string, unknown> | undefined;
  return Boolean(field && vars && typeof vars[field] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(vars[field] as string) &&
    Object.keys(vars).every((key) => key === field || (field === 'estimateId' && key === 'priceListCode')) &&
    (vars.priceListCode === undefined || (typeof vars.priceListCode === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(vars.priceListCode))));
}

const DEFAULT_AUTH_URL = 'https://id.cisco.com/oauth2/default/v1/token';
const SERVER_MANAGED_TOKEN_SENTINEL = '__EDGE_MANAGED__';

const ALLOWED_AUTH_HOSTS = new Set<string>([
  'id.cisco.com',
  'cloudsso.cisco.com',
  'cloudsso1.cisco.com',
]);

const ALLOWED_API_HOSTS = new Set<string>([
  'apix.cisco.com',
  'api.cisco.com',
  'sec.cloudapps.cisco.com',
  'capitest.cisco.com',
  'capi.cisco.com',
  'it-api.cisco.com',
]);

const ALLOWED_PROXY_METHODS = new Set<string>(['GET', 'POST']);

function isAllowedCiscoUrl(rawUrl: string, allowedHosts: Set<string>): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      allowedHosts.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

const ciscoTokenMemoryCache = new Map<string, { data: any; token: string; expiresAtMs: number }>();

async function mintCiscoOAuthToken(
  authUrl: string,
  clientId: string,
  clientSecret: string,
  useCache: boolean,
  forceRefresh = false,
  kv?: EdgeEnv['EDGE_SECURITY_KV']
): Promise<
  | { ok: true; status: number; data: any; token: string }
  | { ok: false; status: number; error: string }
> {
  const tokenHash = await sha256Hex(`${authUrl}:${clientId}:${clientSecret}`);
  const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheUrl = useCache ? `https://cisco-token-cache.internal/${tokenHash}` : null;
  const kvKey = useCache ? `cisco_oauth:${tokenHash}` : null;

  if (useCache && forceRefresh) {
    ciscoTokenMemoryCache.delete(tokenHash);
    if (kv?.delete && kvKey) {
      await kv.delete(kvKey).catch(() => {});
    }
    if (cacheStorage && cacheUrl) {
      await cacheStorage.delete(cacheUrl).catch(() => {});
    }
  }

  if (useCache && !forceRefresh) {
    const memHit = ciscoTokenMemoryCache.get(tokenHash);
    if (memHit && memHit.expiresAtMs - Date.now() > 30_000) {
      const remainingSec = Math.floor((memHit.expiresAtMs - Date.now()) / 1000);
      return {
        ok: true,
        status: 200,
        data: { ...memHit.data, expires_in: remainingSec },
        token: memHit.token,
      };
    }
    if (kv && kvKey) {
      try {
        const kvRaw = await kv.get(kvKey);
        if (kvRaw) {
          const kvData: any = JSON.parse(kvRaw);
          const remainingSec = kvData?.__expires_at_ms
            ? Math.floor((Number(kvData.__expires_at_ms) - Date.now()) / 1000)
            : 0;
          if (kvData?.access_token && remainingSec > 30) {
            const { __expires_at_ms: _omit, ...publicData } = kvData;
            ciscoTokenMemoryCache.set(tokenHash, {
              data: publicData,
              token: String(kvData.access_token),
              expiresAtMs: Number(kvData.__expires_at_ms),
            });
            return {
              ok: true,
              status: 200,
              data: { ...publicData, expires_in: remainingSec },
              token: kvData.access_token,
            };
          }
        }
      } catch {}
    }
    if (cacheStorage && cacheUrl) {
      try {
        const cached = await cacheStorage.match(cacheUrl);
        if (cached) {
          const cachedData: any = await cached.json();
          const remainingSec = cachedData?.__expires_at_ms
            ? Math.floor((Number(cachedData.__expires_at_ms) - Date.now()) / 1000)
            : 0;
          if (cachedData?.access_token && remainingSec > 30) {
            const { __expires_at_ms: _omit, ...publicData } = cachedData;
            ciscoTokenMemoryCache.set(tokenHash, {
              data: publicData,
              token: String(cachedData.access_token),
              expiresAtMs: Number(cachedData.__expires_at_ms),
            });
            return {
              ok: true,
              status: 200,
              data: { ...publicData, expires_in: remainingSec },
              token: cachedData.access_token,
            };
          }
        }
      } catch {}
    }
  }

  const form = new URLSearchParams();
  form.append('grant_type', 'client_credentials');
  form.append('client_id', clientId);
  form.append('client_secret', clientSecret);

  const tokenRes = await fetch(authUrl, {
    method: 'POST',
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(10000)
      : undefined,
    redirect: 'error',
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
    return {
      ok: false,
      status: tokenRes.status || 502,
      error: parsed?.error_description || parsed?.error || `Error autenticando con Cisco ID (${tokenRes.status})`,
    };
  }

  if (useCache) {
    const ttl = Math.max(60, Math.min(3500, (Number(parsed.expires_in) || 3600) - 90));
    const expiresAtMs = Date.now() + ttl * 1000;
    ciscoTokenMemoryCache.set(tokenHash, { data: parsed, token: String(parsed.access_token), expiresAtMs });
    const payloadToCache = {
      ...parsed,
      __expires_at_ms: expiresAtMs,
    };
    if (kv && kvKey) {
      await kv.put(kvKey, JSON.stringify(payloadToCache), { expirationTtl: ttl }).catch(() => {});
    }
    if (cacheStorage && cacheUrl) {
      try {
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
  }

  return { ok: true, status: 200, data: parsed, token: parsed.access_token };
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'POST, OPTIONS'),
  });
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const start = Date.now();
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'POST, OPTIONS');
  try {
    const csrf = verifyEdgeCsrfOrigin(context.request);
    if (!csrf.ok) {
      return new Response(
        JSON.stringify({ success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const env = (context.env || {}) as EdgeEnv;

    // Verificación obligatoria de sesión autenticada en servidor Edge
    const sessionCheck = await verifyEdgeSessionToken(context.request, env);
    if (!sessionCheck.valid) {
      return new Response(
        JSON.stringify({
          success: false,
          error: sessionCheck.error || 'Acceso no autorizado al proxy Cisco.',
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    if (sessionCheck.role === 'viewer') {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Rol viewer sin permisos para operar credenciales Cisco M2M.',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    const proxyRate = await checkEdgeRateLimit(`cisco-proxy:${sessionCheck.username || 'anon'}`, 60, 300, env);
    if (!proxyRate.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Límite de solicitudes al proxy Cisco alcanzado. Reintente en unos minutos.',
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    const bodyRes = await readBoundedJson(context.request, 256 * 1024);
    if (!bodyRes.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          error: bodyRes.error,
        }),
        {
          status: bodyRes.status,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }
    const body: any = bodyRes.data;
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Payload JSON inválido en proxy Cisco M2M.',
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }
    const action = body?.action || 'token';

    const bodyClientId = typeof body?.clientId === 'string' ? body.clientId.trim() : '';
    const bodyClientSecret = typeof body?.clientSecret === 'string' ? body.clientSecret.trim() : '';
    const hasServerCreds = Boolean(env.CISCO_CLIENT_ID && env.CISCO_CLIENT_SECRET);
    const hasCompleteClientCreds = Boolean(bodyClientId && bodyClientSecret);
    const usingServerCreds = Boolean(hasServerCreds && !hasCompleteClientCreds);

    // Aislamiento estricto: jamás mezclar clientId parcial ni authUrl del cliente con credenciales del servidor
    const clientId = usingServerCreds ? String(env.CISCO_CLIENT_ID).trim() : bodyClientId;
    const clientSecret = usingServerCreds ? String(env.CISCO_CLIENT_SECRET).trim() : bodyClientSecret;
    const authUrl = usingServerCreds
      ? (env.CISCO_AUTH_URL || DEFAULT_AUTH_URL).trim()
      : (body?.authUrl || env.CISCO_AUTH_URL || DEFAULT_AUTH_URL).trim();

    if (!isAllowedCiscoUrl(authUrl, ALLOWED_AUTH_HOSTS)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'URL de autenticación Cisco no permitida por el proxy.',
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    if (action === 'token') {
      if (!clientId || !clientSecret) {
        return new Response(
          JSON.stringify({
            success: false,
            error:
              'Credenciales Cisco M2M no configuradas en Cloudflare Pages (CISCO_CLIENT_ID / CISCO_CLIENT_SECRET) ni en la configuración personalizada del usuario.',
          }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          }
        );
      }

      const tokenOutcome = await mintCiscoOAuthToken(
        authUrl,
        clientId,
        clientSecret,
        usingServerCreds,
        Boolean(body?.forceRefresh),
        env.EDGE_SECURITY_KV
      );
      if (tokenOutcome.ok === false) {
        return new Response(
          JSON.stringify({
            success: false,
            httpStatus: tokenOutcome.status,
            latencyMs: Date.now() - start,
            error: 'error' in tokenOutcome ? tokenOutcome.error : 'Error autenticando con Cisco ID.',
          }),
          {
            status: tokenOutcome.status,
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          }
        );
      }

      // Nunca filtrar access_token emitido con secretos de servidor hacia el navegador
      const responseData = usingServerCreds
        ? {
            access_token: SERVER_MANAGED_TOKEN_SENTINEL,
            token_type: tokenOutcome.data?.token_type || 'Bearer',
            expires_in: tokenOutcome.data?.expires_in || 3600,
            scope: tokenOutcome.data?.scope || 'customscope',
          }
        : tokenOutcome.data;

      return new Response(
        JSON.stringify({
          success: true,
          httpStatus: 200,
          latencyMs: Date.now() - start,
          data: responseData,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    if (action === 'request') {
      const targetUrl = String(body?.url || '').trim();
      if (!isAllowedCiscoUrl(targetUrl, ALLOWED_API_HOSTS)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Dominio de destino no permitido por el proxy Cisco.',
          }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          }
        );
      }

      const reqMethod = String(body?.method || 'GET').toUpperCase().trim();
      if (!ALLOWED_PROXY_METHODS.has(reqMethod)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Método HTTP no permitido por el proxy Cisco (${reqMethod}). Solo GET y POST.`,
          }),
          {
            status: 405,
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          }
        );
      }

      let token = String(body?.token || '').trim();
      const usedManagedToken = !token || token === SERVER_MANAGED_TOKEN_SENTINEL;
      if (usedManagedToken && usingServerCreds) {
        let allowed = false;
        try { allowed = allowedCorporateRead(new URL(targetUrl), reqMethod, body?.body ?? body?.data); } catch {}
        if (!allowed) return Response.json({ success: false, error: 'Operación fuera del catálogo corporativo de lectura.' },
          { status: 403, headers: corsHeaders });
      }
      if (usedManagedToken) {
        if (!clientId || !clientSecret) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Credenciales Cisco M2M no configuradas para emitir token en servidor.',
            }),
            {
              status: 401,
              headers: { 'Content-Type': 'application/json', ...corsHeaders },
            }
          );
        }
        const tokenOutcome = await mintCiscoOAuthToken(
          authUrl,
          clientId,
          clientSecret,
          usingServerCreds,
          Boolean(body?.forceRefresh),
          env.EDGE_SECURITY_KV
        );
        if (tokenOutcome.ok === false) {
          return new Response(
            JSON.stringify({
              success: false,
              httpStatus: tokenOutcome.status,
              error: 'error' in tokenOutcome ? tokenOutcome.error : 'Error autenticando con Cisco ID.',
            }),
            {
              status: tokenOutcome.status,
              headers: { 'Content-Type': 'application/json', ...corsHeaders },
            }
          );
        }
        token = tokenOutcome.token;
      }

      const reqHeaders: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      };

      let reqBody: string | undefined = undefined;
      if (reqMethod === 'POST') {
        reqHeaders['Content-Type'] = 'application/json';
        const rawPayload = body?.body ?? body?.data;
        if (rawPayload !== undefined) {
          reqBody = typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload);
          if (new TextEncoder().encode(reqBody).byteLength > 256 * 1024) {
            return new Response(
              JSON.stringify({ success: false, error: 'Payload POST excede el límite permitido (256 KB).' }),
              { status: 413, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
            );
          }
        }
      }

      let apiRes = await fetch(targetUrl, {
        method: reqMethod,
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(15000)
          : undefined,
        redirect: 'error',
        headers: reqHeaders,
        body: reqBody,
      });

      // Invalidar caché OAuth y reintentar 1 vez si Cisco rechaza el token cacheado con 401
      if (apiRes.status === 401 && usedManagedToken && clientId && clientSecret) {
        const refreshedOutcome = await mintCiscoOAuthToken(
          authUrl,
          clientId,
          clientSecret,
          usingServerCreds,
          true,
          env.EDGE_SECURITY_KV
        );
        if (refreshedOutcome.ok) {
          reqHeaders.Authorization = `Bearer ${refreshedOutcome.token}`;
          apiRes = await fetch(targetUrl, {
            method: reqMethod,
            redirect: 'error',
            headers: reqHeaders,
            body: reqBody,
          });
        }
      }

      const rawText = await apiRes.text();
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = { raw: rawText };
      }

      return new Response(
        JSON.stringify({
          success: apiRes.ok,
          httpStatus: apiRes.status,
          latencyMs: Date.now() - start,
          data: parsed,
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            ...corsHeaders,
          },
        }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: `Acción desconocida: ${action}` }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Error interno en proxy Cisco M2M.',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      }
    );
  }
};
