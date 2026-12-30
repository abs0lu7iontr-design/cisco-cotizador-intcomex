// ============================================================================
// CLOUDFLARE PAGES SHARED EDGE AUTH & CRYPTO HELPERS
// Zero hardcoded secret fallbacks: derives domain-separated HMAC keys from
// Cloudflare Pages environment secrets (`EDGE_SESSION_SECRET`, `NOTIFY_SECRET`,
// `ADMIN_OVERRIDE_SECRET`, `TURNSTILE_SECRET_KEY`).
// ============================================================================

export interface EdgeEnv {
  EDGE_SESSION_SECRET?: string;
  NOTIFY_SECRET?: string;
  ADMIN_OVERRIDE_SECRET?: string;
  DESKTOP_BRIDGE_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  CISCO_CLIENT_ID?: string;
  CISCO_CLIENT_SECRET?: string;
  CISCO_AUTH_URL?: string;
  FEDEX_API_KEY?: string;
  FEDEX_SECRET_KEY?: string;
  FEDEX_ENV?: string;
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GOVERNANCE_AI_MODELS?: string;
  FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  ALLOWED_REMINDER_DOMAINS?: string;
  DEFAULT_REMINDER_EMAIL?: string;
  ADMIN_ALERT_EMAIL?: string;
  PUBLIC_APP_URL?: string;
  PARTNER_QUOTE_SECRET?: string;
  MCP_API_KEY?: string;
  /** Optional Cloudflare native Rate Limiting binding (wrangler ratelimits) */
  EDGE_RATE_LIMITER?: {
    limit: (options: { key: string }) => Promise<{ success: boolean }>;
  };
  /** Optional stricter Cloudflare native Rate Limiting binding for Auth/2FA/Passkey */
  EDGE_AUTH_RATE_LIMITER?: {
    limit: (options: { key: string }) => Promise<{ success: boolean }>;
  };
  /** Optional Cloudflare KV Namespace for global JTI revocation & nonces */
  EDGE_SECURITY_KV?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
    delete?: (key: string) => Promise<void>;
  };
}

export interface EdgeSessionPayload {
  u: string; // username
  r: string; // role
  jti: string; // unique revocable session id
  iat: number;
  exp: number;
  mfa?: boolean;
  sessionEpoch?: string;
}

const EDGE_SESSION_COOKIE_NAME = 'cisco_edge_session';
// Cloudflare Workers (workerd) enforces a hard 100,000-iteration ceiling on WebCrypto PBKDF2
const PBKDF2_ITERATIONS = 100000;
const MAX_PBKDF2_VERIFY_ITERATIONS = 600000;
const revokedJtiMemory = new Map<string, number>();
const rateLimitMemory = new Map<string, { count: number; resetAt: number }>();
const USER_STATUS_CACHE_TTL_MS = 45_000;
const userStatusMemory = new Map<
  string,
  { role: string; is_active: number; sessionEpoch?: string; expiresAt: number }
>();

export async function invalidateEdgeUserStatusCache(username: string, projectId?: string): Promise<void> {
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanUser) return;
  const suffix = `:${cleanUser}`;
  for (const key of Array.from(userStatusMemory.keys())) {
    if (key.endsWith(suffix)) userStatusMemory.delete(key);
  }
  const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
  if (cacheStorage && projectId) {
    try {
      await cacheStorage.delete(
        `https://edge-user-status.internal/${encodeURIComponent(projectId)}/${encodeURIComponent(cleanUser)}`
      );
    } catch {}
  }
}

export function normalizeRoleName(role: unknown): string {
  const r = String(role || 'user').trim().toLowerCase();
  if (r === 'administrador') return 'admin';
  return r || 'user';
}

// Minimal pure-JS SHA-256 + HMAC-SHA256 + PBKDF2-SHA256 fallback used ONLY when
// Cloudflare workerd rejects legacy >100k PBKDF2 hashes with NotSupportedError.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256BlockInto(
  msg: Uint8Array,
  out: Uint8Array,
  w: Uint32Array,
  scratchBuf: Uint8Array,
  scratchDv: DataView
): Uint8Array {
  const l = msg.length;
  const totalLen = ((l + 9 + 63) >> 6) << 6;
  const buf = totalLen <= scratchBuf.length ? scratchBuf : new Uint8Array(totalLen);
  const dv = totalLen <= scratchBuf.length ? scratchDv : new DataView(buf.buffer);
  if (totalLen <= scratchBuf.length) {
    buf.fill(0, l, totalLen);
  }
  buf.set(msg);
  buf[l] = 0x80;
  dv.setUint32(totalLen - 8, Math.floor((l * 8) / 0x100000000), false);
  dv.setUint32(totalLen - 4, (l * 8) >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  for (let off = 0; off < totalLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false); outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false); outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false); outDv.setUint32(20, h5, false);
  outDv.setUint32(24, h6, false); outDv.setUint32(28, h7, false);
  return out;
}

function sha256Sync(msg: Uint8Array): Uint8Array {
  const scratchBuf = new Uint8Array(Math.max(128, (((msg.length + 9 + 63) >> 6) << 6)));
  return sha256BlockInto(msg, new Uint8Array(32), new Uint32Array(64), scratchBuf, new DataView(scratchBuf.buffer));
}

