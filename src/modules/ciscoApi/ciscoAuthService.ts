// ============================================================================
// CISCO AUTOMATED - OAUTH2 M2M AUTHENTICATION SERVICE (id.cisco.com)
// Gestiona tokens OAuth2 Client Credentials con caché en memoria + localStorage,
// puente nativo PyWebView (.exe) y proxy Cloudflare Pages Functions (/api/cisco-proxy)
// ============================================================================

import { CiscoOAuthTokenResponse, CiscoApiConfig } from './types';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../security/edgeSessionService';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';

const LEGACY_TOKEN_CACHE_KEY = 'cisco_oauth_token_v2';
const CONFIG_CACHE_KEY = 'cisco_api_config_v2';
const SESSION_SECRET_KEY = 'cisco_api_session_secret_v1';

// Secreto M2M vive solo en memoria o sessionStorage de la pestaña actual (nunca en localStorage)
let memoryClientSecret = '';

function readSessionSecret(): string {
  if (memoryClientSecret) return memoryClientSecret;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const s = sessionStorage.getItem(SESSION_SECRET_KEY);
      if (s) {
        memoryClientSecret = s.trim();
        return memoryClientSecret;
      }
    }
  } catch {}
  return '';
}

export const DEFAULT_CISCO_CONFIG: CiscoApiConfig = {
  clientId: ((import.meta as any).env?.VITE_CISCO_CLIENT_ID || '').trim(),
  clientSecret: '',
  authUrl:
    (import.meta as any).env?.VITE_CISCO_AUTH_URL ||
    'https://id.cisco.com/oauth2/default/v1/token',
  gatewayBaseUrl: 'https://apix.cisco.com',
  cxCustomerId: '',
  commerceEnvironment: 'POE',
};

export function getCiscoConfig(): CiscoApiConfig {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_CISCO_CONFIG, clientSecret: readSessionSecret() };
  }
  try {
    // Limpiar cualquier token o secreto legado previamente persistido en Web Storage
    localStorage.removeItem(LEGACY_TOKEN_CACHE_KEY);
    const raw = localStorage.getItem(CONFIG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CiscoApiConfig>;
      if (parsed.clientSecret) {
        if (!memoryClientSecret) {
          memoryClientSecret = String(parsed.clientSecret).trim();
        }
        const cleaned = { ...parsed };
        delete cleaned.clientSecret;
        localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(cleaned));
      }
      return {
        clientId: parsed.clientId?.trim() || DEFAULT_CISCO_CONFIG.clientId,
        clientSecret: readSessionSecret(),
        authUrl: parsed.authUrl?.trim() || DEFAULT_CISCO_CONFIG.authUrl,
        gatewayBaseUrl: parsed.gatewayBaseUrl?.trim() || DEFAULT_CISCO_CONFIG.gatewayBaseUrl,
        cxCustomerId: parsed.cxCustomerId?.trim() || '',
        commerceEnvironment: parsed.commerceEnvironment || DEFAULT_CISCO_CONFIG.commerceEnvironment,
      };
    }
  } catch {
    // Fallback a configuración por defecto
  }
  return { ...DEFAULT_CISCO_CONFIG, clientSecret: memoryClientSecret };
}

export function saveCiscoConfig(cfg: Partial<CiscoApiConfig>): CiscoApiConfig {
  const current = getCiscoConfig();
  const nextSecret = (cfg.clientSecret ?? current.clientSecret ?? '').trim();
  memoryClientSecret = nextSecret;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (nextSecret) {
        sessionStorage.setItem(SESSION_SECRET_KEY, nextSecret);
      } else {
        sessionStorage.removeItem(SESSION_SECRET_KEY);
      }
    }
  } catch {}

  const updated: CiscoApiConfig = {
    ...current,
    ...cfg,
    clientId: (cfg.clientId ?? current.clientId).trim() || DEFAULT_CISCO_CONFIG.clientId,
    clientSecret: nextSecret,
    authUrl: (cfg.authUrl ?? current.authUrl).trim() || DEFAULT_CISCO_CONFIG.authUrl,
    gatewayBaseUrl:
      (cfg.gatewayBaseUrl ?? current.gatewayBaseUrl)?.trim() || 'https://apix.cisco.com',
    cxCustomerId: (cfg.cxCustomerId ?? current.cxCustomerId ?? '').trim(),
    commerceEnvironment: cfg.commerceEnvironment ?? current.commerceEnvironment ?? 'POE',
  };

  if (typeof localStorage !== 'undefined') {
    try {
      const toPersist: Partial<CiscoApiConfig> = { ...updated };
      delete toPersist.clientSecret;
      localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(toPersist));
      localStorage.removeItem(LEGACY_TOKEN_CACHE_KEY);
    } catch {
      // Ignorar errores de cuota
    }
  }
  memoryToken = null;
  return updated;
}

export interface CachedTokenRecord {
  token: string;
  tokenType: string;
  scope: string;
  expiresAt: number;
  transportMode: 'desktop_bridge' | 'cloudflare_edge_proxy' | 'direct_fetch';
}

let memoryToken: CachedTokenRecord | null = null;
let inFlightTokenPromise: Promise<CachedTokenRecord> | null = null;

export function clearCiscoTokenCache(): void {
  memoryToken = null;
  inFlightTokenPromise = null;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(LEGACY_TOKEN_CACHE_KEY);
    } catch {}
  }
}

