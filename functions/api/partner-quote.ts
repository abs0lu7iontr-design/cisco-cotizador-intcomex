// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/partner-quote
// Portal Compartible de Solo Lectura para Partners con enlaces firmados HMAC-SHA256
// y expiración configurable. NUNCA expone costos Cisco, márgenes ni internación.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import {
  checkEdgeRateLimit,
  createHmacSignature,
  deriveScopedEdgeSecret,
  EdgeEnv,
  timingSafeEqualStr,
  verifyEdgeSessionToken,
} from '../lib/edgeAuth';

export interface PartnerPortalLineItem {
  lineNumber: string;
  partNumber: string;
  description: string;
  qty: number;
  unitSalePriceUsd: number;
  extendedSalePriceUsd: number;
  leadTime?: string;
}

export interface PartnerQuoteSharePayload {
  v: 1;
  estimateId: string;
  dealId: string;
  partnerName: string;
  clientName: string;
  currency: 'USD' | 'CLP' | 'UF';
  usdToClp: number;
  ufToClp: number;
  totalSaleUsd: number;
  issuedAt: string;
  expiresAt: number; // epoch seconds
  preparedBy: string;
  items: PartnerPortalLineItem[];
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Strips any internal margin/cost/internacion fields so partner links can never leak confidential Intcomex economics.
 */
export function sanitizePartnerQuotePayload(
  raw: any,
  preparedBy: string,
  ttlDays = 14
): PartnerQuoteSharePayload {
  const safeTtlDays = Math.max(1, Math.min(60, Number(ttlDays) || 14));
  const items: PartnerPortalLineItem[] = (Array.isArray(raw?.items) ? raw.items : [])
    .slice(0, 120)
    .map((item: any) => ({
      lineNumber: String(item?.lineNumber || '').slice(0, 20),
      partNumber: String(item?.partNumber || '').slice(0, 60),
      description: String(item?.description || '').slice(0, 140),
      qty: Math.max(0, Number(item?.qty) || 0),
      unitSalePriceUsd: Math.max(0, Number(item?.unitSalePriceUsd ?? item?.precioVentaUnitario) || 0),
      extendedSalePriceUsd: Math.max(0, Number(item?.extendedSalePriceUsd ?? item?.precioVentaExtendido) || 0),
      leadTime: item?.leadTime ? String(item.leadTime).slice(0, 40) : undefined,
    }));

  const totalSaleUsd =
    Number(raw?.totalSaleUsd) > 0
      ? Number(raw.totalSaleUsd)
      : Number(items.reduce((sum, i) => sum + i.extendedSalePriceUsd, 0).toFixed(2));

  return {
    v: 1,
    estimateId: String(raw?.estimateId || 'N/A').slice(0, 48),
    dealId: String(raw?.dealId || 'N/A').slice(0, 48),
    partnerName: String(raw?.partnerName || 'Partner Intcomex').slice(0, 80),
    clientName: String(raw?.clientName || 'Cliente Final').slice(0, 80),
    currency: raw?.currency === 'CLP' || raw?.currency === 'UF' ? raw.currency : 'USD',
    usdToClp: Number(raw?.usdToClp) > 0 ? Number(raw.usdToClp) : 950,
    ufToClp: Number(raw?.ufToClp) > 0 ? Number(raw.ufToClp) : 38500,
    totalSaleUsd,
    issuedAt: new Date().toISOString(),
    expiresAt: Math.floor(Date.now() / 1000) + safeTtlDays * 86400,
    preparedBy: String(preparedBy || 'Intcomex PM').slice(0, 60),
    items,
  };
}

export async function signPartnerQuoteToken(
  payload: PartnerQuoteSharePayload,
  secret: string
): Promise<string> {
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await createHmacSignature(encoded, secret);
  return `pq1.${encoded}.${sig}`;
}

export async function verifyPartnerQuoteToken(
  token: string,
  secret: string
): Promise<{ valid: boolean; payload?: PartnerQuoteSharePayload; error?: string }> {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'pq1') {
    return { valid: false, error: 'Enlace de cotización inválido.' };
  }
  const [, encoded, sig] = parts;
  if (!/^[0-9a-f]{64}$/i.test(sig)) {
    return { valid: false, error: 'Firma de enlace inválida.' };
  }
  const expected = await createHmacSignature(encoded, secret);
  if (!timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase())) {
    return { valid: false, error: 'El enlace fue alterado o no corresponde a este portal.' };
  }
  try {
    const payload = JSON.parse(fromBase64Url(encoded)) as PartnerQuoteSharePayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload || payload.v !== 1 || Number(payload.expiresAt) <= nowSec) {
      return { valid: false, error: 'Esta cotización compartida ha expirado. Solicita una versión actualizada a tu PM Intcomex.' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'Contenido de enlace corrupto.' };
  }
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'GET, POST, OPTIONS'),
  });
};

