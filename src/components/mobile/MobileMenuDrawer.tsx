import React, { useEffect, useState } from 'react';
import {
  UploadCloud,
  FileCheck,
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
  EyeOff,
  Eye,
  Trash2,
  RefreshCw,
  KeyRound,
  Network,
} from 'lucide-react';
import { NavViewId } from '../../core/store';
import { UserSession } from '../../core/types';
import { getFormattedAppVersion } from '../../core/appVersion';
import { useOfflineMode } from '../../core/storage/offlineModeManager';
import { useAccessibleModal } from '../../utils/useAccessibleModal';
import type { SystemHealthAlertSummary } from '../../modules/health/healthService';
import { isAdminRole } from '../../utils/accessControl';
import {
  applyPendingServiceWorkerUpdate,
  subscribeServiceWorkerUpdate,
} from '../../core/serviceWorkerManager';
import { PrivacyNoticeModal } from '../PrivacyNoticeModal';
import { MobileIncidentReportModal } from '../MobileIncidentReportModal';

const CLOUD_ONLY_VIEWS = new Set<NavViewId>(['configuriator', 'feedback', 'users', 'audit', 'admin_security']);

function formatRoleLabel(role?: string): string {
  const norm = String(role || '').trim().toLowerCase();
  if (norm === 'admin' || norm === 'administrador') return 'Admin';
  if (norm === 'viewer') return 'Solo lectura';
  if (norm === 'pm' || norm === 'product_manager') return 'PM';
  if (norm === 'presales' || norm === 'preventa') return 'Preventa';
  return role || 'Usuario';
}

