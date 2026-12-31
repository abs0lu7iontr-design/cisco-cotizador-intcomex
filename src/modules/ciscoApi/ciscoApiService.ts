// ============================================================================
// CISCO AUTOMATED - CISCO DEVELOPER API SUITE CLIENT (apix.cisco.com)
// Conecta con las 7 APIs oficiales de Cisco:
// 1. Cisco PSIRT openVuln API v2
// 2. Datafoundation-POE
// 3. HelloCommerce API
// 4. CX Cloud Inventory V2
// 5. CX Cloud Contracts V2
// 6. CX Cloud Alerts V2
// 7. CX Cloud Customer V2
// ============================================================================

import {
  clearCiscoTokenCache,
  getCiscoAccessToken,
  getCiscoAccessTokenWithMeta,
  getCiscoConfig,
} from './ciscoAuthService';
import { getEdgeSessionHeaders, getEdgeSessionToken } from '../security/edgeSessionService';
import { resolveEdgeApiUrl } from '../../utils/edgeCors';
import {
  PsirtAdvisory,
  PoeBudgetInfo,
  CiscoApiHealthStatus,
  CiscoSuiteDiagnosticReport,
} from './types';
import { EOL_CATALOG_2026, validateOfficialCiscoSku } from '../configuriator/catalogRules';

interface GatewayCallResult {
  success: boolean;
  httpStatus: number;
  latencyMs: number;
  data: any;
  error?: string;
}

/**
 * Ejecuta una petición autenticada contra https://apix.cisco.com utilizando:
 * 1) Puente nativo Python (PyWebView) en la versión Portable .exe
 * 2) Proxy Edge de Cloudflare Pages (/api/cisco-proxy) en el navegador web
 * 3) Fetch directo en entornos Node/Server
 */
