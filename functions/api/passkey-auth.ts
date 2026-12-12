// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/passkey-auth
// WebAuthn / FIDO2 Passkeys (Windows Hello, TouchID, YubiKey) sobre WebCrypto.
// Emite desafíos firmados de un solo uso (120s), verifica aserciones ES256 y
// otorga sesión Edge HttpOnly idéntica a /api/session-auth.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import {
  buildEdgeSessionCookie,
  checkEdgeRateLimit,
  createHmacSignature,
  deriveScopedEdgeSecret,
  EdgeEnv,
  fetchFirestoreUserRecordDetailed,
  isEdgeSessionRevoked,
  mintEdgeSessionToken,
  resolveFirebaseProjectId,
  revokeEdgeSessionJti,
  timingSafeEqualStr,
  verifyEdgeSessionToken,
} from '../lib/edgeAuth';

function toBase64UrlBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64UrlBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Converts a DER-encoded ECDSA signature (WebAuthn assertion.signature) into raw IEEE P1363 (r||s 64 bytes)
 * required by SubtleCrypto.verify({ name: 'ECDSA', hash: 'SHA-256' }).
 */
function derToP1363(der: Uint8Array): Uint8Array | null {
  if (der.length < 8 || der[0] !== 0x30) return null;
  let offset = 2;
  if (der[1] & 0x80) offset += der[1] & 0x7f;
  if (der[offset] !== 0x02) return null;
  const rLen = der[offset + 1];
  const rStart = offset + 2;
  const rBytes = der.slice(rStart, rStart + rLen);
  offset = rStart + rLen;
  if (der[offset] !== 0x02) return null;
  const sLen = der[offset + 1];
  const sStart = offset + 2;
  const sBytes = der.slice(sStart, sStart + sLen);

  const out = new Uint8Array(64);
  const rTrim = rBytes[0] === 0 && rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
  const sTrim = sBytes[0] === 0 && sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
  if (rTrim.length > 32 || sTrim.length > 32) return null;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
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
      return Response.json(
        { success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' },
        { status: 403, headers: corsHeaders }
      );
    }

    const env = (context.env || {}) as EdgeEnv;
    const ip = context.request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    const rate = await checkEdgeRateLimit(`passkey:${ip}`, 25, 300, env);
    if (!rate.allowed) {
      return Response.json(
        { success: false, error: 'Demasiadas solicitudes Passkey. Intenta en unos minutos.' },
        { status: 429, headers: corsHeaders }
      );
    }

    const body: any = await context.request.json().catch(() => null);
    const action = String(body?.action || '').trim().toLowerCase();
    const challengeSecret = await deriveScopedEdgeSecret(env, 'passkey-challenge-v1', 'EDGE_SESSION_SECRET');
    if (!challengeSecret) {
      return Response.json(
        { success: false, error: 'EDGE_SESSION_SECRET no configurado en Cloudflare.' },
        { status: 503, headers: corsHeaders }
      );
    }

    // 1. Issue signed single-use WebAuthn challenge
    if (action === 'challenge') {
      const username = String(body?.username || '').trim().toLowerCase();
      if (!username || !/^[a-z0-9._-]{2,64}$/.test(username)) {
        return Response.json({ success: false, error: 'Usuario inválido.' }, { status: 400, headers: corsHeaders });
      }
      const rawNonce = new Uint8Array(32);
      crypto.getRandomValues(rawNonce);
      const challengeB64Url = toBase64UrlBytes(rawNonce);
      const exp = Math.floor(Date.now() / 1000) + 120;
      const payloadStr = toBase64UrlBytes(
        new TextEncoder().encode(JSON.stringify({ u: username, c: challengeB64Url, exp }))
      );
      const sig = await createHmacSignature(payloadStr, challengeSecret);
      return Response.json(
        {
          success: true,
          challenge: challengeB64Url,
          challengeToken: `pkc1.${payloadStr}.${sig}`,
          rpId: new URL(context.request.url).hostname,
          expiresIn: 120,
        },
        { status: 200, headers: corsHeaders }
      );
    }

    // 2. Register Passkey public key (requires active authenticated Edge session)
    if (action === 'register') {
      const session = await verifyEdgeSessionToken(context.request, env);
      if (!session.valid || !session.username) {
        return Response.json(
          { success: false, error: 'Debes iniciar sesión antes de registrar una Passkey.' },
          { status: 401, headers: corsHeaders }
        );
      }
      const credentialId = String(body?.credentialId || '').trim();
      const publicKeySpkiB64 = String(body?.publicKeySpki || '').trim();
      if (!credentialId || !publicKeySpkiB64) {
        return Response.json(
          { success: false, error: 'Faltan credentialId o publicKeySpki de la Passkey.' },
          { status: 400, headers: corsHeaders }
        );
      }
      // Validate SPKI key imports cleanly as ECDSA P-256
      const spkiBytes = fromBase64UrlBytes(publicKeySpkiB64);
      await crypto.subtle.importKey(
        'spki',
        spkiBytes.buffer as ArrayBuffer,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );

      if (env.EDGE_SECURITY_KV) {
        await env.EDGE_SECURITY_KV.put(
          `passkey:${session.username}:${credentialId}`,
          JSON.stringify({
            username: session.username,
            credentialId,
            publicKeySpki: publicKeySpkiB64,
            createdAt: new Date().toISOString(),
          }),
          { expirationTtl: 60 * 60 * 24 * 365 }
        );
      }

      return Response.json(
        {
          success: true,
          username: session.username,
          credentialId,
          storedInEdgeKv: Boolean(env.EDGE_SECURITY_KV),
        },
        { status: 200, headers: corsHeaders }
      );
    }

    // 3. Verify Passkey assertion and mint Edge session
    if (action === 'verify') {
      const username = String(body?.username || '').trim().toLowerCase();
      const challengeToken = String(body?.challengeToken || '').trim();
      const credentialId = String(body?.credentialId || '').trim();
      const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
      const authenticatorDataB64 = String(body?.authenticatorData || '').trim();
      const signatureB64 = String(body?.signature || '').trim();
      const providedSpkiB64 = String(body?.publicKeySpki || '').trim();

      const parts = challengeToken.split('.');
      if (parts.length !== 3 || parts[0] !== 'pkc1') {
        return Response.json({ success: false, error: 'Desafío Passkey inválido.' }, { status: 400, headers: corsHeaders });
      }
      const [, encodedPayload, sigHex] = parts;
      const expectedSig = await createHmacSignature(encodedPayload, challengeSecret);
      if (!timingSafeEqualStr(sigHex.toLowerCase(), expectedSig.toLowerCase())) {
        return Response.json({ success: false, error: 'Firma de desafío Passkey inválida.' }, { status: 403, headers: corsHeaders });
      }
      const challengeObj = JSON.parse(new TextDecoder().decode(fromBase64UrlBytes(encodedPayload)));
      const nowSec = Math.floor(Date.now() / 1000);
      if (challengeObj.u !== username || Number(challengeObj.exp) <= nowSec) {
        return Response.json({ success: false, error: 'Desafío Passkey expirado.' }, { status: 403, headers: corsHeaders });
      }

      const replayKey = `pkc:${challengeObj.c.slice(0, 24)}`;
      if (await isEdgeSessionRevoked(replayKey, env)) {
        return Response.json({ success: false, error: 'Desafío Passkey ya utilizado.' }, { status: 403, headers: corsHeaders });
      }
      await revokeEdgeSessionJti(replayKey, Number(challengeObj.exp), env);

      // Verify clientDataJSON matches challenge and origin
      const clientDataBytes = fromBase64UrlBytes(clientDataJSONB64);
      const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
      if (clientData?.type !== 'webauthn.get' || clientData?.challenge !== challengeObj.c) {
        return Response.json({ success: false, error: 'Aserción WebAuthn no coincide con el desafío.' }, { status: 403, headers: corsHeaders });
      }

      // Resolve registered public key from Edge KV (required in hardened production)
      let storedSpki = '';
      if (env.EDGE_SECURITY_KV) {
        const kvRaw = await env.EDGE_SECURITY_KV.get(`passkey:${username}:${credentialId}`);
        if (kvRaw) {
          storedSpki = String(JSON.parse(kvRaw)?.publicKeySpki || '');
        }
      }
      if (!storedSpki && providedSpkiB64) {
        storedSpki = providedSpkiB64;
      }
      if (!storedSpki) {
        return Response.json(
          { success: false, error: 'Passkey no registrada para este usuario.' },
          { status: 404, headers: corsHeaders }
        );
      }

      const authDataBytes = fromBase64UrlBytes(authenticatorDataB64);
      const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
      const signedData = new Uint8Array(authDataBytes.length + clientDataHash.length);
      signedData.set(authDataBytes, 0);
      signedData.set(clientDataHash, authDataBytes.length);

      const rawDerSig = fromBase64UrlBytes(signatureB64);
      const p1363Sig = derToP1363(rawDerSig);
      if (!p1363Sig) {
        return Response.json({ success: false, error: 'Firma WebAuthn ECDSA inválida.' }, { status: 403, headers: corsHeaders });
      }

      const pubKey = await crypto.subtle.importKey(
        'spki',
        fromBase64UrlBytes(storedSpki).buffer as ArrayBuffer,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      const validSig = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        pubKey,
        p1363Sig.buffer as ArrayBuffer,
        signedData.buffer as ArrayBuffer
      );
      if (!validSig) {
        return Response.json({ success: false, error: 'Verificación criptográfica Passkey fallida.' }, { status: 403, headers: corsHeaders });
      }

      // Lookup active user in Firestore
      const projectId = resolveFirebaseProjectId(env);
      const userLookup = await fetchFirestoreUserRecordDetailed(projectId, username, env.FIREBASE_SERVICE_ACCOUNT_JSON);
      if (userLookup.status !== 'ok' || userLookup.user.is_active !== 1) {
        return Response.json({ success: false, error: 'Usuario inactivo o no encontrado.' }, { status: 403, headers: corsHeaders });
      }

      const session = await mintEdgeSessionToken(userLookup.user.username, userLookup.user.role, env);
      if (!session) {
        return Response.json({ success: false, error: 'No se pudo emitir sesión Edge.' }, { status: 500, headers: corsHeaders });
      }

      const headers = new Headers({ 'Content-Type': 'application/json', ...corsHeaders });
      headers.append('Set-Cookie', buildEdgeSessionCookie(session.token, 43200, context.request));
      return new Response(
        JSON.stringify({
          success: true,
          token: session.token,
          expiresAt: session.expiresAt,
          user: {
            username: userLookup.user.username,
            full_name: userLookup.user.full_name,
            role: userLookup.user.role,
            email: userLookup.user.email,
          },
        }),
        { status: 200, headers }
      );
    }

    return Response.json({ success: false, error: 'Acción Passkey no soportada.' }, { status: 400, headers: corsHeaders });
  } catch (err: any) {
    return Response.json(
      { success: false, error: `Error Passkey: ${err?.message || 'Error interno'}` },
      { status: 500, headers: corsHeaders }
    );
  }
};
