// ============================================================================
// CISCO AUTOMATED v2.1 - APPLICATION SIDEBAR (COLLAPSIBLE & ROUNDED BRANDING)
// ============================================================================

import React from 'react';
import { UserSession, Role } from '../core/types';
import {
  LayoutDashboard,
  FileSpreadsheet,
  UploadCloud,
  FileCheck,
  Bot,
  History,
  Users,
  ShieldAlert,
  Settings,
  LogOut,
  ChevronRight,
  ChevronLeft,
  Menu,
  Truck,
  MessageSquare,
  BookOpen,
  Share2,
  Zap,
  Building2,
  ChevronDown,
  TrendingUp,
  Table,
  ShieldCheck,
  WifiOff,
  Activity,
  Boxes,
  KeyRound,
  Network,
} from 'lucide-react';
import { CISCO_AUTOMATED_SEAL_DATA_URI } from '../core/brandingLogos';
import { NavViewId } from '../core/store';
import { getFormattedAppVersion } from '../core/appVersion';
import { useOfflineMode } from '../core/storage/offlineModeManager';
import { useEstimatesMirror } from '../hooks/useEstimatesMirror';
import { getPendingAccessRequestsForUser } from '../modules/notifications/estimateAccessNotificationService';
import type { SystemHealthAlertSummary } from '../modules/health/healthService';
import { isAdminRole } from '../utils/accessControl';

const CLOUD_ONLY_VIEWS = new Set<NavViewId>([
  'configuriator',
  'feedback',
  'users',
  'audit',
  'admin_security',
]);

interface SidebarProps {
  currentView: NavViewId;
  onSelectView: (view: NavViewId) => void;
  currentUser: UserSession;
  onLogout: () => void;
  isOpen?: boolean;
  onToggleOpen?: () => void;
  activeBoCount?: number;
  unreadFeedbackCount?: number;
  pendingAccessCount?: number;
  healthAlert?: SystemHealthAlertSummary | null;
  onOpenRules?: () => void;
  onOpenSharedSku?: () => void;
  onOpenFastTrack?: () => void;
  onAttemptCloudFeature?: (viewId: NavViewId, label: string) => void;
  isClientMode?: boolean;
}