function pbkdf2Sha256Sync(passwordBytes: Uint8Array, saltBytes: Uint8Array, iterations: number): Uint8Array {
  const key = passwordBytes.length > 64 ? sha256Sync(passwordBytes) : passwordBytes;
  const ipad = new Uint8Array(64).fill(0x36);
  const opad = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < key.length; i++) {
    ipad[i] ^= key[i];
    opad[i] ^= key[i];
  }
  const maxInnerPayload = Math.max(32, saltBytes.length + 4);
  const innerBuf = new Uint8Array(64 + maxInnerPayload);
  const outerBuf = new Uint8Array(96);
  innerBuf.set(ipad, 0);
  outerBuf.set(opad, 0);

  const w = new Uint32Array(64);
  const scratchLen = Math.max(192, (((64 + maxInnerPayload + 9 + 63) >> 6) << 6));
  const scratchBuf = new Uint8Array(scratchLen);
  const scratchDv = new DataView(scratchBuf.buffer);
  const innerHashOut = new Uint8Array(32);
  const uBuf = new Uint8Array(32);

  const hmacInto = (data: Uint8Array, dataLen: number): void => {
    innerBuf.set(data.subarray(0, dataLen), 64);
    sha256BlockInto(innerBuf.subarray(0, 64 + dataLen), innerHashOut, w, scratchBuf, scratchDv);
    outerBuf.set(innerHashOut, 64);
    sha256BlockInto(outerBuf, uBuf, w, scratchBuf, scratchDv);
  };

  const saltBlock = new Uint8Array(saltBytes.length + 4);
  saltBlock.set(saltBytes, 0);
  saltBlock[saltBytes.length + 3] = 1;
  hmacInto(saltBlock, saltBlock.length);
  const out = new Uint8Array(uBuf);
  for (let i = 1; i < iterations; i++) {
    hmacInto(uBuf, 32);
    for (let j = 0; j < 32; j++) out[j] ^= uBuf[j];
  }
  return out;
}

export async function readBoundedJson(
  request: Request,
  maxBytes = 256 * 1024
): Promise<{ ok: true; data: any } | { ok: false; status: number; error: string }> {
  const contentLen = Number(request.headers.get('content-length') || 0);
  if (contentLen > maxBytes) {
    return { ok: false, status: 413, error: 'Payload excede el tamaño máximo permitido.' };
  }
  try {
    if (!request.body) return { ok: true, data: {} };
    const reader = request.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let raw = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          void reader.cancel().catch(() => {});
          return { ok: false, status: 413, error: 'Payload excede el tamaño máximo permitido.' };
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    if (!raw.trim()) return { ok: true, data: {} };
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: 'Cuerpo JSON malformado.' };
  }
}

