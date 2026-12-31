// ============================================================================
// CISCO AUTOMATED - DEDICATED DSV GENERATOR VIEW WITH RIGHT-CLICK OVERRIDE
// ============================================================================

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  FileCheck,
  UploadCloud,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Sparkles,
  Info,
  Server,
  Layers,
  Wrench,
  RotateCcw,
  FolderSync,
  ChevronDown,
  ChevronUp,
  Plus,
} from 'lucide-react';
import type { RawBomParsedResult, RawBomItem } from './dsvBomParser';
import { parseDsvBomOffThread } from '../../core/workers/excelWorkerClient';

const sanitizeTrim = (val: unknown): string => String(val ?? '').trim();
import { sanitizeCsvCell } from '../../utils/exportSanitizers';
import { DsvModal } from './DsvModal';
import { isDesktopApp, saveDesktopBinaryFile } from '../../core/desktopBridge';
import { downloadBlobSafe } from '../../utils/downloadHelper';
import { createDsvPurchaseScope } from './dsvPurchaseScope';
import {
  isSaasIneligibleForDsv,
  isDefaultExcludedFromDsv,
  getDsvExclusionReason,
  calculateDsvPrices,
  calculateDsvReportedNetTotal,
  transformRawBomToDsv,
} from './dsvEngine';
import { SkuCategoryType, DsvModalFormData } from './types';
import { DsvIngestionView, ConsolidatedDealRecord } from './ingestion';
import { saveDsvToCloud, getCloudDsvs, CloudDsvRecord } from '../cloud';
import { syncBoOrderFromDsvRecord, detectBodegaFromDsvRows } from '../bo/boTrackingService';
import { useCurrentUserSession } from '../../core/stores/quoterActiveStore';
import { openDesktopFileDialog } from '../../core/desktopBridge';
import { useTableDensityAndZoom } from '../../hooks/useTableDensityAndZoom';
import { TableDensityZoomControls } from '../../components/TableDensityZoomControls';
import { formatShortUserFirstName } from '../../utils/userNameUtils';

interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  lineNumber: string;
  sku: string;
}

