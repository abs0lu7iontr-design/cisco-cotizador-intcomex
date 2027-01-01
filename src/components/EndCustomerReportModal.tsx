// ============================================================================
// CISCO AUTOMATED - MODERN END CUSTOMER REPORT MODAL (.xlsx)
// Advanced filters (Cliente Final, Partner, PM, Periodo / Rango de fechas,
// Equipo/SKU, Solo equipos principales, Monto mínimo USD) + configurable columns
// (Valores Finales USD, Partner, Estimate/Deal, PM) + Executive Excel.
// ============================================================================

import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  FileSpreadsheet,
  Download,
  Loader2,
  Calendar,
  User,
  CheckCircle2,
  AlertCircle,
  SlidersHorizontal,
  DollarSign,
  Cpu,
  RotateCcw,
} from 'lucide-react';
import type { CloudEstimateRecord } from '../modules/cloud/types';
import { buildCommercialExecutiveReport, currentCommercialQuotes } from '../modules/cloud/commercialExecutiveReport';
import {
  buildEndCustomerReportRows,
  computeEndCustomerReportSummary,
  DEFAULT_REPORT_COLUMNS,
  downloadEndCustomerReportExcel,
  filterEstimatesForReport,
  getCommercialReportName,
  getEstimateFinalValueUsd,
  getEstimateReportKey,
  hydrateEstimatesForEndCustomerReport,
  type EndCustomerReportColumnOptions,
  type EndCustomerReportFilters,
  type EndCustomerReportRowMode,
} from '../modules/cloud/endCustomerReportExporter';
import { getCurrentYearMonth } from '../utils/dateUtils';
import { formatPartnerName } from '../utils/partnerDbUtils';
import { useAccessibleModal } from '../utils/useAccessibleModal';
import { CommercialReportSelector } from './CommercialReportSelector';

interface EndCustomerReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  accessibleEstimates: CloudEstimateRecord[];
  estimatesFromCache: boolean;
  availableMonths: string[];
  onExportSuccess?: (message: string) => void;
  onExportError?: (message: string) => void;
}

