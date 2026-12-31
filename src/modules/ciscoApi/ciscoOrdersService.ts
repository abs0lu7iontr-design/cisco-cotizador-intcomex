// ============================================================================
// CISCO AUTOMATED - CISCO ORDERS API & SHIPMENT TRACKING SERVICE
// Conexión oficial de SOLO LECTURA a Cisco Modern Commerce Orders API
// Exclusivamente para seguimiento logístico (Status, Carrier, Waybill, Serial Numbers)
// NUNCA realiza compras, órdenes de compra ni mutaciones comerciales en Cisco CCW
// ============================================================================

import { CISCO_ORDER_QUERY } from './ciscoReadQueries';
import { getCiscoConfig } from './ciscoAuthService';
import { callCiscoGateway } from './ciscoApiService';
import { COMMERCE_ENDPOINTS } from './ciscoCommerceService';
import { sanitizeSafeHttpUrl } from '../../utils/exportSanitizers';
import {
  BoStage,
  CourierProvider,
  getCourierTrackingUrl,
  isInactiveCiscoOrderStatus,
} from '../bo/boTrackingTypes';

export interface CiscoOrderLineItem {
  lineNumber: string;
  sku: string;
  description: string;
  quantity: number;
  shipmentStatus?: string;
  carrier?: string;
  courierProvider?: CourierProvider;
  trackingNumber?: string;
  trackingUrl?: string;
  estimatedShipDate?: string;
  actualShipDate?: string;
  serialNumbers?: string[];
}

export interface CiscoOrderTrackingDetails {
  orderNumber: string;
  customerPoNumber?: string;
  orderStatus: string;
  orderDate?: string;
  mappedStage: BoStage;
  carrier?: string;
  courierProvider: CourierProvider;
  trackingNumber?: string;
  trackingUrl?: string;
  estimatedShipDate?: string;
  actualShipDate?: string;
  estimatedArrivalDate?: string;
  lines: CiscoOrderLineItem[];
  rawResponse?: any;
}

export interface FetchOrderTrackingOptions {
  environment?: 'POE' | 'PROD';
  customerPoNumber?: string;
}

export interface FetchOrderTrackingResult {
  success: boolean;
  data?: CiscoOrderTrackingDetails;
  error?: string;
  httpStatus?: number;
  rawResponse?: any;
}

/**
 * Normaliza los estados devueltos por Cisco ERP/CCW hacia las 8 etapas oficiales de Back Order (BO)
 */
export function mapCiscoStatusToBoStage(ciscoStatus: string): BoStage {
  const norm = (ciscoStatus || '').trim().toUpperCase();

  // 0. Cancelado / Retenido / Rechazado -> etapa inicial/pendiente (nunca marcado como Booked)
  if (isInactiveCiscoOrderStatus(norm)) {
    return 'OC_RECEIVED';
  }

  // 1. Entregado / Cerrado en fábrica o hub Cisco -> mantener como despachado/en tránsito hacia hub/Miami
  // (NUNCA cerrar BO a DELIVERED en Chile sin confirmación final de FedEx/bodega, para mantener tracking FedEx activo)
  const isUndelivered = /(?:UN|NOT\s+)DELIVERED/i.test(norm);
  if (
    !isUndelivered &&
    (/\bDELIVERED\b/.test(norm) ||
      /\bCLOSED\b/.test(norm) ||
      /\bCOMPLETED\b/.test(norm))
  ) {
    return 'SHIPPED_COURIER';
  }

  // 2. Despachado por fábrica / en tránsito Courier
  if (
    norm.includes('SHIPPED') ||
    norm.includes('IN TRANSIT') ||
    norm.includes('DISPATCHED') ||
    norm.includes('WAYBILL')
  ) {
    return 'SHIPPED_COURIER';
  }

  // 3. En producción / manufactura / ensamble
  if (
    norm.includes('PRODUCTION') ||
    norm.includes('ASSEMBLY') ||
    norm.includes('MANUFACTURING') ||
    norm.includes('SCHEDULED') ||
    norm.includes('IN PROGRESS') ||
    isUndelivered
  ) {
    return 'IN_PRODUCTION';
  }

  // 4. Registrado formalmente en CCW con SO
  if (
    norm.includes('BOOKED') ||
    norm.includes('SUBMITTED') ||
    norm.includes('CONFIRMED') ||
    norm.includes('VALIDATED')
  ) {
    return 'CISCO_SO_BOOKED';
  }

  // Fallback por defecto si se tiene número de SO confirmado
  return 'CISCO_SO_BOOKED';
}

