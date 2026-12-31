// ============================================================================
// CISCO AUTOMATED v2.1 - MODERN SAAS EXCEL SHEET PREVIEW WITH 3-RULE CONTEXT MENU
// ============================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ProcessedEstimateResult, QuoteParameters, EstimateLineItem, OverrideRuleType } from '../core/types';
import {
  isMainLineItem,
  CurrencyCode,
  CurrencyConversionRates,
  convertUsdToCurrency,
  convertQuoteLineTotal,
  convertQuoteTotal,
  formatCurrencyAmount,
} from '../core/calculations';
import {
  getSavedFrontendCurrency,
  getCachedDailyOfficialRates,
  getDefaultOfficialRatesSnapshot,
  snapshotToConversionRates,
  subscribeFrontendCurrencyChange,
} from '../core/chileanExchangeRateService';
import { useToast } from '../context/ToastContext';
import {
  Eye,
  CheckCircle,
  Sparkles,
  Cpu,
  Zap,
  Tag,
  Package,
  Save,
  Check,
} from 'lucide-react';
import { INTCOMEX_LOGO_DATA_URI } from '../core/brandingLogos';
import { APP_DISPLAY_NAME, getFormattedAppVersion } from '../core/appVersion';
import { useIsClientMode } from '../core/stores/quoterActiveStore';
import { useVirtualList } from '../hooks/useVirtualList';
import { registerVirtualTable } from '../core/telemetry/performanceTelemetry';

interface ExcelSheetPreviewProps {
  data?: ProcessedEstimateResult | null;
  params?: QuoteParameters;
  onSetRowRule?: (rowIdx: number, rule: OverrideRuleType, sku?: string) => void;
  onToggleRowRule?: (rowIdx: number) => void;
  onToggleIntangible?: (rowIdx: number) => void;
}

interface ContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  item: EstimateLineItem | null;
}

