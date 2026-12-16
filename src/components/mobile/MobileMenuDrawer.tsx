import React from 'react';
import {
  UploadCloud,
  FileCheck,
  Calculator,
  History,
  LayoutDashboard,
  Zap,
  BookOpen,
  Share2,
  MessageSquare,
  Users,
  ShieldAlert,
  Settings,
  LogOut,
  X,
  User,
  TrendingUp,
  ShieldCheck,
  Table,
  Boxes,
  Activity,
  Bot,
  Wifi,
  WifiOff,
  HardDrive,
} from 'lucide-react';
import { NavViewId } from '../../core/store';
import { UserSession } from '../../core/types';
import { getFormattedAppVersion } from '../../core/appVersion';
import { useOfflineMode } from '../../core/storage/offlineModeManager';
import { useAccessibleModal } from '../../utils/useAccessibleModal';
import type { SystemHealthAlertSummary } from '../../modules/health/healthService';
import { isAdminRole } from '../../utils/accessControl';

const CLOUD_ONLY_VIEWS = new Set<NavViewId>(['configuriator', 'feedback', 'users', 'audit']);

interface MobileMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentView: NavViewId;
  onSelectView: (view: NavViewId) => void;
  currentUser: UserSession;
  onLogout: () => void;
  unreadFeedbackCount?: number;
  pendingOfflineCount?: number;
  healthAlert?: SystemHealthAlertSummary | null;
  onUploadClick?: () => void;
  onDsvClick?: () => void;
  onOpenRules?: () => void;
  onOpenSharedSku?: () => void;
  onOpenFastTrack?: () => void;
  isClientMode?: boolean;
}