interface MobileMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentView: NavViewId;
  onSelectView: (view: NavViewId) => void;
  currentUser: UserSession;
  onLogout: (options?: { wipeLocalDevice?: boolean; revokeAllSessions?: boolean }) => Promise<void> | void;
  unreadFeedbackCount?: number;
  pendingOfflineCount?: number;
  healthAlert?: SystemHealthAlertSummary | null;
  onUploadClick?: () => void;
  onDsvClick?: () => void;
  onOpenRules?: () => void;
  onOpenSharedSku?: () => void;
  onOpenFastTrack?: () => void;
  isClientMode?: boolean;
  onToggleClientMode?: () => void;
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
  onToggleClientMode,
}) => {
  const { isOffline } = useOfflineMode();
  const { dialogProps, titleId } = useAccessibleModal({ isOpen, onClose });
  const [hasSwUpdate, setHasSwUpdate] = useState(false);
  const [showPrivacyNotice, setShowPrivacyNotice] = useState(false);
  const [showIncidentModal, setShowIncidentModal] = useState(false);

  useEffect(() => subscribeServiceWorkerUpdate(setHasSwUpdate), []);

  if (!isOpen && !showPrivacyNotice && !showIncidentModal) return null;

  const handleNav = (view: NavViewId) => {
    if (isOffline && CLOUD_ONLY_VIEWS.has(view)) return;
    onSelectView(view);
    onClose();
  };

  const isAdmin = isAdminRole(currentUser);
  const rowBase = 'w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed';

  return (
    <>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
            onClick={onClose}
          />

          {/* Slide-Up Drawer */}
          <div
            {...dialogProps}
            className="relative z-10 bg-slate-900 border-t border-slate-800 rounded-t-3xl max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom duration-200"
          >
            <h2 id={titleId} className="sr-only">Menú de navegación</h2>
            {/* Drawer Handle & Header */}
            <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-bold text-sm shrink-0">
                  <User className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-white text-xs truncate max-w-[140px]">
                      {currentUser.full_name || currentUser.username}
                    </span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-indigo-950 text-indigo-300 border border-indigo-700/40">
                      {formatRoleLabel(currentUser.role)}
                    </span>
                    <span role="status" className="contents">
                      {isOffline ? (
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-500/40">
                          <WifiOff className="w-2.5 h-2.5" />
                          <span>OFFLINE</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/40">
                          <Wifi className="w-2.5 h-2.5" />
                          <span>ONLINE</span>
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="text-[10px] text-slate-400 font-mono">
                      Cisco Automated {getFormattedAppVersion()}
                    </span>
                    {pendingOfflineCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-400">
                        <HardDrive className="w-2.5 h-2.5" />
                        <span>{pendingOfflineCount} en cola</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={onClose}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Menu Items */}
            <div className="px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] overflow-y-auto overscroll-contain space-y-4 custom-scrollbar">
              {/* Pending Update Banner (User-approved reload only) */}
              {hasSwUpdate && (
                <button
                  type="button"
                  onClick={() => {
                    applyPendingServiceWorkerUpdate();
                  }}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-cyan-950/80 border border-cyan-500/50 text-cyan-200 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-cyan-300" />
                  <span>Nueva versión lista — Actualizar ahora</span>
                </button>
              )}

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
                    className="min-h-[44px] p-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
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
                    className="min-h-[44px] p-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-600/30 transition-all cursor-pointer"
                  >
                    <FileCheck className="w-4 h-4" />
                    <span>Generar DSV</span>
                  </button>
                )}
              </div>

              {/* Mobile Privacy / Client Mode Toggle */}
              {onToggleClientMode && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleClientMode();
                    onClose();
                  }}
                  className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between border transition-colors cursor-pointer ${
                    isClientMode
                      ? 'bg-emerald-950/70 text-emerald-200 border-emerald-500/50'
                      : 'bg-slate-800/70 text-slate-200 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {isClientMode ? <EyeOff className="w-4 h-4 text-emerald-400" /> : <Eye className="w-4 h-4 text-slate-400" />}
                    <span>{isClientMode ? 'Modo Cliente activo (costos ocultos)' : 'Activar Modo Cliente (ocultar costos)'}</span>
                  </span>
                  <span className="text-[10px] font-black uppercase">
                    {isClientMode ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}

              {/* Navigation Section */}
              <div className="space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
                  Módulos del Sistema
                </span>

                <button
                  type="button"
                  onClick={() => handleNav('dashboard')}
                  className={`${rowBase} ${currentView === 'dashboard' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <LayoutDashboard className="w-4 h-4 text-indigo-400" />
                    <span>Dashboard Analítico</span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isOffline}
                  onClick={() => handleNav('configuriator')}
                  className={`${rowBase} ${currentView === 'configuriator' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <Bot className="w-4 h-4 text-cyan-400" />
                    <span>Preventa IA</span>
                  </div>
                  {isOffline ? (
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-cyan-950 text-cyan-300 border border-cyan-700/50">
                      IA
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('pipeline')}
                  className={`${rowBase} ${currentView === 'pipeline' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <span>Pipeline Comercial</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('forecast')}
                  className={`${rowBase} ${currentView === 'forecast' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <Table className="w-4 h-4 text-sky-400" />
                    <span>Forecast Comercial</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('stock_intelligence')}
                  className={`${rowBase} ${currentView === 'stock_intelligence' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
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
                  type="button"
                  onClick={() => handleNav('ccwr_quote')}
                  className={`${rowBase} ${currentView === 'ccwr_quote' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Cotizador CCW-R (Servicios)</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleNav('estimates')}
                  className={`${rowBase} ${currentView === 'estimates' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <History className="w-4 h-4 text-indigo-400" />
                    <span>Historial de Cotizaciones</span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isOffline}
                  onClick={() => handleNav('feedback')}
                  className={`${rowBase} ${currentView === 'feedback' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <MessageSquare className="w-4 h-4 text-violet-400" />
                    <span>Soporte & Ticketing IA</span>
                  </div>
                  {isOffline ? (
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  ) : unreadFeedbackCount > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-violet-500 text-white">
                      {unreadFeedbackCount}
                    </span>
                  ) : null}
                </button>
              </div>

              {/* Reglas & Catálogos */}
              <div className="space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
                  Reglas & Catálogos
                </span>

                {isAdmin && onOpenFastTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFastTrack();
                    }}
                    className={`${rowBase} text-slate-300 hover:bg-slate-800/60`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Zap className="w-4 h-4 text-amber-400" />
                      <span>Catálogo Fast Track (Local)</span>
                    </div>
                  </button>
                )}

                {onOpenRules && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRules();
                    }}
                    className={`${rowBase} text-slate-300 hover:bg-slate-800/60`}
                  >
                    <div className="flex items-center gap-2.5">
                      <BookOpen className="w-4 h-4 text-indigo-400" />
                      <span>Reglas y Metodología CCW</span>
                    </div>
                  </button>
                )}

                {isAdmin && onOpenSharedSku && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSharedSku();
                    }}
                    className={`${rowBase} text-slate-300 hover:bg-slate-800/60`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Share2 className="w-4 h-4 text-indigo-400" />
                      <span>Reglas de Reclasificación SKU</span>
                    </div>
                  </button>
                )}
              </div>

              {/* Seguridad, Privacidad Chile & ANCI */}
              <div className="space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
                  Seguridad y Cumplimiento (Chile)
                </span>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setShowIncidentModal(true);
                  }}
                  className={`${rowBase} text-rose-200 bg-rose-950/30 border border-rose-500/30 hover:bg-rose-950/50`}
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span>Reportar incidente / extravío (ANCI)</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setShowPrivacyNotice(true);
                  }}
                  className={`${rowBase} text-slate-300 hover:bg-slate-800/60`}
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Aviso de Privacidad y Datos (ARCOP+)</span>
                  </div>
                </button>
              </div>

              {/* Administración & Ajustes */}
              <div className="space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 block mb-1">
                  Sistema
                </span>

                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNav('admin_security')}
                      disabled={isOffline}
                      className={`${rowBase} ${currentView === 'admin_security' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <KeyRound className="w-4 h-4 text-rose-400" />
                        <span>Panel Maestro de Seguridad</span>
                      </div>
                      {isOffline && <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('users')}
                      disabled={isOffline}
                      className={`${rowBase} ${currentView === 'users' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Users className="w-4 h-4 text-rose-400" />
                        <span>Gestión de Usuarios RBAC</span>
                      </div>
                      {isOffline && <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('audit')}
                      disabled={isOffline}
                      className={`${rowBase} ${currentView === 'audit' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <ShieldAlert className="w-4 h-4 text-rose-400" />
                        <span>Auditoría & Logs de Seguridad</span>
                      </div>
                      {isOffline && <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('topology')}
                      className={`${rowBase} ${currentView === 'topology' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Network className="w-4 h-4 text-cyan-400" />
                        <span>Topología del Sistema</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNav('health')}
                      className={`${rowBase} ${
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
                          OK
                        </span>
                      )}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => handleNav('settings')}
                  className={`${rowBase} ${currentView === 'settings' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-300 hover:bg-slate-800/60'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <Settings className="w-4 h-4 text-slate-400" />
                    <span>Configuración del Sistema</span>
                  </div>
                </button>
              </div>

              {/* Logout & Device Wipe */}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onLogout();
                  }}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 p-3 rounded-xl bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-800/40 text-xs font-bold transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Cerrar Sesión</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onLogout({ wipeLocalDevice: true });
                  }}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-rose-300 border border-slate-800 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Cerrar y borrar datos de este equipo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <PrivacyNoticeModal isOpen={showPrivacyNotice} onClose={() => setShowPrivacyNotice(false)} />
      <MobileIncidentReportModal
        isOpen={showIncidentModal}
        onClose={() => setShowIncidentModal(false)}
        onRevokeAllSessions={async () => {
          await onLogout({ wipeLocalDevice: true, revokeAllSessions: true });
        }}
      />
    </>
  );
};
