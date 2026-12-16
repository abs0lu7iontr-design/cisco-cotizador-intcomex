// ============================================================================
// CISCO AUTOMATED v2.1 - QUICK CALCULATOR SIMULATOR
// ============================================================================

import React, { useState, useEffect } from 'react';
import { QuoteParameters } from '../core/types';
import { calculateLineItemCosts, formatLeadTime, PURE_LICENSING_MAX_LEAD_TIME_LABEL, safeParseFloat } from '../core/calculations';
import { Calculator, RotateCcw, Sparkles } from 'lucide-react';
import { useUiExperience } from '../core/themeEngine';

export interface QuickCalculatorPrefillItem {
  partNumber: string;
  qty: number;
  netPrice: number;
  description: string;
}

interface QuickCalculatorProps {
  params: QuoteParameters;
  initialItem?: QuickCalculatorPrefillItem | null;
}

function parseQuickNumber(raw: string, fallback: number): number {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return fallback;
  const parsed = safeParseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const QuickCalculator: React.FC<QuickCalculatorProps> = ({ params, initialItem }) => {
  const { isAesthetic } = useUiExperience();
  const [partNumber, setPartNumber] = useState(initialItem?.partNumber || 'MR46-HW');
  const [description, setDescription] = useState(
    initialItem?.description || 'Cisco Meraki MR46 Cloud Managed AP'
  );
  const [netPriceStr, setNetPriceStr] = useState<string>(String(initialItem?.netPrice ?? 1250.0));
  const [qtyStr, setQtyStr] = useState<string>(String(initialItem?.qty ?? 2));
  const [leadDaysStr, setLeadDaysStr] = useState<string>('35');

  const [margenStr, setMargenStr] = useState<string>(String(params.margenPct));
  const [internacionStr, setInternacionStr] = useState<string>(String(params.internacionPct));
  const [arancelStr, setArancelStr] = useState<string>(String(params.arancelPct));
  const [ruleMode, setRuleMode] = useState<'auto' | 'equipo' | 'intangible' | 'arancel'>('auto');

  useEffect(() => {
    setMargenStr(String(params.margenPct));
    setInternacionStr(String(params.internacionPct));
    setArancelStr(String(params.arancelPct));
  }, [params.margenPct, params.internacionPct, params.arancelPct]);

  useEffect(() => {
    if (!initialItem) return;
    if (initialItem.partNumber) setPartNumber(initialItem.partNumber);
    if (initialItem.description !== undefined) setDescription(initialItem.description);
    if (typeof initialItem.netPrice === 'number' && !Number.isNaN(initialItem.netPrice)) {
      setNetPriceStr(String(initialItem.netPrice));
    }
    if (typeof initialItem.qty === 'number' && initialItem.qty > 0) {
      setQtyStr(String(initialItem.qty));
    }
    setRuleMode('auto');
  }, [initialItem]);

  const netPrice = Math.max(0, parseQuickNumber(netPriceStr, 0));
  const qty = Math.max(1, Math.round(parseQuickNumber(qtyStr, 1)));
  const leadDays = Math.max(0, Math.round(parseQuickNumber(leadDaysStr, 0)));

  const rawMargen = parseQuickNumber(margenStr, params.margenPct);
  const simMargenPct = Math.min(99, Math.max(0, rawMargen));
  const simInternacionPct = Math.min(100, Math.max(0, parseQuickNumber(internacionStr, params.internacionPct)));
  const simArancelPct = Math.min(100, Math.max(0, parseQuickNumber(arancelStr, params.arancelPct)));

  const simParams: QuoteParameters = {
    ...params,
    margenPct: simMargenPct,
    internacionPct: simInternacionPct,
    arancelPct: simArancelPct,
  };

  const activeRule: 'equipo' | 'intangible' | 'arancel' | undefined = ruleMode === 'auto' ? undefined : ruleMode;
  const calculated = calculateLineItemCosts(
    netPrice,
    qty,
    partNumber.trim(),
    description.trim(),
    simParams,
    activeRule,
    '1.0'
  );
  const leadTimeFormatted =
    calculated.isIntangible && leadDays > 2
      ? PURE_LICENSING_MAX_LEAD_TIME_LABEL
      : formatLeadTime(leadDays) || 'Stock / En Blanco (≤ 2 días)';

  const formatCurrency = (val: number) => {
    return (
      '$' +
      val.toLocaleString('es-CL', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  };

  const handleResetToGlobalParams = () => {
    setMargenStr(String(params.margenPct));
    setInternacionStr(String(params.internacionPct));
    setArancelStr(String(params.arancelPct));
    setRuleMode('auto');
  };

  const isCustomParamsActive =
    simMargenPct !== params.margenPct ||
    simInternacionPct !== params.internacionPct ||
    simArancelPct !== params.arancelPct ||
    ruleMode !== 'auto';

  return (
    <div
      className={
        isAesthetic
          ? 'aesthetic-card rounded-2xl p-6 shadow-2xl space-y-6 text-slate-200 border backdrop-blur-md transition-all duration-300'
          : 'bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6 text-slate-200'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-indigo-950 text-indigo-400 rounded-xl border border-indigo-500/30">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Calculadora Rápida Unitaria &bull; Simulador CCW
            </h3>
            <p className="text-xs text-slate-400">
              Prueba al instante las reglas de internación, aranceles, márgenes y semanas a pedido
            </p>
          </div>
        </div>

        {isCustomParamsActive && (
          <button
            type="button"
            onClick={handleResetToGlobalParams}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-indigo-300 transition-colors cursor-pointer"
            title="Restaurar parámetros globales de Parámetros CCW"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Usar Parámetros CCW</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Input Parameters */}
        <div className="space-y-4 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
          <h4 className="text-xs font-bold uppercase text-slate-400 tracking-wider">
            1. Datos de Entrada del Ítem
          </h4>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1">Part Number (SKU)</label>
            <input
              type="text"
              value={partNumber}
              onChange={(e) => setPartNumber(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              placeholder="ej. C9200L-24P-4G-E, C9200L-DNA-E-24-3Y, PWR-C1-1100WAC="
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[
                { label: 'Switch HW', sku: 'C9200L-24P-4G-E', desc: 'Catalyst 9200L 24-port PoE+', net: '2150' },
                { label: 'Licencia DNA', sku: 'C9200L-DNA-E-24-3Y', desc: 'Cisco DNA Essentials 3Y', net: '446.73' },
                { label: 'SmartNet', sku: 'CON-SNT-C9200L2P', desc: 'SNTC-8X5XNBD Catalyst 9200L', net: '195' },
                { label: 'Arancel =', sku: 'PWR-C1-1100WAC=', desc: 'Power Supply Spare', net: '420' },
              ].map((preset) => (
                <button
                  key={preset.sku}
                  type="button"
                  onClick={() => {
                    setPartNumber(preset.sku);
                    setDescription(preset.desc);
                    setNetPriceStr(preset.net);
                    setRuleMode('auto');
                  }}
                  className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[10px] font-semibold text-slate-300 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1">Descripción</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              placeholder="ej. Catalyst 9200L 24-port PoE+"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1">Net Cisco ($)</label>
              <input
                type="text"
                inputMode="decimal"
                value={netPriceStr}
                onChange={(e) => setNetPriceStr(e.target.value)}
                onBlur={() => setNetPriceStr(String(netPrice))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1">Cantidad</label>
              <input
                type="text"
                inputMode="numeric"
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                onBlur={() => setQtyStr(String(qty))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1">Días Lead Time</label>
              <input
                type="text"
                inputMode="numeric"
                value={leadDaysStr}
                onChange={(e) => setLeadDaysStr(e.target.value)}
                onBlur={() => setLeadDaysStr(String(leadDays))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Parámetros Editables del Simulador */}
          <div className="pt-3 border-t border-slate-800/90 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Regla de Clasificación
              </span>
              <span className="text-[10px] text-slate-500">
                {ruleMode === 'auto' ? 'Detección automática por SKU' : 'Override manual activo'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'equipo', label: 'Equipo' },
                  { id: 'intangible', label: 'Intangible' },
                  { id: 'arancel', label: "Arancel '='" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRuleMode(opt.id)}
                  className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                    ruleMode === opt.id
                      ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                      : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-amber-300/90 mb-1">Internación (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={internacionStr}
                  onChange={(e) => setInternacionStr(e.target.value)}
                  onBlur={() => setInternacionStr(String(simInternacionPct))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-purple-300/90 mb-1">Arancel (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={arancelStr}
                  onChange={(e) => setArancelStr(e.target.value)}
                  onBlur={() => setArancelStr(String(simArancelPct))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono text-purple-300 focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-300/90 mb-1">Margen (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={margenStr}
                  onChange={(e) => setMargenStr(e.target.value)}
                  onBlur={() => setMargenStr(String(simMargenPct))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono text-emerald-300 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Live Calculation Output */}
        <div className="space-y-4 bg-slate-950/80 p-5 rounded-xl border border-slate-800 flex flex-col justify-between">
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase text-slate-400 tracking-wider flex items-center justify-between">
              <span>2. Desglose Financiero Intcomex</span>
              <span className="text-[10px] font-bold text-emerald-400">En Tiempo Real</span>
            </h4>

            {/* Clasificación */}
            <div className="flex items-center space-x-2 text-xs">
              <span className="text-slate-500">Clasificación {ruleMode === 'auto' ? 'Automática' : 'Manual'}:</span>
              {calculated.isIntangible ? (
                <span className="px-2 py-0.5 rounded-md bg-amber-950 text-amber-300 border border-amber-600/40 text-[10px] font-bold">
                  INTANGIBLE (0% Internación)
                </span>
              ) : calculated.llevaArancel ? (
                <span className="px-2 py-0.5 rounded-md bg-purple-950 text-purple-300 border border-purple-600/40 text-[10px] font-bold">
                  ARANCEL '=' (+{simArancelPct}%)
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-md bg-indigo-950 text-indigo-300 border border-indigo-600/40 text-[10px] font-bold">
                  EQUIPO ESTÁNDAR (+{simInternacionPct}% Intern.)
                </span>
              )}
            </div>

            {/* Lead Time */}
            <div className="flex items-center space-x-2 text-xs">
              <span className="text-slate-500">Lead Time Resultante:</span>
              <span className="font-mono font-bold text-indigo-300">{leadTimeFormatted}</span>
            </div>

            {/* Cost Breakdown Lines */}
            <div className="space-y-1.5 pt-2 border-t border-slate-800 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Costo Base Cisco:</span>
                <span className="font-mono text-slate-200">{formatCurrency(netPrice)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Internación ({simInternacionPct}%):</span>
                <span className="font-mono text-amber-400">+{formatCurrency(calculated.costoInternacion)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Arancel ({simArancelPct}%):</span>
                <span className="font-mono text-purple-400">+{formatCurrency(calculated.costoArancel)}</span>
              </div>
              <div className="flex justify-between font-bold pt-1 border-t border-slate-800/80">
                <span className="text-slate-300">Costo Total Unitario:</span>
                <span className="font-mono text-white">{formatCurrency(calculated.costoTotalUnitario)}</span>
              </div>
            </div>
          </div>

          {/* Interactive Profit Gauge (Siempre visible para poder mover margen con facilidad) */}
          <div className="p-3.5 rounded-xl bg-slate-950/90 border border-indigo-500/30 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                {isAesthetic && <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
                <span>Tacómetro de Margen Intcomex</span>
              </span>
              <span className={`font-mono font-extrabold ${simMargenPct < 4 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {simMargenPct}% Margen
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={35}
              step={0.1}
              value={Math.min(35, simMargenPct)}
              onChange={(e) => setMargenStr(e.target.value)}
              aria-label="Simular margen de ganancia Intcomex"
              className="w-full accent-emerald-400 cursor-pointer h-2 bg-slate-900 rounded-lg"
            />
            <div className="w-full bg-slate-900 rounded-full h-2 p-0.5 border border-slate-800 overflow-hidden relative">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 shadow-lg shadow-emerald-500/40 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(4, (simMargenPct / 20) * 100))}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-1 text-[10px]">
              {[3, 5, 7, 10, 15].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setMargenStr(String(pct))}
                  className={`flex-1 py-1 rounded-md font-mono font-bold border transition-colors cursor-pointer ${
                    simMargenPct === pct
                      ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          {/* Final Price Block */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-indigo-950/80 to-slate-900 border border-indigo-500/40 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 block">
                Precio Venta Unitario ({simMargenPct}% Margen)
              </span>
              <span className="text-xl font-black font-mono text-emerald-400">
                {formatCurrency(calculated.precioVentaUnitario)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Total Extendido ({qty} uds)
              </span>
              <span className="text-xl font-black font-mono text-white">
                {formatCurrency(calculated.precioVentaExtendido)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
