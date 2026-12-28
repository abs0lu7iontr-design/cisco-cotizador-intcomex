// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/session-auth
// Verifies user credentials against Firestore and mints an HMAC-signed Edge
// session token (plus an optional Firebase Custom Token when SA JSON exists).
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { recordGovernanceEvent } from '../lib/governanceAudit';
import { patchServiceRecord } from '../lib/readServiceRecord';
import { readSecurityPolicy, readSecurityPolicyStrict, writeSecurityPolicy } from '../lib/securityPolicy';
import {
  buildEdgeSessionCookie,
  checkEdgeRateLimit,
  EdgeEnv,
  fetchFirestoreUserRecordDetailed,
  mintEdgeSessionToken,
  mintFirebaseCustomToken,
  mintTwoFactorChallengeToken,
  normalizeRoleName,
  readBoundedJson,
  resolveFirebaseProjectId,
  revokeEdgeSessionJti,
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

function isStrictTurnstileHost(request: Request): boolean {
  try {
    const host = (new URL(request.url).hostname || '').toLowerCase();
    return host === 'cisco-automated.pages.dev' || host.endsWith('.cisco-automated.pages.dev');
  } catch {
    return false;
  }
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
      return new Response(
        JSON.stringify({ success: true, turnstileEnabled: policy.turnstileEnabled }),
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
      const policy = await readSecurityPolicy(context.env);
      return new Response(
        JSON.stringify({ success: true, policy }),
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
      const patch: Record<string, boolean> = {};
      for (const k of ['global2FAEnabled', 'require2FAForAdminsInChile', 'require2FAOutsideChile', 'turnstileEnabled'] as const) {
        if (typeof body?.[k] === 'boolean') patch[k] = body[k];
      }
      if (Object.keys(patch).length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se recibieron parámetros válidos.' }),
          { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
        );
      }
      const result = await writeSecurityPolicy(context.env, patch, current.username);
      const reduced = Boolean(result.policy && (!result.policy.global2FAEnabled || !result.policy.turnstileEnabled));
      context.waitUntil?.(
        recordGovernanceEvent(context.env, {
          actor: current.username,
          action: 'security-policy-updated',
          resource: 'system_security_policy/default',
          result: result.ok ? 'completed' : 'denied',
          category: 'access',
          severity: reduced ? 'warning' : 'info',
          detail: Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(';'),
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
      const current = await verifyEdgeSessionToken(context.request, context.env);
      if (current.valid && current.jti && current.exp) {
        await revokeEdgeSessionJti(current.jti, current.exp, context.env);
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
        return new Response(
          JSON.stringify({ success: false, authenticated: false, error: current.error || 'Sesión Edge no activa.' }),
          { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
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
        context.env.FIREBASE_SERVICE_ACCOUNT_JSON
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

    const loginIpRate = await checkEdgeRateLimit(`session-auth:login-ip:${ip}`, 35, 300, context.env);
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

    const userRate = await checkEdgeRateLimit(`session-auth:user:${username}:${ip}`, 10, 900, context.env, { useKv: true });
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
    const requireDesktopSecret = isStrictTurnstileHost(context.request);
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

    // Verificar Turnstile cuando el cliente aporta token o en dominios productivos oficiales
    // (exime Turnstile solo si el proof 2FA ya fue verificado o es el puente nativo Desktop con rate limit estricto)
    const securityPolicyRes = await readSecurityPolicyStrict(context.env);
    if (!securityPolicyRes.ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'No se pudo consultar la política de seguridad del servidor.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders } }
      );
    }
    const securityPolicy = securityPolicyRes.policy;
    const strictHost = isStrictTurnstileHost(context.request);
    if (
      securityPolicy.turnstileEnabled &&
      strictHost &&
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
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Servicio de directorio de usuarios no disponible temporalmente.',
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