const fmtUsd = (val: number | null | undefined): string => {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

function distinctReportNames(names: readonly string[]): string[] {
  const byName = new Map<string, string>();
  for (const name of names) {
    const key = getCommercialReportName(name);
    if (key && !['-', '—', 'n/a', 'na'].includes(key) && !byName.has(key)) byName.set(key, name.trim());
  }
  return [...byName.values()].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

export const EndCustomerReportModal: React.FC<EndCustomerReportModalProps> = ({
  isOpen,
  onClose,
  accessibleEstimates,
  estimatesFromCache,
  availableMonths,
  onExportSuccess,
  onExportError,
}) => {
  const [customers, setCustomers] = useState<string[]>([]);
  const [partners, setPartners] = useState<string[]>([]);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [creatorFilter, setCreatorFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [skuQuery, setSkuQuery] = useState<string>('');
  const [onlyMainEquipment, setOnlyMainEquipment] = useState<boolean>(false);
  const [minAmountInput, setMinAmountInput] = useState<string>('');
  const [rowMode, setRowMode] = useState<EndCustomerReportRowMode>('per_item');
  const [columns, setColumns] = useState<EndCustomerReportColumnOptions>({ ...DEFAULT_REPORT_COLUMNS, includePartner: true });

  const [isExporting, setIsExporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const { dialogProps, titleId } = useAccessibleModal<HTMLDivElement>({
    isOpen,
    onClose: () => {
      if (!isExporting) onClose();
    },
    titleId: 'end-customer-report-modal-title',
    initialFocusRef: inputRef,
  });

  const latestEstimates = useMemo(() => currentCommercialQuotes(accessibleEstimates), [accessibleEstimates]);
  const availablePartners = useMemo(
    () => distinctReportNames(latestEstimates.map((estimate) => formatPartnerName(estimate.partnerName))),
    [latestEstimates]
  );
  const availableCustomers = useMemo(
    () => distinctReportNames(latestEstimates.map((estimate) => estimate.clientFinalName)),
    [latestEstimates]
  );

  const availableCreators = useMemo(() => {
    const map = new Map<string, string>();
    for (const est of latestEstimates) {
      const u = String(est.creator?.username || '').trim().toLowerCase();
      if (!u) continue;
      if (!map.has(u)) {
        map.set(u, est.creator?.fullName || u);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [latestEstimates]);

  const parsedMinAmount = useMemo(() => {
    const cleaned = minAmountInput.replace(/[^0-9.]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }, [minAmountInput]);

  const activeFilters: EndCustomerReportFilters = useMemo(
    () => ({
      customerQuery: '',
      partnerFilter: 'all',
      customers,
      partners,
      creatorFilter,
      periodFilter,
      dateFrom,
      dateTo,
      skuQuery,
      onlyMainEquipment,
      minAmountUsd: parsedMinAmount,
    }),
    [
      customers,
      partners,
      creatorFilter,
      periodFilter,
      dateFrom,
      dateTo,
      skuQuery,
      onlyMainEquipment,
      parsedMinAmount,
    ]
  );

  const matchingEstimates = useMemo(
    () => filterEstimatesForReport(latestEstimates, activeFilters),
    [latestEstimates, activeFilters]
  );

  const matchingTotalUsd = useMemo(
    () => matchingEstimates.reduce((acc, est) => acc + getEstimateFinalValueUsd(est), 0),
    [matchingEstimates]
  );

  const previewRows = useMemo(() => {
    return buildEndCustomerReportRows(matchingEstimates.slice(0, 15), {}, rowMode, {
      skuQuery,
      onlyMainEquipment,
    }).slice(0, 6);
  }, [matchingEstimates, rowMode, skuQuery, onlyMainEquipment]);

  const handleResetFilters = () => {
    setCustomers([]);
    setPartners([]);
    setSelectionRevision((revision) => revision + 1);
    setCreatorFilter('all');
    setPeriodFilter('all');
    setDateFrom('');
    setDateTo('');
    setSkuQuery('');
    setOnlyMainEquipment(false);
    setMinAmountInput('');
    setErrorMsg(null);
  };

  if (!isOpen) return null;

  const buildFilterSummaryText = (): string => {
    const parts: string[] = [];
    if (customers.length) parts.push(`Clientes: ${customers.length} seleccionados`);
    if (columns.includePartner && partners.length) parts.push(`Partners: ${partners.length} seleccionados`);
    if (!columns.includePartner && partners.length) parts.push('Filtro de partners aplicado');
    if (creatorFilter !== 'all') parts.push(`PM: @${creatorFilter}`);
    if (periodFilter === 'custom') {
      parts.push(`Rango: ${dateFrom || '...'} a ${dateTo || '...'}`);
    } else if (periodFilter !== 'all') {
      parts.push(`Periodo: ${periodFilter}`);
    } else {
      parts.push('Todo el histórico');
    }
    if (skuQuery.trim()) parts.push(`Equipo/SKU: ${skuQuery.trim()}`);
    if (onlyMainEquipment) parts.push('Solo equipos principales');
    if (parsedMinAmount) parts.push(`Monto >= ${fmtUsd(parsedMinAmount)}`);
    return parts.join(' | ');
  };

  const handleDownload = async () => {
    if (periodFilter === 'custom' && dateFrom && dateTo && dateFrom > dateTo) {
      setErrorMsg('La fecha Desde debe ser anterior o igual a Hasta.');
      return;
    }
    setIsExporting(true);
    setErrorMsg(null);
    try {
      const scopedEstimates = filterEstimatesForReport(latestEstimates, { ...activeFilters, periodFilter: 'all' });
      const scopeUsesSku = Boolean(skuQuery.trim() || onlyMainEquipment);
      setProgressText('Consultando pedidos y detalle de cotizaciones…');
      const [hydratedMap, orderSnapshot] = await Promise.all([
        hydrateEstimatesForEndCustomerReport(scopeUsesSku ? scopedEstimates : matchingEstimates, (done, total) => {
          if (total > 0) setProgressText(`Recuperando equipos cotizados (${done}/${total})…`);
        }),
        (await import('../modules/bo/boTrackingService')).readBoTrackingsForReport(),
      ]);
      const displayedKeys = new Set(matchingEstimates.map(getEstimateReportKey));
      const rowOptions = { skuQuery, onlyMainEquipment };
      const detailRows = buildEndCustomerReportRows(matchingEstimates, hydratedMap, rowMode, rowOptions);
      const rows = scopeUsesSku ? detailRows.filter((row) => !row.isFallbackRow) : detailRows;
      const comparisonEstimates = scopedEstimates.filter((estimate) => !displayedKeys.has(getEstimateReportKey(estimate)));
      const quoteRows = scopeUsesSku
        ? buildEndCustomerReportRows(scopedEstimates, hydratedMap, 'per_item', rowOptions)
        : [...rows, ...buildEndCustomerReportRows(comparisonEstimates, {}, 'per_quote')];
      const executive = buildCommercialExecutiveReport({
        accessibleEstimates: latestEstimates, scopedEstimates, quoteRows, orderSnapshot, filters: activeFilters, estimatesFromCache,
      });
      if (rows.length === 0 && executive.orders.length === 0) {
        setErrorMsg('No se encontraron cotizaciones ni pedidos vinculados para los filtros seleccionados.');
        return;
      }
      setProgressText('Construyendo gráficos y libro ejecutivo…');
      const { renderCommercialReportCharts } = await import('../modules/cloud/commercialReportCharts');
      const charts = renderCommercialReportCharts(executive, columns.includePartner);
      const summary = computeEndCustomerReportSummary(rows);
      const singleCustomer = customers.length === 1 ? customers[0] : '';
      const res = await downloadEndCustomerReportExcel(rows, singleCustomer, {
        titleFilterLabel: singleCustomer || 'Clientes y pedidos',
        filterSummary: buildFilterSummaryText(),
        rowMode,
        columns,
        executive,
        charts,
      });
      if (res.cancelled) {
        setProgressText(null);
        return;
      }
      onExportSuccess?.(
        `Informe ejecutivo descargado: ${res.filename} (${summary.quotesCount} cotización(es), ${executive.orderSource === 'unavailable'
          ? 'seguimiento BO no disponible' : `${executive.totals.orders} SO confirmada(s)`}${
          columns.includeFinalValues ? ` • ${fmtUsd(summary.totalFinalUsd)}` : ''
        }).`
      );
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'No se pudo generar el informe Excel.';
      setErrorMsg(msg);
      onExportError?.(msg);
    } finally {
      setIsExporting(false);
      setProgressText(null);
    }
  };

  const toggleColumn = (key: keyof EndCustomerReportColumnOptions) => {
    setColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fade-in">
      <div
        {...dialogProps}
        className="w-full max-w-3xl max-h-[92dvh] flex flex-col bg-slate-900 border border-emerald-500/40 rounded-3xl shadow-2xl overflow-hidden text-slate-100"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-sm font-black text-white">
                Generador de Informe Comercial (.xlsx)
              </h3>
              <p className="text-[11px] text-slate-400">
                Resumen ejecutivo, tendencias, clientes, partners y pedidos
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleResetFilters}
              disabled={isExporting}
              className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              title="Restablecer filtros"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Limpiar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              aria-label="Cerrar modal de informe"
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 space-y-4 text-xs overflow-y-auto custom-scrollbar flex-1">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div key={selectionRevision} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CommercialReportSelector label="Clientes finales" allLabel="Todos los clientes finales"
              options={availableCustomers} selected={customers} onChange={setCustomers} disabled={isExporting} searchRef={inputRef} />
            <CommercialReportSelector label="Partners" allLabel="Todos los partners"
              options={availablePartners} selected={partners} onChange={setPartners} disabled={isExporting} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="end-customer-report-creator"
                className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
              >
                Ejecutivo / PM
              </label>
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2">
                <User className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <select
                  id="end-customer-report-creator"
                  value={creatorFilter}
                  onChange={(e) => setCreatorFilter(e.target.value)}
                  disabled={isExporting}
                  className="w-full bg-transparent text-slate-200 focus:outline-none cursor-pointer text-xs"
                >
                  <option value="all" className="bg-slate-900">Todos los PMs</option>
                  {availableCreators.map(([uname, fullName]) => (
                    <option key={uname} value={uname} className="bg-slate-900">{fullName}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label
                htmlFor="end-customer-report-period"
                className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
              >
                Periodo / Fechas
              </label>
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2">
                <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <select
                  id="end-customer-report-period"
                  value={periodFilter}
                  onChange={(e) => setPeriodFilter(e.target.value)}
                  disabled={isExporting}
                  className="w-full bg-transparent text-slate-200 focus:outline-none cursor-pointer text-xs"
                >
                  <option value="all" className="bg-slate-900 font-bold text-emerald-300">
                    Todo el histórico
                  </option>
                  <option value={getCurrentYearMonth()} className="bg-slate-900">
                    Mes actual ({getCurrentYearMonth()})
                  </option>
                  <option value="custom" className="bg-slate-900 font-bold text-cyan-300">
                    Rango personalizado (Desde / Hasta)
                  </option>
                  <optgroup label="── Trimestres ──" className="bg-slate-900 text-slate-400">
                    <option value="Q1" className="bg-slate-900 text-slate-200">Q1 (Ene - Mar)</option>
                    <option value="Q2" className="bg-slate-900 text-slate-200">Q2 (Abr - Jun)</option>
                    <option value="Q3" className="bg-slate-900 text-slate-200">Q3 (Jul - Sep)</option>
                    <option value="Q4" className="bg-slate-900 text-slate-200">Q4 (Oct - Dic)</option>
                  </optgroup>
                  {availableMonths.length > 0 && (
                    <optgroup label="── Meses Registrados ──" className="bg-slate-900 text-slate-400">
                      {availableMonths.map((m) => (
                        <option key={m} value={m} className="bg-slate-900 text-slate-200">
                          {m}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="end-customer-report-sku"
                className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
              >
                Filtrar por Equipo / SKU
              </label>
              <div className="relative">
                <Cpu className="w-3.5 h-3.5 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="end-customer-report-sku"
                  type="text"
                  value={skuQuery}
                  onChange={(e) => setSkuQuery(e.target.value)}
                  placeholder="Ej. C9200, Meraki, Firepower..."
                  disabled={isExporting}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl pl-8 pr-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="end-customer-report-min-usd"
                className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
              >
                Valor Final Mínimo (USD)
              </label>
              <div className="relative">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="end-customer-report-min-usd"
                  type="number"
                  min={0}
                  step="100"
                  value={minAmountInput}
                  onChange={(e) => setMinAmountInput(e.target.value)}
                  placeholder="Ej. 5000 (opcional)"
                  disabled={isExporting}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl pl-8 pr-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Custom Date Range Pickers */}
          {periodFilter === 'custom' && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-slate-950/75 border border-cyan-500/30">
              <div>
                <label htmlFor="report-date-from" className="block text-[10px] font-bold uppercase text-cyan-300 mb-1">
                  Desde
                </label>
                <input
                  id="report-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  disabled={isExporting}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label htmlFor="report-date-to" className="block text-[10px] font-bold uppercase text-cyan-300 mb-1">
                  Hasta
                </label>
                <input
                  id="report-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  disabled={isExporting}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>
          )}

          {/* Column Selection & Cleanup Options */}
          <div className="p-3.5 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Columnas y limpieza del Excel</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setRowMode('per_item')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                    rowMode === 'per_item'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                  }`}
                >
                  1 fila por equipo
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setRowMode('per_quote')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                    rowMode === 'per_quote'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                  }`}
                >
                  1 fila por cotización
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={columns.includeFinalValues}
                  onChange={() => toggleColumn('includeFinalValues')}
                  className="rounded border-slate-600 bg-slate-950 text-emerald-500"
                />
                <span>Valores Finales (USD)</span>
              </label>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyMainEquipment}
                  onChange={(e) => setOnlyMainEquipment(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-amber-500"
                />
                <span>Solo equipos principales (sin cables/brackets)</span>
              </label>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={columns.includePartner}
                  onChange={() => toggleColumn('includePartner')}
                  className="rounded border-slate-600 bg-slate-950 text-cyan-500"
                />
                <span>Incluir Partner</span>
              </label>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={columns.includeEstimateRef}
                  onChange={() => toggleColumn('includeEstimateRef')}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>Incluir N° Estimate / Deal</span>
              </label>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={columns.includeCreator}
                  onChange={() => toggleColumn('includeCreator')}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>Incluir Ejecutivo / PM</span>
              </label>
            </div>
          </div>

          {/* Live Summary Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-950/35 border border-emerald-500/35 rounded-2xl px-4 py-2.5">
            <div className="flex items-center gap-2 text-slate-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                <strong className="text-white">{matchingEstimates.length}</strong> cotización(es) coinciden
              </span>
            </div>
            {columns.includeFinalValues && (
              <div className="font-mono text-xs font-black text-emerald-300">
                Total Cotizado: {fmtUsd(matchingTotalUsd)} USD
              </div>
            )}
          </div>

          {/* Live Mini Table Preview */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/80 overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-900/90 border-b border-slate-800 text-[10px] font-bold uppercase text-slate-400 flex items-center justify-between">
              <span>Vista previa rápida (al descargar se hidratan todos los equipos desde la nube)</span>
              <span>2 Hojas: Resumen Ejecutivo + Detalle</span>
            </div>
            {previewRows.length === 0 ? (
              <div className="p-4 text-center text-slate-500 text-xs">
                Sin coincidencias para los filtros actuales.
              </div>
            ) : (
              <div className="max-h-44 overflow-auto custom-scrollbar">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-900/60 text-slate-400 border-b border-slate-800">
                      <th className="px-3 py-1.5 font-bold">Cliente Final</th>
                      <th className="px-3 py-1.5 font-bold">{rowMode === 'per_item' ? 'SKU / Equipo' : 'Equipos Cotizados'}</th>
                      {rowMode === 'per_item' && <th className="px-2 py-1.5 font-bold text-center">Cant.</th>}
                      {columns.includeFinalValues && (
                        <th className="px-3 py-1.5 font-bold text-right whitespace-nowrap">Valor Final USD</th>
                      )}
                      <th className="px-3 py-1.5 font-bold text-center whitespace-nowrap">Fecha</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {previewRows.map((row, idx) => (
                      <tr key={idx} className="text-slate-200">
                        <td className="px-3 py-1.5 font-semibold whitespace-nowrap">{row.clientFinal}</td>
                        <td
                          className={`px-3 py-1.5 max-w-xs truncate ${row.isFallbackRow ? 'text-slate-400 italic' : 'text-slate-200'}`}
                          title={row.quotedWhat}
                        >
                          {row.isFallbackRow
                            ? row.description
                            : rowMode === 'per_item'
                              ? `${row.sku} — ${row.description}`
                              : row.quotedWhat.replace(/\n/g, ' · ')}
                        </td>
                        {rowMode === 'per_item' && (
                          <td className="px-2 py-1.5 text-center font-mono text-slate-300">{row.qty}</td>
                        )}
                        {columns.includeFinalValues && (
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-300 whitespace-nowrap">
                            {fmtUsd(row.totalFinalUsd)}
                          </td>
                        )}
                        <td className="px-3 py-1.5 text-center font-mono text-slate-300 whitespace-nowrap">
                          {row.quotedAt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {progressText && (
            <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{progressText}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-950 border-t border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={isExporting || latestEstimates.length === 0}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs flex items-center gap-2 shadow-lg shadow-emerald-950/50 cursor-pointer"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generando Excel...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Descargar Informe Excel (.xlsx)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
