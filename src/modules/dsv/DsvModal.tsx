// ============================================================================
// CISCO AUTOMATED - DSV MODAL (STRICT REAL-TIME VALIDATION & 48 COLS EXPORT)
// ============================================================================

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileCheck,
  X,
  AlertTriangle,
  Download,
  Building,
  Hash,
  Sparkles,
  CheckCircle2,
  MapPin,
  ChevronDown,
  ChevronUp,
  Plus,
} from 'lucide-react';
import { RawBomParsedResult } from './dsvBomParser';
import { DsvModalFormData, SkuCategoryType, Dsv48LineItem } from './types';
import {
  transformRawBomToDsv,
  isSaasIneligibleForDsv,
  isDefaultExcludedFromDsv,
  getDsvExclusionReason,
  generateDsvFilename,
  calculateDsvReportedNetTotal,
  DsvDiscrepancy,
} from './dsvEngine';
import { generateCleanDsvWorkbookOffThread } from '../../core/workers/excelWorkerClient';
import { DsvDiscrepancyModal } from './DsvDiscrepancyModal';
import { usePartnerDatabase } from '../../hooks/usePartnerDatabase';
import { syncBoOrderFromDsvRecord, detectBodegaFromDsvRows } from '../bo/boTrackingService';
import { saveDsvToCloud } from '../cloud/firestoreService';
import { formatShortUserFirstName } from '../../utils/userNameUtils';
import { isDesktopApp, saveDesktopBinaryFile, saveStructuredDesktopEstimate } from '../../core/desktopBridge';
import { downloadBlobSafe } from '../../utils/downloadHelper';
import { createDsvPurchaseScope } from './dsvPurchaseScope';
import { recordCommercialFileEvent } from '../cloud/edgeFirestoreClient';
import { PartnerCreditAndGroupBanner } from '../../components/PartnerCreditAndGroupBanner';

interface DsvModalProps {
  isOpen: boolean;
  onClose: () => void;
  rawBom: RawBomParsedResult | null;
  overrides?: Record<string, SkuCategoryType>;
  onSuccess?: (filepathOrFilename: string) => void;
  initialFormData?: Partial<DsvModalFormData>;
  draftId?: string;
  onDraftSaved?: (id: string) => void;
  currentUser?: any;
  forceIncludedLines?: Set<string>;
  manualExcludedRows?: ReadonlySet<number>;
  onToggleForceIncludeLine?: (lineNumber: string) => void;
  onIncludeAllLines?: () => void;
  onResetExclusions?: () => void;
}

