// ============================================================================
// CISCO AUTOMATED v2.9 - FORECAST COMERCIAL INTCOMEX (36 COLUMNAS)
// Réplica visual fiel del Excel Oficial, Cruce con CCW, BO y DSV,
// Motor Anti-Duplicación, Recordatorios Comerciales y Sincronización Google Sheets
// ============================================================================

import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { downloadContentSafe } from '../../utils/downloadHelper';
import {
  TrendingUp,
  Plus,
  Search,
  Download,
  Upload,
  RefreshCw,
  Bell,
  AlertTriangle,
  Clock,
  FileSpreadsheet,
  CheckCircle2,
  Edit,
  Trash2,
  Sparkles,
  ArrowRight,
  RotateCcw,
  Calendar,
  Globe,
  User,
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
  ForecastRecord,
  ForecastFilterOptions,
  FORECAST_36_COLUMNS,
  FORECAST_PM_LIST,
  FORECAST_BODEGA_OPTIONS,
  FORECAST_CREDIT_STATUSES,
} from './forecastTypes';
import {
  getForecastRecords,
  saveForecastRecord,
  bulkSaveForecastRecords,
  deleteForecastRecord,
  resetForecastToSeeds,
  syncForecastWithCloud,
} from './forecastStorage';
import {
  computeForecastStats,
  filterForecastRecords,
  generateForecastReminders,
  crossSyncEstimateToForecast,
  crossSyncBoToForecast,
  convertPipelineDealsToForecast,
  exportForecastToCsv,
  importFromGoogleSheetsCsv,
  importForecastFromExcel,
  formatCommercialDate,
} from './forecastService';
const ForecastModal = lazy(() =>
  import('./ForecastModal').then((m) => ({ default: m.ForecastModal }))
);
import { getCurrentMonthName, SPANISH_MONTH_NAMES } from '../../utils/dateUtils';
import { WrongSpreadsheetModuleError } from '../../utils/spreadsheetSchemaDetector';
import { useCiscoAutomatedStore } from '../../core/store';
import { getPipelineDeals } from '../pipeline/pipelineStorage';
import { getBoTrackings } from '../bo/boTrackingService';

interface ForecastViewProps {
  onOpenPipeline?: () => void;
}