export const MobileMenuDrawer: React.FC<MobileMenuDrawerProps> = ({
  isOpen,
  onClose,
  currentView,
  onSelectView,
  currentUser,
  onLogout,
  unreadFeedbackCount = 0,
  pendingOfflineCount = 0,
  healthAlert,
  onUploadClick,
  onDsvClick,
  onOpenRules,
  onOpenSharedSku,
  onOpenFastTrack,
  isClientMode = false,
}) => {
  const { isOffline } = useOfflineMode();
  const { dialogProps, titleId } = useAccessibleModal({ isOpen, onClose });
  if (!isOpen) return null;

  const handleNav = (view: NavViewId) => {
    if (isOffline && CLOUD_ONLY_VIEWS.has(view)) return;
    onSelectView(view);
    onClose();
  };

  const isAdmin = isAdminRole(currentUser);

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Slide-Up Drawer */}
      <div {...dialogProps} className="relative z-10 bg-slate-900 border-t border-slate-800 rounded-t-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom duration-200">
        <h2 id={titleId} className="sr-only">Menú de navegación</h2>
        {/* Drawer Handle & Header */}
        <div className="p-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-bold text-sm">
              <User className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-white text-xs">{currentUser.full_name || currentUser.username}</span>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-indigo-950 text-indigo-300 border border-indigo-700/40">
                  {currentUser.role}
                </span>
                <span role="status" className="contents">{isOffline ? (
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-500/40">
                    <WifiOff className="w-2.5 h-2.5" />
                    <span>OFFLINE</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/40">
                    <Wifi className="w-2.5 h-2.5" />
                    <span>ONLINE</span>
                  </span>
                )}</span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[10px] text-slate-400 font-mono">
                  Cisco Automated {getFormattedAppVersion()}
                </span>
                {pendingOfflineCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-400">
                    <HardDrive className="w-2.5 h-2.5" />
                    <span>{pendingOfflineCount} en cola PC</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="Cerrar menú"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Menu Items */}
        <div className="p-4 overflow-y-auto space-y-4 custom-scrollbar">
          {/* Quick Actions (Subir Excel & DSV) */}
          <div className="grid grid-cols-2 gap-2.5">
            {onUploadClick && (
              <button
                id="btn-mobile-upload-file"
                type="button"
                onClick={() => {
                  onClose();
                  onUploadClick();
                }}
                className="p-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Subir Excel</span>
              </button>
            )}

            {onDsvClick && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDsvClick();
                }}
                className="p-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-600/30 transition-all cursor-pointer"
              >
                <FileCheck className="w-4 h-4" />
                <span>Generar DSV</span>
              </button>
            )}
          </div>

          {/* Navigation Section */}
          <div className="space-y-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
              Módulos del Sistema
            </span>

            <button
              onClick={() => handleNav('dashboard')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'dashboard'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <LayoutDashboard className="w-4 h-4 text-indigo-400" />
                <span>Dashboard Analítico</span>
              </div>
            </button>

            {!isClientMode && (
              <button
                onClick={() => handleNav('quick_calc')}
                className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                  currentView === 'quick_calc'
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'text-slate-300 hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Calculator className="w-4 h-4 text-emerald-400" />
                  <span>Calculadora Rápida</span>
                </div>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                  Sin Excel
                </span>
              </button>
            )}

            <button
              onClick={() => handleNav('configuriator')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'configuriator'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Bot className="w-4 h-4 text-cyan-400" />
                <span>Preventa IA</span>
              </div>
              <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-cyan-950 text-cyan-300 border border-cyan-700/50">
                IA
              </span>
            </button>

            <button
              onClick={() => handleNav('pipeline')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'pipeline'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span>Pipeline Comercial</span>
              </div>
            </button>

            <button
              onClick={() => handleNav('forecast')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'forecast'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Table className="w-4 h-4 text-sky-400" />
                <span>Forecast Comercial</span>
              </div>
            </button>

            <button
              onClick={() => handleNav('stock_intelligence')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'stock_intelligence'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Boxes className="w-4 h-4 text-amber-400" />
                <span>Demanda & Stock E1</span>
              </div>
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-950 text-amber-300 border border-amber-700/50">
                Bodega E1
              </span>
            </button>

            <button
              onClick={() => handleNav('ccwr_quote')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'ccwr_quote'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Cotizador CCW-R (Servicios)</span>
              </div>
            </button>

            <button
              onClick={() => handleNav('estimates')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'estimates'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <History className="w-4 h-4 text-indigo-400" />
                <span>Historial de Cotizaciones</span>
              </div>
            </button>

            <button
              onClick={() => handleNav('feedback')}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'feedback'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-4 h-4 text-violet-400" />
                <span>Soporte & Ticketing IA</span>
              </div>
              {unreadFeedbackCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-violet-500 text-white">
                  {unreadFeedbackCount}
                </span>
              )}
            </button>
          </div>

          {/* Reglas & Catálogos */}
          <div className="space-y-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
              Reglas & Catálogos
            </span>

            {onOpenFastTrack && (
              <button
                onClick={() => {
                  onClose();
                  onOpenFastTrack();
                }}
                className="w-full flex items-center gap-2.5 p-2.5 rounded-xl text-xs text-slate-300 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <Zap className="w-4 h-4 text-amber-400" />
                <span>Catálogo Fast Track (SQLite / Local)</span>
              </button>
            )}

            {onOpenRules && (
              <button
                onClick={() => {
                  onClose();
                  onOpenRules();
                }}
                className="w-full flex items-center gap-2.5 p-2.5 rounded-xl text-xs text-slate-300 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-indigo-400" />
                <span>Reglas y Metodología CCW</span>
              </button>
            )}

            {onOpenSharedSku && (
              <button
                onClick={() => {
                  onClose();
                  onOpenSharedSku();
                }}
                className="w-full flex items-center gap-2.5 p-2.5 rounded-xl text-xs text-slate-300 hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-indigo-400" />
                <span>Reglas de Reclasificación SKU</span>
              </button>
            )}
          </div>

          {/* Administración & Ajustes */}
          <div className="space-y-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
              Sistema
            </span>

            {isAdmin && (
              <>
                <button
                  onClick={() => handleNav('users')}
                  disabled={isOffline}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                    currentView === 'users'
                      ? 'bg-indigo-600 text-white font-bold'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-rose-400" />
                    <span>Gestión de Usuarios RBAC</span>
                  </div>
                  {isOffline && <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
                </button>

                <button
                  onClick={() => handleNav('audit')}
                  disabled={isOffline}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                    currentView === 'audit'
                      ? 'bg-indigo-600 text-white font-bold'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span>Auditoría & Logs de Seguridad</span>
                  </div>
                  {isOffline && <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
                </button>

                <button
                  onClick={() => handleNav('health')}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                    currentView === 'health'
                      ? 'bg-indigo-600 text-white font-bold'
                      : healthAlert?.severity === 'critical'
                        ? 'text-rose-200 bg-rose-950/40 border border-rose-500/40 hover:bg-rose-950/60'
                        : healthAlert?.severity === 'degraded'
                          ? 'text-amber-200 bg-amber-950/30 border border-amber-500/35 hover:bg-amber-950/50'
                          : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Activity
                      className={`w-4 h-4 ${
                        currentView === 'health'
                          ? 'text-white'
                          : healthAlert?.severity === 'critical'
                            ? 'text-rose-400 animate-pulse'
                            : healthAlert?.severity === 'degraded'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                      }`}
                    />
                    <span>Monitor de Salud & SQLite</span>
                  </div>
                  {healthAlert?.severity === 'critical' ? (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-rose-500 text-white animate-pulse">
                      ALERTA
                    </span>
                  ) : healthAlert?.severity === 'degraded' ? (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500 text-slate-950">
                      REV
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                      WASM
                    </span>
                  )}
                </button>
              </>
            )}

            <button
              onClick={() => handleNav('settings')}
              className={`w-full flex items-center gap-2.5 p-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                currentView === 'settings'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'text-slate-300 hover:bg-slate-800/60'
              }`}
            >
              <Settings className="w-4 h-4 text-slate-400" />
              <span>Configuración del Sistema</span>
            </button>
          </div>

          {/* Logout */}
          <div className="pt-2 border-t border-slate-800">
            <button
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="w-full flex items-center justify-center gap-2 p-3 rounded-xl bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-800/40 text-xs font-bold transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
