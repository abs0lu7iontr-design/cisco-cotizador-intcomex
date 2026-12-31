// ============================================================================
// CISCO AUTOMATED v2.9 - CCW-R STORAGE & CROSS-MODULE SYNC
// Persistencia Local de Cotizaciones CCW-R y Cruce con Forecast & Pipeline
// ============================================================================

import { ProcessedCcwrQuote } from './ccwrTypes';
import { ForecastRecord } from '../forecast/forecastTypes';
import { saveForecastRecord, getForecastRecords } from '../forecast/forecastStorage';
import { findMatchingForecastRecord } from '../forecast/forecastService';
import { PipelineDealRecord } from '../pipeline/pipelineTypes';
import { savePipelineDeal, getPipelineDeals } from '../pipeline/pipelineStorage';
import { findMatchingPipelineDeal } from '../pipeline/pipelineService';
import { idbGet, idbSet, STORES } from '../../core/storage/indexedDbStorage';
import {
  getActiveProjectScopeKey,
  readProjectScopedStorage,
  writeProjectScopedStorage,
} from '../cloud/firebaseConfig';
import { formatShortUserFirstName } from '../../utils/userNameUtils';

const CCWR_STORAGE_KEY = 'cisco_ccwr_processed_quotes_v1';
const IDB_CCWR_KEY_PREFIX = 'ccwr_quotes_idb_v1::';
const normalizeQuoteNumber = (value?: string) => (value || '').trim().replace(/^#\s*/, '').toUpperCase();

function requireQuoteNumber(quote: ProcessedCcwrQuote): string {
  const number = normalizeQuoteNumber(quote.headerInfo.quoteNumber);
  if (!/^[A-Z0-9_-]{4,64}$/.test(number)) throw new Error('Indica un número de cotización CCW-R válido.');
  return number;
}

function findExactCcwrLink<T extends { ccwrQuoteNumber?: string }>(records: T[], number: string, isLegacyLink: (record: T) => boolean): T | undefined {
  const exact = records.filter((record) => normalizeQuoteNumber(record.ccwrQuoteNumber) === number);
  const candidates = exact.length ? exact : records.filter((record) => !record.ccwrQuoteNumber && isLegacyLink(record));
  if (candidates.length > 1) throw new Error('Hay varias oportunidades vinculadas a este número CCW-R. Revisa los registros antes de actualizar.');
  return candidates[0];
}

/**
 * Guarda una cotización CCW-R procesada en IndexedDB + bóveda local del PC.
 */
export async function saveCcwrQuoteHistory(quote: ProcessedCcwrQuote, options?: { confirmRevision?: boolean }): Promise<void> {
  const scopeKey = getActiveProjectScopeKey();
  const save = async () => {
    const existing = await getCcwrQuoteHistory(scopeKey);
    const identity = normalizeQuoteNumber(quote.headerInfo.quoteNumber);
    const sameQuote = (record: ProcessedCcwrQuote) => normalizeQuoteNumber(record.headerInfo.quoteNumber) === identity &&
      (Boolean(identity) || record.fileName === quote.fileName);
    const previous = existing.find(sameQuote);
    if (previous?.revision && !options?.confirmRevision) return;
    const filtered = existing.filter((record) => !sameQuote(record));
    const { originalImport: _import, revision: _revision, ...snapshot } = quote;
    const original = previous?.originalImport ?? (previous ? {
      fileName: previous.fileName, headerInfo: previous.headerInfo, items: previous.items, params: previous.params,
      summary: previous.summary, processedAt: previous.processedAt, onlyServicesWithCost: previous.onlyServicesWithCost,
    } : snapshot);
    const saved = options?.confirmRevision ? { ...snapshot, originalImport: original, revision: (previous?.revision ?? 0) + 1 } :
      { ...snapshot, ...(previous ? { originalImport: original } : {}) };
    const updated = [saved, ...filtered].slice(0, 100);
    if (!await idbSet(STORES.KEYVAL, `${IDB_CCWR_KEY_PREFIX}${scopeKey}`, updated, { requireDurable: true })) {
      throw new Error('No se pudo guardar la cotización en el historial de este equipo.');
    }
    const lightweightSummaries = updated.slice(0, 30).map(({ originalImport, ...q }) => ({ ...q, items: [],
      ...(originalImport ? { originalImport: { ...originalImport, items: [] } } : {}) }));
    writeProjectScopedStorage(CCWR_STORAGE_KEY, JSON.stringify(lightweightSummaries), scopeKey);
  };
  try {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    await (locks ? locks.request(`cisco-ccwr-history:${scopeKey}`, save) : save());
  } catch (err) {
    console.warn('[ccwrStorage] Error guardando historial:', err);
    throw err;
  }
}

/**
 * Obtiene el historial de cotizaciones CCW-R guardadas en IndexedDB o almacenamiento local.
 */
export async function getCcwrQuoteHistory(scopeKey = getActiveProjectScopeKey()): Promise<ProcessedCcwrQuote[]> {
  try {
    const idbList = await idbGet<ProcessedCcwrQuote[]>(
      STORES.KEYVAL,
      `${IDB_CCWR_KEY_PREFIX}${scopeKey}`
    );
    if (Array.isArray(idbList) && idbList.length > 0) {
      return idbList;
    }
    const raw = readProjectScopedStorage(CCWR_STORAGE_KEY, scopeKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[ccwrStorage] Error leyendo historial:', err);
    return [];
  }
}

/**
 * Vincula la cotización CCW-R con el Forecast Comercial aplicando el motor Anti-Duplicación
 */
export async function linkCcwrToForecast(
  quote: ProcessedCcwrQuote,
  partnerName: string = 'Intcomex'
): Promise<{ record: ForecastRecord; isNew: boolean; suggestedId?: string }> {
  const existingRecords = await getForecastRecords();
  const quoteNumber = requireQuoteNumber(quote);
  const clientName = quote.headerInfo.endCustomerName || 'Cliente Final';
  const totalUsd = quote.summary.totalPrecioVenta;
  const nowIso = new Date().toISOString();

  const match = findExactCcwrLink(existingRecords, quoteNumber, (record) =>
    normalizeQuoteNumber(record.deal) === quoteNumber && /(?:Renovación CCW-R|Generado desde Cotizador CCW-R)/i.test(record.observacion || ''));
  const suggestion = !match ? findMatchingForecastRecord(existingRecords, {
    dealId: quoteNumber,
    partner: partnerName,
    endUser: clientName,
    usd: totalUsd,
  }) : undefined;

  if (match) {
    const updated: ForecastRecord = {
      ...match,
      ccwrQuoteNumber: quoteNumber,
      usdIntcomex: totalUsd,
      servicios: totalUsd,
      endCustomerName: clientName,
      endCustomerAddress1: quote.headerInfo.endCustomerAddressLine1 || match.endCustomerAddress1,
      observacion: `Renovación CCW-R #${quoteNumber} | ${quote.summary.totalQuantity} dispositivos`,
      priceProtectionExpiryDate: quote.headerInfo.priceProtectionExpiryDate || match.priceProtectionExpiryDate,
      updatedAt: nowIso,
    };
    await saveForecastRecord(updated);
    return { record: updated, isNew: false };
  }

  // Si no existe, crear registro nuevo con ID garantizado sin colisión
  const newId = `FC-CCWR-${quoteNumber}`;
  const newRec: ForecastRecord = {
    id: newId,
    fechaLevantamiento: quote.headerInfo.quoteDate || nowIso.slice(0, 10),
    fechaCotizacion: quote.headerInfo.quoteDate || nowIso.slice(0, 10),
    marca: 'CISCO',
    pmResponsable: formatShortUserFirstName(quote.params.sellerName || 'Mauricio'),
    partner: partnerName,
    ejecutivoPartner: 'Preventa Cisco',
    endUser: clientName,
    usdIntcomex: totalUsd,
    emailEjecutivoPartner: '',
    mesFacturacion: '',
    emailClienteFinal: '',
    detalleProductos: `Renovación CCW-R SmartNet #${quoteNumber} (${quote.summary.totalQuantity} seriales)`,
    oc: '',
    deal: '',
    ccwrQuoteNumber: quoteNumber,
    productos: 0,
    suscripciones: 0,
    servicios: totalUsd,
    meraki: 0,
    am: '',
    grupoVentas: 'Enterprise',
    observacion: `Generado desde Cotizador CCW-R Servicios & Licencias`,
    dsvSubmission: '',
    po: '',
    so: '',
    submittedDate: '',
    clienteCisco: clientName,
    promotionAuthorizationNumber: '',
    endCustomerName: clientName,
    endCustomerAddress1: quote.headerInfo.endCustomerAddressLine1 || '',
    numeroVenta: '',
    bodega: 'ED', // Intangibles / Servicios van a ED
    caso: '',
    priceProtectionExpiryDate: quote.headerInfo.priceProtectionExpiryDate || '',
    credit: 'Aprobado',
    nuevoCaso: '',
    confirmacionCredito: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await saveForecastRecord(newRec);
  return { record: newRec, isNew: true, suggestedId: suggestion?.id };
}

/**
 * Vincula la cotización CCW-R con el Pipeline Comercial aplicando el motor Anti-Duplicación
 */
export async function linkCcwrToPipeline(
  quote: ProcessedCcwrQuote,
  partnerName: string = 'Intcomex'
): Promise<{ deal: PipelineDealRecord; isNew: boolean; suggestedId?: string }> {
  const existingDeals = await getPipelineDeals();
  const quoteNumber = requireQuoteNumber(quote);
  const clientName = quote.headerInfo.endCustomerName || 'Cliente Final';
  const totalUsd = quote.summary.totalPrecioVenta;
  const now = new Date().toISOString();

  const match = findExactCcwrLink(existingDeals, quoteNumber, (deal) =>
    normalizeQuoteNumber(deal.dealId) === quoteNumber && /Renovación CCW-R/i.test(deal.notas || ''));
  const suggestion = !match ? findMatchingPipelineDeal(existingDeals, {
    dealId: quoteNumber,
    partner: partnerName,
    endUser: clientName,
    usd: totalUsd,
  }) : undefined;

  if (match) {
    const updated: PipelineDealRecord = {
      ...match,
      ccwrQuoteNumber: quoteNumber,
      usd: totalUsd,
      servicios: totalUsd,
      notas: `Renovación CCW-R #${quoteNumber} (${quote.summary.totalQuantity} unidades)`,
      priceProtectionExpiryDate: quote.headerInfo.priceProtectionExpiryDate || match.priceProtectionExpiryDate,
      updatedAt: now,
    };
    await savePipelineDeal(updated);
    return { deal: updated, isNew: false };
  }

  const newDeal: PipelineDealRecord = {
    id: `deal_ccwr_${quoteNumber}`,
    fechaLevantamiento: quote.headerInfo.quoteDate || now.slice(0, 10),
    fechaCotizacion: quote.headerInfo.quoteDate || now.slice(0, 10),
    marca: 'Cisco',
    pmResponsable: formatShortUserFirstName(quote.params.sellerName || 'Mauricio'),
    partner: partnerName,
    ejecutivoPartner: 'Preventa Cisco',
    endUser: clientName,
    usd: totalUsd,
    mesCierre: '',
    mesFacturacion: '',
    porcentajeAvance: 50,
    dealId: '',
    ccwrQuoteNumber: quoteNumber,
    productosSuscripciones: 0,
    servicios: totalUsd,
    meraki: 0,
    am: '',
    grupoVentas: 'Enterprise',
    notas: `Renovación CCW-R Servicios & Licencias #${quoteNumber}`,
    priceProtectionExpiryDate: quote.headerInfo.priceProtectionExpiryDate || '',
    createdAt: now,
    updatedAt: now,
  };

  await savePipelineDeal(newDeal);
  return { deal: newDeal, isNew: true, suggestedId: suggestion?.id };
}
