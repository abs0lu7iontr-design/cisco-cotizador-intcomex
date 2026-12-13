# Cisco Automated (`v2.37.3`)

**Plataforma Corporativa Híbrida de Cotización, Ingeniería de Preventa IA, Logística Back Order y Analítica Comercial para Intcomex Chile.**

[![Versión](https://img.shields.io/badge/Versi%C3%B3n-2.37.3-blue.svg)](https://develop.cisco-automated.pages.dev)
[![React 19](https://img.shields.io/badge/React-19.0.1-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8.2-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Cloudflare Pages](https://img.shields.io/badge/Cloudflare%20Pages-Edge%20%2B%20Workflows-F38020?logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)
[![Firebase Firestore](https://img.shields.io/badge/Firebase-Firestore%20%2B%20Auth-FFCA28?logo=firebase&logoColor=black)](https://firebase.google.com/)
[![SQLite WASM](https://img.shields.io/badge/SQLite-WASM%20%2B%20OPFS%20WAL-003B57?logo=sqlite&logoColor=white)](https://sqlite.org/)

---

## ¿Qué es Cisco Automated y qué problema resuelve?

**Cisco Automated** centraliza y automatiza el flujo comercial y de ingeniería preventa de soluciones **Cisco & Cisco Meraki** en **Intcomex Chile**: desde la lectura directa de planillas oficiales exportadas desde **Cisco Commerce Workspace (CCW / CCW-R)** hasta la entrega de cotizaciones al canal Partner, generación de órdenes DSV, seguimiento logístico de Back Orders y analítica financiera.

### ¿Cómo funciona? (Flujo de punta a punta)

1. **Ingesta de Estimate CCW (`.xlsx` / `.xls`) o Diseño con IA (`Preventa IA`):**
   - El usuario sube un archivo Cisco CCW (`.xlsx` o legacy `.xls` BIFF8/XML) —o consulta directamente por Cisco Commerce API— o describe un requerimiento/RFP en PDF/imagen en el copilot **Preventa IA**.
   - El motor procesa la planilla fuera del hilo principal (**Web Worker Comlink** en Web; ejecución directa segura en Desktop `file://`), identifica jerarquías Madre-Hijo (`1.0`, `1.0.1`, etc.) y clasifica cada SKU como **Hardware Tangible**, **Intangible** (licencias, DNA, Meraki cloud, SmartNet `CON-`) o **Accesorio con Arancel Aduanero** (`=`, kits de montaje, cables, etc.).
2. **Motor Financiero — Política Comercial Opción A:**
   - **Tangible Hardware:** Costo Total = `Net Cisco * (1 + Internación%)`
   - **Hardware + Arancel (`=`):** Costo Total = `Net Cisco * (1 + Internación% + Arancel%)`
   - **Intangible / Servicio:** Costo Total = `Net Cisco` (`0%` Internación, `0%` Arancel)
   - **Precio Venta Unitario (Margen Bruto sobre Venta / ROS):**
     $$\text{PV Unitario} = \frac{\text{Costo Total Unitario}}{1 - \frac{\text{Margen\%}}{100}}$$
   - Redondeo **Half-Up** estricto: `USD` a 2 decimales, `CLP` a 0 decimales (entero), `UF` a 4 decimales. Margen válido en `[0%, 99%]`.
   - Permite ajustes globales, parámetros custom por bloque/línea, **Goal Seek** (ajuste de monto objetivo o margen conservando reglas de Arancel 6% e Intangibles), comparación automática con **Fast Track BD** y auditoría de cuentas especiales/minería.
3. **Exportación Multi-Formato y Portal Compartible:**
   - **Excel Optimizado CCW (`.xlsx`):** Preserva el formato corporativo original con fórmulas dinámicas, snapshot `sys_metadata` y soporte CLP usando la tasa oficial diaria del **Banco Central de Chile (BCCh)** + spread comercial (`+$10 CLP`). Guardrails financieros bloquean descargas con margen o internación `< 4.0%` sin confirmación explícita.
   - **PDF Vectorial Nativo (`pdf-lib`) & PowerPoint Editable (`.pptx` via `pptxgenjs`):** Propuestas comerciales en USD/CLP/UF sin costos internos.
   - **Plantilla ERP Intcomex & Correo HTML Outlook:** Listos para carga interna o envío al Partner.
   - **Portal Partner Compartible (`?quote_share=...`):** Enlace firmado HMAC-SHA256 de solo venta (expira en 14 días, jamás expone Net Cisco ni márgenes) con confirmación/rechazo persistente de Orden de Compra.
4. **Versionamiento Inmutable & Persistencia Híbrida Offline-First:**
   - Al subir un archivo, la versión base **`v0_RAW`** se almacena inmutable para auditoría. Cada recálculo o descarga genera versiones `v1..vN` en **Cloud Firestore** (divididas por bloques cuando el BOM supera el límite de tamaño) y se sincroniza localmente en **SQLite WASM + OPFS WAL incremental** con respaldo en **IndexedDB**.
   - Si el equipo está sin internet o en **Modo Offline**, las operaciones se encolan de forma serializada en `offlineSyncQueue` y se sincronizan automáticamente al reconectar.

---

## Arquitectura del Sistema

```mermaid
flowchart LR
    UI["Frontend React 19 + Vite + Zustand<br/>(Web PWA / Single-File Desktop / Tauri v2)"] --> ENGINE["Motor Opción A & ExcelJS/SheetJS<br/>(Web Worker Comlink + Goal Seek)"]
    UI --> AI["Preventa IA 2.0<br/>(Gemini Structured Outputs / OpenRouter / Groq / Motor Local)"]
    UI --> STORE["Almacenamiento Local<br/>(SQLite WASM + OPFS WAL + IndexedDB)"]
    STORE <--> SYNC["Cola Offline Serializada & Tombstones"]
    SYNC <--> FS[("Cloud Firestore<br/>+ Reglas RBAC & Presencia")]
    UI --> EDGE["Cloudflare Pages Functions (/api/*)<br/>(Auth, 2FA, Passkeys FIDO2, Cisco/FedEx/AI Proxy, Partner Portal, MCP)"]
    EDGE --> KV[("Cloudflare KV<br/>(Sesiones JTI, Rate Limit, Passkeys, Nonces)")]
    WORKFLOW["Cloudflare Workflows<br/>(Cron Diario BCCh + Health Check)"] --> EDGE
    PY["App Desktop Windows (PyWebView + SQLite)<br/>Auto-Updater SHA-256 / Ed25519"] <--> UI
```

---

## Módulos Principales

| Módulo | Función Principal |
| :--- | :--- |
| **Cotizador Cisco CCW** | Importación `.xlsx`/`.xls`, tabla interactiva virtualizada, reglas por SKU, parámetros por bloque, Goal Seek, **Modo Presentación Cliente** (oculta costos y márgenes) y exportación multi-formato. |
| **Cotizador CCW-R (Servicios)** | Gestión de renovaciones SmartNet/servicios con ajuste porcentual, duración de contrato, Goal Seek hasta 99% y exportación Excel/Email. |
| **Preventa IA (`ConfigurIAtor`)** | Extracción desde lenguaje natural, capturas de pantalla o RFPs en PDF/Excel con Gemini Structured Outputs, normalización de SKUs Cisco/Meraki 2026, detección de EOL, cables de poder Norma Chile (`CAB-IT`) y cruce con Fast Track BD. |
| **Generador DSV (48 Columnas)** | Transformación a planilla oficial Cisco Direct Ship Vendor (DSV), anualización de contratos `CON-`, ingesta de correos `.eml` con Web Worker y registro histórico en la nube. |
| **Dashboard Analítico BI** | KPIs en tiempo real y gráficos interactivos **Apache ECharts** (Evolución Mensual, Embudo de Conversión con Win-Rate y Top Partners con cross-filtering). |
| **Historial de Estimates & Versiones** | Control completo de versiones (`v0_RAW` a `vN`), comparación línea por línea (`EstimateDiffModal`), presencia multi-PM en vivo y permisos (`Público`, `Restringido`, `Confidencial Solo en este PC`). |
| **Pipeline & Forecast Comercial** | Tableros comercial y trimestral de oportunidades sincronizados con Firestore, importación/exportación Excel y alertas de cierre. |
| **Tracking BO & Deal Reminders** | Seguimiento de órdenes en 8 etapas (`REQUESTED` hasta `DELIVERED`), integración con **FedEx Track API**, **Cisco Orders API** y alertas de deals escalados (AM / Velocity Hub). |
| **Demanda & Stock E1** | Inteligencia cruzada de inventario hardware y licencias basada en Estimates accesibles, BO Tracking, Pipeline y Forecast. |
| **Mejoras, Soporte & Salud del Sistema** | Ticketing con SLA y asesoría IA; diagnóstico de Firestore, SQLite WASM, tasas BCCh y visor de telemetría estructurada (admin). |
| **Integración Cisco Developer APIs & MCP** | Conexión vía Edge Proxy o Desktop Bridge hacia OAuth2 M2M, **PSIRT openVuln v2**, **Support EoX v5**, **Commerce GraphQL**, **Orders API**, y servidor **MCP JSON-RPC 2.0** (`/api/mcp`). |

---

## Seguridad y Control de Acceso (RBAC)

- **Roles (`admin`, `pm`, `preventa`, `standard`, `viewer`):**
  - El rol `viewer` opera estrictamente en modo lectura tanto en la interfaz Web/Desktop como en reglas de Firestore, endpoints Edge (`/api/partner-quote`, `/api/mcp`, `/api/fedex-track`) y cola de sincronización offline.
  - Los Estimates marcados como **Solo en este PC (`isLocalOnly`)** quedan aislados exclusivamente para su creador; los **Restringidos (`isRestricted`)** requieren autorización explícita del propietario o administrador en Dashboard, Historial, Demanda E1 y Paleta de Comandos (`Ctrl+K`).
- **Autenticación Fuerte:**
  - Hashes de contraseña **PBKDF2-SHA256** (100k–310k iteraciones con salt aleatorio), sesiones Edge firmadas con revocación **JTI** en Cloudflare KV, **2FA adaptativo por geolocalización**, verificación Cloudflare Turnstile y **Passkeys biométricas WebAuthn (FIDO2)** verificadas criptográficamente en servidor.
- **Protección de Datos y Exportaciones:**
  - Sanitización anti-inyección de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`) en todos los exportadores ExcelJS y CSV.
  - Claves API BYOK de IA mantenidas solo en sesión web o cifradas con **Windows DPAPI** en la App de Escritorio; secretos corporativos (Cisco M2M, FedEx, Gemini/OpenRouter server keys, HMAC) aislados en **Cloudflare Pages Secrets**.

---

## Modos de Ejecución y Despliegue

1. **Web PWA + Edge CDN (Cloudflare Pages):**
   - Despliegue chunked en `dist-pages/` con Service Worker (`/sw.js`) y funciones serverless en `functions/api/`.
2. **Desktop Portable Windows (`PyWebView`):**
   - Ejecutable basado en `desktop_app/desktop_window.py` + `dist/index.html` single-file, SQLite nativo (`gravity_database.db`), almacenamiento jerárquico `gravity_storage/Partner/Cliente/Mes/` y **auto-updater en caliente** con verificación obligatoria **SHA-256** (y firma asimétrica **Ed25519** opcional) persistida en `%LOCALAPPDATA%\CiscoAutomated\bundle`.
3. **Desktop Next-Gen (`Tauri v2`):**
   - Scaffold nativo en `src-tauri/` con CSP restringida, capabilities mínimas y verificación SHA-256 en Rust.

---

## Desarrollo, Pruebas y Despliegue Local

### Requisitos
- **Node.js 20+** y **npm**
- **Python 3.11+** (para compilación o ejecución Desktop PyWebView)
- **Wrangler CLI** & **Firebase CLI** (para despliegue de Edge Pages y `firestore.rules`)

### Comandos Principales

```bash
# Instalar dependencias
npm install

# Desarrollo local (Vite en puerto 3000)
npm run dev

# Verificación de tipos y linter
npm run typecheck
npm run lint:eslint

# Suite de pruebas (Node QA + Vitest)
npm test
npm run test:vitest

# Preparar artefactos Web (dist-pages/) + Portable Desktop Single-File (desktop_build.html)
npm run prepare:pages

# Desplegar a Cloudflare Pages (rama develop o producción main)
npm run deploy:preview
npm run deploy:prod
```

---

*Desarrollado para Intcomex Chile — Cisco Automated Suite.*