export const onRequestGet: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'GET, POST, OPTIONS');
  try {
    const env = (context.env || {}) as EdgeEnv;
    const ip = context.request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    const rate = await checkEdgeRateLimit(`partner-quote-get:${ip}`, 60, 300, env);
    if (!rate.allowed) {
      return Response.json({ success: false, error: 'Límite de consultas alcanzado.' }, { status: 429, headers: corsHeaders });
    }

    const token = new URL(context.request.url).searchParams.get('token') || '';
    const secret = await deriveScopedEdgeSecret(env, 'partner-quote-portal-v1', 'PARTNER_QUOTE_SECRET');
    if (!secret) {
      return Response.json({ success: false, error: 'Portal de cotizaciones no configurado en el servidor.' }, { status: 503, headers: corsHeaders });
    }

    const verified = await verifyPartnerQuoteToken(token, secret);
    if (!verified.valid || !verified.payload) {
      return Response.json({ success: false, error: verified.error }, { status: 403, headers: corsHeaders });
    }
    return Response.json({ success: true, quote: verified.payload }, { status: 200, headers: corsHeaders });
  } catch {
    return Response.json({ success: false, error: 'Error cargando cotización compartida.' }, { status: 500, headers: corsHeaders });
  }
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'GET, POST, OPTIONS');
  try {
    const csrf = verifyEdgeCsrfOrigin(context.request);
    if (!csrf.ok) {
      return Response.json({ success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' }, { status: 403, headers: corsHeaders });
    }
    const env = (context.env || {}) as EdgeEnv;
    const session = await verifyEdgeSessionToken(context.request, env);
    if (!session.valid || !session.username) {
      return Response.json({ success: false, error: 'Sesión autenticada requerida.' }, { status: 401, headers: corsHeaders });
    }
    const rate = await checkEdgeRateLimit(`partner-quote-create:${session.username}`, 30, 300, env);
    if (!rate.allowed) {
      return Response.json({ success: false, error: 'Demasiados enlaces generados.' }, { status: 429, headers: corsHeaders });
    }

    const secret = await deriveScopedEdgeSecret(env, 'partner-quote-portal-v1', 'PARTNER_QUOTE_SECRET');
    if (!secret) {
      return Response.json({ success: false, error: 'Secreto de firma no configurado en Cloudflare.' }, { status: 503, headers: corsHeaders });
    }

    const body: any = await context.request.json().catch(() => null);
    const sanitized = sanitizePartnerQuotePayload(body, session.username, body?.ttlDays);
    const token = await signPartnerQuoteToken(sanitized, secret);
    const origin = new URL(context.request.url).origin;
    const shareUrl = `${origin}/?quote_share=${encodeURIComponent(token)}`;

    return Response.json(
      {
        success: true,
        token,
        shareUrl,
        expiresAt: new Date(sanitized.expiresAt * 1000).toISOString(),
      },
      { status: 200, headers: corsHeaders }
    );
  } catch {
    return Response.json({ success: false, error: 'Error generando enlace compartible.' }, { status: 500, headers: corsHeaders });
  }
};
