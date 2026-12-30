// ============================================================================
// CISCO AUTOMATED v2.37.0 - INTERACTIVE BI ANALYTICS CHARTS (APACHE ECHARTS)
// Tree-shaken ECharts 6 (CanvasRenderer) cargado bajo demanda (chunk vendor-echarts):
// 1. Evolución Mensual: Cotizado vs Costo Neto Cisco vs Margen % (click -> filtra mes)
// 2. Embudo Comercial & Win-Rate (Estimates -> Pipeline -> Forecast -> Ventas Cerradas)
// 3. Top Partners por Volumen Cotizado (click -> filtra partner en Dashboard)
// ============================================================================

import React, { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, FunnelChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { CloudEstimateRecord } from '../../modules/cloud';
import { extractYearMonth } from '../../utils/dateUtils';
import { formatPartnerName } from '../../utils/partnerDbUtils';
import { BarChart3, Filter, RotateCcw } from 'lucide-react';

echarts.use([
  BarChart,
  LineChart,
  FunnelChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  CanvasRenderer,
]);

export interface InteractiveBiChartsProps {
  estimates: CloudEstimateRecord[];
  allEstimates: CloudEstimateRecord[];
  selectedPartner: string;
  selectedMonth: string;
  onSelectMonth?: (ym: string) => void;
  onSelectPartner?: (partner: string) => void;
  onResetCrossFilters?: () => void;
  demandSoldUsd?: number;
  demandQuotedUsd?: number;
}

function useEChartInstance(
  option: echarts.EChartsCoreOption,
  onClick?: (params: any) => void
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const handleChartClick = useEffectEvent((params: any) => {
    onClick?.(params);
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const instance = echarts.init(el, undefined, { renderer: 'canvas' });
    chartRef.current = instance;

    instance.on('click', (params) => {
      handleChartClick(params);
    });

    let resizeRafId: number | null = null;
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
          resizeRafId = requestAnimationFrame(() => {
            resizeRafId = null;
            instance.resize();
          });
        })
      : null;
    ro?.observe(el);

    return () => {
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      ro?.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (chartRef.current) {
      chartRef.current.setOption(option, { notMerge: true });
    }
  }, [option]);

  return containerRef;
}

