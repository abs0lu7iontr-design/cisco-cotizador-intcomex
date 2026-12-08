# Cisco Automated · Informe de auditoría y plan de implementación

**8 de diciembre de 2026 · Versión revisada 2.35.20 · Rama `develop` · Commit `5a7380e`**

**Decisión recomendada.** Empezar por hacer reproducible el QA y por corregir dos riesgos de pérdida de datos. Firestore recorta cotizaciones grandes antes de enviarlas. SQLite puede perder la escritura de una pestaña cuando otra guarda su copia de la base. En precios, primero hay que registrar el comportamiento de cada cotizador. Ya existe una diferencia de USD 1,00 en una línea de 100 unidades. Cambiar el redondeo requiere una decisión comercial sobre los documentos a los que se aplicará.

Este informe sustituye el plan de ejecución de *Informe de Auditoría Integral — Cisco Automated v2.35.20*. Los números entre paréntesis remiten a sus 20 hallazgos. Los resultados de la revisión corresponden al commit indicado. Los criterios de aceptación describen trabajo pendiente para la implementación.

## 1. Qué demostró la revisión

| Comprobación | Resultado observado | Qué falta verificar |
|---|---|---|
| Preparación de una cotización de 2.501 líneas | Tanto la cabecera como la versión quedaron con 2.500 líneas y un contador de 2.501. La prueba ejecutó los normalizadores reales. | Guardar y recuperar la cotización completa en Firestore desde otro cliente. Se desconoce cuántos documentos históricos podrían estar afectados. |
| SQLite con dos instancias | Dos instancias de la implementación real compartieron un archivo OPFS simulado. A escribió una clave y B escribió otra. Tras guardar A y luego B, una instancia nueva encontró solo la clave de B. | Repetir en dos pestañas de navegador, con el archivo real, y comprobar el relevo al cerrar la pestaña escritora. |
| Cotizador y Preventa | Con el mismo hardware, neto, cantidad y parámetros, Preventa obtuvo USD 16,00 y el cotizador USD 17,00. | Medir cuántas combinaciones cambian, acordar la política y comprobar el resultado exportado. |
| Regresión existente | Pasaron el chequeo de tipos, los siete casos financieros, la suite de 22 mejoras generales y la de 15 mejoras de persistencia. Esta última incluye datos simulados y SQLite temporal. | Ejecutar también el flujo de usuario en web, PWA y escritorio. |
| Ejecución completa | Se identificaron 72 archivos `*.test.ts`. El comando principal enumeraba 63. Los nueve omitidos terminaron con éxito al ejecutarse aparte. `npm test` quedó abierto después de un mensaje de éxito. Dos suites ejecutadas individualmente fallaron. | Conseguir un resultado único, con el código de salida, las aserciones y los tiempos de espera de todas las suites. |

## 2. Orden de implementación

