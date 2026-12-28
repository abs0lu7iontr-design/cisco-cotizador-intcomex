import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const viteCliPath = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

function runNodeScript(scriptArgs, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, scriptArgs, {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Proceso finalizado con código ${code}: ${scriptArgs.join(' ')}`));
    });
  });
}

console.log('🚀 [deploy-prep] Iniciando preparación de artefactos de despliegue y auto-update...');

// 1. Generar metadatos version.json antes del compilado Vite
console.log('📦 [deploy-prep] 1/4 Generando metadatos de versión y Git...');
await runNodeScript([path.join(rootDir, 'scripts', 'generate_build_info.js')]);

// 2 & 3. Vite bloquea dos compilaciones simultáneas del mismo proyecto.
const distPortableDir = path.join(rootDir, 'dist-portable');
console.log('⚡🌐 [deploy-prep] 2-3/4 Compilando bundle portable y build web Cloudflare...');
await runNodeScript([viteCliPath, 'build'], {
  VITE_SINGLE_FILE: 'true',
  VITE_OUT_DIR: 'dist-portable',
});
await runNodeScript([viteCliPath, 'build'], {
  VITE_SINGLE_FILE: 'false',
  VITE_OUT_DIR: 'dist',
});

const portableHtmlPath = path.join(distPortableDir, 'index.html');
if (!fs.existsSync(portableHtmlPath)) {
  throw new Error('No se generó dist-portable/index.html tras compilar single-file');
}

const portableBundleBuffer = fs.readFileSync(portableHtmlPath);
const desktopBundleSha256 = crypto.createHash('sha256').update(portableBundleBuffer).digest('hex');
let desktopBundleSigEd25519 = null;
const ed25519PrivateKeyPem = String(process.env.DESKTOP_ED25519_PRIVATE_KEY_PEM || '').trim();
const desktopSigningKey = ed25519PrivateKeyPem ? crypto.createPrivateKey(ed25519PrivateKeyPem) : null;
if (ed25519PrivateKeyPem) {
  try {
    desktopBundleSigEd25519 = crypto
      .sign(null, portableBundleBuffer, desktopSigningKey)
      .toString('base64');
    console.log('🔐 [deploy-prep] Firma asimétrica Ed25519 generada para desktop_build.html');
  } catch (e) {
    console.warn('⚠️ [deploy-prep] Error firmando Ed25519:', e.message);
  }
}
console.log(`✅ [deploy-prep] Bundle portable compilado: ${(portableBundleBuffer.length / (1024 * 1024)).toFixed(2)} MB (sha256: ${desktopBundleSha256.slice(0, 12)}...)`);

// Inyectar `desktop_bundle_sha256` (y firma Ed25519 opcional) en todos los version.json generados para verificación obligatoria en Desktop
for (const vPath of [
  path.join(rootDir, 'public', 'version.json'),
  path.join(rootDir, 'dist', 'version.json'),
  path.join(rootDir, 'desktop_app', 'version.json'),
  path.join(rootDir, 'desktop_app', 'frontend', 'version.json'),
  path.join(rootDir, 'dist_exe', 'GravityDesktop', '_internal', 'version.json'),
]) {
  try {
    if (fs.existsSync(vPath)) {
      const meta = JSON.parse(fs.readFileSync(vPath, 'utf8'));
      const publicManifest = vPath === path.join(rootDir, 'public', 'version.json');
      if (!publicManifest || desktopBundleSigEd25519) meta.desktop_bundle_sha256 = desktopBundleSha256;
      if (publicManifest) meta.desktop_update_available = Boolean(desktopBundleSigEd25519);
      meta.release_channel =
        process.env.RELEASE_CHANNEL ||
        meta.channel ||
        (meta.git_branch === 'main' ? 'production' : 'develop');
      if (desktopBundleSigEd25519) {
        meta.desktop_bundle_sig_ed25519 = desktopBundleSigEd25519;
        const signedMetadata = JSON.stringify([meta.version, meta.release_channel, desktopBundleSha256, meta.git_commit]);
        meta.desktop_manifest_sig_ed25519 = crypto.sign(null, Buffer.from(signedMetadata), desktopSigningKey).toString('base64');
      }
      fs.writeFileSync(vPath, JSON.stringify(meta, null, 2), 'utf8');
    }
  } catch (e) {
    console.warn(`⚠️ [deploy-prep] No se pudo inyectar SHA-256 en ${vPath}:`, e.message);
  }
}

// Copiar bundle portable a los destinos locales de Desktop
const desktopTargets = [
  path.join(rootDir, 'desktop_app', 'index.html'),
  path.join(rootDir, 'desktop_app', 'frontend', 'index.html'),
  path.join(rootDir, 'dist_exe', 'GravityDesktop', '_internal', 'index.html'),
];

for (const target of desktopTargets) {
  try {
    const dir = path.dirname(target);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(target, portableBundleBuffer);
    console.log(`📋 [deploy-prep] Sincronizado a desktop local: ${path.relative(rootDir, target)}`);
    // Sincronizar assets estáticos de branding ligero (Halloween, Navidad, Cisco Seal, Intcomex)
    for (const logo of ['logo-navidad-nieve.gif', 'logo-halloween-animado.gif', 'cisco-seal.png', 'intcomex-logo.png']) {
      const src = path.join(rootDir, 'public', logo);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(dir, logo));
      }
    }
  } catch (err) {
    console.warn(`⚠️ [deploy-prep] No se pudo escribir en ${target}:`, err.message);
  }
}

// El build web chunked a dist/ ya se ejecutó en el paso 2-3.

// 4. Armar directorio dist-pages para Cloudflare Pages
console.log('📁 [deploy-prep] 4/4 Estructurando dist-pages para CDN de Cloudflare Pages...');
const distPagesDir = path.join(rootDir, 'dist-pages');
if (fs.existsSync(distPagesDir)) {
  fs.rmSync(distPagesDir, { recursive: true, force: true });
}
fs.mkdirSync(distPagesDir, { recursive: true });

// Copiar todo el contenido de dist a dist-pages (excluyendo artefactos internos de tooling como wrangler.json)
const EXCLUDED_PUBLIC_DIST_FILES = new Set(['wrangler.json', 'wrangler.toml', '.assetsignore']);
function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDED_PUBLIC_DIST_FILES.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

copyDirRecursive(path.join(rootDir, 'dist'), distPagesDir);

// El canal público solo ofrece paquetes con firma. El paquete portable local se genera en ambos casos.
const cdnDesktopBundlePath = path.join(distPagesDir, 'desktop_build.html');
if (desktopBundleSigEd25519) {
  fs.writeFileSync(cdnDesktopBundlePath, portableBundleBuffer);
  fs.writeFileSync(path.join(rootDir, 'dist', 'desktop_build.html'), portableBundleBuffer);
}
const pubVerPath = path.join(rootDir, 'public', 'version.json');
if (fs.existsSync(pubVerPath)) {
  const verRaw = fs.readFileSync(pubVerPath, 'utf8');
  fs.writeFileSync(path.join(rootDir, 'dist', 'version.json'), verRaw, 'utf8');
  fs.writeFileSync(path.join(distPagesDir, 'version.json'), verRaw, 'utf8');
}
console.log(desktopBundleSigEd25519
  ? '🚀 [deploy-prep] Paquete Desktop firmado incluido en Cloudflare.'
  : '📦 [deploy-prep] App web preparada. El paquete Desktop sin firma quedó disponible solo para pruebas locales.');

// Asegurar headers, version.json y PWA assets
const staticAssetsToSync = [
  'version.json',
  'sw.js',
  'manifest.json',
  'icon-192.svg',
  'icon-512.svg',
  'favicon.ico',
  'logo-navidad-nieve.gif',
  'logo-halloween-animado.gif',
  'cisco-seal.png',
  'intcomex-logo.png',
];
for (const asset of staticAssetsToSync) {
  const assetSrc = path.join(rootDir, 'public', asset);
  if (fs.existsSync(assetSrc)) {
    fs.copyFileSync(assetSrc, path.join(distPagesDir, asset));
  }
}

const headersCandidates = [
  path.join(rootDir, 'public', '_headers'),
  path.join(rootDir, '_headers'),
];
for (const h of headersCandidates) {
  if (fs.existsSync(h)) {
    fs.copyFileSync(h, path.join(distPagesDir, '_headers'));
    break;
  }
}

// Inyectar manifiesto real de chunks code-split esenciales, versión y hash de build en dist-pages/sw.js
const distAssetsPath = path.join(distPagesDir, 'assets');
const distSwPath = path.join(distPagesDir, 'sw.js');
if (fs.existsSync(distAssetsPath) && fs.existsSync(distSwPath)) {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const appVersion = String(pkgJson.version || '0.0.0').trim();
  const shortBuildHash = desktopBundleSha256.slice(0, 8);
  // Extraer todos los assets críticos referenciados por dist-pages/index.html (scripts, modulepreload y stylesheets)
  // más el módulo LoginScreen para garantizar arranque offline íntegro tras actualizar el Service Worker.
  const indexHtmlPath = path.join(distPagesDir, 'index.html');
  const bootAssetSet = new Set();
  if (fs.existsSync(indexHtmlPath)) {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const assetMatches = html.matchAll(/(?:src|href)=["'](?:\.?\/)?(assets\/[^"']+\.(?:js|css))["']/gi);
    for (const m of assetMatches) {
      if (m[1]) bootAssetSet.add(`/${m[1]}`);
    }
  }
  for (const f of fs.readdirSync(distAssetsPath)) {
    if (/^(index-|rolldown-|vendor-react|vendor-icons|LoginScreen).*\.(js|css)$/i.test(f)) {
      bootAssetSet.add(`/assets/${f}`);
    }
  }
  const precacheChunks = Array.from(bootAssetSet).sort((a, b) => a.localeCompare(b));

  let swCode = fs.readFileSync(distSwPath, 'utf8');
  swCode = swCode
    .replace(
      /const CACHE_NAME = ['"][^'"]+['"];/,
      `const CACHE_NAME = 'cisco-automated-shell-v${appVersion}-${shortBuildHash}';`
    )
    .replace(
      /const PRECACHE_CHUNKS = \[\];/,
      `const PRECACHE_CHUNKS = ${JSON.stringify(precacheChunks)};`
    );
  fs.writeFileSync(distSwPath, swCode, 'utf8');
  console.log(`🛡️ [deploy-prep] Inyectados ${precacheChunks.length} assets shell en dist-pages/sw.js (cache v${appVersion}-${shortBuildHash}).`);
}

// Eliminar redirección .wrangler/deploy/config.json -> dist/wrangler.json generada por vite-plugin
// para asegurar que wrangler pages deploy lea siempre wrangler.jsonc (con EDGE_SECURITY_KV).
for (const stalePath of [
  path.join(rootDir, '.wrangler', 'deploy', 'config.json'),
  path.join(rootDir, 'dist', 'wrangler.json'),
]) {
  if (fs.existsSync(stalePath)) {
    fs.rmSync(stalePath, { force: true });
    console.log(`🧹 [deploy-prep] Eliminada redirección obsoleta: ${path.relative(rootDir, stalePath)}`);
  }
}

console.log('🎉 [deploy-prep] ¡Preparación de despliegue completada con éxito!');