export interface FirestoreUserInfo {
  username: string;
  role: string;
  is_active: number;
  password_hash: string;
  email: string;
  full_name: string;
  sessionEpoch?: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256Hex(payload: string): Promise<string> {
  const data = new TextEncoder().encode(payload);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashPasswordPbkdf2Server(password: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PBKDF2_ITERATIONS },
    keyMaterial,
    256
  );
  const saltHex = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2$${PBKDF2_ITERATIONS}$${saltHex}$${hashHex}`;
}

async function verifyPbkdf2Server(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = parseInt(parts[1], 10);
  const saltHex = parts[2];
  const expectedHex = parts[3].toLowerCase();
  if (
    !Number.isFinite(iterations) ||
    iterations < 10000 ||
    iterations > MAX_PBKDF2_VERIFY_ITERATIONS ||
    !/^[0-9a-f]{16,64}$/i.test(saltHex) ||
    !/^[0-9a-f]{64}$/.test(expectedHex)
  ) {
    return false;
  }
  const saltBytes = new Uint8Array(saltHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
  const passwordBytes = new TextEncoder().encode(password);
  let derivedBytes: Uint8Array;
  try {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      passwordBytes,
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
      keyMaterial,
      256
    );
    derivedBytes = new Uint8Array(derived);
  } catch {
    // Cloudflare workerd throws NotSupportedError for legacy >100,000 iteration hashes; verify via pure-JS fallback
    derivedBytes = pbkdf2Sha256Sync(passwordBytes, saltBytes, iterations);
  }
  const actualHex = Array.from(derivedBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  return timingSafeEqualStr(actualHex, expectedHex);
}

export async function sha256SaltedServer(password: string, usernameSalt?: string): Promise<string> {
  const salt = 'Cisco_Automated_Intcomex_Salt_2026!';
  const normalizedUser = (usernameSalt || '').trim().toLowerCase();
  const payload = normalizedUser ? `${normalizedUser}:${password}:${salt}` : `${password}${salt}`;
  return sha256Hex(payload);
}

export async function createHmacSignature(payload: string, secretKey: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deriveScopedEdgeSecret(
  env: EdgeEnv,
  scope: string,
  preferredKey?: keyof EdgeEnv
): Promise<string | null> {
  const preferredVal = preferredKey ? String(env[preferredKey] || '') : '';
  const rawMaster = (
    preferredVal ||
    env.EDGE_SESSION_SECRET ||
    env.NOTIFY_SECRET ||
    env.ADMIN_OVERRIDE_SECRET ||
    env.TURNSTILE_SECRET_KEY ||
    ''
  )
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();

  if (!rawMaster) {
    return null;
  }
  return sha256Hex(`cisco-automated:${scope}:${rawMaster}`);
}

export function resolveFirebaseProjectId(env: EdgeEnv): string {
  return (env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || 'cisco-automated').trim();
}

let cachedAdminToken: { rawJson: string; token: string; expiresAt: number } | null = null;
let inFlightAdminTokenPromise: { rawJson: string; promise: Promise<string | null> } | null = null;
let cachedServiceAccountKey: {
  rawJson: string;
  clientEmail: string;
  tokenUri: string;
  cryptoKey: CryptoKey;
} | null = null;

async function getParsedServiceAccountCryptoKey(serviceAccountJson: string): Promise<{
  clientEmail: string;
  tokenUri: string;
  cryptoKey: CryptoKey;
} | null> {
  if (cachedServiceAccountKey && cachedServiceAccountKey.rawJson === serviceAccountJson) {
    return {
      clientEmail: cachedServiceAccountKey.clientEmail,
      tokenUri: cachedServiceAccountKey.tokenUri,
      cryptoKey: cachedServiceAccountKey.cryptoKey,
    };
  }
  const sa = JSON.parse(serviceAccountJson);
  const clientEmail = String(sa.client_email || '').trim();
  const privateKeyPem = String(sa.private_key || '').trim();
  const tokenUri = String(sa.token_uri || 'https://oauth2.googleapis.com/token').trim();
  if (!clientEmail || !privateKeyPem) return null;

  const pemBody = privateKeyPem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binaryDer = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    binaryDer.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  cachedServiceAccountKey = { rawJson: serviceAccountJson, clientEmail, tokenUri, cryptoKey };
  return { clientEmail, tokenUri, cryptoKey };
}

export async function getFirebaseAdminAccessToken(serviceAccountJson?: string): Promise<string | null> {
  if (!serviceAccountJson || !serviceAccountJson.trim()) return null;
  if (
    cachedAdminToken &&
    cachedAdminToken.rawJson === serviceAccountJson &&
    Date.now() < cachedAdminToken.expiresAt - 60_000
  ) {
    return cachedAdminToken.token;
  }
  if (inFlightAdminTokenPromise && inFlightAdminTokenPromise.rawJson === serviceAccountJson) {
    return inFlightAdminTokenPromise.promise;
  }
  let pendingPromise: Promise<string | null> | null = null;
  pendingPromise = (async () => {
    try {
      const parsed = await getParsedServiceAccountCryptoKey(serviceAccountJson);
      if (!parsed) return null;
      const { clientEmail, tokenUri, cryptoKey } = parsed;

      const now = Math.floor(Date.now() / 1000);
      const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = toBase64Url(
        JSON.stringify({
          iss: clientEmail,
          scope: 'https://www.googleapis.com/auth/datastore',
          aud: tokenUri,
          iat: now,
          exp: now + 3600,
        })
      );
      const signingInput = `${header}.${payload}`;
      const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(signingInput));
      const assertion = `${signingInput}.${toBase64Url(new Uint8Array(sigBuf))}`;

      const res = await fetch(tokenUri, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(8000)
          : undefined,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
      });
      if (!res.ok) return null;
      const data: any = await res.json().catch(() => null);
      if (!data?.access_token) return null;
      cachedAdminToken = {
        rawJson: serviceAccountJson,
        token: String(data.access_token),
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      };
      return cachedAdminToken.token;
    } catch {
      return null;
    } finally {
      if (inFlightAdminTokenPromise?.promise === pendingPromise) {
        inFlightAdminTokenPromise = null;
      }
    }
  })();
  inFlightAdminTokenPromise = { rawJson: serviceAccountJson, promise: pendingPromise };
  return pendingPromise;
}

export type FirestoreUserLookupResult =
  | { status: 'ok'; user: FirestoreUserInfo }
  | { status: 'not_found' }
  | { status: 'backend_error'; httpStatus: number };

export async function fetchFirestoreUserRecordDetailed(
  projectId: string,
  username: string,
  serviceAccountJson?: string,
  options?: { includeCredential?: boolean },
): Promise<FirestoreUserLookupResult> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser || !/^[a-z0-9._-]{1,64}$/.test(cleanUser)) {
    return { status: 'not_found' };
  }
  const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/users/${encodeURIComponent(cleanUser)}`;
  const adminToken = await getFirebaseAdminAccessToken(serviceAccountJson);
  let res: Response;
  try {
    res = await fetch(firestoreUrl, {
      method: 'GET',
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(8000)
        : undefined,
      headers: {
        Accept: 'application/json',
        ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
      },
    });
  } catch {
    return { status: 'backend_error', httpStatus: 503 };
  }
  if (!res.ok) {
    if (res.status === 404) {
      return { status: 'not_found' };
    }
    return { status: 'backend_error', httpStatus: res.status };
  }
  const docJson: any = await res.json().catch(() => null);
  const fields = docJson?.fields;
  if (!fields) return { status: 'not_found' };
  let passwordHash = '';
  if (options?.includeCredential !== false) {
    passwordHash = String(fields.password_hash?.stringValue || '').trim();
    try {
      const credential = await fetch(firestoreUrl.replace('/documents/users/', '/documents/user_credentials/'), {
        headers: { Authorization: `Bearer ${adminToken || ''}` },
        signal: AbortSignal.timeout(5000),
      });
      if (credential.ok) {
        const data = await credential.json() as { fields?: { password_hash?: { stringValue?: string } } };
        passwordHash = String(data.fields?.password_hash?.stringValue || '').trim();
      } else if (credential.status !== 404) {
        return { status: 'backend_error', httpStatus: credential.status };
      }
    } catch {
      return { status: 'backend_error', httpStatus: 503 };
    }
  }