export const DsvView: React.FC = () => {
  const currentUser = useCurrentUserSession();
  const [rawBom, setRawBom] = useState<RawBomParsedResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [exportNotification, setExportNotification] = useState<string | null>(null);

  // Table Density & Visual Zoom States (Auto-Fit across resolutions without changing browser zoom)
  const {
    tableDensity,
    tableZoom,
    headPaddingClass,
    cellPaddingClass,
    zoomStyle,
    handleSetTableDensity,
    handleSetTableZoom,
  } = useTableDensityAndZoom({
    storageKeyPrefix: 'cisco_dsv',
  });

  // Manual Overrides Map: lineNumber -> SkuCategoryType
  const [overrides, setOverrides] = useState<Record<string, SkuCategoryType>>({});

  // Forced Inclusions for originally excluded/zero-value lines (P/N Descartados)
  const [forceIncludedLines, setForceIncludedLines] = useState<Set<string>>(new Set());
  const [manualExcludedRows, setManualExcludedRows] = useState<Set<number>>(new Set());
  const [isDiscardedExpanded, setIsDiscardedExpanded] = useState<boolean>(false);

  // Tab State: manual vs onedrive ingestion
  const [activeTab, setActiveTab] = useState<'manual' | 'onedrive'>('manual');
  const [ingestedFormData, setIngestedFormData] = useState<{ bom: RawBomParsedResult; defaults: Partial<DsvModalFormData> }>();
  const [draftId, setDraftId] = useState<string>();
  const [existingDsvs, setExistingDsvs] = useState<CloudDsvRecord[]>([]);

  // Cargar historial de DSVs para detección inteligente de duplicidad
  useEffect(() => {
    getCloudDsvs().then((res) => {
      if (res && res.data) {
        setExistingDsvs(res.data);
      }
    }).catch(() => {});
  }, []);

  // Detectar si el Deal ID o nombre de archivo ya fue procesado
  const duplicateRecord = useMemo(() => {
    if (!rawBom || existingDsvs.length === 0) return null;
    const currentDeal = (rawBom.dealIdFromBom || rawBom.authorizationNumber || '').trim().toUpperCase();
    const currentFile = (rawBom.fileName || '').trim().toLowerCase();

    const isGenericDeal =
      !currentDeal ||
      ['NA', 'N/A', 'NONE', 'PENDING', 'SO-PENDING', 'NULL', 'UNDEFINED', '0'].includes(currentDeal);

    const isGenericFile =
      !currentFile ||
      ['bom.xlsx', 'bom.xls', 'estimate.xlsx', 'estimate.xls', 'cotizacion.xlsx', 'cotizacion.xls'].includes(
        currentFile
      );

    return (
      existingDsvs.find((rec) => {
        if (!isGenericDeal && rec.dealId && rec.dealId.trim().toUpperCase() === currentDeal) {
          return true;
        }
        if (
          !isGenericFile &&
          rec.originalFileName &&
          rec.originalFileName.trim().toLowerCase() === currentFile
        ) {
          return true;
        }
        return false;
      }) || null
    );
  }, [rawBom, existingDsvs]);

  const handleGenerateFromRecord = async (record: ConsolidatedDealRecord) => {
    if (!record.cisco?.bomFile) {
      setErrorMessage('El registro no contiene el archivo BOM de Cisco (.xls / .xlsx).');
      return;
    }
    try {
      setIsProcessing(true);
      const parsed = await parseDsvBomOffThread(
        record.cisco.bomFile.fileBuffer,
        record.cisco.bomFile.fileName
      );
      setRawBom(parsed);
      setDraftId(undefined);
      setOverrides({});
      setForceIncludedLines(new Set());
      setManualExcludedRows(new Set());
      setIsDiscardedExpanded(false);
      setIngestedFormData({ bom: parsed, defaults: {
        dealId: record.dealId,
        po: record.jorge?.poNumber || '',
        so: record.jorge?.soNumber || '',
        endCustomerAddress: record.cisco.address?.street || 'Chile',
      } });
      setActiveTab('manual');
      setIsModalOpen(true);
    } catch (err: any) {
      setErrorMessage(`Error al procesar BOM consolidado: ${err?.message || 'Error desconocido'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Context Menu state
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    lineNumber: '',
    sku: '',
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Close context menu on outside click or scroll (active only when contextMenu is visible)
  useEffect(() => {
    if (!contextMenu.visible) return;

    const handleOutsideClick = () => {
      setContextMenu((prev) => ({ ...prev, visible: false }));
    };

    window.addEventListener('click', handleOutsideClick);
    window.addEventListener('scroll', handleOutsideClick, { passive: true, capture: true });

    return () => {
      window.removeEventListener('click', handleOutsideClick);
      window.removeEventListener('scroll', handleOutsideClick, true);
    };
  }, [contextMenu.visible]);

  const handleSelectBom = async () => {
    setErrorMessage(null);
    setExportNotification(null);

    const desktopRes = await openDesktopFileDialog();
    if (desktopRes) {
      if (desktopRes.success && desktopRes.buffer && desktopRes.filename) {
        setIsProcessing(true);
        try {
          const parsed = await parseDsvBomOffThread(desktopRes.buffer, desktopRes.filename);
          setRawBom(parsed);
          setDraftId(undefined);
          setIngestedFormData(undefined);
          setManualExcludedRows(new Set());
          setOverrides({});
          setForceIncludedLines(new Set());
          setIsDiscardedExpanded(false);
        } catch (err: any) {
          console.error('Error cargando BOM para DSV:', err);
          setErrorMessage(err?.message || 'Error cargando archivo Deal BOM.');
        } finally {
          setIsProcessing(false);
        }
      } else if (desktopRes.error && desktopRes.error !== 'Apertura cancelada') {
        setErrorMessage(desktopRes.error);
      }
      return;
    }

    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    setErrorMessage(null);
    setExportNotification(null);

    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseDsvBomOffThread(buffer, file.name);
      setRawBom(parsed);
      setDraftId(undefined);
      setIngestedFormData(undefined);
      setManualExcludedRows(new Set());
      setOverrides({});
      setForceIncludedLines(new Set());
      setIsDiscardedExpanded(false);
    } catch (err: any) {
      console.error('Error cargando BOM:', err);
      setErrorMessage(
        err?.message?.includes('central directory')
          ? 'El archivo seleccionado no es un libro Excel (.xlsx o .xls) válido.'
          : err?.message || 'Error al procesar el archivo Deal BOM.'
      );
    } finally {
      setIsProcessing(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleClearBom = () => {
    setRawBom(null);
    setDraftId(undefined);
    setIngestedFormData(undefined);
    setManualExcludedRows(new Set());
    setOverrides({});
    setForceIncludedLines(new Set());
    setIsDiscardedExpanded(false);
    setErrorMessage(null);
    setExportNotification(null);
  };

  const handleIncludeDiscardedLine = (lineNumber: string) => {
    const key = sanitizeTrim(lineNumber);
    setForceIncludedLines((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleExcludeLine = (lineNumber: string) => {
    const key = sanitizeTrim(lineNumber);
    setForceIncludedLines((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  const handleIncludeAllDiscarded = () => {
    if (!rawBom) return;
    setForceIncludedLines((prev) => {
      const next = new Set(prev);
      rawBom.items.forEach((item) => {
        if (!manualExcludedRows.has(item.rowIdx) && isDefaultExcludedFromDsv(item)) {
          next.add(sanitizeTrim(item.lineNumber));
        }
      });
      return next;
    });
  };

  const handleRestoreDefaultExclusions = () => {
    setForceIncludedLines(new Set());
  };

  const toggleManualExclusion = (rowIdx: number) => {
    const targetItem = rawBom?.items.find((it) => it.rowIdx === rowIdx);
    const willExclude = !manualExcludedRows.has(rowIdx);
    setManualExcludedRows((previous) => {
      const next = new Set(previous);
      if (next.has(rowIdx)) next.delete(rowIdx);
      else next.add(rowIdx);
      return next;
    });
    if (willExclude && targetItem?.lineNumber) {
      const lineKey = sanitizeTrim(targetItem.lineNumber);
      setForceIncludedLines((prev) => {
        if (!prev.has(lineKey)) return prev;
        const next = new Set(prev);
        next.delete(lineKey);
        return next;
      });
    }
    setExportNotification(null);
  };

  const handleDownloadDiscardedCsv = () => {
    if (discardedItems.length === 0) return;
    const headers = 'Línea,Part Number / SKU,Descripción,Cantidad,List Price (USD),Motivo de Exclusión\n';
    const rows = discardedItems
      .map((it) => {
        const line = sanitizeCsvCell(it.lineNumber);
        const sku = sanitizeCsvCell(it.ciscoSku || it.partNumber || '');
        const desc = sanitizeCsvCell(it.description || '');
        const reasonObj = getDsvExclusionReason(it);
        const reason = sanitizeCsvCell(reasonObj.label);
        return `${line},${sku},${desc},${it.qty || 0},${(it.listPrice || 0).toFixed(2)},${reason}`;
      })
      .join('\n');
    const cleanDeal = rawBom?.dealIdFromBom || rawBom?.authorizationNumber || 'DSV';
    const csvFilename = `PN_Descartados_DSV_Deal_${cleanDeal}.csv`;
    const csvContent = '\uFEFF' + headers + rows;
    if (isDesktopApp()) {
      saveDesktopBinaryFile(csvFilename, new TextEncoder().encode(csvContent), 'CSV P/N Descartados DSV');
      return;
    }
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    downloadBlobSafe(blob, csvFilename);
  };

  const handleRowContextMenu = (e: React.MouseEvent, lineNumber: string, sku: string) => {
    e.preventDefault();
    e.stopPropagation();

    const menuWidth = 220;
    const menuHeight = 160;
    let x = e.clientX;
    let y = e.clientY;

    if (x + menuWidth > window.innerWidth) {
      x = window.innerWidth - menuWidth - 10;
    }
    if (y + menuHeight > window.innerHeight) {
      y = window.innerHeight - menuHeight - 10;
    }

    setContextMenu({
      visible: true,
      x,
      y,
      lineNumber,
      sku,
    });
  };

  const handleApplyOverride = (newCategory: SkuCategoryType) => {
    if (!contextMenu.lineNumber) return;
    setOverrides((prev) => ({
      ...prev,
      [contextMenu.lineNumber]: newCategory,
    }));
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleResetOverride = () => {
    if (!contextMenu.lineNumber) return;
    setOverrides((prev) => {
      const copy = { ...prev };
      delete copy[contextMenu.lineNumber];
      return copy;
    });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleSaveDsvToCloud = async () => {
    if (!rawBom) return;
    setIsSavingCloud(true);
    setErrorMessage(null);
    try {
      const dealVal = rawBom.dealIdFromBom || rawBom.authorizationNumber || 'NA';
      const partnerVal = rawBom.resellerName || rawBom.items[0]?.resellerName || 'Intcomex Partner';
      const customerVal = rawBom.endUserName || rawBom.items[0]?.endUserName || 'Cliente Final';

      const summary = transformRawBomToDsv(
        rawBom,
        {
          so: '',
          po: 'PO-PENDING',
          dealId: dealVal,
          partnerId: partnerVal,
          endCustomerAddress: 'Chile',
          partnerName: partnerVal,
          endCustomerName: customerVal,
        },
        overrides,
        false,
        forceIncludedLines,
        manualExcludedRows,
      );
      if (!summary.rows.length) {
        setErrorMessage('Incluye al menos una línea para guardar el DSV.');
        return;
      }

      const totalReportedNet = calculateDsvReportedNetTotal(summary.rows);

      const res = await saveDsvToCloud({
        dealId: dealVal,
        soNumber: 'SO-PENDING',
        poNumber: 'PO-PENDING',
        partnerId: /^XCL[A-Z0-9]+$/i.test(partnerVal) ? partnerVal.toUpperCase() : '',
        resellerName: partnerVal,
        endCustomerName: customerVal,
        endCustomerAddress: 'Chile',
        originalFileName: rawBom.fileName,
        createdAt: new Date().toISOString(),
        creator: {
          username: currentUser?.username || 'anonymous',
          fullName: formatShortUserFirstName(currentUser?.full_name || 'Mauricio'),
          role: currentUser?.role || 'pm',
          email: currentUser?.email || '',
        },
        financialSummary: {
          totalReportedNetPrice: totalReportedNet,
          totalItems: summary.validDsvItems,
          discardedZeroItems: summary.discardedZeroItems,
        },
        items: summary.rows,
        purchaseScope: createDsvPurchaseScope({ source: rawBom.fileName, sourceRows: rawBom.items,
          excludedRows: manualExcludedRows, includedRows: summary.rows }),
        overrides,
      }, { draftId });

      if (res.success) {
        setDraftId(res.id);
        const resolvedBodega = detectBodegaFromDsvRows(summary.rows) || 'E1';
        // Sincronizar automáticamente la orden DSV con el Tablero de Tracking (bo_order_tracking)
        const rawPartnerForBo = (rawBom.resellerName || rawBom.items[0]?.resellerName || '').trim();
        const rawCustomerForBo = (rawBom.endUserName || rawBom.items[0]?.endUserName || '').trim();
        const tracking = await syncBoOrderFromDsvRecord({
          sourceDsvId: res.id,
          dealId: dealVal,
          poNumber: 'PO-PENDING',
          partnerName: rawPartnerForBo || undefined,
          endCustomerName: rawCustomerForBo || undefined,
          dsvCiscoCostUsd: totalReportedNet,
          itemsCount: summary.validDsvItems,
          bodegaDestino: resolvedBodega,
          dsvRows: summary.rows,
          author: formatShortUserFirstName(currentUser?.full_name || currentUser?.username || 'Mauricio'),
          notesComment: `Borrador DSV (${resolvedBodega}) para Deal ${dealVal} con ${summary.validDsvItems} ítems. SO pendiente.`,
        });

        const historyStatus = res.offlineQueued ? 'DSV guardado localmente y pendiente de sincronización.' : 'DSV guardado en el historial.';
        if (!tracking.success) {
          setErrorMessage(`${historyStatus} No se confirmó el registro en Tracking BO.`);
        } else {
          setExportNotification(`${historyStatus} Tracking BO ${tracking.offlineQueued ? 'guardado localmente' : 'actualizado'} con SO pendiente.`);
        }
      } else {
        setErrorMessage(`Error guardando en la nube: ${res.error}`);
      }
    } catch (err: any) {
      setErrorMessage(`Error guardando DSV en la nube: ${err?.message || 'Sin conexión'}`);
    } finally {
      setIsSavingCloud(false);
    }
  };

  // Compute dynamic valid and discarded items respecting forceIncludedLines
  const { validItems, discardedItems, excludedSaasItems } = useMemo(() => {
    if (!rawBom || !rawBom.items) return { validItems: [], discardedItems: [], excludedSaasItems: [] };
    const valid: Array<RawBomItem & { isForced?: boolean }> = [];
    const discarded: RawBomItem[] = [];
    const saasExcluded: RawBomItem[] = [];

    for (const item of rawBom.items) {
      if (manualExcludedRows.has(item.rowIdx)) continue;
      const lineKey = sanitizeTrim(item.lineNumber);
      const isExcluded = isDefaultExcludedFromDsv(item);
      const isForced = forceIncludedLines.has(lineKey);

      if (!isExcluded || isForced) {
        valid.push({ ...item, isForced: isExcluded && isForced });
      } else {
        discarded.push(item);
        if (isSaasIneligibleForDsv(item) && (item.listPrice || 0) > 0) {
          saasExcluded.push(item);
        }
      }
    }
    return { validItems: valid, discardedItems: discarded, excludedSaasItems: saasExcluded };
  }, [rawBom, forceIncludedLines, manualExcludedRows]);
  const manuallyExcludedItems = rawBom?.items.filter((item) => manualExcludedRows.has(item.rowIdx)) ?? [];

  return (
    <div className="space-y-6 animate-in fade-in duration-300 relative">
      {/* Hidden Web File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xls, .xlsx, .xlsm, .csv"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Standalone DSV Modal */}
      <DsvModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        rawBom={rawBom}
        overrides={overrides}
        initialFormData={ingestedFormData?.bom === rawBom ? ingestedFormData?.defaults : undefined}
        draftId={draftId}
        onDraftSaved={setDraftId}
        currentUser={currentUser}
        forceIncludedLines={forceIncludedLines}
        manualExcludedRows={manualExcludedRows}
        onToggleForceIncludeLine={(ln) => {
          if (forceIncludedLines.has(sanitizeTrim(ln))) {
            handleExcludeLine(ln);
          } else {
            handleIncludeDiscardedLine(ln);
          }
        }}
        onIncludeAllLines={handleIncludeAllDiscarded}
        onResetExclusions={handleRestoreDefaultExclusions}
        onSuccess={(filename) => {
          setExportNotification(`Archivo DSV preparado ${filename}`);
        }}
      />

      {/* Floating Context Menu for SKU Override */}
      {contextMenu.visible && (
        <div
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          className="fixed z-50 w-56 rounded-2xl bg-slate-900/95 backdrop-blur-md border border-slate-700 shadow-2xl p-1.5 text-xs text-slate-200 animate-in fade-in zoom-in-95 duration-100"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-2 border-b border-slate-800 text-[10px] text-slate-400 font-mono flex items-center justify-between">
            <span>Línea {contextMenu.lineNumber}</span>
            <span className="font-bold text-white truncate max-w-[100px]">{contextMenu.sku}</span>
          </div>

          <div className="py-1 space-y-0.5">
            <button
              onClick={() => handleApplyOverride('hardware')}
              className="w-full px-3 py-2 rounded-xl text-left hover:bg-emerald-950/70 hover:text-emerald-300 flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <Server className="w-3.5 h-3.5 text-emerald-400" />
              <span>Cambiar a Hardware</span>
            </button>

            <button
              onClick={() => handleApplyOverride('subscription')}
              className="w-full px-3 py-2 rounded-xl text-left hover:bg-blue-950/70 hover:text-blue-300 flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-blue-400" />
              <span>Cambiar a Suscripción</span>
            </button>

            <button
              onClick={() => handleApplyOverride('service')}
              className="w-full px-3 py-2 rounded-xl text-left hover:bg-purple-950/70 hover:text-purple-300 flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-purple-400" />
              <span>Cambiar a Servicio</span>
            </button>

            {overrides[contextMenu.lineNumber] && (
              <>
                <div className="h-px bg-slate-800 my-1" />
                <button
                  onClick={handleResetOverride}
                  className="w-full px-3 py-1.5 rounded-xl text-left hover:bg-rose-950/60 hover:text-rose-300 text-rose-400 flex items-center space-x-2 transition-colors cursor-pointer text-[11px]"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restablecer Detección Auto</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-3xl bg-slate-900/80 border border-slate-800 shadow-xl">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <FileCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-white tracking-tight flex items-center gap-2">
              <span>Generador Oficial DSV Cisco POS</span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-950 text-blue-300 border border-blue-700/40">
                48 Columnas (A - AV)
              </span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Transformación de Cisco Deal BOM (.xls / .xlsx) a la matriz oficial con estilos Calibri 11 y columnas Bill-To ocultas.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setActiveTab(activeTab === 'manual' ? 'onedrive' : 'manual')}
            className={`inline-flex items-center space-x-2 text-xs font-bold px-4 py-2.5 rounded-xl border shadow-lg transition-all cursor-pointer ${
              activeTab === 'onedrive'
                ? 'bg-indigo-600 border-indigo-500 text-white shadow-indigo-600/30'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
            title="Conectar carpetas cisco/ y jorge/ de OneDrive para ingesta automática de Deals"
          >
            <FolderSync className="w-4 h-4 text-indigo-400" />
            <span>{activeTab === 'onedrive' ? 'Modo Manual (BOM)' : 'Bandeja OneDrive'}</span>
          </button>

          {activeTab === 'manual' && (
            <button
              onClick={handleSelectBom}
              disabled={isProcessing}
              className="inline-flex items-center space-x-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl shadow-lg shadow-blue-600/30 transition-all cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>{rawBom ? 'Cambiar Deal BOM' : '1. Cargar Deal BOM (.xls/.xlsx)'}</span>
            </button>
          )}

          {activeTab === 'manual' && rawBom && (
            <>
              <button
                onClick={handleSaveDsvToCloud}
                disabled={isSavingCloud || isProcessing}
                className="inline-flex items-center space-x-2 text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white px-4 py-2.5 rounded-xl shadow-lg shadow-cyan-600/30 transition-all cursor-pointer disabled:opacity-50"
                title="Guardar orden DSV en la nube"
              >
                <UploadCloud className="w-4 h-4 text-cyan-100" />
                <span>{isSavingCloud ? 'Guardando...' : 'Guardar en la Nube'}</span>
              </button>

              <button
                onClick={() => setIsModalOpen(true)}
                className="inline-flex items-center space-x-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-xl shadow-lg shadow-blue-600/30 transition-all cursor-pointer animate-pulse"
              >
                <Download className="w-4 h-4" />
                <span>2. Generar DSV (48 Cols)</span>
              </button>

              <button
                onClick={handleClearBom}
                className="p-2.5 rounded-xl bg-rose-950/40 hover:bg-rose-950/80 text-rose-300 border border-rose-800/40 transition-colors cursor-pointer"
                title="Limpiar archivo cargado"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Notifications */}
      {duplicateRecord && (
        <div className="p-4 rounded-2xl bg-amber-950/80 border border-amber-500/50 text-amber-200 text-xs flex items-center justify-between gap-3 shadow-lg animate-in fade-in">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-amber-300 block">
                ⚠️ Advertencia de Duplicidad DSV
              </span>
              <p className="text-[11px] text-amber-200/80 mt-0.5">
                Este Deal ID ({duplicateRecord.dealId}) o archivo ({duplicateRecord.originalFileName}) ya fue procesado el{' '}
                {new Date(duplicateRecord.createdAt).toLocaleDateString('es-CL')} a las{' '}
                {new Date(duplicateRecord.createdAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })} por{' '}
                <strong className="text-white">{duplicateRecord.creator?.fullName || duplicateRecord.creator?.username || 'Usuario'}</strong>.
                {duplicateRecord.soNumber && ` (SO: ${duplicateRecord.soNumber})`}
                {duplicateRecord.poNumber && ` (PO: ${duplicateRecord.poNumber})`}.
                Verifica que no sea una orden duplicada antes de continuar.
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-amber-500/30 text-amber-300 font-bold shrink-0 border border-amber-500/40">
            YA PROCESADO
          </span>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-2xl bg-rose-950/80 border border-rose-600/50 text-rose-200 text-xs flex items-center space-x-3 shadow-lg">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {exportNotification && (
        <div className="p-4 rounded-2xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs font-bold flex items-center space-x-3 shadow-lg animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{exportNotification}</span>
        </div>
      )}

      {/* Main Content */}
      {activeTab === 'onedrive' ? (
        <DsvIngestionView
          onGenerateDsvForRecord={handleGenerateFromRecord}
          onBackToManual={() => setActiveTab('manual')}
        />
      ) : !rawBom ? (
        <div className="flex flex-col items-center justify-center p-12 bg-slate-900/40 border-2 border-dashed border-slate-800 rounded-3xl text-center space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400">
            <FileSpreadsheet className="w-8 h-8 text-blue-400" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">Carga un Cisco Deal BOM (.xls o .xlsx) para comenzar</h3>
            <p className="text-xs text-slate-400 max-w-md mt-1">
              Selecciona el archivo descargado de Cisco CCW (ej: <code>85890781_Cisco-Deal-BOM-Pricing-Details.xls</code>). Solo se exportarán los productos con precio de lista (Columna O &gt; $0).
            </p>
          </div>
          <button
            onClick={handleSelectBom}
            disabled={isProcessing}
            className="px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-xl shadow-blue-600/30 flex items-center space-x-2 transition-all cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{isProcessing ? 'Procesando BOM...' : 'Seleccionar Archivo Deal BOM (.xls / .xlsx)'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Archivo BOM</span>
              <span className="text-xs font-bold text-white mt-1 truncate" title={rawBom.fileName}>
                {rawBom.fileName}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Deal ID</span>
              <span className="text-xs font-mono font-bold text-blue-400 mt-1 truncate">
                {rawBom.dealIdFromBom || rawBom.authorizationNumber || 'No detectado'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Partner (Canal)</span>
              <span className="text-xs font-bold text-cyan-300 mt-1 truncate" title={rawBom.resellerName || rawBom.items[0]?.resellerName || 'No detectado'}>
                {rawBom.resellerName || rawBom.items[0]?.resellerName || 'No detectado'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Cliente Final</span>
              <span className="text-xs font-bold text-purple-300 mt-1 truncate" title={rawBom.endUserName || rawBom.items[0]?.endUserName || 'No detectado'}>
                {rawBom.endUserName || rawBom.items[0]?.endUserName || 'No detectado'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Válidos DSV</span>
              <span className="text-xs font-bold text-emerald-400 mt-1 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                <span>
                  {validItems.length}
                  {forceIncludedLines.size > 0 && (
                    <span className="text-[10px] text-amber-300 font-normal ml-1">
                      (+{forceIncludedLines.size} forzados)
                    </span>
                  )}
                </span>
              </span>
            </div>

            <div
              onClick={() => setIsDiscardedExpanded((prev) => !prev)}
              className="p-3.5 rounded-2xl bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-slate-700 flex flex-col cursor-pointer transition-colors"
              title="Haz clic para ver la lista de P/N descartados"
            >
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <span>Descartados</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    isDiscardedExpanded ? 'rotate-180' : ''
                  }`}
                />
              </span>
              <span className="text-xs font-bold text-rose-400 mt-1 truncate">
                {discardedItems.length} {discardedItems.length === 1 ? 'línea' : 'líneas'} ({excludedSaasItems.length > 0 ? `${excludedSaasItems.length} SaaS / $0.00` : '$0.00'})
              </span>
            </div>
          </div>

          {/* Alerta de SKUs SaaS / XaaS excluidos automáticamente (SAAS SKU NOT ELIGIBLE FOR DSV) */}
          {excludedSaasItems.length > 0 && (
            <div className="p-4 rounded-2xl bg-violet-950/40 border border-violet-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-violet-200 shadow-lg">
              <div className="flex items-start sm:items-center space-x-3">
                <AlertCircle className="w-5 h-5 text-violet-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <strong className="font-bold text-violet-200 block">
                    Protección Anti-Rechazo DSV: {excludedSaasItems.length} SKU(s) SaaS / XaaS excluidos automáticamente
                  </strong>
                  <span className="text-[11px] text-violet-300/90 leading-relaxed block">
                    Cisco DSV rechaza los ítems con <code className="px-1 py-0.5 rounded bg-violet-900/60 text-violet-200 font-mono">SKU IDENTIFIER = XAAS</code> (ej: <strong>{excludedSaasItems.map((s) => s.ciscoSku).join(', ')}</strong>) con el error <code className="px-1 py-0.5 rounded bg-rose-950/80 text-rose-300 font-mono">SAAS SKU NOT ELIGIBLE FOR DSV</code> (WPL $0.00). Si necesitas revisarlos o forzarlos manualmente, despliega la sección inferior.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDiscardedExpanded(true)}
                className="px-3 py-1.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/35 text-violet-200 border border-violet-500/40 font-bold text-[11px] transition-colors cursor-pointer shrink-0"
              >
                Ver Excluidos ({discardedItems.length})
              </button>
            </div>
          )}

          {/* Rules Explanation Badge */}
          <div className="p-4 rounded-2xl bg-blue-950/40 border border-blue-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-blue-200">
            <div className="flex items-center space-x-2">
              <Info className="w-4 h-4 text-blue-400 shrink-0" />
              <span>
                <strong>Tip:</strong> Haz <strong>clic derecho</strong> en cualquier fila para cambiar su categoría (Hardware, Suscripción o Servicio) y recalcular Col J y K al instante.
              </span>
            </div>
            <button
              onClick={() => setIsModalOpen(true)}
              className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md transition-all cursor-pointer shrink-0"
            >
              Generar DSV Excel (48 Cols)
            </button>
          </div>

          {/* Line Items Table with Right-Click */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="p-3 sm:p-4 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <span className="text-xs font-bold text-slate-300 block">
                  Vista Previa de Productos a Exportar ({validItems.length} filas continuas sin renumerar)
                </span>
                <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
                  Matriz 48 Columnas (A - AV) | Clic derecho para cambiar regla
                </span>
              </div>

              <TableDensityZoomControls
                density={tableDensity}
                onDensityChange={handleSetTableDensity}
                zoom={tableZoom}
                onZoomChange={handleSetTableZoom}
                colorTheme="amber"
              />
            </div>

            <div className="overflow-x-auto max-h-[520px] custom-scrollbar transition-all duration-200" style={zoomStyle}>
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 text-[11px] font-bold uppercase tracking-wider text-slate-400 sticky top-0 z-10 border-b border-slate-800">
                  <tr>
                    <th className={`${headPaddingClass} text-center w-14`}>Line # (D)</th>
                    <th className={headPaddingClass}>Cisco SKU (E)</th>
                    <th className={headPaddingClass}>Magic Key (M)</th>
                    <th className={`${headPaddingClass} text-center`}>Categoría (Clic Derecho)</th>
                    <th className={`${headPaddingClass} text-center`}>Duración</th>
                    <th className={`${headPaddingClass} text-center`}>Cant. (I)</th>
                    <th className={`${headPaddingClass} text-right`}>List Price (O)</th>
                    <th className={`${headPaddingClass} text-right text-amber-300`}>Col J (Rep. Unit)</th>
                    <th className={`${headPaddingClass} text-right text-indigo-300`}>Col K (Net Price)</th>
                    <th className={`${headPaddingClass} text-center w-20`}>Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {validItems.map((item) => {
                    const lineKey = item.lineNumber;
                    const itemOverride = overrides[lineKey];
                    const {
                      reportedProductUnitPrice,
                      reportedNetPrice,
                      effectiveCategory,
                      discrepancy,
                      unitListPriceFullTerm,
                      durationDisplay,
                      isPeriodicSubscription,
                    } = calculateDsvPrices(
                        item.ciscoSku,
                        item.listPrice,
                        item.distiDiscountPct,
                        item.durationMonths,
                        itemOverride,
                        {
                          durationNetPrice: item.durationNetPrice,
                          durationListPrice: item.durationListPrice,
                          distiDiscount: item.distiDiscount ?? item.distiDiscountPct,
                          description: item.description,
                          lineNumber: item.lineNumber,
                          partNumber: item.partNumber || item.ciscoSku,
                          qty: item.qty,
                          extendedListPrice: item.extendedListPrice,
                          unitNetPrice: item.unitNetPrice,
                          extendedNetPrice: item.extendedNetPrice,
                          skuIdentifier: item.skuIdentifier,
                          pricingTerm: item.pricingTerm,
                          billingModel: item.billingModel,
                          magicKey: item.magicKey,
                        }
                      );

                    const isManual = Boolean(itemOverride);

                    return (
                      <tr
                        key={item.rowIdx}
                        onContextMenu={(e) => handleRowContextMenu(e, item.lineNumber, item.ciscoSku)}
                        className={`hover:bg-slate-800/50 transition-colors cursor-context-menu select-none ${
                          item.isForced ? 'bg-amber-950/15' : ''
                        }`}
                        title="Haz clic derecho para cambiar entre Hardware, Suscripción o Servicio"
                      >
                        <td className={`${cellPaddingClass} text-center text-slate-400 font-semibold`}>{item.lineNumber}</td>
                        <td className={`${cellPaddingClass} font-bold text-white`}>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{item.ciscoSku}</span>
                            {item.isForced && (
                              <span
                                className="px-1.5 py-0.2 rounded text-[9px] bg-amber-950/90 text-amber-300 border border-amber-600/60 font-sans font-bold"
                                title="Este P/N tiene List Price $0.00 USD y fue forzado para ser incluido en el DSV"
                              >
                                + Forzado
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={`${cellPaddingClass} text-slate-400 text-[11px]`}>{item.magicKey || '-'}</td>
                        <td className={`${cellPaddingClass} text-center font-sans`}>
                          {effectiveCategory === 'service' ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                isManual
                                  ? 'bg-purple-900 text-purple-200 border border-purple-500'
                                  : 'bg-purple-950 text-purple-300 border border-purple-700/40'
                              }`}
                            >
                              <Wrench className="w-2.5 h-2.5" />
                              <span>Servicio {isManual ? '✎' : ''}</span>
                            </span>
                          ) : effectiveCategory === 'subscription' ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                isManual
                                  ? 'bg-blue-900 text-blue-200 border border-blue-500'
                                  : 'bg-blue-950 text-blue-300 border border-blue-700/40'
                              }`}
                            >
                              <Layers className="w-2.5 h-2.5" />
                              <span>Suscripción (-42%) {isManual ? '✎' : ''}</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                isManual
                                  ? 'bg-emerald-900 text-emerald-200 border border-emerald-500'
                                  : 'bg-emerald-950 text-emerald-300 border border-emerald-700/40'
                              }`}
                            >
                              <Server className="w-2.5 h-2.5" />
                              <span>Hardware (-42%) {isManual ? '✎' : ''}</span>
                            </span>
                          )}
                        </td>
                        <td className={`${cellPaddingClass} text-center text-slate-400`}>
                          {durationDisplay || (item.durationMonths > 0 ? `${item.durationMonths}m` : '-')}
                        </td>
                        <td className={`${cellPaddingClass} text-center font-bold text-white`}>{item.qty}</td>
                        <td className={`${cellPaddingClass} text-right text-slate-400`}>
                          ${unitListPriceFullTerm ? unitListPriceFullTerm.toFixed(2) : item.listPrice.toFixed(2)}
                          {isPeriodicSubscription && (
                            <span className="block text-[9px] text-blue-400 font-sans">
                              (x{item.durationMonths || 1}m)
                            </span>
                          )}
                        </td>
                        <td className={`${cellPaddingClass} text-right font-bold text-amber-300`}>
                          ${reportedProductUnitPrice.toFixed(2)}
                        </td>
                        <td className={`${cellPaddingClass} text-right font-bold text-indigo-300`}>
                          ${reportedNetPrice.toFixed(2)}
                          {discrepancy && (
                            <span
                              className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] bg-amber-950/80 text-amber-300 border border-amber-500/40 inline-block font-sans font-bold"
                              title={`Discrepancia detectada: Diferencia de $${discrepancy.difference.toFixed(2)} USD entre cálculo teórico ($${discrepancy.calculatedPrice.toFixed(2)}) y BOM Cisco ($${discrepancy.bomReportedPrice.toFixed(2)})`}
                            >
                              ⚠️ ±${discrepancy.difference.toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td className={`${cellPaddingClass} text-center font-sans`}>
                            <button
                              type="button"
                              onClick={() => toggleManualExclusion(item.rowIdx)}
                              aria-label={`Excluir línea ${item.lineNumber} ${item.ciscoSku} de esta compra`}
                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-950/60 hover:bg-rose-950/90 text-rose-300 border border-rose-800/40 transition-colors cursor-pointer"
                            >
                              Excluir
                            </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {manuallyExcludedItems.length > 0 && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs">
              <h3 className="font-semibold text-amber-300">Excluidos de esta compra ({manuallyExcludedItems.length})</h3>
              <ul className="mt-2 divide-y divide-slate-800">
                {manuallyExcludedItems.map((item) => (
                  <li key={item.rowIdx} className="flex items-center justify-between gap-3 py-2 text-slate-200">
                    <span>Línea {item.lineNumber} · {item.ciscoSku} · {item.qty} unidades</span>
                    <button type="button" onClick={() => toggleManualExclusion(item.rowIdx)}
                      aria-label={`Restaurar línea ${item.lineNumber} ${item.ciscoSku}`}
                      className="rounded-lg border border-slate-600 px-2 py-1 text-slate-200 hover:bg-slate-700">
                      Restaurar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* SECCIÓN DE P/N DESCARTADOS / EXCLUIDOS DEL DSV (ESTILO BO) */}
          <div className="border border-slate-800/80 rounded-3xl bg-slate-950/70 overflow-hidden shadow-xl">
            <div className="bg-slate-900/90 px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsDiscardedExpanded(!isDiscardedExpanded)}
                  className="flex items-center gap-2 text-xs font-bold text-slate-200 hover:text-white cursor-pointer transition-colors"
                >
                  {isDiscardedExpanded ? (
                    <ChevronUp className="w-4 h-4 text-blue-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                  <span>
                    P/N Descartados / Excluidos del DSV ($0.00 USD / SaaS XaaS)
                  </span>
                </button>
                <span className="text-[10px] bg-slate-800 text-slate-300 font-mono px-2.5 py-0.5 rounded-full border border-slate-700">
                  {discardedItems.length} {discardedItems.length === 1 ? 'línea excluida' : 'líneas excluidas'}
                </span>
                {forceIncludedLines.size > 0 && (
                  <span className="text-[10px] bg-amber-950/80 text-amber-300 font-mono px-2.5 py-0.5 rounded-full border border-amber-600/60 font-bold">
                    {forceIncludedLines.size} {forceIncludedLines.size === 1 ? 'forzado incluido en DSV' : 'forzados incluidos en DSV'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {discardedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadDiscardedCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl transition-colors cursor-pointer"
                    title="Descargar listado de P/N descartados en formato CSV"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-400" />
                    <span>Descargar CSV</span>
                  </button>
                )}

                {discardedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleIncludeAllDiscarded}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 rounded-xl transition-colors cursor-pointer"
                    title="Forzar la inclusión de todos los P/N descartados en la exportación DSV de 48 columnas"
                  >
                    <Plus className="w-3.5 h-3.5 text-amber-400" />
                    <span>Incluir Todos en DSV</span>
                  </button>
                )}

                {forceIncludedLines.size > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreDefaultExclusions}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-rose-950/40 hover:bg-rose-950/70 text-rose-300 border border-rose-800/40 rounded-xl transition-colors cursor-pointer"
                    title="Restablecer exclusiones por defecto (remover forzados)"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                    <span>Restablecer Exclusiones</span>
                  </button>
                )}
              </div>
            </div>

            {isDiscardedExpanded && (
              <div className="p-4">
                {discardedItems.length === 0 ? (
                  <div className="text-xs text-slate-400 text-center py-6 font-sans">
                    {forceIncludedLines.size > 0
                      ? 'Todos los P/N del BOM han sido incluidos en el DSV (se han forzado las líneas con $0.00 USD).'
                      : 'No hay líneas descartadas (todos los P/N del BOM tienen precio de lista mayor a $0 USD y están en la tabla principal de DSV).'}
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-800 rounded-2xl">
                    <table className="w-full text-left text-xs text-slate-300">
                      <thead className="bg-slate-900 text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="p-2.5 text-center w-20">Line # (D)</th>
                          <th className="p-2.5">Part Number / Cisco SKU (E)</th>
                          <th className="p-2.5">Descripción</th>
                          <th className="p-2.5 text-center w-16">Cant. (I)</th>
                          <th className="p-2.5 text-right w-28">List Price (O)</th>
                          <th className="p-2.5 text-center w-48">Motivo de Exclusión</th>
                          <th className="p-2.5 text-center w-36">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                        {discardedItems.map((dItem, dIdx) => {
                          const reason = getDsvExclusionReason(dItem);
                          const isSaasReason = reason.code === 'SAAS_NOT_ELIGIBLE';
                          const displayList =
                            dItem.durationListPrice && dItem.durationListPrice > 0
                              ? dItem.durationListPrice
                              : dItem.listPrice || 0;
                          return (
                            <tr key={dIdx} className="hover:bg-slate-900/50 transition-colors">
                              <td className="p-2.5 text-center text-slate-400 font-semibold">{dItem.lineNumber}</td>
                              <td className="p-2.5 font-bold text-white">{dItem.ciscoSku || dItem.partNumber}</td>
                              <td className="p-2.5 text-slate-400 truncate max-w-xs font-sans text-xs" title={dItem.description}>
                                {dItem.description || '-'}
                              </td>
                              <td className="p-2.5 text-center text-slate-300">{dItem.qty || 0}</td>
                              <td className={`p-2.5 text-right font-bold ${isSaasReason ? 'text-violet-300' : 'text-rose-300'}`}>
                                ${displayList.toFixed(2)}
                              </td>
                              <td className="p-2.5 text-center font-sans">
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                    isSaasReason
                                      ? 'bg-violet-950/70 text-violet-300 border-violet-700/60'
                                      : 'bg-rose-950/60 text-rose-300 border-rose-800/50'
                                  }`}
                                >
                                  {reason.label}
                                </span>
                              </td>
                              <td className="p-2.5 text-center font-sans">
                                <button
                                  type="button"
                                  onClick={() => handleIncludeDiscardedLine(dItem.lineNumber)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg transition-colors cursor-pointer"
                                  title="Forzar la inclusión de este P/N en la exportación DSV"
                                >
                                  <Plus className="w-3 h-3 text-amber-400" />
                                  <span>+ Incluir en DSV</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
