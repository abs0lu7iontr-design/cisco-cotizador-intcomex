// ============================================================================
// CISCO AUTOMATED v2.1 - DOWNLOAD MODAL (DESKTOP & CLEAN WEB SEPARATION)
// ============================================================================

import React, { useState, useEffect, useEffectEvent, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import {
  Download,
  FolderOpen,
  X,
  AlertCircle,
  CheckCircle2,
  FolderTree,
  ChevronDown,
  ChevronUp,
  Building2,
  Users2,
  FileText,
  Globe,
  Layers,
  Lock,
  Unlock,
  Cloud,
  Mail,
  FileSpreadsheet,
  Coins,
  Check,
  Printer,
  Package,
  Presentation,
  HardDrive,
  Shield,
} from 'lucide-react';
import type { EstimateExportGroupingOptions } from '../core/excelEngine';
import { getMotherLineKey } from '../core/calculations';
const ExecutiveSlideModal = lazy(() =>
  import('./ExecutiveSlideModal').then((m) => ({ default: m.ExecutiveSlideModal }))
);
const EmailSignatureSettingsModal = lazy(() =>
  import('./EmailSignatureSettingsModal').then((m) => ({ default: m.EmailSignatureSettingsModal }))
);
import { Settings } from 'lucide-react';
import { QuoteParameters, OverrideRuleType, EstimateHeaderInfo } from '../core/types';
import {
  fetchDailyOfficialChileanRates,
  getCachedDailyOfficialRates,
  getDefaultOfficialRatesSnapshot,
  snapshotToConversionRates,
} from '../core/chileanExchangeRateService';
import { generateQuotationFileName, resolveEffectiveQuoteRates } from '../core/exportUtils';
import { useCiscoAutomatedStore } from '../core/store';
import { estimateSaveFeedback } from '../modules/cloud/estimateSaveFeedback';
import { getLocalEstimatesCache } from '../modules/cloud/firestoreService';
import { canUserAccessEstimate, canWrite } from '../utils/accessControl';
import {
  isDesktopApp,
  saveDesktopBinaryFile,
  saveDesktopExcelFile,
  saveStructuredDesktopEstimate,
  openFolderInExplorer,
  openDesktopEmailClient,
} from '../core/desktopBridge';
import { copyHtmlAndTextToClipboard } from '../core/emailClipboardHelper';
import {
  categorizeEstimateItems,
  generateCommercialPdfHtml,
  generatePartnerEmailDraft,
  triggerPrintCommercialPdf,
  formatUSD,
  formatCLP,
} from '../modules/estimate';

interface DownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultPartner?: string;
  defaultClient?: string;
  defaultModel?: string;
  defaultFilename?: string;
  workbookBuffer: ArrayBuffer;
  rawWorkbookBuffer?: ArrayBuffer | null;
  params?: QuoteParameters;
  customOverrides?: Record<number, OverrideRuleType>;
  promoNetPrices?: Record<number, number>;
  headerInfo?: EstimateHeaderInfo;
  isRecalculated?: boolean;
  isOnlyLicensing?: boolean;
  onCloudSyncNotify?: (message: string, type: 'success' | 'error') => void;
}