  const isActiveRaw = fields.is_active?.integerValue ?? fields.is_active?.doubleValue ?? '0';
  return {
    status: 'ok',
    user: {
      username: String(fields.username?.stringValue || cleanUser).trim().toLowerCase(),
      role: normalizeRoleName(fields.role?.stringValue || ''),
      is_active: Number(isActiveRaw),
      password_hash: passwordHash,
      email: String(fields.email?.stringValue || '').trim(),
      full_name: String(fields.full_name?.stringValue || cleanUser).trim(),
      sessionEpoch: fields.sessionEpoch?.stringValue,
    },
  };
}

export async function fetchFirestoreUserRecord(
  projectId: string,
  username: string,
  serviceAccountJson?: string,
  options?: { includeCredential?: boolean }
): Promise<FirestoreUserInfo | null> {
  const result = await fetchFirestoreUserRecordDetailed(projectId, username, serviceAccountJson, options);
  return result.status === 'ok' ? result.user : null;
}

export type VerifyCredentialsResult =
  | { status: 'ok'; user: FirestoreUserInfo }
  | { status: 'invalid' }
  | { status: 'backend_error'; httpStatus: number };

export async function verifyFirestoreUserCredentialsDetailed(
  projectId: string,
  username: string,
  password: string,
  requiredRole?: string,
  serviceAccountJson?: string
): Promise<VerifyCredentialsResult> {
  const cleanPass = password.trim();
  if (!cleanPass) return { status: 'invalid' };

  const lookup = await fetchFirestoreUserRecordDetailed(projectId, username, serviceAccountJson);
  if (lookup.status === 'backend_error') {
    return { status: 'backend_error', httpStatus: lookup.httpStatus };
  }
  if (lookup.status !== 'ok') {
    return { status: 'invalid' };
  }

  const record = lookup.user;
  if (record.is_active !== 1 || !record.password_hash) {
    return { status: 'invalid' };
  }
  if (requiredRole && record.role !== requiredRole) {
    return { status: 'invalid' };
  }

  if (record.password_hash.startsWith('pbkdf2$')) {
    const pbkdf2Ok = await verifyPbkdf2Server(cleanPass, record.password_hash);
    return pbkdf2Ok ? { status: 'ok', user: record } : { status: 'invalid' };
  }

  const perUserHash = await sha256SaltedServer(cleanPass, record.username);
  const legacyHash = await sha256SaltedServer(cleanPass);
  const isMatch =
    timingSafeEqualStr(record.password_hash, perUserHash) ||
    timingSafeEqualStr(record.password_hash, legacyHash);

  return isMatch ? { status: 'ok', user: record } : { status: 'invalid' };
}

export async function verifyFirestoreUserCredentials(
  projectId: string,
  username: string,
  password: string,
  requiredRole?: string,
  serviceAccountJson?: string
): Promise<FirestoreUserInfo | null> {
  const res = await verifyFirestoreUserCredentialsDetailed(
    projectId,
    username,
    password,
    requiredRole,
    serviceAccountJson
  );
  return res.status === 'ok' ? res.user : null;
}

