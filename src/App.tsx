// ============================================================================
// CISCO AUTOMATED v2.1 - MAIN APPLICATION ENTRYPOINT
// ============================================================================

import React, { Activity as ReactActivity, useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import {
  CiscoAutomatedProvider,
  useCiscoAutomatedStore,
} from './core/store';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import type { OverrideRuleType } from './core/types';
import type { QuickCalculatorPrefillItem } from './components/QuickCalculator';
import { appendWebAuditLog } from './core/webAuditLog';
import { isPureLicensingQuote } from './core/exportUtils';
import { getMotherLineKey } from './core/calculations';
import { openDesktopFileDialog } from './core/desktopBridge';
import { AutoUpdateBanner } from './components/AutoUpdateBanner';
import { BoLineItem, resolveWarehouseForLines } from './modules/bo/boTypes';
import { useDealReminderAlerts } from './modules/bo/useDealReminderAlerts';
import { AmbientMeshGlow } from './components/AmbientMeshGlow';
import { applyTheme, getSavedThemeId } from './core/themeEngine';
import { useSessionInactivity } from './modules/security/useSessionInactivity';
import { getFormattedAppVersion } from './core/appVersion';
import { MobileBottomNav, MobileStickyBar } from './components/mobile';
import { useUiCommandStore } from './core/stores/uiCommandStore';
import {
  useOfflineMode,
  setManualOfflineMode,
  OFFLINE_QUEUE_UPDATED_EVENT,
  OFFLINE_SYNC_COMPLETED_EVENT,
} from './core/storage/offlineModeManager';
import { getOfflineQueueSummary } from './core/storage/offlineSyncQueue';
import { canWrite, isAdminRole } from './utils/accessControl';
import type { SystemHealthAlertSummary } from './modules/health/healthService';

const Sidebar = lazy(() =>
  import('./components/Sidebar').then((m) => ({ default: m.Sidebar }))
);
const Navbar = lazy(() =>
  import('./components/Navbar').then((m) => ({ default: m.Navbar }))
);
const SummaryCards = lazy(() =>
  import('./components/SummaryCards').then((m) => ({ default: m.SummaryCards }))
);
const PartnerCreditAndGroupBanner = lazy(() =>
  import('./components/PartnerCreditAndGroupBanner').then((m) => ({
    default: m.PartnerCreditAndGroupBanner,
  }))
);
const ParameterSidebar = lazy(() =>
  import('./components/ParameterSidebar').then((m) => ({ default: m.ParameterSidebar }))
);
const InteractiveTable = lazy(() =>
  import('./components/InteractiveTable').then((m) => ({ default: m.InteractiveTable }))
);
const ExcelSheetPreview = lazy(() =>
  import('./components/ExcelSheetPreview').then((m) => ({ default: m.ExcelSheetPreview }))
);

// Vistas y modales secundarios cargados bajo demanda (Code-Splitting para Web CDN)
const QuickCalculator = lazy(() =>
  import('./components/QuickCalculator').then((m) => ({ default: m.QuickCalculator }))
);
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const UploadView = lazy(() =>
  import('./components/UploadView').then((m) => ({ default: m.UploadView }))
);
const EstimatesHistoryView = lazy(() =>
  import('./components/EstimatesHistoryView').then((m) => ({ default: m.EstimatesHistoryView }))
);
const UserManagementView = lazy(() =>
  import('./components/UserManagementView').then((m) => ({ default: m.UserManagementView }))
);
const AuditLogsView = lazy(() =>
  import('./components/AuditLogsView').then((m) => ({ default: m.AuditLogsView }))
);
const AdminSecurityMasterPanel = lazy(() =>
  import('./components/AdminSecurityMasterPanel').then((m) => ({ default: m.AdminSecurityMasterPanel }))
);
const ArchitectureTopologyView = lazy(() =>
  import('./components/ArchitectureTopologyView').then((m) => ({ default: m.ArchitectureTopologyView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const DsvView = lazy(() =>
  import('./modules/dsv/DsvView').then((m) => ({ default: m.DsvView }))
);
const PipelineView = lazy(() =>
  import('./modules/pipeline/PipelineView').then((m) => ({ default: m.PipelineView }))
);
const ForecastView = lazy(() =>
  import('./modules/forecast/ForecastView').then((m) => ({ default: m.ForecastView }))
);
const CcwrQuoteView = lazy(() =>
  import('./modules/ccwrQuote/CcwrQuoteView').then((m) => ({ default: m.CcwrQuoteView }))
);
const ConfiguriatorView = lazy(() =>
  import('./modules/configuriator/ConfiguriatorView').then((m) => ({ default: m.ConfiguriatorView }))
);
const FeedbackView = lazy(() =>
  import('./modules/feedback/FeedbackView').then((m) => ({ default: m.FeedbackView }))
);
const HealthDashboardView = lazy(() =>
  import('./modules/health/HealthDashboardView').then((m) => ({ default: m.HealthDashboardView }))
);
const DemandIntelligenceView = lazy(() =>
  import('./modules/demandIntelligence/DemandIntelligenceView').then((m) => ({ default: m.DemandIntelligenceView }))
);
const BoTrackingView = lazy(() =>
  import('./modules/bo/BoTrackingView').then((m) => ({ default: m.BoTrackingView }))
);

const BoRequestModal = lazy(() =>
  import('./modules/bo/BoRequestModal').then((m) => ({ default: m.BoRequestModal }))
);
const DealReminderAlertModal = lazy(() =>
  import('./modules/bo/DealReminderAlertModal').then((m) => ({ default: m.DealReminderAlertModal }))
);
const RulesExplanationModal = lazy(() =>
  import('./components/RulesExplanationModal').then((m) => ({ default: m.RulesExplanationModal }))
);
const DownloadModal = lazy(() =>
  import('./components/DownloadModal').then((m) => ({ default: m.DownloadModal }))
);
const ThemeSelectorModal = lazy(() =>
  import('./components/ThemeSelectorModal').then((m) => ({ default: m.ThemeSelectorModal }))
);
const LiveStudioModal = lazy(() =>
  import('./components/LiveStudioModal').then((m) => ({ default: m.LiveStudioModal }))
);
const QuickBomIngestModal = lazy(() =>
  import('./components/QuickBomIngestModal').then((m) => ({ default: m.QuickBomIngestModal }))
);
const FastTrackAdminModal = lazy(() =>
  import('./modules/fasttrack/FastTrackAdminModal').then((m) => ({ default: m.FastTrackAdminModal }))
);
const FastTrackOpportunityModal = lazy(() =>
  import('./modules/fasttrack/FastTrackOpportunityModal').then((m) => ({ default: m.FastTrackOpportunityModal }))
);
const SharedSkuManagerModal = lazy(() =>
  import('./modules/skuOverrides/SharedSkuManagerModal').then((m) => ({ default: m.SharedSkuManagerModal }))
);
const EstimateDiffModal = lazy(() =>
  import('./modules/estimate/components/EstimateDiffModal').then((m) => ({ default: m.EstimateDiffModal }))
);
const CreateTicketModal = lazy(() =>
  import('./modules/feedback/CreateTicketModal').then((m) => ({ default: m.CreateTicketModal }))
);
const OfflineSyncModal = lazy(() =>
  import('./components/OfflineSyncModal').then((m) => ({ default: m.OfflineSyncModal }))
);
const SaveEstimateModal = lazy(() =>
  import('./components/SaveEstimateModal').then((m) => ({ default: m.SaveEstimateModal }))
);
const CiscoCloudEstimateImportModal = lazy(() =>
  import('./modules/ciscoApi/CiscoCloudEstimateImportModal').then((m) => ({ default: m.CiscoCloudEstimateImportModal }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const PartnerQuotePortalView = lazy(() =>
  import('./components/PartnerQuotePortalView').then((m) => ({ default: m.PartnerQuotePortalView }))
);
const PriorAuditDetectedModal = lazy(() =>
  import('./components/PriorAuditDetectedModal').then((m) => ({ default: m.PriorAuditDetectedModal }))
);
const MiningAuditModal = lazy(() =>
  import('./modules/mining/MiningAuditModal').then((m) => ({ default: m.MiningAuditModal }))
);
const MiningAlertModal = lazy(() =>
  import('./modules/mining/MiningAlertModal').then((m) => ({ default: m.MiningAlertModal }))
);
const MiningFastTrackWarningModal = lazy(() =>
  import('./modules/mining/MiningFastTrackWarningModal').then((m) => ({ default: m.MiningFastTrackWarningModal }))
);
const MisroutedFileModal = lazy(() =>
  import('./components/MisroutedFileModal').then((m) => ({ default: m.MisroutedFileModal }))
);
const SessionInactivityModal = lazy(() =>
  import('./modules/security/SessionInactivityModal').then((m) => ({ default: m.SessionInactivityModal }))
);
const SkuOverrideAuthorizationModal = lazy(() =>
  import('./modules/skuOverrides/SkuOverrideAuthorizationModal').then((m) => ({ default: m.SkuOverrideAuthorizationModal }))
);
const OnlineRequirementModal = lazy(() =>
  import('./components/OnlineRequirementModal').then((m) => ({ default: m.OnlineRequirementModal }))
);
const CloudSessionLinkModal = lazy(() =>
  import('./components/CloudSessionLinkModal').then((m) => ({ default: m.CloudSessionLinkModal }))
);

function LazyViewFallback() {
  return (
    <div className="max-w-md mx-auto text-center py-20 space-y-3">
      <div className="w-10 h-10 rounded-xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center mx-auto border border-indigo-500/30 animate-spin">
        <RefreshCw className="w-5 h-5" />
      </div>
      <p className="text-xs font-semibold text-slate-400">Cargando módulo...</p>
    </div>
  );
}

function LazyModalBoundary({
  title,
  onReset,
  children,
}: {
  title: string;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <ErrorBoundary fallbackTitle={title} onReturnToSafeView={onReset} safeViewLabel="Cerrar ventana">
      <Suspense fallback={null}>{children}</Suspense>
    </ErrorBoundary>
  );
}

import {
  FileSpreadsheet,
  Table,
  Calculator,
  Upload,
  AlertCircle,
  Sliders,
  RefreshCw,
  GitCompare,
  Zap,
  EyeOff,
  WifiOff,
  HardDrive,
  UploadCloud,
  X,
  Activity,
  KeyRound,
  Shield,
} from 'lucide-react';

function AuthenticatedApp() {
  const {
    currentUser,
    currentView,
    setCurrentView,
    params,
    setParams,
    detectedPartner,
    setDetectedPartner,
    activePartnerProfile,
    setActivePartnerProfile,
    rawWorkbookBuffer,
    currentFileName,
    processedResult,
    isProcessing,
    errorMessage,
    activeQuoterTab,
    setActiveQuoterTab,
    processFileBuffer,
    setRowRule,
    cycleRowRule,
    clearEstimate,
    logout,
    customOverrideMap,
    skuOverridesMap,
    isSharedSkuManagerOpen,
    setIsSharedSkuManagerOpen,
    pendingSkuAuthOverrides,
    skuAuthAuthorName,
    setPendingSkuAuthOverrides,
    applyApprovedSkuOverrides,
    fastTrackPromoMap,
    pendingFastTrackAudit,
    isFastTrackOpportunityModalOpen,
    isFastTrackAdminModalOpen,
    setIsFastTrackOpportunityModalOpen,
    setIsFastTrackAdminModalOpen,
    loadCloudEstimateIntoStore,
    applyFastTrackPromos,
    skipFastTrackPromos,
    isRecalculated,
    detectedAudit,
    isDetectedAuditModalOpen,
    loadPriorAuditMargins,
    dismissDetectedAuditModal,
    restoreOriginalUneditedEstimate,
    recalculateSavedEstimate,
    miningAuditData,
    isMiningAuditModalOpen,
    setIsMiningAuditModalOpen,
    miningAlertData,
    isMiningAlertModalOpen,
    setIsMiningAlertModalOpen,
    miningFastTrackWarningData,
    isMiningFastTrackWarningModalOpen,
    setIsMiningFastTrackWarningModalOpen,
    misroutedFileAlert,
    setMisroutedFileAlert,
    setPendingCcwrFile,
    isClientMode,
    toggleClientMode,
  } = useCiscoAutomatedStore();

  // Initialize theme on application mount
  useEffect(() => {
    const savedTheme = getSavedThemeId();
    applyTheme(savedTheme);
  }, []);

  // Switch to safe client-facing tab if in Client Presentation Mode
  useEffect(() => {
    if (isClientMode && activeQuoterTab === 'calculator') {
      setActiveQuoterTab('excel');
    }
  }, [isClientMode, activeQuoterTab, setActiveQuoterTab]);

  // Live Multi-PM Presence & Soft-Lock Heartbeat per Estimate ID (v2.37.0)
  useEffect(() => {
    const estId = processedResult?.headerInfo?.estimateId || '';
    if (!currentUser || !estId) return;
    let cancelled = false;
    let leavePresence: (() => void) | undefined;
    import('./modules/cloud/estimatePresenceService')
      .then(({ joinEstimatePresence }) => {
        if (cancelled) return;
        leavePresence = joinEstimatePresence(estId, {
          username: currentUser.username,
          fullName: currentUser.full_name || currentUser.username,
          role: currentUser.role,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      leavePresence?.();
    };
  }, [processedResult?.headerInfo?.estimateId, currentUser]);

  // 30-minute Inactivity Monitor & Auto-Logout Security Layer
  const { showWarning, secondsRemaining, stayActive } = useSessionInactivity({
    isAuthenticated: !!currentUser,
    onTimeout: () => {
      logout();
      showCloudToast(
        '⚠️ Tu sesión ha expirado por inactividad (30 minutos sin movimiento). Inicia sesión nuevamente.',
        'error',
        8000
      );
    },
  });

  // Collapsible Sidebar States
  const [isNavSidebarOpen, setIsNavSidebarOpen] = useState(true);
  const [isParamSidebarOpen, setIsParamSidebarOpen] = useState(true);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [quickCalcPrefill, setQuickCalcPrefill] = useState<QuickCalculatorPrefillItem | null>(null);

  useEffect(() => {
    if (currentUser?.username) {
      appendWebAuditLog(
        currentUser.username,
        'LOGIN',
        `Sesión activa en ${getFormattedAppVersion()} (${currentUser.role})`
      );
    }
  }, [currentUser?.username, currentUser?.role]);

  const handleToggleNavSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileDrawerOpen((prev) => !prev);
    } else {
      setIsNavSidebarOpen((prev) => !prev);
    }
  };

  // Cloud & Save States
  const [cloudToast, setCloudToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const cloudToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showCloudToast = (message: string, type: 'success' | 'error', durationMs = 4500) => {
    if (cloudToastTimerRef.current) {
      clearTimeout(cloudToastTimerRef.current);
    }
    setCloudToast({ message, type });
    cloudToastTimerRef.current = setTimeout(() => {
      setCloudToast(null);
      cloudToastTimerRef.current = null;
    }, durationMs);
  };
  useEffect(() => {
    return () => {
      if (cloudToastTimerRef.current) clearTimeout(cloudToastTimerRef.current);
    };
  }, []);
  const [isCopiedEmail, setIsCopiedEmail] = useState(false);
  const copiedEmailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copiedEmailTimerRef.current) clearTimeout(copiedEmailTimerRef.current);
    };
  }, []);

  // Offline / Online Mode & Local PC Sync Queue
  const { isOffline, isManualOffline, isNavigatorOffline } = useOfflineMode();
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(0);
  const [isOfflineSyncModalOpen, setIsOfflineSyncModalOpen] = useState<boolean>(false);
  const [isCiscoCloudModalOpen, setIsCiscoCloudModalOpen] = useState<boolean>(false);

  // Active Back Order (BO) Count for Sidebar Badge
  const [activeBoCount, setActiveBoCount] = useState<number>(0);
  const [unreadFeedbackCount, setUnreadFeedbackCount] = useState<number>(0);
  const [isCreateFeedbackModalOpen, setIsCreateFeedbackModalOpen] = useState(false);
  const lastBadgeFetchRef = useRef<number>(0);

  // Proactive System Health Background Monitor
  const [systemHealthAlert, setSystemHealthAlert] = useState<SystemHealthAlertSummary | null>(null);
  const [isHealthBannerDismissed, setIsHealthBannerDismissed] = useState<boolean>(false);
  const [isRetryingHealth, setIsRetryingHealth] = useState<boolean>(false);
  const lastNotifiedHealthKeyRef = useRef<string>('');
  const healthRetryCountRef = useRef<number>(0);
  const healthRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAdminUser = isAdminRole(currentUser);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    import('./modules/health/healthService')
      .then(({ subscribeSystemHealth, triggerBackgroundHealthCheck }) => {
        if (!active) return;
        unsubscribe = subscribeSystemHealth((_report, alert) => {
          if (alert.severity === 'healthy') {
            healthRetryCountRef.current = 0;
            if (healthRetryTimerRef.current) {
              clearTimeout(healthRetryTimerRef.current);
              healthRetryTimerRef.current = null;
            }
            setSystemHealthAlert(alert);
            lastNotifiedHealthKeyRef.current = '';
            setIsHealthBannerDismissed(false);
            return;
          }

          // Evita falsas alertas por glitches transitorios: confirma con 1 reintento silencioso antes de mostrar el banner
          if (alert.blockedCollections.length === 0 && healthRetryCountRef.current === 0) {
            healthRetryCountRef.current = 1;
            if (!healthRetryTimerRef.current) {
              healthRetryTimerRef.current = setTimeout(() => {
                healthRetryTimerRef.current = null;
                void triggerBackgroundHealthCheck(true).catch(() => {});
              }, 4000);
            }
            return;
          }

          setSystemHealthAlert(alert);
          const alertKey = `${alert.severity}:${alert.blockedCollections.join(',')}:${alert.affectedIds.join(',')}`;
          if (lastNotifiedHealthKeyRef.current !== alertKey) {
            lastNotifiedHealthKeyRef.current = alertKey;
            setIsHealthBannerDismissed(false);
            if (
              isAdminUser &&
              currentView !== 'health' &&
              (alert.severity === 'critical' || alert.blockedCollections.length > 0)
            ) {
              showCloudToast(
                `⚠️ ${alert.headline} — Revisa Salud del Sistema.`,
                'error',
                7000
              );
            }
          }
        });
      })
      .catch(() => {});
    return () => {
      active = false;
      if (healthRetryTimerRef.current) {
        clearTimeout(healthRetryTimerRef.current);
        healthRetryTimerRef.current = null;
      }
      unsubscribe?.();
    };
  }, [currentView, isAdminUser]);

  const activeUsername = currentUser?.username;
  useEffect(() => {
    if (!activeUsername || isOffline) return;

    const runHealthCheck = (force = false) => {
      import('./modules/health/healthService')
        .then(({ triggerBackgroundHealthCheck }) => triggerBackgroundHealthCheck(force))
        .catch(() => {});
    };

    const initialTimer = setTimeout(() => runHealthCheck(false), 4000);
    const intervalMs = isAdminUser ? 15 * 60 * 1000 : 30 * 60 * 1000;
    const periodicTimer = setInterval(() => runHealthCheck(false), intervalMs);
    const onOnline = () => runHealthCheck(false);
    window.addEventListener('online', onOnline);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(periodicTimer);
      window.removeEventListener('online', onOnline);
    };
  }, [activeUsername, isOffline, isAdminUser]);

  // Proactive Deal Reminder Pop-up Monitor (Midday 12:00 & End of Day 17:30)
  const {
    dueDeals: reminderDueDeals,
    isAlertOpen: isDealAlertOpen,
    closeAlert: closeDealAlert,
    refreshAlerts: refreshDealAlerts,
  } = useDealReminderAlerts();

  useEffect(() => {
    let active = true;
    const refreshQueueCount = () => {
      getOfflineQueueSummary()
        .then((summary) => {
          if (active) setPendingOfflineCount(summary.total);
        })
        .catch(() => {});
    };
    refreshQueueCount();
    window.addEventListener(OFFLINE_QUEUE_UPDATED_EVENT, refreshQueueCount);
    window.addEventListener(OFFLINE_SYNC_COMPLETED_EVENT, refreshQueueCount);

    let hasActiveUploadsSync = () => false;
    import('./modules/cloud/firestoreService')
      .then((m) => {
        if (active) hasActiveUploadsSync = m.hasActiveCloudUploads;
      })
      .catch(() => {});

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasActiveUploadsSync()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      active = false;
      window.removeEventListener(OFFLINE_QUEUE_UPDATED_EVENT, refreshQueueCount);
      window.removeEventListener(OFFLINE_SYNC_COMPLETED_EVENT, refreshQueueCount);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const now = Date.now();
    if (now - lastBadgeFetchRef.current < 120_000 && (currentView !== 'bo_tracking' && currentView !== 'feedback')) {
      return;
    }
    lastBadgeFetchRef.current = now;

    Promise.all([
      import('./modules/bo/boTrackingService').then((m) => m.getBoTrackings()),
      !isOffline
        ? import('./modules/feedback/feedbackService').then((m) => m.getFeedbackTickets())
        : Promise.resolve(null),
    ])
      .then(([records, tickets]) => {
        if (!active) return;
        const count = records.filter((r) => r.currentStage !== 'DELIVERED').length;
        setActiveBoCount(count);
        if (tickets && currentUser) {
          const isSupport = currentUser.role === 'admin';
          const unread = tickets.filter((t) => {
            if (isSupport && !t.readBySupport) return true;
            if (t.author.username === currentUser.username && !t.readByAuthor) return true;
            return false;
          }).length;
          setUnreadFeedbackCount(unread);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [currentView, currentUser, isOffline]);

  const [isBoModalOpen, setIsBoModalOpen] = useState(false);

  const [boCatalogHelpers, setBoCatalogHelpers] = useState<{
    findSkuInCatalog: (pn: string, catalog: Record<string, string>) => string;
    catalog: Record<string, string>;
  } | null>(null);

  useEffect(() => {
    if (!isBoModalOpen) return;
    let active = true;
    import('./modules/bo/boSkuCatalogService')
      .then((m) => {
        if (!active) return;
        setBoCatalogHelpers({
          findSkuInCatalog: m.findSkuInCatalog,
          catalog: m.getLocalBoSkuCache(),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isBoModalOpen]);

  const handleToggleOfflineMode = () => {
    if (!isManualOffline) {
      setManualOfflineMode(true);
      const cloudOnlyViews = ['configuriator', 'feedback', 'users', 'audit', 'health', 'admin_security'];
      if (cloudOnlyViews.includes(currentView)) {
        setCurrentView('quoter');
      }
      showCloudToast(
        'Modo Offline activado: podrás cotizar y guardar BO, Estimates, Pipeline y Forecast localmente en este PC.',
        'success',
        5000
      );
    } else {
      setIsOfflineSyncModalOpen(true);
    }
  };

  const [showOfflineBanner, setShowOfflineBanner] = useState<boolean>(false);
  const [cloudRequirementTarget, setCloudRequirementTarget] = useState<{
    isOpen: boolean;
    viewId?: any;
    label?: string;
  }>({ isOpen: false });

  // Auto-dismiss the offline banner after 6 seconds so it doesn't take up visual space
  useEffect(() => {
    if (isOffline) {
      setShowOfflineBanner(true);
      const timer = setTimeout(() => {
        setShowOfflineBanner(false);
      }, 6000);
      return () => clearTimeout(timer);
    } else {
      setShowOfflineBanner(false);
    }
  }, [isOffline]);

  const handleAttemptCloudFeature = (viewId: any, label: string) => {
    setCloudRequirementTarget({
      isOpen: true,
      viewId,
      label,
    });
  };

  const handleSwitchOnlineFromModal = async () => {
    setManualOfflineMode(false);
    if (cloudRequirementTarget.viewId) {
      setCurrentView(cloudRequirementTarget.viewId);
    }
    showCloudToast('Modo Online activado: sincronización con la nube habilitada.', 'success', 4000);
    try {
      const { verifyActiveEdgeSessionOnServer } = await import('./modules/security/edgeSessionService');
      const authCheck = await verifyActiveEdgeSessionOnServer();
      if (!authCheck.authenticated) {
        setIsCloudLinkModalOpen(true);
      } else {
        const { triggerBackgroundHealthCheck } = await import('./modules/health/healthService');
        void triggerBackgroundHealthCheck(true);
      }
    } catch {}
  };

  // Modal States
  const [isCloudLinkModalOpen, setIsCloudLinkModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [isLiveStudioOpen, setIsLiveStudioOpen] = useState(false);
  const [isQuickIngestOpen, setIsQuickIngestOpen] = useState(false);
  const [isDiffModalOpen, setIsDiffModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Prepare Back Order (BO) lines with dynamic warehouse assignment (E1 vs ED) only when modal is open
  const boLines: BoLineItem[] = React.useMemo(() => {
    if (!isBoModalOpen || !processedResult?.items || !boCatalogHelpers) return [];
    const validItems = processedResult.items.filter(
      (it) => it.partNumber && !it.isInfoRow && it.qty > 0
    );
    return resolveWarehouseForLines(
      validItems.map((it) => ({
        partNumber: it.partNumber,
        qty: it.qty,
        unitSalePrice: it.precioVentaUnitario,
        extendedSalePrice: it.precioVentaExtendido,
        unitLandedCost: it.costoTotalUnitario,
        isIntangible: it.isIntangible,
        isHardware: !it.isIntangible,
        lineNumber: it.lineNumber,
        motherLine: it.inheritedFromMotherLine || (it.lineNumber ? getMotherLineKey(it.lineNumber) : '1.0'),
      })),
      (pn) => boCatalogHelpers.findSkuInCatalog(pn, boCatalogHelpers.catalog)
    );
  }, [isBoModalOpen, processedResult, boCatalogHelpers]);

  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

  const handleSaveCloud = () => {
      if (!canWrite(currentUser)) {
        showCloudToast('🔒 Tu perfil tiene permisos de Solo Lectura (Viewer).', 'error', 4000);
        return;
      }
      if (!processedResult) return;
      if (processedResult.preserveSavedPrices) {
        showCloudToast('Usa «Crear recálculo nuevo» para guardar cambios en otra versión.', 'error');
        return;
      }
      setIsSaveModalOpen(true);
  };

  const handleCopyEmailSummary = async () => {
    if (!processedResult) return;
    try {
      const { copyEstimateEmailSummaryWithDetail } = await import('./core/emailClipboardHelper');
      const res = await copyEstimateEmailSummaryWithDetail(processedResult, detectedPartner);
      if (res.success) {
        setIsCopiedEmail(true);
        showCloudToast(
          res.mode === 'rich'
            ? '📋 Resumen comercial copiado al portapapeles con formato enriquecido Outlook/HTML.'
            : '📋 Resumen comercial copiado en texto plano (formato HTML no disponible en este entorno).',
          'success',
          4500
        );
        if (copiedEmailTimerRef.current) clearTimeout(copiedEmailTimerRef.current);
        copiedEmailTimerRef.current = setTimeout(() => setIsCopiedEmail(false), 3000);
      } else {
        showCloudToast(
          `No se pudo copiar el resumen al portapapeles: ${res.error || res.message}`,
          'error',
          4000
        );
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Error desconocido';
      showCloudToast(`Error al copiar: ${errMsg}`, 'error', 4000);
    }
  };

  // Handle native file input trigger
  const handleUploadClick = async () => {
    const desktopRes = await openDesktopFileDialog();
    if (desktopRes) {
      if (desktopRes.success && desktopRes.buffer && desktopRes.filename) {
        await processFileBuffer(desktopRes.buffer, desktopRes.filename);
        setCurrentView('quoter');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handlePipelineClick = async () => {
    if (processedResult && canWrite(currentUser)) {
      try {
        const { importEstimateIntoPipeline } = await import('./modules/pipeline/pipelineService');
        await importEstimateIntoPipeline(processedResult, currentUser);
        showCloudToast(
          `📌 Cotización vinculada al Pipeline Comercial exitosamente (${processedResult.headerInfo?.companyName || 'Partner'}).`,
          'success',
          4000
        );
      } catch (err: any) {
        console.warn('Error vinculando al pipeline:', err);
      }
    }
    setCurrentView('pipeline');
  };

  const handleForecastClick = async () => {
    if (processedResult && canWrite(currentUser)) {
      try {
        const [{ getForecastRecords }, { crossSyncEstimateToForecast }, { saveForecastRecord }] =
          await Promise.all([
            import('./modules/forecast/forecastStorage'),
            import('./modules/forecast/forecastService'),
            import('./modules/forecast/forecastStorage'),
          ]);
        const existing = await getForecastRecords();
        const res = crossSyncEstimateToForecast(processedResult, existing);
        await saveForecastRecord(res.affectedRecord);
        showCloudToast(
          `📊 Cotización vinculada al Forecast Comercial (${res.affectedRecord.partner} - ${res.affectedRecord.endUser}).`,
          'success',
          4000
        );
      } catch (err: any) {
        console.warn('Error vinculando al forecast:', err);
      }
    }
    setCurrentView('forecast');
  };

  const handleDsvClick = () => {
    setCurrentView('dsv');
  };

  const handleConfirmMisroutedRedirect = () => {
    if (!misroutedFileAlert) return;
    if (misroutedFileAlert.detectedType === 'ccwr_quote') {
      setPendingCcwrFile({
        buffer: misroutedFileAlert.buffer,
        fileName: misroutedFileAlert.fileName,
      });
      setCurrentView('ccwr_quote');
    } else {
      processFileBuffer(misroutedFileAlert.buffer, misroutedFileAlert.fileName);
      setCurrentView('quoter');
    }
    setMisroutedFileAlert(null);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      await processFileBuffer(buffer, file.name);
      setCurrentView('quoter');
    } catch (err: any) {
      console.error(err);
    } finally {
      if (e.target) e.target.value = '';
    }
  };


  const { partner: defaultPartner, client: defaultClient, model: defaultModel } = useMemo(() => {
    let partner = 'Intcomex';
    let client = 'Cliente Final';
    let model = 'Cisco';

    if (processedResult?.headerInfo?.companyName) {
      partner = processedResult.headerInfo.companyName;
    }
    if (processedResult?.headerInfo?.customerName) {
      client = processedResult.headerInfo.customerName;
    }

    if (currentFileName) {
      const clean = currentFileName.replace(/\.[^/.]+$/, '');
      const parts = clean.split(/[_.\s-]+/);
      if (parts.length >= 1 && parts[0] && !parts[0].match(/^(estimate|\d+)$/i)) {
        partner = parts[0].trim();
      }
      if (parts.length >= 2 && parts[1] && !parts[1].match(/^(estimate|\d+)$/i)) {
        client = parts[1].trim();
      }
      if (parts.length >= 3 && parts[2] && !parts[2].match(/^(estimate|calc|recalc|int\d+|ma\d+|i\d+|m\d+|i\d+m\d+|\d+)$/i)) {
        model = parts[2].trim();
      }
    }

    return { partner, client, model };
  }, [processedResult, currentFileName]);

  return (
    <div className="flex h-dvh bg-slate-950 text-slate-100 font-sans overflow-hidden relative">
      {/* Ambient Mesh Glow Effect (Active in Aesthetic Mode) */}
      <AmbientMeshGlow />

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx, .xls"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Global Business Rules Modal */}
      {isRulesModalOpen && (
        <LazyModalBoundary title="Error en Reglas de Negocio" onReset={() => setIsRulesModalOpen(false)}>
          <RulesExplanationModal
            isOpen={isRulesModalOpen}
            onClose={() => setIsRulesModalOpen(false)}
          />
        </LazyModalBoundary>
      )}

      {/* Misrouted Cisco File Detection Modal (CCW Estimate vs CCW-R Quote) */}
      {Boolean(misroutedFileAlert) && (
        <Suspense fallback={null}>
          <MisroutedFileModal
            alert={misroutedFileAlert}
            onConfirmRedirect={handleConfirmMisroutedRedirect}
            onCancel={() => setMisroutedFileAlert(null)}
          />
        </Suspense>
      )}

      {/* Fast Track Administration Modal */}
      {isFastTrackAdminModalOpen && (
        <LazyModalBoundary title="Error en Catálogo Fast Track" onReset={() => setIsFastTrackAdminModalOpen(false)}>
          <FastTrackAdminModal
            isOpen={isFastTrackAdminModalOpen}
            onClose={() => setIsFastTrackAdminModalOpen(false)}
          />
        </LazyModalBoundary>
      )}

      {/* Fast Track Opportunity Cross-Check Pop-up */}
      {isFastTrackOpportunityModalOpen && (
        <LazyModalBoundary title="Error en Promociones Fast Track" onReset={skipFastTrackPromos}>
          <FastTrackOpportunityModal
            isOpen={isFastTrackOpportunityModalOpen}
            auditResult={pendingFastTrackAudit}
            onApply={applyFastTrackPromos}
            onSkip={skipFastTrackPromos}
          />
        </LazyModalBoundary>
      )}

      {/* Theme Customization Modal */}
      {isThemeModalOpen && (
        <LazyModalBoundary title="Error en Selector de Tema" onReset={() => setIsThemeModalOpen(false)}>
          <ThemeSelectorModal
            isOpen={isThemeModalOpen}
            onClose={() => setIsThemeModalOpen(false)}
          />
        </LazyModalBoundary>
      )}

      {/* Live Custom Studio Modal (Aesthetic Mode Real-time Customization) */}
      {isLiveStudioOpen && (
        <LazyModalBoundary title="Error en Studio Visual" onReset={() => setIsLiveStudioOpen(false)}>
          <LiveStudioModal
            isOpen={isLiveStudioOpen}
            onClose={() => setIsLiveStudioOpen(false)}
          />
        </LazyModalBoundary>
      )}

      {/* Offline -> Online Sync & Conflict Warning Modal */}
      {isOfflineSyncModalOpen && (
        <LazyModalBoundary title="Error en Sincronización Offline" onReset={() => setIsOfflineSyncModalOpen(false)}>
          <OfflineSyncModal
            isOpen={isOfflineSyncModalOpen}
            onClose={() => setIsOfflineSyncModalOpen(false)}
            onSyncFinished={(result) => {
              getOfflineQueueSummary()
                .then((s) => setPendingOfflineCount(s.total))
                .catch(() => {});
              if (result.uploadedCount > 0 && result.failedCount === 0) {
                showCloudToast(
                  `Sincronización completada: ${result.uploadedCount} cambio(s) subidos a la nube y vistas actualizadas.`,
                  'success',
                  5000
                );
              } else if (result.failedCount > 0) {
                showCloudToast(
                  `Sincronización parcial: ${result.uploadedCount} subido(s), ${result.failedCount} fallaron y permanecen guardados en tu PC.`,
                  'error',
                  6000
                );
              } else if (result.wentOnline && result.remainingCount > 0) {
                showCloudToast(
                  `Volviste a modo Online con ${result.remainingCount} cambio(s) aún pendientes en este PC.`,
                  'success',
                  5000
                );
              } else if (result.wentOnline) {
                showCloudToast('Modo Online reactivado correctamente.', 'success', 3500);
              }
              if (result.wentOnline) {
                import('./modules/health/healthService')
                  .then(({ triggerBackgroundHealthCheck }) => triggerBackgroundHealthCheck(true))
                  .catch(() => {});
              }
            }}
          />
        </LazyModalBoundary>
      )}

      {/* In-Session Cloud Link Modal */}
      {isCloudLinkModalOpen && (
        <LazyModalBoundary title="Error en Vinculación Cloud" onReset={() => setIsCloudLinkModalOpen(false)}>
          <CloudSessionLinkModal
            isOpen={isCloudLinkModalOpen}
            onClose={() => setIsCloudLinkModalOpen(false)}
            onLinked={() => {
              setIsCloudLinkModalOpen(false);
              setIsHealthBannerDismissed(false);
              showCloudToast('Sesión Cloud vinculada correctamente.', 'success', 4000);
            }}
          />
        </LazyModalBoundary>
      )}

      {/* Quick BOM Ingest Modal (Clipboard & Raw Text Parser) */}
      {isQuickIngestOpen && (
        <LazyModalBoundary title="Error en Quick BOM Ingest" onReset={() => setIsQuickIngestOpen(false)}>
          <QuickBomIngestModal
            isOpen={isQuickIngestOpen}
            onClose={() => setIsQuickIngestOpen(false)}
            onLoadIntoQuickCalc={(item) => {
              setQuickCalcPrefill(item);
              if (processedResult) {
                setCurrentView('quoter');
                setActiveQuoterTab('calculator');
              } else {
                setCurrentView('quick_calc');
              }
            }}
          />
        </LazyModalBoundary>
      )}

      {/* Shared SKU Rules Manager Modal (Cloud & Local) */}
      {isSharedSkuManagerOpen && (
        <LazyModalBoundary title="Error en Reglas Compartidas de SKU" onReset={() => setIsSharedSkuManagerOpen(false)}>
          <SharedSkuManagerModal
            isOpen={isSharedSkuManagerOpen}
            onClose={() => setIsSharedSkuManagerOpen(false)}
            currentUser={currentUser}
            skuOverridesMap={skuOverridesMap}
            onApplyOverrides={async (newOverrides: Record<string, OverrideRuleType>) => {
              const records = Object.entries(newOverrides).map(([sku, rule]) => ({
                sku,
                rule,
                previousType: 'Hardware',
                author: {
                  username: currentUser?.username || 'user',
                  fullName: currentUser?.full_name || 'Product Manager',
                  role: (currentUser?.role as string) || 'pm',
                },
                updatedAt: new Date().toISOString(),
                createdAt: new Date().toISOString(),
              }));
              await applyApprovedSkuOverrides(records, true);
            }}
          />
        </LazyModalBoundary>
      )}

      {/* Prior Authorization Modal for Incoming/Colleague SKU Changes */}
      {pendingSkuAuthOverrides.length > 0 && (
        <Suspense fallback={null}>
          <SkuOverrideAuthorizationModal
            isOpen={pendingSkuAuthOverrides.length > 0}
            onClose={() => setPendingSkuAuthOverrides([])}
            proposedOverrides={pendingSkuAuthOverrides}
            authorName={skuAuthAuthorName}
            sourceType="cloud"
            onAccept={applyApprovedSkuOverrides}
          />
        </Suspense>
      )}

      {/* 30-Min Session Inactivity Warning Modal */}
      {showWarning && (
        <Suspense fallback={null}>
          <SessionInactivityModal
            isOpen={showWarning}
            secondsRemaining={secondsRemaining}
            onStayActive={stayActive}
          />
        </Suspense>
      )}

      {/* ⚠️ Cotización Previamente Procesada Modal Interceptor */}
      {isDetectedAuditModalOpen && (
        <Suspense fallback={null}>
          <PriorAuditDetectedModal
            isOpen={isDetectedAuditModalOpen}
            detectedAudit={detectedAudit}
            onLoadPriorMargins={loadPriorAuditMargins}
            onRestoreOriginal={restoreOriginalUneditedEstimate}
            onModifyMargins={dismissDetectedAuditModal}
          />
        </Suspense>
      )}

      {/* Mining & Industrial Conditions Audit Modal */}
      {isMiningAuditModalOpen && (
        <Suspense fallback={null}>
          <MiningAuditModal
            isOpen={isMiningAuditModalOpen}
            onClose={() => setIsMiningAuditModalOpen(false)}
            report={miningAuditData}
          />
        </Suspense>
      )}

      {/* Mining Observer Modal - Daniel Peña Special Discount Alert (>= $150.000 USD) */}
      {isMiningAlertModalOpen && Boolean(miningAlertData?.shouldAlert) && (
        <Suspense fallback={null}>
          <MiningAlertModal
            isOpen={isMiningAlertModalOpen && Boolean(miningAlertData?.shouldAlert)}
            totalListPrice={miningAlertData?.totalListPrice || 0}
            initialDealId={processedResult?.headerInfo?.dealId || null}
            mailtoUrlTemplate={miningAlertData?.mailtoUrl || ''}
            onClose={() => setIsMiningAlertModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Mining Observer Modal - Fast Track Usage Warning (>= 2 items with equal discount) */}
      {isMiningFastTrackWarningModalOpen && (
        <Suspense fallback={null}>
          <MiningFastTrackWarningModal
            isOpen={isMiningFastTrackWarningModalOpen}
            data={miningFastTrackWarningData}
            onClose={() => setIsMiningFastTrackWarningModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Back Order (BO) Request Modal for Ventas Core */}
      {isBoModalOpen && (
        <LazyModalBoundary title="Error en Solicitud Back Order" onReset={() => setIsBoModalOpen(false)}>
          <BoRequestModal
            isOpen={isBoModalOpen}
            initialClientName={defaultClient}
            initialLines={boLines}
            assignedBodega={boLines.length > 0 ? boLines[0].bodega : 'E1'}
            estimateResult={processedResult}
            detectedPartner={detectedPartner}
            currentUser={currentUser}
            onClose={() => setIsBoModalOpen(false)}
            onRegisterTracking={() => setCurrentView('bo_tracking')}
            onOrderSynced={() => {
              import('./modules/bo/boTrackingService')
                .then(({ getBoTrackings }) => getBoTrackings())
                .then((records) => {
                  const count = records.filter((r) => r.currentStage !== 'DELIVERED').length;
                  setActiveBoCount(count);
                })
                .catch(() => {});
            }}
          />
        </LazyModalBoundary>
      )}

      {/* Global Proactive Deal Reminder Pop-up (12:00 Midday & 17:30 End-of-Day) */}
      {isDealAlertOpen && (
        <LazyModalBoundary title="Error en Recordatorios de Deals" onReset={closeDealAlert}>
          <DealReminderAlertModal
            deals={reminderDueDeals}
            isOpen={isDealAlertOpen}
            onClose={closeDealAlert}
            onRefreshData={refreshDealAlerts}
          />
        </LazyModalBoundary>
      )}

      {/* Global Quick Feedback & Bug Report Modal */}
      {currentUser && isCreateFeedbackModalOpen && (
        <LazyModalBoundary title="Error en Soporte / Feedback" onReset={() => setIsCreateFeedbackModalOpen(false)}>
          <CreateTicketModal
            isOpen={isCreateFeedbackModalOpen}
            onClose={() => setIsCreateFeedbackModalOpen(false)}
            currentUser={currentUser}
            onTicketCreated={() => {
              showCloudToast(
                '✅ ¡Reporte / Sugerencia registrada exitosamente en la base de datos!',
                'success',
                4000
              );
              import('./modules/feedback/feedbackService')
                .then(({ getFeedbackTickets }) => getFeedbackTickets())
                .then((tickets) => {
                  const isSupport = isAdminRole(currentUser);
                  const unread = tickets.filter((t) => {
                    if (isSupport && !t.readBySupport) return true;
                    if (t.author.username === currentUser.username && !t.readByAuthor) return true;
                    return false;
                  }).length;
                  setUnreadFeedbackCount(unread);
                })
                .catch(() => {});
            }}
            currentEstimateFileName={currentFileName}
            dealId={processedResult?.headerInfo?.dealId}
          />
        </LazyModalBoundary>
      )}

      {/* Estimate Version History & Snapshot Diff Modal */}
      {processedResult && isDiffModalOpen && (
        <LazyModalBoundary title="Error en Comparador Diff" onReset={() => setIsDiffModalOpen(false)}>
          <EstimateDiffModal
            isOpen={isDiffModalOpen}
            onClose={() => setIsDiffModalOpen(false)}
            currentResult={processedResult}
            shadowSnapshot={processedResult.shadowSnapshot}
            overrides={customOverrideMap}
          />
        </LazyModalBoundary>
      )}

      {/* Structured Dual Download Modal (Web & Desktop) */}
      {processedResult && isDownloadModalOpen && (() => {
        const isOnlyLicensing = processedResult.items ? isPureLicensingQuote(processedResult.items) : false;
        return (
          <LazyModalBoundary title="Error en Descarga Excel" onReset={() => setIsDownloadModalOpen(false)}>
            <DownloadModal
              isOpen={isDownloadModalOpen}
              onClose={() => setIsDownloadModalOpen(false)}
              defaultFilename={processedResult.fileName || 'Cotizacion_Cisco_CALC.xlsx'}
              defaultPartner={defaultPartner}
              defaultClient={defaultClient}
              defaultModel={defaultModel}
              workbookBuffer={processedResult.workbookBuffer || new ArrayBuffer(0)}
              rawWorkbookBuffer={rawWorkbookBuffer}
              params={params}
              customOverrides={customOverrideMap}
              promoNetPrices={fastTrackPromoMap}
              headerInfo={processedResult.headerInfo}
              isOnlyLicensing={isOnlyLicensing}
              onCloudSyncNotify={(msg, type) => showCloudToast(msg, type, 5500)}
              isRecalculated={
                isRecalculated ||
                (!isOnlyLicensing && params.internacionPct !== 7.0) ||
                params.margenPct !== 5.0 ||
                Object.keys(customOverrideMap).length > 0
              }
            />
          </LazyModalBoundary>
        );
      })()}

      {/* Save Estimate & Privacy Level Modal */}
      {processedResult && isSaveModalOpen && (
        <LazyModalBoundary title="Error al Guardar Cotización" onReset={() => setIsSaveModalOpen(false)}>
          <SaveEstimateModal
            isOpen={isSaveModalOpen}
            onClose={() => setIsSaveModalOpen(false)}
            defaultPartner={defaultPartner}
            defaultClient={defaultClient}
            defaultModel={defaultModel}
            onSuccess={(msg) => {
              showCloudToast(msg, 'success', 5000);
            }}
          />
        </LazyModalBoundary>
      )}

      {/* Cisco Cloud Estimate GraphQL Import Modal */}
      {isCiscoCloudModalOpen && (
        <LazyModalBoundary title="Error en Importación Cisco API" onReset={() => setIsCiscoCloudModalOpen(false)}>
          <CiscoCloudEstimateImportModal
            isOpen={isCiscoCloudModalOpen}
            onClose={() => setIsCiscoCloudModalOpen(false)}
          />
        </LazyModalBoundary>
      )}

      {/* Collapsible Navigation Sidebar (Hidden on mobile < md, full on desktop >= md) */}
      {currentUser && (
        <div className="hidden md:flex shrink-0">
          <Suspense fallback={null}>
            <Sidebar
              currentView={currentView}
              onSelectView={(v) => setCurrentView(v)}
              currentUser={currentUser}
              onLogout={logout}
              isOpen={isNavSidebarOpen}
              onToggleOpen={() => setIsNavSidebarOpen((prev) => !prev)}
              activeBoCount={activeBoCount}
              unreadFeedbackCount={unreadFeedbackCount}
              healthAlert={systemHealthAlert}
              onOpenRules={() => setIsRulesModalOpen(true)}
              onOpenSharedSku={() => setIsSharedSkuManagerOpen(true)}
              onOpenFastTrack={() => setIsFastTrackAdminModalOpen(true)}
              onAttemptCloudFeature={handleAttemptCloudFeature}
              isClientMode={isClientMode}
            />
          </Suspense>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Banner de Actualización Automática */}
        <AutoUpdateBanner />
        {/* Navbar */}
        <Suspense fallback={null}>
          <Navbar
          onUploadClick={handleUploadClick}
          onCiscoCloudClick={() => setIsCiscoCloudModalOpen(true)}
          onDownloadClick={() => setIsDownloadModalOpen(true)}
          onSaveCloudClick={handleSaveCloud}
          onOpenEstimateHistory={() => setCurrentView('estimates')}
          isSavingCloud={false}
          onCopyEmailClick={handleCopyEmailSummary}
          isCopiedEmail={isCopiedEmail}
          onDsvClick={handleDsvClick}
          onBoClick={() => setIsBoModalOpen(true)}
          onPipelineClick={handlePipelineClick}
          onForecastClick={handleForecastClick}
          onMiningAuditClick={() => setIsMiningAuditModalOpen(true)}
          miningAuditReport={miningAuditData}
          onClearClick={clearEstimate}
          onToggleSidebar={handleToggleNavSidebar}
          isSidebarOpen={isNavSidebarOpen}
          onToggleParamSidebar={() => setIsParamSidebarOpen((prev) => !prev)}
          isParamSidebarOpen={isParamSidebarOpen}
          isProcessing={isProcessing}
          hasData={Boolean(processedResult)}
          fileName={currentFileName}
          onOpenQuickIngest={() => setIsQuickIngestOpen(true)}
          onQuickCalcClick={() => setCurrentView('quick_calc')}
          isClientMode={isClientMode}
          onToggleClientMode={toggleClientMode}
          pendingOfflineCount={pendingOfflineCount}
          onToggleOfflineMode={handleToggleOfflineMode}
          onOpenOfflineSyncModal={() => setIsOfflineSyncModalOpen(true)}
        />
        </Suspense>

        {/* Floating Cloud Toast Notification */}
        {cloudToast && (
          <div
            className={`fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-3 right-3 md:left-auto md:right-6 z-50 px-4 py-3 rounded-2xl text-xs font-bold shadow-2xl flex items-center space-x-2.5 animate-slide-up border ${
              cloudToast.type === 'success'
                ? 'bg-cyan-600 text-white border-cyan-400/40 shadow-cyan-950/50'
                : 'bg-rose-600 text-white border-rose-400/40 shadow-rose-950/50'
            }`}
          >
            <span>{cloudToast.message}</span>
          </div>
        )}

        {/* Scrollable View Container */}
        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-clip overscroll-y-contain p-3 sm:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-6 custom-scrollbar">
          {/* Offline Working Mode Temporary Notice (auto-dismisses after 6s & has manual close) */}
          {isOffline && showOfflineBanner && (
            <div className="mb-4 px-4 py-3 rounded-2xl bg-amber-950/80 border border-amber-500/50 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-3 shadow-xl animate-fade-in transition-all">
              <div className="flex items-start sm:items-center space-x-3">
                <div className="p-2 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 shrink-0">
                  <WifiOff className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-black text-amber-200 flex flex-wrap items-center gap-2">
                    <span>
                      {isNavigatorOffline && !isManualOffline
                        ? 'Sin conexión a Internet detectada — Operando en Respaldo Local PC'
                        : 'MODO OFFLINE ACTIVO — Guardado Local en este PC'}
                    </span>
                    {pendingOfflineCount > 0 && (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-[10px] font-black text-amber-200">
                        <HardDrive className="w-3 h-3" />
                        <span>{pendingOfflineCount} cambio(s) en cola PC</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-amber-200/80 mt-0.5 leading-relaxed">
                    Puedes seguir cotizando CCW / CCW-R y guardando BO, Estimates, DSV, Pipeline y Forecast localmente. Los módulos que requieren nube o IA en vivo están temporalmente deshabilitados.
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                {isManualOffline && (
                  <button
                    onClick={() => setIsOfflineSyncModalOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] flex items-center space-x-1.5 transition-colors cursor-pointer shadow-md"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>
                      {pendingOfflineCount > 0
                        ? `Pasar a Online y Subir (${pendingOfflineCount})`
                        : 'Pasar a Online'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowOfflineBanner(false)}
                  className="p-1.5 rounded-xl text-amber-300 hover:text-white hover:bg-amber-900/60 transition-colors cursor-pointer"
                  title="Ocultar aviso de Modo Offline"
                  aria-label="Cerrar aviso de Modo Offline"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Global Proactive Health Alert Banner (Admin diagnostic banner; non-admin sees compact chip only if session truly unlinked) */}
          {systemHealthAlert &&
            systemHealthAlert.severity !== 'healthy' &&
            !isHealthBannerDismissed &&
            currentView !== 'health' &&
            isAdminUser && (
              <div
                role="alert"
                className={`mb-4 px-4 py-3 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-3 shadow-xl animate-fade-in transition-all ${
                  systemHealthAlert.severity === 'critical'
                    ? 'bg-rose-950/85 border-rose-500/60 text-rose-100'
                    : 'bg-amber-950/80 border-amber-500/50 text-amber-100'
                }`}
              >
                <div className="flex items-start sm:items-center space-x-3 min-w-0 flex-1">
                  <div
                    className={`p-2 rounded-xl border shrink-0 ${
                      systemHealthAlert.severity === 'critical'
                        ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                        : 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                    }`}
                  >
                    <Activity className="w-4 h-4 animate-pulse" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-black flex flex-wrap items-center gap-2">
                      <span>{systemHealthAlert.headline}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                          systemHealthAlert.severity === 'critical'
                            ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                            : 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                        }`}
                      >
                        Score {systemHealthAlert.score}/100
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                      {systemHealthAlert.detail}
                    </p>
                  </div>
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  {systemHealthAlert.authUnlinked && (
                    <button
                      type="button"
                      onClick={() => setIsCloudLinkModalOpen(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] flex items-center space-x-1.5 transition-colors cursor-pointer shadow-md"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Vincular Sesión Cloud</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRetryingHealth}
                      onClick={async () => {
                        setIsRetryingHealth(true);
                        try {
                          const { triggerBackgroundHealthCheck } = await import('./modules/health/healthService');
                          await triggerBackgroundHealthCheck(true);
                        } finally {
                          setIsRetryingHealth(false);
                        }
                      }}
                    className="px-3 py-1.5 rounded-xl bg-slate-900/70 hover:bg-slate-800 text-slate-100 border border-white/15 font-bold text-[11px] flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRetryingHealth ? 'animate-spin' : ''}`} />
                    <span>Reintentar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentView('health')}
                    className={`px-3.5 py-1.5 rounded-xl font-black text-[11px] flex items-center space-x-1.5 transition-colors cursor-pointer shadow-md ${
                      systemHealthAlert.severity === 'critical'
                        ? 'bg-rose-500 hover:bg-rose-400 text-white'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Abrir Salud del Sistema</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsHealthBannerDismissed(true)}
                    className="p-1.5 rounded-xl opacity-75 hover:opacity-100 hover:bg-black/20 transition-colors cursor-pointer"
                    title="Ocultar alerta temporalmente"
                    aria-label="Cerrar alerta de salud"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          {systemHealthAlert &&
            !isAdminUser &&
            systemHealthAlert.authUnlinked &&
            !isHealthBannerDismissed &&
            currentView !== 'health' && (
              <div className="mb-3 px-3.5 py-2 rounded-xl border border-slate-700/70 bg-slate-900/80 text-slate-200 text-xs flex items-center justify-between gap-2 shadow-sm">
                <span className="truncate">Sincronización en pausa en esta ventana.</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsCloudLinkModalOpen(true)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3" />
                    <span>Reconectar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsHealthBannerDismissed(true)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Ocultar aviso"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

          {/* Global Error Banner */}
          {errorMessage && (
            <div className="mb-5 p-4 rounded-2xl bg-rose-950/80 border border-rose-600/50 text-rose-200 text-xs flex items-center space-x-3 shadow-lg">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          )}

          {/* Views with Localized Error Boundaries & Lazy Suspense */}
          {currentView === 'dashboard' && (
            <ErrorBoundary
              fallbackTitle="Error en Dashboard Analítico"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <DashboardView
                  onOpenQuoter={() => setCurrentView('quoter')}
                  onOpenUpload={() => setCurrentView('upload')}
                  isClientMode={isClientMode}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'quick_calc' && (
            <ErrorBoundary
              fallbackTitle="Error en Calculadora Rápida"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              {isClientMode ? (
                <div className="max-w-xl mx-auto mt-10 p-6 rounded-2xl bg-slate-900 border border-emerald-500/40 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto">
                    <EyeOff className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-black text-white">
                    Calculadora Rápida oculta en Modo Presentación al Cliente
                  </h3>
                  <p className="text-xs text-slate-400">
                    Para proteger tus márgenes internos y costos de internación/arancel, desactiva el Modo Cliente antes de simular un SKU.
                  </p>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCurrentView('quoter')}
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      Volver al Cotizador
                    </button>
                  </div>
                </div>
              ) : (
                <div className="max-w-6xl mx-auto space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl px-4 py-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <Calculator className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="font-bold text-white">
                        Calculadora Rápida Unitaria (Acceso Directo sin Excel)
                      </span>
                      <span className="hidden sm:inline-block px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 font-mono text-[10px]">
                        Parámetros globales: Int {params.internacionPct}% · Ara {params.arancelPct}% · Margen {params.margenPct}%
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleUploadClick}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Subir Excel CCW</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentView('quoter')}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer transition-colors"
                      >
                        Ir al Cotizador CCW
                      </button>
                    </div>
                  </div>
                  <Suspense fallback={<LazyViewFallback />}>
                    <QuickCalculator params={params} initialItem={quickCalcPrefill} />
                  </Suspense>
                </div>
              )}
            </ErrorBoundary>
          )}

          {currentView === 'upload' && (
            <ErrorBoundary
              fallbackTitle="Error en Módulo de Carga"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <UploadView
                  onProcessFile={async (buf, name) => {
                    await processFileBuffer(buf, name);
                    setCurrentView('quoter');
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'ccwr_quote' && (
            <ErrorBoundary
              fallbackTitle="Error en Cotizador CCW-R de Servicios & Licencias"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <CcwrQuoteView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'pipeline' && (
            <ErrorBoundary
              fallbackTitle="Error en Pipeline Comercial"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <PipelineView
                  onOpenQuoter={() => setCurrentView('quoter')}
                  onOpenBoTracking={() => setCurrentView('bo_tracking')}
                  onOpenForecast={() => setCurrentView('forecast')}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'forecast' && (
            <ErrorBoundary
              fallbackTitle="Error en Forecast Comercial"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <ForecastView onOpenPipeline={() => setCurrentView('pipeline')} />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'dsv' && (
            <ErrorBoundary
              fallbackTitle="Error en Generador DSV Cisco"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <DsvView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'configuriator' && (
            <ErrorBoundary
              fallbackTitle="Error en Preventa IA (AI BOM & Homologador)"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <ConfiguriatorView
                  isNavSidebarOpen={isNavSidebarOpen}
                  onToggleNavSidebar={() => setIsNavSidebarOpen((prev) => !prev)}
                  onCollapseNavSidebar={() => setIsNavSidebarOpen(false)}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'estimates' && (
            <ErrorBoundary
              fallbackTitle="Error en Historial de Cotizaciones"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <EstimatesHistoryView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'bo_tracking' && (
            <ErrorBoundary
              fallbackTitle="Error en Tracking y Ciclo de Vida BO"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <BoTrackingView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'feedback' && (
            <ErrorBoundary
              fallbackTitle="Error en Módulo de Mejoras, Feedback & Soporte"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <FeedbackView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'admin_security' && isAdminRole(currentUser) && (
            <ErrorBoundary
              fallbackTitle="Error en Panel Maestro de Seguridad"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <AdminSecurityMasterPanel />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'topology' && isAdminRole(currentUser) && (
            <ErrorBoundary
              fallbackTitle="Error en Topología de Arquitectura"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <ArchitectureTopologyView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'users' && isAdminRole(currentUser) && (
            <ErrorBoundary
              fallbackTitle="Error en Gestión de Usuarios RBAC"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <UserManagementView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'audit' && isAdminRole(currentUser) && (
            <ErrorBoundary
              fallbackTitle="Error en Registro de Auditoría"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <AuditLogsView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'settings' && (
            <ErrorBoundary
              fallbackTitle="Error en Configuración de Sistema"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <SettingsView
                  onOpenThemes={() => setIsThemeModalOpen(true)}
                  onOpenLiveStudio={() => setIsLiveStudioOpen(true)}
                  onOpenRules={() => setIsRulesModalOpen(true)}
                  onOpenSharedSku={() => setIsSharedSkuManagerOpen(true)}
                  onOpenFastTrack={() => setIsFastTrackAdminModalOpen(true)}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'health' && isAdminRole(currentUser) && (
            <ErrorBoundary
              fallbackTitle="Error en Monitor de Salud"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <HealthDashboardView onOpenOfflineModal={() => setIsOfflineSyncModalOpen(true)} />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'stock_intelligence' && (
            <ErrorBoundary
              fallbackTitle="Error en Inteligencia de Demanda y Stock"
              resetKeys={[currentView]}
              onReturnToSafeView={() => setCurrentView('quoter')}
            >
              <Suspense fallback={<LazyViewFallback />}>
                <DemandIntelligenceView />
              </Suspense>
            </ErrorBoundary>
          )}

          {currentView === 'quoter' && (
            <ErrorBoundary
              fallbackTitle="Error en Cotizador Cisco CCW"
              resetKeys={[currentView, currentFileName]}
            >
              {isProcessing ? (
                <div className="max-w-md mx-auto text-center py-20 space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center mx-auto border border-indigo-500/30 animate-spin">
                    <RefreshCw className="w-7 h-7" />
                  </div>
                  <h3 className="text-base font-bold text-white">Procesando Cotización Cisco CCW...</h3>
                  <p className="text-xs text-slate-400">Analizando estructura de columnas, reglas y calculando precios oficiales.</p>
                </div>
              ) : processedResult ? (
                <div className="space-y-6">
                  {/* Mobile Quick Action Sticky Bar */}
                  <MobileStickyBar
                    clientName={detectedPartner || processedResult.headerInfo?.customerName || processedResult.headerInfo?.companyName}
                    dealId={processedResult.headerInfo?.dealId}
                    totalUsd={processedResult.calculatedProductTotal}
                    marginPct={params.margenPct}
                    itemsCount={processedResult.items.length}
                    fileName={currentFileName}
                    onDownloadClick={() => setIsDownloadModalOpen(true)}
                    onDsvClick={handleDsvClick}
                    formatCurrency={(val) => `$ ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  />

                  {/* Summary Metric Cards */}
                  <Suspense fallback={null}>
                    <SummaryCards
                      data={processedResult}
                      params={params}
                      miningAudit={miningAuditData}
                      onOpenMiningAudit={() => setIsMiningAuditModalOpen(true)}
                    />
                  </Suspense>

                  {/* Partner Credit Semaphore & Related Groups / Branches Switcher */}
                  <Suspense fallback={null}>
                    <PartnerCreditAndGroupBanner
                      partnerName={detectedPartner || processedResult.headerInfo?.companyName}
                      quoteAmountUsd={processedResult.calculatedProductTotal}
                      allowManualLookup
                      contextLabel="Cotizador CCW"
                      onSelectPartner={async (entry) => {
                        setDetectedPartner(entry.resellerName);
                        try {
                          const { resolveActiveParams } = await import(
                            './modules/cloud/partnerParamsService'
                          );
                          const { params: nextParams, appliedProfile } = await resolveActiveParams(
                            entry.resellerName,
                            entry.resellerName
                          );
                          setActivePartnerProfile(appliedProfile);
                          if (!processedResult.preserveSavedPrices && appliedProfile) {
                            setParams(nextParams);
                          }
                        } catch {
                          // Non-fatal if cloud profile lookup is unavailable offline
                        }
                      }}
                    />
                  </Suspense>

                  {processedResult.preserveSavedPrices && !isClientMode && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 p-3 text-sm text-slate-200">
                      <span>Versión guardada. Puedes exportar sus importes originales.</span>
                      <button type="button" onClick={recalculateSavedEstimate}
                        className="rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white">
                        Crear recálculo nuevo
                      </button>
                    </div>
                  )}

                  {/* Main Grid: Parameters Sidebar + Quoter Views */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Collapsible Parameter Sidebar - Hidden strictly when in Client Presentation Mode */}
                    {isParamSidebarOpen && !isClientMode && !processedResult.preserveSavedPrices && (
                      <div className="lg:col-span-3">
                        <Suspense fallback={<LazyViewFallback />}>
                          <ParameterSidebar
                            params={params}
                            onChangeParams={setParams}
                            onToggleCollapse={() => setIsParamSidebarOpen(false)}
                            items={processedResult.items}
                            overrides={customOverrideMap}
                            currentTotal={processedResult.calculatedProductTotal}
                            detectedPartner={detectedPartner}
                            activeProfile={activePartnerProfile}
                            onProfileUpdated={setActivePartnerProfile}
                          />
                        </Suspense>
                      </div>
                    )}

                    {/* Quoter Content Tabs (Expands to 12 cols when parameter sidebar is closed or in client mode) */}
                    <div className={(isParamSidebarOpen && !isClientMode && !processedResult.preserveSavedPrices) ? 'lg:col-span-9' : 'lg:col-span-12'}>
                      {/* Fast Track Opportunity Alert Banner */}
                      {pendingFastTrackAudit?.hasOpportunity && !isClientMode && (
                        <div className="mb-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3 text-xs animate-fade-in">
                          <div className="flex items-center space-x-2.5">
                            <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400">
                              <Zap className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="font-bold text-amber-300">
                                ¡Oportunidad Fast Track disponible!
                              </span>
                              <span className="text-slate-300 ml-2">
                                Se detectaron {pendingFastTrackAudit.totalMatchedSkus} SKUs con hasta ${pendingFastTrackAudit.totalSavings.toLocaleString('es-CL')} de ahorro adicional.
                              </span>
                            </div>
                          </div>
                          <button
                            onClick={() => setIsFastTrackOpportunityModalOpen(true)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer shrink-0"
                          >
                            Revisar Promociones &rarr;
                          </button>
                        </div>
                      )}

                      {/* Tabs Bar */}
                      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-1.5 mb-4 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full flex-nowrap pb-0.5 custom-scrollbar">
                          <button
                            onClick={() => setActiveQuoterTab('excel')}
                            className={`flex items-center space-x-2 px-3.5 sm:px-4 py-2 min-h-[40px] rounded-xl whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                              activeQuoterTab === 'excel'
                                ? 'bg-indigo-600 text-white shadow-md'
                                : 'text-slate-400 hover:text-white hover:bg-slate-800'
                            }`}
                          >
                            <FileSpreadsheet className="w-4 h-4" />
                            <span>Vista Hoja Excel CCW</span>
                          </button>

                          <button
                            onClick={() => setActiveQuoterTab('table')}
                            className={`flex items-center space-x-2 px-3.5 sm:px-4 py-2 min-h-[40px] rounded-xl whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                              activeQuoterTab === 'table'
                                ? 'bg-indigo-600 text-white shadow-md'
                                : 'text-slate-400 hover:text-white hover:bg-slate-800'
                            }`}
                          >
                            <Table className="w-4 h-4" />
                            <span>Tabla Interactiva con Reglas</span>
                          </button>

                          {!isClientMode && (
                            <>
                              <button
                                onClick={() => setActiveQuoterTab('calculator')}
                                className={`flex items-center space-x-2 px-3.5 sm:px-4 py-2 min-h-[40px] rounded-xl whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                                  activeQuoterTab === 'calculator'
                                    ? 'bg-indigo-600 text-white shadow-md'
                                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                <Calculator className="w-4 h-4" />
                                <span>Calculadora Rápida</span>
                              </button>

                              <button
                                onClick={() => setIsDiffModalOpen(true)}
                                className="flex items-center space-x-1.5 px-3 py-2 min-h-[40px] rounded-xl whitespace-nowrap shrink-0 text-slate-400 hover:text-indigo-300 hover:bg-slate-800 transition-all cursor-pointer border border-transparent hover:border-indigo-500/30"
                                title="Comparar versión actual con costo base o snapshot guardado"
                              >
                                <GitCompare className="w-4 h-4 text-indigo-400" />
                                <span>Comparar Diff</span>
                              </button>
                            </>
                          )}
                        </div>

                        {!isParamSidebarOpen && !isClientMode && (
                          <button
                            onClick={() => setIsParamSidebarOpen(true)}
                            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 text-[11px] font-semibold flex items-center space-x-1.5 cursor-pointer"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span>Mostrar Parámetros (7%, 6%, 5%)</span>
                          </button>
                        )}

                        {isClientMode && (
                          <div className="px-3 py-1.5 rounded-xl bg-emerald-950/70 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold flex items-center space-x-1.5 shadow-sm">
                            <EyeOff className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Modo Presentación al Cliente (Márgenes Ocultos)</span>
                          </div>
                        )}
                      </div>

                        {(() => {
                          const canEditRules = !processedResult.preserveSavedPrices && canWrite(currentUser);
                          return (
                            <>
                              {/* Active Tab View (React 19.3 <Activity> preserva estado y scroll al alternar pestañas) */}
                              <ReactActivity mode={activeQuoterTab === 'excel' ? 'visible' : 'hidden'}>
                                <ErrorBoundary
                                  fallbackTitle="Error en Vista Excel"
                                  resetKeys={[activeQuoterTab, currentFileName]}
                                  onReturnToSafeView={() => setActiveQuoterTab('table')}
                                  safeViewLabel="Cambiar a Tabla Interactiva"
                                >
                                  <Suspense fallback={<LazyViewFallback />}>
                                    <ExcelSheetPreview
                                      data={processedResult}
                                      params={params}
                                      onSetRowRule={canEditRules ? setRowRule : undefined}
                                      onToggleRowRule={canEditRules ? cycleRowRule : undefined}
                                    />
                                  </Suspense>
                                </ErrorBoundary>
                              </ReactActivity>

                              <ReactActivity mode={activeQuoterTab === 'table' ? 'visible' : 'hidden'}>
                                <ErrorBoundary
                                  fallbackTitle="Error en Tabla Interactiva"
                                  resetKeys={[activeQuoterTab, currentFileName]}
                                  onReturnToSafeView={() => setActiveQuoterTab('excel')}
                                  safeViewLabel="Cambiar a Vista Excel CCW"
                                >
                                  <Suspense fallback={<LazyViewFallback />}>
                                    <InteractiveTable
                                      data={processedResult}
                                      params={params}
                                      onSetRowRule={canEditRules ? setRowRule : undefined}
                                      onToggleRowRule={canEditRules ? cycleRowRule : undefined}
                                    />
                                  </Suspense>
                                </ErrorBoundary>
                              </ReactActivity>
                            </>
                          );
                        })()}

                      {activeQuoterTab === 'calculator' && (
                        <ErrorBoundary
                          fallbackTitle="Error en Calculadora"
                          resetKeys={[activeQuoterTab]}
                          onReturnToSafeView={() => setActiveQuoterTab('excel')}
                          safeViewLabel="Volver a Vista Excel CCW"
                        >
                          <Suspense fallback={<LazyViewFallback />}>
                            <QuickCalculator params={params} initialItem={quickCalcPrefill} />
                          </Suspense>
                        </ErrorBoundary>
                      )}
                    </div>
                  </div>
                </div>
              ) : activeQuoterTab === 'calculator' && !isClientMode ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3 text-xs">
                    <span className="font-bold text-indigo-300">
                      Calculadora Rápida Unitaria (Modo independiente sin Excel abierto)
                    </span>
                    <button
                      onClick={() => setActiveQuoterTab('excel')}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
                    >
                      Volver a Inicio
                    </button>
                  </div>
                  <ErrorBoundary
                    fallbackTitle="Error en Calculadora"
                    resetKeys={[activeQuoterTab]}
                    onReturnToSafeView={() => setActiveQuoterTab('excel')}
                  >
                    <Suspense fallback={<LazyViewFallback />}>
                      <QuickCalculator params={params} initialItem={quickCalcPrefill} />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              ) : (
                /* Empty state */
                <div className="max-w-2xl mx-auto text-center py-16 px-4 space-y-6">
                  <div className="w-20 h-20 bg-indigo-600/15 text-indigo-400 rounded-3xl flex items-center justify-center mx-auto border border-indigo-500/30">
                    <FileSpreadsheet className="w-10 h-10" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black text-white">
                      Cotizador Cisco CCW &bull; Cisco Automated {getFormattedAppVersion()}
                    </h2>
                    <p className="text-xs text-slate-400 max-w-md mx-auto mt-2">
                      Sube una cotización oficial de Cisco CCW en formato Excel (.xlsx) para comenzar a cotizar automáticamente.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      onClick={handleUploadClick}
                      className="px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center space-x-2 shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Subir Cotización Excel (.xlsx)</span>
                    </button>
                  </div>
                </div>
              )}
            </ErrorBoundary>
          )}
        </main>
      </div>
      {/* Mobile Bottom Navigation Bar (Hidden on md and desktop, fixed on mobile) */}
      {currentUser && (
        <MobileBottomNav
          currentView={currentView}
          onSelectView={(v) => setCurrentView(v)}
          currentUser={currentUser}
        onLogout={logout}
        activeBoCount={activeBoCount}
        unreadFeedbackCount={unreadFeedbackCount}
        pendingOfflineCount={pendingOfflineCount}
        healthAlert={systemHealthAlert}
        hasActiveEstimate={Boolean(processedResult)}
        onUploadClick={handleUploadClick}
        onDsvClick={handleDsvClick}
        onOpenRules={() => setIsRulesModalOpen(true)}
        onOpenSharedSku={() => setIsSharedSkuManagerOpen(true)}
        onOpenFastTrack={() => setIsFastTrackAdminModalOpen(true)}
        isDrawerOpen={isMobileDrawerOpen}
        onToggleDrawer={setIsMobileDrawerOpen}
        isClientMode={isClientMode}
        onToggleClientMode={toggleClientMode}
      />
      )}
      <MobilePrivacyCurtain />
      {/* Modal de Requerimiento de Conexión Online para funciones nube */}
      {cloudRequirementTarget.isOpen && (
        <Suspense fallback={null}>
          <OnlineRequirementModal
            isOpen={cloudRequirementTarget.isOpen}
            onClose={() => setCloudRequirementTarget({ isOpen: false })}
            featureName={cloudRequirementTarget.label}
            isNavigatorOffline={isNavigatorOffline}
            onSwitchToOnline={handleSwitchOnlineFromModal}
          />
        </Suspense>
      )}

      {/* Global Command Palette (Ctrl+K / Cmd+K) — Listener en App, chunk lazy solo al abrir */}
      <CommandPaletteHost
        currentUser={currentUser}
        isOffline={isOffline}
        onBlockedCloudFeature={handleAttemptCloudFeature}
        onUnauthorizedAdmin={() => showCloudToast('🔒 Vista restringida a Administradores.', 'error', 3500)}
        onNavigate={(view) => setCurrentView(view as any)}
        onOpenEstimate={(record) => {
          void loadCloudEstimateIntoStore(record);
          setCurrentView('quoter');
        }}
        onTriggerUpload={handleUploadClick}
        onTriggerDownload={() => setIsDownloadModalOpen(true)}
        hasActiveEstimate={Boolean(processedResult)}
      />
    </div>
  );
}

function MobilePrivacyCurtain() {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const sync = () => setHidden(document.visibilityState === 'hidden');
    const onHide = () => setHidden(true);
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  if (!hidden) return null;
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[999] bg-slate-950 flex flex-col items-center justify-center p-6 text-center mobile-privacy-curtain"
    >
      <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 mb-3">
        <Shield className="w-6 h-6" />
      </div>
      <div className="text-sm font-black text-white">Sesión protegida</div>
      <p className="text-xs text-slate-400 mt-1 max-w-[260px]">
        Los datos comerciales se ocultan automáticamente mientras la aplicación está en segundo plano.
      </p>
    </div>
  );
}

interface CommandPaletteHostProps {
  currentUser: ReturnType<typeof useCiscoAutomatedStore>['currentUser'];
  isOffline: boolean;
  onBlockedCloudFeature: (viewId: any, label: string) => void;
  onUnauthorizedAdmin: () => void;
  onNavigate: (view: string) => void;
  onOpenEstimate: (record: any) => void;
  onTriggerUpload: () => void;
  onTriggerDownload: () => void;
  hasActiveEstimate: boolean;
}

function CommandPaletteHost({
  currentUser,
  isOffline,
  onBlockedCloudFeature,
  onUnauthorizedAdmin,
  onNavigate,
  onOpenEstimate,
  onTriggerUpload,
  onTriggerDownload,
  hasActiveEstimate,
}: CommandPaletteHostProps) {
  const isCommandPaletteOpen = useUiCommandStore((s) => s.isCommandPaletteOpen);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        useUiCommandStore.getState().toggleCommandPalette();
      } else if (e.key === 'Escape' && useUiCommandStore.getState().isCommandPaletteOpen) {
        e.preventDefault();
        useUiCommandStore.getState().setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!isCommandPaletteOpen) return null;

  return (
    <Suspense fallback={null}>
      <CommandPaletteModal
        currentUser={currentUser}
        onNavigate={(view) => {
          const cloudOnlyViews = ['configuriator', 'feedback', 'users', 'audit', 'health', 'admin_security'];
          if (isOffline && cloudOnlyViews.includes(view)) {
            onBlockedCloudFeature(view, view);
            return;
          }
          if ((view === 'health' || view === 'users' || view === 'audit' || view === 'admin_security' || view === 'topology') && !isAdminRole(currentUser)) {
            onUnauthorizedAdmin();
            return;
          }
          onNavigate(view);
        }}
        onOpenEstimate={onOpenEstimate}
        onTriggerUpload={onTriggerUpload}
        onTriggerDownload={onTriggerDownload}
        hasActiveEstimate={hasActiveEstimate}
      />
    </Suspense>
  );
}

function AppContent() {
  const { currentUser, setCurrentUser } = useCiscoAutomatedStore();

  // Initialize theme on application mount
  useEffect(() => {
    const savedTheme = getSavedThemeId();
    applyTheme(savedTheme);
  }, []);

  // Read-Only Partner Quote Portal (?quote_share=<signed_token>) works without login
  const partnerQuoteShareToken = useMemo(() => {
    try {
      if (typeof window === 'undefined') return '';
      return new URLSearchParams(window.location.search).get('quote_share') || '';
    } catch {
      return '';
    }
  }, []);

  if (partnerQuoteShareToken) {
    return (
      <ErrorBoundary fallbackTitle="Error en Portal Partner">
        <Suspense fallback={<LazyViewFallback />}>
          <PartnerQuotePortalView token={partnerQuoteShareToken} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // If not logged in, render LoginScreen with instant sub-50ms latency and ZERO dashboard overhead
  if (!currentUser) {
    return (
      <ErrorBoundary fallbackTitle="Error en Pantalla de Acceso">
        <LoginScreen onLoginSuccess={(u) => setCurrentUser(u)} />
      </ErrorBoundary>
    );
  }

  return <AuthenticatedApp />;
}

export function App() {
  return (
    <ErrorBoundary fallbackTitle="Error Crítico en la Aplicación">
      <ThemeProvider>
        <CiscoAutomatedProvider>
          <ToastProvider>
            <AppContent />
          </ToastProvider>
        </CiscoAutomatedProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
