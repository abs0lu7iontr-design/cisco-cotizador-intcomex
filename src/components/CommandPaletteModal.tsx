// ============================================================================
// CISCO AUTOMATED v2.37.0 - GLOBAL COMMAND PALETTE (Ctrl+K / Cmd+K)
// Búsqueda instantánea multi-módulo (<50ms) sobre Estimates, navegación y
// acciones rápidas comerciales con navegación 100% por teclado.
// ============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  FileSpreadsheet,
  Bot,
  LayoutDashboard,
  TrendingUp,
  PackageSearch,
  Settings,
  Calculator,
  Clock,
  ArrowRight,
  Command,
  Sparkles,
  X,
} from 'lucide-react';
import { useUiCommandStore } from '../core/stores/uiCommandStore';
import { getLocalEstimatesCache, hydrateEstimatesMirrorFromIdb } from '../hooks/useEstimatesMirror';
import type { CloudEstimateRecord } from '../modules/cloud/types';
import type { UserSession } from '../core/types';
import { canUserAccessEstimate, isAdminRole } from '../utils/accessControl';
import { isAppOffline } from '../core/storage/offlineModeManager';
import { useAccessibleModal } from '../utils/useAccessibleModal';

export interface CommandPaletteAction {
  id: string;
  group: 'Navegación' | 'Acciones Rápidas' | 'Cotizaciones Recientes';
  title: string;
  subtitle?: string;
  keywords: string;
  badge?: string;
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  onNavigate: (view: string) => void;
  onOpenEstimate?: (record: CloudEstimateRecord) => void;
  onTriggerUpload?: () => void;
  onTriggerDownload?: () => void;
  hasActiveEstimate?: boolean;
  currentUser?: UserSession | null;
}

const OFFLINE_BLOCKED_VIEWS = new Set([
  'configuriator',
  'dsv',
  'ccwr_quote',
  'stock_intelligence',
  'health',
  'users',
  'audit',
  'admin_security',
]);

