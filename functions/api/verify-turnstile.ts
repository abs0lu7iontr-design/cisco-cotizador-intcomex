// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS - SERVERLESS TURNSTILE SITEVERIFY ENDPOINT
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { checkEdgeRateLimit, readBoundedJson } from '../lib/edgeAuth';

interface Env {
  TURNSTILE_SECRET_KEY?: string;
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'POST, OPTIONS'),
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'POST, OPTIONS');
  try {
    const csrf = verifyEdgeCsrfOrigin(context.request);
    if (!csrf.ok) {
      return new Response(
        JSON.stringify({ success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const ip = context.request.headers.get('CF-Connecting-IP') || '';
    const rl = await checkEdgeRateLimit(`turnstile:${ip || 'unknown'}`, 30, 300, context.env as any);
    if (!rl.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Límite de verificaciones Turnstile alcanzado. Espera unos minutos.' }),
        { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const bodyRes = await readBoundedJson(context.request, 16 * 1024);
    if (!bodyRes.ok) {
      return new Response(
        JSON.stringify({ success: false, error: bodyRes.error }),
        { status: bodyRes.status, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const body: any = bodyRes.data;
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, error: 'Cuerpo JSON inválido.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const rawToken = body?.token || body?.response || '';
    const token = String(rawToken).trim().replace(/^["']|["']$/g, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Token Turnstile no proporcionado.',
          'error-codes': ['missing-input-response'],
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    const secretKey = context.env.TURNSTILE_SECRET_KEY
      ? String(context.env.TURNSTILE_SECRET_KEY).trim().replace(/^["']|["']$/g, '').trim()
      : '';

    if (!secretKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'Servicio Turnstile no configurado en el servidor.' }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }

    const formData = new FormData();
    formData.append('secret', secretKey);
    formData.append('response', token);
    if (ip) {
      formData.append('remoteip', ip);
    }

    const siteVerifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(8000)
        : undefined,
      body: formData,
    });

    const outcome: any = await siteVerifyRes.json().catch(() => ({ success: false, 'error-codes': ['invalid-siteverify-json'] }));

    if (outcome.success) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    } else {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Desafío de seguridad no válido o rechazado por Cloudflare.',
          'error-codes': outcome['error-codes'],
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        }
      );
    }
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Error interno de validación Turnstile.' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      }
    );
  }
};
