// ============================================================================
// CISCO AUTOMATED v2.1 - CONFIGURIATOR VIEW (AI BOM GENERATOR FOR CISCO CCW)
// Prioridad #1: IA Multimodal (Lenguaje Natural + Capturas Ctrl+V).
// Soporta 100% del portafolio Cisco & Meraki 2026 (Enterprise, Meraki, Industrial IE,
// Servidores UCS M7, Nexus DC, Seguridad FPR/MX, Colaboración DP-9800 & Room Bar).
// Incluye:
// - Cable de poder por defecto Norma Chile / Italia (CAB-IT: CAB-ACA / CAB-TA-IT / MA-PWR-CORD-IT)
// - Selector contextual Meraki (Suscripción CCW vs Co-Term) solo en equipos Meraki
// - Calculadora y Alerta Inteligente de Presupuesto PoE en Vivo
// - Asistente 1-Clic de Transceivers SFP / Fibra / DAC vigentes 2026 (Cero EOL)
// - Soporte 1-Clic Cisco SmartNet / SNTC (CON-SNT 8x5xNBD / 24x7x4)
// - Pre-Cotización Preliminar en USD (Precio Lista Ref. vs Estimado Fast Track)
// ============================================================================

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { sanitizeSafeHttpUrl, sanitizeSafeImageDataUrl } from '../../utils/exportSanitizers';
import {
  Bot,
  Sparkles,
  Download,
  Image as ImageIcon,
  Trash2,
  Plus,
  AlertTriangle,
  KeyRound,
  RefreshCw,
  ExternalLink,
  Layers,
  Zap,
  ShieldCheck,
  FileSpreadsheet,
  ArrowRight,
  ArrowLeftRight,
  X,
  RotateCcw,
  DollarSign,
  Plug,
  Cable,
  Wrench,
  Award,
  Copy,
  Check,
  ArrowUpDown,
  Calculator,
  Crown,
  PanelLeftClose,
  PanelLeftOpen,
  Eye,
  EyeOff,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import {
  extractBOMRequirementsFromInput,
  checkEdgeAiStatus,
  EdgeAiStatusResponse,
  ExtractedRequirementResult,
  ExtractedRequirementItem,
} from './aiBomExtractor';
import { auditCustomerIntentDiscrepancies } from './aiDiscrepancyAuditor';
import {
  buildAssembledCcwRows,
  generateCcwUploadWorkbook,
  generateNetformxCsv,
  CcwAssembledRow,
} from './ccwExcelGenerator';
import {
  AiConfigSettings,
  AiProviderId,
  PROVIDER_META,
  loadAiSettings,
  saveAiSettings,
  addApiKeyToPool,
  syncAiSettingsFromDesktopBridge,
} from './aiProviderManager';
import {
  getLearnedCiscoSkus,
  EOL_CATALOG_2026,
  sanitizeAndValidateCcwSku,
  COMPATIBLE_TRANSCEIVERS_2026,
  getDacAocCables,
  PowerCordStandard,
  HomologatedProposal,
  ProposalPrioritySortMode,
  generateHomologatedProposalsForItem,
  checkSkusInFastTrackDbBatch,
} from './catalogRules';
import {
  CiscoApiStatusModal,
  resolvePoeBudgetFromSku,
  checkPsirtForProduct,
  fetchCiscoEoXByProductIds,
  type CiscoEoXStatusRecord,
  PsirtAdvisory,
} from '../ciscoApi';
import { useCiscoAutomatedStore } from '../../core/store';
import { roundQuoteAmount } from '../../core/calculations';
import { pricePreventaBom, resolveEffectiveRowPricing } from './pricePreventaBom';
import { saveDesktopExcelFile, saveDesktopBinaryFile, isDesktopApp } from '../../core/desktopBridge';
import {
  PoeBudgetCard,
  AiDiscrepancyCard,
  CcwPreviewTable,
  ApiManagementModal,
  HomologationComparisonCard,
} from './components';
import { generateHomologationComparison } from './competitorHomologationRules';

export interface ConfiguriatorViewProps {
  isNavSidebarOpen?: boolean;
  onToggleNavSidebar?: () => void;
  onCollapseNavSidebar?: () => void;
}

export const ConfiguriatorView: React.FC<ConfiguriatorViewProps> = ({
  isNavSidebarOpen,
  onToggleNavSidebar,
  onCollapseNavSidebar,
}) => {
  const { loadDirectEstimateIntoStore, params: quoterParams } = useCiscoAutomatedStore();

  // Control de visibilidad del panel de Solicitud en Lenguaje Natural (Barra 1)
  const [isPromptPanelOpen, setIsPromptPanelOpen] = useState<boolean>(true);

  // Entrada de lenguaje natural e imagen (Ctrl+V o Drag & Drop)
  const [inputText, setInputText] = useState<string>('');
  const [clientName, setClientName] = useState<string>('Cliente');
  const [pastedImage, setPastedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);

  // Estado de procesamiento y resultados
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [extractionResult, setExtractionResult] = useState<ExtractedRequirementResult | null>(null);
  const [assembledRows, setAssembledRows] = useState<CcwAssembledRow[]>([]);

  // Por defecto en Chile usamos Norma Italiana / Chilena (CAB-IT: CAB-ACA / CAB-TA-IT / MA-PWR-CORD-IT)
  const [defaultPowerCord, setDefaultPowerCord] = useState<PowerCordStandard>('italy_chile');
  const [merakiLicenseMode, setMerakiLicenseMode] = useState<'subscription' | 'coterm'>('subscription');
  // Analizador interactivo de Descuento CCW (%) sobre Valores de Lista (GPL)
  const [globalDiscountPct, setGlobalDiscountPct] = useState<number | ''>(43);
  // Modo Vista Valor GPL Puro (0% Descuento): muestra todos los valores al 100% GPL sin descuentos
  const [isPureGplMode, setIsPureGplMode] = useState<boolean>(false);

  // Orden de prioridad para las 3+ propuestas homologadas (Mejor Descuento + Mayor % Compatibilidad)
  const [proposalSortMode, setProposalSortMode] = useState<ProposalPrioritySortMode>('priority_optimal');
  const [expandedProposalsByIdx, setExpandedProposalsByIdx] = useState<Record<number, boolean>>({});
  const [showHomologationComparisonByIdx, setShowHomologationComparisonByIdx] = useState<Record<number, boolean>>({});
  const [showComplianceDetails, setShowComplianceDetails] = useState<boolean>(false);
  const [fastTrackDiscountMap, setFastTrackDiscountMap] = useState<
    Record<string, { discountPct: number; listPrice?: number }>
  >({});
  const [selectedDacItemIdx, setSelectedDacItemIdx] = useState<number | null>(null);
  const [dacSpeedFilter, setDacSpeedFilter] = useState<string>('ALL');
  const [actionToast, setActionToast] = useState<string | null>(null);

  // Control de colapso de tablas para interfaz minimalista (CCW 10 Columnas & Sub-SKUs Hijos)
  const [isCcwTableCollapsed, setIsCcwTableCollapsed] = useState<boolean>(false);
  const [collapsedChildrenByIdx, setCollapsedChildrenByIdx] = useState<Record<number, boolean>>({});

  const toggleChildCollapse = useCallback((idx: number) => {
    setCollapsedChildrenByIdx((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  }, []);

  // Configuración Multi-API y Rotación de Tokens
  const [aiSettings, setAiSettings] = useState<AiConfigSettings>(() => loadAiSettings());
  const [isApiModalOpen, setIsApiModalOpen] = useState<boolean>(false);
  const [isCiscoSuiteModalOpen, setIsCiscoSuiteModalOpen] = useState<boolean>(false);
  const [psirtByIndex, setPsirtByIndex] = useState<Record<number, PsirtAdvisory[]>>({});
  const [eoxBySku, setEoxBySku] = useState<Record<string, CiscoEoXStatusRecord>>({});
  const [eoxAuditSource, setEoxAuditSource] = useState<'cisco_eox_v5_live' | 'local_catalog_2026' | null>(null);
  const [loadingPsirtIndex, setLoadingPsirtIndex] = useState<number | null>(null);
  const [isAuditingAllApis, setIsAuditingAllApis] = useState<boolean>(false);
  const [newProvider, setNewProvider] = useState<Exclude<AiProviderId, 'local_deterministic'>>('gemini');
  const [newKeyLabel, setNewKeyLabel] = useState<string>('');
  const [newKeyValue, setNewKeyValue] = useState<string>('');
  const [newKeyModel, setNewKeyModel] = useState<string>(PROVIDER_META.gemini.defaultModel);
  const [apiModalFeedback, setApiModalFeedback] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const [edgeAiStatus, setEdgeAiStatus] = useState<EdgeAiStatusResponse>({
    checked: false,
    configuredProviders: [],
    hasAnyConfigured: false,
  });

  useEffect(() => {
    let active = true;
    checkEdgeAiStatus().then((status) => {
      if (active && status.checked) {
        setEdgeAiStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, [isApiModalOpen]);

  // Creación de BOM Manual DESACTIVADA por defecto (Prioridad #1 IA)
  const [isManualModeEnabled, setIsManualModeEnabled] = useState<boolean>(false);
  const [manualSkuInput, setManualSkuInput] = useState<string>('');
  const [manualQtyInput, setManualQtyInput] = useState<number>(1);
  const [attachedDocument, setAttachedDocument] = useState<{
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [aiProgressText, setAiProgressText] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const actionToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (actionToastTimerRef.current) {
        clearTimeout(actionToastTimerRef.current);
      }
    };
  }, []);

  const triggerActionToast = useCallback((msg: string) => {
    if (actionToastTimerRef.current) {
      clearTimeout(actionToastTimerRef.current);
    }
    setActionToast(msg);
    actionToastTimerRef.current = setTimeout(() => {
      actionToastTimerRef.current = null;
      setActionToast((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  const handleAuditPsirtForItem = async (idx: number, sku: string) => {
    setLoadingPsirtIndex(idx);
    try {
      const advisories = await checkPsirtForProduct(sku, 3);
      setPsirtByIndex((prev) => ({ ...prev, [idx]: advisories }));
    } finally {
      setLoadingPsirtIndex(null);
    }
  };

  const handleAuditAllCiscoApis = async () => {
    if (!extractionResult || extractionResult.items.length === 0) return;
    setIsAuditingAllApis(true);
    try {
      const skuByIdx: Array<{ idx: number; sku: string }> = [];
      for (let i = 0; i < extractionResult.items.length; i++) {
        const parentRow = assembledRows.find((r) => r.parentIndex === i && r.isParent);
        const skuToAudit =
          parentRow?.resolvedChildModel ||
          parentRow?.partNumber ||
          extractionResult.items[i].suggestedActiveSku ||
          '';
        if (skuToAudit) {
          skuByIdx.push({ idx: i, sku: skuToAudit });
        }
      }

      const uniqueSkus = Array.from(new Set(skuByIdx.map((entry) => entry.sku)));
      if (uniqueSkus.length === 0) return;

      const [psirtEntries, eoxRes] = await Promise.all([
        Promise.all(
          uniqueSkus.map(async (sku) => [sku, await checkPsirtForProduct(sku, 3)] as const)
        ),
        fetchCiscoEoXByProductIds(uniqueSkus),
      ]);

      const psirtBySku = new Map<string, PsirtAdvisory[]>(psirtEntries);
      const nextMap: Record<number, PsirtAdvisory[]> = {};
      for (const { idx, sku } of skuByIdx) {
        nextMap[idx] = psirtBySku.get(sku) || [];
      }
      setPsirtByIndex(nextMap);
      setEoxBySku((prev) => ({ ...prev, ...eoxRes.records }));
      setEoxAuditSource(eoxRes.source);
    } finally {
      setIsAuditingAllApis(false);
    }
  };

  // Sincronizar configuración de IA con el puente Desktop/IndexedDB al montar y ante cambios globales
  useEffect(() => {
    let isMounted = true;
    syncAiSettingsFromDesktopBridge().then((synced) => {
      if (isMounted) {
        setAiSettings(synced);
      }
    });
    const onSettingsChanged = (evt: Event) => {
      const detail = (evt as CustomEvent<AiConfigSettings>)?.detail;
      if (isMounted) {
        setAiSettings(detail && Array.isArray(detail.keys) ? detail : loadAiSettings());
      }
    };
    window.addEventListener('cisco-ai-settings-changed', onSettingsChanged);
    return () => {
      isMounted = false;
      window.removeEventListener('cisco-ai-settings-changed', onSettingsChanged);
    };
  }, []);

  // Filas ensambladas se sincronizan inline con buildAssembledCcwRows en cada handler
  // Cálculo de Presupuesto PoE Entregado por Switches vs Demandado por APs / Teléfonos IP / Cámaras

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!extractionResult || !extractionResult.items.length) {
        if (!cancelled) setAssembledRows([]);
        return;
      }
      const rows = await buildAssembledCcwRows(
        extractionResult,
        merakiLicenseMode,
        defaultPowerCord
      );
      if (!cancelled) {
        setAssembledRows(rows);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [extractionResult, merakiLicenseMode, defaultPowerCord]);

  // Cruzar los SKUs de las propuestas homologadas con la base de datos Fast Track para enriquecer descuentos y precios GPL reales
  useEffect(() => {
    if (!extractionResult || extractionResult.items.length === 0) return;
    let cancelled = false;
    (async () => {
      const candidateSkus = new Set<string>();
      extractionResult.items.forEach((it) => {
        if (it.suggestedActiveSku) {
          const cleanActive = it.suggestedActiveSku.includes(':')
            ? it.suggestedActiveSku.split(':')[1]
            : it.suggestedActiveSku;
          candidateSkus.add(cleanActive.toUpperCase());
          candidateSkus.add(it.suggestedActiveSku.toUpperCase());
        }
        if (it.rawMentionedSku) {
          candidateSkus.add(it.rawMentionedSku.trim().toUpperCase());
        }
        const baseProposals = generateHomologatedProposalsForItem({
          rawMentionedSku: it.rawMentionedSku,
          suggestedActiveSku: it.suggestedActiveSku,
          deviceType: it.deviceType,
          ports: it.ports,
          isPoe: it.isPoe,
          poeBudget: it.poeBudget,
          uplinkType: it.uplinkType,
          licenseTier: it.licenseTier || 'Essentials',
          termYears: it.termYears || 3,
          quantity: it.quantity || 1,
        });
        baseProposals.forEach((p) => {
          const clean = p.recommendedSku.includes(':')
            ? p.recommendedSku.split(':')[1]
            : p.recommendedSku;
          candidateSkus.add(clean.toUpperCase());
          candidateSkus.add(p.recommendedSku.toUpperCase());
        });
      });

      const nextFtMap: Record<string, { discountPct: number; listPrice?: number }> = {};
      const batchMatches = await checkSkusInFastTrackDbBatch(Array.from(candidateSkus));
      for (const [sku, match] of Object.entries(batchMatches)) {
        if (match && Number(match.distributorDiscount) > 0) {
          const entry = {
            discountPct: Number(match.distributorDiscount),
            listPrice: match.listPrice && match.listPrice > 0 ? match.listPrice : undefined,
          };
          nextFtMap[sku] = entry;
          nextFtMap[match.partNumber.trim().toUpperCase()] = entry;
        }
      }
      if (!cancelled) {
        setFastTrackDiscountMap(nextFtMap);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [extractionResult]);

  // Cambiar globalmente la norma del cable de poder (Norma Chile/Italia CAB-IT vs Rack PDU vs Schuko)
  const handleGlobalPowerCordChange = (newCordStd: PowerCordStandard) => {
    setDefaultPowerCord(newCordStd);
    if (extractionResult && extractionResult.items.length > 0) {
      setExtractionResult({
        ...extractionResult,
        items: extractionResult.items.map((it) => ({
          ...it,
          powerCordStandard: newCordStd,
        })),
      });
    }
  };

  // Pegado de capturas de pantalla con Ctrl + V
  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;
        if (file.size > 3.5 * 1024 * 1024) {
          setErrorMsg('La imagen pegada supera el límite de 3.5 MB (tope seguro del proxy IA). Comprímela o recórtala.');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const safeUrl = sanitizeSafeImageDataUrl(String(reader.result || ''));
          if (!safeUrl) {
            setErrorMsg('Formato de imagen no soportado. Usa PNG, JPG, WEBP o GIF.');
            return;
          }
          const base64 = safeUrl.split(',')[1] || '';
          setPastedImage({
            base64,
            mimeType: file.type || 'image/png',
            previewUrl: safeUrl,
          });
          setErrorMsg(null);
        };
        reader.onerror = () => {
          setErrorMsg('Error al procesar la imagen del portapapeles. Intenta subir el archivo directamente.');
        };
        reader.readAsDataURL(file);
        break;
      }
    }
  }, []);

  const handleImageFileSelect = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    // 1. PDF RFP / Licitación (nativo inlineData a Gemini 2.5/3.x — tope 3.5 MB binario ≈ 4.67 MB base64 < 5 MB proxy)
    if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
      if (file.size > 3.5 * 1024 * 1024) {
        setErrorMsg('El PDF supera el límite de 3.5 MB para envío seguro al proxy IA (límite 5 MB en Base64).');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const resultStr = String(reader.result || '');
        const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : '';
        if (!base64) {
          setErrorMsg('No se pudo leer el contenido del archivo PDF.');
          return;
        }
        setAttachedDocument({ base64, mimeType: 'application/pdf', name: file.name });
        setErrorMsg(null);
      };
      reader.onerror = () => setErrorMsg('Error al leer el archivo PDF seleccionado.');
      reader.readAsDataURL(file);
      return;
    }

    // 2. Planilla Excel/CSV de BOM competidor o licitación (parseo local lazy xlsx -> texto estructurado)
    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv')) {
      try {
        const buf = await file.arrayBuffer();
        const XLSX = await import('xlsx');
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<any[]>(firstSheet, { header: 1 });
        const extractedLines = rows
          .filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''))
          .slice(0, 80)
          .map((r) => r.map((c) => String(c ?? '').trim()).filter(Boolean).join(' | '))
          .join('\n');
        if (!extractedLines) {
          setErrorMsg('La planilla adjunta no contiene filas legibles.');
          return;
        }
        setInputText((prev) =>
          `${prev ? `${prev.trim()}\n\n` : ''}[BOM IMPORTADO DESDE ${file.name}]\n${extractedLines}`
        );
        setErrorMsg(null);
      } catch (err: any) {
        setErrorMsg(`No se pudo leer la planilla Excel/CSV: ${err?.message || 'Error de formato'}`);
      }
      return;
    }

    // 3. Imagen / Captura de pantalla
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Formato no soportado. Usa PNG/JPG, PDF RFP o Excel (.xlsx/.xls/.csv).');
      return;
    }
    if (file.size > 3.5 * 1024 * 1024) {
      setErrorMsg('La imagen supera el límite de 3.5 MB para envío seguro al proxy IA (límite 5 MB en Base64).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const safeUrl = sanitizeSafeImageDataUrl(String(reader.result || ''));
      if (!safeUrl) {
        setErrorMsg('Formato de imagen no soportado. Usa PNG, JPG, WEBP o GIF.');
        return;
      }
      const base64 = safeUrl.split(',')[1] || '';
      setPastedImage({
        base64,
        mimeType: file.type || 'image/png',
        previewUrl: safeUrl,
      });
      setErrorMsg(null);
    };
    reader.onerror = () => {
      setErrorMsg('Error al leer el archivo de imagen seleccionado.');
    };
    reader.readAsDataURL(file);
  };

  // Botón CLEAR: limpia todo el BOM IA, el texto, la imagen y los errores para hacer otro
  const aiAbortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      aiAbortControllerRef.current?.abort();
    };
  }, []);

  const handleCancelGenerateConfig = useCallback(() => {
    if (aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
    }
    setIsGenerating(false);
    setErrorMsg('Análisis con IA cancelado por el usuario.');
  }, []);

  const handleClearAllBom = () => {
    if (aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
    }
    setIsGenerating(false);
    setInputText('');
    setPastedImage(null);
    setAttachedDocument(null);
    setAiProgressText(null);
    setExtractionResult(null);
    setAssembledRows([]);
    setErrorMsg(null);
    setManualSkuInput('');
    setManualQtyInput(1);
    setPsirtByIndex({});
    setEoxBySku({});
    setEoxAuditSource(null);
    setFastTrackDiscountMap({});
    setExpandedProposalsByIdx({});
    setShowHomologationComparisonByIdx({});
    setSelectedDacItemIdx(null);
    setCollapsedChildrenByIdx({});
    setIsPromptPanelOpen(true);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Ejecutar extracción con IA (Lenguaje Natural + Imagen + PDF RFP) y armado Madre-Hijo
  const handleGenerateConfig = async () => {
    if (!inputText.trim() && !pastedImage && !attachedDocument) {
      setErrorMsg(
        'Escribe tu solicitud en lenguaje natural con los requerimientos o modelos Cisco.'
      );
      return;
    }
    if (!inputText.trim() && (pastedImage || attachedDocument)) {
      setErrorMsg(
        'Por gobernanza de datos corporativa, el análisis de imágenes o PDF requiere incluir un resumen de texto técnico (modelos, cantidades o requerimientos) en el campo principal.'
      );
      return;
    }

    aiAbortControllerRef.current?.abort();
    const abortController = new AbortController();
    aiAbortControllerRef.current = abortController;

    setIsGenerating(true);
    setAiProgressText('Iniciando motor Preventa IA con Grounding 2026...');
    setErrorMsg(null);

    try {
      const result = await extractBOMRequirementsFromInput(
        {
          text: inputText,
          imageBase64: pastedImage?.base64,
          mimeType: pastedImage?.mimeType,
          documentBase64: attachedDocument?.base64,
          documentMimeType: attachedDocument?.mimeType,
          documentName: attachedDocument?.name,
        },
        {
          signal: abortController.signal,
          onProgress: (status) => setAiProgressText(status),
        }
      );

      if (abortController.signal.aborted) return;

      if (result.clientName && result.clientName !== 'Cliente' && clientName === 'Cliente') {
        setClientName(result.clientName);
      } else {
        result.clientName = clientName;
      }

      // Prioridad #1 al cable solicitado por el cliente (en texto o foto/captura);
      // si el cliente no especificó otro cable, usar el selector por defecto (Norma Chile/Italia CAB-IT)
      result.items = result.items.map((it) => ({
        ...it,
        powerCordStandard: it.clientRequestedPowerCord
          ? it.powerCordStandard || 'italy_chile'
          : defaultPowerCord || 'italy_chile',
      }));

      setExtractionResult(result);
      setAiSettings(loadAiSettings());

      // Una vez entregada la cotización: auto-ocultar la barra de solicitud IA y colapsar la barra de módulos principales
      if (result.items && result.items.length > 0) {
        setIsPromptPanelOpen(false);
        onCollapseNavSidebar?.();
      }
    } catch (err: any) {
      if (abortController.signal.aborted) {
        setErrorMsg('Análisis con IA cancelado por el usuario.');
      } else {
        setErrorMsg(err?.message || 'Error al procesar la solicitud con IA.');
      }
      setAiSettings(loadAiSettings());
    } finally {
      if (aiAbortControllerRef.current === abortController) {
        aiAbortControllerRef.current = null;
        setIsGenerating(false);
        setAiProgressText(null);
      }
    }
  };

  // Modificar parámetros de un equipo Madre en vivo
  const updateParentItem = (index: number, patch: Partial<ExtractedRequirementItem>) => {
    if (!extractionResult) return;
    const nextItems = extractionResult.items.map((it, idx) => {
      if (idx !== index) return it;
      const updated = { ...it, ...patch };
      // Si un fix 1-clic o edición cambia suggestedActiveSku sin especificar selectedEolAlternativeSku,
      // limpiar selectedEolAlternativeSku para que no sobrescriba silenciosamente el SKU actualizado.
      if (
        patch.suggestedActiveSku &&
        !Object.prototype.hasOwnProperty.call(patch, 'selectedEolAlternativeSku') &&
        updated.selectedEolAlternativeSku
      ) {
        updated.selectedEolAlternativeSku = undefined;
      }
      if (patch.licenseTier && updated.suggestedActiveSku) {
        if (/^(C9200L?|C9300L?|IE-3[134]00)-.*-(E|A)$/i.test(updated.suggestedActiveSku)) {
          updated.suggestedActiveSku = updated.suggestedActiveSku.replace(
            /-(E|A)$/i,
            `-${patch.licenseTier === 'Advantage' ? 'A' : 'E'}`
          );
        }
      }
      if (patch.licenseTier && updated.selectedEolAlternativeSku) {
        if (/^(C9200L?|C9300L?|IE-3[134]00)-.*-(E|A)$/i.test(updated.selectedEolAlternativeSku)) {
          updated.selectedEolAlternativeSku = updated.selectedEolAlternativeSku.replace(
            /-(E|A)$/i,
            `-${patch.licenseTier === 'Advantage' ? 'A' : 'E'}`
          );
        }
      }
      return updated;
    });
    setExtractionResult({
      ...extractionResult,
      items: nextItems,
    });
  };

  // Auditoría paralela de discrepancias IA: Compara el lenguaje natural original vs ensamble Golden Template
  const discrepancyReport = useMemo(() => {
    return auditCustomerIntentDiscrepancies(inputText, extractionResult, assembledRows);
  }, [inputText, extractionResult, assembledRows]);

  const handleApplyDiscrepancyFix = (
    itemIndex: number,
    patch?: Partial<ExtractedRequirementItem>
  ) => {
    if (!patch) return;
    const normalizedPatch: Partial<ExtractedRequirementItem> = patch.suggestedActiveSku
      ? {
          ...patch,
          selectedEolAlternativeSku: undefined,
          keepOriginalSku: false,
        }
      : patch;
    updateParentItem(itemIndex, normalizedPatch);
  };

  // Agregar o incrementar un transceiver SFP/Fibra/DAC en un equipo Madre
  const handleAddTransceiverToItem = (
    index: number,
    trSku: string,
    defaultQty: number,
    description: string
  ) => {
    if (!extractionResult) return;
    const currentItem = extractionResult.items[index];
    if (!currentItem) return;
    const existing = Array.isArray(currentItem.extraTransceivers)
      ? [...currentItem.extraTransceivers]
      : [];
    const foundIdx = existing.findIndex((t) => t.sku === trSku);
    if (foundIdx >= 0) {
      existing[foundIdx] = {
        ...existing[foundIdx],
        qty: existing[foundIdx].qty + defaultQty,
      };
    } else {
      existing.push({ sku: trSku, qty: defaultQty, description });
    }
    updateParentItem(index, { extraTransceivers: existing });
  };

  const handleRemoveTransceiverFromItem = (index: number, trSku: string) => {
    if (!extractionResult) return;
    const currentItem = extractionResult.items[index];
    if (!currentItem || !Array.isArray(currentItem.extraTransceivers)) return;
    updateParentItem(index, {
      extraTransceivers: currentItem.extraTransceivers.filter((t) => t.sku !== trSku),
    });
  };

  // Activar/Desactivar SmartNet (CON-SNT) en todo el BOM con 1 clic
  const handleToggleSmartNetAll = () => {
    if (!extractionResult || extractionResult.items.length === 0) return;
    const allHaveSmartNet = extractionResult.items.every((it) => it.includeSmartNet);
    setExtractionResult({
      ...extractionResult,
      items: extractionResult.items.map((it) => ({
        ...it,
        includeSmartNet: !allHaveSmartNet,
        smartNetLevel: it.smartNetLevel || '8x5xNBD',
      })),
    });
  };

  const removeParentItem = (index: number) => {
    if (!extractionResult) return;
    const nextItems = extractionResult.items.filter((_, idx) => idx !== index);
    setExtractionResult({
      ...extractionResult,
      items: nextItems,
    });
  };

  const handleAddManualItem = () => {
    const cleanSku = manualSkuInput.trim().toUpperCase();
    if (!cleanSku) return;

    const sanitized = sanitizeAndValidateCcwSku(cleanSku);
    const effectiveRaw = sanitized.inferredLegacyEolSku || cleanSku;
    const eolEntry = EOL_CATALOG_2026[effectiveRaw] || EOL_CATALOG_2026[effectiveRaw.replace(/-HW$/i, '')];
    const resolvedSku = eolEntry ? eolEntry.replacementSku : sanitized.sanitizedSku;
    const newItem: ExtractedRequirementItem = {
      id: `manual-${Date.now()}`,
      rawMentionedSku: effectiveRaw,
      suggestedActiveSku: resolvedSku,
      isEol2026: eolEntry ? eolEntry.status === 'eos_eol_active' : Boolean(sanitized.inferredLegacyEolSku),
      isNonExistentSku: Boolean(sanitized.isNonExistentSku),
      eolReason: sanitized.correctionReason || eolEntry?.eolNote,
      officialCiscoUrl: eolEntry?.officialCiscoDocUrl,
      deviceType:
        resolvedSku.startsWith('A-FLEX') ||
        resolvedSku.startsWith('E3-') ||
        resolvedSku.startsWith('EA-') ||
        resolvedSku.startsWith('UMB-') ||
        resolvedSku.startsWith('DUO-') ||
        resolvedSku.startsWith('CON-') ||
        resolvedSku.startsWith('LIC-') ||
        resolvedSku.startsWith('AC-')
          ? 'license_only'
          : resolvedSku.startsWith('IE-')
          ? 'industrial_switch'
          : resolvedSku.startsWith('UCSC-')
            ? 'server_ucs'
            : resolvedSku.startsWith('N9K-')
              ? 'nexus_dc'
              : resolvedSku.startsWith('DP-') || resolvedSku.startsWith('CS-')
                ? 'collaboration'
                : resolvedSku.startsWith('MR') || resolvedSku.startsWith('CW')
                  ? 'access_point'
                  : resolvedSku.startsWith('C8') || resolvedSku.startsWith('ISR')
                    ? 'router'
                    : resolvedSku.startsWith('FPR') || resolvedSku.startsWith('MX')
                      ? 'firewall'
                      : 'switch',
      licenseTier: 'Essentials',
      termYears: 3,
      quantity: manualQtyInput > 0 ? manualQtyInput : 1,
      powerCordStandard: defaultPowerCord,
      notes: `Agregado manualmente (${cleanSku})`,
    };

    setExtractionResult((prev) => ({
      clientName: prev?.clientName || clientName,
      items: [...(prev?.items || []), newItem],
      providerUsed: prev?.providerUsed || 'Edición Manual + Motor Madre-Hijo Cisco',
    }));
    setManualSkuInput('');
    setManualQtyInput(1);
  };

  // Descargar archivo Excel oficial para CCW (Web + Desktop App .exe)
  const handleDownloadCcwExcel = async () => {
    if (!extractionResult || assembledRows.length === 0) return;

    try {
      const updatedReq: ExtractedRequirementResult = {
        ...extractionResult,
        clientName: clientName || extractionResult.clientName || 'Cliente',
      };
      const { buffer, filename } = await generateCcwUploadWorkbook(updatedReq, assembledRows);

      if (isDesktopApp()) {
        const saved = await saveDesktopExcelFile(filename, buffer);
        if (saved?.success) {
          triggerActionToast(`✅ Archivo oficial CCW exportado: ${filename}`);
        }
        return;
      }

      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setErrorMsg(`Error generando Excel CCW: ${err?.message || err}`);
    }
  };

  // ============================================================================
  // GENERACIÓN Y ORDENAMIENTO DE LAS 3+ PROPUESTAS HOMOLOGADAS CON VALOR GPL (SIN DESCUENTO)
  // ============================================================================
  const proposalsByItemIdx = useMemo(() => {
    const map: Record<number, HomologatedProposal[]> = {};
    if (!extractionResult || !Array.isArray(extractionResult.items)) return map;

    extractionResult.items.forEach((it, idx) => {
      const qty = it.quantity > 0 ? it.quantity : 1;
      map[idx] = generateHomologatedProposalsForItem({
        rawMentionedSku: it.rawMentionedSku,
        suggestedActiveSku: it.suggestedActiveSku,
        deviceType: it.deviceType,
        ports: it.ports,
        isPoe: it.isPoe,
        poeBudget: it.poeBudget,
        uplinkType: it.uplinkType,
        licenseTier: it.licenseTier || 'Essentials',
        termYears: it.termYears || 3,
        quantity: qty,
        includeStacking: it.includeStacking,
        includeRedundantPsu: it.includeRedundantPsu,
        includeSmartNet: it.includeSmartNet,
        smartNetLevel: it.smartNetLevel || '8x5xNBD',
        powerCordStandard: it.powerCordStandard || defaultPowerCord || 'italy_chile',
        merakiLicenseMode: it.merakiLicenseMode || merakiLicenseMode || 'subscription',
        sortMode: proposalSortMode,
        fastTrackDiscountMap,
      });
    });

    return map;
  }, [
    extractionResult,
    defaultPowerCord,
    merakiLicenseMode,
    proposalSortMode,
    fastTrackDiscountMap,
  ]);

  // Descargar Excel Comparativo de las 3+ Propuestas con Valor GPL (Sin Descuentos) y Prioridad
  const handleDownloadProposalsComparisonExcel = async () => {
    if (!extractionResult || assembledRows.length === 0) return;
    try {
      const updatedReq: ExtractedRequirementResult = {
        ...extractionResult,
        clientName: clientName || extractionResult.clientName || 'Cliente',
      };
      const { generateProposalsComparisonOffThread } = await import('../../core/workers/excelWorkerClient');
      const { buffer, filename } = await generateProposalsComparisonOffThread({
        req: updatedReq,
        proposalsByItemIdx,
        sortMode: proposalSortMode,
        assembledRows,
        pureGplMode: isPureGplMode,
      });

      if (isDesktopApp()) {
        const saved = await saveDesktopExcelFile(filename, buffer);
        if (saved?.success) {
          triggerActionToast(`✅ Comparativo 3 Propuestas GPL exportado: ${filename}`);
        }
        return;
      }

      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      triggerActionToast(`✅ Excel Comparativo de 3 Propuestas GPL descargado: ${filename}`);
    } catch (err: any) {
      setErrorMsg(`Error generando Comparativo 3 Propuestas GPL: ${err?.message || err}`);
    }
  };

  // Descargar BOM en formato CSV compatible con Netformx DesignXpert
  const handleDownloadNetformxCsv = async () => {
    if (!extractionResult || assembledRows.length === 0) return;
    try {
      const updatedReq: ExtractedRequirementResult = {
        ...extractionResult,
        clientName: clientName || extractionResult.clientName || 'Cliente',
      };
      const { content, filename } = generateNetformxCsv(updatedReq, assembledRows);
      if (isDesktopApp()) {
        const bytes = new TextEncoder().encode(content);
        const saved = await saveDesktopBinaryFile(filename, bytes, 'Netformx CSV');
        if (saved?.success) {
          triggerActionToast(`✅ BOM exportado para Netformx DesignXpert: ${filename}`);
        }
        return;
      }
      const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      triggerActionToast(`✅ BOM exportado para Netformx DesignXpert: ${filename}`);
    } catch (err: any) {
      setErrorMsg(`Error exportando CSV Netformx: ${err?.message || err}`);
    }
  };

  // Copiar resumen ejecutivo de las 3+ propuestas homologadas con Valor GPL (Sin Descuento) al portapapeles
  const handleCopyProposalsSummary = async (itemIdx: number) => {
    if (!extractionResult || !extractionResult.items[itemIdx]) return;
    const item = extractionResult.items[itemIdx];
    const proposals = proposalsByItemIdx[itemIdx] || [];
    if (proposals.length === 0) return;

    const qty = item.quantity > 0 ? item.quantity : 1;
    const requestedLabel = item.rawMentionedSku || item.suggestedActiveSku || 'Equipo Solicitado';
    const lines: string[] = [
      `📊 COMPARATIVO DE ${proposals.length} PROPUESTAS HOMOLOGADAS CISCO CCW 2026`,
      `Cliente / Proyecto: ${clientName || 'Cliente'} | Equipo Solicitado: ${qty}x ${requestedLabel}`,
      `Criterio de Prioridad: Mejor Descuento + Mayor % de Compatibilidad / Homologación Técnica`,
      `--------------------------------------------------------------------------------`,
    ];

    proposals.forEach((p) => {
      const rawDisc = Number(p.bestDiscountPct ?? p.estimatedDiscountPct) || 0;
      const effectiveDisc = isPureGplMode ? 0 : rawDisc;
      const gplChassis = Number(p.unitChassisGplUsd) || 0;
      const gplSolutionUnit = Number(p.unitSolutionGplUsd) || 0;
      const gplSolutionTotal = Number(p.totalSolutionGplUsd) || 0;
      const estNetTotal = Number(p.totalEstimatedNetUsd ?? p.estimatedTotalNetUsd) || 0;
      const effectiveNet = isPureGplMode ? gplSolutionTotal : estNetTotal;
      const subList = p.subItemsSummary || p.subItemsBreakdown || [];
      const subsText = subList
        .map(
          (s) =>
            `${s.qty}x ${s.partNumber} (GPL: US$${(Number(s.totalGplUsd) || 0).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })})`
        )
        .join(' + ');

      lines.push(
        `🏆 PROPUESTA #${p.priorityRank} [${p.strategyTag || 'Propuesta Homologada'}] — ${p.recommendedSku.replace(':', ' -> ')} (${p.title})`,
        `   • % Compatibilidad / Homologación: ${p.compatibilityPct}% (${p.compatibilityLabel || p.homologationLabel || 'Homologado'})`,
        `   • Valor GPL Chasis Unitario (Sin Descuento): US$ ${gplChassis.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        `   • Valor GPL Solución Madre-Hijo Unitario (Sin Descuento): US$ ${gplSolutionUnit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        `   • Valor GPL Solución Total (${qty}x, Sin Descuento): US$ ${gplSolutionTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        `   • Mejor Descuento Aplicable: ${effectiveDisc.toFixed(1)}% (${isPureGplMode ? 'Modo GPL Puro 0% Dcto' : p.discountSourceLabel || p.promoBadge || 'Deal Reg'})`,
        `   • Valor Neto Estimado Total: US$ ${effectiveNet.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        `   • Sub-SKUs Hijos Incluidos: ${subsText}`,
        `   • Detalle Técnico: ${p.description}`,
        ``
      );
    });

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      triggerActionToast(
        `📋 Resumen de las ${proposals.length} propuestas con Valor GPL copiado al portapapeles`
      );
    } catch {
      triggerActionToast('⚠️ No se pudo copiar automáticamente al portapapeles');
    }
  };

  // Expandir las 3 propuestas en el BOM CCW al mismo tiempo para compararlas dentro de Cisco CCW
  const handleLoadAllThreeProposalsIntoBom = (itemIdx: number) => {
    if (!extractionResult || !extractionResult.items[itemIdx]) return;
    const baseItem = extractionResult.items[itemIdx];
    const proposals = (proposalsByItemIdx[itemIdx] || []).slice(0, 3);
    if (proposals.length === 0) return;

    const expandedItems: ExtractedRequirementItem[] = [];
    extractionResult.items.forEach((it, idx) => {
      if (idx !== itemIdx) {
        expandedItems.push(it);
        return;
      }
      proposals.forEach((prop, pIdx) => {
        const rawDisc = Number(prop.bestDiscountPct ?? prop.estimatedDiscountPct) || 0;
        const gplTotal = Number(prop.totalSolutionGplUsd) || 0;
        expandedItems.push({
          ...baseItem,
          id: `${baseItem.id || 'item'}-prop-${pIdx + 1}-${Date.now()}`,
          selectedEolAlternativeSku: prop.recommendedSku,
          suggestedActiveSku: prop.recommendedSku,
          keepOriginalSku: false,
          unitListPriceUsd: undefined,
          unitNetPriceUsd: undefined,
          aiSubItems: undefined,
          discountPct: isPureGplMode ? 0 : rawDisc,
          notes: `[Propuesta #${prop.priorityRank} • ${prop.compatibilityPct}% Homologación • GPL Solución US$${gplTotal.toLocaleString('en-US')}] ${prop.title}`,
        });
      });
    });

    setExtractionResult({
      ...extractionResult,
      items: expandedItems,
    });
    triggerActionToast(
      `➕ Se cargaron las ${proposals.length} propuestas homologadas como bloques Madre-Hijo en el BOM CCW`
    );
  };

  // Enviar el BOM ensamblado (con sus Valores GPL y Descuentos) directamente al Cotizador Intcomex principal
  const handleSendBomToIntcomexQuoter = () => {
    if (!extractionResult || assembledRows.length === 0) return;
    try {
      const items = pricePreventaBom(
        assembledRows, quoterParams, typeof globalDiscountPct === 'number' ? globalDiscountPct : 38, isPureGplMode
      );
      const cleanClient = (clientName || extractionResult.clientName || 'Cliente').trim();
      const estimateId = `CFG-${Date.now().toString().slice(-6)}`;
      const calculatedProductTotal = roundQuoteAmount(items.reduce((sum, item) => sum + item.precioVentaExtendido, 0));
      loadDirectEstimateIntoStore({
        fileName: `Preventa_IA_${cleanClient.replace(/\s+/g, '_')}_GPL.xlsx`,
        headerInfo: {
          companyName: 'Preventa IA Pre-Costeo GPL',
          customerName: cleanClient,
          address: '', city: 'Santiago', country: 'Chile', phone: '',
          estimateId,
          dealId: `BOM-${cleanClient.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'CCW'}`,
          priceList: 'Global Price List (GPL US$)',
          date: new Date().toISOString().slice(0, 10),
        },
        items,
        originalProductTotal: roundQuoteAmount(items.reduce((sum, item) => sum + item.netCiscoUnit * item.qty, 0)),
        calculatedProductTotal,
        finalTotalPrice: calculatedProductTotal,
        serviceTotal: 0,
        subscriptionTotal: 0,
        headerRowIndex: 18,
      });
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'No se pudo calcular el BOM.');
    }
  };

  // Gestión del Pool de API Keys
  const handleAddKey = () => {
    const cleanVal = newKeyValue.trim();
    if (!cleanVal) {
      const warnMsg = 'Ingresa una API Key válida antes de guardar en el Pool.';
      setApiModalFeedback({ type: 'warning', text: warnMsg });
      triggerActionToast(`⚠️ ${warnMsg}`);
      return;
    }
    const updated = addApiKeyToPool({
      provider: newProvider,
      label: newKeyLabel,
      apiKey: cleanVal,
      model: newKeyModel,
    });
    setAiSettings(updated);
    setNewKeyValue('');
    setNewKeyLabel('');
    setErrorMsg(null);
    const okMsg = `API Key de ${newProvider.toUpperCase()} guardada en el Pool (${updated.keys.length} registradas).`;
    setApiModalFeedback({ type: 'success', text: okMsg });
    triggerActionToast(`✅ ${okMsg}`);
  };

  const handleCloseApiModal = () => {
    if (newKeyValue.trim()) {
      handleAddKey();
    }
    setApiModalFeedback(null);
    setIsApiModalOpen(false);
  };

  const handleToggleKey = (keyId: string) => {
    const updated: AiConfigSettings = {
      ...aiSettings,
      keys: aiSettings.keys.map((k) => (k.id === keyId ? { ...k, enabled: !k.enabled } : k)),
    };
    saveAiSettings(updated);
    setAiSettings(updated);
  };

  const handleDeleteKey = (keyId: string) => {
    const updated: AiConfigSettings = {
      ...aiSettings,
      keys: aiSettings.keys.filter((k) => k.id !== keyId),
    };
    saveAiSettings(updated);
    setAiSettings(updated);
  };

  const handleToggleWebGrounding = () => {
    const updated: AiConfigSettings = {
      ...aiSettings,
      useCiscoOfficialGrounding: !aiSettings.useCiscoOfficialGrounding,
    };
    saveAiSettings(updated);
    setAiSettings(updated);
  };

  // ============================================================================
  // IDEA 2 & IDEA 6: CÁLCULO EN VIVO DE BALANCE PoE (WATTS), VALORES DE LISTA (GPL) Y DESCUENTOS CCW (%)
  // ============================================================================
  const bomMetrics = useMemo(() => {
    let totalListUsd = 0;
    let totalEstimatedNetUsd = 0;
    let fastTrackCount = 0;
    let eolMigratedCount = 0;
    let coherentCorrectedCount = 0;

    const numericGlobalDisc = isPureGplMode
      ? 0
      : typeof globalDiscountPct === 'number'
        ? globalDiscountPct
        : 38;

    (extractionResult?.items || []).forEach((it) => {
      if (it.isNonExistentSku) coherentCorrectedCount += 1;
      else if (it.isEol2026) eolMigratedCount += 1;
    });

    for (const row of assembledRows) {
      const eff = resolveEffectiveRowPricing(row, numericGlobalDisc, isPureGplMode);
      const rowList = eff.totalListUsd;
      totalListUsd += rowList;
      totalEstimatedNetUsd += eff.totalNetUsd;
      if (!isPureGplMode && row.fastTrackInfo && (row.isParent || rowList > 0) && eff.effectiveDiscountPct > 0) {
        fastTrackCount += 1;
      }
    }

    const totalSavingsUsd = Math.max(0, totalListUsd - totalEstimatedNetUsd);
    const effectiveAvgDiscountPct =
      totalListUsd > 0 ? Number(((totalSavingsUsd / totalListUsd) * 100).toFixed(2)) : 0;

    // Cálculo de Presupuesto PoE Entregado por Switches vs Demandado por APs / Teléfonos IP / Cámaras
    let totalPoeSupplyWatts = 0;
    let totalPoeDemandWatts = 0;
    let poeSwitchesCount = 0;
    let firstUpgradeableSwitchIdx: number | null = null;
    const poweredEndpointsSummary: string[] = [];

    (extractionResult?.items || []).forEach((it, idx) => {
      const qty = it.quantity > 0 ? it.quantity : 1;
      const parentRow = assembledRows.find((r) => r.parentIndex === idx && r.isParent);
      const activeSku = parentRow?.partNumber || it.suggestedActiveSku || '';
      const effectiveHwSku = parentRow?.resolvedChildModel
        ? `${activeSku}:${parentRow.resolvedChildModel}`
        : activeSku;
      const poeInfo = resolvePoeBudgetFromSku(effectiveHwSku);

      const isPoweredEndpointAp =
        it.deviceType === 'access_point' ||
        effectiveHwSku.startsWith('MR') ||
        effectiveHwSku.startsWith('CW91') ||
        effectiveHwSku.startsWith('C91');

      if (poeInfo.poeSupported && poeInfo.maxWatts > 0 && !isPoweredEndpointAp) {
        poeSwitchesCount += qty;
        const redundantBonus =
          it.includeRedundantPsu && (activeSku.startsWith('C9200') || activeSku.startsWith('C9300'))
            ? poeInfo.maxWatts * 0.8
            : 0;
        totalPoeSupplyWatts += (poeInfo.maxWatts + redundantBonus) * qty;

        if (
          firstUpgradeableSwitchIdx === null &&
          poeInfo.maxWatts <= 370 &&
          (effectiveHwSku.includes('48P') || effectiveHwSku.includes('24P'))
        ) {
          firstUpgradeableSwitchIdx = idx;
        }
      }

      // Consumo PoE estimado de equipos alimentados en el BOM
      if (isPoweredEndpointAp) {
        const wattsPerAp = effectiveHwSku.includes('9166') || effectiveHwSku.includes('MR56') ? 30 : 25;
        totalPoeDemandWatts += wattsPerAp * qty;
        poweredEndpointsSummary.push(`${qty}x AP (${wattsPerAp * qty}W)`);
      } else if (
        it.deviceType === 'collaboration' &&
        (effectiveHwSku.startsWith('DP-98') || effectiveHwSku.startsWith('CP-'))
      ) {
        const wattsPerPhone = 12;
        totalPoeDemandWatts += wattsPerPhone * qty;
        poweredEndpointsSummary.push(`${qty}x Teléfono IP (${wattsPerPhone * qty}W)`);
      }
    });

    const poeUtilizationPct =
      totalPoeSupplyWatts > 0
        ? Math.round((totalPoeDemandWatts / totalPoeSupplyWatts) * 100)
        : totalPoeDemandWatts > 0
          ? 100
          : 0;

    return {
      totalListUsd,
      totalEstimatedNetUsd,
      totalSavingsUsd,
      effectiveAvgDiscountPct,
      fastTrackCount,
      eolMigratedCount,
      coherentCorrectedCount,
      totalPoeSupplyWatts: Math.round(totalPoeSupplyWatts),
      totalPoeDemandWatts: Math.round(totalPoeDemandWatts),
      poeSwitchesCount,
      poeUtilizationPct,
      firstUpgradeableSwitchIdx,
      poweredEndpointsSummary,
    };
  }, [assembledRows, extractionResult, globalDiscountPct, isPureGplMode]);

  // Acción 1-Clic para subir un switch de 370W a Full PoE 740W cuando la alerta PoE lo sugiere
  const handleUpgradeSwitchToFullPoe = (idx: number) => {
    if (!extractionResult) return;
    const item = extractionResult.items[idx];
    if (!item) return;
    const currentSku = (item.selectedEolAlternativeSku || item.suggestedActiveSku || '').toUpperCase();
    let upgradedSku: string;
    if (currentSku.startsWith('MS130-SWITCHES:MS130-48')) {
      upgradedSku = 'MS225-48FP-HW';
    } else if (currentSku.includes('C9200L-48P-')) {
      upgradedSku = currentSku.replace('C9200L-48P-', 'C9200L-48FP-');
    } else if (currentSku.includes('C9300L-48P-')) {
      upgradedSku = currentSku.replace('C9300L-48P-', 'C9300L-48PF-');
    } else if (currentSku.includes('C9200-48P-')) {
      // C9200-48P-E/A modular ya soporta Full PoE+ (740W con PWR-C5-1KWAC; hasta 1440W con doble fuente) — no existe C9200-48FP-E
      updateParentItem(idx, {
        includeRedundantPsu: true,
        poeBudget: 'full_poe',
      });
      return;
    } else {
      updateParentItem(idx, { includeRedundantPsu: true });
      return;
    }
    updateParentItem(idx, {
      suggestedActiveSku: upgradedSku,
      selectedEolAlternativeSku: upgradedSku,
      poeBudget: 'full_poe',
    });
  };

  const activeKeysCount = aiSettings.keys.filter((k) => k.enabled && k.apiKey.trim()).length;
  const learnedSkusCount =
    Object.keys(getLearnedCiscoSkus()).length + Object.keys(EOL_CATALOG_2026).length;
  const totalParents = assembledRows.filter((r) => r.isParent).length;
  const totalChildren = assembledRows.filter((r) => !r.isParent).length;

  const areAllTablesCollapsed = useMemo(() => {
    if (!isCcwTableCollapsed) return false;
    const items = extractionResult?.items || [];
    if (items.length === 0) return isCcwTableCollapsed;
    return items.every((_, idx) => Boolean(collapsedChildrenByIdx[idx]));
  }, [isCcwTableCollapsed, extractionResult, collapsedChildrenByIdx]);

  const handleToggleAllTables = useCallback(() => {
    if (areAllTablesCollapsed) {
      setIsCcwTableCollapsed(false);
      setCollapsedChildrenByIdx({});
    } else {
      setIsCcwTableCollapsed(true);
      const all: Record<number, boolean> = {};
      (extractionResult?.items || []).forEach((_, idx) => {
        all[idx] = true;
      });
      setCollapsedChildrenByIdx(all);
    }
  }, [areAllTablesCollapsed, extractionResult]);

  return (
    <div className="max-w-[1600px] mx-auto space-y-4" onPaste={handlePaste}>
      {/* Encabezado Minimalista y Ejecutivo */}
      <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-4 shadow-lg backdrop-blur flex flex-col md:flex-row md:items-center md:justify-between gap-3.5">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                Preventa IA
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-950 text-indigo-300 border border-indigo-700/50">
                Arquitecto Preventa Cisco &bull; Homologación e Ingeniería CCW 2026
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-700/40">
                🇨🇱 Norma Chile (CAB-IT)
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                {learnedSkusCount} SKUs Cero EOL
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Dimensionamiento preventa, homologación de marcas rivales (Aruba, Fortinet, Huawei, Dell, etc.) y jerarquía Madre-Hijo CCW
            </p>
          </div>
        </div>

        {/* Toolbar de Acciones Ejecutivas */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          {/* APIs Cisco (7) */}
          <button
            type="button"
            onClick={() => setIsCiscoSuiteModalOpen(true)}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-cyan-300 border border-cyan-800/50 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5"
            title="Ver las 7 APIs Oficiales de Cisco (OAuth2 M2M, PSIRT, Datafoundation-POE, CX Cloud)"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
            <span>Cisco APIs (7)</span>
          </button>

          {/* APIs IA & Rotación */}
          <button
            type="button"
            onClick={() => setIsApiModalOpen(true)}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-indigo-300 border border-indigo-800/50 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5"
            title="Gestionar claves API y proveedores IA (Gemini, OpenRouter, Groq, DeepSeek)"
          >
            <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
            <span>IA Keys ({activeKeysCount})</span>
          </button>

          {/* Toggle Panel Solicitud IA */}
          <button
            type="button"
            onClick={() => setIsPromptPanelOpen((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              isPromptPanelOpen
                ? 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
                : 'bg-indigo-950 text-indigo-300 border-indigo-600/60 shadow-sm'
            }`}
            title={isPromptPanelOpen ? 'Ocultar panel de solicitud para mayor espacio' : 'Mostrar panel de solicitud'}
          >
            {isPromptPanelOpen ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                <span>Ocultar Solicitud</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-indigo-400" />
                <span>Ver Solicitud</span>
              </>
            )}
          </button>

          {/* Toggle Colapsar / Expandir Todas las Tablas */}
          {assembledRows.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAllTables}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                areAllTablesCollapsed
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-600/60'
                  : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
              }`}
              title={
                areAllTablesCollapsed
                  ? 'Expandir todas las tablas (CCW y Sub-SKUs Hijos)'
                  : 'Ocultar/colapsar todas las tablas para vista ultra compacta'
              }
            >
              {areAllTablesCollapsed ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Expandir Tablas</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                  <span>Ocultar Tablas</span>
                </>
              )}
            </button>
          )}

          {/* Toggle Barra Lateral de la Aplicación */}
          {onToggleNavSidebar && (
            <button
              type="button"
              onClick={onToggleNavSidebar}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                isNavSidebarOpen
                  ? 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
                  : 'bg-emerald-950 text-emerald-300 border-emerald-600/60 shadow-sm'
              }`}
              title={isNavSidebarOpen ? 'Ocultar barra de módulos (Pantalla completa)' : 'Mostrar barra de módulos'}
            >
              {isNavSidebarOpen ? (
                <>
                  <PanelLeftClose className="w-3.5 h-3.5 text-slate-400" />
                  <span>Ocultar Módulos</span>
                </>
              ) : (
                <>
                  <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Módulos</span>
                </>
              )}
            </button>
          )}

          {/* Botón Clear BOM */}
          {(inputText || pastedImage || assembledRows.length > 0) && (
            <button
              type="button"
              onClick={handleClearAllBom}
              className="px-2.5 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/50 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all"
              title="Limpiar solicitud y BOM actual para comenzar uno nuevo"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Limpiar</span>
            </button>
          )}
        </div>
      </div>

      {/* Regla CCW Minimalista (1 Línea Elegante) */}
      <div className="bg-emerald-950/30 border border-emerald-500/20 rounded-xl px-3.5 py-2 flex items-center justify-between text-xs text-slate-300 gap-3">
        <div className="flex items-center gap-2 overflow-hidden">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate text-[11px]">
            <strong className="text-emerald-300">Norma CCW:</strong> En 'BOM Upload' marcar{' '}
            <code className="px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-200 text-[10px] font-mono">
              ☑ Import Lines as assembled configurations
            </code>{' '}
            &bull; Incluye cable Chile <strong className="text-emerald-300">CAB-IT (CAB-ACA/TA-IT)</strong>.
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 shrink-0">
          VALID 2026
        </span>
      </div>

      {/* Barra Resumida cuando el Panel 1 de Solicitud IA está Oculto */}
      {!isPromptPanelOpen && (
        <div className="bg-slate-900/90 border border-indigo-500/30 rounded-2xl p-3.5 shadow-lg flex flex-wrap items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="p-2 rounded-xl bg-indigo-950 text-indigo-400 border border-indigo-700/40 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="text-xs overflow-hidden">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-extrabold text-indigo-300">1. Solicitud en Lenguaje Natural</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[10px] text-slate-300 font-bold border border-slate-700">
                  Cliente: {clientName || 'Cliente'}
                </span>
                {assembledRows.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-950/80 text-[10px] text-emerald-300 font-bold border border-emerald-700/40">
                    {totalParents} Chasis Madre &bull; {assembledRows.length} Líneas CCW
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate max-w-2xl mt-0.5">
                {inputText.trim() || (pastedImage ? '📸 Captura de pantalla analizada' : 'Sin texto escrito')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsPromptPanelOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
              title="Volver a mostrar y editar la solicitud en lenguaje natural o imagen"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Mostrar / Editar Solicitud IA</span>
            </button>

            {onToggleNavSidebar && (
              <button
                type="button"
                onClick={onToggleNavSidebar}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                title={isNavSidebarOpen ? 'Ocultar barra de módulos principales' : 'Mostrar barra de módulos principales'}
              >
                {isNavSidebarOpen ? (
                  <>
                    <PanelLeftClose className="w-3.5 h-3.5 text-slate-400" />
                    <span>Ocultar Módulos</span>
                  </>
                ) : (
                  <>
                    <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Mostrar Módulos</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Grilla Principal: Panel de Entrada IA (Izquierda) + Vista Previa Madre-Hijo CCW (Derecha) */}
      <div className={isPromptPanelOpen ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start' : 'space-y-6'}>
        {/* COLUMNA IZQUIERDA: Entrada Multimodal IA */}
        {isPromptPanelOpen && (
          <div className="xl:col-span-5 bg-slate-900/95 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-300 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-400" />
                  <span>1. Solicitud en Lenguaje Natural o Screenshot (IA)</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsPromptPanelOpen(false)}
                  className="px-2 py-0.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[10px] font-bold text-slate-400 hover:text-slate-200 border border-slate-700 flex items-center gap-1 transition-all cursor-pointer"
                  title="Ocultar barra de solicitud para darle máxima visibilidad a la cotización"
                >
                  <ChevronUp className="w-3 h-3" />
                  <span>Ocultar</span>
                </button>
              </div>

            {/* Chips rápidos de sugerencia */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  setInputText(
                    'Cotizar 1 switch Catalyst WS-C2960X-24PS-L con licencia por 3 años'
                  )
                }
                className="px-2 py-0.5 rounded-md bg-emerald-950/60 hover:bg-emerald-900/80 text-[10px] font-medium text-emerald-300 border border-emerald-700/40 cursor-pointer transition-colors"
                title="Probar solicitud EOL (WS-C2960X-24PS-L -> C9200L) con 3 propuestas GPL"
              >
                EOL 2960X &rarr; C9200L
              </button>
              <button
                type="button"
                onClick={() =>
                  setInputText(
                    'Cotizar 1 switch Meraki MS210-48FP con licencia por 3 años'
                  )
                }
                className="px-2 py-0.5 rounded-md bg-amber-950/50 hover:bg-amber-900/70 text-[10px] font-medium text-amber-300 border border-amber-700/40 cursor-pointer transition-colors"
                title="Cargar caso Meraki MS210-48FP con 3 propuestas homologadas"
              >
                Meraki MS210
              </button>
              <button
                type="button"
                onClick={() =>
                  setInputText(
                    'Mauricio, cotízame 2 switches de 24 bocas PoE Catalyst con 12 APs Wi-Fi 6 y licencia por 3 años'
                  )
                }
                className="px-2 py-0.5 rounded-md bg-slate-800/80 hover:bg-slate-700 text-[10px] font-medium text-indigo-300 border border-slate-700 cursor-pointer transition-colors"
                title="Cargar caso Switching + Wi-Fi con cálculo PoE en vivo"
              >
                24P PoE + Wi-Fi 6
              </button>
              <button
                type="button"
                onClick={() =>
                  setInputText(
                    'Necesito 1 servidor UCS C220-M6S, 2 switches industriales IE-2000-8TC-B PoE para faena minera, 1 firewall ASA5508-X y 10 teléfonos IP CP-7841-K9 por 3 años con SmartNet'
                  )
                }
                className="px-2 py-0.5 rounded-md bg-indigo-950/50 hover:bg-indigo-900/70 text-[10px] font-medium text-indigo-300 border border-indigo-700/40 cursor-pointer transition-colors"
                title="Probar UCS M7, Switches Industriales IE, Firewall FPR y Colaboración"
              >
                UCS M7 + Minería IE
              </button>
            </div>
          </div>

          {/* Nombre del cliente y Selector de Cable de Poder Norma Chile (CAB-IT por defecto) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Cliente / Proyecto (Nombre de archivo)
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ej. Minera_Escondida"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1 flex items-center gap-1">
                <Plug className="w-3 h-3" />
                <span>Cable de Poder (Por defecto Chile CAB-IT)</span>
              </label>
              <select
                value={defaultPowerCord}
                onChange={(e) => handleGlobalPowerCordChange(e.target.value as PowerCordStandard)}
                className="w-full bg-slate-950 border border-emerald-700/50 rounded-xl px-3 py-2 text-xs text-emerald-200 font-semibold focus:outline-none focus:border-emerald-500"
                title="En Chile se utiliza por defecto el cable Norma Italiana/Chilena CEI 23-16 (CAB-ACA / CAB-TA-IT / MA-PWR-CORD-IT). Si el cliente pide otro en texto o foto, se prioriza el del cliente."
              >
                <option value="italy_chile">
                  🇨🇱/🇮🇹 Italia / Norma Chile (CAB-IT: CAB-ACA / CAB-TA-IT) [Defecto]
                </option>
                <option value="rack_pdu">
                  🔌 Rack PDU Data Center (CAB-C13-C14-2M / CAB-C15-CBN)
                </option>
                <option value="schuko_eu">
                  🇪🇺 Schuko Europeo (CAB-ACE / CAB-TA-EU)
                </option>
                <option value="nema_us">
                  🇺🇸 NEMA 5-15P USA / Americano (CAB-AC / CAB-TA-NA)
                </option>
                <option value="argentina_iram">
                  🇦🇷 Argentina IRAM (CAB-ACR / CAB-TA-AR)
                </option>
              </select>
            </div>
          </div>

          {/* Textarea de correo / requerimiento en lenguaje natural */}
          <div>
            <textarea
              rows={6}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Escribe o pega aquí el requerimiento en lenguaje natural o equipo a homologar (ej: 'Homologar switch Aruba CX 6200F 24G PoE+ a Cisco', 'Fortigate 60F', 'Huawei S5735-L48P4X', 'Cotizar switch Meraki MS130-24P') o pega un pantallazo con Ctrl + V..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 leading-relaxed resize-y"
            />
          </div>

          {/* Zona de Captura de Pantalla (Ctrl+V o Drag & Drop) */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleImageFileSelect(e.dataTransfer.files[0]);
              }
            }}
            className="border border-dashed border-slate-700 hover:border-indigo-500/60 bg-slate-950/60 rounded-xl p-3.5 transition-all"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,.xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  void handleImageFileSelect(e.target.files[0]);
                }
                e.target.value = '';
              }}
            />

            {attachedDocument && (
              <div className="mb-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-950/60 border border-indigo-500/40 text-xs">
                <div className="truncate">
                  <span className="font-bold text-indigo-200 block truncate">
                    📄 PDF RFP Adjunto: {attachedDocument.name}
                  </span>
                  <span className="text-[10px] text-indigo-300/80">
                    Envío nativo multimodal a Gemini con Structured Outputs
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedDocument(null)}
                  className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-700/40 cursor-pointer shrink-0"
                  title="Quitar documento PDF"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {pastedImage ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center space-x-3 overflow-hidden">
                  <img
                    src={sanitizeSafeImageDataUrl(pastedImage.previewUrl)}
                    alt="Captura pegada"
                    className="w-16 h-16 object-cover rounded-lg border border-indigo-500/40 shrink-0"
                  />
                  <div className="text-xs overflow-hidden">
                    <span className="font-bold text-emerald-300 block">
                      Captura lista para análisis por Visión IA (Gemini 3.6/3.8 Flash)
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {pastedImage.mimeType} &bull; Puedes enviarla sola o acompañada de texto
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPastedImage(null)}
                  className="p-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-700/40 cursor-pointer shrink-0"
                  title="Quitar imagen"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-between cursor-pointer text-xs text-slate-400 hover:text-slate-200"
              >
                <div className="flex items-center space-x-2.5">
                  <ImageIcon className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span>
                    Pega un pantallazo (<strong className="text-indigo-300">Ctrl + V</strong>) o adjunta <strong className="text-emerald-300">PDF RFP / Excel BOM</strong>
                  </span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  PNG / PDF / XLSX
                </span>
              </div>
            )}
          </div>

          {/* Botones de Acción: Generar con IA + Cancelar + Botón Clear */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleGenerateConfig}
              disabled={isGenerating}
              className="flex-1 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-black text-xs sm:text-sm shadow-lg shadow-indigo-600/30 flex items-center justify-center space-x-2 transition-all cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span className="truncate">{aiProgressText || 'Analizando con IA y Estructurando Madre-Hijo...'}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generar Configuración con IA</span>
                </>
              )}
            </button>

            {isGenerating && (
              <button
                type="button"
                onClick={handleCancelGenerateConfig}
                className="py-3 px-4 rounded-xl bg-rose-700 hover:bg-rose-600 text-white border border-rose-500 font-bold text-xs sm:text-sm flex items-center space-x-1.5 transition-all cursor-pointer shrink-0"
                title="Cancelar análisis de IA en curso"
              >
                <X className="w-4 h-4" />
                <span>Cancelar</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClearAllBom}
              disabled={isGenerating}
              className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-rose-950/80 text-slate-300 hover:text-rose-200 border border-slate-700 hover:border-rose-700/50 font-bold text-xs sm:text-sm flex items-center space-x-1.5 transition-all cursor-pointer shrink-0"
              title="Limpiar texto, imagen y BOM generado (Clear)"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Clear</span>
            </button>
          </div>

          {/* Toggle de Creación Manual (Desactivado por defecto) */}
          <div className="pt-3 border-t border-slate-800/80 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[11px] text-slate-400 font-semibold">
                Adición Manual de SKUs (Opcional)
              </span>
              <button
                type="button"
                onClick={() => setIsManualModeEnabled((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                  isManualModeEnabled
                    ? 'bg-indigo-950/80 text-indigo-300 border-indigo-700/50'
                    : 'bg-slate-950 text-slate-500 border-slate-800 hover:text-slate-300'
                }`}
              >
                {isManualModeEnabled ? 'Activado' : 'Desactivado por defecto (Prioridad IA)'}
              </button>
            </div>

            {isManualModeEnabled && (
              <div className="flex items-center gap-2 animate-fade-in">
                <input
                  type="text"
                  value={manualSkuInput}
                  onChange={(e) => setManualSkuInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddManualItem();
                  }}
                  placeholder="Ej. IE-3300-8P2S-E, UCSC-C220-M7S, DP-9851-K9 o C9200L-48P-4X-E"
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
                <input
                  type="number"
                  min={1}
                  value={manualQtyInput}
                  onChange={(e) => setManualQtyInput(Math.max(1, Number(e.target.value) || 1))}
                  className="w-16 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-white text-center font-mono focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddManualItem}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir</span>
                </button>
              </div>
            )}
          </div>

          {/* Aviso Proactivo si no hay modelo IA corporativo habilitado en servidor */}
          {edgeAiStatus.checked &&
            !edgeAiStatus.hasAnyConfigured && (
              <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-100 text-[11px] flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <span className="font-bold text-amber-200">Modo corporativo local activo:</span>{' '}
                    no hay un modelo externo aprobado habilitado en el servidor en este momento. El análisis continuará mediante el motor determinístico local sin enviar datos fuera del equipo.
                  </div>
                </div>
              </div>
            )}

          {/* Mensajes de Error o Log de Rotación de APIs */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-600/50 text-rose-200 text-xs flex items-start space-x-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="whitespace-pre-line leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {extractionResult?.rotatedKeysLog && extractionResult.rotatedKeysLog.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-600/40 text-amber-200 text-[11px] space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-amber-300">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Rotación Automática de Tokens Ejecutada:</span>
              </div>
              {extractionResult.rotatedKeysLog.map((log, i) => (
                <div key={i} className="font-mono text-[10px] text-amber-200/90">
                  • {log}
                </div>
              ))}
            </div>
          )}
        </div>
        )}

        {/* COLUMNA DERECHA: Estructura Madre-Hijo, Calculadora PoE, Pre-Cotización USD y Tabla 10 Columnas CCW */}
        <div className={`min-w-0 ${isPromptPanelOpen ? 'xl:col-span-7 space-y-5' : 'w-full space-y-5'}`}>
          {/* Toast de confirmación de acciones ejecutivas */}
          {actionToast && (
            <div className="p-3 rounded-xl bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 text-xs font-bold flex items-center justify-between gap-2 shadow-lg animate-fade-in">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{actionToast}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionToast(null)}
                className="text-emerald-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Tarjeta de Equipos Madre e Hijos */}
          <div className="bg-slate-900/95 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  <span>
                    2. Estructura Ensamblada Madre-Hijo ({totalParents} Equipos Madre &bull; {totalChildren} Sub-SKUs Hijos)
                  </span>
                </h3>
                {extractionResult?.providerUsed && (() => {
                  const isLocalFallback = /determin[ií]stic|local/i.test(extractionResult.providerUsed);
                  return (
                    <div className="mt-1 space-y-1">
                      <p className="text-[11px] text-slate-400 flex items-center flex-wrap gap-1.5">
                        {isLocalFallback ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/50 text-amber-300 font-bold text-[10px]">
                            ⚠️ SIN IA REMOTA (Motor Local Determinístico)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 font-bold text-[10px]">
                            🤖 IA Cloud Activa
                          </span>
                        )}
                        <strong className={isLocalFallback ? 'text-amber-200' : 'text-indigo-300'}>
                          {extractionResult.providerUsed}
                        </strong>
                        {extractionResult.keyLabelUsed ? ` (${extractionResult.keyLabelUsed})` : ''}
                      </p>
                      {isLocalFallback && extractionResult.rotatedKeysLog && extractionResult.rotatedKeysLog.length > 0 && (
                        <div className="text-[10px] font-mono text-amber-300/90 bg-amber-950/40 border border-amber-600/30 rounded-lg px-2.5 py-1.5">
                          {extractionResult.rotatedKeysLog[extractionResult.rotatedKeysLog.length - 1]}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {assembledRows.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleToggleAllTables}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                    title={
                      areAllTablesCollapsed
                        ? 'Expandir todas las tablas (CCW y Sub-SKUs Hijos)'
                        : 'Ocultar/colapsar todas las tablas'
                    }
                  >
                    {areAllTablesCollapsed ? (
                      <>
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Expandir Tablas</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                        <span>Ocultar Tablas</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleAuditAllCiscoApis}
                    disabled={isAuditingAllApis}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-indigo-950/90 hover:bg-indigo-900 text-indigo-200 border border-indigo-600/50 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                    title="Auditar todos los equipos Madre en 1 clic contra las APIs de Cisco (EOL Cisco/Meraki, PSIRT y Datafoundation-POE)"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      {isAuditingAllApis ? 'Auditando APIs Cisco...' : 'Auditar Todo (Cisco APIs)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleSmartNetAll}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-indigo-950 text-cyan-300 border border-cyan-700/40 text-xs font-bold transition-all cursor-pointer"
                    title="Agregar o quitar Soporte Oficial Cisco SmartNet (CON-SNT) en todos los equipos Madre"
                  >
                    <Wrench className="w-3.5 h-3.5 text-cyan-400" />
                    <span>+ SmartNet (CON-SNT) Todo</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadProposalsComparisonExcel}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-amber-950/80 hover:bg-amber-900 text-amber-200 border border-amber-600/50 text-xs font-bold transition-all cursor-pointer"
                    title="Descargar Excel Comparativo de las 3+ Propuestas Homologadas con Valor GPL (Sin Descuentos), % Homologación, Mejor Descuento y Sheet1 CCW"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-400" />
                    <span>Excel 3 Propuestas GPL</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadNetformxCsv}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                    title="Exportar archivo CSV oficial compatible con Netformx DesignXpert"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Netformx CSV</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendBomToIntcomexQuoter}
                    className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
                    title="Enviar el BOM ensamblado con sus Valores GPL al Cotizador Intcomex principal para pre-costear Internación, Arancel (6% HW / 0% Licencias) y Margen"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>Pre-Costear en Cotizador</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadCcwExcel}
                    className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-lg shadow-emerald-600/30 transition-all cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Descargar Excel CCW ({assembledRows.length} líneas)</span>
                  </button>
                </div>
              )}
            </div>

            {/* IDEA 6 MEJORADA: ANALIZADOR DE VALORES DE LISTA (GPL SIN DESCUENTOS), DESCUENTOS CCW (%) Y PRESUPUESTO PoE */}
            {assembledRows.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Resumen Financiero Preliminar USD + Simulador de Descuento CCW / Modo GPL Puro */}
                <div className="p-3.5 rounded-xl bg-gradient-to-br from-slate-950 to-indigo-950/40 border border-indigo-500/30 flex flex-col justify-between gap-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                        <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Valor GPL (Sin Descuentos) &amp; Analizador de Descuentos CCW</span>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-3 pt-1">
                        <div>
                          <span className="text-[10px] text-amber-300 font-bold block">
                            Valor GPL Total (Sin Descuento)
                          </span>
                          <span className="font-mono text-sm font-black text-white">
                            US${' '}
                            {bomMetrics.totalListUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                        <div className="pl-3 border-l border-slate-800">
                          <span className="text-[10px] text-emerald-400 font-semibold block">
                            {isPureGplMode
                              ? 'Neto Modo GPL Puro (0% Dcto)'
                              : `Neto Est. (${bomMetrics.effectiveAvgDiscountPct.toFixed(1)}% Dcto Prom.)`}
                          </span>
                          <span className="font-mono text-sm font-black text-emerald-300">
                            US${' '}
                            {bomMetrics.totalEstimatedNetUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                        <div className="pl-3 border-l border-slate-800">
                          <span className="text-[10px] text-cyan-300 font-semibold block">
                            Ahorro Total Dcto.
                          </span>
                          <span className="font-mono text-xs font-black text-cyan-200">
                            -US${' '}
                            {bomMetrics.totalSavingsUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => setIsPureGplMode((prev) => !prev)}
                        className={`px-2.5 py-1 rounded-lg border text-[10px] font-black transition-all cursor-pointer block ${
                          isPureGplMode
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-sm'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-500/50 hover:text-amber-200'
                        }`}
                        title="Alternar entre Vista Valor GPL Puro (0% Descuento) y Vista con Descuento Estimado CCW"
                      >
                        {isPureGplMode
                          ? '💵 Modo GPL Puro Activo (0% Dcto)'
                          : 'Ver solo Valor GPL (0% Dcto)'}
                      </button>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-950/90 border border-emerald-700/50 text-[10px] font-bold text-emerald-300 block">
                        {bomMetrics.fastTrackCount > 0
                          ? `⚡ ${bomMetrics.fastTrackCount} SKU Fast Track`
                          : 'Precios GPL CCW 2026'}
                      </span>
                    </div>
                  </div>

                  {/* Barra inferior: Simulador de % Descuento Global Partner/Deal Reg + Norma Cable */}
                  <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between flex-wrap gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-300 font-semibold">
                        Simular Dcto. Global Deal/Partner:
                      </span>
                      <div className="inline-flex items-center bg-slate-900 border border-indigo-500/40 rounded-lg px-2 py-0.5">
                        <input
                          type="number"
                          min={0}
                          max={95}
                          step={0.5}
                          disabled={isPureGplMode}
                          placeholder="Auto (38%)"
                          value={isPureGplMode ? 0 : globalDiscountPct === '' ? '' : globalDiscountPct}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '') {
                              setGlobalDiscountPct('');
                            } else {
                              setGlobalDiscountPct(Math.min(95, Math.max(0, Number(val))));
                            }
                          }}
                          className="w-16 bg-transparent text-emerald-300 font-mono font-bold text-xs focus:outline-none text-right disabled:opacity-50"
                        />
                        <span className="text-slate-400 font-mono ml-1">%</span>
                      </div>
                      {globalDiscountPct !== '' && !isPureGplMode && (
                        <button
                          type="button"
                          onClick={() => setGlobalDiscountPct('')}
                          className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                        >
                          Restaurar Auto
                        </button>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400">
                      Cable:{' '}
                      {defaultPowerCord === 'italy_chile'
                        ? '🇨🇱/🇮🇹 CAB-IT'
                        : defaultPowerCord === 'rack_pdu'
                          ? '🔌 PDU C13-C14/C15'
                          : defaultPowerCord === 'schuko_eu'
                            ? '🇪🇺 Schuko'
                            : defaultPowerCord === 'nema_us'
                              ? '🇺🇸 NEMA USA'
                              : '🇦🇷 IRAM AR'}
                    </span>
                  </div>
                </div>

                {/* Calculadora y Alerta Inteligente de Presupuesto PoE en Vivo */}
                <PoeBudgetCard
                  bomMetrics={bomMetrics}
                  onUpgradeSwitchToFullPoe={handleUpgradeSwitchToFullPoe}
                />
              </div>
            )}

            {!extractionResult || extractionResult.items.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-slate-800 rounded-xl bg-slate-950/40 space-y-2">
                <FileSpreadsheet className="w-10 h-10 text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-400">
                  Esperando instrucciones en lenguaje natural o captura de pantalla (Ctrl + V).
                </p>
                <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                  La IA analizará tu solicitud y armará automáticamente cada equipo <strong>MADRE (Chasis/Contenedor)</strong> junto con sus líneas <strong>HIJO (Hardware, Licencia DNA/Meraki, Fuente, Cable Norma Chile CAB-IT, Stack, SmartNet)</strong> y entregará <strong>al menos 3 propuestas homologadas con su Valor GPL (Sin Descuentos)</strong> ordenadas por prioridad.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* CO-PILOTO PREVENTA IA: AUDITORÍA PARALELA DE CONCORDANCIA LENGUAJE NATURAL vs BOM CCW */}
                <AiDiscrepancyCard
                  discrepancyReport={discrepancyReport}
                  showComplianceDetails={showComplianceDetails}
                  onToggleComplianceDetails={() => setShowComplianceDetails((prev) => !prev)}
                  onApplyDiscrepancyFix={handleApplyDiscrepancyFix}
                />

                {extractionResult.items.map((item, idx) => {
                  const parentRow = assembledRows.find((r) => r.parentIndex === idx && r.isParent);
                  const childRows = assembledRows.filter((r) => r.parentIndex === idx && !r.isParent);
                  const activeSku = parentRow?.partNumber || item.suggestedActiveSku || '';
                  const effectiveHardwareSku = parentRow?.resolvedChildModel
                    ? `${activeSku}:${parentRow.resolvedChildModel}`
                    : activeSku;
                  const poeInfo = resolvePoeBudgetFromSku(effectiveHardwareSku);
                  const itemAdvisories = psirtByIndex[idx] || [];
                  const itemProposals = proposalsByItemIdx[idx] || [];
                  const isSingleProductRequest = extractionResult.items.length === 1;
                  const showProposalsPanel =
                    isSingleProductRequest ||
                    Boolean(item.isCompetitorBrand) ||
                    Boolean(item.isEol2026) ||
                    Boolean(item.isNonExistentSku) ||
                    Boolean(parentRow?.wasReplacedFromEol) ||
                    Boolean(expandedProposalsByIdx[idx]);

                  const hasEolAlternative = Boolean(
                    !item.isNonExistentSku &&
                      item.rawMentionedSku &&
                      effectiveHardwareSku &&
                      item.rawMentionedSku.toUpperCase() !== effectiveHardwareSku.toUpperCase()
                  );

                  // Detectar si este equipo Madre es Meraki para mostrar el selector contextual Suscripción vs Co-Term
                  const isMerakiItem =
                    activeSku.startsWith('MR') ||
                    activeSku.startsWith('MS') ||
                    activeSku.startsWith('MX') ||
                    activeSku.startsWith('MV') ||
                    activeSku.endsWith('-MR');

                  // Detectar si el equipo soporta módulos SFP / Fibra / DAC
                  const supportsTransceivers =
                    item.deviceType === 'switch' ||
                    item.deviceType === 'industrial_switch' ||
                    item.deviceType === 'nexus_dc' ||
                    item.deviceType === 'router' ||
                    item.deviceType === 'firewall' ||
                    item.deviceType === 'server_ucs';

                  const isLicenseItem =
                    item.deviceType === 'license_only' ||
                    activeSku.startsWith('A-FLEX') ||
                    activeSku.startsWith('E3-') ||
                    activeSku.startsWith('EA-') ||
                    activeSku.startsWith('UMB-') ||
                    activeSku.startsWith('DUO-') ||
                    activeSku.startsWith('CON-') ||
                    activeSku.startsWith('LIC-') ||
                    activeSku.startsWith('AC-');

                  // Detectar si el equipo lleva cable de poder AC seleccionable (CAB-IT / PDU / Schuko / NEMA / IRAM)
                  const usesPowerCord =
                    !isLicenseItem &&
                    !activeSku.startsWith('MR') &&
                    !activeSku.startsWith('CW91') &&
                    !activeSku.startsWith('DP-98');

                  return (
                    <div
                      key={item.id || idx}
                      className={`p-4 rounded-xl bg-slate-950/90 border space-y-3 transition-all ${
                        item.isNonExistentSku
                          ? 'border-rose-600/70 hover:border-rose-500'
                          : 'border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center flex-wrap gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                                isLicenseItem
                                  ? 'bg-cyan-950 text-cyan-300 border-cyan-700/50'
                                  : 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                              }`}
                            >
                              {isLicenseItem
                                ? `SUSCRIPCIÓN #${idx + 1} (Licencia Software CCW)`
                                : `MADRE #${idx + 1} (${parentRow?.resolvedChildModel ? 'Contenedor CCW' : 'Chasis'})`}
                            </span>
                            <span className="font-mono text-sm font-black text-white">
                              {activeSku}
                            </span>
                            {parentRow?.resolvedChildModel && (
                              <span className="px-2 py-0.5 rounded bg-indigo-950 text-indigo-200 border border-indigo-600/40 font-mono text-xs font-bold">
                                &rarr; Hijo 1.1: {parentRow.resolvedChildModel}
                              </span>
                            )}

                            {/* Badge Homologación Multi-Marca Competidor */}
                            {item.isCompetitorBrand && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-950 text-emerald-200 border border-emerald-500/80 flex items-center gap-1 shadow-sm">
                                <ArrowLeftRight className="w-3 h-3 text-emerald-400" />
                                <span>
                                  Homologación Multi-Marca: {item.competitorBrand || 'Competidor'} ({item.competitorModel || item.rawMentionedSku}) &rarr; Cisco
                                </span>
                              </span>
                            )}

                            {/* Badge Anti-Alucinación (SKU Inexistente) vs Reconciliación Coherente vs EOL vs Vigente 2026 */}
                            {item.isNonExistentSku ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-950 text-rose-200 border border-rose-500/80 flex items-center gap-1">
                                <span>
                                  🚫 SKU INEXISTENTE EN CCW ({item.rawMentionedSku}) &bull; Alucinación Bloqueada
                                </span>
                              </span>
                            ) : parentRow?.wasReplacedFromEol ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/80 text-amber-300 border border-amber-600/40 flex items-center gap-1">
                                <span>Reemplazo EOL 2026 (de {item.rawMentionedSku})</span>
                              </span>
                            ) : item.wasCorrectedFromClientTypo ? (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-500/60 flex items-center gap-1"
                                title={
                                  item.coherentCorrectionNote ||
                                  `Reconciliado coherentemente desde ${item.rawMentionedSku}`
                                }
                              >
                                <Sparkles className="w-3 h-3 text-emerald-400" />
                                <span>
                                  P/N Coherente Validado CCW (de {item.rawMentionedSku})
                                </span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-950/80 text-indigo-300 border border-indigo-600/40">
                                Vigente 2026
                              </span>
                            )}
                            {(() => {
                              const eoxLookupKey = (parentRow?.resolvedChildModel || activeSku || '').toUpperCase();
                              const eoxRec = eoxBySku[eoxLookupKey];
                              if (!eoxRec) return null;
                              const isLive = eoxRec.source === 'cisco_eox_v5_live';
                              return (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    eoxRec.isEol
                                      ? 'bg-rose-950/90 text-rose-200 border-rose-500/60'
                                      : isLive
                                        ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/50'
                                        : 'bg-slate-800/90 text-slate-300 border-slate-600/50'
                                  }`}
                                  title={
                                    eoxRec.isEol
                                      ? `EoS: ${eoxRec.endOfSaleDate || 'N/D'} · Migración: ${eoxRec.migrationProductId || 'Consultar'}`
                                      : `Verificado por ${isLive ? 'Cisco Support EoX v5 API en vivo' : 'Catálogo Local 2026'}`
                                  }
                                >
                                  {eoxRec.isEol
                                    ? `EoX v5 EOL (${eoxRec.endOfSaleDate || 'Anunciado'})`
                                    : isLive
                                      ? 'Cisco EoX v5 Live ✓'
                                      : `Catálogo Local 2026${eoxAuditSource === 'local_catalog_2026' ? '' : ' ✓'}`}
                                </span>
                              );
                            })()}

                            {/* Badge Prioridad #1 cuando el cliente pidió un cable específico en texto o foto */}
                            {item.clientRequestedPowerCord && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-500/60 flex items-center gap-1"
                                title={
                                  item.clientPowerCordLabel ||
                                  'Cable de poder solicitado explícitamente por el cliente en lenguaje natural o imagen'
                                }
                              >
                                <Plug className="w-3 h-3 text-emerald-400" />
                                <span>Cable Solicitado por Cliente (Prioridad #1)</span>
                              </span>
                            )}

                            {/* Badge Datafoundation-POE Oficial */}
                            {poeInfo.poeSupported && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/70 text-amber-300 border border-amber-700/50 flex items-center gap-1"
                                title={poeInfo.notes || poeInfo.poeClass}
                              >
                                <Zap className="w-3 h-3 text-amber-400" />
                                <span>
                                  PoE: {poeInfo.maxWatts}W ({poeInfo.standard})
                                </span>
                              </span>
                            )}

                            {/* Badge Fast Track si el SKU está en Fast Track DB */}
                            {parentRow?.fastTrackInfo && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-950 text-cyan-300 border border-cyan-500/50 flex items-center gap-1">
                                <Zap className="w-3 h-3 text-cyan-400" />
                                <span>
                                  FAST TRACK ({parentRow.fastTrackInfo.distributorDiscount}% Dcto Disti)
                                </span>
                              </span>
                            )}

                            {/* Insignia Golden Template CCW Verificado (Cero Alucinaciones) */}
                            {parentRow?.isGoldenTemplate && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-black bg-gradient-to-r from-amber-500/25 via-yellow-500/20 to-amber-500/25 text-amber-300 border border-amber-500/60 flex items-center gap-1 shadow-sm"
                                title={`${parentRow.goldenTemplateName || 'Plantilla Madre-Hijo'} • Verificada 100% en ${parentRow.goldenTemplateSource || 'Cisco CCW'}. Cero alucinaciones.`}
                              >
                                <Crown className="w-3 h-3 text-amber-400" />
                                <span>GOLDEN TEMPLATE CCW</span>
                              </span>
                            )}

                            {/* Valor GPL Unitario Chasis (Sin Descuento) y Valor GPL Solución Madre-Hijo (Sin Descuento) */}
                            {typeof parentRow?.unitChassisGplUsd === 'number' &&
                              parentRow.unitChassisGplUsd > 0 && (
                                <span
                                  className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-900 text-amber-300 border border-amber-700/40"
                                  title="Valor GPL Unitario del Chasis físico sin descuentos"
                                >
                                  GPL Chasis (Sin Dcto): US${' '}
                                  {parentRow.unitChassisGplUsd.toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </span>
                              )}
                            {typeof parentRow?.totalSolutionGplUsd === 'number' &&
                              parentRow.totalSolutionGplUsd > 0 && (
                                <span
                                  className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-600/50"
                                  title="Valor GPL Total de la Solución Madre-Hijo completa (Chasis + Licencia + Fuente/Cable) sin descuentos"
                                >
                                  GPL Solución Total (Sin Dcto): US${' '}
                                  {parentRow.totalSolutionGplUsd.toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </span>
                              )}

                            {/* Link Oficial Cisco.com */}
                            {sanitizeSafeHttpUrl(parentRow?.officialCiscoUrl, ['cisco.com']) && (
                              <a
                                href={sanitizeSafeHttpUrl(parentRow?.officialCiscoUrl, ['cisco.com'])}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-400 hover:text-indigo-300 underline"
                              >
                                <span>Ficha Oficial Cisco.com</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>

                          {parentRow?.eolReason && (
                            <p
                              className={`text-[11px] font-medium ${
                                item.isNonExistentSku ? 'text-rose-300' : 'text-amber-300/90'
                              }`}
                            >
                              ↳ {parentRow.eolReason}
                            </p>
                          )}
                        </div>

                        {/* Botón Ver 3 Propuestas Homologadas, PSIRT, alternar SKU original vs Reemplazo EOL y botón eliminar */}
                        <div className="flex items-center gap-2 flex-wrap">
                          {!isSingleProductRequest &&
                            !item.isEol2026 &&
                            !item.isNonExistentSku &&
                            !parentRow?.wasReplacedFromEol && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedProposalsByIdx((prev) => ({
                                    ...prev,
                                    [idx]: !prev[idx],
                                  }))
                                }
                                className="px-2.5 py-1 rounded-lg bg-indigo-950/90 hover:bg-indigo-900 text-[11px] font-bold text-indigo-200 border border-indigo-500/50 flex items-center gap-1 cursor-pointer"
                                title="Ver al menos 3 propuestas homologadas con su Valor GPL (Sin Descuentos) y ranking de prioridad"
                              >
                                <Award className="w-3.5 h-3.5 text-amber-400" />
                                <span>
                                  {expandedProposalsByIdx[idx]
                                    ? 'Ocultar 3 Propuestas GPL'
                                    : `Ver ${itemProposals.length} Propuestas Homologadas & GPL`}
                                </span>
                              </button>
                            )}

                          <button
                            type="button"
                            onClick={() =>
                              handleAuditPsirtForItem(idx, parentRow?.resolvedChildModel || activeSku)
                            }
                            disabled={loadingPsirtIndex === idx}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-[11px] font-bold text-cyan-300 border border-cyan-700/50 flex items-center gap-1 cursor-pointer"
                            title="Consultar vulnerabilidades y CVEs en vivo en Cisco PSIRT openVuln API v2"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                            <span>
                              {loadingPsirtIndex === idx ? 'Consultando PSIRT...' : 'Auditar PSIRT'}
                            </span>
                          </button>

                          {hasEolAlternative && (
                            <button
                              type="button"
                              onClick={() =>
                                updateParentItem(idx, { keepOriginalSku: !item.keepOriginalSku })
                              }
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-[11px] font-semibold text-amber-300 border border-amber-600/40 cursor-pointer"
                              title="Alternar entre el reemplazo 2026 y el SKU mencionado originalmente"
                            >
                              {item.keepOriginalSku
                                ? `Usar Reemplazo Vigente CCW`
                                : `Mantener Original (${item.rawMentionedSku})`}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setShowHomologationComparisonByIdx((prev) => ({
                                ...prev,
                                [idx]: prev[idx] === undefined ? !item.isCompetitorBrand : !prev[idx],
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-all ${
                              (showHomologationComparisonByIdx[idx] ?? item.isCompetitorBrand)
                                ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/60 shadow-sm shadow-emerald-950/40 ring-1 ring-emerald-400/30'
                                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700 hover:border-emerald-500/50'
                            }`}
                            title="Ver comparativa técnica de homologación lado a lado con lo más relevante de cada equipo"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400" />
                            <span>
                              {(showHomologationComparisonByIdx[idx] ?? item.isCompetitorBrand)
                                ? 'Ocultar Comparativa'
                                : 'Comparativa de Homologación'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => removeParentItem(idx)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
                            title="Eliminar este bloque Madre-Hijo"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* ============================================================================
                          COMPARATIVA DE HOMOLOGACIÓN TÉCNICA (COMPETIDORES U HOMOLOGACIÓN SOLICITADA)
                          Muestra comparativa lado a lado con lo más relevante de cada uno para
                          saber si está bien homologado, preservando el % de homologación.
                         ============================================================================ */}
                      {(showHomologationComparisonByIdx[idx] ?? Boolean(item.isCompetitorBrand)) && (
                        <div className="mb-3">
                          <HomologationComparisonCard
                            comparison={generateHomologationComparison({
                              rawCompetitorText: item.competitorModel || item.rawMentionedSku,
                              competitorBrand: item.competitorBrand,
                              selectedCiscoSku: effectiveHardwareSku,
                              homologationPct:
                                itemProposals.find(
                                  (p) =>
                                    p.recommendedSku.toUpperCase() === effectiveHardwareSku.toUpperCase() ||
                                    p.recommendedSku.toUpperCase() === activeSku.toUpperCase()
                                )?.compatibilityPct ?? 100,
                              establishedProposals: itemProposals.map((p) => ({
                                sku: p.recommendedSku,
                                title: p.title,
                                strategyTag: p.strategyTag,
                                homologationPct: p.compatibilityPct,
                                homologationLabel: p.homologationLabel,
                                unitGplUsd: p.unitSolutionGplUsd,
                                totalGplUsd: p.totalSolutionGplUsd,
                                discountPct: isPureGplMode
                                  ? 0
                                  : (p.bestDiscountPct ?? p.estimatedDiscountPct),
                                isFastTrackEligible: p.isFastTrackEligible,
                              })),
                            })}
                            onSelectCiscoSku={(sku) =>
                              updateParentItem(idx, {
                                selectedEolAlternativeSku: sku,
                                suggestedActiveSku: sku,
                                keepOriginalSku: false,
                              })
                            }
                            initiallyExpanded={true}
                          />
                        </div>
                      )}

                      {/* ============================================================================
                          PANEL DE 3+ PROPUESTAS HOMOLOGADAS CON VALOR GPL (SIN DESCUENTOS) Y ORDEN DE PRIORIDAD
                          Se muestra automáticamente cuando piden 1 solo producto o cuando el equipo es EOL / Inexistente
                         ============================================================================ */}
                      {showProposalsPanel && itemProposals.length > 0 && (
                        <div
                          className={`p-3.5 rounded-xl border space-y-3 ${
                            item.isNonExistentSku
                              ? 'bg-rose-950/25 border-rose-500/50'
                              : item.isEol2026 || parentRow?.wasReplacedFromEol
                                ? 'bg-gradient-to-br from-amber-950/25 via-slate-950 to-indigo-950/30 border-amber-500/40'
                                : 'bg-gradient-to-br from-indigo-950/30 via-slate-950 to-emerald-950/20 border-indigo-500/40'
                          }`}
                        >
                          {/* Cabecera del Comparador de Propuestas + Selector de Prioridad + Acciones Ejecutivas */}
                          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pb-2 border-b border-slate-800/80">
                            <div className="space-y-0.5">
                              <div className="flex items-center flex-wrap gap-2">
                                <span
                                  className={`text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                                    item.isNonExistentSku
                                      ? 'text-rose-300'
                                      : item.isEol2026 || parentRow?.wasReplacedFromEol
                                        ? 'text-amber-300'
                                        : 'text-emerald-300'
                                  }`}
                                >
                                  <Award className="w-4 h-4 text-amber-400" />
                                  <span>
                                    {item.isNonExistentSku
                                      ? `SKU Inexistente Bloqueado (${item.rawMentionedSku}) • ${itemProposals.length} Propuestas Oficiales con Valor GPL (Sin Descuento):`
                                      : item.isEol2026 || parentRow?.wasReplacedFromEol
                                        ? `Reemplazo EOL (${item.rawMentionedSku}) • ${itemProposals.length} Propuestas Homologadas al 100% con Valor GPL (Sin Descuento):`
                                        : `Comparativo de ${itemProposals.length} Propuestas Homologadas con Valor GPL (Sin Descuento) y Prioridad:`}
                                  </span>
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                                  100% Homologación Técnica &bull; Precios GPL Oficiales
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-400">
                                Ordenadas automáticamente por prioridad combinando <strong>Mejor % de Descuento (Fast Track / Promo)</strong> + <strong>Mayor % de Compatibilidad / Homologación (100%)</strong>. Haz clic en cualquier propuesta para cargarla en el ensamblado Madre-Hijo.
                              </p>
                            </div>

                            {/* Botones de Acción Rápida sobre las 3 Propuestas */}
                            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopyProposalsSummary(idx)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-cyan-700/50 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                title="Copiar resumen ejecutivo de las 3 propuestas con Valor GPL (Sin Descuento), % Homologación y Mejor Descuento para Correo / Teams / WhatsApp"
                              >
                                <Copy className="w-3 h-3 text-cyan-400" />
                                <span>Copiar 3 Propuestas GPL</span>
                              </button>

                              {extractionResult.items.length === 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleLoadAllThreeProposalsIntoBom(idx)}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-950/90 hover:bg-indigo-900 text-indigo-200 border border-indigo-500/50 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                  title="Cargar las 3 propuestas al mismo tiempo como bloques Madre-Hijo en el BOM para subirlas juntas a Cisco CCW"
                                >
                                  <Plus className="w-3 h-3 text-indigo-400" />
                                  <span>Cargar las 3 al BOM CCW</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Barra de Criterio de Ordenamiento de Prioridad (1-Clic) */}
                          <div className="flex items-center justify-between flex-wrap gap-2 text-[10px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-slate-400 font-bold flex items-center gap-1 mr-1">
                                <ArrowUpDown className="w-3 h-3 text-indigo-400" />
                                <span>Ordenar Prioridad por:</span>
                              </span>
                              {(
                                [
                                  {
                                    id: 'priority_optimal' as ProposalPrioritySortMode,
                                    label: '🏆 Prioridad: Mejor Dcto + % Homologación',
                                  },
                                  {
                                    id: 'highest_compatibility' as ProposalPrioritySortMode,
                                    label: '🎯 Mayor % Homologación (100%)',
                                  },
                                  {
                                    id: 'best_discount' as ProposalPrioritySortMode,
                                    label: '⚡ Mejor % Descuento (Fast Track)',
                                  },
                                  {
                                    id: 'lowest_gpl' as ProposalPrioritySortMode,
                                    label: '💵 Menor Valor GPL (Sin Descuento)',
                                  },
                                ] as const
                              ).map((modeOpt) => (
                                <button
                                  key={modeOpt.id}
                                  type="button"
                                  onClick={() => setProposalSortMode(modeOpt.id)}
                                  className={`px-2.5 py-1 rounded-lg font-bold border transition-all cursor-pointer ${
                                    proposalSortMode === modeOpt.id
                                      ? 'bg-indigo-600 text-white border-indigo-400 shadow-sm'
                                      : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-indigo-500/50'
                                  }`}
                                >
                                  {modeOpt.label}
                                </button>
                              ))}
                            </div>

                            <span className="text-slate-400 font-mono">
                              Cant. Evaluada: <strong className="text-white">{item.quantity || 1}x</strong> &bull; Licencia:{' '}
                              <strong className="text-indigo-300">
                                {item.licenseTier || 'Essentials'} ({item.termYears || 3}Y)
                              </strong>
                            </span>
                          </div>

                          {/* Grilla de las 3+ Tarjetas de Propuestas Homologadas con Valor GPL (Sin Descuento) */}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {itemProposals.map((prop) => {
                              const isSelected =
                                !item.keepOriginalSku &&
                                (effectiveHardwareSku.toUpperCase() ===
                                  prop.recommendedSku.toUpperCase() ||
                                  activeSku.toUpperCase() === prop.recommendedSku.toUpperCase());
                              const propPoe = resolvePoeBudgetFromSku(prop.recommendedSku);
                              const rawDisc = Number(prop.bestDiscountPct ?? prop.estimatedDiscountPct) || 0;
                              const effectiveDisc = isPureGplMode ? 0 : rawDisc;
                              const gplChassis = Number(prop.unitChassisGplUsd) || 0;
                              const gplSolutionUnit = Number(prop.unitSolutionGplUsd) || 0;
                              const gplSolutionTotal = Number(prop.totalSolutionGplUsd) || 0;
                              const estNetTotal =
                                Number(prop.totalEstimatedNetUsd ?? prop.estimatedTotalNetUsd) || 0;
                              const effectiveNetTotal = isPureGplMode ? gplSolutionTotal : estNetTotal;
                              const estSavings =
                                Number(prop.totalSavingsUsd ?? prop.estimatedSavingsUsd) || 0;
                              const effectiveSavings = isPureGplMode ? 0 : estSavings;
                              const subList = prop.subItemsSummary || prop.subItemsBreakdown || [];
                              const specsList = Array.isArray(prop.matchedSpecs)
                                ? prop.matchedSpecs
                                : [];

                              return (
                                <div
                                  key={prop.recommendedSku}
                                  onClick={() =>
                                    updateParentItem(idx, {
                                      selectedEolAlternativeSku: prop.recommendedSku,
                                      suggestedActiveSku: prop.recommendedSku,
                                      keepOriginalSku: false,
                                      unitListPriceUsd: undefined,
                                      unitNetPriceUsd: undefined,
                                      aiSubItems: undefined,
                                      discountPct: isPureGplMode ? 0 : rawDisc,
                                      deviceType:
                                        prop.recommendedSku.startsWith('A-FLEX') ||
                                        prop.recommendedSku.startsWith('E3-') ||
                                        prop.recommendedSku.startsWith('EA-') ||
                                        prop.recommendedSku.startsWith('UMB-') ||
                                        prop.recommendedSku.startsWith('DUO-') ||
                                        prop.recommendedSku.startsWith('CON-') ||
                                        prop.recommendedSku.startsWith('LIC-') ||
                                        prop.recommendedSku.startsWith('AC-')
                                          ? 'license_only'
                                          : item.deviceType,
                                    })
                                  }
                                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                                    isSelected
                                      ? 'bg-emerald-950/45 border-emerald-500/80 shadow-lg shadow-emerald-950/50 ring-1 ring-emerald-400/40'
                                      : prop.priorityRank === 1
                                        ? 'bg-slate-900/95 border-amber-500/50 hover:border-amber-400'
                                        : 'bg-slate-900/85 border-slate-800 hover:border-indigo-500/60'
                                  }`}
                                >
                                  <div className="space-y-2">
                                    {/* Fila superior: Prioridad #1/#2/#3 + % Homologación + % Mejor Descuento */}
                                    <div className="flex items-center justify-between gap-1 flex-wrap">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span
                                          className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                                            prop.priorityRank === 1
                                              ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                                              : 'bg-indigo-950 text-indigo-300 border border-indigo-700/40'
                                          }`}
                                        >
                                          {prop.priorityRank === 1
                                            ? '🏆 #1 PRIORIDAD ÓPTIMA'
                                            : `#${prop.priorityRank} PROPUESTA`}
                                        </span>
                                        <span
                                          className={`px-2 py-0.5 rounded text-[9px] font-black ${
                                            (Number(prop.compatibilityPct) || 0) >= 100
                                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-600/50'
                                              : 'bg-cyan-950 text-cyan-300 border border-cyan-700/50'
                                          }`}
                                          title={prop.compatibilityLabel || prop.homologationLabel}
                                        >
                                          🎯 {Number(prop.compatibilityPct) || 100}% Homologación
                                        </span>
                                      </div>

                                      {isSelected && (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 text-[9px] font-black uppercase">
                                          ✓ En BOM
                                        </span>
                                      )}
                                    </div>

                                    {/* SKU Madre + Estrategia + Descripción */}
                                    <div>
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-mono text-xs font-black text-white">
                                          {prop.recommendedSku.includes(':')
                                            ? prop.recommendedSku.replace(':', ' → ')
                                            : prop.recommendedSku}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-cyan-950/90 text-cyan-300 border border-cyan-700/40 font-mono text-[9px] font-bold">
                                          {isPureGplMode
                                            ? '0% Dcto (GPL)'
                                            : `⚡ ${effectiveDisc.toFixed(0)}% Dcto`}
                                        </span>
                                      </div>
                                      <div className="text-[11px] font-bold text-indigo-300 mt-0.5">
                                        {prop.title}
                                      </div>
                                      <div className="text-[9px] font-semibold text-amber-300/90 mt-0.5">
                                        {prop.strategyTag || 'Propuesta Homologada'} &bull;{' '}
                                        {prop.compatibilityLabel || prop.homologationLabel}
                                      </div>
                                      <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                                        {prop.description}
                                      </p>
                                      {specsList.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mt-1.5">
                                          {specsList.map((spec, spIdx) => (
                                            <span
                                              key={`${prop.recommendedSku}-spec-${spIdx}`}
                                              className="px-1.5 py-0.5 rounded bg-indigo-950/60 border border-indigo-700/40 text-[9px] font-semibold text-indigo-200"
                                            >
                                              ✓ {spec}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>

                                    {/* CAJA FINANCIERA EXPLÍCITA: VALOR GPL (SIN DESCUENTOS) VS NETO ESTIMADO */}
                                    <div className="p-2.5 rounded-lg bg-slate-950/95 border border-slate-800/90 space-y-1.5 font-mono text-[10px]">
                                      <div className="flex items-center justify-between text-slate-300">
                                        <span className="font-sans text-[10px] text-slate-400">
                                          Valor GPL Chasis Unit. (Sin Dcto):
                                        </span>
                                        <span className="font-bold text-white">
                                          US${' '}
                                          {gplChassis.toLocaleString('en-US', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}
                                        </span>
                                      </div>

                                      <div className="flex items-center justify-between text-amber-200">
                                        <span className="font-sans text-[10px] text-amber-300/90 font-semibold">
                                          Valor GPL Solución Unit. (Sin Dcto):
                                        </span>
                                        <span className="font-bold text-amber-300">
                                          US${' '}
                                          {gplSolutionUnit.toLocaleString('en-US', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}
                                        </span>
                                      </div>

                                      <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                                        <span className="font-sans text-[10px] font-bold text-white">
                                          Valor GPL Total ({item.quantity || 1}x, Sin Dcto):
                                        </span>
                                        <span className="text-xs font-black text-amber-300">
                                          US${' '}
                                          {gplSolutionTotal.toLocaleString('en-US', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}
                                        </span>
                                      </div>

                                      <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                                        <span className="font-sans text-[10px] text-emerald-400 font-semibold">
                                          {isPureGplMode
                                            ? 'Total en Modo GPL Puro (0%):'
                                            : `Neto Est. (${effectiveDisc.toFixed(0)}% Dcto):`}
                                        </span>
                                        <span className="text-xs font-black text-emerald-300">
                                          US${' '}
                                          {effectiveNetTotal.toLocaleString('en-US', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}
                                        </span>
                                      </div>

                                      {!isPureGplMode && effectiveSavings > 0 && (
                                        <div className="flex items-center justify-between text-[9px] text-cyan-300">
                                          <span className="font-sans">
                                            {prop.discountSourceLabel || prop.promoBadge}
                                          </span>
                                          <span>
                                            Ahorro: -US${' '}
                                            {effectiveSavings.toLocaleString('en-US', {
                                              minimumFractionDigits: 2,
                                              maximumFractionDigits: 2,
                                            })}
                                          </span>
                                        </div>
                                      )}
                                    </div>

                                    {/* Mini-desglose de Sub-SKUs Hijos incluidos en el Valor GPL de esta propuesta */}
                                    {subList.length > 0 && (
                                      <div className="space-y-1 pt-0.5">
                                        <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                                          Incluye en Solución Madre-Hijo ({subList.length} Hijos):
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                          {subList.map((subItem, sIdx) => (
                                            <span
                                              key={`${prop.recommendedSku}-sub-${sIdx}`}
                                              className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[9px] font-mono text-slate-300"
                                              title={`${subItem.description} • Valor GPL Sin Descuento: US$ ${(Number(subItem.totalGplUsd) || 0).toLocaleString('en-US')}`}
                                            >
                                              {subItem.qty}x {subItem.partNumber}
                                              {(Number(subItem.unitGplUsd) || 0) > 0
                                                ? ` (GPL $${(Number(subItem.unitGplUsd) || 0).toLocaleString('en-US')})`
                                                : ' (Inc.)'}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Footer de la tarjeta de propuesta: PoE + Botón Seleccionar */}
                                  <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[10px]">
                                    {propPoe.poeSupported ? (
                                      <span className="flex items-center gap-1 font-mono text-amber-300">
                                        <Zap className="w-3 h-3 text-amber-400" />
                                        <span>
                                          {propPoe.maxWatts}W ({propPoe.standard})
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 font-mono">
                                        Score Prioridad: {Number(prop.priorityScore) || 0} pts
                                      </span>
                                    )}

                                    <span
                                      className={`font-bold ${
                                        isSelected ? 'text-emerald-300' : 'text-indigo-300'
                                      }`}
                                    >
                                      {isSelected ? '✓ Propuesta Activa' : 'Elegir Propuesta →'}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Resultados de Auditoría Cisco PSIRT openVuln API v2 */}
                      {itemAdvisories.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-slate-900/90 border border-cyan-800/50 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] font-bold text-cyan-300 uppercase">
                            <span>
                              🛡️ Cisco PSIRT openVuln API v2 ({itemAdvisories.length} boletines oficiales)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setPsirtByIndex((prev) => {
                                  const next = { ...prev };
                                  delete next[idx];
                                  return next;
                                })
                              }
                              className="text-slate-400 hover:text-white cursor-pointer"
                            >
                              Ocultar
                            </button>
                          </div>
                          {itemAdvisories.map((adv) => (
                            <div
                              key={adv.advisoryId}
                              className="flex items-center justify-between gap-2 text-[11px] bg-slate-950 px-2.5 py-1.5 rounded-lg border border-slate-800"
                            >
                              <div className="truncate">
                                <span
                                  className={`mr-2 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                    adv.sir === 'Critical'
                                      ? 'bg-rose-950 text-rose-300'
                                      : adv.sir === 'High'
                                        ? 'bg-amber-950 text-amber-300'
                                        : 'bg-indigo-950 text-indigo-300'
                                  }`}
                                >
                                  {adv.sir}
                                </span>
                                <span className="text-slate-200 font-medium">{adv.advisoryTitle}</span>
                                {adv.cves.length > 0 && (
                                  <span className="ml-2 font-mono text-[10px] text-slate-400">
                                    ({adv.cves.slice(0, 2).join(', ')})
                                  </span>
                                )}
                              </div>
                              {sanitizeSafeHttpUrl(adv.publicationUrl, ['cisco.com']) && (
                                <a
                                  href={sanitizeSafeHttpUrl(adv.publicationUrl, ['cisco.com'])}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] text-cyan-300 hover:underline shrink-0 flex items-center gap-1"
                                >
                                  <span>Ver</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Controles rápidos de configuración de preventa (Cant, Licencia, Plazo, Enchufe CAB-IT/PDU, Meraki Mode, SmartNet) */}
                      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-900 text-xs">
                        <div className="flex items-center space-x-1.5">
                          <span className="text-[11px] text-slate-400 font-semibold">Cant:</span>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) =>
                              updateParentItem(idx, {
                                quantity: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-14 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-mono text-center"
                          />
                        </div>

                        <div className="flex items-center space-x-1.5">
                          <span className="text-[11px] text-slate-400 font-semibold">Tier:</span>
                          <select
                            value={item.licenseTier || 'Essentials'}
                            onChange={(e) =>
                              updateParentItem(idx, {
                                licenseTier: e.target.value as 'Essentials' | 'Advantage',
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
                          >
                            <option value="Essentials">Essentials</option>
                            <option value="Advantage">Advantage</option>
                          </select>
                        </div>

                        <div className="flex items-center space-x-1.5">
                          <span className="text-[11px] text-slate-400 font-semibold">Plazo:</span>
                          <select
                            value={item.termYears || 3}
                            onChange={(e) =>
                              updateParentItem(idx, { termYears: Number(e.target.value) || 3 })
                            }
                            className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
                          >
                            <option value={1}>1 Año (12M)</option>
                            <option value={3}>3 Años (36M)</option>
                            <option value={5}>5 Años (60M)</option>
                            <option value={7}>7 Años (84M)</option>
                          </select>
                        </div>

                        {/* IDEA 3 MODIFICADA: Selector de Enchufe por equipo (CAB-IT Norma Chile por defecto o Prioridad #1 al Cliente) */}
                        {usesPowerCord && (
                          <div className="flex items-center space-x-1.5">
                            <span className="text-[11px] text-emerald-400 font-semibold">Cable:</span>
                            <select
                              value={item.powerCordStandard || defaultPowerCord}
                              onChange={(e) =>
                                updateParentItem(idx, {
                                  powerCordStandard: e.target.value as PowerCordStandard,
                                  clientRequestedPowerCord: true,
                                })
                              }
                              className="bg-slate-900 border border-emerald-700/50 rounded-lg px-2 py-1 text-[11px] text-emerald-200 font-semibold"
                              title="Cambiar cable de poder Hijo entre Norma Chile/Italia (CAB-IT), Rack PDU (C13-C14), Schuko, NEMA USA o Argentina"
                            >
                              <option value="italy_chile">🇨🇱/🇮🇹 CAB-IT (Chile/Italia)</option>
                              <option value="rack_pdu">🔌 PDU (C13-C14 / C15)</option>
                              <option value="schuko_eu">🇪🇺 Schuko (CAB-ACE)</option>
                              <option value="nema_us">🇺🇸 NEMA USA (CAB-AC / CAB-TA-NA)</option>
                              <option value="argentina_iram">🇦🇷 IRAM AR (CAB-ACR / CAB-TA-AR)</option>
                            </select>
                          </div>
                        )}

                        {/* IDEA 1: Selector contextual Meraki (Suscripción CCW vs Co-Term) SOLO cuando el ítem es Meraki */}
                        {isMerakiItem && (
                          <div className="flex items-center space-x-1.5">
                            <span className="text-[11px] text-indigo-300 font-semibold">Meraki Lic:</span>
                            <select
                              value={item.merakiLicenseMode || merakiLicenseMode}
                              onChange={(e) => {
                                const m = e.target.value as 'subscription' | 'coterm';
                                setMerakiLicenseMode(m);
                                updateParentItem(idx, { merakiLicenseMode: m });
                              }}
                              className="bg-indigo-950/70 border border-indigo-600/50 rounded-lg px-2 py-1 text-[11px] text-indigo-200 font-semibold"
                              title="Alternar entre Suscripción CCW (LIC-...-3Y con Duration) y Co-Termination Clásico (-3YR)"
                            >
                              <option value="subscription">Suscripción CCW (-3Y)</option>
                              <option value="coterm">Co-Term Clásico (-3YR)</option>
                            </select>
                          </div>
                        )}

                        {item.deviceType === 'switch' && !isMerakiItem && (
                          <>
                            <label className="inline-flex items-center space-x-1 cursor-pointer select-none text-[11px] text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(item.includeStacking)}
                                onChange={(e) =>
                                  updateParentItem(idx, { includeStacking: e.target.checked })
                                }
                                className="rounded border-slate-700 text-indigo-600 focus:ring-0"
                              />
                              <span>+ Stack</span>
                            </label>

                            <label className="inline-flex items-center space-x-1 cursor-pointer select-none text-[11px] text-slate-300">
                              <input
                                type="checkbox"
                                checked={Boolean(item.includeRedundantPsu)}
                                onChange={(e) =>
                                  updateParentItem(idx, { includeRedundantPsu: e.target.checked })
                                }
                                className="rounded border-slate-700 text-indigo-600 focus:ring-0"
                              />
                              <span>+ 2da PSU</span>
                            </label>
                          </>
                        )}

                        {/* IDEA 5: 1-Clic Soporte Oficial Cisco SmartNet (CON-SNT) */}
                        {!isMerakiItem && (
                          <div className="inline-flex items-center gap-1.5 bg-slate-900/90 px-2 py-1 rounded-lg border border-cyan-800/40">
                            <label className="inline-flex items-center space-x-1 cursor-pointer select-none text-[11px] text-cyan-300 font-semibold">
                              <input
                                type="checkbox"
                                checked={Boolean(item.includeSmartNet)}
                                onChange={(e) =>
                                  updateParentItem(idx, { includeSmartNet: e.target.checked })
                                }
                                className="rounded border-slate-700 text-cyan-500 focus:ring-0"
                              />
                              <span>+ SmartNet</span>
                            </label>
                            {item.includeSmartNet && (
                              <select
                                value={item.smartNetLevel || '8x5xNBD'}
                                onChange={(e) =>
                                  updateParentItem(idx, {
                                    smartNetLevel: e.target.value as '8x5xNBD' | '24x7x4',
                                  })
                                }
                                className="bg-slate-950 border border-cyan-700/50 rounded px-1.5 py-0.5 text-[10px] text-cyan-200 font-mono"
                              >
                                <option value="8x5xNBD">8x5xNBD (CON-SNT)</option>
                                <option value="24x7x4">24x7x4 (CON-SNTP)</option>
                              </select>
                            )}
                          </div>
                        )}

                        {/* Analizador por Línea: Valor de Lista Unitario USD y % Descuento */}
                        <div className="inline-flex items-center gap-2 bg-slate-900/90 px-2.5 py-1 rounded-lg border border-indigo-700/40">
                          <span className="text-[10px] text-indigo-300 font-bold">Lista USD:</span>
                          <input
                            type="number"
                            min={0}
                            step={0.01}
                            placeholder={String(parentRow?.estimatedUnitListUsd || 0)}
                            value={
                              typeof item.unitListPriceUsd === 'number' && item.unitListPriceUsd > 0
                                ? item.unitListPriceUsd
                                : ''
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              updateParentItem(idx, {
                                unitListPriceUsd: val === '' ? undefined : Math.max(0, Number(val)),
                              });
                            }}
                            className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-white font-mono text-right"
                            title="Ingresar o ajustar el Valor de Lista Unitario (GPL USD) si viene en la cotización del cliente"
                          />
                          <span className="text-[10px] text-emerald-300 font-bold ml-1">Dcto %:</span>
                          <input
                            type="number"
                            min={0}
                            max={95}
                            step={0.5}
                            placeholder={String(parentRow?.clientDiscountPct ?? 38)}
                            value={
                              typeof item.discountPct === 'number' && item.discountPct >= 0
                                ? item.discountPct
                                : ''
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              updateParentItem(idx, {
                                discountPct:
                                  val === '' ? undefined : Math.min(95, Math.max(0, Number(val))),
                              });
                            }}
                            className="w-14 bg-slate-950 border border-emerald-700/50 rounded px-1.5 py-0.5 text-[11px] text-emerald-300 font-mono text-right"
                            title="Porcentaje de descuento CCW o del cliente para analizar el Neto Estimado"
                          />
                        </div>
                      </div>

                      {/* IDEA 4: Asistente 1-Clic de Transceivers SFP / Fibra / DAC Vigentes 2026 */}
                      {supportsTransceivers && (
                        <div className="pt-1.5 flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
                              <Cable className="w-3 h-3 text-cyan-400" />
                              <span>+ Transceivers SFP Vigentes 2026:</span>
                            </span>
                            {COMPATIBLE_TRANSCEIVERS_2026.slice(0, 6).map((tr) => (
                              <button
                                key={tr.sku}
                                type="button"
                                onClick={() =>
                                  handleAddTransceiverToItem(
                                    idx,
                                    tr.sku,
                                    tr.defaultQty,
                                    tr.description
                                  )
                                }
                                className="px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-indigo-950 text-[10px] font-mono font-bold text-cyan-300 border border-slate-800 hover:border-cyan-600/50 cursor-pointer transition-colors"
                                title={`Agregar ${tr.defaultQty}x ${tr.sku} (${tr.description}) por equipo`}
                              >
                                {tr.label} ({tr.sku})
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDacItemIdx(idx);
                                setDacSpeedFilter('ALL');
                              }}
                              className="px-2 py-0.5 rounded-lg bg-indigo-950/80 hover:bg-indigo-900 text-[10px] font-mono font-bold text-amber-300 border border-indigo-700/60 hover:border-amber-500/50 cursor-pointer transition-colors flex items-center gap-1"
                              title="Abrir Asistente de Cables DAC Twinax y AOC Ópticos (10G, 25G, 40G, 100G)"
                            >
                              <Cable className="w-3 h-3 text-amber-400" />
                              <span>+ DAC / AOC Ópticos</span>
                            </button>
                          </div>

                          {/* Badges de transceivers activos en este equipo */}
                          {Array.isArray(item.extraTransceivers) && item.extraTransceivers.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {item.extraTransceivers.map((tr) => (
                                <span
                                  key={tr.sku}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-950/90 border border-cyan-500/40 text-[10px] font-mono font-bold text-cyan-200"
                                >
                                  <span>
                                    {tr.qty}x {tr.sku}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTransceiverFromItem(idx, tr.sku)}
                                    className="text-cyan-400 hover:text-rose-300 cursor-pointer ml-0.5"
                                    title="Quitar transceiver"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Sub-líneas HIJAS ensambladas con opción de colapso */}
                      {childRows.length > 0 && (
                        <div className="pl-3 border-l-2 border-indigo-500/50 space-y-1.5 pt-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                                ↳ Componentes HIJOS ensamblados ({childRows.length}):
                              </span>
                              {parentRow?.isGoldenTemplate && (
                                <span className="text-[9px] font-bold text-amber-300/90 bg-amber-950/70 px-1.5 py-0.5 rounded border border-amber-600/40 flex items-center gap-1">
                                  <Crown className="w-2.5 h-2.5 text-amber-400" />
                                  <span>Árbol CCW Oficial Verificado</span>
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleChildCollapse(idx)}
                              className="px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[10px] font-bold text-slate-400 hover:text-slate-200 border border-slate-800 flex items-center gap-1 cursor-pointer transition-colors"
                              title={
                                collapsedChildrenByIdx[idx]
                                  ? 'Expandir detalle de sub-SKUs hijos'
                                  : 'Ocultar/colapsar sub-SKUs hijos'
                              }
                            >
                              {collapsedChildrenByIdx[idx] ? (
                                <>
                                  <ChevronDown className="w-3 h-3 text-indigo-400" />
                                  <span>Ver {childRows.length} Hijos</span>
                                </>
                              ) : (
                                <>
                                  <ChevronUp className="w-3 h-3 text-slate-400" />
                                  <span>Ocultar Hijos</span>
                                </>
                              )}
                            </button>
                          </div>

                          {collapsedChildrenByIdx[idx] ? (
                            /* Vista Minimalista Colapsada de Sub-SKUs */
                            <div className="flex items-center gap-1.5 flex-wrap py-1">
                              {childRows.map((sub) => (
                                <span
                                  key={sub.rowId}
                                  className="px-2 py-0.5 rounded-md bg-slate-900/90 border border-slate-800 text-[10px] font-mono text-indigo-200 flex items-center gap-1"
                                  title={`${sub.notes} • Qty: ${sub.quantity}`}
                                >
                                  <span className="text-slate-500 font-sans text-[9px]">{sub.quantity}x</span>
                                  <span>{sub.partNumber}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            /* Vista Detallada de Filas Hijas */
                            childRows.map((sub, cIdx) => (
                              <div
                                key={sub.rowId}
                                className="flex items-center justify-between text-[11px] text-slate-300 bg-slate-900/70 px-2.5 py-1.5 rounded-lg border border-slate-800/80"
                              >
                                <div className="flex items-center space-x-2 overflow-hidden">
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-950/90 text-indigo-300 border border-indigo-700/40 text-[9px] font-bold uppercase shrink-0">
                                    HIJO #{cIdx + 1}
                                  </span>
                                  <ArrowRight className="w-3 h-3 text-indigo-400 shrink-0" />
                                  <span className="font-mono font-bold text-indigo-200 shrink-0">
                                    {sub.partNumber}
                                  </span>
                                  <span className="text-slate-400 truncate max-w-[280px]">
                                    {sub.notes}
                                  </span>
                                </div>
                                <div className="flex items-center space-x-3 font-mono text-[11px] shrink-0">
                                  <span className="text-emerald-300">Qty: {sub.quantity}</span>
                                  {sub.durationMonths && (
                                    <span className="text-cyan-300">
                                      {sub.durationMonths}M ({sub.billingModel})
                                    </span>
                                  )}
                                  {typeof sub.estimatedTotalListUsd === 'number' &&
                                    sub.estimatedTotalListUsd > 0 && (
                                      <span className="text-slate-300 text-[10px]">
                                        Lista: US${' '}
                                        {sub.estimatedTotalListUsd.toLocaleString('en-US', {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        })}
                                      </span>
                                    )}
                                  {typeof sub.estimatedTotalListUsd === 'number' &&
                                    sub.estimatedTotalListUsd > 0 && (() => {
                                      const effPricing = resolveEffectiveRowPricing(
                                        sub,
                                        typeof globalDiscountPct === 'number' ? globalDiscountPct : 38,
                                        isPureGplMode
                                      );
                                      return (
                                        <span className="text-emerald-300 text-[10px] font-bold">
                                          Neto ({effPricing.effectiveDiscountPct}%): US${' '}
                                          {effPricing.totalNetUsd.toLocaleString('en-US', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}
                                        </span>
                                      );
                                    })()}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Vista Previa Exacta de las 10 Columnas de UploadExcelTemplate (Sheet1) */}
          <CcwPreviewTable
            assembledRows={assembledRows}
            clientName={clientName}
            globalDiscountPct={typeof globalDiscountPct === 'number' ? globalDiscountPct : 38}
            isPureGplMode={isPureGplMode}
            isTableCollapsed={isCcwTableCollapsed}
            onToggleTableCollapse={() => setIsCcwTableCollapsed((prev) => !prev)}
          />
        </div>
      </div>

      {/* MODAL DE GESTIÓN MULTI-API Y ROTACIÓN DE TOKENS */}
      <ApiManagementModal
        isOpen={isApiModalOpen}
        onClose={handleCloseApiModal}
        aiSettings={aiSettings}
        onToggleWebGrounding={handleToggleWebGrounding}
        newProvider={newProvider}
        setNewProvider={setNewProvider}
        newKeyModel={newKeyModel}
        setNewKeyModel={setNewKeyModel}
        newKeyLabel={newKeyLabel}
        setNewKeyLabel={setNewKeyLabel}
        newKeyValue={newKeyValue}
        setNewKeyValue={setNewKeyValue}
        onAddKey={handleAddKey}
        onToggleKey={handleToggleKey}
        onDeleteKey={handleDeleteKey}
        feedback={apiModalFeedback}
      />

      {/* Modal de Estado y Pruebas de las 7 APIs Oficiales de Cisco */}
      <CiscoApiStatusModal
        isOpen={isCiscoSuiteModalOpen}
        onClose={() => setIsCiscoSuiteModalOpen(false)}
      />

      {/* Modal Asistente de Cables DAC Twinax y AOC Ópticos */}
      {selectedDacItemIdx !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm animate-fade-in font-sans">
          <div className="w-full max-w-4xl bg-slate-950 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-100">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/60">
              <div className="flex items-center space-x-3">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  <Cable className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Asistente de Cables DAC &amp; AOC Ópticos (Cisco Vigente 2026)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Selecciona cables Direct Attach Copper (Twinax) o Active Optical Cables para {extractionResult?.items[selectedDacItemIdx]?.suggestedActiveSku || 'este equipo'}.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedDacItemIdx(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Velocidad / Filtro */}
            <div className="flex items-center gap-2 px-6 py-2.5 bg-slate-900/40 border-b border-slate-800 text-xs">
              <span className="text-[10px] uppercase font-bold text-slate-400 mr-2">Velocidad:</span>
              {(['ALL', '10G', '25G', '40G', '100G'] as const).map((spd) => (
                <button
                  key={spd}
                  onClick={() => setDacSpeedFilter(spd)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    dacSpeedFilter === spd
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'bg-slate-900 text-slate-400 hover:text-white'
                  }`}
                >
                  {spd === 'ALL' ? 'Todos' : spd}
                </button>
              ))}
            </div>

            {/* Lista de Cables */}
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {getDacAocCables(dacSpeedFilter).map((cable) => (
                  <div
                    key={cable.partNumber}
                    className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 hover:border-amber-500/40 transition-all flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-white text-xs">
                          {cable.partNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          {cable.speed} • {cable.lengthMeters}m
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 font-sans mt-1">
                        {cable.description}
                      </p>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono mt-1">
                        <span>{cable.type}</span>
                        <span>•</span>
                        <span>{cable.connector}</span>
                        <span>•</span>
                        <span className="text-emerald-400 font-bold">GPL Ref: US$ {cable.referenceGplUsd}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-end">
                      <button
                        onClick={() => {
                          handleAddTransceiverToItem(
                            selectedDacItemIdx,
                            cable.partNumber,
                            1,
                            cable.description
                          );
                          triggerActionToast(`✅ Agregado 1x ${cable.partNumber} al BOM`);
                        }}
                        className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar al Equipo</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-slate-800 bg-slate-900/60 flex items-center justify-end">
              <button
                onClick={() => setSelectedDacItemIdx(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors"
              >
                Listo / Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