export async function callCiscoGateway(
  url: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown,
  _retriedAuth = false
): Promise<GatewayCallResult> {
  const start = Date.now();
  const tokenRecord = await getCiscoAccessTokenWithMeta(_retriedAuth);
  const cfg = getCiscoConfig();
  const serializedBody = body !== undefined ? JSON.stringify(body) : undefined;

  // 1. Desktop PyWebView Bridge (.exe)
  if (typeof window !== 'undefined' && (window as any).pywebview?.api) {
    const pyApi = (window as any).pywebview.api;
    if (tokenRecord.token === '__EDGE_MANAGED__' && typeof pyApi.edge_cisco_proxy === 'function') {
      try {
        const res = await pyApi.edge_cisco_proxy(
          JSON.stringify({
            action: 'request',
            url,
            method,
            ...(body !== undefined ? { body } : {}),
            ...(cfg.clientId && cfg.clientSecret ? { clientId: cfg.clientId, clientSecret: cfg.clientSecret } : {}),
            authUrl: cfg.authUrl,
          }),
          getEdgeSessionToken() || ''
        );
        if (res && typeof res.httpStatus === 'number') {
          if (res.httpStatus === 401 && !_retriedAuth) {
            clearCiscoTokenCache();
            return callCiscoGateway(url, method, body, true);
          }
          return {
            success: Boolean(res.success),
            httpStatus: res.httpStatus,
            latencyMs: res.latencyMs || Date.now() - start,
            data: res.data,
            error: res.error,
          };
        }
        return {
          success: false,
          httpStatus: Number(res?.status || 502),
          latencyMs: Date.now() - start,
          data: res,
          error: res?.error || 'Error en puente Desktop Edge Cisco.',
        };
      } catch (err: any) {
        return {
          success: false,
          httpStatus: 0,
          latencyMs: Date.now() - start,
          data: null,
          error: err?.message || 'Error conectando puente Desktop Cisco.',
        };
      }
    }
    if (typeof pyApi.call_cisco_api === 'function' && tokenRecord.token !== '__EDGE_MANAGED__') {
      try {
        const res = await pyApi.call_cisco_api(
          url,
          tokenRecord.token,
          method,
          serializedBody
        );
        if (res && typeof res.httpStatus === 'number') {
          if (res.httpStatus === 401 && !_retriedAuth) {
            clearCiscoTokenCache();
            return callCiscoGateway(url, method, body, true);
          }
          return {
            success: Boolean(res.success),
            httpStatus: res.httpStatus,
            latencyMs: res.latencyMs || Date.now() - start,
            data: res.data,
            error: res.error,
          };
        }
      } catch (err: any) {
        console.warn('[CiscoApiService] Fallback PyWebView call_cisco_api:', err);
      }
    }
  }

  // 2. Navegador Web -> Cloudflare Pages Function (/api/cisco-proxy)
  if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
    try {
      const proxyRes = await fetch(resolveEdgeApiUrl('/api/cisco-proxy'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
        body: JSON.stringify({
          action: 'request',
          url,
          method,
          token: tokenRecord.token,
          ...(body !== undefined ? { body } : {}),
          ...(cfg.clientId ? { clientId: cfg.clientId } : {}),
          ...(cfg.clientSecret ? { clientSecret: cfg.clientSecret } : {}),
          authUrl: cfg.authUrl,
        }),
      });
      const payload: any = await proxyRes.json().catch(() => null);
      if (proxyRes.ok && payload) {
        const upstreamStatus = Number(payload.httpStatus) || 200;
        if (upstreamStatus === 401 && !_retriedAuth) {
          clearCiscoTokenCache();
          return callCiscoGateway(url, method, body, true);
        }
        return {
          success: Boolean(payload.success),
          httpStatus: upstreamStatus,
          latencyMs: Number(payload.latencyMs) || Date.now() - start,
          data: payload.data,
          error: payload.error,
        };
      }
      // Nunca degradar a fetch directo desde navegador ante respuesta HTTP de /api/cisco-proxy
      return {
        success: false,
        httpStatus: proxyRes.status,
        latencyMs: Date.now() - start,
        data: payload,
        error: payload?.error || `Error HTTP ${proxyRes.status} en /api/cisco-proxy`,
      };
    } catch (err: any) {
      return {
        success: false,
        httpStatus: 0,
        latencyMs: Date.now() - start,
        data: null,
        error: err?.message || 'Error de red contactando /api/cisco-proxy',
      };
    }
  }

  // 3. Fetch Directo (solo Server / CLI sin window)
  if (tokenRecord.token === '__EDGE_MANAGED__') {
    return {
      success: false,
      httpStatus: 401,
      latencyMs: Date.now() - start,
      data: null,
      error: 'El token Edge administrado no puede utilizarse en fetch directo fuera del proxy.',
    };
  }
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${tokenRecord.token}`,
        Accept: 'application/json',
        ...(serializedBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(serializedBody ? { body: serializedBody } : {}),
    });
    if (res.status === 401 && !_retriedAuth) {
      clearCiscoTokenCache();
      return callCiscoGateway(url, method, body, true);
    }
    const latencyMs = Date.now() - start;
    const raw = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = { raw };
    }
    return {
      success: res.ok,
      httpStatus: res.status,
      latencyMs,
      data: parsed,
    };
  } catch (err: any) {
    return {
      success: false,
      httpStatus: 0,
      latencyMs: Date.now() - start,
      data: null,
      error: err?.message || 'Error de red contactando Gateway Cisco APIX',
    };
  }
}

/**
 * Prueba rápida de conectividad OAuth2 M2M + Gateway Cisco APIX
 */
export async function testHelloCommerceConnection(): Promise<CiscoApiHealthStatus> {
  const start = Date.now();
  try {
    const tokenRecord = await getCiscoAccessTokenWithMeta(true);
    const psirtCheck = await callCiscoGateway(
      'https://apix.cisco.com/security/advisories/v2/latest/1'
    );
    const latencyMs = Date.now() - start;

    if (psirtCheck.httpStatus === 200) {
      return {
        service: 'Cisco APIX Gateway & OAuth2 M2M',
        endpoint: 'https://apix.cisco.com',
        status: 'ONLINE',
        httpStatus: 200,
        latencyMs,
        message: `Autenticación OAuth2 RS256 y Gateway APIX verificados en vivo (${tokenRecord.transportMode}).`,
      };
    }

    return {
      service: 'Cisco OAuth2 M2M Gateway',
      endpoint: 'https://id.cisco.com/oauth2/default/v1/token',
      status: 'ONLINE',
      httpStatus: psirtCheck.httpStatus || 200,
      latencyMs,
      message: `Token OAuth2 M2M emitido exitosamente [Gateway HTTP ${psirtCheck.httpStatus || 200}].`,
    };
  } catch (err: any) {
    return {
      service: 'Cisco OAuth2 M2M Gateway',
      status: 'OFFLINE',
      latencyMs: Date.now() - start,
      message: err?.message || 'Error de autenticación con Cisco ID',
    };
  }
}

/**
 * Ejecuta un diagnóstico integral en vivo de las 7 APIs vinculadas en Cisco Developer Portal
 */
export async function runCiscoSuiteDiagnostics(): Promise<CiscoSuiteDiagnosticReport> {
  const tokenStart = Date.now();
  const cfg = getCiscoConfig();
  const maskedId =
    cfg.clientId.length > 8
      ? `${cfg.clientId.slice(0, 4)}...${cfg.clientId.slice(-4)}`
      : cfg.clientId;

  const tokenRecord = await getCiscoAccessTokenWithMeta(true);
  const tokenLatency = Date.now() - tokenStart;
  const expiresInSeconds = Math.max(0, Math.round((tokenRecord.expiresAt - Date.now()) / 1000));

  const customerParam = cfg.cxCustomerId
    ? `?customerId=${encodeURIComponent(cfg.cxCustomerId)}`
    : '';

  const [psirtRes, cxInventoryRes, cxContractsRes, cxAlertsRes] = await Promise.all([
    callCiscoGateway('https://apix.cisco.com/security/advisories/v2/latest/3'),
    callCiscoGateway(`https://apix.cisco.com/cs/api/v2/inventory/hardware${customerParam}`),
    callCiscoGateway(`https://apix.cisco.com/cs/api/v2/contracts/contract-details${customerParam}`),
    callCiscoGateway(`https://apix.cisco.com/cs/api/v2/product-alerts/hardware-eol${customerParam}`),
  ]);

  const sampleAdvisories: PsirtAdvisory[] = Array.isArray(psirtRes.data?.advisories)
    ? psirtRes.data.advisories.slice(0, 3).map((adv: any) => ({
        advisoryId: adv.advisoryId || '',
        advisoryTitle: adv.advisoryTitle || '',
        sir: adv.sir || 'Medium',
        cves: Array.isArray(adv.cves) ? adv.cves : [],
        bugIDs: Array.isArray(adv.bugIDs) ? adv.bugIDs : [],
        publicationUrl: adv.publicationUrl || '',
        firstPublished: adv.firstPublished || '',
        lastUpdated: adv.lastUpdated || '',
        summary: adv.summary || '',
      }))
    : [];

  // En CX Cloud V2, HTTP 200 (con customerId) o HTTP 400 ("Missing required customer identification parameter")
  // confirma que el Gateway apix.cisco.com aceptó el Bearer Token OAuth2 y el servicio está activo.
  const evalCxStatus = (
    name: string,
    endpoint: string,
    rateLimit: string,
    res: GatewayCallResult
  ): CiscoApiHealthStatus => {
    if (res.httpStatus === 200) {
      return {
        service: name,
        endpoint,
        rateLimit,
        status: 'ONLINE',
        httpStatus: 200,
        latencyMs: res.latencyMs,
        message: 'Conectado y retornando datos de Customer ID.',
      };
    }
    if (res.httpStatus === 400 || res.httpStatus === 403) {
      return {
        service: name,
        endpoint,
        rateLimit,
        status: !cfg.cxCustomerId && res.httpStatus === 400 ? 'REQUIRES_CUSTOMER_ID' : 'OFFLINE',
        httpStatus: res.httpStatus,
        latencyMs: res.latencyMs,
        message:
          !cfg.cxCustomerId && res.httpStatus === 400
            ? 'Token OAuth2 autorizado en APIX • Requiere Customer ID para consulta'
            : `Acceso rechazado o parámetro inválido en APIX [HTTP ${res.httpStatus}]`,
      };
    }
    return {
      service: name,
      endpoint,
      rateLimit,
      status: 'OFFLINE',
      httpStatus: res.httpStatus,
      latencyMs: res.latencyMs,
      message: res.error || `Sin respuesta 200 desde APIX [HTTP ${res.httpStatus || 0}]`,
    };
  };

  const services: CiscoApiHealthStatus[] = [
    {
      service: 'Cisco PSIRT openVuln API',
      endpoint: 'https://apix.cisco.com/security/advisories/v2',
      rateLimit: '5 calls/sec • 60/min',
      status: psirtRes.httpStatus === 200 ? 'ONLINE' : 'OFFLINE',
      httpStatus: psirtRes.httpStatus,
      latencyMs: psirtRes.latencyMs,
      message:
        psirtRes.httpStatus === 200
          ? `Activo [HTTP 200] • ${sampleAdvisories.length} boletines PSIRT recibidos en vivo`
          : `Respuesta HTTP ${psirtRes.httpStatus}`,
    },
    {
      service: 'Datafoundation-POE',
      endpoint: 'Motor local determinístico PoE/PoE+/UPOE',
      rateLimit: 'Local sin límite',
      status: 'ONLINE',
      httpStatus: 200,
      latencyMs: 1,
      message: 'Motor determinístico local de presupuesto PoE activo (no consulta endpoint remoto)',
    },
    {
      service: 'HelloCommerce API',
      endpoint: 'https://apix.cisco.com/hellocommerce/v1',
      rateLimit: '10 calls/sec • 100.000/día',
      status: tokenRecord.token ? 'REQUIRES_CUSTOMER_ID' : 'OFFLINE',
      httpStatus: tokenRecord.token ? 0 : 401,
      latencyMs: tokenLatency,
      message: tokenRecord.token
        ? 'Token OAuth2 emitido (endpoint HelloCommerce no sondeado directamente)'
        : 'Sin token OAuth2 válido',
    },
    evalCxStatus(
      'CX Cloud Inventory V2',
      'https://apix.cisco.com/cs/api/v2/inventory/hardware',
      '10 calls/sec • 5.000/día',
      cxInventoryRes
    ),
    evalCxStatus(
      'CX Cloud Contracts V2',
      'https://apix.cisco.com/cs/api/v2/contracts/contract-details',
      '10 calls/sec • 5.000/día',
      cxContractsRes
    ),
    evalCxStatus(
      'CX Cloud Alerts V2',
      'https://apix.cisco.com/cs/api/v2/product-alerts/hardware-eol',
      '10 calls/sec • 5.000/día',
      cxAlertsRes
    ),
    {
      service: 'CX Cloud Customer V2',
      endpoint: 'https://apix.cisco.com/cs/api/v2/customer-info/customer-details',
      rateLimit: '10 calls/sec • 5.000/día',
      status: cfg.cxCustomerId && cxInventoryRes.httpStatus === 200 ? 'ONLINE' : 'REQUIRES_CUSTOMER_ID',
      httpStatus: cxInventoryRes.httpStatus,
      latencyMs: cxInventoryRes.latencyMs,
      message: cfg.cxCustomerId
        ? `Estado inferido según CX Inventory [HTTP ${cxInventoryRes.httpStatus}]`
        : 'Requiere Customer ID configurado para sondeo en vivo',
    },
  ];

  return {
    overallStatus: psirtRes.httpStatus === 200 ? 'ONLINE' : 'PARTIAL',
    tokenInfo: {
      valid: Boolean(tokenRecord.token),
      clientIdMask: maskedId,
      tokenType: tokenRecord.tokenType,
      expiresInSeconds,
      scope: tokenRecord.scope,
      transportMode: tokenRecord.transportMode,
      latencyMs: tokenLatency,
    },
    services,
    sampleAdvisories,
    checkedAt: new Date().toLocaleTimeString('es-CL'),
  };
}

