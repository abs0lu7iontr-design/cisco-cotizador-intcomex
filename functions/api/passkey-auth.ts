// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/passkey-auth
// Hardened WebAuthn / FIDO2 Passkeys sobre WebCrypto + EDGE_SECURITY_KV.
// CERO fallback a claves enviadas por el cliente; valida origin, rpIdHash,
// flags UP, signCount monotónico, desafío único y revocación en servidor.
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
  mintFirebaseCustomToken,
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
 * Strictly bounds-checked DER ECDSA -> IEEE P1363 (64-byte r||s) converter.
 * Rejects malformed lengths or trailing bytes.
 */
export function derToP1363(der: Uint8Array): Uint8Array | null {
  if (der.length < 8 || der.length > 74 || der[0] !== 0x30) return null;
  let offset = 2;
  let seqLen = der[1];
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    if (lenBytes !== 1 || offset >= der.length) return null;
    seqLen = der[offset++];
  }
  if (offset + seqLen !== der.length) return null;
  if (offset + 2 > der.length || der[offset] !== 0x02) return null;
  const rLen = der[offset + 1];
  const rStart = offset + 2;
  if (rLen <= 0 || rLen > 33 || rStart + rLen > der.length) return null;
  const rBytes = der.slice(rStart, rStart + rLen);

  offset = rStart + rLen;
  if (offset + 2 > der.length || der[offset] !== 0x02) return null;
  const sLen = der[offset + 1];
  const sStart = offset + 2;
  if (sLen <= 0 || sLen > 33 || sStart + sLen !== der.length) return null;
  const sBytes = der.slice(sStart, sStart + sLen);

  const out = new Uint8Array(64);
  const rTrim = rBytes[0] === 0 && rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
  const sTrim = sBytes[0] === 0 && sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
  if (rTrim.length > 32 || sTrim.length > 32) return null;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}

function bytesEqualConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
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

    const reqUrl = new URL(context.request.url);
    const expectedOrigin = reqUrl.origin;
    const expectedRpId = reqUrl.hostname;

    // Require EDGE_SECURITY_KV for all stateful passkey registration/verification
    if (!env.EDGE_SECURITY_KV) {
      return Response.json(
        {
          success: false,
          error:
            'Passkeys requiere el binding EDGE_SECURITY_KV activo en Cloudflare Pages para almacenamiento seguro en servidor.',
        },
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
          rpId: expectedRpId,
          expiresIn: 120,
        },
        { status: 200, headers: corsHeaders }
      );
    }

    // 2. Register Passkey public key (requires active authenticated Edge session + valid single-use challenge + clientDataJSON)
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
      const challengeToken = String(body?.challengeToken || '').trim();
      const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
      if (!credentialId || !publicKeySpkiB64 || !challengeToken || !clientDataJSONB64) {
        return Response.json(
          { success: false, error: 'Faltan parámetros de registro WebAuthn (challenge/clientData/publicKey).' },
          { status: 400, headers: corsHeaders }
        );
      }

      const chParts = challengeToken.split('.');
      if (chParts.length !== 3 || chParts[0] !== 'pkc1') {
        return Response.json({ success: false, error: 'Desafío de registro inválido.' }, { status: 400, headers: corsHeaders });
      }
      const [, chEncoded, chSig] = chParts;
      const expectedChSig = await createHmacSignature(chEncoded, challengeSecret);
      if (!timingSafeEqualStr(chSig.toLowerCase(), expectedChSig.toLowerCase())) {
        return Response.json({ success: false, error: 'Firma de desafío inválida.' }, { status: 403, headers: corsHeaders });
      }
      const chObj = JSON.parse(new TextDecoder().decode(fromBase64UrlBytes(chEncoded)));
      const nowSec = Math.floor(Date.now() / 1000);
      if (chObj.u !== session.username || Number(chObj.exp) <= nowSec) {
        return Response.json({ success: false, error: 'Desafío de registro expirado.' }, { status: 403, headers: corsHeaders });
      }
      const replayKey = `pkr:${chObj.c.slice(0, 24)}`;
      if (await isEdgeSessionRevoked(replayKey, env)) {
        return Response.json({ success: false, error: 'Desafío de registro ya utilizado.' }, { status: 403, headers: corsHeaders });
      }
      await revokeEdgeSessionJti(replayKey, Number(chObj.exp), env);

      const clientData = JSON.parse(new TextDecoder().decode(fromBase64UrlBytes(clientDataJSONB64)));
      if (
        clientData?.type !== 'webauthn.create' ||
        clientData?.challenge !== chObj.c ||
        clientData?.origin !== expectedOrigin
      ) {
        return Response.json(
          { success: false, error: 'clientDataJSON de registro WebAuthn inválido u origen no autorizado.' },
          { status: 403, headers: corsHeaders }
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

      await env.EDGE_SECURITY_KV.put(
        `passkey:${session.username}:${credentialId}`,
        JSON.stringify({
          username: session.username,
          credentialId,
          publicKeySpki: publicKeySpkiB64,
          signCount: 0,
          createdAt: new Date().toISOString(),
        }),
        { expirationTtl: 60 * 60 * 24 * 365 }
      );

      return Response.json(
        {
          success: true,
          username: session.username,
          credentialId,
          storedInEdgeKv: true,
        },
        { status: 200, headers: corsHeaders }
      );
    }

    // 3. Revoke Passkey from server KV
    if (action === 'revoke') {
      const session = await verifyEdgeSessionToken(context.request, env);
      if (!session.valid || !session.username) {
        return Response.json({ success: false, error: 'Sesión requerida para revocar Passkey.' }, { status: 401, headers: corsHeaders });
      }
      const credentialId = String(body?.credentialId || '').trim();
      if (!credentialId) {
        return Response.json({ success: false, error: 'credentialId requerido.' }, { status: 400, headers: corsHeaders });
      }
      const kvKey = `passkey:${session.username}:${credentialId}`;
      if (typeof env.EDGE_SECURITY_KV.delete === 'function') {
        await env.EDGE_SECURITY_KV.delete(kvKey);
      } else {
        await env.EDGE_SECURITY_KV.put(kvKey, JSON.stringify({ revoked: true }), { expirationTtl: 60 });
      }
      return Response.json({ success: true, revoked: true }, { status: 200, headers: corsHeaders });
    }

    // 4. Verify Passkey assertion and mint Edge session + Firebase Custom Token
    if (action === 'verify') {
      const username = String(body?.username || '').trim().toLowerCase();
      const challengeToken = String(body?.challengeToken || '').trim();
      const credentialId = String(body?.credentialId || '').trim();
      const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
      const authenticatorDataB64 = String(body?.authenticatorData || '').trim();
      const signatureB64 = String(body?.signature || '').trim();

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

      // Verify clientDataJSON matches type, challenge AND exact origin (anti-phishing)
      const clientDataBytes = fromBase64UrlBytes(clientDataJSONB64);
      const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
      if (
        clientData?.type !== 'webauthn.get' ||
        clientData?.challenge !== challengeObj.c ||
        clientData?.origin !== expectedOrigin
      ) {
        return Response.json(
          { success: false, error: 'Aserción WebAuthn inválida o de origen no autorizado.' },
          { status: 403, headers: corsHeaders }
        );
      }

      // STRICT SERVER-SIDE CREDENTIAL LOOKUP ONLY — NEVER accept caller-supplied publicKeySpki!
      const kvKey = `passkey:${username}:${credentialId}`;
      const kvRaw = await env.EDGE_SECURITY_KV.get(kvKey);
      if (!kvRaw) {
        return Response.json(
          { success: false, error: 'Passkey no registrada o revocada en el servidor.' },
          { status: 404, headers: corsHeaders }
        );
      }
      const storedRecord = JSON.parse(kvRaw);
      const storedSpki = String(storedRecord?.publicKeySpki || '').trim();
      if (!storedSpki || storedRecord?.revoked) {
        return Response.json(
          { success: false, error: 'Passkey revocada o corrupta.' },
          { status: 403, headers: corsHeaders }
        );
      }

      // Validate authenticatorData: min 37 bytes, rpIdHash === SHA-256(expectedRpId), UP flag (bit 0)
      const authDataBytes = fromBase64UrlBytes(authenticatorDataB64);
      if (authDataBytes.length < 37) {
        return Response.json({ success: false, error: 'authenticatorData WebAuthn incompleto.' }, { status: 403, headers: corsHeaders });
      }
      const expectedRpIdHash = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expectedRpId))
      );
      if (!bytesEqualConstantTime(authDataBytes.slice(0, 32), expectedRpIdHash)) {
        return Response.json({ success: false, error: 'rpIdHash WebAuthn no coincide con este dominio.' }, { status: 403, headers: corsHeaders });
      }
      const flags = authDataBytes[32];
      const userPresent = (flags & 0x01) !== 0;
      if (!userPresent) {
        return Response.json({ success: false, error: 'Presencia de usuario (UP) no verificada en Passkey.' }, { status: 403, headers: corsHeaders });
      }
      const newSignCount =
        ((authDataBytes[33] << 24) |
          (authDataBytes[34] << 16) |
          (authDataBytes[35] << 8) |
          authDataBytes[36]) >>>
        0;
      const prevSignCount = Number(storedRecord?.signCount) || 0;
      if (prevSignCount > 0 && newSignCount > 0 && newSignCount <= prevSignCount) {
        return Response.json(
          { success: false, error: 'Alerta de clonación Passkey (signCount no monotónico).' },
          { status: 403, headers: corsHeaders }
        );
      }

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

      // Persist updated signCount
      if (newSignCount > prevSignCount) {
        await env.EDGE_SECURITY_KV.put(
          kvKey,
          JSON.stringify({ ...storedRecord, signCount: newSignCount, lastUsedAt: new Date().toISOString() }),
          { expirationTtl: 60 * 60 * 24 * 365 }
        );
      }

      // Lookup active user in Firestore
      const projectId = resolveFirebaseProjectId(env);
      const userLookup = await fetchFirestoreUserRecordDetailed(projectId, username, env.FIREBASE_SERVICE_ACCOUNT_JSON);
      if (userLookup.status !== 'ok' || userLookup.user.is_active !== 1) {
        return Response.json({ success: false, error: 'Usuario inactivo o no encontrado.' }, { status: 403, headers: corsHeaders });
      }

      const rawRole = String(userLookup.user.role || 'user').trim().toLowerCase();
      const normalizedRole = rawRole === 'administrador' ? 'admin' : rawRole;
      const session = await mintEdgeSessionToken(userLookup.user.username, normalizedRole, env);
      if (!session) {
        return Response.json({ success: false, error: 'No se pudo emitir sesión Edge.' }, { status: 500, headers: corsHeaders });
      }

      const firebaseCustomToken = await mintFirebaseCustomToken(
        userLookup.user.username,
        {
          role: normalizedRole,
          admin: normalizedRole === 'admin',
          username: userLookup.user.username,
        },
        env.FIREBASE_SERVICE_ACCOUNT_JSON
      ).catch(() => null);

      const headers = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...corsHeaders,
      });
      headers.append('Set-Cookie', buildEdgeSessionCookie(session.token, 43200, context.request));
      return new Response(
        JSON.stringify({
          success: true,
          token: session.token,
          expiresAt: session.expiresAt,
          ...(firebaseCustomToken ? { firebaseCustomToken } : {}),
          user: {
            username: userLookup.user.username,
            full_name: userLookup.user.full_name,
            role: normalizedRole,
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
