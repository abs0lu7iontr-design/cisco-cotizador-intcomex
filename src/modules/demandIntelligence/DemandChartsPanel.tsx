// ============================================================================
// CISCO AUTOMATED - DEMAND INTELLIGENCE ECHARTS PANEL (LAZY CHUNK)
// Reuses Apache ECharts 6 (tree-shaken CanvasRenderer) for:
// 1. Tendencia Mensual: Cotizado Acotado vs Excedente Inflado vs Venta Real SO
// 2. Matriz de Cuadrantes (Scatter): Diversidad N_eff vs Hit Rate % (clic -> SKU)
// 3. Auditoría de Inflación Top 10: Base Recurrente vs Excedente Recortado
// ============================================================================

import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { RotateCcw, TrendingUp, Crosshair, ShieldAlert } from 'lucide-react';
import type {
  DemandIntelligenceSummary,
  DemandQuadrant,
  SkuDemandItem,
} from './demandTypes';

echarts.use([
  BarChart,
  LineChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CanvasRenderer,
]);

export interface DemandChartsPanelProps {
  summary: DemandIntelligenceSummary;
  selectedSku: string | null;
  onSelectSku: (partNumber: string | null) => void;
}

const QUADRANT_META: Record<DemandQuadrant, { label: string; color: string; bg: string; desc: string }> = {
  HIGH_CONV_STOCK: {
    label: 'Stock Crítico E1',
    color: '#10b981',
    bg: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
    desc: 'Alta recurrencia y cierre real',
  },
  HIGH_QUOTE_LOW_WIN: {
    label: 'Alta Cotiz. / Baja Venta',
    color: '#6366f1',
    bg: 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300',
    desc: 'Revisar precio o lead time',
  },
  DIRECT_RECURRING_SALE: {
    label: 'Venta Directa Recurrente',
    color: '#06b6d4',
    bg: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300',
    desc: 'SOs directas sin Estimate previo',
  },
  MEGA_OUTLIER: {
    label: 'Mega-Proyecto Aislado',
    color: '#f59e0b',
    bg: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
    desc: 'Concentrado en 1–2 deals (DSA)',
  },
  LOW_VOLUME: {
    label: 'Bajo Volumen',
    color: '#64748b',
    bg: 'bg-slate-800/80 border-slate-700 text-slate-400',
    desc: 'Seguimiento bajo pedido',
  },
};

function useDemandEChart(
  option: echarts.EChartsCoreOption,
  onClick?: (params: any) => void
) {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const handleChartClick = useEffectEvent((params: any) => {
    onClick?.(params);
  });

  useEffect(() => {
    if (!containerEl) return;
    const instance = echarts.init(containerEl, undefined, { renderer: 'canvas' });
    chartRef.current = instance;

    instance.on('click', (params) => {
      handleChartClick(params);
    });

    let resizeRafId: number | null = null;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
            resizeRafId = requestAnimationFrame(() => {
              resizeRafId = null;
              instance.resize();
            });
          })
        : null;
    ro?.observe(containerEl);

    return () => {
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      ro?.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, [containerEl]);

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true });
  }, [option, containerEl]);

  return setContainerEl;
}

