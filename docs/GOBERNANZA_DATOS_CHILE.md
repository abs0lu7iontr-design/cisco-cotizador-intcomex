# Gobernanza de datos del cotizador en Chile

Control operativo propuesto para una mayorista privada. Gerencia debe nombrar a los titulares y suplentes de cada función, aprobar los plazos de conservación y confirmar la puesta en marcha. La Ley 19.628 vigente aplica hoy. Las modificaciones de la Ley 21.719 entran en vigor el 15 de octubre de 2027 según la [Ley 21.855](https://www.bcn.cl/leychile/navegar?idNorma=1230520). Legal debe determinar por RUT y actividad efectiva si aplica la [Ley 21.663](https://www.bcn.cl/leychile/navegar?i=1202434), incluyendo los servicios TI gestionados y la calificación ANCI cuando corresponda.

## Responsabilidades y clasificación

| Función | Decisión y evidencia |
| --- | --- |
| Gerencia | Aprueba la política, recursos, responsabilidades y excepciones con vencimiento. Revisa incidencias trimestralmente. |
| Comercial | Confirma el responsable de cada cartera y las facultades del contacto partner. Autoriza cambios de precio o descuento y conserva la revisión que originó cada orden. |
| Legal y Privacidad | Mantiene el inventario, evalúa bases jurídicas, proveedores y transferencias, atiende solicitudes y decide notificaciones. |
| TI y Seguridad | Aplica las autorizaciones, supervisa bitácoras, protege equipos y copias, ejecuta recuperaciones y coordina incidentes. |
| Revisor independiente | Comprueba controles y aprueba promociones de alcance sensible con evidencia registrada. |

Clasificar costos, márgenes, descuentos, BOM, proyecciones y órdenes como confidenciales comerciales. Marcar adicionalmente el contenido personal, por ejemplo contactos identificables y determinadas direcciones. Marcar datos personales sensibles solo cuando el contenido encaje en la categoría legal aplicable. Restringir el entorno de desarrollo a datos sintéticos y autorizar todo cambio de finalidad.

## Inventario inicial y conservación

| Flujo | Finalidad y datos | Custodia y acción pendiente |
| --- | --- | --- |
| Estimaciones y revisiones | Preparación de oferta y evidencia comercial. Contactos, cliente, líneas, condiciones y precios. | Firestore, Caché web/Desktop y exportaciones. Comercial valida propietarios y accesos. Legal aprueba plazos y reglas de supresión o conservación. |
| DSV, BO, pipeline y forecast | Seguimiento, cumplimiento y planificación. Deal, OC, SO, cliente, direcciones, cantidades y estimaciones. | Firestore, IndexedDB, SQLite y copias. Comercial asigna cartera y valida permisos en cada módulo y exportación. |
| Portal Partner y correo | Entrega y conformidad de una revisión. Contacto aprobado, información comercial seleccionada, OTP y comprobante. | Cloudflare, Firestore y servicio de correo. Legal comprueba contrato y conservación del comprobante. Comercial revoca autorizaciones obsoletas. |
| ConfigurIAtor y soporte | Extracción técnica y diagnóstico. Los adjuntos originales y tickets se mantienen en el equipo. | Autorizar `GOVERNANCE_AI_MODELS` solo tras comprobar contrato, país, subencargados, tratamiento y retención. Mantener lista exacta `proveedor:modelo`, sin selección automática de OpenRouter. |
| Integraciones y copias | Provisión, tracking, colaboración y recuperación. Campos según integración. | Verificar Cisco, FedEx, servicios Firebase/Cloudflare, correo y almacenamiento corporativo efectivo. Registrar regiones, accesos, subencargados, transferencias, borrado y responsables. |

Para cada fila, documentar base jurídica, titulares, categorías, destinatarios, ubicación, responsable, plazo, método de eliminación y evidencia. Los plazos corporativos se aprueban con Legal según necesidad y obligaciones aplicables. El propietario de continuidad verifica los borrados y bloqueos antes de restaurar. Las copias maestras cifradas requieren custodia separada de la frase, almacenamiento corporativo y prueba de recuperación. Habilitar cifrado del volumen y cuentas individuales en equipos Desktop que conservan copias SQLite. Registrar y controlar legalmente toda copia histórica fuera de la aplicación. Los marcadores locales de eliminación son una protección adicional y deben contrastarse con el registro corporativo.

## Acceso, compras parciales y publicación

1. Inventariar registros existentes y validar propietarios usando una fuente corporativa autorizada. La versión nueva restringe los históricos de BO, Pipeline y Forecast sin asignación a administración. No asignar en masa a partir del nombre visible del PM ni de la cuenta que abra el dispositivo.
2. En Configuración → Gobernanza de datos, asignar responsables y lectores usando sus usuarios canónicos. Confirmar el ID del documento antes de sustituir la lista. Retirar accesos inmediatamente ante desvinculación y revisar trimestralmente las concesiones restantes.
3. Aprobar el contacto partner por ID de documento, verificar recepción del OTP antes de mostrar la revisión y revocar el enlace ante error de destinatario. Reemitir los enlaces históricos que carecen de la nueva autorización usando la revisión ya aprobada y conservar el comprobante anterior según la política aprobada.
4. Guardar el BOM o revisión fuente bajo la custodia comercial autorizada. El registro DSV conserva fuente, líneas excluidas y líneas incluidas con cantidades. Si cambia el precio o descuento negociado, guardar una revisión nueva y registrar la aprobación comercial antes de emitir. Verificar dos órdenes distintas de un mismo Deal y que precios, descuentos y numeración de las líneas retenidas mantienen la paridad API–Excel.
5. Crear proyectos Firebase y Cloudflare separados para QA y producción, con credenciales y almacenamiento separados. Revisar reglas, credenciales y datos efectivos antes de conectar el alias. Registrar evidencia de QA, revisión independiente y reversión. Mantener en pausa la promoción a entornos de usuarios hasta completar la asignación de históricos y la prueba de aceptación con un responsable comercial. La protección de ramas y la obligación de revisión se configuran también en GitHub.

## Solicitudes de titulares

Gerencia publica el canal oficial y designa responsable y suplente. Registrar el identificador, la categoría, el estado, el responsable y la fecha objetivo en Configuración → Gobernanza de datos. Mantener documentos del titular, alcance, decisión y comunicaciones en el expediente corporativo seguro. Verificar identidad de forma proporcional, localizar datos en bases, dispositivos y proveedores, evaluar restricciones y responder por un medio seguro. Preparar los SLA para el nuevo régimen. Como regla general, el artículo 11 modificado establece 30 días corridos para pronunciarse, con una prórroga en las condiciones que allí se indican. Los bloqueos temporales tienen un plazo especial. Legal valida el calendario y las obligaciones actuales y futuras. [Ley 21.719](https://www.bcn.cl/leychile/navegar?i=1209272)

## Incidentes y continuidad

1. Registrar detección y conocimiento, categoría de datos, cuentas, servicios y alcance inicial. Convocar a Seguridad, Privacidad y Comercial. Proteger evidencias y revocar accesos o enlaces afectados.
2. Evaluar avisos contractuales y notificaciones vigentes. En el nuevo régimen, evaluar riesgo para derechos y libertades y comunicar a la Agencia sin dilaciones indebidas cuando proceda, además de los titulares en los casos legales. Si aplica la obligación ANCI y el incidente es reportable, activar alerta temprana dentro de 3 horas desde que se conoce, reporte técnico en 72 horas e informe final en 15 días corridos. Documentar toda decisión. [Art. 14 sexies de la Ley 19.628 modificada](https://www.bcn.cl/leychile/navegar?i=1209272) · [ANCI](https://anci.gob.cl/preguntas-frecuentes-portal-anci/)
3. Restaurar en entorno aislado. Comprobar faltantes, autorizaciones, retención, consistencia de revisiones y compras parciales. El medio probado, la duración y la pérdida de datos admisible deben quedar evidenciados. El respaldo de datos de la aplicación no reactiva cuentas.
4. Revisar trimestralmente accesos vencidos, intentos entre carteras, fallas de auditoría, exportaciones privilegiadas y restauraciones. Realizar simulacros con datos sintéticos y registrar responsables y fechas de cierre.

## Controles técnicos implementados (revisión v2.51.1) y pendientes de Legal/TI

- **Aviso de Privacidad visible (`PrivacyNoticeModal.tsx`):** accesible desde Login, Configuración y Portal Partner (Ley 19.628, transición Ley 21.719 oct. 2027 vía Ley 21.855, Ley 21.663, 21.459, 21.595, 19.799 y Código Tributario).
- **Evidencia FES completa (`partner_quote_receipts`):** guarda `quoteContentHash` (SHA-256 de precios, líneas, moneda y tipo de cambio), `totalSaleUsd`, `otpProofHash`, `signerIp`, `signerUserAgent`, `legalBasis: 'Ley-19799-FES-OTP'` y `retentionUntil` (+6 años).
- **Retención legal/tributaria de 6 años (`legalHold` / `retentionUntil`):** bloquea borrados físicos en `/api/cloud-db` y `firestore.rules` para cotizaciones aceptadas, DSV, BO y Forecast protegidos (Código Tributario / Ley N° 21.713).
- **ARCOP+ e Incidentes ANCI en `GovernanceSettings.tsx`:** cálculo automático de SLA (+30/+60 días corridos para derechos, 3 h / 72 h / 15 d para incidentes ANCI), validación contra usuarios activos antes de otorgar accesos, exportador JSON de portabilidad/acceso sin hashes y visor/exportador de `governance_audit_events` (append-only, evidencia MPD Ley N° 21.595).
- **Defensa en profundidad IA:** `redactChileanPiiForAi` (elimina RUTs chilenos, correos y teléfonos) encadenado antes de `minimizeCommercialAiText`.
- **Controles Móviles / PWA (revisión v2.52.0 — ANCI / Ley N° 21.663 & Ley N° 21.719):**
  - **Cortina de privacidad en segundo plano (`MobilePrivacyCurtain`):** oculta montos, márgenes y clientes al enviar la app al selector de tareas móvil (`visibilitychange` / `pagehide`).
  - **Expiración inmediata + protección bfcache (`useSessionInactivity.ts`):** evalúa inactividad apenas vuelve la pestaña a primer plano y verifica la sesión en el servidor al restaurar desde *back-forward cache* (`pageshow`).
  - **Reporte temprano ANCI desde móvil (`MobileIncidentReportModal.tsx` + `report_security_incident`):** cualquier usuario autenticado (incluido `viewer`) puede reportar extravío/robo de teléfono, phishing o sospecha de acceso indebido con fecha/hora real de detección, calculando automáticamente los plazos 3 h / 72 h / 15 d y registrando auditoría crítica.
  - **Cierre global y borrado de dispositivo (`revoke_all` + `wipeLocalDevice`):** rotación de `sessionEpoch` en servidor para expulsar teléfonos extraviados, purga de cachés Service Worker (`PURGE_CACHES`), limpieza de secretos de sesión/blob URLs/verificadores offline (con bloqueo tras 5 intentos fallidos) y limpieza automática de `?quote_share=` de la barra de direcciones del Portal Partner.
  - **Cabeceras de no caché (`no-store`) y Service Worker seguro:** `/api/*`, `/sw.js`, `/version.json`, respuestas Auth/FES/Cisco/IA no se almacenan en caché; el Service Worker nunca cachea URLs con `?quote_share=`/`?token=` ni recarga a mitad de una cotización sin aprobación explícita.
  - **Modo Cliente y Aviso de Privacidad en menú móvil:** conmutador de ocultamiento de costos/márgenes y acceso directo a ARCOP+ y reclasificación protegida en `MobileEstimateCardList`.
- **Acciones externas obligatorias de Legal / TI antes de promover a producción:**
  1. Verificar dominio corporativo en el proveedor de correo transaccional (reemplazar `onboarding@resend.dev` y cuentas personales).
  2. Rotar claves expuestas en pruebas y formalizar DPA con proveedores cloud, correo, seguimiento logístico e IA.
  3. Desplegar `firestore.rules` actualizado y asignar `governanceOwner` a históricos de BO, Pipeline y Forecast.
  4. Confirmar cifrado de disco (BitLocker/FileVault) en equipos Desktop con copias SQLite locales, **bloqueo de pantalla/biometría/MDM con borrado remoto en teléfonos corporativos**, y designar formalmente DPO/responsable de ciberseguridad.