export const ExcelSheetPreview: React.FC<ExcelSheetPreviewProps> = ({
  data,
  params = { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 },
  onSetRowRule,
  onToggleRowRule,
  onToggleIntangible,
}) => {
  const [showRecalculated, setShowRecalculated] = useState<boolean>(true);
  const isClientMode = useIsClientMode();
  const effectiveShowRecalculated = Boolean(data?.preserveSavedPrices || isClientMode || showRecalculated);
  const { showToast } = useToast();
  const [currency, setCurrency] = useState<CurrencyCode>(() => getSavedFrontendCurrency());
  const [rates, setRates] = useState<CurrencyConversionRates>(() =>
    snapshotToConversionRates(getCachedDailyOfficialRates(false) || getDefaultOfficialRatesSnapshot())
  );

  useEffect(() => {
    const syncCurrencyState = () => {
      setCurrency(getSavedFrontendCurrency());
      const snap = getCachedDailyOfficialRates(false) || getDefaultOfficialRatesSnapshot();
      setRates(snapshotToConversionRates(snap));
    };
    const timer = setTimeout(syncCurrencyState, 0);
    const unsubscribe = subscribeFrontendCurrencyChange(syncCurrencyState);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    isOpen: false,
    x: 0,
    y: 0,
    item: null,
  });

  const previewScrollRef = useRef<HTMLDivElement>(null);
  const {
    virtualItems,
    totalHeight,
    paddingTop,
    paddingBottom,
    isVirtualActive,
  } = useVirtualList({
    itemsCount: data?.items?.length || 0,
    estimateSize: 52,
    parentRef: previewScrollRef,
    minItemsToActivate: 45,
  });

  useEffect(() => {
    registerVirtualTable('excel_sheet_preview', isVirtualActive);
    return () => registerVirtualTable('excel_sheet_preview', false);
  }, [isVirtualActive]);

  const renderedPreviewItems = useMemo(() => {
    const items = data?.items || [];
    if (!isVirtualActive) {
      return items.map((item, idx) => ({ item, idx }));
    }
    return virtualItems
      .map((v) => ({ item: items[v.index], idx: v.index }))
      .filter((entry): entry is { item: EstimateLineItem; idx: number } => Boolean(entry.item));
  }, [data?.items, isVirtualActive, virtualItems]);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu({ isOpen: false, x: 0, y: 0, item: null });
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu({ isOpen: false, x: 0, y: 0, item: null });
      }
    };

    if (contextMenu.isOpen) {
      window.addEventListener('mousedown', handleClickOutside);
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu.isOpen]);

  if (!data) {
    return (
      <div className="p-12 text-center text-slate-500 text-xs">
        No hay cotización cargada para previsualizar.
      </div>
    );
  }

  const canEditRowRules = Boolean(
    !isClientMode &&
      !data?.preserveSavedPrices &&
      (onSetRowRule || onToggleRowRule || onToggleIntangible)
  );

  const handleRowContextMenu = (e: React.MouseEvent, item: EstimateLineItem) => {
    if (!canEditRowRules) return;
    e.preventDefault();
    e.stopPropagation();

    const menuWidth = 296;
    const menuHeight = 290;
    let posX = e.clientX;
    let posY = e.clientY;

    if (posX + menuWidth > window.innerWidth) {
      posX = window.innerWidth - menuWidth - 16;
    }
    if (posY + menuHeight > window.innerHeight) {
      posY = window.innerHeight - menuHeight - 16;
    }

    setContextMenu({
      isOpen: true,
      x: posX,
      y: posY,
      item,
    });
  };

  const handleSelectRule = (rule: OverrideRuleType) => {
    if (!contextMenu.item || !canEditRowRules) {
      setContextMenu({ isOpen: false, x: 0, y: 0, item: null });
      return;
    }

    const targetItem = contextMenu.item;
    if (onSetRowRule) {
      onSetRowRule(targetItem.rowIdx, rule, targetItem.partNumber);
    } else if (onToggleRowRule) {
      onToggleRowRule(targetItem.rowIdx);
    } else if (onToggleIntangible) {
      onToggleIntangible(targetItem.rowIdx);
    }

    const ruleLabel =
      rule === 'equipo'
        ? `Hardware (+${params.internacionPct}% Internación)`
        : rule === 'intangible'
        ? 'Intangible (0% Internación / 0% Arancel)'
        : rule === 'accesorio'
        ? `Accesorio (Regla Vigente: 0% con HW / ${params.arancelPct}% si está solo)`
        : `Arancel Forzado (+${params.internacionPct}% Int. + ${params.arancelPct}% Arancel)`;

    showToast(`SKU ${targetItem.partNumber} → ${ruleLabel} (Guardado en memoria)`, 'info', 3000);

    setContextMenu({ isOpen: false, x: 0, y: 0, item: null });
  };

  const formatCurrency = (amount?: number) => {
    if (amount === undefined || amount === null || isNaN(amount)) return '$0.00';
    if (currency === 'USD') {
      return (
        '$' +
        amount.toLocaleString('es-CL', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      );
    }
    const converted = convertUsdToCurrency(amount, currency, rates);
    return formatCurrencyAmount(converted, currency);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden relative">
      {/* Floating 3-State Context Menu */}
      {contextMenu.isOpen && contextMenu.item && (
        <div
          ref={menuRef}
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          className="fixed z-50 w-72 bg-slate-950/95 border border-indigo-500/50 rounded-2xl p-2 shadow-2xl backdrop-blur-xl space-y-1.5 animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Header */}
          <div className="px-3 py-2 border-b border-slate-800">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Clasificación de SKU
            </div>
            <div className="font-mono text-xs font-black text-indigo-300 truncate">
              {contextMenu.item.partNumber}
            </div>
            <div className="text-[10px] text-emerald-400 flex items-center gap-1 mt-0.5">
              <Save className="w-3 h-3" />
              <span>Se guarda en memoria automáticamente</span>
            </div>
          </div>

          {/* Option 1: Hardware / Equipo */}
          <button
            onClick={() => handleSelectRule('equipo')}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${
              !contextMenu.item.isIntangible && !contextMenu.item.llevaArancel && !contextMenu.item.arancelExemptedByHardware && contextMenu.item.appliedRule !== 'accesorio'
                ? 'bg-indigo-600 text-white shadow-md'
                : 'text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-indigo-400" />
              <div>
                <div className="font-bold">Hardware / Equipo</div>
                <div className="text-[10px] text-slate-400">+{params.internacionPct}% Internación</div>
              </div>
            </div>
            {!contextMenu.item.isIntangible && !contextMenu.item.llevaArancel && !contextMenu.item.arancelExemptedByHardware && contextMenu.item.appliedRule !== 'accesorio' && (
              <Check className="w-4 h-4 text-white" />
            )}
          </button>

          {/* Option 2: Intangible */}
          <button
            onClick={() => handleSelectRule('intangible')}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${
              contextMenu.item.isIntangible
                ? 'bg-amber-600 text-white shadow-md'
                : 'text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <div>
                <div className="font-bold">Intangible (Licencia / Soporte)</div>
                <div className="text-[10px] text-slate-400">0% Internación &bull; 0% Arancel</div>
              </div>
            </div>
            {contextMenu.item.isIntangible && <Check className="w-4 h-4 text-white" />}
          </button>

          {/* Option 3: Accesorio (Regla Vigente: 0% con Hardware / 6% solo o con licencias) */}
          <button
            onClick={() => handleSelectRule('accesorio')}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${
              contextMenu.item.appliedRule === 'accesorio' || contextMenu.item.arancelExemptedByHardware
                ? 'bg-cyan-600 text-white shadow-md'
                : 'text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-cyan-300" />
              <div>
                <div className="font-bold">Accesorio (Regla Vigente)</div>
                <div className="text-[10px] text-slate-400">
                  0% Arancel con HW &bull; {params.arancelPct}% si está solo
                </div>
              </div>
            </div>
            {(contextMenu.item.appliedRule === 'accesorio' || contextMenu.item.arancelExemptedByHardware) && (
              <Check className="w-4 h-4 text-white" />
            )}
          </button>

          {/* Option 4: Arancel Forzado */}
          <button
            onClick={() => handleSelectRule('arancel')}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${
              contextMenu.item.llevaArancel && contextMenu.item.appliedRule !== 'accesorio'
                ? 'bg-purple-600 text-white shadow-md'
                : 'text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-purple-400" />
              <div>
                <div className="font-bold">Arancel Forzado ({params.arancelPct}%)</div>
                <div className="text-[10px] text-slate-400">
                  +{params.internacionPct}% Int. + {params.arancelPct}% Arancel siempre
                </div>
              </div>
            </div>
            {contextMenu.item.llevaArancel && contextMenu.item.appliedRule !== 'accesorio' && (
              <Check className="w-4 h-4 text-white" />
            )}
          </button>
        </div>
      )}

      {/* Header Controls Bar */}
      <div className="p-4 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-2 rounded-xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/20">
            <Eye className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-white flex items-center space-x-2">
              <span>VISTA PREVIA - HOJA OFICIAL CISCO CCW</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Formato corporativo Intcomex con 7 columnas oficiales limpias
            </p>
          </div>
        </div>

        {/* Toggle Mode Button */}
        {data.preserveSavedPrices ? <span className="text-xs text-slate-300">Importes guardados</span> : !isClientMode ? (
          <div className="flex items-center space-x-2 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
            <button
              onClick={() => setShowRecalculated(true)}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer flex items-center space-x-1.5 ${
                showRecalculated
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Versión con Margen {params.margenPct}%</span>
            </button>
            <button
              onClick={() => setShowRecalculated(false)}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                !showRecalculated
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Cisco CCW Original</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 font-bold text-xs shadow-sm">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span>Propuesta Comercial Oficial (Precios PVP)</span>
          </div>
        )}
      </div>

      {/* Sheet Simulation Container */}
      <div className="p-6 space-y-6 max-w-6xl mx-auto">
        {/* Intcomex Header Metadata */}
        <div className="p-6 rounded-2xl bg-slate-950/70 border border-slate-800/80 shadow-inner flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center space-x-4">
            <div className="h-11 w-11 bg-slate-900 border border-slate-700/80 rounded-xl p-1 flex items-center justify-center shadow-md overflow-hidden shrink-0">
              <img
                src={INTCOMEX_LOGO_DATA_URI}
                alt="Intcomex Logo"
                className="w-full h-full object-contain rounded-lg"
              />
            </div>
            <div>
              <h2 className="text-base font-black text-white">Price Estimate</h2>
              <p className="text-xs text-slate-400 font-semibold">{data.headerInfo.companyName}</p>
            </div>
          </div>

          <div className="space-y-1 md:text-right font-mono text-xs">
            <div className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">Datos de Cotización</div>
            <div>
              <span className="text-slate-500">Estimate ID:</span>{' '}
              <strong className="text-indigo-400 text-sm">{data.headerInfo.estimateId}</strong>
            </div>
            <div>
              <span className="text-slate-500">Deal ID:</span>{' '}
              <strong className="text-slate-200">{data.headerInfo.dealId}</strong>
            </div>
            <div>
              <span className="text-slate-500">Fecha:</span>{' '}
              <span className="text-slate-300">{data.headerInfo.date}</span>
            </div>
          </div>
        </div>

        {/* Cisco Legal Header Notice */}
        <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-600/30 text-rose-300 text-[11px] font-semibold text-center">
          Price Estimate for planning and information purposes only and is not a binding offer from Cisco.
        </div>

        {/* Table */}
        <div
          ref={previewScrollRef}
          className={`overflow-x-auto border border-slate-800 rounded-2xl bg-slate-950/60 shadow-xl ${
            isVirtualActive ? 'max-h-[70vh] overflow-y-auto' : ''
          }`}
          data-virtualized={isVirtualActive ? 'true' : 'false'}
          data-total-height={Math.round(totalHeight)}
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className={isVirtualActive ? 'sticky top-0 z-10' : ''}>
              <tr className="bg-slate-950 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                <th className="p-3.5 text-center w-16">Line</th>
                <th className="p-3.5">Part Number</th>
                <th className="p-3.5">Description</th>
                <th className="p-3.5 text-center">Lead Time</th>
                <th className="p-3.5 text-center w-14">Qty</th>
                <th className="p-3.5 text-right">Unit Net Price</th>
                <th className="p-3.5 text-right font-bold text-emerald-400 bg-emerald-950/20">
                  Extended Net Price
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {isVirtualActive && paddingTop > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={7} style={{ height: `${paddingTop}px`, padding: 0, border: 0 }} />
                </tr>
              )}
              {renderedPreviewItems.map(({ item }) => {
                const unitPrice = effectiveShowRecalculated
                  ? item.precioVentaUnitario
                  : item.netCiscoUnit;
                const extPrice = effectiveShowRecalculated
                  ? item.precioVentaExtendido
                  : item.netCiscoUnit * item.qty;

                const isMain = isMainLineItem(item.lineNumber);

                if (item.isInfoRow) {
                  return (
                    <tr
                      key={item.rowIdx}
                      className="bg-slate-950/40 text-slate-400 italic hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="p-3 text-center font-mono text-[11px] text-slate-600"></td>
                      <td colSpan={6} className="p-3 font-mono text-xs text-slate-400 pl-4">
                        {item.description}
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr
                    key={item.rowIdx}
                    onContextMenu={(e) => handleRowContextMenu(e, item)}
                    title="Haz clic derecho para elegir: Hardware / Intangible / Accesorio (Regla Vigente) / Arancel Forzado"
                    className={`transition-colors cursor-pointer select-none ${
                      item.isIntangible
                        ? 'bg-amber-950/15 hover:bg-amber-950/30'
                        : item.llevaArancel
                        ? 'bg-purple-950/15 hover:bg-purple-950/30'
                        : item.arancelExemptedByHardware && !isClientMode
                        ? 'bg-cyan-950/20 hover:bg-cyan-950/35'
                        : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td
                      className={`p-3.5 text-center font-mono ${
                        isMain ? 'font-bold text-white' : 'font-normal text-slate-400'
                      }`}
                    >
                      {item.lineNumber}
                    </td>
                    <td className="p-3.5 font-mono">
                      <div className={`flex items-center space-x-2 ${isMain ? 'font-bold text-white' : 'font-normal text-slate-300 pl-4'}`}>
                        <span>{item.partNumber}</span>
                        {item.isIntangible && (
                          <span className="text-[9px] px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 font-bold border border-amber-600/40">
                            INTANGIBLE
                          </span>
                        )}
                        {item.llevaArancel && !isClientMode && (
                          <span className="text-[9px] px-2 py-0.5 rounded-full bg-purple-950 text-purple-300 font-bold border border-purple-600/40">
                            ARANCEL {Number(item.effectiveArancelPct ?? params.arancelPct ?? 6)}%
                          </span>
                        )}
                        {item.arancelExemptedByHardware && !item.llevaArancel && !item.isIntangible && !isClientMode && (
                          <span
                            className="text-[9px] px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 font-bold border border-cyan-400/50 shadow-[0_0_10px_rgba(34,211,238,0.18)]"
                            title={`Accesorio con Arancel 0% por presencia de Hardware en el Estimate (aplica Internación ${Number(item.effectiveInternacionPct ?? params.internacionPct ?? 7)}%)`}
                          >
                            ACCESORIO 0%
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`p-3.5 text-slate-300 max-w-sm truncate ${isMain ? '' : 'pl-4'}`}
                      title={item.description}
                    >
                      {item.description}
                    </td>
                    <td className="p-3.5 text-center whitespace-nowrap text-slate-300 font-mono text-[11px]">
                      {item.transformedLeadTime ? (
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-300 font-medium">
                          {item.transformedLeadTime}
                        </span>
                      ) : (
                        <span className="text-slate-600">&le; 2 días</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center font-mono font-bold text-white">{item.qty}</td>
                    <td className="p-3.5 text-right font-mono text-slate-200">
                      {formatCurrency(unitPrice)}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-emerald-400 bg-emerald-950/10">
                      {currency !== 'USD' && effectiveShowRecalculated
                        ? formatCurrencyAmount(convertQuoteLineTotal(item, currency, rates, data.preserveSavedPrices), currency)
                        : formatCurrency(extPrice)}
                    </td>
                  </tr>
                );
              })}
              {isVirtualActive && paddingBottom > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={7} style={{ height: `${paddingBottom}px`, padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-950 font-bold border-t-2 border-slate-800 text-sm">
                <td colSpan={5} className="p-4 text-right text-slate-400 uppercase text-xs tracking-wider">
                  Price Total ({currency}):
                </td>
                <td colSpan={2} className="p-4 text-right font-mono text-emerald-400 text-lg font-black">
                  {currency !== 'USD' && effectiveShowRecalculated
                    ? formatCurrencyAmount(convertQuoteTotal(data, currency, rates), currency)
                    : formatCurrency(effectiveShowRecalculated ? data.calculatedProductTotal : data.originalProductTotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Footer 14-Day Notice, Lead Time & Technical Validation Disclaimer */}
        <div className="pt-4 border-t border-slate-800 flex flex-col gap-2 text-xs text-slate-400">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center space-x-2 text-slate-300 text-[11px]">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span>
                <strong className="text-slate-200">Validez de la Oferta:</strong>{' '}
                <span className="italic text-slate-400">Esta cotización tiene una validez de </span>
                <strong className="text-rose-400 font-semibold not-italic">14 días corridos</strong>{' '}
                <span className="italic text-slate-400">a contar de su fecha de emisión.</span>
              </span>
            </div>
            <span className="font-mono text-[10.5px] text-slate-500">{APP_DISPLAY_NAME} {getFormattedAppVersion()}</span>
          </div>

          {/* Nota de lead time */}
          <div className="flex items-center space-x-2 text-slate-400 pl-3.5 border-l-2 border-indigo-500/40 text-[11px]">
            <span>
              <strong className="text-slate-300">Plazo de entrega:</strong>{' '}
              <span className="italic text-slate-400">El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden.</span>
            </span>
          </div>

          {/* Cláusula formal de Validación Técnica y Responsabilidad */}
          <div className="flex items-start space-x-2 text-slate-400 pl-3.5 border-l-2 border-amber-500/40 text-[10.5px] leading-relaxed">
            <span>
              <strong className="text-slate-300 font-semibold">Validación Técnica y Responsabilidad:</strong>{' '}
              <span className="italic text-slate-400/90">La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner.</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
