// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/passkey-auth
// Hardened WebAuthn / FIDO2 Passkeys sobre WebCrypto + EDGE_SECURITY_KV.
// CERO fallback a claves enviadas por el cliente; valida origin, rpIdHash,
// flags UP, signCount monotónico, desafío único y revocación en servidor.
// ============================================================================

import { buildEdgeCorsHeaders, isAllowedEdgeOrigin, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { readSecurityPolicyStrict } from '../lib/securityPolicy';
import {
  buildEdgeSessionCookie,
  checkEdgeRateLimit,
  consumeEdgeAuthorization,
  createHmacSignature,
  deriveScopedEdgeSecret,
  EdgeEnv,
  fetchFirestoreUserRecordDetailed,
  mintEdgeSessionToken,
  mintFirebaseCustomToken,
  readBoundedJson,
  resolveFirebaseProjectId,
  sha256Hex,
  timingSafeEqualStr,
  verifyEdgeSessionToken,
  verifyFirestoreUserCredentialsDetailed,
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

async function extractP256CoseSpkiFromAuthData(coseBytes: Uint8Array): Promise<Uint8Array | null> {
  if (!coseBytes || coseBytes.length < 16) return null;
  let pos = 0;
  const readLen = (ai: number): number | null => {
    if (ai < 24) return ai;
    if (ai === 24 && pos < coseBytes.length) return coseBytes[pos++];
    if (ai === 25 && pos + 1 < coseBytes.length) {
      const v = (coseBytes[pos] << 8) | coseBytes[pos + 1];
      pos += 2;
      return v;
    }
    return null;
  };
  const readInt = (): number | null => {
    if (pos >= coseBytes.length) return null;
    const b = coseBytes[pos++];
    const mt = (b >> 5) & 0x07;
    const val = readLen(b & 0x1f);
    if (val === null) return null;
    if (mt === 0) return val;
    if (mt === 1) return -1 - val;
    return null;
  };
  const skipAny = (depth = 0): boolean => {
    if (depth > 8 || pos >= coseBytes.length) return false;
    const b = coseBytes[pos++];
    const mt = (b >> 5) & 0x07;
    const ai = b & 0x1f;
    if (mt <= 1) return readLen(ai) !== null;
    if (mt === 2 || mt === 3) {
      const l = readLen(ai);
      if (l === null || pos + l > coseBytes.length) return false;
      pos += l;
      return true;
    }
    if (mt === 4) {
      const n = readLen(ai);
      if (n === null) return false;
      for (let i = 0; i < n; i++) if (!skipAny(depth + 1)) return false;
      return true;
    }
    if (mt === 5) {
      const n = readLen(ai);
      if (n === null) return false;
      for (let i = 0; i < n; i++) if (!skipAny(depth + 1) || !skipAny(depth + 1)) return false;
      return true;
    }
    if (mt === 7 && ai < 24) return true;
    return false;
  };

  const hdr = coseBytes[pos++];
  if ((hdr & 0xe0) !== 0xa0) return null;
  const pairs = readLen(hdr & 0x1f);
  if (pairs === null) return null;

  let kty: number | null = null;
  let alg: number | null = null;
  let crv: number | null = null;
  let xBytes: Uint8Array | null = null;
  let yBytes: Uint8Array | null = null;

  for (let i = 0; i < pairs; i++) {
    const key = readInt();
    if (key === null || pos >= coseBytes.length) return null;
    if (key === 1 || key === 3 || key === -1) {
      const v = readInt();
      if (v === null) return null;
      if (key === 1) kty = v;
      else if (key === 3) alg = v;
      else crv = v;
    } else if (key === -2 || key === -3) {
      const vh = coseBytes[pos++];
      if ((vh & 0xe0) !== 0x40) return null;
      const l = readLen(vh & 0x1f);
      if (l === null || pos + l > coseBytes.length) return null;
      const slice = coseBytes.subarray(pos, pos + l);
      pos += l;
      if (key === -2) xBytes = slice;
      else yBytes = slice;
    } else if (!skipAny(1)) {
      return null;
    }
  }

  if (kty !== 2 || crv !== 1 || (alg !== null && alg !== -7)) return null;
  if (!xBytes || !yBytes || xBytes.length !== 32 || yBytes.length !== 32) return null;

  const jwkKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64UrlBytes(xBytes),
      y: toBase64UrlBytes(yBytes),
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['verify']
  );
  const exported = await crypto.subtle.exportKey('spki', jwkKey);
  return new Uint8Array(exported);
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
    const rate = await checkEdgeRateLimit(`passkey:${ip}`, 25, 300, env, { useKv: true });
    if (rate.unavailable) {
      return Response.json(
        { success: false, error: 'Servicio de control temporalmente no disponible.' },
        { status: 503, headers: corsHeaders }
      );
    }
    if (!rate.allowed) {
      return Response.json(
        { success: false, error: 'Demasiadas solicitudes Passkey. Intenta en unos minutos.' },
        { status: 429, headers: corsHeaders }
      );
    }

    const bodyRes = await readBoundedJson(context.request, 64 * 1024);
    if (bodyRes.ok === false) {
      return Response.json({ success: false, error: bodyRes.error }, { status: bodyRes.status, headers: corsHeaders });
    }
    const body: any = bodyRes.data;
    const action = String(body?.action || '').trim().toLowerCase();
    const challengeSecret = await deriveScopedEdgeSecret(env, 'passkey-challenge-v1', 'EDGE_SESSION_SECRET');
    if (!challengeSecret) {
      return Response.json(
        { success: false, error: 'Configuración de autenticación biométrica incompleta en el servidor.' },
        { status: 503, headers: corsHeaders }
      );
    }

    const reqUrl = new URL(context.request.url);
    const reqOrigin = String(context.request.headers.get('Origin') || '').trim();
    const isTauriOrigin = Boolean(
      reqOrigin &&
      isAllowedEdgeOrigin(reqOrigin) &&
      (reqOrigin.toLowerCase().includes('tauri.localhost') || reqOrigin.toLowerCase().startsWith('tauri://'))
    );
    const expectedOrigin = isTauriOrigin ? reqOrigin : reqUrl.origin;
    const expectedRpId = isTauriOrigin
      ? (reqOrigin.toLowerCase().startsWith('tauri://') ? 'localhost' : 'tauri.localhost')
      : reqUrl.hostname;

    // Require EDGE_SECURITY_KV for all stateful passkey registration/verification
    if (!env.EDGE_SECURITY_KV) {
      return Response.json(
        {
          success: false,
          error:
            'El almacenamiento seguro de Passkeys no está habilitado en este servidor.',
        },
        { status: 503, headers: corsHeaders }
      );
    }

    // 1. Issue signed single-use WebAuthn challenge (supports explicit username OR discoverable resident passkey login)
    if (action === 'challenge') {
      const username = String(body?.username || '').trim().toLowerCase();
      if (username && !/^[a-z0-9._-]{2,64}$/.test(username)) {
        return Response.json({ success: false, error: 'Usuario inválido.' }, { status: 400, headers: corsHeaders });
      }
      const rawNonce = new Uint8Array(32);
      crypto.getRandomValues(rawNonce);
      const challengeB64Url = toBase64UrlBytes(rawNonce);
      const exp = Math.floor(Date.now() / 1000) + 120;
      const payloadStr = toBase64UrlBytes(
        new TextEncoder().encode(JSON.stringify({ u: username || '__discoverable__', c: challengeB64Url, exp }))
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
        { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
      );
    }

    // 2. Register Passkey public key (requires active authenticated Edge session + valid single-use challenge + clientDataJSON)
    if (action === 'register') {
      const regPolicyRes = await readSecurityPolicyStrict(env);
      if (!regPolicyRes.ok) {
        return Response.json(
          { success: false, error: 'No se pudo consultar la política de seguridad del servidor.' },
          { status: 503, headers: corsHeaders }
        );
      }
      if (!regPolicyRes.policy.passkeyAuthEnabled) {
        return Response.json(
          { success: false, error: 'El registro y acceso mediante Passkeys está deshabilitado temporalmente por el Administrador.' },
          { status: 403, headers: corsHeaders }
        );
      }
      const session = await verifyEdgeSessionToken(context.request, env);
      if (!session.valid || !session.username) {
        return Response.json(
          { success: false, error: 'Debes iniciar sesión antes de registrar una Passkey.' },
          { status: 401, headers: corsHeaders }
        );
      }
      if (!session.reauthenticated) {
        const currentPassword = String(body?.currentPassword || '');
        if (!currentPassword) {
          return Response.json(
            { success: false, error: 'Confirma tu contraseña actual (o verificación reciente) antes de registrar una Passkey.' },
            { status: 403, headers: corsHeaders }
          );
        }
        const stepUpRate = await checkEdgeRateLimit(`passkey-stepup:${session.username}`, 5, 900, env, { useKv: true });
        if (stepUpRate.unavailable) {
          return Response.json(
            { success: false, error: 'Control de seguridad temporalmente no disponible. Reintenta en unos segundos.' },
            { status: 503, headers: corsHeaders }
          );
        }
        if (!stepUpRate.allowed) {
          return Response.json(
            { success: false, error: 'Demasiados intentos de verificación. Espera unos minutos.' },
            { status: 429, headers: corsHeaders }
          );
        }
        const reauth = await verifyFirestoreUserCredentialsDetailed(
          resolveFirebaseProjectId(env),
          session.username,
          currentPassword,
          undefined,
          env.FIREBASE_SERVICE_ACCOUNT_JSON
        );
        if (reauth.status === 'backend_error') {
          return Response.json(
            { success: false, error: 'No se pudo validar tu contraseña en este momento.' },
            { status: 503, headers: corsHeaders }
          );
        }
        if (reauth.status !== 'ok') {
          return Response.json(
            { success: false, error: 'Contraseña actual incorrecta.' },
            { status: 403, headers: corsHeaders }
          );
        }
      }
      const credentialId = String(body?.credentialId || '').trim();
      const publicKeySpkiB64 = String(body?.publicKeySpki || '').trim();
      const challengeToken = String(body?.challengeToken || '').trim();
      const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
      const attestationObjectB64 = String(body?.attestationObject || '').trim();
      if (
        !credentialId ||
        credentialId.length > 1400 ||
        !/^[A-Za-z0-9_-]+$/.test(credentialId) ||
        !publicKeySpkiB64 ||
        !challengeToken ||
        !clientDataJSONB64 ||
        !attestationObjectB64
      ) {
        return Response.json(
          { success: false, error: 'Faltan parámetros de registro WebAuthn (challenge/clientData/attestationObject/publicKey).' },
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
      let chObj: any;
      let clientData: any;
      let attestationBytes: Uint8Array;
      let spkiBytes: Uint8Array;
      try {
        chObj = JSON.parse(new TextDecoder().decode(fromBase64UrlBytes(chEncoded)));
        clientData = JSON.parse(new TextDecoder().decode(fromBase64UrlBytes(clientDataJSONB64)));
        attestationBytes = fromBase64UrlBytes(attestationObjectB64);
        spkiBytes = fromBase64UrlBytes(publicKeySpkiB64);
      } catch {
        return Response.json({ success: false, error: 'Carga WebAuthn malformada.' }, { status: 400, headers: corsHeaders });
      }
      const nowSec = Math.floor(Date.now() / 1000);
      if (chObj.u !== session.username || Number(chObj.exp) <= nowSec) {
        return Response.json({ success: false, error: 'Desafío de registro expirado.' }, { status: 403, headers: corsHeaders });
      }
      const replayKey = `pkr:${chObj.c.slice(0, 24)}`;
      if (!await consumeEdgeAuthorization(replayKey, Number(chObj.exp), env)) {
        return Response.json({ success: false, error: 'Desafío de registro ya utilizado.' }, { status: 403, headers: corsHeaders });
      }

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

      // Parse root CBOR attestationObject map strictly so nested attStmt certs cannot spoof "authData"
      let authDataBytes: Uint8Array | null = null;
      try {
        let pos = 0;
        const readCborLen = (ai: number): number | null => {
          if (ai < 24) return ai;
          if (ai === 24 && pos < attestationBytes.length) return attestationBytes[pos++];
          if (ai === 25 && pos + 1 < attestationBytes.length) {
            const v = (attestationBytes[pos] << 8) | attestationBytes[pos + 1];
            pos += 2;
            return v;
          }
          if (ai === 26 && pos + 3 < attestationBytes.length) {
            const v =
              (attestationBytes[pos] * 16777216) +
              ((attestationBytes[pos + 1] << 16) | (attestationBytes[pos + 2] << 8) | attestationBytes[pos + 3]);
            pos += 4;
            return v;
          }
          return null;
        };
        const skipCborItem = (depth = 0): boolean => {
          if (depth > 16 || pos >= attestationBytes.length) return false;
          const b = attestationBytes[pos++];
          const mt = (b >> 5) & 0x07;
          const ai = b & 0x1f;
          if (mt <= 1) return readCborLen(ai) !== null;
          if (mt === 2 || mt === 3) {
            const l = readCborLen(ai);
            if (l === null || pos + l > attestationBytes.length) return false;
            pos += l;
            return true;
          }
          if (mt === 4) {
            const count = readCborLen(ai);
            if (count === null) return false;
            for (let k = 0; k < count; k++) if (!skipCborItem(depth + 1)) return false;
            return true;
          }
          if (mt === 5) {
            const pairs = readCborLen(ai);
            if (pairs === null) return false;
            for (let k = 0; k < pairs; k++) {
              if (!skipCborItem(depth + 1) || !skipCborItem(depth + 1)) return false;
            }
            return true;
          }
          if (mt === 6) {
            if (readCborLen(ai) === null) return false;
            return skipCborItem(depth + 1);
          }
          if (mt === 7) {
            if (ai < 24) return true;
            if (ai === 24 && pos < attestationBytes.length) { pos += 1; return true; }
            if (ai === 25 && pos + 1 < attestationBytes.length) { pos += 2; return true; }
            if (ai === 26 && pos + 3 < attestationBytes.length) { pos += 4; return true; }
            if (ai === 27 && pos + 7 < attestationBytes.length) { pos += 8; return true; }
          }
          return false;
        };

        const rootByte = attestationBytes[pos++];
        if ((rootByte & 0xe0) === 0xa0) {
          const mapPairs = readCborLen(rootByte & 0x1f);
          if (mapPairs !== null) {
            const dec = new TextDecoder();
            for (let k = 0; k < mapPairs; k++) {
              if (pos >= attestationBytes.length) break;
              const kh = attestationBytes[pos++];
              if ((kh & 0xe0) !== 0x60) {
                pos--;
                if (!skipCborItem(1) || !skipCborItem(1)) break;
                continue;
              }
              const klen = readCborLen(kh & 0x1f);
              if (klen === null || pos + klen > attestationBytes.length) break;
              const keyName = dec.decode(attestationBytes.subarray(pos, pos + klen));
              pos += klen;
              if (keyName === 'authData') {
                if (pos < attestationBytes.length && (attestationBytes[pos] & 0xe0) === 0x40) {
                  const vh = attestationBytes[pos++];
                  const vlen = readCborLen(vh & 0x1f);
                  if (vlen !== null && vlen >= 55 && pos + vlen <= attestationBytes.length) {
                    authDataBytes = attestationBytes.subarray(pos, pos + vlen);
                  }
                }
                break;
              }
              if (!skipCborItem(1)) break;
            }
          }
        }
      } catch {
        authDataBytes = null;
      }
      if (!authDataBytes || authDataBytes.length < 55) {
        return Response.json({ success: false, error: 'attestationObject WebAuthn inválido o sin authData.' }, { status: 403, headers: corsHeaders });
      }
      const expectedRegRpIdHash = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expectedRpId))
      );
      if (!bytesEqualConstantTime(authDataBytes.subarray(0, 32), expectedRegRpIdHash)) {
        return Response.json({ success: false, error: 'rpIdHash de registro no coincide con este dominio.' }, { status: 403, headers: corsHeaders });
      }
      const regFlags = authDataBytes[32];
      const regUP = (regFlags & 0x01) !== 0;
      const regUV = (regFlags & 0x04) !== 0;
      const regAT = (regFlags & 0x40) !== 0;
      if (!regUP || !regUV || !regAT) {
        return Response.json({ success: false, error: 'El autenticador debe confirmar presencia (UP), biometría/PIN (UV) y credencial atestiguada (AT).' }, { status: 403, headers: corsHeaders });
      }
      const credIdLen = (authDataBytes[53] << 8) | authDataBytes[54];
      if (credIdLen <= 0 || 55 + credIdLen > authDataBytes.length) {
        return Response.json({ success: false, error: 'Longitud de credentialId en attestedCredentialData inválida.' }, { status: 403, headers: corsHeaders });
      }
      const attestedCredIdBytes = authDataBytes.subarray(55, 55 + credIdLen);
      const providedCredIdBytes = fromBase64UrlBytes(credentialId);
      if (!bytesEqualConstantTime(attestedCredIdBytes, providedCredIdBytes)) {
        return Response.json({ success: false, error: 'credentialId no coincide con attestationObject.' }, { status: 403, headers: corsHeaders });
      }

      // Verify attested COSE EC2 P-256 public key inside authData matches client-supplied SPKI
      if (55 + credIdLen >= authDataBytes.length) {
        return Response.json({ success: false, error: 'attestationObject WebAuthn sin llave COSE atestiguada.' }, { status: 403, headers: corsHeaders });
      }
      let attestedSpkiBytes: Uint8Array | null = null;
      try {
        attestedSpkiBytes = await extractP256CoseSpkiFromAuthData(authDataBytes.subarray(55 + credIdLen));
      } catch {
        attestedSpkiBytes = null;
      }
      if (!attestedSpkiBytes || !bytesEqualConstantTime(attestedSpkiBytes, spkiBytes)) {
        return Response.json(
          { success: false, error: 'La llave pública SPKI no coincide con la clave COSE atestiguada por el autenticador.' },
          { status: 403, headers: corsHeaders }
        );
      }

      // Hash credentialId so KV key length stays strictly <= 120 bytes (Workers KV limit: 512 bytes)
      // Also store reverse credentialId -> username index for passwordless discoverable logins
      const regCredHash = await sha256Hex(credentialId);
      const existingOwner = await env.EDGE_SECURITY_KV.get(`passkey-cid:${regCredHash}`);
      if (existingOwner && existingOwner !== session.username) {
        let isRevokedSentinel = false;
        try {
          isRevokedSentinel = JSON.parse(existingOwner)?.revoked === true;
        } catch {}
        if (!isRevokedSentinel) {
          return Response.json(
            { success: false, error: 'Esta credencial Passkey ya se encuentra registrada en otra cuenta.' },
            { status: 409, headers: corsHeaders }
          );
        }
      }
      await Promise.all([
        env.EDGE_SECURITY_KV.put(
          `passkey:${session.username}:${regCredHash}`,
          JSON.stringify({
            username: session.username,
            credentialId,
            publicKeySpki: publicKeySpkiB64,
            signCount: 0,
            createdAt: new Date().toISOString(),
          }),
          { expirationTtl: 60 * 60 * 24 * 365 }
        ),
        env.EDGE_SECURITY_KV.put(`passkey-cid:${regCredHash}`, session.username, {
          expirationTtl: 60 * 60 * 24 * 365,
        }),
      ]);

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
      const revokeHash = await sha256Hex(credentialId);
      const userHashedKey = `passkey:${session.username}:${revokeHash}`;
      const userRawKey = credentialId.length <= 400 ? `passkey:${session.username}:${credentialId}` : '';
      const cidIndexKey = `passkey-cid:${revokeHash}`;

      const [existingHashed, existingRaw, cidOwnerRaw] = await Promise.all([
        env.EDGE_SECURITY_KV.get(userHashedKey),
        userRawKey ? env.EDGE_SECURITY_KV.get(userRawKey) : Promise.resolve(null),
        env.EDGE_SECURITY_KV.get(cidIndexKey),
      ]);

      let ownsReverseIndex = Boolean(existingHashed || existingRaw);
      if (!ownsReverseIndex && cidOwnerRaw) {
        try {
          const parsedCid = JSON.parse(cidOwnerRaw) as { username?: string };
          ownsReverseIndex = String(parsedCid?.username || '').trim().toLowerCase() === session.username;
        } catch {
          ownsReverseIndex = String(cidOwnerRaw).trim().toLowerCase() === session.username;
        }
      }

      if (!ownsReverseIndex) {
        return Response.json(
          { success: false, error: 'Credencial no encontrada o no pertenece a tu usuario.' },
          { status: 403, headers: corsHeaders }
        );
      }

      const kvKeysToRevoke = [userHashedKey, cidIndexKey];
      if (userRawKey) kvKeysToRevoke.push(userRawKey);
      for (const k of kvKeysToRevoke) {
        if (typeof env.EDGE_SECURITY_KV.delete === 'function') {
          await env.EDGE_SECURITY_KV.delete(k);
        } else {
          await env.EDGE_SECURITY_KV.put(k, JSON.stringify({ revoked: true }), { expirationTtl: 60 });
        }
      }
      return Response.json({ success: true, revoked: true }, { status: 200, headers: corsHeaders });
    }

    // 4. Verify Passkey assertion and mint Edge session + Firebase Custom Token
    if (action === 'verify') {
      let username = String(body?.username || '').trim().toLowerCase();
      const challengeToken = String(body?.challengeToken || '').trim();
      const credentialId = String(body?.credentialId || '').trim();
      const clientDataJSONB64 = String(body?.clientDataJSON || '').trim();
      const authenticatorDataB64 = String(body?.authenticatorData || '').trim();
      const signatureB64 = String(body?.signature || '').trim();

      if (!credentialId || credentialId.length > 1400 || !/^[A-Za-z0-9_-]+$/.test(credentialId)) {
        return Response.json({ success: false, error: 'credentialId inválido.' }, { status: 400, headers: corsHeaders });
      }
      const parts = challengeToken.split('.');
      if (parts.length !== 3 || parts[0] !== 'pkc1') {
        return Response.json({ success: false, error: 'Desafío Passkey inválido.' }, { status: 400, headers: corsHeaders });
      }
      const [, encodedPayload, sigHex] = parts;
      const expectedSig = await createHmacSignature(encodedPayload, challengeSecret);
      if (!timingSafeEqualStr(sigHex.toLowerCase(), expectedSig.toLowerCase())) {
        return Response.json({ success: false, error: 'Firma de desafío Passkey inválida.' }, { status: 403, headers: corsHeaders });
      }
      let challengeObj: any;
      let clientDataBytes: Uint8Array;
      let clientData: any;
      let authDataBytes: Uint8Array;
      let rawDerSig: Uint8Array;
      try {
        challengeObj = JSON.parse(new TextDecoder().decode(fromBase64UrlBytes(encodedPayload)));
        clientDataBytes = fromBase64UrlBytes(clientDataJSONB64);
        clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
        authDataBytes = fromBase64UrlBytes(authenticatorDataB64);
        rawDerSig = fromBase64UrlBytes(signatureB64);
      } catch {
        return Response.json({ success: false, error: 'Aserción WebAuthn malformada.' }, { status: 400, headers: corsHeaders });
      }
      const verifyCredHash = await sha256Hex(credentialId);
      let isRevokedCid = false;
      if (!username || challengeObj.u === '__discoverable__') {
        const mappedOwner = await env.EDGE_SECURITY_KV.get(`passkey-cid:${verifyCredHash}`);
        if (mappedOwner) {
          const trimmedOwner = String(mappedOwner).trim();
          if (trimmedOwner.startsWith('{')) {
            try {
              const parsedOwner = JSON.parse(trimmedOwner) as { revoked?: boolean; username?: string };
              if (parsedOwner?.revoked) {
                isRevokedCid = true;
              } else if (parsedOwner?.username) {
                username = String(parsedOwner.username).trim().toLowerCase();
              }
            } catch {}
          } else {
            username = trimmedOwner.toLowerCase();
          }
        }
      }
      if (isRevokedCid) {
        return Response.json({ success: false, error: 'Passkey revocada o no registrada.' }, { status: 403, headers: corsHeaders });
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const challengeUserOk =
        challengeObj.u === '__discoverable__' ? Boolean(username) : Boolean(username && challengeObj.u === username);
      if (!challengeUserOk || Number(challengeObj.exp) <= nowSec) {
        return Response.json({ success: false, error: 'Desafío Passkey expirado.' }, { status: 403, headers: corsHeaders });
      }

      // Verify clientDataJSON matches type, challenge AND exact origin (anti-phishing)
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
      const kvKey = `passkey:${username}:${verifyCredHash}`;
      let kvRaw = await env.EDGE_SECURITY_KV.get(kvKey);
      let activeKvKey = kvKey;
      if (!kvRaw && credentialId.length <= 400) {
        const legacyKvKey = `passkey:${username}:${credentialId}`;
        kvRaw = await env.EDGE_SECURITY_KV.get(legacyKvKey);
        if (kvRaw) activeKvKey = legacyKvKey;
      }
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

      // Validate authenticatorData: min 37 bytes, rpIdHash === SHA-256(expectedRpId), UP (bit 0) AND UV (bit 2)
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
      const userVerified = (flags & 0x04) !== 0;
      if (!userPresent || !userVerified) {
        return Response.json({ success: false, error: 'Passkey requiere verificación biométrica/PIN del usuario (UP+UV).' }, { status: 403, headers: corsHeaders });
      }
      const newSignCount =
        ((authDataBytes[33] << 24) |
          (authDataBytes[34] << 16) |
          (authDataBytes[35] << 8) |
          authDataBytes[36]) >>>
        0;
      const prevSignCount = Number(storedRecord?.signCount) || 0;
      // WebAuthn L2 §7.2 step 21: reject non-increasing signCount whenever either counter is > 0
      if ((prevSignCount > 0 || newSignCount > 0) && newSignCount <= prevSignCount) {
        return Response.json(
          { success: false, error: 'Alerta de clonación Passkey (signCount no monotónico).' },
          { status: 403, headers: corsHeaders }
        );
      }

      const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(clientDataBytes)));
      const signedData = new Uint8Array(authDataBytes.length + clientDataHash.length);
      signedData.set(authDataBytes, 0);
      signedData.set(clientDataHash, authDataBytes.length);

      const p1363Sig = derToP1363(rawDerSig);
      if (!p1363Sig) {
        return Response.json({ success: false, error: 'Firma WebAuthn ECDSA inválida.' }, { status: 403, headers: corsHeaders });
      }

      // Enforce policy: Passkey toggle + domestic geo-fence + maintenance mode
      const policyRes = await readSecurityPolicyStrict(env);
      if (!policyRes.ok) {
        return Response.json(
          { success: false, error: 'No se pudo consultar la política de seguridad del servidor.' },
          { status: 503, headers: corsHeaders }
        );
      }
      if (!policyRes.policy.passkeyAuthEnabled) {
        return Response.json(
          { success: false, error: 'El inicio de sesión con Passkeys está deshabilitado temporalmente por el Administrador.' },
          { status: 403, headers: corsHeaders }
        );
      }
      const cf = (context.request as any).cf || {};
      const hasCfCountry = Boolean(cf && cf.country && String(cf.country).trim().length > 0);
      const reqHost = (() => {
        try {
          return new URL(context.request.url).hostname.toLowerCase();
        } catch {
          return '';
        }
      })();
      const isLocalHost = reqHost === 'localhost' || reqHost === '127.0.0.1';
      const country = hasCfCountry ? String(cf.country).toUpperCase().trim() : isLocalHost ? 'CL' : 'UNKNOWN';
      if (country !== 'CL' && policyRes.policy.global2FAEnabled && policyRes.policy.require2FAOutsideChile) {
        return Response.json(
          { success: false, error: 'Acceso internacional detectado: inicia sesión con contraseña y verificación 2FA.' },
          { status: 403, headers: corsHeaders }
        );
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

      // Lookup active user in Firestore before consuming challenge so transient 503/429 doesn't burn the challenge
      const projectId = resolveFirebaseProjectId(env);
      const userLookup = await fetchFirestoreUserRecordDetailed(projectId, username, env.FIREBASE_SERVICE_ACCOUNT_JSON, { includeCredential: false });
      if (userLookup.status === 'backend_error') {
        const isQuota = userLookup.httpStatus === 429;
        return Response.json(
          {
            success: false,
            code: isQuota ? 'QUOTA_EXCEEDED' : 'BACKEND_UNAVAILABLE',
            error: isQuota
              ? 'Cuota diaria de base de datos agotada temporalmente. Intenta nuevamente más tarde.'
              : 'Servicio de directorio de usuarios no disponible temporalmente.',
          },
          { status: 503, headers: corsHeaders }
        );
      }
      if (userLookup.status !== 'ok' || userLookup.user.is_active !== 1) {
        return Response.json({ success: false, error: 'Usuario inactivo o no encontrado.' }, { status: 403, headers: corsHeaders });
      }

      const rawRole = String(userLookup.user.role || 'user').trim().toLowerCase();
      const normalizedRole = rawRole === 'administrador' ? 'admin' : rawRole;
      if (policyRes.policy.maintenanceMode && normalizedRole !== 'admin') {
        return Response.json(
          { success: false, error: 'La plataforma se encuentra en Modo Mantenimiento programado. Solo Administradores pueden ingresar.' },
          { status: 503, headers: corsHeaders }
        );
      }
      if (
        normalizedRole === 'admin' &&
        policyRes.policy.global2FAEnabled &&
        policyRes.policy.require2FAForAdminsInChile
      ) {
        return Response.json(
          {
            success: false,
            error: 'La política corporativa exige verificación 2FA por correo para Administradores. Inicia sesión con contraseña y código 2FA.',
          },
          { status: 403, headers: corsHeaders }
        );
      }

      if (!await consumeEdgeAuthorization(`pkc:${challengeObj.c}`, Number(challengeObj.exp), env)) {
        return Response.json({ success: false, error: 'No se pudo consumir el desafío Passkey.' }, { status: 403, headers: corsHeaders });
      }

      // Persist updated signCount (best-effort so KV daily write cap does not crash a verified login)
      if (newSignCount > prevSignCount || activeKvKey !== kvKey) {
        try {
          await env.EDGE_SECURITY_KV.put(
            kvKey,
            JSON.stringify({ ...storedRecord, signCount: newSignCount, lastUsedAt: new Date().toISOString() }),
            { expirationTtl: 60 * 60 * 24 * 365 }
          );
        } catch (kvErr) {
          console.warn('[PasskeyAuth] No se pudo actualizar signCount en KV:', kvErr);
        }
      }
      const session = await mintEdgeSessionToken(userLookup.user.username, normalizedRole, env, 43200, true, userLookup.user.sessionEpoch);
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
  } catch {
    return Response.json(
      { success: false, error: 'Error interno al procesar solicitud Passkey.' },
      { status: 500, headers: corsHeaders }
    );
  }
};
