// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/partner-quote
// Portal Compartible de Solo Lectura para Partners con enlaces firmados HMAC-SHA256
// y expiración configurable. NUNCA expone costos Cisco, márgenes ni internación.
// Soporta tokens cortos respaldados por EDGE_SECURITY_KV (`pqk1.`) y confirmación
// persistente del Partner.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import {
  checkEdgeRateLimit,
  consumeEdgeAuthorization,
  createHmacSignature,
  deriveScopedEdgeSecret,
  EdgeEnv,
  escapeHtml,
  normalizeRoleName,
  sha256Hex,
  readBoundedJson,
  timingSafeEqualStr,
  verifyEdgeSessionToken,
} from '../lib/edgeAuth';
import { createServiceRecord, patchServiceRecord, readServiceRecord } from '../lib/readServiceRecord';
import { dispatchEmail } from './send-2fa-otp';
import { unpackEstimateDetail, validEstimateManifest } from '../../src/modules/cloud/estimateDetailBlocks';
import { canReadCommercialRecord, commercialOwner } from '../lib/commercialAccess';
import { recordGovernanceEvent } from '../lib/governanceAudit';
import { readSecurityPolicyStrict } from '../lib/securityPolicy';
import { computeTaxRetentionUntilIso } from '../../src/core/governance/chileCompliance';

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
  truncatedFromCount?: number;
  confirmedAt?: string;
  confirmationReceiptId?: string;
  quoteContentHash?: string;
  retentionUntil?: string;
  confirmedByEmail?: string;
  recipientEmail?: string;
  estimateVersionTag?: string;
  sourceId?: string;
}

const APPROVED_CONTACT = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;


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

function generateShortQuoteId(): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Strips any internal margin/cost/internacion fields so partner links can never leak confidential Intcomex economics.
 * Always recomputes `totalSaleUsd` from the actual sanitized items so truncated lists never mismatch their total.
 */
