# Fase 2B · SQLite entre pestañas

Las pestañas comparten un bloqueo Web Locks por archivo SQLite. Cada mutación relee el snapshot más reciente dentro del bloqueo, aplica el cambio y confirma la revisión siguiente antes de devolver éxito. Esto cubre altas, borrados, SQL directo, compactación e importación de una base. Si OPFS no está disponible desde el inicio, se usa la transacción de IndexedDB para guardar el snapshot. Las bases existentes reciben la tabla de revisión cuando se abren.

Una escritura sobre un valor que la pestaña leyó antes de que otro cliente lo cambiara devuelve un conflicto y solicita volver a leer. Si se cierra la pestaña antes de obtener el bloqueo, la operación queda sin confirmar y puede pedirse de nuevo. El navegador libera el bloqueo al cerrar la pestaña. Un cierre posterior al guardado conserva la revisión confirmada. Una pestaña que carece del mecanismo de coordinación deja de escribir en una base SQLite existente y comunica el motivo.

Las escrituras esperan la persistencia del snapshot. El costo de esta espera aumenta con el tamaño de la base, por lo que conviene medirlo en Web y Desktop durante la Fase 5. La base validada aquí usa el mismo motor y las mismas rutas de almacenamiento del producto.

## Repetir las pruebas

```sh
node --import tsx tests/sqliteMultitab.integration.ts
node scripts/run-tests.mjs tests/sqliteStorageEngine.test.ts tests/storageScalabilityAndIsolation.test.ts tests/fifteenPersistenceImprovementsQa.test.ts
```

La integración abre instancias separadas en Chrome, prueba OPFS e IndexedDB y ejecuta los guardados con la red deshabilitada. Usa un origen de prueba aislado, sin datos del usuario. Se puede elegir Edge con `SQLITE_QA_BROWSER_CHANNEL=msedge`.
