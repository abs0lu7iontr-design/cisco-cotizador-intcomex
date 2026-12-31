// ============================================================================
// CISCO AUTOMATED - REGISTRO HISTÓRICO DE MODIFICACIONES Y VERSIONES
// Estructura sincronizada con CHANGELOG.md y RELEASE_NOTES.md
// ============================================================================

export interface VersionHistoryItem {
  version: string;
  date: string;
  commit: string;
  title: string;
  status: 'CURRENT' | 'STABLE' | 'LEGACY';
  type: 'major' | 'minor' | 'patch';
  highlights: string[];
}

export const VERSION_HISTORY: VersionHistoryItem[] = [
  {
    version: '2.59.0',
    date: '2026-12-31',
    commit: 'feat-v2.59.0-informe-comercial-ejecutivo',
    title: 'Excel ejecutivo de clientes, partners y pedidos',
    status: 'CURRENT',
    type: 'minor',
    highlights: [
      'Filtros combinados de uno, varios o todos los clientes finales y partners.',
      'Gráficos de tendencias, rankings y tablas de pedidos con el alcance de datos documentado en el libro.',
      'Órdenes confirmadas y compras parciales con el importe comercial del alcance comprado.',
    ],
  },
  {
    version: '2.58.3',
    date: '2026-12-31',
    commit: 'fix-v2.58.3-regresiones-comerciales',
    title: 'Arancel, compras parciales y consistencia comercial',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Hardware con cantidad positiva para activar la exención y plazos API normalizados por unidad.',
      'Vínculo y revisiones CCW-R por identidad, paginación DSV y costo Cisco separado de la venta BO.',
      'Reintento de verificaciones offline, eliminación consistente en Pipeline y Forecast y subtotales PDF por ocurrencia.',
    ],
  },
  {
    version: '2.58.2',
    date: '2026-12-31',
    commit: 'fix-v2.58.2-close-all-remaining-8-audit-items',
    title: 'Cierre de los 8 pendientes de auditoría: CCW-R, DSV→BO, líneas duplicadas, Demanda y Storage',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'CCW-R: selector interactivo de regla por línea (Intangible / Equipo / Arancel) y aplicación masiva para activar Internación (%) y Arancel (%).',
      'DSV→BO y Excel CCW: preservación de Precio Venta real y Partner/Cliente en órdenes BO de Estimate al exportar DSV, e indexación por ocurrencia en líneas duplicadas multi-sección sin romper sys_metadata.',
      'Mejoras finales: agrupación por bloque en PDF (groupByLine), detección de conflictos Offline con bypassOfflineGate, winsorización mensual incremental y anti-duplicación en Demanda, purga canónica >30 KB y botón eliminar BO solo para Admin.',
    ],
  },
  {
    version: '2.58.1',
    date: '2026-12-31',
    commit: 'feat-v2.58.1-cyan-accessory-0pct-badge-and-4th-override-rule',
    title: 'Distintivo Cyan ACCESORIO 0% + 4.ª clasificación manual Accesorio (Regla Vigente)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Distintivo visual Cyan/Turquesa (ACCESORIO 0%, tinte de fila, columna Arancel "$0 (HW)" y filtro "Acc. Exento 0%") en Vista Previa Excel, Tabla Interactiva y Móvil para diferenciar accesorios exentos de arancel del Hardware principal.',
      'Nueva 4.ª opción de reclasificación manual y memoria de SKU: "Accesorio (Regla Vigente)" (0% con Hardware / 6% solo o con licencias), conservando "Arancel Forzado (6%)" para excepciones puntuales.',
    ],
  },
  {
    version: '2.58.0',
    date: '2026-12-31',
    commit: 'feat-v2.58.0-smart-hardware-arancel-exemption-and-admin-toggle',
    title: 'Regla inteligente de Arancel 0% en accesorios con Hardware + selector global para Administrador',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Arancel 0% automático en accesorios cuando el Estimate incluye al menos una línea de Hardware principal en cualquier combinación de líneas.',
      'Mantiene el cobro de Arancel (6%) cuando el Estimate contiene únicamente accesorios o únicamente licencias/servicios + accesorios sin Hardware.',
      'Nuevo botón exclusivo para el Administrador (en Panel Maestro y Parámetros) que permite alternar en 1 clic entre la nueva regla inteligente y la configuración anterior, sincronizado globalmente para todo el equipo.',
    ],
  },
  {
    version: '2.57.0',
    date: '2026-12-31',
    commit: 'feat-v2.57.0-continental-summer-themes-and-53-bug-fixes',
    title: 'Temas de verano aleatorios por continente (6 continentes) + remediación integral de 53 bugs',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      '6 temas de verano según continente elegidos al azar en cada carga (América, Europa, Asia, África, Oceanía y Antártida) con paisajes vectoriales animados, paletas/botones/láser exclusivos y cambio en 1 clic desde la insignia.',
      'Correcciones críticas de arranque Desktop (.exe pathlib), reseteo de cachés en RAM tras purga ANCI, preservación de privacidad Restringida/Local en modales, bloqueo de sobrescritura de usuarios/root y cierre de DoS de cuota 50K.',
      'Estabilidad transversal en Preventa IA, FastTrack (búsqueda total + sync nube), Mining (tramos en GPL), FedEx/Cisco API (tracking sin falsos UNDELIVERED ni secretos en localStorage), Gobernanza ANCI, Feedback, Informes y accesibilidad.',
    ],
  },
  {
    version: '2.56.0',
    date: '2026-12-30',
    commit: 'feat-v2.56.0-summer-login-theme-sol-y-costa',
    title: 'Edición Verano (Sol & Costa) en pantalla de inicio reemplazando el tema navideño',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Nueva escena veraniega inmersiva en el login: cielo atardecer tropical, orbe solar con rayos giratorios, 3 capas de olas turquesa animadas, palmeras balanceándose y destellos solares flotantes.',
      'Tarjeta glassmórfica con perímetro láser giratorio en espectro dorado-coral-turquesa, emblema solar con ola turquesa y botones en degradado atardecer de alto contraste.',
      'Calendario estacional Chile actualizado: Verano activo automáticamente del 27 de diciembre al final de febrero (y seleccionable con ?theme=verano|navidad|halloween|default).',
    ],
  },
  {
    version: '2.55.3',
    date: '2026-12-30',
    commit: 'fix-v2.55.3-full-codebase-audit-remediation',
    title: 'Remediación integral de auditoría: seguridad ANCI/Edge, cuota 50K, informes, fechas y estabilidad',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Seguridad y Cuota 50K: cierre de bypass post-2FA, protección de cuentas raíz y sessionEpoch, batchGet en lotes de nube, respeto del intervalo de 60 min al volver de pestaña, caché de política de seguridad y purga completa ANCI (IndexedDB + OPFS SQLite + localStorage).',
      'Comercial e Informes: hidratación local real desde Versions Vault en Informes Excel (SUBTOTAL + fecha Chile), estandarización DD/MM/YYYY en Pipeline/Historial, IDs únicos sin colisión en Forecast, gráficos de Demanda resilientes y margen real en BI/Historial.',
      'Motores y Desktop: guardrails exactos por línea madre, importación .xls/richText en catálogo BO, workers resilientes sin congelar UI y corrección de deadlock de auto-actualización en App Desktop.',
    ],
  },
  {
    version: '2.55.2',
    date: '2026-12-29',
    commit: 'feat-v2.55.2-modern-executive-report-filters-values-and-sku-hydration',
    title: 'Informe Comercial Excel moderno: más filtros, valores finales USD y recuperación limpia de equipos',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Hidratación de equipos en 4 niveles (inline, SQLite/IDB local, subcolección versions y documento raíz histórico/v0_RAW) + filtro anti-contaminación para que jamás aparezcan nombres de Partner o Cliente Final en lugar de los equipos cotizados.',
      'Nuevos filtros: Partner, Ejecutivo/PM, rango de fechas personalizado (Desde/Hasta), búsqueda por SKU/Equipo, Valor Final mínimo USD y toggle "Solo equipos principales" (sin cables ni brackets).',
      'Nuevo diseño Excel de 2 hojas: "Resumen Ejecutivo" (tarjetas KPI + Top Equipos/SKUs) y "Detalle Cotizado" con Valores Finales USD, columnas configurables y fila TOTAL GENERAL con fórmulas SUM.',
    ],
  },
  {
    version: '2.55.1',
    date: '2026-12-29',
    commit: 'security-v2.55.1-strip-preauth-recon-legends',
    title: 'Endurecimiento anti-reconocimiento en pantalla de Login pre-autenticación',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Eliminadas las leyendas "Paso 1 de 2 · Identificación", "Sin guardado automático", el badge de versión exacta y el texto "SSO Corporativo habilitado" de la pantalla pública de login.',
      'Neutralizados los tooltips con detalles de protocolo (WebAuthn FIDO2 / YubiKey), la mención a cuentas administradoras en modo mantención y los códigos crudos del widget anti-bot en el DOM público.',
    ],
  },
  {
    version: '2.55.0',
    date: '2026-12-29',
    commit: 'feat-v2.55.0-identifier-first-login-with-admin-toggle',
    title: 'Inicio de Sesión en Dos Pasos (Identifier-First) configurable por Administrador',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Nuevo flujo Identifier-First (activo por defecto): Paso 1 pide solo el usuario sin pre-rellenar ni guardar credenciales en el dispositivo (anti-enumeración) y Paso 2 ofrece Passkey-First o contraseña limpia con botón Cambiar.',
      'Selector en Panel Maestro de Seguridad (Solo Admin): permite elegir entre el nuevo modo de 2 pasos o volver al login clásico de 1 paso (con confirmación obligatoria mediante código OTP al correo del Administrador).',
      'Caché local del modo de login para evitar parpadeos al cargar y respetar la política incluso en Modo Offline.',
    ],
  },
  {
    version: '2.54.16',
    date: '2026-12-29',
    commit: 'feat-v2.54.16-end-customer-excel-report-exporter',
    title: 'Nuevo Informe descargable por Cliente Final (.xlsx) en Historial Estimates',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Botón "Informe Cliente Final (.xlsx)" en Historial Estimates para filtrar por cliente final (ej. Codelco) en todo el histórico o por mes y descargar un Excel limpio.',
      'Contiene exclusivamente las 3 columnas solicitadas: Cliente Final, Lo que Cotizó y Cuándo se Cotizó (sin precios, márgenes ni datos internos), con opción de 1 fila por ítem o 1 fila por cotización.',
      'Hidrata automáticamente el detalle de ítems desde la nube cuando corresponde y soporta descarga Web, Móvil y Desktop.',
    ],
  },
  {
    version: '2.54.15',
    date: '2026-12-28',
    commit: 'fix-v2.54.15-pt-quota-reset-and-429-login-code',
    title: 'Corrección de hora real de reinicio de cuota (00:00 PT / 05:00 CL) y diagnóstico 429 en Login',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Alineado el contador diario 50K en Salud del Sistema al reinicio real de medianoche Hora del Pacífico (00:00 PT = 05:00 CL verano / 03:00 CL invierno).',
      'Login ahora distingue cuota diaria agotada (QUOTA_EXCEEDED, indicando reinicio 05:00 CL y opción Modo Offline) de fallas genéricas de directorio.',
    ],
  },
  {
    version: '2.54.14',
    date: '2026-12-28',
    commit: 'feat-v2.54.14-admin-daily-read-quota-and-read-optimizations',
    title: 'Medidor diario 50K lecturas (solo Admin) en Salud del Sistema y optimización de polling/diagnóstico',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Nueva tarjeta solo para Administrador en Salud del Sistema: Cuota Diaria Base Cloud (50K lecturas), semáforo (verde/ámbar/rojo), hora de reinicio en Chile/UTC y desglose por colección.',
      'Optimización de lecturas: polling de partners_xcl ampliado de 10 a 60 minutos y caché de servidor de 60 s en health_probe (15 s en errores transitorios).',
      'Medición sin sobrecosto: conteo en memoria con flush agrupado (≥250 lecturas o ≥3 min) hacia KV sin generar lecturas en Base Cloud.',
    ],
  },
  {
    version: '2.54.13',
    date: '2026-12-28',
    commit: 'fix-v2.54.13-native-ratelimit-session-cache-health-scoping',
    title: 'Estabilidad definitiva de Login/Passkey/2FA con rate limiting nativo y control de alertas de Salud',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Rate limiting desacoplado de Base Cloud: en Cloudflare Pages usa EDGE_SECURITY_KV (con degradación segura a memoria/Cache API sin 503 si falla o alcanza cuota) y queda listo para bindings nativos EDGE_RATE_LIMITER / EDGE_AUTH_RATE_LIMITER.',
      'Caché de estado de usuario de 45s en validación de sesión Edge (invalidación inmediata en revocación/cambios de rol) y separación clara entre 503 transitorio y 401 real.',
      'Banner diagnóstico de Salud reservado para Administradores con reintento silencioso previo e intervalos optimizados (15m Admin / 30m estándar).',
    ],
  },
  {
    version: '2.54.12',
    date: '2026-12-28',
    commit: 'feat-v2.54.12-admin-architecture-topology-view',
    title: 'Nueva vista Topología Gráfica Interactiva exclusiva para Administrador',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Acceso directo en perfil Admin: Administración → Topología Arquitectura (y paleta rápida Ctrl+K), protegido por rol Administrador y lazy-loading.',
      'Diagrama interactivo a color con silos cilíndricos de base de datos, iconos vectoriales y 4 pestañas (General, Seguridad Zero-Trust, Flujo Comercial y Offline/Local).',
      'Leyenda emergente resumida y panel lateral al hacer clic en cualquier símbolo.',
    ],
  },
  {
    version: '2.54.11',
    date: '2026-12-28',
    commit: 'fix-v2.54.11-full-audit-remediation',
    title: 'Remediación integral de auditoría v2.54.10 (Edge/2FA, Sync/Storage, Finanzas/Comercial y UI/Desktop)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Seguridad Edge & Reglas: cierre del bypass standalone en generate_admin_override, OTP maestro vinculado a intención canónica, patchServiceRecord con exists=true, protección de cuentas raíz mskill/admin, readSecurityPolicyStrict fail-closed y firestore.rules alineado.',
      'Sync & Storage: compactación localStorage preservando gobernanza/manifiesto, repairStorageCache seguro para offline_queue/row_notes, reconciliación real contra remoteMap, tombstones SKU seguros y limpieza de sesiones/feedback offline.',
      'Finanzas, Comercial & UI: fechas inglés/español en Demand Intelligence y CCW-R, miles US en Fast Track, diff-only en Forecast Excel/Cross-Sync, Goal Seek respetando 0% global, Modo Cliente blindado y consolidación SQLite Desktop sin huérfanos.',
    ],
  },
  {
    version: '2.54.10',
    date: '2026-12-27',
    commit: 'fix-v2.54.10-ci-100-green-eslint-forecast-session',
    title: 'Calidad 100% en verde: cierre de stale closure, conflicto OC-PENDIENTE en Forecast y 187 pruebas CI',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Forecast BO Reconciliation: placeholders como OC-PENDIENTE ya no disparan falsos conflictos de identidad al recibir una OC/SO real desde Back Order Tracking.',
      'Integridad de código y ESLint (0 warnings): agregado currentUser al useCallback de applyApprovedSkuOverrides en store.tsx, limpiado catch en cloud-db.ts y alineada la respuesta 403 DESKTOP_SECRET_REQUIRED en session-auth.ts.',
      'CI 100% verde: 82/82 suites QA, 25/25 archivos Vitest (105/105 pruebas incluyendo anti-replay OTP en Portal Partner), TypeScript y ESLint sin errores ni advertencias.',
    ],
  },
  {
    version: '2.54.9',
    date: '2026-12-27',
    commit: 'feat-v2.54.9-preview-antibot-and-admin-security-master-panel',
    title: 'Corrección de verificación anti-bot en Preview y nuevo Panel Maestro de Seguridad con OTP por correo',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Login Preview desbloqueado: la validación fail-closed de clave secreta anti-bot aplica exclusivamente en el host productivo, eliminando el error 503 al ingresar en entornos de pruebas.',
      'Panel Maestro de Seguridad (Solo Administrador): nuevo módulo dedicado con 9 controles maestros aplicados en servidor (Anti-Bot, 2FA Global/Geo-Fence, Passkeys, Rate-Limit estricto vs oficina NAT, Portal Partner, Proxy IA y Modo Mantenimiento Global) más botón de restauración segura en 1 clic.',
      'Autorización obligatoria por correo (OTP de 6 dígitos): desactivar o relajar cualquier control de seguridad, activar Modo Mantenimiento o expulsar las sesiones activas de un usuario requiere validar en servidor un código de uso único enviado al correo del Administrador.',
    ],
  },
  {
    version: '2.54.8',
    date: '2026-12-27',
    commit: 'fix-v2.54.8-kv-staging-partner-passkey',
    title: 'Fail-closed KV en 2FA, recuperación segura de staging en Cloud DB/Firestore Rules y validación Portal Partner/Passkey',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      '2FA KV Fail-Closed: request_admin_unlock, generate_admin_override y verify responden 503 si falla EDGE_SECURITY_KV en lugar de emitir códigos incompatibles o 500.',
      'Cloud DB & Firestore Rules: cierra detailStaging: true sobre cotizaciones ya publicadas y habilita estrictamente la recuperación de staging colgado (>5 min) actualizando solo lastOperationId y stagingStartedAt.',
      'Portal Partner & Passkey: rechaza cotizaciones con 0 líneas comerciales al crear enlace y reporta claramente Passkeys revocadas.',
    ],
  },
  {
    version: '2.54.7',
    date: '2026-12-27',
    commit: 'fix-v2.54.7-critical-audit-fixes',
    title: 'Corrección de 6 hallazgos críticos en Auto-Update Desktop, Portal Partner, Session/2FA/Passkey y Cloud DB',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Desktop Auto-Update (P0): _verify_release_manifest ahora alinea release_channel con la promoción fast-forward develop -> production sin rechazar manifiestos firmados Ed25519 en producción.',
      'Portal Partner (P1): propaga transformedLeadTime al portal y bloquea al crear enlaces >120 líneas que antes fallaban al confirmar.',
      'Edge Auth & Cloud DB (P1/P2): Turnstile fail-closed (503), rate limit separado para NAT corporativo, códigos maestros 2FA solo desde KV emitido, Passkey respetando política 2FA del Admin y paridad de detailManifest en cloud-db para todos los roles.',
    ],
  },
  {
    version: '2.54.6',
    date: '2026-12-27',
    commit: 'fix-v2.54.6-review-fixes',
    title: 'Paridad diff/lotes en cloud-db, protección delete_ticket offline, MM/YYYY en Forecast y mapeo Pipeline',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Tickets offline: un parche IA tardío ya no sobrescribe un delete_ticket pendiente, se conserva el resumen original y se omiten parches vacíos.',
      'Edge cloud-db: validación de hora/min/seg (bloquea 24:00:00Z), diff real en campos protegidos de detailManifest y fold ordenado de operaciones de versión en lotes.',
      'Forecast/Pipeline/PII/FastTrack: cuotas EA multi-año en MM/YYYY y mes textual, prioridad exacta en aliases, "Probabilidad de Cierre" mapeada a % Avance, límites \\b en teléfonos y exclusión estricta de AMOUNT/$ en Fast Track.',
    ],
  },
  {
    version: '2.54.5',
    date: '2026-12-27',
    commit: 'fix-v2.54.5-offline-queue-pii-edge',
    title: 'Corrección P0 de cola offline en Tickets, endurecimiento PII/Edge y ajustes de parsers comerciales',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'P0 Cola Offline Tickets: fusiona save_ticket completo + parches delta y patch + patch sobre el mismo ticketId (evita perder tickets recién creados offline cuando corre el diagnóstico IA).',
      'P1 Edge & PII: validación ISO-8601 estricta para fechas ANCI, paridad completa de campos protegidos de detailManifest con firestore.rules, manejo 503 real y corrección de fugas parciales en RUT/teléfonos chilenos.',
      'P2 Comercial & UI: aliases compartidos Forecast Excel/CSV, fechas DD/MM↔MM/DD sin falsos duplicados EA, exclusiones previas y primera coincidencia en Pipeline, guarda BO multi-fila, cancelación en LoginScreen, safePct en chasis padre CCW y supresión exacta BO/Forecast en Demanda.',
    ],
  },
  {
    version: '2.54.4',
    date: '2026-12-26',
    commit: 'fix-v2.54.4-review-hardening',
    title: 'Endurecimiento integral de Forecast, Pipeline, Edge APIs, Feedback, Login y cumplimiento chileno',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Forecast/Pipeline: escaneo unificado de 8 filas, preservación de cuotas EA multi-año en deduplicación, eliminación de fallbackIdx por columna AH ausente, parseo único en Google Sheets y alertas si falta columna de avance.',
      'Edge & Seguridad: paridad de detailManifest/detailStaging con firestore.rules, comparación profunda canonicalEqual, validación de fechas ANCI, lista blanca de codificaciones en EOXByProductID y mejoras en redacción PII chilena.',
      'Cliente & Finanzas: parches delta en Feedback/cola offline, guarda de doble envío y transición Offline→Online en Login, clamp seguro de descuentos en CCW, exclusión de montos USD en Fast Track y supresión consistente BO/Forecast en Demanda.',
    ],
  },
  {
    version: '2.54.3',
    date: '2026-12-26',
    commit: 'fix-v2.54.3-forecast-dedup-and-filter',
    title: 'Corrección crítica de deduplicación y filtros en Forecast Comercial (Fast Track, Deal/SO/PO compartidos)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Evita fusionar compras distintas que comparten PP-Fast-*, Aging, Standard, Solicitar o referencias genéricas en Forecast Comercial.',
      'Respeta siempre el Número de Venta (NV) y la OC real como discriminadores en los 5 vectores (mantiene separadas órdenes divididas como ITQ/TECNOVOA/DEIRA y cuotas EA multi-año).',
      'Añade trim() en filtros de PM, Bodega, Grupo de Ventas, Crédito y AM; corrige junto con v2.54.2 la pérdida de filas y los montos corruptos al re-importar el Excel.',
    ],
  },
  {
    version: '2.54.2',
    date: '2026-12-26',
    commit: 'feat-v2.54.2-wrong-sheet-detection',
    title: 'Detección automática de planilla equivocada entre Pipeline Comercial y Forecast Comercial',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Detección cruzada de encabezados Pipeline vs. Forecast (Excel, CSV, TSV y Google Sheets) mediante aviso ámbar claro con botón directo para cambiar al módulo correcto.',
      'Pipeline ya no usa el índice posicional 10 como fallback de % de avance (evitando el error engañoso "el porcentaje de avance debe estar entre 0 y 100" al subir un archivo Forecast) y exige encabezados válidos.',
      'Forecast ahora ignora celdas vacías, normaliza tildes/typos y evita que "Fecha de Levantamiento" coincida por subcadena con "AM", mostrando errores en línea dentro del modal.',
    ],
  },
  {
    version: '2.54.1',
    date: '2026-12-26',
    commit: 'fix-v2.54.1-review-fixes',
    title: 'Correcciones de revisión sobre v2.54.0 (Feedback delta, Passkeys, Turnstile, EoX, DSV y Demanda)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Feedback & Cloud DB: parches delta en respuestas no-admin y diagnóstico IA, tolerancia a claves sin cambios en app_feedback_tickets, preservación server-side de plazos ANCI y control específico al activar detailStaging.',
      'Auth & Proxies: step-up de contraseña en registro Passkey desde UI, espera de política de seguridad en login con autocompletado/Enter, re-inyección de script en reintento Turnstile, soporte EoX v5 para SKUs con "=" (%3D) e instrucción de cable CL corregida.',
      'DSV, Demanda, IA & UI: offset de rango y porcentaje literal en parser DSV, filtrado temporal y deals parciales en Demanda, regex PII sin falsos positivos en Deal IDs/SKUs, cap 22.65% en CON-* hijos, columnas excluidas en Fast Track y borrado BO restringido a Admin.',
    ],
  },
  {
    version: '2.54.0',
    date: '2026-12-26',
    commit: 'fix-v2.54.0-audit-remediation-all-streams',
    title: 'Remediación integral de auditoría v2.53.3 (Seguridad, Cloud DB, Finanzas, IA, Demanda y Desktop)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Seguridad Edge & Cloud DB: retención legal/tributaria exclusiva de Admin en create/update de Estimates, anti-spoofing y restricción de campos en app_feedback_tickets, alcance global estricto en partner_custom_params, conservación de plazos ANCI al editar incidentes, OTP de uso único en partner-quote, step-up de contraseña para Passkeys en Chile y endurecimiento de firestore.rules.',
      'Política de seguridad & Auth resiliente: readServiceRecordDetailed/readSecurityPolicyStrict fail-closed (503), rate-limit unavailable diferenciado de 429, validación de hostname Turnstile y reinicio automático del token tras 401/403, consumo diferido de proof 2FA tras validar credenciales y puentes nativos Desktop para revoke_all, política de seguridad e incidentes ANCI.',
      'Fast Track, Preventa IA & Demanda: eliminado auto-seeding de descuentos hardcodeados en BD vacía, parser Fast Track estricto (<100%), cap 22.65% a CON-SNT-* y respeto a descuento explícito 0%, redacción PII chilena ampliada y minimización IA preservando "sin/no" y plazos, reglas de cables de energía CL y deduplicación/winsorización uniforme en Demanda & Stock E1.',
      'Finanzas, Excel, DSV, CCW-R & Storage: corregida regresión v2.51.0 de useEstimatesMirror (no descarta cotizaciones ajenas del espejo Admin), prefijos bo:/bo_order: en Tracking BO, borrados cloud confirmados antes de eliminar caché local, cantidad multiplicada en estimado DSV, fechas US MDY en CCW-R, precisión de descuento y snapshot de parámetros previos.',
    ],
  },
  {
    version: '2.53.3',
    date: '2026-12-26',
    commit: 'fix-v2.53.3-turnstile-autostart-and-ci-green',
    title: 'Auto-arranque anti-bot tras carga y CI de seguridad 100% verde',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'LoginScreen inicia la verificación invisible y su spinner apenas termina de cargar y validar que está activa, evitando esperas con credenciales autocompletadas.',
      'Overrides seguros (image-size 2.4.0, unzipper 0.12.5, uuid 11.1.1): npm audit --omit=dev --audit-level=high con 0 vulnerabilidades.',
      'GitHub Actions actualizado a actions/checkout@v7 y actions/setup-node@v7 (Node 24 nativo, sin advertencias).',
    ],
  },
  {
    version: '2.53.2',
    date: '2026-12-26',
    commit: 'fix-v2.53.2-turnstile-loader-and-release',
    title: 'Icono de carga anti-bot restaurado y despliegue a develop / main',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Restaurado el indicador visual de carga (Loader2 + "Cargando verificación de seguridad...") en su posición original hasta completar la validación invisible.',
      'Conserva la carga diferida de 0 KB al abrir Login y el modo invisible activo en Cloudflare.',
      'Promoción completa a develop, main y Cloudflare Pages (v2.51.0–v2.53.2).',
    ],
  },
  {
    version: '2.53.1',
    date: '2026-12-26',
    commit: 'perf-v2.53.1-lazy-invisible-turnstile',
    title: 'Login más rápido: Anti-bot Invisible y Carga Bajo Demanda (0 KB al abrir)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Widget remoto cambiado en vivo a modo invisible (sin rotación de secretos ni caja visual).',
      'Eliminada la descarga eager al abrir Login: 0 KB de scripts anti-bot hasta que el usuario toca el formulario.',
      'Carga diferida con ?render=explicit y appearance: interaction-only en onFocusCapture/onPointerDown (compatible con autocompletado y Passkeys).',
    ],
  },
  {
    version: '2.53.0',
    date: '2026-12-26',
    commit: 'feat-v2.53.0-security-policy-1click-2fa-cl',
    title: 'Control 1-Clic de 2FA Global / Anti-bot y Fix 2FA Admin en Chile',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Corrige el bloqueo 2FA para cuentas administradoras dentro de Chile (CL • Santiago) y elimina el mensaje erróneo de conexión fuera de Chile.',
      'Nuevo panel Seguridad de Acceso (1 Clic) exclusivo para Admin: switches inmediatos de 2FA Global, 2FA Admin en Chile, 2FA fuera de Chile y verificación anti-bot.',
      'Política persistida en servidor (system_security_policy/default + caché KV) y cada cambio queda registrado en la bitácora inmutable MPD.',
      'LoginScreen oculta y omite el desafío anti-bot automáticamente cuando el Admin lo desactiva, sin exponer el estado de 2FA antes de iniciar sesión.',
    ],
  },
  {
    version: '2.52.0',
    date: '2026-12-25',
    commit: 'feat-v2.52.0-mobile-security-anci',
    title: 'Mejoras Móviles, PWA Segura y Cumplimiento ANCI / Ley N° 21.719',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Reporte temprano de incidentes ANCI (extravío de móvil, phishing, acceso indebido) para todo usuario autenticado con plazos 3h/72h/15d.',
      'Cierre global de sesiones en todos los dispositivos (revoke_all con rotación sessionEpoch), borrado local de equipo y cortina de privacidad en segundo plano.',
      'Cache-Control: no-store, Service Worker seguro (PURGE_CACHES, sin recargas forzadas ni cacheo de tokens), iconos PNG iOS/Android y limpieza de ?quote_share=.',
      'Optimización móvil integral: cabecera compacta, dvh/safe-areas, prevención zoom iOS, Kanban con snap, Portal Partner en tarjetas y reemplazo de window.prompt.',
      'Bloqueo tras 5 intentos offline fallidos, timer 2FA real de reloj, reclasificación protegida en Modo Cliente y sanitización completa de exportaciones ARCOP+.',
    ],
  },
  {
    version: '2.51.1',
    date: '2026-12-25',
    commit: 'feat-v2.51.1-chile-governance-compliance',
    title: 'Cumplimiento Normativo Chile (FES, Retención 6 Años, ARCOP+, ANCI y MPD)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Aviso de Privacidad visible en Login, Configuración y Portal Partner (Ley 19.628, 21.719/21.855, 21.663, 21.459, 21.595, 19.799 y Código Tributario).',
      'Comprobante FES Ley N° 19.799 con huella SHA-256 de precios/líneas/moneda, IP, User-Agent, hash OTP y retención automática de 6 años.',
      'Bloqueo de borrado legalHold/retentionUntil en Cloud DB y firestore.rules más colecciones de auditoría append-only.',
      'Panel administrativo ampliado con SLA ARCOP+ (30/60d), hitos ANCI (3h/72h/15d), exportador JSON de portabilidad, validador de usuarios activos y visor de auditoría MPD.',
      'Filtro explícito de RUT chileno, correos y teléfonos antes de enviar texto técnico a IA externa; integración completa de v2.50.5–v2.50.7.',
    ],
  },
  {
    version: '2.51.0',
    date: '2026-12-25',
    commit: 'feat-v2.51.0-governance',
    title: 'Gobernanza de datos comerciales y privacidad',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Acceso Cloud por responsable y lectores autorizados con configuración administrativa por registro.',
      'Verificación de destinatarios y revocación de enlaces del Portal Partner.',
      'Texto técnico minimizado para los modelos aprobados, bitácora de operaciones y exportación de respaldos cifrados.',
      'Aislamiento de caché y evidencia del alcance de la compra parcial DSV.',
    ],
  },
  {
    version: '2.50.7',
    date: '2026-12-25',
    commit: 'feat-v2.50.7-demand-dual-metrics-echarts-trends',
    title: 'Doble Medición Anti-Inflación y Tendencias ECharts en Demanda & Stock E1',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Nueva pestaña Solo Cotizaciones (Pulso de Mercado) con deduplicación partner+deal, mediana P50, N_eff (1/HHI) y score sin sesgo por mega-cotizaciones.',
      'Winsorización por familia tanto en ventas reales como en cotizaciones, compuerta >=3 deals / >=2 partners / N_eff >=2.0 para Bodega E1 y velocidad mensual con selector 90d/180d/12m/Todo.',
      'Mediana de precio unitario priorizando Estimates sobre BO/Forecast para proteger filtros Back-to-Back (-CFG/Core).',
      'Panel interactivo Apache ECharts (chunk diferido): Tendencia Mensual por SKU/Global, Matriz de Cuadrantes (N_eff vs Hit Rate) y Auditoría de Inflación Top 10.',
      'Widget Dashboard y Excel de propuesta de stock enriquecidos con Acotado vs Bruto, Partners, N_eff y flecha de tendencia.',
    ],
  },
  {
    version: '2.50.6',
    date: '2026-12-25',
    commit: 'fix-v2.50.6-2fa-modal-admin-unlock-fallback',
    title: 'Contingencia 2FA Accesible ante Falla de Despacho de Correo',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Apertura garantizada del modal 2FA en Web, Desktop y Vinculación Cloud cuando falla el envío inicial del código OTP, evitando bloqueos sin salida.',
      'Despliegue automático de la sección de Desbloqueo por Administrador (Notificar a mskill, Reenviar inmediato y Código Maestro) con detalle del error en pantalla.',
      'Sanitización defensiva de credenciales de envío de correo en el servidor.',
    ],
  },
  {
    version: '2.50.5',
    date: '2026-12-24',
    commit: 'fix-v2.50.5-2fa-email-sender-and-login-error-guard',
    title: 'Remitente Configurable 2FA y Control de Errores en Login Web',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Resolución unificada de remitente para correos 2FA y recordatorios con soporte de dirección personalizada y dominio corporativo.',
      'Detección y reporte claro en servidor cuando el dominio remitente aún no está verificado para envíos a destinatarios externos.',
      'Actualización del correo de contingencia administrativa por defecto a mauricio.skill@mayor.cl.',
      'Validación en LoginScreen Web para mostrar el error real si falla el despacho OTP en vez de abrir el modal 2FA.',
    ],
  },
  {
    version: '2.50.4',
    date: '2026-12-24',
    commit: 'fix-v2.50.4-cloud-authorization',
    title: 'Permisos Cloud y verificación de integraciones',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Validación de permisos en cabeceras, versiones y bloques de cotizaciones.',
      'Revocación de sesiones, uso único de desafíos y protección de credenciales.',
      'Verificación del destinatario en Portal Partner y operaciones autorizadas en integraciones.',
      'Validación de manifiestos Desktop y separación por usuario de los cambios offline.',
    ],
  },
  {
    version: '2.50.3',
    date: '2026-12-23',
    commit: 'fix-v2.50.3-cloud-session-link-modal-health-offline-transition',
    title: 'Vinculación In-Place de Sesión Cloud en Salud y Transición Offline → Online',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Botón Directo en Salud del Sistema (HealthDashboardView.tsx, CloudSessionLinkModal.tsx): Permite vincular o renovar la sesión en la nube en 1 clic (con contraseña o Passkey y 2FA si aplica) cuando el módulo reporta "Sesión en la nube no vinculada aún", re-evaluando las 4 colecciones al instante.',
      'Transición Limpia Offline → Online (OfflineSyncModal.tsx, App.tsx): Al salir de Modo Offline tras haber iniciado sesión localmente, solicita la vinculación Cloud antes de subir la cola offline o cambiar a Online, evitando falsos estados degradados.',
    ],
  },
  {
    version: '2.50.2',
    date: '2026-12-23',
    commit: 'fix-v2.50.2-device-offline-auth-login',
    title: 'Ingreso en Modo Offline Habilitado por Dispositivo (PBKDF2-SHA256)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Login Funcional en Modo Offline (offlineDeviceAuth.ts, LoginScreen.tsx): Tras validar al menos un ingreso Online en el navegador/PC, se enrola un verificador local PBKDF2-SHA256 aislado en IndexedDB (30 días de vigencia) que permite iniciar sesión en Modo Offline sin conexión a la nube.',
      'Guía Clara en Primer Uso Offline: Si el computador aún no registra un ingreso Online previo para ese usuario, informa de forma explícita cómo habilitarlo con el primer login Online.',
    ],
  },
  {
    version: '2.50.1',
    date: '2026-12-23',
    commit: 'fix-v2.50.1-offline-toggle-react-compiler-reactivity',
    title: 'Reactividad Instantánea Online ↔ Modo Offline (Sin Recargar Página)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Cambio Inmediato sin F5 (offlineModeManager.ts, localPlatformConfig.ts): Corregido bug de memoización estática generado por React Compiler cuando useOfflineMode() y useLocalPlatformConfig() descartaban el retorno de useSyncExternalStore(); el botón ONLINE ↔ MODO OFFLINE ahora cambia al instante tanto en el Login como en la barra superior.',
      'Sincronización Segura de Sesión Pre-Auth (LoginScreen.tsx): Limpieza automática de desafío de seguridad al pasar a Modo Offline para evitar tokens caducados al reconectar a Online.',
    ],
  },
  {
    version: '2.50.0',
    date: '2026-12-23',
    commit: 'feat-v2.50.0-partner-xcl-credit-semaphore-and-groups',
    title: 'Maestro XCL Intcomex: Semáforo de Crédito/Prepago & Grupos Relacionados',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Maestro Oficial de 67 Partners XCL (partnerMasterCatalog.ts, usePartnerDatabase.ts): Base deduplicada con límites de crédito en CLP, términos crediticios (N60/P60N3/XCASH/XP30), ciudad, KAM, Inside Sales y aliases comerciales.',
      'Semáforo de Crédito y Prepago en Vivo (PartnerCreditAndGroupBanner.tsx): Alerta en Cotizador CCW, Tracking Back Order y DSV cuando la operación excede el cupo CLP, consume >=80% o corresponde a cuentas Contado / Solo Debe (con ocultamiento automático en Modo Cliente).',
      'Selector de Grupos Relacionados y Sucursales en 1 Clic (App.tsx, BoRequestModal.tsx, DsvModal.tsx): Navegación rápida entre sociedades hermanas y sucursales regionales (OPCIONES, SICOT, SINATEX, SUMATEC, TODOCLICK, ARTEC, COMP INTEGRAL, ALCA) con alternativas con cupo disponible.',
    ],
  },
  {
    version: '2.49.2',
    date: '2026-12-23',
    commit: 'security-v2.49.2-hide-infra-legends-login-and-frontend',
    title: 'Blindaje de Seguridad UI: Eliminación de Leyendas de Infraestructura',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Login y Autenticación sin Exposición: Removidas referencias a proveedores, endpoints, dominios y nombres de variables secretas desde LoginScreen, TurnstileWidget y respuestas de sesión/2FA/Passkeys.',
      'Auditoría y Limpieza Total del Frontend: Reemplazadas todas las leyendas y tooltips visibles que mencionaban motores de base de datos, CDN o algoritmos criptográficos en Dashboard, Historial, Configuración, Modales de Descarga/Sync y Módulos Comerciales.',
    ],
  },
  {
    version: '2.49.1',
    date: '2026-12-20',
    commit: 'fix-v2.49.1-dsv-ids-commercial-qa',
    title: 'Historial DSV y consistencia de compras parciales',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'DSV mantiene los datos del BOM activo, separa compras parciales por OC y respeta las eliminaciones durante la sincronización.',
      'Tracking BO conserva el alcance de las compras confirmadas y presenta por separado el estado de Cisco y el último hito logístico.',
      'Se corrigió la jerarquía de Estimates recibidos por Cisco API y el reemplazo de identificadores pendientes en Forecast.',
      'Pipeline muestra oportunidades con probabilidad 0% o decimal y respeta el formato de las celdas Excel.',
    ],
  },
  {
    version: '2.49.0',
    date: '2026-12-20',
    commit: 'feat-v2.49.0-partial-dsv-commercial-qa',
    title: 'Compras parciales DSV y correcciones comerciales',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'DSV permite excluir y restaurar líneas de una compra parcial y conserva el descuento de las filas incluidas.',
      'Goal Seek conserva los parámetros por línea cuando ya se alcanzó el total.',
      'Tracking BO mantiene la SO pendiente hasta su confirmación. Demanda contabiliza solo las líneas vendidas.',
      'El informe de Demanda usa el detalle de la versión vigente y permite reintentar la carga.',
      'El portal requiere la propuesta completa y los importadores reconocen el calendario del libro Excel.',
    ],
  },
  {
    version: '2.48.0',
    date: '2026-12-19',
    commit: 'fix-v2.48.0-demand-intelligence-real-estimates-stock',
    title: 'Reparación Integral de Inteligencia de Demanda & Stock Bodega E1',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Análisis Real de Estimates: Hidratación automática de IndexedDB, bóveda de versiones y bloques Firestore (detailManifest) cuando los documentos raíz tienen items vacíos, además de preservar ítems en getCloudEstimates.',
      'Cero Equipos Inventados: Eliminado el fallback falso de Forecast/BO que inyectaba SKUs fijos (C1000, C9200L, C9300, MS130, CW9164I) con 2 unidades; reemplazado por extractor real de SKUs y cantidades.',
      'Clasificación & Reglas Bodega E1 Reales: Los switches Catalyst con "Network Advantage/DNA Essentials" ya no caen en Licencias; modelos EOL/Legacy, Core/Data Center (N9K/C9500) y SKUs con 0 ventas confirmadas no se recomiendan como stock especulativo E1.'
    ]
  },
  {
    version: '2.47.0',
    date: '2026-12-19',
    commit: 'fix-v2.47.0-audit-bugs-5-to-58-full-hardening',
    title: 'Resolución Integral de Auditoría (#5–#58): Motor Financiero, Sync/Storage, Preventa IA, Edge, Desktop y Privacidad',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Motor Financiero, ExcelJS, DSV & CCW-R: Lectura segura de Qty con fórmulas, precios promo Fast Track en re-importados/$0, clasificación física de switches con Warranty, sanitización de cabeceras Excel, precisión sub-centavo CCW-R y eliminación de colisiones DSV.',
      'Cloud Sync, edgeFirestoreClient & Storage: repairStorageCache asíncrona, cierre real de listeners de presencia, ownership estricto en detailStaging, paginación startAfter con campos anidados y protección de caché Desktop offline.',
      'Preventa IA, Forecast & BO/BI: Bloqueo de semillas demo Forecast en Firestore, prevención de registros zombie en BO/Deals/Feedback, mapeo exacto FedEx/Cisco API, auto-sync Fast Track expirado, métricas unificadas Preventa IA y deduplicación Demand Intelligence.',
      'Edge, Desktop Python, UI Privacidad & SW: Revocación Python en 2FA/logout con hot-update, fin de bucle auto-update --onefile, soporte Tauri macOS/Linux, ocultamiento de márgenes/local_only en Dashboard y endurecimiento de cloud-db.ts/firestoreRest.ts.'
    ]
  },
  {
    version: '2.46.7',
    date: '2026-12-18',
    commit: 'fix-v2.46.7-api-excel-commercial-qa',
    title: 'Paridad API–Excel y correcciones comerciales',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'La API y Excel concilian los contratos mensuales y prepagados con las mismas reglas.',
      'Forecast conserva los IDs y guarda tanto altas como cambios de Google Sheets, CSV y TSV.',
      'Tracking BO guarda una entrada por bloque de la cotización y conserva su orden de compra.',
      'CCW-R guarda su historial desde ambos puntos de entrada.',
      'Price Protection respeta el calendario chileno y las tasas de cambio tienen un tiempo máximo de espera.',
    ],
  },
  {
    version: '2.46.6',
    date: '2026-12-18',
    commit: 'fix-v2.46.6-commercial-qa-and-digital-lead-times',
    title: 'Correcciones comerciales y plazo de entrega digital',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Desktop guarda la identidad y las revisiones de cada cotización y muestra los fallos de guardado.',
      'Tracking BO calcula la ganancia con el costo de las líneas incluidas. Inteligencia de Demanda respeta los ceros y requiere una SO de Cisco para contabilizar la venta.',
      'Pipeline y Forecast muestran las subidas confirmadas y los pendientes. La cola offline exige almacenamiento persistente.',
      'Pipeline conserva los porcentajes decimales. CCW-R valida fechas y el historial indica cuándo muestra datos locales.',
      'El tránsito se aplica por línea física. Las licencias y servicios muestran entrega digital también en cotizaciones mixtas.',
    ],
  },
  {
    version: '2.46.5',
    date: '2026-12-18',
    commit: 'fix-v2.46.5-chromium-compressionstream-deadlock-excel-export',
    title: 'Fix Definitivo Bloqueo al Descargar Estimates de 15+ Líneas (Deadlock CompressionStream en Chromium)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Exportación Excel Instantánea para Cualquier Tamaño de BOM (src/core/excelEngine.ts): Corregido deadlock por backpressure en CompressionStream/DecompressionStream dentro de encodeSysMetadataPayload y decodeSysMetadataPayload al iniciar la lectura de readable en paralelo con writer.write/close mediante Promise.all.'
    ]
  },
  {
    version: '2.46.4',
    date: '2026-12-18',
    commit: 'fix-v2.46.4-excel-worker-handshake-fallback-sw-html-guard',
    title: 'Fix Bloqueo "Exportando y Guardando...": Handshake 4s en Excel Worker & Protección Caché SW',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Excel Web Worker Sin Bloqueos (excelWorker.ts, excelWorkerClient.ts, DownloadModal.tsx): Handshake ping() de 4s con fallback automático instantáneo al hilo principal ante fallos de carga/MIME/clonado, timeout reducido de 45s a 15s, eliminación de referencia duplicada workbookBuffer en Comlink.transfer y validación de rawWorkbookBuffer.byteLength > 0.',
      'Protección Service Worker (public/sw.js): Impide cachear respuestas text/html (SPA fallback) bajo rutas /assets/*.js/.css/.wasm tras un nuevo despliegue.'
    ]
  },
  {
    version: '2.46.3',
    date: '2026-12-18',
    commit: 'fix-v2.46.3-persistence-history-and-qa',
    title: 'Correcciones de persistencia, historial y CCW-R',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'SQLite confirma las escrituras y recupera la última revisión en cada pestaña.',
      'La cola offline conserva y sincroniza en orden todas las versiones de la cotización.',
      'El historial conserva su continuidad aunque existan páginas sin registros visibles.',
      'La restauración informa los resultados locales de Fast Track.',
      'CCW-R deja los meses nuevos por definir e Inteligencia de Demanda respeta las cantidades y ventas en cero.',
      'QA ejecuta todas las verificaciones asíncronas y compara archivos de escritorio de forma compatible con Windows.',
    ],
  },
  {
    version: '2.46.2',
    date: '2026-12-17',
    commit: 'fix-v2.46.2-pm-download-speed-and-user-dedup',
    title: 'Descarga Rápida sin Bloqueos para Cuentas PM & Limpieza de Usuarios Duplicados RBAC',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Velocidad de Descarga y Sincronización PM (firestoreService.ts, DownloadModal.tsx, cloud-db.ts): Consulta paginada rápida en getCloudEstimates para todos los roles BFF (fin de 3 mega-queries de 1500 docs), fast-path v0_RAW inmutable, eliminación del bucle legacy de 25+ peticiones en errores 403/401 y subida a la nube no bloqueante tras descargar el Excel.',
      'Deduplicación y Purga Segura de Usuarios RBAC (firestoreService.ts, UserManagementView.tsx, cloud-db.ts): getCloudUsers unifica cuentas repetidas priorizando el documento canónico users/{username} y habilita al administrador un botón de 1 clic para purgar documentos duplicados no-canónicos en Firestore.'
    ]
  },
  {
    version: '2.46.1',
    date: '2026-12-16',
    commit: 'fix-v2.46.1-zero-kv-writes-ratelimit-smart-polling',
    title: 'Protección Cuota Gratuita Workers KV: 0 Escrituras en Cloud DB & Polling Inteligente',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Rate Limit Sin Consumo de Escrituras KV (functions/lib/edgeAuth.ts, cloud-db.ts, session-auth.ts, send-2fa-otp.ts, passkey-auth.ts): checkEdgeRateLimit usa por defecto Cloudflare Cache API + memoria sin escrituras a KV en /api/cloud-db y tráfico frecuente, dejando KV solo para guardias críticas de autenticación ({ useKv: true }).',
      'Reducción de Polling en Pestañas (edgeFirestoreClient.ts): partners_xcl pasa a refresco de 10 minutos, presence a 15 segundos y suspensión automática cuando la pestaña está oculta (visibilityState === hidden).'
    ]
  },
  {
    version: '2.46.0',
    date: '2026-12-16',
    commit: 'feat-v2.46.0-edge-cloud-db-bff-remove-client-firebase-sdk',
    title: 'Etapa 1 BFF Edge Cloud DB: Fin de "Sesión Firebase Auth Pendiente", -586 KB del Bundle & Multi-Pestaña Sincronizada',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'API Única Cloudflare Pages BFF (functions/api/cloud-db.ts, functions/lib/firestoreRest.ts, functions/api/session-auth.ts): Todo el acceso nube pasa por /api/cloud-db autenticado con sesión Edge única y Service Account en servidor, con RBAC, redacción password_hash, protección v0_RAW/v0 y transacciones ACID.',
      'Cliente Zero-Firebase SDK (edgeFirestoreClient.ts, firebaseConfig.ts, firestoreService.ts, firestoreEstimateBlocks.ts y 13 servicios): Eliminación total de firebase/app, firebase/firestore y firebase/auth del cliente (-586 KB vendor-firebase) + puente nativo edge_cloud_db en desktop_window.py.',
      'Salud & Cierre Multi-Pestaña (healthService.ts, edgeSessionService.ts, store.tsx): Sondeo unificado health_probe en servidor sin bloqueos falsos por tokens de 1h y sincronización instantánea de logout entre pestañas vía BroadcastChannel.'
    ]
  },
  {
    version: '2.45.0',
    date: '2026-12-16',
    commit: 'feat-v2.45.0-full-5-domain-hardening-saas-storage-rbac-downloads',
    title: 'Endurecimiento Integral 5 Dominios: Auth/Tauri, Precios SaaS, Almacenamiento/Cola Offline, Goal Seek & RBAC',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Auth, Desktop & Tauri v2 (LoginScreen, autoUpdateManager, AutoUpdateBanner, store, desktop_window.py): Validación fail-closed de 2FA internacional en login online, verificación remota de versión en Tauri v2, ejecución de update pre-logout y permisos standard/preventa para actualizaciones.',
      'Precios SaaS Virtuales, Preventa IA & CCW-R (catalogRules, goldenTemplates, ccwExcelGenerator, aiBomExtractor, ConfiguriatorView, ccwrPricingEngine, dsvEngine, excelEngine): Eliminado doble cobro GPL en contenedores A-FLEX-3/UMB-SIG-ESS/DUO-MFA/AC-PLS-P-3Y-S, esquema aiSubItems completo, hidratación de appliedRule/FastTrack y Goal Seek CCW-R multi-escala.',
      'Storage, Cola Offline & Reglas Firestore (modernStorageEngine, pipelineStorage, forecastStorage, offlineSyncQueue, sqliteStorageEngine, indexedDbCollectionStore, feedbackService, firestore.rules): Reintento parcial solo de registros fallidos, sqliteVacuum fuera de savepoints, aislamiento por proyecto IDB v3 y borrado seguro de tickets.',
      'Privacidad Móvil, Guardrails & RBAC/Descargas (MobileEstimateCardList, DownloadModal, FastTrackAdminModal, SharedSkuManagerModal, DsvPartnerUploader, DealReminder*, UploadView, CcwrQuoteView, DemandIntelligenceView, DsvModal, DsvView, BoRequestModal): Ocultamiento de costos en Modo Cliente móvil, guardrail por línea, bloqueo RBAC en modales y descargas seguras vía saveDesktopBinaryFile / downloadBlobSafe.'
    ]
  },
  {
    version: '2.44.2',
    date: '2026-12-16',
    commit: 'fix-v2.44.2-dashboard-mirror-calc-placement-p0-desktop-ft',
    title: 'Estabilidad Dashboard Estimates Procesados, Calculadora solo junto a Quick Ingest & Corrección 5 Bugs P0',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Estabilidad Espejo Dashboard (DashboardView.tsx, useEstimatesMirror.ts, firestoreService.ts, databaseBackupManager.ts): Hidratación IDB previa en getCloudEstimates/loadEstimateVersionDetail, coalescencia + cooldown 15s, guardia hasCompleteEstimateDetail antes de cachear, fin de bucles en pendingReconciliation y exclusión de registros fantasma 0-items/$0 vía isValidProcessedEstimateRecord().',
      'Calculadora Rápida Única junto a Quick Ingest (Navbar.tsx, Sidebar.tsx, DashboardView.tsx, MobileMenuDrawer.tsx, App.tsx): Retirada de menú lateral, Dashboard, drawer móvil y pantalla inicial del Cotizador, dejando el acceso principal únicamente al lado de Quick Ingest.',
      'Parches P0 Críticos (desktop_window.py, excelEngine.ts, catalogRules.ts, aiBomExtractor.ts): Import threading + APP_VERSION en Desktop .exe, guardia healedSandia en Prepaid no periódico, lectura batchItems en checkSkusInFastTrackDbBatch() y soporte Edge AI Proxy en Desktop/Tauri.'
    ]
  },
  {
    version: '2.44.1',
    date: '2026-12-16',
    commit: 'fix-v2.44.1-pure-licensing-leadtime-max-5-days',
    title: 'Lead Time Máx. 5 Días en BOMs 100% Licencias (Sin Hardware)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Regla de Despacho Digital (calculations.ts, excelEngine.ts, storePersistence.ts, QuickCalculator.tsx): En cotizaciones integradas únicamente por licencias/intangibles sin hardware físico en el BOM (isPureLicensingQuote === true), cualquier plazo > 2 días o semanal ("4 semanas a pedido", etc.) se acota a "Hasta 5 días (Digital)".',
      'Preservación en BOMs Mixtos & Reversibilidad: Cuando existe al menos un hardware físico (o se cambia una regla a equipo/arancel), los plazos semanales normales se mantienen intactos y reversibles desde originalLeadTimeDays.'
    ]
  },
  {
    version: '2.44.0',
    date: '2026-12-16',
    commit: 'feat-v2.44.0-boot-worker-splitting-zustand-sync-cooldowns',
    title: 'Boot Ligero sin Firebase, Split Dinámico en excelWorker, Zustand 5, Cooldowns Cloud & Fixes Desktop/Offline',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Arranque Web & PWA Ultra-Ligero (LoginScreen.tsx, store.tsx, prepare_deploy.js): Diferidos firestoreService, firebaseConfig, partnerParamsService, fastTrackAuditor y miningFastTrackDetector a cargas dinámicas; excluido vendor-firebase del precaché inicial del Service Worker.',
      'Code-Splitting Dentro del Web Worker & Limpieza (excelWorker.ts, package.json, vite.config.ts): Imports dinámicos bajo demanda para ExcelJS/SheetJS/PDF-lib/DSV/CCW-R en excelWorker y eliminación de @google/genai (22 paquetes sin uso).',
      'Zustand 5, Dedup In-Flight & Fixes P1/P2 (HealthDashboardView, DemandIntelligenceView, boTrackingService, pipelineStorage, forecastStorage, boSkuCatalogService, feedbackService, auth_manager.py, desktop_window.py): Migración de 5 consumidores a useCurrentUserSession, coalescencia de consultas Cloud con TTL 30s, preservación de tickets offline, PBKDF2 100k estándar en Desktop y unificación _forward_edge_request.'
    ]
  },
  {
    version: '2.43.1',
    date: '2026-12-16',
    commit: 'fix-v2.43.1-blocks-v2-tauri-csrf-desktop-login-edge-bridges',
    title: 'Parche Crítico P0/P1: Versiones v2+ en detail_blocks, Tauri v2 CSRF POST, Login Desktop/Tauri & Puentes Edge .exe',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Firestore detail_blocks v2+ (firestoreService.ts, store.tsx): Seguimiento de loadedCloudRevisionRef y canAutoAdvanceExisting para permitir subir nuevas versiones v2/v3 sobre cotizaciones con detailManifest sin falso bloqueo de concurrencia.',
      'CSRF Tauri v2 & Login Desktop/Tauri (edgeCors.ts, session-auth.ts, edgeSessionService.ts, LoginScreen.tsx): Priorización de Origin autorizado en verifyEdgeCsrfOrigin para permitir POST desde tauri.localhost, más códigos DESKTOP_SECRET_REQUIRED / TURNSTILE_REQUIRED sin bloquear sesiones locales validadas en Desktop/.exe.',
      'Puentes PyWebView Edge Desktop (desktop_window.py, DownloadModal.tsx, PartnerQuotePortalView.tsx, aiBomExtractor.ts, aiFeedbackAdvisor.ts, estimateAuditAdapter.ts): Nuevos métodos edge_partner_quote, edge_ai_proxy y edge_mining_audit para Portal Partner, Preventa IA Proxy y Auditoría Minera en .exe.'
    ]
  },
  {
    version: '2.43.0',
    date: '2026-12-16',
    commit: 'feat-v2.43.0-bloques-14-15-16-security-perf-react19-wcag',
    title: 'Bloques 14, 15 & 16: Integridad Cloud/Desktop/Edge, Boot Ultra-Ligero sin Preload Firebase, Virtualización & React 19.3 + WCAG',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bloque 14 (Bugs P0/P1/P2, Seguridad & Desktop/Tauri): Protección anti-IDOR 403 en Passkeys, DESKTOP_BRIDGE_SECRET estricto, detail_blocks por defecto sin lecturas redundantes, guardias canWrite/isLocalOnly y CSP/DLLs PyInstaller limpios.',
      'Bloque 15 (Rendimiento & Boot): Exclusión de vendor-firebase en modulePreload, lazy-loading de componentes de arranque, cero doble parseo SheetJS (skipTypeCheck), virtualización de ExcelSheetPreview y estimación dinámica de altura en InteractiveTable.',
      'Bloque 16 (React 19.3, Zustand, Edge & WCAG): useEffectEvent en hooks/modales/ECharts, resize rAF en gráficos BI, selector useCurrentUserSession en Zustand, buffers sin GC en PBKDF2 Edge, AbortSignal.timeout() en Workers y semántica WCAG + arranque Desktop diferido.'
    ]
  },
  {
    version: '2.42.1',
    date: '2026-12-15',
    commit: 'feat-v2.42.1-quick-calc-standalone-shortcuts',
    title: 'Acceso Directo Universal a Calculadora Rápida (Sin Necesidad de Cargar Estimate)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Vista Standalone Calculadora Rápida (store.tsx, App.tsx): Nueva ruta quick_calc en VALID_NAV_VIEWS lista para simular SKUs, internación, arancel y margen ROS de inmediato sin cargar un archivo Excel.',
      'Accesos en 1 Clic (Sidebar.tsx, Navbar.tsx, DashboardView.tsx, CommandPaletteModal.tsx, MobileMenuDrawer.tsx): Incorporado botón directo en barra lateral, barra superior (Calc. Rápida), Dashboard, pantalla inicial del Cotizador CCW, menú móvil y buscador global Ctrl+K (protegida en Modo Cliente).'
    ]
  },
  {
    version: '2.42.0',
    date: '2026-12-15',
    commit: 'feat-v2.42.0-bloques-11-12-13-boot-workers-wal-passkeys-react-compiler',
    title: 'Bloques 11, 12 & 13: Arranque Ligero sin ExcelJS, Web Workers CCW/PDF/DSV, SQLite Savepoint, Passkeys Discoverables & React Compiler 0 Warnings',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bloque 11 (Arranque, Storage, Firestore & Edge): Extracción de dsvSkuClassifier sin ExcelJS/SheetJS, carga diferida de CommandPalette/badges, SAVEPOINT SQLite seguro tras persistSqliteToDisk, locks offline, soporte Goal Seek custom_lines, x-goog-api-key + SSE en ai-proxy y SKIP_WAITING controlado en Service Worker.',
      'Bloque 12 (Rendimiento & Batching): Offloading de exportación Excel/ERP/PDF/DSV/CCW-R a Web Workers, checkSkusInFastTrackDbBatch, writeBatch en BO/Deals/SharedSKU, paginación de 50 filas en vistas densas, Intl.NumberFormat cacheado y executemany() en db_manager.py.',
      'Bloque 13 (Passkeys, Tauri v2 & React Compiler): Passkeys discoverables con índice inverso KV, enrutamiento resolveEdgeApiUrl y capabilities en Tauri v2, build paralelo Web/Portable y reglas React Compiler (refs, purity, immutability, memoization) activas con 0 warnings.'
    ]
  },
  {
    version: '2.41.0',
    date: '2026-12-15',
    commit: 'feat-v2.41.0-bloques-8-9-10-bugs-p0p1-boot-perf-react19-security',
    title: 'Bloques 8, 9 & 10: Fix 2FA/PWA/SQLite/RBAC, -1.38 MB Arranque Inicial, React 19.3 <Activity>/useEffectEvent, Gzip sys_metadata & pptxgenjs v4',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bloque 8 (Bugs P0/P1): 2FA internacional con twoFactorChallenge, precache PWA dinámico de todos los ES modules de arranque, SAVEPOINT/rollback SQLite, openCursor IDB, limpieza sys_metadata, fix Convert Deal -> BO, scroll Pipeline Kanban<->Tabla, RBAC completo y soporte Tauri CORS/CSP.',
      'Bloque 9 (Rendimiento -1.38 MB): Importación lazy de ExcelJS/XLSX en BO/FastTrack/Demand/Forecast/Pipeline, caché HTTP /assets/* immutable, Goal Seek CCW-R numérico puro, CryptoKey cache Firebase Admin, retiro de motion y optimización Auth/Firestore BO & Deals.',
      'Bloque 10 (Tecnología & Seguridad): React 19.3 nativo (<Activity>, useEffectEvent, useDeferredValue), compresión gzip nativa en sys_metadata, caché KV OAuth2 Cisco/FedEx en Pages, WAL único en db_manager.py y actualización pptxgenjs@4.0.0.'
    ]
  },
  {
    version: '2.40.2',
    date: '2026-12-15',
    commit: 'fix-fedex-modal-anti-autofill-persistent-vault-secrets',
    title: 'Módulo FedEx: Bloqueo Anti-Autofill de Usuario (mskill), Persistencia Local & Secretos Cloudflare',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Anti-Autofill Chromium/Edge (FedExApiConfigModal.tsx): Sustituido <input type="password"> por enmascarado CSS (-webkit-text-security) + <form autoComplete="off"> + botón Ver/Ocultar + filtro isAutofilledUsernamePollutingFedEx, evitando que el navegador inyecte "mskill" y la contraseña de login en API Key / Secret Key.',
      'Persistencia & Cloudflare Secrets (fedexTrackingService.ts): Guardado persistente por dominio en cisco_fedex_track_client_vault_v1 (no solo sessionStorage) y soporte para secretos FEDEX_API_KEY / FEDEX_SECRET_KEY / FEDEX_ENV en Cloudflare Pages con toggle de sobrescritura opcional.'
    ]
  },
  {
    version: '2.40.1',
    date: '2026-12-15',
    commit: 'fix-telemetry-thresholds-no-false-degraded-alert-virtual-45',
    title: 'Calibración de Telemetría (~60 FPS sin Falsas Alertas Degradadas) & Virtualización a 45 Filas',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Telemetría Realista (performanceTelemetry.ts, healthService.ts, App.tsx): Eliminada la falsa alerta recurrente "Salud Degradada (94/100) ~60 FPS, 3390 nodos DOM" calibrando umbrales reales DOM/Heap, excluyendo avisos no críticos de telemetría del banner global y evitando toasts de error falsos.',
      'Menos Nodos DOM (InteractiveTable.tsx): Activada la virtualización de tabla desde 45 filas (antes 80), reduciendo los nodos DOM pintados en cotizaciones medianas y grandes.'
    ]
  },
  {
    version: '2.40.0',
    date: '2026-12-15',
    commit: 'feat-v2.40.0-bloques-5-6-7-perf-vite8-rolldown-security-eslint0',
    title: 'Bloques 5, 6 & 7: Estabilidad Crítica, Salto de Rendimiento (-905 KB / SQLite Singleton / PWA), Vite 8 Rolldown & ESLint 0 Warnings',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bloque 5 (P0/P1): Empaquetado .spec sincronizado con desktop_app/index.html, Passkeys WebAuthn con verificación COSE EC2 P-256 + hash SHA-256 en KV, readBoundedJson en 5 Edge APIs, chunking multi-celda en sys_metadata (>32,767 chars), limpieza de fallback posicional DSV, guards de seeds BO/Deals y purga de cola offline + fijación Goal Seek / CCW-R.',
      'Bloque 6 (Rendimiento Real): Carga diferida de excelEngine en worker fallback (-905 KB), singleton vivo SQLite WASM + BroadcastChannel + firma OPFS sin reinstanciar en cada lectura, eliminación de 3 INEFFECTIVE_DYNAMIC_IMPORT + 8 modales React.lazy, render móvil condicional (useIsMobile), rAF en scroll, PWA precache selectivo, IPC Base64 en DSV/Pipeline y stats O(N) en BO Tracking.',
      'Bloque 7 (Upgrade Tecnológico): firebase@13.5.1, @google/genai@3.10.0, vite@8.4.4 con rolldownOptions.output.codeSplitting nativo, soporte Tauri build:tauri-web, nueva suite de regresiones Vitest y ESLint estricto a 0 warnings (--max-warnings 0).'
    ]
  },
  {
    version: '2.39.4',
    date: '2026-12-15',
    commit: 'perf-block4-vite8-oxc-ipc-b64-fasttrack-eslint-clean',
    title: 'Bloque 4 Optimización: Vite 8 Oxc, Arranque Sin Precarga Ociosa, IPC Base64, Fast Track Paralelo & Higiene ESLint',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Build & Startup (vite.config.ts, healthService.ts): Configurado Oxc nativo de Vite 8 y diferida la descarga de ~1.3 MB de warmMasterCatalogCache fuera del monitoreo automático post-login.',
      'Rendimiento Runtime & IPC Desktop (excelEngine.ts, ConfiguriatorView.tsx, desktopBridge.ts, desktop_window.py): Limpieza de hojas sin instanciar celdas vacías (eachCell), consultas Fast Track paralelas (Promise.all) y transporte binario Base64 sin arrays JSON de millones de enteros.',
      'Calidad de Código ESLint (package.json): Reducidos los warnings de 487 a 83 (0 errores, 0 no-useless-assignment, dependencias sincronizadas en store.tsx) con guardián CI --max-warnings 90.'
    ]
  },
  {
    version: '2.39.3',
    date: '2026-12-15',
    commit: 'fix-block3-ui-store-edge-mcp-passkeys-offline-sync',
    title: 'Bloque 3 Integral: Estabilidad React/Zustand, Edge SSE/MCP/Passkeys, Pool IA y Sync Offline/Cloud',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'React Store & UI (store.tsx, InteractiveTable.tsx, ExcelSheetPreview.tsx, EstimatesHistoryView.tsx, DashboardView.tsx, InteractiveBiCharts.tsx): Eliminado doble parseo en processFileBuffer, carreras en setRowRule/loadCloudEstimate/rowNotes, colSpan en Modo Cliente, reglas bloqueadas en cotizaciones inmutables y filtros locales en Dashboard.',
      'Edge Proxies, MCP & Passkeys (ai-proxy.ts, mcp.ts, passkey-auth.ts, cisco-proxy.ts, fedex-track.ts): Propagación de Retry-After, soporte notifications/initialized & ping MCP, parser CBOR raíz en WebAuthn (credentialId <= 1400) y auto-refresh OAuth en 401.',
      'Preventa IA & Sync Offline/Cloud (aiProviderManager.ts, ConfiguriatorView.tsx, offlineSyncQueue.ts, sharedSkuCloudService.ts, firestoreService.ts, boTrackingService.ts, dealReminderService.ts, storePersistence.ts): Preservación de errores de API Key, liberación de isGenerating en Limpiar, anti-resurrección offline, fusión de notas BO/Deals y filtrado de eliminados/archivados en Cloud.'
    ]
  },
  {
    version: '2.39.2',
    date: '2026-12-14',
    commit: 'fix-block2-financial-pricing-dsv-ccwr-preventa-rules',
    title: 'Bloque 2 Financiero (P1): Formato Chileno Calculadora, DSV LIC-3Y, CCW-R Totales y Reglas Preventa IA',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Calculadora Rápida, Excel & DSV (QuickCalculator.tsx, excelEngine.ts, dsvSubscriptionResolver.ts): Soporte exacto de formato chileno 1.250,50, no-capitalización de margen al re-importar SaaS y protección contra multiplicación 36x de licencias LIC-*-3Y.',
      'CCW-R (ccwrParser.ts, ccwrExcelExporter.ts, CcwrQuoteView.tsx): Descarte de filas totales fantasmas, vigencia máxima multi-línea, sanitización en cabecera y mensaje exacto de techo 99% en Goal Seek.',
      'Preventa IA (catalogRules.ts, ccwExcelGenerator.ts, ConfiguriatorView.tsx, aiBomExtractor.ts): Eliminado doble conteo 2x en renovaciones CON-SNT/LIC, precios AnyConnect/SaaS/MS130 Fast Track reales, protección de APs C91xx, limpieza de GPL al cambiar propuesta y post-proceso por SKU.'
    ]
  },
  {
    version: '2.39.1',
    date: '2026-12-14',
    commit: 'fix-block1-pwa-offline-sse-pipeline-desktop-cisco-2fa',
    title: 'Bloque 1 Crítico (P0): PWA Offline Chunks, Streaming SSE Real, Pipeline Sync, Desktop Load URL & 2FA Guard',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'PWA Offline & Streaming SSE Real (prepare_deploy.js, sw.js, aiBomExtractor.ts): Precacheo completo de chunks vendor/runtime para operación offline real y activación efectiva de :streamGenerateContent?alt=sse en Gemini con flush UTF-8 y filtro thought.',
      'Pipeline Firestore Guard (pipelineStorage.ts): Bloqueada la subida de las 70 semillas demo a Firestore cuando la colección productiva ya tiene registros.',
      'Desktop .exe Hot-Update, Cisco Proxy & 2FA Geo Guard (desktop_window.py, ciscoAuthService.ts, LoginScreen.tsx): Recarga directa load_url del bundle persistente con prioridad SemVer, puente edge_cisco_proxy/edge_geo_auth y cierre de bypass 2FA en Desktop online.'
    ]
  },
  {
    version: '2.39.0',
    date: '2026-12-14',
    commit: 'arch-phase-c-streaming-ai-modular-domains-zustand-slices',
    title: 'Fase C de Arquitectura: Streaming SSE Gemini IA, Modularización EoL/Cloud y Slices Zustand 5',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Streaming SSE en Preventa IA (ai-proxy.ts, aiProviderManager.ts, aiBomExtractor.ts): Flujo :streamGenerateContent?alt=sse en tiempo real mostrando caracteres y SKUs detectados en progreso con fallback automático.',
      'Descomposición Modular: Extracción de eolCatalog.ts (~1,400 líneas fuera de catalogRules.ts) y de firestoreHelpers.ts, estimatePaginationUtils.ts y sharedSkuCloudService.ts desde firestoreService.ts.',
      'Selectores Atómicos Zustand 5 (quoterActiveStore.ts): useIsClientMode, useQuoterTotals y useQuoterProcessing integrados en SummaryCards y ExcelSheetPreview para reducir re-renders.'
    ]
  },
  {
    version: '2.38.0',
    date: '2026-12-14',
    commit: 'perf-phase-b-vite8-rolldown-ts6-parallel-qa',
    title: 'Fase B de Modernización: Vite 8 (Rolldown), TypeScript 6.0.3 y Suite QA Paralela (4.6× más rápida)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Vite 8.4 + Rolldown + React Compiler (vite.config.ts): Upgrade integral del bundler y @vitejs/plugin-react v6 con @rolldown/plugin-babel, bajando el chunk inicial index-*.js de 848 KiB a ~545 KiB y el build Web a ~5s.',
      'TypeScript 6.0.3 + @types/react: Migración limpia con 0 errores tras resolver tipados estrictos en Passkey WebAuthn, ErrorBoundary, sqliteStorageEngine, EstimateDiffModal, FastTrackAdminModal y DsvModal.',
      'Runner QA Paralelo x6 (scripts/run-tests.mjs): Ejecución concurrente de las 81 suites pasando de ~4m 18s a ~56s manteniendo compatibilidad total con Vitest 5.'
    ]
  },
  {
    version: '2.37.9',
    date: '2026-12-14',
    commit: 'perf-phase-a-lazy-seeds-history-and-safe-deps-upgrade',
    title: 'Fase A de Optimización: Lazy-Loading de Seeds/Historial y Actualización de Dependencias',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Code-Splitting de Catálogos y Seeds (masterCatalogCache.ts, pipelineStorage.ts, SettingsView.tsx): Carga bajo demanda de forecastSeeds, pipelineSeeds y versionHistory, aliviando el bundle inicial.',
      'Dependencias y Seguridad: Upgrade seguro a React 19.3.1, Tailwind 4.3.5, @google/genai 2.32.0, sql.js 1.17.0, jszip 3.10.2, wrangler 4.173.1 y resolución de advisories en ws y protobufjs.'
    ]
  },
  {
    version: '2.37.8',
    date: '2026-12-13',
    commit: 'fix-cisco-cloud-import-inline-m2m-credentials-and-session-secret',
    title: 'Cisco Cloud API: Panel Inline de Credenciales M2M y Persistencia de Sesión',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Importar Estimate desde Cisco Cloud API (CiscoCloudEstimateImportModal.tsx): Agregado ingreso directo de Client ID / Client Secret M2M en el propio modal cuando Cloudflare Pages no tiene configurados CISCO_CLIENT_ID / CISCO_CLIENT_SECRET globales.',
      'Sesión M2M (ciscoAuthService.ts): Respaldo de clientSecret en sessionStorage de la pestaña activa para evitar pérdida ante recargas F5 sin exponerlo en localStorage.'
    ]
  },
  {
    version: '2.37.7',
    date: '2026-12-13',
    commit: 'fix-passkeys-edge-security-kv-pages-binding',
    title: 'Passkeys WebAuthn FIDO2: Activación Real del Binding EDGE_SECURITY_KV en Cloudflare Pages',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Cloudflare Pages & Wrangler (wrangler.jsonc, prepare_deploy.js): Añadido pages_build_output_dir y limpieza automática de la redirección .wrangler/deploy/config.json -> dist/wrangler.json para que el binding EDGE_SECURITY_KV quede activo tanto en preview (develop) como en producción (main).',
      'Passkeys FIDO2 (/api/passkey-auth): Validado en vivo que el servidor ya accede a EDGE_SECURITY_KV para registro y autenticación biométrica.'
    ]
  },
  {
    version: '2.37.6',
    date: '2026-12-13',
    commit: 'fix-quick-calculator-interactive-margins-and-rules',
    title: 'Calculadora Rápida Unitaria: Edición Fluida de SKUs, Márgenes, Internación, Arancel y Regla Manual',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Calculadora Rápida Unitaria (QuickCalculator.tsx): Añadido Tacómetro de Margen interactivo (slider + input decimal + presets rápidos), inputs editables de Internación % y Arancel % y selector de regla (Auto / Equipo / Intangible / Arancel =).',
      'Edición Fluida sin Bloqueos: Inputs numéricos refactorizados para permitir borrado limpio y escritura con coma o punto decimal en Net Cisco, Cantidad, Lead Time y porcentajes.'
    ]
  },
  {
    version: '2.37.5',
    date: '2026-12-13',
    commit: 'fix-complete-remaining-audit-items-kv-pbkdf2-ccwr-dsv-deals',
    title: 'Cierre Total de Auditoría: Cloudflare EDGE_SECURITY_KV, PBKDF2 100k, CCW-R Intangibles, DSV Prepaid Term & Deals',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Cloudflare EDGE_SECURITY_KV (wrangler.jsonc): Creado y enlazado el namespace KV real en Cloudflare Pages para Passkeys WebAuthn, revocación JTI y OTP/Rate-limit distribuido.',
      'PBKDF2 100k Unificado (firestoreService.ts): Alineado con el límite duro de Cloudflare workerd manteniendo soporte para hashes heredados.',
      'CCW-R, DSV Prepaid Term & Deals (ccwrPricingEngine.ts, dsvSubscriptionResolver.ts, dealReminderService.ts): Regla intangible por defecto en CCW-R, soporte Duration List/Net en Prepaid Term DSV y unificación Partner/Cliente Final.'
    ]
  },
  {
    version: '2.37.4',
    date: '2026-12-13',
    commit: 'fix-store-persistence-fallback-build-info-e2e-verification',
    title: 'Alineación Fallback Cloud, Notas de Release Automáticas en version.json y Verificación E2E Chrome Headless',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Alineación de Reconstrucción Cloud (storePersistence.ts): Corregido el fallback de headerInfo para mantener paridad exacta Partner/Cliente Final con dealReminderService.ts.',
      'Metadatos de Despliegue (generate_build_info.js): Corregida la lectura de secciones ## [vX.Y.Z] en CHANGELOG.md para que version.json refleje siempre las notas exactas del release activo.',
      'Paridad E2E Chrome Headless (phase3ExcelBrowser.integration.ts): Verificación ejecutada sobre flujos reales .xlsx/.xls en Web y bundle portable desktop_build.html.'
    ]
  },
  {
    version: '2.37.3',
    date: '2026-12-13',
    commit: 'fix-forensic-audit-122-findings-security-rbac-desktop-sync',
    title: 'Auditoría Forense Completa (122 Hallazgos): Blindaje RBAC/Edge, SQLite WAL, Motor CCW/DSV/CCW-R, Preventa IA, Desktop & Docs',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Seguridad Edge, Firestore & RBAC (E-P0/F-P0/U-P0): Endurecimiento de CORS, Passkeys FIDO2 (nonce KV + verificación criptográfica), 2FA con challenge obligatorio, portal Partner sin sobrescrituras, reglas Firestore endurecidas y rol viewer (solo lectura) + aislamiento estricto de Estimates isLocalOnly/isRestricted en Dashboard, Demanda, Historial y Ctrl+K.',
      'SQLite WAL OPFS, IndexedDB & Offline Sync (F-P0/F-P1/F-P2): Serialización WAL dentro de lock exclusivo tras detectar conflictos, confirmación de IndexedDB en tx.oncomplete, barreras anti-resurrección de registros borrados y descarte limpio de errores permission-denied en la cola offline.',
      'Motor Opción A, Excel, DSV 48-Cols, CCW-R & Preventa IA (C-P0/A-P0): Sanitización anti-inyección de fórmulas Excel/CSV, Goal Seek completo + soporte CCW-R hasta 99%, respeto estricto al sufijo Data "T" en Preventa IA (C9200L 24T E -> C9200L-24T-4G-E), esquema Gemini completo + header x-goog-api-key y soporte Cisco Commerce/Orders GraphQL en Desktop.',
      'UI Comercial, Guardrails & Desktop Python/Tauri/PWA (U-P1/D-P0/D-P1): Guardrail < 4% aplicado a las 7 exportaciones, Partner/Cliente Final corregido en BO/Deals, restauración de save_estimate_structured + auto-update persistente en %LOCALAPPDATA% con rollback atómico, exclusión de wrangler.json en dist-pages y actualización integral del README.md.'
    ]
  },
  {
    version: '2.37.2',
    date: '2026-12-13',
    commit: 'fix-qa-audit-all-25-critical-high-medium-findings',
    title: 'Auditoría QA Integral: Resolución Completa de 25 Hallazgos (Seguridad Edge, Passkeys, 2FA, BI, PDF/PPTX, Preventa IA, Presencia & Desktop)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Seguridad Edge, Passkeys & 2FA (C1/C2/A1/A2/A4/A7/A11/M6): Cerrado bypass de llave pública en Passkeys (exige KV + origin/rpIdHash/signCount + token Firebase), corregido doble consumo de proof 2FA, revocación global JTI y rate-limit en KV, confirmación persistente en Portal Partner, hardening SSRF en Cisco Proxy y validaciones estrictas en /api/mcp.',
      'Motor Excel, Web Worker, PDF/PPTX, BCCh & SQLite WAL (C5/C6/C8/A3/A8/M1/M2/M5): Desactivación segura de Worker en portable single-file + recuperación ante error/timeout, columnas PDF anchas sin truncar dígitos CLP/USD ni duplicar moneda, tasas BCCh en vivo en PDF/PPTX/Portal, replay real de WAL OPFS + compatibilidad file:// en Desktop y fórmula CLP 100% compatible con Excel es-CL.',
      'Dashboard BI, Command Palette & Presencia Multi-PM (C3/C4/A10/M4): ECharts conectados a montos reales sin pisos artificiales y respetando permisos privados, destinos corregidos y apertura directa de Estimates en Ctrl+K, presencia cross-dispositivo vía Firestore (con reglas endurecidas) y telemetría real en Salud del Sistema.',
      'Preventa IA, Cisco EoX v5 & App Desktop (C7/A5/A6/A9/M3): Protección contra corrupción de SKUs válidos y preposiciones españolas, descuento Fast Track en MS130 + tope SmartNet 22.65%, auditoría Cisco EoX v5 en vivo, tope seguro 3.5 MB en PDF/imágenes y guardado nativo PDF/PPTX + actualizaciones atómicas verificadas en Desktop.'
    ]
  },
  {
    version: '2.37.1',
    date: '2026-12-11',
    commit: 'fix-preventa-ia-fasttrack-real-discounts-and-24t-matching',
    title: 'Preventa IA: Descuentos Reales Fast Track BD, Respeto de Modelos Data (T) y Transparencia IA Cloud',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Descuentos Reales Fast Track (catalogRules.ts, ConfiguriatorView.tsx, ccwExcelGenerator.ts): Corregido bug que ignoraba los descuentos reales de tu base Fast Track (ej. 68% en C9200L-24T-4G-E) y mostraba el referencial fijo 48.5%–49.5%.',
      'Respeto Estricto de Modelos Data-Only "T" y SKUs con Espacios (aiBomExtractor.ts): "C9200L 24T E" ahora se resuelve exactamente a C9200L-24T-4G-E (sin PoE) en lugar de recomendar 24P.',
      'Transparencia y Resiliencia Gemini IA: Prioriza modelos GA reales (gemini-2.5-flash), reintenta automáticamente ante HTTP 400 de schema e indica claramente si respondió IA Cloud o el Motor Local Determinístico.'
    ]
  },
  {
    version: '2.37.0',
    date: '2026-12-11',
    commit: 'feat-v2.37.0-modernization-12-improvements',
    title: 'Modernización Tecnológica Integral (12 Mejoras): IA PDF/Structured, Excel Worker, PDF/PPTX Nativos, ECharts BI, Passkeys, Portal Partner & MCP',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Preventa IA 2.0 (Structured Outputs + PDF RFP + Grounding Local 2026): Carga directa de RFPs PDF y BOMs Excel competidores con esquema JSON estricto y progreso en vivo.',
      'Motor Excel Web Worker (Comlink) + OPFS WAL Incremental + React Compiler + Zustand: UI a 60 FPS en BOMs grandes, registro WAL incremental en OPFS y estado atómico sin re-renders globales.',
      'PDF Vectorial Nativo (pdf-lib) & PowerPoint Editable (pptxgenjs): Descarga real de propuestas multipágina y decks de 4 láminas en USD/CLP/UF sin depender de window.print().',
      'Dashboard BI Interactivo (Apache ECharts): Evolución Mensual, Embudo Comercial con Win-Rate y Top Partners con Cross-Filtering en vivo.',
      'Passkeys Biométricas (WebAuthn FIDO2), Cisco EoX v5 Live API, Presencia Multi-PM y Portal Compartible Partner (?quote_share= firmado HMAC sin costos ni márgenes).',
      'Command Palette Global (Ctrl+K), Servidor MCP (/api/mcp), Telemetría Estructurada en Salud del Sistema, Cloudflare Workflows, ESLint 9 + Vitest y scaffold Desktop Tauri v2 + firma Ed25519.'
    ]
  },
  {
    version: '2.36.2',
    date: '2026-12-09',
    commit: 'fix-percentage-input-stepper-arrows',
    title: 'Parámetros CCW: Restauradas Flechas ▲/▼ de Ajuste Fino ±0.1%',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Flechas Stepper ±0.1% (PercentageInput.tsx, ParameterSidebar.tsx): Restaurados los botones ▲/▼ y teclas ArrowUp/ArrowDown en Internación, Arancel y Margen (Estándar CCW y Por Línea) para ajustar en pasos exactos de 0.1% sin perder la edición decimal segura.'
    ]
  },
  {
    version: '2.36.1',
    date: '2026-12-09',
    commit: 'fix-cloud-upload-info-row-items-count',
    title: 'Fix Subida a la Nube en Estimates con Filas Informativas de Suscripción (isInfoRow)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Subida Cloud sin Falso Error de Detalle Incompleto (estimateDetailBlocks.ts, firestoreService.ts): Corrige la validación de integridad cuando una cotización CCW incluye filas informativas de plazo/suscripción (Initial Term 36m), donde itemsCount cuenta productos e items conserva todas las filas.',
      'Resiliencia en Versiones v2–vN (firestoreService.ts, useEstimatesMirror.ts): Evita que una caché v0_RAW local sin detalle bloquee la subida de nuevas versiones y alinea la recuperación local del espejo.'
    ]
  },
  {
    version: '2.36.0',
    date: '2026-12-09',
    commit: 'release-v2.36.0-phases-1-to-5-audit-remediation',
    title: 'Remediación Integral Fases 1–5: Firestore en Bloques, SQLite Multi-Pestaña, Estabilidad UI y Política Financiera Opción A',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Persistencia sin Pérdida (Fases 2A/2B): Almacenamiento por bloques SHA-256 en Firestore para BOMs masivos con reglas aditivas e inmutabilidad v0_RAW, y serialización durable de escrituras SQLite entre pestañas.',
      'Política Financiera Opción A e Inmutabilidad (Fase 4): Unificación de Preventa IA sobre el motor central Half-Up (USD 2 / CLP 0 / UF 4 dec.), bloqueo estricto de margen >= 100%, preservación de precios históricos al abrir/exportar v0_RAW y paridad dual .xlsx/.xls.',
      'Estabilidad UI, Accesibilidad y Rendimiento Medido (Fases 1, 3 y 5): Fix de hook en menú móvil, edición segura de porcentajes, feedback claro de guardado Cloud/PC, paginación determinista con fechas empatadas y bundle web principal optimizado (< 950 KiB).'
    ]
  },
  {
    version: '2.35.20',
    date: '2026-12-06',
    commit: 'fix-preventa-ia-pool-persistence-and-save-modal',
    title: 'Preventa IA: Fix Guardado de API Key Gemini en Pool y Persistencia tras Recarga',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Guardado Real y Sin Borrado en Arranque (aiProviderManager.ts): Evita que loadAiSettings() sobrescriba IndexedDB/SQLite con keys:[] al iniciar sesión, quita el bloqueo al prefijo Google AQ.Ab8RN6Igw18tSbQ y sincroniza scoped/global + evento en vivo entre módulos.',
      'Feedback Inmediato en Modal IA (ApiManagementModal.tsx, ConfiguriatorView.tsx): Muestra confirmación o aviso inline dentro del mismo modal al pulsar "Guardar en el Pool" y sincroniza automáticamente con Configuración.'
    ]
  },
  {
    version: '2.35.19',
    date: '2026-12-04',
    commit: 'fix-preventa-ia-google-api-key-pool-and-vertex-routing',
    title: 'Preventa IA: Guardado Persistente de Claves Google y Conexión Vertex/Gemini',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Pool de API Keys Persistente (aiProviderManager.ts): Corrige la purga falsa de claves Google nuevas AQ.Ab8RN6..., guarda el pool también en IndexedDB (además de sessionStorage y Desktop DPAPI) y auto-guarda al pulsar Listo.',
      'Conexión Real a IA Google (aiBomExtractor.ts, ai-proxy.ts): Enruta claves AQ. al endpoint oficial Vertex AI Express (aiplatform.googleapis.com) y claves AIzaSy a Google AI Studio (generativelanguage.googleapis.com), respetando el modelo seleccionado y cascada GA (gemini-2.5-flash/pro).'
    ]
  },
  {
    version: '2.35.18',
    date: '2026-12-04',
    commit: 'fix-excel-header-disclaimer-duplication',
    title: 'Cabecera Excel sin Duplicación de Aviso Legal ni Filas Desplazadas',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Normalización Automática de Cabecera (excelEngine.ts): Evita que archivos re-importados o guardados con formato compacto arrastren el aviso legal de Cisco a la fila de dirección/país o "Date:" al teléfono al descargar el Excel modificado.'
    ]
  },
  {
    version: '2.35.17',
    date: '2026-12-04',
    commit: 'security-10-point-audit-and-hardening',
    title: 'Auditoría Integral y Endurecimiento de Seguridad (CSRF, XSS, Rate Limit y Dependencias)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Anti-CSRF, CORS y Cabeceras API (edgeCors.ts, functions/api/*): Validación Origin/Referer/Sec-Fetch-Site en todos los endpoints POST, cabeceras nosniff/DENY/HSTS/no-store en respuestas Edge y bloqueo de CORS localhost hacia producción.',
      'XSS, 2FA Anti-Replay, Rate Limit y Debug Off: Bloqueo de SVG data URLs, HTML clipboard sanitizado antes de copiar, uso único de proof 2FA (pf1), rate limit completo en todos los endpoints Edge, respuestas 500 genéricas, Vite sin sourcemaps/console.debug, limpieza de paquetes sin uso y npm audit fix sin vulnerabilidades críticas.'
    ]
  },
  {
    version: '2.35.16',
    date: '2026-12-04',
    commit: 'fix-firestore-update-diff-validation-and-diag',
    title: 'Validación Diff-Scoped en Firestore Update y Diagnóstico AppVersion',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reglas Firestore Diff-Scoped (firestore.rules): allow update en estimates y versiones no-v0 valida estrictamente solo las claves modificadas/agregadas (affectedKeys), evitando rechazos por campos históricos intactos en documentos antiguos.',
      'Diagnóstico y Saneamiento (firestoreService.ts): Incluye versión exacta de la app en errores de permisos y distingue mapas serializados de Timestamp nativos.'
    ]
  },
  {
    version: '2.35.15',
    date: '2026-12-04',
    commit: 'fix-firestore-rules-legacy-types-and-rschema',
    title: 'Reglas Firestore para Tipos Legados y Sonda rSchema',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Compatibilidad de Documentos Raíz Históricos (firestore.rules): Acepta Timestamp/string en fechas y number/string en IDs de estimates y versiones heredadas para destrabar root_update y la cola offline, además de normalizar isAdmin().',
      'Diagnóstico rSchema en Cliente (firestoreService.ts): Informa directamente en pantalla cualquier campo remoto con tipo atípico si Firestore vuelve a rechazar un update.'
    ]
  },
  {
    version: '2.35.14',
    date: '2026-12-03',
    commit: 'fix-root-estimate-field-isolation-and-probe',
    title: 'Aislamiento Campo-a-Campo en Raíz Estimates y Sonda Remota',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Aislamiento y Recuperación por Campo en estimates/{docId} (firestoreService.ts): Permite guardar el documento raíz en núcleo mínimo + bloques si un campo específico bloqueaba root_create o root_update, o diagnosticar exactamente si el rechazo ocurre incluso con un único campo o por claves legadas remotas.'
    ]
  },
  {
    version: '2.35.13',
    date: '2026-12-03',
    commit: 'fix-ordered-estimate-commit-fallback-and-full-schema-diag',
    title: 'Fallback Ordenado Anti-Batch para Estimates Cloud y Diagnóstico de Etapas',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Recuperación Ordenada en 3 Pasos (firestoreService.ts): Ante rechazo de permisos en writeBatch, refresca el ID token y persiste padre (staging) -> versión -> encabezado final manteniendo consistencia atómica sin huérfanos.',
      'Validación Completa de Esquema y Etapa Exacta (firestoreService.ts): Verifica todos los campos, mapas, listas y booleanos contra firestore.rules y reporta la etapa exacta ante cualquier rechazo.'
    ]
  },
  {
    version: '2.35.12',
    date: '2026-12-03',
    commit: 'fix-estimate-cloud-upload-rules-and-schema-sanitization',
    title: 'Blindaje de Reglas Firestore y Sanitización Completa de Subida Cloud',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reglas Firestore Desplegadas Sin Advertencias (firestore.rules): Prioriza validación isAdmin() && existsAfter(...) antes de getAfter() en batches de versions/{versionId}, unifica existsAfter en update, amplía cotas seguras para documentos heredados y mantiene intacta la inmutabilidad de v0_RAW/v0 y bloqueos de borrado.',
      'Sanitización Raíz + Versiones y Diagnóstico Exacto (firestoreService.ts): Whitelist estricto para raíz (34 campos) y subcolección versions (20 campos), eliminación de falso desajuste de UID en cotizaciones compartidas de otros PMs y sonda diagnóstica de esquema/existencia.'
    ]
  },
  {
    version: '2.35.11',
    date: '2026-12-03',
    commit: 'fix-offline-queue-flush-conflicts-and-fork-whitelist',
    title: 'Solución Integral de Pendientes Offline, Falsos Conflictos y Bifurcación',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Desbloqueo Real de Cola Offline (OfflineSyncModal.tsx, offlineSyncQueue.ts): Lectura fresca desde IndexedDB tras resolver conflictos, reinicio automático de reintentos al subir con autorización y reporte de error por ítem.',
      'Corrección de Bifurcar Versión y Conflictos Idénticos (offlineConflictDetector.ts, firestoreService.ts): Evita falsos conflictos en copias idénticas, mueve note a options.note y aplica whitelist ALLOWED_ESTIMATE_ROOT_FIELDS sin comprometer la protección contra borrados de la BD.'
    ]
  },
  {
    version: '2.35.10',
    date: '2026-12-03',
    commit: 'fix-firebase-token-claim-verification-and-v0-batch-fallback',
    title: 'Blindaje de Claims en Firebase Auth y Recuperación de Batch v0_RAW',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Renovación Real de Claims Firebase (firebaseConfig.ts): forceRefresh valida claims reales (role/admin) vía getIdTokenResult() y re-emite Custom Token desde Edge antes de escribir.',
      'Reintento sin v0_RAW en Carrera de Batch (firestoreService.ts): Si v0_RAW se creó concurrentemente en segundo plano y bloquea el batch por inmutabilidad, reintenta la escritura del Estimate + versión activa automáticamente.'
    ]
  },
  {
    version: '2.35.9',
    date: '2026-12-03',
    commit: 'style-pride-only-upload-estimate-buttons',
    title: 'Efecto Cisco Pride Limitado Exclusivamente a Subir Estimate',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Solo Subir Estimate con Cascada Pride (index.css, DashboardView.tsx, MobileMenuDrawer.tsx): Los demás botones e íconos (Descargar Excel, Guardar/Privacidad, USD, Estándar CCW, pestañas y vistas) recuperan su apariencia original.'
    ]
  },
  {
    version: '2.35.8',
    date: '2026-12-03',
    commit: 'fix-firestore-permissions-and-auth-refresh-on-estimate-save',
    title: 'Solución a Missing or insufficient permissions al Subir Cotizaciones a la Nube',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reglas Firestore Desplegadas (firestore.rules): Soporte completo para guardar v2..vN en cotizaciones compartidas o con permiso sin tocar campos de gobernanza, normalización admin/viewer y validación nullable.',
      'Auto-Renovación Firebase Auth + Reintento (firestoreService.ts, firebaseConfig.ts, desktop_window.py): Detección de "Missing or insufficient permissions." para refrescar token vía Edge/Desktop y reintentar el guardado, preservando creator y gobernanza.'
    ]
  },
  {
    version: '2.35.7',
    date: '2026-12-03',
    commit: 'style-pride-preserve-cisco-api-and-dsv-buttons',
    title: 'Restauración de Colores Originales en Botones Cisco API y Generar DSV',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Botones Cisco API y Generar DSV (index.css): En el tema Cisco Pride Edition se excluyen #btn-cisco-cloud-sync y #btn-generate-dsv para que conserven sus colores originales cyan y ámbar.'
    ]
  },
  {
    version: '2.35.6',
    date: '2026-12-03',
    commit: 'style-login-cisco-pride-rotating-laser-border',
    title: 'Borde Láser Cisco Pride Orbitante en Pantalla de Inicio de Sesión',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Láser Cisco Pride en Login (LoginScreen.tsx, index.css): El contenedor principal del inicio de sesión incorpora ahora un haz láser multicolor Pride con estela luminosa que gira lentamente alrededor de todo el rectángulo.'
    ]
  },
  {
    version: '2.35.5',
    date: '2026-12-03',
    commit: 'fix-cdn-health-on-updates-and-storage-offload',
    title: 'Salud 100/100 ante Actualizaciones y Compactación Temprana LocalStorage → SQLite',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Cero Falsas Alertas de Salud por Actualización (healthService.ts): Publicar una nueva versión en Cloudflare Pages mantiene Cloudflare CDN en estado healthy (100/100) mientras el banner superior informa la actualización pendiente.',
      'Compactación Preventiva Más Agresiva (modernStorageEngine.ts): Bóvedas y cachés > 6 KB (FedEx, logs, historial legacy, vaults duplicados) se migran automáticamente al motor SQLite OPFS / IndexedDB (GB) desde el 10% de uso.'
    ]
  },
  {
    version: '2.35.4',
    date: '2026-12-03',
    commit: 'fix-bo-clipboard-concise-e1-ed-subtotals',
    title: 'Limpieza de Explicaciones Innecesarias al Copiar Solicitud BO (E1 / ED)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Portapapeles BO Limpio (boEmailHelper.ts): Al copiar la tabla HTML o texto plano para crear la BO en Outlook, los subtotales muestran directamente Subtotal Bodega E1 y Subtotal Bodega ED sin textos explicativos sobre contratos, facturación ni DSV.'
    ]
  },
  {
    version: '2.35.3',
    date: '2026-12-03',
    commit: 'ui-move-view-switcher-and-live-studio-to-settings',
    title: 'Centralización de Vista Clásica/Aesthetic y Custom en Caliente en Configuración',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Navbar Simplificado (Navbar.tsx / SettingsView.tsx): Los botones Vista Clásica, Vista Aesthetic y Custom en Caliente salen de la barra superior y permanecen agrupados en Configuración del Sistema -> Aspecto Visual, Modo HUD & Temas.'
    ]
  },
  {
    version: '2.35.2',
    date: '2026-12-02',
    commit: 'style-cisco-pride-buttons-rightward-cascade',
    title: 'Efecto Cascada Continua hacia la Derecha en Botones Cisco Pride',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Gradientes Pride Animados en Cascada (index.css): Los botones activos del Navbar, acciones de módulos e Iniciar Sesión desplazan sus colores suavemente hacia la derecha con desfase escalonado y sin saltos visuales, respetando prefers-reduced-motion y botones deshabilitados.'
    ]
  },
  {
    version: '2.35.1',
    date: '2026-12-02',
    commit: 'fix-cloud-estimate-sync-await-retry-and-offline-online-reconciliation',
    title: 'Sincronización Real de Estimates en Nube, Reintento Auth & Blindaje Online/Offline',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Subida Esperada al Descargar y Guarda Anti-Cierre (DownloadModal.tsx / App.tsx): El modal ahora espera la confirmación real de Firestore antes de reportar sincronización, muestra notificaciones globales ante errores/cola y advierte al cerrar la pestaña con envíos en vuelo.',
      'Reintento Auth + Cola Segura ante Fallos Online (firebaseConfig.ts / firestoreService.ts): Refresh forzado de Firebase Auth y reintento automático en batch.commit(); los fallos persistentes ya no quedan ocultos como LOCAL_ONLY sino visibles en pendientes para recuperación segura.',
      'Corrección v0_RAW -> v1 y Reconciliación Real (store.tsx / firestoreService.ts / SaveEstimateModal.tsx): La primera edición tras v0_RAW genera v1 con respaldo atómico rawV0Snapshot y getCloudEstimates() reconcilia registros no subidos sin marcar syncedToCloud prematuramente.'
    ]
  },
  {
    version: '2.35.0',
    date: '2026-12-02',
    commit: 'feat-cisco-pride-theme-and-frontend-buttons',
    title: 'Tema Cisco Pride Edition 🏳️‍🌈 & Botones Front-End con Espectro Pride',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Tema Cisco Pride Edition (themeEngine.ts / ThemeSelectorModal.tsx / LiveStudioModal.tsx / AmbientMeshGlow.tsx): Nuevo tema oficial en Cisco & Intcomex y preset en Live Studio con franja superior arcoíris, reflejos ambientales multicolor y sincronización instantánea.',
      'Botones Tematizados en Todo el Front-End (index.css): Botones primarios, submit y barra superior (Subir Excel, Cisco API, Generar DSV, Descargar Excel, Quick Ingest) adaptan su paleta a gradientes Pride de alto contraste respetando estados deshabilitados.'
    ]
  },
  {
    version: '2.34.0',
    date: '2026-12-01',
    commit: 'perf-offload-heavy-vaults-to-sqlite-opfs',
    title: 'Liberación Total de Bóveda Rápida (5 MB) hacia SQLite WASM + OPFS (Gigabytes)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bóvedas Pesadas Fuera de LocalStorage (firestoreService.ts / boTrackingService.ts / pipelineStorage.ts / forecastStorage.ts): Versiones v0_RAW..vN con BOMs completos, DSV, Tracking BO, Pipeline, Forecast y mirror de Estimates pasan a operar en SQLite WASM + IndexedDB (GB), dejando LocalStorage solo para preferencias ligeras.',
      'Compactación Preventiva & Monitor Claro (modernStorageEngine.ts / healthService.ts / HealthDashboardView.tsx): Auto-compactación desde 20% de uso sin sobreescribir versiones previas y visualización explícita del límite de 5.00 MB de navegador frente a la capacidad real de SQLite OPFS.'
    ]
  },
  {
    version: '2.33.3',
    date: '2026-12-01',
    commit: 'fix-online-estimate-save-and-offline-queue-hygiene',
    title: 'Guardado Online de Estimates Confiable & Cero Falsos Pendientes Offline',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Auth & Check v0_RAW Seguro (firestoreService.ts): Hidratación Firebase Auth previa en checkV0ExistenceState / saveEstimateToCloud / getEstimateVersionInfo / saveDsvToCloud, Promise.allSettled para evitar falsos CONFIRMED_ABSENT que chocaban con la inmutabilidad de v0_RAW, y timeouts ajustados (4.5s lectura / 12s batch).',
      'Cola Pendientes Limpia en Online (offlineSyncQueue.ts / store.tsx / SaveEstimateModal.tsx): Los fallos Online no transitorios y el auto-respaldo de v0_RAW ya no incrementan "pendientes"; al confirmarse un guardado SYNCED se limpian entradas previas con removeQueuedOfflineActionsByEntity y los modales reflejan el estado real sin falsos positivos.'
    ]
  },
  {
    version: '2.33.2',
    date: '2026-12-01',
    commit: 'feat-christmas-login-logo-watermark-and-glass-ui',
    title: 'Login Navideño: Logo Ampliado, Fondo Transparente y Estilo Invernal',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Logo Navideño Ampliado & Marca de Agua (LoginScreen.tsx / brandingLogos.ts): Logo estacional ampliado a 112-128px con halo festivo y presencia como fondo transparente sutil detrás de tarjeta frosted glass.',
      'Estética Navideña Ligera (index.css / LoginScreen.tsx): Nieve animada por CSS puro (GPU), paleta invernal esmeralda/dorado/carmesí y corrección de autofill oscuro en campos de acceso.'
    ]
  },
  {
    version: '2.33.1',
    date: '2026-12-01',
    commit: 'perf-turnstile-preconnect-and-seamless-submit',
    title: 'Optimización de Arranque y Acceso Fluido con Cloudflare Turnstile en Login',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Preconexión y Precarga Paralela (index.html / TurnstileWidget.tsx): dns-prefetch + preconnect hacia challenges.cloudflare.com e inicialización anticipada vía evento load (sin polling 100ms ni bloqueo de render).',
      'Auto-Envío Fluido en Login (LoginScreen.tsx): Al hacer clic en Iniciar Sesión mientras Turnstile finaliza la verificación, espera el token real y entra automáticamente sin requerir segundo clic ni relajar la validación.'
    ]
  },
  {
    version: '2.33.0',
    date: '2026-12-01',
    commit: 'feat-lic-cw-e-bo-ed-and-ros-margin-clarity',
    title: 'BO Bodega ED Obligatoria para LIC-CW-E (Mixto E1/ED + DSV) & Claridad Margen ROS',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'LIC-CW-E siempre a Bodega ED en BO (boTypes.ts / BoRequestModal.tsx / boEmailHelper.ts): En BOs mixtos con hardware E1, los SKUs LIC-CW-* se asignan y preservan en ED con toggle por fila y subtotales separados E1 vs ED (facturación SaaS distinta, no postea DSV).',
      'Protección DSV para LIC-CW-* (dsvEngine.ts): Exclusión automática de LIC-CW-* por Part Number aun sin columna XAAS en el BOM.',
      'Transparencia Margen ROS vs Markup (ParameterSidebar.tsx): Etiqueta corregida indicando PV = Costo / (1 - Margen%) y multiplicador equivalente en tiempo real.'
    ]
  },
  {
    version: '2.32.3',
    date: '2026-11-28',
    commit: 'perf-parallel-firestore-health-and-ai-proxy-diagnosis',
    title: 'Optimización de Latencia Firestore (Sondeo Paralelo) & Diagnóstico Gemini Edge en Preventa IA',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Latencia Firestore Optimizada (healthService.ts): Sondeo paralelo Promise.all sobre las 4 colecciones críticas y medición exacta posterior a Auth (~4x más rápido).',
      'Proxy Edge IA Multi-Proveedor (ai-proxy.ts / aiBomExtractor.ts): Nuevo GET /api/ai-proxy de estado de Secrets en Cloudflare, corte inmediato sin 9 reintentos ante 503 notConfigured y soporte Edge para OpenRouter/Groq/DeepSeek.',
      'Aviso Proactivo en Preventa IA (ConfiguriatorView.tsx): Alerta con botón directo a IA Keys cuando falta GEMINI_API_KEY en Cloudflare y en la sesión actual.'
    ]
  },
  {
    version: '2.32.2',
    date: '2026-11-28',
    commit: 'feat-proactive-health-alerts-and-critical-scoring',
    title: 'Monitor de Salud Proactivo, Alertas Globales y Ponderación Crítica',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Alertas Automáticas sin Intervención Manual (healthService.ts / App.tsx): El monitor de salud se ejecuta automáticamente en segundo plano al iniciar sesión, cada 10 min y al reconectar, mostrando banner global y toast inmediato ante bloqueos o fallas críticas.',
      'Badges en Sidebar y Menú Móvil (Sidebar.tsx / MobileBottomNav.tsx / MobileMenuDrawer.tsx): Indicadores ALERTA / REV visibles en Salud del Sistema mientras exista un problema accionable.',
      'Ponderación Real de Fallas Críticas (healthService.ts): Bloqueo total de colecciones Firestore pasa a estado Crítico e impide falsos 92/100 • Óptimo.'
    ]
  },
  {
    version: '2.32.1',
    date: '2026-11-28',
    commit: 'fix-firebase-auth-config-and-silent-custom-token-recovery',
    title: 'Fix Permisos Firestore & Activación de Firebase Authentication (Auth Recovery)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Firebase Authentication Activo (firebase.json): Habilitado el servicio de Authentication en el proyecto cisco-automated (deploy --only auth), resolviendo el error CONFIGURATION_NOT_FOUND al intercambiar Custom Tokens.',
      'Hidratación y Recuperación Silenciosa (firebaseConfig.ts / session-auth.ts / healthService.ts): Espera de authStateReady() previa al diagnóstico Firestore y renovación automática de token Firebase vía sesión Edge (/api/session-auth action=firebase_token).'
    ]
  },
  {
    version: '2.32.0',
    date: '2026-11-27',
    commit: 'feat-fedex-track-api-edge-autosync',
    title: 'Tracking BO: Conexión Directa y Auto-Actualización con FedEx Track API v1',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Proxy Edge FedEx (/api/fedex-track): Conexión OAuth2 oficial con FedEx Track API v1 en lotes de hasta 30 guías sin abrir fedex.com, compatible con Cloudflare Secrets (FEDEX_API_KEY / FEDEX_SECRET_KEY) o credenciales desde la UI.',
      'Avance Automático de Etapas & ETA (fedexTrackingService.ts): Mapea tránsito internacional, Hub Miami, Aduana Chile y recepción en Bodega Intcomex sin retroceder etapas ni duplicar notas en bitácora.',
      'Auto-Sync en Tracking BO (BoTrackingView.tsx): Botón Sync FedEx en barra y tarjetas, badge con ubicación/estado/ETA en tiempo real y actualización automática cada 15 min.'
    ]
  },
  {
    version: '2.31.0',
    date: '2026-11-27',
    commit: 'feat-preventa-ia-multi-config-and-multi-brand-homologation',
    title: 'Preventa IA: Tablas Multi-Configuración Cisco y Benchmark Multi-Marca',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Tabla vs. Configuraciones Cisco Establecidas (HomologationComparisonCard.tsx): Al ingresar una marca distinta a Cisco, compara el equipo solicitado contra todas las configuraciones Cisco establecidas (Recomendada, Alternativas, Fast Track, GPL y %) con selección directa en 1 clic.',
      'Benchmark Multi-Marca del Segmento (competitorHomologationRules.ts): Compara automáticamente la marca ingresada contra Cisco 2026 y las demás marcas equivalentes del catálogo (Aruba/HPE, Huawei, Fortinet, Dell, Juniper, Ubiquiti, MikroTik) y las incluye al copiar el informe.'
    ]
  },
  {
    version: '2.30.1',
    date: '2026-11-27',
    commit: 'fix-forecast-duplicate-preset-and-toolbar-icons',
    title: 'Limpieza Visual en Forecast & Vistas Guardadas (Sin Iconos Duplicados)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Presets de Vistas (filterPresetsManager.ts): Eliminados los emojis prefijados redundantes en Forecast, Pipeline y Estimates para mostrar únicamente el icono vectorial Lucide de cada vista en FilterPresetsBar.',
      'Barra de Filtros en Forecast (ForecastView.tsx): Retirado el botón duplicado de restauración de semillas (RotateCcw) en la fila de filtros, dejando un único control en la barra superior.'
    ]
  },
  {
    version: '2.30.0',
    date: '2026-11-27',
    commit: 'storage-scalability-pagination-offline-project-isolation',
    title: 'Escalabilidad Multi-Capa, Paginación IndexedDB/Desktop y Aislamiento de Cola Offline',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Aislamiento por Proyecto en Cola Offline (offlineSyncQueue.ts): Cada cambio offline guarda projectScopeKey/projectId y verifica el contexto activo antes de sincronizar, evitando cruces o pérdidas al cambiar de proyecto Firebase.',
      'Stores Normalizados en IndexedDB (CiscoAppCollectionsDB v2): Pipeline, Forecast, DSV (sin recorte .slice(0, 500)), BO SKU Catalog y Feedback Tickets migran de forma automática y sin pérdida desde localStorage/KEYVAL a registros individuales con paginación (queryCollectionRecordsPaginated).',
      'SQLite WASM & Desktop: Eliminada duplicación binaria >32 MB en IndexedDB Fallback cuando OPFS está activo + debounce adaptativo; en Desktop (db_manager.py) agregada paginación (limit/offset), índice compuesto y backups conscientes del tamaño.'
    ]
  },
  {
    version: '2.29.1',
    date: '2026-11-27',
    commit: 'db-audit-v006-viewer-and-firestore-write-guards',
    title: 'Auditoría Integral de Bases de Datos: Migración SQLite V006, Sonda Firestore y Sanitización Numérica',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'SQLite Desktop (db_manager.py): Actualización auto-curativa de restricción CHECK en users sobre bases existentes para habilitar roles viewer/user manteniendo integridad referencial y esquema V005.',
      'Firestore Rules & Sync: Filtro isRestricted == false en healthService.ts, omisión de NaN/Infinity en propiedades de objeto y lectura de subcolección access_requests en getCloudEstimates().',
      'Feedback Tickets: Clamping >= 0 de timeToResolutionMinutes para evitar rechazos por desfase de reloj.'
    ]
  },
  {
    version: '2.29.0',
    date: '2026-11-27',
    commit: 'full-reaudit-blocks-xyz-strict-null-checks',
    title: 'Re-Auditoría Completa (Bloques X, Y, Z), Hardening Firestore/Edge/Desktop y strictNullChecks',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bloque X (Seguridad Crítica y Crashes): Verificación criptográfica de twoFactorProof previo a eximir Turnstile, isAdmin() solo por custom claims, subcolección access_requests y bloqueo de rol viewer en firestore.rules, validación SHA-256 estricta en desktop_window.py y escape HTML en CCW-R.',
      'Bloque Y (Cloud Sync, Store y Storage): Queries acotadas en getCloudEstimates, protección de v0_RAW en deleteCloudEstimate, preservación de custom_lines al guardar, mutex OPFS/offlineSyncQueue con MAX_OFFLINE_RETRIES=5 y soporte pbkdf2$ en Backup Manager.',
      'Bloque Z (Módulos, Desktop DB y strictNullChecks): Activado strictNullChecks=true en tsconfig.json con 0 errores, CSV formula-safe en BO, fechas ISO/US en CCW-R/FastTrack, precio neto $0 en Commerce API, CSP/SW endurecidos y SQLite Desktop con soporte viewer y cifrado DPAPI obligatorio.'
    ]
  },
  {
    version: '2.28.0',
    date: '2026-11-27',
    commit: 'qa-web-security-performance-a11y-p0-p1-p2',
    title: 'Mejoras Integrales QA Web: PBKDF2 Firestore, Estabilidad Turnstile, Service Worker, Rendimiento y Accesibilidad',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'P0 Auth & Firestore: Compatibilidad PBKDF2 en firestore.rules, diferenciación 503 vs 401 y auto-upgrade en /api/session-auth, sin getCloudUsers() pre-login ni re-montaje de Turnstile al teclear.',
      'P1 Edge & SW: CORS X-Session-Token en mining-audit, rate-limit en ai-proxy/cisco-proxy/send-2fa-otp, sw.js Network-Only en /api/* y LazyModalBoundary en App.tsx.',
      'P2 Performance & WCAG: Cero preload de ExcelJS/XLSX en Login, LoginScreen compacto (<800px) con versión visible y zoom/contraste/ARIA mejorados, BYOK IA en sessionStorage y modales con useAccessibleModal.'
    ]
  },
  {
    version: '2.27.1',
    date: '2026-11-27',
    commit: 'fix-edge-session-secrets-preview-and-auth-resilience',
    title: 'Fix Login Edge en Preview/Production y Autenticación Admin REST en Firestore',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Aprovisionados los secretos EDGE_SESSION_SECRET, ADMIN_OVERRIDE_SECRET y NOTIFY_SECRET en Cloudflare Pages (preview y production) eliminando el error "Servicio de sesión Edge no configurado.".',
      'Agregado getFirebaseAdminAccessToken en functions/lib/edgeAuth.ts para consultar Firestore con Service Account cuando firestore.rules cierre lecturas no autenticadas.',
      'Evitado incremento del contador de bloqueo local failedAttempts ante errores 5xx/429/403 en LoginScreen.tsx.'
    ]
  },
  {
    version: '2.27.0',
    date: '2026-11-27',
    commit: 'comprehensive-security-hardening-blocks-1-2-3',
    title: 'Blindaje Integral de Ciberseguridad Web, Edge, Cloud y Desktop (Bloques 1, 2 y 3)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bloque 1: Cero claves IA embebidas + proxy autenticado /api/ai-proxy, corrección bypass cisco-proxy, Firebase Custom Auth + firestore.rules sin acceso anónimo, cookies HttpOnly con revocación jti, 2FA proof en servidor y PBKDF2 310,000 iteraciones.',
      'Bloque 2: Autenticación obligatoria y contención commonpath en DesktopBridge/FileProcessor, sanitización estricta de enlaces <a href> y mailto:, CSP sin unsafe-inline/unsafe-eval en scripts, zod 4.6.7 y pipeline CI bloqueante.',
      'Bloque 3: Secretos y tokens Cisco M2M solo en memoria, cifrado DPAPI + verificación SHA-256 al arranque Desktop, protección Edge en /api/mining-audit y /api/health, parser MIME lineal ReDoS-safe y límite de profundidad/prototipo en Firestore sin alterar cálculos financieros.'
    ]
  },
  {
    version: '2.26.10',
    date: '2026-11-27',
    commit: 'upgrade-sheetjs-xlsx-0.20.3-security-patch',
    title: 'Parche de Seguridad SheetJS (xlsx 0.20.3) Manteniendo Soporte .xls Legacy',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Actualizado SheetJS (xlsx) de 0.18.5 a 0.20.3 oficial, mitigando Prototype Pollution y ReDoS sin afectar cálculos ni exceljs@4.4.0.',
      'Validado soporte completo de archivos .xls (BIFF8 y HTML) en Generador DSV, Fast Track, CCW-R y Detector automático junto a las 57 suites de pruebas.'
    ]
  },
  {
    version: '2.26.9',
    date: '2026-11-26',
    commit: 'enforce-7-6-5-baseline-and-partner-override-hierarchy',
    title: 'Blindaje de Regla Base 7/6/5 por Estimate y Precedencia Cliente/Archivo Editado',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Aislamiento de sliders temporales respecto a localPlatformConfig: mover tasas a 0%/0%/0% ya no contamina nuevos Estimates.',
      'Jerarquía garantizada al cargar Excel: Archivo pre-editado (detectedAudit) > Perfil Cliente/Partner (nombre o header) > Perfil Global > Estándar fijo 7% Internación / 6% Arancel / 5% Margen.',
      'Preservación exacta de tasas detectadas en archivos pre-modificados incluso con overrides locales de SKU y restablecimiento automático al eliminar perfiles.'
    ]
  },
  {
    version: '2.26.8',
    date: '2026-11-26',
    commit: 'fast-track-cogs-and-zero-params-parity',
    title: 'Paridad Exacta COGS vs Facturación al Aplicar Fast Track (Parámetros en 0%)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Corregido cálculo de originalProductTotal (Net Cost COGS Cisco) en recalculateEstimateResult para reflejar el costo neto promocional Fast Track activo.',
      'Garantizada igualdad exacta entre Net Cost (COGS) Cisco y Total Revenue / Facturación cuando Internación, Arancel y Margen se ajustan a 0%.',
      'Limpieza automática del banner de oportunidad Fast Track una vez aplicado, sincronización del shadowLedger Excel y etiqueta informativa de descuento en SummaryCards.'
    ]
  },
  {
    version: '2.26.7',
    date: '2026-11-25',
    commit: 'critical-audit-blocks-a-b-c-hardening',
    title: 'Auditoría Crítica Integral: Seguridad Edge/Desktop, Motor Financiero y Offline',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Bloque A: Tokens de sesión Edge HMAC, eliminación de secretos hardcodeados en proxy Cisco y 2FA, cron autenticado y reglas Firestore endurecidas para admin/mskill y v0_RAW.',
      'Bloque B: Round-trip exacto de suscripciones Meraki (sin 36x al re-importar), tasas <= 1% preservadas, carga/guardado Cloud fiel para isInfoRow y limpieza total al cerrar sesión.',
      'Bloque C: Hidratación offline desde IndexedDB, SHA-256 obligatorio en updates Desktop, sanitización CSV/HTML contra inyección y estabilización de CCW-R, Goal Seek y cachés por proyecto.'
    ]
  },
  {
    version: '2.26.6',
    date: '2026-11-25',
    commit: 'pwa-offline-chunk-precaching-for-code-splitting',
    title: 'Pre-cacheo Automático PWA Offline para Todos los Chunks Code-Split',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Inyección automática de todos los chunks /assets/*.js y .css en dist-pages/sw.js (scripts/prepare_deploy.js + public/sw.js) con versión sincronizada en CACHE_NAME',
      'Pre-cacheo resiliente en lotes de 6 chunks durante la instalación del Service Worker para garantizar acceso 100% offline a vistas lazy y SQLite WASM sin visitas previas',
      'Corrección de registro en serviceWorkerManager.ts cuando document.readyState === complete tras requestIdleCallback',
    ],
  },
  {
    version: '2.26.5',
    date: '2026-11-25',
    commit: 'code-splitting-lazy-views-and-sqljs-chunk-isolation',
    title: 'Code-Splitting Web (-80% Bundle Inicial), Lazy Views y Carga Diferida SQLite WASM',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Carga bajo demanda (React.lazy + Suspense) en 15 vistas secundarias, QuickCalculator y 14 modales pesados de App.tsx (#10)',
      'Reemplazo de imports barrel en App.tsx y EstimatesHistoryView.tsx, extracción de webAuditLog.ts y unificación en CreateTicketModal.tsx (#10)',
      'Carga diferida de sql-wasm-inline.js y separación de chunks vendor-sqljs / vendor-genai / vendor-zod en vite.config.ts (bundle inicial de 3,672.64 kB -> 728.37 kB)',
    ],
  },
  {
    version: '2.26.4',
    date: '2026-11-25',
    commit: 'desktop-security-exporters-ui-and-cache-fixes',
    title: 'Seguridad Desktop SQLite, Escape HTML/CSV, Calculadora Rápida y Caché O(1)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Aislamiento estricto por user_id en get_estimates_list / get_user_kpis / search_storage_files y validación HTTPS + SHA-256 en actualizaciones Desktop (#6)',
      'Escape HTML contra XSS en correo y PDF comercial, historial CCW-R calculado y entrecomillado CSV para descartados BO (#7)',
      'Conexión end-to-end de Calculadora Rápida desde Búsqueda Rápida y registros reales de auditoría web sin datos mock (#8)',
      'Huella O(1) unificada buildMirrorFingerprint entre saveEstimatesMirrorSnapshot y getEstimatesMirrorSnapshot (#9)',
    ],
  },
  {
    version: '2.26.3',
    date: '2026-11-25',
    commit: 'offline-queue-auth-and-financial-precision-fixes',
    title: 'Cola Offline Real, Autenticación Endurecida y Correcciones Financieras/Temporales',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Cola Offline y Conflictos (offlineSyncQueue.ts, offlineConflictDetector.ts): Sincronización real de save_sku_override y save_ticket, rechazo seguro en default, y normalización numérica de timestamps al detectar conflictos.',
      'Autenticación y Contraseñas (firestoreService.ts, UserManagementView.tsx, LoginScreen.tsx): Sal por usuario con comparación en tiempo constante, eliminación de fallback en texto plano, fin de resets silenciosos a clave por defecto y purga de contraseñas Base64 en localStorage.',
      'Motores Financieros y Fechas (forecastService.ts, calculations.ts, dateUtils.ts, store.tsx): Fix de 0.125 -> 125 en parseFlexibleNumber, limpieza de US$ en safeParseFloat, precisión sub-1% en Goal Seek/Auditoría, filtros por año en CURRENT_MONTH/Q1-YYYY y uso correcto de getUTCMonth().',
    ],
  },
  {
    version: '2.26.2',
    date: '2026-11-25',
    commit: 'security-edge-firestore-and-storage-persistence-hardening',
    title: 'Endurecimiento de Seguridad Edge/Firestore y Blindaje de Persistencia Local/IDB/SQLite',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Seguridad Edge y Turnstile (functions/api/* y edgeCors.ts): Eliminado verify.js y failsafes cliente/servidor, CORS restringido a orígenes oficiales, prevención SSRF en authUrl de cisco-proxy.ts y fail-closed en geo-auth.ts.',
      'Protección 2FA Admin Override (send-2fa-otp.ts y UserManagementView.tsx): Validación obligatoria de credenciales de Administrador o secreto de servidor, comparación HMAC en tiempo constante y escape HTML en correos.',
      'Reglas Firestore Endurecidas (firestore.rules): Eliminado delete abierto en Forecast, inmutabilidad v0_RAW en subcolecciones, allowlists de campos (hasOnly/affectedKeys) y límites anti-DoS en las 13 colecciones.',
      'Cero Pérdida en Storage, Partners, Backups y SQLite (modernStorageEngine.ts, usePartnerDatabase.ts, databaseBackupManager.ts, sqliteStorageEngine.ts): Hidratación IDB para catálogos >20 KB, migración segura idb_fallback_*, recuperación de OPFS corrupto y flush al cerrar pestaña.',
    ],
  },
  {
    version: '2.26.1',
    date: '2026-11-25',
    commit: 'fix-dsv-saas-xaas-exclusion-and-diagnostic',
    title: 'Protección Anti-Rechazo DSV para SKUs SaaS / XaaS (SAAS SKU NOT ELIGIBLE FOR DSV)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Exclusión Automática Anti-Rechazo DSV (dsvEngine.ts): Detecta SKUs con SKU IDENTIFIER = XAAS (ej. LIC-CW-E) que Cisco DSV rechaza con "SAAS SKU NOT ELIGIBLE FOR DSV" (WPL $0.00) y los excluye por defecto para evitar errores de carga.',
      'Visibilidad y Control Manual (DsvView.tsx y DsvModal.tsx): Muestra alerta proactiva explicativa y traslada los ítems SaaS a la sección de descartados con su precio real y botón "+ Incluir en DSV" por si se requiere forzarlos.',
      'Blindaje de Parser (dsvBomParser.ts): Captura BILLING MODEL (Prepaid Term) y protege DURATION LIST PRICE contra colisión con ORIGINAL DURATION LIST PRICE.',
      'Suite de Pruebas (tests/dsvSaasExclusionAndDiagnostic.test.ts): Valida fórmulas matemáticas exactas y exclusión automática sobre el Deal 86803728.',
    ],
  },
  {
    version: '2.26.0',
    date: '2026-11-22',
    commit: 'feat-cisco-orders-api-tracking-bo',
    title: 'Integración de Seguimiento Satelital y Tracking de Órdenes Cisco API (Módulo BO)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Seguimiento Satelital de Órdenes Cisco (ciscoOrdersService.ts): Conexión directa M2M con Cisco Orders API para consultar el estado en planta de fabricación, ESD, despacho y números de serie físicos de los equipos.',
      'Gobernanza Estricta de Solo Lectura: Operación 100% de consulta y visualización logística sin compras ni mutaciones comerciales en Cisco CCW.',
      'Normalización de Courier y Guía: Reconocimiento automático de FedEx, UPS y DHL con enlaces directos de rastreo satelital.',
      'Modal de Sincronización en BO (CiscoOrderTrackingSyncModal.tsx): Actualiza la etapa BO, fechas y genera una entrada en la bitácora con 1 solo clic desde el tablero Kanban o vista de Tabla.',
      'Suite de Pruebas Automatizadas (tests/ciscoOrderTracking.test.ts): 100% de cobertura en mapeo de estados, transportistas y seriales.',
    ],
  },
  {
    version: '2.25.1',
    date: '2026-11-22',
    commit: 'fix-cisco-api-gateway-pending-approval-diagnostics',
    title: 'Diagnóstico y Mensajería Proactiva de Estado de Aprobación en Cisco API Gateway',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Diagnóstico de Aprobación Cisco (ciscoCommerceService.ts): Detección precisa de respuestas HTTP 403, 404 y 503 devueltas por el API Gateway de Cisco mientras una aplicación registrada está en revisión de aprobación.',
      'Mensajes de Estado Proactivos en UI: Informa al usuario con exactitud que las credenciales están activas pero el permiso del endpoint está en proceso de revisión por parte de Cisco IT.',
    ],
  },
  {
    version: '2.25.0',
    date: '2026-11-22',
    commit: 'feat-cisco-modern-commerce-graphql-api-lead-times',
    title: 'Integración Oficial con Cisco Modern Commerce GraphQL API y Tiempos de Entrega (Lead Times)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Integración Directa M2M con Cisco Modern Commerce (ciscoCommerceService.ts): Conexión mediante OAuth2 Client Credentials con la API GraphQL oficial de Cisco (it-developer.cisco.com), soportando entornos Sandbox (POE en capitest.cisco.com) y Producción (PROD en capi.cisco.com).',
      'Extracción Oficial de Tiempos de Entrega (Lead Time): Obtención de leadTime por SKU (measurement y unitOfMeasure) y cálculo del tiempo total de entrega de la solución ("The longest line wins") con ajuste de tránsito aduanero chileno de Intcomex (+2 semanas).',
      'Reconstrucción de Jerarquía Madre-Hijo (BOM): Mapeo multinivel (1.0, 1.0.1, etc.) identificando relaciones de componentes dependientes y cálculo financiero con márgenes comerciales automáticos.',
      'Modal de Importación en la Nube (CiscoCloudEstimateImportModal.tsx): Permite importar cotizaciones oficiales directamente por ID (ej. OI161111385UO) desde el Navbar o pantalla de carga sin descargar archivos Excel de CCW.',
      'Proxy Seguro Cloudflare (cisco-proxy.ts): Enrutamiento seguro para consultas GraphQL autenticadas con protección de tokens y whitelist de hosts Cisco.',
      'Suite de Pruebas Unitarias (tests/ciscoModernCommerceApi.test.ts): Verificación completa al 100% del mapeo de entidades, jerarquías de líneas y cálculo de Lead Time global.',
    ],
  },
  {
    version: '2.24.3',
    date: '2026-11-22',
    commit: 'fix-remove-target-margin-from-client-quote-share',
    title: 'Confidencialidad Comercial: Exclusión Estricta de Margen Objetivo en Resumen para Compartir / Copiar Cotizaciones',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Blindaje de Confidencialidad Comercial (mobileShareHelper.ts): Eliminada la exposición de "📈 Margen Objetivo" en el resumen de cotización comercial generado para compartir vía WhatsApp, correo o portapapeles, protegiendo las cifras internas del distribuidor ante clientes finales y canales.',
      'Saneamiento de Enlace en Compartición Nativa (Web Share API): Corregida la duplicación de URL en WhatsApp y hojas de compartir móviles donde la plataforma anexaba dos veces el enlace institucional al final del mensaje.',
      'Desacople en Barra Rápida Móvil (MobileStickyBar.tsx): Eliminada la inyección de margen comercial en el objeto de datos de compartición, manteniendo el indicador de margen únicamente visible en la pantalla para el PM / vendedor cuando no está en Modo Cliente.',
      'Suite de Pruebas Automatizadas Dedicada (tests/mobileShareHelper.test.ts): Valida que ningún resumen compartido o copiado al portapapeles contenga la palabra "Margen", "Margen Objetivo" ni porcentajes internos, y verifica la presencia de enlace único.',
    ],
  },
  {
    version: '2.24.2',
    date: '2026-11-20',
    commit: 'feat-bo-capitalize-partner-client-title-case',
    title: 'Capitalización Obligatoria de Primera Letra (Title Case) en Partner y Cliente Final (Módulo BO)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Normalización Title Case (capitalizeBusinessName en boEmailHelper.ts): Garantiza que cada palabra del nombre del Partner y Cliente Final inicie con letra Mayúscula, resolviendo entradas en minúsculas sostenidas o mayúsculas CCW sin perder siglas como S.A., SpA, LTDA o IBM.',
      'Auto-Capitalización en Formulario BO (BoRequestModal.tsx): Formateo automático de nombres al abrir el modal y en el evento onBlur de los campos de texto de la cabecera.',
      'Blindaje de Copiado y Correo Outlook: Inyección de los nombres debidamente capitalizados en la tabla HTML, texto plano, asunto y cuerpo de correo.',
      'Suite de Pruebas Unitarias (tests/boLineGrouping.test.ts): Añadido Test 7 con validación estricta de capitalización en 8 casos de prueba.',
    ],
  },
  {
    version: '2.24.1',
    date: '2026-11-20',
    commit: 'feat-bo-copy-partner-client-cross-reference',
    title: 'Cruce Comercial en Módulo BO: Inclusión de Partner y Cliente Final en Copiado de Tablas y Correo Outlook',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Ficha de Cruce Comercial Debajo de la Tabla BO (boEmailHelper.ts): Inclusión automática de una tarjeta de referencia comercial con Partner / Reseller, Cliente Final, Deal ID, Estimate ID y N° de OC al copiar tablas para Outlook (HTML enriquecido) y texto plano.',
      'Trazabilidad Total en Correo Electrónico: Permite identificar y cruzar de inmediato a qué cotización, partner y cliente final pertenece cada Back Order al intercambiar correos con Ventas Core o Compras.',
      'Cabecera Responsiva Editable en Solicitud BO (BoRequestModal.tsx): Incorporada entrada de texto para Partner / Reseller junto con Cliente Final en un grid de 5 columnas (Para, CC, Partner, Cliente Final y Totales).',
      'Sincronización en Apertura de Outlook y Bitácora Logística: El Partner y Cliente Final editados se integran automáticamente en el asunto, cuerpo de correo Outlook y seguimiento de órdenes BO.',
      'Validación en Suite de Pruebas Unitarias (tests/boLineGrouping.test.ts): Añadida prueba exhaustiva para certificar la inyección de la ficha de cruce comercial tanto en HTML como en texto plano.',
    ],
  },
  {
    version: '2.24.0',
    date: '2026-11-20',
    commit: 'fix-instant-login-startup-zero-latency-optimization',
    title: 'Optimización de Carga Inicial Ultrarrápida (<50ms): Aislamiento Total de Login, Huella O(1) de Bóvedas y PWA Diferida',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Aislamiento de Montaje No-Autenticado (App.tsx): Creación del componente AppContent como puerta de enlace estricta. Si el usuario no ha iniciado sesión (!currentUser), se renderiza inmediatamente LoginScreen sin montar el dashboard ni ejecutar ningún hook de cotizaciones, deals o backorders.',
      'Cero Sobrecarga de Bóvedas en Arranque: Erradicada la ejecución de useEstimatesMirror, useDealReminderAlerts, getBoTrackings, getFeedbackTickets y getOfflineQueueSummary antes del login, eliminando el congelamiento previo al ingreso.',
      'Huella Digital O(1) en useEstimatesMirror (useEstimatesMirror.ts): Sustituida la concatenación de cadenas JSON de 10-20 MB por una huella ultrarrápida basada en longitud y hashes de borde, reduciendo la recolección de basura (GC) y liberando el hilo principal.',
      'Reducción de 3 MB en el Bundle JavaScript (brandingLogos.ts): Extracción de imágenes base64 incrustadas hacia archivos estáticos independientes (cisco-seal.png e intcomex-logo.png en public/), acelerando la descarga y parseo de V8 en más del 50%.',
      'Registro No-Bloqueante del Service Worker (main.tsx & public/sw.js): El Service Worker ahora se registra vía requestIdleCallback en segundo plano sin competir con el renderizado inicial, purgando activos pesados del precaching inicial.',
      'Eliminación de Scripts Terceros Bloqueantes (index.html): Retirado el script externo síncrono de Turnstile del <head>, convirtiéndolo en carga dinámica bajo demanda únicamente si un componente lo requiere.',
      'Protección con Timeout en Geolocalización (twoFactorService.ts): Añadido AbortSignal.timeout(1500) para prevenir demoras en verificaciones de geolocalización o conexiones lentas.',
      'Nueva Suite de Pruebas Automatizadas (tests/instantLoginStartupOptimization.test.ts): Valida el renderizado directo de LoginScreen, la huella O(1), el Service Worker diferido y la eliminación de sobrecostos de arranque (48 suites pasando al 100%).',
    ],
  },
  {
    version: '2.23.0',
    date: '2026-11-20',
    commit: 'feat-virtualization-presets-user-pm-catalog-telemetry',
    title: 'Virtualización 60 FPS, Vista Individual por Cuenta, Presets Guardados, Catálogos en Gigabytes y Telemetría',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Vista Individual por Defecto según Cuenta (userNameUtils.ts): Detección automática del PM de la sesión actual (Mauricio, Raul, Marta, Johana). Al ingresar a Pipeline o Forecast se carga automáticamente tu pipeline individual con selector rápido para alternar a Vista General.',
      'Gestor de Presets y Vistas Guardadas (FilterPresetsBar.tsx & filterPresetsManager.ts): Barra interactiva con filtros guardados de fábrica y capacidad para guardar cualquier combinación personalizada de filtros con nombre.',
      'Virtualización Nativa de Listas a 60 FPS (useVirtualList.ts): Hook de alto rendimiento sin librerías externas pesadas. Renderiza únicamente filas visibles con espaciadores paddingTop/Bottom exactos en Pipeline, Forecast e Historial de Cotizaciones.',
      'Caché de Catálogos Maestros y Capacidad en Gigabytes (masterCatalogCache.ts): Auditoría que demuestra que IndexedDB soporta entre 50 GB y 250 GB+ (60%-80% del disco libre), respaldado en disco por SQLite WASM con OPFS directo, con precarga sub-10ms de cables DAC/AOC, semillas y dominios Cisco.',
      'Telemetría de Rendimiento en Tiempo Real (performanceTelemetry.ts): Monitoreo continuo de FPS (~60 FPS), latencias de render, nodos DOM y memoria JS Heap con tarjeta interactiva en el Monitor de Salud y botón de optimización en caliente.',
      'Nueva Suite de Pruebas Automatizadas (tests/virtualizationPresetsCatalogTelemetry.test.ts): Valida mapeo de usuarios, presets, matemática de virtualización, cuotas de almacenamiento y telemetría (47 suites pasando al 100%).',
    ],
  },
  {
    version: '2.22.0',
    date: '2026-11-19',
    commit: 'feat-toast-offline-conflict-resolution-pwa-sw',
    title: 'Sistema Unificado de Notificaciones Toast, Detección de Conflictos Offline y Service Worker PWA',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Sistema Centralizado de Notificaciones Toast (ToastContext.tsx): Proveedor global ToastProvider y hook useToast con cola de alertas apiladas, temporizador por severidad (success, error, warning, info) y botón de cierre ergonómico.',
      'Despachador Desacoplado triggerGlobalToast: Permite disparar toasts desde cualquier servicio o módulo no-React mediante el evento nativo cisco-toast.',
      'Refactorización Integral de Vistas: Eliminados estados locales duplicados y banners redundantes en DashboardView, EstimatesHistoryView, InteractiveTable, UserManagementView, DealReminderView, ExcelSheetPreview y MobileStickyBar.',
      'Detección Proactiva de Conflictos Offline (offlineConflictDetector.ts): Compara marcas de tiempo y versiones locales con la nube para evitar sobreescrituras accidentales en la cola de sincronización diferida.',
      'Modal de Resolución de Conflictos (OfflineConflictModal.tsx): Comparativa visual lado a lado con 3 opciones de resolución: Bifurcar Versión (vN+1, cero pérdida de datos), Sobrescribir Nube o Conservar Nube.',
      'Service Worker PWA Offline Real (public/sw.js & serviceWorkerManager.ts): Caché estática Cache-First y navegación Network-First con fallback offline, preservando la exclusión de APIs de nube y habilitando instalación en móviles y tablets.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/toastAndOfflineConflictAndPwa.test.ts): Valida la interoperabilidad del Toast centralizado, la bifurcación/resolución de conflictos offline y la integridad del Service Worker (46 suites pasando al 100%).',
    ],
  },
  {
    version: '2.21.0',
    date: '2026-11-19',
    commit: 'feat-user-short-first-name-compact-table-cell-fit',
    title: 'Optimización y Ajuste de Celdas: Nombres de Pila Concisos en Toda la Plataforma',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Formateador Universal de Nombres (userNameUtils.ts): Implementación de la utilidad global formatShortUserFirstName y getShortDisplayName para normalizar nombres extensos, cargos y cuentas administrativas a nombres de pila directos y legibles (ej. "Mauricio Skill (Administrador)" -> "Mauricio", "Luis Burgos" -> "Luis", "Johana Valencia" -> "Johana", "Marta Adasme" -> "Marta", "Raul Cuevas" -> "Raul").',
      'Optimización de Celdas en Historial de Cotizaciones CCW y Órdenes DSV (EstimatesHistoryView.tsx): La columna "Creado Por" ahora renderiza exclusivamente el primer nombre conciso con avatar de iniciales optimizado, garantizando que las tablas se ajusten sin desbordar ni recortar texto en cualquier resolución de pantalla o laptop.',
      'Preservación de Auditoría con Tooltip Nativo: El nombre completo original, rol en el sistema y nombre de usuario se mantienen accesibles en el atributo nativo title de la celda al pasar el cursor.',
      'Normalización al Guardar en la Nube y Base de Datos (store.tsx, DsvModal.tsx, DsvView.tsx): Al guardar un nuevo Estimate o generar una orden DSV, el campo creator.fullName se almacena de forma concisa manteniendo perfecta trazabilidad y búsquedas multicriterio.',
      'Homologación en Módulos Comerciales y Logísticos: Adaptación integral de la visualización en Pipeline Comercial (columna y tarjetas Kanban de PM Responsable), Forecast Comercial (columna pmResponsable de las 36 columnas oficiales), Historial Individual BO y Dashboard Analítico.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/userFirstNameCellFit.test.ts): Valida la normalización de usuarios conocidos, nombres compuestos generales, tolerancia a nulos y longitud acotada (<= 12 caracteres) para el ajuste ergonómico de celdas (45 suites pasando al 100%).',
    ],
  },
  {
    version: '2.20.0',
    date: '2026-11-18',
    commit: 'feat-dsv-auto-save-persistence-armor-bo-individual-history',
    title: 'Auto-Guardado Permanente en Historial DSV, Blindaje de BD y Nuevo Módulo de Historial Individual BO',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Auto-Guardado Obligatorio en Historial de Órdenes DSV (DsvModal.tsx y DsvView.tsx): Corrección estructural en el flujo de exportación DSV donde la generación del archivo Excel de 48 columnas ahora invoca de forma automática e inmediata saveDsvToCloud(...) y syncBoOrderFromDsvRecord(...), garantizando que toda gestión DSV quede registrada permanentemente en el historial compartido y en el tablero logístico sin requerir acciones manuales adicionales.',
      'Blindaje Anti-Purga y Cero Pérdida de BD en DSV (firestoreService.ts): Corrección de la eliminación de caché al superar 20 KB. Persistencia con caché en memoria, hidratación desde IndexedDB y respaldo dual.',
      'Nuevo Módulo de Historial Individual de Órdenes BO (BoIndividualHistoryView.tsx): Creación de una pestaña principal dedicada en Tracking BO para la auditoría y consulta detallada de todas las órdenes BO generadas, complementando el cruce de datos y el flujo Kanban con fichas de detalle completas, desglose financiero, resumen de despacho y bitácora de notas históricas.',
      'Filtro Mensual por Defecto con Avance Continuo y Selector Histórico: El nuevo módulo de historial individual BO se abre por defecto en el mes actual y permite alternar fluidamente entre meses específicos, vista histórica completa, filtros por Partner, Bodega (E1 Física vs ED Digital) y Etapa Logística.',
      'Adaptabilidad Multiresolución con Zoom Local en Historial BO: Integración de TableDensityZoomControls y useTableDensityAndZoom en BoIndividualHistoryView para ajuste automático a cualquier tamaño de pantalla, con controles de densidad (Auto-Fit, Compacto, Estándar) y zoom porcentual sin afectar el navegador.',
      'Protección Anti-Pérdida de BD en Seguimiento BO (boTrackingService.ts): Implementación de bóveda permanente LOCAL_BO_TRACKING_VAULT_KEY y auto-hidratación que impide que las órdenes BO se vacíen ante caídas de red, reinicios de caché o modo offline.',
      'Exportación Integral a Excel y CSV del Historial BO: Descarga estructurada en 1 clic de todas las órdenes BO filtradas con sus métricas financieras, márgenes, estados de courier y enlaces de tracking.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/dsvBoHistoryPersistenceArmor.test.ts): Valida la disponibilidad de semillas maestras, auto-guardado en exportación DSV, resiliencia ante grandes volúmenes de datos, orden cronológico y filtros del historial BO (44 suites de prueba pasando al 100%).',
    ],
  },
  {
    version: '2.19.0',
    date: '2026-11-18',
    commit: 'feat-dsv-excluded-items-panel-and-force-include',
    title: 'Visibilidad de P/N Excluidos del DSV y Opción Ergonómica de Inclusión Forzada (Estilo BO)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Visibilidad Completa de P/N Descartados / Excluidos del DSV: Implementación de la sección desplegable con diseño ergonómico homologado al módulo BO (Back Order), permitiendo a los usuarios visualizar con total transparencia todas las líneas con precio de lista $0.00 USD, componentes o licencias sin costo del BOM que originalmente no entran en la plantilla DSV de 48 columnas.',
      'Control de Inclusión Opcional en 1 Clic (+ Incluir en DSV): Cada línea descartada cuenta con un botón interactivo para forzar su inclusión en el DSV si el negocio así lo requiere, con opción complementaria "Incluir Todos en DSV" y "Restaurar Exclusiones".',
      'Preservación Estricta de la Lógica Financiera y Cálculos: Las fórmulas matemáticas consolidadas de precios (Hardware -42%, Suscripciones, Servicios y Contratos CON-) se mantienen 100% inalteradas. Para los ítems forzados de costo $0, el motor calcula rigurosamente $0.00 USD en Reported Unit Price (Col J) y Reported Net Price (Col K) sin corromper totales ni producir valores anómalos.',
      'Identificación Visual y Descarte Reversible: Las líneas forzadas en la tabla activa se identifican con la insignia ámbar "+ Forzado" y disponen del botón "Quitar" para revertir la inclusión y devolverlas al panel de descartados de forma inmediata.',
      'Exportación en Archivo CSV de P/N Descartados: Botón directo para descargar en UTF-8 con BOM la lista detallada de componentes excluidos (Línea, Part Number, Descripción, Cantidad, List Price y Motivo de Exclusión).',
      'Integración Reactiva en Modal de Exportación (DsvModal): El diálogo de generación DSV refleja en tiempo real los ítems forzados (+X forzados), recalcula métricas válidas/descartadas y ofrece un visor interactivo de P/N descartados previo a la descarga de la matriz de 48 columnas.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/dsvExcludedItemsVisualAndForceInclude.test.ts): Valida la clasificación de valor cero, exclusión por defecto, inclusión forzada individual y masiva, preservación financiera y componentes visuales en DsvView y DsvModal (43 suites de prueba pasando al 100%).',
    ],
  },
  {
    version: '2.18.0',
    date: '2026-11-18',
    commit: 'feat-multi-screen-auto-fit-resolution-optimization',
    title: 'Auto-Ajuste Inteligente Multiresolución, Densidad Adaptativa y Zoom Local en Todos los Módulos',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Hook Universal de Densidad y Zoom (useTableDensityAndZoom): Centraliza la lógica adaptativa con detección automática de pantalla en tiempo de ejecución (isSmallScreen < 1440px), 3 modos de densidad (Auto-Fit inteligente, Compacto para laptops y Estándar para pantallas amplias) y zoom local clampeado entre 75% y 115% con persistencia en localStorage.',
      'Control Visual Unificado (TableDensityZoomControls): Componente interactivo y responsivo integrado en las barras de herramientas de todos los módulos, permitiendo alternar densidad y ajustar el zoom de tablas con botones dedicados ([-], %, [+]) sin alterar el zoom general del navegador ni del sistema operativo Windows.',
      'Forecast Comercial Cisco & Intcomex (36 columnas): Integración de auto-ajuste y zoom local con estilo emerald, reducción drástica de espaciado en celdas y cabeceras, tarjetas KPI adaptativas en grilla flexible (2 cols en móvil, 3 en tablet y 6 en desktop) y filtros con auto-envoltura limpia.',
      'Pipeline Comercial & Oportunidades: Soporte completo de densidad dinámica y zoom tanto en vista Tabla (18 columnas) como en tablero Kanban de 5 columnas, con barra de filtros no rompible y KPIs fluidos con badge de etapa.',
      'Back Order Tracking (Órdenes Intcomex & Cisco): Zoom local y densidad ceñida integrados en vista Tabla y Kanban, optimizando la visibilidad de los 14 estados y previniendo desbordes en laptops de 1366x768 o 1080p escalados al 125%/150%.',
      'Cotizador Cisco CCW & Summary Cards: Densidad compacta/auto en la tabla virtualizada de 12 columnas y tipografía fluida en las tarjetas de resumen (text-lg sm:text-xl xl:text-2xl) para montos grandes en USD/CLP/UF sin cortes ni truncamientos indeseados.',
      'Cotizador CCW-R de Servicios & SmartNet: Densidad adaptativa y control de zoom en vista de cotización de servicios, ribbon de métricas optimizado y tablas de ítems ceñidas.',
      'Demanda & Stock E1 y Generador DSV: Controles de zoom y densidad aplicados a la consulta de almacenes y a la tabla de vista previa de 48 columnas DSV, eliminando scroll horizontal descontrolado.',
      'Preventa IA ConfiguriAtor: Reorganización fluida a 2 columnas apilables limpiamente en pantallas < 1280px (columna de chat e histórico a ancho completo en laptops) con min-w-0 para evitar compresión excesiva.',
      'Blindaje Estructural en Layout Principal (App.tsx & Navbar): Eliminado de raíz el desborde horizontal de la ventana completa mediante min-w-0 y overflow-x-hidden en <main>, con textos secundarios condensados en Navbar para evitar saltos verticales en pantallas compactas.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/multiScreenResolutionAutoFit.test.ts): Valida los modos de densidad, el rango de zoom, el hook, el componente UI y la integración en los 9 módulos clave (42 suites de prueba del proyecto pasando al 100%).',
    ],
  },
  {
    version: '2.17.5',
    date: '2026-11-18',
    commit: 'fix-deduplicate-estimate-access-requests-and-notifications',
    title: 'Deduplicación Estricta de Solicitudes y Notificaciones de Permiso en Historial de Estimates',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Deduplicación Integral en Cruce de Storage Tiers: Corrección de fondo en useEstimatesMirror (mergeAndDeduplicateEstimates), donde la fusión de registros entre IndexedDB, Primary Cache y Vaults locales concatenaba arrays de accessRequests produciendo múltiples entradas idénticas para un mismo usuario. Ahora se utiliza deduplicateAccessRequests preservando estrictamente la solicitud más reciente.',
      'Blindaje de Notificaciones en Banners y Badges: getPendingAccessRequestsForUser y actionablePendingRequests aplican deduplicación estricta por par estimate-solicitante (estId::username), eliminando de raíz las tarjetas duplicadas en el banner del Historial y badges erróneos (contador 2 cuando debía ser 1).',
      'Protección contra Peticiones Concurrentes en UI: handleRequestAccess incorpora in-flight locking con requestingAccessKeys, inhabilitando el botón de solicitud mientras la petición está en curso y evitando disparos múltiples por doble-clic.',
      'Saneamiento Idempotente en Firestore Cloud: requestEstimateAccess y resolveEstimateAccessRequest purgan preventivamente cualquier registro previo del mismo usuario antes de guardar o sincronizar en Firestore.',
      'Auto-Curación Transparente: Al cargar el historial, cualquier registro local previo con solicitudes duplicadas se sanea de forma automática e inmediata en memoria y disco.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/estimateAccessNotificationDedup.test.ts): Valida la fusión de storage tiers, unicidad en notificaciones para el PM, bloqueo de solicitudes repetidas y resolución determinista (41 suites de prueba del proyecto pasando al 100%).',
    ],
  },
  {
    version: '2.17.4',
    date: '2026-11-18',
    commit: 'fix-login-clean-default-credentials-and-remove-pm-cisco',
    title: 'Erradicación de Usuario Predeterminado Residual y Soporte Transparente de Credenciales Guardadas en Pantalla de Login',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Erradicación Definitiva del Usuario Residual pm_cisco: Eliminado el valor de prueba predeterminado hardcodeado "pm_cisco" en FACTORY_DEFAULT_PLATFORM_CONFIG. Si no existen credenciales guardadas expresamente por el usuario, los campos "Usuario de Sistema" y "Contraseña" inician 100% limpios y vacíos.',
      'Saneamiento Automático de LocalStorage: Rutina de auto-curación integrada en getLocalPlatformConfig() que detecta al arrancar cualquier remanente legacy del usuario "pm_cisco" en localStorage y lo purga a cadena vacía, evitando que el administrador de contraseñas de navegadores (Chrome, Edge, WebView) autoinyecte credenciales ajenas.',
      'Soporte Transparente y Seguro de Credenciales Recordadas: Si el usuario activa "Recordar usuario en este computador", el sistema recuerda de forma segura y discreta su propio usuario y contraseña legítimos (ej. mskill), permitiendo ingreso rápido en 1 solo clic y autocompletado fluido.',
      'Purga Instantánea de Seguridad al Desmarcar: Si el usuario desmarca la casilla "Recordar usuario en este computador", tanto el usuario como el token de contraseña almacenados localmente se eliminan de inmediato del equipo.',
      'Aislamiento de Cambios de Usuario: Si el usuario modifica o borra el campo de usuario, la contraseña asociada se limpia de inmediato para evitar inconsistencias o intentos de acceso cruzado.',
      'Nueva Suite de Pruebas Unitarias Automatizadas (tests/savedCredentialsAndLoginClean.test.ts): Valida la inicialización limpia en blanco, auto-curación de datos residuales, retención segura de credenciales recordadas y purga inmediata (40 suites de prueba del proyecto pasando al 100%).',
    ],
  },
  {
    version: '2.17.3',
    date: '2026-11-18',
    commit: 'fix-responsive-auto-fit-table-layout-estimates-history',
    title: 'Auto-Ajuste Responsivo de Pantalla, Densidad Dinámica y Control de Zoom en Historial de Estimates',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Auto-Ajuste Responsivo de Pantalla (100% Fit): Rediseño integral del layout de la tabla en Historial de Cotizaciones CCW y Órdenes DSV, permitiendo que las 11 columnas completas se visualicen fluidamente en cualquier navegador y resolución de pantalla (laptops 1366x768, monitores 1080p y 2K/4K) sin necesidad de modificar el zoom del navegador.',
      'Optimización Ceñida de Espaciado (Padding Reduction): Reducción drástica del padding horizontal excesivo de celdas (de px-5 py-4 a px-2 py-2 / 2xl:px-3 2xl:py-2.5), recuperando más de 250px de espacio horizontal muerto en la tabla.',
      'Apilamiento Ergonómico en Columna Estimate / Deal ID: Reorganización visual vertical de la primera columna dividida en dos filas concisas (Fila 1: Link CCW + versión vX; Fila 2: Insignia de privacidad + Deal ID), acotando el ancho mínimo sin pérdida de legibilidad ni desborde.',
      'Selector de Densidad Visual (Auto-Fit, Compacto, Estándar): Incorporado en la barra superior un selector de densidad persistente en localStorage para que el usuario pueda conmutar según su dispositivo (Auto-Fit para adaptación inteligente, Compacto para laptops con pantallas pequeñas, y Estándar para monitores amplios).',
      'Controles de Zoom Local de Tabla Integrados (75% a 115%): Botones dedicados [-] [+] y porcentaje numérico en la propia interfaz para escalar exclusivamente el contenido de la tabla a voluntad del usuario, sin alterar el zoom general de Windows ni del navegador.',
      'Consistencia en Órdenes DSV: Aplicada la misma ergonomía responsiva a las 9 columnas de la tabla de órdenes DSV.',
      'Nueva Suite de Pruebas Unitarias (tests/estimatesHistoryResponsiveLayout.test.ts): Valida la ergonomía de celdas, apilamiento de Deal/Estimate, persistencia de densidad, controles de zoom local y cobertura de 11 columnas CCW y 9 columnas DSV (39 suites pasando al 100%).',
    ],
  },
  {
    version: '2.17.2',
    date: '2026-11-18',
    commit: 'feat-strict-offline-privacy-consent-armor-and-mobile-version-updates',
    title: 'Blindaje Estricto de Privacidad Offline, Consentimiento de Subida Nube y Actualización de Versión Mobile',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Confirmación de Aislamiento 100% Offline: Verificado y blindado que en Modo Offline todos los módulos (Cotizador CCW, CCW-R, DSV, Tracking BO, Pipeline Comercial, Forecast Comercial y Base de Partners) operan de manera estrictamente local en SQLite / OPFS e IndexedDB sin comunicarse ni enviar datos a Firestore.',
      'Únicas Funciones Conectadas a la Red: Confirmado que únicamente permanecen habilitadas online: 1) Verificación y descarga de Actualizaciones desde CDN Cloudflare, 2) Autenticación segura de credenciales contra Firestore Cloud (sin contraseñas guardadas en el PC), y 3) Modelos de IA en vivo de Preventa IA (Gemini API) previa confirmación.',
      'Cero Subidas sin Consentimiento Explícito: Eliminado de raíz el vaciado automático de la cola offline al recuperar conexión a Internet o conmutar de offline a online. Los registros encolados se mantienen seguros en el PC hasta que el usuario decida y autorice manualmente su subida desde el modal de sincronización.',
      'Guardas de Consentimiento en flushOfflineQueue: La función de sincronización exige el parámetro hasUserConsent para procesar cualquier registro hacia la nube, rechazando intentos automáticos en segundo plano.',
      'Actualización Integral de la Versión Mobile: MobileBottomNav actualizado renombrando el módulo de IA a "Preventa IA" (pestaña 2 con icono Bot e insignia "IA").',
      'Cajón Móvil (MobileMenuDrawer) Enriquecido: Incorporados los módulos "Demanda & Stock E1" (Bodega E1 Santiago), "Monitor de Salud & SQLite" (diagnóstico de almacenamiento WASM y VACUUM) y "Preventa IA", junto con el indicador interactivo del estado Offline / Online en el encabezado móvil.',
      'Nueva Suite de Pruebas Unitarias (tests/offlineConsentAndMobileVersion.test.ts): Cobertura del 100% en aislamiento offline, rechazo de subidas no consentidas, preservación de cola local tras reconexión y navegación móvil (38 suites de tests aprobadas al 100%).',
    ],
  },
  {
    version: '2.17.1',
    date: '2026-11-17',
    commit: 'feat-dynamic-monthly-default-filters-pipeline-forecast-estimates',
    title: 'Filtros Dinámicos Mensuales por Defecto en Pipeline, Forecast e Historial con Soporte de Trimestres (Q) y Año',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Apertura Mensual Dinámica por Defecto: Pipeline Comercial, Forecast Comercial e Historial de Estimates ahora se inicializan y abren automáticamente en el Mes Actual del calendario (ej. Noviembre 2026), garantizando una experiencia visual limpia, ordenada y enfocada en el periodo en curso.',
      'Transición Automática Mes a Mes: La plataforma calcula en tiempo de ejecución el mes actual según el reloj del sistema; cuando el calendario avanza de mes, la vista por defecto progresa automáticamente al siguiente mes sin requerir ajustes manuales.',
      'Soporte Completo de Periodos Comerciales: Los selectores de filtro ahora permiten alternar fluidamente entre Mes Actual, Todos los Meses (Histórico Completo), Trimestres (Q1: Ene-Mar, Q2: Abr-Jun, Q3: Jul-Sep, Q4: Oct-Dic), Meses individuales y Año Actual.',
      'Evaluador Temporal Universal (matchesPeriodFilter): Función unificada en dateUtils capaz de correlacionar fechas en formato ISO, nombres de mes en español, claves YYYY-MM, trimestres y números de serie de Excel con el periodo comercial seleccionado.',
      'Acción Rápida en Estado Vacío: Si el mes actual aún no contiene registros en Pipeline, Forecast o Historial, se despliega un botón inteligente para conmutar a "Ver todos los meses / histórico completo" en 1 solo clic.',
      'Nueva Suite de Pruebas Unitarias (tests/commercialPeriodFiltering.test.ts): Valida la resolución dinámica de fechas, filtrado mensual, trimestral y anual en Pipeline y Forecast, con 37 suites de pruebas del proyecto pasando al 100%.',
    ],
  },
  {
    version: '2.17.0',
    date: '2026-11-17',
    commit: 'feat-relational-sqlite-wasm-opfs-storage-engine',
    title: 'Migración a Motor Relacional SQLite Oficial vía WebAssembly (WASM) y Persistencia en Disco OPFS',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Migración de Motor de Base de Datos: Implementado el motor relacional oficial SQLite v3 compilado a WebAssembly (WASM) con persistencia física en disco mediante OPFS (Origin Private File System).',
      'Eliminación de la Saturación de LocalStorage (5 MB): Los catálogos masivos, cotizaciones CCW/CCW-R, historial, pipeline comercial y forecast se almacenan directamente en la base de datos relacional SQLite (cisco_automated.sqlite), manteniendo LocalStorage limpio (< 100 KB) para parámetros rápidos de UI.',
      'Tablas Relacionales Nativas: Creados esquemas oficiales en SQLite para cisco_kv_store, cisco_estimates, cisco_pipeline_deals, cisco_forecast_records, cisco_offline_queue y cisco_system_metadata con índices optimizados.',
      'Consultas SQL en Microsegundos: Soporte para sentencias SQL transaccionales (SELECT, INSERT OR REPLACE, WHERE, GROUP BY, SUM, VACUUM) ejecutadas directamente en el cliente en microsegundos sin latencia de red.',
      'Descarga de Base de Datos SQLite (.sqlite) en 1 Clic: Incorporado en el Monitor de Salud el botón para descargar una copia binaria completa (.sqlite) para auditoría, respaldo o apertura en herramientas como DB Browser for SQLite, DBeaver o scripts en Python.',
      'Optimización VACUUM en Caliente: Botón de compactación y desfragmentación de páginas SQLite para liberar espacio en disco en tiempo real.',
      'Adaptador Unificado Transparente: indexedDbStorage se actualizó para utilizar SQLite WASM como almacenamiento de Nivel 1 (Tier 1), manteniendo total compatibilidad hacia atrás con todos los módulos de la plataforma.',
      'Monitor de Salud Actualizado a SQLite: La tarjeta de almacenamiento local ahora exhibe el estado del motor SQLite (WASM / OPFS) en verde ÓPTIMO, eliminando el semáforo en rojo o degradado.',
      'Nueva Suite de Pruebas Unitarias Automatizadas: Creada tests/sqliteStorageEngine.test.ts con 100% de éxito en CRUD, esquemas relacionales, VACUUM, exportación binaria y diagnóstico de salud.',
    ],
  },
  {
    version: '2.16.2',
    date: '2026-11-17',
    commit: 'fix-commercial-dates-excel-serial-resolution-and-formatting',
    title: 'Resolución Universal de Fechas Comerciales y Conversión Automática de Números de Serie de Excel',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Resolución de Fechas de Excel (Seriales Numéricos): Resuelto el problema visual donde las columnas Fecha de Levantamiento y Fecha de Cotización mostraban números enteros de Excel (ej. 46252, 45846, 45978) en lugar de fechas legibles.',
      'Conversión Matemática Exacta (1900 Date System): Implementado algoritmo universal formatCommercialDate que calcula con precisión atómica el año, mes y día (UTC) de cualquier serial de Excel (46252 -> 18/08/2026, 45846 -> 08/07/2025, 45978 -> 17/11/2025).',
      'Normalización Integral en Tabla de Forecast Comercial (36 Columnas): ForecastView ahora aplica formatCommercialDate en todas las columnas temporales (Fecha Levantamiento, Fecha Cotización, Submitted Date, Price Protection Expiry Date y Mes Facturación si es serial).',
      'Soporte Universal en Pipeline Comercial & Modales: PipelineView, PipelineDealModal y ForecastModal ahora normalizan y renderizan siempre fechas en formato DD/MM/YYYY y DD-MM-YYYY, evitando inputs rotos o números crudos.',
      'Saneamiento Automático al Importar Planillas Excel: importForecastFromExcel e importPipelineFromExcel ahora convierten los seriales numéricos de Excel a fechas válidas en el momento de la ingesta.',
      'Nueva Suite de Pruebas Unitarias Automatizadas: Creada suite tests/commercialDateFormatting.test.ts con 100% de éxito en la conversión de seriales de Excel y formatos mixtos (35 suites del proyecto pasando al 100%).',
    ],
  },
  {
    version: '2.16.1',
    date: '2026-11-17',
    commit: 'fix-pipeline-forecast-persistence-armor-and-auto-hydration',
    title: 'Blindaje Absoluto de Persistencia y Auto-Hidratación Infalible de Pipeline Comercial y Forecast Comercial',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Blindaje Anti-Pérdida en Pipeline y Forecast: Resuelto el problema visual donde el Pipeline Comercial y Forecast Comercial quedaban en 0 deals / $0 USD al compilar actualizaciones o al operar en Modo Offline.',
      'Auto-Hidratación Infalible de Catálogos Maestros: Si por purga de almacenamiento local, cambio de versión o caché vacía los registros locales están en 0, el motor auto-hidrata de inmediato los 70 deals oficiales de Pipeline (~$21.8M USD) y los 158 registros oficiales de Forecast Intcomex.',
      'Resolución del Bloqueo por alreadySeeded: Se corrigió la condición restrictiva en pipelineStorage y forecastStorage que impedía recargar las semillas maestras cuando la clave de inicialización persistía pero los datos habían sido optimizados o depurados.',
      'Búsqueda Multi-Clave y Migración Segura en IndexedDB: readDurableDeals y readDurableRecords ahora inspeccionan tanto las claves canónicas con projectScope como las claves históricas y respaldos migrados por modernStorageEngine (STORES.KEYVAL).',
      'Protección de Datos en Reparación de Caché: repairStorageCache en healthService ahora respalda obligatoriamente cualquier colección masiva en IndexedDB antes de purgar LocalStorage, evitando la destrucción accidental de registros.',
      'Botón de Restauración de Catálogo Maestro en ForecastView: Se incorporó en la barra de herramientas el botón de restauración rápida para restablecer los 158 registros oficiales de Forecast con un solo clic.',
      'Nueva Suite de Pruebas Unitarias Automatizadas: Incorporado tests/pipelineForecastPersistenceArmor.test.ts, garantizando la persistencia duradera, auto-hidratación y preservación de datos ante purgas de caché.',
    ],
  },
  {
    version: '2.16.0',
    date: '2026-11-17',
    commit: 'feat-preventa-ia-competitor-homologation-comparison',
    title: 'Módulo Preventa IA: Comparativa Técnica de Homologación de Marcas Rivales y Rebranding Oficial',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Rebranding Oficial a "Preventa IA": El módulo anteriormente denominado "ConfigurIAtor" pasa a llamarse formalmente "Preventa IA" en toda la interfaz (barra lateral, encabezados, asistentes, tooltips y modales de conectividad).',
      'Comparativa Técnica de Homologación Lado a Lado: Al ingresar un equipo de otra marca (Aruba/HPE, Fortinet, Huawei, Dell, Juniper, Ubiquiti, MikroTik, Palo Alto o Extreme), el sistema despliega una tarjeta ejecutiva interactiva con la comparativa detallada de lo más relevante de cada equipo.',
      'Auditoría de 10 Criterios Clave: Evaluación técnica rigurosa de Arquitectura, Puertos de Acceso (Downlinks), Uplinks de Fibra (1G/10G), Presupuesto Eléctrico PoE (W), Nivel de Enrutamiento L2/L3, Rendimiento de Switching (Gbps/Mpps), Apilamiento Hardware (StackWise), Gestión Cloud, Fuente de Poder con Norma Chile (CAB-IT) y Garantía/Soporte Oficial Intcomex.',
      'Preservación del % de Homologación: Se mantiene y resalta visualmente el porcentaje de compatibilidad técnica (ej. 100% Homologado), asegurando certeza técnica inmediata para saber si el equipo está correctamente dimensionado.',
      'Veredicto Técnico y Dictamen Preventa: Redacción ejecutiva automática que valida la viabilidad del reemplazo y lista las ventajas clave de Cisco para licitaciones y propuestas comerciales.',
      'Copiado Rápido para Propuestas: Botón directo "Copiar Comparativa" que genera un informe estructurado listo para pegar en correos Outlook, cotizaciones formales o pliegos de licitación.',
      'Detección Automática Multi-Marca: Motor inteligente que reconoce automáticamente modelos por Part Number (ej. JL726A, FG-60F, S5735-L48P4X) o mediante lenguaje natural.',
      'Suite de Pruebas Unitarias al 100%: Incorporada la suite tests/preventaIaHomologation.test.ts con 33 suites de pruebas automatizadas aprobadas con éxito.',
    ],
  },
  {
    version: '2.15.3',
    date: '2026-11-17',
    commit: 'fix-silent-cloud-auth-and-remove-login-legends',
    title: 'Validación de Credenciales 100% Silenciosa en la Nube y Retiro de Leyendas en Pantalla de Login',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Validación de Credenciales 100% Silenciosa: Eliminación de la leyenda visual "Validación 100% en Firestore Cloud. Las contraseñas no se almacenan en el PC." al pie del formulario de inicio de sesión.',
      'Seguridad Sin Rastros Locales: Las contraseñas y hashes continúan verificándose con máxima seguridad directamente contra Firestore Cloud y excluyéndose por completo del almacenamiento local del PC de manera completamente silenciosa y transparente.',
      'Autenticación Discreta en Modo Offline: Si el equipo tiene activado el perfil de "Modo Offline" pero cuenta con conexión a Internet, el login valida las credenciales de forma silenciosa en la nube sin mostrar avisos de advertencia ni bloquear al usuario.',
      'Preservación del Modo Offline: Tras iniciar sesión exitosamente, la aplicación mantiene el Modo Offline configurado por el usuario en su equipo para que continúe operando localmente sin fricción.',
      'Retiro de Banner de Advertencia Bloqueante: Se eliminó el cuadro de advertencia "Por motivos de seguridad y privacidad, la validación de credenciales se realiza directamente en la nube. Conéctate a internet para iniciar sesión.", mostrando un mensaje limpio y conciso únicamente si el equipo carece físicamente de red.',
      'Compatibilidad Total con Pruebas Unitarias: Las 32 suites de pruebas unitarias automatizadas del proyecto continúan pasando al 100%.',
    ],
  },
  {
    version: '2.15.2',
    date: '2026-11-17',
    commit: 'feat-auto-dismiss-offline-banner-prompt-to-switch-online-and-clean-actual-dollar',
    title: 'Banner Offline Auto-Dismiss, Intercepción Inteligente de Funciones Nube y Dólar Actual Limpio',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Banner de Modo Offline No Invasivo: El aviso visual de Modo Offline activo ahora se oculta de forma automática tras 6 segundos de aparecer (o inmediatamente con el botón de cierre "X"), liberando espacio vertical y despejando la visión de trabajo.',
      'Persistencia de Estado Compacto: El botón compacto "MODO OFFLINE" permanece siempre accesible en la barra superior (Navbar) para cambiar de modo o revisar el estado en cualquier momento.',
      'Intercepción Inteligente de Módulos Online: Al hacer clic en un módulo que requiere nube (ConfigurIAtor IA en vivo, Gestión de Usuarios, Feedback & Soporte, Auditoría Cloud) estando en Modo Offline, la aplicación no bloquea silenciosamente.',
      'Modal de Requerimiento de Conexión: Muestra una ventana explicativa intuitiva que diagnostica la conectividad de red y ofrece un botón directo "[Pasar a Modo Online y Abrir]" para reconectarse y entrar al módulo en 1 solo clic.',
      'Dólar Actual Limpio sin "+10": En el módulo de tipo de cambio (SummaryCards) y Monitor de Salud, se eliminó la fórmula confusa "+ $10 = $991.61 CLP" o "+Spread 10 CLP". Ahora muestra limpia y directamente el Dólar Actual oficial: "1 USD = $981,61 CLP • 1 UF = $41.146,83 CLP".',
      'Conversión Directa a CLP: Al seleccionar la divisa "CLP" en el cotizador, los valores se convierten multiplicando directamente por el Dólar Actual sin sumar recargos de spread artificiales.',
      'Ajuste Rápido de Tipo de Cambio: El panel de ajuste de TC permite modificar directamente el Dólar Actual en pesos chilenos y el valor de la UF sin campos de recargo redundantes.',
      'Suite de Pruebas Unitarias Automatizadas: Nueva suite tests/offlineBannerAndCleanRates.test.ts con 100% de éxito en las 32 suites del proyecto.',
    ],
  },
  {
    version: '2.15.1',
    date: '2026-11-17',
    commit: 'feat-auto-update-always-active-cloud-only-auth-and-localstorage-purge',
    title: 'Actualizaciones Permanentes (Online/Offline), Seguridad Cloud de Credenciales y Purga Masiva de LocalStorage',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Actualizaciones NUNCA quedan Offline: La detección de actualizaciones se mantiene activa permanentemente ante cualquier conectividad de red, sin ser bloqueada por el Modo Offline.',
      'Sondeo de Actualización Multi-Evento: Verificación automática contra el CDN de Cloudflare (version.json) al arrancar la app, al reconectar internet (window online), cada 5 minutos en background, y al cerrar sesión (logout).',
      'Actualización en 1 Clic o al Cerrar Sesión: Banner visual superior interactivo y botón iluminado en Navbar con notas de la release y ejecución inmediata de recarga inteligente o hot-update de PyWebView en Desktop.',
      'Seguridad y Privacidad de Credenciales: Las contraseñas y hashes criptográficos NUNCA se almacenan en ninguna base de datos local (LocalStorage ni IndexedDB) del PC.',
      'Validación Exclusiva en Firestore Cloud: La autenticación de credenciales se procesa directamente en la nube. Si no hay conexión, se notifica claramente al usuario que se requiere internet por motivos de seguridad.',
      'Compatibilidad con Gestor Seguro del Navegador: Formulario con autoComplete="username" y autoComplete="current-password", permitiendo que Google Password Manager, Edge Wallet, iCloud Keychain o Firefox guarden y autocompleten credenciales con cifrado robusto del sistema operativo.',
      'Erradicación Total de Saturación de LocalStorage (9.99 MB / 100%): Las colecciones masivas de órdenes DSV, catálogos de partners y bóvedas históricas ahora se almacenan exclusivamente en el motor de alta capacidad IndexedDB (50+ GB de capacidad).',
      'Purga y Migración Automática en Arranque: Reducción drástica del uso de LocalStorage de 9.99 MB a menos de 0.05 MB (< 1% de uso), devolviendo el semáforo del Monitor de Salud a 100% ÓPTIMO (verde).',
      'Suite de Pruebas Unitarias Automatizadas: Nueva suite tests/autoUpdateAndCloudAuth.test.ts con 100% de éxito en las 31 suites del proyecto.',
    ],
  },
  {
    version: '2.15.0',
    date: '2026-11-17',
    commit: 'feat-estimate-privacy-local-storage-auto-versioning-and-access-notifications',
    title: 'Seguridad y Privacidad de Cotizaciones, Versionado Automático (v1, v2, v3) y Notificaciones de Permisos',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Privacidad y Visibilidad para PMs y Preventas: Nueva opción "Solo en este PC (Privado Local)" para guardar cotizaciones de forma 100% confidencial en el disco local del equipo (IndexedDB) sin subirlas a Firestore ni encolarlas en la nube.',
      'Descarga sin Guardar Historial: Opción "Sin Guardar Historial" al exportar planillas Excel para cotizar proyectos ultra-confidenciales sin registrar datos.',
      'Acceso Cruzado al Historial del Equipo: Los usuarios que opten por almacenar cotizaciones privadas locales siguen teniendo acceso completo para consultar, filtrar y reutilizar las cotizaciones públicas de sus compañeros en el Historial Cloud.',
      'Versionado Automático Secuencial Multi-Versión (v1 -> v2 -> v3): Al modificar y guardar un Estimate existente, el sistema detecta de forma autónoma la versión más alta e incrementa secuencialmente el tag (v1, v2, v3...) con trazabilidad histórica completa.',
      'Enmascaramiento de Datos Financieros Sensibles: En cotizaciones restringidas o privadas compartidas, el Margen %, Internación %, Arancel %, Costo Neto Cisco, Ganancia USD y valores extendidos se ocultan bajo "🔒 Protegido" para usuarios sin autorización formal.',
      'Protección Analítica en Dashboard: Las cotizaciones restringidas no autorizadas se excluyen de las métricas comerciales y utilidades del Dashboard para evitar deducciones indirectas de márgenes.',
      'Sistema de Solicitud y Notificación de Permisos: Botón "[Solicitar Permiso al PM]" para solicitar acceso a cotizaciones restringidas, con campana de notificaciones en el Navbar, contador de pendientes y aprobación/rechazo en 1 solo clic por parte del PM creador.',
      'Avisos de Concesión de Acceso: Notificaciones emergentes para el solicitante cuando su permiso ha sido autorizado por el PM, desbloqueando inmediatamente los datos financieros de la cotización.',
      'Subida a la Nube en 1 Clic (publishLocalEstimateToCloud): Botón "[Subir a Nube ☁️]" en el Historial para publicar cotizaciones locales en Firestore como Públicas o Restringidas cuando el usuario decida compartirlas.',
      'Optimización Reforzada de Almacenamiento: Consolidación automática de colecciones pesadas hacia IndexedDB (soporte de Gigabytes), manteniendo LocalStorage libre (< 0.5 MB) y en estado Óptimo (100% verde) en el Monitor de Salud tanto Online como Offline.',
      'Suite de Pruebas Unitarias Automatizadas: 30 suites de pruebas unitarias automáticas aprobadas al 100% (tests/estimatePrivacyAndVersioning.test.ts).',
    ],
  },
  {
    version: '2.14.1',
    date: '2026-11-16',
    commit: 'fix-modern-storage-engine-gigabytes-and-localstorage-purge',
    title: 'Motor de Almacenamiento Moderno de Alta Capacidad (StorageManager / Gigabytes) y Purga de LocalStorage',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Motor Moderno de Alta Capacidad (StorageManager / IndexedDB): Integración nativa con la API W3C StorageManager (navigator.storage.estimate y navigator.storage.persist), desbloqueando decenas de Gigabytes de almacenamiento local en el PC (ej. 50 a 120 GB) operativos tanto en Modo Online como Offline.',
      'Resolución de Saturación LocalStorage (9.99 MB / 100%): Eliminación de escrituras duplicadas y triplicadas en LocalStorage (bóvedas masivas de Pipeline, Forecast, Estimates, BO Tracking y Respaldo de Emergencia), consolidando el almacenamiento pesado exclusivamente en el motor IndexedDB.',
      'Auto-Purga y Migración Automática: Función optimizeAndMigrateLocalStorage que migra respaldos de emergencia a IndexedDB y purga bóvedas redundantes de LocalStorage, reduciendo el consumo de 9.99 MB a menos de 0.1 MB de forma instantánea.',
      'Rediseño del Monitor de Salud (Health Dashboard): La tarjeta "Almacenamiento Local en PC" ahora exhibe como medidor principal el Motor Moderno con Gigabytes de cuota y estado Óptimo (verde), y relega LocalStorage a una bóveda rápida de configuración liviana (< 1% usado).',
      'Botón "Optimizar Almacenamiento": Acción en 1 clic para limpiar y migrar cualquier caché residual a IndexedDB, garantizando salud al 100/100.',
      'Integridad de Pruebas: 29 suites de pruebas unitarias automáticas aprobadas al 100%.',
    ],
  },
  {
    version: '2.14.0',
    date: '2026-11-16',
    commit: 'feat-local-first-device-persistence-and-permanent-offline-mode',
    title: 'Persistencia Local-First por Computador: Modo Offline Permanente, Temas y Parámetros Comerciales sin Nube',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Persistencia Permanente de Modo Offline por Computador: Si el usuario activa el Modo Offline en su PC, el estado queda guardado permanentemente en el equipo (localPlatformConfig). Al cerrar sesión, volver a ingresar con usuario/contraseña o recargar el navegador, la aplicación se mantiene en Modo Offline sin necesidad de volver a presionar el botón.',
      'Autonomía Local Total sin Nube (Local-First): El inicio de sesión en Modo Offline omite llamadas HTTP externas a Firestore y geolocalización remota, autenticando instantáneamente (0 ms) mediante el caché local criptográfico de credenciales (getLocalUsersCache).',
      'Persistencia de Temas y Estilos Visuales: La paleta de colores activa (cisco-blue, cyber-neon, etc.), el modo de interfaz (Cyber HUD / Enterprise) y la experiencia de vista (Classic / Aesthetic) quedan guardados localmente en el computador y se aplican de forma inmediata sin consultar la nube.',
      'Parámetros Comerciales Predeterminados del PC: Guarda los valores base de cotización (Internación %, Arancel %, Margen %) configurados en ese equipo para utilizarlos al cotizar sin depender de perfiles de Firestore.',
      'Recordar Usuario en este Computador: Casilla opcional en el inicio de sesión que permite guardar el último nombre de usuario utilizado en el PC para agilizar el ingreso futuro.',
      'Nuevo Módulo en Configuración: Tarjeta "Configuración y Perfil Local de este Equipo (Local-First)" en Configuración con conmutador en 1 clic de estado Offline/Online, fijación de parámetros del PC y resumen de cuentas locales disponibles.',
      'Suite de Pruebas Unitarias Automatizadas: 9 pruebas dedicadas en tests/localPlatformConfig.test.ts aprobadas al 100%, totalizando 29 suites de pruebas verdes en el proyecto.',
    ],
  },
  {
    version: '2.13.2',
    date: '2026-11-14',
    commit: 'fix-megadeal-outlier-damping-and-stock-protection',
    title: 'Fórmula de Amortiguación de Megadisparos y Protección de Inventario E1 / Hit Rate',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Fórmula de Amortiguación Matemática (dampQuotationQuantity): Amortiguación cóncava sublineal sobre cotizaciones y licitaciones masivas (ej. 20, 50, 100, 300 unidades). Preserva linealidad exacta (1:1) en pedidos normales (<= 8 unidades) y comprime el exceso para evitar inflar artificialmente el stock.',
      'Blindaje Anti-Megadisparos en Bodega E1: Cotizaciones puntuales de gran volumen (>= 20 unidades) en 1 o 2 transacciones sin venta real confirmada se clasifican estrictamente como "Proyecto Especial (Bajo Pedido)" con 0 unidades de stock sugerido, protegiendo a Intcomex de compras especulativas que deben atenderse Back-to-Back con DSA directo de fábrica.',
      'Condiciones Estrictas para Stock Crítico (CRITICAL_STOCK): Requiere venta real confirmada sostenida (>= 6 unidades o >= 3 en múltiples transacciones con demanda activa). Jamás se asigna a productos sin ventas cerradas.',
      'Recurrencia Multi-Partner para Oportunidades (GROWTH_OPPORTUNITY): Valida si la demanda proviene de múltiples canales/partners (>= 3 deals distintos) antes de sugerir stock preventivo prudente.',
      'Protección del Hit Rate (Conversión %): El porcentaje de conversión se calcula sobre la demanda efectiva ponderada, evitando que una sola licitación especulativa de 300 unidades pulverice la tasa de éxito de equipos con rotación saludable.',
      'Insignia Visual "⚡ Mega-deal" en UI: Marcador visual distintivo en la tabla para identificar inmediatamente solicitudes atípicas de gran volumen.',
      'Integridad de Pruebas: 28 suites de pruebas unitarias automáticas aprobadas al 100%.',
    ],
  },
  {
    version: '2.13.1',
    date: '2026-11-14',
    commit: 'fix-exclude-child-accessories-from-equipment-demand-and-stock-planner',
    title: 'Exclusión Estricta de Componentes y Accesorios Hijos en Demanda y Planificador de Stock',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Exclusión de Líneas Hijas ("Hijos" 1.1, 1.2, 1.3...): En Cisco CCW, los accesorios que ya vienen incluidos dentro del chasis del equipo (cables de poder, fuentes, stack kits, tapas ciegas, brackets y licencias de red internas) se configuran como sub-líneas hijas. Se descartan terminantemente de las ventas de hardware y del plan de stock para Bodega E1.',
      'Filtro Exclusivo de Equipos Principales: Los rankings de Top Hardware y sugerencias de compra para Bodega E1 Santiago se limitan al 100% a Equipos Principales (Switches, Routers, APs y Firewalls), eliminando falsos pedidos de stock de cables o fuentes ya incluidas en la caja.',
      'Clasificación Robusta de Accesorios Internos: Detección anticipada de accesorios con prefijo de switch (-STACK-KIT, -NM, -BLANK, -RMK, PWR-, CAB-, -NW-) para que nunca se confundan con chasis principales.',
      'Textos Claros en UI: Indicadores visuales en el módulo y en el Dashboard Widget especificando "Solo Equipos Principales (sin accesorios internos)".',
      'Integridad de Pruebas: 28 suites de pruebas unitarias automáticas aprobadas al 100%.',
    ],
  },
  {
    version: '2.13.0',
    date: '2026-11-14',
    commit: 'feat-demand-intelligence-and-stock-planner',
    title: 'Inteligencia de Demanda Comercial, Top Equipos & Licencias y Planificador de Stock Sugerido (Bodega E1)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Módulo Integral Demanda & Stock E1 (DemandIntelligenceView): 4 vistas analíticas (Top Hardware, Top Licencias/Suscripciones, Comparativa Real vs Cotizado, y Plan de Stock Bodega E1 Santiago).',
      'Cruce Holístico de 5 Módulos de Datos: Agregación en tiempo real de BOs con SO confirmada, Forecast Ganado, Pipeline Comercial Activo, Historial de Estimates y Cotizaciones CCW-R.',
      'Diferenciación Real vs Cotizado: Cálculo del Hit Rate (Tasa de Conversión %) por SKU para distinguir compras efectivas de cotizaciones presupuestarias sin cierre.',
      'Clasificación Automática de Familias Cisco: Detección inteligente de 10 familias comerciales (Catalyst 9200, 9300, 1000/1200/1300 SMB, Meraki Switch/Wireless/Security, Wi-Fi 6, Nexus, Routing y Transceivers).',
      'Planificador de Stock E1 Santiago con Exportación Excel (.xlsx): Sugerencia cuantitativa de compra para Bodega E1 para mitigar Lead Times de 3 a 27 semanas y ganar negocios con entrega 24-48h.',
      'Executive Widget en Dashboard Analítico: Resumen interactivo con métricas clave de demanda, top 5 hardware con barras de conversión y acceso directo con 1 clic.',
      'Deep Linking por URL (?view=stock_intelligence o #stock_intelligence): Acceso directo desde cualquier navegador o enlace corporativo.',
      'Suite de Pruebas Unitarias Automatizadas: 28 suites de pruebas unitarias cubriendo algoritmos de clasificación, recomendaciones y agregación.',
    ],
  },
  {
    version: '2.12.0',
    date: '2026-11-14',
    commit: 'feat-system-health-dashboard-and-deep-linking',
    title: 'Monitor de Salud y Diagnóstico en Tiempo Real, Deep Linking (?view=health) y Endpoint Edge',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Monitor de Salud en Sidebar (HealthDashboardView): Módulo accesible para todos los roles con telemetría en vivo de Firestore, almacenamiento PC, tasas BCCh y entorno.',
      'Scorecard Global de Salud (0-100%): Evaluación ponderada multivariable con estados Óptimo, Degradado y Crítico.',
      'Diagnóstico de Permisos Firestore: Verificación en tiempo real de reglas de lectura y escritura en colecciones cisco_pipeline_deals, cisco_forecast_records, estimates y bo_order_tracking.',
      'Auditoría de Almacenamiento PC: Semáforo y barra visual de uso de LocalStorage (límite 5 MB), estado de IndexedDB y cola offline local con botón de auto-reparación y purga de caché.',
      'Deep Linking por URL (?view=health): Soporte para acceder de forma directa al monitor desde la barra de direcciones o enlaces compartidos.',
      'Endpoint Edge Cloudflare (/api/health): Microservicio ultraliviano para chequeos automatizados de disponibilidad y versión.',
      'Suite de Pruebas Unitarias Automatizadas: 27 suites de pruebas automáticas pasando al 100%.',
    ],
  },
  {
    version: '2.11.1',
    date: '2026-11-14',
    commit: 'fix-firestore-rules-batch-chunking-and-offline-queue-cleanup',
    title: 'Despliegue de Reglas Firestore, Particionado Batch Óptimo y Descarte de Cola Offline',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Despliegue de Reglas Cloud Firestore: Activación de permisos de seguridad en producción para cisco_pipeline_deals y cisco_forecast_records, resolviendo fallos permission-denied al sincronizar.',
      'Particionado de Lotes Batch a 80 Documentos: Ajuste en Pipeline y Forecast para evitar saturación de red y timeouts, con ventana de espera extendida a 15s.',
      'Deduplicación Estricta en Cola Offline: Claves estáticas pipeline:bulk y forecast:bulk para evitar acumulación redundante de acciones pendientes en el almacenamiento local.',
      'Botón Descartar Cambios del PC en OfflineSyncModal: Acción de 1 clic con confirmación visual para limpiar la cola local del PC y volver a Online de forma inmediata.',
      'Integridad Total en Tests: Verificación exitosa de las 26 suites de pruebas automáticas del sistema.',
    ],
  },
  {
    version: '2.11.0',
    date: '2026-11-11',
    commit: 'feat-offline-mode-pipeline-forecast-armor-and-bo-dates-bodega',
    title: 'Modo Offline Manual con Cola PC, Blindaje IndexedDB Pipeline/Forecast y Fechas OC/SO + Bodega E1/ED en BO',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Modo Offline / Online en Frontend (Navbar, Sidebar, OfflineSyncModal): Botón dedicado para trabajar sin conexión en lo indispensable (cotizar CCW/CCW-R, DSV, Tracking BO, Pipeline, Forecast, Estimates) guardando todo en este PC.',
      'Confirmación y Advertencias al Volver Online: Al reconectar, OfflineSyncModal detalla los cambios pendientes por módulo, advierte sobre posibles conflictos de sobrescritura en la nube o recálculo de vistas/KPIs, y permite subir todo en bloque o permanecer online con la cola pausada.',
      'Fechas de Registro OC y SO en Tracking BO: Persistencia de clientPoAddedAt y ciscoSoAddedAt visibles en Kanban, Tabla, Modal de Edición y exportación CSV.',
      'Bodega Correcta en DSV y BO (E1 vs ED): Asignación de bodega física E1 ante presencia de hardware (reservando ED solo para 100% intangibles) y auto-reparación automática de registros históricos con guía courier.',
      'Resistencia Anti-Pérdida en Pipeline y Forecast: Migración a IndexedDB sin límite de 5MB, sanitizadores firestore.rules, batches sin corte de 50 ítems, lectura Firestore completa sin drop por orderBy y sincronización automática al abrir cada vista.',
    ],
  },
  {
    version: '2.10.5',
    date: '2026-11-10',
    commit: 'fix-ccwr-excel-compact-snug-columns-and-zero-dead-space',
    title: 'Compactación Ergonómica de Celdas Excel CCW-R y Eliminación de Espacios Muertos para Visualización Total',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Eliminación de Espacios Muertos (-40% ancho total): Rediseño de anchos de columna para ceñirse fielmente al largo del contenido con holgura ajustada (+1.5 caracteres), reduciendo el ancho total de 427 a 255 unidades para permitir visualizar toda la cotización en pantalla.',
      'Compactación de Nivel de Servicio (9.5 de ancho): Fusión de celdas C3:D3 en cabecera para "Vigencia del Servicio:", permitiendo que la columna 4 baje de 24 a 9.5 caracteres, eliminando el gran vacío blanco alrededor de "SNT".',
      'Ceñido de Descripción del Producto y SKU: Reducción del espacio sobrante en descripciones (29.5) y SKUs (17.5), abrazando el texto sin dejar franjas vacías.',
      'Precio Unitario Compacto (15.5 de ancho): Ajuste para que montos en USD se sitúen equilibrados a la derecha sin la enorme brecha en blanco a la izquierda.',
      'Fusión C3:D3 para Vigencia del Servicio: Reubicación armónica del distintivo en la cabecera ejecutiva sin ensanchar columnas de la tabla inferior.',
    ],
  },
  {
    version: '2.10.4',
    date: '2026-11-10',
    commit: 'fix-ccwr-excel-address-box-overflow-and-column-justification',
    title: 'Blindaje Anti-Desborde de Celdas y Recuadros en Excel CCW-R (Dirección, Nombre de Cliente y Justificación)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Blindaje Anti-Desborde en Dirección del Cliente: Elevado el maxWidth de Dirección Cliente Final a 85 caracteres y cálculo dinámico de ancho con inclusión estricta de headerInfo.endCustomerAddressLine1, erradicando que la dirección se salga del recuadro o traspase los bordes de la tabla.',
      'Ajuste Dinámico en Nombre de Cliente Final: Ampliado el límite de ancho a 75 caracteres y cálculo con fallback a headerInfo.endCustomerName, evitando truncamientos o superposición con la columna contigua.',
      'Bordes Nítidos y Perimetrales Reforzados: Actualizado el estilo de bordes a un gris contrastante (#94A3B8) con contorno perimetral medio (#334155) en los extremos izquierdo y derecho de la tabla.',
      'Justificación y Alineación Rigurosa: Alineación horizontal izquierda explícita para texto (Producto, Descripción, SKU, Nombre y Dirección), centrada para códigos/fechas y derecha para valores monetarios.',
      'Ajuste de Texto (wrapText: true): Activado ajuste de línea protector en celdas de texto para garantizar que cualquier texto extraordinariamente largo se mantenga estrictamente confinado dentro de su recuadro.',
      'Merge de Fecha en Cabecera (E6:F6): Fusión de celdas para fecha de emisión completa sin recortes ni invasión de celdas.',
    ],
  },
  {
    version: '2.10.3',
    date: '2026-11-09',
    commit: 'feat-ccwr-compact-header-plomo-spanish-unit-price-and-legend-cleanup',
    title: 'Cabecera Compacta Excel CCW-R, Fondo Plomo, Títulos en Español, Precio Unitario y Retiro de Plazo de Entrega',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Eliminación de Cláusula de Plazo de Entrega: Retiro definitivo de la leyenda de despacho físico en cotizaciones CCW-R, ya que servicios, soporte Smart Net Total Care y licencias son 100% intangibles sin despacho.',
      'Corrección de Truncamiento en "Quote CCW-R:": Fijada la altura de la fila 7 en 20px garantizando visualización completa y nítida del texto y del número de cotización sin aplastamiento.',
      'Cabecera Compacta sin Espacios Muertos: Removidas filas vacías intermedias, situando la tabla directamente en la fila 8 para una lectura ejecutiva y pulcra.',
      'Renombramiento a "Product Manager:": Actualizado el rótulo en la cabecera tanto en Excel como en la interfaz y drawer de parámetros.',
      'Diseño Ejecutivo en "Vigencia del Servicio:": Aplicado diseño coordinado a la etiqueta y valor con fondo azul suave (#EFF6FF), borde (#93C5FD) y tipografía corporativa (#1E40AF).',
      'Encabezados con Fondo Plomo (#D9D9D9): Reemplazado el fondo verde por el acabado plomo institucional (#D9D9D9) con bordes sólidos oscuros en Excel y en el frontend.',
      'Traducción Completa al Español y Claridad en Precio Unitario: Reemplazo integral de columnas técnicas por español y cambio de la celda ambigua "Unit" por "Precio Unitario (USD)".',
    ],
  },
  {
    version: '2.10.2',
    date: '2026-11-09',
    commit: 'feat-ccwr-excel-header-footers-aesthetic-margin-and-expanded-table',
    title: 'Rediseño de Cabecera Excel CCW-R, Leyendas Legales, Barra Estética de Margen y Viewport Ampliado',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reorganización de Cabecera Excel: Teléfono trasladado al bloque izquierdo formal bajo Dirección (Fila 6) y renombrado oficial a "Quote CCW-R:".',
      'Cálculo Automático de Vigencia del Servicio: Determinación exacta en meses (ej. 12 Meses, 24 Meses, 36 Meses) desde las fechas de contrato y desplegado en distintivo ejecutivo.',
      'Total Cotización Encuadrado: Recuadro destacado con borde verde corporativo medio (#16A34A), fondo suave (#D1FAE5 / #ECFDF5) y tipografía de 13pt negrita (#15803D).',
      'Leyendas Legales Oficiales Intcomex: Incorporación dinámica al pie de la cotización de las 3 cláusulas normativas (Validez de la Oferta con "14 días corridos" destacado en rojo, Plazo de Entrega y Validación Técnica y Responsabilidad) en cursiva de 8.5pt.',
      'Barra Estética de Margen Comercial (100% Intangibles): Control slider luminoso, botones de presets directos (3%, 5%, 8%, 10%, 12%, 15%), input numérico y Goal Seek integrado en la barra principal.',
      'Viewport Elástico de Alta Visión en Tabla: Resumen de grupos colapsable bajo demanda, cintas KPI compactadas y tabla con scroll interno (sticky header y foot) permitiendo ver 15 a 25 filas simultáneas.',
    ],
  },
  {
    version: '2.10.1',
    date: '2026-11-09',
    commit: 'fix-format-detection-ccw-ccwr-and-excel-styling',
    title: 'Detección Bidireccional de Formatos CCW vs CCW-R, Margen Base 5%, Logo Intcomex y Rediseño de Excel',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Detector Inteligente de Formato (detectCiscoFileType): Detección automática que evita que planillas CCW-R de servicios sean procesadas por error en el módulo Estimate de Hardware como líneas de $0.',
      'Modal Interactivo de Redirección (MisroutedFileModal): Alerta con 1 clic para abrir automáticamente cotizaciones CCW-R en su módulo correspondiente, y viceversa si se carga un Price Estimate en CCW-R.',
      'Margen Inicial en 5.0% para CCW-R: Ajuste de DEFAULT_CCWR_PARAMS para que las cotizaciones de servicios y licencias comiencen predeterminadas en 5%.',
      'Inyección del Logo Oficial Intcomex en Excel: Incorporación del logotipo en alta resolución en la esquina superior izquierda de la planilla de 13 columnas.',
      'Fondo Limpio sin Cuadrícula: Desactivación de líneas grises fuera del área cotizada (showGridLines: false).',
      'Zebra Striping y Bordes Ejecutivos: Filas con alternancia de fondo blanco (#FFFFFF) y slate suave (#F8FAFC) con bordes finos completos (#CBD5E1).',
      'Auto-Ajuste Ceñido de Celdas: Cálculo dinámico de ancho celda por celda según el contenido para comprimir espacios muertos.',
    ],
  },
  {
    version: '2.10.0',
    date: '2026-11-09',
    commit: 'feat-ccwr-quote-services-and-licenses-module',
    title: 'Nuevo Módulo Cotizador CCW-R de Servicios & Licencias Cisco (Formato Oficial Intcomex)',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Nuevo Módulo Especializado Cotizador CCW-R (src/modules/ccwrQuote): Ingesta inteligente de planillas raw de 74 columnas descargadas directamente de Cisco CCW-R (.xlsx, .xls, .csv).',
      'Motor de Precios y Margen sobre Columna Z (Extended Net Price): el costo base proviene de la Columna Z con descuentos aplicados, calculando precioVenta = costoTotal / (1 - margen/100).',
      'Parámetros comerciales ajustables: Margen comercial (%), Arancel aduanero (%) e Internación (%) con recálculo dinámico en tiempo real.',
      'Buscador de Objetivo (Goal Seek): Algoritmo numérico de aproximación binaria para encontrar automáticamente el margen requerido para un monto total meta.',
      'Exportación en Planilla Oficial de 13 Columnas Intcomex: Generación pixel-perfect con ExcelJS que replica fielmente el formato de Metro S.A. con cabecera verde corporativa (#92D050) y totales.',
      'Generador de Tabla Ejecutiva HTML para Correo Outlook: Copiado de tabla estilizada en 1 clic para pegar directamente en correos comerciales a partners y clientes.',
      'Cruce con Forecast Comercial (36 Columnas) y Pipeline: Enlace directo con protección anti-duplicación multi-vectorial que enriquece registros existentes sin duplicar.',
    ],
  },
  {
    version: '2.9.4',
    date: '2026-11-08',
    commit: 'feat-multi-vector-deduplication-and-excel-import',
    title: 'Motor Anti-Duplicación Multi-Vectorial y Carga Masiva Excel para Pipeline y Forecast',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Motor Anti-Duplicación Multi-Vectorial en Pipeline Comercial (findMatchingPipelineDeal): jerarquía de 4 vectores (Deal ID oficial Cisco, Estimate ID, Huella Compuesta Partner+EndUser+USD ±2%, y Mes/Fecha) que reconcilia oportunidades existentes sin duplicarlas.',
      'Protección de múltiples proyectos para un mismo cliente: previene que diferentes oportunidades de un mismo cliente (ej. Comtec Global con Chubb) colapsen indebidamente.',
      'Reconciliación Inteligente en Carga Excel de Pipeline (importPipelineFromExcel): al importar planillas actualizadas, los registros existentes se enriquecen con notas, fechas y Price Protection sin crear filas duplicadas.',
      'Motor Anti-Duplicación Multi-Vectorial en Forecast Comercial (findMatchingForecastRecord): jerarquía de 5 vectores (Deal ID/Promo Auth, Cisco SO / Intcomex NV, PO/OC validado por Partner, Estimate ID, y Huella Compuesta Partner+EndUser+USD ±2%).',
      'Carga e importación masiva de archivos Excel en Forecast (importForecastFromExcel): soporte nativo para archivos .xlsx, .xls y .csv con mapeo inteligente de las 36 columnas oficiales y enriquecimiento in-situ.',
      'Nueva zona de arrastre y selección de archivos Excel en el modal de Forecast junto a la sincronización con Google Sheets/CSV, con reportes precisos de oportunidades nuevas creadas vs registros actualizados.',
      'Blindaje verificado al 100% en las suites automatizadas de pruebas con 24 suites ejecutadas exitosamente.',
    ],
  },
  {
    version: '2.9.3',
    date: '2026-11-06',
    commit: 'fix-db-integrity-cloud-sync-and-dsv-hierarchy',
    title: 'Integridad en Bases de Datos Pipeline & Forecast, Sincronización Nube Bidireccional y Blindaje Jerárquico DSV',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Blindaje y saneamiento de Base de Datos Pipeline para Cloud Firestore: corrección de registros semilla deal_seed_059 y deal_seed_067 con endUser en blanco que violaban las reglas de seguridad de Firestore (size() >= 1).',
      'Función sanitizeDealForCloud en pipelineStorage: asegura que cualquier oportunidad con campos vacíos de partner o endUser se transforme automáticamente con "-" antes de viajar a Firestore.',
      'Corrección contable en deal_seed_062 (SupplyLine - Anglo American): alineación de productosSuscripciones a $220,000 USD para cuadrar con el total del negocio.',
      'Activación de recordatorios de Price Protection en Pipeline: integración de parseFlexibleDate para admitir fechas con formato DD-MM-YYYY y DD/MM/YYYY con guiones, activando alertas y conteos en KPIs.',
      'Sincronización bidireccional con Cloud Firestore en Forecast Comercial: nueva función syncForecastWithCloud reconciliando por updatedAt y lápidas tombstones, con nuevo botón "Nube" en la barra de herramientas de ForecastView.',
      'Corrección de subtotales en registro FC-0007 de Forecast: productos alineado a $10,120 USD para consistencia contable.',
      'Blindaje de líneas jerárquicas en DSV (dsvBomParser y dsvEngine): normalización estricta de líneas enteras a "1.0", "2.0", preservando sublíneas como "1.1.0", "1.0.10", "2.1.0", "2.3.1" sin degradación.',
    ],
  },
  {
    version: '2.9.2',
    date: '2026-11-03',
    commit: 'fix-pipeline-filter-sums-and-currency-parsing',
    title: 'Recálculo Dinámico de KPIs al Filtrar en Pipeline, Parser Flexible de Moneda y Pie de Tabla con Totales',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Recálculo dinámico e instantáneo de los 5 KPIs del Pipeline Comercial (Total Pipeline, Forecast Ponderado, Prod.+Suscripciones, Servicios/Meraki y Cerrados) según los filtros activos (PM Responsable, Grupo de Ventas, Mes de Cierre, Etapa de Avance o Búsqueda).',
      'Integración del parser flexible de divisas (parseFlexibleNumber) en Pipeline: soporte para cifras con puntos y comas ($1.085.000, 107.849,40, US $107,849.40) sin truncamiento ni corrupción en cero.',
      'Mejora del Modal de Pipeline con campos de texto tolerantes, previsualización en vivo del valor interpretado en USD y botón de auto-suma del desglose tecnológico hacia el Monto Total USD.',
      'Nuevo pie de tabla (tfoot) en el Pipeline con sumas automáticas de las columnas Monto USD, Prod+Sub, Servicios y Meraki de las filas filtradas.',
      'Suma protegida en columnas del Tablero Kanban contra concatenación de cadenas o valores nulos.',
    ],
  },
  {
    version: '2.9.1',
    date: '2026-11-03',
    commit: 'fix-kpi-filter-sums-dark-table-and-flexible-currency-parser',
    title: 'Recálculo Dinámico de KPIs al Filtrar, Estética Dark Slate en Forecast y Parser Flexible de Moneda (. y ,)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Recálculo dinámico e instantáneo de los 6 KPIs superiores del Forecast (Total USD Intcomex, Hardware/SaaS, Servicios, Meraki, Con Sales Order, Recordatorios) según los filtros aplicados (PM, Bodega, Grupo de Ventas, Crédito o Búsqueda).',
      'Diseño visual Dark Slate / Cyber Executive para la tabla de Forecast de 36 columnas: eliminación del fondo blanco discordante, reemplazado por contrastes oscuros elegantes, filas cebra suaves y acentos esmeralda/cobre armónicos con la app.',
      'Parser flexible universal de divisas y números (parseFlexibleNumber): soporte robusto para formatos mixtos con puntos y comas (CLP $1.085.000, US $107,849.40, 107.849,40) evitando truncamiento o valores en cero.',
      'Soporte en Modal de Forecast para tipeo y pegado fluido de montos en texto libre con previsualización en tiempo real del valor numérico interpretado en USD.',
      'Indicador contextual de deals filtrados vs total de catálogo en tarjetas KPI y cabecera.',
    ],
  },
  {
    version: '2.9.0',
    date: '2026-11-03',
    commit: 'feat-forecast-comercial-36-columns-cross-module-and-reminders',
    title: 'Módulo Forecast Comercial 36 Columnas, Reconciliación Cruzada Multi-Módulo y Motor de Recordatorios',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Nuevo Módulo de Forecast Comercial idéntico al Excel oficial de Intcomex con las 36 columnas de negocio y precarga de 158 registros reales.',
      'Reconciliación cruzada automática con CCW Estimates, Back Order Tracking (BO) y Direct Ship Vendor (DSV) con motor estricto anti-duplicación.',
      'Transformación de Oportunidades del Pipeline Comercial a Forecast en 1 solo clic sin repetir negocios.',
      'Motor de Recordatorios Comerciales y de Vencimiento: alertas preventivas por expiración de Price Protection, revisión de crédito pendiente y casos operacionales.',
      'Incorporación de Recordatorios y Alertas al módulo Pipeline Comercial con vista rápida de deals críticos.',
      'Exportación e Importación de 36 columnas en Excel/CSV y soporte para sincronización mediante URL o texto de Google Sheets.',
      'Soporte completo en Cloud Firestore (Colección #13: cisco_forecast_records) con Database Armor y bóveda local IndexedDB.',
    ],
  },
  {
    version: '2.8.0',
    date: '2026-11-02',
    commit: 'feat-pipeline-comercial-cisco-cross-module-kanban-and-excel',
    title: 'Módulo Pipeline Comercial Cisco con Integración Cruzada CCW y Tablero Kanban',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Nuevo módulo de Pipeline Comercial con 19 columnas de negocio y precarga de 70 oportunidades reales ($21.899.878 USD).',
      'Integración cruzada con Cotizador CCW: importación en 1 clic con desglose automático en Hardware, Servicios SmartNet y Meraki.',
      'Conexión con Historial de Estimates y transición automática a Back Order (BO) al alcanzar el 100% de avance.',
      'Doble modalidad de trabajo: Tabla Detallada con filtros multicriterio y Tablero Kanban ágil por etapas de venta.',
      'Exportación e importación oficial en formato Excel (.xlsx) y persistencia segura en IndexedDB y Firestore (Colección #12).',
    ],
  },
  {
    version: '2.7.6',
    date: '2026-10-30',
    commit: 'fix-fast-track-cell-a3-date-range-and-chrome-indexeddb-persistence',
    title: 'Extracción de Fechas Celda A3 en Fast Track, Persistencia en IndexedDB y Compatibilidad Chrome',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Extracción exacta de fecha de vigencia desde celda A3 (ej: Oct 25th 2026 - Jan 23rd 2027 a 23-01-2027).',
      'Eliminación de falso positivo de catálogo Fast Track obsoleto por año incorrecto.',
      'Persistencia transaccional de fecha de vigencia manual en IndexedDB (fast_track_metadata).',
      'Formateo en hora local y soporte de tema oscuro color-scheme para date picker en Google Chrome.',
      'Botones de extensión rápida de vigencia en 1 clic (+90 días y +30 días).',
    ],
  },
  {
    version: '2.7.5',
    date: '2026-10-29',
    commit: 'fix-table-fixed-layout-and-filename-partner-client-extract',
    title: 'Ancho Fijo Estricto en Tabla para Outlook y Extracción de Partner/Cliente por Nombre de Archivo',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Eliminación del desborde horizontal de la columna Description en Outlook mediante contenedor de 730px fijos y table-layout fixed.',
      'Asignación explícita de anchos por columna en píxeles y atributos nativos HTML para el motor Word MSO.',
      'Extracción automática de Partner y Cliente Final según convención de archivo [partner]_[clientefinal]_[resto].xlsx.',
      'Sustitución de cuentas internas CCW por los nombres reales de preventa identificados en el archivo.',
    ],
  },
  {
    version: '2.7.4',
    date: '2026-10-29',
    commit: 'fix-email-copy-compact-greeting-conditions-format',
    title: 'Redacción Dinámica, Condiciones Oficiales y Diseño Compacto en Copiar para Correo Outlook',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Saludo inicial ejecutivo dinámico por hora: "Estimados, Buenos días/tardes, adjunto cotización solicitada."',
      'Simplificación de la fila total a "Total Price" suprimiendo el contador de unidades.',
      'Incorporación de las 3 condiciones oficiales de Estimate (Validez 14 días en rojo, Plazo y Validación Técnica) en cursiva y letra compacta.',
      'Compactación del ancho y paddings para un pegado perfectamente alineado y no desbordado en Outlook.',
    ],
  },
  {
    version: '2.7.3',
    date: '2026-10-28',
    commit: 'fix-erp-bodega-e1-ed-and-clean-estimate-email-copy',
    title: 'Regla Logística de Bodegas E1/ED en Carga ERP y Formato Oficial Estimate Customizado para Correo',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Asignación estricta de Bodega en Carga ERP: E1 cuando hay Hardware físico (incluyendo licencias/servicios asociados) y ED solo para órdenes 100% intangibles.',
      'Eliminación de etiquetas internas (Licencia / Arancel 6%) en las descripciones del resumen para correo.',
      'Adaptación visual del copiado para correo a la plantilla oficial del Estimate Customizado de 7 columnas con disclaimers oficiales de Cisco.',
      'Remoción del bloque rígido de condiciones comerciales y omisión de firma por defecto para respetar la firma nativa de Outlook.',
    ],
  },
  {
    version: '2.7.2',
    date: '2026-10-28',
    commit: 'fix-openxml-presentation-powerpoint-office-compatibility',
    title: 'Compatibilidad Total OpenXML en Generador PowerPoint .pptx para Microsoft Office',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reparación del paquete OpenXML (.pptx) para eliminar errores de archivo dañado al abrir en Microsoft PowerPoint.',
      'Integración de plantilla certificada nativa base64 con temas, estilos de tabla y relaciones completas.',
      'Normalización de entidades XML estándar (reemplazo de &bull; por &#8226;) y geometrías DrawingML.',
      'Verificación automatizada con Microsoft PowerPoint COM en entorno Windows asegurando apertura limpia.',
    ],
  },
  {
    version: '2.7.1',
    date: '2026-10-25',
    commit: 'fix-client-mode-hide-parameter-sidebar-and-controls',
    title: 'Blindaje Total de Confidencialidad en Modo Cliente y Ocultamiento de Parámetros CCW',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Ocultamiento automático del panel de Parámetros CCW (internación, arancel, margen y Goal Seek) al activar el Modo Cliente.',
      'Expansión dinámica de la vista principal a 12 columnas (pantalla completa) para presentaciones ejecutivas limpias.',
      'Bloqueo de acceso al costo neto Cisco en la Vista Hoja Excel CCW y reemplazo de toggles por indicador de PVP oficial.',
      'Ocultamiento del botón de Parámetros en Navbar y protección de márgenes en la barra móvil.',
    ],
  },
  {
    version: '2.7.0',
    date: '2026-10-25',
    commit: 'feat-client-presentation-pptx-signature-indexeddb-sync',
    title: 'Modo Proyección al Cliente, Presentaciones PPTX, Firmas Outlook, IndexedDB y Sync Offline',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Modo Presentación al Cliente: Botón [👁️ Modo Cliente] para ocultar al instante costos y márgenes en reuniones en vivo.',
      'Generador PowerPoint (.pptx): Exportación 1-clic de diapositivas 16:9 con desglose en 3 pilares y matriz de equipos.',
      'Gestor de Firmas y Plantillas Outlook: Personalización de remitente y términos comerciales para copiado rápido de cotizaciones.',
      'Almacenamiento IndexedDB: Migración desde localStorage con base de datos estructurada y soporte de gran capacidad.',
      'Cola de Sincronización Silenciosa Offline: Encolamiento y vaciado automático de cotizaciones en Firebase Firestore ante caídas de red.',
    ],
  },
  {
    version: '2.6.2',
    date: '2026-10-25',
    commit: 'refactor-remove-keyboard-shortcuts-and-spotlight',
    title: 'Remoción de Atajos de Teclado y Paleta de Comandos Spotlight por Preferencia Comercial',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Eliminación total de atajos de teclado globales (Ctrl+K, Ctrl+U, Ctrl+D) y atajos de tabla (H, I, A, ?, flechas) para priorizar el uso nativo sin interferencias con el navegador.',
      'Eliminación de la paleta de comandos Spotlight y de la chuleta de atajos, aligerando la carga de componentes.',
      'Preservación absoluta de los guardarraíles del 4%, auditor de BOM Cisco, Quick Ingest, notas PM, plantilla ERP y lámina ejecutiva.'
    ],
  },
  {
    version: '2.6.1',
    date: '2026-10-25',
    commit: 'fix-react-hooks-error-310',
    title: 'Corrección de Reglas de Hooks de React y Blindaje del Ciclo de Vida en App',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reparación de la llamada incondicional del hook global de atajos de teclado en App.tsx antes del flujo de autenticación, erradicando el error crítico de React #310.',
      'Garantía total de integridad en el árbol de renderizado del componente raíz con preservación de sesión y recarga limpia.',
      'Validación y certificación completa con React Doctor (Score 87/100 - No issues found).'
    ],
  },
  {
    version: '2.6.0',
    date: '2026-10-25',
    commit: 'feat-financial-guardrails-and-pm-productivity',
    title: 'Guardarraíles Financieros 4%, Auditoría Preventiva de BOM, Ingesta Rápida y Productividad PM',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Guardarraíles de Seguridad Financiera (Piso Mínimo 4.0%): Alerta automática en barra lateral y bloqueo preventivo con confirmación obligatoria de jefatura en descargas si el margen comercial o internación cae por debajo del 4.0%.',
      'Auditor Predictivo de Listas de Materiales Cisco (validateCiscoBom): Detección automática en tiempo real de faltantes en el BOM (Catalyst sin DNA, equipos sin cables CAB-ETH-CHL, Meraki sin licencia cloud, y equipos críticos sin SmartNet).',
      'Extractor Rápido desde Portapapeles (QuickBomIngestModal): Ingesta ultrarrápida de texto plano/correos con detección heurística de Part Numbers, cantidades y precios para simular al instante.',
      'Paleta Global de Comandos Spotlight (Ctrl+K): Acceso universal a todas las acciones y vistas de la plataforma sin tocar el mouse.',
      'Atajos de Teclado Profesionales: Navegación de tabla y asignación en 1 toque (H para Hardware, I para Intangibles, A para Arancel =, ? para chuleta interactiva).',
      'Notas Internas Colaborativas por Fila (PM Sticky Notes): Registro de notas operativas y acuerdos de precio en cada línea con guardado en localStorage sin contaminar la cotización del cliente.',
      'Exportador Oficial de Plantilla Masiva ERP Intcomex: Generación en 1 clic de libro Excel formateado para carga directa en el ERP corporativo con códigos de bodega (E1/ED).',
      'Lámina de Presentación Comercial Ejecutiva: Generador instantáneo de slide ejecutiva de alta resolución con los 3 pilares del Deal (Infraestructura, Software y Servicios).'
    ],
  },
  {
    version: '2.5.0',
    date: '2026-10-25',
    commit: 'feat-dual-experience-and-live-studio',
    title: 'Arquitectura Dual de Experiencia: Vista Clásica vs Vista Aesthetic + Estudio Custom en Caliente',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Sistema Dual de Vistas con conmutación en 1 clic: [🏛️ Vista Clásica | ✨ Vista Aesthetic] en la barra de navegación y en Configuración, sin alterar fórmulas ni datos.',
      'Barra de navegación en isla flotante (Floating Island Navbar) con efecto de cristal acrílico backdrop-blur-xl y bordes redondeados.',
      'Malla dinámica de luz ambiental (AmbientMeshGlow) con esferas de luz desenfocada que reaccionan a la paleta activa.',
      'Tarjetas KPI ejecutivas con cristal acrílico (aesthetic-card), elevación suave hover y tipografía tabular monospace FinTech.',
      'Badges de clasificación con micro-LEDs animados: Verde (Hardware), Ámbar (Intangibles) y Púrpura (Arancel =).',
      'Efecto Spotlight en filas de tabla (table-row-spotlight) para resaltar visualmente la fila activa sin perder el foco en BOMs extensos.',
      'Tacómetro / Indicador de margen visual dinámico en la Calculadora Rápida con barra de gradiente tricolor.',
      'Zona de Dropzone con levitación tridimensional y borde pulsante interactivo en la vista de carga de cotizaciones.',
      'Estudio de Personalización "Custom en Caliente" (LiveStudioModal) con color pickers en vivo para 4 zonas, 6 presets rápidos (Cisco Executive, Cyberpunk, Emerald, Sunset, Nordic, Stealth), control de desenfoque, radio de esquinas, densidad y modo Zen.',
      'Persistencia en localStorage (cisco_ui_experience_mode y cisco_live_studio_config) con sincronización reactiva en todo el DOM.',
    ],
  },
  {
    version: '2.4.7',
    date: '2026-10-25',
    commit: 'feat-security-hardening-and-branding',
    title: 'Auditoría de Seguridad, Sanitización de Secretos y Optimización de Branding en Login',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Erradicación total de credenciales y API keys hardcodeadas en Git (APIs de Cisco, Cloudflare Turnstile, tokens y contraseñas de admin).',
      'Anonimización estricta de cuentas maestras y credenciales en texto plano en todas las bases de datos y scripts locales.',
      'Integración de logos estacionales animados ultralivianos (Halloween animado de bajo peso y Navidad con nieve programado para dic 2026).',
      'Optimización de pantalla de login: eliminación de leyendas redundantes sobre intentos y consolidación de mensajes de error limpios.',
      'Blindaje definitivo para la preservación de líneas de Initial Term / Meses y corrección jerárquica de sub-líneas hijas.',
    ],
  },
  {
    version: '2.4.6',
    date: '2026-10-24',
    commit: 'feat-estimate-grouped-export-and-commercial-tools',
    title: 'Separación por Líneas Madre en Excel, PDF Comercial, Correo Outlook y Resumen Ejecutivo',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Exportación en Excel con separación por Líneas Madre (1.0, 2.0 e hijos) con subtotales y fórmulas nativas de Excel =SUM(...) para deals divididos en múltiples OC.',
      'Selector de modo de exportación en modal de descarga: [📋 Continuo Estándar] vs [📑 Agrupado por Líneas Madre con Subtotales].',
      'Tarjeta de Resumen Ejecutivo en Excel con desglose por categoría: Equipamiento Hardware, Licenciamiento / Software Cloud y Soporte SmartNet, encabezado explícito "Qty", sumando solo cantidades con valor (> $0) y omitiendo ítems $0.',
      'Motor canónico de clasificación Cisco (isCiscoServiceItem) para diferenciar inequívocamente contratos de soporte (CON-, SVS-, CXS-) de licenciamiento y software cloud.',
      'Presentación simétrica con repetición del encabezado oficial de 7 columnas a partir de Línea 2.0 en Excel y PDF, con plazos expresados en semanas en inglés ("Estimated Lead Time (Weeks)").',
      'Generación de Propuesta Comercial en PDF con membrete oficial Intcomex, tablas vectoriales de alta definición y cláusulas comerciales oficiales listas para el cliente.',
      'Botón 1-Clic para Redactar Correo al Partner en Outlook con saludo formal ("Estimados,"), desglose económico por línea madre y copia en formato HTML enriquecido al portapapeles.',
      'Soporte opcional para Tipo de Cambio y Valor Referencial en Pesos Chilenos (CLP + IVA) en Excel, PDF comercial, correo y vista previa del modal.',
      'Previsualización Rápida en el modal de descarga con detalle de BOM, tasas efectivas (_I...M..._), montos en USD/CLP y preservación de auditoría sys_metadata.',
    ],
  },
  {
    version: '2.4.5',
    date: '2026-10-24',
    commit: 'feat-bo-line-headers-and-po',
    title: 'Encabezados Repetidos en Líneas 2.0+, Saludo Plural y Gestión de OC Partner',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Encabezado de columnas idéntico a Línea 1.0 (SKU, Part Number, Bodega, Qty, Unit Net Price, Extended Net Price, Quitar) agregado para Línea 2.0 y bloques posteriores para lectura simétrica.',
      'Actualización del saludo formal a compras en plural ("Estimados,") en tablas HTML para Outlook, texto plano tabulado y plantilla de correo electrónico.',
      'Campo editable "OC Partner" por cada línea madre para registrar e inyectar el número de orden de compra del cliente en deals divididos.',
      'Badges inteligentes de tipificación por bloque: detección automática de [🔧 Hardware (E1)], [☁️ Licencias / SaaS (ED)] o [📦 Mixto HW + SW].',
      'Asistente y alerta preventiva de calidad para ítems sin SKU Intcomex con botón de un clic para autocompletar con "N/A" y blindaje anti-rechazos de compras.',
    ],
  },
  {
    version: '2.4.4',
    date: '2026-10-23',
    commit: 'feat-bo-line-grouping',
    title: 'Separación por Líneas Madre, Subtotales por OC y Copiado Selectivo en Módulo BO',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Nueva modalidad de visualización interactiva en el modal de solicitud de Back Order (BO): switch entre [Vista Unificada] y [Separar por Líneas (Subtotales por OC)].',
      'Agrupación automática de ítems por línea madre (ej. 1.0, 2.0) con subtotales individuales de cantidad y precio extendido para deals divididos en múltiples órdenes de compra por el Partner.',
      'Selector dinámico y pestañas de filtrado por línea específica con 1 clic para exportar o enviar por correo solo la orden seleccionada (ej. OC #1 para Línea 1.0 u OC #2 para Línea 2.0).',
      'Botón de copiado rápido individual por bloque de línea con formato HTML enriquecido directo a Microsoft Outlook y tabla resumen con Total General consolidado.',
      'Preservación íntegra de reglas comerciales y técnicas del módulo BO: sufijos -CBN, edición de SKU, bodega E1/ED por split de hardware/servicios y gaveta de descartados de costo cero.',
    ],
  },
  {
    version: '2.4.3',
    date: '2026-10-23',
    commit: 'fix-custom-params-filename',
    title: 'Resolución Dinámica de Parámetros Custom en Nomenclatura de Descarga',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Corrección del tag comercial en el nombre del archivo al descargar: en modo custom o con líneas personalizadas refleja exactamente las tasas efectivas aplicadas (ej. _I23M6_) en lugar de los defaults CCW estándar (_I7M5_).',
      'Cálculo ponderado real de internación sobre ítems tangibles cotizados y consolidación de margen comercial general para la cotización.',
      'Sincronización reactiva inmediata en DownloadModal ante conmutación de modos o modificación de líneas custom en ParameterSidebar.',
      'Preservación de tasas efectivas y mapa de líneas en el respaldo cloud sin sobreescribir auditoría previa.',
    ],
  },
  {
    version: '2.4.2',
    date: '2026-10-23',
    commit: 'feat-tech-disclaimer',
    title: 'Cláusula Formal de Validación Técnica y Armonización de Notas al Pie',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Inyección obligatoria de la cláusula formal de Validación Técnica y Responsabilidad de preventa para Partners.',
      'Armonización estética de las 3 cláusulas al pie (Validez de Oferta, Plazo de Entrega y Validación Técnica) con tipografía Arial 7.5pt, cursiva y colores Slate corporativos.',
      'Soporte de ajuste automático de texto (wrapText) y altura ampliada para lectura clara en Microsoft Excel sin recortes.',
      'Reflejo idéntico 1:1 en la previsualización web (ExcelSheetPreview) y protección anti-contaminación de ítems en re-import.',
    ],
  },
  {
    version: '2.4.1',
    date: '2026-10-23',
    commit: 'fix-audit-load',
    title: 'Restauración Inmediata de Parámetros Previos e Integridad de Arancel',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Eliminación de saltos en cálculos al cargar cotizaciones previamente editadas: valores se despliegan de inmediato con la tasa exacta guardada (ej. 23% internación, 6% arancel, 6% margen).',
      'Preservación integral del arancel aduanero en metadatos sombra sys_metadata (naranja) y restauración bidireccional exacta.',
      'Sincronización instantánea de sliders de la barra lateral y switches de modo al momento de la carga sin requerir interacción manual previa.',
      'Ampliación del modal de detección de auditoría previa para exhibir Internación Base, Arancel Base y Margen Base con badges dedicados.',
    ],
  },
  {
    version: '2.4.0',
    date: '2026-10-23',
    commit: 'feat-custom-lines',
    title: 'Parámetros CCW Custom por Línea y Herencia Jerárquica N.0 / N.x',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Selector de modo de costeo [Estándar CCW] vs [Por Línea] en la barra de parámetros.',
      'Configuración granular de Internación, Arancel y Margen por bloque de línea madre (1.0, 2.0, 3.0...).',
      'Herencia matemática automática hacia todas las sub-líneas hijas (1.1, 1.2, 2.1...).',
      'Visualización interactiva con badges violetas en tabla de cotización y tarjetas móviles.',
      'Menú contextual y modal inteligente con alertas de recálculo previo al abrir archivos modificados.',
    ],
  },
  {
    version: '2.3.0',
    date: '2026-10-22',
    commit: 'feat-mobile',
    title: 'Versión Móvil PWA & Modo Pocket Táctil para Smartphones',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Barra de navegación inferior fija (MobileBottomNav) para cotizar, consultar BO y acceder a la IA desde el celular.',
      'Vista táctil de tarjetas en el cotizador (MobileEstimateCardList) con drawer inferior de detalle y reclasificación de reglas.',
      'Soporte completo de Progressive Web App (PWA) con manifest.json, iconos oficiales y safe-area para iOS/Android.',
      'Compartir cotizaciones en 1 clic directamente por WhatsApp o correo móvil con formato ejecutivo (Web Share API).',
      'Cero impacto en escritorio: las pantallas >= 768px y la App Desktop .exe mantienen intacta la experiencia corporativa.',
    ],
  },
  {
    version: '2.2.5',
    date: '2026-10-22',
    commit: '5d6b8f5',
    title: 'Alineación Ergonómica, Changelog Oficial & Documentación Completa',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Reubicación de botones Subir Excel, Generar DSV y Descargar hacia el extremo izquierdo.',
      'Retiro del logo redundant partner junto al botón de descarga.',
      'Creación formal de CHANGELOG.md (Keep a Changelog) y etiquetas Git oficiales.',
      'Actualización completa de README.md en GitHub con 11 módulos y persistencia en 11 colecciones Firestore.',
    ],
  },
  {
    version: '2.2.4',
    date: '2026-10-22',
    commit: '81f5354',
    title: 'Minimalismo en Navegación y Submenú Configuración del Sistema',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Consolidación de Reglas CCW, Partners XCL, Reglas SKU, Fast Track y Soporte IA en barra lateral.',
      'Eliminación de accesos directos y botones redundantes de la barra superior (Navbar).',
      'Acceso rápido y centralizado mediante el submenú "Configuración del Sistema".',
    ],
  },
  {
    version: '2.2.3',
    date: '2026-10-22',
    commit: '5f50fc6',
    title: 'Descarga Instantánea de Cotizaciones Excel (<500ms)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Aceleración radical de descarga de cotizaciones modificadas de ~5-7s a <500ms.',
      'Desacoplamiento asíncrono no bloqueante de la sincronización en la nube con Firestore y almacenamiento local.',
    ],
  },
  {
    version: '2.2.2',
    date: '2026-10-22',
    commit: '5557327',
    title: 'Homologación Estricta de Licencias Puras sin Equipamiento Físico',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Supresión determinista de hardware residual (switches Catalyst/Meraki) cuando se cotizan únicamente licencias.',
      'Filtro post-procesamiento en ConfigurIAtor para garantizar pureza en software y SaaS.',
    ],
  },
  {
    version: '2.2.1',
    date: '2026-10-22',
    commit: '7f35c0c',
    title: 'Cotización de Licencias Puras Webex, Cisco EA y Renovaciones SmartNet',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Soporte nativo en ConfigurIAtor para Webex Calling, Webex Meetings y Colaboración Flex.',
      'Cisco Enterprise Agreement (EA) y renovaciones de soporte SmartNet / SNTC.',
      'Suscripciones SaaS de Ciberseguridad (Cisco Umbrella, Secure Endpoint, Duo Security).',
      'Telefonía IP (CP-88xx/78xx) y salas de videoconferencia Webex Room Bar.',
    ],
  },
  {
    version: '2.2.0',
    date: '2026-10-22',
    commit: 'd08b5ac',
    title: 'Sincronización Dinámica de Versiones y SemVer Automático',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Centralización en src/core/appVersion.ts como única fuente de verdad transversal.',
      'Scripts inteligentes de SemVer (version_manager.js) para bumps patch/minor/major.',
      'Extracción automática de metadatos de Git (generate_build_info.js) en build pipeline.',
    ],
  },
  {
    version: '2.1.0',
    date: '2026-10-22',
    commit: '7b4d35e',
    title: 'Módulo de Soporte, Reporte de Errores y Mejoras con Triaje IA',
    status: 'STABLE',
    type: 'minor',
    highlights: [
      'Bandeja de tickets en Firestore (app_feedback_tickets) con SLA dinámico por prioridad.',
      'Asesor IA (Gemini 3.6 Flash / OpenRouter) con diagnóstico, factibilidad y plan técnico.',
      'Captura contextual automática (commit, versión, pantalla) y adjuntos de capturas con Ctrl+V.',
      'Reglas de seguridad en Cloud Firestore para Colección 11.',
    ],
  },
  {
    version: '2.0.8',
    date: '2026-10-22',
    commit: '2fa53d0',
    title: 'Auto-actualizador Desktop en Caliente de 1-Clic',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Actualización instantánea de la App Desktop Windows conectada a Cloudflare CDN.',
      'Distribución de artefactos portables (.html ~5MB) y version.json sin instaladores externos.',
    ],
  },
  {
    version: '2.0.7',
    date: '2026-10-21',
    commit: 'c58d432',
    title: 'Multi-versionado de Cotizaciones CCW con v0_RAW Inmutable',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Subcolección estimates/{id}/versions/{vId} en Cloud Firestore.',
      'Preservación inmutable de la versión original de importación v0_RAW.',
      'Modal comparador de versiones lado a lado con variaciones de precios y márgenes.',
    ],
  },
  {
    version: '2.0.6',
    date: '2026-10-20',
    commit: '2667366',
    title: 'Database Armor Multi-capa y Recuperación de Desastres',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Bóveda redundante: LocalStorage Vault + IndexedDB CiscoAppCollectionsDB + Tombstones.',
      'Protección de datos ante fallos de conexión o caídas temporales de red.',
    ],
  },
  {
    version: '2.0.5',
    date: '2026-10-19',
    commit: '17b5126',
    title: 'Indicadores Banco Central de Chile con Spread Comercial +$10 CLP',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Consulta en vivo de valores oficiales USD y UF.',
      'Spread comercial preventivo de +10 CLP sobre el dólar interbancario.',
    ],
  },
  {
    version: '2.0.4',
    date: '2026-10-18',
    commit: '723ffff',
    title: 'Lead Time Miami Estricto (175 Días / 27 Semanas)',
    status: 'STABLE',
    type: 'patch',
    highlights: [
      'Regla fija de 175 días corridos con anti-degradación idempotente.',
      'Persistencia en metadatos sombra sys_metadata de Excel.',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-10-12',
    commit: '42a385e',
    title: 'Lanzamiento Base: Cotizador CCW, DSV 48 Columnas y Fast Track',
    status: 'LEGACY',
    type: 'major',
    highlights: [
      'Cotizador comercial con solver de margen objetivo (Goal Seek).',
      'Generador oficial Cisco DSV de 48 columnas en formato Excel Calibri 11.',
      'Auditor Fast Track en IndexedDB con base de datos cliente persistente.',
      'Empaquetado Desktop Portable Windows con SQLite local integrado.',
    ],
  },
];