export function ForecastView({ onOpenPipeline }: ForecastViewProps = {}) {
  const { processedResult, currentUser } = useCiscoAutomatedStore();

  const userPmName = useMemo(() => getPipelinePmForUser(currentUser), [currentUser]);
  const userShortName = useMemo(() => (userPmName ? formatShortUserFirstName(userPmName) : 'Mi Usuario'), [userPmName]);

  const [records, setRecords] = useState<ForecastRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filtros - Por defecto se abre en el mes actual y con el PM individual de la sesión
  const [filters, setFilters] = useState<ForecastFilterOptions>(() => ({
    searchQuery: '',
    pmResponsable: getPipelinePmForUser(currentUser) || 'ALL',
    bodega: 'ALL',
    grupoVentas: 'ALL',
    credit: 'ALL',
    am: 'ALL',
    periodoMes: getCurrentMonthName(),
    onlyWithReminders: false,
  }));

  // Presets de Vistas y Filtros Guardados
  const [presets, setPresets] = useState<FilterPreset[]>(() =>
    loadFilterPresets('forecast', userPmName, getCurrentMonthName())
  );
  const [activePresetId, setActivePresetId] = useState<string>(() =>
    userPmName ? 'factory_forecast_my_records' : 'factory_forecast_all_records'
  );

  const refreshPresets = () => {
    setPresets(loadFilterPresets('forecast', userPmName, getCurrentMonthName()));
  };

  const handleSelectPreset = (preset: FilterPreset) => {
    setActivePresetId(preset.id);
    setFilters((prev) => ({
      ...prev,
      ...preset.filters,
    }));
  };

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
    storageKeyPrefix: 'cisco_forecast',
  });

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<ForecastRecord | null>(null);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');

  // Reminders Drawer State
  const [isRemindersDrawerOpen, setIsRemindersDrawerOpen] = useState(false);

  // Cross Sync Drawer / Modal State
  const [crossSyncStatus, setCrossSyncStatus] = useState<string | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Google Sheet / CSV Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ count: number; duplicates: number; warnings?: string[] } | null>(null);
  const [importError, setImportError] = useState<{
    type: 'error' | 'warning';
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Load records
  const loadRecords = async () => {
    try {
      setIsLoading(true);
      const data = await getForecastRecords();
      setRecords(data);
    } catch (err) {
      console.error('[ForecastView] Error cargando registros:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const initForecast = async () => {
      await loadRecords();
      if (!active || isAppOffline()) return;
      try {
        setIsSyncingCloud(true);
        await syncForecastWithCloud();
        if (!active) return;
        const synced = await getForecastRecords(true);
        if (active) setRecords(synced);
      } catch (err) {
        console.warn('[ForecastView] Auto-sync inicial diferida:', err);
      } finally {
        if (active) setIsSyncingCloud(false);
      }
    };
    initForecast();

    const onOfflineSyncCompleted = () => {
      initForecast();
    };
    window.addEventListener('cisco-offline-sync-completed', onOfflineSyncCompleted);
    return () => {
      active = false;
      window.removeEventListener('cisco-offline-sync-completed', onOfflineSyncCompleted);
    };
  }, []);

  // Filtered records based on active user filters
  const filteredRecords = useMemo(() => {
    markRenderStart('ForecastView');
    const res = filterForecastRecords(records, filters);
    markRenderEnd('ForecastView');
    return res;
  }, [records, filters]);

  // Hook de Virtualización Nativa para Tablas Masivas (60 FPS)
  const {
    virtualItems,
    paddingTop,
    paddingBottom,
    isVirtualActive,
  } = useVirtualList({
    itemsCount: filteredRecords.length,
    estimateSize: 42,
    parentRef: tableContainerRef,
    minItemsToActivate: 30,
  });

  useEffect(() => {
    registerVirtualTable('forecast_table', isVirtualActive);
    return () => registerVirtualTable('forecast_table', false);
  }, [isVirtualActive]);

  // Compute dynamic Stats & Reminders based on filteredRecords so every filter updates all sums
  const stats = useMemo(() => computeForecastStats(filteredRecords), [filteredRecords]);
  const reminders = useMemo(() => generateForecastReminders(filteredRecords), [filteredRecords]);

  // Handlers
  const handleOpenCreate = () => {
    if (!canWrite(currentUser)) return;
    setSelectedRecord(null);
    setModalMode('create');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (rec: ForecastRecord) => {
    if (!canWrite(currentUser)) return;
    setSelectedRecord(rec);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  const handleSaveRecord = async (saved: ForecastRecord) => {
    if (!canWrite(currentUser)) return;
    await saveForecastRecord(saved);
    await loadRecords();
  };

  const handleDeleteRecord = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAdminRole(currentUser)) {
      setCrossSyncStatus('🔒 Solo un Administrador puede eliminar registros del Forecast.');
      return;
    }
    if (window.confirm(`¿Estás seguro de eliminar el registro ${id} del Forecast?`)) {
      await deleteForecastRecord(id);
      await loadRecords();
    }
  };

  const handleResetSeeds = async () => {
    if (!isAdminRole(currentUser)) {
      setCrossSyncStatus('🔒 Restablecer el catálogo oficial del Forecast está restringido a Administradores.');
      return;
    }
    if (
      window.confirm(
        '¿Deseas restaurar el Forecast Comercial al catálogo oficial de 158 registros? Esta acción reestablecerá los datos maestros oficiales de Intcomex.'
      )
    ) {
      setIsLoading(true);
      try {
        const seeds = await resetForecastToSeeds();
        setRecords(seeds);
        setCrossSyncStatus('✨ Forecast Comercial restaurado exitosamente al catálogo oficial de 158 registros.');
      } catch (err: any) {
        alert(`Error al restaurar Forecast: ${err?.message || err}`);
      } finally {
        setIsLoading(false);
      }
    }
  };

  // Cross sync with Estimate, BO and Pipeline
  const handleCrossSyncAll = async () => {
    if (!canWrite(currentUser)) return;
    setIsLoading(true);
    setCrossSyncStatus('Iniciando conciliación cruzada multi-módulo...');
    let currentList = [...records];
    let totalUpdated = 0;
    let totalAdded = 0;

    try {
      // 1. Cross sync with currently active Estimate in memory
      if (processedResult) {
        setCrossSyncStatus('Cruzando con CCW Estimate actual...');
        const estRes = crossSyncEstimateToForecast(processedResult, currentList);
        currentList = estRes.updatedList;
        if (estRes.isNew) totalAdded++;
        else totalUpdated++;
      }

      // 2. Cross sync with BO Tracking records
      setCrossSyncStatus('Cruzando con órdenes de Back Order Tracking (BO)...');
      const boRecords = await getBoTrackings();
      if (boRecords && boRecords.length > 0) {
        const boRes = crossSyncBoToForecast(boRecords, currentList);
        currentList = boRes.updatedList;
        totalUpdated += boRes.updatedCount;
      }

      // 3. Cross sync with Pipeline Commercial Deals
      setCrossSyncStatus('Sincronizando con Pipeline Comercial...');
      const pDeals = await getPipelineDeals();
      if (pDeals && pDeals.length > 0) {
        const pRes = convertPipelineDealsToForecast(pDeals, currentList);
        currentList = pRes.updatedList;
        totalAdded += pRes.addedCount;
        totalUpdated += pRes.mergedCount;
      }

      // Save only records actually created or modified (never overwrite untouched remote rows)
      const prevById = new Map(records.map((r) => [r.id, r]));
      const changedRecords = currentList.filter((r) => {
        const prev = prevById.get(r.id);
        return !prev || prev.updatedAt !== r.updatedAt;
      });
      if (changedRecords.length > 0) {
        await bulkSaveForecastRecords(changedRecords);
      }
      setRecords(currentList);
      setCrossSyncStatus(
        `¡Conciliación exitosa! ${totalUpdated} negocios actualizados y ${totalAdded} nuevos registrados sin duplicaciones.`
      );
    } catch (err: any) {
      setCrossSyncStatus(`Error durante la sincronización: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  // Cloud Sync (Bidirectional pull + push)
  const handleCloudSync = async () => {
    try {
      setIsSyncingCloud(true);
      setCrossSyncStatus('Sincronizando matriz Forecast con la nube...');
      const res = await syncForecastWithCloud(true);
      await loadRecords();
      setCrossSyncStatus(
        res.failedCount ? `Sincronización parcial. ${res.uploadedCount ?? 0} subidas y ${res.failedCount} pendientes de reintento.`
          : res.source === 'cloud' ? `Sincronización completada. ${res.count} oportunidades consolidadas.`
          : `Se muestran ${res.count} oportunidades del almacenamiento local. ${res.error || 'La nube no está disponible.'}`
      );
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      statusTimerRef.current = setTimeout(() => setCrossSyncStatus(null), 5000);
    } catch (err: any) {
      setCrossSyncStatus(`Error en sincronización Cloud: ${err.message || 'Error de conexión'}`);
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Export to CSV matching 36 columns
  const handleExportCsv = () => {
    const csv = exportForecastToCsv(filteredRecords);
    const download = downloadContentSafe(
      csv,
      `Forecast_Comercial_Cisco_Intcomex_${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
    if (!download.success) setCrossSyncStatus(`No se pudo descargar el CSV: ${download.error}`);
  };

  const closeImportModal = () => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setIsImportModalOpen(false);
    setImportError(null);
    setImportFeedback(null);
  };

  const handleImportError = (err: any, prefix: string) => {
    if (err instanceof WrongSpreadsheetModuleError && err.detectedModule === 'pipeline') {
      setImportError({
        type: 'warning',
        text: err.message,
        actionLabel: onOpenPipeline ? 'Ir a Pipeline Comercial' : undefined,
        onAction: onOpenPipeline
          ? () => {
              closeImportModal();
              onOpenPipeline();
            }
          : undefined,
      });
    } else {
      setImportError({ type: 'error', text: `${prefix}: ${err?.message || err}` });
    }
  };

  // Google Sheet or CSV import
  const handleImportSheet = async () => {
    if (!canWrite(currentUser)) return;
    if (!importInput.trim()) return;
    try {
      setIsLoading(true);
      setImportError(null);
      setImportFeedback(null);
      const res = await importFromGoogleSheetsCsv(importInput, records);
      const changes = [...res.imported, ...res.updated];
      if (changes.length > 0) {
        const merged = await bulkSaveForecastRecords(changes);
        setRecords(merged);
      }
      setImportFeedback({ count: res.count, duplicates: res.updated.length });
      if (changes.length > 0 || res.duplicatesSkipped > 0) {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = setTimeout(() => {
          setIsImportModalOpen(false);
          setImportInput('');
          setImportFeedback(null);
          feedbackTimerRef.current = null;
        }, 2000);
      }
    } catch (err: any) {
      handleImportError(err, 'Error importando');
    } finally {
      setIsLoading(false);
    }
  };

  // File upload with the same text parser used by pasted Google Sheets data.
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canWrite(currentUser)) return;
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsLoading(true);
      setImportError(null);
      setImportFeedback(null);
      let changes: ForecastRecord[];
      let count: number;
      let updatedCount: number;
      let warnings: string[] | undefined;
      if (/\.(csv|tsv)$/i.test(file.name)) {
        const res = await importFromGoogleSheetsCsv(await file.text(), records);
        changes = [...res.imported, ...res.updated];
        count = res.count;
        updatedCount = res.updated.length;
      } else {
        const res = await importForecastFromExcel(await file.arrayBuffer(), records);
        changes = res.changed ?? res.imported;
        count = res.addedCount;
        updatedCount = res.updatedCount;
        warnings = res.warnings;
      }
      if (changes.length > 0) setRecords(await bulkSaveForecastRecords(changes));
      setImportFeedback({ count, duplicates: updatedCount, ...(warnings?.length ? { warnings } : {}) });
      if ((count > 0 || updatedCount > 0) && !warnings?.length) {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = setTimeout(() => {
          setIsImportModalOpen(false);
          setImportFeedback(null);
          feedbackTimerRef.current = null;
        }, 2200);
      }
    } catch (err: any) {
      handleImportError(err, 'Error procesando el archivo');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setIsLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-full lg:h-full bg-slate-950 text-slate-100 lg:overflow-hidden font-sans">
      {/* Top Banner / Header */}
      <div className="bg-slate-900 border-b border-slate-800 px-4 sm:px-6 py-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-950/40">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-white tracking-tight">
                  Forecast Comercial Cisco & Intcomex
                </h1>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  36 Columnas Oficiales
                </span>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  {filteredRecords.length === records.length
                    ? `${records.length} Deals`
                    : `${filteredRecords.length} de ${records.length} Deals`}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Reconciliación integral con CCW Estimates, Back Order Tracking y DSV con motor anti-duplicación y recordatorios
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Reminders Button */}
            <button
              onClick={() => setIsRemindersDrawerOpen(true)}
              className="relative px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-2 transition-all shadow-sm"
              title="Ver Recordatorios y Alertas Comerciales"
            >
              <Bell className="w-4 h-4 text-amber-400" />
              <span>Recordatorios</span>
              {reminders.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                  {reminders.length}
                </span>
              )}
            </button>

            {/* Cloud Sync */}
            <button
              onClick={handleCloudSync}
              disabled={isSyncingCloud}
              className="px-3 py-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-xs font-medium text-sky-300 flex items-center gap-2 transition-all shadow-sm active:scale-95 disabled:opacity-50"
              title="Sincronizar matriz Forecast con la nube"
            >
              <RefreshCw className={`w-4 h-4 text-sky-400 ${isSyncingCloud ? 'animate-spin' : ''}`} />
              <span>Nube</span>
            </button>

            {/* Restore Master Seeds */}
            <button
              onClick={handleResetSeeds}
              disabled={isLoading}
              className="p-2 rounded-lg bg-slate-800 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-700/50 text-slate-400 hover:text-rose-300 transition-all shadow-sm active:scale-95 cursor-pointer"
              title="Restaurar al catálogo maestro inicial oficial (158 registros de Forecast)"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {/* Cross-Sync Multi-Module */}
            {canWrite(currentUser) && (
              <button
                onClick={handleCrossSyncAll}
                disabled={isLoading}
                className="px-3 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-xs font-medium text-indigo-300 flex items-center gap-2 transition-all shadow-sm"
                title="Cruzar y poblar datos automáticamente con CCW Estimates, BO y DSV sin duplicar"
              >
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span>Cruzar con Módulos</span>
              </button>
            )}

            {/* Excel / Google Sheets / CSV Import */}
            {canWrite(currentUser) && (
              <button
                onClick={() => {
                  if (feedbackTimerRef.current) {
                    clearTimeout(feedbackTimerRef.current);
                    feedbackTimerRef.current = null;
                  }
                  setImportError(null);
                  setImportFeedback(null);
                  setIsImportModalOpen(true);
                }}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-2 transition-all shadow-sm"
                title="Importar desde Excel (.xlsx, .xls) o Google Sheets/CSV con motor anti-duplicación"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>Importar Excel / Sheets</span>
              </button>
            )}

            {/* Export CSV */}
            <button
              onClick={handleExportCsv}
              disabled={isLoading}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors shadow-sm disabled:cursor-wait disabled:opacity-60"
              title="Exportar las 36 columnas a Excel/CSV"
            >
              <Download className="w-4 h-4 text-slate-300" />
              <span>Exportar Excel</span>
            </button>

            {/* New Record */}
            {canWrite(currentUser) && (
              <button
                onClick={handleOpenCreate}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 transition-all shadow-lg shadow-emerald-950/50"
              >
                <Plus className="w-4 h-4" />
                <span>Nuevo Registro</span>
              </button>
            )}
          </div>
        </div>

        {/* Cross Sync Status Notification */}
        {crossSyncStatus && (
          <div className="mt-3 p-2.5 rounded-lg bg-indigo-950/60 border border-indigo-500/40 text-indigo-200 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>{crossSyncStatus}</span>
            </div>
            <button
              onClick={() => setCrossSyncStatus(null)}
              className="text-slate-400 hover:text-white text-xs px-2 py-0.5 rounded"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* KPI Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3 mt-4">
          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3">
            <span className="text-[11px] font-medium text-slate-400 block">Total USD Intcomex</span>
            <div className="text-lg font-bold text-emerald-400 mt-0.5 truncate">
              ${stats.totalUsdIntcomex.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[10px] text-slate-400">
              {filteredRecords.length === records.length
                ? `${stats.totalRecords} oportunidades`
                : `${filteredRecords.length} de ${records.length} filtradas`}
            </span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3">
            <span className="text-[11px] font-medium text-slate-400 block">Hardware / SaaS</span>
            <div className="text-lg font-bold text-sky-400 mt-0.5 truncate">
              ${(stats.totalProductos + stats.totalSuscripciones).toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[10px] text-slate-500">
              Prod: ${stats.totalProductos.toLocaleString('en-US', { maximumFractionDigits: 0 })} | Suscr: ${stats.totalSuscripciones.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3">
            <span className="text-[11px] font-medium text-slate-400 block">Servicios & SmartNet</span>
            <div className="text-lg font-bold text-indigo-400 mt-0.5 truncate">
              ${stats.totalServicios.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[10px] text-slate-500">CX / Servicios</span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3">
            <span className="text-[11px] font-medium text-slate-400 block">Meraki Cloud</span>
            <div className="text-lg font-bold text-amber-400 mt-0.5 truncate">
              ${stats.totalMeraki.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[10px] text-slate-500">Soluciones Meraki</span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3">
            <span className="text-[11px] font-medium text-slate-400 block">Con Sales Order (SO)</span>
            <div className="text-lg font-bold text-white mt-0.5 truncate">
              {stats.recordsConSoCount}
            </div>
            <span className="text-[10px] text-slate-500">E1: {stats.recordsBodegaE1Count} | ED: {stats.recordsBodegaEdCount}</span>
          </div>

          <button
            type="button"
            onClick={() => setIsRemindersDrawerOpen(true)}
            className="w-full text-left bg-slate-950/60 border border-amber-500/30 rounded-lg p-3 cursor-pointer hover:bg-slate-900/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-amber-400">Recordatorios</span>
              <Bell className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
            </div>
            <div className="text-lg font-bold text-amber-400 mt-0.5 truncate">
              {stats.activeRemindersCount}
            </div>
            <span className="text-[10px] text-rose-400">
              {stats.criticalRemindersCount} críticas por vencer
            </span>
          </button>
        </div>

        {/* Filter Presets Bar */}
        <div className="mt-4 pt-3 border-t border-slate-800/80">
          <FilterPresetsBar
            module="forecast"
            presets={presets}
            activePresetId={activePresetId}
            currentFilters={filters}
            onSelectPreset={handleSelectPreset}
            onPresetsChanged={refreshPresets}
            userPmName={userPmName}
          />
        </div>

        {/* Filters Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 mt-3 pt-2">
          {/* Quick Toggle: Mi Forecast vs Vista General */}
          <div className="flex items-center space-x-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({ ...prev, pmResponsable: userPmName || 'ALL' }));
                setActivePresetId('factory_forecast_my_records');
              }}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer ${
                filters.pmResponsable !== 'ALL' && filters.pmResponsable === userPmName
                  ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30 ring-1 ring-emerald-400/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
              title={`Ver exclusivamente mis proyecciones como PM (${userPmName || userShortName})`}
            >
              <User className="w-3.5 h-3.5 text-emerald-400" />
              <span>Mi Forecast ({userShortName})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({ ...prev, pmResponsable: 'ALL' }));
                setActivePresetId('factory_forecast_all_records');
              }}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer ${
                filters.pmResponsable === 'ALL'
                  ? 'bg-sky-600 text-white shadow-sm shadow-sky-600/30 ring-1 ring-sky-400/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
              title="Ver el Forecast consolidado de todos los PMs del equipo"
            >
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span>Vista General</span>
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[180px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.searchQuery || ''}
              onChange={(e) => setFilters((prev) => ({ ...prev, searchQuery: e.target.value }))}
              placeholder="Buscar por Partner, Cliente, Deal ID, SO, NV, PM, SKU..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Period / Month Filter */}
          <div className="flex items-center space-x-1.5 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <select
              value={filters.periodoMes || getCurrentMonthName()}
              onChange={(e) => setFilters((prev) => ({ ...prev, periodoMes: e.target.value }))}
              className="bg-transparent text-xs text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value={getCurrentMonthName()} className="bg-slate-900">
                Mes Actual ({getCurrentMonthName()})
              </option>
              <option value="ALL" className="bg-slate-900">
                Todos los Periodos (Histórico Completo)
              </option>
              <optgroup label="Trimestres (Q)" className="bg-slate-900">
                <option value="Q1" className="bg-slate-900">Q1 (Ene - Mar)</option>
                <option value="Q2" className="bg-slate-900">Q2 (Abr - Jun)</option>
                <option value="Q3" className="bg-slate-900">Q3 (Jul - Sep)</option>
                <option value="Q4" className="bg-slate-900">Q4 (Oct - Dic)</option>
              </optgroup>
              <optgroup label="Meses del Año" className="bg-slate-900">
                {SPANISH_MONTH_NAMES.map((m) => (
                  <option key={m} value={m} className="bg-slate-900">
                    {m}
                  </option>
                ))}
              </optgroup>
              <option value="YEAR_CURRENT" className="bg-slate-900">
                Año Actual ({new Date().getFullYear()})
              </option>
            </select>
          </div>

          {/* PM Filter */}
          <select
            value={filters.pmResponsable || 'ALL'}
            onChange={(e) => setFilters((prev) => ({ ...prev, pmResponsable: e.target.value }))}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">Todos los PMs</option>
            {FORECAST_PM_LIST.map((pm) => (
              <option key={pm} value={pm}>
                {formatShortUserFirstName(pm)}
              </option>
            ))}
          </select>

          {/* Bodega Filter */}
          <select
            value={filters.bodega || 'ALL'}
            onChange={(e) => setFilters((prev) => ({ ...prev, bodega: e.target.value }))}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">Todas las Bodegas</option>
            {FORECAST_BODEGA_OPTIONS.map((bod) => (
              <option key={bod} value={bod}>
                Bodega {bod}
              </option>
            ))}
          </select>

          {/* Grupo Ventas Filter */}
          <select
            value={filters.grupoVentas || 'ALL'}
            onChange={(e) => setFilters((prev) => ({ ...prev, grupoVentas: e.target.value }))}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">Todos los Grupos</option>
            <option value="Enterprise">Enterprise</option>
            <option value="Top Volume">Top Volume</option>
            <option value="Grupo3">Grupo3</option>
          </select>

          {/* Credit Status Filter */}
          <select
            value={filters.credit || 'ALL'}
            onChange={(e) => setFilters((prev) => ({ ...prev, credit: e.target.value }))}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-emerald-500"
          >
            <option value="ALL">Todos los Créditos</option>
            {FORECAST_CREDIT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {/* Only Reminders Toggle */}
          <button
            type="button"
            onClick={() => setFilters((prev) => ({ ...prev, onlyWithReminders: !prev.onlyWithReminders }))}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors border ${
              filters.onlyWithReminders
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Solo con Alertas</span>
          </button>

          {/* Auto-Fit Density and Table Zoom Controls */}
          <div className="ml-auto">
            <TableDensityZoomControls
              density={tableDensity}
              onDensityChange={handleSetTableDensity}
              zoom={tableZoom}
              onZoomChange={handleSetTableZoom}
              colorTheme="emerald"
            />
          </div>
        </div>
      </div>

      {/* Main Table Container with 60 FPS Virtualization */}
      <div
        ref={tableContainerRef}
        className="flex-1 overflow-auto bg-slate-950 p-2 sm:p-4 custom-scrollbar max-h-[750px]"
      >
        <div
          className="inline-block min-w-full align-middle border border-slate-800 rounded-xl overflow-hidden shadow-2xl bg-slate-900 text-slate-200 transition-all duration-200"
          style={zoomStyle}
        >
          <table className="w-full text-left border-collapse font-sans">
            {/* Table Headers */}
            <thead className="sticky top-0 z-20 shadow-lg bg-slate-900 border-b-2 border-emerald-500/40">
              <tr className="uppercase tracking-wider">
                {/* Actions Header */}
                <th className={`md:sticky md:left-0 z-30 bg-slate-900 ${headPaddingClass} text-center border-r border-slate-800 text-emerald-400 font-bold w-16`}>
                  Acción
                </th>

                {/* ID Sticky Header */}
                <th className={`md:sticky md:left-16 z-30 bg-slate-900 ${headPaddingClass} border-r border-slate-800 text-emerald-400 font-bold w-24`}>
                  ID
                </th>

                {/* 36 Official Columns */}
                {FORECAST_36_COLUMNS.map((col) => {
                  const isSubmitted = col.colIndex === 25;
                  return (
                    <th
                      key={col.key}
                      className={`${headPaddingClass} border-r border-slate-800 whitespace-nowrap font-bold text-center ${col.minWidth} ${
                        isSubmitted
                          ? 'bg-sky-950/80 text-sky-300 border-r border-sky-800/60'
                          : 'bg-slate-900 text-slate-200'
                      }`}
                    >
                      <div className="flex flex-col items-center gap-0.5">
                        <span
                          className={`text-[9px] font-mono ${
                            isSubmitted ? 'text-sky-400' : 'text-emerald-400/80'
                          }`}
                        >
                          Col {col.colIndex}
                        </span>
                        <span className="font-semibold tracking-tight">{col.label}</span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            {/* Table Body with Dark Slate Zebra Striping and Alert Highlights */}
            <tbody className="divide-y divide-slate-800/60 bg-slate-950">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={38} className="py-16 text-center text-slate-400 bg-slate-950">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <AlertTriangle className="w-8 h-8 text-amber-500" />
                      <p className="font-semibold text-slate-200 text-sm">No se encontraron registros de Forecast</p>
                      <p className="text-xs text-slate-500">
                        Ajusta los filtros o haz clic en "Cruzar con Módulos" para auto-cargar datos desde CCW o BO.
                      </p>
                      {Boolean(filters.periodoMes && filters.periodoMes !== 'ALL' && records.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setFilters((prev) => ({ ...prev, periodoMes: 'ALL' }))}
                          className="mt-2 px-3 py-1 bg-cyan-950/60 border border-cyan-700/60 hover:bg-cyan-900/60 text-cyan-300 rounded-lg text-xs font-medium transition cursor-pointer"
                        >
                          Ver todos los meses ({records.length} registros totales)
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                <>
                  {paddingTop > 0 && (
                    <tr aria-hidden="true" style={{ height: `${paddingTop}px` }}>
                      <td colSpan={38} className="p-0 border-0" />
                    </tr>
                  )}
                  {virtualItems.map(({ index }) => {
                    const r = filteredRecords[index];
                    if (!r) return null;
                    const isEven = index % 2 === 0;

                    // Check alerts for this row
                    const hasPriceProtectionExpiry = !!r.priceProtectionExpiryDate;
                    const isCreditPending =
                      r.credit?.toLowerCase().includes('pdte') ||
                      r.credit?.toLowerCase().includes('revis');
                    const hasOpenCase = !!r.caso || !!r.nuevoCaso;

                    return (
                    <tr
                      key={r.id}
                      onClick={() => handleOpenEdit(r)}
                      className={`cursor-pointer transition-colors ${
                        isEven ? 'bg-slate-950' : 'bg-slate-900/50'
                      } hover:bg-emerald-950/25`}
                    >
                      {/* Actions Sticky Column */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className={`md:sticky md:left-0 z-10 ${cellPaddingClass} text-center border-r border-slate-800 w-16 ${
                          isEven ? 'bg-slate-950' : 'bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleOpenEdit(r)}
                            className="p-1 rounded text-slate-400 hover:text-emerald-400 hover:bg-emerald-950/40 transition-colors"
                            title="Editar registro"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => handleDeleteRecord(r.id, e)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                            title="Eliminar registro"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      {/* ID Sticky Column */}
                      <td
                        className={`md:sticky md:left-16 z-10 ${cellPaddingClass} font-mono font-semibold border-r border-slate-800 w-24 ${
                          isEven ? 'bg-slate-950' : 'bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-emerald-400/90">{r.id}</span>
                          {(hasPriceProtectionExpiry || isCreditPending || hasOpenCase) && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                              title="Tiene alertas activas (Price Protection, Crédito o Caso)"
                            />
                          )}
                        </div>
                      </td>

                      {/* 36 Columns */}
                      {FORECAST_36_COLUMNS.map((col) => {
                        const val = r[col.key];

                        // Base cell class
                        let cellClass =
                          `${cellPaddingClass} border-r border-slate-800/60 text-slate-300 whitespace-nowrap font-sans `;

                        if (col.align === 'right') cellClass += 'text-right ';
                        else if (col.align === 'center') cellClass += 'text-center ';
                        else cellClass += 'text-left ';

                        // Highlight Col 34 (Credit) if pending
                        if (col.key === 'credit' && isCreditPending) {
                          cellClass += 'bg-amber-950/40 text-amber-300 font-semibold border-r border-amber-600/30 ';
                        }

                        // Highlight Col 33 (Price Protection Expiry Date)
                        if (col.key === 'priceProtectionExpiryDate' && r.priceProtectionExpiryDate) {
                          cellClass += 'bg-amber-950/30 text-amber-300 font-mono font-medium border-r border-amber-700/30 ';
                        }

                        // Highlight Col 25 (Submitted Date)
                        if (col.key === 'submittedDate' && r.submittedDate) {
                          cellClass += 'bg-sky-950/30 text-sky-300 font-mono border-r border-sky-800/30 ';
                        }

                        // Highlight Col 31 (Bodega)
                        if (col.key === 'bodega') {
                          cellClass +=
                            r.bodega === 'ED'
                              ? 'text-purple-300 font-semibold '
                              : 'text-slate-300 ';
                        }

                        // Highlight Money columns
                        if (col.isMoney && typeof val === 'number') {
                          return (
                            <td key={col.key} className={`${cellClass} font-mono text-emerald-400 font-medium`}>
                              {val > 0 ? (
                                `$${val.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}`
                              ) : (
                                <span className="text-slate-600">-</span>
                              )}
                            </td>
                          );
                        }

                        // Highlight & format Date columns (Excel serial dates like 46252, ISO or text)
                        if (
                          col.isDate ||
                          col.key === 'fechaLevantamiento' ||
                          col.key === 'fechaCotizacion' ||
                          col.key === 'submittedDate' ||
                          col.key === 'priceProtectionExpiryDate' ||
                          (col.key === 'mesFacturacion' &&
                            (typeof val === 'number' || (typeof val === 'string' && /^\d{4,6}$/.test(val.trim()))))
                        ) {
                          const formattedDate = formatCommercialDate(val);
                          return (
                            <td key={col.key} className={`${cellClass} font-mono`}>
                              {formattedDate !== '-' ? (
                                formattedDate
                              ) : (
                                <span className="text-slate-600">-</span>
                              )}
                            </td>
                          );
                        }

                        // Protect any unexpected serial numbers in cells and format PM name to concise first name
                        const isPmCol = col.key === 'pmResponsable';
                        const displayVal =
                          typeof val === 'number' && val >= 30000 && val <= 70000 && col.key.toLowerCase().includes('fecha')
                            ? formatCommercialDate(val)
                            : isPmCol && val
                            ? formatShortUserFirstName(String(val))
                            : val !== undefined && val !== null && String(val).trim() !== ''
                            ? String(val)
                            : '-';

                        return (
                          <td key={col.key} className={cellClass} title={isPmCol && val ? String(val) : undefined}>
                            {displayVal !== '-' ? (
                              displayVal
                            ) : (
                              <span className="text-slate-600">-</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr aria-hidden="true" style={{ height: `${paddingBottom}px` }}>
                    <td colSpan={38} className="p-0 border-0" />
                  </tr>
                )}
              </>
            )}
          </tbody>
          </table>
        </div>
      </div>

      {/* Record Creation / Edit Modal */}
      {isModalOpen && (
        <Suspense fallback={null}>
          <ForecastModal
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            onSave={handleSaveRecord}
            initialRecord={selectedRecord}
            mode={modalMode}
          />
        </Suspense>
      )}

      {/* Reminders & Alerts Drawer */}
      {isRemindersDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
            {/* Drawer Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950">
              <div className="flex items-center gap-2">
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

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {reminders.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
                  <p className="font-medium text-slate-300">¡Al día! No hay recordatorios activos</p>
                  <p className="text-xs text-slate-500 mt-1">
                    No hay Price Protections vencidas ni créditos pendientes urgentes.
                  </p>
                </div>
              ) : (
                reminders.map((rem) => {
                  const isCrit = rem.severity === 'CRITICAL';
                  const isWarn = rem.severity === 'WARNING';

                  return (
                    <div
                      key={rem.id}
                      className={`p-3 rounded-lg border text-xs space-y-1.5 transition-all ${
                        isCrit
                          ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                          : isWarn
                          ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                          : 'bg-slate-800/60 border-slate-700 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-bold flex items-center gap-1.5 ${
                            isCrit ? 'text-rose-400' : isWarn ? 'text-amber-400' : 'text-sky-400'
                          }`}
                        >
                          {isCrit ? <AlertTriangle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                          {rem.title}
                        </span>
                        {rem.dueDate && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/40">
                            {rem.dueDate}
                          </span>
                        )}
                      </div>

                      <p className="text-slate-300 leading-relaxed">{rem.message}</p>

                      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                        <span>Partner: <strong className="text-slate-200">{rem.partner}</strong></span>
                        <button
                          onClick={() => {
                            const rec = records.find((r) => r.id === rem.forecastId);
                            if (rec) {
                              setIsRemindersDrawerOpen(false);
                              handleOpenEdit(rec);
                            }
                          }}
                          className="text-emerald-400 hover:underline font-semibold flex items-center gap-1"
                        >
                          {rem.actionLabel || 'Ver Deal'} <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-950 text-center">
              <button
                onClick={() => {
                  setFilters((prev) => ({ ...prev, onlyWithReminders: true }));
                  setIsRemindersDrawerOpen(false);
                }}
                className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors"
              >
                Filtrar tabla por deals con alertas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Sheet / CSV / Excel Import Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-lg w-full p-6 text-slate-100 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-base text-white">Importar Forecast (Excel / Google Sheets / CSV)</h3>
              </div>
              <button
                type="button"
                onClick={closeImportModal}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Direct Excel File Upload Area */}
            <button
              type="button"
              className="w-full border-2 border-dashed border-emerald-500/40 hover:border-emerald-500/80 bg-emerald-500/5 hover:bg-emerald-500/10 rounded-xl p-5 text-center transition-all cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv, .tsv"
                onChange={handleFileUpload}
                className="hidden"
              />
              <Upload className="w-8 h-8 text-emerald-400 mx-auto mb-2 group-hover:scale-110 transition-transform" />
              <div className="text-xs font-semibold text-emerald-300">
                Cargar archivo Excel, CSV o TSV
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Motor con detección inteligente de 36 columnas y anti-duplicación multi-vectorial
              </div>
            </button>

            <div className="flex items-center gap-2 my-2 text-xs text-slate-500 font-medium">
              <div className="h-px bg-slate-800 flex-1" />
              <span>O sincronizar por Google Sheets / Texto</span>
              <div className="h-px bg-slate-800 flex-1" />
            </div>

            <p className="text-xs text-slate-400">
              Pega la URL pública de un Google Sheet publicado en la web (Archivo &rarr; Compartir &rarr; Publicar como CSV) o pega directamente las filas copiadas de Excel/Google Sheet.
            </p>

            <textarea
              rows={4}
              value={importInput}
              onChange={(e) => {
                setImportInput(e.target.value);
                if (importError) setImportError(null);
              }}
              placeholder="https://docs.google.com/spreadsheets/d/... o pega texto CSV/TSV aquí"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 font-mono"
            />

            {importError && (
              <div
                className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  importError.type === 'warning'
                    ? 'bg-amber-950/70 border-amber-500/60 text-amber-100'
                    : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle
                    className={`w-4 h-4 flex-shrink-0 mt-0.5 ${
                      importError.type === 'warning' ? 'text-amber-400' : 'text-rose-400'
                    }`}
                  />
                  <span>{importError.text}</span>
                </div>
                {importError.actionLabel && importError.onAction && (
                  <button
                    type="button"
                    onClick={importError.onAction}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 cursor-pointer transition-colors"
                  >
                    {importError.actionLabel}
                  </button>
                )}
              </div>
            )}

            {importFeedback && (
              <div className="space-y-2">
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  <span>
                    ¡Importación finalizada sin duplicar! Se agregaron {importFeedback.count} oportunidades nuevas y se enriquecieron {importFeedback.duplicates} registros existentes.
                  </span>
                </div>
                {importFeedback.warnings && importFeedback.warnings.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-950/70 border border-amber-500/60 text-amber-100 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                    <span>{importFeedback.warnings.join(' ')}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeImportModal}
                className="px-4 py-2 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={handleImportSheet}
                disabled={isLoading || !importInput.trim()}
                className="px-4 py-2 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold flex items-center gap-2"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isLoading ? 'Importando...' : 'Importar Sheets/Texto'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
