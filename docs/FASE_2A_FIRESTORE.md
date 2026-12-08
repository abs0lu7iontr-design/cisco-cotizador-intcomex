# Fase 2A · Cotizaciones grandes en Firestore

El formato de detalle 1 conserva líneas en orden y registra los ajustes y las promociones por su clave original. La cabecera y la versión publicadas apuntan a una generación comprobada mediante SHA-256. Los documentos históricos en línea permanecen legibles. Si el contador histórico excede las líneas disponibles, el lector busca el detalle de la versión exacta en la bóveda local y comunica el fallo cuando no existe una copia completa.

## Activación

1. Publicar las reglas aditivas y distribuir primero el cliente lector con `VITE_ESTIMATE_BLOCKS_WRITE` desactivado. En esa etapa las cotizaciones que exceden el límite se mantienen completas en local y muestran el estado de sincronización.
2. Verificar con dos instalaciones, en web y escritorio, la lectura de versiones en línea y la actualización del cliente anterior. Activar `VITE_ESTIMATE_BLOCKS_WRITE=true` en la compilación cuando ambas instalaciones puedan leer el formato nuevo. Los clientes antiguos quedan impedidos de sobrescribir cotizaciones que ya incorporaron el manifiesto.
3. Ante una reversión, desactivar la activación para nuevas cotizaciones y conservar las reglas aditivas y un lector compatible. Para congelar también ediciones de cotizaciones que ya usan bloques, hacerlo mediante un cambio explícito de reglas después de comprobar lectura y respaldo.

Los límites iniciales son 600 KiB por bloque y hasta 160 bloques por versión. Una línea que exceda el límite de bloque se conserva localmente y la aplicación informa el motivo. Solo se cambia el puntero de la cabecera después de comprobar todos los bloques. Los reintentos conservan el ID de operación y una segunda edición basada en otra revisión recibe un conflicto. El borrado marca las cotizaciones por bloques como pendientes antes de borrar la historia mutable. El original publicado conserva su versión y detalle.

## Pruebas

```sh
node scripts/run-tests.mjs tests/estimateDetailBlocks.test.ts
firebase emulators:exec --only firestore,auth --project demo-cisco-phase2 "node --import tsx tests/firestoreEstimateBlocks.integration.ts"
```

La integración apunta únicamente al emulador Auth en 9099 y Firestore en 8080. Usa dos clientes autenticados y comprueba carga interrumpida, reintentos, conflicto y lectura desde otro cliente. El escenario de restauración añade una versión histórica sin mover el puntero activo. El código de publicación y la habilitación del escritor permanecen para la Fase 5.