export const DemandChartsPanel: React.FC<DemandChartsPanelProps> = ({
  summary,
  selectedSku,
  onSelectSku,
}) => {
  const isNarrow = useIsMobile(640);
  const activeItem: SkuDemandItem | null = useMemo(() => {
    if (!selectedSku) return null;
    return summary.topHardwareItems.find((i) => i.partNumber === selectedSku) || null;
  }, [summary.topHardwareItems, selectedSku]);

  // 1. Monthly Trend (Global Hardware or Selected SKU)
  const monthlyPoints = useMemo(() => {
    if (activeItem?.monthlySeries && activeItem.monthlySeries.length > 0) {
      return activeItem.monthlySeries;
    }
    return summary.monthlyTrend || [];
  }, [activeItem, summary.monthlyTrend]);

  const trendOption = useMemo<echarts.EChartsCoreOption>(() => {
    const months = monthlyPoints.map((p) => p.month);
    const quotedWinsor = monthlyPoints.map((p) => p.quotedWinsorized);
    const quotedInflated = monthlyPoints.map((p) => Math.max(0, p.quotedRaw - p.quotedWinsorized));
    const soldWinsor = monthlyPoints.map((p) => p.soldWinsorized);

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        textStyle: { color: '#f1f5f9', fontSize: 12 },
      },
      legend: {
        type: 'scroll',
        top: 0,
        textStyle: { color: '#94a3b8', fontSize: 11 },
      },
      grid: { left: 42, right: 16, top: 38, bottom: 28 },
      xAxis: {
        type: 'category',
        data: months,
        axisLabel: { color: '#94a3b8', fontSize: 10 },
        axisLine: { lineStyle: { color: '#334155' } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: '#94a3b8', fontSize: 10 },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      series: [
        {
          name: 'Cotizado Acotado',
          type: 'bar',
          stack: 'cotizado',
          data: quotedWinsor,
          itemStyle: { color: '#6366f1', borderRadius: [0, 0, 0, 0] },
          barMaxWidth: 28,
        },
        {
          name: 'Excedente Recortado (Mega-deals)',
          type: 'bar',
          stack: 'cotizado',
          data: quotedInflated,
          itemStyle: { color: 'rgba(245, 158, 11, 0.55)', borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 28,
        },
        {
          name: 'Venta Real Acotada (SO)',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: soldWinsor,
          itemStyle: { color: '#10b981' },
          lineStyle: { width: 2.5, color: '#10b981' },
        },
      ],
    };
  }, [monthlyPoints]);

  const trendRef = useDemandEChart(trendOption);

  // 2. Quadrant Scatter (N_eff Diversity vs Hit Rate %, bubble = median USD/order)
  const scatterOption = useMemo<echarts.EChartsCoreOption>(() => {
    const candidates = summary.topHardwareItems.slice(0, 80);
    const byQuadrant = new Map<DemandQuadrant, any[]>();
    (['HIGH_CONV_STOCK', 'HIGH_QUOTE_LOW_WIN', 'DIRECT_RECURRING_SALE', 'MEGA_OUTLIER', 'LOW_VOLUME'] as DemandQuadrant[]).forEach(
      (q) => byQuadrant.set(q, [])
    );

    for (const item of candidates) {
      const q = item.quadrant || 'LOW_VOLUME';
      const effN = item.effectiveOrders ?? item.ordersCount;
      const medianUsd = item.medianUnitPriceUsd ?? item.avgUnitPriceUsd ?? 500;
      const size = Math.max(9, Math.min(34, Math.sqrt(Math.max(100, medianUsd)) * 0.45));
      byQuadrant.get(q)?.push({
        name: item.partNumber,
        value: [Number(effN.toFixed(2)), item.conversionRatePct, medianUsd, item.distinctPartners ?? 0, item.totalDemandUnits],
        symbolSize: size,
        itemStyle: {
          color: QUADRANT_META[q].color,
          opacity: selectedSku === item.partNumber ? 1 : 0.78,
          borderColor: selectedSku === item.partNumber ? '#ffffff' : 'rgba(15,23,42,0.8)',
          borderWidth: selectedSku === item.partNumber ? 2 : 1,
        },
      });
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        textStyle: { color: '#f1f5f9', fontSize: 11 },
        formatter: (params: any) => {
          const d = params?.data?.value || [];
          const pn = String(params?.data?.name || '').replace(/[<>&]/g, '');
          return `<b>${pn}</b><br/>N_eff (Diversidad): <b>${d[0]}</b><br/>Hit Rate Acotado: <b>${d[1]}%</b><br/>Partners: <b>${d[3]}</b><br/>Total Bruto: <b>${d[4]} u.</b><br/>Mediana Unit: <b>$${Number(d[2] || 0).toLocaleString('en-US')}</b>`;
        },
      },
      legend: {
        type: 'scroll',
        top: 0,
        textStyle: { color: '#94a3b8', fontSize: 10 },
      },
      grid: { left: 48, right: 20, top: 42, bottom: 38 },
      xAxis: {
        type: 'value',
        name: 'Diversidad N_eff (1/HHI)',
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: { color: '#94a3b8', fontSize: 10 },
        axisLabel: { color: '#94a3b8', fontSize: 10 },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      yAxis: {
        type: 'value',
        name: 'Hit Rate %',
        min: 0,
        max: 100,
        nameTextStyle: { color: '#94a3b8', fontSize: 10 },
        axisLabel: { color: '#94a3b8', fontSize: 10, formatter: '{value}%' },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      series: (['HIGH_CONV_STOCK', 'HIGH_QUOTE_LOW_WIN', 'DIRECT_RECURRING_SALE', 'MEGA_OUTLIER', 'LOW_VOLUME'] as DemandQuadrant[]).map(
        (q) => ({
          name: QUADRANT_META[q].label,
          type: 'scatter',
          data: byQuadrant.get(q) || [],
          itemStyle: { color: QUADRANT_META[q].color },
        })
      ),
    };
  }, [summary.topHardwareItems, selectedSku]);

  const scatterRef = useDemandEChart(scatterOption, (params) => {
    const pn = params?.data?.name;
    if (typeof pn === 'string' && pn) {
      onSelectSku(pn === selectedSku ? null : pn);
    }
  });

  // 3. Inflation Audit Top 10 (Base Recurrente Acotada vs Excedente Recortado)
  const inflationRows = useMemo(
    () => (summary.inflationSummaryTop || []).slice(0, 10).reverse(),
    [summary.inflationSummaryTop]
  );

  const inflationOption = useMemo<echarts.EChartsCoreOption>(() => {
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        textStyle: { color: '#f1f5f9', fontSize: 11 },
      },
      legend: {
        type: 'scroll',
        top: 0,
        textStyle: { color: '#94a3b8', fontSize: 11 },
      },
      grid: { left: isNarrow ? 76 : 112, right: 16, top: 34, bottom: 24 },
      xAxis: {
        type: 'value',
        axisLabel: { color: '#94a3b8', fontSize: 10 },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      yAxis: {
        type: 'category',
        data: inflationRows.map((r) => r.partNumber),
        axisLabel: { color: '#cbd5e1', fontSize: 10, fontFamily: 'monospace' },
        axisLine: { lineStyle: { color: '#334155' } },
      },
      series: [
        {
          name: 'Base Acotada (Recurrente)',
          type: 'bar',
          stack: 'total',
          data: inflationRows.map((r) => r.winsorizedTotal),
          itemStyle: { color: '#10b981' },
          barMaxWidth: 18,
        },
        {
          name: 'Excedente Recortado',
          type: 'bar',
          stack: 'total',
          data: inflationRows.map((r) => r.inflatedTotal),
          itemStyle: { color: '#f59e0b', borderRadius: [0, 4, 4, 0] },
          barMaxWidth: 18,
        },
      ],
    };
  }, [inflationRows, isNarrow]);

  const inflationRef = useDemandEChart(inflationOption, (params) => {
    const pn = params?.name;
    if (typeof pn === 'string' && pn) {
      onSelectSku(pn === selectedSku ? null : pn);
    }
  });

  const qCounts = summary.quadrantCounts;

  return (
    <div className="space-y-5">
      {/* Quadrant KPI Pills */}
      {qCounts && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          {(['HIGH_CONV_STOCK', 'HIGH_QUOTE_LOW_WIN', 'DIRECT_RECURRING_SALE', 'MEGA_OUTLIER', 'LOW_VOLUME'] as DemandQuadrant[]).map((q) => (
            <div key={q} className={`rounded-2xl border p-3 last:col-span-2 lg:last:col-span-1 ${QUADRANT_META[q].bg}`}>
              <div className="text-[10px] font-black uppercase tracking-wider">{QUADRANT_META[q].label}</div>
              <div className="text-xl font-mono font-black text-white mt-0.5">{qCounts[q] || 0}</div>
              <div className="text-[10px] opacity-80 mt-0.5">{QUADRANT_META[q].desc}</div>
            </div>
          ))}
        </div>
      )}

      {/* Main Monthly Trend Chart */}
      <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <div>
              <h4 className="text-sm font-black text-white">
                {activeItem
                  ? `Tendencia Mensual: ${activeItem.partNumber}`
                  : 'Tendencia Mensual Global (Hardware Principal)'}
              </h4>
              <p className="text-[11px] text-slate-400">
                Demanda cotizada acotada vs excedente recortado de mega-deals vs ventas reales confirmadas (SO).
              </p>
            </div>
          </div>
          {activeItem && (
            <button
              type="button"
              onClick={() => onSelectSku(null)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Ver Total Global</span>
            </button>
          )}
        </div>
        {monthlyPoints.length === 0 ? (
          <div className="h-60 flex items-center justify-center text-xs text-slate-500">
            No hay suficientes registros con fecha válida para graficar la tendencia mensual.
          </div>
        ) : (
          <div ref={trendRef} className="w-full h-64" />
        )}
      </div>

      {/* Quadrant Scatter + Inflation Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <Crosshair className="w-4 h-4 text-indigo-400" />
            <div>
              <h4 className="text-sm font-black text-white">Matriz de Cuadrantes (N_eff vs Hit Rate)</h4>
              <p className="text-[11px] text-slate-400">
                Haz clic en una burbuja para ver la tendencia mensual del equipo.
              </p>
            </div>
          </div>
          <div ref={scatterRef} className="w-full h-72" />
        </div>

        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <div>
              <h4 className="text-sm font-black text-white">Auditoría de Inflación (Top 10 Recortados)</h4>
              <p className="text-[11px] text-slate-400">
                Unidades de mega-cotizaciones/proyectos recortadas por la winsorización por familia.
              </p>
            </div>
          </div>
          {inflationRows.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-500">
              No se detectaron mega-cotizaciones inflando el volumen en la ventana seleccionada.
            </div>
          ) : (
            <div ref={inflationRef} className="w-full h-72" />
          )}
        </div>
      </div>
    </div>
  );
};

export default DemandChartsPanel;
