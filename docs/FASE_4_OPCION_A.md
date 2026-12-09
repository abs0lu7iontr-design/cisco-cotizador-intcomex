# Fase 4 · Unificación de Cálculo y Blindaje Financiero (Opción A)

## Resumen de implementación

- **Motor central único (`src/core/calculations.ts`):** `roundQuoteAmount` implementa redondeo comercial Half-Up por moneda (`USD`: 2 decimales, `CLP`: 0 decimales, `UF`: 4 decimales), redondeando el precio unitario antes de multiplicar por cantidad (`convertQuoteLineTotal` / `convertQuoteTotal`). `assertCommercialMargin` y `isValidCommercialMargin` validan estrictamente `0% <= margen <= 99%` y rechazan `>= 100%` con `RangeError`.
- **Unificación de Preventa IA (`src/modules/configuriator/pricePreventaBom.ts`, `src/modules/configuriator/ConfiguriatorView.tsx`):** eliminada la fórmula paralela con `toFixed(2)` y fallback al costo en margen 100%; Preventa delega directamente en `calculateLineItemCosts`, `roundQuoteAmount` y `assertCommercialMargin`.
- **Inmutabilidad histórica (`src/core/excelEngine.ts`, `src/core/store.tsx`, `src/core/storePersistence.ts`, `src/App.tsx`, `src/components/DownloadModal.tsx`, `src/components/ExcelSheetPreview.tsx`):** abrir o exportar versiones guardadas / `v0_RAW` preserva los importes originales (`preserveSavedPrices: true`) sin recalcular automáticamente; solo un recálculo explícito (`Crear recálculo nuevo`) genera una nueva versión distinguible (`v2+`) sin mutar el histórico.
- **Preservación dual Excel `.xlsx` y `.xls` (`src/core/excelEngine.ts`):** `loadEstimateWorkbook` detecta tanto extensión `.xls` como cabecera binaria BIFF8 (`D0 CF 11 E0`), y el parser omite subtotales intermedios (`Subtotal Línea X.0:`) y cabeceras repetidas al re-importar archivos exportados con `groupByLine: true`.
- **Validación UI (`src/components/ParameterSidebar.tsx`):** bloquea márgenes fuera de `0%–99%` con mensaje accesible (`role="alert"`).

## Tabla comparativa antes / después (Política Opción A)

| Escenario | Antes | Después | Estado |
| --- | --- | --- | --- |
| `FIN-01` Control Preventa (`C9300-24T`, 100 uds, $0.15, Int 10%, Mg 0%) | USD 16,00 (`0.01` int.) | **USD 17,00** (`0.02` int.) | Diferencia comercial aprobada (Opción A) |
| `FIN-01` Control Cotizador (`.xlsx` y `.xls`) | USD 17,00 | **USD 17,00** | Cero diferencia |
| `FIN-02` HW estándar (`C9200L-24P-4G-E`, 10 uds, List $2000, Desc 50%, Int 7%, Mg 5%) | USD 11.263,20 (`1126.32` u.) | **USD 11.263,20** (`1126.32` u., CLP 1.081.267 u., 284,5440 UF) | Cero diferencia USD/CLP; UF a 4 dec. aprobada |
| `FIN-03` Servicio intangible (`CON-SNT-C9200L24`, 10 uds, $150 neto, Mg 5%) | USD 1.578,90 (`157.89` u.) | **USD 1.578,90** (`157.89` u.) | Cero diferencia |
| `FIN-04` Arancel 6% (`MV22X-HW`) y Goal Seek piso de costo | Arancel 6% intacto, piso $5.300 | **Arancel 6% intacto, piso $5.300** | Cero diferencia |
| `FIN-05` Límites de margen (`0%`, `99%`, `100%`) | Preventa devolvía costo en 100% | **0% y 99% válidos; 100% rechazado (`RangeError` + alerta UI)** | Corrección aprobada |
| `FIN-06` / `FIN-10` SKUs duplicados, Fast Track, `groupByLine`, E1/ED, 175d (`.xlsx` y `.xls`) | Subtotal/cabecera repetida en re-importación agrupada | **Paridad 100% `.xlsx` vs `.xls`, round-trip agrupado exacto** | Corregido y verificado |
| `FIN-07` Matriz DSV (48 cols, Col J 37%/41.41%, Col K 18m/30m, `LIST_PRICE > 0`) | 48 cols, J=75.60, K=180..297 | **48 cols, J=75.60, K=180..297** | Cero diferencia |
| `FIN-08` CCW-R mensual vs prepago y ajuste manual | USD 405,48 / USD 337,90 | **USD 405,48 / USD 337,90** | Cero diferencia |
| `FIN-09` Inmutabilidad `v0_RAW` histórico (USD 16,00) + recálculo explícito (`v2` USD 17,00) | Recalculaba al abrir | **`v0_RAW` intacto en USD 16,00; `v2` en USD 17,00** | Blindado |

## Suite de verificación

- `tests/fixtures/financial_reference_option_a.json`
- `tests/financialOptionA.test.ts` (`FIN-01` a `FIN-10` en `.xlsx` y `.xls`)
- `tests/qaFindingsAudit.test.ts` (QA-01 a QA-07)
- `tests/c1HardwareClassification.test.ts` (precisión UF 4 decimales actualizada)
- `tests/excelDualFormat.test.ts`