export function sanitizePartnerQuotePayload(
  raw: any,
  preparedBy: string,
  ttlDays = 14
): PartnerQuoteSharePayload {
  const safeTtlDays = Math.max(1, Math.min(60, Number(ttlDays) || 14));
  const rawList = Array.isArray(raw?.items) ? raw.items : [];
  const items: PartnerPortalLineItem[] = rawList.slice(0, 120).map((item: any) => {
    const qty = Math.max(0, Number(item?.qty) || 0);
    const unitSale = Math.max(0, Number(item?.unitSalePriceUsd ?? item?.precioVentaUnitario) || 0);
    const extSale = Math.max(
      0,
      Number(item?.extendedSalePriceUsd ?? item?.precioVentaExtendido) || Number((unitSale * qty).toFixed(2))
    );
    const rawLeadTime = item?.leadTime ?? item?.transformedLeadTime ?? '';
    return {
      lineNumber: String(item?.lineNumber || '').slice(0, 20),
      partNumber: String(item?.partNumber || '').slice(0, 60),
      description: String(item?.description || '').slice(0, 140),
      qty,
      unitSalePriceUsd: Number(unitSale.toFixed(2)),
      extendedSalePriceUsd: Number(extSale.toFixed(2)),
      leadTime: rawLeadTime ? String(rawLeadTime).slice(0, 40) : undefined,
    };
  });

  // Always compute total strictly from included items so grand total matches visible lines 100%
  const computedTotalUsd = Number(items.reduce((sum, i) => sum + i.extendedSalePriceUsd, 0).toFixed(2));

  return {
    v: 1,
    estimateId: String(raw?.estimateId || 'N/A').slice(0, 48),
    dealId: String(raw?.dealId || 'N/A').slice(0, 48),
    partnerName: String(raw?.partnerName || 'Partner Intcomex').slice(0, 80),
    clientName: String(raw?.clientName || 'Cliente Final').slice(0, 80),
    currency: raw?.currency === 'CLP' || raw?.currency === 'UF' ? raw.currency : 'USD',
    usdToClp: Number(raw?.usdToClp) > 0 ? Number(raw.usdToClp) : 950,
    ufToClp: Number(raw?.ufToClp) > 0 ? Number(raw.ufToClp) : 38500,
    totalSaleUsd: computedTotalUsd,
    issuedAt: new Date().toISOString(),
    expiresAt: Math.floor(Date.now() / 1000) + safeTtlDays * 86400,
    preparedBy: String(preparedBy || 'Intcomex PM').slice(0, 60),
    items,
    ...(rawList.length > 120 ? { truncatedFromCount: rawList.length } : {}),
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
  secret: string,
  env?: EdgeEnv
): Promise<{ valid: boolean; payload?: PartnerQuoteSharePayload; kvKey?: string; error?: string }> {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'Enlace de cotización inválido.' };
  }
  const [prefix, middle, sig] = parts;
  if (!/^[0-9a-f]{64}$/i.test(sig)) {
    return { valid: false, error: 'Firma de enlace inválida.' };
  }

  // KV-backed compact token (pqk1.<id>.<sig>)
  if (prefix === 'pqk1') {
    if (!/^[0-9a-f]{24}$/.test(middle)) {
      return { valid: false, error: 'Identificador de cotización inválido.' };
    }
    const expected = await createHmacSignature(`pqk1:${middle}`, secret);
    if (!timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase())) {
      return { valid: false, error: 'El enlace fue alterado o no corresponde a este portal.' };
    }
    if (!env?.EDGE_SECURITY_KV) {
      return { valid: false, error: 'Almacenamiento KV de cotizaciones no disponible.' };
    }
    const kvKey = `pquote:${middle}`;
    const raw = await env.EDGE_SECURITY_KV.get(kvKey);
    if (!raw) {
      return { valid: false, error: 'Esta cotización compartida expiró o fue revocada.' };
    }
    let payload: PartnerQuoteSharePayload;
    try {
      payload = JSON.parse(raw) as PartnerQuoteSharePayload;
    } catch {
      return { valid: false, error: 'Registro de cotización corrupto.' };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload || payload.v !== 1 || Number(payload.expiresAt) <= nowSec) {
      return { valid: false, error: 'Esta cotización compartida ha expirado.' };
    }
    return { valid: true, payload, kvKey };
  }

  if (prefix !== 'pq1') {
    return { valid: false, error: 'Enlace de cotización inválido.' };
  }
  const expected = await createHmacSignature(middle, secret);
  if (!timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase())) {
    return { valid: false, error: 'El enlace fue alterado o no corresponde a este portal.' };
  }
  try {
    const payload = JSON.parse(fromBase64Url(middle)) as PartnerQuoteSharePayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload || payload.v !== 1 || Number(payload.expiresAt) <= nowSec) {
      return {
        valid: false,
        error: 'Esta cotización compartida ha expirado. Solicita una versión actualizada a tu PM Intcomex.',
      };
    }
    // Check if confirmation receipt was stored in KV for stateless token
    if (env?.EDGE_SECURITY_KV) {
      const receiptRaw = await env.EDGE_SECURITY_KV.get(`pquote-confirm:${sig.toLowerCase().slice(0, 24)}`);
      if (receiptRaw) {
        const receipt = JSON.parse(receiptRaw);
        payload.confirmedAt = receipt.confirmedAt;
        payload.confirmationReceiptId = receipt.confirmationReceiptId;
        payload.confirmedByEmail = receipt.confirmedByEmail;
      }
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
    const waitUntil = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
    const secPolicyRes = await readSecurityPolicyStrict(env, { waitUntil });
    if (!secPolicyRes.ok && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return Response.json(
        { success: false, error: 'No se pudo consultar la política de seguridad del servidor.' },
        { status: 503, headers: corsHeaders }
      );
    }
    if (!secPolicyRes.policy.partnerPortalEnabled) {
      return Response.json(
        { success: false, error: 'El Portal Compartible para Partners está deshabilitado temporalmente por el Administrador.' },
        { status: 503, headers: corsHeaders }
      );
    }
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

    const verified = await verifyPartnerQuoteToken(token, secret, env);
    if (!verified.valid || !verified.payload) {
      return Response.json({ success: false, error: verified.error }, { status: 403, headers: corsHeaders });
    }
    if (!verified.kvKey || !verified.payload.sourceId || !verified.payload.recipientEmail) {
      return Response.json({ success: false, error: 'Solicita un enlace nuevo a tu ejecutivo.' }, { status: 409, headers: corsHeaders });
    }
    return Response.json({ success: true, requiresVerification: true }, { headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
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
    const waitUntil = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
    const secPolicyRes = await readSecurityPolicyStrict(env, { waitUntil });
    if (!secPolicyRes.ok && env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return Response.json(
        { success: false, error: 'No se pudo consultar la política de seguridad del servidor.' },
        { status: 503, headers: corsHeaders }
      );
    }
    if (!secPolicyRes.policy.partnerPortalEnabled) {
      return Response.json(
        { success: false, error: 'El Portal Compartible para Partners está deshabilitado temporalmente por el Administrador.' },
        { status: 503, headers: corsHeaders }
      );
    }
    const secret = await deriveScopedEdgeSecret(env, 'partner-quote-portal-v1', 'PARTNER_QUOTE_SECRET');
    if (!secret) {
      return Response.json({ success: false, error: 'Secreto de firma no configurado en Cloudflare.' }, { status: 503, headers: corsHeaders });
    }

    const bodyRes = await readBoundedJson(context.request, 64 * 1024);
    if (bodyRes.ok === false) {
      return Response.json({ success: false, error: bodyRes.error }, { status: bodyRes.status, headers: corsHeaders });
    }
    const body: any = bodyRes.data;
    const action = String(body?.action || 'create').trim().toLowerCase();

    // Public Partner Confirmation Action (verified by valid signed quote token)
    if (action === 'confirm' || action === 'verify-view' || action === 'send-confirmation-code') {
      const ip = context.request.headers.get('CF-Connecting-IP') || '0.0.0.0';
      const confirmRate = await checkEdgeRateLimit(`partner-quote-confirm:${ip}`, 15, 300, env);
      if (!confirmRate.allowed) {
        return Response.json({ success: false, error: 'Demasiadas confirmaciones.' }, { status: 429, headers: corsHeaders });
      }
      const token = String(body?.token || '').trim();
      const verified = await verifyPartnerQuoteToken(token, secret, env);
      if (!verified.valid || !verified.payload || !verified.kvKey || !verified.payload.sourceId) {
        return Response.json({ success: false, error: verified.error || 'Enlace inválido.' }, { status: 403, headers: corsHeaders });
      }
      const confirmedByEmail = verified.payload.recipientEmail;
      if (!confirmedByEmail) return Response.json({ success: false, error: 'El enlace requiere un destinatario. Solicita un enlace nuevo.' },
        { status: 409, headers: corsHeaders });
      const policy = await readServiceRecord(env, `governance_partner_contacts/${verified.payload.sourceId}`);
      if (policy?.active !== true || !Array.isArray(policy.emails) || !policy.emails.includes(confirmedByEmail)) {
        return Response.json({ success: false, error: 'El destinatario ya no está autorizado.' }, { status: 403, headers: corsHeaders });
      }
      const key = await sha256Hex(token);
      const receiptPath = `partner_quote_receipts/${key}`;
      if (action === 'confirm' && (!verified.payload.items.length || (verified.payload.truncatedFromCount ?? 0) > verified.payload.items.length)) {
        return Response.json({ success: false, error: 'La propuesta debe estar completa para registrar la conformidad.' },
          { status: 409, headers: corsHeaders });
      }
      if (action === 'send-confirmation-code') {
        const sendLimit = await checkEdgeRateLimit(`partner-quote-delivery:${key}`, 3, 600, env, { useKv: true });
        if (sendLimit.unavailable) return Response.json({ success: false, error: 'Servicio de control temporalmente no disponible.' }, { status: 503, headers: corsHeaders });
        if (!sendLimit.allowed) return Response.json({ success: false, error: 'Límite de envíos alcanzado.' }, { status: 429, headers: corsHeaders });
        const nonce = crypto.randomUUID();
        const expiresAt = Math.floor(Date.now() / 1000) + 600;
        const random = new Uint32Array(1);
        const code = String(crypto.getRandomValues(random)[0] % 1000000).padStart(6, '0');
        const signature = await createHmacSignature(JSON.stringify([key, nonce, expiresAt, code]), secret);
        const sent = await dispatchEmail(confirmedByEmail, 'Verifica el acceso a tu cotización',
          `<p>Código para acceder a la cotización ${escapeHtml(verified.payload.estimateId)}: <strong>${code}</strong></p>`, env);
        return Response.json(sent.success ? { success: true, challenge: { nonce, expiresAt, signature } } : { success: false, error: sent.error },
          { status: sent.success ? 200 : 503, headers: corsHeaders });
      }
      const challenge = body.challenge;
      const code = String(body.code || '');
      const expiresAt = Number(challenge?.expiresAt);
      const prior = () => readServiceRecord(env, receiptPath);
      if (action === 'verify-view') {
        const attempts = await checkEdgeRateLimit(`partner-quote-code:${key}`, 5, 600, env, { useKv: true });
        if (attempts.unavailable) {
          return Response.json({ success: false, error: 'Servicio de control temporalmente no disponible.' }, { status: 503, headers: corsHeaders });
        }
        if (!attempts.allowed) {
          return Response.json({ success: false, error: 'Demasiados intentos de verificación. Espera unos minutos.' }, { status: 429, headers: corsHeaders });
        }
        if (!/^\d{6}$/.test(code) || typeof challenge?.nonce !== 'string' ||
            !Number.isInteger(expiresAt) || expiresAt <= Date.now() / 1000 ||
            !timingSafeEqualStr(String(challenge.signature || ''),
              await createHmacSignature(JSON.stringify([key, challenge.nonce, expiresAt, code]), secret))) {
          return Response.json({ success: false, error: 'Código inválido o vencido.' }, { status: 403, headers: corsHeaders });
        }
        const consumedOtp = await consumeEdgeAuthorization(`pq-otp:${key}:${challenge.nonce}`, expiresAt, env);
        if (!consumedOtp) {
          return Response.json({ success: false, error: 'Este código de verificación ya fue utilizado. Solicita uno nuevo.' }, { status: 403, headers: corsHeaders });
        }
        const viewUntil = Math.floor(Date.now() / 1000) + 900;
        const proof = await createHmacSignature(JSON.stringify(['partner-view', key, viewUntil]), secret);
        const receipt = await prior();
        context.waitUntil?.(recordGovernanceEvent(env, { actor: 'partner-verified', action: 'partner-link-viewed',
          resource: `estimates/${verified.payload.sourceId || 'legacy'}/versions/${verified.payload.estimateVersionTag || 'legacy'}`,
          result: 'allowed', category: 'fes' }));
        const { recipientEmail: _recipient, confirmedByEmail: _email, sourceId: _source, ...quote } = verified.payload;
        return Response.json({ success: true, access: { viewUntil, proof }, quote: { ...quote, ...(receipt ? {
          confirmedAt: receipt.confirmedAt,
          confirmationReceiptId: receipt.confirmationReceiptId,
          ...(receipt.quoteContentHash ? { quoteContentHash: receipt.quoteContentHash } : {}),
          ...(receipt.retentionUntil ? { retentionUntil: receipt.retentionUntil } : {}),
        } : {}) } }, { headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
      }

      const viewUntil = Number(body.access?.viewUntil);
      if (!Number.isSafeInteger(viewUntil) || viewUntil <= Date.now() / 1000 ||
          !timingSafeEqualStr(String(body.access?.proof || ''),
            await createHmacSignature(JSON.stringify(['partner-view', key, viewUntil]), secret))) {
        return Response.json({ success: false, error: 'Verifica tu correo nuevamente antes de confirmar.' }, { status: 403, headers: corsHeaders });
      }
      const existingReceipt = await prior();
      if (existingReceipt) return Response.json({ success: true, alreadyConfirmed: true, persistedInServer: true,
        confirmedAt: existingReceipt.confirmedAt,
        confirmationReceiptId: existingReceipt.confirmationReceiptId,
        ...(existingReceipt.quoteContentHash ? { quoteContentHash: existingReceipt.quoteContentHash } : {}),
        ...(existingReceipt.retentionUntil ? { retentionUntil: existingReceipt.retentionUntil } : {}),
      }, { headers: corsHeaders });

      const confirmedAt = new Date().toISOString();
      const retentionUntil = computeTaxRetentionUntilIso(confirmedAt);
      const canonicalQuoteSnapshot = {
        sourceId: verified.payload.sourceId || '',
        estimateId: verified.payload.estimateId,
        estimateVersionTag: verified.payload.estimateVersionTag || '',
        currency: verified.payload.currency,
        usdToClp: verified.payload.usdToClp,
        ufToClp: verified.payload.ufToClp,
        totalSaleUsd: verified.payload.totalSaleUsd,
        lines: verified.payload.items.map(({ lineNumber, partNumber, qty, unitSalePriceUsd, extendedSalePriceUsd }) => ({
          lineNumber,
          partNumber,
          qty,
          unitSalePriceUsd,
          extendedSalePriceUsd,
        })),
      };
      const quoteContentHash = await sha256Hex(JSON.stringify(canonicalQuoteSnapshot));
      const otpProofHash = await sha256Hex(`${viewUntil}:${String(body.access?.proof || '')}`);
      const signerUserAgent = String(context.request.headers.get('User-Agent') || '').slice(0, 200);
      const receiptPayload = `${verified.payload.estimateId}:${confirmedAt}:${confirmedByEmail}:${quoteContentHash}`;
      const receiptSig = (await createHmacSignature(receiptPayload, secret)).slice(0, 16).toUpperCase();
      const confirmationReceiptId = `OC-CONF-${receiptSig}`;

      const durable = await createServiceRecord(env, 'partner_quote_receipts', key, {
        confirmedAt,
        confirmationReceiptId,
        confirmedByEmail,
        sourceId: verified.payload.sourceId || '',
        estimateId: verified.payload.estimateId,
        estimateVersionTag: verified.payload.estimateVersionTag || '',
        currency: verified.payload.currency,
        totalSaleUsd: verified.payload.totalSaleUsd,
        quoteContentHash,
        otpProofHash,
        signerIp: ip,
        signerUserAgent,
        legalBasis: 'Ley-19799-FES-OTP',
        retentionUntil,
        lines: canonicalQuoteSnapshot.lines,
      });
      if (durable === 'exists') {
        const receipt = await readServiceRecord(env, receiptPath);
        return Response.json(receipt ? { success: true, alreadyConfirmed: true, persistedInServer: true,
          confirmedAt: receipt.confirmedAt,
          confirmationReceiptId: receipt.confirmationReceiptId,
          ...(receipt.quoteContentHash ? { quoteContentHash: receipt.quoteContentHash } : {}),
          ...(receipt.retentionUntil ? { retentionUntil: receipt.retentionUntil } : {}),
        } : { success: false },
          { status: receipt ? 200 : 503, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
      }
      if (durable !== 'created') return Response.json({ success: false, error: 'No se pudo registrar la conformidad.' },
        { status: 503, headers: corsHeaders });

      // Activa retención tributaria de 6 años (Código Tributario / Ley N° 21.713) sobre la cotización aceptada
      if (verified.payload.sourceId) {
        const locked = await patchServiceRecord(env, `estimates/${verified.payload.sourceId}`, {
          legalHold: true,
          legalHoldReason: 'Ley-21713-CodigoTributario-FES',
          retentionUntil,
        }).catch(() => false);
        if (!locked) {
          console.warn('[partner-quote] No se pudo marcar retención legal en estimates/', verified.payload.sourceId);
        }
      }
      context.waitUntil?.(recordGovernanceEvent(env, {
        actor: 'partner-verified',
        action: 'partner-quote-accepted',
        resource: `estimates/${verified.payload.sourceId || 'legacy'}/versions/${verified.payload.estimateVersionTag || 'legacy'}`,
        result: 'completed',
        category: 'fes',
        severity: 'info',
        detail: `receipt=${confirmationReceiptId};sha256=${quoteContentHash.slice(0, 16)}`,
      }));
      return Response.json(
        {
          success: true,
          confirmedAt,
          confirmationReceiptId,
          quoteContentHash,
          retentionUntil,
          legalBasis: 'Ley-19799-FES-OTP',
          persistedInServer: true,
        },
        { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
      );
    }

    // Authenticated PM/Admin link generation (viewers blocked!)
    const session = await verifyEdgeSessionToken(context.request, env);
    if (!session.valid || !session.username) {
      return Response.json({ success: false, error: 'Sesión autenticada requerida.' }, { status: 401, headers: corsHeaders });
    }
    if (session.role === 'viewer') {
      return Response.json(
        { success: false, error: 'El rol viewer no tiene permisos para generar enlaces comerciales firmados.' },
        { status: 403, headers: corsHeaders }
      );
    }
    const rate = await checkEdgeRateLimit(`partner-quote-create:${session.username}`, 30, 300, env);
    if (!rate.allowed) {
      return Response.json({ success: false, error: 'Demasiados enlaces generados.' }, { status: 429, headers: corsHeaders });
    }

    const actor = { username: session.username.trim().toLowerCase(), isAdmin: normalizeRoleName(session.role) === 'admin' };
    if (action === 'revoke') {
      const verified = await verifyPartnerQuoteToken(String(body.token || ''), secret, env);
      if (!verified.kvKey || !verified.payload || (!actor.isAdmin && verified.payload.preparedBy !== actor.username)) {
        return Response.json({ success: false, error: 'Enlace no disponible para revocar.' }, { status: 403, headers: corsHeaders });
      }
      if (!env.EDGE_SECURITY_KV?.delete) return Response.json({ success: false }, { status: 503, headers: corsHeaders });
      await env.EDGE_SECURITY_KV.delete(verified.kvKey);
      context.waitUntil?.(recordGovernanceEvent(env, { actor: actor.username, action: 'partner-link-revoked',
        resource: `estimates/${verified.payload.sourceId || 'legacy'}`, result: 'completed' }));
      return Response.json({ success: true }, { headers: corsHeaders });
    }

    if (action !== 'create') return Response.json({ success: false }, { status: 400, headers: corsHeaders });

    const sourceId = String(body.sourceId || '');
    const tag = String(body.versionTag || '');
    const recipientEmail = String(body.recipientEmail || '').trim().toLowerCase();
    if (!/^[A-Za-z0-9_-]{1,140}$/.test(sourceId) || !/^v[1-9][0-9]*$/.test(tag) ||
        !APPROVED_CONTACT.test(recipientEmail) || recipientEmail.length > 120) {
      return Response.json({ success: false, error: 'Guarda una versión comercial e indica el correo del destinatario.' },
        { status: 400, headers: corsHeaders });
    }
    if (!env.EDGE_SECURITY_KV || !env.FIREBASE_SERVICE_ACCOUNT_JSON || !env.RESEND_API_KEY) {
      return Response.json({ success: false, error: 'El Portal Partner requiere almacenamiento y correo verificado.' },
        { status: 503, headers: corsHeaders });
    }
    const rootPath = `estimates/${sourceId}`;
    const [root, version] = await Promise.all([
      readServiceRecord(env, rootPath), readServiceRecord(env, `${rootPath}/versions/${tag}`),
    ]);
    if (!root || !version || root.isLocalOnly || root.storageScope === 'local_only' || root.detailStaging ||
        ['ARCHIVED', 'PENDING_DELETE'].includes(root.lifecycleState) ||
        !canReadCommercialRecord('estimates', root, actor) ||
        (!actor.isAdmin && commercialOwner('estimates', root) !== actor.username)) {
      return Response.json({ success: false, error: 'Versión comercial no disponible para compartir.' }, { status: 403, headers: corsHeaders });
    }
    const contactPolicy = await readServiceRecord(env, `governance_partner_contacts/${sourceId}`);
    if (contactPolicy?.active !== true || !Array.isArray(contactPolicy.emails) || !contactPolicy.emails.includes(recipientEmail)) {
      return Response.json({ success: false, error: 'El destinatario no ha sido autorizado por Comercial para esta cotización.' }, { status: 403, headers: corsHeaders });
    }
    let items: any[] = Array.isArray(version.items) ? version.items : [];
    if (validEstimateManifest(version.detailManifest)) {
      const manifest = version.detailManifest;
      const blocks: (Uint8Array<ArrayBuffer> | null)[] = [];
      for (let start = 0; start < manifest.blocks; start += 8) {
        blocks.push(...await Promise.all(Array.from({ length: Math.min(8, manifest.blocks - start) }, async (_, offset) => {
          const index = start + offset;
          const block = await readServiceRecord(env, `${rootPath}/detail_blocks/${manifest.generation}_${index}`);
          if (block?.versionTag !== tag || block.generation !== manifest.generation || block.index !== index || !block.payload?.b64) return null;
          return Uint8Array.from(atob(block.payload.b64), (char) => char.charCodeAt(0));
        })));
      }
      items = (await unpackEstimateDetail(manifest, blocks)).items;
    }
    const visibleItems = items.filter((item) => !item.isInfoRow);
    if (visibleItems.length === 0) {
      return Response.json(
        {
          success: false,
          error: 'La cotización no contiene líneas comerciales visibles para compartir en el Portal Partner.',
        },
        { status: 400, headers: corsHeaders }
      );
    }
    if (visibleItems.length > 120) {
      return Response.json(
        {
          success: false,
          error: `La cotización tiene ${visibleItems.length} líneas comerciales y el Portal Partner soporta hasta 120 líneas para conformidad íntegra. Exporta el Excel o PDF para compartir esta propuesta.`,
        },
        { status: 400, headers: corsHeaders }
      );
    }
    const sanitized = sanitizePartnerQuotePayload({
      estimateId: root.estimateId, dealId: root.dealId, partnerName: root.partnerName, clientName: root.clientFinalName,
      currency: body.currency, usdToClp: body.usdToClp, ufToClp: body.ufToClp,
      items: visibleItems,
    }, actor.username, body?.ttlDays);
    sanitized.recipientEmail = recipientEmail;
    sanitized.sourceId = sourceId;
    sanitized.estimateVersionTag = tag;
    const origin = new URL(context.request.url).origin;

    // Prefer short KV-backed token when EDGE_SECURITY_KV is attached (supports up to 120 items with ~60-char URL!)
    {
      const id = generateShortQuoteId();
      const sig = await createHmacSignature(`pqk1:${id}`, secret);
      const ttlSeconds = Math.max(300, sanitized.expiresAt - Math.floor(Date.now() / 1000));
      await env.EDGE_SECURITY_KV.put(`pquote:${id}`, JSON.stringify(sanitized), { expirationTtl: ttlSeconds });
      context.waitUntil?.(recordGovernanceEvent(env, { actor: actor.username, action: 'partner-link-issued',
        resource: `${rootPath}/versions/${tag}`, result: 'completed' }));
      const token = `pqk1.${id}.${sig}`;
      const shareUrl = `${origin}/?quote_share=${encodeURIComponent(token)}`;
      return Response.json(
        {
          success: true,
          token,
          shareUrl,
          storageMode: 'edge-kv',
          expiresAt: new Date(sanitized.expiresAt * 1000).toISOString(),
        },
        { status: 200, headers: corsHeaders }
      );
    }

  } catch {
    return Response.json({ success: false, error: 'Error generando enlace compartible.' }, { status: 500, headers: corsHeaders });
  }
};
