import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TitleComponent } from 'echarts/components';
import { init, use as registerCharts, type EChartsCoreOption } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import type { CommercialExecutiveReport } from './commercialExecutiveReport';

registerCharts([BarChart, LineChart, GridComponent, LegendComponent, TitleComponent, CanvasRenderer]);

export type CommercialReportCharts = { trend?: string; ranking?: string };

function chartPng(option: EChartsCoreOption): string {
  const chart = init(document.createElement('div'), undefined, { renderer: 'canvas', width: 760, height: 275, devicePixelRatio: 1 });
  try {
    chart.setOption({ backgroundColor: '#ffffff', animation: false, textStyle: { fontFamily: 'Arial' }, ...option });
    return chart.getDataURL({ type: 'png', pixelRatio: 1.5, backgroundColor: '#ffffff' });
  } finally {
    chart.dispose();
  }
}

export function renderCommercialReportCharts(report: CommercialExecutiveReport, includePartner: boolean): CommercialReportCharts {
  if (typeof document === 'undefined') return {};
  const result: CommercialReportCharts = {};
  const canShowOrders = report.orderSource !== 'unavailable';
  if (report.trends.length) {
    const lines = [
      { name: 'Cotizaciones', type: 'line', data: report.trends.map((month) => month.current.quotes) },
      ...(canShowOrders ? [
        { name: 'SO confirmadas', type: 'line', data: report.trends.map((month) => month.current.orders) },
        { name: 'SO año anterior', type: 'line', lineStyle: { type: 'dashed' }, data: report.trends.map((month) => month.prior?.orders ?? null) },
      ] : []),
    ];
    result.trend = chartPng({
      title: { text: 'Actividad comercial mensual', left: 14, top: 8 },
      color: ['#0284c7', '#047857', '#7c3aed'], legend: { top: 42 },
      grid: { top: 82, left: 55, right: 24, bottom: 52 },
      xAxis: { type: 'category', data: report.trends.map(({ month, partial }) => `${month}${partial ? '*' : ''}`), axisLabel: { rotate: 35 } },
      yAxis: { type: 'value', minInterval: 1 }, series: lines,
    });
  }
  const ranking = (includePartner ? report.partners : report.customers).slice(0, 7).reverse();
  if (ranking.length) {
    const hasOrders = canShowOrders && ranking.some((entry) => entry.orders > 0);
    result.ranking = chartPng({
      title: { text: `${includePartner ? 'Partners' : 'Clientes'} por ${hasOrders ? 'SO confirmadas' : 'cotizaciones'}`, left: 14, top: 8 },
      color: ['#047857'], grid: { top: 45, left: 200, right: 30, bottom: 35 },
      xAxis: { type: 'value', minInterval: 1 },
      yAxis: { type: 'category', data: ranking.map(({ name }) => name), axisLabel: { width: 178, overflow: 'truncate' } },
      series: [{ type: 'bar', data: ranking.map((entry) => hasOrders ? entry.orders : entry.quotes), label: { show: true, position: 'right' } }],
    });
  }
  return result;
}