| Orden | Entrega | Condición para darla por terminada |
|---|---|---|
| 1 | Reparar la ejecución de QA y guardar cotizaciones de referencia | El comando termina por sí solo y una aserción incorrecta produce fallo. Se conocen los resultados iniciales, incluidos los dos fallos descritos abajo. |
| 2 | Preservar el detalle completo en Firestore (#5) y las escrituras entre pestañas (#1) | Cada corrección puede entregarse por separado. Una instalación independiente recupera todos los datos confirmados, incluso después de un reintento. |
| 3 | Corregir defectos puntuales de interfaz (#2, #7, #8 y #9) | Pasan los flujos afectados y los importes del conjunto de referencia coinciden. Este trabajo puede avanzar en paralelo con el de persistencia. |
| 4 | Compartir la aritmética que resulte equivalente (#6) | Se aprueban expresamente las diferencias comerciales. Las versiones históricas conservan sus importes. |
| 5 | Optimizar rendimiento o evaluar cambios de plataforma | Cada propuesta tiene una medición inicial, una prueba de compatibilidad y un beneficio medido en el mismo escenario. |

### 2.1 Recuperar una señal de QA fiable

- Corregir la finalización de las pruebas. En `boDsvAndOfflineMode` se observó abierto el canal `cisco_collections_sync_v1`; al liberar su referencia en el proceso de prueba, la suite terminó. Revisar también las suites de Pipeline/Forecast y de escalabilidad que imprimieron éxito y excedieron el tiempo asignado. Aislar o cerrar los recursos que abre cada prueba y comprobar que la sincronización entre pestañas sigue funcionando en la aplicación. [Canal de colecciones](../src/modules/storage/indexedDbCollectionStore.ts)
- Hacer que el ejecutor descubra todas las suites, recoja sus códigos de salida y trate los tiempos agotados como fallos. Sustituir `console.assert` cuando sea el único control de una expectativa. Como prueba del propio ejecutor, provocar temporalmente una aserción fallida y comprobar que devuelve un código distinto de cero.
- Resolver la discrepancia de caché. El código guarda una copia del historial en IndexedDB y compacta la caché local a **10 cabeceras**. La prueba espera **15**. Acordar cuántas deben quedar disponibles, probar la consulta del historial completo después de compactar y comprobar que un fallo al respaldar conserva los datos de origen. [Compactación](../src/core/storage/modernStorageEngine.ts) · [Prueba](../tests/securityAndStorageHardening.test.ts)
- Medir una compilación web nueva. El archivo existente en `dist/assets` pesaba **1.079,9 KiB** frente a un límite de **950 KiB** en la prueba. Identificar los módulos que componen el archivo y medir de nuevo tras el cambio. Cualquier ajuste del umbral debe quedar respaldado por una decisión y una medición. [Prueba de tamaño](../tests/codeSplittingOptimization.test.ts) · [Configuración de compilación](../vite.config.ts)

### 2.2 Guardar y recuperar cotizaciones completas en Firestore (#5)

**Origen.** Los normalizadores recortan `items`, `customOverrideMap` y `fastTrackPromoMap`. Las reglas vigentes admiten hasta 2.500 entradas en esos campos. Además, Firestore limita cada documento a 1 MiB. Un BOM de pocas líneas con descripciones extensas también puede superar el límite. [Servicio de Firestore](../src/modules/cloud/firestoreService.ts) · [Reglas del proyecto](../firestore.rules) · [Límites oficiales](https://firebase.google.com/docs/firestore/quotas)

1. Mientras se incorpora el formato nuevo, detectar el exceso **antes del recorte**, conservar el detalle completo localmente e indicar el estado real de la subida. Si un histórico presenta un contador distinto del detalle, señalar la discrepancia y recuperar desde una copia completa identificable cuando exista.
2. Incorporar una versión de formato para guardar el detalle en bloques. La cabecera de la versión registra la generación, el número de bloques y líneas y una comprobación de integridad. Mantener orden, identidad estable de cada línea, SKU repetidos, jerarquía, ajustes manuales y promociones. Dimensionar por bytes con margen además del conteo. Si una sola línea excede el tamaño admisible, conservarla localmente y explicar el motivo.
3. Reutilizar el identificador de operación durante los reintentos. Escribir bloques con identificadores estables, verificar la generación completa y publicar conjuntamente la versión confirmada y el puntero de la cabecera. Comprobar la revisión esperada para detectar ediciones simultáneas. Mientras una carga está incompleta, debe seguir disponible la última versión confirmada.
4. Actualizar lectores, cola offline, respaldo, restauración y eliminación de versiones mutables. Cubrir tanto el guardado normal como sus rutas de recuperación. Extender listas de campos y reglas a los bloques con las mismas condiciones de acceso de su cotización. Proteger también el contenido de los bloques de `v0_RAW` después de su publicación. Mantener lectura de versiones en línea y del alias histórico `v0`. [Respaldo y restauración](../src/modules/cloud/databaseBackupManager.ts) · [Cola offline](../src/core/storage/offlineSyncQueue.ts)
5. Distribuir primero lectores compatibles y reglas aditivas. Activar después la escritura en bloques para clientes compatibles. Una versión antigua de escritorio debe recibir una ruta de actualización o quedar impedida de sobrescribir un detalle que desconoce. Para revertir el cambio, suspender las escrituras nuevas y conservar lectores capaces de abrir las generaciones ya confirmadas.

**Aceptación.** Probar 2.499, 2.500 y 2.501 líneas, un documento grande con pocas líneas, SKU duplicados con ajustes distintos y una interrupción a mitad de carga. Reintentar dos veces la misma operación y simular otra edición concurrente. Recuperar desde un cliente con caché vacía, restaurar un respaldo y comparar las líneas **una por una**, los ajustes, el orden y el Excel exportado. Solo una versión íntegra puede figurar como sincronizada.

### 2.3 Preservar escrituras concurrentes en SQLite (#1)

**Origen.** Cada instancia de `sql.js` mantiene su propia copia en memoria. El guardado diferido exporta el archivo completo. Serializar únicamente la escritura final permite que la segunda instancia persista una copia antigua. [Motor SQLite](../src/core/storage/sqliteStorageEngine.ts)

1. Coordinar un único escritor por base física. Las demás pestañas le envían operaciones identificadas. Una alternativa válida es releer la revisión vigente y reaplicar la operación bajo el mismo bloqueo. Cubrir altas, modificaciones, borrados, operaciones SQL e importaciones que sustituyen la base.
2. Distinguir una operación recibida de una ya persistida. Conservar o reintentar las pendientes tras el relevo del escritor y deduplicar las ya aplicadas. Para dos ediciones de la misma entidad, usar la revisión de origen y hacer visible el conflicto. Actualizar las lecturas de otras pestañas tras la confirmación.
3. Verificar el mecanismo alternativo con IndexedDB cuando OPFS esté indisponible. Si el entorno carece de coordinación fiable, ofrecer una sola pestaña editable antes de anunciar un guardado que podría sobrescribirse.

**Aceptación.** En un navegador real y sin conexión, A y B guardan registros distintos con el mismo punto de partida. Cerrar ambas y comprobar ambos registros desde C. Repetir cerrando al escritor antes y después de confirmar, editando la misma entidad y alternando edición y borrado. Cada operación confirmada debe sobrevivir exactamente una vez. La migración a otro motor SQLite puede evaluarse después de pasar esta prueba.

### 2.4 Preservar la base de cálculo (#6)

El ejemplo de control usa `C9300-24T`, 100 unidades, precio de lista y neto de USD 0,15, descuento 0 %, internación 10 %, arancel 0 % y margen 0 %. La internación antes del redondeo es USD 0,015 por unidad.

| Flujo actual | Internación unitaria | Venta unitaria | Venta de 100 unidades |
|---|---:|---:|---:|
| Preventa, al enviar el BOM al cotizador | USD 0,01 | USD 0,16 | **USD 16,00** |
| Cotizador, con el cálculo central | USD 0,02 | USD 0,17 | **USD 17,00** |

**Decisión comercial pendiente.** Definir el punto de redondeo, la regla para medio centavo y desde qué versión o nueva cotización se aplican. Documentar también la respuesta al margen del 100 %. El motor central rechaza el valor y Preventa actualmente devuelve el costo. Hasta resolverlo, se pueden añadir pruebas y extraer operaciones que den exactamente el mismo resultado. [Preventa](../src/modules/configuriator/ConfiguriatorView.tsx) · [Cálculos centrales](../src/core/calculations.ts)

| Flujo que se debe proteger | Casos mínimos para comparar antes y después |
|---|---|
| Cotizador y Preventa | Hardware, intangible y arancel manual. Descuento explícito y global, promoción Fast Track, filas `CON-`, padres e hijos, cantidades repetidas, margen 0 %, 99 % y 100 %. Comparar neto, internación, arancel, costo, venta unitaria, extendido y total. |
| Licencias, servicios y CCW-R | Distinguir mensual y prepago. Conservar plazo, cantidad, clasificación y reglas de inclusión. Probar también una línea con fecha o plazo informado y una con ajuste manual. [Motor CCW-R](../src/modules/ccwrQuote/ccwrPricingEngine.ts) |
| DSV | Conservar las 48 columnas del formato, el significado de J/K, el neto informado, el prorrateo por plazo y la elección de filas a incluir. Comparar descuentos de 0 %, 0,5 % y 1 %, plazos de 18 y 30 meses y una discrepancia resuelta por el usuario. [Motor DSV](../src/modules/dsv/dsvEngine.ts) |
| Moneda, margen objetivo y exportación | Fijar las tasas de cada ejemplo USD/CLP/UF. Verificar el piso de costo de Goal Seek, totales en pantalla, fórmulas y resultados almacenados en Excel. Cubrir líneas personalizadas, agrupaciones, bodega y plazo de entrega. |
| Historial | Abrir `v0_RAW`, una versión modificada y un respaldo anterior. Comparar parámetros, detalle y resumen guardados. Abrir o exportar un histórico debe conservar lo pactado. Un recálculo solicitado por el usuario debe generar una versión distinguible. |

**Aceptación.** Ejecutar el ciclo importar → calcular → guardar → reabrir → exportar sobre el mismo conjunto de archivos antes y después. Comparar los valores en la precisión de su moneda y las fórmulas y resultados de las celdas relevantes. Registrar cada diferencia aprobada por escenario y versión. La tolerancia para diferencias comerciales no aprobadas es cero. [Siete casos financieros de referencia](../tests/qaFindingsAudit.test.ts)

## 3. Disposición de los demás hallazgos

| Hallazgo original | Acción y forma de comprobarla |
|---|---|
| #2 · Menú móvil | Mover `useOfflineMode()` antes del retorno condicional. Abrir y cerrar el menú varias veces, cambiar el estado offline y verificar navegación y consola. La infracción se comprobó por lectura del componente. [Menú móvil](../src/components/mobile/MobileMenuDrawer.tsx) |
| #7 · Temporizadores | Cancelar el temporizador pendiente de `TwoFactorModal` al desmontar y probar cierre y reapertura. `useVirtualList` ya libera sus recursos. [Modal](../src/modules/security/TwoFactorModal.tsx) · [Lista virtual](../src/hooks/useVirtualList.ts) |
| #8 · Efectos durante actualizaciones de estado | Mover persistencia o efectos identificados al evento o efecto que corresponda y mantener puros los actualizadores. Bajo Strict Mode, contar escrituras por acción y comprobar montaje, desmontaje y repetición. [Acceso](../src/components/LoginScreen.tsx) · [Estado](../src/core/store.tsx) |
| #9 · Descargas CSV | Usar en Forecast el helper de descarga que libera la URL temporal después de iniciar la descarga. Repetir la exportación y comprobar contenido y liberación. [Forecast](../src/modules/forecast/ForecastView.tsx) · [Helper existente](../src/utils/downloadHelper.ts) |
| #10, #11 y #12 · Errores HTTP y de persistencia | Revisar por operación. Los ejemplos OTP ya comprueban `res.ok`. El PATCH de metadatos del Edge requiere observar respuestas fallidas y decidir si el flujo puede seguir. Dar prioridad a guardar, restaurar y sincronizar. Probar error HTTP, red caída y recuperación local. Cada mensaje debe indicar qué se guardó y dónde. [Servicio OTP](../src/modules/security/twoFactorService.ts) · [Servicio Edge](../functions/lib/edgeAuth.ts) |
| #13 · Preventa IA | Ya existe un límite global predeterminado de 75 s. Medir tiempos y motivos de reintento antes de cambiar el orden de modelos. Si se introduce salida estructurada, validar también SKU, cantidad, moneda y plazo. Probar cancelación y continuidad manual. [Extractor BOM](../src/modules/configuriator/aiBomExtractor.ts) |
| #14 y #18 · Construcción de SQL y referencias React | El fragmento SQL señalado usa una expresión interna. Las asignaciones a referencias requieren una reproducción funcional antes de cambiarse. Mantener estos puntos como revisión localizada. [Base Desktop](../desktop_app/db_manager.py) |
| #19 · Entrada de porcentajes | El manejador ya normaliza valores inválidos. Probar borrar el campo, escribir un decimal, confirmar y cancelar. Si aparece un cero involuntario, separar texto en edición y valor confirmado. [Panel de parámetros](../src/components/ParameterSidebar.tsx) |
| #20 · Accesibilidad | Elegir recorridos concretos de teclado y lector de pantalla. Verificar foco al abrir y cerrar, nombre accesible y lectura de errores. Asociar cada corrección a un defecto reproducible. El puntaje del escáner del informe original no se pudo verificar en la revisión. |
| #3, #4, #15, #16 y #17 · Edge, actualización Desktop y configuración | Conservar como trabajo independiente del cálculo. Si se exige consistencia inmediata entre regiones, especificar qué estado necesita coordinación. Una eventual firma del actualizador requiere distribuir primero un verificador compatible y conservar el canal oficial `develop`. El acceso ya contempla migración de hash y las reglas exigen estado pendiente en la creación propia ordinaria. Validar las rutas reales y el uso opcional de configuración FedEx antes de retirar compatibilidad. [Acceso](../functions/api/session-auth.ts) · [Reglas](../firestore.rules) · [Actualizador](../desktop_app/desktop_window.py) · [Límites regionales](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) · [Consistencia de KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/) |

## 4. Rendimiento y modernización

- **Web, Excel y escritorio.** Ya existen rutas con carga diferida y compilaciones separadas. Comparar tiempo de apertura, peso inicial y tiempo de importación/exportación con el mismo BOM. Un piloto con Worker o un cambio de biblioteca debe conservar lectura de los formatos admitidos, hojas, estilos, fórmulas y resultados en la web y el portable sin conexión. El ahorro del 40–60 % del informe original es una estimación pendiente de medición. [Entrada web](../src/App.tsx) · [Build](../vite.config.ts)
- **Firestore y sincronización.** Ya existe paginación por cursor. Medir las consultas restantes, revisar índices y probar registros con fecha coincidente al cambiar de página. Paralelizar solo operaciones independientes. Para la misma cotización, respetar el orden de versiones, borrados y reintentos. [Consultas del historial](../src/modules/cloud/firestoreService.ts) · [Índices](../firestore.indexes.json)
- **Catálogos y precios.** Si se externalizan, entregar una copia versionada para inicio sin red. Conservar las reglas ejecutables que acompañan a los datos. Una actualización de GPL o EOL debe registrar fuente y fecha, preservar la referencia histórica y probar disponibilidad y permisos de la integración Cisco.
- **Arquitectura y herramientas.** Extraer módulos por flujo después de fijar sus pruebas. Reforzar los tipos en los datos que entran desde archivos, IA y persistencia. Revisar configuración dinámica y uso en escritorio antes de retirar dependencias o conectores. Supabase sigue siendo seleccionable por configuración en Desktop. Evaluar Tauri, Workers, RAG, un nuevo motor SQLite o un gestor de consultas como pilotos independientes con beneficio medido y reversión practicable. [Configuración Desktop](../desktop_app/db_manager.py)

## 5. Ciclo de QA y publicación

Desde la raíz del proyecto, estos comandos permiten obtener un resultado separado de las tres suites de referencia y del conjunto completo. Ejecutar la prueba de tamaño sobre una compilación web nueva. Registrar la salida y el estado de cada comando.

```sh
npm run typecheck
node --import tsx tests/qaFindingsAudit.test.ts
node --import tsx tests/twentyTwoImprovementsQa.test.ts
node --import tsx tests/fifteenPersistenceImprovementsQa.test.ts
npm run build:web
npm test
```

1. **Fijar la referencia.** Guardar commit, versión, archivos de entrada anonimizados, parámetros y tasas, salidas esperadas y fallos iniciales. Ejecutar `npm run typecheck`, las suites financieras y de mejoras previas, y el inventario completo de pruebas. [22 mejoras generales](../tests/twentyTwoImprovementsQa.test.ts) · [15 mejoras de persistencia](../tests/fifteenPersistenceImprovementsQa.test.ts)
2. **Implementar y comprobar por entrega.** Reproducir el defecto, aplicar la corrección mínima y ejecutar su prueba específica. Luego ejecutar la suite completa y el flujo de usuario afectado. Para Firestore usar el emulador con las reglas candidatas y un entorno de integración con dos clientes. Para SQLite usar dos pestañas reales. Para precios usar el mismo BOM en pantalla y Excel.
3. **Repetir ante fallos.** Registrar entrada, resultado esperado, resultado observado y plataforma. Corregir la causa y volver a ejecutar el caso fallido, las funciones relacionadas y toda la regresión. Mantener visibles las aserciones originales. Si la diferencia responde a una regla comercial abierta, documentarla y continuar los cambios independientes.
4. **Ensayar compatibilidad y reversión.** Abrir datos anteriores a la mejora, recuperar una sincronización interrumpida, restaurar una copia conocida y arrancar el portable sin conexión. Ensayar con el lector compatible la vuelta a la última versión estable. Verificar los importes históricos tras la reversión.
5. **Publicar las futuras modificaciones de la aplicación según `AGENTS.md`.** Incrementar SemVer en `package.json` y `src/core/appVersion.ts`, actualizar `CHANGELOG.md` y `VERSION_HISTORY`, ejecutar `npm run prepare:pages` y verificar los artefactos web y Desktop. Si cambian reglas o índices de Firestore, publicarlos y verificar su vigencia en el proyecto Firebase correspondiente antes de activar el nuevo escritor. El despliegue de Pages publica el frontend. [Regla del proyecto](../AGENTS.md) · [Empaquetado](../scripts/prepare_deploy.js) · [Configuración Firebase](../firebase.json)
6. **Comprobar la entrega.** Desplegar el artefacto probado en Cloudflare Pages, proyecto `cisco-automated`, rama `develop`. Verificar en el alias oficial la app, `version.json` y que el SHA-256 de `desktop_build.html` coincide con el manifiesto. Comprobar la actualización desde una instalación anterior y su posterior arranque offline. Si cambia Python o el verificador nativo, generar y probar también el instalable correspondiente. Completar el commit y push a GitHub en `develop`, integrar `main` mediante fast-forward, volver a `develop` y verificar ramas remotas y árbol limpio según la regla del proyecto.

**Evidencia de cierre.** Adjuntar al registro de implementación la versión y el commit, número de pruebas ejecutadas, fallos corregidos, tabla de diferencias monetarias, resultado de recuperación entre clientes y comprobaciones web y Desktop. Una fase queda pendiente si alguna de sus pruebas de aceptación sigue sin ejecutar o si una diferencia de datos o importes sigue sin explicación.
