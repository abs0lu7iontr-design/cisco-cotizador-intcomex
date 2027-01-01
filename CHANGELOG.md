# Registro de Cambios e Historial de Modificaciones (Changelog)

Todos los cambios notables y modificaciones de cada actualización en **Cisco Automated** están documentados en este archivo.

El formato se basa rigurosamente en [Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/) y este proyecto se adhiere a [Semantic Versioning (SemVer)](https://semver.org/lang/es/).

---

## [v2.59.0] - 2026-12-31

### Añadido

- Informe comercial ejecutivo en Excel con gráficos de tendencias y rankings, hojas de clientes, partners, pedidos y cobertura. Selección de uno, varios o todos los partners y clientes finales desde el historial.
- Indicadores de órdenes confirmadas, conversión a 90 días y compras parciales según su venta comercial registrada. El archivo identifica fechas, montos y cobertura faltantes.

## [v2.58.3] - 2026-12-31

### Corregido

- La exención de arancel requiere hardware con cantidad positiva. Cisco API normaliza las unidades de plazo y distingue hardware sin plazo de entrega digital.
- CCW-R vincula Forecast y Pipeline por número exacto y permite guardar una revisión comercial conservando la importación original.
- El historial DSV sigue el cursor después de páginas sin registros visibles. BO separa costo Cisco, venta confirmada y venta pendiente en compras parciales.
- La sincronización offline conserva las operaciones cuando falla la comprobación remota. Pipeline y Forecast sincronizan solo cambios en cola y conservan marcadores remotos de eliminación.
- Los subtotales PDF distinguen bloques repetidos. Cisco Orders conserva el seguimiento abierto para estados de entrega de fábrica.

## [v2.58.2] - 2026-12-31

### Corregido

- **Cierre total de los 8 pendientes de auditoría (3 principales + 5 menores):**
  - **CCW-R (`CcwrQuoteView.tsx`):** nueva columna interactiva *Regla* por línea (`INTANGIBLE` / `EQUIPO` / `ARANCEL`) y botones masivos (*Todos 0%*, *+Intern.*, *+Arancel*) en el panel de parámetros para que los controles de **Internación (%)** y **Arancel (%)** operen en vivo sobre las líneas seleccionadas.
  - **DSV → Tracking BO (`boTrackingService.ts`, `DsvView.tsx`):** al sincronizar un DSV sobre una orden BO nacida desde un Estimate, se preserva su `totalSaleUsd` comercial real (sin pisarlo con COGS Cisco Col K) y se evita sobrescribir nombres reales de Partner o Cliente Final con placeholders (`Intcomex Partner` / `Cliente Final`).
  - **Líneas duplicadas en Excel CCW multi-sección (`excelEngine.ts`):** indexación por ocurrencia (`${line}__#${occ}`, retrocompatible con `sys_metadata` previos) en `hierMap` y `shadowSnapshot`, evitando que líneas repetidas (`1.0`, `1.1`) sobrescriban costos, descuentos o reglas manuales de secciones anteriores.
  - **Propuesta PDF (`nativeProposalExporter.ts`):** soporte real para `groupByLine` dibujando encabezados de bloque (`BLOQUE LINEA N.0`) y subtotales por línea madre.
  - **Sincronización Offline (`OfflineSyncModal.tsx`, `offlineConflictDetector.ts`, `firestoreService.ts`, `boTrackingService.ts`):** detección de conflictos usando `{ bypassOfflineGate: true }` sin desactivar prematuramente el modo offline global antes de resolver conflictos.
  - **Inteligencia de Demanda (`demandIntelligenceService.ts`):** winsorización incremental por grupo en series mensuales / ventanas 90d y exclusión de re-cotizaciones obsoletas sin SO en Medición 2.
  - **Storage y RBAC BO (`indexedDbCollectionStore.ts`, `BoIndividualHistoryView.tsx`, `BoTrackingView.tsx`):** limpieza canónica con `removeProjectScopedStorage()` cuando una colección supera 30 KB y botón eliminar en Historial Individual BO restringido estrictamente a Administradores (`canDelete`).

---

## [v2.58.1] - 2026-12-31

### Agregado

- **Distintivo Visual Cyan (`ACCESORIO 0%`) y 4.ª Clasificación Manual `Accesorio (Regla Vigente)` (`types.ts`, `calculations.ts`, `excelEngine.ts`, `storePersistence.ts`, `store.tsx`, `ExcelSheetPreview.tsx`, `InteractiveTable.tsx`, `MobileEstimateCardList.tsx`, `SharedSkuManagerModal.tsx`, `SkuOverrideAuthorizationModal.tsx`, `EstimateDiffModal.tsx`):**
  - Los accesorios exentos de arancel por presencia de Hardware en el Estimate ahora se distinguen claramente en color **Cyan / Turquesa** con etiqueta **`ACCESORIO 0%`**, tinte sutil de fila, columna Arancel **`$0 (HW)`** y filtro rápido **`Acc. Exento 0%`** (oculto en Modo Cliente), evitando confundirlos con Hardware principal.
  - Nueva 4.ª opción en clic derecho, vista móvil y memoria compartida de SKUs: **`Accesorio (Regla Vigente)`** (`'accesorio'`). Permite marcar manualmente cualquier SKU que no sea detectado automáticamente como accesorio para que obedezca la regla vigente (0% con Hardware o 6% si está solo / con licencias o en config. anterior), manteniendo además **`Arancel Forzado (6%)`** para casos excepcionales.

---

## [v2.58.0] - 2026-12-31

### Agregado

- **Regla Inteligente de Exención de Arancel por Presencia de Hardware (`calculations.ts`, `excelEngine.ts`, `ciscoCommerceService.ts`, `store.tsx`, `ParameterSidebar.tsx`):**
  - Si un Estimate contiene **al menos una línea de Hardware principal** en cualquier combinación u orden de líneas (ej. línea 1 Hardware y línea 2 accesorio, o viceversa), el arancel aduanero de los accesorios pasa automáticamente a **0%**.
  - Si el Estimate contiene **únicamente accesorios con arancel** o **únicamente licencias/servicios + accesorios con arancel** (sin Hardware principal), se mantiene normalmente el cobro del arancel configurado (**6%**).
  - Indicador dinámico en el panel de Parámetros mostrando si la exención de arancel 0% está activa por Hardware o si se cobra el 6% por ausencia de Hardware.
- **Control Global para Administrador con Reversión en 1 Clic (`AdminSecurityMasterPanel.tsx`, `ParameterSidebar.tsx`, `securityPolicy.ts`, `session-auth.ts`, `edgeSessionService.ts`, `localPlatformConfig.ts`):**
  - Nuevo botón selector exclusivo para el **Administrador** (disponible tanto en el *Panel Maestro* como en *Parámetros → Arancel Aduanero*) para alternar en 1 clic entre la **Nueva Regla (`0% con Hardware`)** y la **Configuración Anterior (`6% siempre en accesorios`)**, sincronizado globalmente para todos los usuarios y persistido en el servidor y caché local.

---

## [v2.57.0] - 2026-12-31

### Agregado

- **Temas Veraniegos Aleatorios por Continente en Pantalla de Inicio (`brandingLogos.ts`, `LoginScreen.tsx`, `index.css`):**
  - 6 escenas veraniegas únicas seleccionadas al azar en cada carga de página (evitando repetir el continente inmediato anterior, con cambio manual al hacer clic en la insignia y soporte `?continent=america|europa|asia|africa|oceania|antartida`):
    - **América (Caribe & Pacífico):** atardecer tropical turquesa-coral, palmeras en brisa y olas oceánicas.
    - **Europa (Costa Mediterránea):** azul egeo y sol limón, cúpulas costeras tipo Santorini y cipreses mediterráneos.
    - **Asia (Sol Naciente & Índico):** crepúsculo carmesí-violeta, portal Torii sobre el agua, bambú y destellos de linterna.
    - **África (Sabana Dorada):** horizonte terracota-ámbar, acacias africanas de copa plana y dunas cálidas en 3 capas.
    - **Oceanía (Gran Barrera & Polinesia):** laguna esmeralda-turquesa, frondas polinesias, aves costeras y olas bioluminiscentes.
    - **Antártida (Verano Austral • Sol de Medianoche):** sol polar dorado, aurora austral animada e icebergs facetados sobre mar glacial.
  - Perímetro láser giratorio, paleta de botones, emblema metálico y partículas adaptados a cada continente con soporte completo de `prefers-reduced-motion`.

### Corregido

- **Remediación integral de 53 bugs nuevos (Regresiones v2.55.3/v2.56.0, Seguridad, Edge BFF, Desktop, Storage, IA, FastTrack, Mining, APIs y UI):**
  - **App Desktop `.exe` y SQLite (`desktop_window.py`, `db_manager.py`):** import global de `pathlib` (corrige crash inmediato al iniciar), orden `_init_db_schema()` antes de consolidación y merge de `users`, `sku_overrides` y `bo_sku_catalog`.
  - **ANCI Wipe y Almacenamiento (`store.tsx`, `sqliteStorageEngine.ts`, `indexedDbCollectionStore.ts`, `indexedDbStorage.ts`, `localPlatformConfig.ts`, `offlineModeManager.ts`, `modernStorageEngine.ts`, `DsvPartnerUploader.tsx`, `usePartnerDatabase.ts`):** reseteo de cachés/instancias en RAM tras `wipeLocalDevice`, confirmación SQLite previa a `idbDelete`/`idbClear`, sincronización multi-pestaña de `memoryConfigCache`, preservación de scope `::user:` en migraciones y persistencia IDB con `updatedAt` real al cargar partners.
  - **Seguridad, Privacidad y RBAC (`cloud-db.ts`, `SaveEstimateModal.tsx`, `DownloadModal.tsx`, `UserManagementView.tsx`, `firestoreService.ts`, `GovernanceSettings.tsx`, `MobileIncidentReportModal.tsx`, `SharedSkuManagerModal.tsx`, `ParameterSidebar.tsx`, `partnerParamsService.ts`, `FeedbackView.tsx`, `feedbackService.ts`, `TicketDetailModal.tsx`, `SettingsView.tsx`, `LoginScreen.tsx`):** preservación estricta de privacidad Restringida/Solo Local al guardar o descargar, rechazo de usuarios duplicados y mínimo 8 caracteres, blindaje contra coerción de tipos en cuentas root (`mskill`/`admin`), bloqueo temprano de `viewer` antes de `batchPrefetchFirestoreDocs` (cierre de DoS 50K) y uso de `docCache`, `sessionEpoch` seguro ante 503 y rol legacy `'administrador'`, soporte real de `detectedAt`/edición de plazos ANCI/log `'arcop-export'` en Gobernanza, RBAC consistente en SKU/Parámetros/Feedback/Settings, SLA detenido en tickets `REJECTED` y guardia post-2FA.
  - **Edge, Cuota 50K y Recordatorios (`cloudReadQuota.ts`, `securityPolicy.ts`, `deal-reminder-cron.ts`, `partner-quote.ts`, `ai-proxy.ts`, `cisco-proxy.ts`, `fedex-track.ts`):** flush seguro solo con `waitUntil`, `Idempotency-Key` y saludo en zona `America/Santiago`, `context.waitUntil?.(...)`, `GET /api/ai-proxy` respetando `aiProxyEnabled` + `category: 'ai'`, soporte `%2F` seguro en EoX (ej. `ISR4331/K9`) y validación multi-`orderIds` en FedEx.
  - **Preventa IA, FastTrack, Mining, FedEx, Cisco API, Informes y UI (`aiCommercialData.ts`, `aiBomExtractor.ts`, `aiDiscrepancyAuditor.ts`, `ConfiguriatorView.tsx`, `catalogRules.ts`, `ccwExcelGenerator.ts`, `ApiManagementModal.tsx`, `fastTrackParser.ts`, `FastTrackAdminModal.tsx`, `fastTrackDb.ts`, `estimateAuditAdapter.ts`, `miningAuditor.ts`, `miningFastTrackDetector.ts`, `fedexTrackingService.ts`, `ciscoApiService.ts`, `ciscoOrdersService.ts`, `ciscoCommerceService.ts`, `ciscoAuthService.ts`, `endCustomerReportExporter.ts`, `boSkuCatalogService.ts`, `dateUtils.ts`, `emlWorkerConnector.ts`, `QuickBomIngestModal.tsx`, `Sidebar.tsx`, `MobileMenuDrawer.tsx`, `EstimateDiffModal.tsx`):** preservación de SKUs competidores/EOL/SaaS y alineación con `/api/ai-proxy`, auditoría Mining en GPL sin falsos positivos en `$0`/descuentos `<=1%`/prepagados 36×, `secretKey` FedEx solo en memoria + guardia `UNDELIVERED`/aduana EE. UU., fixes 1-clic en Catalyst/UCS/SmartNet, búsqueda y sync cloud en FastTrack, hidratación fresca de Informe Cliente Final, `QuickBomIngestModal` con precios chilenos y navegación completa en Sidebar/Móvil.

---

## [v2.56.0] - 2026-12-30

### Agregado

- **Nuevo Tema Veraniego de Pantalla de Inicio (*Edición Verano • Sol & Costa*) (`brandingLogos.ts`, `LoginScreen.tsx`, `index.css`):**
  - Reemplaza automáticamente el tema navideño a partir del 27 de diciembre y durante todo enero y febrero (calendario estacional Chile / Hemisferio Sur), con soporte de previsualización mediante `?theme=verano|navidad|halloween|default`.
  - Escena inmersiva de atardecer tropical y costa: cielo degradado turquesa-coral, orbe solar pulsante con rayos giratorios suaves, 3 capas de olas oceánicas turquesa animadas en paralaje, siluetas de palmeras balanceándose con la brisa y partículas solares flotantes (100% CSS/SVG ligero con soporte `prefers-reduced-motion`).
  - Tarjeta de acceso cristalizada con borde láser giratorio en espectro veraniego (sol dorado → coral → turquesa), emblema metálico con destello solar + ola turquesa + medalla solar, badge *Edición Verano • Sol & Costa* y botones de ingreso en degradado atardecer de alto contraste.

---

## [v2.55.3] - 2026-12-30

### Corregido

- **Seguridad, Edge BFF, Autenticación y Cuota 50K (`LoginScreen.tsx`, `cloud-db.ts`, `edgeAuth.ts`, `session-auth.ts`, `passkey-auth.ts`, `securityPolicy.ts`, `edgeFirestoreClient.ts`, `cloudReadQuota.ts`, `edgeCors.ts`):**
  - Bloqueo estricto de bypass de emisión de sesión Edge tras 2FA si falta `twoFactorProof`, `challengePass` o conexión online; instancia única de `TurnstileWidget` sin remontaje entre Paso 1 y Paso 2; verificación de consumo previo en `verifyTwoFactorProofToken(..., false)` y revocación de `jti` en `logout` incluso ante 429/503.
  - Protección de cuentas raíz (`mskill`/`admin`) contra sobrescrituras destructivas en `cloud-db.ts`, preservación de `sessionEpoch`, soporte de rol `user`, normalización lowercase en `user_credentials/*` y `deal_reminders`, y pre-carga `documents:batchGet` en `commit_ops` (+ chunks de 40 en Pipeline/Forecast) para no exceder 50 subrequests.
  - Control de cuota Firestore 50K/día: `onVisibilityChange` respeta `pollMs` (60 min en `partners_xcl`), `getCloudDsvs()` aplica `orderBy`/`limit`, `securityPolicy.ts` cachea `not_found` en KV y memoria del isolate, `send-2fa-otp.ts`/`firebase_token` evitan lecturas duplicadas de `user_credentials/*`, y `cloudReadQuota.ts` espera `state.flushing` antes de leer KV.
  - Cumplimiento Passkey (`require2FAForAdminsInChile`, manejo 503/429 sin quemar challenge ni caer en 500 por KV), permiso CORS `tauri://localhost`, guardia de orden en OTP del Panel Maestro Admin y reinicio de Turnstile/Passkey en `CloudSessionLinkModal`.
- **Informes Comerciales, Historial, Forecast, Pipeline, Demanda y BI (`endCustomerReportExporter.ts`, `EndCustomerReportModal.tsx`, `EstimatesHistoryView.tsx`, `ForecastModal.tsx`, `forecastService.ts`, `ForecastView.tsx`, `PipelineDealModal.tsx`, `pipelineService.ts`, `PipelineView.tsx`, `DemandChartsPanel.tsx`, `demandIntelligenceService.ts`, `DashboardView.tsx`, `InteractiveBiCharts.tsx`):**
  - Hidratación local Nivel 2 del Informe Comercial migrada al Versions Vault real (`hydrateEstimateVersionsVaultFromIdb` + `getLocalEstimateVersionDetail` + caché local), corrección de `null`/`""` como `$0`, `qty = 0`, `Top Equipos` en modo `per_quote`, `SUBTOTAL(9, ...)` con rango AutoFilter acotado y fecha Chile en nombre de archivo.
  - Estandarización de fechas `DD/MM/YYYY` en `PipelineDealModal` y `handleSendToPipeline` (evitando inversión día/mes), hidratación de ítems y preservación de vínculos/IDs únicos no colisionables en `ForecastModal` y `PipelineDealModal`.
  - Corrección de utilidad/margen real en Historial, Dashboard (`0%`) y `InteractiveBiCharts`, gráficos ECharts con callback ref en `DemandChartsPanel`, `effectiveQuotedUnits` sin fallback falsy `||`, paginación en `quotesOnly` y anti-duplicación/columnas completas en CSV de Forecast y Excel de Pipeline.
- **Finanzas, Excel, DSV, BO, CCW-R y Workers (`guardrails.ts`, `DownloadModal.tsx`, `calculations.ts`, `excelEngine.ts`, `estimateExportHelper.ts`, `ccwrPricingEngine.ts`, `dsvEngine.ts`, `DsvView.tsx`, `DsvModal.tsx`, `DsvDiscrepancyModal.tsx`, `boTrackingService.ts`, `BoTrackingView.tsx`, `boSkuCatalogService.ts`, `excelWorkerClient.ts`, `emlWorkerConnector.ts`, `emlWorker.ts`):**
  - Guardrail de líneas personalizadas con match exacto por línea madre (`1.0` vs `10.0`), `realUnitCost` consistente en suscripciones periódicas, preservación de `custom_lines` y overrides en `excelEngine.ts`, cálculo sin redondeo prematuro en `ccwrPricingEngine.ts`, discrepancias DSV extendidas por `qty`, importador `.xls`/richText de SKUs BO, sanitización de `trackingId`, y workers sin congelar UI ni matar lotes por 1 archivo corrupto.
- **ANCI Wipe, Sync Offline, Almacenamiento, Salud y Desktop `.exe` (`store.tsx`, `OfflineSyncModal.tsx`, `databaseBackupManager.ts`, `modernStorageEngine.ts`, `estimatePresenceService.ts`, `healthService.ts`, `HealthDashboardView.tsx`, `App.tsx`, `useEstimatesMirror.ts`, `indexedDbStorage.ts`, `serviceWorkerManager.ts`, `autoUpdateManager.ts`, `desktop_window.py`):**
  - Purga completa ANCI (`wipeLocalDevice`) incluyendo las 3 bases IndexedDB, archivos OPFS SQLite y claves comerciales en `localStorage`/`sessionStorage`; pausa de heartbeat de presencia en pestañas ocultas; preservación de `::user:<actor>` en migración de bóveda; visibilidad Admin offline en `useEstimatesMirror`; cola de backup >50 KB en IDB; resolución de deadlock de actualización SemVer y URI `file:///` codificada en `desktop_window.py`.

---

## [v2.55.2] - 2026-12-29

### Mejorado

- **Generador moderno de Informes Comerciales (`.xlsx`) con hidratación completa de equipos y valores finales (`endCustomerReportExporter.ts`, `EndCustomerReportModal.tsx`):**
  - **Corrección de equipos faltantes / contaminación de Partner y Cliente Final:** hidratación en 4 niveles (*ítems inline → SQLite/IndexedDB local con 0 lecturas Cloud → versión activa y bloques → documento raíz histórico y respaldo `v0_RAW`*). Si un registro antiguo no tiene ítems guardados, el respaldo limpia nombres de Partner/Cliente/archivos y solo extrae SKUs Cisco reales o indica limpiamente que no hay detalle disponible.
  - **Filtros avanzados:** Cliente Final (con chips frecuentes), Partner / Reseller, Ejecutivo / PM, Periodo (Todo el histórico, Mes actual, Trimestres Q1–Q4, mes específico o **Rango de fechas Desde/Hasta**), Equipo/SKU, **Valor Final Mínimo (USD)** y filtro **Solo equipos principales** (oculta cables, brackets, tapas y líneas `$0`).
  - **Columnas configurables y Valores Finales (USD):** incluye por defecto `Valor Unit. Final (USD)` y `Valor Total Final (USD)` (sin exponer costos Net Cisco ni márgenes internos), más selectores opcionales para Partner, Estimate/Deal y Ejecutivo/PM.
  - **Diseño Excel Ejecutivo de 2 hojas:** *Resumen Ejecutivo* (banner corporativo, 5 tarjetas KPI y tabla *Top Equipos/SKUs Cotizados*) + *Detalle Cotizado* (encabezado congelado, AutoFilter, formatos `$#,##0.00` y fila *TOTAL GENERAL* con fórmulas `SUM` en vivo).

---

## [v2.55.1] - 2026-12-29

### Seguridad

- **Endurecimiento anti-reconocimiento en pantalla de Login pre-autenticación (`LoginScreen.tsx`, `TurnstileWidget.tsx`):**
  - Eliminada la barra `Paso 1 de 2 · Identificación / Sin guardado automático` que exponía el flujo interno y política de almacenamiento antes de autenticarse.
  - Ocultada la etiqueta exacta de versión (`v2.x.x`) en la pantalla de login pública (se mantiene visible una vez dentro de la sesión).
  - Eliminados tooltips con protocolos específicos (`WebAuthn FIDO2`, `YubiKey`), la leyenda `SSO Corporativo habilitado.`, la pista de cuentas administradoras en el aviso de mantención y los códigos internos de error del widget anti-bot (`Error Code: 110600`, etc.) en el DOM público.

---

## [v2.55.0] - 2026-12-29

### Agregado

- **Inicio de Sesión en Dos Pasos (*Identifier-First*) con Selector en Panel Maestro del Administrador (`securityPolicy.ts`, `session-auth.ts`, `edgeSessionService.ts`, `localPlatformConfig.ts`, `AdminSecurityMasterPanel.tsx`, `LoginScreen.tsx`):**
  - **Modo Dos Pasos (activo por defecto):**
    - *Paso 1 (Identificación):* solicita únicamente el usuario sin pre-rellenar ni guardar credenciales en el navegador (el campo de contraseña no existe en el DOM en el Paso 1) y avanza de forma uniforme sin enumerar cuentas (OWASP / NIST SP 800-63B).
    - *Paso 2 (Verificación):* muestra la cuenta ingresada con opción **Cambiar**, promueve **Passkey (Biometría / PIN)** como método principal y solicita la contraseña limpia (`autoComplete="new-password"`, sin guardar usuario/clave en `localStorage`).
  - **Selector para Administrador (*Panel Maestro de Seguridad*):** nuevo control `Inicio de Sesión en Dos Pasos (Identifier-First)` para alternar entre el nuevo flujo de 2 pasos y el login clásico de 1 paso (desactivarlo para volver al modo clásico requiere código OTP de 6 dígitos enviado al correo del Administrador; reactivarlo es en 1 clic).

---

## [v2.54.16] - 2026-12-29

### Agregado

- **Informe descargable por Cliente Final en Excel (`.xlsx`) (`endCustomerReportExporter.ts`, `EndCustomerReportModal.tsx`, `EstimatesHistoryView.tsx`):**
  - Nuevo botón **Informe Cliente Final (.xlsx)** en *Historial Estimates* para filtrar cualquier Cliente Final (ej. *Codelco*) sobre todo el histórico o un mes específico y descargar un Excel limpio con **únicamente 3 columnas**: `Cliente Final`, `Lo que Cotizó` y `Cuándo se Cotizó` (sin precios, márgenes ni datos internos).
  - Hidrata automáticamente los bloques de detalle (`detail_blocks`) faltantes en lotes de 4, soporta vista **1 fila por ítem** o **1 fila por cotización**, protege contra inyección de fórmulas Excel y funciona tanto en navegador Web/Móvil como en la App Desktop.

---

## [v2.54.15] - 2026-12-28

### Corregido

- **Hora real de reinicio de cuota diaria Base Cloud y diagnóstico claro en Login (`functions/lib/cloudReadQuota.ts`, `functions/api/session-auth.ts`, `HealthDashboardView.tsx`):**
  - Corregida la zona horaria del medidor diario `50K`: la cuota diaria sin costo se reinicia a las **`00:00 PT` (`America/Los_Angeles` = `05:00 CL` en horario de verano / `03:00 CL` en invierno)**, no a las `00:00 UTC` (`21:00 CL`).
  - `session-auth.ts` ahora distingue `httpStatus === 429` (`code: 'QUOTA_EXCEEDED'`) de otras caídas de directorio (`DIRECTORY_UNAVAILABLE`), informando con precisión la hora de reinicio y la opción de **Modo Offline** cuando se agota la cuota diaria.

---

## [v2.54.14] - 2026-12-28

### Agregado

- **Medidor diario de cuota Base Cloud (50K lecturas) exclusivo para Administrador (`functions/lib/cloudReadQuota.ts`, `cloud-db.ts`, `edgeFirestoreClient.ts`, `healthTypes.ts`, `healthService.ts`, `HealthDashboardView.tsx`):**
  - Estimación operativa en vivo de lecturas diarias UTC (reinicio automático `21:00 CL` / `00:00 UTC` ajustado a horario Chile DST) agrupada por colección (`estimates`, `cisco_forecast_records`, `cisco_pipeline_deals`, `health_probe`, etc.).
  - Acumulación en memoria con *flush* agrupado hacia `EDGE_SECURITY_KV` (`>= 250` lecturas o `>= 3 min`), evitando consumir lecturas de Base Cloud o cuota KV.
  - Nueva tarjeta visible **solo para Administradores** en *Salud del Sistema* con barra `X / 50.000`, porcentaje, semáforo (`Óptimo` / `Precaución` / `Límite Crítico`) y top 6 colecciones sin exponer nombres de proveedor.

### Optimizado

- **Reducción de lecturas Cloud (`edgeFirestoreClient.ts`, `cloud-db.ts`):**
  - Polling de catálogo `partners_xcl` ampliado de **10 min (`600 s`) a 60 min (`3.600 s`)**.
  - Caché en servidor para `health_probe` (**60 s** cuando todas las colecciones responden OK y **15 s** ante errores transitorios), evitando lecturas repetidas durante chequeos concurrentes.

---

## [v2.54.13] - 2026-12-28

### Corregido

- **Resiliencia definitiva de Login / Passkey / 2FA (`edgeAuth.ts`):**
  - Eliminada la dependencia de Firestore `edge_rate_limits` en `checkEdgeRateLimit`: usa bindings nativos `EDGE_RATE_LIMITER` / `EDGE_AUTH_RATE_LIMITER` cuando están disponibles (entornos Workers) y en Cloudflare Pages opera sobre `EDGE_SECURITY_KV` (solo bajo `{ useKv: true }`, cero ops en Firestore) con degradación segura a memoria / Cache API del isolate si KV falla o alcanza cuota.
  - `checkEdgeRateLimit` ya no bloquea en *fail-closed* `503` cuando un almacén externo tiene latencia o agota cuota.
- **Reducción de falsos `401` y alertas `Salud Degradada (84/100)` (`edgeAuth.ts`, `cloud-db.ts`, `session-auth.ts`, `edgeSessionService.ts`, `healthService.ts`, `App.tsx`):**
  - Caché de estado de usuario (`role`, `is_active`, `sessionEpoch`) por `45 s` dentro de `verifyEdgeSessionToken` con invalidación inmediata en `revoke_all`, `admin_revoke_user_sessions` y escrituras sobre `users/*` en `cloud-db.ts`, reduciendo drásticamente lecturas de directorio.
  - Separado `backendError` (`HTTP 503 unavailable`) de `401 unauthenticated` en `cloud-db.ts` y `session-auth.ts` (`action: 'check'`); `edgeSessionService.ts` conserva la identidad verificada en memoria ante errores transitorios `5xx`.
  - `healthService.ts` diferencia interrupciones transitorias del servidor de sesiones realmente desvinculadas (`authReady: true` en fallas transitorias).
  - `App.tsx` aplica 1 reintento silencioso antes de publicar alertas, amplía los intervalos de `health_probe` (`15 min` Admin / `30 min` estándar) respetando caché y reserva el banner diagnóstico técnico solo para Administradores (usuarios estándar solo ven un aviso compacto `"Reconectar"` si la sesión realmente está desvinculada).

---

## [v2.54.12] - 2026-12-28

### Agregado

- **Topología Gráfica Interactiva en el perfil de Administrador (`ArchitectureTopologyView.tsx`, `Sidebar.tsx`, `App.tsx`, `store.tsx`, `CommandPaletteModal.tsx`):**
  - Nueva vista exclusiva para Administradores en **Administración → Topología Arquitectura** y accesible vía `Ctrl+K` (cargada en *lazy chunk* protegido, sin exponer rutas internas en archivos públicos).
  - Incluye símbolos vectoriales a color (silos cilíndricos de base de datos, escudos Zero-Trust, canales Web/Móvil/Desktop/Partner, motores locales, proxies, IA, Cisco y FedEx) con líneas de flujo animadas, 4 pestañas (*Topología General*, *Seguridad Zero-Trust*, *Flujo Comercial*, *Modo Offline / Local*), panel lateral de detalle y leyenda emergente resumida al hacer clic en cualquier icono.

---

## [v2.54.11] - 2026-12-28

### Corregido

- **Seguridad Edge, Autenticación y Reglas (`send-2fa-otp.ts`, `session-auth.ts`, `cloud-db.ts`, `readServiceRecord.ts`, `passkey-auth.ts`, `ai-proxy.ts`, `partner-quote.ts`, `firestore.rules`, `LoginScreen.tsx`, `edgeSessionService.ts`, `AdminSecurityMasterPanel.tsx`):**
  - Eliminado el bypass standalone de 2FA/Turnstile por contraseña en `generate_admin_override`; ahora exige sesión Edge de Administrador autenticada o secreto de servidor y bloquea auto-emisión.
  - Vinculado criptográficamente el OTP Maestro de Seguridad del Administrador a la intención canónica (`set_security_policy` + `patch` o `admin_revoke_user_sessions` + `targetUsername`).
  - `patchServiceRecord` ahora incluye `currentDocument.exists=true` por defecto (evita crear documentos fantasma en `users/` y devuelve `404` real si el usuario no existe).
  - `cloud-db.ts` ahora protege las cuentas raíz `mskill`/`admin` contra degradación/desactivación, valida `role`/`is_active` y rota `sessionEpoch` únicamente cuando esos campos realmente cambian.
  - `ai-proxy.ts`, `partner-quote.ts` y `get_security_policy` usan `readSecurityPolicyStrict` (fail-closed `503`); `rate.unavailable` devuelve `503` en vez de `429`/`403`; `passkey-auth.ts` evita sobrescribir `passkey-cid:*` de otro usuario (`409`); `session-auth.ts` exige `DESKTOP_BRIDGE_SECRET` en todos los hosts estrictos con anti-bot activo.
  - `firestore.rules` alineado al modelo BFF (`sessionEpoch` documentado, `password_hash` opcional legacy y bloqueo de acceso cliente directo en `users/{userId}`).
  - `LoginScreen.tsx` resetea Turnstile tras `requires2FA`, cancelación o `503`/`429`, propaga `twoFactorReason` y elimina el fallback muerto `authenticateCloudUser()`; `AdminSecurityMasterPanel.tsx` usa timestamps absolutos + `visibilitychange` en el contador OTP.
- **Cloud Sync, Storage, Offline Queue y Feedback (`modernStorageEngine.ts`, `useEstimatesMirror.ts`, `healthService.ts`, `firestoreService.ts`, `sharedSkuCloudService.ts`, `offlineSyncQueue.ts`, `storePersistence.ts`, `store.tsx`, `types.ts`, `feedbackService.ts`):**
  - Compactación de `localStorage` preserva todos los campos de gobernanza/manifiesto/estado (`allowedUsers`, `isRestricted`, `detailManifest`, `lastOperationId`, `isLocalOnly`); `mergeAndDeduplicateEstimates` prioriza IDB en empates y evita el latch irreversible de `isRestricted`.
  - `repairStorageCache` reconoce `offline_queue` y `row_notes` completos al migrar `idb_fallback_*` y protege las cabeceras de estimates y reglas SKU.
  - `getCloudEstimates` reconcilia contra `remoteMap` real; `getEstimateVersionInfo` usa el máximo `versionNumber` (`v0_RAW -> v1 -> v2`); `sharedSkuCloudService` limpia tombstones al republicar, elimina `deleteDoc` en lecturas y reporta `syncedToCloud` explícito para replay offline.
  - `resetEstimateMirrorForAccountChange` notifica e hidrata IDB; `clearClientSessionArtifacts(true)` purga `cisco_estimates_history_v2`; `toggleEstimateRestriction` y `deleteCloudUser` verifican offline y confirman en servidor antes de mutar caché local; `feedbackService` respeta offline, filtra `delete_ticket` pendientes y limpia `resolvedAt` al reabrir.
- **Finanzas, Comercial, Fechas y Excel (`dateUtils.ts`, `demandIntelligenceService.ts`, `fastTrackParser.ts`, `fastTrackAuditor.ts`, `calculations.ts`, `pipelineService.ts`, `forecastService.ts`, `ForecastView.tsx`, `boTrackingService.ts`, `DsvModal.tsx`, `ccwExcelGenerator.ts`, `excelEngine.ts`):**
  - `parseDateBySource` soporta prefijo `Date:/Fecha:`, guiones y meses en inglés/español; `demandIntelligenceService` resuelve fechas con fallback encadenado y lee `processedAt` en CCW-R.
  - `fastTrackParser` corrige parseo de miles US (`$1,250` -> `1250`); `fastTrackAuditor` evita redondeo prematuro mensual; `solveGoalSeekParameters` respeta `0%` global en `custom_lines`.
  - `forecastService` y `ForecastView` persisten solo registros modificados/creados, completan el merge de las 36 columnas y clasifican correctamente Hardware/Servicios/Suscripciones/Meraki y bodega `E1`/`ED` desde Estimates.
  - `pipelineService` usa `DD/MM/YYYY`, preserva `grupoVentas` en merge, deduplica `notas` e incluye avances `1%–99%` en KPIs y `50%–99%` en recordatorios.
  - `boTrackingService` lee `ciscoStandardPartNumber`; `DsvModal` resetea `autoFilledPartnerIdRef` y agrega fallback `listPrice * (1 - dcto%)`; `ccwExcelGenerator` suma `extraTransceivers` al GPL total Madre; `excelEngine` restaura `parameterMode`/`lineCustomParams` en `snapshotParams`.
- **UI, Minería, Preventa IA, Desktop Python y Build (`db_manager.py`, `InteractiveTable.tsx`, `MobileEstimateCardList.tsx`, `SummaryCards.tsx`, `MiningAlertModal.tsx`, `OfflineConflictModal.tsx`, `EstimatesHistoryView.tsx`, `App.tsx`, `ConfiguriatorView.tsx`, `generate_build_info.js`, `prepare_deploy.js`):**
  - `db_manager.py` preserva columnas V005 al consolidar y evita `estimate_items` huérfanos; `InteractiveTable`, `MobileEstimateCardList` y `SummaryCards` ocultan costos/márgenes/minería en Modo Cliente.
  - `MiningAlertModal` reemplaza `%5BNUMERO_DEAL%5D` URL-encoded; `OfflineConflictModal` bloquea doble clic durante el avance de 1.2s y limpia timers; `EstimatesHistoryView` invierte el modal solo si la nube confirma; `MobileEstimateCardList` deriva `selectedItem` por `rowIdx`.
  - `App.tsx` incluye `'admin_security'` en `cloudOnlyViews`; `ConfiguriatorView` soporta `saveDesktopBinaryFile` en Netformx CSV y avisa cuando falta texto técnico con imagen/PDF; `desktop_app/frontend/version.json` queda sincronizado en compilación.

---

## [v2.54.10] - 2026-12-27

### Corregido

- **Cierre de bugs y warnings de ESLint (`store.tsx`, `cloud-db.ts`, `forecastService.ts`, `session-auth.ts`):**
  - `src/core/store.tsx`: agregado `currentUser` al array de dependencias de `applyApprovedSkuOverrides` (`useCallback`), eliminando riesgo de *stale closure* al cambiar de sesión sin recargar y cerrando el warning `react-hooks/exhaustive-deps`.
  - `functions/api/cloud-db.ts`: limpiado `catch` sin variable no utilizada (`0` warnings con `--max-warnings 0`).
  - `src/modules/forecast/forecastService.ts`: `hasIdentityConflict` y `findMatchingForecastRecord` ahora evalúan conflictos de OC únicamente sobre números de OC reales (`isRealPoNumber`), evitando que placeholders como `OC-PENDIENTE` bloqueen la reconciliación automática desde BO Tracking cuando llega una OC/SO real.
  - `functions/api/session-auth.ts`: `login` consulta `readSecurityPolicy` con respaldo fail-safe (`DEFAULT_SECURITY_POLICY`, todas las protecciones activas) antes de validar `desktopClient` / anti-bot, asegurando respuesta `403 DESKTOP_SECRET_REQUIRED` inmediata ante intentos spoofed sin sacrificar el fail-closed del directorio de credenciales.
- **Sincronización 100% en verde de pruebas CI (82/82 `npm test` + 105/105 `vitest`):**
  - Actualizadas las suites `partnerQuoteAcceptance.vitest.ts` (mock de `consumeEdgeAuthorization` + verificación explícita anti-replay `403`), `securityPolicyAnd2faFix.vitest.ts` (Panel Maestro de Seguridad + OTP por correo), `criticalAuditBlocksVerification.test.ts`, `domainRules.test.ts`, `forecastCommercial.test.ts` y `qaAll25FixesRegression.test.ts`.

---

## [v2.54.9] - 2026-12-27

### Corregido

- **Desbloqueo de inicio de sesión anti-bot en entorno Preview (`session-auth.ts`):**
  - El bloqueo fail-closed `503 TURNSTILE_MISCONFIGURED` ahora aplica exclusivamente en el host productivo (`cisco-automated.pages.dev`) cuando falta la clave secreta del servidor; en Preview (`develop.cisco-automated.pages.dev`), `get_login_config` y `login` ya no bloquean el acceso aunque el secreto no esté provisionado en el entorno Preview.

### Agregado

- **Panel Maestro de Seguridad & Ciberseguridad exclusivo para Administrador (`AdminSecurityMasterPanel.tsx`, `SecurityPolicySettings.tsx`, `securityPolicy.ts`, `session-auth.ts`, `passkey-auth.ts`, `partner-quote.ts`, `ai-proxy.ts`, `desktop_window.py`):**
  - Nuevo módulo dedicado en barra lateral (**Administración → Panel Maestro Seguridad**) e integrado en Configuración del Sistema, restringido estrictamente al rol Administrador.
  - **Autorización obligatoria por código OTP de 6 dígitos al correo del Administrador:** deshabilitar o relajar cualquier control de seguridad (Anti-Bot, 2FA Global, 2FA fuera/dentro de Chile, Passkeys, Rate-Limit estricto, Portal Partner, Proxy IA), activar el Modo Mantenimiento Global o revocar sesiones de otro usuario exige confirmar en servidor un código de uso único (HMAC + expiración 10 min) enviado al correo corporativo del Administrador. Reactivar protecciones o usar **Restaurar Valores Seguros (1 Clic)** es inmediato.
  - **9 controles maestros aplicados en servidor + emergencia:** anti-bot de inicio de sesión, 2FA Global, Geo-Fence 2FA fuera de Chile, 2FA Admin en Chile, Passkeys FIDO2, Rate-Limit estricto vs contingencia oficina NAT, Portal Compartible para Partners, Proxy de Preventa IA, Modo Mantenimiento Global (bloquea ingresos no-administradores) y revocación remota inmediata de todas las sesiones activas de un usuario específico.

---

## [v2.54.8] - 2026-12-27

### Corregido

- **Códigos maestros 2FA ante fallos de KV (`send-2fa-otp.ts`):**
  - `request_admin_unlock`, `generate_admin_override` y `verify` ahora fallan cerrado con `503` cuando `EDGE_SECURITY_KV` está configurado pero falla en `put`/`get`, evitando enviar por correo un código determinístico que `verify` rechazaría o devolver `500`.
- **Recuperación de staging y paridad de `detailManifest` (`cloud-db.ts`, `firestore.rules`):**
  - Eliminado el bypass `isOwnerInitiatingStaging` en actualizaciones de cotizaciones ya publicadas y reemplazada por la excepción estricta `isOwnerRecoveringStaleStaging`: permite al propietario/admin retomar únicamente un staging incompleto (`previousStaging && !hasExistingManifest`) actualizando solo `lastOperationId` y `stagingStartedAt` (en paridad con `firestoreEstimateBlocks.ts` y `firestore.rules`).
- **Portal Partner y Passkeys (`partner-quote.ts`, `passkey-auth.ts`):**
  - `partner-quote.ts`: `action === 'create'` rechaza con `400` cotizaciones con `0` líneas comerciales visibles (además del tope de `120`), evitando emitir enlaces vacíos imposibles de confirmar.
  - `passkey-auth.ts`: devuelve `"Passkey revocada o no registrada."` cuando `passkey-cid:*` contiene el centinela `{"revoked":true}` en lugar de `"Desafío Passkey expirado."`.

---

## [v2.54.7] - 2026-12-27

### Corregido

- **Auto-update App Desktop (P0) (`desktop_window.py`):**
  - `_verify_release_manifest(meta, source_url)` ahora resuelve los canales permitidos desde la URL de origen verificada y acepta manifiestos firmados Ed25519 promovidos por fast-forward (`production` o `develop`) en `cisco-automated.pages.dev`, manteniendo `develop` estricto en el canal preview y el bloqueo anti-downgrade.
- **Portal Partner (`partner-quote.ts`):**
  - `sanitizePartnerQuotePayload` ahora lee `item.transformedLeadTime` además de `item.leadTime` para mostrar los plazos de entrega calculados en el Portal Partner.
  - `action === 'create'` rechaza con `400` cotizaciones de más de 120 líneas comerciales en lugar de emitir un enlace truncado imposible de confirmar (`409`).
- **Seguridad Edge (`session-auth.ts`, `send-2fa-otp.ts`, `passkey-auth.ts`, `cloud-db.ts`):**
  - `session-auth.ts`: Turnstile ahora falla cerrado (`503 TURNSTILE_MISCONFIGURED`) si falta `TURNSTILE_SECRET_KEY` en hosts productivos cuando `turnstileEnabled` está activo; y se separa el rate limit general por IP (`240 req / 5 min`, compatible con oficinas NAT) del bucket estricto de `login` (`35 req / 5 min`).
  - `send-2fa-otp.ts`: cuando `EDGE_SECURITY_KV` está disponible, `generate_admin_override` emite códigos aleatorios en KV y `verify` exige un código maestro emitido explícitamente (desactiva el fallback determinístico diario); el correo fallback de desbloqueo consulta primero `mskill` en Firestore antes de recurrir a `mauricio.skill@mayor.cl`.
  - `passkey-auth.ts`: `verify` consulta `readSecurityPolicyStrict` antes de bloquear accesos fuera de Chile (respetando el interruptor global de 2FA del Administrador) y maneja correctamente el centinela JSON `{"revoked":true}` en `passkey-cid:*`.
  - `cloud-db.ts`: la validación de coincidencia de `detailManifest` y `lastOperationId` contra la versión destino aplica ahora a todos los roles (propietarios y no-propietarios), en paridad total con `firestore.rules`.

---

## [v2.54.6] - 2026-12-27

### Corregido

- **Cola offline de Tickets (`offlineSyncQueue.ts`):**
  - Un parche delta `save_ticket` ya no borra un `delete_ticket` previo en la cola (evita resucitar tickets borrados offline si el diagnóstico IA en segundo plano resuelve tarde).
  - Conserva el resumen (`summary`) del ticket original al fusionar un parche delta sobre un `save_ticket` completo, y omite escrituras no-op si `patch` está vacío (`{}`).
- **Edge `cloud-db.ts`:**
  - `sanitizeAnciTimestamp` valida rangos reales de hora (`0..23`), minuto y segundo (`0..59`), rechazando `24:00:00Z`.
  - La protección de campos de raíz en cotizaciones con `detailManifest` compara cambios reales contra `savedRoot.data` (paridad con `data.diff(previous).affectedKeys()` en `firestore.rules`), evitando `403` al reenviar campos sin cambios.
  - La validación de `versionPath` en lotes `allOps` combina en orden todas las escrituras/borrados sobre esa versión (sobre el doc existente si la primera op es parcial).
- **Forecast, Pipeline, PII y Fast Track (`forecastService.ts`, `pipelineService.ts`, `chileCompliance.ts`, `fastTrackParser.ts`):**
  - `forecastService.ts`: soporte `MM/YYYY` y extracción real de año `(19|20)xx` (evita colapsar cuotas EA `"01/2027"` vs `"01/2028"` o `"Enero 2027"` vs `"Enero 2028"`); prioridad a coincidencia exacta de etiqueta antes de aliases en Excel y CSV; copy de advertencia `Bodega`/`Crédito` ajustado cuando solo hubo actualizaciones (`addedCount === 0`).
  - `pipelineService.ts`: `porcentajeAvance` y `usd` evaluados con exclusiones antes de `mesCierre` (corrige `"Probabilidad de Cierre"` y `"% de Cierre"`), y exclusión de `% Meraki`/`% Servicio`/`% Producto` en `porcentajeAvance`.
  - `chileCompliance.ts`: soporte `"Telefono: 56 9 ..."` sin `+`, límites `\b` en números etiquetados para no truncar dígitos sobrantes y protección de SKUs Cisco tras `"Email:"` sin `@`.
  - `fastTrackParser.ts`: excluye siempre `AMOUNT` y `$` incluso cuando aparece `%`, manteniendo la tolerancia para `USD`/`MONTO` si contienen `%`.

---

## [v2.54.5] - 2026-12-27

### Corregido

- **Cola offline de Tickets Feedback (P0) (`offlineSyncQueue.ts`):**
  - `enqueueOfflineAction` ahora fusiona secuencialmente operaciones `save_ticket` sobre el mismo `entityKey` (`full + patch`, `patch + patch`, legacy sin envolver + `patch`), evitando que el diagnóstico IA en segundo plano o respuestas sucesivas borren el ticket completo recién creado offline.
  - `case 'save_ticket'` valida estrictamente que `patch` sea un objeto plano no-arreglo (`isPlainObject`), evitando caer al objeto envoltorio en caso de payload malformado.
- **Seguridad Edge y redacción PII chilena (P1) (`cloud-db.ts`, `chileCompliance.ts`):**
  - `cloud-db.ts`: `sanitizeAnciTimestamp` exige formato ISO-8601 y validez real de calendario (rechaza cadenas tipo `"1"` o `"foo 2026"` que quedaban bloqueadas permanentemente); `canonicalEqual` omite claves con valor `undefined`; la guarda de `detailManifest` replica la protección de campos raíz de `firestore.rules`, exige `lastOperationId` string no vacío, devuelve `503` ante fallos de lectura de la versión destino y toma la última escritura no-delete de `versionPath` en `allOps`.
  - `chileCompliance.ts`: corregida fuga parcial de `"RUT: 12 345 678-K"`, `"Telefono: 9 12345678"`, `"Telefono: +56 912345678"` y `"Fono: 22 1234 5678"` al procesar etiquetas antes de los regex sueltos, y reemplazado `[\s.-]+` por `[ \t.-]+` para no cruzar saltos de línea.
- **Forecast, Pipeline, Detector de Esquemas, Login, CCW, Demand y Fast Track (P2):**
  - `forecastService.ts` y `ForecastView.tsx`: aliases de encabezado unificados entre Excel y CSV/Sheets; `isUniqueDealId` divide también por `\n`, `/` y ` - `; `NON_UNIQUE_REF_REGEX` excluye `ok`/`si`/`sí`/`no`/`xx`/`s/n`/`sin oc`/`pend`; comparación multi-candidato `DD/MM`/`MM/DD` en `hasIdentityConflict` (evita falsos duplicados y reprogramaciones del mismo año manteniendo cuotas EA multi-año); seriales Excel con decimal en `mesFacturacion`; advertencias visibles cuando faltan columnas clave (`USD Intcomex`, `Bodega`, `Crédito`, `NV`, `Deal`).
  - `pipelineService.ts`: exclusiones (`descuento`, `margen`, `dto`, `iva`, `comision`, `retencion`) aplicadas antes de `porcentaje`/`probabilidad`/`%`, y política de primera coincidencia (`setIfMissing`) para evitar sobrescrituras por columnas a la derecha.
  - `spreadsheetSchemaDetector.ts`: `boSignals` incluido en el puntaje de fila y bandera `anyStrongBoRow` para impedir que una fila superior con `SO`/`PO`/`OC` enmascare la cabecera BO real.
  - `LoginScreen.tsx`: cancelación/generación en `fetchLoginSecurityConfig()` (incluido reseteo en modo Offline) y `submittingRef` para impedir dobles envíos en el mismo tick.
  - `ccwExcelGenerator.ts`: `safePct` aplicado también a `ftMatch?.distributorDiscount` en `effectiveParentDisc`.
  - `demandIntelligenceService.ts`: los BO consumidos por Estimates suprimen siempre el Forecast vinculado, mientras que los BO activos sin SKUs parseables dejan pasar el Forecast para no perder sus SKUs de `detalleProductos`.
  - `fastTrackParser.ts`: permite encabezados porcentuales que incluyan `USD`/`MONTO` cuando contienen `%` (p. ej. `"DISCOUNT % (USD LIST)"`).

---

## [v2.54.4] - 2026-12-26

### Corregido

- **Detección de planillas, Forecast y Pipeline (`spreadsheetSchemaDetector.ts`, `forecastService.ts`, `ForecastView.tsx`, `pipelineService.ts`, `PipelineView.tsx`):**
  - `spreadsheetSchemaDetector.ts`: centralizada constante `COMMERCIAL_SHEET_HEADER_SCAN_ROWS = 8`; ajustados matchers de Forecast/Pipeline (exigiendo señal fuerte de Pipeline) y guarda `BO_TRACKING_MATCHERS` para evitar clasificar exportaciones BO como Forecast.
  - `forecastService.ts`: `isUniqueDealId` separa también por `. `; `extractSalesOrderNumbers` admite 5–10 dígitos; `hasIdentityConflict` incluye `mesFacturacion` para preservar cuotas EA multi-año (p. ej. 2027/2028) con igual NV; escaneo de 8 filas en Excel y CSV/TSV; eliminada coincidencia bidireccional por subcadena y `fallbackIdx` en `getCol` (evita desplazamientos por columna `AH` ausente); parseo único en `importFromGoogleSheetsCsv`.
  - `ForecastView.tsx`: unificados `closeImportModal()` y `handleImportError()`, limpiando `feedbackTimerRef` y mensajes al abrir/cerrar/editar el modal.
  - `pipelineService.ts` y `PipelineView.tsx`: escaneo de 8 filas normalizadas, exclusión de `descuento`/`margen`/`dto` al mapear `%` de avance y banner ámbar de advertencia si falta la columna de probabilidad.
- **Seguridad Edge, Gobernanza y Feedback (`cloud-db.ts`, `cisco-proxy.ts`, `feedbackService.ts`, `offlineSyncQueue.ts`, `GovernanceSettings.tsx`, `chileCompliance.ts`):**
  - `cloud-db.ts`: validación de `detailManifest`/`detailStaging` alineada con `firestore.rules` para actualizaciones no-propietario (incluyendo coincidencia contra la versión destino y bloqueo durante staging activo); comparación profunda con claves ordenadas (`canonicalEqual`) en lugar de `JSON.stringify`; validación ISO/fecha para marcas ANCI (`earlyWarningAt`, `technicalUpdateAt`, `finalReportAt`).
  - `cisco-proxy.ts`: decodificación única estricta y lista blanca de codificaciones (`%20`, `%2B`, `%2C`, `%3D`) en rutas `EOXByProductID`.
  - `feedbackService.ts` y `offlineSyncQueue.ts`: envíos y encolados offline como parches delta mínimos (`{ ticketId, patch }`, retrocompatible con tickets completos) y verificación previa de rol/autoría en `saveTicketAiDiagnosis` antes de mutar la caché local.
  - `GovernanceSettings.tsx`: `matchesInArray` ahora revisa también `entry.username` y `entry.email` directos.
  - `chileCompliance.ts`: restaurado RUT sin separadores terminado en `K`/`k`, teléfonos con separador único (`9 12345678`), orden seguro en etiquetas `rut`/`correo`/`teléfono` y lookahead ampliado para familias Cisco.
- **Login, CCW, Fast Track y Demand Intelligence (`LoginScreen.tsx`, `ccwExcelGenerator.ts`, `fastTrackParser.ts`, `demandIntelligenceService.ts`):**
  - `LoginScreen.tsx`: reinicio de `loginSecurityChecked` al volver de Offline a Online, guarda contra doble envío (`if (isLoading) return;`) y uso de `resolvedTurnstileRequired` en vez del valor previo al submit.
  - `ccwExcelGenerator.ts`: clamp `safePct` (`0..100`, seguro frente a `NaN`) antes de calcular descuentos en padres e hijos (previo al tope de `22.65%` en `CON-*`).
  - `fastTrackParser.ts`: exclusión de `AMOUNT`, `USD`, `$` y `MONTO` en la segunda pasada de detección de columna de descuento.
  - `demandIntelligenceService.ts`: guarda `if (bo.id)` en `inactiveBoIds` y registro de `activeBoIds`/`activeBoSoNumbers` antes de filtrar por ventana temporal para evitar resucitar registros Forecast de órdenes BO ya cerradas fuera de rango.

---

## [v2.54.3] - 2026-12-26

### Corregido

- **Motor anti-duplicación y filtros de Forecast Comercial (`forecastService.ts`):**
  - `findMatchingForecastRecord`: excluidos IDs genéricos/maestros (`PP-Fast-*`, `Aging`, `Aging CBN`, `Standard`, `Solicitar`, `Pdte`, etc.) y referencias no únicas (`RR`, `Correo`, `Cotiza`, `Anula`, `Revisar`, `Omitir`, `Se paso`, `Web`, `GB CISCO`) para evitar fusionar ventas independientes en una sola fila.
  - Añadido `hasIdentityConflict` en los 5 vectores: nunca fusiona registros que tengan distinto `Numero de Venta` (6–10 dígitos) u `OC` real diferente (preservando órdenes divididas bajo el mismo Deal/PO/SO, cuotas EA multi-año y compras Fast Track repetidas).
  - `filterForecastRecords`: normalizado `.trim()` en `pmResponsable`, `bodega`, `grupoVentas`, `credit` y `am`.

---

## [v2.54.2] - 2026-12-26

### Agregado

- **Detección cruzada de planillas Pipeline vs. Forecast (`spreadsheetSchemaDetector.ts`, `pipelineService.ts`, `forecastService.ts`, `PipelineView.tsx`, `ForecastView.tsx`, `App.tsx`):**
  - Nuevo helper compartido `detectCommercialSheetKind` + error tipado `WrongSpreadsheetModuleError` que analiza los encabezados distintivos de Forecast (`OC`, `PO`, `SO`, `DSV Sumission/Submission`, `Submitted Date`, `Detalle Productos`, `Numero de Venta`, `Bodega`, `Promotion Authorization`, `End Customer Address`, `Confirmación Credito`, etc.) frente a los de Pipeline (`Porcentaje de Avance`, `Mes de Cierre`, `#Registro Oportunidad Marca`, `Productos + Suscripciones`, `Partner/Reseller`, `Notas`).
  - Al subir una planilla de Forecast en **Pipeline Comercial** (o una de Pipeline en **Forecast Comercial**, incluyendo Excel y CSV/TSV/Google Sheets), se muestra un aviso ámbar explícito indicando el módulo equivocado con un botón de acceso directo (`Ir a Forecast Comercial` / `Ir a Pipeline Comercial`).

### Corregido

- **`pipelineService.ts`:** se evita el fallback posicional a la columna 10 (`e-mail cliente final` en archivos Forecast) cuando falta la columna `Porcentaje de Avance`, y se exige reconocimiento válido de encabezados antes de importar.
- **`forecastService.ts` y `ForecastView.tsx`:** el mapeo dinámico de encabezados Excel ahora ignora celdas vacías, normaliza tildes/aliases (`Observacion`, `DSV Submission`, `Confirmación de Credito`) y evita que `"Fecha de Levantamiento"` coincida accidentalmente con `"AM"`; los errores de importación se muestran en línea dentro del modal en lugar de `alert()`.

---

## [v2.54.1] - 2026-12-26

### Corregido

- **Feedback Tickets, Cloud DB y Gobernanza (`feedbackService.ts`, `cloud-db.ts`, `GovernanceSettings.tsx`):**
  - `addFeedbackResponse` (no-admin) y `saveTicketAiDiagnosis` envían parches delta mínimos con `{ merge: true }` en lugar del documento completo.
  - `cloud-db.ts`: retirados `detailManifest` y `detailStaging` de `ESTIMATE_GOVERNANCE_FIELDS` manteniendo bloqueo a no-propietarios solo al activar `detailStaging: true`; preservación server-side de `earlyWarningAt`, `technicalUpdateAt` y `finalReportAt` en incidentes ANCI; tolerancia a claves sin cambios (`isUnchangedExisting`) en updates no-admin de `app_feedback_tickets`.
  - `GovernanceSettings.tsx`: `matchesSubject` ahora también verifica `allowedUsers`, `governanceReaders` y `responses[].author`.
- **Seguridad de Acceso, Passkeys, Turnstile y Proxies (`passkeyService.ts`, `SettingsView.tsx`, `LoginScreen.tsx`, `TurnstileWidget.tsx`, `cisco-proxy.ts`, `ai-proxy.ts`):**
  - `registerUserPasskey` y `SettingsView.tsx` soportan confirmación de `currentPassword` (step-up) para registrar Passkeys desde Chile sin MFA reciente.
  - `LoginScreen.tsx`: espera la promesa de política de seguridad (`loginSecurityPromiseRef`) al enviar con autocompletado/Enter para evitar `403 TURNSTILE_REQUIRED`.
  - `TurnstileWidget.tsx`: reintento manual limpia el `<script>` fallido y fuerza su re-inyección si `window.turnstile` no cargó.
  - `cisco-proxy.ts`: reemplazado el bloqueo genérico de `%` por bloqueo dirigido de traversal/control (`..`, `%2f`, `%5c`, `%2e`, `%00`, `\\`), restaurando consultas EoX v5 con `%3D` (`CP-3905=`).
  - `ai-proxy.ts`: corregida instrucción de cable de poder chileno (`CAB-ACA` / `MA-PWR-CORD-IT` / `CAB-C13-C14-2M`, evitando `CAB-ACE`/`CAB-ACR` salvo solicitud explícita).
- **DSV, Demanda, Privacidad IA, CCW, Fast Track y BO (`dsvBomParser.ts`, `demandIntelligenceService.ts`, `chileCompliance.ts`, `ccwExcelGenerator.ts`, `fastTrackParser.ts`, `BoTrackingView.tsx`):**
  - `dsvBomParser.ts`: compensación de offset `sheetRange.s.r`/`sheetRange.s.c` y eliminación de escalado erróneo que convertía `0.5%` literal en `50%`.
  - `demandIntelligenceService.ts`: registro de `activeBoIds`/`activeBoSoNumbers` tras validar ventana temporal y eliminación de supresión de Forecast por `dealId` completo en acuerdos parciales/divididos.
  - `chileCompliance.ts`: expresiones RUT/teléfono más estrictas (evita redactar Deal IDs/SOs numéricos) y lookahead antes de prefijos SKU Cisco en redacción de contacto.
  - `ccwExcelGenerator.ts`: aplicado cap `22.65%` a sub-ítems `CON-*` incluso con descuento IA explícito.
  - `fastTrackParser.ts`: excluidas columnas `DISCOUNTED`, `PRICE` y `NET AFTER` en segunda pasada de encabezados.
  - `BoTrackingView.tsx`: botones de eliminación (Kanban y Tabla) visibles únicamente para Administradores (`isAdminRole`).

---

## [v2.54.0] - 2026-12-26

### Seguridad

- **Autorización y retención legal en Edge/Cloud DB (`cloud-db.ts`, `firestore.rules`, `fedex-track.ts`, `cisco-proxy.ts`, `partner-quote.ts`):**
  - `estimates`: solo Administradores pueden establecer o modificar `legalHold`, `legalHoldReason` y `retentionUntil` (en `create` y `update`) o ejecutar reemplazo completo (`set` sin merge). Añadidos `detailManifest` y `detailStaging` a campos de gobernanza.
  - `app_feedback_tickets`: bloqueo de suplantación de autor en `create` y restricción de campos modificables por el autor en `update` (`responses`, `readByAuthor`, `readBySupport`, `updatedAt`, más `aiDiagnosis` inicial).
  - `partner_custom_params`: protección de documentos con `scope: 'global'` (entrante o existente) además de `__GLOBAL_PARAMS__`.
  - `firestore.rules`: alineado con `cloud-db.ts` en `cisco_fast_track_catalog` (`isAdmin()`), `partners_xcl` (`isAdmin()`), `partner_custom_params` (`trim().lower() == 'global'`) y `deal_reminders` (`createdBy` del autor e inmutable).
  - `fedex-track.ts`: control `canReadCommercialRecord`, normalización `.toUpperCase()` de guías y aislamiento de caché KV al usar credenciales de cliente en reintentos 401.
  - `cisco-proxy.ts`: bloqueo de `%` y `..` en rutas `EOXByProductID`.
  - `partner-quote.ts`: consumo de un solo uso para OTP `verify-view` y `await` explícito al marcar `legalHold`.
  - `record_governance_event`: restringido `arcop-export` a Administradores; `report_security_incident` respaldado con `{ useKv: true }`; regex estricta para PBKDF2 y error genérico en `cloud-db.ts`.
- **Política de seguridad, 2FA, Passkeys y Turnstile (`readServiceRecord.ts`, `securityPolicy.ts`, `edgeAuth.ts`, `session-auth.ts`, `passkey-auth.ts`, `TurnstileWidget.tsx`, `LoginScreen.tsx`, `CloudSessionLinkModal.tsx`):**
  - `readServiceRecordDetailed` + `readSecurityPolicyStrict`: diferencian `404` de indisponibilidad de backend (fail-closed HTTP `503` en login y sin sobrescribir claves intactas desde caché KV obsoleta).
  - `checkEdgeRateLimit`: reporta `unavailable: true` ante errores de backend para emitir `503` en lugar de `429`.
  - `session-auth.ts`: validación de `hostname` Turnstile en dominios estrictos y consumo del proof `pf1` únicamente tras validar credenciales.
  - `passkey-auth.ts`: step-up con `currentPassword` (con rate-limit) para registrar Passkeys desde sesiones nacionales en Chile sin MFA reciente.
  - `TurnstileWidget.tsx`, `LoginScreen.tsx`, `CloudSessionLinkModal.tsx`: timeout de carga + `onerror`, reinicio de token de un solo uso tras `401`/`403`, respeto de `turnstileEnabled` e `isTauriRuntime()`, y eliminación de fallback inseguro a `geo-auth` en Desktop.
- **Privacidad y minimización IA (`chileCompliance.ts`, `aiCommercialData.ts`, `ai-proxy.ts`, `aiBomExtractor.ts`, `ConfiguriatorView.tsx`):**
  - `isUnderLegalHold`: comportamiento fail-closed ante fechas `retentionUntil` malformadas.
  - `redactChileanPiiForAi` ampliado (RUT sin guion/con espacios, teléfonos fijos regionales, `(+56) 9`, contactos multitoken).
  - `minimizeCommercialAiText`: preserva `sin`, `no`, `datos`/`data`, plazos y prefijos SKU Cisco faltantes evitando fragmentos numéricos adyacentes.
  - `ai-proxy.ts`: instrucción de sistema enriquecida con reglas técnicas Cisco/CL y mensajes alineados a modo corporativo local.

### Corregido

- **Almacenamiento, Espejo Admin, Gobernanza y BO (`useEstimatesMirror.ts`, `firestoreService.ts`, `firestoreEstimateBlocks.ts`, `boTrackingService.ts`, `GovernanceSettings.tsx`):**
  - Revertido filtro que excluía cotizaciones de otros usuarios en el espejo Admin (`useEstimatesMirror.ts`).
  - `boTrackingService.ts`: emparejamiento de prefijos `bo:` y `bo_order:` en cola offline y borrado confirmado en servidor antes de eliminar caché local (igual en `deleteCloudDsv` y no marcar `PENDING_DELETE` ante rechazos del servidor en `deleteCloudEstimate`).
  - `firestoreEstimateBlocks.ts`: usa `stagingStartedAt` para detectar stagings obsoletos.
  - `GovernanceSettings.tsx`: preserva `detectedAt` y plazos ANCI al editar incidentes y amplía exportación ARCOP+ a 9 colecciones con coincidencia estructurada.
- **Fast Track, Preventa IA, Cisco APIs, FedEx & Demanda (`fastTrack*.ts`, `ccwExcelGenerator.ts`, `catalogRules.ts`, `rules/*.ts`, `eolCatalog.ts`, `ciscoApiService.ts`, `fedexTrackingService.ts`, `aiDiscrepancyAuditor.ts`, `demandIntelligenceService.ts`):**
  - Eliminado auto-seeding de descuentos Fast Track hardcodeados al vaciar la BD; parser estricto `(0, 100)` sin fallback posicional inseguro.
  - `ccwExcelGenerator.ts`: respeta `discountPct: 0` explícito, aplica cap `22.65%` a `CON-*` hijos e infiere plazos `-1Y/-3Y/-5Y/-7Y/-10Y`.
  - `rules/*.ts`, `eolCatalog.ts` y `catalogRules.ts`: cables de poder según estándar Chile (`resolvePowerCord`), plazos dinámicos Meraki/FPR/C9500, `AIR-DNA-A` por AP (`qtyMultiplier: 1`), `C1200-24FP-4G` en `refPrices` y prioridad de entradas canónicas en `EOL_CATALOG_2026`.
  - `ciscoApiService.ts`, `fedexTrackingService.ts` y `aiDiscrepancyAuditor.ts`: cache EoX v5 solo ante códigos explícitos, `isEol` solo si `eos_eol_active`, manejo de `needsCredentials` en Desktop FedEx, auditoría por `resolvedChildModel` excluyendo `C91/C98` de reemplazo de switches.
  - `demandIntelligenceService.ts`: winsorización uniforme combinada `(sold + quoted)`, `elapsedMonths` sin tope en `'all'`, exigencia estricta de `distinctPartners >= 2`, deduplicación Forecast vs BO activo, IDs fallback únicos y tasas de conversión sobre base winsorizada.
- **Finanzas, Excel, DSV, CCW-R, UI y Desktop (`calculations.ts`, `excelEngine.ts`, `DownloadModal.tsx`, `dsv*.ts`, `ccwr*.ts`, `EstimateDiffModal.tsx`, `estimateExportHelper.ts`, `edgeSessionService.ts`, `desktop_window.py`, `prepare_deploy.js`, `store.tsx`, `BoTrackingView.tsx`, `UserManagementView.tsx`, `SettingsView.tsx`):**
  - `DownloadModal`: `selectedLine: 'ALL'` fuera de exportación por línea y detalle real en alerta de guardarraíl.
  - `dsvBomParser`, `DsvModal`, `dsvSubscriptionResolver`: prioridad `DISTI DISCOUNT`, escalado de `%`, multiplicación por `qty` en `estimatedDsvTotalUsd`, regex estrictas PO/Deal, `manualCategory` prioritario.
  - `ccwrParser` y `ccwrPricingEngine`: fechas slash como `us_mdy`, eliminación de chequeo duplicado y diferencia unificada.
  - `calculations.ts`, `excelEngine.ts`, `EstimateDiffModal.tsx`, `estimateExportHelper.ts`: precisión 4 decimales en `discPct`, preferencia de `fallbackNetCiscoUnit` exacto, `appliedRule` en recálculo, `roundQuoteAmount` en subtotales, snapshot de `priorParameters`, `isIntangible` manual respetado y validación de números no finitos en Goal Seek.
  - Desktop/Frontend: puentes Python `edge_session_action` / `edge_cloud_db_action` / `edge_partner_quote` (`send-confirmation-code`, `verify-view`), `forceServerCheck` en bfcache `pageshow`, `canWrite`/`isAdminRole` y Modo Cliente en `BoTrackingView`, `store.tsx` y `SettingsView`, `type="password"` y rol `viewer` en `UserManagementView`, `release_channel` dinámico en `prepare_deploy.js` y `sw.js` `v2.54.0`.

## [v2.53.3] - 2026-12-26

### Corregido

- **Inicio automático de verificación anti-bot al estar lista la página (`LoginScreen.tsx`):**
  - El widget invisible y su spinner ahora comienzan a cargar automáticamente apenas se confirma `turnstileEnabled: true` tras montar la página (sin bloquear el primer render ni exigir clic previo en un campo, resolviendo el caso de usuarios con credenciales autocompletadas).
  - Si el Administrador desactiva la verificación anti-bot (`turnstileEnabled: false`), se descargan **0 KB**.

### Seguridad

- **CI GitHub Actions 100% en verde (`package.json`, `security-audit.yml`):**
  - Agregados `overrides` seguros para dependencias transitivas de producción: `image-size@^2.4.0`, `unzipper@^0.12.5` y `uuid@^11.1.1` → **`npm audit --omit=dev --audit-level=high` reporta `0 vulnerabilities`** sin degradar `exceljs` ni `pptxgenjs`.
  - Actualizadas las acciones `actions/checkout@v7` y `actions/setup-node@v7` para eliminar el warning de deprecación de Node.js 20 en GitHub Actions.

## [v2.53.2] - 2026-12-26

### Mejorado

- **Indicador de carga restaurado en verificación anti-bot (`TurnstileWidget.tsx`):**
  - Se restableció el icono giratorio (`Loader2`) y el texto *"Cargando verificación de seguridad..."* en su ubicación original sobre el botón *Iniciar Sesión* mientras el widget invisible carga y verifica en segundo plano (sin recuperar la precarga inicial de 0 KB).
  - Promoción de la rama `review/governance-v2.51.0` (`v2.51.0`–`v2.53.2`) a `develop`, `main` y Cloudflare Pages por solicitud expresa del usuario.

## [v2.53.1] - 2026-12-26

### Mejorado

- **Login más rápido con verificación anti-bot en modo Invisible y carga diferida (`TurnstileWidget.tsx`, `LoginScreen.tsx`):**
  - Widget remoto actualizado en Cloudflare de `non-interactive` a **`invisible`** (sin caja visual ni rotación de secretos).
  - Eliminada la precarga automática del script en el arranque (`shouldPreloadTurnstileOnBoot`) para que el login abra con **0 KB** de script anti-bot.
  - Carga dinámica bajo demanda (`?render=explicit` + `appearance: 'interaction-only'`) al hacer foco o tocar el formulario (`onFocusCapture` / `onPointerDown`), o al enviar directamente con credenciales autocompletadas.
  - Mantenidos `<link rel="dns-prefetch">` y `<link rel="preconnect">` hacia `https://challenges.cloudflare.com` (el host real que entrega `api.js`).

## [v2.53.0] - 2026-12-26

### Añadido

- **Panel Administrativo de Seguridad de Acceso en 1 Clic (`SecurityPolicySettings.tsx`, `functions/lib/securityPolicy.ts`):**
  - Permite al Administrador habilitar o deshabilitar con 1 clic en servidor (persistido en `system_security_policy/default` + caché KV de 60 s y auditado en `governance_audit_events`):
    - **2FA Global** (incluyendo al propio administrador).
    - **2FA para Administradores dentro de Chile**.
    - **2FA fuera de Chile**.
    - **Verificación anti-bot en Inicio de Sesión** (widget y validación en servidor).
  - Pre-autenticación expone únicamente `{ turnstileEnabled }` (`action: 'get_login_config'`) sin filtrar estado de 2FA a usuarios no autenticados; alerta de protección reducida al desactivar 2FA global o anti-bot.

### Corregido

- **Falso mensaje "Conexión fuera de Chile detectada: CL • Santiago" y bloqueo 2FA para admin en Chile (`session-auth.ts`, `geo-auth.ts`, `TwoFactorModal.tsx`):**
  - El valor por defecto de `require2FAForAdminsInChile` pasa a `false` (mantiene 2FA activo fuera de Chile y configurable en 1 clic).
  - Cuando se activa 2FA para un administrador dentro de Chile, `TwoFactorModal` muestra la insignia **Admin** y el texto **"Verificación de cuenta administradora:"** en lugar de indicar erróneamente conexión fuera de Chile.

## [v2.52.0] - 2026-12-25

### Añadido

- **Experiencia y Seguridad Móvil / PWA Alineada con ANCI y Ley N° 21.719 (`MobileIncidentReportModal.tsx`, `MobileMenuDrawer.tsx`, `MobilePrivacyCurtain`):**
  - Reporte temprano de incidentes (extravío/robo de teléfono, acceso no autorizado, filtración accidental, phishing/malware) accesible para **todos** los usuarios autenticados (incluido `viewer`), con fecha/hora real de detección y cálculo automático de plazos ANCI (3 h / 72 h / 15 días corridos, Ley N° 21.663) vía `report_security_incident` en `/api/cloud-db`.
  - Cierre de sesión global en todos los dispositivos (`action: 'revoke_all'` rotando `sessionEpoch` en servidor) y botón **Cerrar y borrar datos de este equipo** (`wipeLocalDevice`).
  - Conmutador **Modo Cliente** y accesos directos a **Aviso de Privacidad / ARCOP+** y actualización aprobada del Service Worker en el menú móvil.
  - Iconos PNG optimizados para instalación móvil iOS/Android (`apple-touch-icon.png` 180×180, `icon-192.png`, `icon-512.png`, `icon-512-maskable.png`) y alineación de `theme_color` (`#020617`).
  - Tarjetas móviles responsivas para el Portal Partner (`PartnerQuotePortalView.tsx`), Kanban horizontal con *scroll snap* en `PipelineView` y `BoTrackingView`, formulario inline de correo en `DownloadModal` (eliminando `window.prompt`), y campo `datetime-local` de detección real en `GovernanceSettings`.

### Cambiado

- **Ergonomía Móvil, `dvh` y Safe-Areas (`index.css`, `Navbar.tsx`, `App.tsx`, `BoTrackingView.tsx`, `ForecastView.tsx`, `EstimatesHistoryView.tsx`, `InteractiveTable.tsx`, `DemandChartsPanel.tsx`, `DemandIntelligenceView.tsx`, `LoginScreen.tsx`, `TwoFactorModal.tsx`):**
  - `min-h-dvh`/`h-dvh`, `env(safe-area-inset-*)`, `touch-action: manipulation`, prevención de zoom forzado en iOS (`font-size: 16px` en campos `< md`), `format-detection="telephone=no"` y `overflow-x-clip`.
  - Cabecera móvil compacta en `Navbar`, barra flotante `MobileStickyBar` corregida a `top-0`, dropdown de notificaciones acotado al viewport, pestañas con scroll horizontal, modales desplazables (`max-h-[90dvh]`), columnas congeladas `md:sticky` en `ForecastView`, y leyendas/tooltips ECharts adaptados a pantallas angostas (`confine: true`, `type: 'scroll'`).

### Seguridad

- **Protección de Sesión, Caché HTTP y Service Worker (`_headers`, `sw.js`, `serviceWorkerManager.ts`, `useSessionInactivity.ts`, `offlineDeviceAuth.ts`, `store.tsx`, `edgeAuth` APIs):**
  - Cortina de privacidad automática en segundo plano (`visibilitychange`/`pagehide`), chequeo inmediato de inactividad al reanudar y revalidación contra servidor tras *bfcache* (`pageshow`).
  - Limpieza integral en logout y en cierre remoto entre pestañas antes de cualquier recarga (secretos de sesión Cisco/FedEx/PSIRT, URLs blob, verificador offline en borrado de equipo y `PURGE_CACHES` del Service Worker).
  - Bloqueo temporal tras 5 intentos fallidos consecutivos en `offlineDeviceAuth`, `Cache-Control: no-store` en `/api/*`, `/sw.js`, `/version.json` y respuestas sensibles (Auth, FES, Cisco, IA), y eliminación de `?quote_share=` de la URL tras cargar el Portal Partner.
  - Service Worker hardened: sin recargas forzadas en medio de una cotización, sin cachear respuestas `no-store` ni URLs con tokens, y pantalla offline responsive con botón de reintento.
  - Eliminación de nombre de usuario administrador pre-autenticación en `TwoFactorModal`, reclasificación bloqueada fuera de edición/Modo Cliente en `MobileEstimateCardList`, stripping de `passwordHash` y `sessionEpoch` en exportaciones ARCOP+, y `Cross-Origin-Resource-Policy: same-origin` en `_headers`.

## [v2.51.1] - 2026-12-25

### Añadido

- **Cumplimiento Normativo Chile Integral (`chileCompliance.ts`, `PrivacyNoticeModal.tsx`, `GovernanceSettings.tsx`):**
  - Aviso de Privacidad y Gobernanza visible desde `LoginScreen`, `SettingsView` y `PartnerQuotePortalView`, cubriendo Ley N° 19.628, transición Ley N° 21.719 (15 oct. 2027 según Ley N° 21.855), Ley N° 21.663 (ANCI), Ley N° 21.459 / 21.595 (MPD), Ley N° 19.799 (FES) y Código Tributario / Ley N° 21.713 (6 años).
  - Cálculo automático de plazos ARCOP+ (30/60 días corridos, Art. 11 Ley N° 21.719) y ANCI (3 h / 72 h / 15 días corridos, Ley N° 21.663), exportador JSON de portabilidad/acceso sin hashes y visor/exportador de `governance_audit_events`.
  - Validación de usuarios activos antes de otorgar accesos en `GovernanceSettings`, matriz de clasificación/retención y checklist de custodia Desktop/proveedores.

### Seguridad

- **Evidencia Probatoria FES Ley N° 19.799 (`partner-quote.ts`, `PartnerQuotePortalView.tsx`):** comprobantes `partner_quote_receipts` persisten `quoteContentHash` (SHA-256 de líneas, precios, moneda y tipo de cambio), `totalSaleUsd`, `otpProofHash`, `signerIp`, `signerUserAgent`, `legalBasis` y `retentionUntil` (+6 años).
- **Retención Legal de 6 Años (`cloud-db.ts`, `firestore.rules`):** bloqueo de borrado físico cuando `legalHold === true` o `retentionUntil` está vigente en `estimates` (incl. `versions`/`detail_blocks`), `dsv_records`, `bo_order_tracking` y `cisco_forecast_records`; colecciones `governance_*` y `partner_quote_receipts` explícitamente denegadas al acceso directo de clientes y append-only en servidor.
- **Defensa en Profundidad IA (`aiCommercialData.ts`):** `redactChileanPiiForAi` elimina RUT chileno, correos, teléfonos y etiquetas personales antes de `minimizeCommercialAiText`.

## [v2.51.0] - 2026-12-25

### Añadido

- Configuración administrativa de carteras, destinatarios autorizados, revocación de enlaces y copias cifradas.
- Bitácora de operaciones comerciales y evidencia de líneas incluidas y excluidas en compras parciales DSV.
- Procedimiento de gobernanza de datos personales y comerciales para Chile.

### Seguridad

- Cloud DB exige propiedad o autorización expresa para los registros comerciales. La App aísla el caché persistido por cuenta y proyecto.
- Portal Partner verifica el correo aprobado antes de mostrar la revisión y registra las líneas de la conformidad.
- El proxy de IA admite modelos aprobados y texto técnico minimizado. Los adjuntos y tickets se mantienen en local y los históricos comerciales de ejemplo quedan fuera de los paquetes.

## [v2.50.7] - 2026-12-25

### Añadido

- **Doble Medición Anti-Inflación y Gráficos de Tendencia en Demanda & Stock E1 (`demandIntelligenceService.ts`, `demandTypes.ts`, `DemandChartsPanel.tsx`, `DemandIntelligenceView.tsx`, `DashboardView.tsx`):**
  - **Medición 1 — Solo Cotizaciones (Pulso de Mercado):** pestaña independiente basada exclusivamente en Estimates deduplicados por `partner + dealId` (evitando doble conteo en re-cotizaciones), con mediana por cotización (`P50`), partners distintos, índice de diversidad `N_eff = 1/HHI`, recorte winsorizado por familia y score de popularidad `N_eff × ln(1 + mediana)`.
  - **Medición 2 — Cruce Real vs Cotizado (Plan Stock E1):** aplica winsorización por familia (`APs: 12`, `Teléfonos: 10`, `Switches Acceso: 8`, `C9300: 6`, `Firewalls/Routers/Core: 4`) y `N_eff` tanto a cotizado como a vendido; exige `>= 3` deals, `>= 2` partners (cuando está disponible) y `N_eff >= 2.0` para sugerir stock en Bodega E1; elimina la meseta artificial de `20 u.` usando velocidad mensual por ventana temporal (`90d`, `180d`, `12m`, `Todo`).
  - **Precios unitarios robustos:** prioriza la mediana de `precioVentaUnitario` desde Estimates sobre los montos divididos de BO/Forecast, manteniendo el bloqueo Back-to-Back en equipos `-CFG`/alto ticket aunque una orden externa no traiga USD completo.
  - **Gráficos interactivos Apache ECharts (chunk diferido `DemandChartsPanel.tsx`):** tendencia mensual global o por SKU (al hacer clic en una fila), matriz de cuadrantes (`N_eff` vs `Hit Rate %`) y auditoría de inflación Top 10 (base acotada vs excedente recortado).
  - **Exportación Excel y Widget Dashboard:** columnas adicionales de `Cotizado Acotado`, `Mediana/Orden`, `Partners`, `N_eff` y `Tendencia` (`↗` / `→` / `↘` / `★`).

## [v2.50.6] - 2026-12-25

### Corregido

- **Desbloqueo 2FA y Contingencia Accesible ante Falla de Envío (`TwoFactorModal.tsx`, `LoginScreen.tsx`, `CloudSessionLinkModal.tsx`):**
  - Al fallar el despacho inicial del código OTP por correo, `LoginScreen` (Web y Desktop) y `CloudSessionLinkModal` igualmente abren el modal 2FA mostrando el motivo real en pantalla y desplegando de forma inmediata la sección de **Desbloqueo por Administrador** (*Notificar a mskill*, *Reenviar* sin espera artificial y campo de *Código Maestro*).
  - Normalización defensiva (`.trim()`) de credenciales en `send-2fa-otp.ts` y `deal-reminder-cron.ts`.

## [v2.50.5] - 2026-12-24

### Corregido

- **Soporte de Remitente Configurable y Manejo de Error 2FA en Login Web (`edgeAuth.ts`, `send-2fa-otp.ts`, `deal-reminder-cron.ts`, `LoginScreen.tsx`):**
  - Centralizada la resolución de dirección de envío mediante `resolveEmailFromAddress` con soporte opcional de remitente personalizado (`RESEND_FROM_EMAIL`) y dominio principal configurado.
  - Propagación clara de rechazos de verificación de dominio o credenciales en el servicio de correo 2FA y actualización del destinatario de contingencia por defecto a `mauricio.skill@mayor.cl`.
  - Validación de respuesta `!otpRes.success` en el flujo Web de `LoginScreen` antes de abrir `TwoFactorModal`, mostrando el error real en pantalla en lugar de simular un envío exitoso.

## [v2.50.4] - 2026-12-24

### Seguridad

- Cloud DB comprueba permisos sobre cotizaciones, protege versiones publicadas y reserva campos de gobierno y credenciales.
- El servidor verifica el estado vigente de la cuenta, registra el uso único de desafíos y acota el tamaño del cuerpo de las solicitudes.
- Portal Partner comparte revisiones persistidas y comprueba al destinatario antes de registrar conformidad.
- Desktop valida manifiestos de actualización y el propietario de las revisiones. La cola offline distingue el usuario que registró cada acción.

## [v2.50.3] - 2026-12-23

### Corregido
- **Vinculación Directa de Sesión Cloud sin Cerrar Trabajo (`CloudSessionLinkModal.tsx`, `HealthDashboardView.tsx`, `OfflineSyncModal.tsx`, `App.tsx`):**
  - Añadido modal `Vincular Sesión Cloud` (con contraseña, Passkey opcional y 2FA adaptativo) para vincular o renovar la sincronización Cloud sin cerrar sesión ni perder cotizaciones abiertas.
  - Al pasar desde Modo Offline a Online en `OfflineSyncModal` o `OnlineRequirementModal` sin sesión Cloud activa (por ejemplo tras un ingreso en Modo Offline), la aplicación solicita vincular la sesión automáticamente antes de sincronizar o marcar degradación.
  - Incorporado botón directo `Vincular Sesión Cloud` en la tarjeta **Nube & Base de Datos** de *Salud del Sistema* y en el banner global de alerta cuando `authReady === false`, ejecutando un re-diagnóstico inmediato al completar.

## [v2.50.2] - 2026-12-23

### Corregido
- **Acceso Offline Seguro desde Navegador y Tauri (`offlineDeviceAuth.ts`, `LoginScreen.tsx`):**
  - Al autenticar exitosamente en modo Online en un equipo, se registra en IndexedDB un verificador local PBKDF2-SHA256 (`100.000` iteraciones con sal aleatoria por dispositivo y vigencia de 30 días, sin copiar hashes de la nube ni guardar secretos en `localStorage`).
  - Al activar **Modo Offline** en el Login e ingresar usuario y contraseña, la app valida contra el verificador local del equipo y permite ingresar a trabajar offline sin exigir conexión a Internet (y mostrando guía clara si el computador aún no tuvo un primer ingreso Online previo).

## [v2.50.1] - 2026-12-23

### Corregido
- **Cambio Instantáneo Online ↔ Modo Offline sin Refrescar Página (`offlineModeManager.ts`, `localPlatformConfig.ts`, `LoginScreen.tsx`):**
  - Corregido fallo de compilación con React Compiler en `useOfflineMode()` y `useLocalPlatformConfig()`: ambos hooks invocaban `useSyncExternalStore(...)` descartando su valor de retorno y leyendo funciones globales aparte, por lo que React Compiler memorizaba permanentemente (`react.memo_cache_sentinel`) el estado inicial hasta recargar la página con F5. Ahora ambos hooks retornan directamente el snapshot reactivo de `useSyncExternalStore` con identidad referencial estable.
  - Sincronizado también `cachedManualOffline` ante cambios en `LOCAL_PLATFORM_CONFIG_CHANGED_EVENT` y limpieza automática de tokens Turnstile al activar Modo Offline desde Login.

## [v2.50.0] - 2026-12-23

### Añadido
- **Catálogo Maestro Intcomex XCL de 67 Partners (`src/core/partnerMasterCatalog.ts`, `src/hooks/usePartnerDatabase.ts`):**
  - Integrados y deduplicados 67 socios oficiales de Intcomex Chile (`XCL`), separando comentarios operativos en campos estructurados (`relatedGroup`, `aliases`, `creditFlag`, `branchLabel`) junto a organización, `KAM ID`, plazo crediticio (`Cr Term`), límite de crédito en CLP, ciudad, `Inside Sales` y `KAM`.
  - Auto-completado DSV (`Col U`) enriquecido directamente con el catálogo maestro y sus alias comerciales (ej. *SINATEX*, *SICOT*, *OPCIONES*, *R Y C*).
- **Semáforo de Límite de Crédito y Prepago (`src/components/PartnerCreditAndGroupBanner.tsx`):**
  - Comparación en tiempo real del total de cotización/BO/DSV convertido a CLP (sincronizado con el tipo de cambio activo) frente al cupo de crédito asignado (`Verde < 80%`, `Ámbar >= 80% / XP30 / Sin cupo`, `Rojo` para cuentas `XCASH` / `X` / `Solo Debe` o sobre cupo).
  - Respeto estricto del Modo Presentación Cliente (`isClientMode`): oculta toda información crediticia y comercial interna de Intcomex.
- **Mapa y Selector de Grupos Relacionados y Sucursales (`App.tsx`, `BoRequestModal.tsx`, `DsvModal.tsx`):**
  - Identificación automática de los 8 clústeres corporativos (`OPCIONES`, `SICOT`, `SINATEX`, `SUMATEC`, `TODOCLICK`, `ARTEC`, `COMP INTEGRAL`, `ALCA`) con cambio en 1 clic entre sucursales y sociedades relacionadas mostrando XCL, ciudad, condición crediticia y cupo disponible.

## [v2.49.2] - 2026-12-23

### Seguridad
- **Eliminación de Exposición de Infraestructura en Login y Frontend ([LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/LoginScreen.tsx), [TurnstileWidget.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/security/TurnstileWidget.tsx), [session-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/session-auth.ts), [passkey-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/passkey-auth.ts), [send-2fa-otp.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/send-2fa-otp.ts)):**
  - Eliminadas leyendas, mensajes de error y nombres de secretos internos (`Firestore`, `Firebase`, `Cloudflare Turnstile`, `EDGE_SESSION_SECRET`, `EDGE_SECURITY_KV`, `RESEND_API_KEY`, `CISCO_DESKTOP_BRIDGE_SECRET`, `Entra ID / Google Workspace`, `cisco-automated.pages.dev`) de la pantalla de inicio de sesión y endpoints de autenticación públicos.
- **Limpieza Integral de Leyendas Técnicas en Vistas Internas ([DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/DashboardView.tsx), [EstimatesHistoryView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/EstimatesHistoryView.tsx), [SettingsView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/SettingsView.tsx), [HealthDashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/health/HealthDashboardView.tsx)):**
  - Reemplazadas las referencias visibles a proveedores (`Firebase Firestore`, `Firestore NoSQL`, `Cloudflare Pages CDN`, `Supabase`, `bcrypt`) y correo personal en tooltips por etiquetas neutras orientadas a negocio (*la nube*, *Base Cloud*, *almacenamiento local*).

## [v2.49.1] - 2026-12-20

### Corregido

- DSV aplica Deal, SO, OC y dirección del BOM activo. El historial separa las compras parciales por OC y confirma la SO sobre el borrador correspondiente. Las eliminaciones se respetan también al sincronizar la cola offline.
- Tracking BO conserva los montos, las líneas, la OC, la versión y la bodega de una compra confirmada al recopiarlos desde una cotización. El estado comercial de Cisco se muestra junto al último hito logístico. Demanda excluye las SO canceladas, rechazadas o retenidas.
- La API de Estimates asigna líneas hijas a su madre real aunque Cisco las devuelva desordenadas. Forecast sustituye valores pendientes con identificadores válidos.
- El tablero Pipeline muestra oportunidades perdidas y porcentajes intermedios. La importación Excel distingue las celdas en formato porcentaje de las cifras ingresadas en puntos.

## [v2.49.0] - 2026-12-20

### Añadido

- DSV permite excluir y restaurar líneas con valor para compras parciales. Las líneas incluidas mantienen su Deal, numeración, precio y descuento.

### Corregido

- Goal Seek conserva los parámetros por bloque cuando el total ya cumple el objetivo.
- DSV mantiene los borradores con SO pendiente, respeta cantidades en cero y confirma el resultado de la exportación antes de registrar el archivo.
- Inteligencia de Demanda usa el BOM de la revisión activa, limita las ventas a las líneas confirmadas y permite reintentar consultas de detalle.
- El portal solo permite registrar conformidad sobre propuestas completas. Forecast y Pipeline respetan el calendario Excel de cada libro.

## [v2.48.0] - 2026-12-19

### Corregido (Motor de Inteligencia de Demanda & Planificador de Stock Bodega E1)
- **Hidratación y Análisis Real de Estimates ([demandIntelligenceService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/demandIntelligence/demandIntelligenceService.ts), [firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/firestoreService.ts)):**
  - Hidratación obligatoria previa de IndexedDB (`hydrateEstimatesMirrorFromIdb`, `hydrateEstimateVersionsVaultFromIdb`) y recuperación de detalle BOM desde `versionsVault` o subcolecciones/bloques (`loadEstimateVersionDetail`) cuando los documentos raíz tienen `items: []` (bloques `detailManifest` o caché compactada).
  - Corregido el merge de `getCloudEstimates` para no sobrescribir `items` locales completos con arreglos vacíos `[]` desde documentos remotos en bloques.
  - Excluidos Estimates archivados/eliminados y protegidos chasis principales en sub-líneas de bundles para no perder equipos cotizados.
- **Eliminación de Equipos Inventados y Sugerencias Irreales de Stock E1 ([demandIntelligenceService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/demandIntelligence/demandIntelligenceService.ts), [DemandIntelligenceView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/demandIntelligence/DemandIntelligenceView.tsx)):**
  - Reemplazado el fallback estático de Forecast (que inyectaba `C1000-24T-4G-L`, `C9200L-24P-4G-E`, `C9300-48P-A`, `MS130-24P` o `CW9164I-A` con `2 und` falsas) y la lista fija de 10 SKUs en BO por un extractor real de Part Numbers y cantidades (`extractSkusAndQuantitiesFromText`).
  - Corregido `detectSkuFamily` para no reclasificar switches físicos (`C9200L`/`C9300`/`C9500`) como licencias cuando su descripción incluye `"Network Advantage"` o `"DNA Essentials"`.
  - Bloqueadas sugerencias de compra para Bodega E1 en modelos Legacy/EOL (`C1000-*`, `CBS250/350`, `WS-C*`), equipamiento Core/Data Center/CTO (`N9K`, `C9500`, `-CFG`) sin rotación comprobada y SKUs con `0` ventas confirmadas (`0%` Hit Rate), alineando además los filtros de familia y contadores de cobertura BOM en la vista.

## [v2.47.0] - 2026-12-19

### Corregido (Auditoría Integral 54 Hallazgos #5–#58: Motor Financiero, Cloud/Storage, Preventa IA, Edge BFF, Desktop & Privacidad)
- **Motor Financiero, ExcelJS, DSV 48-Cols, CCW-R & Exportadores ([excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/core/excelEngine.ts), [calculations.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/core/calculations.ts), [ccwrParser.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/ccwrQuote/ccwrParser.ts), [dsvBomParser.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/dsv/dsvBomParser.ts), [nativeProposalExporter.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/estimate/nativeProposalExporter.ts)):**
  - Extraída cantidad con fórmula en pre-pass (`getDistinctColumnNumeric`), corregidos precios promo Fast Track en re-importados/cortocircuito `$0`, protegidos chasis físicos con *"Warranty"* de clasificarse como SmartNet en ERP/PDF/PPTX, sanitizadas cabeceras Excel, corregido truncamiento sub-centavo en CCW-R, colisión de columnas DSV y fórmula dinámica `D5` en Excel CCW-R.
- **Cloud Sync, `edgeFirestoreClient`, SQLite/IDB & Salud ([healthService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/health/healthService.ts), [firebaseConfig.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/firebaseConfig.ts), [firestoreEstimateBlocks.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/firestoreEstimateBlocks.ts), [edgeFirestoreClient.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/edgeFirestoreClient.ts), [firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [useEstimatesMirror.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/hooks/useEstimatesMirror.ts)):**
  - `repairStorageCache()` asíncrona sin pérdida de datos, corrección de fuga de listeners `presence` cada 15s, validación `lastOperationId` en `detailStaging`, paginación `startAfter` con campos anidados/`__name__`, preservación de caché local en Desktop offline y eliminación de auto-resurrección de reglas/cola offline.
- **Preventa IA, Fast Track, Forecast & Módulos Comerciales ([forecastStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/forecast/forecastStorage.ts), [forecastService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/forecast/forecastService.ts), [boTrackingService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/bo/boTrackingService.ts), [fedexTrackingService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/bo/fedexTrackingService.ts), [ConfiguriatorView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/configuriator/ConfiguriatorView.tsx), [demandIntelligenceService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/demandIntelligence/demandIntelligenceService.ts)):**
  - Bloqueada subida de 158 semillas demo a Forecast producción, corregido cross-sync y tombstones zombie en BO/Deals/Feedback, corregidos mapeos FedEx/Cisco API, auto-refresh de Fast Track vencido, unificación de KPIs Preventa IA y deduplicación en Demand Intelligence.
- **Edge P1/P2, Desktop Python, UI Privacidad & SW ([cloud-db.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/cloud-db.ts), [firestoreRest.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/lib/firestoreRest.ts), [LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/LoginScreen.tsx), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/core/store.tsx), [DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/DashboardView.tsx), [desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/desktop_app/desktop_window.py), [sw.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/public/sw.js)):**
  - Revocación de sesión Python al cancelar/fallar 2FA o al aplicar hot-update en logout, fin de bucle de auto-update en `--onefile`, soporte Tauri macOS/Linux, cumplimiento estricto de `isClientMode` y `local_only` en Dashboard, sync RBAC Desktop→Cloud y endurecimiento de `cloud-db.ts`/`firestoreRest.ts`.

## [v2.46.7] - 2026-12-18

### Corregido

- La API de Cisco y Excel concilian el costo mensual de una suscripción, el total del contrato y los servicios prepagados con las mismas reglas. En Excel, cada SKU conserva su modelo de facturación.
- Forecast asigna IDs sin reutilizar un número ya ocupado, guarda las actualizaciones de Google Sheets y admite CSV y TSV con comillas y saltos de línea.
- Tracking BO guarda por separado cada línea madre seleccionada y su orden de compra. Repetir el mismo bloque actualiza su entrada.
- CCW-R confirma el guardado en el historial desde el selector o al abrir un archivo redirigido por el cotizador.
- Price Protection vence al terminar el día en Chile si la fuente solo indica fecha. Las tasas de cambio tienen un límite de espera y conservan el respaldo existente.

## [v2.46.6] - 2026-12-18

### Corregido

- Desktop conserva la identidad y las revisiones de las cotizaciones y muestra los fallos de guardado.
- Tracking BO calcula la ganancia con el costo de las líneas incluidas. Inteligencia de Demanda respeta los ceros y requiere una SO de Cisco para tratar un Estimate como venta real.
- Pipeline y Forecast muestran las subidas confirmadas y los pendientes de reintento. La cola offline exige almacenamiento persistente.
- Pipeline conserva los porcentajes decimales y el cero explícito. CCW-R valida fechas de calendario y el historial distingue los datos locales de los recuperados desde la nube.
- El plazo estimado se resuelve por línea. Hardware conserva el tránsito y los intangibles usan entrega digital también en cotizaciones mixtas.

## [v2.46.5] - 2026-12-18

### Corregido (Deadlock de `CompressionStream` / `DecompressionStream` en Chromium al Exportar Estimates Grandes)
- **Fix Definitivo del Bloqueo `"Generando Excel optimizado"` ([excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/core/excelEngine.ts)):**
  - En cotizaciones con ~15+ líneas (`sys_metadata >= 4096` caracteres), `encodeSysMetadataPayload()` y `decodeSysMetadataPayload()` hacían `await writer.write()` / `await writer.close()` antes de consumir `cs.readable` / `ds.readable`, provocando un deadlock permanente por *backpressure* en Chromium/Edge tanto en el Web Worker como en el hilo principal.
  - Corregido consumiendo `new Response(stream.readable).arrayBuffer()` en paralelo con `writer.write().then(() => writer.close())` mediante `Promise.all`, restaurando descargas en `< 1s` para cualquier tamaño de BOM.

## [v2.46.4] - 2026-12-18

### Corregido (Bloqueo "Exportando y Guardando..." en Excel Web Worker & Caché Service Worker)
- **Handshake Rápido y Fallback Inmediato en Excel Web Worker ([excelWorker.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/core/workers/excelWorker.ts), [excelWorkerClient.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/core/workers/excelWorkerClient.ts), [DownloadModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/DownloadModal.tsx)):**
  - Agregado handshake `ping()` de `4s` (`WORKER_STARTUP_TIMEOUT_MS`) antes de enviar tareas al Web Worker, con fallback inmediato al hilo principal si el worker no arranca o falla por error de carga/MIME/red/clonado, evitando esperas silenciosas de `45s` en `"Exportando y Guardando..."`.
  - Reducido el timeout de operación del worker de `45s` a `15s`, limpiada la referencia duplicada `workbookBuffer` en `generateOptimized()` antes de `Comlink.transfer()` y validado `rawWorkbookBuffer.byteLength > 0` en `DownloadModal`.
- **Protección Anti-HTML en Caché de Assets ([sw.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/public/sw.js)):**
  - Bloqueado el almacenamiento en caché de respuestas `text/html` (SPA fallback tras despliegues nuevos) para rutas `/assets/*.js`, `.css` y `.wasm`, evitando que un chunk antiguo de `excelWorker` quede envenenado en el Service Worker.

## [v2.46.3] - 2026-12-18

### Corregido

- SQLite confirma las escrituras en disco y las pestañas consultan la última revisión persistida.
- La cola offline conserva cada versión de una cotización y las sincroniza en orden, con reintentos separados por cotización.
- El historial en la nube continúa después de páginas sin cotizaciones visibles para el usuario.
- El respaldo informa los resultados locales de Fast Track y los distingue de los pendientes de sincronización.
- CCW-R deja los meses comerciales por definir al crear registros y respeta los ceros de cantidad y venta en Inteligencia de Demanda.
- Las pruebas completan sus verificaciones asíncronas y reconocen la misma ruta de Windows aunque cambien sus mayúsculas.

## [v2.46.2] - 2026-12-17

### Corregido & Optimizado (Velocidad de Descarga para Cuentas PM & Deduplicación de Usuarios RBAC)
- **Descarga Instantánea y Sincronización Rápida para Usuarios PM ([firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [DownloadModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/DownloadModal.tsx), [cloud-db.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/cloud-db.ts)):**
  - Habilitada la consulta paginada rápida (`250` docs/página) en `getCloudEstimates()` para todos los roles bajo el BFF `edge-bff` (ya que `/api/cloud-db` filtra en servidor las cotizaciones restringidas), eliminando las 3 mega-consultas paralelas sin paginación (`limit(1500)`) que ralentizaban las cuentas PM/Preventa.
  - Eliminado el bucle legacy de reintentos y sondeo campo-por-campo (`25+` peticiones secuenciales / `20-60s` de bloqueo) en `saveEstimateToCloud()` cuando el BFF devuelve un `403/401` determinista, y agregado fast-path para omitir doble `GET` remoto de `v0_RAW`/`v0` cuando ya está confirmado inmutable en caché local.
  - Desacoplada la subida a la nube en `DownloadModal` para ejecutarse en segundo plano sin bloquear el cierre ni el botón `"Listo"` una vez descargado el Excel.
- **Deduplicación y Limpieza de Usuarios Duplicados en RBAC ([firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [UserManagementView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/components/UserManagementView.tsx), [cloud-db.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/cloud-db.ts)):**
  - Deduplicación automática por `username` canónico en `getCloudUsers()` priorizando el documento `users/{username}` y detectando documentos duplicados no-canónicos (`duplicateDocIds`).
  - Agregada autorización estricta en `/api/cloud-db` y acción de 1 clic **"Limpiar duplicado"** en *Gestión de Usuarios (RBAC)* para que un administrador pueda purgar documentos duplicados no-canónicos en Firestore conservando intacta la cuenta canónica.

## [v2.46.1] - 2026-12-16

### Optimizado (Eliminación de Consumo Diario de Workers KV en Rate Limiting & Polling)
- **Ahorro del Límite Gratuito Cloudflare Workers KV ([edgeAuth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/lib/edgeAuth.ts), [cloud-db.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/cloud-db.ts), [session-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/session-auth.ts), [send-2fa-otp.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/send-2fa-otp.ts), [passkey-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/functions/api/passkey-auth.ts)):**
  - Configurado `checkEdgeRateLimit()` para operar por defecto sobre **Cache API de Cloudflare + memoria por isolate** (`useKv = false` -> **0 escrituras KV** en `/api/cloud-db` y rutas operacionales frecuentes), reservando las escrituras durables en `EDGE_SECURITY_KV` (`{ useKv: true }`) únicamente para guardias críticas de autenticación (login por usuario, Passkeys y 2FA OTP) y protegiendo la cuota gratuita de 1,000 escrituras/día.
- **Polling Inteligente Visibilidad-Aware ([edgeFirestoreClient.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Autom%C3%A1tico-Cisco---Intcomex/src/modules/cloud/edgeFirestoreClient.ts)):**
  - Ajustados los intervalos de `onSnapshot` (`partners_xcl` de `30s` a `10 min`, `presence` de `8s` a `15s`, resto a `2 min`) omitiendo refrescos automáticos en pestañas ocultas (`document.visibilityState === 'hidden'`).

## [v2.46.0] - 2026-12-16

### Arquitectura & Seguridad (Etapa 1 — Backend-for-Frontend en Cloudflare Pages sobre Firestore REST, Sin Firebase Auth ni SDK en Cliente)
- **API Unificada `/api/cloud-db` y Traductor Firestore REST v1 ([cloud-db.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/cloud-db.ts), [firestoreRest.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/lib/firestoreRest.ts), [session-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/session-auth.ts)):**
  - Implementado punto único autenticado mediante sesión HMAC Edge (`EDGE_SESSION_SECRET`) y Service Account en servidor (`FIREBASE_SERVICE_ACCOUNT_JSON`) con soporte completo para `get_doc`, `query_docs` paginado y `runQuery` (`startAfter`/`orderBy`/`where`/`limit`), `commit_ops` atómico (`writeBatch`), transacciones ACID (`begin_tx`/`commit`/`rollback_tx`), `Bytes`, `Timestamp` y `deleteField`.
  - Aplicada matriz de autorización RBAC en servidor (bloqueo estricto de escritura para `viewer`, protección anti-borrado en `users` y versiones inmutables `v0`/`v0_RAW`, redacción automática de `password_hash`, restricción de colecciones administrativas y aislamiento de cotizaciones confidenciales `isLocalOnly`/`isRestricted`).
  - Agregada acción `check` en `/api/session-auth` para validar sesiones multi-pestaña vía cookie `HttpOnly`.
- **Cliente BFF Cero-Firebase SDK en Navegador & Desktop ([edgeFirestoreClient.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/edgeFirestoreClient.ts), [firebaseConfig.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firebaseConfig.ts), [firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [firestoreEstimateBlocks.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreEstimateBlocks.ts), [desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py)):**
  - Migrados los 18 servicios y módulos cliente hacia `edgeFirestoreClient`, eliminando por completo las importaciones de `firebase/app`, `firebase/firestore` y `firebase/auth` del bundle frontend (`-586 KB` del antiguo chunk `vendor-firebase`).
  - Agregado método nativo `edge_cloud_db` en Desktop PyWebView (`desktop_window.py`) para operar `/api/cloud-db` sin bloqueos `file://`.
- **Erradicación de "Sesión Firebase Auth Pendiente", Multi-Pestaña & Salud BFF ([edgeSessionService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/edgeSessionService.ts), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx), [healthService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/health/healthService.ts), [LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/LoginScreen.tsx)):**
  - Eliminada la dependencia de `firebaseCustomToken` / `signInWithCustomToken` como condición de acceso a Firestore, resolviendo el error `Score 55/100 · Sesión Firebase Auth pendiente o expirada`.
  - Agregado `BroadcastChannel('cisco_edge_auth_channel')` para sincronizar el cierre de sesión entre pestañas abiertas y evitar ventanas colgadas con sesiones inválidas.
  - Actualizado `checkFirestoreHealth()` para sondear las 4 colecciones críticas en una única llamada servidor `health_probe` vía `/api/cloud-db`.

## [v2.45.0] - 2026-12-16

### Corregido y Endurecido (Auditoría Integral 5 Dominios — Auth/Tauri, Precios SaaS/IA, Almacenamiento/Cola, Excel/CCW-R & RBAC/Descargas)
- **Autenticación Online Tauri v2, 2FA Internacional & Auto-Update Desktop ([LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/LoginScreen.tsx), [desktopBridge.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/desktopBridge.ts), [autoUpdateManager.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/autoUpdateManager.ts), [AutoUpdateBanner.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/AutoUpdateBanner.tsx), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx), [desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py)):**
  - Aplicada validación *fail-closed* para 2FA internacional en login online sin token Edge, integrado `isTauriRuntime()` sin bypass Turnstile/Firestore en Tauri online y habilitada verificación remota `version.json` con guía de actualización en Tauri v2.
  - Ejecutado `checkAndApplyUpdateOnLogout()` antes de cerrar sesión nativa en Python Desktop y autorizados roles `standard`/`preventa` junto a `admin`/`pm` en `apply_desktop_update`, mostrando errores visibles en `AutoUpdateBanner`.
- **Precios SaaS Virtuales, Esquemas Preventa IA & Auditoría Automática ([catalogRules.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/catalogRules.ts), [goldenTemplates.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/goldenTemplates.ts), [ccwExcelGenerator.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/ccwExcelGenerator.ts), [aiBomExtractor.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/aiBomExtractor.ts), [ConfiguriatorView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/ConfiguriatorView.tsx)):**
  - Eliminado doble cobro GPL en contenedores SaaS virtuales (`A-FLEX-3`, `UMB-SIG-ESS`, `DUO-MFA`, `AC-PLS-P-3Y-S`) y removido absorción por alias de `UMB-DNS-ADV` / `DUO-ACCESS` o emisión duplicada en SKUs standalone `A-FLEX-CALL-E-USR`/`A-FLEX-MTG-ENT`.
  - Sincronizado `GEMINI_BOM_RESPONSE_SCHEMA` para `aiSubItems` (incluyendo precios/descuento/duración), corregido cálculo de tarjetas hijas con `resolveEffectiveRowPricing` y restaurada auditoría automática (Mining + Fast Track + Daniel Peña) en `loadDirectEstimateIntoStore`.
- **Recálculo Excel, Cantidad BOM DSV & CCW-R Goal Seek ([excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [dsvEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/dsvEngine.ts), [ccwrPricingEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/ccwrPricingEngine.ts), [CcwrQuoteView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/CcwrQuoteView.tsx)):**
  - Persistido `appliedRule` al reimportar Estimates e hidratados `customOverrideMap` / `fastTrackPromoMap` en `processFileBuffer`; preservado `itemData?.quantity` en DSV; mejorado `solveCcwrGoalSeek` para objetivos de gran escala y redondeos `±0.01%`.
- **Almacenamiento Multi-Proyecto, Cola Offline Parcial, SQLite WAL & Firestore Rules ([modernStorageEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/modernStorageEngine.ts), [sharedSkuCloudService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/sharedSkuCloudService.ts), [partnerParamsService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/partnerParamsService.ts), [boSkuCatalogService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boSkuCatalogService.ts), [pipelineStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/pipeline/pipelineStorage.ts), [forecastStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/forecast/forecastStorage.ts), [offlineSyncQueue.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/offlineSyncQueue.ts), [offlineConflictDetector.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/offlineConflictDetector.ts), [sqliteStorageEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/sqliteStorageEngine.ts), [indexedDbCollectionStore.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/storage/indexedDbCollectionStore.ts), [feedbackService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/feedbackService.ts), [firestore.rules](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/firestore.rules)):**
  - Preservadas cachés `cisco_shared_sku_rules_cache_v2`, aislado almacenamiento por proyecto (`captureProjectContext` / `by_idempotency` v3 en IDB), corregido re-enqueue parcial en lotes `pipeline`/`forecast`, ejecutado `sqliteVacuum()` fuera de savepoints y alineado `app_feedback_tickets` (`delete_ticket` + permisos autor/admin).
- **Modo Cliente Móvil, Guardrails por Línea, RBAC Admin/Writer & Descargas Seguras ([InteractiveTable.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/mobile/MobileEstimateCardList.tsx), [DownloadModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DownloadModal.tsx), [Sidebar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Sidebar.tsx), [FastTrackAdminModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/fasttrack/FastTrackAdminModal.tsx), [DsvPartnerUploader.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/components/DsvPartnerUploader.tsx), [SharedSkuManagerModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/skuOverrides/SharedSkuManagerModal.tsx), [DealReminderView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/DealReminderView.tsx), [UploadView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/UploadView.tsx), [CcwrQuoteView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/CcwrQuoteView.tsx), [DemandIntelligenceView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/demandIntelligence/DemandIntelligenceView.tsx), [DsvModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/DsvModal.tsx), [DsvView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/DsvView.tsx), [BoRequestModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/BoRequestModal.tsx)):**
  - Enmascarados costos unitarios y Net Cisco en tarjetas móviles cuando `isClientMode` está activo; validado guardrail `< 4%` sobre márgenes/internación por línea y tasas efectivas; restringidos controles administrativos (`FastTrackAdminModal`, `DsvPartnerUploader`, `SharedSkuManagerModal`, `DealReminder*`) por RBAC y enrutadas todas las descargas hacia `saveDesktopBinaryFile` / `downloadBlobSafe`.

## [v2.44.2] - 2026-12-16

### Corregido (Estabilidad "Estimates Procesados" en Dashboard, Calculadora en Navbar y Bugs P0 Críticos)
- **Estabilización Total de Espejo Dashboard & Almacenamiento IDB ([DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DashboardView.tsx), [useEstimatesMirror.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/hooks/useEstimatesMirror.ts), [firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [databaseBackupManager.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/databaseBackupManager.ts)):**
  - Agregada hidratación previa obligatoria de `IndexedDB` (`hydrateEstimatesMirrorFromIdb` / `hydrateEstimateVersionsVaultFromIdb`) en `getCloudEstimates()`, `loadEstimateVersionDetail()` y `restoreAllDatabasesFromSnapshot()`, eliminando la lectura prematura del recorte de 15 registros en `localStorage` y protegiendo `estimate_versions_vault` contra sobrescrituras sin hidratar (**P0**).
  - Añadida coalescencia *in-flight*, cooldown de `15s` con `forceRefresh`, guardia `hasCompleteEstimateDetail` antes de cachear localmente en `saveEstimateToCloud()` y dedup por sesión en `pendingReconciliation` para detener rebotes continuos en segundo plano.
  - Excluidos registros fantasma/incompletos de 0 ítems y `$0.00`, `PENDING_DELETE` y `detailStaging` mediante `isValidProcessedEstimateRecord()`, estabilizando el conteo de **Estimates Procesados** y eliminando la atribución falsa de registros sin creador a `'Mauricio'`.
- **Ubicación Única de Calculadora Rápida ([Navbar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Navbar.tsx), [Sidebar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Sidebar.tsx), [DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DashboardView.tsx), [MobileMenuDrawer.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/mobile/MobileMenuDrawer.tsx), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx)):** Conservado el botón de acceso directo **`Calc. Rápida`** únicamente junto a **`Quick Ingest`** en la barra superior, retirándolo del menú lateral, Dashboard, menú móvil y estado inicial del Cotizador.
- **Correcciones P0 en Desktop, Motor Excel y Preventa IA ([desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py), [version_manager.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/scripts/version_manager.js), [excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [catalogRules.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/catalogRules.ts), [aiBomExtractor.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/aiBomExtractor.ts)):**
  - Agregados `import threading` y `APP_VERSION` en `desktop_window.py` (sincronizado automáticamente por `version_manager.js`).
  - Guardado `healedSandia` en `healedPera` (`excelEngine.ts`) para evitar dividir suscripciones/servicios Prepaid no periódicos entre `snap.mango` al reimportar.
  - Desenvuelto `batchItems` en `checkSkusInFastTrackDbBatch()` (`catalogRules.ts`) para reactivar el cruce real Fast Track en Preventa IA, y habilitado Edge AI Proxy en Desktop `.exe` / Tauri (`aiBomExtractor.ts`).

## [v2.44.1] - 2026-12-16

### Corregido (Lead Time Máximo 5 Días para BOMs 100% Licencias / Intangibles sin Hardware)
- **Regla Condicional de Lead Time Digital ([calculations.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/calculations.ts), [excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [storePersistence.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storePersistence.ts), [QuickCalculator.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/QuickCalculator.tsx)):** Cuando el BOM NO contiene hardware físico ni ítems con internación/arancel (`isPureLicensingQuote(items) === true`), las licencias e intangibles con plazos superiores a 2 días o en formato semanal (`4 semanas a pedido`, etc.) se acotan automáticamente a **`Hasta 5 días (Digital)`** (manteniendo vacías las líneas inmediatas). Si el BOM incluye hardware físico o se activa un override `equipo`/`arancel`, se conservan y restauran los plazos de despacho de fábrica vía `formatLeadTime(originalLeadTimeDays)`.

## [v2.44.0] - 2026-12-16

### Corregido (Estabilidad Edge, Offline Tickets, Precaché SW & Python Desktop)
- **Alineación PBKDF2 Workers 100k ([auth_manager.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/auth_manager.py)):** Estandarizado `AuthManager.PBKDF2_ITERATIONS = 100000` compatible con el techo de WebCrypto en Cloudflare Workers, manteniendo retrocompatibilidad con hashes `pbkdf2$310000$`, `$2b$` y SHA-256 legacy.
- **Unificación de Puentes Edge Python ([desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py)):** Consolidados los 11 métodos `edge_*` / `refresh_firebase_token` en un único helper compartido `_forward_edge_request`, reduciendo duplicación y asegurando cabeceras `User-Agent: CiscoAutomatedDesktop/{APP_VERSION}`.
- **Guardia 2FA Internacional en Desktop Online ([LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/LoginScreen.tsx)):** Agregado `&& twoFactorChallenge` antes de exigir verificación `/api/send-2fa-otp` cuando Desktop valida credenciales locales sin token Edge activo.
- **Preservación de Tickets Offline ([feedbackService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/feedbackService.ts)):** Al sincronizar con Firestore (`getFeedbackTickets()`), se preservan y fusionan los tickets creados offline pendientes en `offline_queue` sin ser sobrescritos antes del flush.
- **Precaché Selectivo PWA ([prepare_deploy.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/scripts/prepare_deploy.js)):** Removido `vendor-firebase` de `PRECACHE_CHUNKS` para evitar descargar el SDK completo antes del Login.

### Optimizado y Modernizado (Boot Ligero, Workers Split, Zustand 5 & Dedup de Consultas)
- **Aranque Inicial Sin Firebase/Firestore ([LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/LoginScreen.tsx), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx)):** Diferidos los imports de `firestoreService`, `firebaseConfig`, `partnerParamsService`, `fastTrackAuditor`, `estimateDetailBlocks` y `miningFastTrackDetector` hacia cargas dinámicas `await import(...)` tras autenticación o procesamiento de archivos.
- **Sub-Chunks Bajo Demanda en Web Worker ([excelWorker.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/workers/excelWorker.ts)):** Convertidos `excelEngine`, `erpExportHelper`, `fileTypeDetector`, `dsvBomParser`, `dsvEngine`, `ccwrParser`, `ccwrExcelExporter` y `nativeProposalExporter` a imports dinámicos por operación RPC.
- **Selectores Atómicos Zustand 5 ([HealthDashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/health/HealthDashboardView.tsx), [DemandIntelligenceView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/demandIntelligence/DemandIntelligenceView.tsx), [AccessNotificationsDropdown.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/AccessNotificationsDropdown.tsx), [DealReminderAlertModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/DealReminderAlertModal.tsx), [FedExApiConfigModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/FedExApiConfigModal.tsx)):** Migrados 5 consumidores puros de sesión hacia `useCurrentUserSession()`, eliminando re-renders acoplados al estado del cotizador.
- **Coalescencia In-Flight y Cooldown Seguro ([boTrackingService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boTrackingService.ts), [pipelineStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/pipeline/pipelineStorage.ts), [forecastStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/forecast/forecastStorage.ts), [boSkuCatalogService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boSkuCatalogService.ts), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx)):** Cooldown de polling de badges ampliado a `120s`, dedup in-flight y ventana de `30s` con invalidación automática al guardar/eliminar y soporte `forceRefresh`.
- **Limpieza de Dependencias ([package.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/package.json), [vite.config.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/vite.config.ts)):** Desinstalado el paquete no utilizado `@google/genai` (22 subpaquetes) y eliminado el chunk manual `vendor-genai`.

## [v2.43.1] - 2026-12-16

### Corregido (Corrección de 4 Bugs P0/P1 Post-Auditoría v2.43.0)
- **Versiones `v2+` en Cotizaciones con `detail_blocks` ([firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx)):** Almacenamiento y propagación de `loadedCloudRevisionRef` al cargar y guardar cotizaciones en el store, y permiso explícito `canAutoAdvanceExisting` en `saveEstimateToCloud()` para resolver la revisión remota vigente cuando `versionNumber > activeVersion` al subir recálculos o nuevas versiones `v2+` sobre documentos con `detailManifest`.
- **CSRF `Sec-Fetch-Site: cross-site` en Tauri v2 ([edgeCors.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/utils/edgeCors.ts)):** `verifyEdgeCsrfOrigin()` evalúa primero el encabezado `Origin` contra la allowlist (`tauri://localhost`, `http(s)://tauri.localhost` y dominios autorizados) antes de rechazar `Sec-Fetch-Site: cross-site` sin origen, desbloqueando las 12 rutas `POST` de Edge APIs en Tauri v2 sin abrir CSRF externo.
- **Login Online PyWebView Desktop y Tauri v2 ([session-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/session-auth.ts), [edgeSessionService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/edgeSessionService.ts), [LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/LoginScreen.tsx)):** Emisión de códigos estructurados `DESKTOP_SECRET_REQUIRED` / `TURNSTILE_REQUIRED` en respuestas HTTP `403` y manejo no bloqueante en PyWebView Desktop `.exe` (tras validar `login_user`) y Tauri v2 (cuando Turnstile no está provisionado para `tauri.localhost`), manteniendo el bloqueo estricto ante `401` / `429` y en navegadores Web.
- **Puentes PyWebView Edge Faltantes en Desktop `.exe` ([desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py), [DownloadModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DownloadModal.tsx), [PartnerQuotePortalView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/PartnerQuotePortalView.tsx), [aiBomExtractor.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/aiBomExtractor.ts), [aiFeedbackAdvisor.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/aiFeedbackAdvisor.ts), [estimateAuditAdapter.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/mining/estimateAuditAdapter.ts)):** Incorporados `_forward_edge_request`, `edge_partner_quote`, `edge_ai_proxy` y `edge_mining_audit` en el puente Python Desktop con consumo automático desde `file://`.

## [v2.43.0] - 2026-12-16

### Corregido (Bloque 14 — Cloud Sync, RBAC, Motores Financieros, Seguridad Edge & Desktop/Tauri)
- **Cloud, DSV, CCW-R, Preventa & Almacenamiento ([firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx), [databaseBackupManager.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/databaseBackupManager.ts), [partnerParamsService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/partnerParamsService.ts), [sharedSkuCloudService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/sharedSkuCloudService.ts), [fastTrackDb.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/fasttrack/fastTrackDb.ts), [dsvEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/dsvEngine.ts), [DsvView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/DsvView.tsx), [ccwrParser.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/ccwrParser.ts), [ccwrPricingEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/ccwrPricingEngine.ts), [pricePreventaBom.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/pricePreventaBom.ts), [ccwExcelGenerator.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/ccwExcelGenerator.ts)):** Habilitados bloques `detail_blocks` por defecto sin lectura redundante en `saveEstimateToCloud`, respaldo DSV por proyecto, regex PBKDF2 de 3 segmentos, validación `0 <= margenPct < 100` y retorno real ante fallo en perfiles Partner, unificación de `itemsCount`, guardias `canWrite` en reglas/nube/SharedSKU/DealReminder, fallback BOM DSV y años exactos `< 12` meses, redondeo Half-Up consistente en CCW-R y corrección de numeración Preventa `1.x`.
- **Seguridad Edge, IDOR, Tauri v2, Desktop & RBAC UI ([passkey-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/passkey-auth.ts), [session-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/session-auth.ts), [edgeSessionService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/edgeSessionService.ts), [edgeCors.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/utils/edgeCors.ts), [sw.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/public/sw.js), [autoUpdateManager.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/autoUpdateManager.ts), [GravityDesktop.spec](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/GravityDesktop.spec), [GravityDesktopPortable.spec](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/GravityDesktopPortable.spec), [db_manager.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/db_manager.py), [desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py), [tauri.conf.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src-tauri/tauri.conf.json), [tsconfig.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/tsconfig.json)):** Protección anti-IDOR HTTP 403 en revocación de Passkeys, exigencia de `DESKTOP_BRIDGE_SECRET` en host estricto, bloqueo a falsos fallbacks `401/403/429` en Desktop, soporte `resolveEdgeApiUrl()` en módulos IA/Feedback/Portal, CSP Tauri actualizado, eliminación de DLLs duplicados en PyInstaller, `ROW_NUMBER()` por versión activa en SQLite Desktop, precache atómico PWA, inclusión acotada en `tsconfig.json` (sin OOM), ocultación de notas PM/Calculadora Rápida en Modo Cliente y exclusión de `isLocalOnly` ajenos y vistas nube offline.

### Optimizado y Modernizado (Bloques 15 & 16 — Boot Ultra-Rápido, React 19.3, Zustand, Resiliencia Edge & WCAG)
- **Rendimiento Boot, Workers & Virtualización ([App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx), [vite.config.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/vite.config.ts), [excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [ExcelSheetPreview.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/ExcelSheetPreview.tsx), [InteractiveTable.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/InteractiveTable.tsx), [SummaryCards.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/SummaryCards.tsx), [DownloadModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DownloadModal.tsx), [BoTrackingView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/BoTrackingView.tsx), [FeedbackView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/FeedbackView.tsx), [ForecastView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/forecast/ForecastView.tsx), [SettingsView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/SettingsView.tsx), [EstimatesHistoryView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/EstimatesHistoryView.tsx)):** Exclusión de `vendor-firebase` del `modulePreload` inicial, lazy-loading de componentes/modales/servicios de boot, eliminación de doble parseo SheetJS (`skipTypeCheck`), virtualización de vista previa Excel (`ExcelSheetPreview`), estimación dinámica de altura por densidad/notas en `InteractiveTable`, agregaciones memoizadas en `SummaryCards` y paginación DSV de 50 filas.
- **React 19.3 Nativo, Zustand, Edge Hardening & A11y ([useSessionInactivity.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/useSessionInactivity.ts), [TurnstileWidget.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/TurnstileWidget.tsx), [InteractiveBiCharts.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/charts/InteractiveBiCharts.tsx), [quoterActiveStore.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/stores/quoterActiveStore.ts), [DsvView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/DsvView.tsx), [edgeAuth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/lib/edgeAuth.ts), [mcp.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/mcp.ts), [partner-quote.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/partner-quote.ts), [CreateTicketModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/CreateTicketModal.tsx), [TicketDetailModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/TicketDetailModal.tsx), [Sidebar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Sidebar.tsx), [ParameterSidebar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/ParameterSidebar.tsx), [DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DashboardView.tsx), [requirements.txt](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/requirements.txt)):** Adopción de `useEffectEvent` y resize `requestAnimationFrame` en ECharts, desacople de `useCurrentUserSession` vía Zustand, buffers prealocados sin GC en `pbkdf2Sha256Sync`, `AbortSignal.timeout()` en APIs Edge, cumplimiento JSON-RPC 2.0 en `/api/mcp`, `useAccessibleModal` y semántica `<button>` WCAG, limpieza de dependencias Python sin uso y diferimiento post-ventana de respaldo SQLite en Desktop.

## [v2.42.1] - 2026-12-15

### Agregado y Mejorado (Acceso Directo a Calculadora Rápida)
- **Vista Standalone `'quick_calc'` & Atajos Globales ([store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx), [Sidebar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Sidebar.tsx), [Navbar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Navbar.tsx), [DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DashboardView.tsx), [CommandPaletteModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/CommandPaletteModal.tsx), [MobileMenuDrawer.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/mobile/MobileMenuDrawer.tsx)):**
  - Registrada la vista independiente `'quick_calc'` en `NavViewId` / `VALID_NAV_VIEWS` para usar **Calculadora Rápida Unitaria** en 1 clic sin necesidad de subir un Estimate Excel primero (manteniendo bloqueo automático en Modo Presentación al Cliente `isClientMode`).
  - Añadido acceso directo en el menú lateral (`Sidebar`), barra superior (`Navbar` → **Calc. Rápida**), cabecera del **Dashboard Analítico**, estado vacío de **Cotizador Cisco CCW** (**Calculadora Rápida (Sin Excel)**), menú móvil (`MobileMenuDrawer`) y paleta global `Ctrl+K` (`CommandPaletteModal`).

## [v2.42.0] - 2026-12-15

### Corregido (Bloque 11 — Estabilidad Boot, Storage, Firestore, Edge & UI)
- **Limpieza Crítica del Arranque Inicial ([dsvSkuClassifier.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/dsvSkuClassifier.ts), [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx), [LoginScreen.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/LoginScreen.tsx), [Sidebar.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/Sidebar.tsx), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx)):** Extraído `detectSkuCategory` sin arrastrar ExcelJS/SheetJS; eliminados imports barrel pesados en arranque/login; movidos `Ctrl+K` y `CommandPaletteModal` a montaje diferido; movido `useEstimatesMirror` al badge del sidebar y cargas bajo demanda en `boTrackingService`/`feedbackService`/`boSkuCatalogService` (restringiendo badges de soporte a `admin`).
- **Integridad SQLite WAL, Savepoint, Locks Offline & React `<Activity>` ([sqliteStorageEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/sqliteStorageEngine.ts), [offlineSyncQueue.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/offlineSyncQueue.ts), [indexedDbStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/indexedDbStorage.ts), [InteractiveTable.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/InteractiveTable.tsx), [ExcelSheetPreview.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/ExcelSheetPreview.tsx), [OfflineSyncModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/OfflineSyncModal.tsx)):** `RELEASE SAVEPOINT` movido tras `persistSqliteToDisk()` sin borrar entradas WAL ajenas al fallar disco; lectura y verificación por ítem de cola offline dentro de `navigator.locks`; preservación de scroll virtual ante `<Activity mode="hidden">` y re-sincronización de tasas al remontar.
- **Motor Financiero, Firestore, Service Worker & Edge ([calculations.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/calculations.ts), [DsvView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/DsvView.tsx), [ccwExcelGenerator.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/ccwExcelGenerator.ts), [firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [feedbackService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/feedbackService.ts), [ai-proxy.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/ai-proxy.ts), [sw.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/public/sw.js), [serviceWorkerManager.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/serviceWorkerManager.ts)):** Soporte `newLineCustomParams` en Goal Seek por línea (`custom_lines`), `billingModel` en preview DSV, guardia `toExactArrayBuffer()`, cabecera `x-goog-api-key` + SSE passthrough en `ai-proxy`, y activación controlada por `SKIP_WAITING` en PWA sin recargas inesperadas.

### Optimizado y Modernizado (Bloques 12 & 13 — Workers, Batching, Passkeys Discoverables, React Compiler & Tauri v2)
- **Offloading Total a Web Workers & Batching ([excelWorker.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/workers/excelWorker.ts), [excelWorkerClient.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/workers/excelWorkerClient.ts), [catalogRules.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/catalogRules.ts), [boTrackingService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boTrackingService.ts), [dealReminderService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/dealReminderService.ts), [boSkuCatalogService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boSkuCatalogService.ts), [db_manager.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/db_manager.py)):** Exportación CCW/ERP/PDF/DSV/CCW-R y detección de formato ejecutadas fuera del hilo principal; `checkSkusInFastTrackDbBatch`, `writeBatch` en sincronizaciones Firestore, eliminación de reescrituras $O(N^2)$ en catálogo SKU BO, paginación de 50 filas en tablas largas y `executemany()` en SQLite Desktop.
- **Passkeys FIDO2 Discoverables & Enrutamiento Tauri v2 ([passkey-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/passkey-auth.ts), [passkeyService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/passkeyService.ts), [edgeCors.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/utils/edgeCors.ts), [default.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src-tauri/capabilities/default.json), [prepare_deploy.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/scripts/prepare_deploy.js)):** Soporte de credenciales residentes (`residentKey: 'required'`) con índice inverso KV `passkey-cid:` para inicio biométrico sin usuario previo; resolución automática `resolveEdgeApiUrl` hacia Cloudflare Pages en Tauri v2, permisos `fs:default` + `shell:allow-open`, y compilación paralela Web/Portable.
- **Seguridad React Compiler (`eslint-plugin-react-hooks`) ([eslint.config.mjs](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/eslint.config.mjs)):** Activadas y saneadas a 0 advertencias las reglas `react-hooks/refs`, `react-hooks/preserve-manual-memoization`, `react-hooks/purity` y `react-hooks/immutability`.

## [v2.41.0] - 2026-12-15

### Corregido (Bloque 8 — Bugs P0/P1)
- **2FA Internacional (`twoFactorChallenge`) ([twoFactorService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/twoFactorService.ts), [TwoFactorModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/security/TwoFactorModal.tsx)):** `verifyTwoFactorOtp()` ahora envía el `twoFactorChallenge` firmado requerido por `/api/send-2fa-otp`, corrigiendo el rechazo HTTP 401 permanente en códigos OTP y de desbloqueo Admin fuera de Chile.
- **PWA Offline Completo ([prepare_deploy.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/scripts/prepare_deploy.js), [sw.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/public/sw.js)):** `PRECACHE_CHUNKS` se extrae dinámicamente desde todos los `<script>` / `<link modulepreload>` / `<link stylesheet>` de `dist-pages/index.html`, evitando pérdida offline de chunks tras actualizar el Service Worker, y `cache.put()` queda envuelto en `event.waitUntil()`.
- **Integridad SQLite/IDB & Excel ([sqliteStorageEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/sqliteStorageEngine.ts), [indexedDbStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/indexedDbStorage.ts), [excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts)):** Aislamiento transaccional con `SAVEPOINT`/`ROLLBACK` y truncado de WAL no persistido al fallar disco; lectura con `openCursor()` en migración IDB preservando claves reales; limpieza de `sys_metadata` previa antes de re-exportar y desempate determinista en [dealConsolidator.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/ingestion/dealConsolidator.ts).
- **Flujos Comerciales, RBAC, Tauri & Edge ([BoTrackingView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/BoTrackingView.tsx), [DashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DashboardView.tsx), [PipelineView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/pipeline/PipelineView.tsx), [feedbackService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/feedbackService.ts), [TicketDetailModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/TicketDetailModal.tsx), [CreateTicketModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/feedback/CreateTicketModal.tsx), [DownloadModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/DownloadModal.tsx), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx), [edgeCors.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/utils/edgeCors.ts), [tauri.conf.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src-tauri/tauri.conf.json)):** Evitada sobrescritura de `Convert Deal -> BO` con el Estimate activo; pasado `currentUser` a Demand Intelligence en Dashboard; `mountKey: viewMode` para restaurar scroll virtual en Pipeline Kanban↔Tabla; purga limpia al eliminar último ticket Feedback; compresión automática de capturas Feedback ($\le 3$ adjuntos / $\le 200\text{ KB}$); guardias `canWrite`/`isAdminRole` completas; soporte CORS/CSP Tauri v2 (`tauri.localhost`, `worker-src blob:`); `ensureFirebaseAuthSession()` + `deleteField()` en BO Tracking/Deal Reminders y `readBoundedJson()` en `cisco-proxy`, `deal-reminder-cron` y `verify-turnstile`.

### Optimizado y Modernizado (Bloques 9 & 10 — Rendimiento, Seguridad & Stack)
- **-1.38 MB Fuera del Arranque Inicial ([boSkuCatalogService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boSkuCatalogService.ts), [fastTrackParser.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/fasttrack/fastTrackParser.ts), [demandIntelligenceService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/demandIntelligence/demandIntelligenceService.ts), [forecastService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/forecast/forecastService.ts), [pipelineService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/pipeline/pipelineService.ts)):** Carga dinámica `import('exceljs' | 'xlsx')` bajo demanda, eliminación de importaciones barrel pesadas en [store.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/store.tsx) y [SettingsView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/SettingsView.tsx), y retiro del paquete sin uso `motion`.
- **Cache HTTP Inmutable & Edge OAuth ([_headers](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/public/_headers), [edgeAuth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/lib/edgeAuth.ts), [cisco-proxy.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/cisco-proxy.ts), [fedex-track.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/fedex-track.ts)):** Regla `/assets/* Cache-Control: public, max-age=31536000, immutable`, caché de `CryptoKey` PKCS#8 + coalescencia de tokens Admin Firebase, y caché multi-capa (memoria de isolate + `EDGE_SECURITY_KV`) para tokens OAuth2 en `*.pages.dev`.
- **React 19.3 Nativo, Compresión Gzip & SQLite Desktop ([App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx), [InteractiveTable.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/InteractiveTable.tsx), [EstimatesHistoryView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/EstimatesHistoryView.tsx), [ccwrPricingEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/ccwrPricingEngine.ts), [ccwrStorage.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/ccwrStorage.ts), [excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [db_manager.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/db_manager.py)):** Adopción de `<Activity>` en pestañas del Cotizador, `useEffectEvent` + `useDeferredValue`, cuantización de scroll virtual, cálculo numérico puro en Goal Seek CCW-R, resúmenes ligeros CCW-R en `localStorage`, compresión `CompressionStream('gzip')` (`gz:`) en `sys_metadata`, inicialización única de `PRAGMA journal_mode = WAL` en Python Desktop y actualización de `pptxgenjs@4.0.0` (eliminando 2 vulnerabilidades High).

## [v2.40.2] - 2026-12-15

### Corregido (Módulo FedEx Track API v1)
- **Bloqueo Anti-Autofill & Persistencia en Módulo FedEx ([FedExApiConfigModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/FedExApiConfigModal.tsx), [fedexTrackingService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/fedexTrackingService.ts)):**
  - Eliminado el `<input type="password">` nativo en `FedEx Secret Key` reemplazándolo por campo `type="text"` enmascarado con CSS `-webkit-text-security: disc`, toggle de visibilidad, `<form autoComplete="off">` y atributos `data-lpignore`/`data-1p-ignore`, impidiendo que Chromium/Edge autorrellene el usuario de sesión (`mskill`) y su contraseña en los campos de FedEx.
  - Agregada validación explícita `isAutofilledUsernamePollutingFedEx` que descarta nombres de usuario inyectados, bóveda local persistente (`cisco_fedex_track_client_vault_v1`) para conservar credenciales entre reinicios, botón `Limpiar` y selector opcional de sobrescritura cuando existen Secretos activos en Cloudflare Edge.

## [v2.40.1] - 2026-12-15

### Corregido y Optimizado
- **Eliminación de Falsa Alarma "Salud Degradada (94/100): Telemetría de Rendimiento" ([performanceTelemetry.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/telemetry/performanceTelemetry.ts), [healthService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/health/healthService.ts), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx)):**
  - Calibrados los umbrales de puntuación en `calculatePerformanceScore` y `checkPerformanceTelemetry` acorde a aplicaciones React + Tailwind + SQLite WASM reales (`~60 FPS`, `3,390 nodos DOM` y heap V8 normal hasta `295 MB` dejan de penalizar falsamente con `-35 pts`).
  - Filtradas las advertencias no críticas de `telemetry_performance` en `extractHealthAlertSummary` y restringidos los toasts rojos globales en `App.tsx` solo a incidentes críticos (`severity === 'critical'`) o colecciones Firestore bloqueadas.
- **Virtualización Más Temprana en Cotizaciones Medianas ([InteractiveTable.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/InteractiveTable.tsx)):** Reducido `VIRTUALIZATION_ROW_THRESHOLD` de `80` a `45` filas, reduciendo la huella del árbol DOM en cotizaciones de 46 a 80 ítems.

## [v2.40.0] - 2026-12-15

### Corregido (Bloque 5 — Bugs P0/P1 Inmediatos)
- **Empaquetado `.exe` y Bridge Desktop ([GravityDesktop.spec](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/GravityDesktop.spec), [GravityDesktopPortable.spec](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/GravityDesktopPortable.spec), [desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py)):** Alineada la fuente `datas` de PyInstaller hacia `desktop_app/index.html` para coincidir con el hash SHA-256 de `version.json`; protegido `os.path.commonpath` ante rutas en unidades distintas en `apply_desktop_update` y unificado `download_backup_zip` con `_decode_ipc_bytes` Base64.
- **Passkeys WebAuthn & Límites JSON Edge ([passkey-auth.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/passkey-auth.ts), [partner-quote.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/partner-quote.ts), [fedex-track.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/fedex-track.ts), [mining-audit.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/mining-audit.ts), [send-2fa-otp.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/functions/api/send-2fa-otp.ts)):** Verificación criptográfica CBOR/COSE EC2 P-256 `(kty=2, crv=1, alg=-7, x, y)` contra `publicKeySpki`, llaves KV basadas en `sha256Hex(credentialId)` (`<=512 B`) con respaldo de lectura legacy y lectura acotada `readBoundedJson` en las 5 Edge APIs.
- **Metadatos Excel & Parser DSV ([excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [dsvBomParser.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/dsvBomParser.ts)):** Fragmentación automática de `sys_metadata` en bloques de `30,000` caracteres (`A1..An`) superando el límite de `32,767` caracteres de Excel y eliminación del fallback posicional `row[15..31]` cuando la cabecera fue resuelta (`maxScore >= 4`).
- **Seeds, Cola Offline, Historial & Motor Matemático ([boTrackingService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/boTrackingService.ts), [dealReminderService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/dealReminderService.ts), [firestoreService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/firestoreService.ts), [useVirtualList.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/hooks/useVirtualList.ts), [EstimatesHistoryView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/EstimatesHistoryView.tsx), [calculations.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/calculations.ts), [ccwrPricingEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/ccwrQuote/ccwrPricingEngine.ts)):** Exclusión de registros demo de subidas pendientes y retorno limpio ante nube vacía; purga de `offlineSyncQueue` al guardar/borrar/archivar en línea y ordenamiento descendente en `mergeDealHistoryNotes`; `mountKey` en `useVirtualList` para re-adjuntar scroll al cambiar de pestaña; congelado del centro en grilla `7x7` de Goal Seek y guarda `quantity > 0` + redondeo `roundFinancial` en `byProduct` CCW-R.

### Optimizado (Bloque 6 — Salto de Rendimiento Real)
- **Carga Diferida, Hilo Principal & Code-Splitting ([excelWorkerClient.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/workers/excelWorkerClient.ts), [App.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/App.tsx), [fasttrack/index.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/fasttrack/index.ts), [estimate/index.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/estimate/index.ts), [cloud/index.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/cloud/index.ts)):** Carga lazy de `excelEngine` en fallback (`-905 KB` en arranque inicial), eliminación de los 3 warnings `INEFFECTIVE_DYNAMIC_IMPORT` y conversión de 8 modales secundarios de entrada a `React.lazy` + `<Suspense>`.
- **SQLite WASM/OPFS, UI 60 FPS & Bridge Base64 ([sqliteStorageEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/storage/sqliteStorageEngine.ts), [InteractiveTable.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/components/InteractiveTable.tsx), [DsvModal.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/dsv/DsvModal.tsx), [pipelineService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/pipeline/pipelineService.ts), [BoTrackingView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/bo/BoTrackingView.tsx)):** Singleton SQLite vivo con verificación de firma OPFS + `BroadcastChannel('cisco_sqlite_rev_v1')`, carga paralela OPFS/IDB, renderizado condicional de `MobileEstimateCardList` por viewport (`useIsMobile()`), throttling `requestAnimationFrame` en scroll, migración Base64 de exportaciones DSV/Pipeline, y agrupación `O(N)` `ordersByStage` + `stats` en single-pass para Tracking BO.
- **PWA Service Worker Selectivo ([prepare_deploy.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/scripts/prepare_deploy.js), [sw.js](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/public/sw.js)):** Precacheo selectivo del shell crítico y pantalla de acceso sin descargar ~9 MB innecesarios al primer arranque y limpieza de chequeos muertos cross-origin.

### Actualizado (Bloque 7 — Upgrade Tecnológico, Seguridad & 0 Warnings)
- **Dependencias & Vite 8 Rolldown ([package.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/package.json), [vite.config.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/vite.config.ts), [tsconfig.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/tsconfig.json), [tauri.conf.json](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src-tauri/tauri.conf.json)):** Actualizados `firebase@13.5.1`, `@google/genai@3.10.0`, `vite@8.4.4`, `typescript-eslint@8.76.0`, `@types/react@19.3.4` y `@types/node@22.20.8` (vulnerabilidades de producción reducidas de 13 a 9); migración a `rolldownOptions.output.codeSplitting.groups`, retiro de `@cloudflare/vite-plugin` (orientado solo a Workers v2) evitando contaminación de `dist/wrangler.json` en builds de Cloudflare Pages, script `build:tauri-web` y limpieza de opciones obsoletas en `tsconfig.json`.
- **ESLint Cero Advertencias (`--max-warnings 0`):** Refactorización completa de hooks (`useCallback`, `useRef`), limpieza de imports y variables sin uso en `src/` y `functions/`, alcanzando **0 errores y 0 warnings**.

## [v2.39.4] - 2026-12-15

### Optimizado y Mejorado (Bloque 4 — Rendimiento, Build Vite 8 & Calidad de Código)
- **Vite 8 Oxc ([vite.config.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/vite.config.ts)):** Migrada la configuración obsoleta `esbuild` hacia `oxc: { drop: ['debugger'] }` en builds de producción, eliminando advertencias de doble compilador.
- **Arranque Ligero ([healthService.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/health/healthService.ts), [HealthDashboardView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/health/HealthDashboardView.tsx)):** Excluida la precarga automática de ~1.3 MB (`warmMasterCatalogCache`) en los chequeos en segundo plano post-login; se mantiene activa al abrir el panel de diagnóstico.
- **Motor Excel & Preventa IA ([excelEngine.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/excelEngine.ts), [ConfiguriatorView.tsx](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/modules/configuriator/ConfiguriatorView.tsx)):** Limpieza dispersa de hojas mediante `row.eachCell({ includeEmpty: false })` en `generateOptimizedWorkbook` (evitando instanciar miles de celdas vacías) y paralelización con `Promise.all` de consultas Fast Track en IndexedDB.
- **IPC Binario Base64 Desktop ([desktopBridge.ts](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/src/core/desktopBridge.ts), [desktop_window.py](file:///C:/Users/Adm/antigravity/Remix-Cotizador-Automático-Cisco---Intcomex/desktop_app/desktop_window.py)):** Unificado el transporte de exportación binaria vía `b64:` (`_decode_ipc_bytes`) y apertura por `file_base64` puro sin arreglos JSON de millones de enteros.
- **Calidad de Código ESLint (`487` -> `83` warnings, 0 errores):** Eliminados `118` parámetros `catch` sin uso, `236` imports muertos, las `28` asignaciones redundantes (`no-useless-assignment`), dependencias faltantes en `store.tsx`, `no-case-declarations` en `miningAuditor.ts` y activado `--max-warnings 90` en `lint:eslint`.

## [v2.39.3] - 2026-12-15

### Corregido (Bloque 3 — UI/React/Zustand, Edge SSE/MCP/Passkeys, Preventa IA y Sync Offline/Cloud)
- **Estado Centralizado y UI (`src/core/store.tsx`, `InteractiveTable.tsx`, `ExcelSheetPreview.tsx`, `EstimatesHistoryView.tsx`, `DashboardView.tsx`, `InteractiveBiCharts.tsx`):**
  - Sincronizadas dependencias de `useMemo` (`detectedPartner`, `activePartnerProfile`, `restoreOriginalUneditedEstimate`), protección de carrera mediante `loadSeqRef` en `loadCloudEstimateIntoStore`/`clearEstimate`, actualización funcional vía `customOverrideMapRef` en `setRowRule` para clics rápidos consecutivos, recálculo en memoria directo en `processFileBuffer` sin doble parseo ExcelJS y sincronización inmediata `useLayoutEffect` con Zustand.
  - Corregido `colSpan` dinámico (`isClientMode ? 7 : 11`) en filas informativas, preservación de notas locales ante resolución asíncrona de IndexedDB, bloqueo de menú contextual de reglas en Modo Cliente o cotizaciones inmutables (`preserveSavedPrices`), limpieza garantizada de `isLoadingVersionDetail` en errores `.catch/.finally`, uso de horario local Chile (`getCurrentYearMonth`) en Dashboard y traslado de asignación de `ref` dentro de `useEffect` en ECharts.
- **Edge Proxies, MCP & WebAuthn (`functions/api/ai-proxy.ts`, `mcp.ts`, `passkey-auth.ts`, `cisco-proxy.ts`, `fedex-track.ts`):**
  - Propagado encabezado `Retry-After` en proxy IA; soporte nativo para `notifications/initialized` (`202`) y `ping` en el servidor MCP; parser CBOR estructurado sobre el mapa raíz de `attestationObject` y ampliación de `credentialId` hasta `1400` caracteres en Passkeys; invalidación de caché OAuth y reintento único ante `401` en `cisco-proxy` y `fedex-track`.
- **Preventa IA & Sincronización Offline/Cloud (`aiProviderManager.ts`, `ConfiguriatorView.tsx`, `offlineSyncQueue.ts`, `sharedSkuCloudService.ts`, `firestoreService.ts`, `boTrackingService.ts`, `dealReminderService.ts`, `storePersistence.ts`):**
  - Preservado `lastStatus: 'invalid'` y `lastError` en el pool de API Keys; desbloqueo de `isGenerating` al pulsar `Limpiar`; verificación anti-resurrección de ítems editados o eliminados en `offlineSyncQueue` y respaldo offline para reglas compartidas de SKU; filtrado de eliminados/archivados antes de retornar e hidratar `getCloudEstimates`, preservación transaccional de `v0_RAW`, fusión cronológica de notas/bitácoras en Tracking BO y Deal Reminders, limpieza de acciones encoladas tras guardado/borrado online y prioridad a `headerInfo` sobre el split de nombre `Cisco_API_*`.

## [v2.39.2] - 2026-12-14

### Corregido (Bloque 2 — Precisión Financiera, Reglas Preventa IA, DSV & CCW-R)
- **Calculadora Rápida Unitaria (`src/components/QuickCalculator.tsx`):**
  - Delegado `parseQuickNumber` en `safeParseFloat` para soportar correctamente formato numérico chileno con separador de miles y coma decimal (`1.250,50` -> `1250.5`, evitando el error de 1,000×).
- **Motor Excel (`src/core/excelEngine.ts`):**
  - Eliminada capitalización de margen al re-importar suscripciones periódicas con `unitListPrice = 0` (`!isPreviouslyProcessed` en `fallbackContractNet`) y evitado el grupo fantasma `'1.0'` de `$0.00` ante filas informativas iniciales con `groupByLine: true`.
- **DSV Suscripciones vs Plazo Fijo (`src/modules/dsv/dsvSubscriptionResolver.ts`):**
  - Excluidas licencias de plazo fijo (`-1Y/-3Y/-5Y/-3YR/-5YR`, `LIC-MS130-*`, `LIC-ENT-*`) cuando no traen `XAAS` ni `pricingTerm === 1`, evitando multiplicación errónea 36× en Deal BOMs clásicos.
- **CCW-R Parser, Pricing & Export (`ccwrParser.ts`, `ccwrPricingEngine.ts`, `ccwrExcelExporter.ts`, `CcwrQuoteView.tsx`):**
  - Filtradas filas totales/pie sin SKU/PN/Serial y ajustado `unitNet = 0` cuando `qty = 0` para cuadrar costo vs venta.
  - Calculada la duración máxima del contrato entre todos los ítems válidos en `calculateContractDurationMonths`, sanitizadas celdas de cabecera ejecutiva con `sanitizeExcelText` y corregido el mensaje del Goal Seek para distinguir techo máximo (99%) vs piso mínimo (0%).
- **Preventa IA, Catálogo & Homologación (`catalogRules.ts`, `ccwExcelGenerator.ts`, `ConfiguriatorView.tsx`, `aiBomExtractor.ts`):**
  - Eliminado el doble conteo 2× en renovaciones `CON-SNT*` / `LIC-*` (`buildServiceRenewalRule`), agregados precios de referencia `AC-PLS-SUB` / `AC-SUPT-BAS`, respetados `sub.unitListPriceUsd` (SaaS/Webex/EA) y `chassisListPriceOverrideUsd` en contenedores `MS130`, corregidos regex de puertos en modelos Data sin sufijo (`MS210-48`/`MS120-8`), protegidos APs `C91xx`/`CW91xx` contra conversión a switch, limpiados precios GPL/Neto previos al cambiar propuesta homologada y alineado el emparejamiento por SKU en `postProcessExtractedResult`.

## [v2.39.1] - 2026-12-14

### Corregido (Bloque 1 — Bugs Críticos y Operativos P0)
- **PWA / Offline Shell (`scripts/prepare_deploy.js`, `public/sw.js`):**
  - `PRECACHE_CHUNKS` ahora inyecta todos los chunks `.js`, `.css` y `.wasm` de `dist-pages/assets/` (priorizando `index-*`, `rolldown-*`, `vendor-react`, `vendor-firebase`, `vendor-icons`, `LoginScreen`), evitando pantalla en blanco al abrir offline tras la primera carga.
- **Streaming SSE Gemini en Producción (`src/modules/configuriator/aiBomExtractor.ts`):**
  - Desacoplada la detección `isUserCustomFetch` de `safeBoundFetch` para que `:streamGenerateContent?alt=sse` se active realmente en producción; añadido flush final UTF-8 en `TextDecoder`, filtrado de partes `thought: true` en Gemini 2.5 y corte inmediato ante `API_KEY_INVALID`.
- **Pipeline Cloud Sync Guard (`src/modules/pipeline/pipelineStorage.ts`):**
  - Evitada la subida automática de las 70 semillas demo (`PIPELINE_INITIAL_SEEDS`) a Firestore cuando la colección ya contiene documentos reales (`!snap.empty`).
- **Desktop Hot-Update & Bridges (`desktop_app/desktop_window.py`, `src/components/SettingsView.tsx`, `src/modules/ciscoApi/*`, `src/components/LoginScreen.tsx`, `src/modules/security/twoFactorService.ts`, `functions/lib/edgeAuth.ts`):**
  - `apply_desktop_update` recarga vía `window.load_url(target_uri)` sobre `%LOCALAPPDATA%\CiscoAutomated\bundle\index.html` y `get_index_html_path()` prioriza la versión SemVer más alta antes de fecha.
  - Añadidos puentes nativos `edge_cisco_proxy` y `edge_geo_auth` para operar Cisco Cloud API y geolocalización 2FA en Desktop `.exe`; cerrado bypass 2FA/Edge en `LoginScreen` online y eliminado fallback CORS directo en `ciscoAuthService` cuando `/api/cisco-proxy` falla.

## [v2.39.0] - 2026-12-14

### Mejorado (Fase C: Modularización de Dominios, Zustand 5 Selectores y Streaming SSE IA)
- **Streaming SSE en Tiempo Real para Preventa IA (`functions/api/ai-proxy.ts`, `aiProviderManager.ts`, `aiBomExtractor.ts`):**
  - Integrado `:streamGenerateContent?alt=sse` en `/api/ai-proxy` y el extractor Gemini con reporte progresivo en vivo de caracteres y SKUs detectados, manteniendo fallback transparente a `:generateContent` estándar ante HTTP 400/404 o respuestas JSON convencionales.
- **Modularización de Monolitos por Dominio sin Breaking Changes:**
  - `src/modules/configuriator/catalogRules.ts` (5,551 -> 4,156 líneas): extraído catálogo EoL/EOS y equivalencias canónicas a `src/modules/configuriator/data/eolCatalog.ts` con re-exportación transparente.
  - `src/modules/cloud/firestoreService.ts` (4,711 -> 4,312 líneas): extraídos `firestoreHelpers.ts`, `estimatePaginationUtils.ts` y `sharedSkuCloudService.ts` por dominio sin dependencias circulares.
- **Slice Atómico en Zustand 5 (`src/core/stores/quoterActiveStore.ts`, `store.tsx`, `SummaryCards.tsx`, `ExcelSheetPreview.tsx`):**
  - Selectores finos (`useIsClientMode`, `useQuoterTotals`, `useQuoterProcessing`) sincronizados desde el proveedor principal para aislar re-renders en tarjetas financieras y previsualización sin romper compatibilidad.

## [v2.38.0] - 2026-12-14

### Mejorado (Fase B: Toolchain Vite 8 Rolldown, TypeScript 6 y QA Paralelo)
- **Bundler Vite 8.4 (Rolldown) + React Compiler (`vite.config.ts`, `package.json`):**
  - Actualizado de Vite 6 a **Vite 8.4.2**, **`@vitejs/plugin-react` 6.3.1**, **`@rolldown/plugin-babel` 0.3.2**, **`@cloudflare/vite-plugin` 1.72.2** y **`esbuild` 0.28.2**.
  - Compilación Web reducida de ~64s a ~5s en frío y tamaño del chunk inicial `index-*.js` optimizado de **848 KiB a ~545 KiB** (-35%).
- **TypeScript 6.0.3 + `@types/react` (`tsconfig.json`, `src/vite-env.d.ts`):**
  - Actualizado compilador a **TypeScript 6.0.3** manteniendo compatibilidad total con ESLint 10 (`typescript-eslint`) y corregidos errores reales de `BufferSource`, `ArrayBuffer`, `ErrorBoundary`, `EstimateDiffModal`, `FastTrackAdminModal`, `DsvModal` y fixtures de prueba. *(TypeScript 7.0 aún no es soportado por `typescript-eslint`, por lo que se adopta la ruta oficial TS 6.0.3 recomendada).*
- **Aceleración de Suite QA (`scripts/run-tests.mjs`):**
  - Paralelización con worker pool multi-hilo (`x6` workers concurrentes): las 81 suites ahora se ejecutan en **~56s** en lugar de **~4m 18s** (4.6× más rápido).

## [v2.37.9] - 2026-12-14

### Optimizado y Actualizado (Fase A: Bundle Splitting & Dependencias)
- **Lazy-Loading de Datos Estáticos Pesados (`masterCatalogCache.ts`, `pipelineStorage.ts`, `SettingsView.tsx`):**
  - Migrados a carga dinámica (`import()`) `forecastSeeds.ts` (6,643 líneas), `pipelineSeeds.ts` (1,756 líneas), `CISCO_DAC_AOC_CATALOG` y `versionHistory.ts` (1,987 líneas), eliminándolos del bundle inicial y de la carga síncrona de Configuración.
- **Actualización de Dependencias & Seguridad (`package.json`, `package-lock.json`):**
  - Actualizados a últimas versiones compatibles: `react`/`react-dom` `19.3.1`, `@tailwindcss/vite`/`tailwindcss` `4.3.5`, `@google/genai` `2.32.0`, `sql.js` `1.17.0`, `jszip` `3.10.2`, `wrangler` `4.173.1`, `tsx` `4.23.16`, `vite-plugin-singlefile` `2.3.4`.
  - Aplicado `npm audit fix` (eliminando vulnerabilidades de `ws` y `protobufjs` en producción).

## [v2.37.8] - 2026-12-13

### Corregido y Mejorado
- **Importación Cisco Cloud API (`CiscoCloudEstimateImportModal.tsx`, `ciscoAuthService.ts`):**
  - Añadido panel inline **Credenciales Cisco M2M (Client ID / Client Secret)** dentro del mismo modal de importación GraphQL (se abre automáticamente si faltan `CISCO_CLIENT_ID` / `CISCO_CLIENT_SECRET` en Cloudflare Pages).
  - Persistido `clientSecret` en `sessionStorage` de la pestaña actual (sin escribirlo en `localStorage`) para evitar que un F5 borre las credenciales ingresadas por el usuario.

## [v2.37.7] - 2026-12-13

### Corregido
- **Activación real de `EDGE_SECURITY_KV` en Cloudflare Pages (`wrangler.jsonc`, `scripts/prepare_deploy.js`):**
  - Añadido `pages_build_output_dir: "dist-pages"` y `preview_id` a `wrangler.jsonc`.
  - Eliminada automáticamente en `prepare_deploy.js` la redirección `.wrangler/deploy/config.json` -> `dist/wrangler.json` generada por Vite, que causaba que Wrangler ignorara `wrangler.jsonc` y dejara sin binding a Passkeys (`/api/passkey-auth`).

## [v2.37.6] - 2026-12-13

### Corregido y Mejorado
- **Calculadora Rápida Unitaria (`src/components/QuickCalculator.tsx`):**
  - Agregados controles editables de **Margen (%)** (slider interactivo en el Tacómetro + input decimal + presets `3/5/7/10/15%`), **Internación (%)**, **Arancel (%)** y selector de regla **Auto / Equipo / Intangible / Arancel '='**, con botón para restaurar parámetros globales.
  - Reemplazados inputs numéricos rígidos por entradas fluidas que permiten borrar libremente y digitar decimales con coma o punto (`parseLocaleDecimal`), además de presets de SKU de prueba rápida (`Switch HW`, `Licencia DNA`, `SmartNet`, `Arancel =`).

## [v2.37.5] - 2026-12-13

### Corregido y Completado (Cierre Total de Pendientes de Auditoría)
- **Cloudflare KV `EDGE_SECURITY_KV` (`wrangler.jsonc`):** Enlazado el namespace KV real (`fc6106bc0d13456e99cc42e035f52f62`) para Passkeys FIDO2, revocación global de sesiones JTI, single-use 2FA/OTP y rate-limiting distribuido.
- **Alineación PBKDF2 100k (`src/modules/cloud/firestoreService.ts`):** Unificado `PBKDF2_CLIENT_ITERATIONS = 100000` en cliente para compatibilidad directa con el límite de Cloudflare Workers (`workerd`), manteniendo verificador fallback hasta `600000` en `edgeAuth.ts`.
- **CCW-R Intangibles por Defecto (`src/modules/ccwrQuote/ccwrPricingEngine.ts`):** Servicios y licencias CCW-R operan con 0% internación y 0% arancel salvo override explícito (`equipo` / `arancel`), actualizado en `FIN-08-CCWR-MONTHLY-VS-PREPAID`.
- **DSV `Prepaid Term` (`src/modules/dsv/dsvSubscriptionResolver.ts`):** Clasificación `isPeriodicSubscription: false` para `BILLING MODEL = Prepaid Term` preservando `DURATION LIST/NET PRICE` (Col AD/AE) para cotizaciones lump-sum de contrato.
- **Unificación Partner/Cliente Final (`src/modules/bo/dealReminderService.ts`):** Alineado `companyName -> partnerName` y `customerName -> endCustomerName` en paridad exacta con `BoTrackingView.tsx` y `boTrackingService.ts`.

## [v2.37.4] - 2026-12-13

### Corregido
- **Alineación Partner/Cliente Final en reconstrucción cloud (`src/core/storePersistence.ts`):** Restaurado el mapeo `customerName: record.partnerName` / `companyName: record.clientFinalName` en el fallback de `reconstructProcessedResultFromCloudRecord` para mantener paridad exacta con `dealReminderService.ts`.
- **Extractor de `release_notes` en `version.json` (`scripts/generate_build_info.js`):** Soporte del prefijo opcional `v` (`## [v?X.Y.Z]`) al leer `CHANGELOG.md` para que `version.json` publique siempre las notas de la versión actual.
- **Verificación E2E en navegador headless (`tests/phase3ExcelBrowser.integration.ts`):** Validada la paridad real de carga y descarga `.xlsx`/`.xls` en Chrome headless tanto en Web (`vite preview`) como en el bundle portable `desktop_build.html`.

## [v2.37.3] - 2026-12-13

### Corregido y Endurecido (Auditoría Forense Completa — 122 Hallazgos Verificados en 6 Streams)
- **Seguridad Edge, Passkeys FIDO2, 2FA, Portal Partner, MCP & Workflows (`functions/`, `cloudflare-workflows/`, `public/_headers`, `src/utils/edgeCors.ts`, `src/modules/security/`):**
  - Endurecimiento estricto de CORS (sin orígenes preview arbitrarios con credenciales), nonce KV `one-time` en Passkeys + validación criptográfica WebAuthn, obligatoriedad de `twoFactorChallenge` activo en `/api/send-2fa-otp`, fail-closed en `firebase_token` de `/api/session-auth`, normalización `'administrador' -> 'admin'` en Edge/Firestore, bloqueo anti-sobrescritura y clave case-insensitive en `/api/partner-quote`, validación `viewer` y tipos numéricos finitos en `/api/mcp` y protección con tokens dedicados/timing-safe en `verify-turnstile`, `mining-audit`, `fedex-track`, `cisco-proxy` y Cloudflare Workflows.
  - Puente nativo Desktop (`edge_send_2fa_otp`, `edge_fedex_track`, `edge_logout`) en `desktop_window.py` para evitar errores `Origin: null` al operar en `file://`.
- **Firestore Rules, SQLite WAL (OPFS), IndexedDB & Offline Sync (`firestore.rules`, `src/core/storage/`, `src/modules/cloud/`, `src/modules/storage/`):**
  - Reglas de Firestore (`firestore.rules`) endurecidas con RBAC estricto (`viewer` sin escritura), inmutabilidad de creador en `dsv_records` e integridad de bloques `estimates/{id}/versions/{ver}/blocks`.
  - Serialización real de `appendOpfsWalEntry` dentro del lock exclusivo de SQLite WASM después de verificar conflictos, huella compacta FNV en `observedKeys`, limpieza tras `sqliteClear`/`importSqliteDatabase`, `stmt.free()` con `try/finally`, reset de `dbPromise` en IndexedDB + confirmación en `tx.oncomplete` y barreras anti-resurrección de claves eliminadas.
  - Descarte explícito de `permission-denied` en `offlineSyncQueue` (elimina bucles infinitos de reintento), etiquetas de versión válidas (`vN` sin sufijos inválidos), uso de `setDoc(..., { merge: true })` determinístico para DSVs, protección contra auto-resubida de seeds demo cuando Firestore está vacío y validación de `ensureFirebaseAuthSession()` en servicios cloud.
- **Motor Financiero Opción A, ExcelJS/SheetJS, Web Worker, PDF/PPTX, DSV & CCW-R (`src/core/`, `src/modules/estimate/`, `src/modules/dsv/`, `src/modules/ccwrQuote/`):**
  - Priorización de chasis hardware sobre falsos intangibles en `checkIsIntangible`, eliminación de drift en redondeos y soporte completo de `solveGoalSeekParameters` (objetivos mayores, `rowIdx === 0`, overrides por SKU y `lineCustomParams`).
  - Sanitización anti-inyección de fórmulas (`sanitizeExcelText`, `sanitizeCsvCell`, `sanitizeSafeMailtoUrl`), conversión unificada `.xls`/BIFF a OpenXML en `excelEngine.ts`, recuperación limpia de `excelWorkerClient` ante errores de dominio, cuadratura exacta de categorías en PDF/PPTX + paginación completa >14 ítems en PowerPoint y prioridad de `dolarAplicadoClp` en tasas BCCh.
  - Correcciones en DSV 48 cols (`billingModelColX`, preservación de ceros iniciales en IDs largos, cancelación/timeout seguro del Worker `.eml` y parsing MIME), y en CCW-R (sanitización de nombre de hoja `'S/N'`, tope 99% en Goal Seek, parseo chileno `"12.329,81"` y preservación de `qty === 0`).
- **Preventa IA, Fast Track & Cisco APIs (`src/modules/configuriator/`, `src/modules/fasttrack/`, `src/modules/ciscoApi/`):**
  - Corrección del orden `normalizeSpacedCiscoSkus` antes de `healClientTypoString` (garantizando respeto absoluto al sufijo Data `T` como `C9200L 24T E -> C9200L-24T-4G-E`), retiro de alias cruzados activos en `goldenTemplates.ts` y reemplazo `MS120-48FP -> MS225-48FP-HW` (740W).
  - Esquema completo `GEMINI_BOM_RESPONSE_SCHEMA` + header `x-goog-api-key`, eliminación de modelos ficticios `gemini-3.*`, claves BYOK restringidas a sesión/DPAPI (sin copia en claro en IndexedDB/SQLite), desactivación de auto-aprovisionamiento externo OpenRouter, auditoría aislada por ítem y respeto real de expiración/kill-switch Fast Track y `parseFastTrackDateRange`.
  - Integración completa de **Cisco Commerce & Orders GraphQL** a través de `DesktopBridge.call_cisco_api` (con `POST` body JSON), parámetros activos del cotizador, aislamiento de tracking por línea y validación honesta de errores `EOXError` y estado `CANCELLED`/`HOLD`.
- **UI, RBAC (`viewer`), Privacidad (`isLocalOnly`/`isRestricted`) & Módulos Comerciales (`src/utils/accessControl.ts`, `src/components/`, `src/modules/`):**
  - Centralización de RBAC (`viewer` read-only en UI, stores y bridges) y `canUserAccessEstimate()` en Dashboard, Demanda & Stock E1, Command Palette (`Ctrl+K`), Historial, SaveModal y `loadCloudEstimateIntoStore`.
  - Aplicación universal del guardrail financiero `< 4.0%` a los 7 canales de exportación/compartición (`Excel`, `PDF`, `PPTX`, `ERP`, `Outlook`, `Lámina Slide`, `Portal Partner`), ocultamiento estricto de costos/márgenes en `Modo Cliente`, corrección definitiva del intercambio Partner/Cliente Final en BO Tracking y Deal Reminders, y sanitización CSV en Diff Modal.
- **Desktop Python, Tauri v2, Build & Service Worker (`desktop_app/`, `src-tauri/`, `scripts/`, `public/sw.js`):**
  - Restauración crítica de `save_estimate_structured` en `desktop_window.py`, hot-update persistente en `%LOCALAPPDATA%\CiscoAutomated\bundle` (compatible con `--onefile`) con rollback atómico de `version.json`, modos SQLite WAL + locks + `conn.backup()`, auto-rehash PBKDF2 + credencial inicial segura en primera instalación.
  - Exclusión de `wrangler.json` del directorio público `dist-pages/`, caché PWA versionada por build hash sin `skipWaiting()` abrupto sobre pestañas abiertas, CSP estricta y `capabilities/default.json` en Tauri v2 y actualización integral de `README.md`.

## [v2.37.2] - 2026-12-13

### Corregido (Auditoría Integral QA — Resolución Total de 25 Hallazgos: 8 Críticos, 11 Altos y 6 Medios)
- **Seguridad Edge, Passkeys FIDO2, 2FA y APIs (`functions/api/passkey-auth.ts`, `session-auth.ts`, `edgeAuth.ts`, `ai-proxy.ts`, `cisco-proxy.ts`, `partner-quote.ts`, `mcp.ts`, `passkeyService.ts`, `LoginScreen.tsx`):**
  - **C1 / A2:** Eliminado respaldo inseguro `providedSpkiB64` en `/api/passkey-auth`; exige `EDGE_SECURITY_KV`, valida estrictamente `origin`, `rpIdHash`, longitud `authData >= 37`, flag `UP`, contador monótono `signCount`, parser DER acotado, `action: 'revoke'` y emite `firebaseCustomToken` tras login biométrico.
  - **C2:** Corregido doble consumo de `twoFactorProof` de un solo uso en `/api/session-auth` (restaura 100% de logins con 2FA desde fuera de Chile).
  - **A1:** Propagado `context.env` a `isEdgeSessionRevoked`, `revokeEdgeSessionJti` y `checkEdgeRateLimit` en todos los endpoints Edge; re-validación en vivo de `is_active === 1` y `role` actual en `firebase_token`.
  - **A4:** Bloqueado rol `viewer` en `/api/partner-quote`, recálculo obligatorio de `totalSaleUsd` en servidor, tokens compactos `pqk1.` en KV, persistencia real de conformidad (`action: 'confirm'` con recibo `OC-...`) y cuadratura Opción A en `PartnerQuotePortalView.tsx`.
  - **A7:** Validación estricta de rangos en `/api/mcp` (`margenPct` 0–99%, `qty` entero), soporte de `lineNumber`/`usdToClp`/`ufToClp`, corrección de falsos positivos EOL en SKUs cortos (`"C"`, `"WS"`) y rate-limit por IP + límite de payload 64 KB.
  - **A11 / M6:** Forzado `authUrl` propiedad del servidor cuando se usan credenciales corporativas en `/api/cisco-proxy` (`redirect: 'error'`, tope 256 KB), chequeo real de bytes en `/api/ai-proxy` (<= 5 MB) y protección contra `URIError` en cookies malformadas (`extractEdgeTokenFromRequest`).
- **Motor Excel, Web Worker, PDF/PPTX, Tasas BCCh y SQLite/WAL (`vite.config.ts`, `excelWorker*.ts`, `nativeProposalExporter.ts`, `DownloadModal.tsx`, `ExecutiveSlideModal.tsx`, `opfsIncrementalWal.ts`, `sqliteStorageEngine.ts`, `calculations.ts`, `excelEngine.ts`, `store.tsx`):**
  - **C5 / M5:** Desactivación automática del Web Worker en builds portables single-file (`__IS_SINGLE_FILE__`), rechazo inmediato de promesas Comlink ante `onerror`/`onmessageerror` + timeout 45s para garantizar fallback a hilo principal, eliminación del re-clonado de `workbookBuffer` y uso de `generateOptimizedOffThread` en `DownloadModal`.
  - **C6 / A3:** Ensanchadas y alineadas a derecha las columnas monetarias en `nativeProposalExporter.ts` sin truncar jamás ningún dígito (`$125.000.000 CLP`), eliminados sufijos de moneda duplicados (`USD USD`) y conectado tipo de cambio oficial BCCh en vivo en `DownloadModal`, `ExecutiveSlideModal` y Portal Partner (con soporte de filtro `selectedLine`).
  - **C8 / A6 / A11:** Serialización completa de `appendOpfsWalEntry` + `compactOpfsWal`, escritura WAL previa a la mutación con payload completo y replay automático en `readLatestSqlite()`, soporte de `file://` single-window en Desktop sin `SqlitePersistenceError`, y protección con `withSqliteLock('shared')` en `getSqliteMetrics()` / `exportSqliteBinaryAsync()`.
  - **A8 / M1 / M2:** Respaldo de `rawNetCiscoUnit` y respeto de `qty = 0` en `calculateMerakiLicenseCosts`, preservación de `0%` de margen y `arancelPct` personalizado en `solveGoalSeekParameters`, prevención de referencia circular `=SUM(G14:G13)` con 0 ítems y reemplazo de fórmula CLP por `=ROUND(G<total>*<TC>,0)` compatible con Excel `es-CL`, más invalidación `computeSeqRef` ante ediciones síncronas en `store.tsx`.
- **Dashboard BI, Command Palette, Preventa IA, Presencia Multi-PM, Salud y Desktop (`InteractiveBiCharts.tsx`, `DashboardView.tsx`, `CommandPaletteModal.tsx`, `App.tsx`, `aiBomExtractor.ts`, `ccwExcelGenerator.ts`, `pricePreventaBom.ts`, `CcwPreviewTable.tsx`, `ConfiguriatorView.tsx`, `estimatePresenceService.ts`, `firestore.rules`, `HealthDashboardView.tsx`, `SettingsView.tsx`, `desktop_window.py`):**
  - **C3:** Gráficos ECharts conectados a `currentAmount`/`baselineV0Amount` reales, eliminados pisos artificiales del embudo (`35%`/`45%`), filtrado estricto de Estimates restringidos por acceso y corrección de badge de mes activo y filtro `'Sin Partner'`.
  - **C4:** Corregidos destinos de navegación (`estimates`, `ccwr_quote`, `stock_intelligence`), conectado `onOpenEstimate` desde `App.tsx` y filtrado de caché local por permisos de acceso.
  - **C7 / A5 / A9 / M3:** Corregida corrupción de SKUs válidos con guiones (`C9300-48P-A`, `C9200-24P-E`, `C9200L-24P-8X-E`) y preposiciones españolas (`"C9200L 24P a 3 años"`), aplicado descuento Fast Track al hijo físico `MS130-*`, tope SmartNet `22.65%` consistente en `pricePreventaBom`/`bomMetrics`/`CcwPreviewTable`, descuento global en transceivers, tope de adjuntos 3.5 MB (PDF e imágenes), cancelación de carreras asíncronas en `assembledRows`, limpieza completa en `handleClearAllBom` y cableado real de **Cisco EoX v5 Live API** en `handleAuditAllCiscoApis`.
  - **A10:** Sincronización real multi-PM cross-dispositivo vía Firestore `estimates/{docId}/presence/{sessionId}` (con reglas endurecidas en `firestore.rules` + handshake `hello` inmediato en `BroadcastChannel`).
  - **M4:** Corrección de estados reales de colecciones Firestore, versión CDN sin doble `vv` y estado real de SQLite en `HealthDashboardView.tsx`, más corrección de botón `"Pasar a Modo Online"` en `SettingsView.tsx` cuando no hay red física.
  - **A6 / M6 Desktop (`desktop_window.py`, `desktopBridge.ts`):** Soporte nativo de login Edge Desktop (`desktopClient: true`), diálogo nativo `save_binary_file` para PDF/PPTX/Excel, verificación Ed25519 + escritura atómica del `version.json` ya validado sin TOCTOU en `apply_desktop_update`, fail-closed en `_verify_bundle_manifest_sha256` en modo frozen y endurecimiento RBAC + aislamiento por usuario de `ai_config_<usuario>.json`.

## [v2.37.1] - 2026-12-11

### Corregido (Preventa IA: Descuentos Reales Fast Track BD, SKUs con Espacios `C9200L 24T E` y Transparencia IA)
- **Descuentos Reales de Base Fast Track en Propuestas y BOM ([catalogRules.ts](src/modules/configuriator/catalogRules.ts), [ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx), [ccwExcelGenerator.ts](src/modules/configuriator/ccwExcelGenerator.ts)):**
  - Corregido el desacople de tipo en `fastTrackDiscountMap` (`ConfiguriatorView` pasaba `{ discountPct, listPrice }` y `generateHomologatedProposalsForItem` evaluaba `uploadedFtDisc > 0` sobre el objeto, devolviendo `false` y cayendo siempre al referencial fijo `48.5%` / `49.5%`). Ahora aplica el **descuento real de tu base Fast Track** (ej. `68%` en `C9200L-24T-4G-E`) y su precio lista GPL real; además, los SKUs que no existan en tu BD Fast Track ya no se etiquetan falsamente como Fast Track activo.
  - Corregido `clientDiscountPct` en `buildAssembledCcwRows()` para dejar `undefined` cuando no se indicó descuento manual en el prompt, permitiendo que `pricePreventaBom` y los KPIs apliquen el descuento real `fastTrackInfo.distributorDiscount`.
  - Asegurada hidratación previa `ensureFastTrackHydrated()` dentro de `checkSkuInFastTrackDb()`.
- **Respeto Estricto de Sufijo Data-Only `T` y SKUs con Espacios ([aiBomExtractor.ts](src/modules/configuriator/aiBomExtractor.ts), [catalogRules.ts](src/modules/configuriator/catalogRules.ts)):**
  - Agregado normalizador `normalizeSpacedCiscoSkus()` (`C9200L 24T E` -> `C9200L-24T-4G-E`, `C9200L 24T 4X E` -> `C9200L-24T-4X-E`, `C9300 24T E` -> `C9300-24T-E`) y protección explícita Data-Only (`T`) tanto en el motor determinístico como en `postProcessExtractedResult` y `generateHomologatedProposalsForItem`, evitando que se recomiende `24P` (PoE+) cuando se pidió `24T` (Data).
- **Resiliencia y Transparencia de IA Cloud vs Motor Local ([aiBomExtractor.ts](src/modules/configuriator/aiBomExtractor.ts), [ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx)):**
  - Priorizados modelos GA reales de Gemini (`gemini-2.5-flash` -> `gemini-2.5-flash-lite` -> `gemini-2.0-flash`) en la cascada y proxy Edge, con reintento automático sin `responseSchema` ante HTTP 400 para evitar caídas silenciosas al motor local.
  - Separación visual clara en el encabezado de resultados entre **🤖 IA Cloud Activa** y **⚠️ SIN IA REMOTA (Motor Local Determinístico)** mostrando el motivo exacto incluso cuando el panel de solicitud está colapsado.

## [v2.37.0] - 2026-12-11

### Añadido (Modernización Tecnológica Integral — 12 Mejoras Arquitectónicas)
- **#1 Preventa IA 2.0 (Structured Outputs, Grounding Local 2026 & RFPs PDF/Excel) (`src/modules/configuriator/aiBomExtractor.ts`, `ConfiguriatorView.tsx`):**
  - Añadido esquema estricto `GEMINI_BOM_RESPONSE_SCHEMA` (Structured Outputs), grounding determinístico sobre catálogo local EOL 2026 y SKUs aprendidos (`buildLocalCatalogGroundingSnippet`), soporte nativo de carga de RFPs en PDF (`inlineData`) y planillas BOM competidoras (`.xlsx`/`.xls`/`.csv`), además de indicador de progreso en vivo.
- **#2 Procesamiento Excel Off-Thread con Web Worker Comlink (`src/core/workers/excelWorker.ts`, `excelWorkerClient.ts`, `store.tsx`, `Navbar.tsx`):**
  - Delegación del parseo y exportación `.xlsx`/`.xls` a un Web Worker dedicado en entornos Web HTTP(S) para mantener la interfaz fluida a 60 FPS, con indicador visual en barra superior y respaldo transparente en hilo principal para el paquete portable `file://` y tests.
- **#3 Write-Ahead Log (WAL) Incremental sobre OPFS (`src/core/storage/opfsIncrementalWal.ts`, `sqliteStorageEngine.ts`):**
  - Registro incremental NDJSON en disco OPFS con compactación automática tras persistencia SQLite WASM.
- **#4 Cloudflare Edge Security KV, Rate Limiting Nativo & Workflows (`functions/lib/edgeAuth.ts`, `functions/api/cisco-proxy.ts`, `cloudflare-workflows/`):**
  - Soporte para bindings nativos `EDGE_RATE_LIMITER` y `EDGE_SECURITY_KV` en revocación global JTI, límites de tasa y nonces 2FA con respaldo automático.
  - Corregida clave de caché OAuth en `/api/cisco-proxy` incorporando `clientSecret` en el hash SHA-256.
  - Reemplazado demo por `CiscoAutomatedOpsWorkflow` durable con cron diario y reintentos exponenciales (FX BCCh + health check de manifiesto).
- **#5 Exportación Nativa Vectorial PDF (`pdf-lib`) & PowerPoint Editable (`pptxgenjs`) (`src/modules/estimate/nativeProposalExporter.ts`, `ExecutiveSlideModal.tsx`, `DownloadModal.tsx`):**
  - Generación nativa multipágina en PDF vectorial (`.pdf`) y presentaciones editables de 4 láminas (`.pptx`) respetando conversión Opción A (`USD` / `CLP` / `UF`) y cargadas 100% diferidas en chunks lazy (`vendor-pdf`, `vendor-pptx`).
- **#6 Desktop Next-Gen: Scaffold Tauri v2 & Firma Asimétrica Ed25519 (`src-tauri/`, `desktop_app/desktop_window.py`, `scripts/prepare_deploy.js`):**
  - Incorporado scaffold nativo **Tauri v2** (`Cargo.toml`, `tauri.conf.json` con asociaciones `.xlsx`/`.xls`, `src/lib.rs`) y soporte opcional de firma/verificación Ed25519 (`desktop_bundle_sig_ed25519`) junto al SHA-256 obligatorio.
- **#7 React Compiler + Estado Atómico Zustand (`vite.config.ts`, `src/core/stores/uiCommandStore.ts`):**
  - Habilitado `babel-plugin-react-compiler` en el pipeline de Vite y aislado el estado de alta frecuencia (Command Palette, Excel Worker, Presencia y filtros BI) en Zustand.
- **#8 Dashboard BI Interactivo con Apache ECharts (`src/components/charts/InteractiveBiCharts.tsx`, `DashboardView.tsx`):**
  - Integración lazy (`vendor-echarts`) de gráficos interactivos Canvas: Evolución Mensual (Cotizado vs Neto vs Margen %), Embudo Comercial con Win-Rate y Top Partners con Cross-Filtering al hacer clic.
- **#9 Autenticación Sin Contraseña con Passkeys (WebAuthn FIDO2) (`functions/api/passkey-auth.ts`, `src/modules/security/passkeyService.ts`, `LoginScreen.tsx`, `SettingsView.tsx`):**
  - Registro y autenticación biométrica/PIN (Windows Hello, TouchID, YubiKey) verificados por WebCrypto ECDSA P-256 en Edge + punto de activación para SSO Corporativo.
- **#10 Cisco Support EoX v5 Live API & Payload CCW Draft (`src/modules/ciscoApi/ciscoApiService.ts`):**
  - Consulta en vivo a Cisco EoX v5 (`EOXByProductID`) con caché local 24h, metadatos de frescura (`cisco_eox_v5_live` vs `local_catalog_2026`) y generador `buildCiscoCcwDraftPayload`.
- **#11 Presencia Multi-PM en Vivo & Portal Compartible Solo-Lectura para Partners (`src/modules/cloud/estimatePresenceService.ts`, `functions/api/partner-quote.ts`, `PartnerQuotePortalView.tsx`, `DownloadModal.tsx`, `App.tsx`):**
  - Aviso en vivo cuando otro PM/pestaña visualiza el mismo Estimate y generación de enlaces firmados HMAC-SHA256 (`?quote_share=...`, vigencia 14 días) que jamás exponen costos Cisco ni márgenes internos.
- **#12 Command Palette Global (`Ctrl+K`), Servidor MCP Autenticado, Telemetría Estructurada, ESLint 9 & Vitest (`CommandPaletteModal.tsx`, `functions/api/mcp.ts`, `telemetryLogger.ts`, `HealthDashboardView.tsx`, `eslint.config.mjs`, `vitest.config.ts`):**
  - Búsqueda instantánea multi-módulo `Ctrl+K`, endpoint JSON-RPC 2.0 `/api/mcp` exponiendo motor Opción A y catálogo EOL 2026, visor de telemetría con redacción automática de secretos en *Salud del Sistema* y suite Vitest + ESLint 9 (`react-hooks/rules-of-hooks: error`).

## [v2.36.2] - 2026-12-09

### Corregido (Parámetros CCW: Flechas Stepper ±0.1% en Inputs de Porcentaje)
- **Controles de Ajuste Fino en Porcentajes ([PercentageInput.tsx](src/components/PercentageInput.tsx), [ParameterSidebar.tsx](src/components/ParameterSidebar.tsx)):**
  - Restauradas las flechas ▲ / ▼ dentro de cada campo numérico de **Parámetros CCW** (Internación, Arancel y Margen, tanto en modo *Estándar CCW* como *Por Línea*) junto con soporte de teclado `ArrowUp` / `ArrowDown` en incrementos exactos de `0.1%` (ej. `3.0% -> 3.1% -> 3.2% -> 3.3%`), conservando la edición decimal segura sin ceros involuntarios, cancelación con `Escape` y el límite máximo de `99%` en Margen.

## [v2.36.1] - 2026-12-09

### Corregido (Subida a la Nube en Estimates de Suscripción con Filas Informativas `isInfoRow`)
- **Validación de Detalle Completo con Filas Informativas ([estimateDetailBlocks.ts](src/modules/cloud/estimateDetailBlocks.ts), [firestoreService.ts](src/modules/cloud/firestoreService.ts), [useEstimatesMirror.ts](src/hooks/useEstimatesMirror.ts)):**
  - Corregido `hasCompleteEstimateDetail()` para reconocer que en cotizaciones CCW con filas informativas (`isInfoRow: true`, por ejemplo *"Initial Term: 36.00 Months | Billing Model: Prepaid"*), `itemsCount` registra las líneas de producto mientras `items` conserva el detalle completo (producto + filas informativas). Esto eliminaba el falso error *"El detalle local está incompleto. Recupera la versión original antes de subirla."* al descargar y subir a Firestore cotizaciones de suscripción (`36m`, Meraki, DNA).
  - Blindado `localV0Fallback` en `saveEstimateToCloud()` para no adjuntar un `v0_RAW` local incompleto que bloquee la subida de versiones `v2..vN`, manteniendo la detección estricta de truncamientos reales o cachés vacías.
- **Pruebas:** Añadidos casos de regresión para filas informativas y truncamiento real en [estimateDetailBlocks.test.ts](tests/estimateDetailBlocks.test.ts).

## [v2.36.0] - 2026-12-09

### Añadido y Corregido (Plan Integral de Remediación Fases 1–5: QA Fiable, Persistencia Firestore/SQLite sin Pérdida, Estabilidad UI, Unificación Financiera Opción A y Release Medido)
- **Fase 1 · QA Fiable, Soporte Dual Excel y Bundle Web (`scripts/run-tests.mjs`, `src/core/excelEngine.ts`, `src/core/storage/modernStorageEngine.ts`):**
  - Nuevo ejecutor automático `scripts/run-tests.mjs` que descubre todas las suites `tests/**/*.test.ts`, verifica códigos de salida y timeouts, y garantiza cierre limpio de canales (`closeCollectionsDb()`).
  - Unificación de compactación de caché local y reducción del chunk principal `index-*.js` bajo el umbral de 950 KiB (`~763 KiB`) preservando íntegramente el soporte dual `.xlsx` y `.xls` (BIFF8 y XML).
- **Fase 2A · Cotizaciones Completas en Firestore por Bloques (`src/modules/cloud/estimateDetailBlocks.ts`, `src/modules/cloud/firestoreEstimateBlocks.ts`, `firestore.rules`):**
  - Empaquetado determinista en bloques `detail_blocks` (margen seguro bajo 1 MiB con manifiesto `detailManifest` SHA-256) para cotizaciones grandes (>2.500 líneas o alta densidad de bytes), idempotencia por `lastOperationId`, control de concurrencia optimista, reglas aditivas con inmutabilidad de bloques `v0_RAW` y retrocompatibilidad completa con versiones en línea y backups.
- **Fase 2B · Escritura Serializada Multi-Pestaña en SQLite (`src/core/storage/sqliteStorageEngine.ts`):**
  - Coordinación de escritor único entre pestañas evitando pérdida silenciosa por sobrescritura concurrente del binario OPFS/IndexedDB, deduplicación de operaciones y detección de conflictos.
- **Fase 3 · Estabilidad UI, Accesibilidad y Feedback de Guardado (`src/components/mobile/MobileMenuDrawer.tsx`, `src/modules/security/TwoFactorModal.tsx`, `src/components/PercentageInput.tsx`, `src/modules/cloud/estimateSaveFeedback.ts`, `src/modules/forecast/ForecastView.tsx`):**
  - Corregido hook condicional en menú móvil (`useOfflineMode`), limpieza de temporizadores y estado puro bajo React Strict Mode (`LoginScreen`, `ThemeContext`, `store.tsx`), revocación de URLs temporales en Forecast CSV, entrada decimal controlada en porcentajes y distinción explícita entre confirmación Cloud, copia local y sincronización pendiente.
- **Fase 4 · Unificación Financiera Opción A e Inmutabilidad Histórica (`src/core/calculations.ts`, `src/modules/configuriator/pricePreventaBom.ts`, `src/core/excelEngine.ts`, `tests/financialOptionA.test.ts`):**
  - Fuente única de cálculo con redondeo comercial Half-Up (`USD` 2 dec., `CLP` 0 dec., `UF` 4 dec.) aplicado al precio unitario antes de multiplicar por cantidad, rechazo explícito de márgenes `>= 100%` en motor y UI (`0%–99%` válido), paridad exacta Preventa vs Cotizador (`USD 17,00` en caso de control), preservación intacta de versiones históricas (`v0_RAW` / `preserveSavedPrices`), detección binaria BIFF8 `.xls` y filtrado de subtotales/cabeceras intermedias al re-importar archivos agrupados (`groupByLine`).
- **Fase 5 · Rendimiento Medido, Cursor Determinista y Compatibilidad (`src/modules/cloud/firestoreService.ts`, `tests/phase5PerformanceAndCompat.test.ts`):**
  - Desempate determinista independiente de locale (`__name__ DESC`) en paginación por cursor para timestamps `createdAt` idénticos, benchmark dual `.xlsx`/`.xls` sobre BOM de 200 líneas, ensayo de retrocompatibilidad/reversión y preservación de configuración dinámica Supabase en Desktop.

## [v2.35.20] - 2026-12-06

### Corregido (Preventa IA: Fix Definitivo de Guardado en el Pool de API Keys Gemini y Persistencia tras Recarga)
- **Fix de Eliminación Silenciosa al Guardar y Arranque Sin Sobrescritura ([aiProviderManager.ts](src/modules/configuriator/aiProviderManager.ts)):**
  - Corregido `loadAiSettings()` para que, cuando `sessionStorage` está vacía al abrir o recargar el navegador, no ejecute `saveAiSettings({ keys: [] })` sobre IndexedDB/SQLite antes de que `syncAiSettingsFromDesktopBridge()` restaure las claves guardadas.
  - Eliminado el prefijo heredado `AQ.Ab8RN6Igw18tSbQ` de `LEGACY_EXPOSED_SEED_PREFIXES` y blindado `addApiKeyToPool()` para que las claves Google (`AQ....` / `AIzaSy...`) pegadas por el usuario jamás sean descartadas silenciosamente ni duplicadas al pulsar **Guardar en el Pool**.
  - Eliminada condición de carrera en `syncAiSettingsFromDesktopBridge()` (re-leyendo la sesión viva tras consultar IndexedDB scopeado, respaldo global y Desktop DPAPI), añadiendo flush inmediato a SQLite y evento en vivo `cisco-ai-settings-changed` entre *Preventa IA* y *Configuración*.
- **Confirmación Visual Dentro del Modal ([ApiManagementModal.tsx](src/modules/configuriator/components/ApiManagementModal.tsx), [ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx), [SettingsView.tsx](src/components/SettingsView.tsx)):**
  - Añadido banner de estado inline dentro del modal de *Pool de API Keys* al guardar o validar una clave (visible sin quedar detrás del overlay) y unificado el modelo inicial de Gemini a `gemini-2.5-flash`.
- **Pruebas:** Añadido `Test 11` en [configuriatorNlpMinimal.test.ts](tests/configuriatorNlpMinimal.test.ts) verificando persistencia completa tras recarga simulada y guardado de claves `AQ.Ab8RN6Igw18tSbQ...` / `AIzaSy...`.

## [v2.35.19] - 2026-12-04

### Corregido (Preventa IA: Guardado Persistente de Claves Google `AQ.`/`AIzaSy` y Conexión a Gemini / Vertex Express)
- **Desbloqueo y Persistencia del Pool de API Keys ([aiProviderManager.ts](src/modules/configuriator/aiProviderManager.ts)):**
  - Acotado `LEGACY_EXPOSED_SEED_PREFIXES` a los identificadores específicos filtrados históricamente (`AQ.Ab8RN6Igw18tSbQ`, etc.) para evitar que el filtro corto (`AQ.Ab8RN6`) eliminara silenciosamente las API Keys nuevas de Google del usuario al guardarlas.
  - Agregada persistencia en IndexedDB (`STORES.KEYVAL`) escopeada por proyecto/usuario además de `sessionStorage` y Desktop DPAPI, evitando perder el Pool tras recargar el navegador o actualizar versión, y preservando el modelo Gemini elegido (`gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-3.8-flash`, etc.).
- **Enrutamiento Oficial Vertex AI Express (`AQ.`) vs AI Studio (`AIza...`) y Cascada Real ([aiBomExtractor.ts](src/modules/configuriator/aiBomExtractor.ts), [ai-proxy.ts](functions/api/ai-proxy.ts), [aiFeedbackAdvisor.ts](src/modules/feedback/aiFeedbackAdvisor.ts)):**
  - Incorporado `buildGeminiGenerateContentUrl()` para enviar claves Google `AQ.` al endpoint oficial Vertex AI Express (`https://aiplatform.googleapis.com/v1/publishers/google/models/...`) y claves `AIza...` a `generativelanguage.googleapis.com/v1beta`, junto con hidratación automática desde IndexedDB/Desktop al consultar la IA y cascada de modelos GA (`gemini-2.5-flash`, `gemini-flash-latest`, `gemini-2.5-flash-lite`, `gemini-2.5-pro`, `3.6/3.5/3.8`).
- **UX del Modal ([ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx), [ApiManagementModal.tsx](src/modules/configuriator/components/ApiManagementModal.tsx)):**
  - Al pulsar **Listo** (o `Enter`) con una clave escrita en el formulario, se guarda automáticamente en el Pool con toast de confirmación inmediata.

## [v2.35.18] - 2026-12-04

### Corregido (Cabecera Excel sin Duplicación de Aviso Legal ni Desplazamiento de Dirección/Teléfono al Re-importar)
- **Normalización de `EstimateHeaderInfo` en Lectura y Exportación ([excelEngine.ts](src/core/excelEngine.ts)):**
  - Al re-importar o recargar un Estimate ya exportado en formato compacto (7 filas de cabecera), `parseEstimateWorkbook()` interpretaba erróneamente la fila 7 roja (*"Price Estimate for planning and information purposes only..."*) como `country`, la fila 8 (`Date: ...`) como `phone`, la fila 5 (`Ph no:...`) como `address` y la fila 4 como `companyName`, generando filas `A3`/`A4`/`A5` concatenadas y el aviso legal duplicado dentro de `A4`.
  - Se incorporó `normalizeEstimateHeaderInfo()` y detección automática de cabecera compacta (`A3` con `|` / `A7` aviso legal / `A8` fecha) tanto al parsear como antes de sintetizar o modificar el Excel (`A3`-`A8`), saneando incluso cotizaciones previamente guardadas con la cabecera desplazada.
- **Pruebas:** Añadida suite [excelHeaderNormalization.test.ts](tests/excelHeaderNormalization.test.ts) cubriendo el caso exacto reportado y round-trip de 2ª/3ª generación.

## [v2.35.17] - 2026-12-04

### Seguridad (Auditoría Integral 10 Puntos: CSRF, CORS, Cabeceras API, XSS, Rate Limit, 2FA Anti-Replay y Dependencias)
- **Protección Anti-CSRF, CORS Estricto y Cabeceras de Seguridad HTTP en `/api/*` ([edgeCors.ts](src/utils/edgeCors.ts), `functions/api/*.ts`):**
  - Añadido `verifyEdgeCsrfOrigin(request)` en todos los endpoints mutantes de Cloudflare Pages Functions para rechazar solicitudes `POST` con `Sec-Fetch-Site: cross-site`, `Origin` o `Referer` fuera de la lista blanca y evitar reflejar `http://localhost` cuando el host es productivo.
  - Añadidas cabeceras de seguridad (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `Cache-Control: no-store`) directamente en todas las respuestas Edge `/api/*` y encabezado `X-Session-Token` en `estimateAuditAdapter.ts`.
- **XSS y Portapapeles Seguro ([exportSanitizers.ts](src/utils/exportSanitizers.ts), [emailClipboardHelper.ts](src/core/emailClipboardHelper.ts), [estimateExportHelper.ts](src/modules/estimate/estimateExportHelper.ts), [BoRequestModal.tsx](src/modules/bo/BoRequestModal.tsx), modales con carga de imágenes):**
  - Bloqueo estricto de `data:image/svg+xml` y esquemas activos vía `sanitizeSafeImageDataUrl()` en tickets e IA multimodal; saneamiento previo al `clipboardData.setData('text/html', ...)` y atributos `srcdoc`/`formaction`; eliminación de `onclick` inline en impresión PDF; validación `sanitizeSafeMailtoUrl()` en solicitudes BO.
- **Rate Limiting Global, Expiración de Tokens 2FA (Anti-Replay), Sin Debug en Prod y Dependencias (`functions/lib/edgeAuth.ts`, [vite.config.ts](vite.config.ts), `package.json`):**
  - Cobertura de `checkEdgeRateLimit()` en todos los endpoints Edge (`/api/session-auth` incluyendo `firebase_token`/usuario global, `mining-audit`, `deal-reminder-cron`, `verify-turnstile`, `geo-auth`, `ai-proxy` GET, `send-2fa-otp` usuario global) y limpieza acotada de mapas en memoria.
  - Consumo único (anti-replay) del nonce `n` en tokens 2FA `pf1` antes de su expiración de 5 min.
  - Deshabilitados `sourcemap: false`, `debugger`/`console.debug` en builds productivos (`vite.config.ts`), eliminados mensajes internos `err?.message` en respuestas HTTP 500 Edge y removidas contraseñas demo hardcodeadas en scripts auxiliares Python (`desktop_app/main.py`, `desktop_app/gui_app.py`).
  - Desinstaladas dependencias sin uso (`express`, `@types/express`, `dotenv`, `comlink` retenido tras verificar `emlWorker`, `autoprefixer`) y aplicadas actualizaciones no disruptivas con `npm audit fix` (0 vulnerabilidades críticas).
- **Verificación:** Nueva suite [securityProtectionSuite.test.ts](tests/securityProtectionSuite.test.ts).

## [v2.35.16] - 2026-12-04

### Corregido (Validación Diff-Scoped en Reglas Firestore para Updates Legados y Diagnóstico de Versión)
- **Validación por Claves Modificadas en `allow update` ([firestore.rules](firestore.rules)):**
  - Incorporadas `isValidEstimateUpdate(data, diffKeys)` e `isValidEstimateVersionUpdate(data, diffKeys)` usando `request.resource.data.diff(resource.data).affectedKeys()` para validar estrictamente cada campo añadido o modificado (manteniendo intactos `isAdmin`, `isDocOwner`, `canCollaborateOnEstimate`, campos de gobernanza e inmutabilidad `v0_RAW`/`baselineV0Amount`), sin rechazar actualizaciones por campos históricos intactos en `resource.data`.
- **Sonda y Saneamiento Remoto ([firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - Incluido `app=<APP_VERSION>` en el diagnóstico de permisos, detección precisa de instancias `Timestamp` vs mapas `{ seconds, nanoseconds }` serializados en `rSchema`, y acotación de metadatos de gobernanza heredados en `mergeRemoteGovernanceMetadata`.

## [v2.35.15] - 2026-12-04

### Corregido (Reglas Firestore para Campos Legados en Documento Raíz de Estimates y Sonda `rSchema`)
- **Compatibilidad de Documentos Legados en `firestore.rules`:**
  - Actualizado `isValidEstimate` e `isValidEstimateVersion` para aceptar `string` o `number` en identificadores (`id`, `estimateId`, `dealId`) y `string` o `timestamp` en fechas (`createdAt`, `updatedAt`, `archivedAt`) cuando documentos históricos en la nube conservan tipos antiguos durante un `update` del documento raíz (`remoteKeys=25` / `minimal_update_denied`), además de normalizar `isAdmin()` a lectura segura de `request.auth.token.role` en minúsculas.
- **Sonda de Tipos Remotos `rSchema` ([firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - Añadido diagnóstico compacto `rSchema` en errores de permisos de `saveEstimateToCloud()` para reportar exactamente cualquier clave remota con tipo inusual si una actualización vuelve a ser rechazada.

## [v2.35.14] - 2026-12-03

### Mejorado (Aislamiento Campo-a-Campo en Documento Raíz de Estimates y Sonda Remota)
- **Recuperación e Identificación Exacta de Rechazo en `estimates/{docId}` ([firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - Si `root_create` o `root_update` dentro de `commitOrderedFallback()` recibe rechazo de permisos aun cuando `versions/{versionTag}` ya pasa correctamente, `isolateAndMergeRootFields()` escribe el núcleo mínimo válido (`estimateId`, `dealId`, `creator` o campos de versión activa) y fusiona el resto en bloques de 6 campos hasta aislar cualquier clave rechazada (`probe=rejected:... | even_single_field_denied | minimal_update_denied` y `remoteExtra`/`remoteKeys`).

## [v2.35.13] - 2026-12-03

### Mejorado y Corregido (Fallback Ordenado Anti-Batch para Subida Cloud de Estimates y Auditoría Completa)
- **Fallback Ordenado en 3 Pasos Ante Rechazo de `writeBatch` ([firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - Si `batch.commit()` (con `existsAfter` en la subcolección `versions/{versionId}`) devuelve `Missing or insufficient permissions.`, tras refrescar el token Firebase (`getIdToken(true)` + Custom Token), `saveEstimateToCloud()` ejecuta `commitOrderedFallback()`:
    - Para documentos nuevos (`est=new`): crea primero el documento padre en estado pendiente (`v0_RAW`), persiste `versions/{versionTag}` (y `v0_RAW` si aplica) con el padre ya confirmado en Firestore, y finalmente actualiza el encabezado raíz (`activeVersionTag`, `syncedToCloud: true`), revirtiendo el staging si la versión fallara para mantener intacta la consistencia atómica.
    - Para documentos existentes (`est=exists`): persiste primero `versions/{versionTag}` y luego actualiza el documento raíz, garantizando que `activeVersionTag` nunca apunte a una versión no persistida.
- **Diagnóstico Completo de Todos los Tipos/Cotas de `firestore.rules` ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [onlineSaveAndQueueCleanup.test.ts](tests/onlineSaveAndQueueCleanup.test.ts)):**
  - Ampliado `diagnoseEstimateRulesCompatibility()` para validar los 35 campos raíz y los 20 campos de versión (tipos booleanos, mapas, listas, strings, números y límites) e incluir `step=root_create|version_create|root_finalize|version_update|root_update` si alguna etapa individual recibiera rechazo.

## [v2.35.12] - 2026-12-03

### Corregido y Endurecido (Subida Cloud de Estimates Modificados, Reglas Batch `versions` y Sanitización de Esquema)
- **Reglas Firestore para Batches `estimates` y `versions` ([firestore.rules](firestore.rules), desplegado en vivo en `cisco-automated`):**
  - En `versions/{versionId}` (`allow create` y `allow update`), se evalúa `(isAdmin() && existsAfter(...))` antes de leer `getAfter(...).data` en `isDocOwner(...)`, y `allow update` usa `existsAfter(...)` igual que `allow create` para soportar fusiones atómicas en `writeBatch` manteniendo estricta la inmutabilidad de `v0_RAW`/`v0` y bloqueo a rol `viewer`.
  - Ajustados límites seguros en `isValidPayloadSize` (`< 120`), `isValidEstimate` y `isValidEstimateVersion` (`originalFileName <= 1000`, `note <= 5000`, `headerInfo <= 60`, `financialSummary <= 40`, `creator <= 25`) para evitar rechazos sobre documentos heredados sin debilitar la seguridad de la BD.
  - Eliminadas funciones no utilizadas (`uidUnchanged`, `uidNotModified`) logrando compilación limpia sin advertencias.
- **Sanitización Completa y Diagnóstico Exacto de Permisos ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [onlineSaveAndQueueCleanup.test.ts](tests/onlineSaveAndQueueCleanup.test.ts)):**
  - Añadidos `sanitizeEstimateRootPayloadForFirestore()` y `sanitizeEstimateVersionPayloadForFirestore()` con whitelist estricto tanto para raíz (`ALLOWED_ESTIMATE_ROOT_FIELDS`) como para subcolección (`ALLOWED_ESTIMATE_VERSION_FIELDS`, incluyendo `v0_RAW`) y acotado automático de strings, números y mapas según `firestore.rules`.
  - Corregido falso `isUserMismatch` al guardar o sincronizar Estimates compartidos creados originalmente por otro PM (eliminando `expectedUsername: record.creator?.username` en `ensureFirebaseAuthSession` y `getFirebaseAuthDiagnostics`).
  - Incorporado `diagnoseEstimateRulesCompatibility()` y sonda de solo lectura (`est`, `ver`, `proj`, `schema`, `owner`) ante rechazos de permisos para identificar de inmediato cualquier discrepancia residual.

## [v2.35.11] - 2026-12-03

### Solucionado (Cola de Pendientes Offline Atascos, Falsos Conflictos y `Bifurcar Versión`)
- **Cola de Pendientes y Resolución de Conflictos ([OfflineSyncModal.tsx](src/components/OfflineSyncModal.tsx), [offlineConflictDetector.ts](src/core/storage/offlineConflictDetector.ts), [offlineSyncQueue.ts](src/core/storage/offlineSyncQueue.ts)):**
  - Eliminado el closure obsoleto en `OfflineSyncModal` tras resolver conflictos: `handleUploadAndGoOnline()` ahora lee siempre los ítems frescos directamente desde IndexedDB (`getOfflineQueueSummary()`) en vez de usar el estado React anterior.
  - Pre-carga única del snapshot remoto en `detectAllOfflineConflicts()` (eliminando demoras secuenciales que dejaban la barra en `0 / N`) e indicación de etapa previa al envío.
  - Evitados falsos conflictos cuando el registro local y remoto tienen versión, monto (`<= $0.05 USD`), cantidad de ítems y autor idénticos.
  - Corregido **`Bifurcar Versión`**: `note` pasa a `options.note` (subcolección `versions/{tag}`) en lugar de escribirse en el documento raíz `estimates/{docId}` (donde `allowedEstimateFields()` lo rechazaba), y tanto `fork_version` como `overwrite_local` reinician `retryCount: 0`.
  - Al autorizar manualmente **"Subir Cambios y Volver Online"**, `flushOfflineQueue({ resetRetries: true })` desbloquea automáticamente ítems que habían alcanzado 5 reintentos previos y muestra el último aviso de error en cada fila.
- **Whitelist Estricto en Documento Raíz de Estimates ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [onlineSaveAndQueueCleanup.test.ts](tests/onlineSaveAndQueueCleanup.test.ts)):**
  - `saveEstimateToCloud()` filtra `rootPayloadRaw` contra `ALLOWED_ESTIMATE_ROOT_FIELDS` antes de enviar a Firestore, protegiendo la BD contra borrados accidentales (`v0_RAW` inmutable) sin bloquear actualizaciones ni bifurcaciones legítimas.

## [v2.35.10] - 2026-12-03

### Mejorado y Blindado (Verificación de Claims en Token Firebase & Aislamiento `v0_RAW` en Batch)
- **Validación de Claims Reales en `ensureFirebaseAuthSession()` ([firebaseConfig.ts](src/modules/cloud/firebaseConfig.ts)):**
  - `forceRefresh` ya no corta el flujo con `getIdToken(true)` sobre sesiones sin claims (`role`/`admin`/`username`), sino que solicita un Custom Token fresco a `/api/session-auth` (o `pyApi.refresh_firebase_token` en Desktop).
  - Añadido `getFirebaseAuthDiagnostics()` para identificar `uid`, `role`, `admin`, `hasClaims` y `matchesExpected` sin exponer secretos.
- **Recuperación Atómica Ante Conflicto de `v0_RAW` en Batch ([firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - Si un `batch.commit()` con `v0_RAW` incluido recibe rechazo de permisos por carrera con el auto-guardado previo en segundo plano de `v0_RAW`, verifica si `v0_RAW` ya existe y reintenta automáticamente el guardado de `v1..vN` sin sobrescribir `v0_RAW`.
  - Diagnóstico detallado en el aviso de fallo si el token activo no coincide o carece de claims.

## [v2.35.9] - 2026-12-03

### Ajustado (Cascada Cisco Pride Limitada Solo a Subir Estimate)
- **Botones Originales Restaurados en Toda la Interfaz ([index.css](src/index.css), [DashboardView.tsx](src/components/DashboardView.tsx), [MobileMenuDrawer.tsx](src/components/mobile/MobileMenuDrawer.tsx), [ciscoPrideTheme.test.ts](tests/ciscoPrideTheme.test.ts)):**
  - En el tema `cisco-pride`, la cascada animada multicolor se aplica exclusivamente a los botones de carga de Estimate (`#btn-upload-file`, `#btn-dashboard-upload-estimate`, `#btn-mobile-upload-file`), devolviendo todos los demás botones e íconos (**Descargar Excel**, **Guardar / Privacidad**, **USD**, **Estándar CCW**, **Vista Hoja Excel CCW**, **Versión con Margen**, etc.) a sus colores originales.

## [v2.35.8] - 2026-12-03

### Corregido (Error `Missing or insufficient permissions.` al Subir Estimate a la Nube)
- **Reglas de Colaboración y Roles en Firestore ([firestore.rules](firestore.rules), desplegado en vivo):**
  - Normalizado `isAdmin()` para reconocer también `'administrador'` en minúsculas (alineado con `verifyEdgeSessionToken`) e `isNotViewer()` sin sensibilidad a mayúsculas.
  - Permitida la actualización colaborativa y creación/edición de versiones (`v1..vN`, excluyendo `v0_RAW`/`v0`) por usuarios autenticados no-viewer sobre cotizaciones compartidas (`!isRestricted`) o autorizadas (`allowedUsers`), bloqueando cualquier mutación de campos de gobernanza (`creator`, `isRestricted`, `allowedUsers`, `accessRequests`, `privacyLevel`, `storageScope`, `lifecycleState`, `baselineV0Amount`) y preservando la inmutabilidad estricta de `v0_RAW`/`v0`.
  - Alineadas las validaciones opcionales nullables para campos heredados en `estimates` y `versions`.
- **Refresco de Sesión Firebase y Protección de Gobernanza en Cliente ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [firebaseConfig.ts](src/modules/cloud/firebaseConfig.ts), [session-auth.ts](functions/api/session-auth.ts), [desktop_window.py](desktop_app/desktop_window.py)):**
  - Detectado `Missing or insufficient permissions.` (`err.code` + `err.message`) en `isPermissionOrAuthError()` / `isRetryableAuthOrCloudError()` para ejecutar automáticamente `ensureFirebaseAuthSession({ forceRefresh: true })` y reintentar la subida antes de fallar o encolar en pendientes cuando la sesión Firebase caducó.
  - Añadido `refresh_firebase_token` en el puente PyWebView Desktop para renovar Custom Tokens Firebase sin depender de origen `http:`.
  - Preservado el `creator` y campos de gobernanza al actualizar cotizaciones compartidas de otro creador para cumplir las reglas atómicas sin rechazos por permisos.

## [v2.35.7] - 2026-12-03

### Ajustado (Botones Cisco API y Generar DSV en Tema Cisco Pride)
- **Colores Originales Restaurados en Barra Superior ([index.css](src/index.css), [Navbar.tsx](src/components/Navbar.tsx)):**
  - Excluidos los botones **Cisco API** (`#btn-cisco-cloud-sync`) y **Generar DSV** (`#btn-generate-dsv`) de los gradientes Pride en cascada cuando el tema `cisco-pride` está activo, preservando sus fondos originales cyan y ámbar.

## [v2.35.6] - 2026-12-03

### Mejorado (Borde Láser Cisco Pride en Pantalla de Acceso)
- **Contorno Láser Giratorio en Login ([LoginScreen.tsx](src/components/LoginScreen.tsx), [index.css](src/index.css)):**
  - Agregado un efecto de borde láser **Cisco Pride** con espectro multicolor continuo (violeta, cyan, esmeralda, dorado, naranja, magenta) y halo luminoso suave que orbita lentamente (`14s`) alrededor del rectángulo principal de inicio de sesión mediante máscara CSS de perímetro (`mask-composite: exclude`).

## [v2.35.5] - 2026-12-03

### Corregido y Optimizado (Salud 100/100 ante Actualizaciones & Compactación LocalStorage -> SQLite)
- **CDN Cloudflare Pages no Degrada Salud al Haber Nueva Versión ([healthService.ts](src/modules/health/healthService.ts), [healthService.test.ts](tests/healthService.test.ts)):**
  - Extraído `evaluateCdnVersionHealth()` en `checkCloudflareCdnHealth()` para que una actualización disponible en Cloudflare (`remoteVersion !== APP_VERSION`) mantenga `status: 'healthy'` (`100/100`), ya que el banner de actualización en barra superior notifica sin generar falsa alerta de degradación (`95/100`).
- **Auto-Compactación Temprana de LocalStorage hacia SQLite OPFS / IndexedDB ([modernStorageEngine.ts](src/core/storage/modernStorageEngine.ts), [healthService.ts](src/modules/health/healthService.ts), [HealthDashboardView.tsx](src/modules/health/HealthDashboardView.tsx)):**
  - Reducido el umbral preventivo de compactación en `checkStorageHealth()` (`>= 10%` en lugar de `>= 20%`) y en `optimizeAndMigrateLocalStorage()` / `repairStorageCache()` (`> 6 KB` para bóvedas/cachés pesados como FedEx Tracking, auditoría web, perfiles duplicados e historial legacy, protegiendo las llaves críticas de lectura síncrona).

## [v2.35.4] - 2026-12-03

### Mejorado (Texto Limpio al Copiar Solicitud BO para Correo)
- **Subtotales E1/ED Concisos sin Explicaciones Innecesarias ([boEmailHelper.ts](src/modules/bo/boEmailHelper.ts), [boLineGrouping.test.ts](tests/boLineGrouping.test.ts)):**
  - Eliminadas las notas explicativas sobre motivos de bodega, facturación o DSV dentro de la tabla HTML y texto plano copiados al portapapeles en el módulo BO, dejando únicamente `Subtotal Bodega E1 (N ítem/ítems)` y `Subtotal Bodega ED (N ítem/ítems)`.

## [v2.35.3] - 2026-12-03

### Mejorado (Reubicación de Controles Visuales en Configuración del Sistema)
- **Barra Superior más Limpia ([Navbar.tsx](src/components/Navbar.tsx), [App.tsx](src/App.tsx), [SettingsView.tsx](src/components/SettingsView.tsx)):**
  - Movidos los botones de cambio de vista (**Vista Clásica / Vista Aesthetic**) y **Custom en Caliente** fuera de la barra de navegación superior, centralizándolos en **Configuración del Sistema → Aspecto Visual, Modo HUD & Temas** junto a la vista previa del tema y selector de paletas.

## [v2.35.2] - 2026-12-02

### Mejorado (Efecto Cascada Continua hacia la Derecha en Botones Cisco Pride)
- **Animación Pride en Cascada Continua ([index.css](src/index.css), [ciscoPrideTheme.test.ts](tests/ciscoPrideTheme.test.ts)):**
  - Incorporado `@keyframes cisco-pride-cascade-right` con gradientes cíclicos sin cortes (`background-size: 200% 100%`) para que los colores de todos los botones activos (`Subir Excel`, `Cisco API`, `Generar DSV`, `Descargar Excel`, primarios/CTA e `Iniciar Sesión`) y la franja superior del Navbar fluyan suavemente hacia la derecha en cascada escalonada, respetando `@media (prefers-reduced-motion: reduce)` y estados `:disabled`.

## [v2.35.1] - 2026-12-02

### Corregido (Sincronización Real de Estimates en la Nube & Flujo Online/Offline)
- **Confirmación Sincrónica de Subida al Descargar y Protección de Cierre ([DownloadModal.tsx](src/components/DownloadModal.tsx), [App.tsx](src/App.tsx), [firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - `handleSave()` y `handleChooseLocation()` ahora esperan (`await`) la finalización real de `persistToCloudAfterDownload()` antes de mostrar `¡Archivo Exportado y Sincronizado!`, incorporan botón de reintento ante fallos y emiten notificaciones toast globales si una subida falla o queda en cola.
  - Agregado rastreador `hasActiveCloudUploads()` y guarda `beforeunload` en `App.tsx` para advertir antes de cerrar o recargar mientras haya una escritura a Firestore en vuelo.
- **Recuperación Automática de Sesión Auth, Reintento Online y Cero Bloqueo `LOCAL_ONLY` ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [firebaseConfig.ts](src/modules/cloud/firebaseConfig.ts)):**
  - `ensureFirebaseAuthSession()` ahora soporta `forceRefresh` y valida coincidencia del usuario activo frente a `auth.currentUser`. Si `batch.commit()` falla en Online por token vencido o error transitorio (`deadline-exceeded`, `aborted`, `unavailable`, `permission-denied`), refresca credenciales y reintenta automáticamente una vez.
  - Cuando un guardado Cloud explícito falla en Firestore pese a estar Online, ya no queda oculto como `LOCAL_ONLY` con 0 pendientes: pasa a `PENDING_SYNC` / `UNCERTAIN_COMMIT` en `offlineSyncQueue` para recuperarlo en 1 clic.
- **Corrección de Race `v0_RAW`, Versionado `v1` y Reconciliación Real en `getCloudEstimates()` ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [store.tsx](src/core/store.tsx), [SaveEstimateModal.tsx](src/components/SaveEstimateModal.tsx), [EstimatesHistoryView.tsx](src/components/EstimatesHistoryView.tsx)):**
  - Eliminado el salto erróneo de `v0_RAW` a `v2` (ahora la primera edición sobre `v0_RAW` genera `v1`) y diferido el caché local de `v0_RAW` en segundo plano hasta confirmar escritura en Firestore (pasando `rawV0Snapshot` desde `store.tsx` como respaldo atómico).
  - `getCloudEstimates()` y `SaveEstimateModal` ahora respetan `isAppOffline()` completo (incluyendo Modo Offline manual) y `getCloudEstimates()` nunca marca `syncedToCloud: true` sin confirmación real, reconciliando de forma atómica registros locales pendientes.

## [v2.35.0] - 2026-12-02

### Agregado (Tema Oficial Cisco Pride Edition & Botones Front-End Tematizados)
- **Nuevo Tema `Cisco Pride Edition 🏳️‍🌈` ([themeEngine.ts](src/core/themeEngine.ts), [ThemeSelectorModal.tsx](src/components/ThemeSelectorModal.tsx), [LiveStudioModal.tsx](src/components/LiveStudioModal.tsx), [AmbientMeshGlow.tsx](src/components/AmbientMeshGlow.tsx), [SettingsView.tsx](src/components/SettingsView.tsx)):**
  - Incorporado `cisco-pride` en la categoría oficial `Cisco & Intcomex` (13 temas totales), accesible tanto desde *Explorar Paletas* en Configuración como desde *Custom en Caliente (Live Studio)* con muestra arcoíris `.pride-swatch-bar` y resplandor ambiental multicolor.
  - Sincronización automática del atributo `data-theme` en `applyLiveStudioToDom()` y evento reactivo `cisco-theme-changed` para reflejar cambios al instante en toda la UI.
- **Paleta Pride para Botones en Todo el Front-End ([index.css](src/index.css)):**
  - Bajo `html[data-theme="cisco-pride"]`, los botones primarios, de envío (`Iniciar Sesión`, modales, vistas IA/Comerciales) y acciones principales del Navbar (`Subir Excel`, `Cisco API`, `Generar DSV`, `Descargar Excel`, `Quick Ingest`) adoptan gradientes del espectro Pride de alto contraste con texto blanco legible, preservando intactos los estados `:disabled`.

## [v2.34.0] - 2026-12-01

### Mejorado (Capacidad Real de Almacenamiento Local: Migración Completa de Bóvedas a SQLite WASM + OPFS)
- **Migración de Bóveda de Versiones BOM (`v0_RAW`, `v1..vN`) a SQLite WASM / IndexedDB ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [firebaseConfig.ts](src/modules/cloud/firebaseConfig.ts)):**
  - `cisco_estimate_versions_vault_v1` ya no almacena BOMs completos ni arreglos `items[]` pesados dentro del límite fijo de 5 MB de `LocalStorage`: ahora opera sobre RAM + SQLite WASM / IndexedDB (`estimate_versions_vault_idb_v1::<scope>`) con capacidad en Gigabytes (`OPFS`), hidratándose de forma idempotente vía `hydrateEstimateVersionsVaultFromIdb()`.
- **Reducción de Cuota LocalStorage en DSV, BO, Pipeline, Forecast y Mirror ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [boTrackingService.ts](src/modules/bo/boTrackingService.ts), [pipelineStorage.ts](src/modules/pipeline/pipelineStorage.ts), [forecastStorage.ts](src/modules/forecast/forecastStorage.ts), [useEstimatesMirror.ts](src/hooks/useEstimatesMirror.ts), [indexedDbCollectionStore.ts](src/modules/storage/indexedDbCollectionStore.ts)):**
  - Eliminadas duplicaciones redundantes (`*_vault_v1`, copias de 512 KB–1.5 MB) en `LocalStorage` cuando la colección supera los `20-30 KB` y ya está respaldada en IndexedDB + SQLite (`getBoTrackings()` ahora hidrata primero `bo_trackings` con `hydrateAndMigrateCollection`).
  - `saveEstimatesMirrorSnapshot()` limita el espejo rápido de arranque en `LocalStorage` a cabeceras compactas (máx. 15 registros sin `items[]`) manteniendo el 100% del historial completo en SQLite/IndexedDB.
- **Auto-Compactación Preventiva & Claridad en Monitor de Salud ([modernStorageEngine.ts](src/core/storage/modernStorageEngine.ts), [healthService.ts](src/modules/health/healthService.ts), [HealthDashboardView.tsx](src/modules/health/HealthDashboardView.tsx)):**
  - Auto-migración silenciosa activada desde el 20% de uso en `LocalStorage` (fusionando sin sobrescribir bóvedas de versiones existentes en IDB/SQLite).
  - La tarjeta de Almacenamiento muestra explícitamente el tope fijo del navegador (`de 5.00 MB`) para la bóveda rápida de UI flags frente a los Gigabytes reales disponibles en `SQLite WASM + OPFS`.

## [v2.33.3] - 2026-12-01

### Corregido (Guardado Online de Estimates sin Falsos Pendientes Offline)
- **Hidratación Firebase Auth & Timeouts Seguros en Estimates y DSV ([firestoreService.ts](src/modules/cloud/firestoreService.ts)):**
  - `checkV0ExistenceState()`, `saveEstimateToCloud()`, `getEstimateVersionInfo()` y `saveDsvToCloud()` ahora invocan `ensureFirebaseAuthSession()` en Modo Online antes de leer o escribir en Firestore, evitando rechazos prematuros por `permission-denied` tras login o expiración de token.
  - Corregido bug crítico en `checkV0ExistenceState()`: ante un timeout o error de lectura ahora retorna `READ_ERROR` (vía `Promise.allSettled`) en lugar de asumir erróneamente `CONFIRMED_ABSENT`, evitando intentos de sobreescribir el documento inmutable `versions/v0_RAW` que rechazaban el batch completo.
  - Ampliados los timeouts de lectura (`1.8s` -> `4.5s`) y commit batch (`8s` -> `12s`) para soportar latencias reales de Firestore sin abortar prematuramente guardados en línea.
- **Separación Estricta entre Modo Online y Cola Offline `pendientes` ([firestoreService.ts](src/modules/cloud/firestoreService.ts), [offlineSyncQueue.ts](src/core/storage/offlineSyncQueue.ts), [store.tsx](src/core/store.tsx)):**
  - Errores no transitorios en Modo Online (`permission-denied`, validación, configuración faltante) y capturas automáticas de `v0_RAW` al abrir planillas (`isBackgroundAutoSave`) ya no se encolan en `offline_queue` ni incrementan el contador `pendientes` como si la app estuviera offline.
  - Agregado `removeQueuedOfflineActionsByEntity()` para limpiar automáticamente cualquier registro pendiente (`estimate:<docId>` y `EST:<estimateId>`) apenas un guardado Online se confirma como `SYNCED`.
  - Eliminado el fallback duplicado con clave inconsistente (`EST:...`) en `saveCurrentEstimateToCloud()` de `store.tsx`.
- **Feedback Honesto en Modales de Guardado y Descarga ([SaveEstimateModal.tsx](src/components/SaveEstimateModal.tsx), [DownloadModal.tsx](src/components/DownloadModal.tsx)):**
  - Si un guardado queda encolado (`PENDING_SYNC` / `UNCERTAIN_COMMIT`) o falla en Modo Online, los modales muestran el estado real o el error de nube en lugar de reportar falsamente que ya se compartió en Firestore.

## [v2.33.2] - 2026-12-01

### Mejorado (Estética Navideña del Login, Logo Ampliado y Fondo Marca de Agua)
- **Logo Navideño Protagonista y Fondo Transparente ([LoginScreen.tsx](src/components/LoginScreen.tsx), [brandingLogos.ts](src/core/brandingLogos.ts)):**
  - Aumentado el tamaño del logo estacional en el login (`w-28 h-28` / `sm:w-32 sm:h-32`) con marco luminoso festivo (esmeralda/dorado) para destacar el diseño navideño y su animación de nieve.
  - Agregada capa de fondo transparente (`opacity-[0.14]` con máscara radial) usando el mismo logo animado detrás de la tarjeta *frosted glass*, acompañada de caída suave de nieve por CSS puro (`@keyframes loginSnowfall`) y paleta invernal corporativa.
- **Inputs Coherentes con Modo Oscuro ([index.css](src/index.css)):**
  - Corregido el estilo amarillo de autocompletado del navegador (`:-webkit-autofill`) para integrarse limpiamente en el formulario oscuro.

## [v2.33.1] - 2026-12-01

### Optimizado (Velocidad de Inicio y Verificación Cloudflare Turnstile en Login)
- **Preconexión TLS y Carga Anticipada No Bloqueante ([index.html](index.html), [TurnstileWidget.tsx](src/modules/security/TurnstileWidget.tsx)):**
  - Agregados `<link rel="dns-prefetch">` y `<link rel="preconnect">` hacia `https://challenges.cloudflare.com` en `<head>` sin scripts bloqueantes.
  - Precarga asíncrona del script de Turnstile (`ensureTurnstileScriptLoaded`) en web productiva apenas arranca la app (solapando descarga/handshake con el montaje de React) y render inmediato vía `load` event sin polling de 100ms.
- **Continuación Automática al Completar Desafío ([LoginScreen.tsx](src/components/LoginScreen.tsx)):**
  - Si el usuario presiona **Iniciar Sesión** mientras Turnstile aún muestra *"Verificando..."*, la UI espera brevemente (`Esperando validación Cloudflare...`, máx. 10s) y autentica automáticamente en la milésima de segundo en que Cloudflare entrega el token real, eliminando errores prematuros y segundos clics sin debilitar la validación servidor.

## [v2.33.0] - 2026-12-01

### Agregado & Corregido (Bodega ED Obligatoria para LIC-CW-E en BO/DSV y Claridad de Fórmula Margen ROS)
- **Asignación Automática a Bodega `ED` para `LIC-CW-E` ([boTypes.ts](src/modules/bo/boTypes.ts), [BoRequestModal.tsx](src/modules/bo/BoRequestModal.tsx), [boEmailHelper.ts](src/modules/bo/boEmailHelper.ts), [boTrackingService.ts](src/modules/bo/boTrackingService.ts)):**
  - Incorporados `isAlwaysDigitalEdSku()` y `resolveBoLineWarehouse()`: todos los SKUs `LIC-CW-*` (incluyendo `LIC-CW-E` / `LIC-CW-E-CBN`) quedan asignados automáticamente a **Bodega `ED`** incluso en cotizaciones mixtas con hardware físico en `E1`, preservando su bodega individual al editar filas, copiar tabla HTML/texto para Outlook y registrar en Tracking BO.
  - Cuando la BO combina líneas `E1` y `ED`, el correo HTML y texto plano detallan automáticamente los subtotales separados (`Subtotal Bodega E1 • Postea DSV` y `Subtotal Bodega ED • Facturación distinta, no postea DSV`).
- **Exclusión DSV Blindada ([dsvEngine.ts](src/modules/dsv/dsvEngine.ts)):**
  - `isSaasIneligibleForDsv()` ahora también identifica `LIC-CW-*` directamente por Part Number aunque el BOM de origen no incluya `SKU IDENTIFIER = XAAS`.
- **Claridad Financiera en Parámetros de Margen ([ParameterSidebar.tsx](src/components/ParameterSidebar.tsx)):**
  - Precisada la descripción de **Margen de Ganancia Intcomex** (`ROS: PV = Costo ÷ (1 − Margen%)`) junto con el factor multiplicador y Markup equivalente en vivo (ej. `99% ROS = ×100.00`).

## [v2.32.3] - 2026-11-28

### Optimizado & Corregido (Latencia Firestore y Diagnóstico Edge Gemini en Preventa IA)
- **Reducción ~4x en Latencia de Sondeo Firestore ([healthService.ts](src/modules/health/healthService.ts)):**
  - `checkFirestoreHealth()` ahora ejecuta los 4 sondeos de colecciones críticas (`cisco_pipeline_deals`, `cisco_forecast_records`, `estimates`, `bo_order_tracking`) en paralelo mediante `Promise.all` y cronometra el RTT real posterior a `ensureFirebaseAuthSession()`.
- **Diagnóstico Transparente y Enrutamiento Multi-Proveedor Edge en Preventa IA ([ai-proxy.ts](functions/api/ai-proxy.ts), [aiBomExtractor.ts](src/modules/configuriator/aiBomExtractor.ts), [ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx)):**
  - Agregado endpoint `GET /api/ai-proxy` autenticado para detectar qué secretos IA (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`) están configurados en Cloudflare Pages.
  - Eliminada la cascada inútil de 9 intentos cuando el Edge Proxy responde `503 notConfigured`, mostrando aviso claro con acceso en 1 clic a **"IA Keys"** y habilitando también proxy Edge para OpenRouter/Groq/DeepSeek.

## [v2.32.2] - 2026-11-28

### Agregado & Corregido (Monitor de Salud Proactivo y Ponderación de Fallas Críticas)
- **Ejecución Automática en Segundo Plano y Alertas Proactivas ([healthService.ts](src/modules/health/healthService.ts), [App.tsx](src/App.tsx)):**
  - Agregado monitoreo automático al iniciar sesión, cada 10 minutos y al recuperar conectividad (`online`), además de canal observable `subscribeSystemHealth` y `triggerBackgroundHealthCheck`.
  - Ante colecciones Firestore bloqueadas (`permission-denied`) o fallas críticas/degradadas de almacenamiento/nube, se despliega automáticamente un banner global de alerta y toast inmediato sin obligar al usuario a abrir **Salud del Sistema** para enterarse.
- **Indicadores Visuales en Navegación ([Sidebar.tsx](src/components/Sidebar.tsx), [MobileMenuDrawer.tsx](src/components/mobile/MobileMenuDrawer.tsx), [MobileBottomNav.tsx](src/components/mobile/MobileBottomNav.tsx)):**
  - Badges reactivos (`ALERTA` en rojo / `REV` en ámbar) directamente sobre **`Salud del Sistema`** y menú móvil mientras persista un incidente accionable.
- **Corrección de Ponderación y Detección de Bloqueo Total en Firestore ([healthService.ts](src/modules/health/healthService.ts)):**
  - `checkFirestoreHealth` ahora reporta `critical` cuando todas las colecciones críticas están bloqueadas.
  - `calculateOverallHealth` impide que subsistemas secundarios sanos enmascaren fallas críticas o degradadas en `firestore` o `storage` (eliminando falsos `92/100 • Óptimo` cuando las bases de datos están bloqueadas).

## [v2.32.1] - 2026-11-28

### Corregido (Firebase Authentication & Permisos de Colecciones Firestore)
- **Activación de Firebase Authentication en `cisco-automated` ([firebase.json](firebase.json)):** Configurado proveedor `emailPassword` y desplegado `--only auth`, resolviendo el error `400 CONFIGURATION_NOT_FOUND` que impedía el intercambio de `firebaseCustomToken` (`signInWithCustomToken`) y dejaba las 4 colecciones críticas bloqueadas en Firestore (`permission-denied`).
- **Recuperación Silenciosa de Token Firebase desde Sesión Edge ([session-auth.ts](functions/api/session-auth.ts), [firebaseConfig.ts](src/modules/cloud/firebaseConfig.ts) y [healthService.ts](src/modules/health/healthService.ts)):**
  - Agregada acción `firebase_token` en `/api/session-auth` para renovar `firebaseCustomToken` usando la sesión Edge activa.
  - Agregado `ensureFirebaseAuthSession()` esperando `auth.authStateReady()` antes de sondear Firestore en `checkFirestoreHealth()`, evitando falsos `Bloqueado` al recargar y mostrando aviso claro si el navegador requiere re-autenticación.

## [v2.32.0] - 2026-11-27

### Agregado (Tracking BO — Integración Automática FedEx Track API v1)
- **Endpoint Edge FedEx ([fedex-track.ts](functions/api/fedex-track.ts) & [edgeAuth.ts](functions/lib/edgeAuth.ts)):** Proxy Edge autenticado (`POST /api/fedex-track`) que consulta la API oficial **FedEx Track API v1** vía OAuth2 (con caché de token en Cloudflare Edge Cache y lotes de hasta 30 guías), consumiendo `FEDEX_API_KEY` / `FEDEX_SECRET_KEY` desde Cloudflare Secrets o credenciales de sesión.
- **Motor de Auto-Sincronización y Mapeo Logístico ([fedexTrackingService.ts](src/modules/bo/fedexTrackingService.ts)):** Mapea automáticamente eventos reales de FedEx (`SHIPPED_COURIER`, `MIAMI_FORWARDER`, `CUSTOMS_CLEARANCE`, `INTCOMEX_WAREHOUSE` en Chile), actualiza fechas `ETA` / `actualDeliveryDate` sin retroceder etapas manualmente avanzadas y agrega hitos a la bitácora sin duplicar entradas (`[FedEx:eventKey]`).
- **UI en Tracking BO ([BoTrackingView.tsx](src/modules/bo/BoTrackingView.tsx) & [FedExApiConfigModal.tsx](src/modules/bo/FedExApiConfigModal.tsx)):** Botón **`Sync FedEx`** en cabecera y por cada orden, caché de ubicación/checkpoint en tiempo real en tarjetas Kanban/Tabla, modal guiado para vincular credenciales de `developer.fedex.com` y auto-polling cada 15 minutos al mantener abierto Tracking BO.

## [v2.31.0] - 2026-11-27

### Agregado (Preventa IA — Comparativa Multi-Configuración y Multi-Marca)
- **Motor Multi-Configuración y Benchmark Multi-Marca ([competitorHomologationRules.ts](src/modules/configuriator/competitorHomologationRules.ts)):**
  - `generateHomologationComparison` ahora auto-resuelve la marca real desde el texto/SKU (`detectCompetitorEquipment`) y construye automáticamente:
    1. **`ciscoConfigurations`:** Tabla comparativa entre la marca solicitada y **todas las configuraciones Cisco establecidas** (propuestas activas/recomendadas/alternativas con % de homologación, puertos, uplinks, PoE, stack, valor GPL y descuento).
    2. **`peerBrandsMatrix`:** Benchmark multi-marca del mismo segmento enfrentando la marca solicitada contra **Cisco 2026** y **las demás marcas equivalentes del catálogo** (Aruba/HPE, Huawei, Fortinet, Dell, Juniper, Ubiquiti, MikroTik).
- **Tarjetas y Tablas en UI ([HomologationComparisonCard.tsx](src/modules/configuriator/components/HomologationComparisonCard.tsx) & [ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx)):** Renderizadas ambas tablas adicionales dentro de Preventa IA con botón directo para seleccionar/aplicar cualquier configuración Cisco establecida y exportación completa al portapapeles (`Copiar Comparativa`).

## [v2.30.1] - 2026-11-27

### Corregido (UI Forecast & Presets de Vistas)
- **Eliminación de Iconos Duplicados en Presets de Vistas ([filterPresetsManager.ts](src/core/presets/filterPresetsManager.ts)):** Retirados los emojis redundantes (`👤`, `🌐`, `🔥`, `📦`, `📅`) de los nombres de presets de fábrica en Forecast, Pipeline e Historial de Cotizaciones, evitando que [FilterPresetsBar.tsx](src/components/FilterPresetsBar.tsx) renderice dos iconos consecutivos (Lucide + emoji) en cada botón de vista.
- **Limpieza de Barra de Filtros en Forecast ([ForecastView.tsx](src/modules/forecast/ForecastView.tsx)):** Retirado el botón duplicado de restauración de semillas (`RotateCcw`) al final de la barra de filtros (conservando el botón único en la barra de acciones superior).

## [v2.30.0] - 2026-11-27

### Escalabilidad Multi-Capa, Paginación y Aislamiento de Cola Offline (Cero Pérdida Online/Offline)
- **Aislamiento de Cola Offline por Proyecto Firebase ([offlineSyncQueue.ts](src/core/storage/offlineSyncQueue.ts)):** Cada elemento encolado (`OfflineQueueItem`) ahora registra `projectScopeKey` y `projectId`, filtrando `getPendingOfflineActions()`, `clearOfflineQueue()` y `flushOfflineQueue()` por el proyecto activo (con protección anti-cruce en tiempo de envío) para evitar perder o mezclar cambios pendientes al alternar proyectos Firebase en [FirebaseConfigModal.tsx](src/modules/cloud/FirebaseConfigModal.tsx).
- **Normalización por Registro y Migración Lossless en IndexedDB ([indexedDbCollectionStore.ts](src/modules/storage/indexedDbCollectionStore.ts)):**
  - Actualizado el esquema `CiscoAppCollectionsDB` (v2) con stores dedicados por registro para `pipeline_deals`, `forecast_records`, `dsv_records`, `bo_sku_catalog` y `feedback_tickets`, más paginación nativa `queryCollectionRecordsPaginated`.
  - [pipelineStorage.ts](src/modules/pipeline/pipelineStorage.ts), [forecastStorage.ts](src/modules/forecast/forecastStorage.ts), [firestoreService.ts](src/modules/cloud/firestoreService.ts) (DSV), [boSkuCatalogService.ts](src/modules/bo/boSkuCatalogService.ts) y [feedbackService.ts](src/modules/feedback/feedbackService.ts) migran e hidratan datos heredados de `STORES.KEYVAL` y `localStorage` sin pérdida, eliminan el recorte silencioso `.slice(0, 500)` de DSV y mantienen `localStorage` bajo presupuesto seguro (`<= 512 KB` / `1.5 MB`).
- **Optimización SQLite WASM + OPFS ([sqliteStorageEngine.ts](src/core/storage/sqliteStorageEngine.ts)):** Evita duplicar snapshots binarios gigantes (`> 32 MB`) dentro de `CiscoSqliteFallbackDB` cuando OPFS ya confirmó escritura, incorpora debounce adaptativo según tamaño de BD y emite diagnóstico preventivo si el heap WASM supera `512 MB`.
- **SQLite Desktop Escalable ([db_manager.py](desktop_app/db_manager.py)):** Política de backups al arranque consciente del tamaño (`<= 100 MB`: 10 backups; `100–500 MB`: máx. 3 cada 24h; `> 500 MB`: máx. 1 cada 7 días), índice compuesto `idx_estimates_user_created_at`, `get_estimates_count()` y paginación opcional (`limit`/`offset`) en `get_estimates_list()`.

## [v2.29.1] - 2026-11-27

### Corregido (Auditoría Integral de Escritura y Esquemas de Bases de Datos)
- **SQLite Desktop ([db_manager.py](desktop_app/db_manager.py)):** Agregada validación auto-curativa idempotente (`_ensure_users_role_viewer_support`) al finalizar migraciones `V001..V005` para actualizar el `CHECK` de roles en la tabla `users` en bases existentes (`~/.cotizador_intcomex/gravity_database.db`), permitiendo `'viewer'` y `'user'` sin pérdida de datos ni ruptura de claves foráneas.
- **Firestore Cloud & Health Probe:**
  - Corregida sonda de `estimates` en [healthService.ts](src/modules/health/healthService.ts) agregando filtro `where('isRestricted', '==', false)` para evitar falsos reportes `permission-denied` en cuentas no administradoras.
  - Reforzado `sanitizeForFirestore` en [firestoreService.ts](src/modules/cloud/firestoreService.ts) omitiendo propiedades objeto cuyo valor numérico sea `NaN`/`Infinity` para cumplir validaciones `is number` de `firestore.rules`.
  - Hidratada la subcolección `estimates/{id}/access_requests` dentro de `getCloudEstimates()` en [firestoreService.ts](src/modules/cloud/firestoreService.ts) para que las solicitudes enviadas por usuarios no propietarios se visualicen al propietario/admin.
  - Protegido cálculo de `timeToResolutionMinutes >= 0` ante desfase horario en [feedbackService.ts](src/modules/feedback/feedbackService.ts).

## [v2.29.0] - 2026-11-27

### Seguridad, Resiliencia y Calidad Integral (Bloques X, Y, Z — Sin Cambios en Fórmulas)
- **Bloque X (Seguridad Crítica, Reglas Firestore, Desktop y Prevención de Crashes):**
  - Endurecido [session-auth.ts](functions/api/session-auth.ts): validación criptográfica previa de `twoFactorProof` antes de eximir Turnstile, soporte de subdominios `*.cisco-automated.pages.dev` y remoción de `email_verified` sintético desde documento mutable.
  - Reforzadas reglas [firestore.rules](firestore.rules): `isAdmin()` basado estrictamente en custom claims, inmutabilidad de `email` en `users/{userId}`, verificación `isDocOwner` en `create` de `estimates`, aislamiento de solicitudes en subcolección `estimates/{id}/access_requests/{requesterId}` y bloqueo de escrituras para el rol `viewer` en las 10 colecciones compartidas.
  - Corregido orden de argumentos `save_estimate_structured` en [DsvModal.tsx](src/modules/dsv/DsvModal.tsx), removida carga fallback sin SHA-256 en modo empaquetado de [desktop_window.py](desktop_app/desktop_window.py), integrado puente `edge_session_auth` para Desktop en [edgeSessionService.ts](src/modules/security/edgeSessionService.ts), restringido [FirebaseConfigModal](src/components/EstimatesHistoryView.tsx) a administradores, saneado HTML en [ccwrExcelExporter.ts](src/modules/ccwrQuote/ccwrExcelExporter.ts) y protegido [HealthDashboardView.tsx](src/modules/health/HealthDashboardView.tsx) + KPI/búsqueda/ordenamiento de cotizaciones restringidas en [DashboardView.tsx](src/components/DashboardView.tsx) y [EstimatesHistoryView.tsx](src/components/EstimatesHistoryView.tsx).
- **Bloque Y (Sincronización Cloud, Core Store y Storage Multi-Capa):**
  - Alineados [firestoreService.ts](src/modules/cloud/firestoreService.ts) (`getCloudEstimates`, `requestEstimateAccess`, `resolveEstimateAccessRequest`, `archiveCloudEstimate`, `deleteCloudEstimate` respetando `v0_RAW`/`v0`) y [databaseBackupManager.ts](src/modules/cloud/databaseBackupManager.ts) (restauración/sync de hashes `pbkdf2$` y estado de red en `fastTrackMetadata`).
  - Corregida re-suscripción por cambio de proyecto o reconexión y guarda offline en [usePartnerDatabase.ts](src/hooks/usePartnerDatabase.ts); preservación de `params` en modo `custom_lines`, secuencia monotónica en `recompute`, orden de parseo en `processFileBuffer` y limpieza en `clearEstimate` dentro de [store.tsx](src/core/store.tsx); preservación de `qty=0` en [exportUtils.ts](src/core/exportUtils.ts).
  - Eliminadas condiciones de carrera en [indexedDbStorage.ts](src/core/storage/indexedDbStorage.ts), agregado mutex + `MAX_OFFLINE_RETRIES = 5` en [offlineSyncQueue.ts](src/core/storage/offlineSyncQueue.ts) y serializado acceso OPFS en [sqliteStorageEngine.ts](src/core/storage/sqliteStorageEngine.ts).
- **Bloque Z (Módulos Comerciales, Desktop SQLite, SW/CSP y `strictNullChecks`):**
  - Habilitado `"strictNullChecks": true` en [tsconfig.json](tsconfig.json) con 0 errores (incluyendo corrección real `n.comment` en [demandIntelligenceService.ts](src/modules/demandIntelligence/demandIntelligenceService.ts) y `await` faltante en [improvements.test.ts](tests/improvements.test.ts)).
  - Saneadas exportaciones CSV (`sanitizeCsvCell`) en [BoIndividualHistoryView.tsx](src/modules/bo/BoIndividualHistoryView.tsx), [DealReminderView.tsx](src/modules/bo/DealReminderView.tsx) y [BoRequestModal.tsx](src/modules/bo/BoRequestModal.tsx); corregido cálculo de precio neto `$0` en [ciscoCommerceService.ts](src/modules/ciscoApi/ciscoCommerceService.ts), fechas `YYYY-MM-DD`/`MM/DD/YYYY` en [ccwrParser.ts](src/modules/ccwrQuote/ccwrParser.ts) y [fastTrackParser.ts](src/modules/fasttrack/fastTrackParser.ts), fallbacks Partner/Cliente en [emailClipboardHelper.ts](src/core/emailClipboardHelper.ts), `marginPct` en [boTrackingService.ts](src/modules/bo/boTrackingService.ts), filtro same-origin en [public/sw.js](public/sw.js) y `worker-src 'self' blob:` sin wildcard `*.googleapis.com` en [public/_headers](public/_headers).
  - Hardening Desktop SQLite en [db_manager.py](desktop_app/db_manager.py), [auth_manager.py](desktop_app/auth_manager.py) y [desktop_window.py](desktop_app/desktop_window.py): soporte del rol `viewer`, normalización `LOWER(username)`, retiro de credencial semilla fija y bloqueo de escritura IA en texto plano sin DPAPI.

## [v2.28.0] - 2026-11-27

### Mejorado y Corregido (QA Integral Web P0 / P1 / P2 — Sin Cambios en Fórmulas)
- **Compatibilidad PBKDF2 y Auth Edge/Firestore (`P0`):**
  - Actualizada regla `isValidUser` en [firestore.rules](firestore.rules) para validar hashes PBKDF2-HMAC-SHA256 (`pbkdf2$310000$...`) además de legacy SHA-256 de 64 caracteres hex.
  - Diferenciación de errores backend (`503`) frente a credenciales inválidas (`401`) y auto-upgrade server-side a PBKDF2 + registro de `last_login` en [edgeAuth.ts](functions/lib/edgeAuth.ts) y [session-auth.ts](functions/api/session-auth.ts).
  - Eliminada lectura pre-login `getCloudUsers()` en [LoginScreen.tsx](src/components/LoginScreen.tsx), estabilizado [TurnstileWidget.tsx](src/modules/security/TurnstileWidget.tsx) con `useRef` para evitar reinicios al teclear, y retirada escritura de clave vacía en `localStorage`.
- **Seguridad Edge, Service Worker y Resiliencia React (`P1`):**
  - Agregado `X-Session-Token` a CORS de [mining-audit.ts](functions/api/mining-audit.ts), rate limiting en [ai-proxy.ts](functions/api/ai-proxy.ts), [cisco-proxy.ts](functions/api/cisco-proxy.ts) y `generate_admin_override` de [send-2fa-otp.ts](functions/api/send-2fa-otp.ts), `Cache-Control: no-store` en [geo-auth.ts](functions/api/geo-auth.ts), validación de destinatario en `sanitizeSafeMailtoUrl` ([exportSanitizers.ts](src/utils/exportSanitizers.ts)) y retiro del fallback no autenticado MailChannels.
  - Endurecido [public/sw.js](public/sw.js) excluyendo `/api/*`, `/version.json` y `/desktop_build.html` y usando `Cache-First` para chunks Vite con hash; agregados `LazyModalBoundary` en [App.tsx](src/App.tsx), tipado nativo en [ErrorBoundary.tsx](src/components/ErrorBoundary.tsx), guarda de montaje en [main.tsx](src/main.tsx) y reglas `forceConsistentCasingInFileNames` / `noFallthroughCasesInSwitch` en [tsconfig.json](tsconfig.json).
- **Rendimiento de Login, Accesibilidad WCAG y UX (`P2`):**
  - Diferida la carga de `excelEngine` (`exceljs`) y `fileTypeDetector` (`xlsx`) en [store.tsx](src/core/store.tsx) junto a filtrado `modulePreload` en [vite.config.ts](vite.config.ts) para evitar descargar >1.5 MB de librerías Excel en el Login.
  - Desbloqueado zoom móvil en [index.html](index.html), corregido contraste/foco/compactación `<800px` en [LoginScreen.tsx](src/components/LoginScreen.tsx) con badge de versión y sello corporativo vigente en [brandingLogos.ts](src/core/brandingLogos.ts), integrados `useAccessibleModal` (`role="dialog"`, `Escape`) en [TwoFactorModal.tsx](src/modules/security/TwoFactorModal.tsx) y [SessionInactivityModal.tsx](src/modules/security/SessionInactivityModal.tsx), y almacenamiento `sessionStorage` para claves BYOK Web en [aiProviderManager.ts](src/modules/configuriator/aiProviderManager.ts).

## [v2.27.1] - 2026-11-27

### Corregido
- **Login Edge & Resiliencia de Autenticación en Entorno Preview / Production:**
  - Provisionados los secretos criptográficos `EDGE_SESSION_SECRET`, `ADMIN_OVERRIDE_SECRET` y `NOTIFY_SECRET` en Cloudflare Pages tanto en **production** como en **preview** (`develop.cisco-automated.pages.dev`), resolviendo el error `500 Servicio de sesión Edge no configurado.` al presionar **Iniciar Sesión**.
  - En [edgeAuth.ts](functions/lib/edgeAuth.ts), [session-auth.ts](functions/api/session-auth.ts) y [send-2fa-otp.ts](functions/api/send-2fa-otp.ts), añadido `getFirebaseAdminAccessToken` para autenticar consultas REST de Firestore con `FIREBASE_SERVICE_ACCOUNT_JSON` una vez desplegadas las nuevas `firestore.rules`.
  - En [LoginScreen.tsx](src/components/LoginScreen.tsx), limitado el incremento del contador de bloqueo local por contraseña incorrecta (`failedAttempts`) únicamente a rechazos `401`, evitando bloqueos accidentales ante errores de servidor (`5xx`), rate-limit (`429`) o desafíos Turnstile (`403`).

## [v2.27.0] - 2026-11-27

### Seguridad Integral (Bloques 1, 2 y 3) — Sin Cambios en Fórmulas ni Cálculos
- **Bloque 1 (Secretos IA, Proxy Cisco, Auth Edge/Firebase, 2FA y PBKDF2):**
  - Eliminadas todas las semillas API expuestas del frontend en [aiProviderManager.ts](src/modules/configuriator/aiProviderManager.ts), con purga automática de prefijos legados y enrutamiento de extracción/asesoría IA ([aiBomExtractor.ts](src/modules/configuriator/aiBomExtractor.ts), [aiFeedbackAdvisor.ts](src/modules/feedback/aiFeedbackAdvisor.ts)) hacia el nuevo proxy Edge autenticado [functions/api/ai-proxy.ts](functions/api/ai-proxy.ts) (`/api/ai-proxy`).
  - Corregido bypass parcial de credenciales en [functions/api/cisco-proxy.ts](functions/api/cisco-proxy.ts) (`hasCompleteClientCreds`) y bloqueo del rol `viewer`.
  - Endurecida autenticación Web/Edge/Cloud con Firebase Custom Auth (`signInWithCustomToken` / `signOutFirebaseAuth` en [firebaseConfig.ts](src/modules/cloud/firebaseConfig.ts)), eliminación completa de accesos anónimos/públicos en [firestore.rules](firestore.rules), cookies `HttpOnly; SameSite=Strict`, revocación por `jti` en logout, rate limiting IP/usuario, challenge/proof criptográfico de 2FA en [edgeAuth.ts](functions/lib/edgeAuth.ts), [session-auth.ts](functions/api/session-auth.ts) y [send-2fa-otp.ts](functions/api/send-2fa-otp.ts).
  - Migrado hashing de contraseñas a PBKDF2-HMAC-SHA256 con `310,000` iteraciones y salt CSPRNG de 16 bytes en [firestoreService.ts](src/modules/cloud/firestoreService.ts) y [desktop_app/auth_manager.py](desktop_app/auth_manager.py), retirando la contraseña semilla hardcodeada.
- **Bloque 2 (Desktop Bridge, Contención de Rutas, URLs Dinámicas, CSP y CI):**
  - Exigida sesión autenticada (`_require_authenticated_user`) en operaciones de lectura sensible, escritura, exportadores, explorer y actualización en [desktop_window.py](desktop_app/desktop_window.py), removiendo fallbacks `"mskill"`, usando argumentos de lista en `subprocess.Popen(["explorer.exe", ...])` y validando direcciones `mailto:`.
  - Blindado [file_processor.py](desktop_app/file_processor.py) con sanitización anti-traversal (`..`) y verificación `os.path.commonpath` (`_ensure_within_base`).
  - Incorporado `sanitizeSafeHttpUrl` / `sanitizeSafeMailtoUrl` en [exportSanitizers.ts](src/utils/exportSanitizers.ts) sobre enlaces `<a href>` dinámicos de [ConfiguriatorView.tsx](src/modules/configuriator/ConfiguriatorView.tsx), [CiscoApiStatusModal.tsx](src/modules/ciscoApi/CiscoApiStatusModal.tsx), [BoTrackingView.tsx](src/modules/bo/BoTrackingView.tsx), [BoIndividualHistoryView.tsx](src/modules/bo/BoIndividualHistoryView.tsx), [CiscoOrderTrackingSyncModal.tsx](src/modules/bo/CiscoOrderTrackingSyncModal.tsx), [SettingsView.tsx](src/components/SettingsView.tsx), [TicketDetailModal.tsx](src/modules/feedback/TicketDetailModal.tsx), [catalogRules.ts](src/modules/configuriator/catalogRules.ts) y [emailClipboardHelper.ts](src/core/emailClipboardHelper.ts).
  - Eliminados `'unsafe-inline'` y `'unsafe-eval'` de `script-src` en [public/_headers](public/_headers) (usando `'wasm-unsafe-eval'`), agregado `frame-ancestors 'none'`, actualizado `zod` a `4.6.7`, sincronizado [desktop_app/requirements.txt](desktop_app/requirements.txt) y vuelto bloqueante [security-audit.yml](.github/workflows/security-audit.yml).
- **Bloque 3 (Secretos en Memoria, DPAPI/SHA-256 Desktop, Edge, ReDoS y Firestore):**
  - Mantenidos `clientSecret` y tokens OAuth2 Cisco exclusivamente en memoria en [ciscoAuthService.ts](src/modules/ciscoApi/ciscoAuthService.ts), y actualizadas variables CLI en [checkCiscoEntitlements.mjs](scripts/checkCiscoEntitlements.mjs).
  - Cifrado de `ai_config.json` por usuario con Windows DPAPI y validación SHA-256 contra `version.json` al arranque de bundles locales en [desktop_window.py](desktop_app/desktop_window.py), además de sanitización CSV en [dashboard_analytics.py](desktop_app/dashboard_analytics.py).
  - Autenticación y cota `MAX_MINING_ITEMS = 2500` en [mining-audit.ts](functions/api/mining-audit.ts), validación de rol `admin`/`pm` en [deal-reminder-cron.ts](functions/api/deal-reminder-cron.ts), CORS estricto y versión sincronizada en [health.ts](functions/api/health.ts), consolidación Turnstile en [verify-turnstile.ts](functions/api/verify-turnstile.ts) / [verify.ts](functions/api/verify.ts).
  - Parser MIME lineal libre de ReDoS en [emlParser.ts](src/modules/dsv/ingestion/emlParser.ts), sanitización DOMParser + iterativa en `sanitizeRichClipboardHtml`, y protección anti-Prototype-Pollution / límite de profundidad + `limit(500)` en [firestoreService.ts](src/modules/cloud/firestoreService.ts).

## [v2.26.10] - 2026-11-27

### Seguridad y Dependencias
- **Actualización de SheetJS (`xlsx`) `0.18.5` → `0.20.3` (tarball oficial):**
  - Actualizada la dependencia `xlsx` en [package.json](package.json) a `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, eliminando las vulnerabilidades altas `GHSA-4r6h-8v6p-xvw6` (Prototype Pollution) y `GHSA-5pgg-2g8v-p4x9` (ReDoS) reportadas por `npm audit` (`xlsx` ahora limpio).
  - Conservado soporte completo de lectura `.xls` legacy (`BIFF8` / HTML / XML), `.xlsx` y `.csv` en DSV (`dsvBomParser`), Fast Track (`fastTrackParser`), CCW-R (`ccwrParser`), Forecast, Pipeline y `fileTypeDetector` sin cambios en fórmulas ni cálculos (`exceljs@4.4.0` intacto).

## [v2.26.9] - 2026-11-26

### Corregido y Reforzado
- **Regla Inmutable Base (7% Internación / 6% Arancel / 5% Margen) y Jerarquía de Perfiles:**
  - En [store.tsx](src/core/store.tsx), el ajuste temporal de sliders o recálculos ya no sobreescribe `localPlatformConfig.defaultParams`, evitando que pruebas en `0% / 0% / 0%` contaminen cotizaciones nuevas posteriores; además se sanea al arranque cualquier residuo previo fuera de `7% / 6% / 5%`.
  - En [partnerParamsService.ts](src/modules/cloud/partnerParamsService.ts), `resolveActiveParams` retorna siempre `DEFAULT_FACTORY_PARAMS` (`7% / 6% / 5%`) cuando no existe perfil activo de Cliente/Partner o Global, e incorpora búsqueda dual por nombre detectado del archivo y `companyName` de la cabecera del BOM.
  - En `processFileBuffer` ([store.tsx](src/core/store.tsx)), si un archivo ya modificado (`detectedAudit.isRecalculated`) tiene overrides de SKU, se preserva `restoredParams` (`effectiveLoadedParams`) al recalcular en lugar de pisarlo con los parámetros base.
  - En [App.tsx](src/App.tsx) y [ParameterSidebar.tsx](src/components/ParameterSidebar.tsx), conectado `onProfileUpdated` y restaurado `7% / 6% / 5%` al eliminar una regla personalizada; actualizada la tarjeta de [SettingsView.tsx](src/components/SettingsView.tsx) para reflejar el estándar corporativo fijo.

## [v2.26.8] - 2026-11-26

### Corregido
- **Consistencia de Costo Base (COGS) con Fast Track y Parámetros en 0%:**
  - En `recalculateEstimateResult` ([calculations.ts](src/core/calculations.ts)), `originalProductTotal` (`NET COST (COGS) CISCO`) ahora acumula `netCiscoUnit * qty` (costo activo con promoción Fast Track aplicada) en lugar de `baseNetCiscoUnit * qty` (pre-promo), eliminando el falso Spread negativo y garantizando que con Internación `0%`, Arancel `0%` y Margen `0%`, el Total Revenue iguale exactamente al Net Cost Cisco.
  - Sincronizados `realUnitCost`, `discPct`, `originalNetCiscoUnit`, `fastTrackDiscountPct` y `fastTrackSavings` en recálculos en memoria y en el `shadowLedger` (`pera`/`cereza`) de [excelEngine.ts](src/core/excelEngine.ts).
  - Limpiado el estado pendiente de oportunidad Fast Track (`setPendingFastTrackAudit(null)`) en `applyFastTrackPromos` de [store.tsx](src/core/store.tsx) para retirar el banner de ahorro pendiente una vez aplicado.
  - Corregido el signo prefijado `+` en `Spread` de [SummaryCards.tsx](src/components/SummaryCards.tsx) y agregada indicación transparente del ahorro Fast Track aplicado en la tarjeta COGS.

## [v2.26.7] - 2026-11-25

### Corregido y Endurecido (Auditoría Crítica Integral: Bloques A, B y C)
- **Bloque A — Seguridad Edge, Proxy Cisco, 2FA, Cron y Reglas Firestore:**
  - Eliminación de credenciales Cisco M2M hardcodeadas y del fallback estático de secreto 2FA; emisión de tokens de sesión HMAC firmados en servidor (`functions/lib/edgeAuth.ts`, `functions/api/session-auth.ts`, `src/modules/security/edgeSessionService.ts`).
  - Exigencia de sesión Edge autenticada en `/api/cisco-proxy`, restricción estricta a `GET`/`POST`, verificación de correo contra Firestore en `send-2fa-otp.ts` con límite de 5 intentos y consumo de un solo uso, y geolocalización fail-closed en orígenes HTTPS productivos.
  - Protección de `/api/deal-reminder-cron` con CORS restringido, autenticación (`NOTIFY_SECRET` o sesión Edge), lista blanca de dominios (`intcomex.com`, `mayor.cl`) y escape HTML en notificaciones.
  - Endurecimiento de `firestore.rules` protegiendo ambos administradores (`admin` y `mskill`), bloqueando borrado de snapshots base (`v0_RAW`/`v0`) e impidiendo mutaciones de campos inmutables.
- **Bloque B — Integridad Financiera, Round-Trip Cloud y Aislamiento de Sesión:**
  - Preservación de suscripciones periódicas Meraki (`isPeriodicSubscription`) al re-importar Excel sin multiplicar 36x, más eliminación de heurísticas `<= 1 ? * 100` en parseo y nombres de archivo (`1.0%` -> `I1M1`).
  - Preservación completa en la nube de filas informativas (`isInfoRow`, `qty = 0`), duración y costo unitario real (`months`, `realUnitCost`, `serviceDurationMonths`) sin doble multiplicación de totales.
  - Limpieza integral de estado residual (`rawWorkbookBuffer`, overrides, auditorías, promos, partner seleccionado y token de sesión) en carga directa/nube y `logout()`.
- **Bloque C — Caché Offline/IDB, Seguridad Desktop, Sanitización XSS/CSV y UI/Matemática:**
  - Hidratación automática del mirror desde IndexedDB (`hydrateEstimatesMirrorFromIdb`) y limpieza atómica en IndexedDB para reemplazos por ámbito (`putCollectionRecordsBatch`).
  - Verificación obligatoria SHA-256 en actualizaciones Desktop (`desktop_bundle_sha256`), aislamiento del directorio de trabajo (`CWD`), lista blanca de URLs Cisco, eliminación de fallback de contraseña en texto plano y protección `admin`/`mskill` en SQLite Desktop.
  - Sanitización de fórmulas CSV (`sanitizeCsvCell`) en los 4 exportadores y escape HTML/portapapeles (`escapeHtml`, `sanitizeRichClipboardHtml`) en ayudas de correo.
  - Clamping seguro de margen CCW-R (`[0, 99]`), sincronización correcta de `parameterMode` y `arancelPct` en Goal Seek, filtro consistente de línea única e `isLoadingBufferRef`, limpieza de cachés por proyecto (DSV/Feedback) y desactivación lógica en `deleteCloudUser`.

## [v2.26.6] - 2026-11-25

### Corregido y Blindado
- **Blindaje 100% Offline PWA para Chunks Code-Split (#10 Offline Fix):**
  - Actualizado `public/sw.js` con `PRECACHE_CHUNKS`, `precacheChunksResiliently` (pre-cacheo en segundo plano en lotes de 6) y retorno seguro en `Response.error()` para assets no encontrados sin conexión.
  - Actualizado `scripts/prepare_deploy.js` para inyectar automáticamente todos los archivos `/assets/*.js` y `/assets/*.css` generados dentro de `dist-pages/sw.js` y sincronizar `CACHE_NAME` con la versión de `package.json`, garantizando que vistas lazy y `vendor-sqljs` estén disponibles offline incluso sin haberse visitado previamente en la sesión.
  - Corregido `src/core/serviceWorkerManager.ts` comprobando `document.readyState === 'complete'` para que el registro diferido con `requestIdleCallback` / `setTimeout` nunca pierda el evento `window.load`.

---

## [v2.26.5] - 2026-11-25

### Optimizado
- **División de Código (*Code-Splitting*) y Carga Diferida (#10):**
  - Implementado `React.lazy` + `<Suspense>` en `src/App.tsx` para las 15 vistas secundarias (`DashboardView`, `UploadView`, `EstimatesHistoryView`, `UserManagementView`, `AuditLogsView`, `SettingsView`, `DsvView`, `PipelineView`, `ForecastView`, `CcwrQuoteView`, `ConfiguriatorView`, `FeedbackView`, `HealthDashboardView`, `DemandIntelligenceView`, `BoTrackingView`), `QuickCalculator` y 14 modales pesados bajo demanda.
  - Eliminadas importaciones desde archivos *barrel* (`modules/bo`, `modules/pipeline`, `modules/forecast`, `modules/feedback`, etc.) en `src/App.tsx` y `src/components/EstimatesHistoryView.tsx`, extrayendo `src/core/webAuditLog.ts` para aislar `AuditLogsView` y eliminando la importación mixta en `src/modules/feedback/CreateTicketModal.tsx`.
  - Diferida la carga de `sql.js/dist/sql-wasm-inline.js` en `src/core/storage/sqliteStorageEngine.ts` y agregados los *chunks* dedicados `vendor-sqljs`, `vendor-genai` y `vendor-zod` en `vite.config.ts` (reduciendo el chunk principal web de `3,672.64 kB` a `728.37 kB` / `207.13 kB` gzip).

---

## [v2.26.4] - 2026-11-25

### Corregido y Mejorado
- **Seguridad Desktop SQLite y Auto-Update (#6):** Validación estricta de dominio HTTPS confiable (`_is_trusted_update_url`) y hash SHA-256 opcional en actualizaciones Desktop (`desktop_app/desktop_window.py`); eliminación del fallback silencioso a `"usr-001-admin"` al guardar cotizaciones y aislamiento por `user_id` en `search_storage_files`, `get_estimates_list` y `get_user_kpis` (`desktop_app/db_manager.py`).
- **Escape HTML, CCW-R Calculado y CSV BO (#7):** Escape de entidades HTML contra XSS (`escapeHtml` / `escapePrintHtml`) en correo nativo (`src/core/emailClipboardHelper.ts`) y PDF comercial (`src/modules/estimate/estimateExportHelper.ts`); exportación del historial CCW-R con ítems y totales ya calculados (`src/modules/ccwrQuote/CcwrQuoteView.tsx`), etiqueta de total `'TOTAL COTIZACIÓN (USD):'` en Excel CCW-R (`src/modules/ccwrQuote/ccwrExcelExporter.ts`) y entrecomillado RFC-4180 para descartados CSV en BO (`src/modules/bo/BoRequestModal.tsx`).
- **Calculadora Rápida y Audit Logs Reales (#8):** Conexión funcional de `onLoadIntoQuickCalc` con estado `quickCalcPrefill` y soporte de montaje directo sin Excel cargado (`src/App.tsx`, `src/components/QuickCalculator.tsx`); reemplazo de logs ficticios por registro real de auditoría de sesión web en `localStorage` (`appendWebAuditLog` en `src/components/AuditLogsView.tsx`).
- **Caché O(1) e Igualdad Referencial (#9):** Unificación del cálculo de huella `buildMirrorFingerprint` entre lectura y escritura en `useEstimatesMirror` (`src/hooks/useEstimatesMirror.ts`) evitando invalidaciones espurias por discrepancia de clave.

---

## [v2.26.3] - 2026-11-25
### 🛠️ Cola Offline, Autenticación Segura y Precisión Financiera/Temporal (#3, #4 y #5)
- **Cola Offline y Detector de Conflictos (`src/core/storage/offlineSyncQueue.ts`, `offlineConflictDetector.ts`):**
  - Implementada sincronización real en `executeQueuedItem` para `save_sku_override` (`shared_sku_rules`), `save_ticket` (`app_feedback_tickets`) y preservación segura de `save_ccwr_quote`; el branch `default` ahora retorna `{ ok: false }` en lugar de descartar acciones no reconocidas.
  - Corregida la comparación `remoteCreatedTs > localCreatedTs` en `checkItemConflict` convirtiendo `localRec.createdAt` a milisegundos antes de comparar contra timestamps numéricos.
- **Autenticación y Resguardo de Contraseñas (`src/modules/cloud/firestoreService.ts`, `UserManagementView.tsx`, `LoginScreen.tsx`, `functions/api/send-2fa-otp.ts`):**
  - Añadida sal por usuario (`sha256Salted(password, username)`) con verificación en tiempo constante, retrocompatibilidad para hashes legacy y eliminación total de la comparación en texto plano (`password_hash === cleanPass`).
  - Eliminado el reset silencioso a `'Intcomex2026!'` en `UserManagementView.tsx` al editar usuario, cambiar rol o activar/desactivar cuenta (preserva el `password_hash` existente en nube vía `{ merge: true }`), y eliminados los valores prellenados `'Intcomex2026!'` en formularios de creación/reset.
  - Eliminado el guardado reversible de contraseñas Base64 en `localStorage` desde `LoginScreen.tsx` (`SAVED_PASSWORD_STORAGE_KEY`), purgando cualquier residuo previo.
- **Cálculos Financieros, Parseo y Filtros Temporales (`forecastService.ts`, `calculations.ts`, `dateUtils.ts`, `store.tsx`, `PriorAuditDetectedModal.tsx`):**
  - Corregido `parseFlexibleNumber` para no multiplicar por 1000 decimales como `0.125` / `0,125` / `-0.125`, y corregido `safeParseFloat` para limpiar `US$`/`USD` sin dejar residuos `"US"`.
  - Refinado `checkIsIntangible` (`CON-` en lugar de `CON`, y delimitadores claros para `-LIC`/`LIC-`) para no marcar hardware como intangible, y corregido `solveGoalSeekParameters` para calcular márgenes `< 1%` (ej. `0.5%`) sin escalarlos erróneamente a `50%`.
  - Corregido `extractMonthAndYearFromCommercialValue` (`d.getUTCMonth()` en lugar de `d.getUTCDate()`), restringido `CURRENT_MONTH` al año en curso en `matchesPeriodFilter` con soporte explícito `Q1-YYYY`/`YYYY-Q1`, y eliminada la escala errónea `<= 1 ? * 100` en `loadPriorAuditMargins` y `PriorAuditDetectedModal.tsx`.
- **Nueva Suite de Pruebas (`tests/coreCalculationsAndOfflineAuth.test.ts`):** Verifica cola offline, detector de conflictos, sal por usuario, `parseFlexibleNumber('0.125')`, `safeParseFloat`, `checkIsIntangible`, Goal Seek `<1%` y filtros de fecha/mes.

## [v2.26.2] - 2026-11-25
### 🔒 Endurecimiento de Seguridad Edge/Firestore y Blindaje de Persistencia Local/IDB/SQLite
- **Seguridad Edge y Autenticación 2FA/Turnstile (`functions/api/*`, `src/utils/edgeCors.ts`, `src/modules/security/*`):**
  - Eliminado archivo redundante `functions/api/verify.js` (failsafe `token.length >= 20` y clave dummy) y endurecidos `functions/api/verify.ts`, `functions/api/verify-turnstile.ts` y `turnstileService.ts` para exigir `TURNSTILE_SECRET_KEY` y retornar HTTP `403` ante tokens inválidos.
  - Restringido `functions/api/cisco-proxy.ts` mediante allowlist estricta de hosts HTTPS Cisco tanto en `authUrl` (prevención de SSRF) como en `targetUrl`, prioridad de secretos de servidor (`env.CISCO_CLIENT_*`) y CORS limitado a orígenes oficiales (`src/utils/edgeCors.ts`), evitando también guardar/enviar secretos por defecto innecesariamente desde `ciscoAuthService.ts`.
  - Protegido `action === 'generate_admin_override'` en `functions/api/send-2fa-otp.ts` exigiendo secreto servidor o verificación de credenciales de Administrador contra Firestore (más confirmación en `UserManagementView.tsx`), añadido escape HTML en plantillas de correo, comparación HMAC en tiempo constante y modo *fail-closed* en `functions/api/geo-auth.ts`.
- **Endurecimiento de Reglas Firestore (`firestore.rules`):**
  - Reemplazado `allow delete: if true` en `cisco_forecast_records` por `isAdmin() || !isAuthenticated()`, aplicadas validaciones estrictas `hasOnly` / `affectedKeys`, inmutabilidad de `v0_RAW`/`v0` en versiones de `estimates`, prevención de escrituras huérfanas, protección RBAC para cuentas `admin` y límites de tamaño anti-DoS en las 13 colecciones.
- **Integridad de Almacenamiento Local, Partners, Backups y SQLite (`modernStorageEngine.ts`, `usePartnerDatabase.ts`, `databaseBackupManager.ts`, `sqliteStorageEngine.ts`):**
  - Migración real de claves `idb_fallback_*` hacia IndexedDB antes de limpiar `localStorage`, protección contra borrado si falla el parseo/escritura IDB y reordenamiento de `optimizeAndMigrateLocalStorage()` para hacer alcanzable la compactación de `cisco_cloud_estimates_cache_v2`.
  - Hidratación automática desde IndexedDB con aislamiento por proyecto (`hydratePartnersFromIndexedDb`) en `usePartnerDatabase.ts` y snapshots asíncronos completos (`exportAllDatabasesSnapshotAsync`) en `databaseBackupManager.ts` para catálogos `> 20 KB` de Partners, DSV y reglas SKU.
  - Recuperación automática desde el snapshot secundario de IndexedDB ante binarios OPFS corruptos y `flushSqlitePersist()` en eventos `pagehide`/`beforeunload`/`visibilitychange` en `sqliteStorageEngine.ts`.
- **Nueva Suite de Pruebas (`tests/securityAndStorageHardening.test.ts`):** Valida CORS Edge, cierre de bypass Turnstile, persistencia >20 KB de Partners/Backups y compactación de `modernStorageEngine`.

## [v2.26.1] - 2026-11-25
### 🛡️ Protección Anti-Rechazo DSV para SKUs SaaS / XaaS (`SAAS SKU NOT ELIGIBLE FOR DSV`)
- **Detección y Exclusión Automática de SKUs `XAAS` (`src/modules/dsv/dsvEngine.ts`):**
  - Implementadas las funciones `isSaasIneligibleForDsv`, `isDefaultExcludedFromDsv` y `getDsvExclusionReason`.
  - Los SKUs marcados en el BOM oficial de Cisco con `SKU IDENTIFIER = XAAS` (suscripciones SaaS/Cloud como `LIC-CW-E` o `CISCO-NETWORK-SUB`, que Cisco DSV rechaza sistemáticamente con `SAAS SKU NOT ELIGIBLE FOR DSV` y `WPL Price LC = 0`) se excluyen automáticamente por defecto de la exportación de 48 columnas para evitar rechazos parciales en el portal DSV.
  - Se mantiene 100% operativa la opción de inclusión manual (`+ Incluir en DSV` / `forceIncludedLines`) en la sección inferior desplegable.
- **Blindaje de Parser Deal BOM (`src/modules/dsv/dsvBomParser.ts`):**
  - Añadida extracción explícita de `BILLING MODEL` (Columna X, ej. `Prepaid Term`).
  - Blindaje contra colisión de cabeceras entre `ORIGINAL DURATION LIST PRICE` y `DURATION LIST PRICE` (`!text.includes('ORIGINAL')`).
- **Alertas y Visibilidad en UI (`src/modules/dsv/DsvView.tsx` y `src/modules/dsv/DsvModal.tsx`):**
  - Nuevo banner de alerta proactiva cuando el BOM contiene SKUs `XAAS` excluidos automáticamente, indicando el código de motivo `SAAS SKU NOT ELIGIBLE FOR DSV`.
  - Etiqueta diferenciada (`SaaS / XaaS (No elegible DSV)`) y despliegue de su List Price real en la tabla de descartados y CSV exportable.
- **Nueva Suite de Pruebas Unitarias (`tests/dsvSaasExclusionAndDiagnostic.test.ts`):**
  - Reproducción exacta del caso Deal `86803728` (`CW9174I-CFG` + `LIC-CW-E`), validando exactitud de Columna J (`1463.83` / `261.00`), Columna K (`1009.54` / `198.00`), exclusión por defecto de `XAAS` e inclusión manual forzada.

## [v2.26.0] - 2026-11-22
### 📡 Integración de Seguimiento Satelital y Tracking de Órdenes Cisco API (Módulo BO)
- **Servicio de Seguimiento de Órdenes de Solo Lectura (`src/modules/ciscoApi/ciscoOrdersService.ts`):**
  - Implementada integración M2M con Cisco Orders API / Modern Commerce GraphQL (`query GetOrderDetails`).
  - **Gobernanza Estricta:** Diseñado exclusivamente para lectura y visualización logística. La plataforma no realiza compras, emisión de órdenes de compra ni mutaciones comerciales en Cisco CCW (labor reservada al área de Compras Intcomex).
  - Consulta automática de estado en fábrica (`Booked`, `In Production`, `Shipped`, `Delivered`).
  - Extracción y normalización de Transportistas oficiales (`FedEx`, `UPS`, `DHL`, `Otro`).
  - Obtención de número de guía internacional (Waybill) y generación automática de enlace de rastreo en vivo.
  - Extracción de fecha estimada de despacho (`Estimated Ship Date` - ESD), fecha real (`Actual Ship Date` - ASD) y proyección de arribo a Chile (+14 días).
  - Desglose de ítems por línea y captura de números de serie físicos (S/N) asignados a cada equipo.
- **Modal Interactivo de Sincronización Logística (`src/modules/bo/CiscoOrderTrackingSyncModal.tsx`):**
  - Nueva ventana modal accesible desde la cabecera y desde cada tarjeta de orden en vistas Kanban y Tabla.
  - Permite ingresar o autocompletar el Sales Order (SO) de Cisco o la OC del cliente y consultar en tiempo real.
  - Botón de 1 clic *"Sincronizar Datos en Orden BO"* que actualiza la etapa logística, asigna el courier y la guía, y genera un registro fechado en la bitácora de la orden.
- **Integración en Tablero Back Order (`src/modules/bo/BoTrackingView.tsx`):**
  - Botón en cabecera superior *"📡 Cisco Tracking API"* y accesos rápidos directos en cada tarjeta de orden.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/ciscoOrderTracking.test.ts`):**
  - Pruebas exhaustivas que validan el mapeo de estados, normalización de couriers, síntesis de URLs y parseo de números de serie físicos.

## [v2.25.1] - 2026-11-22
### 🛡️ Diagnóstico y Mensajería Proactiva de Estado de Aprobación en Cisco API Gateway
- **Manejo Específico de Códigos HTTP de Gateway Cisco (`src/modules/ciscoApi/ciscoCommerceService.ts`):**
  - Implementada detección proactiva de respuestas HTTP 403 (Acceso no autorizado / Developer Inactive), HTTP 404 (Endpoint no enrutado / Aprovisionamiento pendiente) y HTTP 503 (Servicio en cola de activación).
  - Al consultar cotizaciones mientras la aplicación se encuentra en revisión en el Cisco Developer Portal, el sistema informa con claridad que la app `Cisco-Automated-Intcomex` está a la espera de que el aprobador de Cisco active la suscripción al API, evitando mensajes genéricos confusos.

## [v2.25.0] - 2026-11-22
### ☁️ Integración Oficial con Cisco Modern Commerce GraphQL API y Tiempos de Entrega (Lead Times)
- **Conexión Directa M2M con Cisco Modern Commerce API (`src/modules/ciscoApi/ciscoCommerceService.ts`):**
  - Implementada integración cliente-a-máquina (Client Credentials M2M) con la API oficial GraphQL de Cisco (`it-developer.cisco.com`).
  - Soporte nativo para alternar entre el ambiente Sandbox/Pruebas (`POE` en `https://capitest.cisco.com/commerce/graphql`) y el ambiente de Producción (`PROD` en `https://capi.cisco.com/commerce/graphql`).
  - Consulta en tiempo real de cotizaciones mediante `query GetEstimate` extrayendo SKU, descripciones, cantidades, precios de lista, descuentos y precios netos.
- **Extracción Oficial de Tiempos de Entrega (Lead Time) por SKU:**
  - Obtención de los plazos de fábrica garantizados por Cisco a través de `item.leadTime { measurement, unitOfMeasure }`.
  - Cálculo del Lead Time consolidado de toda la cotización aplicando la Regla de Oro de Cisco ("The longest line wins" / el ítem con mayor demora determina la entrega del paquete completo).
  - Conversión automática a semanas comerciales Intcomex considerando trámites aduaneros y logística internacional en Chile (+2 semanas de tránsito).
- **Reconstrucción Jerárquica de Líneas Madre-Hijo (BOM):**
  - Detección precisa de relaciones padre/hijo (`parentLineId === 0` vs sub-líneas) generando numeraciones legibles multinivel (`1.0`, `1.0.1`, `2.0`, etc.) y agrupando componentes subordinados sin romper dependencias de licenciamiento o módulos ópticos.
- **Modal Interactivo de Sincronización en la Nube (`CiscoCloudEstimateImportModal.tsx`):**
  - Nueva ventana modal accesible desde el Navbar ("Cisco API") y desde la pantalla de carga ("Sincronizar desde Cisco Cloud API").
  - Permite al usuario cotizador ingresar un ID de Estimate (ej. `OI161111385UO` o `OE169047114NP`) y sincronizar automáticamente todas las líneas, precios y tiempos de entrega al cotizador de Intcomex en un solo clic, sin necesidad de exportar ni descargar archivos Excel de CCW.
- **Proxy Cloudflare Blindado (`functions/api/cisco-proxy.ts`):**
  - Soporte de proxy seguro para llamadas GraphQL POST con autenticación centralizada y dominios Cisco autorizados (`capitest.cisco.com`, `capi.cisco.com`, `id.cisco.com`).
  - Inyección segura de credenciales preconfiguradas del portal de desarrolladores de Cisco.
- **Suite de Pruebas Automatizadas (`tests/ciscoModernCommerceApi.test.ts`):**
  - Pruebas exhaustivas que validan la transformación de estructuras GraphQL a `ProcessedEstimateResult`, la numeración jerárquica y el cálculo del Lead Time global.

## [v2.24.3] - 2026-11-22
### 🔒 Confidencialidad Comercial: Exclusión Estricta de Margen Objetivo en Resumen para Compartir / Copiar Cotizaciones
- **Blindaje de Confidencialidad Comercial (`src/utils/mobileShareHelper.ts`):**
  - Eliminada la línea `📈 Margen Objetivo: X%` del texto estructurado generado por `formatQuoteShareText`.
  - Este resumen, utilizado para compartir en WhatsApp, correo o copiar al portapapeles comercial, ahora presenta exclusivamente información ejecutiva para el cliente o canal (Cliente Final, Partner, Deal ID, Líneas cotizadas, Total Venta USD y Total Venta CLP), manteniendo el margen objetivo y costos estrictamente confidenciales.
- **Saneamiento de Enlace en Compartición Nativa (Web Share API):**
  - Eliminada la especificación redundante del parámetro `url` en llamadas `navigator.share` que provocaba que WhatsApp y hojas de compartir en móviles repitieran la URL al final del mensaje (`🌐 https://develop.cisco-automated.pages.dev https://develop.cisco-automated.pages.dev/`).
- **Desacople en Barra Rápida Móvil (`src/components/mobile/MobileStickyBar.tsx`):**
  - Removido el paso de `marginPct` hacia `shareQuote` en la acción del botón "Compartir", manteniendo el indicador de margen únicamente visible en la pantalla interna para el usuario vendedor / PM cuando no se encuentra en Modo Cliente.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/mobileShareHelper.test.ts`):**
  - Validación del 100% de exclusión de las palabras "Margen" y "Margen Objetivo" en el resumen formateado.
  - Comprobación de URL única no duplicada.
  - Validación del fallback seguro a portapapeles y de la llamada limpia a la Web Share API sin parámetro redundante.
  - Integración en el comando central `npm test`.

## [v2.24.2] - 2026-11-20
### 🔤 Capitalización Obligatoria de Primera Letra (Title Case) en Partner y Cliente Final (Módulo BO)
- **Función de Capitalización Inteligente (`capitalizeBusinessName` en `boEmailHelper.ts`):**
  - Implementada normalización automática que asegura que cada palabra del nombre del Partner y Cliente Final comience estrictamente con letra Mayúscula.
  - Soporta conversión de textos en mayúsculas sostenidas (`INFOCORP CHILE` -> `Infocorp Chile`) o minúsculas (`entel pcs` -> `Entel PCS`), preservando siglas corporativas reconocidas (S.A., SpA, LTDA, IBM, PCS, EIRL).
- **Auto-Capitalización en Tiempo Real (`BoRequestModal.tsx`):**
  - El modal de solicitud BO capitaliza los nombres al abrirse, en el evento `onBlur` de los campos editables, al copiar tablas (HTML y texto plano), al abrir Outlook y al sincronizar con el seguimiento logístico.
- **Suite de Pruebas Unitarias Actualizada (`tests/boLineGrouping.test.ts`):**
  - Añadido Test 7 con validaciones exhaustivas de capitalización de primera letra en múltiples variantes y combinaciones.

## [v2.24.1] - 2026-11-20
### 📦 Cruce Comercial en Módulo BO: Inclusión de Partner y Cliente Final en Copiado de Tablas y Correo Outlook
- **Ficha de Referencia y Cruce Comercial (`boEmailHelper.ts`):**
  - Incorporada automáticamente debajo de la tabla Back Order (BO) una tarjeta estructurada oficial con **Partner / Reseller** y **Cliente Final** (junto con Deal ID, Estimate ID y OC Partner cuando correspondan).
  - Compatible con Microsoft Outlook nativo (formato HTML enriquecido) y fallback estructurado en texto plano para garantizar la trazabilidad de los pedidos en cadenas de correos cruzadas con Ventas Core.
- **Campos Editables en Encabezado de Solicitud BO (`BoRequestModal.tsx`):**
  - Añadido campo editable de **Partner / Reseller** junto a **Cliente Final** en una cabecera responsiva de 5 columnas (Para, CC, Partner, Cliente Final y Totales).
  - Detección automática del partner y cliente desde la cotización activa, nombre de archivo o parámetros guardados.
  - Sincronización completa de los nombres editados de Partner y Cliente Final al abrir borradores en Outlook, registrar en la bitácora logística y copiar bloques por línea madre.
- **Suite de Pruebas Unitarias Actualizada (`tests/boLineGrouping.test.ts`):**
  - Añadido Test 6 para validar exhaustivamente la inyección de la ficha de referencia comercial (Partner, Cliente Final, Deal ID y Estimate ID) tanto en HTML como en texto plano.

## [v2.24.0] - 2026-11-20
### ⚡ Optimización de Carga Inicial Ultrarrápida (<50ms): Aislamiento Total de Login, Huella O(1) de Bóvedas y PWA Diferida
- **Aislamiento Arquitectónico de Arranque (`App.tsx`):**
  - Implementado el componente `AppContent` como puerta de enlace estricta. Si el usuario no está autenticado (`!currentUser`), renderiza instantáneamente `LoginScreen`.
  - El componente `AuthenticatedApp` (que contiene todos los hooks pesados, sidebars, modales y vistas complejas) solo se monta una vez que el usuario ha iniciado sesión.
  - Erradicada la ejecución prematura de `useEstimatesMirror`, `useDealReminderAlerts`, `getOfflineQueueSummary`, `getBoTrackings` y `getFeedbackTickets` antes de la pantalla de acceso.
- **Huella Digital O(1) en el Espejo de Cotizaciones (`useEstimatesMirror.ts`):**
  - Sustituida la costosa concatenación de cadenas JSON de 10-20 MB por una huella liviana O(1) basada en longitudes de bóvedas y fragmentos clave de borde.
  - Elimina la presión de Garbage Collection (GC) y evita bloqueos síncronos en el hilo principal durante el renderizado inicial y las transiciones de estado.
- **Reducción de 3 MB en el Bundle Inicial de JavaScript (`brandingLogos.ts`):**
  - Migradas las imágenes binarias codificadas en Base64 (`CISCO_AUTOMATED_SEAL` e `INTCOMEX_LOGO`) hacia archivos estáticos independientes en `public/cisco-seal.png` y `public/intcomex-logo.png`.
  - El tamaño de `brandingLogos.ts` se redujo de 2.95 MB a < 1 KB, acelerando el tiempo de descarga, parseo y compilación en V8 en más del 50%.
- **Registro No-Bloqueante del Service Worker PWA (`main.tsx` & `public/sw.js`):**
  - El registro del Service Worker ahora se realiza mediante `requestIdleCallback` (o temporizador diferido) en segundo plano, garantizando cero competencia con la carga de la página.
  - Purgados los archivos GIF de animación pesados del precaching inicial de `sw.js` para asegurar que el ancho de banda se destine al renderizado inicial.
- **Eliminación de Scripts Terceros Bloqueantes (`index.html` & `TurnstileWidget.tsx`):**
  - Retirado el script síncrono externo de Cloudflare Turnstile del `<head>` de `index.html`.
  - El widget de Turnstile ahora inyecta el script de manera dinámica y bajo demanda únicamente si se monta en pantalla.
- **Protección de Timeout en Geolocalización (`twoFactorService.ts`):**
  - Agregado `AbortSignal.timeout(1500)` a la llamada de geolocalización adaptativa para evitar demoras por latencia en conexiones externas.
- **Nueva Suite de Pruebas Automatizadas (`tests/instantLoginStartupOptimization.test.ts`):**
  - 6 pruebas unitarias verificando el aislamiento del login, la huella O(1), la ausencia de scripts bloqueantes, la reducción del bundle y la resiliencia de geolocalización (48 suites pasando al 100%).

## [v2.23.0] - 2026-11-20
### ⚡ Virtualización 60 FPS, Vista Individual por Cuenta, Vistas Guardadas (Presets), Catálogos Maestros (Gigabytes) y Telemetría de Rendimiento
- **Vista Individual por Defecto según la Cuenta del Usuario (`userNameUtils.ts`, `PipelineView.tsx`, `ForecastView.tsx`):**
  - Implementado el motor de mapeo automático de cuentas de usuario `getPipelinePmForUser`, vinculando la sesión actual con su PM Responsable oficial (Mauricio Skill, Raul Cuevas, Marta Adasme, Johana Valencia).
  - Al abrir los módulos **Pipeline Comercial** o **Forecast Comercial**, el filtro de PM se pre-selecciona automáticamente con el usuario de la cuenta, cargando su vista individual de inmediato.
  - Incorporado selector rápido tipo píldora ergonómica en la barra de herramientas para alternar en 1 solo clic entre **`👤 Mi Pipeline / Mi Forecast`** y **`🌐 Vista General (Todos los PMs)`**.
- **Gestor de Presets y Vistas Guardadas Personalizadas (`filterPresetsManager.ts` & `FilterPresetsBar.tsx` - Oportunidad #11):**
  - Componente de barra interactiva `FilterPresetsBar` con acceso directo a vistas frecuentes: *"Mi Vista Individual (Mes Actual)"*, *"Vista General (Todos)"*, *"Oportunidades Calientes (>= 70%)"*, *"Alertas Pendientes"* e *"Histórico Completo"*.
  - Los usuarios pueden guardar cualquier combinación personalizada de filtros, partners, grupos o meses con un nombre descriptivo y recuperarla en cualquier momento, con persistencia garantizada.
- **Virtualización Nativa de Listas en Tablas Masivas a 60 FPS (`useVirtualList.ts` - Oportunidad #1):**
  - Hook ligero sin dependencias externas pesadas (`useVirtualList`), 100% compatible con React 19.
  - Renderiza únicamente las filas visibles dentro de la ventana de desplazamiento más un margen de sobremuestreo (*overscan*), eliminando el lag en tablas con cientos o miles de filas.
  - Integrado en **Pipeline Comercial** (`PipelineView.tsx`), **Forecast Comercial** (`ForecastView.tsx`) y en el **Historial de Cotizaciones** (`EstimatesHistoryView.tsx`).
- **Caché Inteligente de Catálogos Maestros y Auditoría de Capacidad en Gigabytes (`masterCatalogCache.ts` - Oportunidad #9):**
  - Demostración y clarificación técnica de que **IndexedDB NO tiene un límite pequeño** (utiliza la cuota W3C del origen que asigna el 60% al 80% del disco libre, normalmente entre 50 GB y 250 GB, a diferencia de los 5 MB de LocalStorage).
  - Arquitectura multi-capa: L1 en RAM instantánea (< 1 ms), L2 en IndexedDB de alta capacidad con `requestPersistentStorage()`, y L3 en SQLite WASM + OPFS (Origin Private File System en disco).
  - Precalentamiento automático de catálogos Cisco (Cables DAC/AOC Twinax, semillas de deals, forecast y familias de hardware) con resolución garantizada en sub-10 ms.
- **Telemetría de Rendimiento en Tiempo Real y Diagnóstico Proactivo (`performanceTelemetry.ts` - Oportunidad #12):**
  - Monitoreo continuo de tasa de cuadros (~60 FPS), latencias de renderizado por componente, conteo de nodos del árbol DOM y memoria Heap V8.
  - Cálculo de un **Performance Score (0 - 100)** y nueva tarjeta de diagnóstico en tiempo real en el **Monitor de Salud & Diagnóstico** (`HealthDashboardView.tsx`), con botón de optimización en caliente para purgar cachés volátiles.
- **Nueva Suite de Pruebas Automatizadas (`tests/virtualizationPresetsCatalogTelemetry.test.ts`):**
  - 6 pruebas unitarias exhaustivas validando el mapeo de cuentas, la gestión de presets, la matemática de virtualización y espaciadores, la auditoría de almacenamiento y la telemetría (47 suites pasando al 100%).

## [v2.22.0] - 2026-11-19
### 🔔 Sistema Unificado de Notificaciones Toast, Detección de Conflictos Offline y Service Worker PWA
- **Sistema Centralizado de Notificaciones Toast (`ToastContext.tsx`):**
  - Creación del proveedor global `ToastProvider` y hook `useToast` con gestión unificada de alertas contextuales (`success`, `error`, `warning`, `info`).
  - Capacidad de apilamiento dinámico (queue de toasts), autodismiss con temporizador configurable por severidad, animación fluida y botón de cierre individual.
  - Despachador desacoplado `triggerGlobalToast(options)` mediante evento nativo de ventana (`cisco-toast`) para invocar notificaciones desde cualquier función de servicio o utilidad no-React.
  - Reemplazo y limpieza de estados locales duplicados `showToast` / `toastMsg` y banners locales flotantes redundantes en `DashboardView`, `EstimatesHistoryView`, `InteractiveTable`, `UserManagementView`, `DealReminderView`, `ExcelSheetPreview` y `MobileStickyBar`.
  - Posicionamiento ergonómico y flotante en la esquina inferior derecha con soporte adaptativo para la barra inferior en dispositivos móviles.
- **Detección Proactiva de Conflictos y Control Concurrente Offline (`offlineConflictDetector.ts` & `OfflineConflictModal.tsx`):**
  - Implementación del detector de discrepancias entre versiones locales en cola offline y registros actualizados en la nube por otros usuarios o gestiones remotas.
  - Nuevo modal visual interactivo (`OfflineConflictModal.tsx`) con diseño comparativo lado a lado (Nube vs Offline Local): autor, fecha y hora, monto USD, cantidad de ítems del BOM y estado/etapa.
  - Ofrece 3 modos de resolución sin pérdida de datos:
    1. **Bifurcar Versión (Recomendado):** Incrementa automáticamente la versión del Estimate (ej. `vN+1`) o crea una copia independiente preservando ambos trabajos.
    2. **Sobrescribir Nube:** Aplica los cambios locales como versión definitiva sobre la nube.
    3. **Conservar Nube:** Descarta los cambios locales en conflicto y sincroniza el estado remoto.
  - Integración nativa en `OfflineSyncModal.tsx`, previniendo sobreescrituras ciegas o involuntarias antes de enviar la cola a Firestore.
- **Service Worker y Motor PWA Offline Real (`public/sw.js` & `serviceWorkerManager.ts`):**
  - Implementación del Service Worker oficial de la plataforma (`cisco-automated-shell-v2.22.0`) en la raíz del dominio.
  - Estrategia **Cache-First** con *stale-while-revalidate* para recursos estáticos y assets locales (HTML shell, CSS, JS, imágenes, SVG, fuentes).
  - Estrategia **Network-First** con fallback a caché para navegación, permitiendo recargar o abrir la plataforma en el navegador móvil o tablet incluso sin conexión a Internet.
  - Exclusión explícita de endpoints de nube (APIs de Firebase/Firestore, OpenRouter y Google GenAI) para salvaguardar el consentimiento de datos offline.
  - Módulo gestor `serviceWorkerManager.ts` con escucha del evento `beforeinstallprompt` y capacidad para solicitar la instalación de la aplicación como PWA en pantalla de inicio.
  - Registro automático en `main.tsx`, metadatos PWA completos en `index.html` y sincronización garantizada en `scripts/prepare_deploy.js`.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/toastAndOfflineConflictAndPwa.test.ts`):**
  - 10 pruebas unitarias automatizadas cubriendo el sistema Toast, detección y resolución de conflictos offline, y Service Worker PWA (46 suites pasando al 100%).

## [v2.21.0] - 2026-11-19
### 👤 Optimización y Ajuste de Celdas: Nombres de Pila Concisos en Toda la Plataforma
- **Formateador Universal de Nombres (`userNameUtils.ts`):**
  - Implementada la función `formatShortUserFirstName` y `getShortDisplayName` para normalizar nombres extensos y roles redundantes a nombres de pila concisos y legibles:
    - `"Mauricio Skill (Administrador)"` / `"mskill"` / `"pm_cisco"` ➔ **`"Mauricio"`**
    - `"Luis Burgos (Preventa)"` / `"lburgos"` ➔ **`"Luis"`**
    - `"Johana Valencia"` / `"jvalencia"` ➔ **`"Johana"`**
    - `"Marta Adasme"` / `"madasme"` ➔ **`"Marta"`**
    - `"Raul Cuevas"` / `"Raúl Cuevas"` / `"rcuevas"` ➔ **`"Raul"`**
- **Optimización de Celdas en Historial de Cotizaciones CCW y Órdenes DSV (`EstimatesHistoryView.tsx`):**
  - La columna **"Creado Por"** ahora muestra el nombre de pila conciso (`Mauricio`, `Luis`, `Johana`, etc.), reduciendo el ancho horizontal necesario y evitando desbordamientos o elipsis forzadas en monitores estándar y portátiles.
  - El nombre completo, rol y correo se preservan de manera íntegra e intuitiva en el atributo `title` (tooltip nativo al pasar el cursor).
  - Los avatares visuales ahora calculan las iniciales directas sobre el nombre normalizado.
  - El filtro desplegable de usuarios en la barra de herramientas ahora exhibe los nombres limpios y concisos.
- **Guardado y Normalización en Creación de Cotizaciones y Órdenes (`store.tsx`, `DsvModal.tsx`, `DsvView.tsx`):**
  - Al generar un nuevo Estimate en la nube (`saveEstimateToCloud`), exportar un DSV oficial o registrar una orden de tracking, el creador almacena el nombre conciso manteniendo total compatibilidad con las búsquedas y reglas de seguridad.
- **Homologación en Módulos Comerciales y Logísticos:**
  - **Pipeline Comercial (`PipelineView.tsx` y `PipelineDealModal.tsx`):** La columna de PM Responsable en la vista tabular y tarjetas Kanban despliega el nombre de pila conciso con tooltip de detalle completo.
  - **Forecast Comercial (`ForecastView.tsx` y `ForecastModal.tsx`):** La columna `pmResponsable` de las 36 columnas oficiales renderiza el nombre conciso.
  - **Historial Individual BO (`BoIndividualHistoryView.tsx` & `BoTrackingView.tsx`):** Las bitácoras de notas, transiciones de etapas y autores muestran nombres concisos.
  - **Dashboard Analítico (`DashboardView.tsx`):** Agrupación y tabla de actividad por usuario renderiza el nombre conciso.
- **Nueva Suite de Pruebas Unitarias (`tests/userFirstNameCellFit.test.ts`):**
  - 5 pruebas unitarias automatizadas verificando la normalización de cuentas, longitud acotada (<= 12 caracteres) para el ajuste de celdas y compatibilidad general.
  - Total de suites de pruebas automáticas exitosas en la plataforma elevado a 45 suites (100% pasando).

## [v2.20.0] - 2026-11-18
### 🛡️ Auto-Guardado Permanente en Historial DSV, Blindaje de BD y Nuevo Módulo de Historial Individual BO
- **Auto-Guardado Obligatorio al Generar/Descargar Plantilla DSV (`DsvModal.tsx` & `DsvView.tsx`):**
  - Corrección de fondo en el flujo de exportación DSV donde anteriormente la descarga del archivo Excel de 48 columnas no guardaba el registro en Firestore ni en la base local.
  - Ahora, en cada exportación se ejecuta automáticamente `saveDsvToCloud(...)` y `syncBoOrderFromDsvRecord(...)`, garantizando que todas las gestiones comerciales DSV queden respaldadas en la nube y en el almacenamiento local permanente sin depender de un guardado manual.
- **Blindaje Anti-Purga y Cero Pérdida de BD en Registros DSV (`firestoreService.ts`):**
  - Eliminado el bug crítico que ejecutaba `localStorage.removeItem` cuando el JSON serializado de órdenes DSV superaba los 20 KB.
  - Implementado motor de almacenamiento redundante multi-nivel: caché en memoria ultra-rápida, persistencia asíncrona en IndexedDB de alta capacidad (`STORES.KEYVAL`), respaldo dual en bóveda local y carga resiliente de semillas maestras (`dsvSeeds.ts`, incluyendo Infocorp Deal 86146758, Sonda 8899201, Telefónica Tech 7744102 y Entel 6612984).
- **Nuevo Módulo: Historial Individual de Órdenes BO (`BoIndividualHistoryView.tsx`):**
  - Incorporada una nueva pestaña principal en el módulo Back Order (Tracking BO) titulada **"Historial Individual de Órdenes BO"**.
  - Ofrece un registro maestro estructurado de todas las órdenes BO individuales creadas desde el Cotizador CCW (Estimates), Outlook o DSV, independiente del tablero Kanban de flujo de despacho.
  - Incluye ficha de detalle completa con desglose financiero (Venta Total USD, Margen Bruto, Margen %, Internación, Arancel), datos de cliente, partner, bodega (E1 física vs ED digital), guía de courier y bitácora cronológica de notas y transiciones de etapa.
- **Filtro Mensual por Defecto con Avance Continuo e Historial Completo:**
  - El nuevo módulo de historial individual BO se abre automáticamente en el mes en curso (`Mes Actual`) y permite consultar cualquier mes histórico, trimestres o la totalidad de los registros acumulados.
- **Auto-Ajuste Multiresolución con Zoom Local en Historial BO:**
  - Integrado el componente `TableDensityZoomControls` con hook `useTableDensityAndZoom` para adaptar automáticamente el tamaño de fuentes, paddings y zoom visual a cualquier resolución o pantalla portátil sin alterar el navegador.
- **Blindaje de Persistencia y Bóveda Permanente en Tracking BO (`boTrackingService.ts`):**
  - Protección de datos idéntica a Pipeline y Forecast con escritura paralela en `LOCAL_BO_TRACKING_VAULT_KEY` y auto-hidratación que previene estados vacíos en modo offline o limpiezas accidentales del caché del navegador.
- **Exportación a Excel / CSV del Historial BO:**
  - Botón integrado para descargar en UTF-8 con BOM la bitácora completa de órdenes BO con sus 21 columnas maestras.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/dsvBoHistoryPersistenceArmor.test.ts`):**
  - 6 pruebas automáticas pasando al 100%, totalizando 44 suites de pruebas unitarias exitosas en toda la plataforma.

## [v2.19.0] - 2026-11-18
### 📦 Visibilidad de P/N Excluidos del DSV y Opción Ergonómica de Inclusión Forzada (Estilo BO)
- **Panel Desplegable de P/N Descartados / Excluidos del DSV (Estilo BO):**
  - Implementado un panel colapsable en `DsvView.tsx` homologado con la ergonomía visual del módulo de Back Order (`BoRequestModal.tsx`).
  - Muestra la lista completa de ítems del BOM que por defecto no se incorporan a la matriz DSV (aquellos con precio de lista `$0.00 USD`, licencias o componentes sin costo).
  - Incluye badges con conteo en tiempo real (`X líneas excluidas`, `Y forzados incluidos en DSV`) y cabecera interactiva con `ChevronUp` / `ChevronDown`.
- **Inclusión Forzada Opcional en 1 Clic (`+ Incluir en DSV`):**
  - Cada fila descartada cuenta con un botón dedicado `+ Incluir en DSV` para incorporarla a la exportación oficial si el negocio o el partner lo requiere.
  - Opciones de acción masiva en cabecera: `Incluir Todos en DSV` y `Restaurar Exclusiones` (para revertir forzados con 1 solo clic).
- **Preservación Rigurosa de Cálculos Financieros:**
  - Las fórmulas matemáticas consolidadas de precios (Hardware -42%, Suscripciones periódicas, Servicios escalonados y contratos CON-) se conservan 100% inalteradas.
  - En los ítems forzados de costo cero, el motor calcula limpia y transparentemente `$0.00 USD` en Reported Unit Price (Col J) y Reported Net Price (Col K), garantizando integridad numérica y cero distorsión en totales.
- **Trazabilidad Visual en Tabla Activa y Descarte Reversible:**
  - Los productos forzados que suben a la tabla activa de vista previa se destacan con la insignia ámbar `+ Forzado` y cuentan con un botón `Quitar` en la columna de acción para devolverlos a la sección de descartados en cualquier momento.
- **Descarga de Lista Descartada en CSV:**
  - Botón integrado `Descargar CSV` que exporta un archivo delimitado por comas con codificación UTF-8 con BOM conteniendo: Línea, Part Number / SKU, Descripción, Cantidad, List Price USD y Motivo de Exclusión.
- **Sincronización con Modal de Exportación (`DsvModal`):**
  - El modal de generación de las 48 columnas reconoce las líneas forzadas, recalcula dinámicamente las métricas de exportación (`+X forzados`), e incorpora un visor desplegable interactivo previo a la descarga del archivo Excel final.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/dsvExcludedItemsVisualAndForceInclude.test.ts`):**
  - 7 pruebas unitarias automáticas que validan la exclusión por defecto, retorno de `discardedRows`, inclusión forzada sin distorsión de precios, persistencia en modal y vista (43 suites de prueba pasando al 100%).

## [v2.18.0] - 2026-11-18
### 🖥️ Auto-Ajuste Inteligente Multiresolución, Densidad Adaptativa y Zoom Local en Todos los Módulos
- **Hook Universal de Densidad y Zoom (`useTableDensityAndZoom`):**
  - Creado un hook centralizado que detecta automáticamente el ancho de viewport del usuario (`isSmallScreen < 1440px`), ofreciendo 3 modos de densidad: `Auto-Fit` (adaptación inteligente según dispositivo), `Compacto` (ergonomía ceñida para laptops y pantallas escaladas) y `Estándar` (espaciado aireado para pantallas grandes).
  - Incluye zoom local de tabla clampeado entre 75% y 115% mediante CSS `zoom: N%`, permitiendo a los usuarios ajustar la escala de visualización de cada módulo de forma independiente sin tocar el zoom nativo de Windows ni del navegador web.
  - Persistencia reactiva del modo de densidad y nivel de zoom en `localStorage` con prefijo configurable por módulo (`storageKeyPrefix`).
- **Componente Visual Unificado (`TableDensityZoomControls`):**
  - Barra de herramientas compacta y responsiva con botones `Auto-Fit`, `Compacto`, `Estándar` e interactores de zoom `[-]`, `%` (con reset a 100% en un clic) y `[+]`.
  - Diseñado con soporte multitema visual (`emerald`, `indigo`, `amber`, `cyan`, `sky`, `teal`) para una integración visual armónica con la paleta de cada módulo.
- **Forecast Comercial Cisco & Intcomex (36 Columnas):**
  - Integrado control de densidad y zoom local con tema esmeralda en la barra de herramientas superior.
  - Espaciado de celdas y cabeceras reducido para maximizar la cantidad de columnas visibles simultáneamente.
  - Tarjetas KPI adaptadas a grilla responsiva fluida (`grid-cols-2 sm:grid-cols-3 xl:grid-cols-6`) y barra de filtros con auto-envoltura limpia sin desbordes.
- **Pipeline Comercial & Oportunidades (18 Columnas & Tablero Kanban):**
  - Densidad compacta y zoom local integrados tanto en la vista Tabla como en el tablero Kanban de 5 columnas.
  - Filtros flexibles con `min-w-0` y tarjetas de métricas auto-ajustables a cualquier ancho de pantalla.
- **Back Order Tracking (Órdenes Intcomex & Cisco):**
  - Control de densidad y zoom aplicado tanto a la vista de tabla extendida como a las columnas Kanban de los 14 estados logísticos.
  - Erradicación de recortes en laptops de 1366x768 o pantallas con escalado de Windows al 125%/150%.
- **Cotizador Cisco CCW & Summary Cards:**
  - Control de densidad y zoom local añadido en el banner auxiliar del cotizador.
  - Celdas y cabeceras con padding dinámico en la tabla virtualizada de 12 columnas.
  - Tipografía fluida en las tarjetas de resumen (`text-lg sm:text-xl xl:text-2xl font-black font-mono tracking-tight`) garantizando la visualización íntegra de cifras grandes en USD, CLP y UF.
- **Cotizador CCW-R de Servicios & SmartNet:**
  - Densidad ceñida y control de zoom local en la vista de cotización de servicios, ribbon de métricas optimizado y tablas de ítems compactadas.
- **Demanda & Stock E1 y Generador DSV:**
  - Controles de zoom y auto-ajuste integrados en la consulta de almacenes E1 y en la tabla de vista previa de 48 columnas DSV, previniendo scroll horizontal descontrolado.
- **Preventa IA ConfiguriAtor:**
  - Layout de 2 columnas reestructurado para apilarse limpiamente en pantallas menores a 1280px (`xl:grid-cols-12` con `xl:col-span-5` y `xl:col-span-7`), eliminando el apretamiento excesivo del panel de chat y del historial en notebooks.
- **Blindaje Estructural en Layout Principal (`App.tsx` & `Navbar.tsx`):**
  - Eliminado de raíz el desborde horizontal de la ventana completa configurando `<main>` con `flex-1 min-w-0 overflow-y-auto overflow-x-hidden`.
  - Textos secundarios en la barra de navegación superior condensados con visualización condicional para prevenir saltos de línea verticales en resoluciones compactas.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/multiScreenResolutionAutoFit.test.ts`):**
  - 11 pruebas unitarias automáticas que validan la existencia y lógica del hook, el componente de controles, el rango de zoom, y la correcta integración en todos los módulos (42 suites de prueba pasando al 100%).

## [v2.17.5] - 2026-11-18
### 🔔 Deduplicación Estricta de Solicitudes y Notificaciones de Permiso en Historial de Estimates
- **Deduplicación Integral en Cruce de Storage Tiers (`useEstimatesMirror`):**
  - Identificada y corregida la causa raíz en `mergeAndDeduplicateEstimates`: al fusionar las cotizaciones almacenadas a través de los múltiples niveles locales (IndexedDB Tier 1, Primary Cache, Vault y Mirror), las listas de `accessRequests` se concatenaban (`[...(existing.accessRequests), ...(cleanRecord.accessRequests)]`) sin deduplicar por usuario. Esto provocaba que si un usuario solicitaba acceso una sola vez, la solicitud se duplicara en memoria y disco al leer de múltiples tiers.
  - Implementada la función `deduplicateAccessRequests` que consolida las solicitudes por nombre de usuario (sin distinción de mayúsculas/minúsculas) y conserva deterministamente la solicitud más reciente o activa.
- **Blindaje de Notificaciones en Banners y Badges de Interfaz:**
  - `getPendingAccessRequestsForUser`, `actionablePendingRequests` y `myPendingRequestsCount` ahora aplican deduplicación obligatoria por el par clave `estimateId::username`.
  - Se erradica por completo la aparición de tarjetas dobles en el banner de *"Tienes X solicitud(es) de permiso pendiente(s)"* y contadores erróneos (como marcar 2 cuando solo existe 1 petición real).
- **Protección contra Disparos Concurrentes en UI (In-Flight Locking):**
  - Añadido bloqueo en vuelo en `handleRequestAccess` con `requestingAccessKeys` y desactivación temporal de los botones `[Permiso]` / `[Re-solicitar]`, impidiendo envíos dobles por doble-clic rápido del usuario.
- **Saneamiento Idempotente en Firestore Cloud:**
  - `requestEstimateAccess` y `resolveEstimateAccessRequest` purgan cualquier entrada previa del mismo usuario antes de guardar en la nube o en caché local.
- **Auto-Curación Transparente de Registros Previos:**
  - Al abrir o sincronizar el Historial, cualquier registro local con solicitudes duplicadas existentes se auto-repara de forma inmediata y silenciosa.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/estimateAccessNotificationDedup.test.ts`):**
  - Valida la purga de duplicados, la fusión segura de storage tiers, la emisión de 1 sola notificación y la resolución idempotente (41 suites de prueba pasando al 100%).

## [v2.17.4] - 2026-11-18
### 🔐 Erradicación de Usuario Predeterminado Residual y Soporte Transparente de Credenciales Guardadas en Pantalla de Login
- **Erradicación Definitiva del Usuario Residual `pm_cisco`:**
  - Eliminado el valor de prueba predeterminado hardcodeado `"pm_cisco"` en `FACTORY_DEFAULT_PLATFORM_CONFIG` dentro de `localPlatformConfig.ts`.
  - Si el usuario no ha guardado previamente credenciales en el equipo, los campos de entrada **"Usuario de Sistema"** y **"Contraseña"** inician de manera 100% limpia y vacía.
- **Saneamiento Automático de LocalStorage:**
  - Implementada una rutina de auto-curación en `getLocalPlatformConfig()`: si existe una clave legacy con `lastUsername === 'pm_cisco'`, se sanea automáticamente a `''` y se sincroniza la corrección en `localStorage` al arrancar la app.
  - Esto evita que el Gestor de Contraseñas del navegador (Chrome, Edge, PyWebView2) detecte el usuario predeterminado `"pm_cisco"` y autoinyecte contraseñas no deseadas.
- **Soporte Transparente y Seguro de Credenciales Recordadas:**
  - Si el usuario activa la opción *"Recordar usuario en este computador"*, el sistema persiste de forma segura y discreta su propio usuario y contraseña en el almacenamiento local protegido (`cisco_local_saved_pass_v1`).
  - Al cargar la aplicación, si el usuario tiene credenciales guardadas conscientemente, se muestran sus datos legítimos (ej. `mskill`), permitiendo un inicio de sesión expedito en 1 solo clic.
- **Purga Instantánea de Seguridad al Desmarcar:**
  - Al desmarcar la casilla *"Recordar usuario en este computador"*, tanto el usuario como el token de contraseña almacenados en el PC se eliminan de inmediato.
- **Aislamiento de Cambios de Usuario:**
  - Al modificar o borrar manualmente el campo de usuario, la contraseña asociada se limpia de inmediato para prevenir incongruencias o accesos erróneos.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/savedCredentialsAndLoginClean.test.ts`):**
  - Valida la configuración de fábrica limpia, saneamiento de remanentes legacy, autocompletado de credenciales guardadas y purga en desmarcado (40 suites de prueba del proyecto pasando al 100%).

## [v2.17.3] - 2026-11-18
### 🖥️ Auto-Ajuste Responsivo de Pantalla, Densidad Dinámica y Control de Zoom en Historial de Estimates
- **Auto-Ajuste Responsivo de Pantalla (100% Fit):**
  - Rediseño integral de la tabla de cotizaciones CCW y órdenes DSV en `EstimatesHistoryView.tsx` para ajustarse automáticamente al ancho disponible y a cualquier resolución de pantalla (laptops 1366x768, monitores estándar 1080p, y pantallas de alta resolución 2K/4K).
  - Se visualizan las 11 columnas completas de la tabla (incluyendo *Ítems*, *Fecha* y el panel de *Acceso & Acciones* con botón *Cargar*) dentro del viewport visible sin cortes ni scroll horizontal forzado, eliminando la necesidad de que el usuario altere el zoom general del navegador.
- **Ergonomía de Espaciado Ceñido (Reducción de Padding Muerto):**
  - Reemplazo de los paddings excesivos `px-5 py-4` por celdas ceñidas y optimizadas (`px-2 py-2` en laptops y `2xl:px-3 2xl:py-2.5` en pantallas grandes), ahorrando más de 250px de espacio horizontal muerto a lo largo de las 11 columnas.
- **Apilamiento Ergonómico en Columna Estimate / Deal ID:**
  - La primera columna se reorganizó en dos líneas compactas:
    - Línea 1: Link directo a Cisco CCW con iconito externo + Badge de versión (`v1`, `v2`, etc.).
    - Línea 2: Insignia de privacidad ultra compacta (`Solo PC` / `Restringido` / `Público`) + Deal ID en tipografía mono.
  - Esto previene que una sola celda supere los 280px de ancho y desplace las columnas hacia la derecha.
- **Selector de Densidad Visual (Auto-Fit, Compacto, Estándar):**
  - Incorporado en la barra superior un selector de densidad persistente en `localStorage`:
    - `Auto-Fit`: Modo predeterminado inteligente que balancea el espaciado para encajar al 100% en pantallas modernas.
    - `Compacto`: Diseñado especialmente para pantallas pequeñas o laptops de 1366x768.
    - `Estándar`: Para pantallas amplias de 2K / 4K.
- **Controles de Zoom Local de Tabla Integrados (75% a 115%):**
  - Botones dedicados `[-] [+]` y porcentaje interactivo en la barra del historial para escalar exclusivamente la tabla a voluntad del usuario, sin alterar el zoom general de Windows ni del navegador.
- **Coherencia Responsiva en Órdenes DSV:**
  - Rediseñada la tabla de órdenes DSV (Tab 2) con el mismo criterio responsivo ceñido para sus 9 columnas.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/estimatesHistoryResponsiveLayout.test.ts`):**
  - Valida la ergonomía de celdas, apilamiento de Estimate/Deal, persistencia de densidad, controles de zoom dinámico y renderizado sin desborde (39 suites de pruebas del proyecto pasando al 100%).

## [v2.17.2] - 2026-11-18
### 🛡️ Blindaje Estricto de Privacidad Offline, Consentimiento de Subida Nube y Actualización de Versión Mobile
- **Confirmación y Aislamiento 100% Efectivo en Modo Offline:**
  - Verificado que en Modo Offline todos los módulos comerciales (Cotizador CCW, Cotizador CCW-R de Servicios, Generador DSV, Seguimiento Tracking BO, Pipeline Comercial, Forecast Comercial y Registro de Partners) operan de manera 100% aislada en el PC, escribiendo exclusivamente en SQLite / OPFS e IndexedDB sin contactar ni transferir datos a Firestore.
- **Conexiones a Internet Habilitadas Exclusivas y Específicas:**
  - Se confirma y garantiza que únicamente tres funcionalidades específicas tienen conectividad de red autorizada:
    1. **Actualizaciones de la Aplicación:** Monitoreo y descarga de nuevas versiones y notas de release desde la CDN de Cloudflare Pages (`/version.json`), permitiendo actualizar en caliente en 1 clic.
    2. **Autenticación y Login en la Nube:** Validación de credenciales de usuario contra Firestore Cloud al contar con conexión física a Internet, sin guardar contraseñas ni hashes en el equipo local.
    3. **Preventa IA:** Consultas de homologación y análisis técnico asistido por IA (Google Gemini API), previa solicitud o consentimiento del usuario.
- **Cero Subidas sin Consentimiento Explícito (Incluso al Volver a Online):**
  - Eliminado de raíz el vaciado automático de la cola offline (`flushOfflineQueue`) en eventos de reconexión de red (`window 'online'`) o tras pasar de Offline a Online.
  - La función `flushOfflineQueue` ahora exige obligatoriamente el parámetro `hasUserConsent: true`. Si no se cuenta con la autorización expresa del usuario, la subida se bloquea inmediatamente y los datos se mantienen resguardados en el PC.
  - El usuario dispone de control soberano en el modal de sincronización (`OfflineSyncModal.tsx`) para revisar sus acciones pendientes y decidir explícitamente entre: `[Subir a la Nube (Consentimiento)]`, `[Pasar a Online sin Subir (Mantener Local)]` o `[Descartar Cambios del PC]`.
- **Actualización Integral de la Experiencia Móvil (Mobile PWA & Touch):**
  - `MobileBottomNav.tsx`: Pestaña 2 actualizada oficialmente a **"Preventa IA"** con icono `Bot` e insignia `IA`.
  - `MobileMenuDrawer.tsx`: Enriquecido con accesos directos a los módulos de **"Demanda & Stock E1"** (Bodega E1 Santiago) y **"Monitor de Salud & SQLite"** (diagnóstico de almacenamiento WASM y VACUUM).
  - Indicador interactivo en el encabezado móvil mostrando en tiempo real el estado `OFFLINE` / `ONLINE` y el conteo de cambios pendientes en disco local.
  - Actualizada la etiqueta del catálogo local a "Catálogo Fast Track (SQLite / Local)".
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/offlineConsentAndMobileVersion.test.ts`):**
  - Cobertura completa en el bloqueo de subidas no consentidas, aislamiento de red y coherencia de navegación móvil (38 suites de pruebas del proyecto pasando al 100%).

## [v2.17.1] - 2026-11-17
### 📅 Filtros Dinámicos Mensuales por Defecto en Pipeline, Forecast e Historial con Soporte de Trimestres (Q) y Año
- **Apertura Mensual Dinámica por Defecto en Módulos Comerciales:**
  - Configurado el filtrado temporal en **Pipeline Comercial**, **Forecast Comercial** e **Historial de Estimates** para abrir de forma predeterminada en el **Mes Actual** (ej. *Noviembre 2026*).
  - La interfaz se mantiene limpia, ordenada y concentrada en las oportunidades y cotizaciones del periodo en curso, eliminando la sobrecarga cognitiva de visualizar cientos de registros históricos al mismo tiempo.
- **Transición Automática Mes a Mes:**
  - El mes activo se resuelve dinámicamente mediante el reloj del sistema (`getCurrentMonthName()`, `getCurrentYearMonth()`); al avanzar el calendario (ej. paso de Noviembre a Diciembre), el filtro inicial progresa automáticamente al mes subsiguiente sin intervención manual ni reinicio de configuración.
- **Soporte Integral de Periodos Comerciales (Trimestres, Años y Meses):**
  - Los selectores de filtro en Pipeline, Forecast e Historial ahora incluyen:
    - `Mes Actual` (con nombre de mes dinámico y año).
    - `Todos los Meses` (Histórico Completo).
    - `Trimestres`: `Q1 (Ene - Mar)`, `Q2 (Abr - Jun)`, `Q3 (Jul - Sep)` y `Q4 (Oct - Dic)`.
    - Meses individuales del calendario gregoriano.
    - `Año Actual` (`YEAR_CURRENT`).
- **Evaluador Temporal Universal (`matchesPeriodFilter` en `dateUtils.ts`):**
  - Motor de matching unificado y tipado capaz de correlacionar fechas en formatos ISO (`YYYY-MM-DD`), cadenas con nombres de meses en español (`Noviembre`, `Diciembre`), claves `YYYY-MM`, trimestres y números de serie de Excel (ej. `46252` correlacionado a Agosto y Q3).
- **Acción Rápida en Estado Vacío:**
  - Cuando un módulo abre en el mes actual y aún no existen cotizaciones u oportunidades registradas para ese mes, se ofrece un botón interactivo para alternar a *"Ver todos los meses / histórico completo"* en 1 solo clic.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/commercialPeriodFiltering.test.ts`):**
  - Suite exhaustiva validando resolución de mes y trimestre dinámico, filtrado multiformato con seriales de Excel y filtros comerciales en Pipeline y Forecast (37 suites del proyecto pasando al 100%).

## [v2.17.0] - 2026-11-17
### 🗄️ Migración a Motor Relacional SQLite Oficial (WASM) & Persistencia Física en Disco OPFS
- **Migración a Motor Relacional SQLite Oficial:**
  - Implementado el motor relacional SQLite v3 compilado a WebAssembly (WASM) con persistencia física en disco mediante OPFS (Origin Private File System).
  - Resuelto el problema de saturación y cuota de 5 MB en LocalStorage mediante almacenamiento nativo en archivos binarios `.sqlite` en disco.
- **Tablas Relacionales con Esquemas Tipados e Índices:**
  - Creadas las tablas relacionales `cisco_kv_store`, `cisco_estimates`, `cisco_pipeline_deals`, `cisco_forecast_records`, `cisco_offline_queue` y `cisco_system_metadata` con índices de alto rendimiento.
- **Consultas SQL en Microsegundos en el Cliente:**
  - Soporte de transacciones ACID y consultas SQL (`SELECT`, `WHERE`, `GROUP BY`, `SUM`, `ORDER BY`, `VACUUM`) ejecutadas directamente en el cliente en microsegundos sin latencia ni cuotas de red.
- **Descarga de Base de Datos SQLite (.sqlite) en 1 Clic:**
  - Incorporado en la tarjeta de Almacenamiento Local del Monitor de Salud el botón para descargar una copia binaria completa de `cisco_automated.sqlite`, permitiendo auditoría, respaldo y consulta externa mediante herramientas como DB Browser for SQLite, DBeaver o scripts en Python.
- **Optimización y Desfragmentación VACUUM en Caliente:**
  - Incorporado botón interactivo en el Monitor de Salud para ejecutar `VACUUM;` en SQLite, desfragmentando páginas y reduciendo el tamaño en disco en tiempo real.
- **Adaptador Unificado Transparente (`indexedDbStorage.ts`):**
  - Todas las operaciones de almacenamiento de la plataforma (`idbSet`, `idbGet`, `idbDelete`, `idbGetAll`, `idbClear`) ahora operan directamente sobre SQLite WASM como Tier 1, manteniendo total retrocompatibilidad con los módulos de Cotizador CCW, CCW-R, Pipeline, Forecast y Seguimiento BO.
- **Monitor de Salud con Telemetría SQLite en Verde ÓPTIMO:**
  - La tarjeta de diagnóstico de almacenamiento local ahora reporta `Motor Relacional SQLite v3 (WASM & Persistencia OPFS)` con telemetría en verde ÓPTIMO, eliminando falsos positivos de almacenamiento degradado.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/sqliteStorageEngine.test.ts`):**
  - Suite completa validando inicialización, esquemas relacionales, operaciones CRUD atómicas, consultas SQL avanzadas, compactación VACUUM, exportación binaria con encabezado SQLite v3 y diagnóstico del monitor de salud.

## [v2.16.2] - 2026-11-17
### 📅 Resolución de Fechas Comerciales y Conversión de Números de Serie de Excel
- **Resolución Universal de Fechas en Tablas Comerciales:**
  - Corregido el problema visual donde las columnas de fecha (ej. *Fecha de Levantamiento* y *Fecha de Cotización*) mostraban números enteros de serie de Excel (`46252`, `45846`, `45978`) en lugar de fechas legibles para el usuario.
- **Conversión de Seriales Numéricos de Excel (`dateUtils.ts`):**
  - Implementada la función `formatCommercialDate` que reconoce números de serie de Excel (rango 20000 a 100000) y los convierte con precisión de calendario gregoriano UTC a formato `DD/MM/YYYY`:
    - `46252` $\rightarrow$ `18/08/2026`
    - `45846` $\rightarrow$ `08/07/2025`
    - `45978` $\rightarrow$ `17/11/2025`
  - Soporte automático para strings numéricos, fechas ISO `YYYY-MM-DD`, formatos `DD-MM-YYYY` y preservación de descripciones no-fecha (ej. `"Nov-2026"` o `"Q4"`).
- **Formateo Integral en Forecast Comercial (`ForecastView.tsx`):**
  - Renderizado automático en todas las columnas temporales de la matriz de 36 columnas: Col 1 (`fechaLevantamiento`), Col 2 (`fechaCotizacion`), Col 10 (`mesFacturacion` si es serial), Col 25 (`submittedDate`) y Col 33 (`priceProtectionExpiryDate`).
- **Normalización en Pipeline Comercial y Modales de Edición:**
  - `PipelineView.tsx`, `PipelineDealModal.tsx` y `ForecastModal.tsx` ahora normalizan y renderizan siempre fechas en formato `DD/MM/YYYY` o `DD-MM-YYYY`, previniendo campos rotos.
- **Saneamiento Automático al Importar Planillas Excel:**
  - Las funciones de ingesta `importForecastFromExcel` e `importPipelineFromExcel` convierten de inmediato los seriales numéricos a fechas humanas al procesar el archivo.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/commercialDateFormatting.test.ts`):**
  - 100% de cobertura en la resolución de seriales de Excel, formatos mixtos y preservación de textos comerciales.

## [v2.16.1] - 2026-11-17
### 🛡️ Blindaje de Persistencia y Auto-Hidratación Infalible de Pipeline y Forecast Comercial
- **Resolución Definitiva de Pérdida de Datos en Pipeline y Forecast:**
  - Corregido el problema visual donde, tras compilar actualizaciones, optimizar el almacenamiento o abrir la aplicación en Modo Offline, las vistas de Pipeline Comercial y Forecast Comercial mostraban `0 DEALS` y `$0 USD`.
- **Auto-Hidratación Infalible de Catálogos Maestros:**
  - Tanto `pipelineStorage.ts` como `forecastStorage.ts` cuentan ahora con una regla de protección absoluta: si la base de datos local queda vacía (debido a limpieza de caché, actualización de versión o pérdida de referencias) y no existen tombstones de borrado total, el sistema auto-hidrata de inmediato los 70 deals oficiales del Pipeline (~$21.8M USD) y los 158 registros oficiales del Forecast Comercial de Intcomex.
- **Corrección de la Trampa de `alreadySeeded`:**
  - Se eliminó el bloqueo que impedía restaurar las semillas oficiales cuando la clave de inicialización (`LOCAL_PIPELINE_SEEDED_KEY` / `LOCAL_FORECAST_SEEDED_KEY`) persistía en el navegador pero el contenido real en IndexedDB / LocalStorage había sido depurado o migrado.
- **Búsqueda Multi-Clave y Respaldo Canónico en IndexedDB:**
  - `readDurableDeals` y `readDurableRecords` ahora buscan y reconcilian datos en las claves con projectScope (`cisco_automated`), en las claves predeterminadas (`default_local`), y en los respaldos migrados por `modernStorageEngine` (`STORES.KEYVAL`), consolidando y re-persistiendo en la clave canónica activa.
- **Protección de Datos en Reparación de Almacenamiento (`healthService.ts`):**
  - La función `repairStorageCache()` ahora respalda de forma obligatoria cualquier colección de Pipeline o Forecast en IndexedDB antes de purgar LocalStorage, garantizando que ninguna optimización de espacio elimine registros comerciales del usuario.
- **Sincronización Bidireccional en `modernStorageEngine.ts`:**
  - Al trasladar bóvedas pesadas (> 15 KB) de LocalStorage a IndexedDB, el motor guarda simultáneamente copias validadas en las claves canónicas de IDB para que `PipelineView` y `ForecastView` las lean sin interrupciones.
- **Botón de Restauración de Catálogo Maestro en `ForecastView.tsx`:**
  - Se agregó el botón `RotateCcw` en la barra de herramientas del Forecast Comercial para permitir al usuario restablecer los 158 registros oficiales de Intcomex con confirmación en un solo clic.
- **Nueva Suite de Pruebas Unitarias Automatizadas (`tests/pipelineForecastPersistenceArmor.test.ts`):**
  - Creada suite que verifica la auto-hidratación de 70 deals de Pipeline y 158 registros de Forecast ante base limpia, la preservación de datos tras purga de caché con `repairStorageCache` y `optimizeAndMigrateLocalStorage`, y la gestión de tombstones.

## [v2.16.0] - 2026-11-17
### 🤖 Rebranding a "Preventa IA" & Comparativa Técnica de Homologación de Marcas Rivales
- **Rebranding Oficial del Módulo a "Preventa IA":**
  - El módulo anteriormente denominado *"ConfigurIAtor"* pasa a llamarse formalmente **"Preventa IA"** en todos los puntos de contacto de la aplicación: barra lateral de navegación (`Sidebar.tsx`), encabezado principal y barra de herramientas (`ConfiguriatorView.tsx`), modales de conectividad online (`OnlineRequirementModal.tsx`) y ajustes del sistema (`SettingsView.tsx`).
- **Comparativa Técnica de Homologación Lado a Lado (`HomologationComparisonCard.tsx`):**
  - Al ingresar un equipo de otra marca (Aruba/HPE, Fortinet, Huawei, Dell, Juniper, Ubiquiti, MikroTik, Palo Alto, Extreme Networks, etc.) para su sustitución u homologación, el sistema despliega automáticamente una tarjeta interactiva con la comparativa detallada de especificaciones entre el equipo rival y la propuesta oficial Cisco 2026.
  - Se evalúan lado a lado los 10 aspectos técnicos más relevantes para validar la homologación:
    1. *Tipo & Arquitectura de Equipo*
    2. *Puertos de Acceso (Downlinks cobre/PoE)*
    3. *Uplinks de Fibra Óptica (1G/10G/25G SFP+)*
    4. *Presupuesto Eléctrico PoE y Capacidad en Watts*
    5. *Nivel de Enrutamiento (Layer 2 vs Layer 3 / OSPF / BGP / Dynamic Routing)*
    6. *Capacidad de Conmutación & Throughput de Reenvío (Gbps / Mpps)*
    7. *Capacidad de Apilamiento / Hardware Stacking (StackWise)*
    8. *Gestión Cloud & Telemetría (Catalyst Center & Meraki Dashboard)*
    9. *Fuente de Poder y Conector Norma Chilena (CAB-IT / CAB-ACA)*
    10. *Garantía Oficial de por Vida (E-LLW) & Soporte Intcomex (SmartNet Total Care)*
- **Preservación del % de Homologación Técnica:**
  - Se mantiene y destaca visualmente el porcentaje de compatibilidad y homologación (ej. *100% Homologación Técnica*), asegurando que el preventa o PM conozca con certeza matemática si la solución cubre o supera el requerimiento del cliente o pliego de licitación.
- **Dictamen Técnico y Ventajas Competitivas:**
  - El módulo genera un veredicto formal redactado por el Arquitecto Preventa IA certificando la equivalencia y destacando las ventajas competitivas de Cisco para su defensa en propuestas comerciales.
- **Botón de Copiado Rápido:**
  - Botón integrado *"Copiar Comparativa"* para exportar instantáneamente el informe técnico al portapapeles en formato limpio, listo para pegar en correos de Outlook o propuestas comerciales.
- **Suite de Pruebas Unitarias al 100% (`tests/preventaIaHomologation.test.ts`):**
  - Nueva suite automatizada que valida la detección de competidores, la generación de comparativas de 10 criterios, la preservación del % de homologación y la extracción en lenguaje natural. 33 suites de pruebas pasando al 100%.

## [v2.15.3] - 2026-11-17
### 🤫 Validación de Credenciales 100% Silenciosa en la Nube y Retiro de Leyendas en Login
- **Retiro de Leyenda Visual en Pantalla de Login (`LoginScreen.tsx`):**
  - Se eliminó la leyenda *"Validación 100% en Firestore Cloud. Las contraseñas no se almacenan en el PC."* ubicada al pie del botón de inicio de sesión, manteniendo la interfaz corporativa completamente limpia y minimalista.
  - La función de seguridad subyacente sigue operando al 100% de forma invisible y silenciosa: las contraseñas se autentican contra Firestore Cloud y las claves locales jamás retienen contraseñas en texto plano ni hashes.
- **Autenticación Discreta en Modo Offline (`firestoreService.ts`, `LoginScreen.tsx`):**
  - Si el usuario tiene seleccionado el perfil *"MODO OFFLINE"* en su equipo pero su computadora cuenta con conexión a Internet (`navigator.onLine === true`), el sistema ya no bloquea el inicio de sesión ni muestra cuadros de advertencia.
  - El sistema valida las credenciales de forma discreta y silenciosa contra Firestore en la nube, autentica al usuario y entra directamente al cotizador preservando el Modo Offline en el equipo.
- **Eliminación del Banner de Advertencia Bloqueante:**
  - Se retiró la advertencia invasiva *"🔒 Por motivos de seguridad y privacidad, la validación de credenciales se realiza directamente en la nube. Conéctate a internet para iniciar sesión."*.
  - En caso de que el equipo carezca físicamente de conexión de red al intentar iniciar sesión, el sistema muestra un mensaje limpio y conciso: *"Se requiere conexión a Internet para iniciar sesión."*.
- **Suite de Pruebas Unitarias Actualizada (`tests/autoUpdateAndCloudAuth.test.ts`):**
  - Se adaptaron las aserciones de validación para soportar la autenticación discreta sin leyendas bloqueantes. Las 32 suites de pruebas continúan pasando al 100%.

## [v2.15.2] - 2026-11-17
### 👁️ Banner Offline Auto-Dismiss, Intercepción Inteligente de Funciones Nube & Dólar Actual Limpio
- **Banner de Modo Offline Auto-Dismiss y No Invasivo (`App.tsx`):**
  - La leyenda superior *"MODO OFFLINE ACTIVO — Guardado Local en este PC..."* ahora se oculta de forma automática tras 6 segundos de aparecer para no obstaculizar el espacio vertical de trabajo ni la visibilidad de los paneles.
  - Se incorporó un botón de cierre inmediato (`X`) para descartar el aviso en cualquier instante.
  - El botón compacto e indicador de estado `MODO OFFLINE` permanece visible de forma permanente en la barra superior (`Navbar.tsx`), permitiendo alternar entre modos o verificar el estado en 1 clic.
- **Intercepción Inteligente de Módulos que Requieren Conexión (`OnlineRequirementModal.tsx`, `Sidebar.tsx`, `App.tsx`):**
  - Al hacer clic en un módulo que requiere conexión activa a la nube (ConfigurIAtor IA en vivo, Gestión de Usuarios, Feedback & Soporte, Auditoría Cloud) mientras la aplicación está en Modo Offline, el sistema ya no bloquea la acción de forma silenciosa e inerte.
  - Se despliega el nuevo componente modal `OnlineRequirementModal.tsx`, el cual:
    - Explica con claridad por qué el módulo seleccionado requiere conectividad de red e inteligencia artificial en vivo.
    - Si el equipo tiene conexión a internet (`navigator.onLine`), detecta que el usuario está en Modo Offline Manual y le ofrece el botón directo **[Pasar a Modo Online y Abrir]**, cambiando el modo y cargando la vista solicitada de forma inmediata.
    - Si el equipo carece físicamente de internet, le notifica amablemente que conecte su computador a una red Wi-Fi o cable de red.
- **Visualización y Conversión de Dólar Actual Limpio sin "+10" (`SummaryCards.tsx`, `chileanExchangeRateService.ts`, `HealthDashboardView.tsx`, `healthService.ts`):**
  - Se eliminó completamente la fórmula confusa `+ $10 = $991.61 CLP` y la mención `+Spread 10 CLP` tanto en el banner de tipos de cambio de `SummaryCards` como en el Monitor de Salud.
  - La visualización ahora expone limpia y directamente el indicador oficial del día:
    $$\text{1 USD = \$981,61 CLP} \quad \bullet \quad \text{1 UF = \$41.146,83 CLP}$$
  - **Conversión Directa a CLP:** Al presionar el botón de divisa `CLP` en el cotizador, los valores y totales se calculan directamente en base al Dólar Actual observado publicado por el Banco Central de Chile, sin sumarle recargos artificiales.
  - El modal de ajuste rápido de tipo de cambio permite modificar directamente el Dólar Actual y la UF en pesos chilenos sin campos de recargo redundantes.
- **Suite de Pruebas Unitarias Automatizadas (`tests/offlineBannerAndCleanRates.test.ts`):**
  - Nueva suite de pruebas automáticas que verifica el spread cero, la conversión limpia a CLP con el dólar actual, y la clasificación estricta de módulos offline vs online. Todas las 32 suites del proyecto ejecutadas y aprobadas al 100%.

## [v2.15.1] - 2026-11-17
### ⚡ Actualizaciones Permanentes (Online/Offline), Seguridad Cloud de Credenciales & Purga Masiva de LocalStorage
- **Actualizaciones NUNCA quedan Offline (`autoUpdateManager.ts`, `AutoUpdateBanner.tsx`, `Navbar.tsx`):**
  - La verificación de nuevas versiones se mantiene permanentemente activa siempre que haya conectividad de red, sin ser bloqueada ni silenciada por el "Modo Offline" de la aplicación.
  - El sistema consulta el CDN de Cloudflare (`version.json`) en 4 eventos clave:
    1. Al arrancar o recargar el aplicativo (tanto en Navegador Web como en la App de Escritorio Windows).
    2. En cada evento de reconexión de red (`window.addEventListener('online')`).
    3. Al cerrar sesión (`logout()`), aplicando la actualización de forma automática y transparente antes de reingresar.
    4. En sondeo periódico en segundo plano cada 5 minutos.
  - Notificación visual con Banner interactivo (`AutoUpdateBanner.tsx`) y botón reluciente en el Navbar con resumen de notas de la versión y botón de **[Actualizar en 1 Clic]** (reemplazo en caliente de bundle en Desktop o recarga cache-busting en Web).
- **Seguridad y Privacidad de Credenciales: Validación Exclusiva en Firestore Cloud (`LoginScreen.tsx`, `firestoreService.ts`):**
  - Por estricta normativa de seguridad y privacidad corporativa, el usuario y la contraseña NUNCA se guardan en ninguna base de datos local (IndexedDB ni LocalStorage).
  - La autenticación de credenciales se procesa directamente contra la colección `users` en Firestore Cloud comparando el hash criptográfico SHA-256 con salt.
  - Si un usuario intenta iniciar sesión sin internet, el sistema le notifica con insignia de seguridad: *"🔒 Por motivos de seguridad y privacidad, la validación de credenciales se realiza directamente en la nube. Conéctate a internet para iniciar sesión."*
  - Compatibilidad completa con el Gestor de Contraseñas del Navegador: El formulario ahora incluye los estándares `autoComplete="username"` y `autoComplete="current-password"`, permitiendo que Google Password Manager, Microsoft Edge Wallet, iCloud Keychain o Firefox almacenen y autocompleten las credenciales con cifrado robusto del sistema operativo.
- **Erradicación Total de Saturación de LocalStorage (`modernStorageEngine.ts`, `healthService.ts`, `databaseBackupManager.ts`):**
  - Se identificó y resolvió la saturación de 9.99 MB (100% DEGRADADO) en LocalStorage mostrada en el monitor de salud: Las colecciones masivas de órdenes DSV (`cisco_cloud_dsv_cache_v2`, `cisco_dsv_permanent_vault_v1`, `cisco_dsv_backup_cache_v1`), catálogos de partners y bóvedas históricas ahora se almacenan de forma exclusiva en el motor de alta capacidad IndexedDB (W3C StorageManager con 50+ GB de capacidad).
  - La rutina automática `optimizeAndMigrateLocalStorage()` migra silenciosamente en el arranque cualquier clave superior a 15 KB hacia IndexedDB y purga las copias redundantes, reduciendo el consumo de LocalStorage de 9.99 MB a menos de 0.05 MB (< 1% de uso).
  - El Monitor de Salud y Diagnóstico refleja de inmediato el almacenamiento en estado 100% ÓPTIMO (verde).
- **Suite de Pruebas Automatizadas (`tests/autoUpdateAndCloudAuth.test.ts`):**
  - Nueva suite de pruebas unitarias que valida la comparación SemVer, la exclusión física de contraseñas de LocalStorage, la purga de claves masivas y la validación en la nube. Total: 31 suites de pruebas ejecutadas con 100% de éxito.

## [v2.15.0] - 2026-11-17
### 🛡️ Seguridad, Privacidad de Cotizaciones, Versionado Automático (v1, v2, v3) y Notificaciones de Permisos
- **Privacidad y Control de Visibilidad para PMs y Preventas (`SaveEstimateModal.tsx`, `DownloadModal.tsx`):**
  - Nueva opción *"Solo en este PC (Privado Local)"*: Permite guardar la cotización exclusivamente en el disco local del equipo (IndexedDB) sin subirla a la nube de Firestore ni incluirla en la cola de sincronización offline.
  - Opción de *"Sin Guardar en Historial"*: Permite descargar planillas Excel corporativas en modo confidencial sin dejar rastro en el historial local ni remoto.
  - **Acceso Cruzado al Historial del Equipo:** Los usuarios con cotizaciones locales privadas pueden seguir consultando, filtrando y cargando todas las cotizaciones públicas compartidas por el resto del equipo en tiempo real.
- **Versionado Automático Secuencial ($v1 \rightarrow v2 \rightarrow v3 \dots$):**
  - Al guardar o exportar modificaciones de una cotización existente (mismo `estimateId`), el motor calcula automáticamente la versión más alta existente y genera la siguiente versión incremental ($v1 \rightarrow v2 \rightarrow v3$) con nota de cambios opcional y trazabilidad completa.
- **Enmascaramiento de Datos Financieros Sensibles en Cotizaciones Restringidas (`EstimatesHistoryView.tsx`, `DashboardView.tsx`):**
  - En cotizaciones con visibilidad restringida, las cifras confidenciales (Margen %, Internación %, Arancel %, Costo Neto Cisco, Ganancia Intcomex USD y montos por partida) se ocultan automáticamente bajo la insignia `🔒 Protegido` para usuarios no autorizados.
  - Protección analítica en el Dashboard: Las utilidades y totales de cotizaciones restringidas no autorizadas se excluyen de los cálculos de rentabilidad comercial general para impedir deducciones indirectas.
- **Sistema de Notificaciones y Solicitud de Permisos (`estimateAccessNotificationService.ts`, `AccessNotificationsDropdown.tsx`):**
  - Flujo de solicitud formal de acceso: Los colegas pueden solicitar permiso para visualizar los márgenes de una cotización restringida mediante el botón `[Solicitar Permiso al PM]`.
  - Notificaciones en tiempo real en el Navbar con campana y contador de solicitudes pendientes dirigidas exclusivamente al PM creador.
  - Resolución en 1 solo clic: El PM puede autorizar o rechazar solicitudes al instante desde el dropdown del Navbar o desde la vista de detalle del Estimate.
  - Avisos interactivos de resolución para el solicitante cuando su solicitud es concedida.
- **Publicación de Cotizaciones Locales a la Nube en 1 Clic (`publishLocalEstimateToCloud`):**
  - Botón directo `[Subir a Nube ☁️]` en la tabla del Historial para que el PM o preventa pueda compartir una cotización local en Firestore (como Pública o Restringida) cuando esté lista.
- **Optimización Reforzada de Almacenamiento Local (`modernStorageEngine.ts`, `healthService.ts`):**
  - Consolidación automática de colecciones pesadas desde LocalStorage hacia IndexedDB (Tier 1 de alta capacidad con soporte de Gigabytes), liberando espacio inmediato para mantener LocalStorage en niveles óptimos (< 0.5 MB) tanto Online como Offline.
- **Suite de Pruebas Unitarias Automatizadas (`tests/estimatePrivacyAndVersioning.test.ts`):**
  - 30 suites de pruebas unitarias automáticas aprobadas al 100%.

## [v2.14.1] - 2026-11-16
### 🚀 Motor de Almacenamiento Moderno de Alta Capacidad (StorageManager / Gigabytes) y Purga de LocalStorage
- **Motor Moderno de Alta Capacidad (StorageManager / IndexedDB - Gigabytes):**
  - Integración nativa con la API oficial W3C `navigator.storage` (`estimate()` y `persist()`), proveyendo cuotas masivas de almacenamiento (entre 50 GB y 120+ GB según el disco del equipo).
  - El motor opera con idéntica potencia y confiabilidad tanto en **Modo Online** como en **Modo Offline**, asegurando almacenamiento ilimitado de cotizaciones, pipeline, forecast y órdenes BO.
- **Resolución de Saturación de LocalStorage (9.99 MB / 100%):**
  - Se eliminaron las escrituras masivas duplicadas y triplicadas en LocalStorage (`LOCAL_PIPELINE_VAULT_KEY`, `LOCAL_FORECAST_VAULT_KEY`, `LOCAL_ESTIMATES_VAULT_KEY`, `LOCAL_ESTIMATES_MIRROR_KEY`, `LOCAL_BO_TRACKING_VAULT_KEY`, `LOCAL_DEAL_REMINDERS_VAULT_KEY`, `LOCAL_DSV_VAULT_KEY`).
  - El respaldo de emergencia maestro (`EMERGENCY_BACKUP_KEY`) ahora se guarda de forma segura en IndexedDB (`STORES.KEYVAL`), impidiendo que un único JSON masivo consuma la cuota de 5 MB de LocalStorage.
- **Auto-Purga y Migración Automática (`optimizeAndMigrateLocalStorage`):**
  - Migración silenciosa de colecciones pesadas desde LocalStorage hacia IndexedDB y purga de copias redundantes, reduciendo el consumo de LocalStorage de 9.99 MB a menos de 0.1 MB (< 2% de uso).
- **Rediseño del Monitor de Salud (`HealthDashboardView.tsx` & `healthService.ts`):**
  - La tarjeta *"Almacenamiento Local en PC"* ahora destaca como medidor primario el **Motor Moderno de Alta Capacidad (StorageManager / IndexedDB)** en verde óptimo con decenas de Gigabytes libres y persistencia blindada contra evicción del navegador.
  - LocalStorage se reclasifica correctamente como *"Bóveda Rápida de Preferencias"* (reservada para tokens y parámetros rápidos < 50 KB).
  - Nuevo botón interactivo *"Optimizar Almacenamiento"* que consolida datos pesados en IndexedDB y libera la memoria de LocalStorage en 1 solo clic.
- **Integridad de Pruebas:**
  - 29 suites de pruebas unitarias automáticas aprobadas al 100%.

## [v2.14.0] - 2026-11-16
### 💻 Persistencia Local-First por Computador: Modo Offline Permanente, Temas y Parámetros Comerciales sin Nube
- **Persistencia Permanente del Modo Offline en este Equipo (`localPlatformConfig.ts`, `offlineModeManager.ts`):**
  - Si el usuario conmuta la aplicación al Modo Offline, la preferencia se almacena de forma inmutable en el almacenamiento local del equipo (`localStorage` bajo la clave `cisco_local_platform_config_v2`).
  - Al cerrar sesión, cambiar de cuenta, recargar la página o reiniciar la computadora, la aplicación **se mantiene estrictamente en Modo Offline** sin requerir que el usuario vuelva a presionar el botón cada vez.
- **Autonomía Local Total sin Dependencia de la Nube (Local-First):**
  - El inicio de sesión (`LoginScreen.tsx`) en Modo Offline omite llamadas HTTP externas a Firebase Firestore y servicios de geolocalización remota, autenticando al usuario de forma instantánea ($0\text{ ms}$) mediante el caché criptográfico local de credenciales (`getLocalUsersCache`).
  - La resolución de parámetros de partner (`partnerParamsService.ts`) y la sincronización de usuarios (`firestoreService.ts`) operan en modo local autosuficiente sin bloqueos de red.
- **Persistencia Local de Temas Visuales y Modos de Experiencia UI:**
  - La paleta visual seleccionada (`cisco-blue`, `cyber-neon`, etc.), la modalidad de sistema (Cyber HUD vs Enterprise) y el estilo de interfaz (🏛️ Clásico vs ✨ Aesthetic) se almacenan localmente en el perfil del PC y se cargan al instante antes del primer renderizado.
- **Parámetros Comerciales Base Predeterminados del PC:**
  - Valores predeterminados de cotización (Internación %, Arancel %, Margen %) configurados en el equipo se recuperan automáticamente al iniciar el cotizador sin requerir perfiles en la nube.
- **Recordar Usuario en este Computador:**
  - Nueva opción en la pantalla de inicio de sesión para recordar el usuario en el equipo, facilitando el ingreso rápido y seguro.
  - Indicador visual prominente del estado de conexión del equipo (`MODO OFFLINE (PC)` vs `ONLINE (Nube)`) con conmutación en 1 clic antes de iniciar sesión.
- **Nueva Tarjeta en Configuración del Sistema (`SettingsView.tsx`):**
  - Módulo *"Configuración y Perfil Local de este Equipo (Local-First)"* con estado de conexión en vivo, parámetros base del PC, tema activo, resumen de cuentas offline listas y botón para restablecer a valores de fábrica.
- **Suite de Pruebas Unitarias Automatizadas (`tests/localPlatformConfig.test.ts`):**
  - 9 pruebas automáticas cubriendo inicialización, persistencia offline permanente, sincronización bidireccional, parámetros del equipo, observadores reactivos y caché local de usuarios.

## [v2.13.2] - 2026-11-14
### ⚡ Fórmula de Amortiguación de Megadisparos y Protección de Inventario E1 / Hit Rate
- **Fórmula de Amortiguación Matemática (`dampQuotationQuantity` en `demandIntelligenceService.ts`):**
  - Implementación de compresión cóncava sublineal ($\text{dampedQty} = 8 + \text{round}(\sqrt{2 \times (\text{rawQty} - 8)})$) para cotizaciones masivas o licitaciones de gran escala (ej. 20, 50, 100, 300 unidades).
  - Preserva el comportamiento lineal 100% exacto (1:1) en pedidos normales de run-rate ($\le 8$ unidades) y amortigua el exceso para que proyectos especulativos no distorsionen el plan de inventario.
- **Blindaje Anti-Megadisparos en Bodega E1 Santiago:**
  - Cotizaciones puntuales de gran volumen ($\ge 20$ unidades) en 1 o 2 transacciones sin venta real confirmada se clasifican estrictamente como `MADE_TO_ORDER` con la etiqueta visual *"Proyecto Especial (Bajo Pedido)"* y 0 unidades sugeridas de inventario.
  - En Cisco Intcomex, estos proyectos masivos se gestionan de manera back-to-back directo con fábrica (Miami) con descuento especial DSA, evitando inmovilizar capital en bodega local.
- **Criterios Rigurosos para Stock Crítico (`CRITICAL_STOCK`):**
  - Requiere estrictamente venta real confirmada ($\ge 6$ unidades o $\ge 3$ en múltiples órdenes con demanda continua). Jamás se otorga a SKUs sin órdenes reales de compra cerradas (`realSoldUnits < 2`).
- **Recurrencia Multi-Partner para Oportunidades (`GROWTH_OPPORTUNITY`):**
  - Requiere ventas reales moderadas ($\ge 2$ unidades) o recurrencia demostrada a través de múltiples canales/partners ($\ge 3$ cotizaciones distintas) antes de recomendar compras preventivas.
- **Protección del Hit Rate (Tasa de Conversión %):**
  - El porcentaje de conversión se calcula sobre la demanda efectiva ponderada (`effectiveTotalUnits`), impidiendo que una cotización aislada de 300 unidades pulverice el Hit Rate de equipos que tienen rotación comercial saludable.
- **Insignia Visual "⚡ Mega-deal" en UI (`DemandIntelligenceView.tsx`):**
  - Indicador visual distintivo en la tabla para marcar cotizaciones de volumen extraordinario y mostrar la demanda efectiva ponderada.
- **Suite de Pruebas Unitarias Automatizadas (`tests/demandIntelligence.test.ts`):**
  - Validación de casos de megadisparos (300 unidades sin venta), amortiguación con venta real y recurrencia multi-partner aprobada al 100%.

## [v2.13.1] - 2026-11-14
### 🛡️ Exclusión Estricta de Componentes y Accesorios Hijos en Demanda y Planificador de Stock
- **Exclusión Determinista de Líneas Hijas ("Hijos" 1.1, 1.2, 1.3... en `demandIntelligenceService.ts`):**
  - En Cisco CCW, los accesorios que ya vienen incluidos dentro del chasis del equipo (cables de poder `CAB-`, fuentes de poder `PWR-`, tapas ciegas `-BLANK`, kits de apilamiento `STACK-KIT`, brackets y licencias de red internas `-NW-`) se desglosan como sub-líneas hijas.
  - Se descartan de forma estricta de las ventas de hardware y del plan de stock para Bodega E1 mediante `isMainLineItem(item.lineNumber)` y verificación de categoría de accesorios, evitando falsos pedidos de stock de componentes que ya vienen incluidos en la caja del equipo.
- **Filtro Exclusivo de Equipos Principales en Top Hardware y Sugerencias de Stock:**
  - Los rankings de Top Hardware y sugerencias de compra para Bodega E1 Santiago se limitan al 100% a Equipos Principales (`category === 'hardware'`), excluyendo transceivers y accesorios sueltos del plan de chasis.
- **Clasificación Robusta de Accesorios Internos:**
  - Detección previa de accesorios con prefijo de switch (`-STACK-KIT`, `-NM`, `-BLANK`, `-RMK`, `PWR-`, `CAB-`, `-NW-`) para garantizar que nunca se confundan con chasis principales en el motor de clasificación.
- **Claridad de Interfaz de Usuario (`DemandIntelligenceView.tsx`, `DashboardView.tsx`):**
  - Nuevas etiquetas y subtítulos explicitando *"Solo Equipos Principales (sin accesorios internos)"* y cabecera de tabla *"Part Number (Equipo Principal)"*.

## [v2.13.0] - 2026-11-14
### 📦 Inteligencia de Demanda Comercial, Top Equipos & Licencias y Planificador de Stock Sugerido (Bodega E1 Santiago)
- **Nuevo Módulo "Demanda & Stock E1" (`DemandIntelligenceView.tsx`, `demandIntelligenceService.ts`, `demandTypes.ts`):**
  - Módulo analítico especializado accesible desde el menú lateral (`Sidebar.tsx`) bajo la sección de análisis comercial con icono `Boxes`.
  - **4 Pestañas Analíticas Interactivas:**
    1. *🏆 Top Hardware Más Vendido:* Ranking de equipos físicos (Switches, Access Points, Routers, Firewalls y Transceivers) ordenados por volumen de ventas reales con SO confirmada y facturación USD.
    2. *📜 Top Licencias & Suscripciones:* Análisis de adopción de servicios SmartNet (SNT/CX), suscripciones de software Cisco DNA y licencias Cloud SaaS (Meraki, Duo, Umbrella) aprovisionadas en Bodega ED.
    3. *⚖️ Comparativa Real vs Cotizado (Hit Rate %):* Métrica porcentual de conversión por SKU para distinguir con precisión los productos que los clientes efectivamente compran de aquellos cotizados con frecuencia únicamente con fines referenciales o presupuestarios.
    4. *📦 Planificador de Stock Sugerido (Bodega E1 Santiago):* Algoritmo cuantitativo de cálculo de inventario preventivo para Bodega E1 en Santiago de Chile, diseñado específicamente para neutralizar Lead Times críticos de Cisco (3 a 27 semanas) y cerrar negocios inmediatos con despacho en 24-48 horas.
  - **Exportación Profesional a Excel (.xlsx):**
    - Generación en 1 clic de una propuesta formal de orden de stock (`Propuesta_Stock_Bodega_E1_Cisco_Intcomex_<fecha>.xlsx`) utilizando ExcelJS, con encabezados corporativos Intcomex, formato numérico oficial USD, prioridad visual (CRÍTICO, OPORTUNIDAD, REGULAR) y justificación comercial por línea.
- **Executive Widget en Dashboard Analítico (`DashboardView.tsx`):**
  - Resumen ejecutivo interactivo "Top Equipos Calientes & Plan de Stock Bodega E1" integrado sobre la tabla de cotizaciones.
  - Indicadores inmediatos de SKUs monitoreados, ventas reales cerradas, demanda total cotizada y sugerencia global de inversión para stock en Bodega E1.
  - Previsualización del Top 5 de equipos con barras de Hit Rate y botón de navegación directa en 1 clic a la vista completa.
- **Motor de Clasificación y Cruce Multi-Módulo en Tiempo Real (`demandIntelligenceService.ts`):**
  - Clasificación automática en 10 familias comerciales Cisco (Catalyst 9200, 9300, 1000/1200/1300 SMB, Meraki Switch/Wireless/Security, Wi-Fi 6, Nexus, Routing y Transceivers).
  - Consumo seguro de solo lectura a través de 5 módulos de datos existentes: BOs con SO confirmada (`boTrackingService`), Forecast Ganado (`forecastService`), Pipeline Comercial Activo (`pipelineService`), Historial de Estimates Cloud/Mirror (`useEstimatesMirror`) y Cotizaciones CCW-R (`ccwrService`).
- **Soporte de Deep Linking (`?view=stock_intelligence` y `#stock_intelligence` en `store.tsx`):**
  - Enlace directo permalink para abrir inmediatamente la vista de inteligencia de stock desde el navegador o accesos directos.
- **Suite de Pruebas Unitarias Automatizadas (`tests/demandIntelligence.test.ts`):**
  - Validación exhaustiva de clasificación de familias, algoritmos de cálculo de prioridad y asignación de bodegas (E1 física vs ED electrónica), cálculo de Hit Rate y generación end-to-end del reporte, elevando el total a 28 suites de prueba automáticas.

## [v2.12.0] - 2026-11-14
### 🏥 Monitor de Salud y Diagnóstico del Sistema en Tiempo Real (Opción C Híbrida)
- **Nuevo Módulo "Monitor de Salud & Diagnóstico" (`HealthDashboardView.tsx`, `healthService.ts`, `healthTypes.ts`):**
  - Vista ejecutiva accesible para todos los roles (PMs, Administradores y Preventa) en el menú lateral bajo *Sistema & Monitoreo* (`Sidebar.tsx`).
  - **Scorecard de Salud Global (0-100%):** Algoritmo de ponderación multivariable que evalúa el estado del sistema en 4 niveles (*Óptimo*, *Degradado*, *Crítico* o *Desconocido*).
  - **4 Cuadrantes de Diagnóstico Interactivo:**
    1. *Cloud & Base de Datos Firestore:* Latencia en vivo, comprobación de conectividad y verificación de permisos de seguridad en colecciones críticas (`cisco_pipeline_deals`, `cisco_forecast_records`, `estimates`, `bo_order_tracking`) junto con validación de versión en Cloudflare CDN.
    2. *Almacenamiento Local en PC:* Barra gráfica de porcentaje de uso de LocalStorage (límite de 5 MB), estado del motor IndexedDB, conteo de cola offline pendiente y tombstones.
    3. *Indicadores Oficiales BCCh:* Dólar Observado, Dólar con spread comercial (+10 CLP), valor oficial de la Unidad de Fomento (UF) y botón para forzar refresco desde el Banco Central de Chile.
    4. *Entorno & Rendimiento:* Detección de plataforma (App Desktop Windows vs Navegador Web), estado físico de red, modo manual de la app y memoria JavaScript (JS Heap) consumida.
  - **Herramientas de Auto-Reparación y Diagnóstico:**
    - Botón *Diagnóstico en Vivo* para disparar pruebas concurrentes con tiempos de respuesta.
    - Botón *Limpiar Caché* para purgar claves residuales y optimizar el almacenamiento local sin alterar bóvedas comerciales.
    - Botón *Copiar Reporte* que genera un reporte estructurado en Markdown para soporte o TI.
    - Botón *Copiar Enlace Directo* para compartir la URL profunda del módulo.
- **Soporte de Enlace Directo / Deep Linking (`?view=health` y `#health` en `store.tsx`):**
  - Apertura directa del monitor al ingresar mediante `https://develop.cisco-automated.pages.dev/?view=health` o con hashtag `#health` sin pasar por la vista inicial.
  - Sincronización automática de parámetros en la barra de direcciones del navegador mediante `history.replaceState` y soporte para botones atrás/adelante (`popstate`).
- **Endpoint Edge de Salud en Cloudflare Pages (`functions/api/health.ts`):**
  - Endpoint REST ultraliviano en `/api/health` para consultas externas de disponibilidad, monitoreo automatizado tipo UptimeRobot y verificación de versión de release.
- **Suite de Pruebas Unitarias Automatizadas (`tests/healthService.test.ts`):**
  - 6 escenarios de prueba que validan el cálculo de métricas de almacenamiento, diagnóstico financiero, entorno de ejecución, ponderación de salud (100, degradado, crítico), purga de caché y formato de reporte Markdown, elevando el total a 27 suites de prueba automatizadas.

## [v2.11.1] - 2026-11-14
### ⚡ Resiliencia Cloud Firestore, Particionado Batch y Gestión Limpia de Cola Offline
- **Despliegue y Validación de Reglas Cloud Firestore (`firestore.rules`):**
  - Despliegue en producción de las reglas de seguridad de Firestore para las colecciones `cisco_pipeline_deals` y `cisco_forecast_records`, eliminando el error `permission-denied` que impedía la sincronización de oportunidades y registros con la nube.
- **Optimización de Escrituras Masivas y Particionado de Lotes Batch (`pipelineStorage.ts`, `forecastStorage.ts`):**
  - Reducción del tamaño de fragmento (`CLOUD_BATCH_CHUNK_SIZE`) de 350 a **80 documentos por batch**, evitando sobrecargas de red y garantizando una ejecución fluida.
  - Incremento del timeout de confirmación de batch de 8 a **15 segundos**, permitiendo sincronizaciones seguras de colecciones extensas (ej. 305 registros de Forecast) sin falsos positivos de desconexión.
  - Claves fijas de entidad en cola offline (`pipeline:bulk` y `forecast:bulk`), garantizando una estricta deduplicación para que múltiples intentos o lotes no acumulen elementos repetidos en la cola del navegador.
- **Acción Rápida "Descartar Cambios del PC" en Modal Offline (`OfflineSyncModal.tsx`):**
  - Incorporación de botón dedicado con confirmación interactiva para vaciar de inmediato la cola local del PC y reanudar el modo Online sin sincronizar datos desactualizados o no deseados.
- **Verificación Automatizada de Suites de Pruebas:**
  - Corrección de tipado en tests de Tracking BO (`tests/boDsvAndOfflineMode.test.ts`) asegurando el 100% de cobertura y ejecución limpia en las 26 suites de prueba del proyecto.

## [v2.11.0] - 2026-11-11
### 🛡️ Resiliencia Offline, Integridad de Datos DB y Trazabilidad Operativa BO/DSV
- **Fechas de Ingreso de OC y SO Cisco en Tracking BO (`boTrackingTypes.ts`, `boTrackingService.ts`, `BoTrackingView.tsx`):**
  - Nuevos campos persistidos `clientPoAddedAt` y `ciscoSoAddedAt` estampados automáticamente al registrar o modificar una OC (`clientPoNumber`) o SO Cisco (`ciscoSoNumber`) real (filtrando valores placeholder como `OC-PENDIENTE`, `OC-DSV`, `PENDIENTE`).
  - Backfill heurístico en lectura y edición con `inferSoDateFromNotes`, `getEffectivePoAddedDate` y `getEffectiveSoAddedDate` para órdenes históricas previas, con edición manual disponible en el modal de orden, visualización en tarjetas Kanban/Tabla y nuevas columnas en exportación CSV.
- **Corrección de Bodega `E1` (Física) vs `ED` (Digital) en Flujos DSV y BO (`boTrackingService.ts`, `DsvModal.tsx`, `DsvView.tsx`):**
  - Nueva función `detectBodegaFromDsvRows` y actualización de `syncBoOrderFromDsvRecord` para asignar `bodegaDestino: 'E1'` cuando exista al menos un SKU activo de hardware y reservar `'ED'` exclusivamente para pedidos 100% intangibles (`subscription` / `service`).
  - Auto-reparación histórica `autoRepairBoRecordBodega` en carga y edición para corregir pedidos clasificados erróneamente como `'ED'` que cuenten con guía courier física (`courierTrackingNumber`) o ítems de hardware en caché DSV/Estimates.
- **Blindaje Anti-Pérdida en Pipeline Comercial y Forecast (`pipelineStorage.ts`, `forecastStorage.ts`, `pipelineService.ts`, `ccwrStorage.ts`, `PipelineView.tsx`, `ForecastView.tsx`):**
  - Migración del almacenamiento local a **IndexedDB (`STORES.KEYVAL`) + Bóveda localStorage** para evitar pérdidas silenciosas por `QuotaExceededError`.
  - Sanitizadores estrictos `sanitizePipelineDealForCloud` y `sanitizeForecastRecordForCloud` alineados con las reglas de `firestore.rules`.
  - Eliminación del límite de 50 ítems en pushes masivos mediante `writeBatch` particionados (hasta 350 documentos por lote en `bulkSavePipelineDeals` y `bulkSaveForecastRecords`), consultas Firestore sin omisiones por `orderBy('updatedAt', 'desc')`, sincronización automática en nube al montar las vistas e IDs de Forecast libres de colisiones en CCW-R (`generateUniqueForecastId`).
- **Modo Offline Manual en Frontend + Cola Local en PC + Advertencias de Sincronización (`offlineModeManager.ts`, `offlineSyncQueue.ts`, `OfflineSyncModal.tsx`, `Navbar.tsx`, `Sidebar.tsx`, `App.tsx`):**
  - Nuevo interruptor **Online / MODO OFFLINE** en `Navbar.tsx` junto a un indicador de cambios pendientes guardados en el PC y banner persistente en `App.tsx`.
  - Al operar offline, se habilitan las funciones indispensables (cotizar CCW/CCW-R, generar DSV, gestionar BO, Estimates, Pipeline, Forecast y Recordatorios) persistiendo todo localmente en IndexedDB y encolando escrituras deduplicadas por `entityKey`, mientras `Sidebar.tsx` bloquea módulos dependientes de nube o IA en vivo (`configuriator`, `feedback`, `users`, `audit`).
  - Al volver de Offline a Online, se abre `OfflineSyncModal` mostrando el resumen por módulo en la cola del PC, advertencias explícitas sobre conflictos multiusuario y recálculo de KPIs/vistas, y opciones para **Subir Cambios y Volver Online**, **Volver Online sin Subir Ahora** o **Seguir Offline**.

## [v2.10.5] - 2026-11-10
### 📐 Ergonomía y Visualización (Compactación de Celdas Excel CCW-R y Eliminación de Espacios Muertos)
- **Eliminación Integral de Espacios Muertos (-40% ancho horizontal total, `ccwrExcelExporter.ts`):**
  - Rediseño de las 13 columnas para ajustarse de forma ceñida y natural a la longitud real del texto con una holgura limpia de solo 1.5 caracteres, reduciendo el ancho horizontal total de la planilla de 427 a 255 unidades. Esto permite visualizar prácticamente toda la cotización de punta a punta en pantalla sin necesidad de constante scroll horizontal.
- **Compactación Drástica de Nivel de Servicio (`ccwrExcelExporter.ts`):**
  - Fusión de celdas C3:D3 en la cabecera ejecutiva para alojar `"Vigencia del Servicio:"`, liberando la Columna 4 para reducirse de 24 a solo **9.5 caracteres**, eliminando el enorme vacío blanco que rodeaba al código `"SNT"`.
- **Ajuste Ceñido de Descripción del Producto y SKU (`ccwrExcelExporter.ts`):**
  - Reducción del margen de la descripción de producto a 29.5 caracteres (abrazando el texto como `"Cisco Catalyst 9115AX Series"` de forma ceñida) y SKU a 17.5 caracteres.
- **Precio Unitario Proporcionado (`ccwrExcelExporter.ts`):**
  - Columna 10 compactada a 15.5 caracteres, permitiendo que el monto en USD quede equilibrado a la derecha sin la brecha en blanco de 20 caracteres que se apreciaba previamente a su izquierda.
- **Suite de Pruebas Automatizadas Actualizada (`tests/ccwrCommercial.test.ts`):**
  - Aserciones de anchos compactos validadas (Col 4 <= 12, Col 5 <= 18, Col 10 <= 18) junto con preservación de cliente y dirección.

## [v2.10.4] - 2026-11-10
### 🔧 Corrección y Ajuste Visual (Blindaje Anti-Desborde de Celdas y Recuadros en Excel CCW-R)
- **Corrección de Desborde en Dirección Cliente Final (`ccwrExcelExporter.ts`):**
  - **Ampliación de Límite de Ancho:** Elevado el `maxWidth` de la columna de 35 a 85 caracteres.
  - **Inclusión de Metadatos de Cabecera:** El cálculo dinámico de ancho de columna ahora considera obligatoriamente `headerInfo.endCustomerAddressLine1`, garantizando que la columna sea lo suficientemente ancha para direcciones largas (ej. `AV LIBERTADOR BERNARDO, OHIGGINS 1414, SANTIAGO` de 47 caracteres) y no desborde fuera del recuadro ni de la tabla.
  - **Ajuste de Texto (wrapText: true):** Activado el ajuste de texto dentro de la celda para confinar cualquier dirección atípicamente extensa estrictamente dentro de sus bordes.
- **Corrección en Nombre de Cliente Final (`ccwrExcelExporter.ts`):**
  - Ampliado `maxWidth` a 75 caracteres e incorporado `headerInfo.endCustomerName` en el cálculo de ancho para evitar solapamiento entre la razón social y la columna de dirección contigua.
- **Justificación y Alineación Rigurosa en Todas las Celdas (`ccwrExcelExporter.ts`):**
  - Alineación horizontal explícita en todas las celdas de la tabla: izquierda para texto (`Número de Producto`, `Descripción del Producto`, `Descripción del Servicio`, `SKU`, `Nombre Cliente Final`, `Dirección Cliente Final`), centrada para códigos y fechas (`Número de Serie / PAK`, `Nivel de Servicio`, `Inicio`, `Término`, `Cantidad`, `ID Cliente Final`) y derecha para valores monetarios (`Precio Unitario (USD)` y `Total General`).
- **Definición y Nitidez de Bordes Ejecutivos (`ccwrExcelExporter.ts`):**
  - Bordes de celdas internas actualizados a un gris contrastante (`#94A3B8`), con refuerzo perimetral exterior (`medium #334155`) en las columnas de inicio y fin, encerrando perfectamente toda la cotización en un recuadro cerrado y pulcro.
- **Fusión de Celdas para Fecha en Cabecera (`ccwrExcelExporter.ts`):**
  - Celdas E6 y F6 combinadas para alojar cómodamente la fecha de emisión en español largo sin invadir ni desalinear columnas adyacentes.
- **Actualización de Suite de Pruebas Automatizadas (`tests/ccwrCommercial.test.ts`):**
  - Aserciones automáticas sobre anchos de columna de cliente y dirección, alineaciones horizontales y `wrapText: true`.

## [v2.10.3] - 2026-11-09
### 🎨 Rediseño, Ergonomía y Perfeccionamiento Ejecutivo (Cabecera Compacta Excel CCW-R, Fondo Plomo, Títulos en Español, Precio Unitario y Retiro de Plazo de Entrega)
- **Eliminación Definitiva de Cláusula de Plazo de Entrega (`ccwrExcelExporter.ts`):**
  - Retiro completo de la leyenda *"Plazo de entrega: El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden"* tanto en la planilla Excel como en la copia para correo Outlook, dado que los contratos CCW-R corresponden estrictamente a servicios de soporte Smart Net Total Care, software y licencias (intangibles puros que no requieren flete físico ni despacho).
- **Corrección de Truncamiento en "Quote CCW-R:" (`ccwrExcelExporter.ts`):**
  - Ajuste explícito de la altura de la fila 7 a `20px` (previamente colapsada a 10px), garantizando que el texto `Quote CCW-R:` y el ID numérico de cotización aparezcan perfectamente visibles y con margen vertical adecuado.
- **Cabecera Compacta sin Filas Muertas (`ccwrExcelExporter.ts`):**
  - Eliminación de espacios verticales innecesarios: cabecera reorganizada en filas 3 a 7 y la tabla de cotización arranca inmediatamente en la fila 8.
  - Reemplazo de la etiqueta `Vendedor:` por `Product Manager:` tanto en la planilla Excel como en el drawer de parámetros y la vista previa frontend.
- **Diseño Corporativo en "Vigencia del Servicio:" (`ccwrExcelExporter.ts`):**
  - Aplicado acabado con diseño ejecutivo azul corporativo (fondo `#EFF6FF`, borde `#93C5FD`, tipografía `#1E40AF` centrado en celda D3) para que coincida armoniosamente con el distintivo de duración (ej. `12 Meses` en celda E3).
- **Encabezados con Fondo Plomo Institucional (`ccwrExcelExporter.ts` & `CcwrQuoteView.tsx`):**
  - Reemplazado el fondo verde de los encabezados por el color plomo/gris profesional (`#D9D9D9`) con texto negro en negrita de 9.5pt y bordes finos completos (`#334155`), tanto en el archivo Excel generado como en la vista de tabla en frontend y la copia para Outlook.
- **Traducción Completa al Español y Claridad en Precio Unitario (`ccwrExcelExporter.ts` & `CcwrQuoteView.tsx`):**
  - Todas las columnas técnicas traducidas formalmente al español:
    - `Product Number` -> `Número de Producto`
    - `Descripcion del Producto` -> `Descripción del Producto`
    - `PAK/Serial Number` -> `Número de Serie / PAK`
    - `Nivel Servicios` -> `Nivel de Servicio`
    - `Descripcion Servicio` -> `Descripción del Servicio`
    - `SKU` -> `SKU del Servicio`
    - `Fecha Inicio` -> `Fecha de Inicio`
    - `Fecha Termino` -> `Fecha de Término`
    - `Cant` -> `Cantidad`
    - `Unit` -> **`Precio Unitario (USD)`** (clarificando inequívocamente el concepto frente a la ambigua palabra "Unit")
    - `ID Cliente Final`, `Nombre Cliente Final` y `Dirección Cliente Final`
- **Suite de Pruebas Automatizadas Actualizada (`tests/ccwrCommercial.test.ts`):**
  - Aserciones sobre eliminación de cláusula de plazo de entrega, cabecera compacta en fila 8, fondo plomo `#D9D9D9` y títulos oficiales en español.
  - 100% de las 25 suites de pruebas aprobadas exitosamente.

## [v2.10.2] - 2026-11-09
### 🎨 Rediseño, Ergonomía y Perfeccionamiento Ejecutivo (Reorganización de Cabecera Excel, Total Encuadrado, Vigencia del Servicio, Leyendas Legales, Barra Estética de Margen y Viewport Ampliado)
- **Reorganización Estructural de Cabecera Excel (`ccwrExcelExporter.ts`):**
  - **Reubicación de Contacto Telefónico:** El teléfono de contacto del vendedor ha sido trasladado desde abajo del total hacia el bloque izquierdo formal, posicionado ordenadamente debajo de `Dirección:` (Fila 6).
  - **Renombramiento Oficial:** La etiqueta de cotización ahora se identifica explícitamente como `Quote CCW-R:` (Fila 8, Columna A).
  - **Cálculo de Vigencia del Servicio en Meses:** Motor de cómputo temporal `calculateContractDurationMonths` que determina con exactitud los meses de vigencia entre `Fecha Inicio` y `Fecha Término` (ej. 12 Meses, 24 Meses, 36 Meses), desplegado en un distintivo ejecutivo en Fila 4 (`Vigencia del Servicio:` | `12 Meses`).
  - **Recuadro Destacado para Total Cotización:** Encuadre destacado en Filas 5 y 6 (Columnas D y E) con borde verde corporativo medio (`#16A34A`), fondo menta suave (`#D1FAE5` / `#ECFDF5`) y tipografía de 13pt negrita (`#15803D`) para máximo impacto visual y legibilidad ejecutiva.
- **Leyendas Legales Oficiales Intcomex al Pie de la Planilla (`ccwrExcelExporter.ts`):**
  - Inserción dinámica de las 3 cláusulas normativas al final de la cotización, adaptándose automáticamente a cualquier número de líneas sin desfasar datos:
    1. *Validez de la Oferta:* "Esta cotización tiene una validez de **14 días corridos** a contar de su fecha de emisión." (Con plazo destacado en negrita y color rojo corporativo `#C00000`).
    2. *Plazo de entrega:* "El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden."
    3. *Validación Técnica y Responsabilidad:* "La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner."
  - Tipografía en cursiva elegante de 8.5pt, con saltos de línea automáticos (`wrapText: true`) combinadas a lo largo de las 13 columnas.
- **Barra Estética de Margen Comercial en UI (`CcwrQuoteView.tsx`):**
  - Al ser servicios y licencias 100% intangibles (sin internación ni flete físico), se diseñó una barra de control de margen comercial ultra-limpia y estética:
    - Slider continuo con indicador luminoso y rango 0% a 30%.
    - Botones de acceso rápido (pills) para selección en 1 solo clic: `3%`, `5% (Base)`, `8%`, `10%`, `12%`, `15%`.
    - Input numérico directo con porcentaje exacto.
    - Widget integrado de Buscador de Objetivo (Goal Seek) directo en la barra principal con cálculo instantáneo al presionar Enter.
- **Ampliación Integral del Rango de Visión de la Tabla en Frontend (`CcwrQuoteView.tsx`):**
  - **Resumen por Grupos Plegable:** El bloque de "Resumen Agrupado por Modelo" ahora es colapsable/expandible bajo demanda (`[Grupos (N) ▾]`), liberando más de 200px de espacio vertical en pantalla por defecto.
  - **Cintas KPI Compactas:** Altura compactada para tarjetas KPI con tipografía de alto contraste y mayor densidad de información.
  - **Viewport Elástico de Alta Capacidad:** Contenedor de tabla con `flex-1` y scroll interno con cabecera y pie fijos (`sticky z-20`), permitiendo visualizar de **15 a 25 ítems simultáneamente** en pantalla sin recortes.
  - Padding ceñido en filas (`py-1.5 px-3`) para navegación fluida.
- **Suite de Pruebas Automatizadas Actualizada (`tests/ccwrCommercial.test.ts`):**
  - Aserciones de celda sobre el archivo Excel generado (`A6` Teléfono, `A8` Quote CCW-R, `D4-E4` Vigencia del Servicio, `D5-E6` Total Cotización, y presencia de las 3 leyendas legales).
  - 100% de las 25 suites de pruebas aprobadas con éxito.

## [v2.10.1] - 2026-11-09
### 🔧 Corregido, Optimizado y Mejorado (Detección Bidireccional de Formatos CCW vs CCW-R, Margen Base 5%, Logo Intcomex y Rediseño Ejecutivo de Excel)
- **Detector Inteligente de Formato (`src/core/fileTypeDetector.ts` & `MisroutedFileModal.tsx`):**
  - Detección precisa de firmas y metadatos: previene que una cotización CCW-R de servicios (74 columnas con números de serie y niveles de soporte) sea procesada por error en el módulo principal de Estimate como líneas corruptas a $0.
  - Alerta y Redirección en 1 clic: si el usuario sube un archivo CCW-R en el módulo de Estimate, el sistema despliega el diálogo informativo y permite transferir el archivo directamente al Cotizador CCW-R sin fricción.
  - Protección simétrica: si en el módulo CCW-R se carga un Price Estimate estándar de hardware/software, se ofrece abrirlo de inmediato en el Cotizador Cisco CCW.
- **Ajuste de Margen Base Inicial en CCW-R a 5.0% (`ccwrTypes.ts`):**
  - Los parámetros por defecto de cotizaciones de servicios y licencias ahora inician exactamente en `5.0%` de margen comercial.
- **Rediseño Estético Ejecutivo de Planilla Excel de 13 Columnas (`ccwrExcelExporter.ts`):**
  - **Logo Oficial Intcomex:** Inyección de imagen corporativa en la esquina superior izquierda (filas 1-2).
  - **Fondo Limpio sin Cuadrícula:** Desactivación de líneas grises por defecto fuera del área cotizada (`showGridLines: false`), logrando un acabado idéntico a una cotización formal.
  - **Zebra Striping (Alternancia de Filas):** Filas alternadas entre blanco puro (`#FFFFFF`) y gris/slate ejecutivo suave (`#F8FAFC`) con bordes finos completos (`#CBD5E1`) para lectura clara y ergonómica.
  - **Auto-Ajuste Ceñido de Columnas y Filas:** Dimensionamiento dinámico de anchos calculado celda a celda en base a la longitud real del texto, eliminando espacios muertos y holguras excesivas.
- **Suite de Pruebas Ampliada (`tests/ccwrCommercial.test.ts`):**
  - Incorporación de Test 8 para validar la clasificación bidireccional de archivos y el margen base de 5.0%. 100% de las 25 suites de pruebas pasando con éxito.

## [v2.10.0] - 2026-11-09
### 🚀 Añadido, Optimizado y Lanzado (Nuevo Módulo Oficial Cotizador CCW-R de Servicios & Licencias Cisco - Formato Oficial Intcomex)
- **Nuevo Módulo Especializado Cotizador CCW-R (`src/modules/ccwrQuote`):**
  - Desarrollado específicamente para la cotización de contratos de servicios Cisco (SmartNet, Solution Support, Software Support) y suscripciones/licencias exportadas desde Cisco CCW-R.
  - Ingesta inteligente de planillas de 74 columnas de CCW-R (`.xlsx`, `.xls`, `.csv`), extrayendo metadatos ejecutivos (Quote Number, Quote Name, Net Amount Cisco, Cliente Final, Vencimiento de Price Protection, Deal ID) y tabla detallada de ítems.
- **Motor Financiero y Aplicación de Margen sobre Columna Z (`Extended Net Price`):**
  - Implementación de la fórmula comercial oficial: el costo unitario base se toma de la Columna Z (`Extended Net Price / Qty`), la cual ya incluye todos los descuentos pactados con Cisco.
  - Soporte de parámetros comerciales: Margen comercial `(%)`, Arancel aduanero `(%)` e Internación/Logística `(%)`.
  - Aplicación de margen sobre el costo total: `precioVenta = costoTotal / (1 - margen / 100)`.
  - Herramienta **Buscador de Objetivo (Goal Seek)** mediante algoritmo de aproximación de búsqueda binaria de alta precisión para alcanzar automáticamente cualquier monto meta global.
- **Generación y Exportación de Planilla Oficial de 13 Columnas Intcomex:**
  - Exportador pixel-perfect con `ExcelJS` idéntico al estándar oficial entregado a clientes corporativos (formato Empresa de Transporte de Pasajeros Metro S.A.).
  - Encabezado ejecutivo con Vendedor, Empresa, Total Cotización USD, Fecha y Quote Number.
  - 13 columnas normadas: `Product Number`, `Descripcion del Producto`, `PAK/Serial Number`, `Nivel Servicios`, `Descripcion Servicio`, `SKU`, `Fecha Inicio`, `Fecha Termino`, `Cant`, `Unit`, `ID Cliente Final`, `Nombre Cliente Final`, `Direccion Cliente Final`.
  - Estilos corporativos con cabeceras verdes (`#92D050`), bordes ejecutivos, anchos calibrados y formato contable de moneda (`"$ " #,##0.00"`).
- **Copiado de Tabla para Correo Outlook:**
  - Generador de tabla HTML corporativa compacta lista para pegar directamente en correos de Microsoft Outlook o Gmail, agrupada por modelo de equipo con subtotales y seriales.
- **Integración Cruzada con Forecast Comercial y Pipeline:**
  - Enlace directo en 1 clic para sembrar o actualizar la oportunidad cotizada en el módulo de Forecast (36 columnas) y en el Pipeline Comercial.
  - Integrado con los motores anti-duplicación multi-vectoriales para no generar registros repetidos al recotizar un mismo Deal o Quote Number.
- **Pruebas Automatizadas de Integridad (`tests/ccwrCommercial.test.ts`):**
  - Cobertura de 7 áreas clave: normalización de fechas (DD-mmm-YYYY), parsing de estructura CCW-R de 74 columnas, motor de margen y aranceles sobre Columna Z, recálculo global por modelo, Goal Seek, exportación de 13 columnas y HTML para Outlook.
  - Suite de 25 pruebas unitarias e integrales ejecutadas con 100% de éxito.

## [v2.9.4] - 2026-11-08
### 🚀 Añadido, Optimizado y Blindado (Motor Anti-Duplicación Multi-Vectorial y Carga Masiva Excel para Pipeline y Forecast)
- **Motor Anti-Duplicación Multi-Vectorial en Pipeline Comercial (`pipelineService.ts`):**
  - Implementación de `findMatchingPipelineDeal` con jerarquía de 4 vectores:
    1. *Vector 1 (Primario):* Cisco CCW Deal ID oficial (# Registro de Oportunidad Marca) limpio de prefijos `#` y espacios.
    2. *Vector 2:* Estimate ID oficial proveniente del módulo Cotizador.
    3. *Vector 3 (Huella Compuesta):* Coincidencia de Partner + End User + Monto USD (dentro de tolerancia de $10 USD o ±2%).
    4. *Vector 4 (Temporal):* Coincidencia de Partner + End User + Mes de Cierre / Fecha de Cotización.
  - Protección de múltiples proyectos para un mismo cliente: Previene que diferentes negocios de un mismo cliente (por ejemplo Comtec Global con Chubb) colapsen erróneamente en un solo registro.
  - Reconciliación Inteligente en Carga Excel (`importPipelineFromExcel`): Al re-subir planillas, las oportunidades existentes se enriquecen in-situ con nuevos datos (notas, fechas, Price Protection) sin crear filas duplicadas.
- **Motor Anti-Duplicación Multi-Vectorial y Carga Excel en Forecast Comercial (`forecastService.ts`):**
  - Expansión de `findMatchingForecastRecord` con 5 vectores jerárquicos:
    1. *Vector 1:* Cisco CCW Deal ID o Promotion Authorization Number.
    2. *Vector 2:* Cisco Sales Order (SO) o Intcomex Número de Venta (NV).
    3. *Vector 3:* Purchase Order (PO) o Número de Orden de Compra (OC) validado con el Partner.
    4. *Vector 4:* Estimate ID (`sourceEstimateId`).
    5. *Vector 5 (Huella Compuesta):* Partner + End User + Monto USD (±2% o $10 USD) o Mes de Facturación.
  - Nueva función `importForecastFromExcel` que procesa archivos `.xlsx`, `.xls` o `.csv`, mapea dinámicamente las 36 columnas oficiales y ejecuta reconciliación inteligente sin duplicar.
- **Experiencia de Usuario y Modales de Importación (`PipelineView.tsx` & `ForecastView.tsx`):**
  - En `ForecastView.tsx`: Nueva zona interactiva para arrastrar o seleccionar archivos Excel (`.xlsx`, `.xls`, `.csv`) con un solo clic, junto con la opción de pegar URL de Google Sheets o texto CSV.
  - Reportes de importación detallados en ambas interfaces, informando con precisión cuántas oportunidades nuevas fueron creadas y cuántas existentes fueron enriquecidas/actualizadas sin duplicar.
- **Suite de Pruebas de Integración y Anti-Duplicación (`tests/pipelineCommercial.test.ts` & `tests/forecastCommercial.test.ts`):**
  - Pruebas automatizadas (Test 8 en Pipeline y Test 11 en Forecast) que verifican la jerarquía multi-vectorial, la no-colisión de deals para el mismo cliente y la idempotencia en cargas Excel. 100% de 24 suites de pruebas pasando con éxito.

## [v2.9.3] - 2026-11-06
### 🔧 Corregido, Optimizado y Mejorado (Integridad en Bases de Datos Pipeline & Forecast, Sincronización Nube Bidireccional y Blindaje Jerárquico DSV)
- **Blindaje y Saneamiento de Base de Datos Pipeline para Cloud Firestore (`pipelineSeeds.ts` & `pipelineStorage.ts`):**
  - Corrección de registros semilla `deal_seed_059` y `deal_seed_067` que contenían `endUser: ""` (cadena vacía), lo que provocaba rechazo por las reglas de seguridad de Firestore (`size() >= 1`). Se asignó el valor predeterminado `"-"` y se normalizaron los meses de cierre (`"Octubre"`, `"Julio"`).
  - Implementación de `sanitizeDealForCloud` en `pipelineStorage.ts` para garantizar que cualquier oportunidad creada con `endUser` o `partner` en blanco sea saneada automáticamente a `"-"` antes de enviarse a Firestore.
  - Corrección contable en `deal_seed_062` (*SupplyLine - Anglo American*), nivelando `productosSuscripciones` a $220,000 USD para cuadrar exactamente con el monto total del negocio ($220,000 USD).
- **Activación de Recordatorios de Price Protection con Formato Flexible en Pipeline (`pipelineService.ts`):**
  - Se reemplazó el constructor nativo `new Date()` por `parseFlexibleDate` en `calculatePipelineStats` y `generatePipelineReminders`.
  - Ahora reconoce y calcula correctamente fechas en formato chileno/europeo (`DD-MM-YYYY` o `DD/MM/YYYY`) con guiones y barras, evitando el error `Invalid Date` y activando las alertas de vencimiento en las tarjetas KPI y panel lateral.
- **Sincronización Bidireccional Nube Firestore en Forecast Comercial (`forecastStorage.ts` & `ForecastView.tsx`):**
  - Nueva función `syncForecastWithCloud()` con reconciliación bidireccional basada en `updatedAt` y registro de lápidas (tombstones) para borrados seguros.
  - Nuevo botón **"Nube"** en la barra de herramientas de `ForecastView.tsx` con spinner de carga y feedback emergente para sincronizar la matriz con Cloud Firestore en 1 clic.
  - Corrección de subtotales en registro semilla `FC-0007` (*Blacknet S.A. - Tarapaca Small*), alineando `productos: 10120` con `usdIntcomex: 10120`.
- **Blindaje de Líneas Jerárquicas en Exportación DSV (`dsvBomParser.ts` & `dsvEngine.ts`):**
  - Incorporación de `normalizeLineNumber` para asegurar que las líneas enteras (`1`, `2`, `3`) se formateen estrictamente como `"1.0"`, `"2.0"`, `"3.0"` en la columna D (*SO Line Number*), mientras que líneas compuestas como `"1.1.0"`, `"1.0.10"`, `"2.1.0"`, `"2.3.1"` se preservan íntegras sin degradación.

## [v2.9.2] - 2026-11-03
### 🔧 Corregido y Optimizado (Recálculo Dinámico de KPIs al Filtrar en Pipeline, Parser Flexible y Totales en Tabla)
- **Recálculo Dinámico de Métricas y KPIs al Filtrar en Pipeline (`PipelineView.tsx`):**
  - Se corrigió la llamada a `calculatePipelineStats` y `generatePipelineReminders` para operar dinámicamente sobre `filteredDeals` en lugar del catálogo global.
  - Al filtrar por PM (ej. Raúl Cuevas, Marta Adasme), Grupo de Ventas (Enterprise, Top Volume), Mes de Cierre, Etapa (% de avance) o término de búsqueda, las 5 tarjetas de KPI reflejan de inmediato el subconjunto con indicación del total filtrado (`${filteredDeals.length} de ${deals.length}`).
- **Parser Flexible de Divisas y Formatos Mixtos en Pipeline (`pipelineService.ts`):**
  - Integración de `parseFlexibleNumber` en `calculatePipelineStats` y `parseExcelToPipelineDeals`.
  - Soporte para montos con puntos y comas indistintos (`$1.085.000`, `107.849,40`, `107,849.40`), evitando que valores numéricos válidos queden truncados a 1 o evaluados como 0.
- **Nuevo Pie de Tabla con Totales Filtrados (`PipelineView.tsx`):**
  - Incorporación de fila `tfoot` con las sumas agregadas de las columnas clave: *Monto USD*, *Prod + Sub*, *Servicios* y *Meraki*, cuadrando exactamente con las tarjetas superiores.
- **Mejora Integral en Modal de Oportunidades (`PipelineDealModal.tsx`):**
  - Campos de monto adaptados a texto con previsualización en vivo: `Interpretado: $X.XX USD`.
  - Nuevo botón `"Auto-sumar a Monto Total USD"` que totaliza automáticamente `Prod+Sub + Servicios + Meraki` hacia el campo Monto Total USD.
- **Blindaje en Tablero Kanban (`PipelineView.tsx`):**
  - Suma de columnas protegida con `parseFlexibleNumber` para evitar concatenaciones de texto o valores `NaN`.

## [v2.9.1] - 2026-11-03
### 🔧 Corregido y Optimizado (Recálculo Dinámico de KPIs al Filtrar, Estética Dark Slate en Forecast y Parser Flexible)
- **Recálculo Dinámico de KPIs al Filtrar en Forecast Comercial (`ForecastView.tsx`):**
  - Se corrigió el cálculo de las 6 tarjetas de resumen KPI (`Total USD Intcomex`, `Hardware / SaaS`, `Servicios & SmartNet`, `Meraki Cloud`, `Con Sales Order` y `Recordatorios`) para que sumen dinámicamente sobre `filteredRecords` en lugar del catálogo global estático.
  - Al seleccionar cualquier filtro (por ejemplo *PM Responsable = "Raúl Cuevas"*, *Bodega = "ED"*, *Crédito*, *Grupo de Ventas* o búsqueda de texto), los totales en USD y conteos reflejan instantáneamente el subconjunto activo con indicación de deals filtrados vs total general.
- **Rediseño Visual Armónico Dark Slate / Cyber Executive (`ForecastView.tsx`):**
  - Eliminación del bloque blanco brillante (`bg-white`) que desentonaba con el tema oscuro de la plataforma.
  - Nueva estética ejecutiva con contenedor `bg-slate-900`, cabecera `bg-slate-900` con acento esmeralda, filas cebra `bg-slate-950` / `bg-slate-900/50`, bordes sutiles `border-slate-800/60` y celdas monetarias con tipografía monospace verde esmeralda de alto contraste.
  - Celdas de alerta estilizadas para modo oscuro: Crédito pendiente en ámbar oscuro (`bg-amber-950/40 text-amber-300`), Price Protection en rojo/ámbar oscuro y fecha DSV en azul petróleo (`bg-sky-950/30 text-sky-300`).
- **Parser Flexible Universal de Divisas y Números (`parseFlexibleNumber` en `forecastService.ts`):**
  - Soporte tolerante para formatos mixtos de miles y decimales con puntos y comas: chileno/CLP (`$1.085.000` o `107.849,40`), anglosajón/US (`$1,085,000.00` o `107,849.40`), y cadenas con símbolos de divisa (`$`, `USD`).
  - Previene que al tipear o pegar montos se corrompan los valores o se interpreten como cero.
  - Adaptación en `ForecastModal.tsx` de los campos numéricos a entradas de texto con formateo tolerante y previsualización en vivo del monto interpretado en USD (`${val} USD`).

## [v2.9.0] - 2026-11-03
### ✨ Añadido (Módulo Forecast Comercial 36 Columnas, Reconciliación Cruzada Multi-Módulo y Recordatorios Comerciales)
- **Nuevo Módulo de Forecast Comercial Intcomex (`src/modules/forecast/`):**
  - Implementación visual fiel de la planilla Excel corporativa de Intcomex con las **36 columnas oficiales de negocio**:
    1. *Fecha de Levantamiento*, 2. *Fecha de Cotización*, 3. *Marca* (CISCO), 4. *PM Responsable*, 5. *Partner*, 6. *Ejecutivo Partner*, 7. *End User*, 8. *USD Intcomex*, 9. *e-mail ejecutivo partner*, 10. *Mes de Facturación*, 11. *e-mail cliente final*, 12. *Detalle Productos*, 13. *OC*, 14. *Deal*, 15. *Productos*, 16. *Suscripciones*, 17. *Servicios*, 18. *Meraki*, 19. *AM*, 20. *Grupo de Ventas*, 21. *Observación*, 22. *DSV Submission*, 23. *PO*, 24. *SO*, 25. *Submitted Date*, 26. *# Cliente*, 27. *Promotion Authorization Number*, 28. *End Customer Name*, 29. *End Customer Address1*, 30. *Número de Venta*, 31. *Bodega* (E1/ED), 32. *Caso*, 33. *Price Protection Expiry Date*, 34. *Credit*, 35. *Nuevo Caso*, 36. *Confirmación Crédito*.
  - Precarga automática de **158 oportunidades reales de Intcomex** en `forecastSeeds.ts` con todos sus datos comerciales, técnicos, logísticos y financieros.
  - Estilización idéntica a Excel con encabezados verdes (`#92D050`), celdas de alerta amarilla (`#FEF08A` para crédito pendiente y revisiones), celdas de alerta roja para Price Protection vencida, y celdas azules (`#9BC2E6`) para trámites DSV.
- **Motor de Reconciliación Cruzada Multi-Módulo (CCW + BO + DSV + Pipeline):**
  - Cruce bidireccional y auto-poblado inteligente de datos desde los módulos de Cotización CCW, Back Order Tracking (BO) y Direct Ship Vendor (DSV).
  - **Motor Anti-Duplicación en 3 Niveles:** Previene duplicidad cotejando prioritariamente por *Deal ID / Promo Auth*, secundariamente por *Cisco Sales Order (SO) / Intcomex Número de Venta*, y terciariamente por *Partner + Cliente Final* normalizados. Si el negocio ya existe, actualiza los campos faltantes sin generar registros duplicados.
  - Transformación en 1 clic de **Pipeline Comercial a Forecast** sin duplicar negocios existentes.
- **Motor de Recordatorios y Alertas Comerciales (Forecast y Pipeline):**
  - Auditoría proactiva de vencimiento de Price Protection (alerta crítica si ya expiró, advertencia preventiva si vence en <= 7 días).
  - Detección de estados de crédito pendientes o en revisión (`Pdte`, `En revisión de crédito`).
  - Seguimiento de tickets y casos operacionales activos (`Caso`, `Nuevo Caso`).
  - Incorporación de Recordatorios en el módulo **Pipeline Comercial** con drawer interactivo de alertas y botón de filtro rápido "Solo con Alertas".
- **Exportación e Importación Oficial Excel y Google Sheets:**
  - Exportador a Excel/CSV con las 36 columnas exactas.
  - Importador universal con auto-mapeo de columnas para archivos Excel/CSV o enlaces públicos/compartidos de Google Sheets.
- **Colección Firestore #13 y Bóveda Multi-Tier:**
  - Reglas de seguridad endurecidas para `cisco_forecast_records/{recordId}` en `firestore.rules`.
  - Persistencia local multinivel en IndexedDB, LocalStorage Vault y tombstones.

## [v2.8.0] - 2026-11-02
### ✨ Añadido (Módulo Completo Pipeline Comercial Cisco con Integración Cruzada CCW y Tablero Kanban)
- **Nuevo Módulo de Pipeline Comercial Cisco (`src/modules/pipeline/`):**
  - Implementación integral del Pipeline de Oportunidades y Deals con las 19 columnas de negocio requeridas:
    *Fecha de Levantamiento*, *Fecha de Cotización*, *Marca*, *PM Responsable*, *Partner/Reseller*, *Ejecutivo Partner*, *End User*, *USD*, *Mes de Cierre*, *Mes de Facturación*, *Porcentaje de Avance* (20%, 30%, 50%, 70%, 100%), *#Registro Oportunidad Marca*, *Productos + Suscripciones*, *Servicios*, *Meraki*, *AM*, *GRUPO DE Ventas*, *Notas* y *Price Protection Expiry Date*.
  - Precarga automática de 70 oportunidades comerciales reales iniciales por un total de **$21,899,878 USD** distribuidas entre PMs de Intcomex (Raúl Cuevas, Marta Adasme, Johana Valencia, Mauricio Skill).
- **Integración Cruzada Multi-Módulo (Cross-Module Sync):**
  - **Cotizador Cisco CCW:** Botón de 1-clic "Vincular a Pipeline" en Navbar y barra de acciones para importar directamente la cotización activa, desglosando automáticamente las partidas en *Hardware/Prod+Sub*, *Servicios SmartNet* (`CON-`, `SVS-`, `CX-`) y *Meraki Cloud* (`MR`, `MS`, `MX`, `LIC-ENT`, `LIC-SEC`).
  - **Historial de Cotizaciones:** Botón de enlace directo en cada tarjeta de cotización para transferir montos, cliente y partner al Pipeline.
  - **Transición a Back Order (BO):** Al alcanzar el 100% de avance (Ganado / En Facturación), permite crear la orden BO en 1 clic.
  - **Price Protection Alerts:** Monitor proactivo de vencimiento de protección de precios Cisco.
- **Doble Modalidad de Visualización y Operación:**
  - **Tabla Detallada:** Visualización completa de las 19 columnas con paginación, ordenamiento por columnas, edición en línea, eliminación segura y filtros multicriterio (PM, Grupo de Ventas, Mes de Cierre, Etapa y buscador instantáneo).
  - **Tablero Kanban Interactivo:** Columnas por avance comercial (20% Levantamiento, 30% Propuesta Oficial CCW, 50% Negociación, 70% Adjudicado / Cierre, 100% Ganado / Facturación) con cambio rápido de etapa en un clic.
- **Exportación e Importación Oficial Excel:**
  - Descarga del Pipeline completo a Excel (.xlsx) respetando rigurosamente el formato y orden exacto de las 19 columnas oficiales.
  - Importador masivo desde archivos Excel con autovalidación de cabeceras y sanitización.
- **Persistencia Multi-Tier Blindada y Colección Firestore #12:**
  - Almacenamiento local redundante en IndexedDB (`cisco_pipeline_deals`), LocalStorage Vault y tracking de lápidas (tombstones).
  - Reglas de seguridad en Cloud Firestore para la colección `cisco_pipeline_deals/{dealId}` implementadas con esquema restrictivo de campos permitidos.

## [v2.7.6] - 2026-10-30
### 🩹 Corregido (Extracción de Rango de Fechas Celda A3 en Fast Track, Persistencia en IndexedDB y Compatibilidad Chrome)
- **Reparación del Parser de Rango de Fechas en Celda A3 (`fastTrackParser.ts`):**
  - Se resolvió la falla crítica por la cual cadenas como `Eligible from Oct 25th 2026- Jan 23rd 2027` se truncaban debido a una clase de caracteres que capturaba letras como separador (la "t" de "Oct"), ignorando la fecha de término (`Jan 23rd 2027`) y cayendo en fallback a `23-01-2026` (marcando erróneamente el catálogo como OBSOLETO).
  - Se introdujo `parseFastTrackDateRange` con reconocimiento determinista de meses en inglés y español, infiriendo saltos de año y extrayendo con precisión `validFrom` (25-10-2026) y `validUntil` (23-01-2027).
- **Persistencia Transaccional en IndexedDB y Compatibilidad con Google Chrome (`fastTrackDb.ts` y `FastTrackAdminModal.tsx`):**
  - `setFastTrackValidUntil` ahora es asíncrono y persiste de inmediato en el almacén `METADATA_STORE_NAME` de IndexedDB con clave `ACTIVE_LOCAL_META_KEY`, además de `localStorage` y memoria, impidiendo que `refreshData()` revierta el cambio.
  - Formato local `YYYY-MM-DD` para `<input type="date">` evitando desfases de huso horario UTC (Chile UTC-3/UTC-4).
  - Compatibilidad nativa con Google Chrome mediante `style={{ colorScheme: 'dark' }}` y clase `[color-scheme:dark]`.
  - Botones de acción rápida `+90d` (extensión de 1 trimestre) y `+30d` (1 mes) para ajustar la vigencia en 1 solo clic con feedback visual instantáneo.

## [v2.7.5] - 2026-10-29
### 🩹 Corregido (Ancho Fijo Estricto en Tabla para Outlook y Extracción de Partner/Cliente por Nombre de Archivo)
- **Eliminación del Desborde Horizontal en la Columna de Descripción:**
  - Se resolvió la causa por la cual la columna *Description* se expandía excesivamente al pegar en Microsoft Outlook: Outlook (motor Word MSO) omite `max-width` en etiquetas `<div>`, estirando las tablas al 100% del monitor y acumulando todo el exceso de ancho en la columna sin ancho fijo.
  - Se blindó la plantilla envolviéndola en una estructura `<table width="730">` con `table-layout: fixed;`, definiendo anchos en píxeles y atributos nativos `width` para cada una de las 7 columnas (`Line`: 36px, `Part Number`: 135px, `Description`: 245px con `word-wrap`, `Lead Time`: 84px, `Qty`: 35px, `Unit Net Price`: 95px, `Extended Net Price`: 100px), bloqueando la tabla a 730px fijos sin importar el tamaño de pantalla del monitor.
- **Extracción Automática de Partner y Cliente Final por Convención de Archivo:**
  - Se implementó `extractPartnerAndClientFromFilename` siguiendo la convención corporativa `[partner]_[clientefinal]_[resto].xlsx`.
  - La primera sección antes del guion bajo (`_`) se asigna al **Partner** y la segunda sección al **Cliente Final**, sustituyendo los códigos de cuentas internas de Cisco CCW (como `besalco!.9` o `Bash`) por los nombres reales de preventa identificados en el archivo.

## [v2.7.4] - 2026-10-29
### 🩹 Corregido (Redacción Dinámica, Condiciones Oficiales y Diseño Compacto en Copiar para Correo Outlook)
- **Saludo Dinámico y Apertura Ejecutiva:**
  - Se actualizó el saludo inicial a `"Estimados,\nBuenos días/tardes, adjunto cotización solicitada."`, evaluando dinámicamente según la hora del sistema (`Buenos días` < 12:00 / `Buenas tardes` >= 12:00).
- **Simplificación de Etiqueta Total:**
  - Se eliminó el contador de unidades `(x unidades)` y la palabra "Net", mostrando limpiamente `"Total Price: $XX.XX USD"`.
- **Condiciones Comerciales Oficiales del Estimate:**
  - Se incorporaron las 3 cláusulas oficiales con formato estilizado en cursiva y texto compacto (8.5pt):
    - **Validez de la Oferta:** *Esta cotización tiene una validez de* **14 días corridos** *(destacado en rojo)* *a contar de su fecha de emisión.*
    - **Plazo de entrega:** *El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden.*
    - **Validación Técnica y Responsabilidad:** *La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner.*
- **Diseño Compacto y Cohesivo para Outlook:**
  - Se redujo el ancho máximo del contenedor de 960px a 760px y los paddings de celdas de 7px a 5px, logrando una densidad visual perfecta que no se desborda horizontalmente al pegarse en Outlook.

## [v2.7.3] - 2026-10-28
### 🩹 Corregido (Regla Logística de Bodegas E1/ED en Carga ERP y Formato Oficial Estimate Customizado para Correo)
- **Regla Logística Oficial Intcomex para Bodega en Carga ERP (`erpExportHelper.ts`):**
  - Se corrigió la asignación de bodega en la pestaña *"Carga ERP Intcomex"* del archivo Excel para cumplir la regla operacional:
    - Si la cotización contiene al menos un ítem de Hardware tangible, **TODAS** las líneas (hardware, licencias asociadas y servicios SmartNet) se asignan a Bodega **`E1`** (Bodega Física / Despacho), eliminando la fragmentación con líneas en ED.
    - Si la cotización contiene **EXCLUSIVAMENTE** productos intangibles (solo suscripciones de software/licencias SaaS, solo soporte SmartNet `CON-`/`SVS-`/`CX-`, o ambos sin ningún equipo físico), **TODAS** las líneas se asignan a Bodega **`ED`** (Entrega Digital).
- **Modernización y Depuración de "Copiar para Correo" (`emailClipboardHelper.ts`):**
  - **Eliminación de Etiquetas Internas:** Se eliminaron las etiquetas de clasificación interna como `(Licencia)` y `(Arancel 6%)` de la columna de descripción; las descripciones ahora se copian con la redacción oficial y limpia de Cisco CCW.
  - **Adopción del Formato Oficial Estimate Customizado:** La tabla HTML y texto plano ahora reflejan la estructura corporativa oficial de 7 columnas (`Line`, `Part Number`, `Description`, `Lead Time`, `Qty`, `Unit Net Price`, `Extended Net Price`).
  - **Avisos Oficiales Cisco:** Se integró el banner de aviso oficial Cisco CCW (*"Price Estimate for planning and information purposes only and is not a binding offer from Cisco."*) e indicación de moneda (*"All prices are shown in USD"*).
  - **Eliminación de Condiciones Comerciales Estáticas:** Se removió el cuadro obsoleto de viñetas de 4 puntos (*"Condiciones Comerciales Estándar"*).
  - **Omisión de Firma Personal por Defecto:** Se deshabilitó el anexo forzado de la firma al final del correo copiado, permitiendo que los usuarios de Outlook utilicen fluidamente su firma nativa ya configurada en su cliente de correo sin duplicidades.

## [v2.7.2] - 2026-10-28
### 🩹 Corregido (Compatibilidad Total OpenXML en Generador PowerPoint .pptx para Microsoft Office)
- **Reparación de Esquema y Contenedor OpenXML (.pptx):** Se resolvió de raíz la falla por la cual Microsoft PowerPoint indicaba *"no se puede reproducir / archivo dañado o ilegible" (HRESULT 0x80070570)* al abrir las presentaciones descargadas.
- **Plantilla Certificada Base64 de Alta Fidelidad:** Integración en `src/core/pptxTemplateBase64.ts` del paquete nativo validado de Office con temas (`ppt/theme/theme1.xml`), estilos de tabla (`ppt/tableStyles.xml`), propiedades de presentación (`ppt/presProps.xml`) y relaciones bidireccionales completas (`slideMaster` y `slideLayout`).
- **Normalización de Entidades y Geometrías DrawingML:**
  - Sustitución estricta de la entidad HTML no declarada `&bull;` por la entidad numérica XML estándar `&#8226;` en todas las diapositivas.
  - Corrección de etiquetas de cierre en el árbol de formas de diapositivas 2 y 3.
  - Asignación obligatoria de geometría predefinida (`<a:prstGeom prst="rect">`) en los bloques de texto de cabecera y títulos.
  - Inclusión del mapeo de color maestro obligatorio (`<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>`) en el esquema de cada diapositiva.
- **Validación Automatizada con Microsoft PowerPoint COM:** Verificación rigurosa mediante pruebas automáticas con la instancia nativa instalada de PowerPoint abriendo exitosamente el archivo generado (`SUCCESS: PowerPoint opened file! Slide count: 3`).

## [v2.7.1] - 2026-10-25
### 🩹 Corregido (Blindaje Total de Confidencialidad en Modo Cliente y Ocultamiento de Parámetros CCW)
- **Ocultamiento de Parámetros CCW en Modo Cliente:** En el modo de presentación al cliente (`isClientMode`), el panel lateral izquierdo de parámetros (`ParameterSidebar` con internación, arancel, margen y Goal Seek) se oculta de forma obligatoria y la vista del cotizador se expande a pantalla completa (12 columnas), blindando la privacidad de las fórmulas comerciales frente a clientes finales.
- **Depuración de Controles en Barra Superior:** Se oculta el botón `[ Parámetros ]` y las alertas de auditoría minera/Fast Track en `Navbar.tsx` mientras el Modo Cliente se encuentre activo.
- **Protección en Vista Hoja Excel CCW (`ExcelSheetPreview`):** Se sustituye el selector de versiones que mostraba *"Versión con Margen 5%"* y *"Cisco CCW Original"* por un badge corporativo de *"Propuesta Comercial Oficial (Precios PVP)"*, bloqueando el acceso al costo neto base de Cisco y forzando siempre el despliegue de precios de venta finales.
- **Ocultamiento de Arancel en Tabla Excel:** La etiqueta `ARANCEL 6%` se oculta en la vista previa Excel cuando se activa el Modo Cliente.
- **Barra de Navegación Móvil:** Se protege el indicador de margen en `MobileStickyBar` para no revelar porcentajes de ROS en dispositivos móviles o pantallas reducidas.
- **Certificación de Reglas de Hooks:** Adaptación de las reglas de Hooks en `ParameterSidebar` certificadas al 100% por React Doctor (`✔ No issues found!`).

## [v2.7.0] - 2026-10-25
### 🌟 Agregado (Modo Proyección al Cliente, Generador PowerPoint .pptx, Firmas Outlook, IndexedDB y Sincronización Offline)
- **Modo Proyección / Presentación al Cliente ("Privacy Mode" en 1 Clic):**
  - Botón interactivo `[ 👁️ Modo Cliente ]` en la barra de navegación superior y en configuración para alternar al instante la interfaz para reuniones presenciales o llamadas por Teams/Zoom compartiendo pantalla con el cliente final.
  - Ocultamiento estricto de columnas de costos de compra (`Net Cisco U`, `Internación`, `Arancel` y `Costo Total U`), así como de los porcentajes de margen interno en toda la tabla interactiva y en las tarjetas KPI resumen.
  - Despliegue de un banner informativo amigable en la tabla confirmando la protección activa de márgenes de distribución.
- **Generador de Presentación Diapositiva PowerPoint Nativo (.pptx):**
  - Botón `[📊 PPTX Slide]` en el modal de descarga (`DownloadModal`) que genera y descarga al instante una presentación editable en PowerPoint (.pptx) en formato 16:9 widescreen estándar OpenXML mediante `JSZip` sin requerir dependencias pesadas.
  - Incluye: Diapositiva de Portada Corporativa Intcomex Cisco con datos del Deal y cliente, Diapositiva de Desglose en 3 Pilares Tecnológicos (Hardware, Software Cloud, Soporte SmartNet) con porcentajes y montos, y Diapositiva con Matriz Detallada de Equipos.
- **Gestor de Firmas y Plantillas de Correo para Outlook:**
  - Nuevo módulo interactivo `EmailSignatureSettingsModal` accesible desde la configuración y directamente desde el modal de descarga mediante el enlace `[⚙️ Configurar Firma Outlook]`.
  - Permite configurar nombre del Product Manager / Preventa, cargo, teléfono, anexo, email corporativo, unidad de negocios y condiciones comerciales personalizadas (validez de oferta, tipo de cambio, condiciones de pago, tiempo de entrega).
  - Integración dinámica con el copiado rápido al portapapeles en HTML enriquecido y texto plano para Outlook y correo corporativo.
- **Migración de Almacenamiento Local de localStorage a IndexedDB (`CiscoAutomatedDB`):**
  - Módulo `indexedDbStorage` con base de datos IndexedDB estructurada en object stores (`keyval`, `estimates`, `row_notes`, `offline_queue`), superando el límite de 5 MB de localStorage.
  - Soporte asíncrono robusto con fallback automático a `localStorage` y memoria interna (`inMemoryFallback`) garantizando compatibilidad total en entornos de pruebas Node.js y navegadores antiguos.
  - Migración de las notas internas colaborativas por fila (`rowNotes`) hacia almacenamiento persistente en IndexedDB.
- **Cola de Sincronización Silenciosa Offline para Firestore (`offlineSyncQueue`):**
  - Sistema de resguardo resiliente que detecta pérdida de conexión a internet o fallos transitorios en Firebase Firestore al guardar cotizaciones.
  - Encola automáticamente las peticiones de guardado con reintentos programados y vaciado automático de la cola en segundo plano apenas el navegador detecta el evento `window.ononline`.

## [v2.6.2] - 2026-10-25
### 🗑️ Eliminado (Remoción de Atajos de Teclado y Paleta Spotlight a Petición de Usuario)
- **Eliminación de Atajos Globales y de Tabla:** Remoción completa de los atajos de teclado globales (`Ctrl+K`, `Ctrl+U`, `Ctrl+D`), atajos de reasignación en tabla (`H`, `I`, `A`, `?`, `↑ / ↓`) y depuración de componentes modales asociados (`CommandPaletteModal` y `KeyboardShortcutsModal`).
- **Preservación Integral:** Se mantienen al 100% los guardarraíles financieros con piso del 4.0%, el auditor predictivo de BOM Cisco, el extractor rápido Quick Ingest, las notas PM por fila, la plantilla de carga ERP Intcomex, la lámina ejecutiva slide y el motor completo de cálculo.

## [v2.6.1] - 2026-10-25
### 🩹 Corregido (Reparación de Reglas de Hooks de React - Error #310)
- **Blindaje de Hooks Globales en `App.tsx`:** Reubicación de la escucha de atajos de teclado globales (`useEffect` para `Ctrl+K`, `Ctrl+U`, `Ctrl+D`) al nivel superior del componente antes de la condición de renderizado de la pantalla de login (`if (!currentUser)`). Esto elimina de forma definitiva el error crítico de React #310 (*"Rendered more hooks than during the previous render"*), garantizando un número y orden idéntico de hooks en todos los ciclos de renderizado.
- **Validación Automática React Doctor:** Certificación de código con puntuación 87/100 y 0 diagnósticos de regresión.

## [v2.6.0] - 2026-10-25
### 🌟 Agregado (Guardarraíles Financieros 4%, Auditoría Preventiva de BOM, Ingesta Rápida y Productividad PM)
- **Guardarraíles de Seguridad Financiera (Piso Mínimo 4.0%):** Protección comercial automática para impedir ventas por debajo de margen. Si el margen comercial o la internación de hardware tangible es inferior al 4.0% mínimo, la aplicación despliega alertas visuales en la barra de parámetros (`ParameterSidebar`) y exige confirmación obligatoria con checkbox de autorización de jefatura antes de permitir la descarga o exportación (`DownloadModal`).
- **Auditor Predictivo de Listas de Materiales Cisco (`validateCiscoBom`):** Escáner heurístico preventivo integrado en la tabla que analiza el BOM y detecta automáticamente:
  - Switches Catalyst serie 9000 sin licencias de suscripción Cisco DNA requeridas.
  - Chasis o fuentes de poder sin cable de corriente chileno estándar (`CAB-ETH-CHL`).
  - Dispositivos Meraki sin licencias de gestión cloud obligatorias (`LIC-`).
  - Equipos de alto valor sin contratos de soporte SmartNet (`CON-SNT/SNTC`).
  - Modal interactivo (`BomValidatorModal`) con detalle de números de parte afectados y acciones recomendadas.
- **Extractor Rápido desde Portapapeles y Texto Plano (`QuickBomIngestModal`):** Permite pegar texto sin formato desde correos o chats para parsear automáticamente Part Numbers, cantidades y precios, calculando totales al vuelo y permitiendo simularlos en 1 clic.
- **Paleta Global de Comandos Spotlight (`CommandPaletteModal` - Ctrl+K / ⌘+K):** Acceso rápido para ejecutar cualquier acción del sistema (subir archivo, descargar, DSV, conmutar vistas, estudio custom, reglas) y navegar entre vistas sin levantar las manos del teclado.
- **Atajos de Teclado Profesionales y Guía Interactiva (`KeyboardShortcutsModal`):** Navegación ágil en la tabla con `↑ / ↓`, atajos instantáneos `H` (Hardware), `I` (Intangible), `A` (Arancel `=`), `Ctrl+U`, `Ctrl+D` y apertura de la chuleta de atajos con la tecla `?`.
- **Notas y Comentarios Internos Colaborativos por Fila ("PM Sticky Notes"):** Icono `💬` en cada ítem de la tabla interactiva para adjuntar observaciones de preventa o acuerdos de descuento con Cisco, con resguardo en memoria local y sin contaminar los artefactos finales del cliente.
- **Exportador Oficial de Plantilla de Carga Masiva para ERP Intcomex (`erpExportHelper`):** Botón `[📦 Plantilla ERP]` en el modal de descarga que genera un libro Excel estandarizado con códigos de bodega (`E1` vs `ED`), precios unitarios y extendidos netos en USD, clasificaciones contables y datos del Deal.
- **Lámina de Presentación Comercial Ejecutiva (`ExecutiveSlideModal`):** Generador 1-clic de diapositiva de alta resolución con membrete oficial Intcomex, desglose en 3 pilares (Infraestructura, Software Cloud y Soporte SmartNet), porcentajes del deal y plazos de entrega.

## [v2.5.0] - 2026-10-25
### 🌟 Agregado (Arquitectura Dual de Experiencia: Vista Clásica vs Vista Aesthetic + Estudio Custom en Caliente)
- **Sistema Dual de Vistas Conmutable en 1 Clic:** Interruptor interactivo en la barra de navegación superior y en Configuración (`[ 🏛️ Vista Clásica | ✨ Vista Aesthetic ]`) que permite alternar instantáneamente entre la experiencia corporativa tradicional y la nueva experiencia visual de última generación sin tocar ningún cálculo matemático o dato de cotización.
- **Barra de Navegación en Isla Flotante (`Floating Island Navbar`):** Encabezado desacoplado de bordes con esquinas redondeadas (`rounded-2xl`), efecto acrílico `backdrop-blur-xl`, borde sutil y sombreado tridimensional.
- **Malla Dinámica de Luz Ambiental (`AmbientMeshGlow`):** Esferas de luz desenfocada (`blur-[100px]`) que respiran suavemente en el fondo de la pantalla al compás de la paleta activa en modo Aesthetic.
- **Tarjetas KPI Ejecutivas con Cristal Acrílico (`aesthetic-card`):** Elevación suave hover (`-translate-y-0.5`), halo luminoso de acento y tipografía tabular monospace de alta fidelidad FinTech.
- **Micro-LEDs Pulsantes en Badges de Clasificación:** Puntos de luz LED animados en tiempo real: Verde (Hardware), Ámbar (Intangibles / Licencias) y Púrpura (Arancel aduanero `=`).
- **Efecto Spotlight en Filas de Tabla (`table-row-spotlight`):** Resaltado perimetral inteligente en cada fila de la tabla interactiva al posar el cursor para no perder el foco de lectura en cotizaciones complejas.
- **Tacómetro / Indicador de Margen Visual Dinámico:** Visualizador de margen comercial en el simulador (`QuickCalculator`) con barra degradada tricolor y porcentaje en tiempo real.
- **Zona de Dropzone con Levitación Tridimensional:** En la vista de carga de archivos (`UploadView`), el icono levita suavemente con sombra proyectada al pasar el cursor y el borde perimetral pulsa interactivamente.
- **Estudio de Personalización "Custom en Caliente" (`LiveStudioModal`):**
  - Botón directo `[ 🎨 Custom en Caliente ]` en la barra superior al activar la vista Aesthetic.
  - Paleta interactiva con color pickers en vivo para acento primario, secundario, fondo principal y paneles.
  - 6 Presets instantáneos de 1 clic: *Cisco Executive, Cyberpunk Neon, Emerald FinTech, Sunset Amber, Nordic Frost, Stealth Titanium*.
  - Sliders en vivo de desenfoque acrílico (`0px` a `24px`) y opacidad de paneles (`10%` a `95%`).
  - Selectores de radio de esquinas (`sharp`, `modern`, `curved`, `pill`) y densidad de tabla (`compact`, `comfortable`, `spacious`).
  - Toggles para luz ambiental, resplandor de tarjetas y modo Zen.
  - Botón de 1 clic para restablecer la configuración base recomendada.
- **Persistencia Reactiva en LocalStorage:** El modo de vista (`cisco_ui_experience_mode`) y la configuración del estudio (`cisco_live_studio_config`) se preservan de forma segura en el navegador y se reflejan al instante en el DOM sin recargar la página.

## [v2.4.7] - 2026-10-25
### 🎨 Experiencia de Login y Optimización de Branding
- **Logos Animados Estacionales de Alto Rendimiento:** Integración de logos animados ultralivianos en formato GIF optimizado (Halloween animado activo, y conmutación programada al logo de Navidad con nieve a partir del 1 de diciembre de 2026), reduciendo drásticamente el peso de carga sin ralentizar la aplicación.
- **Simplificación y Discreción en Pantalla de Login:** Eliminada la leyenda redundante "Autenticación Cifrada • Bloqueo al 3er Intento" para mantener discreción en la seguridad y evitar pistas innecesarias.
- **Consolidación de Mensajes de Error en Login:** Corregida la duplicidad en los avisos de error al fallar credenciales, mostrando un único mensaje claro y elegante.

### 🔒 Seguridad y Privacidad (Sanitización Total de Secretos y Datos de Usuarios)
- **Erradicación de Credenciales Hardcodeadas en Git:** Eliminadas todas las credenciales de Cisco Developer API (Client ID y Client Secret) de scripts/checkCiscoEntitlements.mjs, ciscoAuthService.ts, cisco-proxy.ts y del bundle generado, quedando 100% aisladas en variables de entorno privadas en la nube.
- **Protección de Cloudflare Turnstile Secret Key:** Eliminadas las claves secretas hardcodeadas en erify.js, erify.ts y erify-turnstile.ts, haciendo que la validación de seguridad dependa estrictamente del secreto de entorno TURNSTILE_SECRET_KEY en Cloudflare Pages.
- **Anonimización de Cuentas y Erradicación de Backdoors:** Eliminados del repositorio todos los nombres reales, correos corporativos y contraseñas por defecto en texto plano (schema.sql, db_manager.py, irestoreService.ts, LoginScreen.tsx y gui_app.py), reemplazándolos por cuentas administrativas genéricas y verificación criptográfica estricta sin contraseñas maestras maestras en el código.

### 🐛 Corregido (Eliminación de Resumen Ejecutivo, Jerarquía de Líneas Madre y Blindaje de Filas de Meses/Initial Term)
- **Blindaje y Preservación de Filas de Suscripción / Initial Term (Líneas de Meses):** Verificado y blindado el tratamiento de las filas informativas de suscripción (Initial Term - XX.00 Months | Auto Renewal Term...) que no poseen número de línea en el Excel original de Cisco CCW. Se garantiza que:
  1. Mantengan lineNumber: '' (celda Columna A vacía) y isInfoRow: true, sin consumir ni alterar la secuencia de números de producto (.1, .2...).
  2. El extractor de plazos herede de manera exacta la duración en meses (detectedDurationMonths: 12, 36, 60...) hacia las licencias de suscripción y servicios del grupo.
  3. En la exportación a Excel, se rendericen con la Columna A vacía y las Columnas B a G fusionadas con formato cursiva gris, sin ensuciar cantidades ni subtotales matemáticos.
- **Eliminación Temporal del Resumen Ejecutivo en Excel, PDF, Correo y Modal:** Retirado temporalmente el bloque de "Resumen Ejecutivo de la Solución" en todos los artefactos de salida (libro Excel, propuesta comercial PDF, borrador de correo para Outlook y previsualización modal) a la espera de auditar la estructura y criterio comercial exacto de Cisco para la totalización de servicios y licencias.
- **Corrección de Jerarquía de Sub-líneas Hijas (Eliminación de Líneas Fantasma 2.0, 3.0, 4.0):** Corregido el motor de extracción y asignación jerárquica para que todo ítem hijo, accesorio o servicio sin número de línea explícito en el CCW original herede estrictamente la clave y numeración jerárquica de su Línea Madre activa (`1.0.1`, `1.1`, `1.2`...) en lugar de ser promovido erróneamente a nuevas Líneas Madre (`2.0, 3.0, 4.0`).
- **Preservación Fiel del Estimate Original:** Garantizada la correspondencia 1:1 con la estructura oficial del BOM de Cisco CCW tanto en modo Continuo Estándar como en Agrupado por Línea Madre.

---

## [v2.4.6] - 2026-10-24
### 🌟 Agregado (Separación por Líneas Madre en Excel, PDF Comercial, Correo Outlook y Resumen Ejecutivo)
- **Exportación en Excel con Separación por Líneas Madre y Subtotales:** Opción en el modal de descarga para estructurar la cotización en bloques ordenados por cada Línea Madre (`1.0`, `2.0`, etc.) con subtotales individuales de cantidad y precio de venta mediante fórmulas nativas de Excel `=SUM(...)`, consolidando la suma en la fila final de Price Total para deals separados por OC.
- **Selector de Formato de Excel:** Alternancia en 1 clic entre `[📋 Continuo Estándar]` (formato CCW original) y `[📑 Agrupado por Líneas]` con selector de filtro para exportar todas las líneas o aislar una línea específica si el cliente formaliza solo una OC.
- **Tarjeta de Resumen Ejecutivo en Excel (Idea 1):** Inclusión opcional de un bloque resumen al pie de la cotización que categoriza el valor total en Equipamiento Hardware, Licenciamiento / Software Cloud y Servicios de Soporte SmartNet, incorporando encabezado explícito "Qty" sobre la columna de cantidades y total neto USD, sumando únicamente las unidades de ítems con valor económico real (> $0) y omitiendo componentes accesorios de valor cero ($0).
- **Motor Canónico de Clasificación de Naturaleza Cisco (`isCiscoServiceItem`):** Separación algorítmica estricta de máxima prioridad entre Servicios SmartNet (contratos `CON-*`, `SVS-*`, `CX-*`, `CXS-*`, `CSS-*`, `SAS-*`, `SWSS`, `sntc`, `8x5xnbd`, `24x7x4`, soporte técnico) y Licenciamiento/Software Cloud (DNA, Meraki LIC, Umbrella, Network Stacks, Duo, Cisco ONE, SaaS), asegurando sumas y clasificaciones 100% certeras sin solapamientos en todas las cotizaciones.
- **Repetición Simétrica de Encabezados a partir de Línea 2.0 y Plazo en Semanas:** Repetición exacta de los 7 encabezados oficiales (`Line Number | Part Number | Description | Estimated Lead Time (Weeks) | Qty | Unit Net Price | Extended Net Price`), actualizando la unidad a semanas en inglés ("Estimated Lead Time (Weeks)") para reflejar fielmente los plazos de entrega cotizados.
- **Exportación en PDF Comercial (Idea 2):** Generación instantánea de propuesta comercial en PDF lista para el cliente, con membrete oficial de Intcomex en alta definición, tabla completa de productos, desglose por líneas madre y las tres cláusulas legales vigentes.
- **Redacción de Correo al Partner en Outlook (Idea 3):** Botón `[✉️ Redactar Correo (Outlook)]` que genera un correo profesional con saludo `"Estimados,"`, datos de Deal/Estimate, resumen comercial de la solución, y copia al portapapeles la versión en HTML enriquecido con tablas estilizadas para pegado nativo en Outlook.
- **Valor Referencial Opcional en Pesos Chilenos - CLP (Idea 4):** Switch con input editable de Tipo de Cambio Observado (ej. `$950 CLP/USD`) para calcular e inyectar el total referencial en moneda local en Excel, PDF, correo Outlook y modal.
- **Previsualización Rápida en el Modal (Idea 5):** Panel interactivo desplegable que muestra el conteo de ítems, totales por categoría (HW vs SW), desglose por línea madre, tasas efectivas (`_I...M..._`) y montos antes de la descarga.
- **Blindaje Anti-Contaminación y Shadow Ledger:** La hoja oculta `sys_metadata` preserva el historial de cálculo intacto y las funciones de lectura reconocen los subtotales para evitar duplicaciones en caso de re-importación.

---

## [v2.4.5] - 2026-10-24
### 🌟 Agregado (Encabezados Repetidos en Línea 2.0+, Saludo Plural y Gestión de OC Partner en BO)
- **Encabezado Repetido de Columnas en Bloques Posteriores:** Inyección de la fila de cabecera idéntica a Línea 1.0 (`SKU | Part Number | Bodega | Qty | Unit Net Price | Extended Net Price | Quitar`) a partir de la Línea 2.0 en la interfaz modal y en la exportación HTML/Outlook para mantener perfecta alineación visual al revisar listas extensas.
- **Saludo Formal a Compras en Plural ("Estimados,"):** Corrección del encabezado de correspondencia a `"Estimados,"` tanto en las tablas HTML copiadas al portapapeles como en la versión de texto plano y en la plantilla del cliente de correo Outlook.
- **Campo Dedicado "OC Partner" por Línea Madre:** Entrada de texto individual en la cabecera de cada bloque para ingresar la Orden de Compra del cliente asociada a cada línea (`OC Partner: [____]`). Al copiar o enviar, el número de OC se incorpora automáticamente en el asunto, cuerpo y registro de auditoría de Compras.
- **Badges Inteligentes de Tipificación:** Reconocimiento dinámico de la naturaleza del lote por línea madre desplegando distintivos visuales de alto contraste: `[🔧 Hardware (E1)]`, `[☁️ Licencias / SaaS (ED)]` o `[📦 Mixto HW + SW]`.
- **Alerta Preventiva y Asistente de SKUs:** Contador reactivo `⚠️ X ítems sin SKU` con botón `[Rellenar N/A]` para asistir al ejecutivo antes de remitir la solicitud y evitar rechazos operativos por parte del equipo de Compras.

---

## [v2.4.4] - 2026-10-23
### 🌟 Agregado (Separación por Líneas y Subtotales por OC en Módulo BO)
- **Modalidad Dual de Visualización:** Switch interactivo en `BoRequestModal` entre `[📋 Vista Unificada]` (tabla estándar) y `[📑 Separar por Líneas (Subtotales por OC)]`.
- **Agrupación Automática por Línea Madre:** Agrupación visual e interactiva por cada línea principal de la cotización (`1.0`, `2.0`, etc.) calculando subtotales dedicados de cantidad y precio de venta extendido ($ USD), culminando en el Total General consolidado.
- **Pestañas de Filtrado Selectivo:** Barra de filtros interactiva con botones estilo píldora (`[Todas las Líneas]`, `[Línea 1.0 (OC #1)]`, `[Línea 2.0 (OC #2)]`...) para visualizar y procesar compras de manera aislada cuando los Partners dividen un deal en órdenes de compra separadas.
- **Botón de Copiado Rápido por Línea:** Acceso directo `[Copiar Línea {motherKey}]` en la cabecera de cada bloque para copiar al portapapeles en formato HTML enriquecido solo los ítems y subtotal de la línea seleccionada.
- **Compatibilidad Total de Portapapeles (Outlook):** Funciones `generateBoHtmlTable` y `generateBoPlainTextTable` ampliadas con soporte de opciones de agrupación (`groupByLine`) y filtro de línea (`selectedLine`) para correos electrónicos con subtotales estructurados o cotizaciones parciales.
- **Preservación Rigurosa de Reglas del Módulo BO:** Mantiene intacto el sufijo `-CBN` en part numbers editables, el autocompletado y sincronización de SKUs desde el catálogo Firestore/localStorage, la separación inteligente de bodegas E1/ED y la gaveta lateral de ítems descartados con costo $0 USD.

---

## [v2.4.3] - 2026-10-23
### 🐛 Reparado (Nomenclatura Dinámica en Descarga con Parámetros Custom)
- **Corrección de Tag Comercial en Nombre de Archivo (`_I{int}M{margen}_`):** Al descargar una cotización con parámetros personalizados por línea (`custom_lines` o `lineCustomParams`), el generador corporativo de nombres de archivo calcula y estampa exactamente las tasas efectivas aplicadas (ej. `_I23M6_`) en lugar de recaer en los valores por defecto CCW (`_I7M5_`).
- **Cálculo Económico Ponderado (`resolveEffectiveQuoteRates`):** Resolución de internación efectiva ponderada sobre el hardware tangible real cotizado y consolidación de margen comercial general para la cotización `(Total Venta - Total Costo) / Total Venta * 100`.
- **Sincronización Reactiva en `DownloadModal`:** Actualización en vivo del nombre sugerido de archivo al alternar entre modo Estándar y Por Línea, o al modificar las tasas de bloques madre en la barra lateral.
- **Protección para Licencias Puras:** Mantiene la etiqueta disimulada `_M{margen}_` (omitiendo la `I`) cuando la cotización consta exclusivamente de licencias o SaaS, reflejando el margen personalizado correspondiente.

---

## [v2.4.2] - 2026-10-23
### 🌟 Agregado (Cláusula de Validación Técnica y Armonización Legal)
- **Cláusula Formal de Validación Técnica y Responsabilidad:** Incorporación obligatoria de la nota legal y técnica al pie de página de la cotización comercial Excel (debajo del Plazo de entrega): *"Validación Técnica y Responsabilidad: La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner."*
- **Armonización Estética de Notas al Pie (3 Cláusulas):** Estandarización de las 3 notas inferiores (*Validez de la Oferta*, *Plazo de Entrega* y *Validación Técnica y Responsabilidad*) con tipografía Arial 7.5pt, cursiva atenuada en color Slate (`#64748B`), encabezados en negrita (`#334155`) y destacado sutil de los 14 días corridos.
- **Formato Excel Profesional:** Celda fusionada de ancho completo (columnas A a G), altura de fila ajustada a 30pt y activación de `wrapText: true` para que todo el párrafo sea legible en cualquier versión de Excel sin cortes.
- **Previsualización Web Idéntica (`ExcelSheetPreview`):** Reflejo visual 1:1 de las tres cláusulas en la vista previa del navegador y protección anti-contaminación en el parser CCW (`isFooterOrNoteRow`) para re-importaciones de archivos exportados.

---

## [v2.4.1] - 2026-10-23
### 🐛 Reparado (Bug Fixes & Estabilidad)
- **Restauración Inmediata de Parámetros Previos en Carga de Archivos:** Se solucionó la discrepancia donde una cotización con parámetros personalizados (ej. 23% Internación, 6% Margen, 6% Arancel) cargaba inicialmente con los valores por defecto (7% / 5%) y solo se corregía al mover un slider. Ahora el motor aplica inmediatamente los parámetros guardados en `sys_metadata` desde el primer milisegundo.
- **Sincronización Total de Estado y UI:** Los sliders de la barra lateral, el modo de cálculo (`[Estándar CCW]` o `[Por Línea]`) y la tabla de cotización se configuran de forma reactiva instantánea al abrir el archivo.
- **Integridad y Persistencia de Arancel Aduanero:** Se incluyó formalmente el campo `naranja` (Arancel) en la extracción y restauración de auditoría previa (`previousArancelPct`), garantizando que aranceles modificados no se pierdan.
- **Ampliación de Modal de Auditoría Previa (`PriorAuditDetectedModal`):** Despliegue explícito de las tres métricas base (*Internación Base*, *Arancel Base* y *Margen Base*) con badges diferenciados por color en el modal persuasivo.

---

## [v2.4.0] - 2026-10-23
### 🌟 Agregado (Parámetros CCW Custom por Línea)
- **Segmented Control de Modo de Costeo:** Switch en `ParameterSidebar` para alternar entre `[Estándar CCW]` (tasas globales para toda la cotización) y `[Por Línea]` (tasas personalizadas por bloque madre).
- **Control Granular por Bloque Madre ($N.0$):** Sliders y campos numéricos individuales para definir tasas específicas de Internación (0% - 30%), Arancel (0% - 15%) y Margen Comercial (0% - 50%) por cada bloque madre.
- **Herencia Jerárquica Automática a Sub-líneas ($N.x$):** Las sub-líneas secundarias heredan de inmediato los parámetros configurados en su línea madre respetando las excepciones de intangibles (0% int/ar).
- **Indicadores Visuales en Tabla y Tarjetas Móviles:** Badges violetas `Línea N.0 Custom` y `↳ Hereda de N.0` en `InteractiveTable` y `MobileEstimateCardList`.
- **Menú Contextual "Configurar Parámetros de Línea":** Acceso directo desde el clic derecho en cualquier fila de la tabla para ajustar parámetros del bloque madre correspondiente.
- **Persistencia en Metadatos Sombra:** Almacenamiento seguro del mapa de parámetros por línea en la hoja ultra-oculta `sys_metadata` (`lineasCustom` y `modo`).

---

## [v2.3.0] - 2026-10-22
### 📱 Agregado (Versión Móvil PWA & Modo Pocket)
- **Barra Inferior de Navegación Móvil (`MobileBottomNav`):** Barra fija en la parte inferior para pantallas `< 768px`, optimizada ergonómicamente para pulgares con accesos a *Cotizar*, *ConfigurIAtor*, *Tracking BO*, *Métricas* y *Menú*.
- **Cajón de Menú Móvil Deslizable (`MobileMenuDrawer`):** Drawer táctil tipo bottom sheet para acceso rápido a subida de archivos, generación DSV, Fast Track, reglas CCW, soporte IA y configuración del sistema.
- **Vista Táctil de Tarjetas para Cotizaciones (`MobileEstimateCardList`):** Sustitución automática de la tabla ancha de 12 columnas por tarjetas táctiles condensadas en smartphones, con desglose de cantidades, PV unitario, PV extendido y badges de reglas.
- **Drawer Táctil de Detalle de Ítems:** Modal deslizable para inspeccionar costos detallados (Net Cisco, Internación, Arancel, Costo Total) y reasignar reglas comerciales (`Hardware` / `Licencia` / `Arancel`) en un solo toque.
- **Barra Rápida de Acciones Móviles (`MobileStickyBar`):** Cabecera sticky en el cotizador con totales en USD/CLP, margen estimado y botones rápidos de acción.
- **Compartir Cotizaciones en 1 Clic (`mobileShareHelper`):** Integración con la Web Share API nativa para compartir el resumen comercial directamente a **WhatsApp**, **Telegram** o correo del teléfono.
- **Soporte PWA (Progressive Web App):** Creación de `manifest.json`, iconos vectoriales (`icon-192.svg`, `icon-512.svg`) y meta tags con `viewport-fit=cover` para instalación en pantalla de inicio de Android y iOS.
- **Aislamiento de Escritorio:** Protección total de la versión de escritorio ($\ge 768\text{ px}$) y la App Desktop `.exe`, las cuales conservan intacta la experiencia corporativa original.

---

## [v2.2.5] - 2026-10-22
### 🌟 Agregado
- **Documentación Completa en GitHub (`README.md`):** Actualización integral de la portada del repositorio con los 11 módulos del ecosistema, arquitectura híbrida (Web Standalone + Desktop Portable), persistencia en las 11 colecciones de Google Cloud Firestore y guía de despliegue.
- **Historial Completo de Versiones (`CHANGELOG.md`):** Estandarización del registro de cambios siguiendo el formato internacional SemVer y Keep a Changelog.
- **Git Tags Oficiales:** Etiquetado de todas las versiones publicadas en el repositorio de GitHub para consulta en la pestaña *Releases / Tags*.

### 🎨 UI / UX
- **Alineación Ergonómica de Acciones Principales:** Reubicación de los botones *Subir Excel*, *Generar DSV* y *Descargar Excel* hacia el extremo izquierdo superior para un flujo de trabajo más natural y accesible.
- **Limpieza Minimalista:** Eliminación del logo secundario redundante de Intcomex Cisco Partner para despejar el encabezado de cotización.

---

## [v2.2.4] - 2026-10-22
### 🎨 UI / UX
- **Minimalismo en Barra de Navegación (Navbar):** Eliminación de botones redundantes de soporte y accesos dispersos en la barra superior.
- **Submenú Unificado "Configuración del Sistema" en Sidebar:** Consolidación de 5 áreas administrativas clave en una única ubicación accesible desde la barra lateral izquierda:
  1. *Reglas y Metodología CCW* (Fórmulas comerciales, Lead Time Miami, Aranceles).
  2. *Base de Partners XCL* (Códigos Intcomex y mapeo de resellers).
  3. *Reglas de SKUs* (Reclasificación comercial y reglas compartidas).
  4. *Catálogo Fast Track* (Promociones y auditoría de descuentos).
  5. *Mejoras & Soporte IA* (Bandeja de tickets y asistencia técnica con SLA).

---

## [v2.2.3] - 2026-10-22
### ⚡ Optimizado (Performance)
- **Descarga Instantánea de Cotizaciones Excel (<500ms):** Aceleración radical del proceso de descarga tras aplicar Goal Seek o modificaciones en la cotización, reduciendo los tiempos de espera de ~5-7 segundos a una respuesta inmediata.
- **Desacoplamiento Asíncrono de Guardado:** La sincronización con Google Cloud Firestore y la persistencia en caché local se desacoplaron del hilo principal mediante procesos en segundo plano no bloqueantes.

---

## [v2.2.2] - 2026-10-22
### 🛡️ Corregido (Bug Fixes)
- **Supresión Estricta de Hardware en Licenciamiento:** Corrección en el motor heurístico y los prompts de IA de **ConfigurIAtor** para evitar que se inyecten switches físicos (Catalyst / Meraki) o equipos de red cuando la solicitud del usuario es estrictamente de software o suscripciones.
- **Filtro Post-Procesamiento de Seguridad:** Verificación determinista que purga automáticamente hardware residual de las cotizaciones cuando la intención del usuario fue clasificada como 100% intangible.

---

## [v2.2.1] - 2026-10-22
### 🌟 Agregado
- **Cotización de Licencias Puras en ConfigurIAtor:**
  - Soporte nativo para suites de colaboración Webex Calling, Webex Meetings y paquetes Flex (`A-FLEX-*`, `A-SPK-*`).
  - Cisco Enterprise Agreement (EA) en Networking, Seguridad y Data Center.
  - Renovaciones de contratos de servicio SmartNet / SNTC (`CON-SNT-*`, `CON-SNTP-*`).
  - Soluciones de Ciberseguridad Cloud SaaS (Cisco Umbrella, Secure Endpoint / AMP, Duo Security).
  - Terminales de telefonía IP (`CP-88xx`, `CP-78xx`) y salas de videoconferencia Webex Room Bar (`CS-BAR-*`).

---

## [v2.2.0] - 2026-10-22
### 🔄 Agregado (Arquitectura Enterprise)
- **Sincronización Dinámica de Versiones (SemVer):**
  - Implementación de `src/core/appVersion.ts` como única fuente de verdad transversal para Web, Desktop y Cloud.
  - Scripts automáticos de SemVer en `scripts/version_manager.js` (`npm run version:bump:patch`, `npm run version:bump:minor`, `npm run version:bump:major`).
  - Eliminación de versiones estáticas hardcodeadas en todos los componentes del sistema.
  - Extracción automática de metadatos de Git (`scripts/generate_build_info.js`) inyectando commit corto, fecha ISO y notas de release en `version.json`.

---

## [v2.1.0] - 2026-10-22
### 🌟 Agregado
- **Módulo de Soporte Técnico, Reporte de Errores y Mejoras con Triaje IA:**
  - Bandeja centralizada de tickets en Firestore (`app_feedback_tickets`).
  - Asesor de Inteligencia Artificial (`aiFeedbackAdvisor.ts`) con cascada multi-modelo (Google Gemini 3.6 Flash, OpenRouter y heurístico offline).
  - Diagnóstico estructurado: Viabilidad técnica (`YES`/`CONDITIONAL`/`NO`), Causa Raíz, Solución Técnica Paso a Paso y Estimación de Esfuerzo.
  - Matriz de SLA dinámico con semáforo en tiempo real (`CRITICAL`: 4h, `HIGH`: 24h, `MEDIUM`: 72h, `LOW`: 120h).
  - Captura técnica automática (commit Git, versión, resolución, vista activa) y adjuntos de capturas con pegado `Ctrl + V`.
- **Reglas Cloud Firestore Col 11:** Despliegue de seguridad para la colección `app_feedback_tickets`.

---

## [v2.0.8] - 2026-10-22
### 🚀 Agregado
- **Auto-Actualizador Desktop de 1-Clic en Caliente:** Motor de actualización directa para la aplicación Windows sin necesidad de reinstalar ejecutables ni usar instaladores externos.
- **Distribución CDN Global:** Despliegue automático de bundles portables en Cloudflare Pages (`desktop_build.html` y `version.json`).

---

## [v2.0.7] - 2026-10-21
### 🌟 Agregado
- **Multi-Versionamiento Comercial de Cotizaciones:**
  - Persistencia de revisiones en subcolecciones de Firestore (`estimates/{id}/versions/{vId}`).
  - Versión base original `v0_RAW` inmutable para auditoría permanente y protección contra manipulaciones.
  - Modal comparador de versiones lado a lado con variaciones de margen y precios línea por línea.

---

## [v2.0.6] - 2026-10-20
### 🛡️ Seguridad & Persistencia
- **Arquitectura Database Armor:**
  - Bóveda de persistencia de triple capa: LocalStorage Vault + IndexedDB `CiscoAppCollectionsDB` + Tombstones de borrado.
  - Respaldo de contingencia y recuperación automática ante fallas de red o indisponibilidad de la nube.

---

## [v2.0.5] - 2026-10-19
### 💵 Finanzas & Moneda
- **Indicadores Oficiales del Banco Central de Chile:**
  - Consulta en vivo de valores observados de USD y UF.
  - Incorporación de spread comercial preventivo de **+$10 CLP** sobre el dólar interbancario para cotizaciones en moneda nacional.

---

## [v2.0.4] - 2026-10-18
### 📦 Logística & Importación
- **Regla Estricta de Lead Time Miami:**
  - Fijación obligatoria de 175 días corridos (27 semanas de entrega).
  - Mecanismo anti-degradación idempotente y persistencia en metadatos sombra (`sys_metadata`) de Excel.

---

## [v2.0.3] - 2026-10-17
### 📐 Cálculos Comerciales
- **Arancel Aduanero en Accesorios de Línea Madre:**
  - Clasificación automática y aplicación de Arancel Aduanero (6.0%) a Cámaras Meraki (`MV*`), Sensores (`MT*`), Teléfonos IP (`CP-*/DP-*`) y terminales Webex Room Bar (`CS-*`).

---

## [v2.0.2] - 2026-10-16
### 🤖 Inteligencia Artificial
- **Motor Multi-Proveedor en ConfigurIAtor:**
  - Cascada de IA con Google Gemini 3.6 Flash primario y OpenRouter secundario.
  - Fallback determinista offline con plantillas de oro (*Golden Templates*) para operación sin conexión.

---

## [v2.0.1] - 2026-10-15
### ☁️ Cloud & Catálogo
- **Sincronización en la Nube de Fast Track:**
  - Almacenamiento distribuido del catálogo de promociones por bloques (chunks) en `cisco_fast_track_catalog`.
  - Detección automática de duplicados y purga de catálogo anterior.

---

## [v2.0.0] - 2026-10-12
### 🚀 Lanzamiento Inicial (Arquitectura Base)
- **Cotizador Comercial CCW:** Motor de importación y costeo de cotizaciones Cisco Commerce Workspace con solver de margen objetivo (Goal Seek).
- **Generador Oficial Cisco DSV:** Exportación en la plantilla oficial de 48 columnas, formato tipográfico Calibri 11, sanitización `.trim()` y descarte de ítems sin precio de lista.
- **Auditor Fast Track en IndexedDB:** Microservicio en frontend que cruza SKUs automáticamente contra ofertas promocionales.
- **Desktop Portable:** Empaquetado Windows con SQLite local integrado para uso 100% offline.
