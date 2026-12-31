import { PercentageInput } from './PercentageInput';
// ============================================================================
// CISCO AUTOMATED v2.3 - PARAMETER SIDEBAR (WITH HIERARCHICAL CUSTOM LINE PARAMS & GOAL SEEK)
// ============================================================================

import React, { useState, useMemo } from 'react';
import {
  Sliders,
  RotateCcw,
  PanelLeftClose,
  Target,
  DollarSign,
  TrendingDown,
  Lock,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  CloudUpload,
  Clock,
  Globe,
  UserCheck,
  Calendar,
  Trash2,
  Layers,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from 'lucide-react';
import {
  QuoteParameters,
  OverrideRuleType,
  PricingParameterMode,
} from '../core/types';
import {
  solveGoalSeekParameters,
  GoalSeekResult,
  isPureLicensingQuote,
  estimateHasMainHardware,
  getMotherLineKey,
  isMainLineItem,
  isValidCommercialMargin,
} from '../core/calculations';
import { canWrite, isAdminRole } from '../utils/accessControl';
import {
  saveParamProfile,
  deleteParamProfile,
  ParamProfileScope,
  ParamDurationType,
  ParamProfileRecord,
  formatExpirationLabel,
  isProfileActive,
} from '../modules/cloud';
import { APP_DISPLAY_NAME, getFormattedAppVersion } from '../core/appVersion';
import { useCiscoAutomatedStore } from '../core/store';

interface ParameterSidebarProps {
  params: QuoteParameters;
  onChange?: (newParams: QuoteParameters) => void;
  onChangeParams?: (newParams: QuoteParameters) => void;
  onResetDefaults?: () => void;
  onToggleCollapse?: () => void;
  items?: Array<{
    lineNumber?: string;
    netCiscoUnit: number;
    qty: number;
    partNumber: string;
    description: string;
    rowIdx?: number;
    isInfoRow?: boolean;
    unitListPrice?: number;
    discPct?: number;
    months?: number;
    precioVentaMensual?: number;
    isIntangible?: boolean;
    llevaArancel?: boolean;
    arancelExemptedByHardware?: boolean;
  }>;
  overrides?: Record<number, OverrideRuleType>;
  currentTotal?: number;
  detectedPartner?: string;
  activeProfile?: ParamProfileRecord | null;
  onProfileUpdated?: (profile: ParamProfileRecord | null) => void;
}

export const ParameterSidebar: React.FC<ParameterSidebarProps> = ({
  params,
  onChange,
  onChangeParams,
  onResetDefaults,
  onToggleCollapse,
  items,
  overrides,
  currentTotal = 0,
  detectedPartner = 'Partner General',
  activeProfile,
  onProfileUpdated,
}) => {
  const notifyChange = onChange || onChangeParams;
  const { currentUser, isClientMode, setExemptAccessoryArancelWithHardware } = useCiscoAutomatedStore();
  const userCanWrite = canWrite(currentUser);
  const isAdmin = isAdminRole(currentUser);
  const [isUpdatingArancelPolicy, setIsUpdatingArancelPolicy] = useState(false);

  // Active Parameter Mode: 'standard' vs 'custom_lines'
  const activeMode: PricingParameterMode = params.parameterMode || 'standard';

  // Goal Seek state
  const [goalMode, setGoalMode] = useState<'discount_amount' | 'target_price'>('discount_amount');
  const [targetInput, setTargetInput] = useState<string>('');
  const [appliedFeedback, setAppliedFeedback] = useState<string | null>(null);
  const [marginError, setMarginError] = useState(false);

  // Accordion expanded state for custom line blocks
  const [expandedBlocks, setExpandedBlocks] = useState<Record<string, boolean>>({});

  // Partner Parameters Cloud Profile State
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [scope, setScope] = useState<ParamProfileScope>('partner');
  const [customPartnerInput, setCustomPartnerInput] = useState<string>('');
  const [durationType, setDurationType] = useState<ParamDurationType>('permanent');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toastFeedback, setToastFeedback] = useState<string | null>(null);
  const [currentActiveProfile, setCurrentActiveProfile] = useState<ParamProfileRecord | null>(activeProfile || null);

  React.useEffect(() => {
    setCurrentActiveProfile(activeProfile || null);
  }, [activeProfile]);

  React.useEffect(() => {
    if (showConfigModal) {
      setCustomPartnerInput(currentActiveProfile?.partnerName || detectedPartner || '');
    }
  }, [showConfigModal, currentActiveProfile?.partnerName, detectedPartner]);

  const isOnlyLicensing = useMemo(() => isPureLicensingQuote(items as any), [items]);
  const isHardwareArancelExemptionEnabled = params.exemptAccessoryArancelWithHardware ?? true;
  const arancelContextStatus = useMemo(() => {
    const safeItems = items || [];
    const hasHardware = estimateHasMainHardware(safeItems as any, overrides);
    let exemptedCount = 0;
    let chargedCount = 0;
    for (const it of safeItems) {
      if (it.isInfoRow) continue;
      if (it.arancelExemptedByHardware) exemptedCount += 1;
      if (it.llevaArancel) chargedCount += 1;
    }
    return { hasHardware, exemptedCount, chargedCount };
  }, [items, overrides]);

  const handleToggleAdminArancelPolicy = async (enableSmartExemption: boolean) => {
    if (!isAdmin || isUpdatingArancelPolicy) return;
    if (isHardwareArancelExemptionEnabled === enableSmartExemption) return;
    setIsUpdatingArancelPolicy(true);
    try {
      const res = await setExemptAccessoryArancelWithHardware(enableSmartExemption);
      setToastFeedback(
        res.success
          ? enableSmartExemption
            ? 'Regla Arancel actualizada: 0% en accesorios cuando el Estimate incluye Hardware.'
            : 'Regla Arancel restaurada a configuración anterior: 6% siempre en accesorios.'
          : res.error || 'Regla aplicada en este equipo.'
      );
      setTimeout(() => setToastFeedback(null), 4500);
    } finally {
      setIsUpdatingArancelPolicy(false);
    }
  };

  const effectivePartner = (customPartnerInput.trim() || detectedPartner || 'Partner General').trim();

  // Detect and group unique mother line blocks (1.0, 2.0, 3.0...)
  const motherLineBlocks = useMemo(() => {
    if (!items || items.length === 0) return [];
    const blockMap = new Map<
      string,
      {
        motherKey: string;
        mainItem?: any;
        childCount: number;
        totalCount: number;
        samplePartNumber: string;
        sampleDescription: string;
      }
    >();

    for (const item of items) {
      if (item.isInfoRow) continue;
      const rawLine = item.lineNumber || '';
      const motherKey = getMotherLineKey(rawLine);
      if (!blockMap.has(motherKey)) {
        blockMap.set(motherKey, {
          motherKey,
          mainItem: undefined,
          childCount: 0,
          totalCount: 0,
          samplePartNumber: item.partNumber || '',
          sampleDescription: item.description || '',
        });
      }
      const block = blockMap.get(motherKey)!;
      block.totalCount++;
      if (isMainLineItem(rawLine)) {
        block.mainItem = item;
        block.samplePartNumber = item.partNumber || block.samplePartNumber;
        block.sampleDescription = item.description || block.sampleDescription;
      } else {
        block.childCount++;
      }
    }

    return Array.from(blockMap.values()).sort((a, b) => {
      const numA = parseFloat(a.motherKey) || 0;
      const numB = parseFloat(b.motherKey) || 0;
      return numA - numB;
    });
  }, [items]);

  const customLineCount = useMemo(() => {
    return params.lineCustomParams ? Object.keys(params.lineCustomParams).length : 0;
  }, [params.lineCustomParams]);

  const toggleBlockExpanded = (key: string) => {
    setExpandedBlocks((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSwitchMode = (mode: PricingParameterMode) => {
    if (notifyChange) {
      notifyChange({
        ...params,
        parameterMode: mode,
      });
    }
  };

  const handleLineCustomParamChange = (
    motherKey: string,
    field: 'internacionPct' | 'arancelPct' | 'margenPct',
    value: number
  ) => {
    if (!notifyChange) return;
    if (field === 'margenPct') {
      setMarginError(!isValidCommercialMargin(value));
      if (!isValidCommercialMargin(value)) return;
    }
    const maxVal = field === 'margenPct' ? 99 : 100;
    const cleanVal = Math.max(0, Math.min(maxVal, isNaN(value) ? 0 : value));

    const currentLineMap = { ...(params.lineCustomParams || {}) };
    const currentLine = { ...(currentLineMap[motherKey] || {}) };
    currentLine[field] = cleanVal;
    currentLineMap[motherKey] = currentLine;

    notifyChange({
      ...params,
      parameterMode: 'custom_lines',
      lineCustomParams: currentLineMap,
    });
  };

  const handleResetLineCustom = (motherKey: string) => {
    if (!notifyChange) return;
    const currentLineMap = { ...(params.lineCustomParams || {}) };
    delete currentLineMap[motherKey];
    notifyChange({
      ...params,
      lineCustomParams: currentLineMap,
    });
  };

  const handleResetAllLines = () => {
    if (!notifyChange) return;
    notifyChange({
      ...params,
      parameterMode: 'standard',
      lineCustomParams: {},
    });
  };

  const handleSaveProfile = async () => {
    if (!userCanWrite) return;
    if (scope === 'partner' && !customPartnerInput.trim()) {
      setToastFeedback('Ingresa el nombre del Partner antes de guardar.');
      setTimeout(() => setToastFeedback(null), 4000);
      return;
    }
    setIsSaving(true);
    try {
      const targetPartner = scope === 'partner' ? customPartnerInput.trim() : undefined;
      const res = await saveParamProfile({
        scope,
        partnerName: targetPartner,
        params,
        durationType,
      });

      if (res.success && res.record) {
        setCurrentActiveProfile(res.record);
        if (onProfileUpdated) onProfileUpdated(res.record);

        const targetLabel = scope === 'partner' ? targetPartner : 'Todos los Partners (Global)';
        const durLabel =
          durationType === 'permanent'
            ? 'de forma permanente'
            : durationType === '15_days'
            ? 'por 15 días'
            : durationType === '30_days'
            ? 'por 30 días'
            : 'hasta fin de mes';

        setToastFeedback(`¡Guardado para ${targetLabel} (${durLabel})!`);
        setShowConfigModal(false);
        setTimeout(() => setToastFeedback(null), 4000);
      } else {
        alert(res.error || 'Error al guardar el perfil en la nube.');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteProfile = async () => {
    if (!userCanWrite || !isAdmin) return;
    setIsDeleting(true);
    try {
      const res = await deleteParamProfile({
        scope: currentActiveProfile?.scope || scope,
        partnerName:
          (currentActiveProfile?.scope || scope) === 'partner'
            ? currentActiveProfile?.partnerName || effectivePartner
            : undefined,
      });
      if (!res?.success) {
        setToastFeedback(res?.error || 'No se pudo eliminar la regla personalizada en la nube.');
        setTimeout(() => setToastFeedback(null), 5000);
        return;
      }
      setCurrentActiveProfile(null);
      if (onProfileUpdated) onProfileUpdated(null);
      if (notifyChange) {
        notifyChange({
          internacionPct: 7.0,
          arancelPct: 6.0,
          margenPct: 5.0,
          parameterMode: 'standard',
          lineCustomParams: {},
        });
      }
      setToastFeedback('Regla personalizada eliminada. Vuelve a parámetros estándar (7% / 6% / 5%).');
      setShowConfigModal(false);
      setTimeout(() => setToastFeedback(null), 4000);
    } catch (err) {
      console.error(err);
      setToastFeedback('Error inesperado al intentar eliminar la regla.');
      setTimeout(() => setToastFeedback(null), 4000);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleInputChange = (field: keyof QuoteParameters, val: number) => {
    if (notifyChange) {
      if (field === 'margenPct') {
        setMarginError(!isValidCommercialMargin(val));
        if (!isValidCommercialMargin(val)) return;
      }
      const maxAllowed = field === 'margenPct' ? 99 : 100;
      notifyChange({
        ...params,
        [field]: Math.max(0, Math.min(maxAllowed, isNaN(val) ? 0 : val)),
      });
    }
  };

  const handleReset = () => {
    setMarginError(false);
    setTargetInput('');
    setAppliedFeedback(null);
    if (onResetDefaults) {
      onResetDefaults();
    } else if (notifyChange) {
      notifyChange({
        internacionPct: 7.0,
        arancelPct: 6.0,
        margenPct: 5.0,
        parameterMode: 'standard',
        lineCustomParams: {},
      });
    }
  };

  // Solve Goal Seek real-time
  const goalSeekResult: GoalSeekResult | null = useMemo(() => {
    const rawVal = parseFloat(targetInput);
    if (isNaN(rawVal) || rawVal <= 0) return null;
    if (!items || items.length === 0) return null;

    return solveGoalSeekParameters(
      items,
      rawVal,
      goalMode,
      params,
      overrides
    );
  }, [targetInput, goalMode, items, params, overrides]);

  const feedbackTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const handleApplyGoalSeek = () => {
    if (!goalSeekResult?.success || goalSeekResult.alreadyAtTarget || !notifyChange) return;

    const hasScaledCustomLines =
      Boolean(goalSeekResult.newLineCustomParams) &&
      Object.keys(goalSeekResult.newLineCustomParams || {}).length > 0;

    notifyChange({
      ...params,
      parameterMode: hasScaledCustomLines ? 'custom_lines' : 'standard',
      lineCustomParams: hasScaledCustomLines ? goalSeekResult.newLineCustomParams : {},
      internacionPct: goalSeekResult.newInternacionPct ?? params.internacionPct,
      arancelPct: goalSeekResult.newArancelPct ?? params.arancelPct,
      margenPct: goalSeekResult.newMargenPct ?? params.margenPct,
    });

    const diffText =
      goalSeekResult.discountAmount && goalSeekResult.discountAmount > 0
        ? `-$${goalSeekResult.discountAmount.toFixed(2)} USD`
        : `$${goalSeekResult.achievedTotal?.toFixed(2)} USD`;

    setAppliedFeedback(
      `¡Aplicado con éxito! Total ajustado a ${diffText} (Int: ${goalSeekResult.newInternacionPct}%, Margen: ${goalSeekResult.newMargenPct}%).`
    );
    setTargetInput('');
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setAppliedFeedback(null), 5000);
  };

  const formatUsd = (val: number) =>
    '$' +
    val.toLocaleString('es-CL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  if (isClientMode) {
    return null;
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-5 text-slate-200">
      {marginError && <p role="alert" className="text-xs text-rose-300">Ingresa un margen entre 0% y 99%.</p>}
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center space-x-2">
          <div className="p-2 bg-indigo-950 text-indigo-400 rounded-xl border border-indigo-500/20">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xs font-black uppercase tracking-wider text-white">
              Parámetros CCW
            </h2>
            <span className="text-[10px] text-slate-500">
              {APP_DISPLAY_NAME} {getFormattedAppVersion()}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-1">
          <button
            onClick={handleReset}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            title="Restablecer valores por defecto (7%, 6%, 5%)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="Ocultar panel de parámetros"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Mode Control: Estándar CCW (Global) vs Por Línea / Custom */}
      <div className="grid grid-cols-2 p-1 bg-slate-950 rounded-2xl border border-slate-800 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => handleSwitchMode('standard')}
          className={`py-2 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeMode === 'standard'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Estándar CCW</span>
        </button>

        <button
          type="button"
          onClick={() => handleSwitchMode('custom_lines')}
          className={`py-2 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeMode === 'custom_lines'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Por Línea</span>
          {customLineCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono">
              {customLineCount}
            </span>
          )}
        </button>
      </div>

      {/* MODE 1: ESTÁNDAR CCW (GLOBAL) */}
      {activeMode === 'standard' && (
        <div className="space-y-5">
          {/* Manual Percentage Inputs (Sliders) */}
          <div className="space-y-4 text-xs">
            {/* Internación */}
            <div className="space-y-1.5">
              <div className="flex justify-between font-bold">
                <label className="text-slate-300">Costo de Internación</label>
                <span className="font-mono text-indigo-400 font-bold">
                  {params.internacionPct.toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="range"
                  aria-label="Ajustar costo de internación"
                  min="0"
                  max="25"
                  step="0.1"
                  value={params.internacionPct}
                  onChange={(e) => handleInputChange('internacionPct', parseFloat(e.target.value))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <PercentageInput
                  label="Costo de internación"
                  value={params.internacionPct}
                  step={0.1}
                  min={0}
                  max={100}
                  onCommit={(value) => handleInputChange('internacionPct', value)}
                  className="w-[72px] bg-slate-950 border border-slate-800 rounded-xl py-1.5 pl-2 text-center font-mono text-xs text-white"
                />
              </div>
              {isOnlyLicensing ? (
                <div className="p-1.5 bg-amber-500/10 border border-amber-500/25 rounded-lg text-[10px] text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Cotización 100% Licencias / Intangibles (Internación 0% no aplicable).</span>
                </div>
              ) : (
                <p className="text-[10px] text-slate-500">
                  Aplica sobre hardware tangible. <em>Intangibles exentos (0%)</em>.
                </p>
              )}
            </div>

            {/* Arancel */}
            <div className="space-y-1.5">
              <div className="flex justify-between font-bold">
                <div className="flex items-center gap-1.5">
                  <label className="text-slate-300">Arancel Aduanero</label>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-800/40 flex items-center gap-0.5">
                    <Lock className="w-2.5 h-2.5" /> Fijo
                  </span>
                </div>
                <span className="font-mono text-purple-400 font-bold">
                  {params.arancelPct.toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="range"
                  aria-label="Ajustar arancel aduanero"
                  min="0"
                  max="25"
                  step="0.5"
                  value={params.arancelPct}
                  onChange={(e) => handleInputChange('arancelPct', parseFloat(e.target.value))}
                  className="w-full accent-purple-500 cursor-pointer"
                />
                <PercentageInput
                  label="Arancel aduanero"
                  value={params.arancelPct}
                  step={0.1}
                  min={0}
                  max={100}
                  onCommit={(value) => handleInputChange('arancelPct', value)}
                  className="w-[72px] bg-slate-950 border border-slate-800 rounded-xl py-1.5 pl-2 text-center font-mono text-xs text-white"
                />
              </div>
              {isHardwareArancelExemptionEnabled ? (
                arancelContextStatus.hasHardware && arancelContextStatus.exemptedCount > 0 ? (
                  <div className="p-2 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-[10px] text-emerald-200 flex items-start gap-1.5 leading-snug">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>
                      <strong>Arancel 0% automático</strong> en {arancelContextStatus.exemptedCount}{' '}
                      {arancelContextStatus.exemptedCount === 1 ? 'accesorio' : 'accesorios'} por presencia de{' '}
                      <strong>Hardware</strong> en el Estimate.
                    </span>
                  </div>
                ) : !arancelContextStatus.hasHardware && arancelContextStatus.chargedCount > 0 ? (
                  <div className="p-2 bg-purple-500/10 border border-purple-500/30 rounded-lg text-[10px] text-purple-200 flex items-start gap-1.5 leading-snug">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0 mt-0.5" />
                    <span>
                      <strong>Arancel {params.arancelPct.toFixed(1)}% aplicado</strong> ({arancelContextStatus.chargedCount}{' '}
                      {arancelContextStatus.chargedCount === 1 ? 'línea' : 'líneas'}): Estimate sin Hardware (solo accesorios o licencias + accesorios).
                    </span>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Aplica {params.arancelPct.toFixed(1)}% solo si son accesorios solos o licencias + accesorios. Si hay Hardware en cualquier línea, arancel = <strong className="text-emerald-400">0%</strong>.
                  </p>
                )
              ) : (
                <p className="text-[10px] text-amber-300/90 leading-snug">
                  Modo anterior activo: cobra {params.arancelPct.toFixed(1)}% a accesorios línea madre / '=' incluso si hay Hardware.
                </p>
              )}

              {/* Control exclusivo Administrador: alternar entre regla nueva (0% con HW) y configuración anterior */}
              {isAdmin && (
                <div className="mt-2 p-2 rounded-xl bg-slate-950/90 border border-purple-500/30 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-purple-300 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-purple-400" />
                      Regla Arancel (Admin)
                    </span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                      Global
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      disabled={isUpdatingArancelPolicy}
                      onClick={() => void handleToggleAdminArancelPolicy(true)}
                      className={`px-2 py-1.5 rounded-lg text-[10px] font-bold transition cursor-pointer border disabled:opacity-50 ${
                        isHardwareArancelExemptionEnabled
                          ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200 shadow-sm'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                      title="Si hay Hardware en cualquier línea del Estimate, el arancel en accesorios pasa a 0%"
                    >
                      0% con Hardware
                    </button>
                    <button
                      type="button"
                      disabled={isUpdatingArancelPolicy}
                      onClick={() => void handleToggleAdminArancelPolicy(false)}
                      className={`px-2 py-1.5 rounded-lg text-[10px] font-bold transition cursor-pointer border disabled:opacity-50 ${
                        !isHardwareArancelExemptionEnabled
                          ? 'bg-amber-600/25 border-amber-400/60 text-amber-200 shadow-sm'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                      title="Volver a la configuración anterior: cobrar arancel en accesorios aunque haya Hardware"
                    >
                      Config. Anterior
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Margen */}
            <div className="space-y-1.5">
              <div className="flex justify-between font-bold">
                <label className="text-slate-300">Margen de Ganancia Intcomex</label>
                <span className="font-mono text-emerald-400 font-bold">
                  {params.margenPct.toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="range"
                  aria-label="Ajustar margen de ganancia"
                  min="0"
                  max="30"
                  step="0.1"
                  value={params.margenPct}
                  onChange={(e) => handleInputChange('margenPct', parseFloat(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
                <PercentageInput
                  label="Margen de ganancia"
                  value={params.margenPct}
                  step={0.1}
                  min={0}
                  max={99}
                  onCommit={(value) => handleInputChange('margenPct', value)}
                  className="w-[72px] bg-slate-950 border border-slate-800 rounded-xl py-1.5 pl-2 text-center font-mono text-xs text-white"
                />
              </div>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Margen bruto sobre venta (ROS): <code className="text-emerald-300 font-mono">PV = Costo ÷ (1 − Margen%)</code>.
                {params.margenPct > 0 && params.margenPct < 100 && (
                  <span className="block text-[10px] text-emerald-400/90 font-mono mt-0.5">
                    Factor ×{(1 / (1 - params.margenPct / 100)).toFixed(2)} (equiv. +{(((1 / (1 - params.margenPct / 100)) - 1) * 100).toFixed(1)}% sobre costo)
                  </span>
                )}
              </p>
            </div>

            {/* Financial Safety Guardrail Alert (< 4%) */}
            {(params.margenPct < 4.0 || (!isOnlyLicensing && params.internacionPct < 4.0)) && (
              <div className="p-3 bg-amber-950/40 border border-amber-500/50 rounded-xl text-xs space-y-1 text-amber-200 animate-pulse">
                <div className="flex items-center gap-1.5 font-bold text-amber-300">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Guardarraíl de Seguridad Financiera</span>
                </div>
                <p className="text-[11px] text-amber-200/90 leading-relaxed">
                  {params.margenPct < 4.0 && `• Margen (${params.margenPct.toFixed(1)}%) inferior al 4.0% mínimo corporativo.`}
                  {!isOnlyLicensing && params.internacionPct < 4.0 && ` • Internación (${params.internacionPct.toFixed(1)}%) inferior al 4.0% mínimo para hardware.`}
                </p>
                <span className="text-[10px] text-amber-400/80 block font-semibold">
                  ⚠️ Se requerirá confirmación explícita antes de exportar o descargar el archivo.
                </span>
              </div>
            )}
          </div>

          {/* PERFIL DE PARÁMETROS PARTNER / GLOBAL EN LA NUBE */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            {isProfileActive(currentActiveProfile) ? (
              <div
                className={`p-3 rounded-2xl border text-xs space-y-1.5 ${
                  currentActiveProfile!.scope === 'partner'
                    ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
                    : 'bg-indigo-950/40 border-indigo-500/40 text-indigo-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5">
                    {currentActiveProfile!.scope === 'partner' ? (
                      <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-indigo-400" />
                    )}
                    <span>
                      {currentActiveProfile!.scope === 'partner'
                        ? `Regla: ${currentActiveProfile!.partnerName}`
                        : 'Regla Global Activa'}
                    </span>
                  </span>
                  <span className="text-[10px] flex items-center gap-1 opacity-80 font-mono">
                    <Clock className="w-3 h-3" />
                    <span>{formatExpirationLabel(currentActiveProfile!.expiresAt)}</span>
                  </span>
                </div>

                <div className="font-mono text-[11px] opacity-90 flex gap-2">
                  <span>Int: {currentActiveProfile!.params.internacionPct}%</span>
                  <span>•</span>
                  <span>Ar: {currentActiveProfile!.params.arancelPct}%</span>
                  <span>•</span>
                  <span>Mg: {currentActiveProfile!.params.margenPct}%</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs px-1">
                <span className="font-bold text-slate-300 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Partner BOM</span>
                </span>
                <span
                  className="font-mono text-[10px] text-cyan-300 bg-cyan-950/80 px-2 py-0.5 rounded-lg border border-cyan-800/40 truncate max-w-[130px]"
                  title={effectivePartner}
                >
                  {effectivePartner}
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={!userCanWrite}
              onClick={() => {
                if (!userCanWrite) return;
                setCustomPartnerInput(detectedPartner || '');
                setShowConfigModal(true);
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-900/40 to-indigo-900/40 hover:from-cyan-800/60 hover:to-indigo-800/60 text-cyan-200 border border-cyan-700/40 text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm hover:border-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <CloudUpload className="w-4 h-4 text-cyan-400" />
              <span>Fijar Parámetros en la Nube</span>
            </button>

            {toastFeedback && (
              <div className="p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 text-[11px] flex items-center gap-2 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{toastFeedback}</span>
              </div>
            )}
          </div>

          {/* AJUSTE DE PRECIO OBJETIVO (GOAL SEEK) */}
          <div className="pt-4 border-t border-slate-800 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className="p-1.5 bg-amber-950/80 text-amber-400 rounded-lg border border-amber-500/30">
                  <Target className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-white">Ajuste de Precio Objetivo</h3>
                  <p className="text-[10px] text-slate-400">Cálculo Inverso Equitativo</p>
                </div>
              </div>
            </div>

            {/* Total Cotizado Intcomex Actual Banner */}
            <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-400 font-medium">Total Cotizado Actual:</span>
              <span className="font-mono font-black text-emerald-400 text-sm">
                {formatUsd(currentTotal)}
              </span>
            </div>

            {/* Mode Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setGoalMode('discount_amount')}
                className={`py-1.5 px-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  goalMode === 'discount_amount'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingDown className="w-3 h-3" />
                <span>Descuento ($)</span>
              </button>

              <button
                type="button"
                onClick={() => setGoalMode('target_price')}
                className={`py-1.5 px-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  goalMode === 'target_price'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <DollarSign className="w-3 h-3" />
                <span>Precio Total</span>
              </button>
            </div>

            {/* Target Input */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-300">
                {goalMode === 'discount_amount'
                  ? 'Monto a Descontar (USD)'
                  : 'Precio Objetivo Solicitado (USD)'}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-mono">$</span>
                <input
                  type="number"
                  step="1"
                  placeholder={
                    goalMode === 'discount_amount'
                      ? 'ej. 40 (bajar 40 USD)'
                      : currentTotal > 0
                      ? `ej. ${(currentTotal - 40).toFixed(2)}`
                      : 'ej. 1115'
                  }
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl pl-7 pr-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none transition-colors"
                />
              </div>
              <p className="text-[10px] text-slate-500">
                {goalMode === 'discount_amount'
                  ? 'Resta este monto al Total Cotizado reduciendo equitativamente internación y margen.'
                  : 'Calcula internación y margen para alcanzar exactamente este valor total.'}
              </p>
            </div>

            {/* Feedback Alert */}
            {appliedFeedback && (
              <div className="p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 text-[11px] flex items-center space-x-2 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{appliedFeedback}</span>
              </div>
            )}

            {/* Live Calculation Preview Box */}
            {goalSeekResult && goalSeekResult.success && (
              goalSeekResult.alreadyAtTarget ? (
                <p role="status" className="p-3 text-xs text-emerald-300">
                  El total actual ya alcanza el objetivo. Se conservan los parámetros de la cotización.
                </p>
              ) : <div className="p-3.5 bg-slate-950/90 border border-amber-500/40 rounded-2xl space-y-3 animate-in fade-in">
                <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-2">
                  <span className="text-slate-400 font-medium">Nuevo Total Estimado:</span>
                  <span className="font-mono font-bold text-amber-300 text-sm">
                    {formatUsd(goalSeekResult.achievedTotal ?? 0)}
                  </span>
                </div>

                {(goalSeekResult.discountAmount ?? 0) > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Descuento aplicado:</span>
                    <span className="font-mono font-bold text-rose-400">
                      -{formatUsd(goalSeekResult.discountAmount ?? 0)}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                  <div className="p-1.5 bg-slate-900 rounded-lg border border-slate-800">
                    <span className="text-slate-500 block">Internación</span>
                    <strong className="text-indigo-300 font-mono text-xs">
                      {(goalSeekResult.newInternacionPct ?? 0).toFixed(1)}%
                    </strong>
                  </div>
                  <div className="p-1.5 bg-slate-900 rounded-lg border border-purple-900/30">
                    <span className="text-slate-500 block flex items-center justify-center gap-0.5">
                      <Lock className="w-2 h-2 text-purple-400" /> Arancel
                    </span>
                    <strong className="text-purple-300 font-mono text-xs">
                      {(goalSeekResult.newArancelPct ?? 0).toFixed(1)}%
                    </strong>
                  </div>
                  <div className="p-1.5 bg-slate-900 rounded-lg border border-slate-800">
                    <span className="text-slate-500 block">Margen</span>
                    <strong className="text-emerald-300 font-mono text-xs">
                      {(goalSeekResult.newMargenPct ?? 0).toFixed(1)}%
                    </strong>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleApplyGoalSeek}
                  className="w-full py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-lg shadow-amber-600/25 flex items-center justify-center space-x-2 transition-all cursor-pointer hover:scale-[1.02]"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Aplicar Descuentos Calculados</span>
                </button>
              </div>
            )}

            {/* Unreachable Goal Seek Warning Box */}
            {goalSeekResult && !goalSeekResult.success && goalSeekResult.error && (
              <div className="p-3.5 bg-rose-950/60 border border-rose-500/40 rounded-2xl space-y-2 animate-in fade-in text-[11px] text-rose-200">
                <div className="font-bold text-rose-300 flex items-center justify-between">
                  <span>⚠️ Objetivo Inalcanzable</span>
                  {typeof goalSeekResult.minPossibleTotal === 'number' && (
                    <span className="font-mono text-xs text-amber-300">
                      Piso: {formatUsd(goalSeekResult.minPossibleTotal)}
                    </span>
                  )}
                </div>
                <p className="text-rose-200/90 leading-relaxed">{goalSeekResult.error}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE 2: PARÁMETROS CUSTOM POR LÍNEA / JERÁRQUICO */}
      {activeMode === 'custom_lines' && (
        <div className="space-y-4 text-xs">
          {/* Information & Hierarchy Rules Note */}
          <div className="p-3.5 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 text-indigo-200 text-[11px] space-y-1.5 leading-relaxed">
            <div className="flex items-center gap-1.5 font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>Herencia Jerárquica Activa</span>
            </div>
            <p className="text-slate-300 text-[10px]">
              Modifica los porcentajes de cada <strong>Línea Madre (1.0, 2.0...)</strong>. Todas sus sub-líneas (1.1, 1.2...) heredarán automáticamente los valores configurados.
            </p>
            <p className="text-indigo-300 text-[10px]">
              <em>Nota fiscal:</em> Licencias y servicios intangibles (CON-, DNA, SaaS) conservan su exención legal (0% Internación / 0% Arancel) y adoptan el margen del bloque.
            </p>
          </div>

          {/* Quick Actions Bar */}
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold text-slate-300">
              Bloques Detectados ({motherLineBlocks.length})
            </span>
            {customLineCount > 0 && (
              <button
                type="button"
                onClick={handleResetAllLines}
                className="text-[10px] text-rose-400 hover:text-rose-300 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restablecer Todo</span>
              </button>
            )}
          </div>

          {/* Mother Line Blocks Accordion Cards */}
          {motherLineBlocks.length === 0 ? (
            <div className="p-6 text-center text-slate-500 text-xs bg-slate-950 rounded-2xl border border-slate-800">
              No hay líneas CCW cargadas en memoria. Sube una cotización para ajustar parámetros por línea.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
              {motherLineBlocks.map((block) => {
                const motherKey = block.motherKey;
                const isCustomized = Boolean(params.lineCustomParams?.[motherKey]);
                const blockParams = params.lineCustomParams?.[motherKey] || {};

                const effectiveInt =
                  blockParams.internacionPct !== undefined
                    ? blockParams.internacionPct
                    : params.internacionPct;
                const effectiveAr =
                  blockParams.arancelPct !== undefined
                    ? blockParams.arancelPct
                    : params.arancelPct;
                const effectiveMg =
                  blockParams.margenPct !== undefined
                    ? blockParams.margenPct
                    : params.margenPct;

                const isExpanded =
                  expandedBlocks[motherKey] ?? (motherLineBlocks.length <= 4 || isCustomized);

                return (
                  <div
                    key={motherKey}
                    className={`rounded-2xl border transition-all ${
                      isCustomized
                        ? 'bg-slate-950/90 border-indigo-500/50 shadow-md'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {/* Block Header Button */}
                    <button
                      type="button"
                      onClick={() => toggleBlockExpanded(motherKey)}
                      aria-expanded={isExpanded}
                      className="w-full text-left p-3 flex items-center justify-between gap-2 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-2xl"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono text-[11px] font-black px-2 py-0.5 rounded-lg border ${
                              isCustomized
                                ? 'bg-indigo-600 text-white border-indigo-400 shadow-sm'
                                : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}
                          >
                            Línea {motherKey}
                          </span>
                          <span className="font-mono text-xs font-bold text-white truncate">
                            {block.samplePartNumber || 'Línea CCW'}
                          </span>
                        </div>
                        {block.sampleDescription && (
                          <p className="text-[10px] text-slate-400 truncate mt-1">
                            {block.sampleDescription}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right font-mono text-[10px]">
                          <span
                            className={`block font-bold ${
                              isCustomized ? 'text-indigo-300' : 'text-slate-400'
                            }`}
                          >
                            {effectiveInt.toFixed(1)}% Int &bull; {effectiveMg.toFixed(1)}% Mg
                          </span>
                          <span className="text-slate-500 text-[9px] block">
                            +{block.childCount} sub-líneas
                          </span>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {/* Block Expanded Inputs */}
                    {isExpanded && (
                      <div className="p-3 pt-0 border-t border-slate-800/80 mt-1 space-y-3">
                        {/* Status Ribbon and Per-Block Reset */}
                        <div className="flex items-center justify-between pt-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                            {isCustomized ? 'Valores Personalizados' : 'Heredando Estándar Global'}
                          </span>
                          {isCustomized && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleResetLineCustom(motherKey);
                              }}
                              className="text-[10px] text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer transition-colors"
                              title="Restablecer este bloque a valores estándar"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Restablecer Bloque</span>
                            </button>
                          )}
                        </div>

                        {/* Internación Slider for Block */}
                        <div className="space-y-1">
                          <div className="flex justify-between font-bold text-[11px]">
                            <label className="text-slate-300">Internación ({motherKey})</label>
                            <span className="font-mono text-indigo-400 font-bold">
                              {effectiveInt.toFixed(1)}%
                            </span>
                          </div>
                          <div className="flex items-center space-x-2">
                            <input
                              type="range"
                              min="0"
                              max="25"
                              step="0.1"
                              value={effectiveInt}
                              onChange={(e) =>
                                handleLineCustomParamChange(
                                  motherKey,
                                  'internacionPct',
                                  parseFloat(e.target.value)
                                )
                              }
                              className="w-full accent-indigo-500 cursor-pointer"
                            />
                            <PercentageInput
                              label={"Costo de internación de la línea " + motherKey}
                              value={effectiveInt}
                              step={0.1}
                              min={0}
                              max={100}
                              onCommit={(value) => handleLineCustomParamChange(motherKey, 'internacionPct', value)}
                              className="w-16 bg-slate-900 border border-slate-700 rounded-lg py-1 pl-1.5 text-center font-mono text-[11px] text-white"
                            />
                          </div>
                        </div>

                        {/* Arancel Slider for Block */}
                        <div className="space-y-1">
                          <div className="flex justify-between font-bold text-[11px]">
                            <label className="text-slate-300">Arancel ({motherKey})</label>
                            <span className="font-mono text-purple-400 font-bold">
                              {effectiveAr.toFixed(1)}%
                            </span>
                          </div>
                          <div className="flex items-center space-x-2">
                            <input
                              type="range"
                              min="0"
                              max="25"
                              step="0.5"
                              value={effectiveAr}
                              onChange={(e) =>
                                handleLineCustomParamChange(
                                  motherKey,
                                  'arancelPct',
                                  parseFloat(e.target.value)
                                )
                              }
                              className="w-full accent-purple-500 cursor-pointer"
                            />
                            <PercentageInput
                              label={"Arancel aduanero de la línea " + motherKey}
                              value={effectiveAr}
                              step={0.1}
                              min={0}
                              max={100}
                              onCommit={(value) => handleLineCustomParamChange(motherKey, 'arancelPct', value)}
                              className="w-16 bg-slate-900 border border-slate-700 rounded-lg py-1 pl-1.5 text-center font-mono text-[11px] text-white"
                            />
                          </div>
                        </div>

                        {/* Margen Slider for Block */}
                        <div className="space-y-1">
                          <div className="flex justify-between font-bold text-[11px]">
                            <label className="text-slate-300">Margen ({motherKey})</label>
                            <span className="font-mono text-emerald-400 font-bold">
                              {effectiveMg.toFixed(1)}%
                            </span>
                          </div>
                          <div className="flex items-center space-x-2">
                            <input
                              type="range"
                              min="0"
                              max="30"
                              step="0.1"
                              value={effectiveMg}
                              onChange={(e) =>
                                handleLineCustomParamChange(
                                  motherKey,
                                  'margenPct',
                                  parseFloat(e.target.value)
                                )
                              }
                              className="w-full accent-emerald-500 cursor-pointer"
                            />
                            <PercentageInput
                              label={"Margen de ganancia de la línea " + motherKey}
                              value={effectiveMg}
                              step={0.1}
                              min={0}
                              max={99}
                              onCommit={(value) => handleLineCustomParamChange(motherKey, 'margenPct', value)}
                              className="w-16 bg-slate-900 border border-slate-700 rounded-lg py-1 pl-1.5 text-center font-mono text-[11px] text-white"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL DE CONFIGURACIÓN DE PARÁMETROS EN LA NUBE */}
      {showConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border border-cyan-500/40 rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl text-xs text-slate-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="font-bold text-white flex items-center gap-2">
                <CloudUpload className="w-4 h-4 text-cyan-400" />
                <span>Guardar Parámetros Comerciales</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Resumen de los valores a guardar */}
            <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 flex justify-between font-mono text-[11px]">
              <div>
                <span className="text-slate-500 block text-[9px]">Internación</span>
                <strong className="text-indigo-400">{params.internacionPct.toFixed(1)}%</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[9px]">Arancel</span>
                <strong className="text-purple-400">{params.arancelPct.toFixed(1)}%</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[9px]">Margen</span>
                <strong className="text-emerald-400">{params.margenPct.toFixed(1)}%</strong>
              </div>
            </div>

            {/* 1. Selector de Alcance (Scope) */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                ¿A quién se aplica esta regla?
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScope('partner')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                    scope === 'partner'
                      ? 'bg-cyan-950/80 text-cyan-200 border-cyan-500 font-bold shadow-md shadow-cyan-950/50'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <UserCheck className="w-4 h-4 mx-auto mb-1 text-cyan-400" />
                  <span className="truncate block">Solo este Partner</span>
                </button>

                <button
                  type="button"
                  onClick={() => setScope('global')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                    scope === 'global'
                      ? 'bg-indigo-950/80 text-indigo-200 border-indigo-500 font-bold shadow-md shadow-indigo-950/50'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Globe className="w-4 h-4 mx-auto mb-1 text-indigo-400" />
                  <span>Global (Todos)</span>
                </button>
              </div>

              {scope === 'partner' && (
                <div className="mt-2 space-y-1">
                  <label className="text-[10px] text-slate-400 flex items-center justify-between">
                    <span>Nombre del Partner:</span>
                    <span className="text-slate-500 text-[9px]">Editable</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={customPartnerInput}
                      onChange={(e) => setCustomPartnerInput(e.target.value)}
                      placeholder="Nombre del Partner (ej. Supplyline)"
                      className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-500 rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 2. Selector de Duración / Vigencia */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Vigencia del Perfil
              </label>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {[
                  { id: 'permanent', label: 'Permanente', icon: CheckCircle2 },
                  { id: '15_days', label: '15 Días', icon: Clock },
                  { id: '30_days', label: '30 Días', icon: Calendar },
                  { id: 'end_of_month', label: 'Fin de Mes', icon: Clock },
                ].map((item) => {
                  const Icon = item.icon;
                  const isSelected = durationType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDurationType(item.id as ParamDurationType)}
                      className={`p-2 rounded-xl border text-left flex items-center gap-1.5 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-slate-800 text-white border-cyan-400 font-bold shadow-sm'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${isSelected ? 'text-cyan-400' : 'text-slate-500'}`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Botones de Acción */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex justify-between items-center gap-2">
                {isAdmin && isProfileActive(currentActiveProfile) ? (
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={handleDeleteProfile}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-950/40 text-rose-300 border border-rose-800/40 hover:bg-rose-900/60 transition-all text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Eliminar regla personalizada y volver a parámetros de fábrica (solo Administrador)"
                  >
                    <Trash2 className="w-3 h-3 text-rose-400" />
                    <span>{isDeleting ? 'Quitando...' : 'Quitar regla'}</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(false)}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white transition-all text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSaveProfile}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs transition-all shadow-md shadow-cyan-900/40 cursor-pointer disabled:opacity-50"
                  >
                    {isSaving ? 'Guardando...' : 'Confirmar'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