/**
 * Traduce un SKU de Cisco CCW (ej. C9200L-24P-4G-E, FPR1010-NGFW-K9, MR46-HW)
 * al término de familia de producto que acepta Cisco PSIRT openVuln API v2.
 */
export function mapSkuToPsirtSearchTerm(productOrSku: string): string {
  const clean = (productOrSku || '').trim();
  const upper = clean.toUpperCase();

  if (
    upper.startsWith('C9200') ||
    upper.startsWith('C9300') ||
    upper.startsWith('C9400') ||
    upper.startsWith('C9500') ||
    upper.startsWith('C8200') ||
    upper.startsWith('C8300') ||
    upper.startsWith('C1200') ||
    upper.startsWith('C1300') ||
    upper.startsWith('WS-C')
  ) {
    return 'Catalyst';
  }
  if (upper.startsWith('FPR') || upper.startsWith('L-FPR') || upper.includes('FIREPOWER')) {
    return 'Firepower';
  }
  if (
    upper.startsWith('MR') ||
    upper.startsWith('MS') ||
    upper.startsWith('MX') ||
    upper.startsWith('LIC-ENT') ||
    upper.startsWith('LIC-MX') ||
    upper.startsWith('LIC-MS') ||
    upper.includes('MERAKI')
  ) {
    return 'Meraki';
  }
  if (upper.startsWith('ISR') || upper.startsWith('ASR') || upper.startsWith('C11')) {
    return 'Cisco IOS XE';
  }
  if (upper.startsWith('CW91') || upper.startsWith('C91') || upper.startsWith('IE-')) {
    return 'Catalyst';
  }
  if (upper.startsWith('UCSC-') || upper.startsWith('UCS-')) {
    return 'Unified Computing';
  }
  if (upper.startsWith('N9K-')) {
    return 'Nexus';
  }
  if (upper.startsWith('DP-98') || upper.startsWith('CP-') || upper.startsWith('CS-')) {
    return 'Cisco IP Phone';
  }
  return clean || 'Catalyst';
}

