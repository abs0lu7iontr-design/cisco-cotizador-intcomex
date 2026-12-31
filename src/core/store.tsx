// ============================================================================
// CISCO AUTOMATED v2.1 - CENTRALIZED REACTIVE STATE STORE
// ============================================================================

import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import {
  QuoteParameters,
  ProcessedEstimateResult,
  OverrideRuleType,
  UserSession,
  DetectedAuditInfo,
  PricingParameterMode,
  LineParametersMap,
} from './types';
import {
  getLocalPlatformConfig,
  saveLocalPlatformConfig,
  resetPlatformConfigMemoryCache,
} from './storage/localPlatformConfig';
import { recalculateEstimateResult, roundFinancial } from './calculations';
import { initOfflineSyncListeners } from './storage/offlineSyncQueue';
import { isAppOffline } from './storage/offlineModeManager';
import { resolveEffectiveQuoteRates } from './exportUtils';
import { formatShortUserFirstName } from '../utils/userNameUtils';
import type { FastTrackAuditResult } from '../modules/fasttrack/types';
import type {
  CloudEstimateRecord,
  SharedSkuOverrideRecord,
} from '../modules/cloud/types';
import type { ParamProfileRecord } from '../modules/cloud/partnerParamsService';
import type { AuditReport } from '../modules/mining/types';
import { executeSafeMiningAudit } from '../modules/mining/estimateAuditAdapter';
import { inspectEstimateForMining, type MiningAlertData } from '../modules/mining/miningDetector';
import type { MiningFastTrackAlertData } from '../modules/mining/miningFastTrackDetector';
import {
  logoutEdgeSession,
  subscribeEdgeAuthEvents,
} from '../modules/security/edgeSessionService';
import { setStorageActor } from './storage/storageActor';
import { resetEstimateMirrorForAccountChange } from '../hooks/useEstimatesMirror';
import {
  getDesktopPyWebViewApi,
  readLocalSkuOverrides,
  writeLocalSkuOverrides,
  normalizeOverrideRule,
  computeNextCycledRule,
  matchItemsWithSkuOverrides,
  filterUnappliedSharedSkuRules,
  persistProcessedEstimateHistory,
  buildRawV0EstimatePayload,
  reconstructProcessedResultFromCloudRecord,
  resolveFallbackPartnerAndClient,
} from './storePersistence';
import { checkAndApplyUpdateOnLogout } from './autoUpdateManager';
import { canUserAccessEstimate, canWrite } from '../utils/accessControl';
import { useQuoterActiveStore } from './stores/quoterActiveStore';

export type NavViewId =
  | 'dashboard'
  | 'quoter'
  | 'quick_calc'
  | 'ccwr_quote'
  | 'pipeline'
  | 'forecast'
  | 'upload'
  | 'dsv'
  | 'configuriator'
  | 'estimates'
  | 'bo_tracking'
  | 'feedback'
  | 'users'
  | 'audit'
  | 'admin_security'
  | 'topology'
  | 'settings'
  | 'health'
  | 'stock_intelligence';

export const VALID_NAV_VIEWS: NavViewId[] = [
  'dashboard',
  'quoter',
  'quick_calc',
  'ccwr_quote',
  'pipeline',
  'forecast',
  'upload',
  'dsv',
  'configuriator',
  'estimates',
  'bo_tracking',
  'feedback',
  'users',
  'audit',
  'admin_security',
  'topology',
  'settings',
  'health',
  'stock_intelligence',
];

export function getInitialNavView(): NavViewId {
  if (typeof window !== 'undefined') {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const queryView = searchParams.get('view') || searchParams.get('v');
      const hashView = window.location.hash.replace(/^#\/?/, '').trim();
      const candidate = (queryView || hashView || '').toLowerCase();
      if (VALID_NAV_VIEWS.includes(candidate as NavViewId)) {
        return candidate as NavViewId;
      }
    } catch {}
  }
  return 'dashboard';
}

export const DEFAULT_PARAMS: QuoteParameters = {
  internacionPct: 7.0,
  arancelPct: 6.0,
  margenPct: 5.0,
  parameterMode: 'standard',
  lineCustomParams: {},
  exemptAccessoryArancelWithHardware: true,
};

export interface MisroutedFileAlert {
  isOpen: boolean;
  detectedType: 'ccwr_quote' | 'ccw_estimate';
  fileName: string;
  buffer: ArrayBuffer;
  quoteNumber?: string;
  estimateId?: string;
  customerName?: string;
}

export interface CiscoAutomatedState {
  // Authentication & Session
  currentUser: UserSession | null;
  currentView: NavViewId;

  // Quoter Parameters
  params: QuoteParameters;

  // Partner Parameter Profile
  detectedPartner: string;
  setDetectedPartner: (partner: string) => void;
  activePartnerProfile: ParamProfileRecord | null;
  setActivePartnerProfile: (profile: ParamProfileRecord | null) => void;

  // Active Estimate Dataset
  rawWorkbookBuffer: ArrayBuffer | null;
  currentFileName: string;
  processedResult: ProcessedEstimateResult | null;
  customOverrideMap: Record<number, OverrideRuleType>;

  // SKU Overrides & Cloud Sharing State
  skuOverridesMap: Record<string, OverrideRuleType>;
  isSharedSkuManagerOpen: boolean;
  setIsSharedSkuManagerOpen: (open: boolean) => void;
  pendingSkuAuthOverrides: SharedSkuOverrideRecord[];
  skuAuthAuthorName: string;
  setPendingSkuAuthOverrides: (rules: SharedSkuOverrideRecord[], author?: string) => void;
  applyApprovedSkuOverrides: (approved: SharedSkuOverrideRecord[], persistPermanently: boolean) => Promise<void>;
  setSkuOverridesMap: React.Dispatch<React.SetStateAction<Record<string, OverrideRuleType>>>;

  // Fast Track Promo State
  fastTrackPromoMap: Record<number, number>;
  pendingFastTrackAudit: FastTrackAuditResult | null;
  isFastTrackOpportunityModalOpen: boolean;
  isFastTrackAdminModalOpen: boolean;

  // UI Status
  isProcessing: boolean;
  errorMessage: string | null;
  activeQuoterTab: 'excel' | 'table' | 'calculator';
  isSidebarOpen: boolean;
  isClientMode: boolean;
  setIsClientMode: React.Dispatch<React.SetStateAction<boolean>>;
  toggleClientMode: () => void;

  // Action Dispatchers
  setCurrentUser: (user: UserSession | null) => void;
  setCurrentView: (view: NavViewId) => void;
  setParams: (params: QuoteParameters | ((prev: QuoteParameters) => QuoteParameters)) => void;
  setExemptAccessoryArancelWithHardware: (enabled: boolean) => Promise<{ success: boolean; error?: string }>;
  setActiveQuoterTab: (tab: 'excel' | 'table' | 'calculator') => void;
  setIsSidebarOpen: (isOpen: boolean | ((prev: boolean) => boolean)) => void;
  setErrorMessage: (msg: string | null) => void;

  setIsFastTrackAdminModalOpen: (open: boolean) => void;
  setIsFastTrackOpportunityModalOpen: (open: boolean) => void;
  applyFastTrackPromos: () => Promise<void>;
  skipFastTrackPromos: () => void;

  // Prior Audit / Recalculation State
  isRecalculated: boolean;
  setIsRecalculated: (val: boolean) => void;
  detectedAudit: DetectedAuditInfo | null;
  setDetectedAudit: (audit: DetectedAuditInfo | null) => void;
  isDetectedAuditModalOpen: boolean;
  setIsDetectedAuditModalOpen: (open: boolean) => void;
  loadPriorAuditMargins: () => Promise<void>;
  dismissDetectedAuditModal: () => void;
  restoreOriginalUneditedEstimate: () => Promise<void>;
  recalculateSavedEstimate: () => void;

  // Custom Line Parameters Mode & Operations
  parameterMode: PricingParameterMode;
  setParameterMode: (mode: PricingParameterMode) => void;
  lineCustomParams: LineParametersMap;
  setLineCustomParam: (motherLine: string, field: 'internacionPct' | 'arancelPct' | 'margenPct', value: number) => void;
  resetLineCustomParams: (motherLine?: string) => void;
  setBatchLineCustomParams: (map: LineParametersMap) => void;

  // Mining & Industrial Conditions Audit
  miningAuditData: AuditReport | null;
  setMiningAuditData: (data: AuditReport | null) => void;
  isMiningAuditModalOpen: boolean;
  setIsMiningAuditModalOpen: (open: boolean) => void;

  // Mining Observer (Daniel Peña Special Discount Alert >= $150.000 USD)
  miningAlertData: MiningAlertData | null;
  setMiningAlertData: (data: MiningAlertData | null) => void;
  isMiningAlertModalOpen: boolean;
  setIsMiningAlertModalOpen: (open: boolean) => void;

  // Mining Observer: Fast Track Usage Warning
  miningFastTrackWarningData: MiningFastTrackAlertData | null;
  setMiningFastTrackWarningData: (data: MiningFastTrackAlertData | null) => void;
  isMiningFastTrackWarningModalOpen: boolean;
  setIsMiningFastTrackWarningModalOpen: (open: boolean) => void;

  // Multi-Version State (v0 RAW vs v1..vN Calculated)
  estimateVersionNumber: number;
  setEstimateVersionNumber: (v: number) => void;
  estimateVersionTag: string;
  baselineV0Amount: number;
  activeEstimatePrivacy: ActiveEstimatePrivacyMeta | null;

  // Detección de Archivos Misrouted (ej: CCW-R en módulo CCW o viceversa)
  misroutedFileAlert: MisroutedFileAlert | null;
  setMisroutedFileAlert: (alert: MisroutedFileAlert | null) => void;
  pendingCcwrFile: { buffer: ArrayBuffer; fileName: string } | null;
  setPendingCcwrFile: (file: { buffer: ArrayBuffer; fileName: string } | null) => void;

  processFileBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  setRowRule: (rowIdx: number, rule: OverrideRuleType, sku?: string) => Promise<void>;
  cycleRowRule: (rowIdx: number) => Promise<void>;
  clearEstimate: () => void;
  loadDirectEstimateIntoStore: (estimate: ProcessedEstimateResult) => void;
  loadCloudEstimateIntoStore: (record: CloudEstimateRecord) => Promise<void>;
  saveCurrentEstimateToCloud: (
    options?: SaveEstimateCloudOptions
  ) => Promise<{
    success: boolean;
    id?: string;
    versionNumber?: number;
    versionTag?: string;
    operationId?: string;
    syncStatus?: 'SYNCED' | 'PENDING_SYNC' | 'UNCERTAIN_COMMIT' | 'LOCAL_ONLY';
    error?: string;
  }>;
  logout: (options?: { wipeLocalDevice?: boolean; revokeAllSessions?: boolean }) => Promise<void>;
}

export interface ActiveEstimatePrivacyMeta {
  sourceId?: string;
  isRestricted?: boolean;
  isLocalOnly?: boolean;
  storageScope?: 'cloud' | 'local_only';
  privacyLevel?: 'public' | 'restricted' | 'local_only';
  allowedUsers?: string[];
  versionTag?: string;
}

