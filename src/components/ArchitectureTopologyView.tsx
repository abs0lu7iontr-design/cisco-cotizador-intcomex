// ============================================================================
// CISCO AUTOMATED - TOPOLOGÍA GRÁFICA INTERACTIVA (SOLO ADMINISTRADOR)
// Mapa visual interactivo con símbolos vectoriales a color (silos cilíndricos
// de base de datos, escudos Zero-Trust, canales, motores, APIs e IA) y
// leyenda emergente resumida al hacer clic en cualquier componente.
// ============================================================================

import React, { useEffect, useState } from 'react';
import { Network, X, ShieldAlert } from 'lucide-react';
import { useCiscoAutomatedStore } from '../core/store';
import { isAdminRole } from '../utils/accessControl';
import { getFormattedAppVersion } from '../core/appVersion';

type TopologyTabId = 'general' | 'security' | 'commercial' | 'offline';

interface NodeInfo {
  emoji: string;
  badge: string;
  title: string;
  desc: string;
  points: string[];
  files: string[];
}

const NODE_INFO: Record<string, NodeInfo> = {
  web: {
    emoji: '💻',
    badge: 'Canal Web',
    title: 'Navegador Web (React 19 + PWA)',
    desc: 'Interfaz principal para cotizar desde cualquier computador sin instalar nada.',
    points: [
      'Carga rápida por módulos bajo demanda (lazy chunks).',
      'Funciona como app instalable (PWA).',
      'Protegida con políticas de seguridad del navegador (CSP).',
    ],
    files: ['src/App.tsx', 'src/components/', 'public/sw.js'],
  },
  mobile: {
    emoji: '📱',
    badge: 'Canal Móvil',
    title: 'Móvil / Tablet Adaptativo',
    desc: 'Permite revisar, reclasificar y presentar cotizaciones desde el teléfono en reuniones.',
    points: [
      'Tarjetas táctiles y panel inferior con precios en vivo.',
      'Oculta costos y márgenes automáticamente en Modo Cliente.',
      'Botón rápido para compartir resumen seguro.',
    ],
    files: ['src/components/mobile/MobileEstimateCardList.tsx', 'src/components/mobile/'],
  },
  desktop: {
    emoji: '🖥️',
    badge: 'Canal Desktop',
    title: 'App Desktop (.exe Portable)',
    desc: 'Versión de escritorio para Windows con guardado nativo de Excel/CSV y uso offline completo.',
    points: [
      'Corre sobre Python + PyWebView con SQLite local.',
      'Protege configuraciones sensibles con DPAPI.',
      'Verifica firma SHA-256/Ed25519 al actualizarse.',
    ],
    files: ['desktop_app/desktop_window.py', 'desktop_app/db_manager.py'],
  },
  partner: {
    emoji: '🌐',
    badge: 'Externo',
    title: 'Portal Compartible Partner (FES)',
    desc: 'Enlace seguro para que el Partner revise su cotización y firme conformidad sin ver tus costos.',
    points: [
      'URL firmada criptográficamente con expiración.',
      'Nunca expone costos Cisco, internación ni margen.',
      'Exige código OTP al correo para ver y confirmar (Ley 19.799).',
    ],
    files: ['functions/api/partner-quote.ts', 'src/components/PartnerQuotePortalView.tsx'],
  },
  worker: {
    emoji: '⚙️',
    badge: 'Motor Local',
    title: 'Web Worker (Excel / PDF / PPTX)',
    desc: 'Hace los cálculos pesados y genera documentos en segundo plano para que la pantalla nunca se pegue.',
    points: [
      'Lee y exporta archivos .xlsx y .xls oficiales.',
      'Aplica reglas financieras Opción A al instante.',
      'Genera PDF vectoriales y presentaciones PPTX.',
    ],
    files: ['src/core/excelEngine.ts', 'src/core/calculations.ts', 'src/core/workers/'],
  },
  store: {
    emoji: '⚛️',
    badge: 'Estado Central',
    title: 'Estado Reactivo Central',
    desc: 'Coordina toda la app: usuario conectado, cotización abierta, reglas SKU y modo Online/Offline.',
    points: [
      'Actualiza KPIs, tablas y gráficos en tiempo real.',
      'Aísla datos por usuario y proyecto.',
      'Avisa si otro PM está editando el mismo Estimate.',
    ],
    files: ['src/core/store.tsx', 'src/core/stores/', 'src/hooks/useEstimatesMirror.ts'],
  },
  localdb: {
    emoji: '🛢️',
    badge: 'Silo Local',
    title: 'Silo Local-First (SQLite + IndexedDB)',
    desc: 'Base de datos dentro de tu propio equipo para no depender de Internet ni del límite de 5 MB del navegador.',
    points: [
      'Guarda Estimates, Pipeline, Forecast y DSV en el PC.',
      'Compactación segura sin perder permisos ni versiones.',
      'Recuperación rápida tras reiniciar el navegador.',
    ],
    files: ['src/core/storage/modernStorageEngine.ts', 'src/core/storage/offlineSyncQueue.ts'],
  },
  edge_auth: {
    emoji: '🛡️',
    badge: 'Seguridad Edge',
    title: 'Session Auth & Panel Maestro',
    desc: 'Controla quién entra al sistema y protege el Panel Maestro del Administrador con código por correo.',
    points: [
      'Emite sesiones seguras en cookie HttpOnly HMAC.',
      'Aplica anti-bot, 2FA adaptativo y Modo Mantenimiento.',
      'Exige OTP de 6 dígitos al correo antes de desactivar protecciones.',
    ],
    files: ['functions/api/session-auth.ts', 'functions/lib/securityPolicy.ts', 'src/components/AdminSecurityMasterPanel.tsx'],
  },
  edge_db: {
    emoji: '🗄️',
    badge: 'Muralla BFF',
    title: 'Cloud-DB Proxy (RBAC)',
    desc: 'Puerta única y blindada hacia la base de datos en la nube: el navegador nunca tiene acceso directo.',
    points: [
      'Valida rol y permisos en cada lectura/escritura.',
      'Protege cuentas raíz (mskill/admin) y retención de 6 años.',
      'Mantiene integridad de versiones v0_RAW → vN.',
    ],
    files: ['functions/api/cloud-db.ts', 'functions/lib/readServiceRecord.ts'],
  },
  edge_mail: {
    emoji: '📧',
    badge: 'Correo OTP',
    title: 'Motor OTP 2FA & Firma FES',
    desc: 'Envía códigos temporales de 6 dígitos por correo para validar acciones críticas.',
    points: [
      '2FA en ingresos fuera de Chile o política Admin.',
      'Autorización de cambios del Panel Maestro.',
      'Verificación de identidad del Partner al aceptar cotización.',
    ],
    files: ['functions/api/send-2fa-otp.ts', 'functions/api/partner-quote.ts'],
  },
  edge_ext: {
    emoji: '☁️',
    badge: 'Integraciones',
    title: 'Proxies API, IA & MCP',
    desc: 'Conecta de forma segura con Cisco, FedEx y modelos de IA sin exponer ninguna clave secreta al cliente.',
    points: [
      'Aplica límites de uso (rate-limit) por usuario/IP.',
      'Permite apagar el proxy de IA en 1 clic si es necesario.',
      'Expone herramientas comerciales vía JSON-RPC 2.0 (MCP).',
    ],
    files: ['functions/api/ai-proxy.ts', 'functions/api/cisco-proxy.ts', 'functions/api/fedex-proxy.ts', 'functions/api/mcp.ts'],
  },
  firestore: {
    emoji: '🛢️',
    badge: 'Silo Nube',
    title: 'Silo de Base de Datos Principal',
    desc: 'Torre central de almacenamiento en la nube donde vive el historial compartido de toda la empresa.',
    points: [
      'Versiones inmutables y bitácora de auditoría.',
      'Bloqueo de borrado en documentos con retención legal de 6 años.',
      'Acceso exclusivo a través de la muralla Edge BFF.',
    ],
    files: ['firestore.rules', 'src/modules/cloud/firestoreService.ts'],
  },
  kv: {
    emoji: '⚡',
    badge: 'Silo Rápido',
    title: 'Silo de Baja Latencia (KV)',
    desc: 'Memoria ultrarrápida en la nube para seguridad y controles temporales.',
    points: [
      'Registra Passkeys FIDO2 y revocación de sesiones.',
      'Controla intentos anti-fuerza bruta y códigos maestros.',
      'Respalda enlaces temporales del Portal Partner.',
    ],
    files: ['functions/lib/edgeAuth.ts', 'functions/api/passkey-auth.ts'],
  },
  ai: {
    emoji: '🤖',
    badge: 'Inteligencia Artificial',
    title: 'Preventa IA (Grounding 2026)',
    desc: 'Ayuda a armar BOMs técnicos Cisco desde requerimientos en texto, sugiriendo equipos vigentes.',
    points: [
      'Arma automáticamente la jerarquía Madre-Hijo.',
      'Advierte modelos EOL y propone reemplazos 2026.',
      'Exporta directo a Excel CCW o Netformx CSV.',
    ],
    files: ['src/modules/configuriator/ConfiguriatorView.tsx', 'src/modules/configuriator/ccwExcelGenerator.ts'],
  },
  cisco: {
    emoji: '📡',
    badge: 'Proveedor',
    title: 'APIs Cisco',
    desc: 'Conecta directo con Cisco para traer Estimates, estados de órdenes (SO) y ciclos de vida EoX.',
    points: [
      'Evita digitación manual de grandes listados.',
      'Mantiene trazabilidad de órdenes aprobadas/en proceso.',
      'Credenciales protegidas exclusivamente en servidor.',
    ],
    files: ['functions/api/cisco-proxy.ts', 'src/modules/ciscoApi/'],
  },
  fedex: {
    emoji: '🚚',
    badge: 'Logística',
    title: 'FedEx Tracking en Vivo',
    desc: 'Consulta el estado real de los envíos para actualizar el seguimiento de Back Orders.',
    points: [
      'Detecta entregas, tránsitos e incidencias automáticamente.',
      'Distingue entregas dentro y fuera de Chile.',
      'Vinculado directo al módulo Tracking BO.',
    ],
    files: ['functions/api/fedex-proxy.ts', 'src/modules/bo/boTrackingService.ts'],
  },
  sec_user: {
    emoji: '👤',
    badge: 'Capa 1',
    title: 'Usuario / Administrador',
    desc: 'Primer punto de acceso desde Web, Móvil o Desktop según el rol asignado (Admin, PM, Preventa o Lectura).',
    points: [
      'Cada usuario ve únicamente lo que su rol permite.',
      'Sin privilegios por defecto en el lado cliente.',
      'Controlado por RBAC centralizado.',
    ],
    files: ['src/utils/accessControl.ts', 'src/components/UserManagementView.tsx'],
  },
  sec_antibot: {
    emoji: '🛡️',
    badge: 'Capa 2',
    title: 'Verificación Anti-Bot Invisible',
    desc: 'Filtra bots y ataques automáticos antes de que lleguen a probar contraseñas.',
    points: [
      'Carga invisible y diferida para no frenar el login.',
      'Protegido con rate-limit separado para oficinas NAT.',
      'Se puede controlar desde el Panel Maestro Admin.',
    ],
    files: ['src/modules/security/TurnstileWidget.tsx', 'functions/api/session-auth.ts'],
  },
  sec_auth: {
    emoji: '🔑',
    badge: 'Capa 3',
    title: 'Verificación PBKDF2 / Passkey',
    desc: 'Valida tu identidad con criptografía fuerte o biometría (Windows Hello, Face ID, llave física).',
    points: [
      'Jamás guarda contraseñas en el navegador.',
      'Passkeys FIDO2 bloquean colisiones entre cuentas.',
      'Soporte offline seguro por dispositivo.',
    ],
    files: ['functions/api/passkey-auth.ts', 'src/modules/security/offlineDeviceAuth.ts'],
  },
  sec_otp: {
    emoji: '📧',
    badge: 'Capa 4',
    title: 'OTP 2FA / Código por Correo',
    desc: 'Segundo factor de 6 dígitos de un solo uso para conexiones internacionales o cambios críticos.',
    points: [
      'Vence en 10 minutos y no puede reutilizarse.',
      'Firmado con HMAC y vinculado a la acción exacta.',
      'Auditado en la bitácora del sistema.',
    ],
    files: ['functions/api/send-2fa-otp.ts', 'src/modules/security/TwoFactorModal.tsx'],
  },
  sec_silo: {
    emoji: '🏛️',
    badge: 'Capa 5',
    title: 'Silo Blindado y Auditoría',
    desc: 'Almacenamiento protegido con sesiones firmadas, reglas estrictas y registro de cada acción sensible.',
    points: [
      'Cuentas raíz protegidas contra degradación.',
      'Retención tributaria/legal de 6 años (Ley 21.713).',
      'Trazabilidad completa para auditorías de seguridad.',
    ],
    files: ['firestore.rules', 'functions/api/cloud-db.ts'],
  },
  mp_antibot: {
    emoji: '🛡️',
    badge: 'Panel Maestro',
    title: 'Control Anti-Bot en Login',
    desc: 'Activa o desactiva la validación anti-bot del formulario de inicio de sesión.',
    points: [
      'Reactivarlo es inmediato en 1 clic.',
      'Desactivarlo exige código OTP al correo del Admin.',
      'Queda registrado en auditoría.',
    ],
    files: ['src/components/AdminSecurityMasterPanel.tsx', 'functions/lib/securityPolicy.ts'],
  },
  mp_2fa: {
    emoji: '🌍',
    badge: 'Panel Maestro',
    title: '2FA Global y Geo-Fence',
    desc: 'Permite encender o apagar el 2FA global, fuera de Chile o para administradores dentro de Chile.',
    points: [
      'Control inmediato para viajes o contingencias.',
      'Bajar la protección exige código al correo.',
      'Aplicado en vivo en el servidor.',
    ],
    files: ['functions/api/session-auth.ts', 'functions/lib/securityPolicy.ts'],
  },
  mp_passkey: {
    emoji: '👆',
    badge: 'Panel Maestro',
    title: 'Passkeys FIDO2 (Biometría / PIN)',
    desc: 'Habilita o suspende el acceso y registro sin contraseña mediante biometría o llave física.',
    points: [
      'Validado directamente en el servidor.',
      'Desactivarlo exige autorización OTP por correo.',
      'Se refleja en el formulario de login.',
    ],
    files: ['functions/api/passkey-auth.ts', 'src/components/LoginScreen.tsx'],
  },
  mp_ratelimit: {
    emoji: '⏱️',
    badge: 'Panel Maestro',
    title: 'Rate-Limit Estricto vs Oficina NAT',
    desc: 'Alterna entre defensa estricta anti-fuerza bruta y límite amplio para oficinas compartidas.',
    points: [
      'Estricto: 35 intentos/5 min IP · 10/15 min cuenta.',
      'Contingencia NAT: 120/5 min IP · 30/15 min cuenta.',
      'Flexibilizarlo exige código OTP al correo.',
    ],
    files: ['functions/api/session-auth.ts'],
  },
  mp_services: {
    emoji: '🔌',
    badge: 'Panel Maestro',
    title: 'Portal Partner & Proxy de IA',
    desc: 'Interruptores maestros para suspender temporalmente el acceso externo de Partners o la Preventa IA.',
    points: [
      'Corta el servicio de inmediato a nivel servidor (503).',
      'Ideal ante mantenimiento o incidentes de seguridad.',
      'Restaurables en 1 clic sin OTP.',
    ],
    files: ['functions/api/partner-quote.ts', 'functions/api/ai-proxy.ts'],
  },
  mp_emergency: {
    emoji: '🚨',
    badge: 'Emergencia',
    title: 'Modo Mantenimiento y Revocación',
    desc: 'Bloquea temporalmente el ingreso a no-administradores o expulsa todos los dispositivos de una cuenta.',
    points: [
      'Protege ante pérdida de equipo o incidente activo.',
      'Rota el epoch de sesión al instante.',
      'Exige obligatoriamente OTP al correo del Admin.',
    ],
    files: ['functions/api/session-auth.ts', 'src/components/AdminSecurityMasterPanel.tsx'],
  },
  com_excel: {
    emoji: '📊',
    badge: 'Entrada',
    title: 'Excel CCW (.xlsx / .xls)',
    desc: 'Carga estimaciones oficiales de Cisco para calcular costos, internación, arancel y márgenes.',
    points: [
      'Normaliza encabezados y formatos duales.',
      'Detecta archivos equivocados entre CCW y CCW-R.',
      'Procesamiento rápido en Web Worker.',
    ],
    files: ['src/core/excelEngine.ts', 'src/components/UploadView.tsx'],
  },
  com_ccwr: {
    emoji: '🛡️',
    badge: 'Entrada',
    title: 'Planilla CCW-R (Servicios)',
    desc: 'Cotizador especializado para renovaciones SmartNet, contratos prepago y suscripciones mensuales.',
    points: [
      'Soporta Goal Seek de margen bruto.',
      'Fechas compatibles con filtros de período.',
      'Se integra con Pipeline, Forecast y Demanda E1.',
    ],
    files: ['src/modules/ccwrQuote/CcwrQuoteView.tsx', 'src/modules/ccwrQuote/ccwrParser.ts'],
  },
  com_optiona: {
    emoji: '🧮',
    badge: 'Motor Financiero',
    title: 'Fórmula Financiera Opción A',
    desc: 'Aplica las reglas oficiales de Intcomex Chile para hardware, licencias intangibles y arancel.',
    points: [
      'Internación, arancel aduanero y margen ROS.',
      'Permite parámetros personalizados por línea madre.',
      'Lead time digital máximo de 5 días sin hardware.',
    ],
    files: ['src/core/calculations.ts'],
  },
  com_fasttrack: {
    emoji: '⚡',
    badge: 'Motor Financiero',
    title: 'Auditoría Fast Track',
    desc: 'Detecta automáticamente SKUs con promociones vigentes de Cisco para mejorar la competitividad.',
    points: [
      'Calcula ahorro real por línea y total contrato.',
      'Soporta precios con formato US y miles.',
      'Aplicación opcional antes de exportar.',
    ],
    files: ['src/modules/fasttrack/fastTrackAuditor.ts', 'src/modules/fasttrack/fastTrackParser.ts'],
  },
  com_mining: {
    emoji: '⛏️',
    badge: 'Motor Financiero',
    title: 'Observador Minero y SNT',
    desc: 'Revisa condiciones comerciales especiales de cuentas mineras y oportunidades de migración SNT.',
    points: [
      'Alerta descuentos especiales sobre el umbral.',
      'Genera correo de escalamiento con Deal ID real.',
      'Oculto automáticamente en Modo Cliente.',
    ],
    files: ['src/modules/mining/MiningAlertModal.tsx', 'src/modules/mining/miningDetector.ts'],
  },
  com_goalseek: {
    emoji: '🎯',
    badge: 'Motor Financiero',
    title: 'Goal Seek (Precio Objetivo)',
    desc: 'Calcula automáticamente los porcentajes exactos para llegar a un total de venta objetivo.',
    points: [
      'Respeta explícitamente líneas fijadas en 0%.',
      'Compatible con modo estándar y líneas custom.',
      'Búsqueda binaria con ajuste fino al 0.1%.',
    ],
    files: ['src/core/calculations.ts'],
  },
  com_excelout: {
    emoji: '📑',
    badge: 'Salida Oficial',
    title: 'Excel Oficial (Versiones v0–vN)',
    desc: 'Exporta la cotización lista para cliente o auditoría preservando metadatos internos y versiones.',
    points: [
      'Guarda versión original (v0_RAW) y revisiones (v1, v2...).',
      'Compresión segura sin bloquear Chromium.',
      'Nombre de archivo estandarizado automático.',
    ],
    files: ['src/core/excelEngine.ts', 'src/components/DownloadModal.tsx'],
  },
  com_pdfpptx: {
    emoji: '📄',
    badge: 'Salida Oficial',
    title: 'PDF Vectorial y PPTX Comercial',
    desc: 'Genera propuestas ejecutivas listas para presentar a gerencia o al cliente final.',
    points: [
      'Conversión limpia a USD, CLP y UF.',
      'Sin duplicación de monedas ni pérdida de dígitos.',
      'Se construye 100% en el equipo del usuario.',
    ],
    files: ['src/modules/estimate/nativeProposalExporter.ts'],
  },
  com_dsv: {
    emoji: '📦',
    badge: 'Salida Oficial',
    title: 'Generador DSV (48 Columnas)',
    desc: 'Prepara la planilla oficial Direct Ship Vendor lista para cargar en Cisco/Intcomex.',
    points: [
      'Excluye ítems SaaS no elegibles con alerta visual.',
      'Sugiere código XCL del Partner con búsqueda difusa.',
      'Detecta automáticamente bodega E1 o ED.',
    ],
    files: ['src/modules/dsv/DsvModal.tsx', 'src/modules/dsv/DsvView.tsx'],
  },
  com_bo: {
    emoji: '🚚',
    badge: 'Inteligencia',
    title: 'Tracking BO + FedEx',
    desc: 'Seguimiento completo de órdenes de compra (OC), Sales Orders (SO) y despachos en tránsito.',
    points: [
      'Sincroniza estados con Forecast y Demand E1.',
      'Seguimiento de guías FedEx en tiempo real.',
      'Agrupación inteligente por línea y bodega.',
    ],
    files: ['src/modules/bo/BoTrackingView.tsx', 'src/modules/bo/boTrackingService.ts'],
  },
  com_pipeline: {
    emoji: '📈',
    badge: 'Inteligencia',
    title: 'Pipeline Comercial',
    desc: 'Tablero de oportunidades activas con probabilidades de avance, alertas de Price Protection y cierre.',
    points: [
      'Detecta automáticamente planillas equivocadas.',
      'Deduplicación al re-importar Excel.',
      'Cálculo ponderado de ventas por mes y PM.',
    ],
    files: ['src/modules/pipeline/PipelineView.tsx', 'src/modules/pipeline/pipelineService.ts'],
  },
  com_forecast: {
    emoji: '🗓️',
    badge: 'Inteligencia',
    title: 'Forecast Comercial (36 Col.)',
    desc: 'Proyección consolidada de ventas que cruza Estimates, BO, DSV y Pipeline sin duplicar deals.',
    points: [
      'Sincronización incremental (solo cambios reales).',
      'No mezcla ventas con distinta OC/NV o cuota anual.',
      'Clasifica Hardware, Servicios, SaaS y Meraki.',
    ],
    files: ['src/modules/forecast/ForecastView.tsx', 'src/modules/forecast/forecastService.ts'],
  },
  com_demand: {
    emoji: '🏭',
    badge: 'Inteligencia',
    title: 'Demanda & Stock E1',
    desc: 'Analiza qué equipos se venden y cotizan realmente para sugerir stock en bodega E1 sin sobrecomprar.',
    points: [
      'Doble medición anti-inflación (Winsorización + Mediana).',
      'Ignora mega-proyectos aislados y equipos EOL.',
      'Cruza Estimates, CCW-R, BO y Forecast.',
    ],
    files: ['src/modules/demandIntelligence/demandIntelligenceService.ts'],
  },
  off_queue: {
    emoji: '🗂️',
    badge: 'Resiliencia',
    title: 'Cola Offline Persistente',
    desc: 'Guarda en orden cada cambio hecho sin Internet para enviarlo apenas vuelva la conexión.',
    points: [
      'Protegida en SQLite/IndexedDB (no se pierde al recargar).',
      'Evita resucitar registros eliminados offline.',
      'Reintentos seguros en segundo plano.',
    ],
    files: ['src/core/storage/offlineSyncQueue.ts'],
  },
  off_sync: {
    emoji: '🔄',
    badge: 'Resiliencia',
    title: 'Sincronización Inteligente',
    desc: 'Reconcilia los cambios locales con la nube sin pisar lo que otros PMs editaron.',
    points: [
      'Compara versiones y timestamps reales del servidor.',
      'Si dos personas editaron lo mismo, abre el modal de conflicto.',
      'Permite mantener copia, sobrescribir o descartar.',
    ],
    files: ['src/components/OfflineConflictModal.tsx', 'src/modules/cloud/firestoreService.ts'],
  },
};