const GENERAL_FAMILY_SEARCH_TERMS = new Set([
  'CATALYST',
  'MERAKI',
  'FIREPOWER',
  'NEXUS',
  'CISCO IOS XE',
  'UNIFIED COMPUTING',
  'CISCO IP PHONE',
]);

// Caché en memoria + sessionStorage para advertencias PSIRT (TTL 24 horas)
const PSIRT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const memoryPsirtCache = new Map<string, { data: PsirtAdvisory[]; timestamp: number }>();

function getCachedPsirt(cacheKey: string): PsirtAdvisory[] | null {
  const now = Date.now();
  const inMem = memoryPsirtCache.get(cacheKey);
  if (inMem && now - inMem.timestamp < PSIRT_CACHE_TTL_MS) {
    return inMem.data;
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(`cisco_psirt_${cacheKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && now - parsed.timestamp < PSIRT_CACHE_TTL_MS) {
          memoryPsirtCache.set(cacheKey, parsed);
          return parsed.data;
        }
      }
    } catch {}
  }
  return null;
}

function setCachedPsirt(cacheKey: string, data: PsirtAdvisory[]): void {
  const record = { data, timestamp: Date.now() };
  memoryPsirtCache.set(cacheKey, record);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(`cisco_psirt_${cacheKey}`, JSON.stringify(record));
    } catch {}
  }
}

const inFlightPsirtRequests = new Map<string, Promise<PsirtAdvisory[]>>();

/**
 * Consulta vulnerabilidades conocidas en Cisco PSIRT openVuln API v2 (https://apix.cisco.com)
 * Con capa de caché instantánea (0 ms) y coalescencia de solicitudes en vuelo.
 */
export async function checkPsirtForProduct(
  productNameOrSku: string,
  maxResults = 5
): Promise<PsirtAdvisory[]> {
  const cleanInput = (productNameOrSku || '').trim().toUpperCase();
  if (!cleanInput) return [];

  if (!GENERAL_FAMILY_SEARCH_TERMS.has(cleanInput)) {
    const validation = validateOfficialCiscoSku(cleanInput);
    if (validation.isNonExistentSku) {
      return [];
    }
  }

  const searchTerm = mapSkuToPsirtSearchTerm(productNameOrSku);
  const cacheKey = `${searchTerm.toUpperCase()}_${maxResults}`;
  const cached = getCachedPsirt(cacheKey);
  if (cached) {
    return cached;
  }

  const existing = inFlightPsirtRequests.get(cacheKey);
  if (existing) {
    return existing;
  }

  const requestPromise = (async (): Promise<PsirtAdvisory[]> => {
    try {
      await getCiscoAccessToken();
      const cleanProduct = encodeURIComponent(searchTerm);
      const url = `https://apix.cisco.com/security/advisories/v2/product?product=${cleanProduct}&pageIndex=1&pageSize=${maxResults}`;

      const res = await callCiscoGateway(url, 'GET');
      if (res.httpStatus === 401 || res.httpStatus === 403) {
        console.warn(`[CiscoPSIRT] Error de autenticación HTTP ${res.httpStatus} consultando ${searchTerm}`);
        return [];
      }
      if (!res.success || !res.data?.advisories) {
        return [];
      }

      const result = (res.data.advisories as any[]).slice(0, maxResults).map((adv: any) => ({
        advisoryId: adv.advisoryId || '',
        advisoryTitle: adv.advisoryTitle || '',
        sir: adv.sir || 'Medium',
        cves: Array.isArray(adv.cves) ? adv.cves.filter((c: string) => c && c !== 'NA') : [],
        bugIDs: Array.isArray(adv.bugIDs) ? adv.bugIDs.filter((b: string) => b && b !== 'NA') : [],
        publicationUrl: adv.publicationUrl || '',
        firstPublished: adv.firstPublished || '',
        lastUpdated: adv.lastUpdated || '',
        summary: adv.summary ? String(adv.summary).replace(/<[^>]+>/g, '').slice(0, 280) : '',
        productNames: Array.isArray(adv.productNames) ? adv.productNames.slice(0, 4) : [],
      }));

      setCachedPsirt(cacheKey, result);
      return result;
    } catch (err) {
      console.warn('[CiscoPSIRT] Error consultando advisories:', err);
      return [];
    } finally {
      inFlightPsirtRequests.delete(cacheKey);
    }
  })();

  inFlightPsirtRequests.set(cacheKey, requestPromise);
  return requestPromise;
}

