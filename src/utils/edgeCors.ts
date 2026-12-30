// ============================================================================
// SHARED EDGE CORS ALLOWLIST HELPER FOR CLOUDFLARE PAGES FUNCTIONS
// Restricts browser CORS access to official deployment origins & local dev.
// ============================================================================

const STATIC_ALLOWED_HOSTS = new Set<string>([
  'cisco-automated.pages.dev',
  'localhost',
  '127.0.0.1',
]);

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1';
}

function isTauriOrigin(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  return (
    (parsed.protocol === 'tauri:' && host === 'localhost') ||
    ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && host === 'tauri.localhost')
  );
}

export function isAllowedEdgeOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (isTauriOrigin(parsed)) {
      return true;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (STATIC_ALLOWED_HOSTS.has(host)) {
      // Require HTTPS for production domain
      return isLocalHostname(host) || parsed.protocol === 'https:';
    }
    // Allow official preview branches (*.cisco-automated.pages.dev) over HTTPS
    if (parsed.protocol === 'https:' && host.endsWith('.cisco-automated.pages.dev')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isOriginAllowedForRequest(origin: string | null | undefined, request?: Request | null): boolean {
  if (!origin || !isAllowedEdgeOrigin(origin)) return false;
  try {
    const parsedOrigin = new URL(origin);
    if (isTauriOrigin(parsedOrigin)) return true;
    if (!isLocalHostname(parsedOrigin.hostname)) return true;
    if (!request?.url) return true;
    const reqHost = new URL(request.url).hostname;
    // Allow http://localhost origins only when the API host itself is local dev
    return isLocalHostname(reqHost);
  } catch {
    return false;
  }
}

export function verifyEdgeCsrfOrigin(request: Request): { ok: boolean; error?: string } {
  const method = (request.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  const origin = request.headers.get('Origin');
  if (origin) {
    if (origin === 'null' || !isOriginAllowedForRequest(origin, request)) {
      return { ok: false, error: 'Origen HTTP no autorizado (CSRF).' };
    }
    return { ok: true };
  }

  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return { ok: false, error: 'Solicitud cross-site rechazada por política anti-CSRF.' };
  }

  const referer = request.headers.get('Referer');
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!isOriginAllowedForRequest(refOrigin, request)) {
        return { ok: false, error: 'Referer HTTP no autorizado (CSRF).' };
      }
    } catch {
      return { ok: false, error: 'Referer malformado (CSRF).' };
    }
  }

  return { ok: true };
}

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if ((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) {
    return true;
  }
  const proto = String(window.location?.protocol || '').toLowerCase();
  const host = String(window.location?.hostname || '').toLowerCase();
  return proto === 'tauri:' || host === 'tauri.localhost';
}

export function resolveEdgeApiUrl(apiPath: string): string {
  const cleanPath = String(apiPath || '').startsWith('/') ? apiPath : `/${String(apiPath || '')}`;
  if (!isTauriRuntime()) return cleanPath;
  const base = (
    (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_EDGE_API_BASE_URL) ||
    'https://cisco-automated.pages.dev'
  )
    .trim()
    .replace(/\/+$/, '');
  return `${base}${cleanPath}`;
}

export function buildEdgeCorsHeaders(
  request: Request | undefined | null,
  methods: string = 'GET, POST, OPTIONS',
  allowHeaders: string = 'Content-Type, Authorization, X-Session-Token'
): Record<string, string> {
  const origin = request?.headers?.get('Origin');
  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': allowHeaders,
    Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Cache-Control': 'no-store',
  };

  if (isOriginAllowedForRequest(origin, request)) {
    baseHeaders['Access-Control-Allow-Origin'] = origin!;
    // Grant credentialed CORS only to exact same-host origin (or local dev), never cross-subdomain preview -> prod
    try {
      const originHost = new URL(origin!).hostname.toLowerCase();
      const reqHost = request?.url ? new URL(request.url).hostname.toLowerCase() : '';
      if (!reqHost || originHost === reqHost || (isLocalHostname(originHost) && isLocalHostname(reqHost))) {
        baseHeaders['Access-Control-Allow-Credentials'] = 'true';
      }
    } catch {
      // Omit credentials header on parse failure
    }
  }

  return baseHeaders;
}
