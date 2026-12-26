// ============================================================================
// CISCO AUTOMATED v2.1 - QUOTER NAVBAR (WITH SIDEBAR TOGGLES & ROUNDED BRANDING)
// Soporta conmutación en caliente: Vista Clásica vs Vista Aesthetic + Custom Studio
// ============================================================================

import React from 'react';
import {
  ShieldCheck,
  Download,
  CloudDownload,
  RefreshCw,
  Upload,
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  Sliders,
  FileCheck,
  Pickaxe,
  Mail,
  Check,
  Sparkles,
  ClipboardPaste,
  Eye,
  EyeOff,
  TrendingUp,
  Table,
  Wifi,
  WifiOff,
  HardDrive,
  Shield,
  Command,
  Calculator,
} from 'lucide-react';
import { CISCO_AUTOMATED_SEAL_DATA_URI } from '../core/brandingLogos';
import { getFormattedAppVersion } from '../core/appVersion';
import { useUiExperience } from '../core/themeEngine';
import { useOfflineMode } from '../core/storage/offlineModeManager';
import { AccessNotificationsDropdown } from './AccessNotificationsDropdown';
import { useAutoUpdate, applyUpdateNow } from '../core/autoUpdateManager';
import { useUiCommandStore } from '../core/stores/uiCommandStore';