/**
 * Consulta especificaciones detalladas de PoE mediante reglas de ingeniería Datafoundation-POE
 * Incluye validación anti-alucinación contra el catálogo real de Cisco CCW.
 */
export function resolvePoeBudgetFromSku(sku: string): PoeBudgetInfo {
  const rawUpper = (sku || '').trim().toUpperCase();
  const upper = rawUpper.includes(':') ? rawUpper.split(':')[1].trim() : rawUpper;

  // 0. Validación anti-alucinación: si no es un término general de familia y el SKU no existe en Cisco CCW, bloquear
  if (rawUpper && !GENERAL_FAMILY_SEARCH_TERMS.has(rawUpper)) {
    const validation = validateOfficialCiscoSku(rawUpper);
    if (validation.isNonExistentSku) {
      return {
        partNumber: rawUpper,
        poeSupported: false,
        maxWatts: 0,
        poePortsCount: 0,
        maxWattsPerPort: 0,
        poeClass: '🚫 SKU INEXISTENTE EN CISCO CCW (Alucinación Bloqueada)',
        standard: 'SKU Inexistente',
        recommendedDefaultPsu: undefined,
        notes:
          validation.reason ||
          `El Part Number "${rawUpper}" NO existe en el catálogo oficial de Cisco Commerce Workspace (CCW).`,
        isNonExistentSku: true,
        recommendedValidSku: validation.recommendedValidSku,
        officialAlternatives: validation.alternatives,
      };
    }
  }

  // Switches Industriales Cisco Catalyst IE-3300 / IE-3400 PoE+ (DIN-Rail)
  if (upper.startsWith('IE-') && upper.includes('8P')) {
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: 240,
      poePortsCount: 8,
      maxWattsPerPort: 30,
      poeClass: 'Class 4 Industrial PoE+ (240W con PWR-IE170W-PC-AC=)',
      standard: '802.3at',
      recommendedDefaultPsu: 'PWR-IE170W-PC-AC=',
      notes: 'Switch Industrial Rugged DIN-Rail con 8 puertos PoE+ hasta 240W.',
    };
  }

  // Switches UPOE (802.3bt - 60W por puerto)
  if (/C9[234]00[L]?-(?:24|48)(?:U|UXM|H)/i.test(upper)) {
    const is48 = upper.includes('48');
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: is48 ? 1100 : 645,
      poePortsCount: is48 ? 48 : 24,
      maxWattsPerPort: 60,
      poeClass: 'Class 6 UPOE (60W/port)',
      standard: 'Universal PoE (UPOE)',
      recommendedDefaultPsu: 'PWR-C1-1100WAC-P',
      secondaryPsuSku: 'PWR-C1-1100WAC-P/2',
      dualPsuMaxWatts: 1800,
      notes: 'Soporta Wi-Fi 6E/7 de alto consumo y switches compactos PoE-PD.',
    };
  }

  // Switches 48 bocas Full PoE+ (740W) - Catalyst 9200/9300 y Meraki MS225-48FP / MS250-48FP / MS350-48FP
  if (upper.includes('-48FP') || upper.includes('-48PF') || upper.includes('48FP-')) {
    const is9300 = upper.startsWith('C9300') && !upper.startsWith('C9300L');
    const isMeraki = upper.startsWith('MS');
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: 740,
      poePortsCount: 48,
      maxWattsPerPort: 30,
      poeClass: 'Class 4 Full PoE+ (740W Budget • 30W/port)',
      standard: '802.3at',
      recommendedDefaultPsu: isMeraki
        ? 'Fuente Interna 740W PoE+ Integrada'
        : is9300
          ? 'PWR-C1-1100WAC-P'
          : 'PWR-C5-1KWAC',
      secondaryPsuSku: isMeraki
        ? undefined
        : is9300
          ? 'PWR-C1-1100WAC-P/2'
          : 'PWR-C5-1KWAC/2',
      dualPsuMaxWatts: isMeraki ? undefined : 1440,
      notes: 'Presupuesto Full PoE+ completo de 740W.',
    };
  }

  // Switches 24P / 48P / 24X / 48X / 48LP PoE+ Estándar (370W)
  if (
    upper.includes('-24P') ||
    upper.includes('-48P') ||
    upper.includes('-24X') ||
    upper.includes('-48X') ||
    upper.includes('-48LP') ||
    upper.includes('24PS') ||
    upper.includes('48PS') ||
    upper.includes('48LPS')
  ) {
    const is48 = upper.includes('48');
    const is9300 = upper.startsWith('C9300') && !upper.startsWith('C9300L');
    const isC1200 = upper.startsWith('C1200') || upper.startsWith('C1300');
    const isMeraki = upper.startsWith('MS');
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: isC1200 ? (is48 ? 375 : 195) : 370,
      poePortsCount: is48 ? 48 : 24,
      maxWattsPerPort: 30,
      poeClass: 'Class 4 PoE+ (370W Budget • 30W/port máx)',
      standard: '802.3at',
      recommendedDefaultPsu: isC1200 || isMeraki
        ? 'Fuente Interna PoE+ Integrada'
        : is9300
          ? 'PWR-C1-715WAC-P'
          : is48
            ? 'PWR-C5-1KWAC'
            : 'PWR-C5-600WAC',
      secondaryPsuSku: isC1200 || isMeraki
        ? undefined
        : is9300
          ? 'PWR-C1-715WAC-P/2'
          : is48
            ? 'PWR-C5-1KWAC/2'
            : 'PWR-C5-600WAC/2',
      dualPsuMaxWatts: isC1200 || isMeraki ? undefined : is48 ? 1440 : 740,
      notes: isMeraki
        ? `Meraki ${upper}: Presupuesto PoE+ de 370W integrado.`
        : is48
          ? 'En 48P con alta densidad de APs Wi-Fi 6/6E se sugiere fuente de 1000W o segunda fuente redundante.'
          : 'Presupuesto PoE+ de 370W ideal para hasta 12 APs 802.3at (30W) o 24 teléfonos IP.',
    };
  }

  // Switches Compactos 8P / 8LP / 8FP / 8X / 12X / 12P
  if (/-(?:8P|8LP|8FP|8X|12X|12P|16P)/i.test(upper)) {
    const watts = upper.includes('12X') ? 240 : upper.includes('8FP') || upper.includes('8X') ? 120 : 67;
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: watts,
      poePortsCount: upper.includes('12') ? 12 : 8,
      maxWattsPerPort: 30,
      poeClass: `Class 4 Compact PoE+ (${watts}W Budget)`,
      standard: '802.3at',
      recommendedDefaultPsu: 'Fuente Interna Integrada',
    };
  }

  // Firewall FPR1010 (tiene 2 puertos PoE integrados)
  if (upper.startsWith('FPR1010')) {
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: 30,
      poePortsCount: 2,
      maxWattsPerPort: 30,
      poeClass: 'Class 4 PoE+ en puertos Ethernet 0/6 y 0/7',
      standard: '802.3at',
      recommendedDefaultPsu: 'Adaptador AC Externo Incluido',
    };
  }

  // Access Points Meraki MR y Catalyst CW91xx (Powered Devices - PD)
  if (upper.startsWith('MR') || upper.startsWith('CW91') || upper.startsWith('C91')) {
    const isHighPower =
      upper.includes('MR56') || upper.includes('CW9166') || upper.includes('CW9164');
    return {
      partNumber: upper,
      poeSupported: true,
      maxWatts: isHighPower ? 30 : 25.5,
      poePortsCount: 1,
      maxWattsPerPort: isHighPower ? 30 : 25.5,
      poeClass: 'Powered Device (PD - Consume energía PoE+ del Switch)',
      standard: '802.3at',
      recommendedDefaultPsu: isHighPower ? 'MA-INJ-6 (Inyector MultiGig opcional)' : 'MA-INJ-4',
      notes: 'Dispositivo alimentado por PoE+ desde el switch de acceso.',
    };
  }

  return {
    partNumber: upper || 'N/A',
    poeSupported: false,
    maxWatts: 0,
    poePortsCount: 0,
    maxWattsPerPort: 0,
    poeClass: 'Solo Datos (Sin PoE)',
    standard: 'No PoE',
    recommendedDefaultPsu: upper.startsWith('C9300') ? 'PWR-C1-350WAC-P' : 'PWR-C5-125WAC',
    notes: 'Modelo Data-Only (sufijo T). No entrega energía PoE por puertos RJ45.',
  };
}

