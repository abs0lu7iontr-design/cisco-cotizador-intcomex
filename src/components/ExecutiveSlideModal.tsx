// ============================================================================
// CISCO AUTOMATED - EXECUTIVE SUMMARY SLIDE DECK MODAL
// Lámina ejecutiva de alta resolución para presentaciones con clientes y comités
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  Presentation,
  Download,
  Printer,
  FileText,
  Loader2,
  X,
  Clock,
} from 'lucide-react';
import { ProcessedEstimateResult, QuoteParameters } from '../core/types';
import {
  type CurrencyCode,
  type CurrencyConversionRates,
  convertQuoteTotal,
  convertUsdToCurrency,
  formatCurrencyAmount,
} from '../core/calculations';
import {
  fetchDailyOfficialChileanRates,
  getCachedDailyOfficialRates,
  getDefaultOfficialRatesSnapshot,
  snapshotToConversionRates,
} from '../core/chileanExchangeRateService';
import { isDesktopApp, saveDesktopBinaryFile } from '../core/desktopBridge';
import { categorizeEstimateItems } from '../modules/estimate';
import { CISCO_AUTOMATED_SEAL_DATA_URI } from '../core/brandingLogos';

async function triggerBinaryDownload(filename: string, buffer: ArrayBuffer, mimeType: string): Promise<string | null> {
  if (isDesktopApp()) {
    const res = await saveDesktopBinaryFile(filename, buffer);
    if (res.cancelled) return null;
    if (res.success) return res.filePath || filename;
    throw new Error(res.error || 'No se pudo guardar el archivo en Desktop');
  }
  const blob = new Blob([buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

interface ExecutiveSlideModalProps {
  isOpen: boolean;
  onClose: () => void;
  result: ProcessedEstimateResult;
  params: QuoteParameters;
  partnerName?: string;
  clientName?: string;
}

export const ExecutiveSlideModal: React.FC<ExecutiveSlideModalProps> = ({
  isOpen,
  onClose,
  result,
  params,
  partnerName = 'Intcomex Partner',
  clientName = 'Cliente Final',
}) => {
  const slideRef = useRef<HTMLDivElement>(null);
  const [exportingKind, setExportingKind] = useState<'pdf' | 'pptx' | null>(null);
  const [exportCurrency, setExportCurrency] = useState<CurrencyCode>('USD');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [liveRates, setLiveRates] = useState<CurrencyConversionRates>(() =>
    snapshotToConversionRates(getCachedDailyOfficialRates(false) || getDefaultOfficialRatesSnapshot())
  );

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    const cached = getCachedDailyOfficialRates(false);
    if (cached) {
      setLiveRates(snapshotToConversionRates(cached));
    }
    fetchDailyOfficialChileanRates(false)
      .then((snap) => {
        if (mounted && snap) setLiveRates(snapshotToConversionRates(snap));
      })
      .catch(() => {
        // Mantiene caché o referencia base oficial BCCh
      });
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  if (!isOpen || !result) return null;

  const categories = categorizeEstimateItems(result.items);
  const total = result.calculatedProductTotal || 1;
  const displayTotal = convertQuoteTotal(result, exportCurrency, liveRates);
  const displayHw = convertUsdToCurrency(categories.hardwareTotal, exportCurrency, liveRates);
  const displaySw = convertUsdToCurrency(categories.softwareTotal, exportCurrency, liveRates);
  const displaySvc = convertUsdToCurrency(categories.servicesTotal, exportCurrency, liveRates);

  const hwPct = ((categories.hardwareTotal / total) * 100).toFixed(1);
  const swPct = ((categories.softwareTotal / total) * 100).toFixed(1);
  const svcPct = ((categories.servicesTotal / total) * 100).toFixed(1);

  const handlePrint = () => {
    window.print();
  };

  const handleExportVectorPdf = async () => {
    setExportingKind('pdf');
    setExportNotice(null);
    try {
      const { generateCommercialPdfBuffer } = await import('../modules/estimate/nativeProposalExporter');
      const { bytes, filename, pageCount } = await generateCommercialPdfBuffer(result, params, {
        partnerName,
        clientName,
        currency: exportCurrency,
        rates: liveRates,
      });
      const saved = await triggerBinaryDownload(
        filename,
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        'application/pdf'
      );
      if (saved) {
        setExportNotice(`PDF vectorial (${pageCount} pág.) descargado: ${saved}`);
      }
    } catch (err: any) {
      setExportNotice(`Error generando PDF: ${err?.message || 'Error desconocido'}`);
    } finally {
      setExportingKind(null);
    }
  };

  const handleExportPptx = async () => {
    setExportingKind('pptx');
    setExportNotice(null);
    try {
      const { generateExecutivePptxBuffer } = await import('../modules/estimate/nativeProposalExporter');
      const { buffer, filename, slideCount } = await generateExecutivePptxBuffer(result, params, {
        partnerName,
        clientName,
        currency: exportCurrency,
        rates: liveRates,
      });
      const saved = await triggerBinaryDownload(
        filename,
        buffer,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      if (saved) {
        setExportNotice(`Presentación PowerPoint (${slideCount} láminas) descargada: ${saved}`);
      }
    } catch (err: any) {
      setExportNotice(`Error generando PPTX: ${err?.message || 'Error desconocido'}`);
    } finally {
      setExportingKind(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Top Control Bar */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center space-x-2.5">
            <Presentation className="w-5 h-5 text-indigo-400" />
            <span className="text-sm font-bold text-white">
              Lámina Resumen Comercial Ejecutivo &bull; Propuesta Cisco Intcomex
            </span>
          </div>
          <div className="flex items-center flex-wrap gap-2">
            <select
              value={exportCurrency}
              onChange={(e) => setExportCurrency(e.target.value as CurrencyCode)}
              aria-label="Moneda de exportación"
              className="px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-bold focus:outline-none focus:border-indigo-500"
            >
              <option value="USD">USD</option>
              <option value="CLP">CLP</option>
              <option value="UF">UF</option>
            </select>
            <button
              type="button"
              disabled={exportingKind !== null}
              onClick={handleExportVectorPdf}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold flex items-center space-x-1.5 transition-colors cursor-pointer"
              title="Generar archivo PDF vectorial multipágina nativo (pdf-lib)"
            >
              {exportingKind === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>PDF Vectorial</span>
            </button>
            <button
              type="button"
              disabled={exportingKind !== null}
              onClick={handleExportPptx}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold flex items-center space-x-1.5 transition-colors cursor-pointer"
              title="Descargar presentación editable PowerPoint (.pptx) de 4 láminas"
            >
              {exportingKind === 'pptx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>PowerPoint (.pptx)</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center space-x-1.5 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-400" />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        {exportNotice && (
          <div className="px-4 py-2 bg-emerald-950/60 border-b border-emerald-700/40 text-xs text-emerald-200 font-semibold flex items-center justify-between">
            <span>{exportNotice}</span>
            <button type="button" onClick={() => setExportNotice(null)} className="text-emerald-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Slide Canvas */}
        <div className="p-6 overflow-y-auto custom-scrollbar flex-1 bg-slate-950">
          <div
            ref={slideRef}
            className="bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/40 border border-indigo-500/30 rounded-3xl p-8 shadow-2xl space-y-6 text-slate-100 relative overflow-hidden"
          >
            {/* Ambient Back Glow */}
            <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-600/10 rounded-full blur-[100px] pointer-events-none" />

            {/* Slide Header */}
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-5">
              <div className="flex items-center space-x-4">
                <div className="w-12 h-12 rounded-2xl bg-slate-950 border border-slate-700 p-1 flex items-center justify-center shadow-md">
                  <img
                    src={CISCO_AUTOMATED_SEAL_DATA_URI}
                    alt="Logo"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <span className="text-[11px] font-black uppercase tracking-widest text-indigo-400 block">
                    Propuesta Tecnológica & Financiera
                  </span>
                  <h2 className="text-2xl font-black text-white tracking-tight">
                    Arquitectura de Solución Cisco CCW
                  </h2>
                </div>
              </div>

              <div className="text-right space-y-0.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Distribuidor Oficial
                </span>
                <span className="text-sm font-black text-emerald-400 block font-mono">
                  INTCOMEX CHILE S.A.
                </span>
                <span className="text-[10px] text-slate-500 block font-mono">
                  Deal ID: {result.headerInfo?.dealId || 'General'}
                </span>
              </div>
            </div>

            {/* Account Details Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950/70 border border-slate-800 p-3.5 rounded-2xl text-xs font-mono">
              <div>
                <span className="text-[10px] text-slate-500 block">Partner / Canal</span>
                <strong className="text-slate-200 truncate block">{partnerName}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Cliente Final</span>
                <strong className="text-emerald-400 truncate block">{clientName}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Fecha Emisión</span>
                <strong className="text-slate-300 block">
                  {new Date().toLocaleDateString('es-CL')}
                </strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Vigencia</span>
                <strong className="text-amber-400 block">14 Días Corridos</strong>
              </div>
            </div>

            {/* 3 Core Pillar Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card 1: Hardware */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3 relative overflow-hidden">
                <div className="flex items-center justify-between text-slate-400 text-xs font-bold uppercase tracking-wider">
                  <span>1. Infraestructura</span>
                  <span className="text-indigo-400 font-mono">{hwPct}%</span>
                </div>
                <div>
                  <span className="text-2xl font-black font-mono text-white tracking-tight block">
                    {formatCurrencyAmount(displayHw, exportCurrency)}
                  </span>
                  <span className="text-[11px] text-slate-400 block mt-1">
                    {categories.hardwareQty} equipos físicos cotizados
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 pt-2 border-t border-slate-800">
                  Switches, Routers, Access Points y fuentes de poder redundantes.
                </p>
              </div>

              {/* Card 2: Software & Cloud */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3 relative overflow-hidden">
                <div className="flex items-center justify-between text-slate-400 text-xs font-bold uppercase tracking-wider">
                  <span>2. Software Cloud</span>
                  <span className="text-amber-400 font-mono">{swPct}%</span>
                </div>
                <div>
                  <span className="text-2xl font-black font-mono text-amber-400 tracking-tight block">
                    {formatCurrencyAmount(displaySw, exportCurrency)}
                  </span>
                  <span className="text-[11px] text-slate-400 block mt-1">
                    {categories.softwareQty} licencias y suscripciones
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 pt-2 border-t border-slate-800">
                  Cisco DNA, Meraki Cloud Dashboard, Umbrella y seguridad SaaS.
                </p>
              </div>

              {/* Card 3: Support */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3 relative overflow-hidden">
                <div className="flex items-center justify-between text-slate-400 text-xs font-bold uppercase tracking-wider">
                  <span>3. Soporte SmartNet</span>
                  <span className="text-cyan-400 font-mono">{svcPct}%</span>
                </div>
                <div>
                  <span className="text-2xl font-black font-mono text-cyan-400 tracking-tight block">
                    {formatCurrencyAmount(displaySvc, exportCurrency)}
                  </span>
                  <span className="text-[11px] text-slate-400 block mt-1">
                    {categories.servicesQty} contratos de soporte
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 pt-2 border-t border-slate-800">
                  Soporte TAC oficial 24x7 y reemplazo anticipado de partes (NBD).
                </p>
              </div>
            </div>

            {/* Total Investment Hero Banner */}
            <div className="p-6 rounded-2xl bg-gradient-to-r from-indigo-950 via-slate-900 to-emerald-950/60 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 block">
                  Valor Total de la Propuesta ({exportCurrency} Neto)
                </span>
                <span className="text-3xl font-black font-mono text-white tracking-tight">
                  {formatCurrencyAmount(displayTotal, exportCurrency)}
                </span>
                <span className="text-[11px] text-slate-400 block mt-0.5">
                  {exportCurrency === 'USD'
                    ? 'Precios unitarios en dólares americanos • No incluye IVA'
                    : `Conversión BCCh oficial (USD: $${liveRates.CLP} CLP · UF: $${liveRates.UF}) • No incluye IVA`}
                </span>
              </div>

              <div className="text-right space-y-1">
                <div className="flex items-center space-x-1.5 justify-end text-xs text-indigo-300 font-bold">
                  <Clock className="w-4 h-4 text-indigo-400" />
                  <span>Plazo de Entrega: A pedido (según CCW)</span>
                </div>
                <span className="text-[10px] text-slate-500 block">
                  Sujeto a validación técnica de números de parte (BOM)
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