export function Sidebar({
  currentView,
  onSelectView,
  currentUser,
  onLogout,
  isOpen = true,
  onToggleOpen,
  activeBoCount,
  unreadFeedbackCount,
  pendingAccessCount,
  healthAlert,
  onOpenRules,
  onOpenSharedSku,
  onOpenFastTrack,
  onAttemptCloudFeature,
  isClientMode: _isClientMode = false,
}: SidebarProps) {
  const [isSystemSubmenuOpen, setIsSystemSubmenuOpen] = React.useState(true);
  const { isOffline } = useOfflineMode();
  const isAdmin = isAdminRole(currentUser);
  const mirrorEstimates = useEstimatesMirror();
  const resolvedPendingAccessCount =
    pendingAccessCount !== undefined
      ? pendingAccessCount
      : getPendingAccessRequestsForUser(mirrorEstimates, currentUser?.username).length;

  const navItems = [
    {
      id: 'dashboard' as NavViewId,
      label: 'Dashboard Analítico',
      icon: LayoutDashboard,
      section: 'main',
    },
    {
      id: 'quoter' as NavViewId,
      label: 'Cotizador Cisco CCW',
      icon: FileSpreadsheet,
      highlight: true,
      section: 'main',
    },
    {
      id: 'ccwr_quote' as NavViewId,
      label: 'Cotizador CCW-R (Servicios)',
      icon: ShieldCheck,
      section: 'main',
    },
    {
      id: 'pipeline' as NavViewId,
      label: 'Pipeline Comercial',
      icon: TrendingUp,
      section: 'main',
    },
    {
      id: 'forecast' as NavViewId,
      label: 'Forecast Comercial',
      icon: Table,
      section: 'main',
    },
    {
      id: 'stock_intelligence' as NavViewId,
      label: 'Demanda & Stock E1',
      icon: Boxes,
      section: 'main',
    },
    {
      id: 'configuriator' as NavViewId,
      label: 'Preventa IA',
      icon: Bot,
      section: 'main',
    },
    {
      id: 'upload' as NavViewId,
      label: 'Subir Estimate',
      icon: UploadCloud,
      section: 'main',
    },
    {
      id: 'dsv' as NavViewId,
      label: 'Generador DSV Cisco',
      icon: FileCheck,
      section: 'main',
    },
    {
      id: 'estimates' as NavViewId,
      label: 'Historial Estimates',
      icon: History,
      badge: resolvedPendingAccessCount > 0 ? resolvedPendingAccessCount : undefined,
      section: 'main',
    },
    {
      id: 'bo_tracking' as NavViewId,
      label: 'Tracking BO',
      icon: Truck,
      badge: activeBoCount !== undefined && activeBoCount > 0 ? activeBoCount : undefined,
      section: 'main',
    },
    {
      id: 'feedback' as NavViewId,
      label: 'Mejoras & Soporte',
      icon: MessageSquare,
      badge: unreadFeedbackCount !== undefined && unreadFeedbackCount > 0 ? unreadFeedbackCount : undefined,
      section: 'main',
    },
    ...(isAdmin
      ? [
          {
            id: 'admin_security' as NavViewId,
            label: 'Panel Maestro Seguridad',
            icon: KeyRound,
            section: 'admin',
          },
          {
            id: 'users' as NavViewId,
            label: 'Gestión Usuarios (RBAC)',
            icon: Users,
            section: 'admin',
          },
          {
            id: 'audit' as NavViewId,
            label: 'Auditoría & Logs',
            icon: ShieldAlert,
            section: 'admin',
          },
          {
            id: 'topology' as NavViewId,
            label: 'Topología Arquitectura',
            icon: Network,
            section: 'admin',
          },
          {
            id: 'health' as NavViewId,
            label: 'Salud del Sistema',
            icon: Activity,
            section: 'system',
          },
        ]
      : []),
    {
      id: 'settings' as NavViewId,
      label: 'Sistema & Configuración',
      icon: Settings,
      section: 'system',
    },
  ];

  const getRoleBadge = (role: Role) => {
    if (role === 'admin') {
      return { label: 'ADMIN', bg: 'bg-rose-950/70 text-rose-300 border-rose-700/40' };
    }
    if (role === 'pm') {
      return { label: 'PM', bg: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/40' };
    }
    if (role === 'viewer') {
      return { label: 'LECTURA', bg: 'bg-slate-800/80 text-slate-300 border-slate-600/50' };
    }
    return { label: 'PREVENTA', bg: 'bg-indigo-950/70 text-indigo-300 border-indigo-700/40' };
  };

  const roleInfo = getRoleBadge(currentUser.role);

  // If collapsed: show compact icon navigation bar
  if (!isOpen) {
    return (
      <aside className="w-16 bg-slate-950/95 border-r border-slate-800 flex flex-col h-dvh select-none shrink-0 items-center py-3 transition-all duration-300">
        {/* Expand Toggle */}
        <button
          onClick={onToggleOpen}
          className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 mb-4 cursor-pointer transition-colors"
          title="Expandir barra lateral"
        >
          <Menu className="w-4 h-4 text-indigo-400" />
        </button>

        {/* Brand Icon */}
        <div className="w-10 h-10 rounded-xl bg-slate-900 p-1 border border-slate-700/80 flex items-center justify-center mb-5 overflow-hidden shadow-md hover:border-slate-500 transition-colors">
          <img
            src={CISCO_AUTOMATED_SEAL_DATA_URI}
            alt="Cisco Automated"
            className="w-full h-full object-contain rounded-lg"
          />
        </div>

        {/* Icon Nav */}
        <nav className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar space-y-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            const isBlockedOffline = isOffline && CLOUD_ONLY_VIEWS.has(item.id);
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (isBlockedOffline) {
                    if (onAttemptCloudFeature) onAttemptCloudFeature(item.id, item.label);
                  } else {
                    onSelectView(item.id);
                  }
                }}
                className={`p-2.5 rounded-xl transition-all block relative cursor-pointer ${
                  isBlockedOffline
                    ? 'text-amber-400/80 hover:bg-amber-950/40 hover:text-amber-300'
                    : isActive
                    ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
                title={
                  isBlockedOffline
                    ? `${item.label} (Requiere Online — Clic para conectar)`
                    : item.id === 'health' && healthAlert && healthAlert.severity !== 'healthy'
                      ? `${item.label}: ${healthAlert.headline}`
                      : item.label
                }
              >
                <Icon className="w-5 h-5" />
                {item.id === 'health' && healthAlert && healthAlert.severity !== 'healthy' && (
                  <span
                    className={`absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-950 animate-pulse ${
                      healthAlert.severity === 'critical' ? 'bg-rose-500' : 'bg-amber-400'
                    }`}
                  />
                )}
                {item.badge !== undefined && !isBlockedOffline && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-slate-950 animate-pulse" />
                )}
                {isBlockedOffline && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-slate-950" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Logout */}
        <button
          onClick={onLogout}
          className="p-2.5 rounded-xl text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
          title="Cerrar Sesión"
        >
          <LogOut className="w-5 h-5" />
        </button>
      </aside>
    );
  }

  return (
    <aside className="w-64 bg-slate-950/95 border-r border-slate-800 flex flex-col h-dvh select-none shrink-0 transition-all duration-300">
      {/* Brand Header */}
      <div className="p-4 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center space-x-3 overflow-hidden">
          <div className="w-10 h-10 rounded-xl bg-slate-900 p-1 border-2 border-slate-700/80 flex items-center justify-center shrink-0 shadow-md overflow-hidden hover:border-slate-500 transition-colors">
            <img
              src={CISCO_AUTOMATED_SEAL_DATA_URI}
              alt="Cisco Automated Logo"
              className="w-full h-full object-contain rounded-lg"
            />
          </div>
          <div className="overflow-hidden">
            <h2 className="text-sm font-black text-white tracking-tight leading-none truncate">
              Cisco Automated
            </h2>
            <span className="text-[10px] font-extrabold text-indigo-400 tracking-wider uppercase mt-1 block">
              {getFormattedAppVersion()} &bull; Intcomex
            </span>
          </div>
        </div>

        {onToggleOpen && (
          <button
            onClick={onToggleOpen}
            className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-slate-900 transition-colors cursor-pointer"
            title="Ocultar barra lateral"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* User Profile Card */}
      <div className="p-3 mx-3 my-3 bg-slate-900/90 border border-slate-800 rounded-2xl">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 flex items-center justify-center font-bold text-xs shrink-0">
            {currentUser.username.substring(0, 2).toUpperCase()}
          </div>
          <div className="overflow-hidden flex-1">
            <div className="text-xs font-bold text-slate-200 truncate">
              {currentUser.full_name || currentUser.username}
            </div>
            <div className="mt-0.5">
              <span
                className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-md border inline-block ${roleInfo.bg}`}
              >
                {roleInfo.label}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation List */}
      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto custom-scrollbar">
        <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2">
          Módulos Principales
        </div>

        {navItems
          .filter((item) => item.section === 'main')
          .map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            const isBlockedOffline = isOffline && CLOUD_ONLY_VIEWS.has(item.id);
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (isBlockedOffline) {
                    if (onAttemptCloudFeature) onAttemptCloudFeature(item.id, item.label);
                  } else {
                    onSelectView(item.id);
                  }
                }}
                title={
                  isBlockedOffline
                    ? `${item.label} (Requiere Online — Clic para conectar y acceder)`
                    : undefined
                }
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  isBlockedOffline
                    ? 'text-amber-300/80 hover:bg-amber-950/30 hover:text-amber-200 border border-amber-900/30'
                    : isActive
                    ? item.highlight
                      ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/25'
                      : 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                    : item.highlight
                    ? 'bg-emerald-950/40 text-emerald-300 hover:bg-emerald-950/80 border border-emerald-800/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center space-x-3 truncate">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isBlockedOffline
                        ? 'text-amber-400'
                        : isActive
                        ? 'text-white'
                        : item.highlight
                        ? 'text-emerald-400'
                        : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="flex items-center space-x-1.5 shrink-0">
                  {isBlockedOffline ? (
                    <span className="inline-flex items-center space-x-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-500/40 shadow-xs">
                      <WifiOff className="w-2.5 h-2.5" />
                      <span>Online</span>
                    </span>
                  ) : (
                    <>
                      {item.badge !== undefined && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          {item.badge}
                        </span>
                      )}
                      {isActive && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />}
                    </>
                  )}
                </div>
              </button>
            );
          })}

        {isAdmin && (
          <>
            <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500 px-3 pt-4 pb-1">
              Administración
            </div>
            {navItems
              .filter((item) => item.section === 'admin')
              .map((item) => {
                const Icon = item.icon;
                const isActive = currentView === item.id;
                const isBlockedOffline = isOffline && CLOUD_ONLY_VIEWS.has(item.id);
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      if (isBlockedOffline) {
                        if (onAttemptCloudFeature) onAttemptCloudFeature(item.id, item.label);
                      } else {
                        onSelectView(item.id);
                      }
                    }}
                    title={
                      isBlockedOffline
                        ? `${item.label} (Requiere Online — Clic para conectar y acceder)`
                        : undefined
                    }
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      isBlockedOffline
                        ? 'text-amber-300/80 hover:bg-amber-950/30 hover:text-amber-200 border border-amber-900/30'
                        : isActive
                        ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center space-x-3 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${isBlockedOffline ? 'text-amber-400' : isActive ? 'text-white' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {isBlockedOffline ? (
                      <span className="inline-flex items-center space-x-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-500/40 shadow-xs">
                        <WifiOff className="w-2.5 h-2.5" />
                        <span>Online</span>
                      </span>
                    ) : (
                      isActive && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    )}
                  </button>
                );
              })}
          </>
        )}

        <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500 px-3 pt-4 pb-1">
          Sistema & Monitoreo
        </div>
        <div className="space-y-1">
          {isAdmin && (
            <button
              type="button"
              onClick={() => onSelectView('health')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                currentView === 'health'
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                  : healthAlert?.severity === 'critical'
                    ? 'text-rose-200 bg-rose-950/35 border border-rose-500/40 hover:bg-rose-950/55'
                    : healthAlert?.severity === 'degraded'
                      ? 'text-amber-200 bg-amber-950/25 border border-amber-500/35 hover:bg-amber-950/45'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title={
                healthAlert && healthAlert.severity !== 'healthy'
                  ? `${healthAlert.headline} — ${healthAlert.detail}`
                  : 'Monitor de Salud del Sistema'
              }
            >
              <div className="flex items-center space-x-3 truncate">
                <Activity
                  className={`w-4 h-4 shrink-0 ${
                    currentView === 'health'
                      ? 'text-white'
                      : healthAlert?.severity === 'critical'
                        ? 'text-rose-400 animate-pulse'
                        : healthAlert?.severity === 'degraded'
                          ? 'text-amber-400 animate-pulse'
                          : 'text-emerald-400'
                  }`}
                />
                <span className="truncate">Salud del Sistema</span>
              </div>
              {healthAlert?.severity === 'critical' ? (
                <span className="px-1.5 py-0.5 text-[9px] font-black rounded-full bg-rose-500 text-white shadow-sm animate-pulse shrink-0">
                  ALERTA
                </span>
              ) : healthAlert?.severity === 'degraded' ? (
                <span className="px-1.5 py-0.5 text-[9px] font-black rounded-full bg-amber-500 text-slate-950 shrink-0">
                  REV
                </span>
              ) : (
                currentView === 'health' && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
              )}
            </button>
          )}

          <div
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
              currentView === 'settings'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
            }`}
          >
            <button
              type="button"
              onClick={() => onSelectView('settings')}
              className="flex items-center space-x-3 truncate flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-lg"
            >
              <Settings
                className={`w-4 h-4 shrink-0 ${
                  currentView === 'settings' ? 'text-white' : 'text-slate-400'
                }`}
              />
              <span className="truncate">Configuración del Sistema</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsSystemSubmenuOpen((prev) => !prev);
              }}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white transition-colors ml-1"
              title={isSystemSubmenuOpen ? 'Ocultar accesos directos' : 'Mostrar accesos directos'}
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isSystemSubmenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {isSystemSubmenuOpen && (
            <div className="pl-3.5 pr-1 py-1 space-y-0.5 border-l-2 border-slate-800 ml-4 animate-fade-in">
              {onOpenRules && (
                <button
                  type="button"
                  onClick={onOpenRules}
                  className="w-full flex items-center space-x-2.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-400 hover:text-indigo-300 hover:bg-slate-900/80 transition-colors text-left cursor-pointer"
                  title="Documentación de Reglas de Negocio CCW"
                >
                  <BookOpen className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="truncate">Reglas CCW</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onSelectView('settings')}
                className="w-full flex items-center space-x-2.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-400 hover:text-emerald-300 hover:bg-slate-900/80 transition-colors text-left cursor-pointer"
                title="Base de Partners Intcomex XCL"
              >
                <Building2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Base Partners</span>
              </button>

              {isAdmin && onOpenSharedSku && (
                <button
                  type="button"
                  onClick={onOpenSharedSku}
                  className="w-full flex items-center space-x-2.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-400 hover:text-cyan-300 hover:bg-slate-900/80 transition-colors text-left cursor-pointer"
                  title="Administrador de Reglas de Reclasificación SKU"
                >
                  <Share2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">Reglas SKU</span>
                </button>
              )}

              {isAdmin && onOpenFastTrack && (
                <button
                  type="button"
                  onClick={onOpenFastTrack}
                  className="w-full flex items-center space-x-2.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-400 hover:text-amber-300 hover:bg-slate-900/80 transition-colors text-left cursor-pointer"
                  title="Catálogo de Descuentos Fast Track Cisco"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">Fast Track</span>
                </button>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* Logout Footer */}
      <div className="p-3 border-t border-slate-800">
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold text-rose-400 hover:text-rose-200 bg-rose-950/20 hover:bg-rose-950/60 border border-rose-900/30 transition-all cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Cerrar Sesión</span>
        </button>
      </div>
    </aside>
  );
}
