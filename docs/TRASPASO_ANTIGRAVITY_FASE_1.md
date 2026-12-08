# Traspaso a Antigravity · Cisco Automated · Fase 1

**8 de diciembre de 2026 · Codex · Rama `develop` · Base `5a7380e` / `2.35.20`**

Codex trabajó en la Fase 1 del prompt de implementación. El ejecutor de QA, la reducción del bundle, la compactación del historial y la compatibilidad Excel se implementaron en el árbol local de trabajo. Conservar esos cambios al retomar. La publicación está definida en la Fase 5 del prompt. El repositorio sigue en la versión 2.35.20, sin commit ni publicación de esta fase.

## Qué se implementó

| Área | Cambio |
|---|---|
| Ejecutor QA | `npm test` descubre recursivamente los archivos `tests/**/*.test.ts`. Ejecuta cada suite en un proceso aislado, recopila el estado, continúa tras los fallos y devuelve 1 ante cualquier error o tiempo agotado. El límite predeterminado es 120 segundos por suite y se puede ajustar con `QA_TEST_TIMEOUT_MS`. [Ejecutor](../scripts/run-tests.mjs) |
| Cierre de pruebas | Las suites BO/DSV, Pipeline/Forecast y escalabilidad cierran el canal de colecciones y la conexión IndexedDB al terminar. Los usos de `console.assert` en NLP, jerarquía y plantillas se sustituyeron por aserciones estrictas. [Conexión de colecciones](../src/modules/storage/indexedDbCollectionStore.ts) |
| Historial local | Se conservó el límite de 10 cabeceras introducido por el commit `ca57203`. La compactación espera el commit de la transacción IndexedDB, conserva el origen al abortar o si cambió durante el respaldo y mantiene el detalle de recuperaciones previas. Los respaldos nuevos se distinguen por proyecto y el lector comprueba la versión antes de enriquecer una cabecera con líneas recuperadas. [Compactación](../src/core/storage/modernStorageEngine.ts) · [Lectura del historial](../src/hooks/useEstimatesMirror.ts) · [Prueba de almacenamiento](../tests/securityAndStorageHardening.test.ts) |
| Bundle de entrada | La apertura de Cisco Cloud y la carga de catálogos y semillas se difirieron hasta que sus flujos las necesitan. La entrada bajó de 1.105.860 a 767.575 bytes, una reducción de 30,6 %. Se conserva el límite de 950 KiB. [Importación](../src/components/UploadView.tsx) · [Diagnóstico](../src/modules/health/healthService.ts) · [Forecast](../src/modules/forecast/forecastStorage.ts) |
| Excel | El cotizador ya detectaba BIFF8, pero al abrirlo entregaba sus bytes directamente al lector OpenXML. Se añadió el paso de lectura con SheetJS para el archivo legado y se conserva ExcelJS para la ruta OpenXML y la exportación del cotizador a `.xlsx`. El caso de referencia comprueba importación, cálculo y reapertura, y compara también las líneas importadas por DSV y CCW-R. [Motor Excel](../src/core/excelEngine.ts) · [Prueba de compatibilidad](../tests/excelDualFormat.test.ts) · [Importes esperados](../tests/fixtures/excel-compatibility.json) |

## Evidencia