export async function getCiscoAccessTokenWithMeta(
  forceRefresh = false
): Promise<CachedTokenRecord> {
  const now = Date.now();
  if (!forceRefresh && memoryToken && memoryToken.expiresAt > now + 60000) {
    return memoryToken;
  }
  if (!forceRefresh && inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  const runFetchToken = async (): Promise<CachedTokenRecord> => {
  const cfg = getCiscoConfig();

  // 1. Modo Desktop Portable (.exe via PyWebView Python Bridge)
  if (typeof window !== 'undefined' && (window as any).pywebview?.api) {
    const pyApi = (window as any).pywebview.api;
    if (cfg.clientId && cfg.clientSecret && typeof pyApi.get_cisco_token === 'function') {
      try {
        const res = await pyApi.get_cisco_token(
          cfg.clientId,
          cfg.clientSecret,
          cfg.authUrl
        );
        if (res && res.access_token) {
          const record: CachedTokenRecord = {
            token: res.access_token,
            tokenType: res.token_type || 'Bearer',
            scope: res.scope || 'customscope',
            expiresAt: Date.now() + (Number(res.expires_in) || 3600) * 1000,
            transportMode: 'desktop_bridge',
          };
          memoryToken = record;
          return record;
        }
      } catch (e) {
        console.warn('[CiscoAuth] PyWebView token fallback:', e);
      }
    }
    if (typeof pyApi.edge_cisco_proxy === 'function') {
      const edgeRes = await pyApi.edge_cisco_proxy(
        JSON.stringify({
          action: 'token',
          ...(cfg.clientId && cfg.clientSecret
            ? { clientId: cfg.clientId, clientSecret: cfg.clientSecret }
            : {}),
          authUrl: cfg.authUrl,
        }),
        getEdgeSessionToken() || ''
      );
      if (edgeRes?.success && edgeRes?.data?.access_token) {
        const data = edgeRes.data as CiscoOAuthTokenResponse;
        const record: CachedTokenRecord = {
          token: data.access_token,
          tokenType: data.token_type || 'Bearer',
          scope: data.scope || 'customscope',
          expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
          transportMode: 'cloudflare_edge_proxy',
        };
        memoryToken = record;
        return record;
      }
      if (edgeRes?.error) {
        throw new Error(edgeRes.error);
      }
    }
  }

  // 2. Modo Navegador Web (Cloudflare Pages Edge Proxy para evitar error 401 Origin / CORS de Okta)
  if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
    const hasCompleteCustomCreds = Boolean(cfg.clientId && cfg.clientSecret);
    let proxyRes: Response;
    try {
      proxyRes = await fetch(resolveEdgeApiUrl('/api/cisco-proxy'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
        body: JSON.stringify({
          action: 'token',
          ...(hasCompleteCustomCreds
            ? { clientId: cfg.clientId, clientSecret: cfg.clientSecret }
            : {}),
          authUrl: cfg.authUrl,
        }),
      });
    } catch (err: any) {
      if (!cfg.clientId || !cfg.clientSecret) {
        throw new Error(err?.message || 'No se pudo conectar con /api/cisco-proxy.');
      }
      proxyRes = null as any;
    }

    if (proxyRes) {
      if (proxyRes.ok) {
        const proxyJson: any = await proxyRes.json().catch(() => null);
        if (proxyJson?.success && proxyJson?.data?.access_token) {
          const data = proxyJson.data as CiscoOAuthTokenResponse;
          const record: CachedTokenRecord = {
            token: data.access_token,
            tokenType: data.token_type || 'Bearer',
            scope: data.scope || 'customscope',
            expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
            transportMode: 'cloudflare_edge_proxy',
          };
          memoryToken = record;
          return record;
        }
        throw new Error(proxyJson?.error || 'Respuesta inválida de /api/cisco-proxy.');
      }
      const errBody: any = await proxyRes.json().catch(() => ({}));
      throw new Error(
        errBody?.error ||
          `Error HTTP ${proxyRes.status} en /api/cisco-proxy (autenticación Cisco M2M).`
      );
    }
  }

  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error('Credenciales Cisco M2M no configuradas.');
  }

  // 3. Solicitud directa OAuth2 Client Credentials (Node CLI / Server / Fallback)
  const body = new URLSearchParams();
  body.append('grant_type', 'client_credentials');
  body.append('client_id', cfg.clientId);
  body.append('client_secret', cfg.clientSecret);

  const response = await fetch(cfg.authUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Cisco Auth Error [${response.status}]: ${errorText}`);
  }

  const data = (await response.json()) as CiscoOAuthTokenResponse;
  const record: CachedTokenRecord = {
    token: data.access_token,
    tokenType: data.token_type || 'Bearer',
    scope: data.scope || 'customscope',
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    transportMode: 'direct_fetch',
  };

  memoryToken = record;
  return record;
  };

  if (forceRefresh) {
    return runFetchToken();
  }

  inFlightTokenPromise = runFetchToken().finally(() => {
    inFlightTokenPromise = null;
  });
  return inFlightTokenPromise;
}

export async function getCiscoAccessToken(forceRefresh = false): Promise<string> {
  const record = await getCiscoAccessTokenWithMeta(forceRefresh);
  return record.token;
}
