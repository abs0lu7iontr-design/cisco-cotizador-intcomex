# Fase 3 · Estabilidad de interfaz y persistencia

## Traspaso para Antigravity

La Fase 3 parte del commit `fe1c8c3` de `develop`. Conserva el motor central de cálculo y la base comercial de 7% de internación, 6% de arancel y 5% de margen. La unificación financiera de la Opción A corresponde a la Fase 4. La actualización de versión, la sincronización remota y los despliegues corresponden al cierre de la Fase 5.

| Hallazgo | Implementación y evidencia |
| --- | --- |
| #2 y #20 · Menú móvil y accesibilidad | El menú llama al hook de conexión en todos los renderizados. En Chrome se abrió y cerró varias veces, mostró el modo offline, navegó al historial, encerró el foco con Tab y devolvió el foco al botón de origen con Escape. El menú, 2FA y el diálogo de guardado tienen nombres accesibles. `src/components/mobile/`, `src/modules/security/TwoFactorModal.tsx`, `src/components/SaveEstimateModal.tsx`. |
| #7 y #8 · Temporizadores y persistencia | 2FA usa un único mecanismo de foco con limpieza al cerrar. `useVirtualList` ya desconectaba el observador, quitaba los listeners y cancelaba la animación pendiente. El tema, el modo cliente y el vencimiento de bloqueo se verificaron bajo React Strict Mode con una sola escritura por cambio. `src/context/ThemeContext.tsx`, `src/core/store.tsx`, `src/components/LoginScreen.tsx`, `src/hooks/useVirtualList.ts`. |
| #9 · Forecast | El botón espera la carga de registros antes de exportar. Dos descargas consecutivas de una fila sintética devolvieron el mismo contenido de 36 columnas y liberaron las dos URL temporales. `src/modules/forecast/ForecastView.tsx`. |
| #10, #11 y #12 · HTTP y guardado | La actualización de metadatos de acceso registra fallos de red y HTTP y permite continuar la sesión. 2FA muestra HTTP 503 aunque el servidor devuelva HTML. Guardado, descarga e historial distinguen confirmación de Firestore, copia local, sincronización pendiente y confirmación incierta. Las pruebas simularon caída de red, HTTP 503 y las respuestas de guardado. `functions/api/session-auth.ts`, `functions/lib/edgeAuth.ts`, `src/modules/security/twoFactorService.ts`, `src/modules/cloud/estimateSaveFeedback.ts`. |
| #19 · Porcentajes | Los campos globales y por línea mantienen el texto en edición. Se verificó que borrar un valor conserva el importe confirmado, `8,5` se aplica al confirmar y Escape cancela. `src/components/PercentageInput.tsx`, `src/components/ParameterSidebar.tsx`. |
| #13 · IA | Se conserva el límite de 75 s y el orden de modelos. Se valida la estructura de SKU y subcomponentes, cantidad, plazo y montos USD antes de usar el resultado. La prueba simulada completó la extracción en dos intentos tras un HTTP 503 y comprobó cancelación. La suite de regresión cubre `Retry-After` y la lectura de una respuesta bloqueada. `src/modules/configuriator/aiBomExtractor.ts`. |
| #3, #4, #14, #15, #16, #17 y #18 · Revisión acotada | Revisé la ruta Edge de FedEx, que admite configuración en el servidor o en la solicitud, y el canal `develop` con verificación SHA-256 del actualizador. El SQL señalado está construido con columnas de una lista interna. La revisión de referencias React y el recorrido por teclado no reprodujeron un defecto adicional que justificara cambios. |

## Reproducir QA

| Comando | Resultado esperado y verificado |
| --- | --- |
| `npm run typecheck` | Salida 0. |
| `npm test` | Salida 0. 75 suites correctas. |
| `node --import tsx tests/phase3Ui.integration.ts` | Salida 0. Chrome en React Strict Mode valida interacción, foco, árbol de accesibilidad, guardados de preferencias y exportación CSV. |
| `npm run build:web` | Salida 0. Genera `dist/`. |
| `$env:VITE_SINGLE_FILE='true'; node_modules/.bin/vite.cmd build --outDir scratch/phase3-portable` | Salida 0. Genera el paquete portable en un directorio de pruebas. |
| `node --import tsx tests/phase3ExcelBrowser.integration.ts` | Salida 0. Web y HTML portable con red deshabilitada importan `.xlsx` y `.xls`. Las cuatro combinaciones muestran el mismo SKU y un total de USD 1.126,32. |

### Límites de la verificación

- La accesibilidad se verificó por teclado y mediante el árbol de accesibilidad de Chromium. Queda pendiente una pasada con lector de pantalla y salida de voz.
- Las pruebas HTTP y de IA usaron respuestas controladas. Quedan pendientes la latencia de proveedores reales, el alcance de configuración de FedEx por entorno y la prueba del actualizador desde un ejecutable anterior.
- La prueba portable abre el HTML por `file://` con la red deshabilitada y simula el puente de autenticación de escritorio. El empaquetado nativo y la actualización en caliente pertenecen al cierre de la Fase 5.