/**
 * Mapea la empresa transportista de Cisco al CourierProvider reconocido en la plataforma
 */
export function mapCiscoCarrierToCourierProvider(carrier: string = ''): CourierProvider {
  const norm = (carrier || '').trim().toLowerCase();
  if (norm.includes('fedex') || norm.includes('federal express')) return 'FedEx';
  if (norm.includes('ups') || norm.includes('united parcel service')) return 'UPS';
  if (norm.includes('dhl')) return 'DHL';
  return 'Otro';
}

/**
 * Consulta el estado y tracking de una orden en Cisco Orders API (Solo Lectura)
 */
export async function fetchOrderDetailsFromCiscoApi(
  orderNumber: string,
  options: FetchOrderTrackingOptions = {}
): Promise<FetchOrderTrackingResult> {
  const cleanOrder = (orderNumber || '').trim();
  if (!cleanOrder) {
    return {
      success: false,
      error: 'Debe ingresar un número de Sales Order (SO) o número de orden Cisco válido.',
    };
  }

  const cfg = getCiscoConfig();
  const envMode = options.environment || cfg.commerceEnvironment || 'POE';
  const targetUrl = COMMERCE_ENDPOINTS[envMode] || COMMERCE_ENDPOINTS.POE;

  const query = CISCO_ORDER_QUERY;

  try {
    const payload = await callCiscoGateway(targetUrl, 'POST', {
      query,
      variables: {
        orderNumber: cleanOrder,
      },
    });

    if (!payload?.success) {
      const httpStatus = payload?.httpStatus;
      if (httpStatus === 403 || httpStatus === 404 || httpStatus === 503) {
        return {
          success: false,
          httpStatus,
          error: `Cisco API Gateway retornó HTTP ${httpStatus}. La aplicación "Cisco-Automated-Intcomex" aún se encuentra pendiente de aprobación para el módulo de Orders en el entorno ${envMode}. Tan pronto como Cisco active el acceso, este seguimiento se actualizará automáticamente.`,
          rawResponse: payload,
        };
      }
      return {
        success: false,
        httpStatus,
        error: payload?.error || `Error HTTP ${httpStatus || 'desconocido'} al consultar Cisco API.`,
        rawResponse: payload,
      };
    }

    const orderData = payload?.data?.data?.getOrderDetails;

    if (!orderData || !orderData.orderNumber) {
      const msgs = payload?.data?.errors || payload?.data?.data?.getOrderDetails?.messages || [];
      const errorMsg = msgs.length > 0 ? msgs.map((m: any) => m.description || m.message).join(' | ') : 'No se encontraron datos para esta orden en Cisco.';
      return {
        success: false,
        error: `Cisco API respondió sin datos para la orden "${cleanOrder}": ${errorMsg}`,
        rawResponse: payload,
      };
    }

    const parsed = parseCiscoOrderResponse(orderData, payload);

    return {
      success: true,
      data: parsed,
      rawResponse: payload,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error inesperado al conectar con Cisco Orders API.',
    };
  }
}

/**
 * Transforma la respuesta de Cisco Orders en nuestro modelo unificado
 */
