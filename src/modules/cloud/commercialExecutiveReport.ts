import { roundQuoteAmount } from '../../core/calculations';
import { extractYearMonth } from '../../utils/dateUtils';
import { normalizeBasePartNumber } from '../bo/boTypes';
import {
  BO_STAGES_METADATA,
  hasAssignedBoSalesOrder,
  hasConfirmedBoSalesOrder,
  inferSoDateFromNotes,
  isInactiveCiscoOrderStatus,
  isRealPoNumber,
  type BoOrderTrackingRecord,
} from '../bo/boTrackingTypes';
import {
  extractIsoDayInChile,
  getCommercialReportName,
  getEstimateReportKey,
  matchesCommercialReportPeriod,
  type EndCustomerReportFilters,
  type EndCustomerReportRow,
} from './endCustomerReportExporter';
import type { CloudEstimateRecord } from './types';

const CONVERSION_DAYS = 90;
const DAY_MS = 86_400_000;

function commercialId(value?: string): string {
  const id = (value || '').trim().toUpperCase();
  return /^(?:N\/?A|ESTIMATE|DEAL-N\/A|DSV-ORDEN|[-—])$/.test(id) ? '' : id;
}

function skuKey(value: string): string {
  return commercialId(normalizeBasePartNumber(value));
}

export function currentCommercialQuotes(estimates: readonly CloudEstimateRecord[]): CloudEstimateRecord[] {
  const latest = new Map<string, CloudEstimateRecord>();
  for (const estimate of estimates) {
    const estimateId = commercialId(estimate.estimateId);
    const key = estimateId ? `estimate:${estimateId}` : `doc:${getEstimateReportKey(estimate)}`;
    const previous = latest.get(key);
    if (!previous || (estimate.activeVersion ?? 0) > (previous.activeVersion ?? 0) || (
      (estimate.activeVersion ?? 0) === (previous.activeVersion ?? 0) &&
      (Date.parse(estimate.updatedAt || estimate.createdAt) || 0) > (Date.parse(previous.updatedAt || previous.createdAt) || 0)
    )) latest.set(key, estimate);
  }
  return [...latest.values()];
}

type ReportQuote = { key: string; day: string | null; client: string; partner: string; amount: number | null };
type ReportOrder = {
  quoteKey: string;
  po: string;
  so: string;
  client: string;
  partner: string;
  purchaseDay: string | null;
  confirmedDay: string | null;
  deliveryDay: string | null;
  arrivalDay: string | null;
  confirmed: boolean;
  inactive: boolean;
  delivered: boolean;
  changedScope: boolean;
  stage: string;
  amount: number | null;
};

function latestOrders(orders: readonly BoOrderTrackingRecord[]): BoOrderTrackingRecord[] {
  const latest = new Map<string, BoOrderTrackingRecord>();
  for (const order of orders) {
    const so = hasAssignedBoSalesOrder(order) && commercialId(order.ciscoSoNumber);
    const key = so ? `so:${so}` : order.sourceDsvId ? `dsv:${order.sourceDsvId}` : `id:${order.id}`;
    const previous = latest.get(key);
    if (!previous || (Date.parse(order.updatedAt) || 0) > (Date.parse(previous.updatedAt) || 0)) latest.set(key, order);
  }
  const assignedSources = new Set([...latest.values()]
    .filter(hasAssignedBoSalesOrder).map((order) => order.sourceDsvId).filter(Boolean));
  return [...latest.values()].filter((order) => hasAssignedBoSalesOrder(order) || !assignedSources.has(order.sourceDsvId));
}

function orderAmount(order: BoOrderTrackingRecord, matchingSkus?: ReadonlySet<string>): number | null {
  if (order.salePending === true) return null;
  if (matchingSkus) {
    const lines = (order.orderedLines || []).filter((line) => matchingSkus.has(skuKey(line.partNumber)));
    if (!lines.length || lines.some((line) => !Number.isFinite(line.unitSaleUsd) || line.unitSaleUsd! < 0 ||
        !Number.isFinite(line.quantity) || line.quantity <= 0)) return null;
    return roundQuoteAmount(lines.reduce((sum, line) => sum + roundQuoteAmount(line.quantity * line.unitSaleUsd!), 0));
  }
  if (!Number.isFinite(order.totalSaleUsd) || order.totalSaleUsd < 0) return null;
  if (order.salePending === false) return order.totalSaleUsd;
  // Legacy DSV records can contain unclassified amounts, including Cisco cost.
  if (order.sourceDsvId || order.estimateVersionTag === 'DSV' || order.dsvCiscoCostUsd !== undefined) return null;
  return order.totalSaleUsd > 0 ? order.totalSaleUsd : null;
}

