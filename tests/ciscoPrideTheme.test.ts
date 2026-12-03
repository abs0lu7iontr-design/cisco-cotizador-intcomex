// ============================================================================
// CISCO AUTOMATED v2.35.0 - CISCO PRIDE THEME & FRONT-END BUTTON PALETTE TESTS
// ============================================================================

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

import { APP_THEMES, applyTheme, getSavedThemeId } from '../src/core/themeEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function runTests() {
  console.log('🧪 Iniciando Suite: Tema Cisco Pride & Botones Front-end (v2.35.0)...');

  const prideTheme = APP_THEMES.find((t) => t.id === 'cisco-pride');
  assert.ok(prideTheme, 'APP_THEMES debe incluir el tema cisco-pride');
  assert.equal(prideTheme.category, 'Cisco & Intcomex', 'Debe pertenecer a la categoría Cisco & Intcomex');
  assert.ok(prideTheme.name.toLowerCase().includes('pride'), 'Nombre visible debe identificar Cisco Pride');

  localStorage.clear();
  const applied = applyTheme('cisco-pride');
  assert.equal(applied.id, 'cisco-pride');
  assert.equal(getSavedThemeId(), 'cisco-pride', 'applyTheme debe persistir cisco-pride en localStorage');

  const indexCss = fs.readFileSync(path.join(rootDir, 'src', 'index.css'), 'utf8');
  assert.ok(indexCss.includes('html[data-theme="cisco-pride"]'), 'index.css debe contener reglas html[data-theme="cisco-pride"]');
  assert.ok(indexCss.includes('#btn-upload-file:not(:disabled)'), 'Debe tematizar botón Subir Excel');
  assert.ok(indexCss.includes('#btn-dashboard-upload-estimate:not(:disabled)'), 'Debe tematizar botón Subir Estimate del Dashboard');
  assert.ok(!indexCss.includes('#btn-cisco-cloud-sync'), 'Cisco API debe conservar sus colores originales');
  assert.ok(!indexCss.includes('#btn-generate-dsv'), 'Generar DSV debe conservar sus colores originales');
  assert.ok(!indexCss.includes('#btn-download-excel'), 'Descargar Excel debe conservar sus colores originales');
  assert.ok(!indexCss.includes('button:not(:disabled).bg-indigo-600'), 'Botones generales no deben sobreescribirse con gradiente Pride');
  assert.ok(indexCss.includes('@keyframes cisco-pride-cascade-right'), 'Debe incluir animación en cascada hacia la derecha');
  assert.ok(indexCss.includes('background-size: 200% 100%'), 'Gradiente animado debe usar 200% de ancho sin saltos');
  assert.ok(indexCss.includes('#btn-upload-file:disabled'), 'Debe preservar estado visual deshabilitado en Subir Excel');

  const liveStudioSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LiveStudioModal.tsx'), 'utf8');
  assert.ok(liveStudioSrc.includes('cisco-pride'), 'LiveStudioModal debe incluir preset rápido Cisco Pride');

  console.log('✅ TODAS LAS PRUEBAS DEL TEMA CISCO PRIDE PASARON AL 100%!');
  process.exit(0);
}

runTests();
