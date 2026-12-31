// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/session-auth
// Verifies user credentials against Firestore and mints an HMAC-signed Edge
// session token (plus an optional Firebase Custom Token when SA JSON exists).
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { recordGovernanceEvent } from '../lib/governanceAudit';
import { patchServiceRecord } from '../lib/readServiceRecord';
import {
  doesPolicyPatchRequireEmailOtp,
  readSecurityPolicy,
  readSecurityPolicyStrict,
  SECURITY_POLICY_BOOLEAN_KEYS,
  type SecurityPolicyBooleanKey,
  writeSecurityPolicy,
} from '../lib/securityPolicy';
import { dispatchEmail } from './send-2fa-otp';
import {
  buildEdgeSessionCookie,
  checkEdgeRateLimit,
  consumeEdgeAuthorization,
  createHmacSignature,
  deriveScopedEdgeSecret,
  EdgeEnv,
  escapeHtml,
  extractVerifiedSessionJtiForLogout,
  fetchFirestoreUserRecordDetailed,
  invalidateEdgeUserStatusCache,
  mintEdgeSessionToken,
  mintFirebaseCustomToken,
  mintTwoFactorChallengeToken,
  normalizeRoleName,
  readBoundedJson,
  resolveFirebaseProjectId,
  revokeEdgeSessionJti,
  sha256Hex,
  timingSafeEqualStr,
  upgradeFirestoreUserLoginMetadata,
  verifyEdgeSessionToken,
  verifyFirestoreUserCredentialsDetailed,
  verifyTwoFactorProofToken,
} from '../lib/edgeAuth';