type ReportMetric = { quotes: number; orders: number; quotedUsd: number; confirmedUsd: number; pricedOrders: number };

function metrics(): ReportMetric {
  return { quotes: 0, orders: 0, quotedUsd: 0, confirmedUsd: 0, pricedOrders: 0 };
}

function addQuote(target: ReportMetric, quote: ReportQuote) {
  target.quotes += 1;
  target.quotedUsd = roundQuoteAmount(target.quotedUsd + (quote.amount ?? 0));
}

function addOrder(target: ReportMetric, order: ReportOrder) {
  if (!order.confirmed) return;
  target.orders += 1;
  if (order.amount !== null) {
    target.pricedOrders += 1;
    target.confirmedUsd = roundQuoteAmount(target.confirmedUsd + order.amount);
  }
}

function ranking(quotes: ReportQuote[], orders: ReportOrder[], dimension: 'client' | 'partner') {
  const groups = new Map<string, ReportMetric & { name: string; lastOrder: string; clients: Set<string> }>();
  function group(name: string) {
    const key = getCommercialReportName(name);
    const existing = groups.get(key);
    if (existing) return existing;
    const created = { ...metrics(), name, lastOrder: '', clients: new Set<string>() };
    groups.set(key, created);
    return created;
  }
  for (const quote of quotes) addQuote(group(quote[dimension]), quote);
  for (const order of orders) {
    if (!order.confirmed) continue;
    const target = group(order[dimension]);
    addOrder(target, order);
    if (order.confirmedDay && order.confirmedDay > target.lastOrder) target.lastOrder = order.confirmedDay;
    if (order.client !== 'Sin Cliente Final') target.clients.add(getCommercialReportName(order.client));
  }
  return [...groups.values()]
    .sort((a, b) => b.orders - a.orders || b.quotes - a.quotes || a.name.localeCompare(b.name, 'es'))
    .map(({ clients, ...entry }) => ({ ...entry, activeClients: clients.size }));
}

