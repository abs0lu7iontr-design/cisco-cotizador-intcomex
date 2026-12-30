// ============================================================================
// CISCO AUTOMATED v2.8 - VISTA PRINCIPAL DEL PIPELINE COMERCIAL & OPORTUNIDADES
// ============================================================================

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Layers,
  Plus,
  Download,
  Upload,
  RefreshCw,
  Search,
  DollarSign,
  TrendingUp,
  Award,
  AlertTriangle,
  User,
  Kanban,
  Table as TableIcon,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  Trash2,
  Edit,
  Truck,
  Sparkles,
  Bell,
  Clock,
  RotateCcw,
  Globe,
} from 'lucide-react';
import { useTableDensityAndZoom } from '../../hooks/useTableDensityAndZoom';
import { TableDensityZoomControls } from '../../components/TableDensityZoomControls';
import { formatShortUserFirstName, getPipelinePmForUser } from '../../utils/userNameUtils';
import { FilterPresetsBar } from '../../components/FilterPresetsBar';
import { loadFilterPresets, FilterPreset } from '../../core/presets/filterPresetsManager';
import { useVirtualList } from '../../hooks/useVirtualList';
import { markRenderStart, markRenderEnd, registerVirtualTable } from '../../core/telemetry/performanceTelemetry';
import { isAppOffline } from '../../core/storage/offlineModeManager';
import { canWrite, isAdminRole } from '../../utils/accessControl';
import {
  PipelineDealRecord,
  PipelineFilterOptions,
  PIPELINE_PM_LIST,
  PIPELINE_VENTAS_GRUPOS,
  PIPELINE_STAGE_OPTIONS,
  PIPELINE_ACTIVE_STAGES,
  getPipelineStage,
  MESES_ANO,
} from './pipelineTypes';
import {
  getPipelineDeals,
  savePipelineDeal,
  deletePipelineDeal,
  syncPipelineWithCloud,
  resetPipelineToInitialSeeds,
} from './pipelineStorage';
import {
  calculatePipelineStats,
  filterPipelineDeals,
  exportPipelineToExcel,
  importPipelineFromExcel,
  importEstimateIntoPipeline,
  generatePipelineReminders,
} from './pipelineService';
import { parseFlexibleNumber, formatCommercialDate } from '../forecast/forecastService';
import { getCurrentMonthName } from '../../utils/dateUtils';
import { WrongSpreadsheetModuleError } from '../../utils/spreadsheetSchemaDetector';
import { PipelineDealModal } from './PipelineDealModal';
import { useCiscoAutomatedStore } from '../../core/store';

const PIPELINE_USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

interface PipelineViewProps {
  onOpenQuoter?: () => void;
  onOpenBoTracking?: (dealId?: string) => void;
  onOpenForecast?: () => void;
}