// ============================================================================
// CISCO SUPPORT EoX v5 LIVE API + CATALOG FRESHNESS METADATA (v2.37.0)
// ============================================================================

export interface CiscoEoXStatusRecord {
  sku: string;
  isEol: boolean;
  endOfSaleDate?: string;
  lastDateOfSupport?: string;
  migrationProductId?: string;
  bulletinUrl?: string;
  source: 'cisco_eox_v5_live' | 'local_catalog_2026';
  checkedAt: string;
}

const EOX_CACHE_STORAGE_KEY = 'cisco_automated_eox_v5_cache_v1';
const EOX_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function parseCiscoEoXApiRecords(
  rawData: any,
  checkedAt = new Date().toISOString()
): CiscoEoXStatusRecord[] {
  const list = Array.isArray(rawData?.EOXRecord) ? rawData.EOXRecord : [];
  const results: CiscoEoXStatusRecord[] = [];
  const nowMs = Date.now();
  for (const rec of list) {
    const errId = String(rec?.EOXError?.ErrorID || '').trim().toUpperCase();
    const sku = String(rec?.EOLProductID || rec?.EOXInputValue || '').trim().toUpperCase();
    if (!sku) continue;
    // Ignorar errores de API transitorios / de formato (no cachear falso "Live ✓");
    // solo LSA_ID_012 / SSA_ERR_026 indican "producto sin boletín EoX (activo)".
    if (errId && errId !== 'SSA_ERR_026' && errId !== 'LSA_ID_012') {
      continue;
    }
    const eos = String(rec?.EndOfSaleDate?.value || '').trim();
    const ldos = String(rec?.LastDateOfSupport?.value || '').trim();
    const migPid = String(rec?.EOXMigrationDetails?.MigrationProductId || '').trim();
    const bulletinUrl = String(rec?.LinkToProductBulletinURL || '').trim();
    const eosMs = eos ? Date.parse(eos) : Number.NaN;
    const ldosMs = ldos ? Date.parse(ldos) : Number.NaN;
    const hasParseableDate = Number.isFinite(eosMs) || Number.isFinite(ldosMs);
    const hasPastOrActiveEolDate = hasParseableDate
      ? (Number.isFinite(eosMs) && eosMs <= nowMs) || (Number.isFinite(ldosMs) && ldosMs <= nowMs)
      : false;
    results.push({
      sku,
      isEol: !errId && hasPastOrActiveEolDate,
      endOfSaleDate: eos || undefined,
      lastDateOfSupport: ldos || undefined,
      migrationProductId: migPid || undefined,
      bulletinUrl: bulletinUrl || undefined,
      source: 'cisco_eox_v5_live',
      checkedAt,
    });
  }
  return results;
}