export function buildCommercialExecutiveReport(input: {
  accessibleEstimates: readonly CloudEstimateRecord[];
  scopedEstimates: readonly CloudEstimateRecord[];
  quoteRows: readonly EndCustomerReportRow[];
  orderSnapshot: { orders: BoOrderTrackingRecord[]; source: 'cloud' | 'local' | 'unavailable'; truncated?: boolean };
  filters: EndCustomerReportFilters;
  estimatesFromCache: boolean;
  now?: Date;
}) {
  const { accessibleEstimates, scopedEstimates, quoteRows, orderSnapshot, filters } = input;
  const cutoff = extractIsoDayInChile((input.now || new Date()).toISOString())!;
  const byKey = new Map(scopedEstimates.map((estimate) => [getEstimateReportKey(estimate), estimate]));
  const byEstimate = new Map<string, CloudEstimateRecord>();
  const byDeal = new Map<string, CloudEstimateRecord[]>();
  for (const estimate of accessibleEstimates) {
    const id = commercialId(estimate.estimateId);
    const deal = commercialId(estimate.dealId);
    if (id) byEstimate.set(id, estimate);
    if (deal) {
      const group = byDeal.get(deal) || [];
      group.push(estimate);
      byDeal.set(deal, group);
    }
  }

  const skuFiltered = Boolean(filters.skuQuery.trim() || filters.onlyMainEquipment);
  const quoteMap = new Map<string, ReportQuote>();
  const matchingSkus = new Map<string, Set<string>>();
  for (const row of quoteRows) {
    const estimate = byKey.get(row.estimateKey);
    if (!estimate || (skuFiltered && row.isFallbackRow)) continue;
    const quote = quoteMap.get(row.estimateKey) || {
      key: row.estimateKey, day: extractIsoDayInChile(estimate.createdAt), client: row.clientFinal,
      partner: getCommercialReportName(estimate.partnerName) ? row.partner : 'Sin partner', amount: null,
    };
    if (quote.day && quote.day > cutoff) continue;
    if (row.totalFinalUsd !== null) quote.amount = roundQuoteAmount((quote.amount ?? 0) + row.totalFinalUsd);
    quoteMap.set(row.estimateKey, quote);
    if (skuFiltered) {
      const skus = matchingSkus.get(row.estimateKey) || new Set<string>();
      const sku = skuKey(row.sku);
      if (sku) skus.add(sku);
      matchingSkus.set(row.estimateKey, skus);
    }
  }

  const allOrders: ReportOrder[] = [];
  for (const order of latestOrders(orderSnapshot.orders)) {
    const orderEstimate = commercialId(order.estimateId);
    const deal = commercialId(order.dealId);
    let estimate = byEstimate.get(orderEstimate);
    // DSV-only orders can match a deal only with a unique, exact customer and partner in the accessible history.
    if (!estimate && order.estimateVersionTag === 'DSV' && deal && (!orderEstimate || orderEstimate === deal)) {
      const partner = getCommercialReportName(order.partnerName);
      const client = getCommercialReportName(order.endCustomerName);
      const matches = partner && client && (byDeal.get(deal) || []).filter((candidate) =>
        getCommercialReportName(candidate.partnerName) === partner && getCommercialReportName(candidate.clientFinalName) === client);
      if (matches && matches.length === 1) estimate = matches[0];
    }
    if (!estimate || (deal && commercialId(estimate.dealId) && deal !== commercialId(estimate.dealId))) continue;
    const orderPartner = getCommercialReportName(order.partnerName);
    const orderCustomer = getCommercialReportName(order.endCustomerName);
    if (orderPartner && orderPartner !== 'intcomex partner' && orderPartner !== getCommercialReportName(estimate.partnerName)) continue;
    if (orderCustomer && orderCustomer !== 'cliente final' && orderCustomer !== getCommercialReportName(estimate.clientFinalName)) continue;
    const key = getEstimateReportKey(estimate);
    const quote = quoteMap.get(key);
    if (!quote) continue;
    const confirmed = hasConfirmedBoSalesOrder(order);
    const assigned = hasAssignedBoSalesOrder(order);
    const hasPo = isRealPoNumber(order.clientPoNumber);
    if (!assigned && !hasPo) continue;
    const skus = matchingSkus.get(key);
    if (skuFiltered && !order.orderedLines?.some((line) => skus?.has(skuKey(line.partNumber)))) continue;
    const confirmedDay = confirmed ? extractIsoDayInChile(order.ciscoSoAddedAt || inferSoDateFromNotes(order)) : null;
    const purchaseDay = hasPo ? extractIsoDayInChile(order.clientPoAddedAt) : null;
    if ((confirmedDay || purchaseDay || '') > cutoff) continue;
    const deliveryDay = extractIsoDayInChile(order.actualDeliveryDate);
    allOrders.push({
      quoteKey: key, po: hasPo ? order.clientPoNumber : '', so: assigned ? order.ciscoSoNumber || '' : '',
      client: quote.client, partner: quote.partner, purchaseDay, confirmedDay,
      deliveryDay: deliveryDay && deliveryDay <= cutoff ? deliveryDay : null,
      arrivalDay: extractIsoDayInChile(order.estimatedArrivalDate), confirmed,
      inactive: isInactiveCiscoOrderStatus(order.ciscoOrderStatus), delivered: order.currentStage === 'DELIVERED',
      changedScope: typeof order.quotedSaleUsd === 'number' && Number.isFinite(order.quotedSaleUsd),
      stage: BO_STAGES_METADATA[order.currentStage]?.shortLabel || 'Sin etapa',
      amount: confirmed ? orderAmount(order, skus) : null,
    });
  }

  const allQuotes = [...quoteMap.values()];
  const quotes = allQuotes.filter((quote) => matchesCommercialReportPeriod(quote.day ?? undefined, filters));
  const orders = allOrders.filter((order) => matchesCommercialReportPeriod(
    (order.confirmed ? order.confirmedDay : order.purchaseDay) ?? undefined, filters));
  const totals = metrics();
  quotes.forEach((quote) => addQuote(totals, quote));
  orders.forEach((order) => addOrder(totals, order));

  const confirmations = new Map<string, string[]>();
  for (const order of allOrders) {
    if (!order.confirmedDay) continue;
    const dates = confirmations.get(order.quoteKey) || [];
    dates.push(order.confirmedDay);
    confirmations.set(order.quoteKey, dates);
  }
  let eligible = 0;
  let converted = 0;
  for (const quote of quotes) {
    if (!quote.day) continue;
    const windowEnd = new Date(Date.parse(quote.day) + CONVERSION_DAYS * DAY_MS).toISOString().slice(0, 10);
    if (windowEnd > cutoff) continue;
    eligible += 1;
    if (confirmations.get(quote.key)?.some((date) => date >= quote.day! && date <= windowEnd)) converted += 1;
  }

  const monthly = new Map<string, ReportMetric>();
  function monthBucket(day: string) {
    const month = extractYearMonth(day);
    const bucket = monthly.get(month) || metrics();
    monthly.set(month, bucket);
    return bucket;
  }
  allQuotes.forEach((quote) => { if (quote.day) addQuote(monthBucket(quote.day), quote); });
  allOrders.forEach((order) => { if (order.confirmedDay) addOrder(monthBucket(order.confirmedDay), order); });
  const currentMonth = cutoff.slice(0, 7);
  const end = /^\d{4}-\d{2}$/.test(filters.periodFilter) ? filters.periodFilter :
    filters.periodFilter === 'custom' && filters.dateTo ? filters.dateTo.slice(0, 7) : currentMonth;
  const [year, month] = (end < currentMonth ? end : currentMonth).split('-').map(Number);
  const trends = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 12 + index, 1));
    const key = date.toISOString().slice(0, 7);
    const monthStart = `${key}-01`;
    const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const custom = filters.periodFilter === 'custom';
    if (!matchesCommercialReportPeriod(monthStart, { ...filters, dateFrom: undefined, dateTo: undefined }) ||
        (custom && ((filters.dateFrom && monthEnd < filters.dateFrom) || (filters.dateTo && monthStart > filters.dateTo)))) return null;
    const partial = key === currentMonth || Boolean(custom && (
      (filters.dateFrom && filters.dateFrom > monthStart) || (filters.dateTo && filters.dateTo < monthEnd)));
    const priorKey = `${date.getUTCFullYear() - 1}-${key.slice(5)}`;
    let current = monthly.get(key) || metrics();
    if (partial && custom) {
      current = metrics();
      quotes.forEach((quote) => { if (quote.day?.slice(0, 7) === key) addQuote(current, quote); });
      orders.forEach((order) => { if (order.confirmedDay?.slice(0, 7) === key) addOrder(current, order); });
    }
    return { month: key, partial, current, prior: partial ? null : monthly.get(priorKey) || metrics() };
  }).filter((entry) => entry !== null);

  return {
    cutoff, totals, trends, orders, customers: ranking(quotes, orders, 'client'), partners: ranking(quotes, orders, 'partner'),
    conversion: { eligible, converted }, orderSource: orderSnapshot.source, truncatedOrders: Boolean(orderSnapshot.truncated),
    estimatesFromCache: input.estimatesFromCache, selectedCustomers: filters.customers ?? [], selectedPartners: filters.partners ?? [],
    undatedQuotes: quotes.filter((quote) => !quote.day).length,
    undatedOrders: orders.filter((order) => order.confirmed && !order.confirmedDay).length,
    overdue: orders.filter((order) => !order.inactive && !order.delivered && !order.deliveryDay &&
      order.arrivalDay && order.arrivalDay < cutoff).length,
  };
}

export type CommercialExecutiveReport = ReturnType<typeof buildCommercialExecutiveReport>;