interface NavbarProps {
  onUploadClick: () => void;
  onCiscoCloudClick?: () => void;
  onShowRulesClick?: () => void;
  onSharedSkuClick?: () => void;
  onDownloadClick: () => void;
  onSaveCloudClick?: () => void;
  onOpenEstimateHistory?: () => void;
  isSavingCloud?: boolean;
  onDsvClick?: () => void;
  onBoClick?: () => void;
  onPipelineClick?: () => void;
  onForecastClick?: () => void;
  onFastTrackClick?: () => void;
  onMiningAuditClick?: () => void;
  miningAuditReport?: any;
  onThemeClick?: () => void;
  onFeedbackClick?: () => void;
  onClearClick: () => void;
  onCopyEmailClick?: () => void;
  isCopiedEmail?: boolean;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  onToggleParamSidebar?: () => void;
  isParamSidebarOpen?: boolean;
  isProcessing: boolean;
  hasData: boolean;
  fileName?: string;
  onOpenQuickIngest?: () => void;
  isClientMode?: boolean;
  onToggleClientMode?: () => void;
  onQuickCalcClick?: () => void;
  pendingOfflineCount?: number;
  onToggleOfflineMode?: () => void;
  onOpenOfflineSyncModal?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onUploadClick,
  onCiscoCloudClick,
  onShowRulesClick: _onShowRulesClick,
  onSharedSkuClick: _onSharedSkuClick,
  onDownloadClick,
  onSaveCloudClick,
  onOpenEstimateHistory,
  isSavingCloud = false,
  onDsvClick,
  onBoClick,
  onPipelineClick,
  onForecastClick,
  onFastTrackClick: _onFastTrackClick,
  onMiningAuditClick,
  miningAuditReport,
  onThemeClick: _onThemeClick,
  onFeedbackClick: _onFeedbackClick,
  onClearClick,
  onCopyEmailClick,
  isCopiedEmail = false,
  onToggleSidebar,
  isSidebarOpen = true,
  onToggleParamSidebar,
  isParamSidebarOpen = true,
  isProcessing,
  hasData,
  fileName,
  onOpenQuickIngest,
  isClientMode = false,
  onToggleClientMode,
  onQuickCalcClick,
  pendingOfflineCount = 0,
  onToggleOfflineMode,
  onOpenOfflineSyncModal,
}) => {
  const { isAesthetic } = useUiExperience();
  const { isOffline, isNavigatorOffline } = useOfflineMode();
  const { hasUpdate, latestVersion, isApplying } = useAutoUpdate();
  const excelWorkerProgress = useUiCommandStore((s) => s.excelWorkerProgress);
  const setCommandPaletteOpen = useUiCommandStore((s) => s.setCommandPaletteOpen);
  const activePeers = useUiCommandStore((s) => s.activePeers);

  return (
    <header
      id="app-navbar"
      className={
        isAesthetic
          ? 'bg-slate-900/90 text-slate-100 border-b md:border border-indigo-500/30 backdrop-blur-xl shadow-2xl sticky top-0 md:top-2 z-30 max-w-[1720px] md:mx-auto md:rounded-2xl transition-all duration-300 floating-island-navbar md:my-2 pt-[env(safe-area-inset-top,0px)]'
          : 'bg-slate-900/95 text-slate-100 border-b border-slate-800 shadow-md sticky top-0 z-30 pt-[env(safe-area-inset-top,0px)]'
      }
    >
      <div className="max-w-[1700px] mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        {/* Left Section: Brand, Toggles & Primary Actions */}
        <div className="flex items-center flex-wrap gap-2.5 sm:gap-3">
          {onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              className="p-2 rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
              title={isSidebarOpen ? 'Ocultar menú de navegación' : 'Mostrar menú de navegación'}
            >
              {isSidebarOpen ? (
                <PanelLeftClose className="w-4 h-4 text-indigo-400" />
              ) : (
                <PanelLeftOpen className="w-4 h-4 text-indigo-400" />
              )}
            </button>
          )}

          {/* Cisco Automated Brand Seal */}
          <div className="w-9 h-9 rounded-xl bg-slate-950 p-0.5 border border-slate-700/80 flex items-center justify-center shrink-0 shadow-md overflow-hidden hover:border-slate-500 transition-colors">
            <img
              src={CISCO_AUTOMATED_SEAL_DATA_URI}
              alt="Cisco Automated Logo"
              className="w-full h-full object-contain rounded-lg"
            />
          </div>

          <div>
            <div className="flex items-center space-x-2">
              <h1 className="text-sm sm:text-base font-black tracking-tight text-white">
                Cisco Automated
              </h1>
              <span className="bg-indigo-950 text-indigo-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-indigo-700/40">
                {getFormattedAppVersion()}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 hidden lg:block">
              Motor de Cotizaciones Cisco CCW &bull; Reglas Intcomex
            </p>
          </div>

          {/* Elegant Divider between Brand and Actions */}
          <div className="h-6 w-px bg-slate-800 hidden md:block shrink-0 mx-1" />

          {/* Primary Quick Actions */}
          <div className="flex items-center flex-wrap gap-2">
            <button
              id="btn-upload-file"
              onClick={onUploadClick}
              disabled={isProcessing}
              className="inline-flex items-center space-x-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 rounded-xl shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Subir Excel</span>
            </button>

            {onCiscoCloudClick && (
              <button
                id="btn-cisco-cloud-sync"
                type="button"
                onClick={onCiscoCloudClick}
                disabled={isProcessing}
                className="hidden md:inline-flex items-center space-x-1.5 text-xs font-bold bg-cyan-700/80 hover:bg-cyan-600 text-cyan-100 border border-cyan-500/40 px-3 py-2 rounded-xl shadow-lg shadow-cyan-950/40 transition-all cursor-pointer"
                title="Sincronizar directamente con Cisco CCW API por código de Estimate"
              >
                <CloudDownload className="w-4 h-4 text-cyan-300" />
                <span className="hidden sm:inline">Cisco API</span>
              </button>
            )}

            {onDsvClick && (
              <button
                id="btn-generate-dsv"
                onClick={onDsvClick}
                disabled={isProcessing}
                className="hidden md:inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-600/30 transition-all cursor-pointer"
                title="Transformar BOM actual y exportar plantilla oficial DSV para el portal Cisco"
              >
                <FileCheck className="w-4 h-4 text-amber-100" />
                <span>Generar DSV</span>
              </button>
            )}

            <button
              id="btn-download-excel"
              onClick={onDownloadClick}
              disabled={!hasData || isProcessing}
              className={`hidden md:inline-flex items-center space-x-1.5 text-xs font-bold px-4 py-2 rounded-xl transition-all cursor-pointer ${
                hasData && !isProcessing
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30 animate-pulse'
                  : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-60'
              }`}
              title={
                hasData
                  ? 'Guardar y descargar archivo Excel modificado (.xlsx)'
                  : 'Sube una cotización Excel para habilitar la descarga'
              }
            >
              <Download className="w-4 h-4" />
              <span>Descargar Excel</span>
            </button>

            {onOpenQuickIngest && (
              <button
                id="btn-quick-ingest"
                type="button"
                onClick={onOpenQuickIngest}
                className="hidden md:inline-flex items-center space-x-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 hover:border-slate-500 transition-all cursor-pointer"
                title="Ingreso rápido desde texto, correos o portapapeles"
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-indigo-400" />
                <span className="hidden sm:inline">Quick Ingest</span>
              </button>
            )}

            {onQuickCalcClick && !isClientMode && (
              <button
                id="btn-navbar-quick-calc"
                type="button"
                onClick={onQuickCalcClick}
                className="hidden md:inline-flex items-center space-x-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-700/40 hover:border-emerald-500/60 transition-all cursor-pointer"
                title="Abrir Calculadora Rápida Unitaria sin necesidad de cargar un Estimate Excel"
              >
                <Calculator className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Calc. Rápida</span>
              </button>
            )}
          </div>
        </div>

        {/* Center / Right Section: Offline Mode, Dual View Switcher & Actions */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Manual Offline / Online Toggle + Pending PC Sync Queue */}
          {onToggleOfflineMode && (
            <div className="flex items-center space-x-1.5">
              <button
                id="btn-toggle-offline-mode"
                type="button"
                onClick={onToggleOfflineMode}
                className={`inline-flex items-center space-x-1.5 text-xs font-extrabold px-3 py-1.5 rounded-xl border transition-all cursor-pointer shadow-sm ${
                  isOffline
                    ? 'bg-amber-950/90 hover:bg-amber-900 text-amber-300 border-amber-500/70 shadow-amber-950/40 ring-1 ring-amber-500/30'
                    : 'bg-emerald-950/50 hover:bg-slate-800 text-emerald-300 border-emerald-700/50 hover:border-slate-600'
                }`}
                title={
                  isOffline
                    ? isNavigatorOffline
                      ? 'Sin conexión física a internet. Clic para revisar cambios guardados en tu PC.'
                      : 'Modo OFFLINE activo (trabajo local en PC). Clic para pasar a Online y subir cambios.'
                    : 'Conectado Online a la nube. Clic para activar Modo OFFLINE (solo módulos mínimos locales).'
                }
              >
                {isOffline ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                    <span>MODO OFFLINE</span>
                  </>
                ) : (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="hidden sm:inline">Online</span>
                    <span className="sm:hidden">ON</span>
                  </>
                )}
              </button>

              {pendingOfflineCount > 0 && (
                <button
                  id="btn-pending-offline-queue"
                  type="button"
                  onClick={onOpenOfflineSyncModal || onToggleOfflineMode}
                  className="inline-flex items-center space-x-1 text-[11px] font-black px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/60 transition-all cursor-pointer"
                  title="Cambios guardados en tu PC pendientes de subir a la nube"
                >
                  <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                  <span>{pendingOfflineCount} pendientes</span>
                </button>
              )}
            </div>
          )}

          {/* Global Ctrl+K Command Palette Trigger + Worker Progress Pill */}
          <button
            id="btn-command-palette"
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden md:inline-flex items-center space-x-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-slate-950/90 hover:bg-slate-800 text-slate-300 border border-slate-800 hover:border-indigo-500/50 transition-all cursor-pointer"
            title="Abrir Command Palette global (Ctrl+K / Cmd+K)"
          >
            <Command className="w-3.5 h-3.5 text-indigo-400" />
            <span>Buscar</span>
            <kbd className="px-1.5 py-0.5 text-[9px] font-mono rounded bg-slate-900 text-slate-400 border border-slate-700">
              Ctrl+K
            </kbd>
          </button>

          {excelWorkerProgress.active && (
            <div className="inline-flex items-center space-x-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-indigo-950/80 text-indigo-200 border border-indigo-500/40 animate-pulse">
              <RefreshCw className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
              <span className="max-w-[180px] truncate">{excelWorkerProgress.label}</span>
            </div>
          )}

          {activePeers.length > 0 && (
            <div
              className="inline-flex items-center space-x-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-amber-950/80 text-amber-200 border border-amber-500/50"
              title={`Otros PMs/pestañas viendo este Estimate: ${activePeers.map((p) => p.fullName || p.username).join(', ')}`}
            >
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              <span className="max-w-[160px] truncate">
                En vivo: {activePeers[0].fullName || activePeers[0].username}
                {activePeers.length > 1 ? ` +${activePeers.length - 1}` : ''}
              </span>
            </div>
          )}

          {/* Access Requests & Security Notifications Dropdown */}
          <AccessNotificationsDropdown onOpenEstimateHistory={onOpenEstimateHistory} />

          {/* Quick 1-Click Auto-Update Indicator */}
          {hasUpdate && (
            <button
              id="btn-navbar-auto-update"
              type="button"
              onClick={() => applyUpdateNow()}
              disabled={isApplying}
              className="inline-flex items-center space-x-1.5 text-xs font-black px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg shadow-emerald-500/20 border border-emerald-400/40 animate-pulse cursor-pointer disabled:opacity-50"
              title={`Nueva versión v${latestVersion} lista. Clic para actualizar ahora.`}
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
              <span>v{latestVersion}</span>
            </button>
          )}

          {/* Client Mode Privacy Toggle */}
          {onToggleClientMode && (
            <button
              id="btn-client-mode"
              type="button"
              onClick={onToggleClientMode}
              className={`inline-flex items-center space-x-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${
                isClientMode
                  ? 'bg-emerald-600/30 text-emerald-300 border-emerald-500 shadow-md shadow-emerald-500/20'
                  : 'bg-slate-950/80 text-slate-400 hover:text-white border-slate-800 hover:border-slate-700'
              }`}
              title={
                isClientMode
                  ? 'Modo Cliente activo: Los costos y márgenes están ocultos. Clic para volver a Modo PM'
                  : 'Activar Modo Cliente: Oculta costos de compra y márgenes para reuniones o proyección en vivo'
              }
            >
              {isClientMode ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Modo Cliente</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-slate-400" />
                  <span className="hidden sm:inline">Modo Cliente</span>
                </>
              )}
            </button>
          )}
          {/* Contextual Quote Tools & Badges (Visible only when hasData) */}
          {hasData && (
            <>
              {fileName && (
                <div className="hidden lg:flex items-center space-x-1.5 bg-emerald-950/60 border border-emerald-700/40 px-3 py-1.5 rounded-xl text-xs text-emerald-300">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span className="font-mono text-emerald-200 max-w-[180px] truncate">{fileName}</span>
                </div>
              )}

              {onToggleParamSidebar && !isClientMode && (
                <button
                  onClick={onToggleParamSidebar}
                  className={`inline-flex items-center space-x-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                    isParamSidebarOpen
                      ? 'bg-indigo-950/70 text-indigo-300 border-indigo-700/50'
                      : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                  }`}
                  title={isParamSidebarOpen ? 'Ocultar panel de parámetros' : 'Mostrar panel de parámetros'}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Parámetros</span>
                </button>
              )}

              {miningAuditReport && miningAuditReport.overallStatus !== 'NO_RULES' && onMiningAuditClick && !isClientMode && (
                <button
                  id="btn-mining-audit"
                  onClick={onMiningAuditClick}
                  className={`inline-flex items-center space-x-1.5 text-xs font-bold px-3 py-2 rounded-xl border transition-all cursor-pointer shadow-md ${
                    miningAuditReport.overallStatus === 'COMPLIANT'
                      ? 'bg-emerald-950/70 hover:bg-emerald-900/80 text-emerald-300 border-emerald-700/60'
                      : miningAuditReport.overallStatus === 'REQUIRES_REVIEW'
                      ? 'bg-rose-950/70 hover:bg-rose-900/80 text-rose-300 border-rose-700/60'
                      : 'bg-amber-950/70 hover:bg-amber-900/80 text-amber-300 border-amber-700/60'
                  }`}
                  title={`Auditoría Minería: ${miningAuditReport.matchedAccount?.groupName || 'Cuenta Detectada'}`}
                >
                  <Pickaxe className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline">Auditoría Minera</span>
                  {miningAuditReport.sntOpportunityCount > 0 && (
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  )}
                </button>
              )}

              {onPipelineClick && (
                <button
                  id="btn-pipeline"
                  onClick={onPipelineClick}
                  disabled={isProcessing}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 rounded-xl text-xs font-bold transition-all shadow-md shadow-indigo-950/20 cursor-pointer"
                  title="Vincular cotización al Pipeline Comercial de Oportunidades"
                >
                  <TrendingUp className="w-4 h-4 text-indigo-400" />
                  <span>Pipeline</span>
                </button>
              )}

              {onForecastClick && (
                <button
                  id="btn-forecast"
                  onClick={onForecastClick}
                  disabled={isProcessing}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-950/20 cursor-pointer"
                  title="Vincular cotización al Forecast Comercial (36 Columnas)"
                >
                  <Table className="w-4 h-4 text-emerald-400" />
                  <span>Forecast</span>
                </button>
              )}

              {onBoClick && (
                <button
                  id="btn-solicitar-bo"
                  onClick={onBoClick}
                  disabled={isProcessing}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold transition-all shadow-md shadow-amber-950/20 cursor-pointer"
                  title="Generar correo de solicitud de Back Order hacia Ventas Core"
                >
                  <span>📑</span>
                  <span>Solicitar BO</span>
                </button>
              )}

              {onSaveCloudClick && (
                <button
                  id="btn-save-cloud"
                  onClick={onSaveCloudClick}
                  disabled={isSavingCloud || isProcessing}
                  className={`inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-xl text-white shadow-lg transition-all cursor-pointer disabled:opacity-50 ${
                    isOffline
                      ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                      : 'bg-cyan-600 hover:bg-cyan-500 shadow-cyan-600/30'
                  }`}
                  title={
                    isOffline
                      ? 'Guardar cotización privada en este PC (Modo Offline)'
                      : 'Guardar cotización: Elige privacidad (Pública, Restringida o Solo en este PC) y gestiona versiones'
                  }
                >
                  {isSavingCloud ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                  ) : isOffline ? (
                    <HardDrive className="w-4 h-4 text-amber-100" />
                  ) : (
                    <Shield className="w-4 h-4 text-cyan-100" />
                  )}
                  <span>
                    {isSavingCloud
                      ? 'Guardando...'
                      : isOffline
                      ? 'Guardar en PC (Privado)'
                      : 'Guardar / Privacidad'}
                  </span>
                </button>
              )}

              {onCopyEmailClick && (
                <button
                  id="btn-copy-email-summary"
                  onClick={onCopyEmailClick}
                  disabled={isProcessing}
                  className={`inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-xl border transition-all cursor-pointer shadow-md ${
                    isCopiedEmail
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-emerald-600/30'
                      : 'bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-300 border-indigo-700/50 hover:text-white shadow-indigo-950/20'
                  }`}
                  title="Copiar resumen comercial estilizado para Outlook/Gmail con saludo dinámico según la hora"
                >
                  {isCopiedEmail ? (
                    <Check className="w-4 h-4 text-white" />
                  ) : (
                    <Mail className="w-4 h-4 text-indigo-400" />
                  )}
                  <span>{isCopiedEmail ? '¡Copiado!' : 'Copiar para Correo'}</span>
                </button>
              )}

              <button
                id="btn-clear-state"
                onClick={onClearClick}
                className="inline-flex items-center space-x-1.5 text-xs font-semibold bg-rose-950/40 hover:bg-rose-950/80 text-rose-300 border border-rose-800/40 px-3 py-2 rounded-xl transition-colors cursor-pointer"
                title="Vaciar archivo y comenzar limpia"
              >
                <Trash2 className="w-4 h-4 text-rose-400" />
                <span>Limpiar</span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