export async function upgradeFirestoreUserLoginMetadata(
  projectId: string,
  username: string,
  upgradedPbkdf2Hash?: string,
  serviceAccountJson?: string
): Promise<'saved' | 'skipped' | 'failed'> {
  const adminToken = await getFirebaseAdminAccessToken(serviceAccountJson);
  if (!adminToken) return 'skipped';
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser || !/^[a-z0-9._-]{1,64}$/.test(cleanUser)) return 'skipped';

  const updateMasks = ['updateMask.fieldPaths=last_login', 'currentDocument.exists=true'];
  const fields: Record<string, { stringValue: string }> = {
    last_login: { stringValue: new Date().toISOString() },
  };

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/users/${encodeURIComponent(cleanUser)}?${updateMasks.join('&')}`;

  try {
    const response = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      // Credential upgrades must use a conditional update to avoid replacing a concurrent reset.
      return 'saved';
    }
    console.warn('[Session metadata] Firestore rechazó la actualización', { status: response.status });
  } catch (error) {
    console.warn('[Session metadata] Error de conexión al actualizar Firestore', {
      type: error instanceof Error ? error.name : 'UnknownError',
    });
  }
  return 'failed';
}

function generateRandomHex(bytesLen = 8): string {
  const arr = new Uint8Array(bytesLen);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkEdgeRateLimit(
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
  env?: EdgeEnv,
  options?: { useKv?: boolean }
): Promise<{ allowed: boolean; remaining: number; resetAt: number; unavailable?: boolean }> {
  const now = Date.now();
  // Prefer native Cloudflare Workers Rate Limiting bindings (free tier, 0 KV writes, 0 Firestore ops).
  // Never fail-closed 503 on limiter hiccups; degrade gracefully to Cache API + isolate memory.
  if (options?.useKv === true && env?.EDGE_AUTH_RATE_LIMITER && typeof env.EDGE_AUTH_RATE_LIMITER.limit === 'function') {
    try {
      const outcome = await env.EDGE_AUTH_RATE_LIMITER.limit({ key: bucket });
      if (!outcome?.success) {
        return { allowed: false, remaining: 0, resetAt: now + Math.min(60, Math.max(10, windowSeconds)) * 1000 };
      }
    } catch {
      // Fall through to exact window Cache API + isolate memory check
    }
  } else if (env?.EDGE_RATE_LIMITER && typeof env.EDGE_RATE_LIMITER.limit === 'function') {
    try {
      const outcome = await env.EDGE_RATE_LIMITER.limit({ key: bucket });
      if (!outcome?.success) {
        return { allowed: false, remaining: 0, resetAt: now + Math.min(60, Math.max(10, windowSeconds)) * 1000 };
      }
    } catch {
      // Fall through to exact window Cache API + isolate memory check
    }
  }

  // Fallback to Workers KV ONLY when native auth rate limiter binding is absent and caller explicitly requested { useKv: true }
  if (options?.useKv === true && env?.EDGE_SECURITY_KV && !env?.EDGE_AUTH_RATE_LIMITER) {
    try {
      const kvKey = `rl:${await sha256Hex(bucket)}`;
      const existingRaw = await env.EDGE_SECURITY_KV.get(kvKey);
      let current = existingRaw ? (JSON.parse(existingRaw) as { count: number; resetAt: number }) : null;
      if (!current || now >= Number(current.resetAt)) {
        current = { count: 0, resetAt: now + windowSeconds * 1000 };
      }
      current.count += 1;
      const ttl = Math.max(60, Math.ceil((current.resetAt - now) / 1000));
      await env.EDGE_SECURITY_KV.put(kvKey, JSON.stringify(current), { expirationTtl: ttl });
      return {
        allowed: current.count <= maxRequests,
        remaining: Math.max(0, maxRequests - current.count),
        resetAt: current.resetAt,
      };
    } catch {
      // Fall through to Cache API + memory
    }
  }

  if (rateLimitMemory.size > 2000) {
    for (const [k, v] of rateLimitMemory.entries()) {
      if (now >= v.resetAt) rateLimitMemory.delete(k);
    }
  }
  const cacheKey = `https://edge-ratelimit.internal/${await sha256Hex(bucket)}`;
  const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;

  let current = rateLimitMemory.get(bucket);
  if (!current || now >= current.resetAt) {
    if (cacheStorage) {
      try {
        const cached = await cacheStorage.match(cacheKey);
        if (cached) {
          const parsed: any = await cached.json();
          if (parsed && now < Number(parsed.resetAt)) {
            current = { count: Number(parsed.count) || 0, resetAt: Number(parsed.resetAt) };
          }
        }
      } catch {}
    }
  }

  if (!current || now >= current.resetAt) {
    current = { count: 0, resetAt: now + windowSeconds * 1000 };
  }

  current.count += 1;
  rateLimitMemory.set(bucket, current);

  if (cacheStorage) {
    try {
      const ttl = Math.max(10, Math.ceil((current.resetAt - now) / 1000));
      await cacheStorage.put(
        cacheKey,
        new Response(JSON.stringify(current), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` },
        })
      );
    } catch {}
  }

  return {
    allowed: current.count <= maxRequests,
    remaining: Math.max(0, maxRequests - current.count),
    resetAt: current.resetAt,
  };
}

export async function revokeEdgeSessionJti(
  jti: string,
  expSeconds: number,
  env?: EdgeEnv
): Promise<void> {
  if (!jti || !/^[0-9a-zA-Z:._-]{8,128}$/.test(jti)) return;
  const nowMs = Date.now();
  if (revokedJtiMemory.size > 2000) {
    for (const [k, expAt] of revokedJtiMemory.entries()) {
      if (nowMs >= expAt) revokedJtiMemory.delete(k);
    }
  }
  const nowSec = Math.floor(nowMs / 1000);
  const ttl = Math.max(60, expSeconds - nowSec);
  revokedJtiMemory.set(jti, Date.now() + ttl * 1000);
  if (env?.EDGE_SECURITY_KV) {
    try {
      await env.EDGE_SECURITY_KV.put(`revoked:${jti}`, '1', { expirationTtl: ttl });
    } catch {}
  }
  const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
  if (cacheStorage) {
    try {
      await cacheStorage.put(
        `https://edge-revoked-jti.internal/${encodeURIComponent(jti)}`,
        new Response(JSON.stringify({ revoked: true }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` },
        })
      );
    } catch {}
  }
}

/** Checks whether a one-use authorization has already been consumed in Firestore. */
export async function isEdgeAuthorizationConsumed(id: string, env: EdgeEnv): Promise<boolean> {
  if (!id) return true;
  const accessToken = await getFirebaseAdminAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!accessToken) return true;
  const project = encodeURIComponent(resolveFirebaseProjectId(env));
  const key = await sha256Hex(id);
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/edge_authorizations/${key}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }
  ).catch(() => null);
  if (!response) return true;
  if (response.status === 404) return false;
  return true;
}

/** Stores a one-use authorization by creating its unique record through Firestore. */
export async function consumeEdgeAuthorization(id: string, expiration: number, env: EdgeEnv): Promise<boolean> {
  if (!id || expiration <= Math.floor(Date.now() / 1000)) return false;
  const accessToken = await getFirebaseAdminAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!accessToken) return false;
  const project = encodeURIComponent(resolveFirebaseProjectId(env));
  const key = await sha256Hex(id);
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/edge_authorizations?documentId=${key}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { expiresAt: { timestampValue: new Date(expiration * 1000).toISOString() } } }),
      signal: AbortSignal.timeout(5000),
    }
  ).catch(() => null);
  return Boolean(response?.ok);
}

export async function isEdgeSessionRevoked(jti?: string, env?: EdgeEnv): Promise<boolean> {
  if (!jti) return false;
  const memExp = revokedJtiMemory.get(jti);
  if (memExp && Date.now() < memExp) return true;
  if (env?.EDGE_SECURITY_KV) {
    try {
      const val = await env.EDGE_SECURITY_KV.get(`revoked:${jti}`);
      if (val) return true;
    } catch {}
  }
  const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
  if (cacheStorage) {
    try {
      const res = await cacheStorage.match(`https://edge-revoked-jti.internal/${encodeURIComponent(jti)}`);
      if (res) return true;
    } catch {}
  }
  return false;
}

export function extractEdgeTokenFromRequest(request: Request): string {
  const cookieHeader = request.headers.get('Cookie') || '';
  if (cookieHeader) {
    const cookies = cookieHeader.split(';');
    for (const part of cookies) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const name = part.slice(0, idx).trim();
      if (name === EDGE_SESSION_COOKIE_NAME) {
        try {
          const val = decodeURIComponent(part.slice(idx + 1).trim());
          if (val) return val;
        } catch {
          return '';
        }
      }
    }
  }
  const sessionHeader = request.headers.get('X-Session-Token')?.trim() || '';
  if (sessionHeader) return sessionHeader;
  const authHeader = request.headers.get('Authorization')?.trim() || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

export function buildEdgeSessionCookie(token: string, maxAgeSeconds: number, request: Request): string {
  const isHttps = (() => {
    try {
      return new URL(request.url).protocol === 'https:';
    } catch {
      return true;
    }
  })();
  const parts = [
    `${EDGE_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/api',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function toBase64Url(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export async function mintEdgeSessionToken(
  username: string,
  role: string,
  env: EdgeEnv,
  ttlSeconds = 43200,
  mfa = false,
  sessionEpoch?: string,
): Promise<{ token: string; expiresAt: number; jti: string } | null> {
  const signingKey = await deriveScopedEdgeSecret(env, 'edge-session-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) return null;

  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttlSeconds;
  const jti = generateRandomHex(8);
  const payload: EdgeSessionPayload = {
    u: username.trim().toLowerCase(),
    r: normalizeRoleName(role),
    jti,
    iat: now,
    exp,
    ...(mfa ? { mfa: true } : {}),
    ...(sessionEpoch ? { sessionEpoch } : {}),
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = await createHmacSignature(encodedPayload, signingKey);
  return {
    token: `v1.${encodedPayload}.${sig}`,
    expiresAt: exp * 1000,
    jti,
  };
}

export async function mintTwoFactorChallengeToken(
  username: string,
  ip: string,
  env: EdgeEnv,
  ttlSeconds = 900
): Promise<string | null> {
  const signingKey = await deriveScopedEdgeSecret(env, '2fa-preauth-challenge-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) return null;
  const now = Math.floor(Date.now() / 1000);
  const ipHash = (await sha256Hex(ip || '0.0.0.0')).slice(0, 16);
  const payload = {
    u: username.trim().toLowerCase(),
    iph: ipHash,
    n: generateRandomHex(6),
    exp: now + ttlSeconds,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await createHmacSignature(encoded, signingKey);
  return `ch1.${encoded}.${sig}`;
}

export async function verifyTwoFactorChallengeToken(
  token: string,
  username: string,
  ip: string,
  env: EdgeEnv
): Promise<boolean> {
  if (!token) return false;
  const signingKey = await deriveScopedEdgeSecret(env, '2fa-preauth-challenge-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'ch1') return false;
  const [, encoded, sig] = parts;
  if (!/^[0-9a-f]{64}$/i.test(sig)) return false;
  const expectedSig = await createHmacSignature(encoded, signingKey);
  if (!timingSafeEqualStr(sig.toLowerCase(), expectedSig.toLowerCase())) return false;
  try {
    const parsed = JSON.parse(fromBase64Url(encoded));
    const expectedIpHash = (await sha256Hex(ip || '0.0.0.0')).slice(0, 16);
    const nowSec = Math.floor(Date.now() / 1000);
    return (
      parsed?.u === username.trim().toLowerCase() &&
      parsed?.iph === expectedIpHash &&
      Number(parsed?.exp) > nowSec
    );
  } catch {
    return false;
  }
}

export async function mintTwoFactorProofToken(
  username: string,
  ip: string,
  env: EdgeEnv,
  ttlSeconds = 300
): Promise<string | null> {
  const signingKey = await deriveScopedEdgeSecret(env, '2fa-verified-proof-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) return null;
  const now = Math.floor(Date.now() / 1000);
  const ipHash = (await sha256Hex(ip || '0.0.0.0')).slice(0, 16);
  const payload = {
    u: username.trim().toLowerCase(),
    iph: ipHash,
    n: generateRandomHex(6),
    exp: now + ttlSeconds,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await createHmacSignature(encoded, signingKey);
  return `pf1.${encoded}.${sig}`;
}

export async function verifyTwoFactorProofToken(
  token: string,
  username: string,
  ip: string,
  env: EdgeEnv,
  consume = true
): Promise<boolean> {
  if (!token) return false;
  const signingKey = await deriveScopedEdgeSecret(env, '2fa-verified-proof-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'pf1') return false;
  const [, encoded, sig] = parts;
  if (!/^[0-9a-f]{64}$/i.test(sig)) return false;
  const expectedSig = await createHmacSignature(encoded, signingKey);
  if (!timingSafeEqualStr(sig.toLowerCase(), expectedSig.toLowerCase())) return false;
  try {
    const parsed = JSON.parse(fromBase64Url(encoded));
    const expectedIpHash = (await sha256Hex(ip || '0.0.0.0')).slice(0, 16);
    const nowSec = Math.floor(Date.now() / 1000);
    const isMatch =
      parsed?.u === username.trim().toLowerCase() &&
      parsed?.iph === expectedIpHash &&
      Number(parsed?.exp) > nowSec;
    if (!isMatch) return false;

    const nonce = String(parsed?.n || '').trim();
    if (!nonce) return false;
    const consumeKey = `pf1:${nonce}:${parsed.u}`;
    if (!consume) {
      return !(await isEdgeAuthorizationConsumed(consumeKey, env));
    }
    return consumeEdgeAuthorization(consumeKey, Number(parsed.exp), env);
  } catch {
    return false;
  }
}

/**
 * Verifies HMAC signature and extracts jti/exp from an Edge session token WITHOUT
 * querying Firestore, so logout can always revoke the JTI even during a 429/503 outage.
 */
export async function extractVerifiedSessionJtiForLogout(
  request: Request,
  env: EdgeEnv
): Promise<{ jti: string; exp: number } | null> {
  const signingKey = await deriveScopedEdgeSecret(env, 'edge-session-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) return null;
  const rawToken = extractEdgeTokenFromRequest(request);
  if (!rawToken) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !/^[0-9a-f]{64}$/i.test(providedSig)) return null;
  const expectedSig = await createHmacSignature(encodedPayload, signingKey);
  if (!timingSafeEqualStr(providedSig.toLowerCase(), expectedSig.toLowerCase())) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload)) as EdgeSessionPayload;
    const exp = Number(parsed?.exp);
    const jti = typeof parsed?.jti === 'string' ? parsed.jti.trim() : '';
    if (!jti || !Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return null;
    return { jti, exp };
  } catch {
    return null;
  }
}

export async function verifyEdgeSessionToken(
  request: Request,
  env: EdgeEnv
): Promise<{
  valid: boolean;
  username?: string;
  role?: string;
  jti?: string;
  exp?: number;
  reauthenticated?: boolean;
  backendError?: boolean;
  error?: string;
}> {
  const signingKey = await deriveScopedEdgeSecret(env, 'edge-session-v1', 'EDGE_SESSION_SECRET');
  if (!signingKey) {
    return { valid: false, error: 'Secreto de sesión Edge no configurado en el servidor.' };
  }

  const rawToken = extractEdgeTokenFromRequest(request);
  if (!rawToken) {
    return { valid: false, error: 'Sesión autenticada requerida.' };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return { valid: false, error: 'Formato de token de sesión inválido.' };
  }

  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !/^[0-9a-f]{64}$/i.test(providedSig)) {
    return { valid: false, error: 'Firma de sesión inválida.' };
  }

  const expectedSig = await createHmacSignature(encodedPayload, signingKey);
  if (!timingSafeEqualStr(providedSig.toLowerCase(), expectedSig.toLowerCase())) {
    return { valid: false, error: 'Token de sesión adulterado o inválido.' };
  }

  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload)) as EdgeSessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed?.u || !parsed?.exp || nowSec > Number(parsed.exp)) {
      return { valid: false, error: 'La sesión autenticada ha expirado.' };
    }
    if (parsed.jti && (await isEdgeSessionRevoked(parsed.jti, env))) {
      return { valid: false, error: 'La sesión autenticada fue revocada.' };
    }
    const role = normalizeRoleName(parsed.r);
    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const projectId = resolveFirebaseProjectId(env);
      const cleanUser = String(parsed.u).trim().toLowerCase();
      const memKey = `${projectId}:${cleanUser}`;
      const nowMs = Date.now();
      let liveStatus = userStatusMemory.get(memKey);
      if (!liveStatus || nowMs >= liveStatus.expiresAt) {
        liveStatus = undefined;
        const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
        const cacheUrl = `https://edge-user-status.internal/${encodeURIComponent(projectId)}/${encodeURIComponent(cleanUser)}`;
        if (cacheStorage) {
          try {
            const cachedRes = await cacheStorage.match(cacheUrl);
            if (cachedRes) {
              const cachedData = (await cachedRes.json()) as {
                role?: string;
                is_active?: number;
                sessionEpoch?: string;
                expiresAt?: number;
              };
              if (cachedData && Number(cachedData.expiresAt) > nowMs) {
                liveStatus = {
                  role: normalizeRoleName(cachedData.role),
                  is_active: Number(cachedData.is_active),
                  sessionEpoch: cachedData.sessionEpoch,
                  expiresAt: Number(cachedData.expiresAt),
                };
                userStatusMemory.set(memKey, liveStatus);
              }
            }
          } catch {}
        }
      }

      if (!liveStatus) {
        const account = await fetchFirestoreUserRecordDetailed(
          projectId,
          cleanUser,
          env.FIREBASE_SERVICE_ACCOUNT_JSON,
          { includeCredential: false }
        );
        if (account.status === 'backend_error') {
          return {
            valid: false,
            backendError: true,
            error: 'Servicio de directorio temporalmente no disponible.',
          };
        }
        if (account.status !== 'ok') {
          return { valid: false, error: 'Cuenta no encontrada o deshabilitada.' };
        }
        liveStatus = {
          role: normalizeRoleName(account.user.role),
          is_active: account.user.is_active,
          sessionEpoch: account.user.sessionEpoch,
          expiresAt: nowMs + USER_STATUS_CACHE_TTL_MS,
        };
        if (userStatusMemory.size > 500) {
          for (const [k, v] of userStatusMemory.entries()) {
            if (nowMs >= v.expiresAt) userStatusMemory.delete(k);
          }
        }
        userStatusMemory.set(memKey, liveStatus);
        const cacheStorage = typeof caches !== 'undefined' ? (caches as any).default : null;
        if (cacheStorage) {
          try {
            const ttlSec = Math.ceil(USER_STATUS_CACHE_TTL_MS / 1000);
            await cacheStorage.put(
              `https://edge-user-status.internal/${encodeURIComponent(projectId)}/${encodeURIComponent(cleanUser)}`,
              new Response(JSON.stringify(liveStatus), {
                headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttlSec}` },
              })
            );
          } catch {}
        }
      }

      if (liveStatus.is_active !== 1) {
        return { valid: false, error: 'Cuenta inactiva.' };
      }
      const liveRole = normalizeRoleName(liveStatus.role);
      if (liveRole !== role) return { valid: false, error: 'El rol cambió. Inicia sesión nuevamente.' };
      if (liveStatus.sessionEpoch && liveStatus.sessionEpoch !== parsed.sessionEpoch) {
        return { valid: false, error: 'La sesión fue renovada. Inicia sesión nuevamente.' };
      }
    }
    return {
      valid: true,
      username: String(parsed.u).toLowerCase(),
      role,
      jti: parsed.jti,
      exp: Number(parsed.exp),
      reauthenticated: parsed.mfa === true && nowSec - Number(parsed.iat) <= 300,
    };
  } catch {
    return { valid: false, error: 'Payload de sesión corrupto.' };
  }
}

export async function mintFirebaseCustomToken(
  uid: string,
  claims: Record<string, any>,
  serviceAccountJson?: string
): Promise<string | null> {
  if (!serviceAccountJson || !serviceAccountJson.trim()) return null;
  try {
    const parsed = await getParsedServiceAccountCryptoKey(serviceAccountJson);
    if (!parsed) return null;
    const { clientEmail, cryptoKey } = parsed;

    const now = Math.floor(Date.now() / 1000);
    const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = toBase64Url(
      JSON.stringify({
        iss: clientEmail,
        sub: clientEmail,
        aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
        iat: now,
        exp: now + 3600,
        uid,
        claims,
      })
    );

    const signingInput = `${header}.${payload}`;
    const sigBuf = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      new TextEncoder().encode(signingInput)
    );
    const sig = toBase64Url(new Uint8Array(sigBuf));
    return `${signingInput}.${sig}`;
  } catch (err) {
    console.warn('[FirebaseCustomToken] Signing error:', err);
    return null;
  }
}

/** Resolves the outbound sender address for transactional emails (2FA, partner portal, reminders). */
export function resolveEmailFromAddress(
  env: EdgeEnv,
  displayName: string,
  defaultLocalPart: string
): string {
  const customFrom = String(env.RESEND_FROM_EMAIL || '').trim();
  if (customFrom) {
    if (customFrom.includes('<') && customFrom.includes('>')) {
      return customFrom;
    }
    return `${displayName} <${customFrom}>`;
  }
  const primaryDomain = String(env.ALLOWED_REMINDER_DOMAINS || '')
    .split(',')[0]
    ?.trim();
  const domain = primaryDomain || 'mayor.cl';
  return `${displayName} <${defaultLocalPart}@${domain}>`;
}