export interface SaveEstimateCloudOptions {
  partnerName?: string;
  clientFinalName?: string;
  modelName?: string;
  originalFileName?: string;
  isRestricted?: boolean;
  isLocalOnly?: boolean;
  storageScope?: 'cloud' | 'local_only';
  privacyLevel?: 'public' | 'restricted' | 'local_only';
  allowedUsers?: string[];
  versionNumber?: number;
  versionTag?: string;
  autoIncrementIfExisting?: boolean;
  note?: string;
}

const CiscoAutomatedContext = createContext<CiscoAutomatedState | null>(null);

export const CiscoAutomatedProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Dominio de Sesión y Navegación
  const [currentUser, setCurrentUserState] = useState<UserSession | null>(null);

  const setCurrentUser = useCallback((user: UserSession | null) => {
    if (setStorageActor(user?.username)) resetEstimateMirrorForAccountChange();
    setCurrentUserState(user);
    if (user?.username) {
      try {
        const localCfg = getLocalPlatformConfig();
        if (localCfg.rememberLastUser) {
          saveLocalPlatformConfig({ lastUsername: user.username });
        }
      } catch {}
    }
  }, []);

  const [currentView, setCurrentViewState] = useState<NavViewId>(getInitialNavView);

  const setCurrentView = useCallback((view: NavViewId) => {
    setCurrentViewState(view);
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      try {
        const url = new URL(window.location.href);
        if (view === 'dashboard') {
          url.searchParams.delete('view');
          url.searchParams.delete('v');
        } else {
          url.searchParams.set('view', view);
        }
        window.history.replaceState({}, '', url.toString());
      } catch {}
    }
  }, []);

  // Sincronizar navegación al usar botones atrás/adelante del navegador
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const initial = getInitialNavView();
      setCurrentViewState(initial);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [isClientMode, setIsClientModeState] = useState<boolean>(() => {
    try {
      return getLocalPlatformConfig().isClientMode;
    } catch {
      return false;
    }
  });

  const setIsClientMode = setIsClientModeState;

  useEffect(() => {
    try {
      if (getLocalPlatformConfig().isClientMode !== isClientMode) {
        saveLocalPlatformConfig({ isClientMode });
      }
      if (localStorage.getItem('cisco_client_presentation_mode') !== String(isClientMode)) {
        localStorage.setItem('cisco_client_presentation_mode', String(isClientMode));
      }
    } catch {}
  }, [isClientMode]);

  const toggleClientMode = useCallback(() => {
    setIsClientMode((prev) => !prev);
  }, [setIsClientMode]);

  useEffect(() => {
    const unsub = initOfflineSyncListeners();
    return unsub;
  }, []);

  // 2. Dominio de Parámetros Comerciales (Regla obligatoria base Intcomex: 7% Int / 6% Ar / 5% Mg;
  // nunca se sobreescriben por mover sliders en una cotización temporal;
  // respeta la política global de exención de arancel por Hardware elegida por el Administrador)
  const [params, setParamsState] = useState<QuoteParameters>(() => {
    const savedExemption = getLocalPlatformConfig().exemptAccessoryArancelWithHardware;
    return {
      ...DEFAULT_PARAMS,
      lineCustomParams: {},
      exemptAccessoryArancelWithHardware: typeof savedExemption === 'boolean' ? savedExemption : true,
    };
  });
  const exemptArancelRef = useRef<boolean>(params.exemptAccessoryArancelWithHardware ?? true);
  useEffect(() => {
    exemptArancelRef.current = params.exemptAccessoryArancelWithHardware ?? true;
  }, [params.exemptAccessoryArancelWithHardware]);

  useEffect(() => {
    try {
      const cfg = getLocalPlatformConfig();
      if (
        cfg?.defaultParams &&
        (cfg.defaultParams.internacionPct !== DEFAULT_PARAMS.internacionPct ||
          cfg.defaultParams.arancelPct !== DEFAULT_PARAMS.arancelPct ||
          cfg.defaultParams.margenPct !== DEFAULT_PARAMS.margenPct ||
          cfg.defaultParams.parameterMode !== 'standard')
      ) {
        // Sanear cualquier residuo antiguo en localStorage para garantizar inicio limpio 7 / 6 / 5
        saveLocalPlatformConfig({
          defaultParams: {
            internacionPct: DEFAULT_PARAMS.internacionPct,
            arancelPct: DEFAULT_PARAMS.arancelPct,
            margenPct: DEFAULT_PARAMS.margenPct,
            parameterMode: 'standard',
          },
        });
      }
    } catch {}
  }, []);

  // Sincronizar política comercial global de Arancel desde el servidor para todos los usuarios
  useEffect(() => {
    if (!currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    let cancelled = false;
    import('../modules/security/edgeSessionService')
      .then(({ fetchLoginSecurityConfig }) => fetchLoginSecurityConfig())
      .then((cfg) => {
        if (cancelled) return;
        if (typeof cfg?.exemptAccessoryArancelWithHardware === 'boolean') {
          const nextVal = cfg.exemptAccessoryArancelWithHardware;
          saveLocalPlatformConfig({ exemptAccessoryArancelWithHardware: nextVal });
          setParamsState((prev) =>
            prev.exemptAccessoryArancelWithHardware === nextVal
              ? prev
              : { ...prev, exemptAccessoryArancelWithHardware: nextVal }
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  const setParams = useCallback(
    (newParams: QuoteParameters | ((prev: QuoteParameters) => QuoteParameters)) => {
      setParamsState((prev) => {
        const resolved = typeof newParams === 'function' ? newParams(prev) : newParams;
        const nextExempt =
          typeof resolved.exemptAccessoryArancelWithHardware === 'boolean'
            ? resolved.exemptAccessoryArancelWithHardware
            : prev.exemptAccessoryArancelWithHardware ?? exemptArancelRef.current;
        return {
          ...resolved,
          exemptAccessoryArancelWithHardware: nextExempt,
        };
      });
    },
    []
  );

  const setExemptAccessoryArancelWithHardware = useCallback(
    async (enabled: boolean): Promise<{ success: boolean; error?: string }> => {
      const nextVal = Boolean(enabled);
      exemptArancelRef.current = nextVal;
      saveLocalPlatformConfig({ exemptAccessoryArancelWithHardware: nextVal });
      setParamsState((prev) => ({
        ...prev,
        exemptAccessoryArancelWithHardware: nextVal,
      }));
      // Si el usuario activo es Administrador y está en línea, persistir globalmente en el servidor
      const roleLower = String(currentUser?.role || '').trim().toLowerCase();
      const isAdminActor = roleLower === 'admin' || roleLower === 'administrador';
      if (isAdminActor && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        try {
          const { updateAdminSecurityPolicy } = await import('../modules/security/edgeSessionService');
          const res = await updateAdminSecurityPolicy({ exemptAccessoryArancelWithHardware: nextVal });
          if (!res.success) {
            return {
              success: false,
              error: res.error || 'Aplicado localmente, pero no se pudo sincronizar la regla en el servidor.',
            };
          }
        } catch {
          return {
            success: false,
            error: 'Aplicado localmente, pero hubo un error de red al guardar en el servidor.',
          };
        }
      }
      return { success: true };
    },
    [currentUser?.role]
  );

  const [detectedPartner, setDetectedPartner] = useState<string>('');
  const [activePartnerProfile, setActivePartnerProfile] = useState<ParamProfileRecord | null>(null);

  // 3. Dominio de Cotización Activa y Overrides
  const [rawWorkbookBuffer, setRawWorkbookBuffer] = useState<ArrayBuffer | null>(null);
  const [currentFileName, setCurrentFileName] = useState<string>('');
  const [processedResult, setProcessedResult] = useState<ProcessedEstimateResult | null>(null);
  const recalculatedFromVersionRef = useRef<number | null>(null);
  const loadedCloudRevisionRef = useRef<{ operationId: string | null; version: number | null } | null>(null);
  const [customOverrideMap, setCustomOverrideMapState] = useState<Record<number, OverrideRuleType>>({});
  const customOverrideMapRef = useRef<Record<number, OverrideRuleType>>({});
  const setCustomOverrideMap = useCallback(
    (
      next:
        | Record<number, OverrideRuleType>
        | ((prev: Record<number, OverrideRuleType>) => Record<number, OverrideRuleType>)
    ) => {
      if (typeof next === 'function') {
        setCustomOverrideMapState((prev) => {
          const resolved = next(prev);
          customOverrideMapRef.current = resolved;
          return resolved;
        });
      } else {
        customOverrideMapRef.current = next;
        setCustomOverrideMapState(next);
      }
    },
    []
  );
  const [skuOverridesMap, setSkuOverridesMapState] = useState<Record<string, OverrideRuleType>>(() =>
    readLocalSkuOverrides()
  );
  const skuOverridesMapRef = useRef<Record<string, OverrideRuleType>>(skuOverridesMap);
  const setSkuOverridesMap = useCallback(
    (
      next:
        | Record<string, OverrideRuleType>
        | ((prev: Record<string, OverrideRuleType>) => Record<string, OverrideRuleType>)
    ) => {
      if (typeof next === 'function') {
        setSkuOverridesMapState((prev) => {
          const resolved = next(prev);
          skuOverridesMapRef.current = resolved;
          return resolved;
        });
      } else {
        skuOverridesMapRef.current = next;
        setSkuOverridesMapState(next);
      }
    },
    []
  );
  const [isSharedSkuManagerOpen, setIsSharedSkuManagerOpen] = useState<boolean>(false);
  const [pendingSkuAuthOverrides, setPendingSkuAuthOverridesState] = useState<SharedSkuOverrideRecord[]>([]);
  const [skuAuthAuthorName, setSkuAuthAuthorName] = useState<string>('');

  const setPendingSkuAuthOverrides = useCallback((rules: SharedSkuOverrideRecord[], author?: string) => {
    setPendingSkuAuthOverridesState(rules);
    if (author) setSkuAuthAuthorName(author);
  }, []);

  // 4. Dominio de Promociones Fast Track
  const [fastTrackPromoMap, setFastTrackPromoMap] = useState<Record<number, number>>({});
  const [pendingFastTrackAudit, setPendingFastTrackAudit] = useState<FastTrackAuditResult | null>(null);
  const [isFastTrackOpportunityModalOpen, setIsFastTrackOpportunityModalOpen] = useState<boolean>(false);
  const [isFastTrackAdminModalOpen, setIsFastTrackAdminModalOpen] = useState<boolean>(false);

  // 5. Dominio de Versiones y Auditoría Previa
  const [isRecalculated, setIsRecalculated] = useState<boolean>(false);
  const [detectedAudit, setDetectedAudit] = useState<DetectedAuditInfo | null>(null);
  const [isDetectedAuditModalOpen, setIsDetectedAuditModalOpen] = useState<boolean>(false);
  const [estimateVersionNumber, setEstimateVersionNumber] = useState<number>(1);
  const [estimateVersionTag, setEstimateVersionTag] = useState<string>('v1');
  const [baselineV0Amount, setBaselineV0Amount] = useState<number>(0);
  const [activeEstimatePrivacy, setActiveEstimatePrivacy] = useState<ActiveEstimatePrivacyMeta | null>(null);

  // 6. Dominio de Auditoría y Observador de Minería
  const [miningAuditData, setMiningAuditData] = useState<AuditReport | null>(null);
  const [isMiningAuditModalOpen, setIsMiningAuditModalOpen] = useState<boolean>(false);
  const [miningAlertData, setMiningAlertData] = useState<MiningAlertData | null>(null);
  const [isMiningAlertModalOpen, setIsMiningAlertModalOpen] = useState<boolean>(false);
  const [miningFastTrackWarningData, setMiningFastTrackWarningData] = useState<MiningFastTrackAlertData | null>(null);
  const [isMiningFastTrackWarningModalOpen, setIsMiningFastTrackWarningModalOpen] = useState<boolean>(false);

  // 7. Alerta de Detección de Archivos Misrouted
  const [misroutedFileAlert, setMisroutedFileAlert] = useState<MisroutedFileAlert | null>(null);
  const [pendingCcwrFile, setPendingCcwrFile] = useState<{ buffer: ArrayBuffer; fileName: string } | null>(null);

  // 8. Controles de Interfaz
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeQuoterTab, setActiveQuoterTabState] = useState<'excel' | 'table' | 'calculator'>(() => {
    try {
      return getLocalPlatformConfig().activeQuoterTab || 'excel';
    } catch {
      return 'excel';
    }
  });

  const setActiveQuoterTab = useCallback((tab: 'excel' | 'table' | 'calculator') => {
    setActiveQuoterTabState(tab);
    try {
      saveLocalPlatformConfig({ activeQuoterTab: tab });
    } catch {}
  }, []);

  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);

  // Sincronización inicial con el puente Desktop (PyWebView) y almacenamiento local fuera de setState
  useEffect(() => {
    let isMounted = true;

    const syncWithNativeBridge = async () => {
      const desktopApi = getDesktopPyWebViewApi();
      if (!desktopApi || !isMounted) return;
      try {
        if (desktopApi.get_sku_overrides) {
          const res = await desktopApi.get_sku_overrides();
          if (res?.success && res.overrides && isMounted) {
            const merged = { ...readLocalSkuOverrides(), ...res.overrides };
            writeLocalSkuOverrides(merged);
            setSkuOverridesMap(merged);
          }
        }
        if (desktopApi.get_current_user && isMounted) {
          const user = await desktopApi.get_current_user();
          if (user && isMounted) {
            setCurrentUser(user);
          }
        }
      } catch (err) {
        console.warn('Bridge sync error:', err);
      }
    };

    const localOverrides = readLocalSkuOverrides();
    if (Object.keys(localOverrides).length > 0 && isMounted) {
      setSkuOverridesMap(localOverrides);
    }

    if (getDesktopPyWebViewApi()) {
      syncWithNativeBridge();
    } else if (typeof window !== 'undefined') {
      window.addEventListener('pywebviewready', syncWithNativeBridge);
    }

    return () => {
      isMounted = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('pywebviewready', syncWithNativeBridge);
      }
    };
  }, [setCurrentUser, setSkuOverridesMap]);

  // Hidratar SKU overrides nativos desde Desktop Python una vez que el usuario ha iniciado sesión
  useEffect(() => {
    const username = currentUser?.username;
    if (!username) return;
    let active = true;
    const desktopApi = getDesktopPyWebViewApi();
    if (desktopApi?.get_sku_overrides) {
      desktopApi
        .get_sku_overrides()
        .then((res: any) => {
          if (res?.success && res.overrides && active) {
            const merged = { ...readLocalSkuOverrides(), ...res.overrides };
            writeLocalSkuOverrides(merged);
            setSkuOverridesMap(merged);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [currentUser?.username, setSkuOverridesMap]);

  const clearClientSessionArtifactsRef = useRef<((wipeLocalDevice?: boolean) => Promise<void>) | null>(null);

  // Hidrata y renueva silenciosamente la sesión Cloud Edge y sincroniza cierre de sesión entre pestañas
  useEffect(() => {
    const unsub = subscribeEdgeAuthEvents(() => {
      void clearClientSessionArtifactsRef.current?.(false);
      setCurrentUser(null);
      setCurrentView('dashboard');
    });
    return unsub;
  }, [setCurrentUser, setCurrentView]);

  useEffect(() => {
    if (!currentUser || isAppOffline()) return;
    import('../modules/cloud/firebaseConfig')
      .then(({ ensureFirebaseAuthSession }) =>
        ensureFirebaseAuthSession({ expectedUsername: currentUser.username })
      )
      .catch(() => {});
  }, [currentUser]);

  const rawV0SnapshotRef = useRef<{
    estimateId: string;
    items: CloudEstimateRecord['items'];
    totalNetCisco: number;
    createdAt: string;
  } | null>(null);

  // Recálculo centralizado con cola protegida ante ejecuciones concurrentes
  const isComputingRef = useRef(false);
  const computeSeqRef = useRef(0);
  const pendingRecomputeRef = useRef<{
    buffer: ArrayBuffer;
    params: QuoteParameters;
    fileName: string;
    overrides: Record<number, OverrideRuleType>;
    promoPrices?: Record<number, number>;
  } | null>(null);

  const recomputeRef = useRef<
    (
      buffer: ArrayBuffer,
      currentParams: QuoteParameters,
      fileName: string,
      overrides: Record<number, OverrideRuleType>,
      promoPrices?: Record<number, number>
    ) => Promise<void>
  >(async () => {});

  const recompute = useCallback(
    async (
      buffer: ArrayBuffer,
      currentParams: QuoteParameters,
      fileName: string,
      overrides: Record<number, OverrideRuleType>,
      promoPrices?: Record<number, number>
    ) => {
      if (isComputingRef.current) {
        pendingRecomputeRef.current = {
          buffer,
          params: currentParams,
          fileName,
          overrides,
          promoPrices,
        };
        return;
      }
      const seqId = ++computeSeqRef.current;
      isComputingRef.current = true;
      try {
        const safeBuffer = buffer.slice(0);
        const activePromoMap = promoPrices !== undefined ? promoPrices : fastTrackPromoMap;
        const { parseEstimateOffThread } = await import('./workers/excelWorkerClient');
        const { result } = await parseEstimateOffThread(
          safeBuffer,
          currentParams,
          fileName,
          overrides,
          activePromoMap,
          { forceParams: true }
        );
        if (seqId !== computeSeqRef.current) {
          return;
        }
        setProcessedResult(result);
        if (canWrite(currentUser)) {
          try {
            await persistProcessedEstimateHistory(result, fileName, currentUser, result.versionTag || estimateVersionTag);
          } catch (error) {
            if (seqId === computeSeqRef.current) setErrorMessage(`No se pudo guardar el historial de la cotización. ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      } catch (err: unknown) {
        if (seqId !== computeSeqRef.current) return;
        console.error('Error recalculating estimate:', err);
        const msg = err instanceof Error ? err.message : String(err ?? '');
        setErrorMessage(
          msg.includes('central directory')
            ? 'El archivo seleccionado no es un libro Excel (.xlsx) válido o está dañado. Por favor asegúrate de seleccionar un archivo de cotización Excel (.xlsx) de Cisco CCW.'
            : msg || 'Error al procesar el archivo Excel. Asegúrate de subir un archivo .xlsx válido de Cisco CCW.'
        );
      } finally {
        isComputingRef.current = false;
        if (pendingRecomputeRef.current && seqId === computeSeqRef.current) {
          const next = pendingRecomputeRef.current;
          pendingRecomputeRef.current = null;
          void recomputeRef.current(
            next.buffer,
            next.params,
            next.fileName,
            next.overrides,
            next.promoPrices
          );
        }
      }
    },
    [currentUser, fastTrackPromoMap, estimateVersionTag]
  );

  const isLoadingBufferRef = useRef<boolean>(false);
  const loadSeqRef = useRef<number>(0);
  const processedResultRef = useRef(processedResult);
  const rawWorkbookBufferRef = useRef(rawWorkbookBuffer);
  const currentFileNameRef = useRef(currentFileName);
  useEffect(() => {
    processedResultRef.current = processedResult;
    rawWorkbookBufferRef.current = rawWorkbookBuffer;
    currentFileNameRef.current = currentFileName;
    recomputeRef.current = recompute;
  });

  // Recalcular en memoria al cambiar parámetros, overrides o promociones Fast Track
  useEffect(() => {
    const activeResult = processedResultRef.current;
    if (isLoadingBufferRef.current || activeResult?.preserveSavedPrices) return;
    if (activeResult && activeResult.items && activeResult.items.length > 0) {
      // Invalida cualquier recompute() asíncrono anterior para que no pise cambios más recientes
      computeSeqRef.current += 1;
      pendingRecomputeRef.current = null;
      setProcessedResult((prev) => {
        if (!prev) return prev;
        try {
          return recalculateEstimateResult(prev, params, customOverrideMap, fastTrackPromoMap);
        } catch {
          // Conserva la última cotización válida si el recálculo falla.
          return prev;
        }
      });
    } else if (rawWorkbookBufferRef.current && currentFileNameRef.current) {
      recomputeRef.current(
        rawWorkbookBufferRef.current.slice(0),
        params,
        currentFileNameRef.current,
        customOverrideMap,
        fastTrackPromoMap
      );
    }
  }, [params, customOverrideMap, fastTrackPromoMap]);

  const processFileBuffer = useCallback(
    async (buffer: ArrayBuffer, fileName: string) => {
      const currentLoadSeq = ++loadSeqRef.current;
      isLoadingBufferRef.current = true;
      recalculatedFromVersionRef.current = null;
      setActiveEstimatePrivacy(null);
      setIsProcessing(true);
      setErrorMessage(null);

      try {
        const safeBuffer = buffer.slice(0);

        // Verificación de formato off-thread: Detección proactiva de cotizaciones CCW-R en el módulo de Estimate
        const { detectCiscoFileTypeOffThread, parseEstimateOffThread } = await import(
          './workers/excelWorkerClient'
        );
        const detection = await detectCiscoFileTypeOffThread(safeBuffer);
        if (currentLoadSeq !== loadSeqRef.current) return;
        if (detection.fileType === 'ccwr_quote') {
          setMisroutedFileAlert({
            isOpen: true,
            detectedType: 'ccwr_quote',
            fileName,
            buffer: safeBuffer,
            quoteNumber: detection.quoteNumber,
            customerName: detection.customerName,
          });
          setIsProcessing(false);
          return;
        }

        const initialParseParams: QuoteParameters = {
          ...DEFAULT_PARAMS,
          exemptAccessoryArancelWithHardware: exemptArancelRef.current,
        };
        const { result: rawResult } = await parseEstimateOffThread(
          safeBuffer,
          initialParseParams,
          fileName,
          {},
          undefined,
          { skipTypeCheck: true }
        );
        if (currentLoadSeq !== loadSeqRef.current) return;

        setFastTrackPromoMap({});
        loadedCloudRevisionRef.current = null;
        setRawWorkbookBuffer(safeBuffer);
        setCurrentFileName(fileName);

        const currentMap: Record<string, OverrideRuleType> = {
          ...readLocalSkuOverrides(),
          ...skuOverridesMapRef.current,
        };

        const { resolveActiveParams, extractPartnerFromFilenameOrHeader } = await import(
          '../modules/cloud/partnerParamsService'
        );
        const partner = extractPartnerFromFilenameOrHeader(
          fileName,
          rawResult?.headerInfo?.companyName
        );
        setDetectedPartner(partner);

        const { params: resolvedParams, appliedProfile } = await resolveActiveParams(
          partner,
          rawResult?.headerInfo?.companyName
        );
        if (currentLoadSeq !== loadSeqRef.current) return;
        setActivePartnerProfile(appliedProfile);
        const activeInitialParams: QuoteParameters = {
          ...resolvedParams,
          exemptAccessoryArancelWithHardware: exemptArancelRef.current,
        };

        const rawEstId = (rawResult?.headerInfo?.estimateId || '').trim();
        let currentVerNum = 1;
        let currentVerTag = 'v1';
        let baseV0Cost = rawResult?.originalProductTotal || 0;

        if (rawEstId && rawEstId.toUpperCase() !== 'NA' && rawEstId.toUpperCase() !== 'ESTIMATE') {
          const rawV0Payload = rawResult && !rawResult.preserveSavedPrices
            ? buildRawV0EstimatePayload(
                rawResult,
                rawEstId,
                partner,
                fileName,
                baseV0Cost,
                currentUser,
                DEFAULT_PARAMS
              )
            : null;
          if (rawV0Payload) {
            rawV0SnapshotRef.current = {
              estimateId: rawEstId,
              items: rawV0Payload.items,
              totalNetCisco: baseV0Cost,
              createdAt: rawV0Payload.createdAt,
            };
          } else {
            rawV0SnapshotRef.current = null;
          }

          try {
            const { getEstimateVersionInfo, saveOriginalV0Estimate } = await import(
              '../modules/cloud/firestoreService'
            );
            const verInfo = await getEstimateVersionInfo(
              rawEstId,
              rawResult?.headerInfo?.dealId,
              fileName
            );
            if (currentLoadSeq !== loadSeqRef.current) return;
            if (!verInfo.exists && rawV0Payload) {
              saveOriginalV0Estimate(rawV0Payload, { isBackgroundAutoSave: true }).catch((e) =>
                console.warn('Background v0 auto-save warning:', e)
              );
              currentVerNum = 1;
              currentVerTag = 'v1';
            } else if (verInfo.exists) {
              currentVerNum = verInfo.activeVersion === 0 ? 1 : verInfo.nextVersionNumber;
              currentVerTag = `v${currentVerNum}`;
              if (verInfo.baselineV0Amount > 0) {
                baseV0Cost = verInfo.baselineV0Amount;
              }
              setIsRecalculated(currentVerNum > 1);
            }
          } catch (verErr) {
            console.warn('Error verificando versión de estimate:', verErr);
          }
        } else {
          rawV0SnapshotRef.current = null;
        }

        if (currentLoadSeq !== loadSeqRef.current) return;
        setEstimateVersionNumber(currentVerNum);
        setEstimateVersionTag(currentVerTag);
        setBaselineV0Amount(baseV0Cost);

        let effectiveLoadedParams: QuoteParameters = activeInitialParams;

        if (rawResult?.detectedAudit?.isRecalculated) {
          const priorInt = rawResult.detectedAudit.previousInternacionPct;
          const priorAr = rawResult.detectedAudit.previousArancelPct ?? 6.0;
          const priorMarg = rawResult.detectedAudit.previousMarginPct;
          const priorMode =
            rawResult.detectedAudit.parameterMode ||
            (rawResult.detectedAudit.hasCustomLineParams ? 'custom_lines' : 'standard');
          const priorCustomLines = rawResult.detectedAudit.lineCustomParams || {};

          const restoredParams: QuoteParameters = {
            internacionPct: priorInt,
            arancelPct: priorAr,
            margenPct: priorMarg,
            parameterMode: priorMode,
            lineCustomParams: priorCustomLines,
          };

          effectiveLoadedParams = restoredParams;
          setParams(restoredParams);
          setIsRecalculated(true);
          setDetectedAudit(rawResult.detectedAudit);
          setIsDetectedAuditModalOpen(true);
        } else {
          setIsRecalculated(currentVerNum > 1);
          setDetectedAudit(null);
          setIsDetectedAuditModalOpen(false);
          setParams(resolvedParams);
        }

        if (currentLoadSeq !== loadSeqRef.current) return;
        const matchedOverrides: Record<number, OverrideRuleType> = {};
        const restoredPromoMap: Record<number, number> = {};
        for (const it of rawResult?.items || []) {
          if (it.appliedRule) {
            matchedOverrides[it.rowIdx] = it.appliedRule;
          }
          if (it.isFastTrackPromo && Number(it.netCiscoUnit) >= 0) {
            const promoUnit =
              it.isPeriodicSubscription && Number(it.months || it.detectedDurationMonths || 1) > 1
                ? roundFinancial(Number(it.netCiscoUnit) / Math.max(1, Number(it.months || it.detectedDurationMonths || 1)))
                : Number(it.netCiscoUnit);
            restoredPromoMap[it.rowIdx] = promoUnit;
          }
        }
        Object.assign(matchedOverrides, matchItemsWithSkuOverrides(rawResult?.items, currentMap));
        setCustomOverrideMap(matchedOverrides);
        setFastTrackPromoMap(restoredPromoMap);

        const hasCustomParams =
          !rawResult?.detectedAudit?.isRecalculated &&
          (activeInitialParams.internacionPct !== DEFAULT_PARAMS.internacionPct ||
            activeInitialParams.arancelPct !== DEFAULT_PARAMS.arancelPct ||
            activeInitialParams.margenPct !== DEFAULT_PARAMS.margenPct ||
            (activeInitialParams.parameterMode === 'custom_lines' &&
              Object.keys(activeInitialParams.lineCustomParams || {}).length > 0));

        let effectiveResult = rawResult;
        if (!rawResult.preserveSavedPrices && (Object.keys(matchedOverrides).length > 0 || hasCustomParams)) {
          // Recálculo directo en memoria sobre rawResult (evita re-parsear el ArrayBuffer en el worker)
          const recomputedResult = recalculateEstimateResult(
            rawResult,
            effectiveLoadedParams,
            matchedOverrides,
            restoredPromoMap
          );
          effectiveResult = recomputedResult;
          setProcessedResult(recomputedResult);
        } else {
          setProcessedResult(rawResult);
        }
        if (canWrite(currentUser) && !effectiveResult.preserveSavedPrices) {
          try {
            await persistProcessedEstimateHistory(effectiveResult, fileName, currentUser, currentVerTag);
          } catch (error) {
            if (currentLoadSeq !== loadSeqRef.current) return;
            setErrorMessage(`No se pudo guardar el historial de la cotización. ${error instanceof Error ? error.message : String(error)}`);
          }
        }

        try {
          const { getSharedSkuRules } = await import('../modules/cloud/firestoreService');
          const sharedRes = await getSharedSkuRules();
          if (currentLoadSeq !== loadSeqRef.current) return;
          if (sharedRes.success && sharedRes.data && sharedRes.data.length > 0) {
            const unappliedShared = filterUnappliedSharedSkuRules(
              sharedRes.data,
              effectiveResult?.items,
              currentMap,
              currentUser
            );
            if (unappliedShared.length > 0) {
              setPendingSkuAuthOverridesState(unappliedShared);
              setSkuAuthAuthorName(unappliedShared[0]?.author?.fullName || 'Product Manager');
            }
          }
        } catch {
          // Ignore shared rules fetch warnings in offline mode
        }

        const auditReport = executeSafeMiningAudit({
          ...effectiveResult,
          fileName: fileName || currentFileName,
        });
        if (auditReport && auditReport.overallStatus !== 'NO_RULES') {
          setMiningAuditData(auditReport);
        } else {
          setMiningAuditData(null);
        }

        const miningInspection: MiningAlertData = inspectEstimateForMining(
          fileName || currentFileName,
          effectiveResult?.items || [],
          effectiveResult?.headerInfo?.dealId || null
        );
        if (miningInspection.shouldAlert) {
          setMiningAlertData(miningInspection);
          setIsMiningAlertModalOpen(true);
        } else {
          setMiningAlertData(null);
          setIsMiningAlertModalOpen(false);
        }

        const isMiningAccount =
          Boolean(miningInspection?.isMining) ||
          Boolean(
            auditReport && auditReport.overallStatus !== 'NO_RULES' && auditReport.matchedAccount
          );

        const matchedMiningName =
          auditReport?.matchedAccount?.groupName ||
          miningInspection?.matchedKeyword?.toUpperCase() ||
          effectiveResult?.headerInfo?.companyName ||
          'Cuenta Minera';

        if (isMiningAccount) {
          setPendingFastTrackAudit(null);
          setIsFastTrackOpportunityModalOpen(false);

          const { detectMiningFastTrackUsage } = await import(
            '../modules/mining/miningFastTrackDetector'
          );
          const ftMiningAlert = await detectMiningFastTrackUsage(
            effectiveResult.items,
            true,
            matchedMiningName
          );
          if (currentLoadSeq !== loadSeqRef.current) return;
          if (ftMiningAlert.shouldAlert) {
            setMiningFastTrackWarningData(ftMiningAlert);
            setIsMiningFastTrackWarningModalOpen(true);
          } else {
            setMiningFastTrackWarningData(null);
            setIsMiningFastTrackWarningModalOpen(false);
          }
        } else {
          setMiningFastTrackWarningData(null);
          setIsMiningFastTrackWarningModalOpen(false);

          let auditRes: FastTrackAuditResult | null = null;
          if (!effectiveResult.preserveSavedPrices) {
            const { auditEstimateWithFastTrack } = await import(
              '../modules/fasttrack/fastTrackAuditor'
            );
            auditRes = await auditEstimateWithFastTrack(effectiveResult.items);
          }
          if (currentLoadSeq !== loadSeqRef.current) return;
          if (auditRes && auditRes.hasOpportunity) {
            setPendingFastTrackAudit(auditRes);
            setIsFastTrackOpportunityModalOpen(true);
          } else {
            setPendingFastTrackAudit(null);
            setIsFastTrackOpportunityModalOpen(false);
          }
        }
      } catch (err: unknown) {
        console.error('Error processing workbook:', err);
        const msg = err instanceof Error ? err.message : String(err ?? '');
        setErrorMessage(
          msg.includes('central directory')
            ? 'El archivo seleccionado no es un libro Excel (.xlsx) válido o está dañado. Por favor asegúrate de seleccionar un archivo de cotización Excel (.xlsx) de Cisco CCW.'
            : msg || 'Error procesando archivo.'
        );
      } finally {
        if (currentLoadSeq === loadSeqRef.current) {
          isLoadingBufferRef.current = false;
          setIsProcessing(false);
        }
      }
    },
    [currentUser, currentFileName, setCustomOverrideMap, setParams]
  );

  const applyApprovedSkuOverrides = useCallback(
    async (approved: SharedSkuOverrideRecord[], persistPermanently: boolean) => {
      if (!canWrite(currentUser)) return;
      const updatedSkuMap: Record<string, OverrideRuleType> = { ...skuOverridesMap };
      approved.forEach((r) => {
        updatedSkuMap[r.sku.toUpperCase()] = normalizeOverrideRule(r.rule);
      });

      if (persistPermanently) {
        writeLocalSkuOverrides(updatedSkuMap);
      }

      setSkuOverridesMap(updatedSkuMap);
      setPendingSkuAuthOverridesState([]);

      const updatedCustomMap: Record<number, OverrideRuleType> = processedResult?.items
        ? { ...customOverrideMap, ...matchItemsWithSkuOverrides(processedResult.items, updatedSkuMap) }
        : { ...customOverrideMap };

      setCustomOverrideMap(updatedCustomMap);
      // useEffect([params, customOverrideMap, fastTrackPromoMap]) recalcula en memoria en 0ms
      if ((!processedResult || !processedResult.items?.length) && rawWorkbookBuffer && currentFileName) {
        await recompute(
          rawWorkbookBuffer.slice(0),
          params,
          currentFileName,
          updatedCustomMap,
          fastTrackPromoMap
        );
      }
    },
    [
      currentUser,
      skuOverridesMap,
      processedResult,
      rawWorkbookBuffer,
      currentFileName,
      params,
      fastTrackPromoMap,
      customOverrideMap,
      recompute,
      setSkuOverridesMap,
      setCustomOverrideMap,
    ]
  );

  const applyFastTrackPromos = useCallback(async () => {
    if (!pendingFastTrackAudit || (!processedResult?.items?.length && (!rawWorkbookBuffer || !currentFileName))) {
      setIsFastTrackOpportunityModalOpen(false);
      return;
    }

    const newPromoMap: Record<number, number> = {};
    pendingFastTrackAudit.matches.forEach((m) => {
      newPromoMap[m.rowIdx] = m.promoUnitNetPrice;
    });

    setFastTrackPromoMap(newPromoMap);
    setPendingFastTrackAudit(null);
    setIsFastTrackOpportunityModalOpen(false);

    if ((!processedResult || !processedResult.items?.length) && rawWorkbookBuffer && currentFileName) {
      await recompute(
        rawWorkbookBuffer.slice(0),
        params,
        currentFileName,
        customOverrideMap,
        newPromoMap
      );
    }
  }, [pendingFastTrackAudit, processedResult, rawWorkbookBuffer, currentFileName, params, customOverrideMap, recompute]);

  const skipFastTrackPromos = useCallback(() => {
    setPendingFastTrackAudit(null);
    setIsFastTrackOpportunityModalOpen(false);
  }, []);

  const setRowRule = useCallback(
    async (rowIdx: number, rule: OverrideRuleType, sku?: string) => {
      if (!canWrite(currentUser) || processedResult?.preserveSavedPrices) return;
      const normRule = normalizeOverrideRule(rule);
      const targetItem = processedResult?.items.find((i) => i.rowIdx === rowIdx);
      const itemSku = sku || targetItem?.partNumber;
      const cleanSku = itemSku ? itemSku.trim().toUpperCase() : undefined;

      const updatedMap: Record<number, OverrideRuleType> = {
        ...customOverrideMapRef.current,
        [rowIdx]: normRule,
      };

      if (cleanSku && processedResult?.items) {
        processedResult.items.forEach((it) => {
          if ((it.partNumber || '').trim().toUpperCase() === cleanSku) {
            updatedMap[it.rowIdx] = normRule;
          }
        });
      }

      setCustomOverrideMap(updatedMap);

      if (processedResult) {
        computeSeqRef.current += 1;
        pendingRecomputeRef.current = null;
        setProcessedResult((prev) =>
          prev ? recalculateEstimateResult(prev, params, updatedMap, fastTrackPromoMap) : prev
        );
      }

      if (cleanSku) {
        const updated: Record<string, OverrideRuleType> = {
          ...skuOverridesMapRef.current,
          [cleanSku]: normRule,
        };
        writeLocalSkuOverrides(updated);
        setSkuOverridesMap(updated);

        const prevTypeName = targetItem?.isIntangible
          ? 'Intangible'
          : targetItem?.arancelExemptedByHardware
            ? 'Accesorio (0% por HW)'
            : targetItem?.llevaArancel
              ? 'Arancel Especial'
              : 'Hardware';

        const authorInfo = {
          username: currentUser?.username || 'pm_user',
          fullName: currentUser?.full_name || 'Product Manager',
          role: String(currentUser?.role || 'pm'),
        };
        const record: SharedSkuOverrideRecord = {
          sku: cleanSku,
          rule: normRule,
          previousType: prevTypeName,
          author: authorInfo,
          updatedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        };
        import('../modules/cloud/firestoreService')
          .then(({ publishSharedSkuRules }) => publishSharedSkuRules([record], authorInfo))
          .catch(() => {});

        const desktopApi = getDesktopPyWebViewApi();
        if (desktopApi?.save_sku_override) {
          try {
            await desktopApi.save_sku_override(cleanSku, normRule);
          } catch (e) {
            console.warn('Desktop override save error:', e);
          }
        }
      }
    },
    [processedResult, currentUser, params, fastTrackPromoMap, setCustomOverrideMap, setSkuOverridesMap]
  );

  const cycleRowRule = useCallback(
    async (rowIdx: number) => {
      const currentItem = processedResult?.items.find((i) => i.rowIdx === rowIdx);
      if (!currentItem) return;
      const nextRule = computeNextCycledRule(currentItem);
      await setRowRule(rowIdx, nextRule, currentItem.partNumber);
    },
    [processedResult, setRowRule]
  );

  const loadCloudEstimateIntoStore = useCallback(async (source: CloudEstimateRecord) => {
    if (!canUserAccessEstimate(source, currentUser)) {
      setErrorMessage('🔒 No tienes permisos para abrir esta cotización restringida o confidencial local.');
      return;
    }
    const currentLoadSeq = ++loadSeqRef.current;
    isLoadingBufferRef.current = false;
    try {
      setIsProcessing(true);
      let record = source;
      const { hasCompleteEstimateDetail } = await import('../modules/cloud/estimateDetailBlocks');
      if (source.detailManifest || !hasCompleteEstimateDetail(source)) {
        const { loadEstimateVersionDetail } = await import('../modules/cloud/firestoreService');
        const tag = source.activeVersionTag ?? (source.activeVersion === 0 ? 'v0_RAW' : `v${source.activeVersion ?? 1}`);
        const loaded = await loadEstimateVersionDetail(source.id || source.estimateId, tag);
        if (currentLoadSeq !== loadSeqRef.current) return;
        if (!loaded.success || !loaded.data ||
            (source.detailManifest && loaded.data.detailGeneration !== source.detailManifest.generation)) {
          throw new Error(loaded.error ?? 'No está disponible el detalle de la revisión vigente. Actualiza el historial e inténtalo de nuevo.');
        }
        record = {
          ...source,
          currentAmount: loaded.data.totalAmount,
          financialSummary: {
            ...source.financialSummary,
            totalNetCisco: loaded.data.netCiscoTotal,
            totalCotizadoIntcomex: loaded.data.totalAmount,
          },
          items: loaded.data.items,
          itemsCount: loaded.data.itemsCount,
          customOverrideMap: loaded.data.customOverrideMap ?? {},
          fastTrackPromoMap: loaded.data.fastTrackPromoMap ?? {},
        };
      }
      recalculatedFromVersionRef.current = null;
      loadedCloudRevisionRef.current = source.id
        ? {
            operationId: typeof source.lastOperationId === 'string' ? source.lastOperationId : null,
            version: typeof source.activeVersion === 'number' ? source.activeVersion : null,
          }
        : null;
      computeSeqRef.current++;
      pendingRecomputeRef.current = null;
      rawV0SnapshotRef.current = null;
      setRawWorkbookBuffer(null);
      setDetectedAudit(null);
      setIsDetectedAuditModalOpen(false);
      setPendingFastTrackAudit(null);
      setIsFastTrackOpportunityModalOpen(false);
      setActivePartnerProfile(null);
      setDetectedPartner(record.partnerName || record.headerInfo?.companyName || '');

      if (record.financialSummary?.params) {
        setParams(record.financialSummary.params);
      } else {
        setParams(DEFAULT_PARAMS);
      }

      setCustomOverrideMap(record.customOverrideMap || {});
      setFastTrackPromoMap(record.fastTrackPromoMap || {});

      const {
        processedResult: nextResult,
        reconstructedItems,
        totalNetCisco,
        totalVenta,
        activeVersion,
        activeVersionTag,
        baselineV0Amount: baseV0,
      } = reconstructProcessedResultFromCloudRecord(record);

      setProcessedResult(nextResult);
      setCurrentFileName(nextResult.fileName || '');
      setCurrentView('quoter');
      setActiveQuoterTab('table');

      setEstimateVersionNumber(activeVersion);
      setEstimateVersionTag(activeVersionTag);
      setBaselineV0Amount(baseV0);
      setIsRecalculated(activeVersion > 1);

      const resolvedLocalOnly = Boolean(
        record.isLocalOnly ||
        record.storageScope === 'local_only' ||
        record.privacyLevel === 'local_only'
      );
      const resolvedRestricted =
        !resolvedLocalOnly &&
        Boolean(record.isRestricted || record.privacyLevel === 'restricted');
      setActiveEstimatePrivacy({
        sourceId: record.id || undefined,
        isLocalOnly: resolvedLocalOnly,
        isRestricted: resolvedRestricted,
        storageScope: resolvedLocalOnly ? 'local_only' : 'cloud',
        privacyLevel: resolvedLocalOnly
          ? 'local_only'
          : resolvedRestricted
            ? 'restricted'
            : 'public',
        allowedUsers: Array.isArray(record.allowedUsers) ? [...record.allowedUsers] : undefined,
        versionTag: activeVersionTag,
      });

      const auditReport = executeSafeMiningAudit({
        headerInfo: nextResult.headerInfo,
        items: reconstructedItems,
        originalProductTotal: totalNetCisco,
        calculatedProductTotal: totalVenta,
        fileName: record.originalFileName || '',
      });
      if (auditReport && auditReport.overallStatus !== 'NO_RULES') {
        setMiningAuditData(auditReport);
      } else {
        setMiningAuditData(null);
      }

      const miningInspection: MiningAlertData = inspectEstimateForMining(
        record.originalFileName || '',
        reconstructedItems,
        record.headerInfo?.dealId || null
      );
      if (miningInspection.shouldAlert) {
        setMiningAlertData(miningInspection);
        setIsMiningAlertModalOpen(true);
      } else {
        setMiningAlertData(null);
        setIsMiningAlertModalOpen(false);
      }

      const isMiningAccount =
        Boolean(miningInspection?.isMining) ||
        Boolean(
          auditReport && auditReport.overallStatus !== 'NO_RULES' && auditReport.matchedAccount
        );

      if (isMiningAccount) {
        const { detectMiningFastTrackUsage } = await import(
          '../modules/mining/miningFastTrackDetector'
        );
        const ftMiningAlert = await detectMiningFastTrackUsage(
          reconstructedItems,
          true,
          auditReport?.matchedAccount?.groupName || miningInspection?.matchedKeyword?.toUpperCase()
        );
        if (currentLoadSeq !== loadSeqRef.current) return;
        if (ftMiningAlert.shouldAlert) {
          setMiningFastTrackWarningData(ftMiningAlert);
          setIsMiningFastTrackWarningModalOpen(true);
        } else {
          setMiningFastTrackWarningData(null);
          setIsMiningFastTrackWarningModalOpen(false);
        }
      } else {
        setMiningFastTrackWarningData(null);
        setIsMiningFastTrackWarningModalOpen(false);
      }
    } catch (err: unknown) {
      if (currentLoadSeq !== loadSeqRef.current) return;
      console.error('Error cargando cotización desde la nube:', err);
      const msg = err instanceof Error ? err.message : String(err ?? '');
      setErrorMessage(`Error restaurando cotización: ${msg || 'Datos corruptos'}`);
    } finally {
      if (currentLoadSeq === loadSeqRef.current) {
        setIsProcessing(false);
      }
    }
  }, [currentUser, setParams, setCustomOverrideMap, setCurrentView, setActiveQuoterTab]);

  const loadDirectEstimateIntoStore = useCallback(async (estimate: ProcessedEstimateResult) => {
    recalculatedFromVersionRef.current = null;
    loadedCloudRevisionRef.current = null;
    computeSeqRef.current++;
    pendingRecomputeRef.current = null;
    rawV0SnapshotRef.current = null;
    const currentLoadSeq = ++loadSeqRef.current;
    setRawWorkbookBuffer(null);
    setParams(DEFAULT_PARAMS);
    setCustomOverrideMap({});
    setFastTrackPromoMap({});
    setDetectedAudit(null);
    setIsDetectedAuditModalOpen(false);
    setPendingFastTrackAudit(null);
    setIsFastTrackOpportunityModalOpen(false);
    setMiningAuditData(null);
    setMiningAlertData(null);
    setIsMiningAlertModalOpen(false);
    setMiningFastTrackWarningData(null);
    setIsMiningFastTrackWarningModalOpen(false);
    setActivePartnerProfile(null);
    setErrorMessage(null);
    setEstimateVersionNumber(1);
    setEstimateVersionTag('v1');
    setBaselineV0Amount(0);
    setActiveEstimatePrivacy(null);
    setProcessedResult(estimate);
    const resolvedFileName = estimate.fileName || `Cisco_API_${estimate.headerInfo?.estimateId || 'Estimate'}.xlsx`;
    setCurrentFileName(resolvedFileName);
    setDetectedPartner(estimate.headerInfo?.companyName || estimate.headerInfo?.customerName || '');
    setCurrentView('quoter');
    setActiveQuoterTab('table');
    setIsRecalculated(false);

    // Ejecutar auditoría Minera ($150k+, IoT/SNT) y Fast Track igual que en carga Excel / Cloud
    try {
      const items = estimate.items || [];
      const auditReport = executeSafeMiningAudit({
        ...estimate,
        fileName: resolvedFileName,
      });
      if (auditReport && auditReport.overallStatus !== 'NO_RULES') {
        setMiningAuditData(auditReport);
      }
      const miningInspection: MiningAlertData = inspectEstimateForMining(
        resolvedFileName,
        items,
        estimate.headerInfo?.dealId || null
      );
      if (miningInspection.shouldAlert) {
        setMiningAlertData(miningInspection);
        setIsMiningAlertModalOpen(true);
      }

      const isMiningAccount =
        Boolean(miningInspection?.isMining) ||
        Boolean(auditReport && auditReport.overallStatus !== 'NO_RULES' && auditReport.matchedAccount);

      if (isMiningAccount) {
        const matchedMiningName =
          auditReport?.matchedAccount?.groupName ||
          miningInspection?.matchedKeyword?.toUpperCase() ||
          estimate.headerInfo?.companyName ||
          'Cuenta Minera';
        const { detectMiningFastTrackUsage } = await import('../modules/mining/miningFastTrackDetector');
        const ftMiningAlert = await detectMiningFastTrackUsage(items, true, matchedMiningName);
        if (currentLoadSeq !== loadSeqRef.current) return;
        if (ftMiningAlert.shouldAlert) {
          setMiningFastTrackWarningData(ftMiningAlert);
          setIsMiningFastTrackWarningModalOpen(true);
        }
      } else if (!estimate.preserveSavedPrices && items.length > 0) {
        const { auditEstimateWithFastTrack } = await import('../modules/fasttrack/fastTrackAuditor');
        const auditRes = await auditEstimateWithFastTrack(items);
        if (currentLoadSeq !== loadSeqRef.current) return;
        if (auditRes && auditRes.hasOpportunity) {
          setPendingFastTrackAudit(auditRes);
          setIsFastTrackOpportunityModalOpen(true);
        }
      }
    } catch {}
  }, [setParams, setCustomOverrideMap, setCurrentView, setActiveQuoterTab]);

  const saveCurrentEstimateToCloud = useCallback(
    async (options?: SaveEstimateCloudOptions) => {
      if (!canWrite(currentUser)) {
        return { success: false, error: 'Tu perfil tiene permisos de Solo Lectura (Viewer).' };
      }
      if (!processedResult) {
        return { success: false, error: 'No hay ninguna cotización activa para guardar.' };
      }
      if (processedResult.preserveSavedPrices) {
        return { success: false, error: 'La versión guardada se puede exportar. Para guardar cambios, primero crea un recálculo nuevo.' };
      }

      // netCiscoUnit y costoTotalUnitario en EstimateLineItem YA contemplan la duración contractual (safeMonths);
      // volver a multiplicar por months subestimaba ganancia a $0 en licencias periódicas Meraki.
      const totalNetCisco =
        processedResult.originalProductTotal ||
        processedResult.items.reduce(
          (sum, i) =>
            sum + (i.isInfoRow ? 0 : (i.netCiscoUnit || 0) * (i.qty ?? 0)),
          0
        );
      const totalVenta =
        processedResult.finalTotalPrice || processedResult.calculatedProductTotal || 0;
      const totalCosto = processedResult.items.reduce(
        (sum, i) =>
          sum + (i.isInfoRow ? 0 : (i.costoTotalUnitario || 0) * (i.qty ?? 0)),
        0
      );
      const profit = Math.max(0, totalVenta - (totalCosto > 0 ? totalCosto : totalNetCisco));

      const { resolvedPartner, resolvedClient } = resolveFallbackPartnerAndClient(
        processedResult,
        detectedPartner,
        currentFileName,
        options?.partnerName,
        options?.clientFinalName
      );

      const resolvedFileName = (
        options?.originalFileName ||
        currentFileName ||
        `${processedResult.headerInfo.estimateId || 'Estimate'}.xlsx`
      ).trim();

      const hasExplicitPrivacy =
        options?.isLocalOnly !== undefined ||
        options?.isRestricted !== undefined ||
        options?.storageScope !== undefined ||
        options?.privacyLevel !== undefined;

      const isLocalOnly = Boolean(
        hasExplicitPrivacy
          ? options?.isLocalOnly ||
            options?.storageScope === 'local_only' ||
            options?.privacyLevel === 'local_only'
          : activeEstimatePrivacy?.isLocalOnly ||
            activeEstimatePrivacy?.storageScope === 'local_only' ||
            activeEstimatePrivacy?.privacyLevel === 'local_only'
      );
      const isRestricted =
        !isLocalOnly &&
        Boolean(
          hasExplicitPrivacy
            ? options?.isRestricted || options?.privacyLevel === 'restricted'
            : activeEstimatePrivacy?.isRestricted || activeEstimatePrivacy?.privacyLevel === 'restricted'
        );
      const resolvedAllowedUsers =
        options?.allowedUsers !== undefined
          ? options.allowedUsers
          : activeEstimatePrivacy?.allowedUsers;

      const recalculatedFromVersion = recalculatedFromVersionRef.current;
      let resolvedVersionNum = options?.versionNumber;
      const { getEstimateVersionInfo, saveEstimateToCloud } = await import(
        '../modules/cloud/firestoreService'
      );
      if (recalculatedFromVersion !== null) {
        const versionInfo = await getEstimateVersionInfo(
          processedResult.headerInfo.estimateId, processedResult.headerInfo.dealId, resolvedFileName
        );
        resolvedVersionNum = Math.max(recalculatedFromVersion + 1, estimateVersionNumber, versionInfo.nextVersionNumber);
      }
      const resolvedVersionTag =
        (recalculatedFromVersion === null ? options?.versionTag : undefined) ||
        (resolvedVersionNum !== undefined
          ? resolvedVersionNum === 0
            ? 'v0_RAW'
            : `v${resolvedVersionNum}`
          : undefined);
      const resolvedBaseline = baselineV0Amount > 0 ? baselineV0Amount : totalNetCisco;

      const effectiveRates = resolveEffectiveQuoteRates(params, processedResult.items);

      const cloudPayload: Omit<CloudEstimateRecord, 'id'> = {
        dealId: processedResult.headerInfo.dealId || 'NA',
        estimateId: processedResult.headerInfo.estimateId || 'NA',
        partnerName: resolvedPartner,
        clientFinalName: resolvedClient,
        modelName: options?.modelName || undefined,
        originalFileName: resolvedFileName,
        createdAt: new Date().toISOString(),
        isRestricted,
        isLocalOnly,
        storageScope: isLocalOnly ? 'local_only' : 'cloud',
        privacyLevel: isLocalOnly ? 'local_only' : isRestricted ? 'restricted' : 'public',
        ...(Array.isArray(resolvedAllowedUsers) && resolvedAllowedUsers.length > 0
          ? { allowedUsers: resolvedAllowedUsers }
          : {}),
        activeVersion: resolvedVersionNum,
        activeVersionTag: resolvedVersionTag,
        baselineV0Amount: resolvedBaseline,
        currentAmount: totalVenta,
        creator: {
          username: currentUser?.username || 'anonymous',
          fullName: formatShortUserFirstName(currentUser?.full_name || 'Mauricio'),
          role: currentUser?.role || 'pm',
          email: currentUser?.email || '',
        },
        financialSummary: {
          totalNetCisco,
          totalCotizadoIntcomex: totalVenta,
          gananciaIntcomexUsd: profit,
          margenPct: effectiveRates.marginPct,
          currency: 'USD',
          params: {
            ...params,
            internacionPct:
              params.parameterMode === 'custom_lines'
                ? params.internacionPct
                : effectiveRates.internacionPct,
            margenPct:
              params.parameterMode === 'custom_lines'
                ? params.margenPct
                : effectiveRates.marginPct,
            arancelPct:
              params.parameterMode === 'custom_lines'
                ? params.arancelPct
                : effectiveRates.arancelPct,
          },
        },
        headerInfo: {
          ...processedResult.headerInfo,
          companyName: resolvedPartner,
          customerName: resolvedClient,
        },
        itemsCount: processedResult.items.length,
        customOverrideMap,
        fastTrackPromoMap,
        items: processedResult.items.map((it) => ({
          rowIdx: it.rowIdx,
          lineNumber: it.lineNumber || '',
          partNumber: it.partNumber || '',
          description: it.description || '',
          qty: it.isInfoRow ? 0 : (it.qty ?? 0),
          unitListPrice: it.unitListPrice || 0,
          netCiscoUnit: it.netCiscoUnit || 0,
          discPct: it.discPct || 0,
          originalLeadTimeDays: it.originalLeadTimeDays ?? '',
          transformedLeadTime: it.transformedLeadTime || '',
          overrideType:
            customOverrideMap[it.rowIdx] ||
            (it.isIntangible
              ? 'intangible'
              : it.arancelExemptedByHardware
                ? 'accesorio'
                : it.llevaArancel
                  ? 'arancel'
                  : 'equipo'),
          isIntangible: Boolean(it.isIntangible),
          llevaArancel: Boolean(it.llevaArancel),
          isInfoRow: Boolean(it.isInfoRow),
          months: it.months,
          detectedDurationMonths: it.detectedDurationMonths,
          isPeriodicSubscription: it.isPeriodicSubscription,
          realUnitCost: it.realUnitCost,
          serviceDurationMonths: it.serviceDurationMonths || '',
          costoInternacion: it.costoInternacion || 0,
          costoArancel: it.costoArancel || 0,
          costoTotalUnitario: it.costoTotalUnitario || 0,
          precioVentaUnitario: it.precioVentaUnitario || 0,
          precioVentaExtendido: it.precioVentaExtendido || 0,
          isFastTrackPromo: Boolean(it.isFastTrackPromo),
          originalNetCiscoUnit: it.originalNetCiscoUnit || it.netCiscoUnit || 0,
          fastTrackDiscountPct: it.fastTrackDiscountPct || 0,
          fastTrackSavings: it.fastTrackSavings || 0,
        })),
      };

      const matchingRawV0 =
        rawV0SnapshotRef.current &&
        cloudPayload.estimateId &&
        cloudPayload.estimateId !== 'NA' &&
        rawV0SnapshotRef.current.estimateId.trim().toUpperCase() ===
          cloudPayload.estimateId.trim().toUpperCase()
          ? {
              items: rawV0SnapshotRef.current.items,
              totalNetCisco: rawV0SnapshotRef.current.totalNetCisco,
              createdAt: rawV0SnapshotRef.current.createdAt,
            }
          : undefined;

      const res = await saveEstimateToCloud(cloudPayload, {
        isLocalOnly,
        storageScope: isLocalOnly ? 'local_only' : 'cloud',
        autoIncrementIfExisting: recalculatedFromVersion === null ? options?.autoIncrementIfExisting : true,
        preservePreviousVersions: recalculatedFromVersion !== null,
        expectedCloudRevision: loadedCloudRevisionRef.current ?? undefined,
        note: options?.note,
        rawV0Snapshot: matchingRawV0,
      });

      if (res.success) {
        if (res.syncStatus === 'SYNCED') {
          loadedCloudRevisionRef.current = {
            operationId: res.operationId ?? null,
            version: res.versionNumber ?? null,
          };
        }
        if (res.versionNumber !== undefined) {
          setEstimateVersionNumber(res.versionNumber);
        }
        if (res.versionTag) {
          setEstimateVersionTag(res.versionTag);
        }
        setBaselineV0Amount(resolvedBaseline);
        setActiveEstimatePrivacy({
          sourceId: res.id || activeEstimatePrivacy?.sourceId,
          isLocalOnly,
          isRestricted,
          storageScope: isLocalOnly ? 'local_only' : 'cloud',
          privacyLevel: isLocalOnly ? 'local_only' : isRestricted ? 'restricted' : 'public',
          allowedUsers: Array.isArray(resolvedAllowedUsers) ? [...resolvedAllowedUsers] : undefined,
          versionTag: res.versionTag || activeEstimatePrivacy?.versionTag,
        });
      }
      return res;
    },
    [
      processedResult,
      detectedPartner,
      currentFileName,
      currentUser,
      params,
      customOverrideMap,
      fastTrackPromoMap,
      estimateVersionNumber,
      baselineV0Amount,
      activeEstimatePrivacy,
    ]
  );

  const recalculateSavedEstimate = useCallback(() => {
    if (!processedResult?.preserveSavedPrices) return;
    try {
      const next = recalculateEstimateResult(processedResult, params, customOverrideMap, fastTrackPromoMap);
      const nextVersion = estimateVersionNumber + 1;
      recalculatedFromVersionRef.current = estimateVersionNumber;
      setProcessedResult(next);
      setEstimateVersionNumber(nextVersion);
      setEstimateVersionTag(`v${nextVersion}`);
      setIsRecalculated(true);
      setIsDetectedAuditModalOpen(false);
      setErrorMessage(null);
      if (canWrite(currentUser)) {
        const loadSequence = loadSeqRef.current;
        void persistProcessedEstimateHistory(next, currentFileName || next.fileName, currentUser, `v${nextVersion}`).catch((error) => {
          if (loadSequence === loadSeqRef.current) setErrorMessage(`No se pudo guardar el historial de la cotización. ${error instanceof Error ? error.message : String(error)}`);
        });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo recalcular la versión.');
    }
  }, [processedResult, params, customOverrideMap, fastTrackPromoMap, estimateVersionNumber, currentFileName, currentUser]);

  const loadPriorAuditMargins = useCallback(async () => {
    if (!detectedAudit) return;
    if (processedResult?.preserveSavedPrices) {
      setIsDetectedAuditModalOpen(false);
      return;
    }
    const normalizePct = (val: number) => Math.round(val * 100) / 100;
    const priorInt = normalizePct(detectedAudit.previousInternacionPct);
    const priorMarg = normalizePct(detectedAudit.previousMarginPct);
    const rawAr = detectedAudit.previousArancelPct !== undefined ? detectedAudit.previousArancelPct : 6.0;
    const priorAr = normalizePct(rawAr);

    const hasCustom = Boolean(detectedAudit.hasCustomLineParams && detectedAudit.lineCustomParams);
    const mode = detectedAudit.parameterMode || (hasCustom ? 'custom_lines' : 'standard');

    const newParams: QuoteParameters = {
      ...params,
      parameterMode: mode,
      lineCustomParams: detectedAudit.lineCustomParams || {},
      internacionPct: priorInt,
      arancelPct: priorAr,
      margenPct: priorMarg,
    };
    setParams(newParams);
    setIsDetectedAuditModalOpen(false);

    if ((!processedResult || !processedResult.items?.length) && rawWorkbookBuffer) {
      await recompute(rawWorkbookBuffer, newParams, currentFileName, customOverrideMap, fastTrackPromoMap);
    }
  }, [detectedAudit, processedResult, params, rawWorkbookBuffer, currentFileName, customOverrideMap, fastTrackPromoMap, recompute, setParams]);

  const dismissDetectedAuditModal = useCallback(() => {
    setIsDetectedAuditModalOpen(false);
  }, []);

  const restoreOriginalUneditedEstimate = useCallback(async () => {
    if (processedResult?.preserveSavedPrices) {
      setIsDetectedAuditModalOpen(false);
      return;
    }
    const cleanParams: QuoteParameters = {
      ...DEFAULT_PARAMS,
      parameterMode: "standard",
      lineCustomParams: {},
    };
    setParams(cleanParams);
    setCustomOverrideMap({});
    setFastTrackPromoMap({});
    setIsRecalculated(false);
    setIsDetectedAuditModalOpen(false);

    if ((!processedResult || !processedResult.items?.length) && rawWorkbookBuffer) {
      await recompute(rawWorkbookBuffer, cleanParams, currentFileName, {}, {});
    }
  }, [processedResult, rawWorkbookBuffer, currentFileName, recompute, setParams, setCustomOverrideMap]);

  const setParameterMode = useCallback((mode: PricingParameterMode) => {
    setParams((prev) => ({
      ...prev,
      parameterMode: mode,
    }));
  }, [setParams]);

  const setLineCustomParam = useCallback(
    (motherLine: string, field: "internacionPct" | "arancelPct" | "margenPct", value: number) => {
      setParams((prev) => ({
        ...prev,
        parameterMode: "custom_lines",
        lineCustomParams: {
          ...(prev.lineCustomParams || {}),
          [motherLine]: {
            ...(prev.lineCustomParams?.[motherLine] || {}),
            [field]: value,
          },
        },
      }));
    },
    [setParams]
  );

  const resetLineCustomParams = useCallback((motherLine?: string) => {
    setParams((prev) => {
      if (motherLine) {
        const nextMap = { ...(prev.lineCustomParams || {}) };
        delete nextMap[motherLine];
        return {
          ...prev,
          lineCustomParams: nextMap,
        };
      }
      return {
        ...prev,
        parameterMode: "standard",
        lineCustomParams: {},
      };
    });
  }, [setParams]);

  const setBatchLineCustomParams = useCallback((map: LineParametersMap) => {
    setParams((prev) => ({
      ...prev,
      parameterMode: "custom_lines",
      lineCustomParams: { ...map },
    }));
  }, [setParams]);

  const clearEstimate = useCallback(() => {
    loadSeqRef.current += 1;
    recalculatedFromVersionRef.current = null;
    loadedCloudRevisionRef.current = null;
    computeSeqRef.current += 1;
    pendingRecomputeRef.current = null;
    isLoadingBufferRef.current = false;
    setIsProcessing(false);
    rawV0SnapshotRef.current = null;
    setRawWorkbookBuffer(null);
    setCurrentFileName('');
    setProcessedResult(null);
    setCustomOverrideMap({});
    setFastTrackPromoMap({});
    setPendingFastTrackAudit(null);
    setIsFastTrackOpportunityModalOpen(false);
    setIsRecalculated(false);
    setDetectedAudit(null);
    setIsDetectedAuditModalOpen(false);
    setEstimateVersionNumber(1);
    setEstimateVersionTag('v1');
    setBaselineV0Amount(0);
    setActiveEstimatePrivacy(null);
    setMiningAuditData(null);
    setIsMiningAuditModalOpen(false);
    setMiningAlertData(null);
    setIsMiningAlertModalOpen(false);
    setMiningFastTrackWarningData(null);
    setIsMiningFastTrackWarningModalOpen(false);
    setMisroutedFileAlert(null);
    setPendingCcwrFile(null);
    setPendingSkuAuthOverridesState([]);
    setSkuAuthAuthorName('');
    setErrorMessage(null);
    setParams(DEFAULT_PARAMS);
    setDetectedPartner('');
    setActivePartnerProfile(null);
  }, [setCustomOverrideMap, setParams]);

  const clearClientSessionArtifacts = useCallback(async (wipeLocalDevice = false) => {
    if (setStorageActor()) resetEstimateMirrorForAccountChange();
    import('../modules/configuriator/aiProviderManager')
      .then((m) => m.clearSessionAiKeys())
      .catch(() => {});
    import('../utils/downloadHelper')
      .then((m) => {
        if (typeof m.revokeAllPendingDownloadUrls === 'function') {
          m.revokeAllPendingDownloadUrls();
        }
      })
      .catch(() => {});
    try {
      sessionStorage.removeItem('cisco_api_session_secret_v1');
      sessionStorage.removeItem('cisco_fedex_track_session_secrets_v1');
      sessionStorage.removeItem('fedex_secret_key');
      sessionStorage.removeItem('fedex_api_key');
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        const lowerKey = key ? key.toLowerCase() : '';
        if (
          key &&
          (key.startsWith('cisco_psirt_') ||
            lowerKey.includes('fedex_secret') ||
            lowerKey.includes('fedex_api_secret') ||
            (wipeLocalDevice &&
              (key.startsWith('cisco_') ||
                key.startsWith('idb_fallback_') ||
                lowerKey.includes('fedex'))))
        ) {
          sessionStorage.removeItem(key);
        }
      }
    } catch {}
    try {
      localStorage.removeItem('cisco_auth_last_activity_ts');
      localStorage.removeItem('cisco_fedex_track_client_vault_v1');
      localStorage.removeItem('cisco_fedex_live_cache_v1');
      localStorage.removeItem('cisco_automated_eox_v5_cache_v1');
      localStorage.removeItem('fedex_secret_key');
      localStorage.removeItem('fedex_api_key');
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key) continue;
        const lowerKey = key.toLowerCase();
        if (
          key.startsWith('cisco_fedex_track_client_vault_v1::') ||
          lowerKey.includes('fedex_secret') ||
          lowerKey.includes('fedex_api_secret')
        ) {
          localStorage.removeItem(key);
          continue;
        }
        if (
          wipeLocalDevice &&
          (key.startsWith('cisco_') ||
            key.startsWith('idb_fallback_') ||
            key.includes('estimate_versions_vault') ||
            lowerKey.includes('fedex'))
        ) {
          localStorage.removeItem(key);
        }
      }
    } catch {}
    if (wipeLocalDevice) {
      try {
        resetPlatformConfigMemoryCache();
      } catch {}
      await import('../modules/security/offlineDeviceAuth')
        .then((m) => m.clearAllOfflineDeviceVerifiers())
        .catch(() => {});
      await import('../core/serviceWorkerManager')
        .then((m) => m.purgeServiceWorkerCaches())
        .catch(() => {});
      // ANCI / Ley N° 21.719: purga de cachés en memoria y cierre de handles antes de borrar IndexedDB y OPFS SQLite
      await import('./storage/sqliteStorageEngine')
        .then((m) => m.resetSqliteStorageRuntimeState?.())
        .catch(() => {});
      await import('./storage/indexedDbStorage')
        .then((m) => m.resetIndexedDbStorageRuntimeState?.())
        .catch(() => {});
      await import('../modules/storage/indexedDbCollectionStore')
        .then(async (m) => {
          m.resetIndexedDbCollectionMemoryCache?.();
          await m.closeCollectionsDb?.();
        })
        .catch(() => {});
      if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
        const dbNames = ['CiscoAutomatedDB', 'CiscoAppCollectionsDB', 'CiscoSqliteFallbackDB'];
        await Promise.allSettled(
          dbNames.map(
            (name) =>
              new Promise<void>((resolve) => {
                try {
                  const req = indexedDB.deleteDatabase(name);
                  req.onsuccess = () => resolve();
                  req.onerror = () => resolve();
                  req.onblocked = () => resolve();
                  setTimeout(resolve, 1500);
                } catch {
                  resolve();
                }
              })
          )
        );
      }
      try {
        const storageObj = typeof navigator !== 'undefined' ? (navigator as any).storage : null;
        if (storageObj && typeof storageObj.getDirectory === 'function') {
          const rootDir = await storageObj.getDirectory();
          for (const fname of ['cisco_automated.sqlite', 'cisco_automated_incremental.wal.ndjson']) {
            await rootDir.removeEntry(fname).catch(() => {});
          }
        }
      } catch {}
    }
    clearEstimate();
  }, [clearEstimate]);

  useEffect(() => {
    clearClientSessionArtifactsRef.current = clearClientSessionArtifacts;
  }, [clearClientSessionArtifacts]);

  const logout = useCallback(async (options?: { wipeLocalDevice?: boolean; revokeAllSessions?: boolean }) => {
    const wipeLocalDevice = Boolean(options?.wipeLocalDevice);
    const revokeAllSessions = Boolean(options?.revokeAllSessions);
    const desktopApi = getDesktopPyWebViewApi();

    // 1. Cerrar sesión Edge primero (evita abortar POST /api/session-auth en móvil/web al recargar)
    if (revokeAllSessions) {
      const { revokeAllEdgeSessions } = await import('../modules/security/edgeSessionService');
      const revRes = await revokeAllEdgeSessions().catch(() => ({ success: false, error: 'Error de red' }));
      if (!revRes.success) {
        console.warn('[Auth] No se pudo confirmar la revocación global de sesiones:', revRes.error);
      }
    } else {
      await logoutEdgeSession().catch(() => {});
    }

    // 2. Limpiar artefactos sensibles en memoria, storage y caché SW (y verificador offline si es equipo perdido/compartido)
    await clearClientSessionArtifacts(wipeLocalDevice);

    // 3. Desktop: comprobar actualización antes de cerrar puente nativo PyWebView (mantiene autorización de updater)
    if (!wipeLocalDevice && (typeof navigator === 'undefined' || navigator.onLine)) {
      await checkAndApplyUpdateOnLogout().catch(() => {});
    }
    if (desktopApi?.logout_user) {
      try {
        await desktopApi.logout_user();
      } catch (e) {
        console.warn(e);
      }
    }
    setCurrentUser(null);
    setCurrentView('dashboard');
  }, [clearClientSessionArtifacts, setCurrentUser, setCurrentView]);

  const value = useMemo<CiscoAutomatedState>(
    () => ({
      currentUser,
      currentView,
      params,
      detectedPartner,
      setDetectedPartner,
      activePartnerProfile,
      setActivePartnerProfile,
      rawWorkbookBuffer,
      currentFileName,
      processedResult,
      customOverrideMap,
      skuOverridesMap,
      isSharedSkuManagerOpen,
      setIsSharedSkuManagerOpen,
      pendingSkuAuthOverrides,
      skuAuthAuthorName,
      setPendingSkuAuthOverrides,
      applyApprovedSkuOverrides,
      setSkuOverridesMap,
      fastTrackPromoMap,
      pendingFastTrackAudit,
      isFastTrackOpportunityModalOpen,
      isFastTrackAdminModalOpen,
      isRecalculated,
      setIsRecalculated,
      detectedAudit,
      setDetectedAudit,
      isDetectedAuditModalOpen,
      setIsDetectedAuditModalOpen,
      loadPriorAuditMargins,
      dismissDetectedAuditModal,
      restoreOriginalUneditedEstimate,
      recalculateSavedEstimate,
      parameterMode: params.parameterMode || "standard",
      setParameterMode,
      lineCustomParams: params.lineCustomParams || {},
      setLineCustomParam,
      resetLineCustomParams,
      setBatchLineCustomParams,
      miningAuditData,
      setMiningAuditData,
      isMiningAuditModalOpen,
      setIsMiningAuditModalOpen,
      miningAlertData,
      setMiningAlertData,
      isMiningAlertModalOpen,
      setIsMiningAlertModalOpen,
      miningFastTrackWarningData,
      setMiningFastTrackWarningData,
      isMiningFastTrackWarningModalOpen,
      setIsMiningFastTrackWarningModalOpen,
      estimateVersionNumber,
      setEstimateVersionNumber,
      estimateVersionTag,
      baselineV0Amount,
      activeEstimatePrivacy,
      misroutedFileAlert,
      setMisroutedFileAlert,
      pendingCcwrFile,
      setPendingCcwrFile,
      isProcessing,
      errorMessage,
      activeQuoterTab,
      isSidebarOpen,
      setCurrentUser,
      setCurrentView,
      setParams,
      setExemptAccessoryArancelWithHardware,
      setActiveQuoterTab,
      setIsSidebarOpen,
      setErrorMessage,
      setIsFastTrackAdminModalOpen,
      setIsFastTrackOpportunityModalOpen,
      applyFastTrackPromos,
      skipFastTrackPromos,
      processFileBuffer,
      cycleRowRule,
      setRowRule,
      clearEstimate,
      loadDirectEstimateIntoStore,
      loadCloudEstimateIntoStore,
      saveCurrentEstimateToCloud,
      logout,
      isClientMode,
      setIsClientMode,
      toggleClientMode,
    }),
    [
      currentUser,
      currentView,
      params,
      detectedPartner,
      activePartnerProfile,
      rawWorkbookBuffer,
      currentFileName,
      processedResult,
      customOverrideMap,
      skuOverridesMap,
      isSharedSkuManagerOpen,
      pendingSkuAuthOverrides,
      skuAuthAuthorName,
      setPendingSkuAuthOverrides,
      applyApprovedSkuOverrides,
      fastTrackPromoMap,
      pendingFastTrackAudit,
      isFastTrackOpportunityModalOpen,
      isFastTrackAdminModalOpen,
      isRecalculated,
      detectedAudit,
      isDetectedAuditModalOpen,
      loadPriorAuditMargins,
      restoreOriginalUneditedEstimate,
      recalculateSavedEstimate,
      dismissDetectedAuditModal,
      miningAuditData,
      setMiningAuditData,
      isMiningAuditModalOpen,
      setIsMiningAuditModalOpen,
      miningAlertData,
      setMiningAlertData,
      isMiningAlertModalOpen,
      setIsMiningAlertModalOpen,
      miningFastTrackWarningData,
      isMiningFastTrackWarningModalOpen,
      estimateVersionNumber,
      estimateVersionTag,
      baselineV0Amount,
      activeEstimatePrivacy,
      misroutedFileAlert,
      setMisroutedFileAlert,
      pendingCcwrFile,
      setPendingCcwrFile,
      isProcessing,
      errorMessage,
      activeQuoterTab,
      isSidebarOpen,
      processFileBuffer,
      applyFastTrackPromos,
      skipFastTrackPromos,
      cycleRowRule,
      setRowRule,
      clearEstimate,
      loadDirectEstimateIntoStore,
      loadCloudEstimateIntoStore,
      saveCurrentEstimateToCloud,
      logout,
      setParameterMode,
      setLineCustomParam,
      resetLineCustomParams,
      setBatchLineCustomParams,
      setCurrentUser,
      setCurrentView,
      setParams,
      setExemptAccessoryArancelWithHardware,
      setActiveQuoterTab,
      setSkuOverridesMap,
      isClientMode,
      setIsClientMode,
      toggleClientMode,
    ]
  );

  useLayoutEffect(() => {
    useQuoterActiveStore.getState().syncQuoterSnapshot({
      isClientMode,
      isProcessing,
      currentUser,
      activeTotals: {
        estimateId: processedResult?.headerInfo?.estimateId || '',
        dealId: processedResult?.headerInfo?.dealId || '',
        itemsCount: processedResult?.items?.length || 0,
        originalProductTotal: processedResult?.originalProductTotal || 0,
        finalTotalPrice: processedResult?.finalTotalPrice || 0,
        preserveSavedPrices: Boolean(processedResult?.preserveSavedPrices),
      },
    });
  }, [isClientMode, isProcessing, processedResult, currentUser]);

  return <CiscoAutomatedContext.Provider value={value}>{children}</CiscoAutomatedContext.Provider>;
};

export const useCiscoAutomatedStore = (): CiscoAutomatedState => {
  const context = useContext(CiscoAutomatedContext);
  if (!context) {
    throw new Error('useCiscoAutomatedStore must be used within a CiscoAutomatedProvider');
  }
  return context;
};