export function DownloadModal({
  isOpen,
  onClose,
  defaultPartner,
  defaultClient,
  defaultModel = 'Cisco',
  defaultFilename,
  workbookBuffer,
  rawWorkbookBuffer,
  params = { internacionPct: 7.0, arancelPct: 6.0, margenPct: 5.0 },
  customOverrides,
  promoNetPrices,
  headerInfo,
  isRecalculated,
  isOnlyLicensing,
  onCloudSyncNotify,
}: DownloadModalProps) {
  const {
    saveCurrentEstimateToCloud,
    processedResult,
    estimateVersionNumber,
    estimateVersionTag,
    isClientMode,
    currentUser,
    activeEstimatePrivacy,
  } = useCiscoAutomatedStore();
  const isDesktop = isDesktopApp();
  const userCanWrite = canWrite(currentUser);

  const matchedCachedRecord = useMemo(() => {
    const estId = processedResult?.headerInfo?.estimateId || headerInfo?.estimateId || '';
    if (!isOpen || !estId || estId === 'NA') return null;
    const localCache = getLocalEstimatesCache().filter((e) =>
      canUserAccessEstimate(e, currentUser)
    );
    return (
      localCache.find(
        (e) => e.estimateId && e.estimateId !== 'NA' && e.estimateId.trim() === estId.trim()
      ) || null
    );
  }, [isOpen, processedResult?.headerInfo?.estimateId, headerInfo?.estimateId, currentUser]);

  const resolvedDefaultHistoryMode = useMemo<
    'cloud_public' | 'cloud_restricted' | 'local_only' | 'none'
  >(() => {
    if (processedResult?.preserveSavedPrices || !userCanWrite) return 'none';
    const src = activeEstimatePrivacy || matchedCachedRecord;
    if (!src) return 'cloud_public';
    if (src.isLocalOnly || src.storageScope === 'local_only' || src.privacyLevel === 'local_only') {
      return 'local_only';
    }
    if (src.isRestricted || src.privacyLevel === 'restricted') {
      return 'cloud_restricted';
    }
    return 'cloud_public';
  }, [processedResult?.preserveSavedPrices, userCanWrite, activeEstimatePrivacy, matchedCachedRecord]);

  const resolvedAllowedUsers = useMemo<string[] | undefined>(() => {
    if (Array.isArray(activeEstimatePrivacy?.allowedUsers) && activeEstimatePrivacy.allowedUsers.length > 0) {
      return activeEstimatePrivacy.allowedUsers;
    }
    if (Array.isArray(matchedCachedRecord?.allowedUsers) && matchedCachedRecord.allowedUsers.length > 0) {
      return matchedCachedRecord.allowedUsers;
    }
    return undefined;
  }, [activeEstimatePrivacy, matchedCachedRecord]);

  const isEstimateLocalOnly = Boolean(
    activeEstimatePrivacy?.isLocalOnly ||
    activeEstimatePrivacy?.storageScope === 'local_only' ||
    activeEstimatePrivacy?.privacyLevel === 'local_only'
  );

  const computeCorporateFilename = useCallback((
    pName?: string,
    cName?: string,
    mName?: string,
    currentParams?: QuoteParameters
  ) => {
    const activeParams = currentParams || params;
    const hasActiveCustomLines = Boolean(
      activeParams?.parameterMode === 'custom_lines' &&
      activeParams?.lineCustomParams &&
      Object.keys(activeParams.lineCustomParams).length > 0
    );
    const isRecalc = Boolean(
      isRecalculated ||
      hasActiveCustomLines ||
      (activeParams && ((!isOnlyLicensing && activeParams.internacionPct !== 7.0) || activeParams.margenPct !== 5.0)) ||
      (customOverrides && Object.keys(customOverrides).length > 0) ||
      (estimateVersionNumber > 1)
    );

    let tech = mName || defaultModel || 'Cisco';
    if (!mName && !defaultModel && defaultFilename) {
      const cleanBase = defaultFilename.replace(/\.[^/.]+$/, '');
      const parts = cleanBase.split(/[_.\s-]+/);
      if (parts.length >= 3 && !parts[2].match(/^(estimate|calc|recalc|int\d+|ma\d+|i\d+|m\d+|i\d+m\d+|\d+|v\d+)$/i)) {
        tech = parts[2];
      }
    }

    const effectiveRates = resolveEffectiveQuoteRates(activeParams, processedResult?.items);

    return generateQuotationFileName({
      partner: pName || defaultPartner || headerInfo?.companyName || 'Intcomex',
      customerName: cName || defaultClient || headerInfo?.customerName || 'Cliente',
      technologyOrFamily: tech,
      dealId: headerInfo?.dealId,
      estimateId: headerInfo?.estimateId || 'ESTIMATE',
      internacionPct: effectiveRates.internacionPct,
      marginPct: effectiveRates.marginPct,
      arancelPct: effectiveRates.arancelPct,
      isRecalculated: isRecalc,
      isOnlyLicensing,
      versionNumber: estimateVersionNumber,
      params: activeParams,
      items: processedResult?.items,
    });
  }, [
    params,
    isRecalculated,
    isOnlyLicensing,
    customOverrides,
    estimateVersionNumber,
    defaultModel,
    defaultFilename,
    defaultPartner,
    defaultClient,
    headerInfo?.companyName,
    headerInfo?.customerName,
    headerInfo?.dealId,
    headerInfo?.estimateId,
    processedResult?.items,
  ]);

  const [partnerName, setPartnerName] = useState(defaultPartner || headerInfo?.companyName || 'Intcomex');
  const [clientName, setClientName] = useState(defaultClient || headerInfo?.customerName || 'Cliente Final');
  const [modelName, setModelName] = useState(defaultModel || 'Cisco');
  const [isPartnerShareOpen, setIsPartnerShareOpen] = useState(false);
  const [partnerShareEmail, setPartnerShareEmail] = useState('');
  const getLiveLabelSnapshot = useEffectEvent(() => ({
    currentPartner: partnerName || defaultPartner || headerInfo?.companyName || 'Intcomex',
    currentClient: clientName || defaultClient || headerInfo?.customerName || 'Cliente Final',
    currentModel: modelName || defaultModel || 'Cisco',
  }));
  const [filename, setFilename] = useState(() =>
    computeCorporateFilename(defaultPartner, defaultClient, defaultModel, params)
  );

  // Export Format & Features
  const [exportFormat, setExportFormat] = useState<'unified' | 'by_line'>('unified');
  const [selectedLine, setSelectedLine] = useState<string>('ALL');
  const [showExecutiveSummary] = useState(false);
  const initialOfficialRates = snapshotToConversionRates(
    getCachedDailyOfficialRates(false) || getDefaultOfficialRatesSnapshot()
  );
  const [enableClp, setEnableClp] = useState(false);
  const [clpExchangeRate, setClpExchangeRate] = useState(initialOfficialRates.CLP);
  const [ufExchangeRate, setUfExchangeRate] = useState(initialOfficialRates.UF);

  // UI state
  const [showDetails, setShowDetails] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [historySaveMode, setHistorySaveMode] = useState<
    'cloud_public' | 'cloud_restricted' | 'local_only' | 'none'
  >('cloud_public');
  const [cloudSaveNote, setCloudSaveNote] = useState<string | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'local' | 'queued' | 'error'
  >('idle');
  const [lastExportedFile, setLastExportedFile] = useState<string>('');
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<{
    filepath?: string;
    folder?: string;
    message?: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Solution summary analysis (memoized para evitar recálculo en cada tecla del formulario)
  const activeLineScope = exportFormat === 'by_line' ? selectedLine : 'ALL';
  const { solutionSummary, effectiveRates, totalClp } = useMemo(() => {
    const activeItems = processedResult?.items || [];
    const summary = categorizeEstimateItems(activeItems, activeLineScope);
    const rates = resolveEffectiveQuoteRates(params, activeItems);
    return {
      solutionSummary: summary,
      effectiveRates: rates,
      totalClp: summary.grandTotal * clpExchangeRate,
    };
  }, [processedResult, activeLineScope, params, clpExchangeRate]);

  // Financial Safety Guardrails (< 4% margin or internacion — global, efectivo o por línea con hardware tangible)
  const hasCustomLowMargin =
    params.parameterMode === 'custom_lines' &&
    Object.values(params.lineCustomParams || {}).some((cfg) => cfg && Number(cfg.margenPct) < 4.0);
  const hasCustomLowInternacion =
    !isOnlyLicensing &&
    params.parameterMode === 'custom_lines' &&
    Object.entries(params.lineCustomParams || {}).some(([motherKey, cfg]) => {
      if (!cfg || Number(cfg.internacionPct) >= 4.0) return false;
      return (processedResult?.items || []).some(
        (it) => !it.isInfoRow && !it.isIntangible && getMotherLineKey(it.lineNumber) === motherKey
      );
    });
  const isGuardrailTriggered =
    params.margenPct < 4.0 ||
    effectiveRates.marginPct < 4.0 ||
    hasCustomLowMargin ||
    (!isOnlyLicensing &&
      (params.internacionPct < 4.0 || effectiveRates.internacionPct < 4.0 || hasCustomLowInternacion));
  const [guardrailConfirmed, setGuardrailConfirmed] = useState(false);
  const [isSlideModalOpen, setIsSlideModalOpen] = useState(false);
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);

  // Actualización reactiva en vivo del nombre de archivo al mover parámetros o cambiar de modo
  useEffect(() => {
    const { currentPartner, currentClient, currentModel } = getLiveLabelSnapshot();
    setFilename(computeCorporateFilename(currentPartner, currentClient, currentModel, params));
  }, [
    computeCorporateFilename,
    params,
  ]);

  const emailNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (emailNoticeTimerRef.current) clearTimeout(emailNoticeTimerRef.current);
    };
  }, []);
  const showTransientEmailNotice = (msg: string, ms: number) => {
    setEmailNotice(msg);
    if (emailNoticeTimerRef.current) clearTimeout(emailNoticeTimerRef.current);
    emailNoticeTimerRef.current = setTimeout(() => setEmailNotice(null), ms);
  };

  // Reset modal state completely every time the modal opens
  useEffect(() => {
    let active = true;
    if (isOpen) {
      setSaveSuccess(null);
      setErrorMessage(null);
      setEmailNotice(null);
      setIsSaving(false);
      setShowDetails(false);
      setShowPreview(false);
      setHistorySaveMode(resolvedDefaultHistoryMode);
      setCloudSaveNote(null);
      setCloudSyncStatus('idle');
      setLastExportedFile('');
      setGuardrailConfirmed(false);
      const initialPartner = defaultPartner || headerInfo?.companyName || 'Intcomex';
      const initialClient = defaultClient || headerInfo?.customerName || 'Cliente Final';
      const initialModel = defaultModel || 'Cisco';
      setPartnerName(initialPartner);
      setClientName(initialClient);
      setModelName(initialModel);
      setFilename(computeCorporateFilename(initialPartner, initialClient, initialModel, params));
      const cachedRates = getCachedDailyOfficialRates(false);
      if (cachedRates) {
        const conv = snapshotToConversionRates(cachedRates);
        setClpExchangeRate(conv.CLP);
        setUfExchangeRate(conv.UF);
      }
      fetchDailyOfficialChileanRates(false)
        .then((snap) => {
          if (active && snap) {
            const conv = snapshotToConversionRates(snap);
            setClpExchangeRate(conv.CLP);
            setUfExchangeRate(conv.UF);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [
    isOpen,
    defaultPartner,
    defaultClient,
    defaultModel,
    headerInfo?.companyName,
    headerInfo?.customerName,
    params,
    resolvedDefaultHistoryMode,
    computeCorporateFilename,
  ]);

  const handlePartnerChange = (val: string) => {
    setPartnerName(val);
    setFilename(computeCorporateFilename(val, clientName, modelName, params));
  };

  const handleClientChange = (val: string) => {
    setClientName(val);
    setFilename(computeCorporateFilename(partnerName, val, modelName, params));
  };

  const handleModelChange = (val: string) => {
    setModelName(val);
    setFilename(computeCorporateFilename(partnerName, clientName, val, params));
  };

  if (!isOpen) return null;

  const currentMonthName = new Intl.DateTimeFormat('es-CL', { month: 'long' }).format(new Date());
  const capitalizedMonth = currentMonthName.charAt(0).toUpperCase() + currentMonthName.slice(1);

  const getCleanFilename = () => {
    let fn = filename.trim();
    if (!fn.toLowerCase().endsWith('.xlsx')) fn += '.xlsx';
    return fn;
  };

  const sanitizeFolderName = (name: string) =>
    (name || '').trim().replace(/[\\/*?:"<>|]/g, '') || 'General';

  const groupingOptions: EstimateExportGroupingOptions = {
    groupByLine: exportFormat === 'by_line',
    selectedLine: exportFormat === 'by_line' ? selectedLine : 'ALL',
    showExecutiveSummary,
    enableClp,
    clpExchangeRate: enableClp ? clpExchangeRate : 0,
  };

  const getTargetBuffer = async (): Promise<ArrayBuffer> => {
    if (rawWorkbookBuffer && rawWorkbookBuffer.byteLength > 0) {
      const { generateOptimizedOffThread } = await import('../core/workers/excelWorkerClient');
      const { modifiedBuffer } = await generateOptimizedOffThread(
        rawWorkbookBuffer,
        params,
        getCleanFilename(),
        customOverrides,
        promoNetPrices,
        processedResult || undefined,
        groupingOptions
      );
      return modifiedBuffer;
    }
    if (
      workbookBuffer &&
      workbookBuffer.byteLength > 0 &&
      exportFormat === 'unified' &&
      !enableClp &&
      !showExecutiveSummary
    ) {
      return workbookBuffer;
    }
    // Síntesis oficial para cotizaciones de la nube o con opciones de agrupación/CLP
    if (processedResult) {
      const { synthesizeOfficialWorkbookOffThread } = await import('../core/workers/excelWorkerClient');
      return await synthesizeOfficialWorkbookOffThread(
        processedResult,
        params,
        customOverrides,
        groupingOptions
      );
    }
    throw new Error('No hay datos disponibles para generar la cotización.');
  };

  const inferMimeType = (name: string, explicitMime?: string): string => {
    if (explicitMime) return explicitMime;
    const lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.pptx')) {
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    }
    if (lower.endsWith('.csv')) return 'text/csv;charset=utf-8';
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  };

  const auditEstimateExport = () => void import('../modules/cloud/edgeFirestoreClient').then(({ recordCommercialFileEvent }) =>
    recordCommercialFileEvent('estimate-export'));

  // Universal binary download: Desktop native dialog on PyWebView, clean Blob download on Web
  const browserDownload = async (name: string, buffer: ArrayBuffer, mimeType?: string): Promise<string | null> => {
    if (isDesktop) {
      const res = await saveDesktopBinaryFile(name, buffer);
      if (res.cancelled) return null;
      if (res.success) {
        auditEstimateExport();
        return res.filePath || name;
      }
      throw new Error(res.error || 'No se pudo guardar el archivo en Desktop.');
    }
    const blob = new Blob([buffer], {
      type: inferMimeType(name, mimeType),
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    auditEstimateExport();
    return name;
  };

  // Synchronous-feel Persistence right after download (awaited before completing modal action)
  const persistToCloudAfterDownload = async (cleanFile: string) => {
    setLastExportedFile(cleanFile);
    if (!userCanWrite) {
      setCloudSyncStatus('idle');
      setCloudSaveNote(null);
      return;
    }
    if (processedResult?.preserveSavedPrices || historySaveMode === 'none') {
      setCloudSyncStatus('idle');
      setCloudSaveNote('🚫 Archivo descargado sin guardar en historial (modo privado).');
      return;
    }

    const isRestricted = historySaveMode === 'cloud_restricted';
    const isLocalOnly = historySaveMode === 'local_only';

    try {
      setCloudSyncStatus('syncing');
      setCloudSaveNote(
        isLocalOnly
          ? '💻 Guardando en almacenamiento local de este PC...'
          : '☁️ Subiendo respaldo al Historial Cloud...'
      );
      const cloudRes = await saveCurrentEstimateToCloud({
        partnerName: partnerName.trim() || defaultPartner || 'Intcomex',
        clientFinalName: clientName.trim() || defaultClient || 'Cliente Final',
        modelName: modelName.trim() || defaultModel || 'Cisco',
        originalFileName: cleanFile,
        isRestricted,
        isLocalOnly,
        storageScope: isLocalOnly ? 'local_only' : 'cloud',
        privacyLevel: isLocalOnly ? 'local_only' : isRestricted ? 'restricted' : 'public',
        allowedUsers: resolvedAllowedUsers,
        autoIncrementIfExisting: true,
      });
      const feedback = estimateSaveFeedback(cloudRes, {
        version: `v${estimateVersionNumber}`, restricted: isRestricted, privateLocal: isLocalOnly,
      });
      setCloudSyncStatus(feedback.kind);
      setCloudSaveNote(feedback.message);
      onCloudSyncNotify?.(feedback.message, feedback.kind === 'synced' || feedback.kind === 'local' ? 'success' : 'error');
    } catch (e: any) {
      console.warn('Auto cloud save warning:', e);
      const errText = `Archivo Excel exportado. No se pudo confirmar el guardado en el historial (${e?.message || 'revisa el estado de la sincronización'}).`;
      setCloudSyncStatus('error');
      setCloudSaveNote(errText);
      onCloudSyncNotify?.(errText, 'error');
    }
  };

  // Primary action: save into gravity_storage in Desktop, or standard download in Web
  const handleSave = async () => {
    setIsSaving(true);
    setErrorMessage(null);

    const cleanPartner = sanitizeFolderName(partnerName);
    const cleanClient = sanitizeFolderName(clientName);
    const cleanFile = getCleanFilename();

    try {
      const targetBuffer = await getTargetBuffer();

      if (isDesktop) {
        if (!partnerName.trim() || !clientName.trim()) {
          setErrorMessage('Por favor completa el Canal/Partner y el Cliente Final.');
          setIsSaving(false);
          return;
        }

        const res = await saveStructuredDesktopEstimate(
          cleanPartner,
          cleanClient,
          cleanFile,
          targetBuffer
        );
        if (res?.success) {
          auditEstimateExport();
          setSaveSuccess({
            filepath: res.filePath,
            folder: res.folder,
            message: `Guardado en: gravity_storage › ${cleanPartner} › ${cleanClient} › ${res.month || ''} › ${res.filename || cleanFile}`,
          });
          setIsSaving(false);
          void persistToCloudAfterDownload(cleanFile);
        } else {
          setErrorMessage(res?.error || 'Error guardando el archivo.');
          setIsSaving(false);
        }
      } else {
        await browserDownload(cleanFile, targetBuffer);
        setSaveSuccess({
          message: `Archivo '${cleanFile}' descargado exitosamente en tu carpeta de Descargas.`,
        });
        setIsSaving(false);
        void persistToCloudAfterDownload(cleanFile);
      }
    } catch (err: any) {
      console.error('Error exportando estimate:', err);
      setErrorMessage('Error al exportar: ' + (err?.message || 'Error desconocido'));
      setIsSaving(false);
    }
  };

  // Secondary action: choose custom location or direct download
  const handleChooseLocation = async () => {
    setIsSaving(true);
    setErrorMessage(null);
    const cleanFile = getCleanFilename();
    try {
      const targetBuffer = await getTargetBuffer();
      if (isDesktop) {
        const res = await saveDesktopExcelFile(cleanFile, targetBuffer);
        if (res?.success) {
          setSaveSuccess({ filepath: res.filePath, message: `Guardado en: ${res.filePath}` });
          setIsSaving(false);
          void persistToCloudAfterDownload(cleanFile);
        } else if (!res?.cancelled) {
          setErrorMessage(res?.error || 'Error al guardar.');
          setIsSaving(false);
        } else {
          setIsSaving(false);
        }
      } else {
        await browserDownload(cleanFile, targetBuffer);
        setSaveSuccess({ message: `Archivo '${cleanFile}' descargado exitosamente.` });
        setIsSaving(false);
        void persistToCloudAfterDownload(cleanFile);
      }
    } catch (err: any) {
      setErrorMessage('Error: ' + err?.message);
      setIsSaving(false);
    }
  };

  const handleOpenFolder = async () => {
    if (saveSuccess?.folder) {
      await openFolderInExplorer(saveSuccess.folder);
    }
  };

  // Idea 2: Exportación / Descarga en PDF Comercial Vectorial Nativo (pdf-lib) con respaldo de impresión
  const handleDownloadPdf = async () => {
    try {
      if (processedResult) {
        setIsSaving(true);
        const { generateCommercialPdfOffThread } = await import('../core/workers/excelWorkerClient');
        const { bytes, filename, pageCount } = await generateCommercialPdfOffThread(processedResult, params, {
          partnerName: partnerName.trim() || 'Intcomex',
          clientName: clientName.trim() || 'Cliente Final',
          currency: enableClp ? 'CLP' : 'USD',
          rates: { USD: 1, CLP: clpExchangeRate || initialOfficialRates.CLP, UF: ufExchangeRate || initialOfficialRates.UF },
          selectedLine: exportFormat === 'by_line' ? selectedLine : 'ALL',
          groupByLine: exportFormat === 'by_line',
        });
        const saved = await browserDownload(
          filename,
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
          'application/pdf'
        );
        if (saved) {
          setSaveSuccess({
            message: `PDF comercial vectorial '${saved}' (${pageCount} pág.) descargado exitosamente.`,
          });
        }
        return;
      }
      const html = generateCommercialPdfHtml({
        headerInfo,
        partnerName: partnerName.trim() || 'Intcomex',
        clientName: clientName.trim() || 'Cliente Final',
        summary: solutionSummary,
        groupingOptions,
      });
      triggerPrintCommercialPdf(html);
    } catch (err: any) {
      console.error('Error generando PDF:', err);
      setErrorMessage('No se pudo generar el PDF: ' + (err?.message || 'Error desconocido'));
    } finally {
      setIsSaving(false);
    }
  };

  // Idea 3: Botón 1-Clic para Redactar Correo al Partner en Outlook
  const handleEmailPartner = async () => {
    try {
      const { subject, bodyText, bodyHtml } = generatePartnerEmailDraft({
        partnerName: partnerName.trim() || 'Intcomex',
        clientName: clientName.trim() || 'Cliente Final',
        dealId: headerInfo?.dealId,
        estimateId: headerInfo?.estimateId,
        summary: solutionSummary,
        groupingOptions,
      });

      // 1. Copiar HTML enriquecido al portapapeles para pegado nativo en Outlook
      await copyHtmlAndTextToClipboard(bodyHtml, bodyText);

      // 2. Abrir Outlook nativo o enlace mailto
      const openedInDesktop = await openDesktopEmailClient('', '', subject, bodyText);
      if (!openedInDesktop) {
        const mailtoUrl = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
        window.location.assign(mailtoUrl);
      }

      showTransientEmailNotice('¡Borrador abierto en Outlook y formato enriquecido copiado al portapapeles!', 5000);
    } catch (err: any) {
      console.error('Error al redactar correo:', err);
      setErrorMessage('Error al preparar el correo: ' + (err?.message || 'Error desconocido'));
    }
  };

  // Exportación de Presentación PowerPoint (.pptx) editable vía pptxgenjs (lazy)
  const handleDownloadPptx = async () => {
    if (!processedResult) return;
    try {
      setIsSaving(true);
      const { generateExecutivePptxBuffer } = await import('../modules/estimate/nativeProposalExporter');
      const { buffer, filename, slideCount } = await generateExecutivePptxBuffer(processedResult, params, {
        partnerName: partnerName.trim() || 'Intcomex Partner',
        clientName: clientName.trim() || 'Cliente Final',
        currency: enableClp ? 'CLP' : 'USD',
        rates: { USD: 1, CLP: clpExchangeRate || initialOfficialRates.CLP, UF: ufExchangeRate || initialOfficialRates.UF },
        selectedLine: exportFormat === 'by_line' ? selectedLine : 'ALL',
        groupByLine: exportFormat === 'by_line',
      });
      const saved = await browserDownload(
        filename,
        buffer,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      if (saved) {
        setSaveSuccess({
          message: `Presentación PowerPoint '${saved}' (${slideCount} láminas) descargada con éxito.`,
        });
      }
    } catch (err: any) {
      console.error('Error generando PPTX:', err);
      setErrorMessage('No se pudo generar la presentación PowerPoint: ' + (err?.message || 'Error desconocido'));
    } finally {
      setIsSaving(false);
    }
  };

  // Exportación de Plantilla de Carga para ERP Intcomex
  const handleDownloadErpTemplate = async () => {
    if (!processedResult?.items) return;
    try {
      setIsSaving(true);
      const { generateErpTemplateOffThread } = await import('../core/workers/excelWorkerClient');
      const erpBuffer = await generateErpTemplateOffThread(
        processedResult.items,
        processedResult.headerInfo,
        partnerName.trim() || 'Intcomex',
        clientName.trim() || 'Cliente Final'
      );
      const erpFileName = `Plantilla_ERP_Intcomex_${processedResult.headerInfo?.dealId || 'Deal'}.xlsx`;
      const saved = await browserDownload(erpFileName, erpBuffer);
      if (saved) {
        setSaveSuccess({ message: `Plantilla ERP '${saved}' descargada exitosamente.` });
      }
    } catch (err: any) {
      console.error('Error generando plantilla ERP:', err);
      setErrorMessage('No se pudo exportar la plantilla ERP: ' + (err?.message || 'Error desconocido'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
      <div className="bg-slate-900 rounded-3xl shadow-2xl max-w-xl w-full border border-slate-800 overflow-hidden text-slate-200 animate-in fade-in zoom-in-95 duration-150 my-6">
        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-emerald-950 text-emerald-400 rounded-xl border border-emerald-500/30">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-black text-white flex items-center gap-2">
                Descargar Cotización
                <span className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                  v{estimateVersionNumber}
                </span>
              </h2>
              <p className="text-[10px] text-slate-400">
                Excel Optimizado CCW · PDF Comercial · Email Partner · Respaldo Cloud
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSaving || cloudSyncStatus === 'syncing'}
            className="text-slate-500 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 text-xs max-h-[82dvh] overflow-y-auto overscroll-contain">
          {/* Error Alert */}
          {errorMessage && (
            <div className="p-3 bg-rose-950/80 border border-rose-600/50 rounded-xl text-rose-200 flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Email Notification Alert */}
          {emailNotice && (
            <div className="p-3 bg-indigo-950/80 border border-indigo-500/50 rounded-xl text-indigo-200 flex items-center space-x-2 animate-in fade-in">
              <Check className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="text-[11px] font-medium">{emailNotice}</span>
            </div>
          )}

          {/* Success State */}
          {saveSuccess ? (
            <div
              className={`p-4 rounded-2xl space-y-3 border ${
                cloudSyncStatus === 'error'
                  ? 'bg-amber-950/35 border-amber-500/50'
                  : 'bg-emerald-950/40 border-emerald-500/40'
              }`}
            >
              <div
                className={`flex items-center space-x-2 font-bold text-sm ${
                  cloudSyncStatus === 'syncing'
                    ? 'text-cyan-300'
                    : cloudSyncStatus === 'error' || cloudSyncStatus === 'queued'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
                }`}
              >
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>
                  {cloudSyncStatus === 'syncing'
                    ? 'Archivo Descargado · Subiendo a la Nube...'
                    : cloudSyncStatus === 'error'
                    ? 'Archivo Descargado (Error al subir a la Nube)'
                    : cloudSyncStatus === 'queued'
                    ? 'Archivo descargado · Sincronización sin confirmar'
                    : historySaveMode === 'local_only' || historySaveMode === 'none'
                    ? '¡Archivo Exportado!'
                    : '¡Archivo Exportado y Sincronizado!'}
                </span>
              </div>
              <p className="text-slate-300 break-words font-mono text-[10px] leading-relaxed">
                {saveSuccess.message}
              </p>
              {cloudSaveNote && (
                <div
                  className={`p-2.5 rounded-xl border text-[10px] font-semibold flex items-center space-x-2 ${
                    cloudSyncStatus === 'error'
                      ? 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                      : cloudSyncStatus === 'queued' || historySaveMode === 'cloud_restricted'
                      ? 'bg-amber-950/50 border-amber-600/40 text-amber-300'
                      : 'bg-cyan-950/50 border-cyan-600/40 text-cyan-300'
                  }`}
                >
                  <Cloud className={`w-3.5 h-3.5 shrink-0 ${cloudSyncStatus === 'syncing' ? 'animate-pulse' : ''}`} />
                  <span role={cloudSyncStatus === 'error' ? 'alert' : 'status'}>{cloudSaveNote}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {saveSuccess.folder && isDesktop && (
                  <button
                    onClick={handleOpenFolder}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-bold text-[10px] flex items-center space-x-1.5 border border-slate-700 cursor-pointer transition-all"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>Abrir carpeta</span>
                  </button>
                )}
                {cloudSyncStatus === 'error' && lastExportedFile && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      setIsSaving(true);
                      await persistToCloudAfterDownload(lastExportedFile);
                      setIsSaving(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold text-[10px] cursor-pointer shadow-lg transition-all"
                  >
                    Reintentar subida a la Nube
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] cursor-pointer shadow-lg transition-all"
                >
                  {cloudSyncStatus === 'syncing' ? 'Listo (subiendo en 2° plano)' : 'Listo'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Selector de Modo de Exportación (Continuo vs Agrupado) */}
              <div className="p-3 bg-slate-950/90 border border-slate-800 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-400" />
                    Estructura del Archivo Excel
                  </span>
                  {exportFormat === 'by_line' && solutionSummary.motherLines.length > 1 && (
                    <select
                      value={selectedLine}
                      onChange={(e) => setSelectedLine(e.target.value)}
                      className="bg-slate-900 border border-slate-700 text-white text-[10px] rounded-lg px-2 py-1 font-semibold focus:outline-none focus:border-indigo-500"
                    >
                      <option value="ALL">Todas las Líneas ({solutionSummary.motherLines.length})</option>
                      {solutionSummary.motherLines.map((m) => (
                        <option key={m.motherKey} value={m.motherKey}>
                          Solo Línea {m.motherKey} ({m.items.length} ítems)
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExportFormat('unified')}
                    className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                      exportFormat === 'unified'
                        ? 'bg-indigo-950/70 border-indigo-500/80 text-white shadow-sm'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-[11px]">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Continuo Estándar</span>
                    </div>
                    <p className="text-[9.5px] text-slate-400 mt-1 leading-snug">
                      Formato clásico CCW secuencial (1.0, 1.1, 2.0...) con total general único.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportFormat('by_line')}
                    className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                      exportFormat === 'by_line'
                        ? 'bg-indigo-950/70 border-indigo-500/80 text-white shadow-sm'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-[11px]">
                      <Layers className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Agrupado por Líneas</span>
                    </div>
                    <p className="text-[9.5px] text-slate-400 mt-1 leading-snug">
                      Bloques por Línea Madre con subtotales nativos <code className="text-indigo-300">=SUM(...)</code> por OC.
                    </p>
                  </button>
                </div>
              </div>

              {/* Opción Comercial: Valor Referencial CLP */}
              <div className="w-full">
                <div className="p-2.5 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enableClp}
                        onChange={(e) => setEnableClp(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-emerald-600 focus:ring-0 cursor-pointer"
                      />
                      <span className="text-[10px] font-semibold text-slate-300 flex items-center gap-1">
                        <Coins className="w-3 h-3 text-emerald-400" />
                        Moneda Local CLP
                      </span>
                    </label>
                    {enableClp && (
                      <div className="flex items-center gap-1">
                        <span className="text-[9px] text-slate-400">T/C: $</span>
                        <input
                          type="number"
                          value={clpExchangeRate}
                          onChange={(e) => setClpExchangeRate(Number(e.target.value) || 0)}
                          className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-white font-mono text-right focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    )}
                  </div>
                  {enableClp && (
                    <div className="text-[9.5px] text-emerald-400 font-mono font-medium pl-5">
                      ≈ {formatCLP(totalClp)} CLP + IVA
                    </div>
                  )}
                </div>
              </div>

              {/* Idea 5: Previsualización Rápida en el Modal */}
              <div className="border border-slate-800 rounded-2xl overflow-hidden bg-slate-950/70">
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 hover:bg-slate-800/50 text-slate-300 transition-colors cursor-pointer text-[10px] font-bold"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="w-3.5 h-3.5 text-indigo-400" />
                    Vista Previa de la Propuesta ({solutionSummary.totalQty} und. · {formatUSD(solutionSummary.grandTotal)})
                  </span>
                  {showPreview ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                {showPreview && (
                  <div className="p-3.5 pt-0 space-y-3 border-t border-slate-800/80 animate-in fade-in duration-150">
                    {/* Summary Card */}
                    <div className="pt-3">
                      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold uppercase">Total Solución ({solutionSummary.totalQty} und.)</div>
                          <div className="text-base font-black text-white mt-0.5">
                            {formatUSD(solutionSummary.grandTotal)} <span className="text-[10px] font-normal text-slate-400">USD</span>
                          </div>
                        </div>
                        {enableClp && (
                          <div className="text-right">
                            <div className="text-[9px] text-emerald-400 font-bold uppercase">Referencial CLP + IVA</div>
                            <div className="text-sm font-bold text-emerald-300 font-mono mt-0.5">
                              {formatCLP(totalClp)} CLP
                            </div>
                            <div className="text-[8.5px] text-slate-500 font-mono">(T/C: ${clpExchangeRate})</div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Desglose por Línea Madre si hay varias */}
                    {solutionSummary.motherLines.length > 1 && (
                      <div className="space-y-1.5">
                        <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">
                          Líneas Madre Detectadas (Subtotales por OC):
                        </div>
                        <div className="space-y-1 max-h-32 overflow-y-auto">
                          {solutionSummary.motherLines.map((m) => (
                            <div
                              key={m.motherKey}
                              className="flex items-center justify-between p-2 rounded-lg bg-slate-900/80 border border-slate-800/80 text-[10px]"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-indigo-300">Línea {m.motherKey}</span>
                                <span className="text-[9px] text-slate-400">{m.typeBadge}</span>
                                <span className="text-[9px] text-slate-500">({m.totalQty} und.)</span>
                              </div>
                              <span className="font-bold text-white">{formatUSD(m.subtotal)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Commercial rates badges (ocultas en Modo Presentación Cliente) */}
                    {!isClientMode && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[9px] text-slate-400 pt-1">
                        <span className="bg-slate-900 border border-slate-800 px-2 py-0.5 rounded-md font-mono">
                          Internación: <strong className="text-white">{effectiveRates.internacionPct}%</strong>
                        </span>
                        <span className="bg-slate-900 border border-slate-800 px-2 py-0.5 rounded-md font-mono">
                          Margen: <strong className="text-white">{effectiveRates.marginPct}%</strong>
                        </span>
                        <span className="bg-slate-900 border border-slate-800 px-2 py-0.5 rounded-md font-mono">
                          Arancel: <strong className="text-white">{effectiveRates.arancelPct}%</strong>
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Path / Storage Info */}
              {isDesktop ? (
                <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <FolderTree className="w-3 h-3 text-indigo-400" />
                    Ruta de guardado (App Local):
                  </span>
                  <div className="font-mono text-[10px] text-emerald-300 break-all leading-tight">
                    gravity_storage /{' '}
                    <strong className="text-white">{partnerName || 'canal'}</strong> /{' '}
                    <strong className="text-white">{clientName || 'cliente'}</strong> /{' '}
                    <strong className="text-indigo-300">{capitalizedMonth}</strong> /{' '}
                    <span className="text-amber-300">{getCleanFilename()}</span>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1">
                    <Globe className="w-3 h-3" />
                    Descarga Web Directa + Respaldo Cloud
                  </span>
                  <div className="font-mono text-[10px] text-slate-300 break-all leading-tight">
                    El archivo <strong className="text-amber-300">{getCleanFilename()}</strong> se descargará en <strong className="text-emerald-400">Descargas</strong>.
                  </div>
                </div>
              )}

              {/* Cloud / Local Visibility & Privacy Controls */}
              {!processedResult?.preserveSavedPrices && userCanWrite && <div className="p-3 bg-slate-950/90 border border-slate-800 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-cyan-400" />
                    Destino y Privacidad de la Cotización
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHistorySaveMode('cloud_public')}
                    className={`p-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                      historySaveMode === 'cloud_public'
                        ? 'bg-cyan-950/80 text-cyan-300 border-cyan-500 shadow-sm'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <Unlock className="w-3 h-3 text-cyan-400" />
                    <span>Nube Pública 🌐</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHistorySaveMode('cloud_restricted')}
                    className={`p-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                      historySaveMode === 'cloud_restricted'
                        ? 'bg-amber-950/80 text-amber-300 border-amber-500 shadow-sm'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <Lock className="w-3 h-3 text-amber-400" />
                    <span>Nube Restringida 🔒</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHistorySaveMode('local_only')}
                    className={`p-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                      historySaveMode === 'local_only'
                        ? 'bg-purple-950/80 text-purple-300 border-purple-500 shadow-sm'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <HardDrive className="w-3 h-3 text-purple-400" />
                    <span>Solo en este PC 💻</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHistorySaveMode('none')}
                    className={`p-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer flex items-center justify-center space-x-1.5 ${
                      historySaveMode === 'none'
                        ? 'bg-rose-950/80 text-rose-300 border-rose-500 shadow-sm'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <X className="w-3 h-3 text-rose-400" />
                    <span>Sin Guardar Historial 🚫</span>
                  </button>
                </div>

                <p className="text-[10px] text-slate-400 leading-relaxed">
                  {historySaveMode === 'cloud_public' &&
                    '🌐 Visible con todos los márgenes y montos para el equipo en Historial Cloud.'}
                  {historySaveMode === 'cloud_restricted' &&
                    '🔒 Subida a la nube con margen e internación protegidos. Requiere solicitarte permiso para ver montos.'}
                  {historySaveMode === 'local_only' &&
                    '💻 Guardada exclusivamente en el almacenamiento interno de este PC. NO se comparte en la nube.'}
                  {historySaveMode === 'none' &&
                    '🚫 Se descarga el archivo Excel sin guardar copias ni historial en el sistema.'}
                </p>
              </div>}

              {/* Collapsible Details Form */}
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-800/60 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer text-[10px] font-semibold"
              >
                <span>Editar nombre de archivo y detalles</span>
                {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showDetails && (
                <div className="space-y-3 animate-in fade-in slide-in-from-top-1 duration-150">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-indigo-400" />
                      Canal / Partner
                    </label>
                    <input
                      type="text"
                      value={partnerName}
                      onChange={(e) => handlePartnerChange(e.target.value)}
                      placeholder="ej. Intcomex, Logicalis, Sonda"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Users2 className="w-3 h-3 text-emerald-400" />
                      Cliente Final
                    </label>
                    <input
                      type="text"
                      value={clientName}
                      onChange={(e) => handleClientChange(e.target.value)}
                      placeholder="ej. Banco de Chile, Cencosud"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Layers className="w-3 h-3 text-cyan-400" />
                      Modelo de Equipos / Familia
                    </label>
                    <input
                      type="text"
                      value={modelName}
                      onChange={(e) => handleModelChange(e.target.value)}
                      placeholder="ej. 7x, C9200, Catalyst, Meraki"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <FileText className="w-3 h-3 text-purple-400" />
                      Nombre del Archivo
                    </label>
                    <input
                      type="text"
                      value={filename}
                      onChange={(e) => setFilename(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono placeholder-slate-600 focus:outline-none focus:border-purple-500"
                    />
                  </div>
                </div>
              )}

              {/* Financial Safety Guardrail Alert (< 4% margin or internacion) */}
              {isGuardrailTriggered && (
                <div className="p-3.5 bg-amber-950/40 border border-amber-500/50 rounded-2xl space-y-2 animate-in fade-in duration-200">
                  <div className="flex items-center space-x-2 text-amber-300 font-bold text-xs">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Guardarraíl de Seguridad Financiera (Umbral Mínimo 4.0%)</span>
                  </div>
                  <p className="text-[11px] text-amber-200/90 leading-relaxed">
                    {(params.margenPct < 4.0 || effectiveRates.marginPct < 4.0 || hasCustomLowMargin) &&
                      `• Margen (${Math.min(params.margenPct, effectiveRates.marginPct).toFixed(1)}%${hasCustomLowMargin ? ' / líneas personalizadas' : ''}) inferior al 4.0% mínimo corporativo. `}
                    {!isOnlyLicensing &&
                      (params.internacionPct < 4.0 || effectiveRates.internacionPct < 4.0 || hasCustomLowInternacion) &&
                      `• Internación (${Math.min(params.internacionPct, effectiveRates.internacionPct).toFixed(1)}%${hasCustomLowInternacion ? ' / líneas personalizadas' : ''}) inferior al 4.0% mínimo para hardware.`}
                  </p>
                  <label className="flex items-center space-x-2 pt-1 border-t border-amber-500/30 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={guardrailConfirmed}
                      onChange={(e) => setGuardrailConfirmed(e.target.checked)}
                      className="rounded border-amber-500 text-amber-500 focus:ring-0 cursor-pointer"
                    />
                    <span className="text-[11px] font-bold text-amber-300">
                      Confirmo que esta tasa inferior al 4.0% cuenta con aprobación formal de jefatura.
                    </span>
                  </label>
                </div>
              )}

              {/* Action Buttons Toolbar */}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                {/* Secondary Action Row: Email Partner + PDF + ERP + Slide */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {/* Idea 3: Redactar Correo al Partner en Outlook */}
                  <button
                    type="button"
                    disabled={isSaving || (isGuardrailTriggered && !guardrailConfirmed)}
                    onClick={handleEmailPartner}
                    className="px-2.5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 text-indigo-300 font-bold text-[10px] border border-indigo-500/40 hover:border-indigo-500 flex items-center justify-center space-x-1.5 cursor-pointer transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Generar correo con tablas formateadas para Microsoft Outlook"
                  >
                    <Mail className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span>Correo Outlook</span>
                  </button>

                  {/* Idea 2: Descargar PDF Comercial */}
                  <button
                    type="button"
                    disabled={isSaving || (isGuardrailTriggered && !guardrailConfirmed)}
                    onClick={handleDownloadPdf}
                    className="px-2.5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 text-rose-300 font-bold text-[10px] border border-rose-500/40 hover:border-rose-500 flex items-center justify-center space-x-1.5 cursor-pointer transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Exportar propuesta comercial con membrete Intcomex en PDF"
                  >
                    <Printer className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>PDF Comercial</span>
                  </button>

                  {/* Idea 9: Plantilla ERP Intcomex */}
                  <button
                    type="button"
                    disabled={isSaving || (isGuardrailTriggered && !guardrailConfirmed)}
                    onClick={handleDownloadErpTemplate}
                    className="px-2.5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 text-cyan-300 font-bold text-[10px] border border-cyan-500/40 hover:border-cyan-500 flex items-center justify-center space-x-1.5 cursor-pointer transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Exportar archivo Excel formateado para carga masiva en ERP Intcomex"
                  >
                    <Package className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>Plantilla ERP</span>
                  </button>

                  {/* Idea 10: Lámina Resumen Ejecutivo */}
                  <button
                    type="button"
                    disabled={isGuardrailTriggered && !guardrailConfirmed}
                    onClick={() => setIsSlideModalOpen(true)}
                    className="px-2.5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 text-amber-300 font-bold text-[10px] border border-amber-500/40 hover:border-amber-500 flex items-center justify-center space-x-1.5 cursor-pointer transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Ver lámina de presentación ejecutiva de alta resolución"
                  >
                    <Presentation className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Lámina Slide</span>
                  </button>

                  {/* Diapositivas PowerPoint (.pptx) */}
                  <button
                    type="button"
                    disabled={isSaving || (isGuardrailTriggered && !guardrailConfirmed)}
                    onClick={handleDownloadPptx}
                    className="px-2.5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 text-orange-300 font-bold text-[10px] border border-orange-500/40 hover:border-orange-500 flex items-center justify-center space-x-1.5 cursor-pointer transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Descargar presentación editable en PowerPoint (.pptx) de 16:9 widescreen"
                  >
                    <Presentation className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    <span>PPTX Slide</span>
                  </button>
                </div>

                {/* Enlace rápido para Portal Partner Compartible + Firma Outlook */}
                <div className="space-y-2 px-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={isSaving || !processedResult || historySaveMode === 'local_only' || isEstimateLocalOnly ||
                        (exportFormat === 'by_line' && selectedLine !== 'ALL') || (isGuardrailTriggered && !guardrailConfirmed)}
                      onClick={() => {
                        setErrorMessage(null);
                        setIsPartnerShareOpen((prev) => !prev);
                      }}
                      className="min-h-[40px] text-[11px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer underline disabled:opacity-50"
                      title="Generar enlace firmado de solo lectura (sin costos ni márgenes) válido por 14 días"
                    >
                      <span>Generar Enlace Portal Partner (Solo Venta)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSignatureModalOpen(true)}
                      className="min-h-[40px] text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer underline"
                    >
                    <Settings className="w-3 h-3 text-indigo-400" />
                    <span>Personalizar Firma y Condiciones para Outlook</span>
                  </button>
                  </div>

                  {isPartnerShareOpen && (
                    <div className="p-3 rounded-xl bg-slate-950/90 border border-emerald-500/35 space-y-2">
                      <label className="block text-[11px] font-bold text-emerald-300">
                        Correo autorizado del partner (se enviará verificación OTP antes de mostrar precios):
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          placeholder="contacto@partner.cl"
                          value={partnerShareEmail}
                          onChange={(e) => setPartnerShareEmail(e.target.value)}
                          className="flex-1 min-h-[44px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-base sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          disabled={isSaving || !partnerShareEmail.trim()}
                          onClick={async () => {
                            if (!processedResult) return;
                            const recipientEmail = partnerShareEmail.trim();
                            if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipientEmail)) {
                              setErrorMessage('Ingresa un correo válido para la confirmación del partner.');
                              return;
                            }
                            try {
                              setIsSaving(true);
                              setErrorMessage(null);
                              const { getEdgeSessionHeaders, getEdgeSessionToken } = await import('../modules/security/edgeSessionService');
                              let sourceId = '';
                              let versionTag = '';
                              if (processedResult.preserveSavedPrices) {
                                if (isEstimateLocalOnly) {
                                  setErrorMessage('Esta cotización es solo local en este PC. Súbela primero a la nube para generar un enlace de Portal Partner.');
                                  return;
                                }
                                sourceId =
                                  activeEstimatePrivacy?.sourceId ||
                                  (matchedCachedRecord && !matchedCachedRecord.isLocalOnly ? matchedCachedRecord.id || '' : '');
                                versionTag =
                                  activeEstimatePrivacy?.versionTag ||
                                  estimateVersionTag ||
                                  (estimateVersionNumber === 0 ? 'v0_RAW' : `v${estimateVersionNumber}`);
                                if (!sourceId || !versionTag) {
                                  setErrorMessage('No se encontró la revisión sincronizada en la nube para esta cotización guardada.');
                                  return;
                                }
                              } else {
                                const isRestrictedShare = historySaveMode !== 'cloud_public';
                                const saved = await saveCurrentEstimateToCloud({
                                  partnerName: partnerName.trim() || 'Partner Intcomex',
                                  clientFinalName: clientName.trim() || 'Cliente Final',
                                  modelName: modelName.trim() || 'Cisco',
                                  privacyLevel: isRestrictedShare ? 'restricted' : 'public',
                                  isRestricted: isRestrictedShare,
                                  allowedUsers: resolvedAllowedUsers,
                                  autoIncrementIfExisting: true,
                                });
                                if (!saved.success || saved.syncStatus !== 'SYNCED' || !saved.id || !saved.versionTag) {
                                  setErrorMessage(saved.error || 'Sincroniza la revisión comercial antes de compartirla.');
                                  return;
                                }
                                sourceId = saved.id;
                                versionTag = saved.versionTag;
                              }
                              const partnerPayload = {
                                sourceId, versionTag, recipientEmail,
                                currency: enableClp ? 'CLP' : 'USD',
                                usdToClp: clpExchangeRate || initialOfficialRates.CLP,
                                ufToClp: ufExchangeRate || initialOfficialRates.UF,
                                ttlDays: 14,
                              };
                              let data: any = null;
                              let isOk = false;
                              const pyApi = (window as any).pywebview?.api;
                              if (!window.location?.protocol?.startsWith('http') && pyApi && typeof pyApi.edge_partner_quote === 'function') {
                                data = await pyApi.edge_partner_quote('POST', '', JSON.stringify(partnerPayload), getEdgeSessionToken() || '');
                                isOk = Boolean(data && (data._httpStatus ? data._httpStatus < 400 : data.success !== false) && data.shareUrl);
                              } else {
                                const { resolveEdgeApiUrl } = await import('../utils/edgeCors');
                                const res = await fetch(resolveEdgeApiUrl('/api/partner-quote'), {
                                  method: 'POST',
                                  credentials: 'same-origin',
                                  headers: { 'Content-Type': 'application/json', ...getEdgeSessionHeaders() },
                                  body: JSON.stringify(partnerPayload),
                                });
                                data = await res.json().catch(() => null);
                                isOk = Boolean(res.ok && data?.shareUrl);
                              }
                              if (!isOk || !data?.shareUrl) {
                                setErrorMessage(data?.error || 'No se pudo generar el enlace del Portal Partner.');
                                return;
                              }
                              await navigator.clipboard?.writeText(data.shareUrl).catch(() => {});
                              setIsPartnerShareOpen(false);
                              setPartnerShareEmail('');
                              showTransientEmailNotice(`Enlace Portal Partner (solo venta, 14 días) copiado: ${data.shareUrl}`, 7000);
                            } catch (err: any) {
                              setErrorMessage(`Error generando Portal Partner: ${err?.message || 'Error de red'}`);
                            } finally {
                              setIsSaving(false);
                            }
                          }}
                          className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs cursor-pointer"
                        >
                          Generar enlace
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Primary Action Row: Excel Export */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] sm:text-[10px] font-semibold cursor-pointer transition-colors"
                  >
                    Cancelar
                  </button>

                  {isDesktop && (
                    <button
                      type="button"
                      disabled={isSaving || (isGuardrailTriggered && !guardrailConfirmed)}
                      onClick={handleChooseLocation}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[10px] font-bold border border-indigo-500/30 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Otra ubicación...
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isSaving || (isGuardrailTriggered && !guardrailConfirmed)}
                    onClick={handleSave}
                    className={`px-4 py-2 rounded-lg text-white text-[10px] font-bold shadow-lg transition-all flex items-center space-x-1.5 ${
                      isGuardrailTriggered && !guardrailConfirmed
                        ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-60'
                        : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/30 cursor-pointer'
                    }`}
                    title={
                      isGuardrailTriggered && !guardrailConfirmed
                        ? 'Confirma la autorización de jefatura para exportar con margen/internación inferior a 4.0%'
                        : 'Exportar y descargar archivo Excel modificado'
                    }
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'Exportando y Guardando...' : 'Descargar Excel (.xlsx)'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Email Signature Settings Modal */}
      {isSignatureModalOpen && (
        <Suspense fallback={null}>
          <EmailSignatureSettingsModal
            isOpen={isSignatureModalOpen}
            onClose={() => setIsSignatureModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Executive Summary Slide Deck Modal */}
      {processedResult && isSlideModalOpen && (
        <Suspense fallback={null}>
          <ExecutiveSlideModal
            isOpen={isSlideModalOpen}
            onClose={() => setIsSlideModalOpen(false)}
            result={processedResult}
            params={params}
            partnerName={partnerName}
            clientName={clientName}
          />
        </Suspense>
      )}
    </div>
  );
}