function isLocalOrigin(request: Request): boolean {
  try {
    const host = (new URL(request.url).hostname || '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

function isProductionTurnstileHost(request: Request): boolean {
  try {
    const host = (new URL(request.url).hostname || '').toLowerCase();
    return host === 'cisco-automated.pages.dev';
  } catch {
    return false;
  }
}

function isStrictTurnstileHost(request: Request): boolean {
  try {
    const host = (new URL(request.url).hostname || '').toLowerCase();
    return host === 'cisco-automated.pages.dev' || host.endsWith('.cisco-automated.pages.dev');
  } catch {
    return false;
  }
}

function buildAdminMasterOtpEmailHtml(
  adminUsername: string,
  code: string,
  changeSummary: string,
  ip: string
): string {
  const safeUser = escapeHtml(adminUsername);
  const safeCode = escapeHtml(code);
  const safeSummary = escapeHtml(changeSummary);
  const safeIp = escapeHtml(ip);
  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><title>Código Maestro de Seguridad</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#0f172a;color:#f8fafc;padding:24px;margin:0;">
  <div style="max-width:540px;margin:0 auto;background:#1e293b;border:1px solid #f59e0b;border-radius:16px;padding:28px;">
    <div style="display:inline-block;background:#78350f;color:#fde68a;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;margin-bottom:14px;">
      Panel Maestro de Seguridad • Confirmación Obligatoria
    </div>
    <h2 style="margin:0 0 10px 0;font-size:20px;color:#ffffff;">Autorización de Cambio de Ciberseguridad</h2>
    <p style="font-size:13px;color:#cbd5e1;line-height:1.5;margin:0 0 14px 0;">
      Hola <strong>@${safeUser}</strong>, se solicitó autorizar una modificación maestra de seguridad en <strong>Cisco Automated</strong>:
    </p>
    <div style="background:#0f172a;border:1px solid #334155;border-radius:10px;padding:12px 14px;font-size:13px;color:#fde68a;font-weight:600;margin-bottom:18px;">
      ${safeSummary}
    </div>
    <div style="background:#0f172a;border:2px dashed #f59e0b;border-radius:12px;padding:18px;text-align:center;margin:18px 0;">
      <div style="font-size:11px;text-transform:uppercase;color:#fbbf24;font-weight:700;margin-bottom:6px;">Código de Autorización (Uso Único • 10 min)</div>
      <div style="font-family:'Courier New',monospace;font-size:36px;font-weight:800;letter-spacing:8px;color:#38bdf8;">${safeCode}</div>
    </div>
    <p style="font-size:12px;color:#94a3b8;margin:0;">
      IP origen: <strong style="color:#e2e8f0;">${safeIp}</strong> • Si no solicitaste este cambio, ignora este correo y revoca tus sesiones activas de inmediato.
    </p>
  </div>
</body>
</html>`;
}

async function buildCanonicalAdminOtpIntent(body: any): Promise<
  | { ok: true; intentHash: string; summary: string }
  | { ok: false; error: string }
> {
  const intent = body?.intent;
  if (!intent || typeof intent !== 'object') {
    const legacySummary = String(body?.changeSummary || 'Modificación maestra de seguridad').trim().slice(0, 240);
    return { ok: true, intentHash: await sha256Hex(JSON.stringify({ legacySummary })), summary: legacySummary };
  }
  const intentAction = String(intent.action || '').trim().toLowerCase();
  if (intentAction === 'set_security_policy') {
    const canonicalPatch: Record<string, boolean> = {};
    for (const k of SECURITY_POLICY_BOOLEAN_KEYS) {
      if (typeof intent.patch?.[k] === 'boolean') canonicalPatch[k] = intent.patch[k];
    }
    if (Object.keys(canonicalPatch).length === 0) {
      return { ok: false, error: 'Intención de política de seguridad vacía.' };
    }
    const summary = `Política de seguridad: ${Object.entries(canonicalPatch).map(([k, v]) => `${k}=${v}`).join(', ')}`.slice(0, 240);
    return {
      ok: true,
      intentHash: await sha256Hex(JSON.stringify({ action: 'set_security_policy', patch: canonicalPatch })),
      summary,
    };
  }
  if (intentAction === 'admin_revoke_user_sessions') {
    const targetUsername = String(intent.targetUsername || '').trim().toLowerCase();
    if (!targetUsername || !/^[a-z0-9._-]{2,64}$/.test(targetUsername)) {
      return { ok: false, error: 'Nombre de usuario inválido para revocar sesiones.' };
    }
    return {
      ok: true,
      intentHash: await sha256Hex(JSON.stringify({ action: 'admin_revoke_user_sessions', targetUsername })),
      summary: `Revocar sesiones activas de @${targetUsername}`,
    };
  }
  return { ok: false, error: 'Acción de autorización maestra no reconocida.' };
}

async function verifyAdminSecurityOtpPayload(
  otpPayload: any,
  adminUsername: string,
  env: EdgeEnv,
  expectedIntentHash: string
): Promise<{ ok: true; changeSummary: string } | { ok: false; status: number; code: string; error: string }> {
  const code = String(otpPayload?.code || '').trim().replace(/\s+/g, '');
  const nonce = String(otpPayload?.nonce || '').trim();
  const expiresAt = Number(otpPayload?.expiresAt);
  const signature = String(otpPayload?.signature || '').trim().toLowerCase();
  const changeSummary = String(otpPayload?.changeSummary || '').trim().slice(0, 240);

  if (!code || !nonce || !signature || !Number.isInteger(expiresAt)) {
    return {
      ok: false,
      status: 403,
      code: 'ADMIN_EMAIL_OTP_REQUIRED',
      error: 'Debes confirmar el código de seguridad enviado a tu correo de Administrador antes de deshabilitar o modificar esta protección.',
    };
  }
  const verifyLimit = await checkEdgeRateLimit(`admin-sec-otp-verify:${adminUsername}`, 8, 600, env, { useKv: true });
  if (verifyLimit.unavailable) {
    return {
      ok: false,
      status: 503,
      code: 'OTP_RATE_LIMIT_UNAVAILABLE',
      error: 'Servicio de control temporalmente no disponible. Reintenta en unos segundos.',
    };
  }
  if (!verifyLimit.allowed) {
    return {
      ok: false,
      status: 429,
      code: 'OTP_RATE_LIMITED',
      error: 'Demasiados intentos de validación del código maestro. Solicita uno nuevo en unos minutos.',
    };
  }
  if (!/^\d{6}$/.test(code) || !/^[a-z0-9-]{8,64}$/i.test(nonce) || !/^[0-9a-f]{64}$/.test(signature)) {
    return { ok: false, status: 403, code: 'INVALID_ADMIN_OTP', error: 'Código de autorización malformado.' };
  }
  if (expiresAt <= Math.floor(Date.now() / 1000)) {
    return { ok: false, status: 403, code: 'EXPIRED_ADMIN_OTP', error: 'El código de seguridad ha expirado. Solicita uno nuevo.' };
  }
  const otpSecret = await deriveScopedEdgeSecret(env, 'admin-security-otp-v1', 'EDGE_SESSION_SECRET');
  if (!otpSecret) {
    return { ok: false, status: 503, code: 'OTP_UNAVAILABLE', error: 'Servicio criptográfico de autorización no disponible.' };
  }
  const expectedSig = await createHmacSignature(
    JSON.stringify(['admin-sec-otp', adminUsername, nonce, expiresAt, code, changeSummary, expectedIntentHash]),
    otpSecret
  );
  if (!timingSafeEqualStr(signature, expectedSig.toLowerCase())) {
    return { ok: false, status: 403, code: 'INVALID_ADMIN_OTP', error: 'Código de seguridad incorrecto o no corresponde a la acción solicitada.' };
  }
  const consumed = await consumeEdgeAuthorization(`admin-sec-otp:${nonce}`, expiresAt, env);
  if (!consumed) {
    return { ok: false, status: 403, code: 'USED_ADMIN_OTP', error: 'Este código de seguridad ya fue utilizado. Solicita uno nuevo.' };
  }
  return { ok: true, changeSummary };
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'POST, OPTIONS'),
  });
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'POST, OPTIONS');
  try {
    const csrf = verifyEdgeCsrfOrigin(context.request);
    if (!csrf.ok) {
      return new Response(
        JSON.stringify({ success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const ip = context.request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    // Tope amplio por IP para tráfico general (evita falsos 429 detrás de NAT corporativo); login tiene su propio bucket estricto
    const ipRate = await checkEdgeRateLimit(`session-auth:ip-general:${ip}`, 240, 300, context.env);
    if (ipRate.unavailable) {
      return new Response(
        JSON.stringify({ success: false, error: 'Servicio de control temporalmente no disponible.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    if (!ipRate.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Demasiados intentos desde esta IP. Intenta nuevamente en unos minutos.' }),
        { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const parsedBody = await readBoundedJson(context.request, 32 * 1024);
    if (!parsedBody.ok) {
      return new Response(
        JSON.stringify({ success: false, error: parsedBody.error }),
        { status: parsedBody.status, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const body: any = parsedBody.data || {};
    const action = String(body?.action || 'login').trim().toLowerCase();

    if (action === 'get_login_config') {
      const policy = await readSecurityPolicy(context.env);
      const hasTurnstileSecret = Boolean(
        String(context.env.TURNSTILE_SECRET_KEY || '').trim().replace(/^["']|["']$/g, '').trim()
      );
      const isProdHost = isProductionTurnstileHost(context.request);
      return new Response(
        JSON.stringify({
          success: true,
          turnstileEnabled: Boolean(policy.turnstileEnabled && (hasTurnstileSecret || isProdHost)),
          passkeyAuthEnabled: policy.passkeyAuthEnabled,
          identifierFirstLogin: policy.identifierFirstLogin,
          maintenanceMode: policy.maintenanceMode,
          exemptAccessoryArancelWithHardware: policy.exemptAccessoryArancelWithHardware,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    if (action === 'request_security_change_otp') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sesión autenticada requerida.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (normalizeRoleName(current.role) !== 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Solo administradores pueden solicitar códigos maestros de seguridad.' }),
          { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const otpSendRate = await checkEdgeRateLimit(`admin-sec-otp-send:${current.username}`, 5, 600, context.env, { useKv: true });
      if (otpSendRate.unavailable) {
        return new Response(
          JSON.stringify({ success: false, error: 'Servicio de control temporalmente no disponible.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (!otpSendRate.allowed) {
        return new Response(
          JSON.stringify({ success: false, error: 'Demasiados códigos solicitados. Espera unos minutos antes de reenviar.' }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const otpSecret = await deriveScopedEdgeSecret(context.env, 'admin-security-otp-v1', 'EDGE_SESSION_SECRET');
      if (!otpSecret) {
        return new Response(
          JSON.stringify({ success: false, error: 'Servicio criptográfico de autorización no configurado.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const projectId = resolveFirebaseProjectId(context.env);
      const adminDoc = await fetchFirestoreUserRecordDetailed(
        projectId,
        current.username,
        context.env.FIREBASE_SERVICE_ACCOUNT_JSON,
        { includeCredential: false }
      );
      const targetEmail = String(
        (adminDoc.status === 'ok' ? adminDoc.user.email : '') ||
          context.env.ADMIN_ALERT_EMAIL ||
          context.env.DEFAULT_REMINDER_EMAIL ||
          ''
      ).trim().toLowerCase();
      if (!targetEmail || !targetEmail.includes('@')) {
        return new Response(
          JSON.stringify({ success: false, error: 'Tu cuenta de Administrador no tiene un correo corporativo configurado para recibir códigos de seguridad.' }),
          { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const intentRes = await buildCanonicalAdminOtpIntent(body);
      if (!intentRes.ok) {
        return new Response(
          JSON.stringify({ success: false, error: intentRes.error }),
          { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const changeSummary = intentRes.summary;
      const rand = new Uint32Array(1);
      crypto.getRandomValues(rand);
      const code = String(100000 + (rand[0] % 900000));
      const nonce = crypto.randomUUID();
      const expiresAt = Math.floor(Date.now() / 1000) + 600;
      const signature = await createHmacSignature(
        JSON.stringify(['admin-sec-otp', current.username, nonce, expiresAt, code, changeSummary, intentRes.intentHash]),
        otpSecret
      );
      const sent = await dispatchEmail(
        targetEmail,
        '🔐 [Cisco Automated] Código Maestro para Cambio de Seguridad',
        buildAdminMasterOtpEmailHtml(current.username, code, changeSummary, ip),
        context.env
      );
      if (!sent.success) {
        return new Response(
          JSON.stringify({ success: false, error: sent.error || 'No se pudo enviar el código de seguridad a tu correo.' }),
          { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const maskedEmail = targetEmail.replace(/(.{2})(.*)(@.*)/, '$1***$3');
      return new Response(
        JSON.stringify({
          success: true,
          maskedEmail,
          expiresAt,
          challenge: { nonce, expiresAt, signature, changeSummary },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    if (action === 'admin_revoke_user_sessions') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sesión autenticada requerida.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (normalizeRoleName(current.role) !== 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Solo administradores pueden revocar sesiones de otros usuarios.' }),
          { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const targetUsername = String(body?.targetUsername || '').trim().toLowerCase();
      if (!targetUsername || !/^[a-z0-9._-]{2,64}$/.test(targetUsername)) {
        return new Response(
          JSON.stringify({ success: false, error: 'Indica un nombre de usuario válido para revocar sus sesiones.' }),
          { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const expectedIntentHash = await sha256Hex(
        JSON.stringify({ action: 'admin_revoke_user_sessions', targetUsername })
      );
      const otpCheck = await verifyAdminSecurityOtpPayload(body?.securityOtp, current.username, context.env, expectedIntentHash);
      if (!otpCheck.ok) {
        return new Response(
          JSON.stringify({ success: false, code: otpCheck.code, error: otpCheck.error }),
          { status: otpCheck.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const projectIdForCheck = resolveFirebaseProjectId(context.env);
      const targetDoc = await fetchFirestoreUserRecordDetailed(
        projectIdForCheck,
        targetUsername,
        context.env.FIREBASE_SERVICE_ACCOUNT_JSON,
        { includeCredential: false }
      );
      if (targetDoc.status === 'backend_error') {
        return new Response(
          JSON.stringify({ success: false, error: 'Servicio de directorio temporalmente no disponible.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (targetDoc.status !== 'ok') {
        return new Response(
          JSON.stringify({ success: false, error: `El usuario @${targetUsername} no existe en el directorio.` }),
          { status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const rotated = await patchServiceRecord(context.env, `users/${targetUsername}`, {
        sessionEpoch: crypto.randomUUID(),
      }, { requireExists: true });
      context.waitUntil?.(
        recordGovernanceEvent(context.env, {
          actor: current.username,
          action: 'admin-force-revoke-user',
          resource: `users/${targetUsername}`,
          result: rotated ? 'completed' : 'denied',
          category: 'access',
          severity: 'warning',
          detail: `admin_forced_global_signout:${targetUsername}`,
        })
      );
      if (!rotated) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se pudo revocar las sesiones del usuario indicado (verifica que exista).' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      await invalidateEdgeUserStatusCache(targetUsername, projectIdForCheck);
      return new Response(
        JSON.stringify({ success: true, targetUsername, revoked: true }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    if (action === 'get_security_policy') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sesión autenticada requerida.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (normalizeRoleName(current.role) !== 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Solo administradores pueden consultar esta política.' }),
          { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const policyRes = await readSecurityPolicyStrict(context.env);
      if (!policyRes.ok) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se pudo consultar la política de seguridad en el servidor.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      return new Response(
        JSON.stringify({ success: true, policy: policyRes.policy }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    if (action === 'set_security_policy') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sesión autenticada requerida.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (normalizeRoleName(current.role) !== 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Solo administradores pueden modificar esta política.' }),
          { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const patch: Partial<Record<SecurityPolicyBooleanKey, boolean>> = {};
      for (const k of SECURITY_POLICY_BOOLEAN_KEYS) {
        if (typeof body?.[k] === 'boolean') patch[k] = body[k];
      }
      if (Object.keys(patch).length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se recibieron parámetros válidos.' }),
          { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const currentPolicyRes = await readSecurityPolicyStrict(context.env, { bypassCache: true });
      if (!currentPolicyRes.ok) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se pudo consultar la política actual en el servidor.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const requiresEmailOtp = doesPolicyPatchRequireEmailOtp(currentPolicyRes.policy, patch);
      if (requiresEmailOtp) {
        const expectedIntentHash = await sha256Hex(
          JSON.stringify({ action: 'set_security_policy', patch })
        );
        const otpCheck = await verifyAdminSecurityOtpPayload(body?.securityOtp, current.username, context.env, expectedIntentHash);
        if (!otpCheck.ok) {
          return new Response(
            JSON.stringify({ success: false, code: otpCheck.code, error: otpCheck.error }),
            { status: otpCheck.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
          );
        }
      }
      const result = await writeSecurityPolicy(context.env, patch, current.username);
      const reduced = Boolean(
        result.policy &&
          (!result.policy.global2FAEnabled ||
            !result.policy.turnstileEnabled ||
            !result.policy.strictLoginRateLimit ||
            !result.policy.identifierFirstLogin ||
            result.policy.maintenanceMode)
      );
      context.waitUntil?.(
        recordGovernanceEvent(context.env, {
          actor: current.username,
          action: 'security-policy-updated',
          resource: 'system_security_policy/default',
          result: result.ok ? 'completed' : 'denied',
          category: 'access',
          severity: reduced || requiresEmailOtp ? 'warning' : 'info',
          detail: `${requiresEmailOtp ? 'otp_verified=true;' : ''}${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(';')}`,
        })
      );
      if (!result.ok || !result.policy) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se pudo persistir la política de seguridad en el servidor.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      return new Response(
        JSON.stringify({ success: true, policy: result.policy }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    if (action === 'logout') {
      const logoutToken = await extractVerifiedSessionJtiForLogout(context.request, context.env);
      if (logoutToken?.jti && logoutToken?.exp) {
        await revokeEdgeSessionJti(logoutToken.jti, logoutToken.exp, context.env);
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'Set-Cookie': buildEdgeSessionCookie('', 0, context.request),
          ...corsHeaders,
        },
      });
    }

    if (action === 'revoke_all') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sesión autenticada requerida.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const revokeRate = await checkEdgeRateLimit(`session-auth:revoke-all:${current.username}`, 6, 300, context.env);
      if (!revokeRate.allowed) {
        return new Response(
          JSON.stringify({ success: false, error: 'Demasiadas solicitudes de cierre global. Intenta en unos minutos.' }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (current.jti && current.exp) {
        await revokeEdgeSessionJti(current.jti, current.exp, context.env);
      }
      const rotated = await patchServiceRecord(context.env, `users/${current.username}`, {
        sessionEpoch: crypto.randomUUID(),
      });
      context.waitUntil?.(
        recordGovernanceEvent(context.env, {
          actor: current.username,
          action: 'session-revoke-all',
          resource: `users/${current.username}`,
          result: rotated ? 'completed' : 'denied',
          category: 'access',
          severity: rotated ? 'info' : 'warning',
          detail: 'self_service_global_signout',
        })
      );
      if (!rotated) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Se cerró la sesión actual, pero no se pudo invalidar el resto de dispositivos. Contacta a Seguridad TI.',
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              'Set-Cookie': buildEdgeSessionCookie('', 0, context.request),
              ...corsHeaders,
            },
          }
        );
      }
      await invalidateEdgeUserStatusCache(current.username, resolveFirebaseProjectId(context.env));
      return new Response(
        JSON.stringify({ success: true, revokedAll: true }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Set-Cookie': buildEdgeSessionCookie('', 0, context.request),
            ...corsHeaders,
          },
        }
      );
    }

    if (action === 'check') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        const isBackendError = Boolean(current.backendError);
        return new Response(
          JSON.stringify({
            success: false,
            authenticated: false,
            ...(isBackendError ? { code: 'unavailable' } : {}),
            error: current.error || 'Sesión Edge no activa.',
          }),
          { status: isBackendError ? 503 : 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          authenticated: true,
          expiresAt: current.exp ? current.exp * 1000 : undefined,
          user: { username: current.username, role: normalizeRoleName(current.role) },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    if (action === 'firebase_token') {
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (!current.valid || !current.username) {
        return new Response(
          JSON.stringify({ success: false, error: current.error || 'Sesión de servidor requerida.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const mintRate = await checkEdgeRateLimit(`session-auth:fb-mint:${current.username}`, 30, 300, context.env);
      if (!mintRate.allowed) {
        return new Response(
          JSON.stringify({ success: false, error: 'Límite de renovación de credenciales alcanzado.' }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      // Fail-closed: re-verify live active status & current role from Firestore
      const projectId = resolveFirebaseProjectId(context.env);
      const liveUser = await fetchFirestoreUserRecordDetailed(
        projectId,
        current.username,
        context.env.FIREBASE_SERVICE_ACCOUNT_JSON,
        { includeCredential: false }
      );
      if (liveUser.status === 'backend_error') {
        return new Response(
          JSON.stringify({ success: false, error: 'Servicio de directorio temporalmente no disponible.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      if (liveUser.status !== 'ok' || liveUser.user.is_active !== 1) {
        return new Response(
          JSON.stringify({ success: false, error: 'Cuenta desactivada o eliminada.' }),
          { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const role = normalizeRoleName(liveUser.user.role || current.role);
      const firebaseCustomToken = await mintFirebaseCustomToken(
        current.username,
        {
          role,
          admin: role === 'admin',
          username: current.username,
        },
        context.env.FIREBASE_SERVICE_ACCOUNT_JSON
      );
      if (!firebaseCustomToken) {
        return new Response(
          JSON.stringify({ success: false, error: 'No fue posible emitir token de sesión seguro.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      return new Response(
        JSON.stringify({ success: true, firebaseCustomToken }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    const username = String(body?.username || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const turnstileToken = String(body?.turnstileToken || '').trim();
    const twoFactorProof = String(body?.twoFactorProof || '').trim();

    if (!username || !password) {
      return new Response(
        JSON.stringify({ success: false, error: 'Usuario y contraseña requeridos.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // Consulta política de seguridad (fallback seguro a DEFAULT_SECURITY_POLICY con todas las protecciones activas;
    // el directorio de credenciales sigue aplicando fail-closed 503 si el servicio de datos no está disponible)
    const securityPolicy = await readSecurityPolicy(context.env);
    const maxLoginPerIp = securityPolicy.strictLoginRateLimit ? 35 : 120;
    const maxLoginPerUser = securityPolicy.strictLoginRateLimit ? 10 : 30;

    const loginIpRate = await checkEdgeRateLimit(`session-auth:login-ip:${ip}`, maxLoginPerIp, 300, context.env);
    if (loginIpRate.unavailable) {
      return new Response(
        JSON.stringify({ success: false, error: 'Servicio de control temporalmente no disponible.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    if (!loginIpRate.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Demasiados intentos de inicio de sesión desde esta IP. Espera unos minutos.' }),
        { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const userRate = await checkEdgeRateLimit(`session-auth:user:${username}:${ip}`, maxLoginPerUser, 900, context.env, { useKv: true });
    if (userRate.unavailable) {
      return new Response(
        JSON.stringify({ success: false, error: 'Servicio de control de acceso temporalmente no disponible.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    if (!userRate.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Demasiados intentos para esta cuenta desde tu IP. Espera unos minutos.' }),
        { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const secretKey = context.env.TURNSTILE_SECRET_KEY
      ? String(context.env.TURNSTILE_SECRET_KEY).trim().replace(/^["']|["']$/g, '').trim()
      : '';
    // Peek proof without consuming so invalid password attempts do not burn a valid 2FA proof
    const hasVerifiedTwoFactorProofPeek = twoFactorProof
      ? await verifyTwoFactorProofToken(twoFactorProof, username, ip, context.env, false)
      : false;

    // Desktop PyWebView (.exe running on file://) cannot render Cloudflare Turnstile widget.
    // When DESKTOP_BRIDGE_SECRET is configured, require matching X-Desktop-Bridge-Secret header;
    // otherwise require absence of browser Origin/Referer/Sec-Fetch-Mode + Desktop UA under strict 4/15min IP cap.
    const ua = (context.request.headers.get('User-Agent') || '').trim();
    const hasBrowserNavHeaders = Boolean(
      context.request.headers.get('Origin') ||
      context.request.headers.get('Referer') ||
      context.request.headers.get('Sec-Fetch-Mode')
    );
    const configuredDesktopSecret = String(context.env.DESKTOP_BRIDGE_SECRET || '').trim();
    const providedDesktopSecret = (context.request.headers.get('X-Desktop-Bridge-Secret') || '').trim();
    const prodHost = isProductionTurnstileHost(context.request);
    const strictHost = isStrictTurnstileHost(context.request);
    const requireDesktopSecret = strictHost && securityPolicy.turnstileEnabled;
    const desktopSecretOk = configuredDesktopSecret
      ? Boolean(providedDesktopSecret && timingSafeEqualStr(providedDesktopSecret, configuredDesktopSecret))
      : !requireDesktopSecret;
    const isNativeDesktopBridge =
      !hasBrowserNavHeaders &&
      body?.desktopClient === true &&
      ua.startsWith('CiscoAutomatedDesktop/') &&
      desktopSecretOk;
    if (isNativeDesktopBridge) {
      const desktopRate = await checkEdgeRateLimit(`session-auth:desktop-ip:${ip}`, 4, 900, context.env, { useKv: true });
      if (desktopRate.unavailable) {
        return new Response(
          JSON.stringify({ success: false, error: 'Servicio de control temporalmente no disponible.' }),
          { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }
      if (!desktopRate.allowed) {
        return new Response(
          JSON.stringify({ success: false, error: 'Demasiados intentos desde la App Desktop. Reintenta en unos minutos.' }),
          { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }
    }

    // Fail-closed en producción (cisco-automated.pages.dev) si falta TURNSTILE_SECRET_KEY;
    // en entornos preview (develop.cisco-automated.pages.dev) donde el secreto no está provisionado, no bloquear el acceso.
    if (
      securityPolicy.turnstileEnabled &&
      prodHost &&
      !secretKey &&
      !hasVerifiedTwoFactorProofPeek &&
      !isNativeDesktopBridge
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'TURNSTILE_MISCONFIGURED',
          error: 'Verificación anti-bot temporalmente no disponible en el servidor.',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }
    const mustVerifyTurnstile = Boolean(
      securityPolicy.turnstileEnabled &&
        secretKey &&
        !hasVerifiedTwoFactorProofPeek &&
        !isNativeDesktopBridge &&
        (turnstileToken || strictHost)
    );
    if (mustVerifyTurnstile) {
      if (!turnstileToken) {
        const denyCode =
          body?.desktopClient === true && !desktopSecretOk
            ? 'DESKTOP_SECRET_REQUIRED'
            : 'TURNSTILE_REQUIRED';
        return new Response(
          JSON.stringify({
            success: false,
            code: denyCode,
            error:
              denyCode === 'DESKTOP_SECRET_REQUIRED'
                ? 'Autenticación de escritorio no habilitada o verificación de seguridad requerida.'
                : 'Verificación de seguridad requerida.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }
      const fd = new FormData();
      fd.append('secret', secretKey);
      fd.append('response', turnstileToken);
      if (ip && ip !== '0.0.0.0') fd.append('remoteip', ip);
      const tsRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(8000)
          : undefined,
        body: fd,
      });
      const tsData: any = await tsRes.json().catch(() => ({}));
      const tsHostname = String(tsData?.hostname || '').trim().toLowerCase();
      const tsHostnameOk = !strictHost || (Boolean(tsHostname) && (tsHostname === 'cisco-automated.pages.dev' || tsHostname.endsWith('.cisco-automated.pages.dev')));
      if (!tsData?.success || !tsHostnameOk) {
        return new Response(
          JSON.stringify({ success: false, error: 'Desafío de seguridad inválido o expirado.' }),
          { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }
    }

    const projectId = resolveFirebaseProjectId(context.env);
    const credCheck = await verifyFirestoreUserCredentialsDetailed(
      projectId,
      username,
      password,
      undefined,
      context.env.FIREBASE_SERVICE_ACCOUNT_JSON
    );
    if (credCheck.status === 'backend_error') {
      const isQuotaExceeded = credCheck.httpStatus === 429;
      return new Response(
        JSON.stringify({
          success: false,
          code: isQuotaExceeded ? 'QUOTA_EXCEEDED' : 'DIRECTORY_UNAVAILABLE',
          error: isQuotaExceeded
            ? 'Cuota diaria de Base Cloud alcanzada. Se reinicia a las 00:00 PT (aprox. 05:00 CL). Usa Modo Offline si ya ingresaste antes en este equipo o contacta al Administrador.'
            : 'Servicio de directorio de usuarios no disponible temporalmente.',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }
    if (credCheck.status !== 'ok') {
      return new Response(
        JSON.stringify({ success: false, error: 'Credenciales inválidas o usuario inactivo.' }),
        { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }
    const verifiedUser = credCheck.user;
    // Consume single-use 2FA proof only after credentials succeed
    const hasVerifiedTwoFactorProof = twoFactorProof
      ? await verifyTwoFactorProofToken(twoFactorProof, verifiedUser.username, ip, context.env, true)
      : false;

    // Control adaptativo y política configurable por Admin en servidor
    const cf = (context.request as any).cf || {};
    const hasCfCountry = Boolean(cf && cf.country && String(cf.country).trim().length > 0);
    const localDev = !hasCfCountry && isLocalOrigin(context.request);
    const country = hasCfCountry ? String(cf.country).toUpperCase().trim() : localDev ? 'CL' : 'UNKNOWN';
    const isOutsideChile = country !== 'CL';
    const isVerifiedAdminRole = normalizeRoleName(verifiedUser.role) === 'admin';
    if (securityPolicy.maintenanceMode && !isVerifiedAdminRole) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MAINTENANCE_MODE',
          error: 'La plataforma se encuentra en Modo Mantenimiento programado. Solo los Administradores pueden ingresar temporalmente.',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }
    const requires2FA =
      securityPolicy.global2FAEnabled &&
      ((securityPolicy.require2FAOutsideChile && isOutsideChile) ||
        (securityPolicy.require2FAForAdminsInChile && isVerifiedAdminRole && !isOutsideChile));
    const twoFactorReason: 'international' | 'admin_policy' = isOutsideChile ? 'international' : 'admin_policy';

    if (requires2FA) {
      const proofValid = hasVerifiedTwoFactorProof;
      if (!proofValid) {
        const twoFactorChallenge = await mintTwoFactorChallengeToken(verifiedUser.username, ip, context.env);
        return new Response(
          JSON.stringify({
            success: false,
            requires2FA: true,
            twoFactorReason,
            twoFactorChallenge,
            geo: {
              country,
              city: String(cf.city || (localDev ? 'Santiago' : 'Desconocida')).trim(),
              region: String(cf.region || (localDev ? 'RM' : 'N/A')).trim(),
              ip,
              isChile: !isOutsideChile,
              requires2FA: true,
            },
            user: {
              username: verifiedUser.username,
              role: verifiedUser.role,
              full_name: verifiedUser.full_name,
              email: verifiedUser.email,
            },
            error: 'Se requiere verificación 2FA adicional antes de emitir sesión.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
    }

    const ttlSeconds = 43200;
    const normalizedVerifiedRole = normalizeRoleName(verifiedUser.role);
    const isVerifiedAdmin = normalizedVerifiedRole === 'admin';
    const session = await mintEdgeSessionToken(verifiedUser.username, normalizedVerifiedRole, context.env, ttlSeconds,
      hasVerifiedTwoFactorProof, verifiedUser.sessionEpoch);
    if (!session) {
      return new Response(
        JSON.stringify({ success: false, error: 'Servicio de autenticación no configurado en el servidor.' }),
        { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }

    const firebaseCustomToken = await mintFirebaseCustomToken(
      verifiedUser.username,
      {
        role: normalizedVerifiedRole,
        admin: isVerifiedAdmin,
        username: verifiedUser.username,
        email: verifiedUser.email || undefined,
      },
      context.env.FIREBASE_SERVICE_ACCOUNT_JSON
    );

    const metadataTask = (async () => {
      await upgradeFirestoreUserLoginMetadata(
        projectId,
        verifiedUser.username,
        undefined,
        context.env.FIREBASE_SERVICE_ACCOUNT_JSON
      );
    })().catch((error) => {
      console.warn('[Session metadata] No se pudo preparar la actualización', {
        type: error instanceof Error ? error.name : 'UnknownError',
      });
    });
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(metadataTask);
    }

    return new Response(
      JSON.stringify({
        success: true,
        sessionToken: session.token,
        expiresAt: session.expiresAt,
        ...(firebaseCustomToken ? { firebaseCustomToken } : {}),
        user: {
          username: verifiedUser.username,
          role: normalizedVerifiedRole,
          full_name: verifiedUser.full_name,
          email: verifiedUser.email,
        },
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'Set-Cookie': buildEdgeSessionCookie(session.token, ttlSeconds, context.request),
          ...corsHeaders,
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Error interno en autenticación.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
    );
  }
};