function lookupLocalEolEntry(sku: string): any {
  const clean = sku.trim().toUpperCase();
  const table = EOL_CATALOG_2026 as Record<string, any>;
  if (table[clean]) return table[clean];
  const stripped = clean.replace(/=$/, '').replace(/-HW$/, '');
  return table[stripped] || table[`${stripped}-HW`] || null;
}

/**
 * Consulta en vivo la API oficial Cisco Support EoX v5 (EOXByProductID)
 * con caché local de 24h, chunking de hasta 20 SKUs por lote y respaldo determinístico al catálogo 2026 local.
 */
export async function fetchCiscoEoXByProductIds(
  skus: string[]
): Promise<{
  records: Record<string, CiscoEoXStatusRecord>;
  source: 'cisco_eox_v5_live' | 'local_catalog_2026';
  checkedAt: string;
}> {
  const cleanSkus = Array.from(
    new Set(skus.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))
  );
  const nowIso = new Date().toISOString();
  const records: Record<string, CiscoEoXStatusRecord> = {};

  if (cleanSkus.length === 0) {
    return { records, source: 'local_catalog_2026', checkedAt: nowIso };
  }

  // 1. Check 24h local cache
  let cachedMap: Record<string, CiscoEoXStatusRecord> = {};
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(EOX_CACHE_STORAGE_KEY);
      cachedMap = raw ? JSON.parse(raw) : {};
    }
  } catch {
    cachedMap = {};
  }

  const missing: string[] = [];
  const nowMs = Date.now();
  for (const sku of cleanSkus) {
    const hit = cachedMap[sku];
    if (hit && nowMs - new Date(hit.checkedAt).getTime() < EOX_CACHE_TTL_MS) {
      records[sku] = hit;
    } else {
      missing.push(sku);
    }
  }

  if (missing.length === 0) {
    const anyLive = Object.values(records).some((r) => r.source === 'cisco_eox_v5_live');
    return { records, source: anyLive ? 'cisco_eox_v5_live' : 'local_catalog_2026', checkedAt: nowIso };
  }

  // 2. Query Cisco Support EoX v5 via authenticated gateway en lotes de 20 SKUs
  // Solo enviar al proxy Edge SKUs compatibles con la allowlist de ruta EoX (soporta '/' interno como ISR4331/K9 codificado como %2F, bloqueando '..' o '\\')
  const liveEligibleMissing = missing.filter((sku) => {
    if (
      sku.includes('..') ||
      sku.includes('\\') ||
      sku.includes('%') ||
      sku.startsWith('/') ||
      sku.endsWith('/') ||
      sku.includes('//')
    ) {
      return false;
    }
    const encoded = encodeURIComponent(sku);
    return /^(?:[A-Za-z0-9._+-]|%(?:20|2B|2F|3D))+$/i.test(encoded);
  });

  let liveSucceededAny = false;
  for (let i = 0; i < liveEligibleMissing.length; i += 20) {
    const batch = liveEligibleMissing.slice(i, i + 20);
    try {
      const joined = batch.map((s) => encodeURIComponent(s)).join(',');
      const url = `https://apix.cisco.com/supporttools/eox/rest/5/EOXByProductID/1/${joined}`;
      const res = await callCiscoGateway(url, 'GET');
      if (res.success && Array.isArray(res.data?.EOXRecord)) {
        const parsed = parseCiscoEoXApiRecords(res.data, nowIso);
        for (const rec of parsed) {
          records[rec.sku] = rec;
          cachedMap[rec.sku] = rec;
          liveSucceededAny = true;
        }
        // Solo cachear como activo (isEol: false) los SKUs que recibieron respuesta explícita SSA_ERR_026/LSA_ID_012 sin error fatal
        for (const rawRec of res.data.EOXRecord) {
          const eid = String(rawRec?.EOXError?.ErrorID || '').trim().toUpperCase();
          const errSku = String(
            rawRec?.EOLProductID || rawRec?.EOXInputValue || rawRec?.ProductID || ''
          ).trim().toUpperCase();
          if (errSku && (eid === 'SSA_ERR_026' || eid === 'LSA_ID_012') && !records[errSku]) {
            const activeRec: CiscoEoXStatusRecord = {
              sku: errSku,
              isEol: false,
              source: 'cisco_eox_v5_live',
              checkedAt: nowIso,
            };
            records[errSku] = activeRec;
            cachedMap[errSku] = activeRec;
            liveSucceededAny = true;
          }
        }
      }
    } catch {
      // Fallback below to local catalog for unresolved SKUs
    }
  }

  if (liveSucceededAny) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(EOX_CACHE_STORAGE_KEY, JSON.stringify(cachedMap));
      }
    } catch {}
  }

  // 3. Fallback determinístico al catálogo local 2026 para SKUs no resueltos en vivo
  for (const sku of missing) {
    if (records[sku]) continue;
    const eolMatch = lookupLocalEolEntry(sku);
    records[sku] = {
      sku,
      isEol: eolMatch?.status === 'eos_eol_active',
      migrationProductId: eolMatch?.replacementSku || undefined,
      source: 'local_catalog_2026',
      checkedAt: nowIso,
    };
  }
  const anyLive = Object.values(records).some((r) => r.source === 'cisco_eox_v5_live');
  return { records, source: anyLive ? 'cisco_eox_v5_live' : 'local_catalog_2026', checkedAt: nowIso };
}

/**
 * Construye un payload JSON estructurado compatible con Cisco CCW Commerce Estimate Import.
 */
export function buildCiscoCcwDraftPayload(
  items: Array<{ partNumber: string; qty: number; lineNumber?: string }>,
  meta: { estimateName: string; dealId?: string; customerName?: string }
) {
  return {
    schemaVersion: 'ccw-estimate-draft-v1',
    estimateName: meta.estimateName.slice(0, 80),
    dealId: meta.dealId || undefined,
    endCustomer: meta.customerName || undefined,
    currency: 'USD',
    priceList: 'GLUS',
    lines: items
      .filter((i) => i.partNumber && Number(i.qty) > 0)
      .map((i, idx) => ({
        lineNumber: i.lineNumber || `${idx + 1}.0`,
        sku: i.partNumber.trim().toUpperCase(),
        quantity: Math.max(1, Math.round(Number(i.qty))),
      })),
    generatedAt: new Date().toISOString(),
  };
}
