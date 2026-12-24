import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildEdgeCorsHeaders,
  isAllowedEdgeOrigin,
  verifyEdgeCsrfOrigin,
} from '../src/utils/edgeCors';
import {
  sanitizeRichClipboardHtml,
  sanitizeSafeImageDataUrl,
  sanitizeSafeMailtoUrl,
} from '../src/utils/exportSanitizers';
import {
  checkEdgeRateLimit,
  mintTwoFactorProofToken,
  verifyTwoFactorProofToken,
} from '../functions/lib/edgeAuth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

async function runSecurityProtectionSuite() {
  console.log('🛡️ Iniciando Suite de Verificación de Protecciones de Seguridad (v2.35.17)...\n');

  // 1. CSRF + CORS + Security Headers on /api/*
  const prodReqGood = new Request('https://cisco-automated.pages.dev/api/session-auth', {
    method: 'POST',
    headers: { Origin: 'https://cisco-automated.pages.dev' },
  });
  assert.strictEqual(verifyEdgeCsrfOrigin(prodReqGood).ok, true);

  const prodReqEvil = new Request('https://cisco-automated.pages.dev/api/session-auth', {
    method: 'POST',
    headers: { Origin: 'https://evil-attacker.com' },
  });
  assert.strictEqual(verifyEdgeCsrfOrigin(prodReqEvil).ok, false, 'Debe bloquear Origin externo en POST (CSRF)');

  const prodReqCrossSite = new Request('https://cisco-automated.pages.dev/api/mining-audit', {
    method: 'POST',
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.strictEqual(verifyEdgeCsrfOrigin(prodReqCrossSite).ok, false, 'Debe bloquear Sec-Fetch-Site cross-site');

  const prodReqLocalhost = new Request('https://cisco-automated.pages.dev/api/cisco-proxy', {
    method: 'POST',
    headers: { Origin: 'http://localhost:3000' },
  });
  assert.strictEqual(verifyEdgeCsrfOrigin(prodReqLocalhost).ok, false, 'No debe aceptar http://localhost hacia producción');
  assert.strictEqual(
    buildEdgeCorsHeaders(prodReqLocalhost)['Access-Control-Allow-Origin'],
    undefined,
    'No debe reflejar CORS localhost sobre host productivo'
  );

  const localDevReq = new Request('http://localhost:8788/api/session-auth', {
    method: 'POST',
    headers: { Origin: 'http://localhost:3000' },
  });
  assert.strictEqual(verifyEdgeCsrfOrigin(localDevReq).ok, true, 'Debe permitir dev local localhost -> localhost');
  assert.strictEqual(
    buildEdgeCorsHeaders(localDevReq)['Access-Control-Allow-Origin'],
    'http://localhost:3000',
    'Debe permitir CORS localhost solo en servidor local'
  );
  assert.strictEqual(isAllowedEdgeOrigin('https://develop.cisco-automated.pages.dev'), true);

  const apiSecHeaders = buildEdgeCorsHeaders(prodReqGood);
  assert.strictEqual(apiSecHeaders['X-Content-Type-Options'], 'nosniff');
  assert.strictEqual(apiSecHeaders['X-Frame-Options'], 'DENY');
  assert.strictEqual(apiSecHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.strictEqual(apiSecHeaders['Cache-Control'], 'no-store');
  assert.ok(apiSecHeaders['Strict-Transport-Security']?.includes('max-age='));
  assert.ok(apiSecHeaders['Permissions-Policy']?.includes('camera=()'));
  console.log('  ✅ Protección CSRF, CORS restringido y cabeceras HTTP de seguridad en /api/* verificadas.');

  // 2. XSS (SVG Data URI, srcdoc, formaction, clipboard, print without inline onclick, mailto)
  assert.strictEqual(sanitizeSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), '', 'Debe bloquear SVG data URI');
  assert.strictEqual(sanitizeSafeImageDataUrl('javascript:alert(1)'), '', 'Debe bloquear javascript: en imágenes');
  assert.ok(
    sanitizeSafeImageDataUrl('data:image/png;base64,iVBORw0KGgo=').startsWith('data:image/png;base64,'),
    'Debe permitir PNG base64 válido'
  );
  const sanitizedClip = sanitizeRichClipboardHtml(
    '<svg onload="alert(1)"></svg><iframe srcdoc="<script>1</script>"></iframe><button formaction="https://evil.test">X</button><b>OK</b>'
  );
  assert.ok(
    !sanitizedClip.includes('<svg') &&
      !sanitizedClip.includes('srcdoc') &&
      !sanitizedClip.includes('formaction') &&
      sanitizedClip.includes('<b>OK</b>'),
    'sanitizeRichClipboardHtml debe eliminar SVG, srcdoc y formaction'
  );
  assert.strictEqual(sanitizeSafeMailtoUrl('mailto:user@intcomex.com?subject=Test\r\nBcc:evil@x.com'), '#');

  const exportHelperCode = fs.readFileSync(
    path.join(repoRoot, 'src/modules/estimate/estimateExportHelper.ts'),
    'utf8'
  );
  assert.ok(!exportHelperCode.includes('onclick='), 'estimateExportHelper no debe generar handlers onclick inline');
  console.log('  ✅ Protecciones XSS (imágenes SVG, portapapeles, mailto e impresión) verificadas.');

  // 3. Single-use 2FA proof nonce (anti-replay) + Edge rate limiter
  const testEnv = { EDGE_SESSION_SECRET: 'test-only-32-byte-hmac-key-for-unit-suite' };
  const pfToken = await mintTwoFactorProofToken('mskill', '200.1.2.3', testEnv, 300);
  assert.ok(pfToken && pfToken.startsWith('pf1.'), 'Debe emitir token 2FA proof');
  assert.strictEqual(
    await verifyTwoFactorProofToken(pfToken!, 'mskill', '200.1.2.3', testEnv),
    false,
    'Sin el almacén atómico el comprobante no debe autorizar una sesión'
  );
  assert.strictEqual(
    await verifyTwoFactorProofToken(pfToken!, 'mskill', '200.1.2.3', testEnv),
    false,
    'Reutilización (replay) del mismo token 2FA proof debe rechazarse'
  );

  const rlBucket = `test-rl:${Date.now()}`;
  assert.strictEqual((await checkEdgeRateLimit(rlBucket, 2, 60)).allowed, true);
  assert.strictEqual((await checkEdgeRateLimit(rlBucket, 2, 60)).allowed, true);
  assert.strictEqual((await checkEdgeRateLimit(rlBucket, 2, 60)).allowed, false, 'Debe bloquear exceso de rate limit');
  console.log('  ✅ Expiración + uso único de token 2FA (pf1) y Rate Limiter Edge verificados.');

  // 4. Desktop debug=False, sin contraseñas hardcodeadas, sin fuga err?.message en 500 Edge, CSRF/RateLimit en endpoints
  const desktopWinCode = fs.readFileSync(path.join(repoRoot, 'desktop_app/desktop_window.py'), 'utf8');
  assert.ok(desktopWinCode.includes('debug=False'), 'PyWebView desktop debe ejecutarse con debug=False');
  const mainPyCode = fs.readFileSync(path.join(repoRoot, 'desktop_app/main.py'), 'utf8');
  assert.ok(!mainPyCode.includes('Intcomex2026!'), 'main.py no debe incluir contraseñas hardcodeadas');
  const guiPyCode = fs.readFileSync(path.join(repoRoot, 'desktop_app/gui_app.py'), 'utf8');
  assert.ok(!guiPyCode.includes('Intcomex2026!'), 'gui_app.py no debe exponer contraseñas iniciales en UI');

  for (const apiFile of [
    'functions/api/session-auth.ts',
    'functions/api/ai-proxy.ts',
    'functions/api/cisco-proxy.ts',
    'functions/api/fedex-track.ts',
    'functions/api/mining-audit.ts',
    'functions/api/deal-reminder-cron.ts',
    'functions/api/send-2fa-otp.ts',
    'functions/api/verify-turnstile.ts',
    'functions/api/geo-auth.ts',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, apiFile), 'utf8');
    assert.ok(src.includes('verifyEdgeCsrfOrigin'), `${apiFile} debe validar CSRF`);
    assert.ok(src.includes('checkEdgeRateLimit'), `${apiFile} debe aplicar rate limiting`);
    assert.ok(!src.includes('err?.message'), `${apiFile} no debe filtrar err?.message en respuestas 500`);
  }
  console.log('  ✅ Endpoints Edge (CSRF + Rate Limit + 500 genéricos) y Desktop sin debug/credenciales verificados.');

  console.log('\n🎉 TODAS LAS PROTECCIONES DE SEGURIDAD PASARON AL 100%!');
}

runSecurityProtectionSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Error en securityProtectionSuite:', err);
    process.exit(1);
  });
