import type { CellValue, Worksheet, Workbook } from 'exceljs';
import type { CommercialExecutiveReport } from './commercialExecutiveReport';
import type { CommercialReportCharts } from './commercialReportCharts';
import type { EndCustomerReportColumnOptions } from './endCustomerReportExporter';

const USD = '"US$"#,##0.00';
const DATE = 'dd/mm/yyyy';
const INTEGER = '#,##0';
const navy = 'FF0F172A';
const mint = 'FF047857';
const dateCell = (day?: string | null) => day ? new Date(`${day}T00:00:00.000Z`) : null;
const elapsedDays = (from: string | null, to: string | null) => from && to && to >= from
  ? (Date.parse(to) - Date.parse(from)) / 86_400_000 : null;

interface Column {
  header: string;
  width: number;
  format?: string;
}

function addTable(workbook: Workbook, name: string, columns: Column[], rows: CellValue[][]): Worksheet {
  const sheet = workbook.addWorksheet(name, { views: [{ showGridLines: false, state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map(({ header, width, format }) => ({ header, width, style: { numFmt: format } }));
  const header = sheet.getRow(1);
  header.height = 28;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  for (const line of rows) {
    const row = sheet.addRow(line);
    row.height = 17;
    if (row.number % 2 === 0) row.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F5FA' } };
    });
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, sheet.rowCount), column: columns.length } };
  return sheet;
}

function addImage(workbook: Workbook, sheet: Worksheet, dataUrl: string | undefined, col: number, row: number) {
  if (!dataUrl?.startsWith('data:image/png;base64,')) return;
  const id = workbook.addImage({ base64: dataUrl, extension: 'png' });
  sheet.addImage(id, { tl: { col, row }, ext: { width: 700, height: 253 } });
}

