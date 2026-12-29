// ============================================================================
// CISCO AUTOMATED - END CUSTOMER REPORT MODAL (.xlsx)
// Exports ONLY 3 columns: Cliente Final, Lo que Cotizó, Cuándo se Cotizó
// ============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  FileSpreadsheet,
  Search,
  Download,
  Loader2,
  Calendar,
  Building2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { CloudEstimateRecord } from '../modules/cloud/types';
import {
  buildEndCustomerReportRows,
  downloadEndCustomerReportExcel,
  hydrateEstimatesForEndCustomerReport,
  matchesEndCustomerQuery,
  normalizeTextForSearch,
  type EndCustomerReportRowMode,
} from '../modules/cloud/endCustomerReportExporter';
import { extractYearMonth, getCurrentYearMonth, matchesPeriodFilter } from '../utils/dateUtils';
import { useAccessibleModal } from '../utils/useAccessibleModal';

interface EndCustomerReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  accessibleEstimates: CloudEstimateRecord[];
  initialQuery?: string;
  availableMonths: string[];
  onExportSuccess?: (message: string) => void;
  onExportError?: (message: string) => void;
}

export const EndCustomerReportModal: React.FC<EndCustomerReportModalProps> = ({
  isOpen,
  onClose,
  accessibleEstimates,
  initialQuery = '',
  availableMonths,
  onExportSuccess,
  onExportError,
}) => {
  const [customerQuery, setCustomerQuery] = useState(initialQuery);
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [rowMode, setRowMode] = useState<EndCustomerReportRowMode>('per_item');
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

  useEffect(() => {
    if (isOpen) {
      setCustomerQuery(initialQuery || '');
      setPeriodFilter('all');
      setErrorMsg(null);
      setProgressText(null);
    }
  }, [isOpen, initialQuery]);

  // Top end customers ranked by quote count for quick 1-click selection
  const suggestedCustomers = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const est of accessibleEstimates) {
      const raw = String(est.clientFinalName || '').trim();
      if (!raw || raw === '—' || raw.toLowerCase() === 'n/a') continue;
      const norm = normalizeTextForSearch(raw);
      if (!norm) continue;
      const existing = counts.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(norm, { label: raw, count: 1 });
      }
    }
    const q = normalizeTextForSearch(customerQuery);
    return Array.from(counts.values())
      .filter((entry) => !q || normalizeTextForSearch(entry.label).includes(q))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 8);
  }, [accessibleEstimates, customerQuery]);

  const matchingEstimates = useMemo(() => {
    return accessibleEstimates.filter((est) => {
      if (!matchesEndCustomerQuery(est.clientFinalName, customerQuery)) return false;
      if (periodFilter === 'all') return true;
      return Boolean(
        est.createdAt &&
          (extractYearMonth(est.createdAt) === periodFilter ||
            matchesPeriodFilter(est.createdAt, periodFilter))
      );
    });
  }, [accessibleEstimates, customerQuery, periodFilter]);

  const previewRows = useMemo(() => {
    return buildEndCustomerReportRows(matchingEstimates.slice(0, 12), {}, rowMode).slice(0, 6);
  }, [matchingEstimates, rowMode]);

  if (!isOpen) return null;

  const handleDownload = async () => {
    if (matchingEstimates.length === 0) {
      setErrorMsg('No se encontraron cotizaciones para el filtro seleccionado.');
      return;
    }
    setIsExporting(true);
    setErrorMsg(null);
    try {
      setProgressText('Preparando detalle de productos cotizados...');
      const hydratedMap = await hydrateEstimatesForEndCustomerReport(
        matchingEstimates,
        (done, total) => {
          if (total > 0) {
            setProgressText(`Cargando detalle de cotizaciones (${done}/${total})...`);
          }
        }
      );
      setProgressText('Generando archivo Excel (.xlsx)...');
      const rows = buildEndCustomerReportRows(matchingEstimates, hydratedMap, rowMode);
      const res = await downloadEndCustomerReportExcel(rows, customerQuery);
      if (res.cancelled) {
        setProgressText(null);
        return;
      }
      onExportSuccess?.(
        `Informe descargado: ${res.filename} (${matchingEstimates.length} cotización(es), ${rows.length} fila(s)).`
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

  return (
    <div className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div
        {...dialogProps}
        className="w-full max-w-2xl bg-slate-900 border border-emerald-500/40 rounded-3xl shadow-2xl overflow-hidden text-slate-100"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-sm font-black text-white">
                Informe por Cliente Final (.xlsx)
              </h3>
              <p className="text-[11px] text-slate-400">
                Exporta únicamente: Cliente Final • Lo que Cotizó • Cuándo se Cotizó
              </p>
            </div>
          </div>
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

        <div className="p-6 space-y-4 text-xs">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Customer Search + Period */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="end-customer-report-query"
                className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
              >
                Cliente Final (ej. Codelco)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={inputRef}
                  id="end-customer-report-query"
                  type="text"
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Escribe el Cliente Final (vacío = todos)..."
                  disabled={isExporting}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl pl-9 pr-8 py-2 text-xs text-white focus:outline-none"
                />
                {customerQuery && (
                  <button
                    type="button"
                    onClick={() => setCustomerQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Limpiar cliente final"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="end-customer-report-period"
                className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
              >
                Periodo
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
                  {availableMonths.map((m) => (
                    <option key={m} value={m} className="bg-slate-900">
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Quick End Customer Chips */}
          {suggestedCustomers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1.5">
                <Building2 className="w-3 h-3 text-emerald-400" />
                <span>Clientes Finales frecuentes:</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestedCustomers.map((c) => {
                  const isActive =
                    normalizeTextForSearch(customerQuery) === normalizeTextForSearch(c.label);
                  return (
                    <button
                      key={c.label}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setCustomerQuery(c.label)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-emerald-500/50 hover:text-white'
                      }`}
                    >
                      {c.label} <span className="text-slate-400">({c.count})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Row Mode */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-2xl px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-slate-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                <strong className="text-white">{matchingEstimates.length}</strong> cotización(es) coinciden
                {customerQuery.trim() ? ` con "${customerQuery.trim()}"` : ' en total'}
              </span>
            </div>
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
                1 fila por ítem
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

          {/* Mini 3-column preview */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/80 overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-900/90 border-b border-slate-800 text-[10px] font-bold uppercase text-slate-400 flex items-center justify-between">
              <span>Vista previa (3 columnas exactas)</span>
              <span>Sin precios, márgenes ni datos internos</span>
            </div>
            {previewRows.length === 0 ? (
              <div className="p-4 text-center text-slate-500 text-xs">
                Sin coincidencias para este filtro.
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto custom-scrollbar">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-900/60 text-slate-400 border-b border-slate-800">
                      <th className="px-3 py-1.5 font-bold">Cliente Final</th>
                      <th className="px-3 py-1.5 font-bold">Lo que Cotizó</th>
                      <th className="px-3 py-1.5 font-bold text-center whitespace-nowrap">Cuándo se Cotizó</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {previewRows.map((row, idx) => (
                      <tr key={idx} className="text-slate-200">
                        <td className="px-3 py-1.5 font-semibold whitespace-nowrap">{row.clientFinal}</td>
                        <td className="px-3 py-1.5 text-slate-300 max-w-xs truncate" title={row.quotedWhat}>
                          {row.quotedWhat.replace(/\n/g, ' · ')}
                        </td>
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

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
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
              disabled={isExporting || matchingEstimates.length === 0}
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
    </div>
  );
};