function resolveEstimateQuotedUsd(est: CloudEstimateRecord): number {
  const legacy = est as CloudEstimateRecord & { totalCalculatedUsd?: number };
  const candidates = [
    est.currentAmount,
    est.financialSummary?.totalCotizadoIntcomex,
    legacy.totalCalculatedUsd,
  ];
  for (const c of candidates) {
    const num = Number(c);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

function resolveEstimateNetUsd(est: CloudEstimateRecord): number {
  const legacy = est as CloudEstimateRecord & { totalOriginalUsd?: number };
  const candidates = [
    est.baselineV0Amount,
    est.financialSummary?.totalNetCisco,
    legacy.totalOriginalUsd,
  ];
  for (const c of candidates) {
    const num = Number(c);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

export const InteractiveBiCharts: React.FC<InteractiveBiChartsProps> = ({
  estimates,
  allEstimates,
  selectedPartner,
  selectedMonth,
  onSelectMonth,
  onSelectPartner,
  onResetCrossFilters,
  demandSoldUsd = 0,
  demandQuotedUsd = 0,
}) => {
  // 1. Monthly Revenue vs Net Cost vs Margin % (last 8 active months)
  const monthlySeries = useMemo(() => {
    const byMonth = new Map<string, { quoted: number; net: number; profit: number; count: number }>();
    for (const est of allEstimates) {
      const ym = extractYearMonth(est.createdAt);
      if (!ym || ym.length !== 7) continue;
      const cur = byMonth.get(ym) || { quoted: 0, net: 0, profit: 0, count: 0 };
      const quoted = resolveEstimateQuotedUsd(est);
      const net = resolveEstimateNetUsd(est);
      const rawProfit = est.financialSummary?.gananciaIntcomexUsd;
      const profit =
        rawProfit !== undefined && rawProfit !== null && Number.isFinite(Number(rawProfit))
          ? Number(rawProfit)
          : Math.max(0, quoted - net);
      cur.quoted += quoted;
      cur.net += net;
      cur.profit += profit;
      cur.count += 1;
      byMonth.set(ym, cur);
    }
    const sorted = Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8);
    return {
      months: sorted.map(([m]) => m),
      quoted: sorted.map(([, v]) => Math.round(v.quoted)),
      net: sorted.map(([, v]) => Math.round(v.net)),
      marginPct: sorted.map(([, v]) =>
        v.quoted > 0 ? Number(((v.profit / v.quoted) * 100).toFixed(1)) : 0
      ),
    };
  }, [allEstimates]);

  // 2. Top Partners from currently filtered estimates
  const topPartners = useMemo(() => {
    const map = new Map<string, { raw: string; total: number; count: number }>();
    for (const est of estimates) {
      const formatted = formatPartnerName(est.partnerName || 'Sin Partner');
      const cur = map.get(formatted) || { raw: formatted, total: 0, count: 0 };
      cur.total += resolveEstimateQuotedUsd(est);
      cur.count += 1;
      map.set(formatted, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 7);
  }, [estimates]);

  // 3. Commercial Conversion Funnel (coherente con los cross-filters activos: partner/mes/búsqueda)
  const funnelData = useMemo(() => {
    const isCrossFiltered = estimates.length < allEstimates.length;
    const totalQuoted = estimates.reduce((s, e) => s + resolveEstimateQuotedUsd(e), 0);
    const withDealId = estimates.filter((e) => {
      const d = (e.dealId || '').trim().toUpperCase();
      return d.length > 2 && d !== 'NA' && d !== 'N/A' && d !== 'SIN DEAL';
    });
    const qualifiedCount = withDealId.length;
    const qualifiedUsd = withDealId.reduce((s, e) => s + resolveEstimateQuotedUsd(e), 0);
    const globalQuoted = Math.max(
      allEstimates.reduce((s, e) => s + resolveEstimateQuotedUsd(e), 0),
      Number(demandQuotedUsd) || 0
    );
    const baseQuoted = isCrossFiltered ? totalQuoted : Math.max(totalQuoted, Number(demandQuotedUsd) || 0);
    const rawSoldUsd = Math.max(0, Number(demandSoldUsd) || 0);
    // Si hay cross-filter activo, estimar proporcionalmente o limitar al universo filtrado
    const soldUsd = isCrossFiltered
      ? globalQuoted > 0
        ? Math.min(baseQuoted, rawSoldUsd * (totalQuoted / globalQuoted))
        : 0
      : rawSoldUsd;
    const winRatePct = baseQuoted > 0 ? Math.min(100, (soldUsd / baseQuoted) * 100) : 0;

    return {
      winRatePct,
      stages: [
        { name: `Cotizado (${estimates.length})`, value: Math.round(baseQuoted) },
        { name: `Con Deal ID (${qualifiedCount})`, value: Math.round(qualifiedUsd) },
        { name: 'Ventas Cerradas (BO)', value: Math.round(soldUsd) },
      ],
    };
  }, [estimates, allEstimates, demandSoldUsd, demandQuotedUsd]);

  const monthlyOption = useMemo<echarts.EChartsCoreOption>(() => ({
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#0f172a',
      borderColor: '#334155',
      textStyle: { color: '#e2e8f0', fontSize: 11 },
    },
    legend: {
      top: 0,
      textStyle: { color: '#94a3b8', fontSize: 10 },
    },
    grid: { left: 48, right: 44, top: 34, bottom: 26 },
    xAxis: {
      type: 'category',
      data: monthlySeries.months,
      axisLabel: { color: '#94a3b8', fontSize: 10 },
      axisLine: { lineStyle: { color: '#334155' } },
    },
    yAxis: [
      {
        type: 'value',
        name: 'USD',
        nameTextStyle: { color: '#64748b', fontSize: 10 },
        axisLabel: {
          color: '#94a3b8',
          fontSize: 10,
          formatter: (v: number) => (v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`),
        },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      {
        type: 'value',
        name: 'Margen %',
        nameTextStyle: { color: '#10b981', fontSize: 10 },
        axisLabel: { color: '#10b981', fontSize: 10, formatter: '{value}%' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: 'Cotizado Intcomex',
        type: 'bar',
        barMaxWidth: 26,
        itemStyle: { color: '#6366f1', borderRadius: [6, 6, 0, 0] },
        data: monthlySeries.quoted,
      },
      {
        name: 'Neto Cisco',
        type: 'bar',
        barMaxWidth: 26,
        itemStyle: { color: '#0ea5e9', borderRadius: [6, 6, 0, 0] },
        data: monthlySeries.net,
      },
      {
        name: 'Margen %',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbolSize: 7,
        lineStyle: { color: '#10b981', width: 2.5 },
        itemStyle: { color: '#10b981' },
        data: monthlySeries.marginPct,
      },
    ],
  }), [monthlySeries]);

  const partnerOption = useMemo<echarts.EChartsCoreOption>(() => ({
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: '#0f172a',
      borderColor: '#334155',
      textStyle: { color: '#e2e8f0', fontSize: 11 },
    },
    grid: { left: 105, right: 20, top: 14, bottom: 24 },
    xAxis: {
      type: 'value',
      axisLabel: {
        color: '#94a3b8',
        fontSize: 10,
        formatter: (v: number) => (v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`),
      },
      splitLine: { lineStyle: { color: '#1e293b' } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: topPartners.map((p) => p.raw.slice(0, 18)),
      axisLabel: { color: '#cbd5e1', fontSize: 10 },
      axisLine: { lineStyle: { color: '#334155' } },
    },
    series: [
      {
        name: 'Cotizado USD',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: '#8b5cf6', borderRadius: [0, 6, 6, 0] },
        data: topPartners.map((p) => ({
          value: Math.round(p.total),
          partnerName: p.raw,
        })),
      },
    ],
  }), [topPartners]);

  const funnelOption = useMemo<echarts.EChartsCoreOption>(() => ({
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      backgroundColor: '#0f172a',
      borderColor: '#334155',
      textStyle: { color: '#e2e8f0', fontSize: 11 },
      formatter: (p: any) =>
        `${p.name}<br/><strong>$${Number(p.value || 0).toLocaleString('es-CL')} USD</strong>`,
    },
    color: ['#6366f1', '#0ea5e9', '#10b981'],
    series: [
      {
        name: 'Embudo Comercial',
        type: 'funnel',
        left: '8%',
        top: 12,
        bottom: 12,
        width: '84%',
        minSize: '18%',
        maxSize: '100%',
        sort: 'descending',
        gap: 4,
        label: {
          show: true,
          position: 'inside',
          color: '#ffffff',
          fontSize: 10,
          fontWeight: 'bold',
        },
        itemStyle: { borderColor: '#0f172a', borderWidth: 1 },
        data: funnelData.stages,
      },
    ],
  }), [funnelData]);

  const monthlyRef = useEChartInstance(monthlyOption, (params) => {
    if (params?.name && onSelectMonth) {
      onSelectMonth(String(params.name));
    }
  });

  const partnerRef = useEChartInstance(partnerOption, (params) => {
    const partner = params?.data?.partnerName;
    if (partner && onSelectPartner) {
      onSelectPartner(String(partner));
    }
  });

  const funnelRef = useEChartInstance(funnelOption);

  const hasCrossFilter = selectedPartner !== 'all';

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-white uppercase tracking-wide flex items-center gap-2">
              <span>Analítica Interactiva BI &bull; Apache ECharts</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/40">
                Win-Rate Est.: {funnelData.winRatePct.toFixed(1)}%
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              Haz clic en cualquier barra de mes o Partner para filtrar el Dashboard en vivo (Cross-Filtering)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {selectedMonth && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-950/70 border border-indigo-700/50 text-indigo-300 text-[10px] font-bold">
              <Filter className="w-3 h-3" />
              Mes activo: {selectedMonth}
            </span>
          )}
          {hasCrossFilter && onResetCrossFilters && (
            <button
              type="button"
              onClick={onResetCrossFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Limpiar filtro Partner ({selectedPartner})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-6 bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-slate-300 mb-1">
            Evolución Mensual (USD Cotizado vs Neto Cisco vs Margen %)
          </div>
          <div ref={monthlyRef} className="w-full h-64" />
        </div>

        <div className="xl:col-span-3 bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-slate-300 mb-1">
            Embudo Comercial (Conversión)
          </div>
          <div ref={funnelRef} className="w-full h-64" />
        </div>

        <div className="xl:col-span-3 bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] font-bold text-slate-300 mb-1">
            Top Partners (Clic para filtrar)
          </div>
          <div ref={partnerRef} className="w-full h-64" />
        </div>
      </div>
    </div>
  );
};
