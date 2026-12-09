# Fase 5 · Rendimiento Medido, Compatibilidad y Release v2.36.0

## 1. Mediciones de rendimiento y paridad dual `.xlsx` / `.xls`

- **Chunk principal web (`dist/assets/index-*.js`):** `~763 KiB` (vs. referencia inicial `1.079,9 KiB`, cumpliendo el límite `< 950 KiB` de `tests/codeSplittingOptimization.test.ts` manteniendo soporte completo de `.xlsx` y `.xls`).
- **Benchmark BOM 200 líneas (`tests/phase5PerformanceAndCompat.test.ts`):**
  - `.xlsx`: parseo `~133.5 ms`, exportación `~657.9 ms`, total `USD 296.581,68`.
  - `.xls` (BIFF8): parseo `~126.5 ms`, exportación `~520.5 ms`, total `USD 296.581,68`.
  - Paridad 100% línea por línea entre ambos formatos.
- **Paginación por cursor Firestore (`src/modules/cloud/firestoreService.ts`):**
  - Desempate determinista UTF-16 independiente de locale en `compareEstimateRecordsDeterministic`, verificado sobre 35 registros con 15 timestamps `createdAt` idénticos y eliminación del documento frontera entre páginas.
  - Consultas de colección revisadas: todas las consultas actuales son de campo único (`orderBy('createdAt', 'desc')` o `where(...) + limit(...)`), por lo que `firestore.indexes.json` no requiere índices compuestos redundantes.

## 2. Compatibilidad hacia atrás y ensayo de reversión

- **Bloques + histórico:** `tests/phase5PerformanceAndCompat.test.ts` y `tests/financialOptionA.test.ts` validan empaquetado/desempaquetado de bloques (`detailManifest` SHA-256), rechazo de cargas incompletas/corruptas y apertura de `v0_RAW` histórico (USD 16,00) sin recalcular ni mutar importes.
- **Desktop configurable:** `desktop_app/db_manager.py` conserva el conector opcional Supabase (`SUPABASE_URL` / `SUPABASE_KEY`) y supera `python -m py_compile desktop_app/*.py`.
- **Reversión segura:** las reglas `firestore.rules` son aditivas y los lectores mantienen soporte simultáneo para versiones en línea heredadas (`v0`, `v1`) y versiones por bloques (`detail_blocks`), permitiendo suspender escrituras nuevas sin perder lectura ni alterar importes históricos.

## 3. Orden de publicación (`AGENTS.md`)

1. Publicar reglas e índices de Firestore (`firebase deploy --only firestore --project cisco-automated`).
2. Ejecutar regresión completa (`npm run typecheck`, `npm test`, `python -m py_compile desktop_app/*.py`, `npm run prepare:pages`, verificación SHA-256 de `desktop_build.html` y `tests/phase3ExcelBrowser.integration.ts`).
3. Desplegar `dist-pages` en Cloudflare Pages (`cisco-automated`, ramas `develop` y `main`) y verificar `version.json` + SHA-256 en el alias oficial `https://develop.cisco-automated.pages.dev`.
4. Commit y push en `develop`, fast-forward merge + push en `main`, retorno a `develop` y verificación de árbol limpio.