export const ArchitectureTopologyView: React.FC = () => {
  const { currentUser } = useCiscoAutomatedStore();
  const isAdmin = isAdminRole(currentUser);
  const [activeTab, setActiveTab] = useState<TopologyTabId>('general');
  const [selectedKey, setSelectedKey] = useState<string>('firestore');
  const [modalKey, setModalKey] = useState<string | null>(null);

  useEffect(() => {
    if (!modalKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalKey]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto p-6 rounded-2xl bg-slate-900 border border-rose-500/40 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
        <h2 className="text-base font-black text-white">Acceso Restringido al Administrador</h2>
        <p className="text-xs text-slate-400">
          La topología de arquitectura solo está disponible para cuentas con rol Administrador.
        </p>
      </div>
    );
  }

  const openNode = (key: string) => {
    setSelectedKey(key);
    setModalKey(key);
  };

  const selectedInfo = NODE_INFO[selectedKey] || NODE_INFO.firestore;
  const modalInfo = modalKey ? NODE_INFO[modalKey] : null;
  const cardCls = (key: string, borderCls: string) =>
    `transition-all duration-150 hover:-translate-y-0.5 hover:shadow-xl cursor-pointer ${borderCls} ${
      selectedKey === key ? 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-slate-950' : ''
    }`;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <style>{`
        @keyframes topoFlowDash { to { stroke-dashoffset: -28; } }
        .topo-flow-line { stroke-dasharray: 8 6; animation: topoFlowDash 1.4s linear infinite; }
      `}</style>

      {/* Header */}
      <div className="bg-slate-900/95 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-600 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-lg">
            <Network className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                Topología Gráfica — Cisco Automated
              </h1>
              <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                {getFormattedAppVersion()}
              </span>
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-950/80 text-rose-300 border border-rose-700/50">
                Solo Admin
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Haz clic en cualquier icono o silo para abrir su leyenda resumida y ver qué archivos lo implementan.
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1 sm:pb-0">
          {([
            ['general', '🗺️ Topología General'],
            ['security', '🛡️ Seguridad Zero-Trust'],
            ['commercial', '💼 Flujo Comercial'],
            ['offline', '⚡ Modo Offline / Local'],
          ] as Array<[TopologyTabId, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition cursor-pointer ${
                activeTab === id
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-lg shadow-indigo-600/25'
                  : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-9 bg-slate-900/95 border border-slate-800 rounded-2xl p-4 sm:p-6 overflow-x-auto shadow-xl">
          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-4 mb-5 border-b border-slate-800 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-sky-500" />Canales / Usuarios</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-indigo-500" />Motores & Frontend</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-amber-500" />Seguridad Edge BFF</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-emerald-500" />Silos de Datos (BD)</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-pink-500" />APIs Externas & IA</span>
          </div>

          {activeTab === 'general' && (
            <div className="space-y-6 min-w-[680px]">
              {/* Layer 1 */}
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-sky-400 mb-3">
                  1. Canales de Acceso (Usuarios y Partners)
                </div>
                <div className="grid grid-cols-4 gap-3">
                  <button type="button" onClick={() => openNode('web')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('web', 'border-sky-500/40')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <rect x="8" y="12" width="48" height="32" rx="4" fill="#0ea5e9" fillOpacity="0.18" stroke="#0ea5e9" strokeWidth="2.5" />
                      <rect x="13" y="17" width="38" height="22" rx="2" fill="#0284c7" fillOpacity="0.35" />
                      <path d="M4 46h56l-4 6H8l-4-6Z" fill="#0ea5e9" fillOpacity="0.5" />
                      <circle cx="32" cy="28" r="5" fill="#e0f2fe" />
                    </svg>
                    <div className="text-xs font-black text-white">Navegador Web</div>
                    <div className="text-xs text-slate-400 mt-0.5">React 19 + PWA</div>
                  </button>

                  <button type="button" onClick={() => openNode('mobile')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('mobile', 'border-sky-500/40')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <rect x="19" y="6" width="26" height="52" rx="5" fill="#38bdf8" fillOpacity="0.18" stroke="#38bdf8" strokeWidth="2.5" />
                      <rect x="23" y="12" width="18" height="36" rx="2" fill="#0284c7" fillOpacity="0.35" />
                      <circle cx="32" cy="53" r="2" fill="#38bdf8" />
                      <path d="M26 22h12M26 28h12M26 34h8" stroke="#e0f2fe" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    <div className="text-xs font-black text-white">Móvil / Tablet</div>
                    <div className="text-xs text-slate-400 mt-0.5">UI Táctil Adaptativa</div>
                  </button>

                  <button type="button" onClick={() => openNode('desktop')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('desktop', 'border-indigo-500/40')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <rect x="10" y="10" width="44" height="30" rx="4" fill="#6366f1" fillOpacity="0.2" stroke="#6366f1" strokeWidth="2.5" />
                      <path d="M26 40v8M38 40v8M20 48h24" stroke="#6366f1" strokeWidth="3" strokeLinecap="round" />
                      <path d="M26 22l6-4 6 4v7l-6 4-6-4v-7Z" fill="#818cf8" fillOpacity="0.65" stroke="#e0e7ff" strokeWidth="1.5" />
                    </svg>
                    <div className="text-xs font-black text-white">App Desktop .exe</div>
                    <div className="text-xs text-slate-400 mt-0.5">Python + PyWebView</div>
                  </button>

                  <button type="button" onClick={() => openNode('partner')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('partner', 'border-pink-500/40')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <circle cx="32" cy="32" r="24" fill="#ec4899" fillOpacity="0.16" stroke="#ec4899" strokeWidth="2.5" />
                      <ellipse cx="32" cy="32" rx="11" ry="24" stroke="#f472b6" strokeWidth="2" />
                      <path d="M9 24h46M9 40h46" stroke="#f472b6" strokeWidth="2" />
                      <circle cx="46" cy="46" r="8" fill="#10b981" stroke="#fff" strokeWidth="2" />
                      <path d="M42.5 46l2.5 2.5 4.5-4.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <div className="text-xs font-black text-white">Portal Partner</div>
                    <div className="text-xs text-slate-400 mt-0.5">Firma FES + OTP</div>
                  </button>
                </div>
              </div>

              <svg className="w-full h-7" viewBox="0 0 800 28" preserveAspectRatio="none">
                <path d="M100 0 L100 14 L400 14 L400 28" fill="none" stroke="#0ea5e9" strokeWidth="2.5" className="topo-flow-line" />
                <path d="M300 0 L300 14 L400 14" fill="none" stroke="#38bdf8" strokeWidth="2.5" className="topo-flow-line" />
                <path d="M500 0 L500 14 L400 14" fill="none" stroke="#6366f1" strokeWidth="2.5" className="topo-flow-line" />
                <path d="M700 0 L700 14 L400 14" fill="none" stroke="#ec4899" strokeWidth="2.5" className="topo-flow-line" />
                <polygon points="394,20 406,20 400,28" fill="#6366f1" />
              </svg>

              {/* Layer 2 */}
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-indigo-400 mb-3">
                  2. Cerebro Local en el Equipo (Frontend Modular & Silo Local)
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <button type="button" onClick={() => openNode('worker')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-4 text-center ${cardCls('worker', 'border-indigo-500/40')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <circle cx="24" cy="30" r="13" fill="#6366f1" fillOpacity="0.22" stroke="#6366f1" strokeWidth="2.5" />
                      <circle cx="24" cy="30" r="5" fill="#818cf8" />
                      <circle cx="44" cy="40" r="10" fill="#8b5cf6" fillOpacity="0.22" stroke="#8b5cf6" strokeWidth="2.5" />
                      <circle cx="44" cy="40" r="4" fill="#a78bfa" />
                      <path d="M24 13v4M24 43v4M7 30h4M37 30h4" stroke="#6366f1" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                    <div className="text-xs font-black text-white">Motor Excel / PDF / PPTX</div>
                    <div className="text-xs text-slate-400 mt-0.5">Web Worker en paralelo</div>
                  </button>

                  <button type="button" onClick={() => openNode('store')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-4 text-center ${cardCls('store', 'border-indigo-500/40')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <circle cx="32" cy="32" r="9" fill="#6366f1" stroke="#e0e7ff" strokeWidth="2" />
                      <ellipse cx="32" cy="32" rx="24" ry="10" stroke="#818cf8" strokeWidth="2.5" />
                      <ellipse cx="32" cy="32" rx="24" ry="10" stroke="#a78bfa" strokeWidth="2.5" transform="rotate(60 32 32)" />
                      <ellipse cx="32" cy="32" rx="24" ry="10" stroke="#38bdf8" strokeWidth="2.5" transform="rotate(-60 32 32)" />
                    </svg>
                    <div className="text-xs font-black text-white">Estado Reactivo Central</div>
                    <div className="text-xs text-slate-400 mt-0.5">store.tsx + Zustand 5</div>
                  </button>

                  <button type="button" onClick={() => openNode('localdb')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-4 text-center ${cardCls('localdb', 'border-emerald-500/45')}`}>
                    <svg className="w-12 h-12 mx-auto mb-2" viewBox="0 0 64 64" fill="none">
                      <defs>
                        <linearGradient id="topoSiloLocal" x1="14" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#34d399" />
                          <stop offset="1" stopColor="#059669" />
                        </linearGradient>
                      </defs>
                      <path d="M14 16v32c0 5 8.1 9 18 9s18-4 18-9V16" fill="url(#topoSiloLocal)" fillOpacity="0.25" stroke="#10b981" strokeWidth="2.5" />
                      <ellipse cx="32" cy="16" rx="18" ry="8" fill="url(#topoSiloLocal)" fillOpacity="0.55" stroke="#10b981" strokeWidth="2.5" />
                      <path d="M14 28c0 4.4 8.1 8 18 8s18-3.6 18-8" stroke="#10b981" strokeWidth="2.2" />
                      <path d="M14 39c0 4.4 8.1 8 18 8s18-3.6 18-8" stroke="#10b981" strokeWidth="2.2" />
                    </svg>
                    <div className="text-xs font-black text-white">Silo Local-First</div>
                    <div className="text-xs text-slate-400 mt-0.5">SQLite WASM + IndexedDB</div>
                  </button>
                </div>
              </div>

              <svg className="w-full h-8" viewBox="0 0 800 32" preserveAspectRatio="none">
                <path d="M400 0 L400 30" fill="none" stroke="#f59e0b" strokeWidth="3" className="topo-flow-line" />
                <polygon points="393,22 407,22 400,32" fill="#f59e0b" />
                <rect x="295" y="4" width="210" height="18" rx="9" fill="#f59e0b" fillOpacity="0.18" stroke="#f59e0b" strokeWidth="1" />
                <text x="400" y="16" textAnchor="middle" fill="#fbbf24" fontSize="11" fontWeight="700">HTTPS · CSRF · HMAC · RBAC</text>
              </svg>

              {/* Layer 3 */}
              <div className="rounded-2xl p-4 border-2 border-amber-500/45 bg-gradient-to-br from-amber-500/10 to-rose-500/5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="text-xs font-black uppercase tracking-wider text-amber-400">
                    3. Muralla Edge BFF — Cero Secretos en Cliente
                  </div>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Zero-Trust
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-3">
                  <button type="button" onClick={() => openNode('edge_auth')} title="Clic para ver leyenda resumida" className={`bg-slate-900 border rounded-xl p-3 text-center ${cardCls('edge_auth', 'border-amber-500/40')}`}>
                    <svg className="w-11 h-11 mx-auto mb-1.5" viewBox="0 0 64 64" fill="none">
                      <path d="M32 6L12 14v16c0 13.5 8.5 23.8 20 28 11.5-4.2 20-14.5 20-28V14L32 6Z" fill="#f59e0b" fillOpacity="0.22" stroke="#f59e0b" strokeWidth="2.5" />
                      <rect x="24" y="29" width="16" height="13" rx="2.5" fill="#fbbf24" />
                      <path d="M27 29v-4a5 5 0 0 1 10 0v4" stroke="#f59e0b" strokeWidth="2.5" />
                    </svg>
                    <div className="text-xs font-black text-white">Session Auth</div>
                    <div className="text-xs text-slate-400">2FA + Panel Maestro</div>
                  </button>

                  <button type="button" onClick={() => openNode('edge_db')} title="Clic para ver leyenda resumida" className={`bg-slate-900 border rounded-xl p-3 text-center ${cardCls('edge_db', 'border-amber-500/40')}`}>
                    <svg className="w-11 h-11 mx-auto mb-1.5" viewBox="0 0 64 64" fill="none">
                      <rect x="10" y="10" width="44" height="13" rx="3" fill="#f59e0b" fillOpacity="0.25" stroke="#f59e0b" strokeWidth="2.2" />
                      <rect x="10" y="26" width="44" height="13" rx="3" fill="#f59e0b" fillOpacity="0.25" stroke="#f59e0b" strokeWidth="2.2" />
                      <rect x="10" y="42" width="44" height="13" rx="3" fill="#f59e0b" fillOpacity="0.25" stroke="#f59e0b" strokeWidth="2.2" />
                      <circle cx="18" cy="16.5" r="2.2" fill="#10b981" />
                      <circle cx="18" cy="32.5" r="2.2" fill="#10b981" />
                      <circle cx="18" cy="48.5" r="2.2" fill="#38bdf8" />
                    </svg>
                    <div className="text-xs font-black text-white">Cloud-DB Proxy</div>
                    <div className="text-xs text-slate-400">RBAC + Versiones</div>
                  </button>

                  <button type="button" onClick={() => openNode('edge_mail')} title="Clic para ver leyenda resumida" className={`bg-slate-900 border rounded-xl p-3 text-center ${cardCls('edge_mail', 'border-rose-500/40')}`}>
                    <svg className="w-11 h-11 mx-auto mb-1.5" viewBox="0 0 64 64" fill="none">
                      <rect x="8" y="14" width="48" height="36" rx="5" fill="#fb7185" fillOpacity="0.2" stroke="#f43f5e" strokeWidth="2.5" />
                      <path d="M10 18l22 18 22-18" stroke="#f43f5e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="50" cy="46" r="8" fill="#f59e0b" />
                      <text x="50" y="50" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="800">6</text>
                    </svg>
                    <div className="text-xs font-black text-white">Motor OTP / FES</div>
                    <div className="text-xs text-slate-400">Códigos por Correo</div>
                  </button>

                  <button type="button" onClick={() => openNode('edge_ext')} title="Clic para ver leyenda resumida" className={`bg-slate-900 border rounded-xl p-3 text-center ${cardCls('edge_ext', 'border-purple-500/40')}`}>
                    <svg className="w-11 h-11 mx-auto mb-1.5" viewBox="0 0 64 64" fill="none">
                      <path d="M18 46h29a11 11 0 0 0 2-21.8A15 15 0 0 0 20 20a13 13 0 0 0-2 26Z" fill="#a855f7" fillOpacity="0.22" stroke="#a855f7" strokeWidth="2.5" />
                      <path d="M26 36l6-6 6 6M32 30v12" stroke="#d8b4fe" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <div className="text-xs font-black text-white">Proxies API & IA</div>
                    <div className="text-xs text-slate-400">Cisco · FedEx · MCP</div>
                  </button>
                </div>
              </div>

              <svg className="w-full h-7" viewBox="0 0 800 28" preserveAspectRatio="none">
                <path d="M160 0 L160 26" fill="none" stroke="#10b981" strokeWidth="2.5" className="topo-flow-line" />
                <path d="M320 0 L320 26" fill="none" stroke="#14b8a6" strokeWidth="2.5" className="topo-flow-line" />
                <path d="M480 0 L480 26" fill="none" stroke="#ec4899" strokeWidth="2.5" className="topo-flow-line" />
                <path d="M640 0 L640 26" fill="none" stroke="#06b6d4" strokeWidth="2.5" className="topo-flow-line" />
                <polygon points="154,20 166,20 160,28" fill="#10b981" />
                <polygon points="314,20 326,20 320,28" fill="#14b8a6" />
                <polygon points="474,20 486,20 480,28" fill="#ec4899" />
                <polygon points="634,20 646,20 640,28" fill="#06b6d4" />
              </svg>

              {/* Layer 4 */}
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-emerald-400 mb-3">
                  4. Silos de Base de Datos en la Nube e Integraciones Externas
                </div>
                <div className="grid grid-cols-5 gap-3">
                  <button type="button" onClick={() => openNode('firestore')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('firestore', 'border-emerald-500/45')}`}>
                    <svg className="w-12 h-14 mx-auto mb-1.5" viewBox="0 0 64 72" fill="none">
                      <defs>
                        <linearGradient id="topoSiloCloud" x1="12" y1="8" x2="52" y2="62" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#10b981" />
                          <stop offset="1" stopColor="#047857" />
                        </linearGradient>
                      </defs>
                      <path d="M10 14v44c0 5.5 9.8 10 22 10s22-4.5 22-10V14" fill="url(#topoSiloCloud)" fillOpacity="0.28" stroke="#10b981" strokeWidth="2.5" />
                      <ellipse cx="32" cy="14" rx="22" ry="8" fill="url(#topoSiloCloud)" fillOpacity="0.7" stroke="#10b981" strokeWidth="2.5" />
                      <path d="M10 28c0 4.8 9.8 8.5 22 8.5s22-3.7 22-8.5" stroke="#10b981" strokeWidth="2.2" />
                      <path d="M10 43c0 4.8 9.8 8.5 22 8.5s22-3.7 22-8.5" stroke="#10b981" strokeWidth="2.2" />
                      <circle cx="48" cy="24" r="2.2" fill="#a7f3d0" />
                      <circle cx="48" cy="39" r="2.2" fill="#a7f3d0" />
                      <circle cx="48" cy="54" r="2.2" fill="#a7f3d0" />
                    </svg>
                    <div className="text-xs font-black text-white">Silo Base Datos</div>
                    <div className="text-xs text-slate-400">Retención 6 años</div>
                  </button>

                  <button type="button" onClick={() => openNode('kv')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('kv', 'border-teal-500/45')}`}>
                    <svg className="w-12 h-14 mx-auto mb-1.5" viewBox="0 0 64 72" fill="none">
                      <path d="M14 20v36c0 4.5 8 8 18 8s18-3.5 18-8V20" fill="#14b8a6" fillOpacity="0.24" stroke="#14b8a6" strokeWidth="2.5" />
                      <ellipse cx="32" cy="20" rx="18" ry="7" fill="#14b8a6" fillOpacity="0.6" stroke="#14b8a6" strokeWidth="2.5" />
                      <path d="M35 28l-9 14h8l-3 14 11-16h-8l1-12Z" fill="#99f6e4" stroke="#0d9488" strokeWidth="1.2" />
                    </svg>
                    <div className="text-xs font-black text-white">Silo Rápido KV</div>
                    <div className="text-xs text-slate-400">Passkeys & Límites</div>
                  </button>

                  <button type="button" onClick={() => openNode('ai')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('ai', 'border-pink-500/45')}`}>
                    <svg className="w-12 h-14 mx-auto mb-1.5" viewBox="0 0 64 72" fill="none">
                      <line x1="32" y1="8" x2="32" y2="18" stroke="#ec4899" strokeWidth="3" strokeLinecap="round" />
                      <circle cx="32" cy="8" r="4" fill="#f472b6" />
                      <rect x="12" y="18" width="40" height="32" rx="9" fill="#ec4899" fillOpacity="0.2" stroke="#ec4899" strokeWidth="2.5" />
                      <circle cx="24" cy="33" r="4.5" fill="#f472b6" />
                      <circle cx="40" cy="33" r="4.5" fill="#f472b6" />
                      <path d="M24 43h16" stroke="#fbcfe8" strokeWidth="3" strokeLinecap="round" />
                      <rect x="20" y="54" width="24" height="10" rx="4" fill="#ec4899" fillOpacity="0.3" />
                    </svg>
                    <div className="text-xs font-black text-white">Preventa IA</div>
                    <div className="text-xs text-slate-400">Grounding 2026</div>
                  </button>

                  <button type="button" onClick={() => openNode('cisco')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('cisco', 'border-cyan-500/45')}`}>
                    <svg className="w-12 h-14 mx-auto mb-1.5" viewBox="0 0 64 72" fill="none">
                      <rect x="10" y="20" width="44" height="32" rx="8" fill="#06b6d4" fillOpacity="0.18" stroke="#06b6d4" strokeWidth="2.5" />
                      <path d="M18 32v8M25 27v18M32 31v10M39 27v18M46 32v8" stroke="#22d3ee" strokeWidth="3.5" strokeLinecap="round" />
                    </svg>
                    <div className="text-xs font-black text-white">APIs Cisco</div>
                    <div className="text-xs text-slate-400">CCW · Órdenes · EoX</div>
                  </button>

                  <button type="button" onClick={() => openNode('fedex')} title="Clic para ver leyenda resumida" className={`bg-slate-950 border rounded-2xl p-3.5 text-center ${cardCls('fedex', 'border-violet-500/45')}`}>
                    <svg className="w-12 h-14 mx-auto mb-1.5" viewBox="0 0 64 72" fill="none">
                      <rect x="6" y="22" width="32" height="24" rx="3" fill="#8b5cf6" fillOpacity="0.28" stroke="#8b5cf6" strokeWidth="2.5" />
                      <path d="M38 28h12l8 10v8H38V28Z" fill="#f97316" fillOpacity="0.35" stroke="#f97316" strokeWidth="2.5" strokeLinejoin="round" />
                      <circle cx="18" cy="50" r="6" fill="#334155" stroke="#c4b5fd" strokeWidth="2.5" />
                      <circle cx="48" cy="50" r="6" fill="#334155" stroke="#fdba74" strokeWidth="2.5" />
                    </svg>
                    <div className="text-xs font-black text-white">FedEx Tracking</div>
                    <div className="text-xs text-slate-400">Envíos en Vivo</div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="space-y-5 min-w-[680px]">
              <div className="text-xs font-black uppercase tracking-wider text-amber-400">
                Capas de Defensa y Panel Maestro del Administrador
              </div>
              <div className="grid grid-cols-5 gap-3 items-center">
                {([
                  ['sec_user', '👤', '1. Usuario / Admin', 'Web, Móvil o Desktop', 'border-sky-500/40'],
                  ['sec_antibot', '🛡️', '2. Anti-Bot Invisible', 'Carga rápida + Rate Limit', 'border-indigo-500/40'],
                  ['sec_auth', '🔑', '3. PBKDF2 / Passkey', 'Cero claves en cliente', 'border-amber-500/45'],
                  ['sec_otp', '📧', '4. OTP 2FA / Correo', 'Geo-Fence + 6 dígitos', 'border-rose-500/45'],
                  ['sec_silo', '🏛️', '5. Silo Blindado', 'HMAC + RBAC + Auditoría', 'border-emerald-500/45'],
                ] as const).map(([key, emoji, title, sub, border]) => (
                  <button key={key} type="button" onClick={() => openNode(key)} className={`bg-slate-950 border rounded-2xl p-4 text-center ${cardCls(key, border)}`}>
                    <div className="text-3xl mb-1.5">{emoji}</div>
                    <div className="text-xs font-black text-white">{title}</div>
                    <div className="text-xs text-slate-400 mt-1">{sub}</div>
                  </button>
                ))}
              </div>

              <div className="rounded-2xl p-5 border-2 border-amber-500/45 bg-amber-500/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-black text-white">🔐 Panel Maestro de Seguridad (Solo Administrador)</div>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    Exige código al correo para desactivar
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  {([
                    ['mp_antibot', '✅ Anti-Bot Login Web'],
                    ['mp_2fa', '✅ 2FA Global y Geo-Fence'],
                    ['mp_passkey', '✅ Passkeys FIDO2'],
                    ['mp_ratelimit', '✅ Rate-Limit Estricto / NAT'],
                    ['mp_services', '✅ Portal Partner & Proxy IA'],
                    ['mp_emergency', '🚨 Modo Mantenimiento & Revocar'],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" onClick={() => openNode(key)} className={`text-left bg-slate-900 border border-slate-700 text-slate-100 rounded-xl p-3 font-semibold ${cardCls(key, 'border-slate-700')}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'commercial' && (
            <div className="space-y-5 min-w-[680px]">
              <div className="text-xs font-black uppercase tracking-wider text-emerald-400">
                Del Archivo Excel / Solicitud IA hasta la Bodega E1
              </div>
              <div className="grid grid-cols-4 gap-3">
                <div className="rounded-2xl p-4 border border-sky-500/40 bg-sky-500/5 space-y-2">
                  <div className="text-xs font-black uppercase text-sky-400">1. Entrada</div>
                  <button type="button" onClick={() => openNode('com_excel')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_excel', 'border-slate-700')}`}>📊 Excel CCW (.xlsx / .xls)</button>
                  <button type="button" onClick={() => openNode('com_ccwr')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_ccwr', 'border-slate-700')}`}>🛡️ Planilla CCW-R (Servicios)</button>
                  <button type="button" onClick={() => openNode('ai')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('ai', 'border-slate-700')}`}>🤖 Preventa IA (Texto)</button>
                  <button type="button" onClick={() => openNode('cisco')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('cisco', 'border-slate-700')}`}>🔌 Cisco API Directa</button>
                </div>

                <div className="rounded-2xl p-4 border border-indigo-500/40 bg-indigo-500/5 space-y-2">
                  <div className="text-xs font-black uppercase text-indigo-400">2. Motor Financiero</div>
                  <button type="button" onClick={() => openNode('com_optiona')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_optiona', 'border-slate-700')}`}>🧮 Opción A (Int / Ar / ROS)</button>
                  <button type="button" onClick={() => openNode('com_fasttrack')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_fasttrack', 'border-slate-700')}`}>⚡ Descuentos Fast Track</button>
                  <button type="button" onClick={() => openNode('com_mining')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_mining', 'border-slate-700')}`}>⛏️ Observador Minero / SNT</button>
                  <button type="button" onClick={() => openNode('com_goalseek')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_goalseek', 'border-slate-700')}`}>🎯 Goal Seek Objetivo</button>
                </div>

                <div className="rounded-2xl p-4 border border-amber-500/40 bg-amber-500/5 space-y-2">
                  <div className="text-xs font-black uppercase text-amber-400">3. Salidas Oficiales</div>
                  <button type="button" onClick={() => openNode('com_excelout')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_excelout', 'border-slate-700')}`}>📑 Excel Oficial (v0–vN)</button>
                  <button type="button" onClick={() => openNode('com_pdfpptx')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_pdfpptx', 'border-slate-700')}`}>📄 PDF Vectorial & PPTX</button>
                  <button type="button" onClick={() => openNode('com_dsv')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_dsv', 'border-slate-700')}`}>📦 DSV Oficial (48 Col.)</button>
                  <button type="button" onClick={() => openNode('partner')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('partner', 'border-slate-700')}`}>✍️ Portal Partner (FES)</button>
                </div>

                <div className="rounded-2xl p-4 border border-emerald-500/40 bg-emerald-500/5 space-y-2">
                  <div className="text-xs font-black uppercase text-emerald-400">4. Inteligencia</div>
                  <button type="button" onClick={() => openNode('com_bo')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_bo', 'border-slate-700')}`}>🚚 Tracking BO + FedEx</button>
                  <button type="button" onClick={() => openNode('com_pipeline')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_pipeline', 'border-slate-700')}`}>📈 Pipeline Comercial</button>
                  <button type="button" onClick={() => openNode('com_forecast')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_forecast', 'border-slate-700')}`}>🗓️ Forecast (36 Col.)</button>
                  <button type="button" onClick={() => openNode('com_demand')} className={`w-full text-left text-xs bg-slate-900 text-slate-100 p-2.5 rounded-xl border ${cardCls('com_demand', 'border-slate-700')}`}>🏭 Demanda & Stock E1</button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'offline' && (
            <div className="space-y-5 min-w-[680px]">
              <div className="text-xs font-black uppercase tracking-wider text-cyan-400">
                Cómo funciona incluso sin Internet (Cero Pérdida de Datos)
              </div>
              <div className="grid grid-cols-3 gap-4 items-stretch">
                <button type="button" onClick={() => openNode('localdb')} className={`bg-slate-950 border rounded-2xl p-4 text-center space-y-2 ${cardCls('localdb', 'border-emerald-500/45')}`}>
                  <svg className="w-14 h-14 mx-auto" viewBox="0 0 64 64" fill="none">
                    <path d="M12 16v32c0 5 9 9 20 9s20-4 20-9V16" fill="#10b981" fillOpacity="0.22" stroke="#10b981" strokeWidth="2.5" />
                    <ellipse cx="32" cy="16" rx="20" ry="8" fill="#10b981" fillOpacity="0.6" stroke="#10b981" strokeWidth="2.5" />
                    <path d="M12 31c0 4.5 9 8 20 8s20-3.5 20-8" stroke="#10b981" strokeWidth="2" />
                  </svg>
                  <div className="text-xs font-black text-white">1. Silo Local en tu PC</div>
                  <p className="text-xs text-slate-400">SQLite WASM + IndexedDB guardan todo en el equipo al instante.</p>
                </button>

                <button type="button" onClick={() => openNode('off_queue')} className={`bg-slate-950 border rounded-2xl p-4 text-center space-y-2 ${cardCls('off_queue', 'border-amber-500/45')}`}>
                  <svg className="w-14 h-14 mx-auto" viewBox="0 0 64 64" fill="none">
                    <rect x="10" y="12" width="44" height="10" rx="3" fill="#f59e0b" fillOpacity="0.35" stroke="#f59e0b" strokeWidth="2" />
                    <rect x="10" y="27" width="44" height="10" rx="3" fill="#f59e0b" fillOpacity="0.28" stroke="#f59e0b" strokeWidth="2" />
                    <rect x="10" y="42" width="44" height="10" rx="3" fill="#f59e0b" fillOpacity="0.2" stroke="#f59e0b" strokeWidth="2" />
                    <circle cx="48" cy="17" r="2.5" fill="#fde047" />
                  </svg>
                  <div className="text-xs font-black text-white">2. Cola Offline Persistente</div>
                  <p className="text-xs text-slate-400">Si no hay red, los cambios se encolan sin bloquear tu trabajo.</p>
                </button>

                <button type="button" onClick={() => openNode('off_sync')} className={`bg-slate-950 border rounded-2xl p-4 text-center space-y-2 ${cardCls('off_sync', 'border-cyan-500/45')}`}>
                  <svg className="w-14 h-14 mx-auto" viewBox="0 0 64 64" fill="none">
                    <path d="M18 32a14 14 0 0 1 24-9.8L46 18v12H34l4.5-4.5A10 10 0 1 0 42 36" stroke="#06b6d4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M46 32a14 14 0 0 1-24 9.8L18 46V34h12l-4.5 4.5" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <div className="text-xs font-black text-white">3. Sincronización Inteligente</div>
                  <p className="text-xs text-slate-400">Al reconectar sube los cambios y avisa si hay conflicto de versiones.</p>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Side Inspector */}
        <aside className="xl:col-span-3 bg-slate-900/95 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xl">
          <div className="text-xs font-black uppercase tracking-wider text-slate-400">
            🔍 Detalle del Componente
          </div>
          <div className="inline-block text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
            {selectedInfo.badge}
          </div>
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <span>{selectedInfo.emoji}</span>
            <span>{selectedInfo.title}</span>
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">{selectedInfo.desc}</p>
          <div className="pt-2 border-t border-slate-800 space-y-1.5">
            <div className="text-xs font-bold text-slate-200">Archivos clave:</div>
            <ul className="text-xs font-mono text-slate-400 space-y-1 break-all">
              {selectedInfo.files.map((f) => (
                <li key={f}>• {f}</li>
              ))}
            </ul>
          </div>
          <div className="pt-3 border-t border-slate-800 grid grid-cols-2 gap-2 text-center">
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
              <div className="text-base font-black text-emerald-400">82/82</div>
              <div className="text-xs text-slate-400">Suites QA</div>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
              <div className="text-base font-black text-sky-400">105/105</div>
              <div className="text-xs text-slate-400">Vitest</div>
            </div>
          </div>
        </aside>
      </div>

      {/* Legend Popup Modal */}
      {modalInfo && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
          onClick={() => setModalKey(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={modalInfo.title}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-slate-900 border border-indigo-500/40 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center text-2xl shrink-0 bg-indigo-500/15 border border-indigo-500/30">
                  {modalInfo.emoji}
                </div>
                <div>
                  <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 mb-1">
                    {modalInfo.badge}
                  </span>
                  <h3 className="text-base font-black text-white leading-snug">{modalInfo.title}</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalKey(null)}
                aria-label="Cerrar leyenda"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-black uppercase tracking-wider text-emerald-400">¿Para qué sirve?</div>
                <p className="text-sm text-slate-200 leading-relaxed">{modalInfo.desc}</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
                <div className="text-xs font-black uppercase tracking-wider text-sky-400">Puntos clave</div>
                <ul className="text-xs text-slate-300 space-y-1">
                  {modalInfo.points.map((p) => (
                    <li key={p}>• {p}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-400">Archivos principales:</div>
                <ul className="text-xs font-mono text-slate-400 space-y-0.5 break-all">
                  {modalInfo.files.map((f) => (
                    <li key={f}>• {f}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