| Verificación | Línea base en 2.35.20 | Resultado de la Fase 1 |
|---|---|---|
| `npm run typecheck` | Código 0 | Código 0 |
| `node --import tsx tests/qaFindingsAudit.test.ts` | Código 0, siete casos | Incluida en la regresión verde |
| `node --import tsx tests/twentyTwoImprovementsQa.test.ts` | Código 0 | Incluida en la regresión verde |
| `node --import tsx tests/fifteenPersistenceImprovementsQa.test.ts` | Código 0 | Incluida en la regresión verde |
| `npm run build:web` | Código 0, 1.079,94 KiB de entrada | Código 0, 749,58 KiB de entrada |
| `npm test` | Lista fija de 63 suites y ejecución general interrumpida. Se reprodujeron por separado la discrepancia 10/15, el exceso de tamaño y suites que dejaban el proceso abierto. | Código 0, **73 de 73 suites**, cero fallos. |
| Aserción fallida y proceso colgado, en dos pruebas temporales | Control del ejecutor nuevo | Cada caso devolvió código 1. Se retiraron las pruebas sintéticas. |
| `.xlsx`, `.xls` BIFF8 y `.xls` XML | `.xlsx` abrió. El Price Estimate BIFF8 falló al intentar abrirlo como un archivo ZIP. | La prueba dirigida devolvió 0. Los tres archivos leen y reexportan la cotización de referencia por **USD 1.126,32**. [XLSX](../tests/fixtures/phase1-estimate.xlsx) · [XLS BIFF8](../tests/fixtures/phase1-estimate.xls) · [XLS XML](../tests/fixtures/phase1-estimate-xml.xls) |
| Chrome y Single-File | Comprobación de integración añadida por Codex | En Chrome se cargaron `.xlsx` y `.xls` con los artefactos web locales y el HTML `file://` sin conexión. Los cuatro casos mostraron el SKU y el total esperados. Se usó una identidad de prueba con puente simulado. |
| IndexedDB y canal entre pestañas | Comprobación de integración añadida por Codex | Chrome recibió dos notificaciones reales y recuperó ambos registros después de reabrir la conexión. Otra pestaña recuperó el detalle de las 25 cotizaciones respaldadas después de compactar a 10 cabeceras. El aborto de la transacción se probó en la suite de almacenamiento. |
| Desktop nativo | Comprobación con el motor WebView2 mediante PyWebView y puente de prueba | El HTML portable arrancó en Windows. Un ensayo combinado devolvió éxito, pero los reintentos por formato agotaron el tiempo del puente de prueba. La verificación concluyente del flujo dual con el ejecutable instalado y su diálogo nativo queda pendiente. |
| Diagnóstico React local | La puntuación remota quedó sin verificar | El análisis de líneas devolvió 0 con un aviso por una operación de IndexedDB esperada dentro de la iteración de migración. El guardado confirma cada respaldo antes de compactar su entrada. |

En Windows, Codex usó `npm.cmd` cuando PowerShell bloqueó el inicializador `npm.ps1`. Los comandos son equivalentes. Para validar los archivos de referencia después de la regresión se ejecutó `node scripts/run-tests.mjs tests/excelDualFormat.test.ts tests/codeSplittingOptimization.test.ts` con código 0. El fixture BIFF8 sintético contiene un valor almacenado y formato numérico. La fórmula fuente, su resultado y su formato se comprueban en XLSX y XML, y las pruebas de cálculo cubren además las fórmulas de la exportación a XLSX.

## Cómo retomar

1. Revisar `git status` y conservar el trabajo local. Verificar la paridad financiera y la suite completa si Antigravity modifica cualquiera de los archivos de esta fase.
2. Tras la aprobación expresa de la Fase 2, ejecutar primero **2A Firestore** y después **2B SQLite**. Crear dos commits independientes y revertibles. La comunicación IndexedDB probada aquí confirma la señal existente entre pestañas. La resolución de escrituras concurrentes del archivo SQLite corresponde a 2B.
3. Aplicar la política comercial Opción A en la **Fase 4**. El caso de aceptación es **USD 17,00** para nuevas cotizaciones del ejemplo C9300-24T, con preservación de versiones históricas. No usar la cotización de esta Fase 1 para sustituir esa prueba comercial.
4. En la **Fase 5**, completar versión, historial, empaquetado, integridad del manifiesto, GitHub y Cloudflare conforme al prompt y a las instrucciones del repositorio. [Informe de implementación](INFORME_IMPLEMENTACION_AUDITORIA_CISCO_AUTOMATED.md) · [Regla de publicación](../AGENTS.md)