export const DsvModal: React.FC<DsvModalProps> = ({
  isOpen,
  onClose,
  rawBom,
  overrides = {},
  onSuccess,
  initialFormData,
  draftId,
  onDraftSaved,
  currentUser,
  forceIncludedLines,
  manualExcludedRows,
  onToggleForceIncludeLine,
  onIncludeAllLines,
  onResetExclusions,
}) => {
  const [formData, setFormData] = useState<DsvModalFormData>({
    so: '',
    po: '',
    dealId: '',
    partnerId: '',
    endCustomerAddress: 'Chile',
    partnerName: '',
    endCustomerName: '',
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [exportWarning, setExportWarning] = useState<string | null>(null);
  const [pendingDiscrepancies, setPendingDiscrepancies] = useState<DsvDiscrepancy[]>([]);
  const [isDiscrepancyModalOpen, setIsDiscrepancyModalOpen] = useState(false);
  const [isDiscardedModalExpanded, setIsDiscardedModalExpanded] = useState(false);

  // Pre-fill Deal ID, Partner Name and End Customer Name when modal opens
  useEffect(() => {
    if (isOpen && rawBom) {
      const initialDealId = (rawBom.dealIdFromBom || rawBom.authorizationNumber || '')
        .replace(/\D/g, '')
        .slice(0, 8);
      const initialPartner = rawBom.resellerName || (rawBom.items && rawBom.items[0]?.resellerName) || '';
      const initialEndUser = rawBom.endUserName || (rawBom.items && rawBom.items[0]?.endUserName) || '';

      setFormData({
        so: initialFormData?.so || '',
        po: initialFormData?.po || '',
        dealId: initialFormData?.dealId || initialDealId,
        partnerId: initialFormData?.partnerId || '',
        endCustomerAddress: initialFormData?.endCustomerAddress || 'Chile',
        partnerName: initialFormData?.partnerName || initialPartner,
        endCustomerName: initialFormData?.endCustomerName || initialEndUser,
      });
      setSuccessMessage(null);
      setExportWarning(null);
      setIsGenerating(false);
    }
  }, [isOpen, rawBom, initialFormData]);

  // 1. EL NOMBRE DEL BOM ES INTOCABLE PARA LA EXPORTACIÓN (Columnas T y AI)
  const originalBomName = useMemo(() => {
    if (!rawBom) return '';
    return rawBom.resellerName || (rawBom.items && rawBom.items[0]?.resellerName) || formData.partnerName || '';
  }, [rawBom, formData.partnerName]);

  // 2. Ejecutar búsqueda difusa matemática para códigos XCL (Levenshtein >90% con persistencia Local-First)
  const { suggestedXcl, matchScore, matchedNameDb, learnNewPartner } = usePartnerDatabase(originalBomName);

  const autoFilledPartnerIdRef = useRef<string>('');
  useEffect(() => {
    if (!isOpen) {
      autoFilledPartnerIdRef.current = '';
      return;
    }
    if (suggestedXcl && !formData.partnerId && autoFilledPartnerIdRef.current !== suggestedXcl) {
      autoFilledPartnerIdRef.current = suggestedXcl;
      setFormData((prev) => ({
        ...prev,
        partnerId: suggestedXcl,
      }));
    }
  }, [isOpen, suggestedXcl, formData.partnerId]);

  // Reactive standardized filename: NumerodeDEAL_DSV_partner_clientefinal_fecha.xlsx
  const previewFilename = useMemo(() => {
    if (!rawBom) return '';
    return generateDsvFilename(
      formData.dealId || rawBom.dealIdFromBom || rawBom.authorizationNumber,
      formData.partnerName || rawBom.resellerName,
      formData.endCustomerName || rawBom.endUserName
    );
  }, [formData.dealId, formData.partnerName, formData.endCustomerName, rawBom]);

  // Statistics of items
  const stats = useMemo(() => {
    if (!rawBom || !rawBom.items) return { valid: 0, discarded: 0, discardedSaas: 0, total: 0, forced: 0 };
    let valid = 0;
    let discarded = 0;
    let discardedSaas = 0;
    let forced = 0;
    const forceSet = forceIncludedLines || new Set<string>();
    rawBom.items.forEach((item) => {
      if (manualExcludedRows?.has(item.rowIdx)) return;
      const isExcluded = isDefaultExcludedFromDsv(item);
      const isForced = forceSet.has(item.lineNumber);
      if (!isExcluded || isForced) {
        valid++;
        if (isExcluded && isForced) forced++;
      } else {
        discarded++;
        if (isSaasIneligibleForDsv(item) && (item.listPrice || 0) > 0) {
          discardedSaas++;
        }
      }
    });
    return { valid, discarded, discardedSaas, total: rawBom.items.length, forced };
  }, [rawBom, forceIncludedLines, manualExcludedRows]);

  const estimatedDsvTotalUsd = useMemo(() => {
    if (!rawBom || !rawBom.items) return 0;
    const forceSet = forceIncludedLines || new Set<string>();
    return rawBom.items.reduce((sum, item) => {
      if (manualExcludedRows?.has(item.rowIdx)) return sum;
      if (isDefaultExcludedFromDsv(item) && !forceSet.has(String(item.lineNumber || '').trim())) return sum;
      const rawQty = Number(item.qty);
      const qty = Number.isFinite(rawQty) ? Math.max(0, rawQty) : 1;
      if (qty === 0) return sum;
      const fallbackNet =
        Number(item.listPrice) > 0 && Number(item.distiDiscountPct) >= 0 && Number(item.distiDiscountPct) < 100
          ? Number(item.listPrice) * (1 - Number(item.distiDiscountPct) / 100) * qty
          : 0;
      const net =
        Number(item.durationNetPrice) > 0
          ? Number(item.durationNetPrice) * qty
          : Number(item.extendedNetPrice) > 0
            ? Number(item.extendedNetPrice)
            : Number(item.unitNetPrice || 0) > 0
              ? Number(item.unitNetPrice) * qty
              : fallbackNet;
      return sum + (Number.isFinite(net) ? net : 0);
    }, 0);
  }, [rawBom, forceIncludedLines, manualExcludedRows]);

  // Validation checks according to Section 7
  const isSoValid = /^\d{9}$/.test(formData.so);
  const isPoValid = /^\d{6}$/.test(formData.po);
  const isDealIdValid = /^\d{8}$/.test(formData.dealId);
  const isPartnerIdValid = formData.partnerId.trim().length > 0;
  const isAddressValid = formData.endCustomerAddress.trim().length > 0;

  const missingWarnings = useMemo(() => {
    const warnings: string[] = [];
    if (!isSoValid) {
      warnings.push(`SO Number debe tener exactamente 9 dígitos numéricos (actual: ${formData.so.length}/9)`);
    }
    if (!isPoValid) {
      warnings.push(`PO Number debe tener exactamente 6 dígitos numéricos (actual: ${formData.po.length}/6)`);
    }
    if (!isDealIdValid) {
      warnings.push(`Deal ID debe tener exactamente 8 dígitos numéricos (actual: ${formData.dealId.length}/8)`);
    }
    if (!isPartnerIdValid) {
      warnings.push('Partner Identification está vacío');
    }
    if (!formData.partnerName?.trim()) {
      warnings.push('Partner / Reseller Name está vacío');
    }
    if (!formData.endCustomerName?.trim()) {
      warnings.push('End Customer Name (Cliente Final) está vacío');
    }
    if (!isAddressValid) {
      warnings.push('End Customer Address 1 está vacío');
    }
    return warnings;
  }, [isSoValid, isPoValid, isDealIdValid, isPartnerIdValid, isAddressValid, formData]);

  if (!isOpen || !rawBom) return null;

  // Handlers with strict numeric sanitization
  const handleNumericChange = (field: 'so' | 'po' | 'dealId', rawVal: string, maxLen: number) => {
    const numericOnly = rawVal.replace(/\D/g, '').slice(0, maxLen);
    setFormData((prev) => ({
      ...prev,
      [field]: numericOnly,
    }));
  };

  const handleTextChange = (
    field: 'partnerId' | 'endCustomerAddress' | 'partnerName' | 'endCustomerName',
    rawVal: string
  ) => {
    setFormData((prev) => ({
      ...prev,
      [field]: rawVal,
    }));
  };

  const handleExportDsv = async () => {
    if (!rawBom) return;

    const cleanXcl = formData.partnerId.trim().toUpperCase();

    // 1. Transform raw BOM to 48 columns DSV respetando el nombre original del BOM en Cols T y AI
    const exportFormData: DsvModalFormData = {
      ...formData,
      partnerName: originalBomName || formData.partnerName,
      partnerId: cleanXcl,
    };
    const summary = transformRawBomToDsv(rawBom, exportFormData, overrides, false, forceIncludedLines, manualExcludedRows);

    // 2. Conciliación Financiera: Si hay discrepancias activas (> $0.02 USD), retener descarga y mostrar modal
    const discrepancies = summary.rows
      .filter((it) => it.discrepancy !== null && it.discrepancy !== undefined)
      .map((it) => it.discrepancy!);

    if (discrepancies.length > 0) {
      setPendingDiscrepancies(discrepancies);
      setIsDiscrepancyModalOpen(true);
      return;
    }

    // 3. Si no hay discrepancias, ejecutar descarga directamente
    await executeExport(summary.rows);
  };

  const handleResolveDiscrepancy = async (decision: 'BOM' | 'MATH') => {
    setIsDiscrepancyModalOpen(false);
    if (!rawBom) return;

    const cleanXcl = formData.partnerId.trim().toUpperCase();

    const exportFormData: DsvModalFormData = {
      ...formData,
      partnerName: originalBomName || formData.partnerName,
      partnerId: cleanXcl,
    };
    const summary = transformRawBomToDsv(rawBom, exportFormData, overrides, false, forceIncludedLines, manualExcludedRows);

    if (decision === 'MATH') {
      // Sobrescribir colK con calculatedPrice en las filas afectadas
      summary.rows.forEach((it) => {
        if (it.discrepancy) {
          it.reportedNetPrice = it.discrepancy.calculatedPrice;
        }
      });
    }

    await executeExport(summary.rows);
  };

  const handleCancelDiscrepancy = () => {
    setIsDiscrepancyModalOpen(false);
    setIsGenerating(false);
  };

  const executeExport = async (rows: Dsv48LineItem[]) => {
    if (!rawBom || rows.length === 0) return;
    setIsGenerating(true);
    setSuccessMessage(null);
    setExportWarning(null);

    try {
      const outputFilename =
        previewFilename ||
        generateDsvFilename(
          formData.dealId,
          formData.partnerName,
          formData.endCustomerName
        );

      const totalReportedNet = calculateDsvReportedNetTotal(rows);
      const validDsvItems = rows.length;
      const resolvedBodega = detectBodegaFromDsvRows(rows) || 'E1';
      const { buffer } = await generateCleanDsvWorkbookOffThread(rows, outputFilename);
      let savedTarget = outputFilename;
      if (isDesktopApp()) {
        let saved = await saveStructuredDesktopEstimate('Cisco DSV', 'Plantillas DSV', outputFilename, buffer);
        if (!saved.success && !saved.cancelled) saved = await saveDesktopBinaryFile(outputFilename, buffer, 'Planilla DSV');
        if (saved.cancelled) return;
        if (!saved.success) throw new Error(saved.error || 'No se pudo guardar el archivo DSV.');
        savedTarget = saved.filePath || saved.filename || outputFilename;
        setSuccessMessage(`Archivo DSV guardado en ${savedTarget}`);
      } else {
        const download = downloadBlobSafe(new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }), outputFilename);
        if (!download.success) throw new Error(download.error || 'No se pudo iniciar la descarga.');
        setSuccessMessage(`Descarga iniciada para ${outputFilename}`);
      }
      onSuccess?.(savedTarget);
      void recordCommercialFileEvent('dsv-export', rows.length);

      const cleanXcl = formData.partnerId.trim().toUpperCase();
      const [partner, history] = await Promise.allSettled([
        cleanXcl.length >= 5 && cleanXcl !== suggestedXcl ? learnNewPartner(originalBomName, cleanXcl) : Promise.resolve(),
        saveDsvToCloud({
          dealId: rows[0].dealId || formData.dealId || originalBomName,
          soNumber: isSoValid ? formData.so : 'SO-PENDING',
          poNumber: formData.po || 'PO-PENDING',
          partnerId: cleanXcl || formData.partnerName || '',
          resellerName: formData.partnerName || '',
          endCustomerName: formData.endCustomerName || '',
          endCustomerAddress: formData.endCustomerAddress || 'Chile',
          originalFileName: rawBom.fileName || originalBomName,
          createdAt: new Date().toISOString(),
          creator: {
            username: currentUser?.username || 'pm_cisco',
            fullName: formatShortUserFirstName(currentUser?.full_name || currentUser?.fullName || 'Mauricio'),
            role: currentUser?.role || 'ADMIN',
            email: currentUser?.email || '',
          },
          financialSummary: {
            totalReportedNetPrice: totalReportedNet,
            totalItems: validDsvItems,
            discardedZeroItems: stats.discarded,
          },
          items: rows,
          purchaseScope: createDsvPurchaseScope({ source: rawBom.fileName, sourceRows: rawBom.items,
            excludedRows: manualExcludedRows, includedRows: rows }),
          overrides,
        }, { draftId }),
      ]);
      const [tracking] = await Promise.allSettled([
        syncBoOrderFromDsvRecord({
          sourceDsvId: history.status === 'fulfilled' ? history.value.id : undefined,
          dealId: rows[0].dealId || formData.dealId,
          soNumber: isSoValid ? formData.so : undefined,
          poNumber: formData.po,
          partnerName: formData.partnerName || originalBomName,
          endCustomerName: formData.endCustomerName,
          dsvCiscoCostUsd: totalReportedNet,
          itemsCount: validDsvItems,
          bodegaDestino: resolvedBodega,
          dsvRows: rows,
          author: formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio'),
          notesComment: `DSV exportado en Excel (${resolvedBodega}) con SO Cisco ${isSoValid ? formData.so : 'pendiente'} y PO Cliente ${formData.po || 'pendiente'}.`,
        }),
      ]);
      const notices: string[] = [];
      if (partner.status === 'rejected') notices.push('No se pudo guardar el código XCL del partner.');
      if (history.status === 'rejected' || !history.value.success) notices.push('No se confirmó el guardado del historial DSV.');
      else {
        if (history.value.id && !isSoValid) onDraftSaved?.(history.value.id);
        if (history.value.offlineQueued) notices.push('Historial DSV guardado localmente y pendiente de sincronización.');
      }
      if (tracking.status === 'rejected' || !tracking.value.success) notices.push('No se confirmó el registro en Tracking BO.');
      else if (tracking.value.offlineQueued) notices.push('Tracking BO guardado localmente y pendiente de sincronización.');
      if (notices.length) setExportWarning(notices.join(' '));
    } catch (err: any) {
      console.error('Error generando DSV:', err);
      alert(`Error al generar archivo DSV: ${err?.message || err}`);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-6 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-blue-600/20 text-blue-400 rounded-2xl border border-blue-500/30">
              <FileCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white tracking-tight flex items-center gap-2">
                Generador Oficial DSV Cisco
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-800/60">
                  48 Columnas (A - AV)
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Formulario de Validación de Datos Manuales y Exportación
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-slate-200 custom-scrollbar">
          {/* Stats Bar */}
          <div className="grid grid-cols-3 gap-3 p-3 bg-slate-950 rounded-2xl border border-slate-800/80 text-center">
            <div className="p-2 rounded-xl bg-slate-900/60">
              <span className="text-[11px] text-slate-400 block">Total en BOM</span>
              <strong className="text-sm font-bold text-white">{stats.total}</strong>
            </div>
            <div className="p-2 rounded-xl bg-emerald-950/40 border border-emerald-500/20">
              <span className="text-[11px] text-emerald-300 block">Válidos (Exportar)</span>
              <strong className="text-sm font-bold text-emerald-400">
                {stats.valid}
                {stats.forced > 0 && (
                  <span className="text-[10px] text-amber-300 font-normal ml-1">
                    (+{stats.forced} forzados)
                  </span>
                )}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => setIsDiscardedModalExpanded((prev) => !prev)}
              className="p-2 rounded-xl bg-rose-950/40 hover:bg-rose-950/70 border border-rose-500/20 transition-colors cursor-pointer text-center"
              title="Haz clic para ver o incluir P/N descartados ($0.00 USD)"
            >
              <span className="text-[11px] text-rose-300 flex items-center justify-center gap-1">
                <span>Descartados ({stats.discardedSaas > 0 ? 'SaaS / $0' : '$0.00'})</span>
                {isDiscardedModalExpanded ? (
                  <ChevronUp className="w-3 h-3 text-rose-300" />
                ) : (
                  <ChevronDown className="w-3 h-3 text-rose-300" />
                )}
              </span>
              <strong className="text-sm font-bold text-rose-400">{stats.discarded}</strong>
            </button>
          </div>

          {/* Notice if SaaS items were excluded */}
          {stats.discardedSaas > 0 && (
            <div className="p-3 rounded-2xl bg-violet-950/40 border border-violet-500/40 text-violet-200 text-[11px] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
              <span>
                Se excluyeron <strong>{stats.discardedSaas}</strong> ítem(s) <strong>SaaS / XaaS</strong> del archivo Excel porque Cisco los rechaza con <code className="px-1 rounded bg-rose-950/80 text-rose-300 font-mono">SAAS SKU NOT ELIGIBLE FOR DSV</code>. Puedes verlos o incluirlos manualmente haciendo clic en Descartados.
              </span>
            </div>
          )}

          {/* Collapsible Discarded Section in Modal */}
          {isDiscardedModalExpanded && (
            <div className="border border-slate-800/90 rounded-2xl bg-slate-950/90 p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-300">
                <span className="flex items-center gap-1.5 text-rose-300">
                  <span>P/N Descartados de la exportación DSV ($0.00 USD / SaaS XaaS):</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {onIncludeAllLines && stats.discarded > 0 && (
                    <button
                      type="button"
                      onClick={onIncludeAllLines}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Incluir Todos en DSV</span>
                    </button>
                  )}
                  {onResetExclusions && stats.forced > 0 && (
                    <button
                      type="button"
                      onClick={onResetExclusions}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold bg-rose-950/60 hover:bg-rose-950/90 text-rose-300 border border-rose-700/50 rounded-lg transition-colors cursor-pointer"
                    >
                      <span>Restablecer</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 custom-scrollbar divide-y divide-slate-800/40">
                {rawBom?.items
                  .filter((it) => !manualExcludedRows?.has(it.rowIdx) && isDefaultExcludedFromDsv(it) && !forceIncludedLines?.has(String(it.lineNumber || '').trim()))
                  .map((it, idx) => {
                    const reason = getDsvExclusionReason(it);
                    const isSaasReason = reason.code === 'SAAS_NOT_ELIGIBLE';
                    const displayList =
                      it.durationListPrice && it.durationListPrice > 0
                        ? it.durationListPrice
                        : it.listPrice || 0;
                    return (
                      <div key={idx} className="pt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono">
                        <div className="flex items-center gap-2 truncate">
                          <span className="text-slate-500">L#{it.lineNumber}</span>
                          <span className="font-bold text-white">{it.ciscoSku || it.partNumber}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-sans font-bold ${
                              isSaasReason
                                ? 'bg-violet-950 text-violet-300 border border-violet-700/50'
                                : 'bg-rose-950 text-rose-300 border border-rose-800/50'
                            }`}
                          >
                            {isSaasReason ? 'SaaS/XAAS' : '$0.00'}
                          </span>
                          <span className="text-slate-400">Qty:{it.qty}</span>
                          <span className={isSaasReason ? 'text-violet-300 font-bold' : 'text-rose-400 font-bold'}>
                            ${displayList.toFixed(2)}
                          </span>
                        </div>
                        {onToggleForceIncludeLine && (
                          <button
                            type="button"
                            onClick={() => onToggleForceIncludeLine(it.lineNumber)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg transition-colors shrink-0 cursor-pointer"
                            title="Forzar inclusión de este P/N en el DSV"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            <span>+ Incluir</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                {stats.discarded === 0 && (
                  <div className="text-center py-2 text-slate-500 text-[11px]">
                    No hay líneas descartadas (todos los P/N están incluidos en el DSV).
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Form */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Building className="w-4 h-4 text-blue-400" />
              Datos Requeridos con Validación en Tiempo Real
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* 1. SO Number (Col C) - Exact 9 numeric digits */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">
                    Distributor SO Number (Col C) <span className="text-rose-400">*</span>
                  </label>
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded ${
                      isSoValid ? 'text-emerald-400 bg-emerald-950/60' : 'text-amber-400 bg-amber-950/60'
                    }`}
                  >
                    {formData.so.length}/9 dígitos
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">
                    <Hash className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ej. 120542228"
                    value={formData.so}
                    onChange={(e) => handleNumericChange('so', e.target.value, 9)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl pl-9 pr-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none transition-colors"
                  />
                </div>
                <p className="text-[10px] text-slate-500">Exactamente 9 dígitos numéricos</p>
              </div>

              {/* 2. PO Number (Col R) - Exact 6 numeric digits */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">
                    Reseller PO Number (Col R) <span className="text-rose-400">*</span>
                  </label>
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded ${
                      isPoValid ? 'text-emerald-400 bg-emerald-950/60' : 'text-amber-400 bg-amber-950/60'
                    }`}
                  >
                    {formData.po.length}/6 dígitos
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">
                    <Hash className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ej. 327649"
                    value={formData.po}
                    onChange={(e) => handleNumericChange('po', e.target.value, 6)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl pl-9 pr-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none transition-colors"
                  />
                </div>
                <p className="text-[10px] text-slate-500">Exactamente 6 dígitos numéricos</p>
              </div>

              {/* 3. Deal ID (Col L) - Exact 8 numeric digits */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-slate-300 flex items-center gap-1.5">
                    <span>Deal ID (Col L) *</span>
                  </label>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      isDealIdValid
                        ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/60'
                        : 'bg-amber-950/80 text-amber-400 border border-amber-800/60'
                    }`}
                  >
                    {formData.dealId.length}/8 dígitos
                  </span>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500 font-mono text-xs">
                    #
                  </div>
                  <input
                    type="text"
                    maxLength={8}
                    inputMode="numeric"
                    placeholder="85890781"
                    value={formData.dealId}
                    onChange={(e) => handleNumericChange('dealId', e.target.value, 8)}
                    className="w-full bg-[#050c1a] border border-cyan-950 focus:border-cyan-500 rounded-lg pl-7 pr-3 py-2 text-xs font-mono text-white placeholder-slate-600 outline-none transition-all"
                  />
                </div>
                <p className="text-[10px] text-slate-500 font-mono">
                  Exactamente 8 dígitos numéricos (del BOM)
                </p>
              </div>

              {/* 4. Partner Identification (Col U) - Diseño HUD Simétrico */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-slate-300 flex items-center gap-1.5">
                    <span>Partner Identification (Col U) *</span>
                  </label>
                  {matchScore >= 90 ? (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/80 text-[#00ff9d] border border-emerald-500/40 shadow-[0_0_8px_rgba(0,255,157,0.2)]">
                      Match {Math.round(matchScore)}%
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700">
                      Manual
                    </span>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500 font-mono text-xs">
                    🪪
                  </div>
                  <input
                    type="text"
                    value={formData.partnerId}
                    onChange={(e) => handleTextChange('partnerId', e.target.value.toUpperCase())}
                    placeholder="Ej. XCL007919"
                    className={`w-full bg-[#050c1a] border rounded-lg pl-8 pr-3 py-2 text-xs font-mono text-white placeholder-slate-600 outline-none transition-all ${
                      matchScore >= 90
                        ? 'border-emerald-500/50 focus:border-emerald-400'
                        : 'border-cyan-950 focus:border-cyan-500'
                    }`}
                  />
                </div>
                {matchScore >= 90 ? (
                  <p className="text-[10px] text-[#00ff9d] font-mono truncate" title={`Auto-detectado: ${matchedNameDb}`}>
                    ✓ Auto-detectado: {matchedNameDb}
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-500 font-mono">
                    Buyer/Reseller Partner Identification (se inyecta en Col U)
                  </p>
                )}
              </div>

              {/* 5. Partner / Reseller Name (Col T & AI) - Inmutable desde el BOM */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">
                    Partner / Reseller Name (Col T y AI) <span className="text-rose-400">*</span>
                  </label>
                  <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-800/60">
                    Inmutable del BOM
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">
                    <Building className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    readOnly
                    placeholder="Ej. LOGICALIS CHILE S.A."
                    value={originalBomName || formData.partnerName || ''}
                    className="w-full bg-slate-950/70 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-300 font-medium cursor-not-allowed opacity-90 select-none"
                    title="El nombre del Reseller extraído del BOM es sagrado e inmutable para las columnas T y AI"
                  />
                </div>
                <p className="text-[10px] text-slate-500">Canal / Reseller original del BOM (preservado 100% en Col T y Col AI)</p>
              </div>

              {/* 6. End Customer Name (Col AP) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">
                    End Customer / Cliente Final (Col AP) <span className="text-rose-400">*</span>
                  </label>
                  {Boolean(rawBom.endUserName && formData.endCustomerName === rawBom.endUserName) && (
                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-800/60">
                      Auto-detectado del BOM
                    </span>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">
                    <Building className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    placeholder="Ej. BANCO DE CHILE"
                    value={formData.endCustomerName || ''}
                    onChange={(e) => handleTextChange('endCustomerName', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none transition-colors font-medium"
                  />
                </div>
                <p className="text-[10px] text-slate-500">Cliente final del Deal (asigna Col AP y nombre archivo)</p>
              </div>
            </div>

            {/* 7. End Customer Address 1 (Col AQ) */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                End Customer Address 1 (Col AQ) <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">
                  <MapPin className="w-3.5 h-3.5" />
                </span>
                <input
                  type="text"
                  placeholder="Ej. Chile o Dirección con comas"
                  value={formData.endCustomerAddress}
                  onChange={(e) => handleTextChange('endCustomerAddress', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none transition-colors"
                />
              </div>
              <p className="text-[10px] text-slate-500">
                Acepta comas libremente. Se sanitiza automáticamente con .trim() al exportar.
              </p>
            </div>

            {/* Partner Credit Semaphore & Related Groups / Branches Switcher for DSV Col U */}
            <PartnerCreditAndGroupBanner
              partnerName={formData.partnerName || originalBomName}
              preferredXcl={formData.partnerId || suggestedXcl}
              quoteAmountUsd={estimatedDsvTotalUsd}
              compact
              allowManualLookup
              contextLabel="DSV Col U"
              onSelectPartner={(entry) =>
                setFormData((prev) => ({
                  ...prev,
                  partnerId: entry.xclCode,
                }))
              }
            />

            {/* Standardized Live Filename Preview Card */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-blue-900/40 shadow-inner space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-400 flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" />
                  Nombre de Archivo a Descargar (Estandarizado)
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  NumerodeDEAL_DSV_partner_clientefinal_fecha.xlsx
                </span>
              </div>
              <div className="bg-slate-900 px-3 py-2 rounded-xl border border-slate-800 flex items-center justify-between text-xs font-mono text-emerald-400 font-bold break-all select-all">
                <span>{previewFilename}</span>
              </div>
            </div>
          </div>

          {/* Non-Blocking Warning Card */}
          {missingWarnings.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-start space-x-3 animate-in fade-in">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <strong className="font-bold text-amber-300 block">
                  Advertencias de Validación:
                </strong>
                <ul className="list-disc list-inside text-[11px] text-amber-200/80 space-y-0.5">
                  {missingWarnings.map((warn, i) => (
                    <li key={i}>{warn}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Success Message */}
          {successMessage && (
            <div className="p-3.5 rounded-2xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 text-xs flex items-center space-x-2.5 animate-in fade-in">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <span className="font-medium">{successMessage}</span>
            </div>
          )}
          {exportWarning && <p role="status" className="text-xs text-amber-300">{exportWarning}</p>}
          {Boolean(manualExcludedRows?.size) && (
            <p className="text-xs text-amber-300">Líneas excluidas para esta compra parcial ({manualExcludedRows?.size}). Puedes restaurarlas en la vista del BOM.</p>
          )}
          {stats.valid === 0 && <p className="text-xs text-amber-300">Incluye al menos una línea para exportar.</p>}
        </div>

        {/* Footer Actions */}
        <div className="p-6 border-t border-slate-800 bg-slate-900/80 flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cerrar
          </button>

          <button
            onClick={handleExportDsv}
            disabled={isGenerating || stats.valid === 0}
            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/25 flex items-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <Sparkles className="w-4 h-4 animate-spin" />
                <span>Generando Matriz DSV (48 Columnas)...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Descargar Plantilla DSV (48 Columnas)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Financial Discrepancy Resolution Modal */}
      <DsvDiscrepancyModal
        isOpen={isDiscrepancyModalOpen}
        discrepancies={pendingDiscrepancies}
        onResolve={handleResolveDiscrepancy}
        onCancel={handleCancelDiscrepancy}
      />
    </div>
  );
};