export function PipelineView({ onOpenBoTracking, onOpenForecast }: PipelineViewProps) {
  const { processedResult, currentUser } = useCiscoAutomatedStore();

  const [deals, setDeals] = useState<PipelineDealRecord[]>([]);
  const [, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');

  const userPmName = useMemo(() => getPipelinePmForUser(currentUser), [currentUser]);
  const userShortName = useMemo(() => (userPmName ? formatShortUserFirstName(userPmName) : 'Mi Usuario'), [userPmName]);

  // Filtros - Por defecto se abre en el mes actual y con el PM individual de la sesión
  const [filters, setFilters] = useState<PipelineFilterOptions>(() => ({
    searchQuery: '',
    pmResponsable: getPipelinePmForUser(currentUser) || 'ALL',
    grupoVentas: 'ALL',
    mesCierre: getCurrentMonthName(),
    am: 'ALL',
    porcentajeAvance: 'ALL',
    partner: 'ALL',
  }));

  // Presets de Vistas y Filtros Guardados
  const [presets, setPresets] = useState<FilterPreset[]>(() =>
    loadFilterPresets('pipeline', userPmName, getCurrentMonthName())
  );
  const [activePresetId, setActivePresetId] = useState<string>(() =>
    userPmName ? 'factory_pipeline_my_deals' : 'factory_pipeline_all_deals'
  );

  const refreshPresets = () => {
    setPresets(loadFilterPresets('pipeline', userPmName, getCurrentMonthName()));
  };

  const handleSelectPreset = (preset: FilterPreset) => {
    setActivePresetId(preset.id);
    setFilters((prev) => ({
      ...prev,
      ...preset.filters,
    }));
  };

  // Referencia para scroll virtualizado
  const tableContainerRef = useRef<HTMLDivElement>(null);

  // Table Density & Visual Zoom States (Auto-Fit across resolutions without changing browser zoom)
  const {
    tableDensity,
    tableZoom,
    headPaddingClass,
    cellPaddingClass,
    zoomStyle,
    handleSetTableDensity,
    handleSetTableZoom,
  } = useTableDensityAndZoom({
    storageKeyPrefix: 'cisco_pipeline',
  });

  // Modales
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<PipelineDealRecord | null>(null);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [isRemindersDrawerOpen, setIsRemindersDrawerOpen] = useState(false);

  // Mensajes de Feedback
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning' | 'info';
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Cargar datos
  const loadDeals = async (forceRefresh = false) => {
    setIsLoading(true);
    try {
      const data = await getPipelineDeals(forceRefresh);
      setDeals(data);
    } catch (err: any) {
      console.error('Error cargando deals del pipeline:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const initPipeline = async () => {
      await loadDeals(true);
      if (!active || isAppOffline()) return;
      try {
        setIsSyncing(true);
        await syncPipelineWithCloud();
        if (!active) return;
        const synced = await getPipelineDeals(true);
        if (active) setDeals(synced);
      } catch (err) {
        console.warn('[PipelineView] Auto-sync inicial diferida:', err);
      } finally {
        if (active) setIsSyncing(false);
      }
    };
    initPipeline();

    const onOfflineSyncCompleted = () => {
      initPipeline();
    };
    window.addEventListener('cisco-offline-sync-completed', onOfflineSyncCompleted);
    return () => {
      active = false;
      window.removeEventListener('cisco-offline-sync-completed', onOfflineSyncCompleted);
    };
  }, []);

  // Filtrado y Estadísticas
  const filteredDeals = useMemo(() => {
    markRenderStart('PipelineView');
    const res = filterPipelineDeals(deals, filters);
    markRenderEnd('PipelineView');
    return res;
  }, [deals, filters]);

  // Hook de Virtualización Nativa para Tablas Masivas (60 FPS)
  const {
    virtualItems,
    paddingTop,
    paddingBottom,
    isVirtualActive,
  } = useVirtualList({
    itemsCount: filteredDeals.length,
    estimateSize: 46,
    parentRef: tableContainerRef,
    minItemsToActivate: 30,
    mountKey: viewMode,
  });

  useEffect(() => {
    registerVirtualTable('pipeline_table', isVirtualActive);
    return () => registerVirtualTable('pipeline_table', false);
  }, [isVirtualActive]);

  // Recálculo dinámico sobre filteredDeals para que cualquier filtro recalcule sumas y KPIs
  const stats = useMemo(() => {
    return calculatePipelineStats(filteredDeals);
  }, [filteredDeals]);

  const reminders = useMemo(() => {
    return generatePipelineReminders(filteredDeals);
  }, [filteredDeals]);

  // Handlers
  const handleSaveDeal = async (deal: PipelineDealRecord) => {
    if (!canWrite(currentUser)) {
      setFeedback({ type: 'error', text: '🔒 Perfil Solo Lectura (Viewer) no autorizado para editar Pipeline.' });
      return;
    }
    const saved = await savePipelineDeal(deal);
    await loadDeals(true);
    setFeedback({
      type: 'success',
      text: `Oportunidad "${saved.endUser} (${saved.partner})" guardada exitosamente.`,
    });
  };

  const handleDeleteDeal = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!isAdminRole(currentUser)) {
      setFeedback({ type: 'error', text: '🔒 Solo un Administrador puede eliminar oportunidades del Pipeline.' });
      return;
    }
    if (!window.confirm('¿Estás seguro de eliminar esta oportunidad del pipeline?')) {
      return;
    }
    await deletePipelineDeal(id);
    await loadDeals(true);
    setFeedback({ type: 'info', text: 'Oportunidad eliminada del pipeline.' });
  };

  const handleSyncCloud = async () => {
    setIsSyncing(true);
    try {
      const res = await syncPipelineWithCloud(true);
      await loadDeals(true);
      setFeedback({
        type: res.source === 'cloud' && !res.failedCount ? 'success' : 'error',
        text: res.failedCount ? `Sincronización parcial. ${res.uploadedCount ?? 0} subidas y ${res.failedCount} pendientes de reintento.`
          : res.source === 'cloud' ? `Sincronización completada. ${res.count} oportunidades unificadas.`
          : `Se muestran ${res.count} oportunidades del almacenamiento local. ${res.error || 'La nube no está disponible.'}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: `Error al sincronizar: ${err?.message || err}` });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      await exportPipelineToExcel(filteredDeals);
      setFeedback({ type: 'success', text: `Planilla Excel exportada con ${filteredDeals.length} oportunidades.` });
    } catch {
      setFeedback({ type: 'error', text: 'Error al exportar planilla Excel.' });
    }
  };

  const handleImportExcelClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canWrite(currentUser)) {
      if (e.target) e.target.value = '';
      setFeedback({ type: 'error', text: '🔒 Perfil Solo Lectura (Viewer) no autorizado para importar Pipeline.' });
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const res = await importPipelineFromExcel(buffer);
      await loadDeals(true);
      const warningSuffix = res.warnings?.length ? ` (${res.warnings.join(' ')})` : '';
      setFeedback({
        type: res.warnings?.length ? 'warning' : 'success',
        text: `¡Importación completada sin duplicar! ${res.addedCount} oportunidades nuevas creadas, ${res.updatedCount} existentes actualizadas.${warningSuffix}`,
      });
    } catch (err: any) {
      if (err instanceof WrongSpreadsheetModuleError && err.detectedModule === 'forecast') {
        setFeedback({
          type: 'warning',
          text: err.message,
          actionLabel: onOpenForecast ? 'Ir a Forecast Comercial' : undefined,
          onAction: onOpenForecast,
        });
      } else {
        setFeedback({ type: 'error', text: `Error al importar archivo: ${err?.message || err}` });
      }
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const handleImportCurrentEstimate = async () => {
    if (!canWrite(currentUser)) {
      setFeedback({ type: 'error', text: '🔒 Perfil Solo Lectura (Viewer) no autorizado para importar al Pipeline.' });
      return;
    }
    if (!processedResult) {
      setFeedback({ type: 'info', text: 'No hay ninguna cotización CCW cargada actualmente en el cotizador.' });
      return;
    }
    try {
      const saved = await importEstimateIntoPipeline(processedResult, currentUser);
      await loadDeals(true);
      setFeedback({
        type: 'success',
        text: `Cotización de ${saved.partner} (${saved.endUser}) por $${saved.usd.toLocaleString('en-US')} USD importada al Pipeline!`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Error importando cotización al pipeline.' });
    }
  };

  const handleResetSeeds = async () => {
    if (!isAdminRole(currentUser)) {
      setFeedback({ type: 'error', text: '🔒 Restablecer el catálogo maestro está restringido a Administradores.' });
      return;
    }
    if (!window.confirm('¿Restablecer el Pipeline al conjunto oficial inicial de 70 Deals de Intcomex?')) {
      return;
    }
    await resetPipelineToInitialSeeds();
    await loadDeals(true);
    setFeedback({ type: 'success', text: 'Catálogo de 70 oportunidades oficiales restablecido exitosamente.' });
  };

  const handleAdvanceStage = async (deal: PipelineDealRecord, direction: 'forward' | 'backward', e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canWrite(currentUser)) {
      setFeedback({ type: 'error', text: '🔒 Tu perfil es de Solo Lectura (Viewer).' });
      return;
    }
    const currentIndex = PIPELINE_ACTIVE_STAGES.indexOf(getPipelineStage(deal.porcentajeAvance));
    const nextStage = currentIndex >= 0
      ? PIPELINE_ACTIVE_STAGES[currentIndex + (direction === 'forward' ? 1 : -1)]
      : undefined;

    if (nextStage) {
      const updated = { ...deal, porcentajeAvance: nextStage.value };
      await savePipelineDeal(updated);
      await loadDeals(true);
    }
  };

  const formatCurrency = (val: number) => PIPELINE_USD_FORMATTER.format(val || 0);

  return (
    <div className="space-y-6 animate-fade-in pb-16">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx, .xls"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Header Bar */}
      <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 to-indigo-400 text-white flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-3">
              <h1 className="text-xl font-black text-white tracking-tight">
                Pipeline Comercial & Oportunidades Cisco
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-indigo-500/10 text-indigo-400 border border-indigo-500/30">
                {filteredDeals.length === deals.length
                  ? `${deals.length} Deals`
                  : `${filteredDeals.length} de ${deals.length} Deals`}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Gestión ejecutiva de negocios, forecasting ponderado y trazabilidad integral preventa Cisco - Intcomex.
            </p>
          </div>
        </div>

        {/* Global Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Recordatorios Comerciales */}
          <button
            onClick={() => setIsRemindersDrawerOpen(true)}
            className="relative px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer"
            title="Ver Recordatorios de Vencimiento de Price Protection y Cierres Urgentes"
          >
            <Bell className="w-3.5 h-3.5 text-amber-400" />
            <span>Recordatorios</span>
            {reminders.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
                {reminders.length}
              </span>
            )}
          </button>

          {processedResult && canWrite(currentUser) && (
            <button
              onClick={handleImportCurrentEstimate}
              title="Vincular la cotización actualmente abierta en el cotizador CCW"
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/20 transition-all flex items-center space-x-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Importar Cotización Actual</span>
            </button>
          )}

          {canWrite(currentUser) && (
            <button
              onClick={() => {
                setSelectedDeal(null);
                setModalMode('create');
                setIsModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 transition-all flex items-center space-x-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Oportunidad</span>
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer"
            title="Descargar planilla Excel (.xlsx) con las 19 columnas oficiales"
          >
            <Download className="w-3.5 h-3.5 text-indigo-400" />
            <span>Exportar Excel</span>
          </button>

          {canWrite(currentUser) && (
            <button
              onClick={handleImportExcelClick}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer"
              title="Importar o actualizar oportunidades desde una planilla Excel"
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>Importar Excel</span>
            </button>
          )}

          <button
            onClick={handleSyncCloud}
            disabled={isSyncing}
            className="px-3 py-2 rounded-xl bg-indigo-950/70 hover:bg-indigo-900 text-indigo-300 border border-indigo-700/50 text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
            title="Sincronizar oportunidades con la nube"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Sincronizando...' : 'Nube'}</span>
          </button>

          <button
            onClick={handleResetSeeds}
            className="px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 hover:border-rose-700/50 text-xs font-bold transition-all cursor-pointer"
            title="Restaurar al catálogo maestro inicial (70 Deals) — Sobrescribe cambios locales"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl text-xs font-semibold flex flex-wrap items-center justify-between gap-3 shadow-lg animate-fade-in ${
            feedback.type === 'success'
              ? 'bg-emerald-950/80 border border-emerald-600/50 text-emerald-200'
              : feedback.type === 'warning'
              ? 'bg-amber-950/85 border border-amber-500/60 text-amber-100'
              : feedback.type === 'error'
              ? 'bg-rose-950/80 border border-rose-600/50 text-rose-200'
              : 'bg-indigo-950/80 border border-indigo-600/50 text-indigo-200'
          }`}
        >
          <div className="flex items-center space-x-2 min-w-0 flex-1">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : feedback.type === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            ) : feedback.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {feedback.actionLabel && feedback.onAction && (
              <button
                type="button"
                onClick={() => {
                  const action = feedback.onAction;
                  setFeedback(null);
                  action?.();
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
              >
                {feedback.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-white text-xs font-bold px-2 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-3.5">
        {/* Total Pipeline */}
        <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs font-bold uppercase tracking-wider">
            <span>Total Pipeline</span>
            <DollarSign className="w-4 h-4 text-amber-400" />
          </div>
          <div className="my-2">
            <div className="text-2xl font-black text-white font-mono">
              {formatCurrency(stats.totalUsd)}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {filteredDeals.length === deals.length
                ? `${stats.totalDeals} oportunidades en seguimiento`
                : `${filteredDeals.length} de ${deals.length} oportunidades filtradas`}
            </p>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-amber-500 rounded-full w-full" />
          </div>
        </div>

        {/* Forecast Ponderado */}
        <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg flex flex-col justify-between">
          <div className="flex items-center justify-between text-indigo-400 text-xs font-bold uppercase tracking-wider">
            <span>Forecast Ponderado</span>
            <TrendingUp className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="my-2">
            <div className="text-2xl font-black text-indigo-300 font-mono">
              {formatCurrency(stats.forecastPonderadoUsd)}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Ajustado por probabilidad (% Avance)
            </p>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-500 rounded-full"
              style={{
                width: `${Math.min(100, Math.round((stats.forecastPonderadoUsd / (stats.totalUsd || 1)) * 100))}%`,
              }}
            />
          </div>
        </div>

        {/* Desglose HW + Suscripciones */}
        <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg flex flex-col justify-between">
          <div className="flex items-center justify-between text-sky-400 text-xs font-bold uppercase tracking-wider">
            <span>📦 Prod. + Suscripciones</span>
            <span className="text-[10px] text-slate-400 font-mono">
              {Math.round((stats.totalProductosSuscripciones / (stats.totalUsd || 1)) * 100)}%
            </span>
          </div>
          <div className="my-2">
            <div className="text-2xl font-black text-sky-300 font-mono">
              {formatCurrency(stats.totalProductosSuscripciones)}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">Equipos y Software Cisco</p>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-sky-500 rounded-full"
              style={{
                width: `${Math.min(100, Math.round((stats.totalProductosSuscripciones / (stats.totalUsd || 1)) * 100))}%`,
              }}
            />
          </div>
        </div>

        {/* Desglose Servicios & Meraki */}
        <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg flex flex-col justify-between">
          <div className="flex items-center justify-between text-purple-400 text-xs font-bold uppercase tracking-wider">
            <span>🛠️ Servicios / 🌐 Meraki</span>
          </div>
          <div className="my-1 space-y-1">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">Servicios:</span>
              <span className="text-sm font-black text-purple-300 font-mono">
                {formatCurrency(stats.totalServicios)}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">Meraki:</span>
              <span className="text-sm font-black text-emerald-300 font-mono">
                {formatCurrency(stats.totalMeraki)}
              </span>
            </div>
          </div>
          <div className="flex space-x-1 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-purple-500"
              style={{
                width: `${Math.round((stats.totalServicios / (stats.totalUsd || 1)) * 100)}%`,
              }}
            />
            <div
              className="h-full bg-emerald-500"
              style={{
                width: `${Math.round((stats.totalMeraki / (stats.totalUsd || 1)) * 100)}%`,
              }}
            />
          </div>
        </div>

        {/* Deals Ganados & Alertas */}
        <div className="p-5 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg flex flex-col justify-between">
          <div className="flex items-center justify-between text-emerald-400 text-xs font-bold uppercase tracking-wider">
            <span>Cerrados (100%)</span>
            <Award className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="my-2">
            <div className="text-2xl font-black text-emerald-400 font-mono">
              {formatCurrency(stats.dealsGanadosUsd)}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {stats.dealsGanadosCount} deals ganados / por facturar
            </p>
          </div>
          {stats.dealsPriceProtectionAlertsCount > 0 ? (
            <div className="text-[10px] font-bold text-amber-400 flex items-center space-x-1">
              <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
              <span>{stats.dealsPriceProtectionAlertsCount} Price Protection por expirar</span>
            </div>
          ) : (
            <div className="h-1.5 w-full bg-emerald-500/30 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 rounded-full w-full" />
            </div>
          )}
        </div>
      </div>

      {/* Filter Presets Bar */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl px-3 py-1.5 shadow-md">
        <FilterPresetsBar
          module="pipeline"
          presets={presets}
          activePresetId={activePresetId}
          currentFilters={filters}
          onSelectPreset={handleSelectPreset}
          onPresetsChanged={refreshPresets}
          userPmName={userPmName}
        />
      </div>

      {/* Filter and View Toggle Bar */}
      <div className="p-3 sm:p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shadow-md">
        {/* Left: Search & Filters */}
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {/* Quick Toggle: Mi Pipeline vs Vista General */}
          <div className="flex items-center space-x-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({ ...prev, pmResponsable: userPmName || 'ALL' }));
                setActivePresetId('factory_pipeline_my_deals');
              }}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer ${
                filters.pmResponsable !== 'ALL' && filters.pmResponsable === userPmName
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30 ring-1 ring-indigo-400/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
              title={`Ver exclusivamente mis oportunidades como PM (${userPmName || userShortName})`}
            >
              <User className="w-3.5 h-3.5 text-indigo-400" />
              <span>Mi Pipeline ({userShortName})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({ ...prev, pmResponsable: 'ALL' }));
                setActivePresetId('factory_pipeline_all_deals');
              }}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer ${
                filters.pmResponsable === 'ALL'
                  ? 'bg-sky-600 text-white shadow-sm shadow-sky-600/30 ring-1 ring-sky-400/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
              title="Ver el Pipeline de todos los PMs del equipo"
            >
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span>Vista General</span>
            </button>
          </div>

          {/* Search Input */}
          <div className="relative min-w-[180px] max-w-sm flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar Partner, End User, Deal ID, AM..."
              value={filters.searchQuery || ''}
              onChange={(e) => setFilters((prev) => ({ ...prev, searchQuery: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white focus:border-indigo-500 outline-none"
            />
          </div>

          {/* PM Filter */}
          <select
            value={filters.pmResponsable || 'ALL'}
            onChange={(e) => {
              setFilters((prev) => ({ ...prev, pmResponsable: e.target.value }));
              setActivePresetId(e.target.value === 'ALL' ? 'factory_pipeline_all_deals' : '');
            }}
            className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:border-indigo-500 outline-none"
          >
            <option value="ALL">Todos los PMs</option>
            {PIPELINE_PM_LIST.map((pm) => (
              <option key={pm} value={pm}>
                {formatShortUserFirstName(pm)}
              </option>
            ))}
          </select>

          {/* Grupo de Ventas Filter */}
          <select
            value={filters.grupoVentas || 'ALL'}
            onChange={(e) => setFilters((prev) => ({ ...prev, grupoVentas: e.target.value }))}
            className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:border-indigo-500 outline-none"
          >
            <option value="ALL">Todos los Grupos</option>
            {PIPELINE_VENTAS_GRUPOS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          {/* Mes de Cierre / Periodo Filter */}
          <select
            value={filters.mesCierre || getCurrentMonthName()}
            onChange={(e) => setFilters((prev) => ({ ...prev, mesCierre: e.target.value }))}
            className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:border-indigo-500 outline-none"
          >
            <option value={getCurrentMonthName()}>Mes Actual ({getCurrentMonthName()})</option>
            <option value="ALL">Todos los Meses (Histórico Completo)</option>
            <optgroup label="Trimestres (Q)">
              <option value="Q1">Q1 (Ene - Mar)</option>
              <option value="Q2">Q2 (Abr - Jun)</option>
              <option value="Q3">Q3 (Jul - Sep)</option>
              <option value="Q4">Q4 (Oct - Dic)</option>
            </optgroup>
            <optgroup label="Meses del Año">
              {MESES_ANO.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </optgroup>
            <option value="YEAR_CURRENT">Año Actual ({new Date().getFullYear()})</option>
          </select>

          {/* % Avance Filter */}
          <select
            value={filters.porcentajeAvance !== undefined ? String(filters.porcentajeAvance) : 'ALL'}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                porcentajeAvance: e.target.value === 'ALL' ? 'ALL' : parseInt(e.target.value, 10),
              }))
            }
            className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:border-indigo-500 outline-none"
          >
            <option value="ALL">Todas las Etapas</option>
            {PIPELINE_STAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Toggle Solo con Alertas */}
          <button
            type="button"
            onClick={() => setFilters((prev) => ({ ...prev, onlyWithReminders: !prev.onlyWithReminders }))}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all border cursor-pointer ${
              filters.onlyWithReminders
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-md shadow-amber-500/10'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            <span>Solo con Alertas</span>
          </button>

          {(filters.searchQuery ||
            filters.pmResponsable !== 'ALL' ||
            filters.grupoVentas !== 'ALL' ||
            filters.mesCierre !== 'ALL' ||
            filters.porcentajeAvance !== 'ALL' ||
            filters.onlyWithReminders) && (
            <button
              onClick={() =>
                setFilters({
                  searchQuery: '',
                  pmResponsable: 'ALL',
                  grupoVentas: 'ALL',
                  mesCierre: 'ALL',
                  am: 'ALL',
                  porcentajeAvance: 'ALL',
                  partner: 'ALL',
                  onlyWithReminders: false,
                })
              }
              className="text-[11px] text-rose-400 hover:text-rose-300 px-2 py-1 rounded-lg transition-colors cursor-pointer"
            >
              Limpiar Filtros
            </button>
          )}
        </div>

        {/* Right: Auto-Fit Density, Zoom & View Toggle (Table / Kanban) */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <TableDensityZoomControls
            density={tableDensity}
            onDensityChange={handleSetTableDensity}
            zoom={tableZoom}
            onZoomChange={handleSetTableZoom}
            colorTheme="indigo"
          />

          <div className="flex items-center space-x-1 p-1 bg-slate-950 rounded-xl border border-slate-800 shrink-0">
            <button
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Tabla</span>
            </button>
            <button
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer ${
                viewMode === 'kanban'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>Tablero</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content: Table or Kanban */}
      {viewMode === 'kanban' ? (
        /* KANBAN BOARD VIEW */
        <div
          className="flex overflow-x-auto snap-x snap-mandatory gap-3 pb-4 md:grid md:grid-cols-[repeat(6,minmax(260px,1fr))] md:gap-4 transition-all duration-200 custom-scrollbar"
          style={zoomStyle}
        >
          {PIPELINE_STAGE_OPTIONS.map((stageMeta) => {
            const stage = stageMeta.value;
            const stageDeals = filteredDeals.filter((d) => getPipelineStage(d.porcentajeAvance) === stageMeta);
            const stageTotal = stageDeals.reduce((sum, d) => sum + parseFlexibleNumber(d.usd), 0);

            return (
              <div
                key={stage}
                className="w-[85vw] max-w-[300px] md:w-auto md:max-w-none snap-center shrink-0 flex flex-col bg-slate-900/70 border border-slate-800 rounded-3xl overflow-hidden md:min-w-[260px] shadow-lg"
              >
                {/* Column Header */}
                <div className={`p-4 border-b border-slate-800/80 ${stageMeta?.bg}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-xs font-black uppercase tracking-wider ${stageMeta?.color}`}>
                      {stageMeta?.label.split(' - ')[1] || `${stage}%`}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-950/80 text-white border border-slate-700/50">
                      {stageDeals.length}
                    </span>
                  </div>
                  <div className="text-sm font-black text-white font-mono">
                    {formatCurrency(stageTotal)}
                  </div>
                </div>

                {/* Cards Container */}
                <div className="p-3 flex-1 overflow-y-auto space-y-3 custom-scrollbar max-h-[70dvh]">
                  {stageDeals.map((deal) => (
                    <div
                      key={deal.id}
                      onClick={() => {
                        setSelectedDeal(deal);
                        setModalMode('edit');
                        setIsModalOpen(true);
                      }}
                      className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-indigo-500/50 transition-all cursor-pointer shadow-md hover:shadow-indigo-500/10 group space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 truncate max-w-[150px]">
                          {deal.partner}
                        </span>
                        {deal.dealId && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono text-slate-400 bg-slate-900 border border-slate-800">
                            #{deal.dealId}
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-bold text-white group-hover:text-indigo-300 transition-colors line-clamp-2">
                        {deal.endUser}
                      </div>

                      <div className="text-base font-black text-amber-400 font-mono">
                        {formatCurrency(deal.usd)}
                      </div>
                      <div className="text-[11px] text-slate-400">Probabilidad {deal.porcentajeAvance}%</div>

                      {/* Desglose Chips */}
                      <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400 font-mono">
                        {deal.productosSuscripciones > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800">
                            📦 ${(deal.productosSuscripciones / 1000).toFixed(0)}k
                          </span>
                        )}
                        {deal.servicios > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-950/40 border border-purple-800/40 text-purple-300">
                            🛠️ ${(deal.servicios / 1000).toFixed(0)}k
                          </span>
                        )}
                        {deal.meraki > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-950/40 border border-emerald-800/40 text-emerald-300">
                            🌐 ${(deal.meraki / 1000).toFixed(0)}k
                          </span>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-900 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate max-w-[120px]" title={deal.pmResponsable}>PM: {formatShortUserFirstName(deal.pmResponsable)}</span>
                        <span>{deal.mesCierre}</span>
                      </div>

                      {/* Quick stage controls */}
                      <div className="pt-1 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={(e) => handleAdvanceStage(deal, 'backward', e)}
                          title="Retroceder etapa"
                          disabled={stage === 0 || stage === PIPELINE_ACTIVE_STAGES[0].value}
                          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>

                        {stage === 100 && onOpenBoTracking && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenBoTracking(deal.dealId);
                            }}
                            className="px-2 py-0.5 rounded-lg bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-700/50 text-[10px] font-bold flex items-center space-x-1 cursor-pointer"
                          >
                            <Truck className="w-3 h-3" />
                            <span>BO</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => handleAdvanceStage(deal, 'forward', e)}
                          title="Avanzar etapa"
                          disabled={stage === 0 || stage === 100}
                          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}

                  {stageDeals.length === 0 && (
                    <div className="text-center py-8 text-xs text-slate-600">
                      Sin oportunidades en esta etapa
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW WITH 60 FPS VIRTUALIZATION */
        <div className="p-1 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
          <div
            ref={tableContainerRef}
            className="overflow-x-auto overflow-y-auto max-h-[700px] custom-scrollbar transition-all duration-200"
            style={zoomStyle}
          >
            <table className="w-full text-left whitespace-nowrap">
              <thead className="sticky top-0 z-20">
                <tr className="border-b border-slate-800 bg-slate-950 text-slate-400 font-bold uppercase tracking-wider shadow-sm">
                  <th className={headPaddingClass}>Fecha Lev.</th>
                  <th className={headPaddingClass}>Fecha Cot.</th>
                  <th className={headPaddingClass}>PM Resp.</th>
                  <th className={headPaddingClass}>Partner / Reseller</th>
                  <th className={headPaddingClass}>Ejecutivo Partner</th>
                  <th className={headPaddingClass}>End User (Cliente Final)</th>
                  <th className={`${headPaddingClass} text-right`}>Monto USD</th>
                  <th className={headPaddingClass}>Mes Cierre</th>
                  <th className={`${headPaddingClass} text-center`}>% Avance</th>
                  <th className={headPaddingClass}># Reg. Oportunidad</th>
                  <th className={`${headPaddingClass} text-right`}>Prod + Sub</th>
                  <th className={`${headPaddingClass} text-right`}>Servicios</th>
                  <th className={`${headPaddingClass} text-right`}>Meraki</th>
                  <th className={headPaddingClass}>AM</th>
                  <th className={headPaddingClass}>Grupo</th>
                  <th className={headPaddingClass}>Notas</th>
                  <th className={headPaddingClass}>Price Protection</th>
                  <th className={`${headPaddingClass} text-center`}>Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paddingTop > 0 && (
                  <tr aria-hidden="true" style={{ height: `${paddingTop}px` }}>
                    <td colSpan={18} className="p-0 border-0" />
                  </tr>
                )}
                {virtualItems.map(({ index }) => {
                  const deal = filteredDeals[index];
                  if (!deal) return null;
                  const stageMeta = getPipelineStage(deal.porcentajeAvance);
                  return (
                    <tr
                      key={deal.id}
                      onClick={() => {
                        setSelectedDeal(deal);
                        setModalMode('edit');
                        setIsModalOpen(true);
                      }}
                      className="hover:bg-slate-800/50 transition-colors cursor-pointer group"
                    >
                      <td className={`${cellPaddingClass} font-mono text-slate-400`}>{formatCommercialDate(deal.fechaLevantamiento)}</td>
                      <td className={`${cellPaddingClass} font-mono text-slate-400`}>{formatCommercialDate(deal.fechaCotizacion)}</td>
                      <td className={`${cellPaddingClass} font-medium text-slate-300`} title={deal.pmResponsable}>{formatShortUserFirstName(deal.pmResponsable)}</td>
                      <td className={`${cellPaddingClass} font-bold text-white group-hover:text-indigo-300 transition-colors`}>
                        {deal.partner}
                      </td>
                      <td className={`${cellPaddingClass} text-slate-400`}>{deal.ejecutivoPartner || '-'}</td>
                      <td className={`${cellPaddingClass} font-semibold text-slate-200`}>{deal.endUser}</td>
                      <td className={`${cellPaddingClass} text-right font-mono font-bold text-amber-400`}>
                        {formatCurrency(deal.usd)}
                      </td>
                      <td className={`${cellPaddingClass} text-slate-300 font-medium`}>{deal.mesCierre}</td>
                      <td className={`${cellPaddingClass} text-center`}>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            stageMeta?.bg || 'bg-slate-800'
                          } ${stageMeta?.color || 'text-slate-300'} border ${
                            stageMeta?.border || 'border-slate-700'
                          }`}
                        >
                          {deal.porcentajeAvance}%
                        </span>
                      </td>
                      <td className={`${cellPaddingClass} font-mono text-indigo-300`}>{deal.dealId || '-'}</td>
                      <td className={`${cellPaddingClass} text-right font-mono text-slate-300`}>
                        {deal.productosSuscripciones > 0 ? formatCurrency(deal.productosSuscripciones) : '-'}
                      </td>
                      <td className={`${cellPaddingClass} text-right font-mono text-purple-300`}>
                        {deal.servicios > 0 ? formatCurrency(deal.servicios) : '-'}
                      </td>
                      <td className={`${cellPaddingClass} text-right font-mono text-emerald-300`}>
                        {deal.meraki > 0 ? formatCurrency(deal.meraki) : '-'}
                      </td>
                      <td className={`${cellPaddingClass} text-slate-400`}>{deal.am || '-'}</td>
                      <td className={cellPaddingClass}>
                        <span className="px-2 py-0.5 rounded text-[10px] bg-slate-950 text-slate-300 border border-slate-800">
                          {deal.grupoVentas || 'Enterprise'}
                        </span>
                      </td>
                      <td className={`${cellPaddingClass} text-slate-400 max-w-xs truncate`} title={deal.notas}>
                        {deal.notas || '-'}
                      </td>
                      <td className={`${cellPaddingClass} font-mono text-amber-300`}>
                        {formatCommercialDate(deal.priceProtectionExpiryDate)}
                      </td>
                      <td className={`${cellPaddingClass} text-center`} onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center space-x-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDeal(deal);
                              setModalMode('edit');
                              setIsModalOpen(true);
                            }}
                            className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
                            title="Editar Oportunidad"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteDeal(deal.id, e)}
                            className="p-1 rounded-lg hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                            title="Eliminar Oportunidad"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr aria-hidden="true" style={{ height: `${paddingBottom}px` }}>
                    <td colSpan={18} className="p-0 border-0" />
                  </tr>
                )}
              </tbody>
              {filteredDeals.length > 0 && (
                <tfoot className="border-t-2 border-slate-700 bg-slate-950/95 font-bold">
                  <tr className="text-xs">
                    <td colSpan={6} className="py-3.5 px-4 text-slate-300 uppercase tracking-wider text-[11px] font-bold">
                      Totales ({filteredDeals.length === deals.length ? `${deals.length} deals` : `${filteredDeals.length} de ${deals.length} filtrados`}):
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono font-black text-amber-400 text-sm">
                      {formatCurrency(stats.totalUsd)}
                    </td>
                    <td colSpan={3}></td>
                    <td className="py-3.5 px-3 text-right font-mono text-slate-300 font-bold">
                      {formatCurrency(stats.totalProductosSuscripciones)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-purple-300 font-bold">
                      {formatCurrency(stats.totalServicios)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-emerald-300 font-bold">
                      {formatCurrency(stats.totalMeraki)}
                    </td>
                    <td colSpan={5}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {filteredDeals.length === 0 && (
            <div className="text-center py-16 text-slate-500 text-xs flex flex-col items-center justify-center space-y-2">
              <p>No se encontraron oportunidades con los filtros seleccionados.</p>
              {Boolean(filters.mesCierre && filters.mesCierre !== 'ALL' && deals.length > 0) && (
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, mesCierre: 'ALL' }))}
                  className="px-3 py-1 bg-cyan-950/60 border border-cyan-700/60 hover:bg-cyan-900/60 text-cyan-300 rounded-lg text-xs font-medium transition cursor-pointer"
                >
                  Ver todos los meses ({deals.length} deals totales)
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Drawer de Recordatorios Comerciales del Pipeline */}
      {isRemindersDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
            <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950">
              <div className="flex items-center space-x-2">
                <Bell className="w-5 h-5 text-amber-400" />
                <h3 className="font-bold text-white text-sm">
                  Recordatorios Comerciales ({reminders.length})
                </h3>
              </div>
              <button
                onClick={() => setIsRemindersDrawerOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {reminders.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
                  <p className="font-medium text-slate-300">¡Al día! No hay alertas activas en el Pipeline</p>
                  <p className="text-xs text-slate-500 mt-1">
                    No hay Price Protections por vencer en los próximos 14 días.
                  </p>
                </div>
              ) : (
                reminders.map((rem) => {
                  const isCrit = rem.severity === 'CRITICAL';
                  const isWarn = rem.severity === 'WARNING';
                  return (
                    <div
                      key={rem.id}
                      className={`p-3.5 rounded-2xl border text-xs space-y-1.5 transition-all shadow-sm ${
                        isCrit
                          ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                          : isWarn
                          ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                          : 'bg-slate-800/60 border-slate-700 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-bold flex items-center space-x-1.5 ${
                            isCrit ? 'text-rose-400' : isWarn ? 'text-amber-400' : 'text-sky-400'
                          }`}
                        >
                          {isCrit ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Clock className="w-4 h-4 shrink-0" />}
                          <span>{rem.title}</span>
                        </span>
                        {rem.dueDate && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/40">
                            {rem.dueDate}
                          </span>
                        )}
                      </div>

                      <p className="text-slate-300 leading-relaxed">{rem.message}</p>

                      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                        <span>{rem.partner} &bull; <strong className="text-slate-200">${rem.usd.toLocaleString('en-US')} USD</strong></span>
                        <button
                          onClick={() => {
                            const d = deals.find((deal) => deal.id === rem.dealId || deal.dealId === rem.dealId);
                            if (d) {
                              setIsRemindersDrawerOpen(false);
                              setSelectedDeal(d);
                              setModalMode('edit');
                              setIsModalOpen(true);
                            }
                          }}
                          className="text-indigo-400 hover:underline font-bold"
                        >
                          Ver Oportunidad &rarr;
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-4 border-t border-slate-800 bg-slate-950">
              <button
                onClick={() => {
                  setFilters((prev) => ({ ...prev, onlyWithReminders: true }));
                  setIsRemindersDrawerOpen(false);
                }}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition-colors shadow-lg shadow-indigo-600/30"
              >
                Filtrar Pipeline por Deals con Alertas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Creación / Edición */}
      <PipelineDealModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveDeal}
        initialDeal={selectedDeal}
        mode={modalMode}
      />
    </div>
  );
}