export function appendCommercialExecutiveReport(
  workbook: Workbook,
  summary: Worksheet,
  report: CommercialExecutiveReport,
  options: EndCustomerReportColumnOptions,
  charts: CommercialReportCharts = {}
) {
  const canReportOrders = report.orderSource !== 'unavailable';
  const { totals } = report;
  const cards = [
    { label: 'SO CONFIRMADAS', value: canReportOrders ? totals.orders : null, format: INTEGER },
    options.includeFinalValues
      ? { label: 'MONTO SO CON PRECIO', value: canReportOrders && totals.pricedOrders ? totals.confirmedUsd : null, format: USD }
      : { label: 'ÓRDENES CON PRECIO', value: canReportOrders ? totals.pricedOrders : null, format: INTEGER },
    { label: 'CONVERSIÓN 90 DÍAS', value: report.orderSource === 'cloud' && !report.truncatedOrders &&
        !report.estimatesFromCache && report.conversion.eligible
      ? report.conversion.converted / report.conversion.eligible : null, format: '0.0%' },
    { label: 'ATRASOS ESTIMADOS', value: canReportOrders ? report.overdue : null, format: INTEGER },
    { label: 'SO SIN MONTO', value: canReportOrders ? totals.orders - totals.pricedOrders : null, format: INTEGER },
  ];
  const row = 8;
  cards.forEach(({ label, value, format }, index) => {
    const heading = summary.getCell(row, index + 1);
    heading.value = label;
    heading.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
    heading.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: mint } };
    heading.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    const cell = summary.getCell(row + 1, index + 1);
    cell.value = value ?? 'Sin datos';
    cell.numFmt = format;
    cell.font = { bold: true, size: 14, color: { argb: navy } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  summary.getRow(row).height = 29;
  summary.getRow(row + 1).height = 26;
  const coverageRow = row + 2;
  summary.mergeCells(coverageRow, 1, coverageRow, 5);
  summary.getCell(coverageRow, 1).value = `Corte ${report.cutoff} · Pedidos ${
    report.orderSource === 'cloud' ? (report.truncatedOrders ? 'de la nube (consulta parcial)' : 'de la nube') :
      report.orderSource === 'local' ? 'de caché local' : 'sin datos disponibles'
  } · Consulte Cobertura para el alcance.`;
  summary.getCell(coverageRow, 1).alignment = { wrapText: true, vertical: 'middle' };
  summary.getRow(coverageRow).height = 25;
  addImage(workbook, summary, charts.trend, 0, coverageRow + 1);
  addImage(workbook, summary, charts.ranking, 0, coverageRow + 16);

  const trends = addTable(workbook, 'Tendencias', [
    { header: 'Mes', width: 14 }, { header: 'Corte mensual', width: 20 },
    { header: 'Cotizaciones', width: 17, format: INTEGER }, { header: 'Cotizaciones año anterior', width: 24, format: INTEGER },
    { header: 'SO confirmadas', width: 17, format: INTEGER }, { header: 'SO año anterior', width: 19, format: INTEGER },
    ...(options.includeFinalValues ? [{ header: 'Cotizado (USD)', width: 20, format: USD },
      { header: 'SO con precio (USD)', width: 21, format: USD }] : []),
  ], report.trends.map(({ month, partial, current, prior }) => [
    month, partial ? 'Parcial' : 'Completo', current.quotes, prior?.quotes ?? null,
    canReportOrders ? current.orders : null, canReportOrders ? prior?.orders ?? null : null,
    ...(options.includeFinalValues ? [current.quotedUsd, canReportOrders && current.pricedOrders ? current.confirmedUsd : null] : []),
  ]));
  addImage(workbook, trends, charts.trend, 0, trends.rowCount + 2);

  const dimensions = [
    { sheet: 'Clientes', header: 'Cliente Final', groups: report.customers },
    ...(options.includePartner ? [{ sheet: 'Partners', header: 'Partner', groups: report.partners }] : []),
  ];
  for (const dimension of dimensions) {
    const partners = dimension.sheet === 'Partners';
    const groups = options.includeFinalValues ? [...dimension.groups].sort((a, b) => b.confirmedUsd - a.confirmedUsd || b.orders - a.orders || b.quotes - a.quotes) : dimension.groups;
    addTable(workbook, dimension.sheet, [
      { header: dimension.header, width: 46 }, { header: 'Cotizaciones', width: 16, format: INTEGER },
      { header: 'SO confirmadas', width: 17, format: INTEGER }, { header: 'Última SO confirmada', width: 23, format: DATE },
      ...(partners ? [{ header: 'Clientes con SO', width: 18, format: INTEGER }] : []),
      ...(options.includeFinalValues ? [{ header: 'Cotizado (USD)', width: 19, format: USD },
        { header: 'SO con precio (USD)', width: 21, format: USD }, { header: 'Ticket con precio (USD)', width: 23, format: USD }] : []),
    ], groups.map((group) => [
      group.name, group.quotes, canReportOrders ? group.orders : null, dateCell(group.lastOrder),
      ...(partners ? [canReportOrders ? group.activeClients : null] : []),
      ...(options.includeFinalValues ? [group.quotedUsd, group.pricedOrders ? group.confirmedUsd : null,
        group.pricedOrders ? group.confirmedUsd / group.pricedOrders : null] : []),
    ]));
  }

  addTable(workbook, 'Pedidos', [
    { header: 'Cliente Final', width: 33 },
    ...(options.includePartner ? [{ header: 'Partner', width: 27 }] : []),
    ...(options.includeEstimateRef ? [{ header: 'OC cliente', width: 21 }, { header: 'SO Cisco', width: 21 }] : []),
    { header: 'Estado comercial', width: 26 }, { header: 'Etapa BO', width: 25 },
    { header: 'Ingreso OC', width: 16, format: DATE }, { header: 'Ingreso SO', width: 16, format: DATE },
    { header: 'Llegada estimada', width: 18, format: DATE }, { header: 'Entrega real', width: 16, format: DATE },
    ...(options.includeFinalValues ? [{ header: 'Venta comprada (USD)', width: 23, format: USD }] : []),
    { header: 'Alcance registrado', width: 26 }, { header: 'Días OC → SO', width: 15, format: INTEGER },
    { header: 'Días SO → entrega', width: 18, format: INTEGER },
  ], report.orders.map((order) => [
    order.client, ...(options.includePartner ? [order.partner] : []), ...(options.includeEstimateRef ? [order.po, order.so] : []),
    order.confirmed ? 'SO confirmada' : order.inactive ? 'SO inactiva' : 'OC pendiente de SO', order.stage,
    dateCell(order.purchaseDay), dateCell(order.confirmedDay), dateCell(order.arrivalDay), dateCell(order.deliveryDay),
    ...(options.includeFinalValues ? [order.amount] : []),
    order.changedScope ? 'Alcance de compra ajustado' : null,
    elapsedDays(order.purchaseDay, order.confirmedDay), elapsedDays(order.confirmedDay, order.deliveryDay),
  ]));

  const coverage = addTable(workbook, 'Cobertura', [{ header: 'Indicador', width: 33 }, { header: 'Alcance y definición', width: 101 }], [
    ['Fecha de corte (Chile)', report.cutoff],
    ['Clientes seleccionados', report.selectedCustomers.join(', ').slice(0, 32_000) || 'Todos'],
    ['Partners seleccionados', options.includePartner ? report.selectedPartners.join(', ').slice(0, 32_000) || 'Todos' :
      report.selectedPartners.length ? `${report.selectedPartners.length} seleccionados` : 'Todos'],
    ['Origen de cotizaciones', report.estimatesFromCache ? 'Historial visible desde caché local.' : 'Cotizaciones visibles del historial de la aplicación.'],
    ['Origen de pedidos', { cloud: report.truncatedOrders ? 'Seguimiento BO en la nube. La respuesta alcanzó el límite de consulta.' : 'Seguimiento BO en la nube.',
      local: 'Caché BO local. Puede contener un subconjunto de órdenes.', unavailable: 'Seguimiento BO sin datos disponibles.' }[report.orderSource]],
    ['Vínculo comercial', 'Solo pedidos vinculables a una cotización visible. Una orden DSV sin Estimate requiere coincidencia única de Deal, cliente y partner.'],
    ['Cotizaciones', 'Una revisión activa por Estimate. El monto corresponde al detalle cotizado incluido en el informe.'],
    ['SO confirmadas', 'Una por número de SO, excluyendo estados inactivos. El mes corresponde al ingreso registrado de la SO.'],
    ['Compras parciales', 'Venta comercial registrada en el alcance comprado. Al filtrar por SKU solo se incluyen líneas compradas coincidentes con precio conocido.'],
    ['Atraso estimado', 'Pedido abierto cuya llegada estimada es anterior al corte.'],
    ['Conversión 90 días', 'Cotizaciones con los 90 días completos al corte y una SO confirmada desde la cotización hasta el día 90, divididas por las cotizaciones elegibles.'],
    ['Cotizaciones elegibles para conversión', report.conversion.eligible],
    ['Cotizaciones sin fecha', report.undatedQuotes],
    ['SO confirmadas sin fecha', canReportOrders ? report.undatedOrders : 'Sin datos'],
    ['SO confirmadas sin monto', canReportOrders ? totals.orders - totals.pricedOrders : 'Sin datos'],
    ['Tendencias', 'Hasta 12 meses en el alcance del filtro. El asterisco marca un mes parcial, cuya comparación anual se deja vacía.'],
    ['Filtros y gráficos', 'Las tablas admiten filtros en Excel. Los gráficos reflejan los filtros aplicados en la app al generar el archivo.'],
  ]);
  for (let index = 2; index <= coverage.rowCount; index += 1) {
    coverage.getRow(index).height = 31;
    coverage.getCell(index, 2).alignment = { wrapText: true, vertical: 'middle' };
  }
}