export function parseCiscoOrderResponse(orderData: any, rawResponse?: any): CiscoOrderTrackingDetails {
  const rawStatus = (orderData.orderStatus || 'BOOKED').trim();
  const mappedStage = mapCiscoStatusToBoStage(rawStatus);

  // Extraer carrier y tracking principal de la cabecera sin contaminar líneas individuales sin tracking
  const headerCarrier = String(orderData.carrier || '').trim();
  const headerTracking = String(orderData.trackingNumber || '').trim();
  const headerTrackingUrl = sanitizeSafeHttpUrl(orderData.trackingUrl);
  const headerEsd = String(orderData.estimatedShipDate || '').trim();
  const headerAsd = String(orderData.actualShipDate || '').trim();

  let primaryCarrier = headerCarrier;
  let primaryTracking = headerTracking;
  let primaryTrackingUrl = headerTrackingUrl;
  let primaryEsd = headerEsd;
  let primaryAsd = headerAsd;

  const lines: CiscoOrderLineItem[] = [];

  const rawLines = Array.isArray(orderData.lines) ? orderData.lines : [];
  rawLines.forEach((l: any, idx: number) => {
    const f = l.fulfillment || {};
    const lineCarrier = String(f.carrier || headerCarrier || '').trim();
    const lineTracking = String(f.trackingNumber || headerTracking || '').trim();
    const lineCourier = mapCiscoCarrierToCourierProvider(lineCarrier);
    const rawLineUrl = sanitizeSafeHttpUrl(f.trackingUrl) || headerTrackingUrl;
    const lineTrackingUrl = rawLineUrl || getCourierTrackingUrl(lineCourier, lineTracking);

    if (!primaryCarrier && lineCarrier) primaryCarrier = lineCarrier;
    if (!primaryTracking && lineTracking) primaryTracking = lineTracking;
    if (!primaryTrackingUrl && lineTrackingUrl) primaryTrackingUrl = lineTrackingUrl;
    if (!primaryEsd && f.estimatedShipDate) primaryEsd = f.estimatedShipDate;
    if (!primaryAsd && f.actualShipDate) primaryAsd = f.actualShipDate;

    const rawQty = typeof l.quantity === 'object' && l.quantity !== null ? l.quantity.measurement : l.quantity;
    const parsedQty = Number(rawQty);

    lines.push({
      lineNumber: l.lineNumber || `${idx + 1}.0`,
      sku: l.item?.sku || l.sku || '',
      description: l.item?.description || l.description || '',
      quantity: Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1,
      shipmentStatus: f.shipmentStatus || rawStatus,
      carrier: lineCarrier,
      courierProvider: lineCourier,
      trackingNumber: lineTracking,
      trackingUrl: lineTrackingUrl,
      estimatedShipDate: f.estimatedShipDate || headerEsd,
      actualShipDate: f.actualShipDate || headerAsd,
      serialNumbers: Array.isArray(f.serialNumbers) ? f.serialNumbers : [],
    });
  });

  const finalCourierProvider = mapCiscoCarrierToCourierProvider(primaryCarrier);
  const finalTrackingUrl =
    sanitizeSafeHttpUrl(primaryTrackingUrl) || getCourierTrackingUrl(finalCourierProvider, primaryTracking);

  // Calcular ETA estimada en Chile (+2 semanas de tránsito respecto a ESD/ASD si están disponibles)
  // Parsear YYYY-MM-DD en UTC puro para evitar desplazamiento de 1 día por huso horario local
  let estimatedArrivalDate: string | undefined = undefined;
  const baseDateStr = primaryAsd || primaryEsd;
  if (baseDateStr) {
    try {
      const dateOnlyMatch = baseDateStr.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
      if (dateOnlyMatch) {
        const [, yStr, mStr, dStr] = dateOnlyMatch;
        const utcDate = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + 14));
        if (!isNaN(utcDate.getTime())) {
          estimatedArrivalDate = utcDate.toISOString().split('T')[0];
        }
      } else {
        const d = new Date(baseDateStr);
        if (!isNaN(d.getTime())) {
          d.setUTCDate(d.getUTCDate() + 14); // +14 días de tránsito y aduanas
          estimatedArrivalDate = d.toISOString().split('T')[0];
        }
      }
    } catch {
      // Ignorar si el formato de fecha no es parseable
    }
  }

  return {
    orderNumber: orderData.orderNumber,
    customerPoNumber: orderData.customerPoNumber,
    orderStatus: rawStatus,
    orderDate: orderData.orderDate,
    mappedStage,
    carrier: primaryCarrier,
    courierProvider: finalCourierProvider,
    trackingNumber: primaryTracking,
    trackingUrl: finalTrackingUrl,
    estimatedShipDate: primaryEsd,
    actualShipDate: primaryAsd,
    estimatedArrivalDate,
    lines,
    rawResponse,
  };
}