function canUserSeeCachedEstimate(est: CloudEstimateRecord, currentUser?: UserSession | null): boolean {
  return canUserAccessEstimate(est, currentUser);
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  onNavigate,
  onOpenEstimate,
  onTriggerUpload,
  onTriggerDownload,
  hasActiveEstimate = false,
  currentUser = null,
}) => {
  const isOpen = useUiCommandStore((s) => s.isCommandPaletteOpen);
  const setOpen = useUiCommandStore((s) => s.setCommandPaletteOpen);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [mirrorRevision, setMirrorRevision] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { dialogProps, titleId } = useAccessibleModal({
    isOpen,
    onClose: () => setOpen(false),
  });

  // Escape closes palette; global Ctrl+K / Cmd+K is handled once by CommandPaletteHost in App.tsx
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    hydrateEstimatesMirrorFromIdb()
      .then(() => {
        if (active) setMirrorRevision((v) => v + 1);
      })
      .catch(() => {});
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [isOpen]);

  const actions = useMemo<CommandPaletteAction[]>(() => {
    if (!isOpen) return [];
    const closeAnd = (fn: () => void) => () => {
      setOpen(false);
      fn();
    };

    const offlineActive = isAppOffline();
    const userIsAdmin = isAdminRole(currentUser);

    const allNavItems: Array<CommandPaletteAction & { viewId: string; adminOnly?: boolean }> = [
      { id: 'nav-dashboard', viewId: 'dashboard', group: 'Navegación', title: 'Dashboard Analítico BI', subtitle: 'KPIs, ECharts interactivos y Win-Rate', keywords: 'dashboard bi graficos kpi inicio', onSelect: closeAnd(() => onNavigate('dashboard')) },
      { id: 'nav-quoter', viewId: 'quoter', group: 'Navegación', title: 'Cotizador Cisco CCW', subtitle: 'Motor Opción A (.xlsx y .xls)', keywords: 'cotizador ccw estimate excel margen', onSelect: closeAnd(() => onNavigate('quoter')) },
      { id: 'nav-quick-calc', viewId: 'quick_calc', group: 'Navegación', title: 'Calculadora Rápida Unitaria', subtitle: 'Calcular P/N, Neto Cisco, Internación, Arancel y Margen ROS sin Excel', keywords: 'calculadora rapida unitario simular margen internacion arancel sku', onSelect: closeAnd(() => onNavigate('quick_calc')) },
      { id: 'nav-configuriator', viewId: 'configuriator', group: 'Navegación', title: 'Preventa IA (Copiloto)', subtitle: 'Homologación, PDF/RFP y armado Madre-Hijo', keywords: 'preventa ia gemini copilot bom pdf homologacion', onSelect: closeAnd(() => onNavigate('configuriator')) },
      { id: 'nav-history', viewId: 'estimates', group: 'Navegación', title: 'Historial de Estimates', subtitle: 'Versiones v0–vN, bloques Cloud y auditoría', keywords: 'historial estimates nube versiones', onSelect: closeAnd(() => onNavigate('estimates')) },
      { id: 'nav-dsv', viewId: 'dsv', group: 'Navegación', title: 'Generador DSV Cisco', subtitle: '48 columnas oficiales y anualización J/K', keywords: 'dsv bom deal 48 columnas', onSelect: closeAnd(() => onNavigate('dsv')) },
      { id: 'nav-ccwr', viewId: 'ccwr_quote', group: 'Navegación', title: 'Cotizador CCW-R (Servicios)', subtitle: 'Renovaciones SmartNet mensuales y prepago', keywords: 'ccwr servicios smartnet renovaciones', onSelect: closeAnd(() => onNavigate('ccwr_quote')) },
      { id: 'nav-pipeline', viewId: 'pipeline', group: 'Navegación', title: 'Pipeline Comercial', subtitle: 'Oportunidades, etapas y Forecast', keywords: 'pipeline deals oportunidades ventas', onSelect: closeAnd(() => onNavigate('pipeline')) },
      { id: 'nav-forecast', viewId: 'forecast', group: 'Navegación', title: 'Forecast Comercial', subtitle: 'Proyección trimestral y exportación CSV', keywords: 'forecast proyeccion trimestre', onSelect: closeAnd(() => onNavigate('forecast')) },
      { id: 'nav-bo', viewId: 'bo_tracking', group: 'Navegación', title: 'Tracking BO & Envíos', subtitle: 'Órdenes, FedEx y Cisco Order Status', keywords: 'bo tracking ordenes fedex oc so', onSelect: closeAnd(() => onNavigate('bo_tracking')) },
      { id: 'nav-demand', viewId: 'stock_intelligence', group: 'Navegación', title: 'Demanda & Stock E1', subtitle: 'Inteligencia de inventario y bodega', keywords: 'demanda stock e1 bodega', onSelect: closeAnd(() => onNavigate('stock_intelligence')) },
      { id: 'nav-admin-security', viewId: 'admin_security', adminOnly: true, group: 'Navegación', title: 'Panel Maestro de Seguridad', subtitle: 'Controles maestros de ciberseguridad con autorización por correo', keywords: 'panel maestro seguridad ciberseguridad 2fa antibot mantenimiento otp admin', onSelect: closeAnd(() => onNavigate('admin_security')) },
      { id: 'nav-topology', viewId: 'topology', adminOnly: true, group: 'Navegación', title: 'Topología de Arquitectura', subtitle: 'Mapa gráfico interactivo con silos de datos y leyenda por icono', keywords: 'topologia arquitectura diagrama mapa silos seguridad flujo admin', onSelect: closeAnd(() => onNavigate('topology')) },
      { id: 'nav-health', viewId: 'health', adminOnly: true, group: 'Navegación', title: 'Salud del Sistema & Telemetría', subtitle: 'SQLite, Firestore, Edge y logs estructurados', keywords: 'salud health telemetria diagnostico', onSelect: closeAnd(() => onNavigate('health')) },
      { id: 'nav-settings', viewId: 'settings', group: 'Navegación', title: 'Configuración & Passkeys', subtitle: 'API Keys IA, Cisco APIs, Passkeys y Versión', keywords: 'configuracion settings passkey api key version', onSelect: closeAnd(() => onNavigate('settings')) },
    ];
    const navItems: CommandPaletteAction[] = allNavItems.filter((item) => {
      if (item.adminOnly && !userIsAdmin) return false;
      if (offlineActive && OFFLINE_BLOCKED_VIEWS.has(item.viewId)) return false;
      return true;
    });

    const quickItems: CommandPaletteAction[] = [];
    if (onTriggerUpload) {
      quickItems.push({
        id: 'act-upload',
        group: 'Acciones Rápidas',
        title: 'Subir nuevo Estimate (.xlsx / .xls)',
        subtitle: 'Importación en segundo plano con Web Worker',
        keywords: 'subir importar archivo excel xlsx xls',
        badge: 'Excel',
        onSelect: closeAnd(onTriggerUpload),
      });
    }
    if (hasActiveEstimate && onTriggerDownload) {
      quickItems.push({
        id: 'act-download',
        group: 'Acciones Rápidas',
        title: 'Descargar Excel / PDF Vectorial / PPTX / Portal Partner',
        subtitle: 'Abrir modal de exportación de la cotización activa',
        keywords: 'descargar exportar pdf pptx powerpoint excel compartir partner',
        badge: 'Exportar',
        onSelect: closeAnd(onTriggerDownload),
      });
    }

    const recentEstimates: CommandPaletteAction[] = [];
    if (onOpenEstimate) {
      void mirrorRevision;
      const local = getLocalEstimatesCache().filter((est) =>
        canUserSeeCachedEstimate(est, currentUser)
      );
      for (const est of local) {
        recentEstimates.push({
          id: `est-${est.id || est.estimateId}`,
          group: 'Cotizaciones Recientes',
          title: `${est.estimateId || 'Sin ID'} · ${est.partnerName || 'Partner'}`,
          subtitle: `${est.clientFinalName || 'Cliente'} · Deal ${est.dealId || 'N/A'} · $${Number(est.currentAmount || est.financialSummary?.totalCotizadoIntcomex || 0).toLocaleString('es-CL', { maximumFractionDigits: 2 })} USD`,
          keywords: `${est.estimateId} ${est.dealId} ${est.partnerName} ${est.clientFinalName} ${est.originalFileName}`.toLowerCase(),
          badge: est.activeVersionTag || `v${est.activeVersion ?? 1}`,
          onSelect: closeAnd(() => onOpenEstimate(est)),
        });
      }
    }

    return [...quickItems, ...navItems, ...recentEstimates];
  }, [isOpen, mirrorRevision, onNavigate, onOpenEstimate, onTriggerUpload, onTriggerDownload, hasActiveEstimate, setOpen, currentUser]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const nonRecent = actions.filter((a) => a.group !== 'Cotizaciones Recientes');
      const recentTop = actions.filter((a) => a.group === 'Cotizaciones Recientes').slice(0, 8);
      return [...nonRecent, ...recentTop].slice(0, 14);
    }
    const terms = q.split(/\s+/).filter(Boolean);
    return actions
      .filter((a) => {
        const hay = `${a.title} ${a.subtitle || ''} ${a.keywords} ${a.group}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 18);
  }, [actions, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const iconForGroup = (group: CommandPaletteAction['group']) => {
    if (group === 'Acciones Rápidas') return <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />;
    if (group === 'Cotizaciones Recientes') return <FileSpreadsheet className="w-4 h-4 text-cyan-400 shrink-0" />;
    return <ArrowRight className="w-4 h-4 text-indigo-400 shrink-0" />;
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-start justify-center pt-[10vh] p-4"
      onClick={() => setOpen(false)}
    >
      <div
        {...dialogProps}
        aria-labelledby={titleId}
        className="w-full max-w-2xl bg-slate-900 border border-indigo-500/40 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="sr-only">
          Paleta de comandos rápidos
        </h2>
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-800 bg-slate-950/90">
          <Search className="w-4 h-4 text-indigo-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === 'Enter' && filtered[selectedIndex]) {
                e.preventDefault();
                filtered[selectedIndex].onSelect();
              }
            }}
            placeholder="Buscar Estimate ID, Deal, Partner, módulo o acción rápida..."
            className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
          />
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-400">
            <Command className="w-3 h-3" /> K
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Cerrar paleta de comandos"
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto divide-y divide-slate-800/60">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No se encontraron coincidencias para &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={item.onSelect}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  idx === selectedIndex ? 'bg-indigo-600/20 text-white' : 'text-slate-300 hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {iconForGroup(item.group)}
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{item.title}</div>
                    {item.subtitle && (
                      <div className="text-[11px] text-slate-400 truncate">{item.subtitle}</div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.badge && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] font-mono text-indigo-300">
                      {item.badge}
                    </span>
                  )}
                  <span className="text-[10px] text-slate-500 uppercase font-semibold">{item.group}</span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-500">
          <span>↑↓ navegar · Enter abrir · Esc cerrar</span>
          <span className="flex items-center gap-1">
            <LayoutDashboard className="w-3 h-3" />
            <Bot className="w-3 h-3" />
            <TrendingUp className="w-3 h-3" />
            <PackageSearch className="w-3 h-3" />
            <Calculator className="w-3 h-3" />
            <Clock className="w-3 h-3" />
            <Settings className="w-3 h-3" />
          </span>
        </div>
      </div>
    </div>
  );
};
